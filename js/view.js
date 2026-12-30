/*
 * scene.js が読んだシーンを、three.js で描く。
 *
 *   const view = new View(canvas)
 *   view.show(scene)                 // 表示を差し替えて、全体が入るように合わせる
 *   await view.loadTextures(files)   // files は小文字のファイル名 → File。view.images に結果が入る
 *   view.update(object)              // シェイプキーの値を変えた後に呼ぶ
 *   view.look('front')               // 'front' | 'side' | 'diagonal'。大きさと中心は変えない
 *   view.setOrthographic(true)       // 平行投影への切り替え
 *   view.setSheet('front', canvas)   // 下絵。view.sheets.front の size などを変えたら view.draw()
 */
(function (root) {
  'use strict';

  const { THREE } = root;

  // 中心から見たカメラの向き。Blender のテンキー1(正面)、3(横)と同じ
  const DIRECTIONS = { front: [0, 0, 1], side: [1, 0, 0], diagonal: [Math.SQRT1_2, 0, Math.SQRT1_2] };

  class View {
    constructor(canvas) {
      this.canvas = canvas;
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
      this.renderer.setClearColor(0x262626);
      this.stage = new THREE.Scene();
      this.perspective = new THREE.PerspectiveCamera(30, 1, 0.01, 1000);
      this.orthographic = new THREE.OrthographicCamera(-1, 1, 1, -1, -1000, 1000);
      this.camera = this.perspective;
      this.controls = new THREE.OrbitControls(this.camera, canvas);
      this.controls.screenSpacePanning = true;
      this.controls.addEventListener('change', () => { this.draw(); this.onLook?.(); });

      // 光はカメラについて動かし、どこから見ても暗くならないようにする
      this.stage.add(new THREE.HemisphereLight(0xffffff, 0x9a9696, 1.9), this.perspective, this.orthographic);
      const key = new THREE.DirectionalLight(0xffffff, 1.25);
      key.position.set(-0.6, 0.8, 1);
      this.light = new THREE.Group().add(key, key.target);
      this.camera.add(this.light);

      // Blender はZが上、three.js はYが上
      this.world = new THREE.Group();
      this.world.rotation.x = -Math.PI / 2;
      this.world.matrixWorldNeedsUpdate = true;
      this.stage.add(this.world);
      this.grid = null;
      this.showGrid = true;
      this.showBones = false;
      this.wireframe = false;
      this.hideBacks = false; // true なら、すべてのマテリアルで面の裏側を描かない
      this.mode = 'lit';
      this.items = [];
      this.boneLines = [];
      this.sheets = { front: null, side: null }; // 下絵。{ mesh, center, height, opacity, size, x, y, flip }
      this.images = new Map(); // scene.js の画像 → { state: 'ok' | 'missing' | 'failed', texture }
      this.clear();
      new ResizeObserver(() => this.resize()).observe(canvas);
      this.resize();
    }

    clear() {
      for (const { mesh } of this.items) mesh.geometry.dispose();
      for (const lines of this.boneLines) { lines.geometry.dispose(); lines.material.dispose(); }
      for (const { texture } of this.images.values()) texture?.dispose();
      this.disposeMaterials();
      this.world.clear();
      this.items = [];
      this.boneLines = [];
      this.images = new Map();
    }

    disposeMaterials() {
      for (const material of this.materials?.values() || []) material.dispose();
      this.materials = new Map();
    }

    show(scene) {
      this.clear();
      for (const object of scene.objects) {
        const { shape } = object, geometry = new THREE.BufferGeometry(), count = shape.corners.length;
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
        geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
        shape.groups.forEach((g, i) => geometry.addGroup(g.start, g.count, i));
        const mesh = new THREE.Mesh(geometry, []);
        mesh.matrixAutoUpdate = false;
        mesh.matrix.fromArray(object.matrix);
        mesh.visible = object.visible;
        this.world.add(mesh);
        this.items.push({ object, mesh });
        this.placeUv(object, geometry);
        this.update(object);
        for (const slot of object.materials) {
          for (const key of ['base', 'alpha', 'metallic', 'roughness', 'normal', 'emission']) {
            const image = slot?.[key]?.image;
            if (image && !this.images.has(image)) this.images.set(image, { state: 'missing', texture: null });
          }
        }
      }
      for (const { visible, matrix, lines } of scene.bones) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(lines), 3));
        const material = new THREE.LineBasicMaterial({ color: 0x4c9dff, depthTest: false, transparent: true });
        const segments = new THREE.LineSegments(geometry, material);
        segments.matrixAutoUpdate = false;
        segments.matrix.fromArray(matrix);
        segments.renderOrder = 1;
        segments.userData.visible = visible;
        this.world.add(segments);
        this.boneLines.push(segments);
      }
      this.applyMaterials();
      this.toggle();
      this.fit();
    }

    /** UVは面のまとまりごとに、マテリアルが指定するUVマップから取る。 */
    placeUv({ shape, materials }, geometry) {
      const { uvs, activeUv } = shape.mesh, out = new Float32Array(shape.corners.length * 2);
      if (!uvs.size) return;
      for (const group of shape.groups) {
        const uv = uvs.get(materials[group.material]?.base.uv) || uvs.get(activeUv);
        for (let i = group.start; i < group.start + group.count; i++) {
          out[i * 2] = uv[shape.corners[i] * 2];
          out[i * 2 + 1] = uv[shape.corners[i] * 2 + 1];
        }
      }
      geometry.setAttribute('uv', new THREE.BufferAttribute(out, 2));
    }

    update(object) {
      const { geometry } = this.items.find((i) => i.object === object).mesh, { shape } = object;
      const { positions: p, normals: n } = shape.evaluate(object.keys?.map((k) => k.value), object.pinned);
      const position = geometry.attributes.position, normal = geometry.attributes.normal, { cornerVert } = shape.mesh;
      shape.corners.forEach((c, i) => {
        const v = cornerVert[c] * 3;
        for (let a = 0; a < 3; a++) { position.array[i * 3 + a] = p[v + a]; normal.array[i * 3 + a] = n[c * 3 + a]; }
      });
      position.needsUpdate = normal.needsUpdate = true;
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      this.draw();
    }

    // ---- マテリアル

    applyMaterials() {
      this.disposeMaterials();
      for (const { object, mesh } of this.items) mesh.material = object.shape.groups.map((g) => this.material(object.materials[g.material]));
      this.draw();
    }

    texture(source, color) {
      const image = source?.image, base = image && this.images.get(image)?.texture;
      if (!base) return null;
      base.colorSpace = color ? THREE.SRGBColorSpace : '';
      return base;
    }

    material(source) {
      if (this.materials.has(source)) return this.materials.get(source);
      const plain = this.mode === 'clay' || !source, lit = this.mode !== 'texture' && !(source?.unlit && !plain);
      const material = lit ? new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 }) : new THREE.MeshBasicMaterial();
      material.wireframe = this.wireframe;
      material.side = this.hideBacks || source?.culled ? THREE.FrontSide : THREE.DoubleSide;
      if (plain) material.color.setRGB(0.6, 0.6, 0.6);
      else {
        const { base, alpha, normal, emission, metallic, roughness } = source;
        const missing = base.image && !this.texture(base, true);
        material.map = this.texture(base, true);
        // 画像が無いときは、真っ白ではなく灰色にする
        material.color.setRGB(...(missing ? [0.5, 0.5, 0.5] : base.color));
        this.applyAlpha(material, source, alpha, base);
        if (lit) {
          material.normalMap = this.texture(normal, false);
          if (material.normalMap) material.normalScale.set(normal.strength, normal.strength);
          // three.js は粗さを緑、金属を青から読む。その並びの画像か、白黒の画像だけを使う
          material.roughnessMap = [undefined, 1].includes(roughness.channel) ? this.texture(roughness, false) : null;
          material.metalnessMap = [undefined, 2].includes(metallic.channel) ? this.texture(metallic, false) : null;
          material.roughness = material.roughnessMap ? 1 : roughness.image ? 0.8 : roughness.color[0];
          // 映り込む景色が無いと金属は真っ黒になるので、控えめにする
          material.metalness = (material.metalnessMap ? 1 : metallic.image ? 0 : metallic.color[0]) * 0.4;
          if (emission && source.emissionStrength > 0) {
            material.emissiveMap = this.texture(emission, true);
            if (!emission.image || material.emissiveMap) material.emissive.setRGB(...emission.color.map((v) => Math.min(1, v * source.emissionStrength)));
          }
        }
      }
      this.materials.set(source, material);
      return material;
    }

    applyAlpha(material, source, alpha, base) {
      if (!alpha || source.opaque) return;
      if (!alpha.image) {
        if (alpha.color[0] >= 1) return;
        material.opacity = alpha.color[0];
        material.transparent = true;
        material.depthWrite = false;
        return;
      }
      if (alpha.invert) return;
      if (alpha.image !== base.image) {
        // 別の画像の色を透明度にしている場合。アルファチャンネル側を使う指定には対応しない
        if (alpha.socket === 'Alpha') return;
        material.alphaMap = this.texture(alpha, false);
        if (!material.alphaMap) return;
      }
      if (source.blended || source.cutoff === 0.5) {
        // ディザやブレンドは半透明で描く。髪などが抜けないよう、奥行きも書き込む
        material.transparent = true;
        material.alphaTest = 0.02;
      } else material.alphaTest = Math.max(0.01, source.cutoff);
    }

    async loadTextures(files) {
      await Promise.all([...this.images].map(async ([image, entry]) => {
        if (entry.state === 'ok') return;
        const file = files.get(image.fileName.toLowerCase());
        const bytes = image.bytes || (file && new Uint8Array(await file.arrayBuffer()));
        if (!bytes) { entry.state = image.generated ? 'failed' : 'missing'; return; }
        try {
          entry.texture = await decode(bytes, file?.name || image.fileName);
          entry.texture.wrapS = entry.texture.wrapT = THREE.RepeatWrapping;
          entry.texture.anisotropy = 4;
          entry.state = 'ok';
        } catch (e) {
          entry.state = 'failed';
        }
      }));
      this.applyMaterials();
    }

    // ---- 表示

    toggle() {
      for (const lines of this.boneLines) lines.visible = this.showBones && lines.userData.visible;
      if (this.grid) this.grid.visible = this.showGrid;
      this.draw();
    }

    setVisible(object, visible) {
      this.items.find((i) => i.object === object).mesh.visible = visible;
      this.draw();
    }

    isVisible(object) { return this.items.find((i) => i.object === object).mesh.visible; }

    bounds() {
      this.stage.updateMatrixWorld(true);
      const box = new THREE.Box3();
      for (const { mesh } of this.items) if (mesh.visible && mesh.geometry.attributes.position.count) box.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
      return box;
    }

    /** 正面(Blender のテンキー1と同じ向き)から、表示中のものが全部入るようにする。 */
    fit() {
      const box = this.bounds();
      if (box.isEmpty()) box.set(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2, 1));
      const center = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
      const aspect = this.canvas.clientWidth / this.canvas.clientHeight || 1;
      this.reach = Math.max(size.x, size.y, size.z) || 1;
      const half = Math.max(size.y / 2, size.x / 2 / aspect) * 1.15;
      this.frame(center, new THREE.Vector3(...DIRECTIONS.front), Math.max(half, this.reach * 0.03), size.z / 2);
      this.placeGrid(this.reach);
      this.draw();
    }

    /** 中心の位置で上下に half ずつ見えるように、direction の側からカメラを向ける。 */
    frame(center, direction, half, margin = 0) {
      const { perspective, orthographic, reach } = this;
      const distance = half / Math.tan((perspective.fov * Math.PI) / 360) + margin;
      perspective.near = reach / 200;
      perspective.far = distance + reach * 50;
      // 平行投影では、カメラより手前にあるものも描く
      orthographic.near = -reach * 50;
      orthographic.far = distance + reach * 50;
      orthographic.top = half;
      orthographic.zoom = 1;
      this.camera.position.copy(center).addScaledVector(direction, distance);
      this.controls.target.copy(center);
      this.shape();
      this.controls.update();
      this.draw();
      this.onLook?.();
    }

    /** 画面の縦横比に合わせる。 */
    shape() {
      const { perspective, orthographic: o } = this, aspect = this.canvas.clientWidth / this.canvas.clientHeight || 1;
      perspective.aspect = aspect;
      o.bottom = -o.top;
      o.right = o.top * aspect;
      o.left = -o.right;
      perspective.updateProjectionMatrix();
      o.updateProjectionMatrix();
    }

    /** 中心の位置で、画面の上半分に見えている高さ。 */
    halfHeight() {
      const { camera, orthographic: o, controls } = this;
      return camera === o ? o.top / o.zoom : camera.position.distanceTo(controls.target) * Math.tan((camera.fov * Math.PI) / 360);
    }

    direction() { return this.camera.position.clone().sub(this.controls.target).normalize(); }

    look(name) { this.frame(this.controls.target.clone(), new THREE.Vector3(...DIRECTIONS[name]), this.halfHeight()); }

    get isOrthographic() { return this.camera === this.orthographic; }

    setOrthographic(on) {
      if (on === this.isOrthographic) return;
      const half = this.halfHeight(), direction = this.direction();
      this.camera = this.controls.object = on ? this.orthographic : this.perspective;
      this.camera.add(this.light);
      this.frame(this.controls.target.clone(), direction, half);
    }

    // ---- 下絵

    /** 今、下絵を重ねられる向きなら、その名前。 */
    facing() {
      if (!this.isOrthographic) return null;
      const direction = this.direction();
      return ['front', 'side'].find((name) => direction.dot(new THREE.Vector3(...DIRECTIONS[name])) > 0.99999) || null;
    }

    /** picture が null なら外す。画像を替えても、位置や大きさは保つ。 */
    setSheet(name, picture) {
      const old = this.sheets[name];
      if (old) { old.mesh.material.map.dispose(); old.mesh.material.dispose(); old.mesh.geometry.dispose(); old.mesh.removeFromParent(); }
      this.sheets[name] = null;
      if (picture) {
        const map = new THREE.CanvasTexture(picture);
        map.colorSpace = THREE.SRGBColorSpace;
        const material = new THREE.MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(picture.width / picture.height, 1), material);
        mesh.renderOrder = 2;
        if (name === 'side') mesh.rotation.y = Math.PI / 2;
        this.stage.add(mesh);
        this.sheets[name] = { opacity: 50, flip: false, ...old, mesh };
        if (!old) this.placeSheet(name);
      }
      this.draw();
    }

    /** 今見えている範囲の中央に、縦いっぱいより少し小さく置く。位置と大きさ(%)は、ここが基準になる。 */
    placeSheet(name) {
      Object.assign(this.sheets[name], { center: this.controls.target.clone(), height: this.halfHeight() * 1.6, size: 100, x: 0, y: 0 });
      this.draw();
    }

    updateSheets() {
      const facing = this.facing();
      for (const [name, sheet] of Object.entries(this.sheets)) {
        if (!sheet) continue;
        const { mesh, center, height, size, x, y } = sheet, scale = (height * size) / 100;
        mesh.visible = name === facing;
        mesh.material.opacity = sheet.opacity / 100;
        mesh.scale.set(sheet.flip ? -scale : scale, scale, 1);
        const right = (x / 100) * height;
        mesh.position.set(center.x + (name === 'front' ? right : 0), center.y + (y / 100) * height, center.z - (name === 'side' ? right : 0));
      }
    }

    placeGrid(reach) {
      this.grid?.geometry.dispose();
      this.grid?.material.dispose();
      this.grid?.removeFromParent();
      // 目盛りは、大きさに合わせて 0.1m, 1m, 10m... から選ぶ
      const step = 10 ** Math.floor(Math.log10(reach) - 0.3);
      this.grid = new THREE.GridHelper(step * 40, 40, 0x606060, 0x3a3a3a);
      this.grid.visible = this.showGrid;
      this.stage.add(this.grid);
    }

    resize() {
      const { clientWidth: width, clientHeight: height } = this.canvas;
      if (!width || !height) return;
      this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      this.renderer.setSize(width, height, false);
      this.shape();
      this.draw();
    }

    draw() {
      if (this.pending) return;
      this.pending = requestAnimationFrame(() => { this.pending = 0; this.updateSheets(); this.renderer.render(this.stage, this.camera); });
    }
  }

  async function decode(bytes, name) {
    if (/\.tga$/i.test(name) && !(bytes[0] === 0x89 && bytes[1] === 0x50)) {
      const { data, width, height } = new THREE.TGALoader().parse(bytes.slice().buffer);
      const canvas = Object.assign(document.createElement('canvas'), { width, height });
      canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
      return new THREE.CanvasTexture(canvas);
    }
    const url = URL.createObjectURL(new Blob([bytes]));
    try {
      const picture = new Image();
      picture.src = url;
      await picture.decode();
      const texture = new THREE.Texture(picture);
      texture.needsUpdate = true;
      return texture;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  root.View = View;
})(globalThis);
