/*
 * scene.js が読んだシーンを、three.js で描く。
 *
 *   const view = new View(canvas)
 *   view.show(scene)                 // 表示を差し替えて、全体が入るように合わせる
 *   await view.loadTextures(files)   // files は小文字のファイル名 → File。view.images に結果が入る
 *   view.update(object)              // シェイプキーの値を変えた後に呼ぶ
 */
(function (root) {
  'use strict';

  const { THREE } = root;

  class View {
    constructor(canvas) {
      this.canvas = canvas;
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
      this.renderer.setClearColor(0x262626);
      this.stage = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(30, 1, 0.01, 1000);
      this.controls = new THREE.OrbitControls(this.camera, canvas);
      this.controls.screenSpacePanning = true;
      this.controls.addEventListener('change', () => this.draw());

      // 光はカメラについて動かし、どこから見ても暗くならないようにする
      this.stage.add(new THREE.HemisphereLight(0xffffff, 0x9a9696, 1.9), this.camera);
      const key = new THREE.DirectionalLight(0xffffff, 1.25);
      key.position.set(-0.6, 0.8, 1);
      this.camera.add(key, key.target);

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
      const tan = Math.tan((this.camera.fov * Math.PI) / 360), reach = Math.max(size.x, size.y, size.z) || 1;
      const distance = Math.max(size.y / 2 / tan, size.x / 2 / tan / this.camera.aspect) * 1.15 + size.z / 2;
      this.camera.near = reach / 200;
      this.camera.far = distance + reach * 50;
      this.camera.position.set(center.x, center.y, center.z + Math.max(distance, reach * 0.1));
      this.camera.updateProjectionMatrix();
      this.controls.target.copy(center);
      this.controls.update();
      this.placeGrid(reach);
      this.draw();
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
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      this.draw();
    }

    draw() {
      if (this.pending) return;
      this.pending = requestAnimationFrame(() => { this.pending = 0; this.renderer.render(this.stage, this.camera); });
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
