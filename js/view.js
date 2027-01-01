/*
 * scene.js が読んだシーンを、three.js で描く。
 *
 *   const view = new View(canvas)
 *   view.show(scene)                 // 表示を差し替えて、全体が入るように合わせる
 *   await view.loadTextures(files)   // files は小文字のファイル名 → File。view.images に結果が入る
 *   view.update(object)              // シェイプキーの値を変えた後に呼ぶ
 *   view.look('front')               // 'front' | 'side' | 'diagonal'。大きさと中心は変えない
 *   view.setOrthographic(true)       // 平行投影への切り替え
 *   view.pose()                      // scene.pose() の後に呼ぶ。ボーンの線と、オブジェクトの位置を直す
 *   view.selectBone({ entry, bone }) // 強調して、回すための輪を付ける。entry は scene.bones の1つ。null で外す
 *   view.onPick = ({ entry, bone }) => {}  // ボーンの表示中に、画面の上で選ばれた
 *   view.onTurn = (turn) => {}       // 輪で回された。turn は bone.turn と同じ、3つの角度
 *   view.setToon(values)             // トゥーン表示の設定。値は toon.js の DEFAULTS と同じ形
 *   view.setSheet('front', canvas)   // 下絵。view.sheets.front の size などを変えたら view.draw()
 */
(function (root) {
  'use strict';

  const { THREE } = root;

  // 中心から見たカメラの向き。Blender のテンキー1(正面)、3(横)と同じ
  const DIRECTIONS = { front: [0, 0, 1], side: [1, 0, 0], diagonal: [Math.SQRT1_2, 0, Math.SQRT1_2] };

  const BACKS = 1; // 隠した裏面の奥行きだけを描くメッシュの、レイヤーの番号
  const TAP = { mouse: 4, other: 10 }; // これより動いたら、選ぶ操作ではなく視点の操作とみなす(画素)
  const RING = 75; // ボーンを回す輪の半径(画素)
  const REACH = { mouse: 12, other: 24 }; // ボーンを選べる距離(画素)

  /** ボーンの向きを示す形。Blender の「八面体」と同じで、長さは1。 */
  function octahedron() {
    const w = 0.1, ring = [[w, w, w], [w, w, -w], [-w, w, -w], [-w, w, w]], out = [];
    ring.forEach((a, i) => { const b = ring[(i + 1) % 4]; out.push(...a, 0, 0, 0, ...b, ...b, 0, 1, 0, ...a); });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(out), 3));
    return geometry;
  }

  /** 同じ向きを表すオイラー角は2通りある。前の角度に近いほうを選び、輪で回している途中の数字が飛ばないようにする。 */
  function nearestTurn([x, y, z], before) {
    const wrap = (v) => ((((v + 180) % 360) + 360) % 360) - 180;
    const far = (turn) => turn.reduce((sum, v, i) => sum + Math.abs(wrap(v - before[i])), 0);
    const other = [x + 180, 180 - y, z + 180].map(wrap);
    return far(other) < far([x, y, z]) - 1e-6 ? other : [x, y, z];
  }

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
      this.setUpBones();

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
      this.wireframe = 'none'; // 'none' | 'over'(面に重ねる) | 'only'(線だけ)
      this.hideBacks = true; // true なら、すべてのマテリアルで面の裏側を描かない
      this.mode = 'lit'; // 'lit' | 'toon' | 'texture' | 'clay'
      this.outline = false; // トゥーン表示で、輪郭線を付けるか
      this.items = []; // { object, mesh, line, back, stale, bent, merged }。line は輪郭線、back は輪郭線を出さない裏面、bent は形が変わって線の向きが古いか、merged は線をつなぐ頂点の番号
      this.boneLines = []; // { entry, segments }
      this.sheets = { front: null, side: null }; // 下絵。{ mesh, center, height, opacity, size, x, y, flip }
      this.backs = new THREE.WebGLRenderTarget(1, 1, { depthTexture: new THREE.DepthTexture(1, 1) }); // 隠した裏面の奥行き
      this.images = new Map(); // scene.js の画像 → { state: 'ok' | 'missing' | 'failed', texture }
      this.clear();
      new ResizeObserver(() => this.resize()).observe(canvas);
      this.resize();
    }

    clear() {
      this.selectBone(null);
      for (const { mesh } of this.items) mesh.geometry.dispose();
      for (const { segments } of this.boneLines) { segments.geometry.dispose(); segments.material.dispose(); }
      for (const { texture } of this.images.values()) texture?.dispose();
      this.disposeMaterials();
      this.world.clear();
      this.items = [];
      this.boneLines = [];
      this.images = new Map();
    }

    disposeMaterials() {
      for (const list of [this.materials, this.lines, this.backMaterials]) for (const material of list?.values() || []) material?.dispose();
      this.materials = new Map();
      this.lines = new Map();
      this.backMaterials = new Map();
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
        const line = new THREE.Mesh(geometry, []); // 位置と表示は mesh に合わせる
        const back = new THREE.Mesh(geometry, []);
        back.layers.set(BACKS);
        line.visible = back.visible = false;
        mesh.add(line, back);
        this.items.push({ object, mesh, line, back, bent: true });
        this.placeUv(object, geometry);
        this.update(object);
        for (const slot of object.materials) {
          for (const key of ['base', 'alpha', 'metallic', 'roughness', 'normal', 'emission']) {
            const image = slot?.[key]?.image;
            if (image && !this.images.has(image)) this.images.set(image, { state: 'missing', texture: null });
          }
        }
      }
      for (const entry of scene.bones) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(entry.lines.length), 3));
        const material = new THREE.LineBasicMaterial({ color: 0x4c9dff, depthTest: false, transparent: true });
        const segments = new THREE.LineSegments(geometry, material);
        segments.matrixAutoUpdate = false;
        segments.frustumCulled = false; // 動かすたびに範囲を計算しないで済む
        segments.renderOrder = 1;
        this.world.add(segments);
        this.boneLines.push({ entry, segments });
      }
      this.pose();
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

    /** 隠れているものは、表示するときまで計算しない。 */
    update(object) {
      const item = this.items.find((i) => i.object === object), { geometry } = item.mesh, { shape } = object;
      item.stale = !item.mesh.visible;
      if (item.stale) return;
      const { positions: p, normals: n } = shape.evaluate(object.keys?.map((k) => k.value), object.pinned);
      const position = geometry.attributes.position, normal = geometry.attributes.normal, { cornerVert } = shape.mesh;
      shape.corners.forEach((c, i) => {
        const v = cornerVert[c] * 3;
        for (let a = 0; a < 3; a++) { position.array[i * 3 + a] = p[v + a]; normal.array[i * 3 + a] = n[c * 3 + a]; }
      });
      position.needsUpdate = normal.needsUpdate = true;
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      item.bent = true;
      this.placeLine(item);
      this.draw();
    }

    // ---- マテリアル

    applyMaterials() {
      this.disposeMaterials();
      for (const item of this.items) {
        const { object, mesh, line, back } = item, each = (make) => object.shape.groups.map((g) => make.call(this, object.materials[g.material]));
        mesh.material = each(this.material);
        line.material = this.mode === 'toon' ? each(this.line) : [];
        back.material = this.mode === 'toon' ? each(this.back) : [];
        this.placeLine(item);
      }
      this.draw();
    }

    setToon(values) {
      Toon.set(values);
      this.outline = values.outline > 0;
      for (const item of this.items) this.placeLine(item);
      this.draw();
    }

    /** 輪郭線を出すか決め、押し出す向きを今の形に合わせる。隠れている間は計算しない。 */
    placeLine(item) {
      const { mesh, line, back } = item, { geometry } = mesh;
      line.visible = this.mode === 'toon' && this.outline && this.wireframe !== 'only';
      back.visible = line.visible && back.material.some(Boolean);
      if (!line.visible || !mesh.visible || item.stale || !item.bent) return;
      const { array } = geometry.attributes.position, { shape } = item.object;
      if (!item.merged) { const twins = shape.twins(); item.merged = shape.corners.map((c) => twins[shape.mesh.cornerVert[c]]); }
      if (!geometry.attributes.outward) geometry.setAttribute('outward', new THREE.BufferAttribute(new Float32Array(array.length), 3));
      Toon.outward(array, item.merged, geometry.attributes.outward.array);
      geometry.attributes.outward.needsUpdate = true;
      item.bent = false;
    }

    texture(source, color) {
      const image = source?.image, base = image && this.images.get(image)?.texture;
      if (!base) return null;
      base.colorSpace = color ? THREE.SRGBColorSpace : '';
      return base;
    }

    material(source) {
      if (this.materials.has(source)) return this.materials.get(source);
      const toon = this.mode === 'toon', plain = this.mode === 'clay' || !source;
      // 光を受けないマテリアルも、トゥーン表示では影を付ける。Blender でのトゥーンの見た目は、発光で作ることが多い
      const lit = toon || (this.mode !== 'texture' && !(source?.unlit && !plain));
      const material = lit ? new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 }) : new THREE.MeshBasicMaterial();
      material.wireframe = this.wireframe === 'only';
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
      if (toon) Toon.shade(material);
      if (this.wireframe === 'over') Wire.draw(material);
      this.materials.set(source, material);
      return material;
    }

    /** 輪郭線のマテリアル。全体が半透明なら、線が透けて見えるので付けない。 */
    line(source) {
      if (this.lines.has(source)) return this.lines.get(source);
      const { map, alphaMap, color, transparent, depthWrite, alphaTest } = this.material(source);
      // 画像の透明な部分には線を出さない
      const line = transparent && !depthWrite ? null : Toon.line(new THREE.MeshBasicMaterial({ map, alphaMap, color, alphaTest: alphaTest && Math.max(0.5, alphaTest) }));
      this.lines.set(source, line);
      return line;
    }

    /** 隠した裏面のマテリアル。裏面を描くものと、輪郭線を付けないものには要らない。 */
    back(source) {
      if (this.backMaterials.has(source)) return this.backMaterials.get(source);
      const line = this.line(source);
      const back = line && this.material(source).side === THREE.FrontSide ? Toon.back(new THREE.MeshBasicMaterial({ map: line.map, alphaMap: line.alphaMap, alphaTest: line.alphaTest })) : null;
      this.backMaterials.set(source, back);
      return back;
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
      for (const { entry, segments } of this.boneLines) segments.visible = this.showBones && entry.visible;
      this.placeHandle();
      if (this.grid) this.grid.visible = this.showGrid;
      this.draw();
    }

    setVisible(object, visible) {
      const item = this.items.find((i) => i.object === object);
      item.mesh.visible = visible;
      if (visible && item.stale) this.update(object);
      else this.placeLine(item);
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
      Toon.size(this.canvas.clientHeight || 1, this.reach);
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
      this.camera = this.controls.object = this.gizmo.camera = on ? this.orthographic : this.perspective;
      this.camera.add(this.light);
      this.frame(this.controls.target.clone(), direction, half);
    }

    // ---- ボーン

    setUpBones() {
      const { canvas, stage } = this;
      this.selected = null; // { entry, bone }
      this.marker = new THREE.Mesh(octahedron(), new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.7, depthTest: false, side: THREE.DoubleSide }));
      this.marker.matrixAutoUpdate = false;
      this.marker.renderOrder = 1;
      this.marker.frustumCulled = false;
      // 輪は、ボーンの根元に置いた handle を回す。base は、handle が回る前の向き
      this.handle = new THREE.Group();
      this.base = new THREE.Quaternion();
      this.gizmo = new THREE.TransformControls(this.camera, canvas);
      this.gizmo.setMode('rotate');
      this.gizmo.setSpace('local');
      this.gizmo.showXYZE = false; // 輪の内側は、視点の操作とボーンを選ぶのに使う
      stage.add(this.handle, this.gizmo.getHelper());
      this.gizmo.addEventListener('change', () => this.draw());
      this.gizmo.addEventListener('dragging-changed', (event) => {
        // enabled を切ると指の位置を追わなくなり、2本目の指が触れたときに視点が飛ぶ
        this.controls.enableRotate = this.controls.enablePan = this.controls.enableZoom = !event.value;
      });
      this.gizmo.addEventListener('objectChange', () => {
        const turn = new THREE.Euler().setFromQuaternion(this.base.clone().invert().multiply(this.handle.quaternion), 'ZYX');
        this.onTurn?.(nearestTurn([turn.x, turn.y, turn.z].map((v) => (v * 180) / Math.PI), this.selected.bone.turn));
      });

      // 2本目の指が触れたら、輪で回すのをやめて、拡大や移動にする
      const fingers = new Set();
      let tap = null;
      canvas.addEventListener('pointerdown', (event) => {
        fingers.add(event.pointerId);
        if (fingers.size < 2) return;
        tap = null;
        this.letGo(true);
        this.gizmo.enabled = false;
      }, { capture: true });
      const lift = (event) => { fingers.delete(event.pointerId); if (!fingers.size) this.gizmo.enabled = true; };
      canvas.addEventListener('pointerup', lift);
      canvas.addEventListener('pointercancel', (event) => { tap = null; this.letGo(true); lift(event); });

      // 動かさずに離したら、ボーンを選ぶ。輪が別のボーンに重なっていても選べるように、輪の上も受け付ける
      canvas.addEventListener('pointerdown', (event) => {
        if (fingers.size === 1) tap = event.button ? null : { x: event.clientX, y: event.clientY, turn: this.gizmo.dragging && this.selected.bone.turn };
      });
      canvas.addEventListener('pointerup', (event) => {
        const kind = event.pointerType === 'mouse' ? 'mouse' : 'other', { x, y, turn } = tap || {};
        const still = tap && Math.hypot(event.clientX - x, event.clientY - y) <= TAP[turn ? 'mouse' : kind];
        tap = null;
        const found = still && this.showBones && this.boneAt(event.clientX, event.clientY, REACH[kind]);
        if (!found || (turn && found.bone === this.selected.bone)) return;
        if (turn && turn !== this.selected.bone.turn) this.onTurn?.(turn); // 押したときのわずかなずれで回った分を戻す
        this.onPick?.(found);
      });
    }

    /** 輪から手を離した扱いにする。back なら、回し始める前に戻す。 */
    letGo(back) {
      if (!this.gizmo.dragging) return;
      if (back) this.gizmo.reset();
      this.gizmo.pointerUp(null);
    }

    /** 画面のその位置にいちばん近いボーン。同じくらい近ければ、手前のもの。 */
    boneAt(x, y, reach) {
      this.stage.updateMatrixWorld(true);
      const { left, top, width, height } = this.canvas.getBoundingClientRect(), found = [], end = [new THREE.Vector3(), new THREE.Vector3()];
      for (const { entry, segments } of this.boneLines) {
        if (!entry.visible) continue;
        entry.bones.forEach((bone, i) => {
          const [a, b] = end.map((v, n) => v.fromArray(entry.lines, i * 6 + n * 3).applyMatrix4(segments.matrixWorld).project(this.camera));
          if (Math.abs(a.z) > 1 || Math.abs(b.z) > 1) return; // カメラの後ろ
          const at = (v) => [left + ((v.x + 1) / 2) * width - x, top + ((1 - v.y) / 2) * height - y];
          const [ax, ay] = at(a), [bx, by] = at(b), dx = bx - ax, dy = by - ay;
          const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
          const distance = Math.hypot(ax + dx * t, ay + dy * t);
          if (distance <= reach) found.push({ entry, bone, distance, depth: a.z + (b.z - a.z) * t });
        });
      }
      const nearest = Math.min(...found.map((f) => f.distance));
      return found.filter((f) => f.distance < nearest + 2).sort((a, b) => a.depth - b.depth)[0] || null;
    }

    selectBone(selected) {
      this.letGo(false);
      this.selected = selected;
      this.placeHandle();
      this.draw();
    }

    pose() {
      for (const { object, mesh } of this.items) { mesh.matrix.fromArray(object.matrix); mesh.matrixWorldNeedsUpdate = true; }
      for (const { entry, segments } of this.boneLines) {
        segments.geometry.attributes.position.array.set(entry.lines);
        segments.geometry.attributes.position.needsUpdate = true;
        segments.matrix.fromArray(entry.matrix);
        segments.matrixWorldNeedsUpdate = true;
      }
      this.placeHandle();
      this.draw();
    }

    /** 選んだボーンの強調と、回すための輪を、今の位置に合わせる。 */
    placeHandle() {
      const { marker, handle, gizmo, selected } = this;
      if (!selected || !this.showBones) { gizmo.detach(); marker.removeFromParent(); return; }
      const { entry, bone } = selected, at = (matrix) => new THREE.Matrix4().fromArray(entry.matrix).multiply(new THREE.Matrix4().fromArray(matrix));
      this.world.add(marker);
      marker.matrix.copy(at(bone.matrix)).scale(new THREE.Vector3(bone.length, bone.length, bone.length));
      marker.matrixWorldNeedsUpdate = true;
      this.world.updateMatrixWorld();
      const place = this.world.matrixWorld.clone().multiply(at(bone.base)), scale = new THREE.Vector3();
      place.decompose(handle.position, this.base, scale);
      const [x, y, z] = bone.turn.map((v) => (v * Math.PI) / 180);
      handle.quaternion.copy(this.base).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'ZYX')));
      if (gizmo.object !== handle) gizmo.attach(handle);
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
      Wire.size(this.renderer.getPixelRatio());
      this.renderer.setSize(width, height, false);
      this.gizmo.setSize(RING / (height * 0.119)); // TransformControls は高さの 0.119 倍を基準にする
      Toon.size(height, this.reach || 1);
      this.backs.setSize(this.canvas.width, this.canvas.height);
      this.shape();
      this.draw();
    }

    draw() {
      if (this.pending) return;
      this.pending = requestAnimationFrame(() => { this.pending = 0; this.render(); });
    }

    render() {
      const { renderer, stage, camera, backs } = this;
      this.updateSheets();
      Toon.hide(null);
      if (this.items.some(({ mesh, back }) => mesh.visible && back.visible)) {
        camera.layers.set(BACKS);
        renderer.setRenderTarget(backs);
        renderer.render(stage, camera);
        renderer.setRenderTarget(null);
        camera.layers.set(0);
        Toon.hide(backs.depthTexture);
      }
      renderer.render(stage, camera);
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
