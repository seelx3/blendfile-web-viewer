/*
 * .blend の中身を、描画しやすい形にまとめる。three.js には依存しない。
 *
 *   const scene = Scene.read(file)
 *   scene.objects   // { name, visible, matrix, shape, materials } の並び(メッシュだけ)
 *   scene.bones     // { name, visible, matrix, lines, bones } の並び(アーマチュアごと)
 *   scene.pose()    // bones の turn を変えた後に呼ぶ。matrix と lines を直し、形の変わりうる objects を返す
 *   scene.notices   // 再現できなかった内容。[英語の文, 値...] で、文は i18n.js の鍵になる
 *
 * 行列は長さ16の配列で、Blender と three.js に共通の列優先。座標は Blender のまま(Zが上)。
 */
(function (root) {
  'use strict';

  const TYPES = { EMPTY: 0, MESH: 1, CURVE: 2, SURFACE: 3, TEXT: 4, META: 5, ARMATURE: 25, HAIR: 27, CURVES: 27 };
  const MODIFIERS = { 1: 'Subdivision Surface', 2: 'Lattice', 3: 'Curve', 4: 'Build', 5: 'Mirror', 6: 'Decimate', 7: 'Wave', 8: 'Armature', 9: 'Hook', 10: 'Softbody', 11: 'Boolean', 12: 'Array', 13: 'Edge Split', 14: 'Displace', 16: 'Smooth', 17: 'Cast', 21: 'Cloth', 23: 'Bevel', 24: 'Shrinkwrap', 26: 'Mask', 27: 'Simple Deform', 28: 'Multires', 32: 'Screw', 33: 'Solidify', 34: 'Warp', 35: 'Weight', 43: 'Triangulate', 44: 'Laplacian Smooth', 46: 'Skin', 47: 'Laplacian Deform', 48: 'Wireframe', 49: 'Data Transfer', 50: 'Normal Edit', 51: 'Corrective Smooth', 53: 'Surface Deform', 54: 'Weighted Normal', 55: 'Weld', 57: 'Geometry Nodes' };

  // ---- 行列

  const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  function multiply(a, b) {
    const out = new Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return out;
  }
  function invert(m) {
    const [a, b, c, , d, e, f, , g, h, i, , x, y, z] = m;
    const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
    if (!det) return IDENTITY;
    const r = [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / det);
    return [r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0,
      -(r[0] * x + r[3] * y + r[6] * z), -(r[1] * x + r[4] * y + r[7] * z), -(r[2] * x + r[5] * y + r[8] * z), 1];
  }
  const translation = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
  const scaling = (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
  function quaternion([w, x, y, z]) {
    const l = Math.hypot(w, x, y, z) || 1;
    w /= l; x /= l; y /= l; z /= l;
    return [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
      2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1];
  }
  const axisAngle = (axis, angle) => {
    const l = Math.hypot(...axis) || 1, s = Math.sin(angle / 2) / l;
    return quaternion([Math.cos(angle / 2), axis[0] * s, axis[1] * s, axis[2] * s]);
  };
  const ORDERS = [null, [0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  const euler = (angles, mode) => (ORDERS[mode] || ORDERS[1]).reduce((m, a) => multiply(axisAngle([+(a === 0), +(a === 1), +(a === 2)], angles[a]), m), IDENTITY);

  function rotation(ob, prefix) {
    const mode = ob.get('rotmode');
    if (mode === 0) return quaternion(ob.get(`${prefix}quat`));
    if (mode < 0) return axisAngle(ob.get(`${prefix}rotAxis`), ob.get(`${prefix}rotAngle`));
    return euler(ob.get(`${prefix}rot`), mode);
  }

  // ---- マテリアル

  /** シェーダーノードをたどり、基本色、透明度、発光、法線などを取り出す。計算ノードは近似になる。 */
  class NodeReader {
    constructor(tree, outer = null) {
      this.outer = outer; // グループの中を見ているときの { reader, node }
      this.nodes = tree.list('nodes');
      this.byOffset = new Map(this.nodes.map((n) => [n.offset, n]));
      this.from = new Map();
      for (const link of tree.list('links')) {
        const socket = link.ref('tosock'), node = link.ref('fromnode');
        if (socket && node) this.from.set(socket.offset, { node: this.byOffset.get(node.offset) || node, socket: link.ref('fromsock') });
      }
    }

    input(node, ...names) {
      const sockets = node.list('inputs');
      for (const name of names) {
        const found = sockets.find((s) => s.get('identifier') === name) || sockets.find((s) => s.get('name') === name);
        if (found) return found;
      }
      return null;
    }

    /** グループの中の「グループ入力」は外側のつなぎ先へ、グループは中の出力へ読み替える。 */
    source(socket, depth = 0) {
      const link = socket && this.from.get(socket.offset);
      if (!link || depth > 32) return null;
      const id = link.node.get('idname');
      if (id === 'NodeReroute') return this.source(link.node.list('inputs')[0], depth + 1);
      if (id === 'NodeGroupInput' && this.outer) {
        const key = link.socket?.get('identifier'), outer = this.outer.node.list('inputs').find((s) => s.get('identifier') === key);
        return outer ? this.outer.reader.source(outer, depth + 1) || { reader: this.outer.reader, constant: outer } : null;
      }
      if (id === 'ShaderNodeGroup') {
        const tree = link.node.ref('id');
        if (!tree || tree.struct.name !== 'bNodeTree') return null;
        const reader = new NodeReader(tree, { reader: this, node: link.node });
        const output = reader.nodes.find((n) => n.get('idname') === 'NodeGroupOutput');
        const key = link.socket?.get('identifier');
        const inner = output?.list('inputs').find((s) => s.get('identifier') === key);
        return inner ? reader.source(inner, depth + 1) : null;
      }
      return { reader: this, node: link.node, socket: link.socket };
    }

    value(socket) {
      const value = socket?.ref('default_value')?.get('value');
      return value;
    }

    /** 色の入力を { color, image, uv } にする。image は 'IM' のデータブロック。 */
    color(socket, fallback = [1, 1, 1], depth = 0) {
      const plain = (s, reader = this) => { const v = reader.value(s); return Array.isArray(v) ? v.slice(0, 3) : typeof v === 'number' ? [v, v, v] : fallback; };
      const link = this.source(socket);
      if (!link || depth > 16) return { color: plain(socket) };
      const { reader, node } = link;
      if (link.constant) return { color: plain(link.constant, reader) };
      const id = node.get('idname');
      if (id === 'ShaderNodeTexImage') {
        const image = node.ref('id');
        return image ? { color: [1, 1, 1], image, uv: reader.uvName(node), socket: link.socket?.get('identifier') } : { color: fallback };
      }
      if (id === 'ShaderNodeRGB' || id === 'ShaderNodeValue') return { color: plain(node.list('outputs')[0], reader) };
      if (id === 'ShaderNodeSeparateColor' || id === 'ShaderNodeSeparateRGB') {
        const found = reader.color(node.list('inputs')[0], fallback, depth + 1), key = link.socket?.get('name');
        const channel = { Red: 0, R: 0, Green: 1, G: 1, Blue: 2, B: 2 }[key];
        return { ...found, channel, color: found.image ? [1, 1, 1] : Array(3).fill(found.color[channel] ?? 1) };
      }
      const sockets = node.list('inputs');
      if (id === 'ShaderNodeMix' || id === 'ShaderNodeMixRGB') {
        const color = id === 'ShaderNodeMix' ? sockets.filter((s) => /_Color$/.test(s.get('identifier'))) : sockets.slice(1);
        if (color.length >= 2) {
          const [a, b] = color.map((s) => reader.color(s, fallback, depth + 1));
          const factor = id === 'ShaderNodeMix' ? reader.input(node, 'Factor_Float') : sockets[0];
          const f = reader.from.has(factor?.offset) ? null : reader.value(factor);
          // 乗算で、片方が色だけなら正確に掛けられる
          const blend = id === 'ShaderNodeMix' ? node.ref('storage')?.get('blend_type') : node.get('custom1');
          if (blend === 1 && !(a.image && b.image)) {
            const t = f ?? 1, base = a.image ? a : b;
            return { ...(a.image || b.image ? base : {}), color: a.color.map((v, i) => v * (1 - t + t * b.color[i])) };
          }
          if (blend === 0 && f === 0) return a;
          if (blend === 0 && f === 1) return b;
          return a.image ? a : b.image ? b : { color: a.color.map((v, i) => v + (b.color[i] - v) * (f ?? 0.5)) };
        }
      }
      // その他のノード: 色の入力を先に見て、画像が見つかればそれを使う
      const ordered = [...sockets].sort((a, b) => /color|image/i.test(b.get('name')) - /color|image/i.test(a.get('name')));
      let result = null;
      for (const input of ordered) {
        if (!reader.from.has(input.offset)) continue;
        const found = reader.color(input, fallback, depth + 1);
        if (found.image) return found;
        result ||= found;
      }
      return result || { color: fallback };
    }

    uvName(node) {
      const link = this.source(this.input(node, 'Vector'));
      if (!link?.node) return null;
      const id = link.node.get('idname');
      if (id === 'ShaderNodeUVMap') return link.node.ref('storage')?.get('uv_map') || null;
      if (id === 'ShaderNodeMapping') return link.reader.uvName(link.node);
      return null;
    }

    /** シェーダーの入力から、表示に使う値を集める。 */
    shader(socket, out, depth = 0) {
      const link = this.source(socket);
      if (!link?.node || depth > 16) return false;
      const { reader, node } = link, id = node.get('idname');
      const input = (...names) => reader.input(node, ...names);
      const number = (s) => { const v = reader.color(s, [1, 1, 1]); return v; };
      if (id === 'ShaderNodeBsdfTransparent' || id === 'ShaderNodeHoldout') return false;
      if (id === 'ShaderNodeMixShader') {
        const sockets = node.list('inputs');
        // 透明シェーダーとの混合は、係数を透明度として扱う
        const kinds = [1, 2].map((i) => reader.source(sockets[i])?.node?.get('idname'));
        const clear = kinds.indexOf('ShaderNodeBsdfTransparent');
        if (clear >= 0) {
          const found = reader.shader(sockets[2 - clear], out, depth + 1);
          const alpha = number(sockets[0]);
          out.alpha = alpha.image ? { ...alpha, invert: clear === 1 } : { color: [clear === 1 ? 1 - alpha.color[0] : alpha.color[0]] };
          return found;
        }
        return reader.shader(sockets[1], out, depth + 1) || reader.shader(sockets[2], out, depth + 1);
      }
      if (id === 'ShaderNodeEmission') {
        out.base = reader.color(input('Color'));
        out.unlit = true;
        return true;
      }
      const base = input('Base Color', 'Color', 'Diffuse Color', 'BaseColor');
      if (/Bsdf|Specular|Principled/.test(id) && base) {
        out.base = reader.color(base);
        const alpha = input('Alpha');
        if (alpha) out.alpha = number(alpha);
        const metallic = input('Metallic'), roughness = input('Roughness'), normal = reader.source(input('Normal'));
        if (metallic) out.metallic = number(metallic);
        if (roughness) out.roughness = number(roughness);
        if (normal?.node?.get('idname') === 'ShaderNodeNormalMap') {
          const strength = normal.reader.value(normal.reader.input(normal.node, 'Strength'));
          out.normal = { ...normal.reader.color(normal.reader.input(normal.node, 'Color')), strength: strength ?? 1 };
        }
        const emission = input('Emission Color', 'Emission', 'Emissive Color'), strength = input('Emission Strength');
        if (emission) {
          out.emission = reader.color(emission, [0, 0, 0]);
          out.emissionStrength = strength ? reader.value(strength) ?? 1 : 1;
        }
        return true;
      }
      return node.list('inputs').some((s) => reader.from.has(s.offset) && reader.shader(s, out, depth + 1));
    }

    /** 知らないシェーダー(トゥーン系のグループなど)のための最後の手段。それらしい画像を基本色にする。 */
    guess(output) {
      const seen = new Set(), queue = [{ reader: this, socket: output }];
      while (queue.length) {
        const { reader, socket } = queue.shift(), link = reader.from.get(socket.offset);
        if (!link || seen.has(link.node.offset)) continue;
        seen.add(link.node.offset);
        const sockets = link.node.list('inputs');
        const main = sockets.filter((s) => /base ?colou?r|main ?tex|lit colou?r|albedo|diffuse|^colou?r/i.test(s.get('name')) && !/shade|shadow|alpha/i.test(s.get('name')));
        const found = main.map((s) => reader.color(s)), image = found.find((c) => c.image);
        if (image) return image;
        if (link.node.get('idname') === 'ShaderNodeTexImage' && link.node.ref('id')) return reader.color(socket);
        if (found.length) return found[0];
        for (const s of sockets) queue.push({ reader, socket: s });
      }
      return null;
    }
  }

  function readMaterial(ma) {
    const out = { name: ma.name, base: { color: ['r', 'g', 'b'].map((k) => ma.get(k)) }, alpha: null, unlit: false };
    out.metallic = { color: [ma.get('metallic') ?? 0] };
    out.roughness = { color: [ma.get('roughness') ?? 0.5] };
    // 4.2 からは「レンダー方式」だけで、しきい値で抜く設定は無くなった
    out.blended = ma.has('surface_render_method') && ma.file.version >= 402 ? ma.get('surface_render_method') === 1 : ma.get('blend_method') === 5;
    out.cutoff = ma.file.version < 402 && ma.get('blend_method') === 3 ? ma.get('alpha_threshold') : 0.5;
    out.opaque = ma.file.version < 402 && ma.get('blend_method') === 0;
    out.culled = Boolean(ma.get('blend_flag') & 4);
    const tree = ma.file.version >= 500 || ma.get('use_nodes') ? ma.ref('nodetree') : null;
    if (!tree) return out;
    const reader = new NodeReader(tree);
    const outputs = reader.nodes.filter((n) => n.get('idname') === 'ShaderNodeOutputMaterial');
    const output = outputs.find((n) => n.get('flag') & 64) || outputs[0];
    const surface = output && reader.input(output, 'Surface');
    if (!surface) return out;
    if (!reader.shader(surface, out)) {
      const guess = reader.guess(surface);
      if (guess) { out.base = guess; out.approximate = true; }
    }
    return out;
  }

  /** 画像。ファイルに含まれていれば bytes、外部のファイルなら path だけがある。 */
  function readImage(im) {
    const path = im.get('name');
    const list = im.has('packedfiles') ? im.list('packedfiles').map((p) => p.ref('packedfile')) : [];
    const packed = list.find(Boolean) || im.ref('packedfile'), block = packed?.target('data');
    return {
      name: im.name, path, fileName: path.split(/[\\/]/).pop() || im.name,
      bytes: block ? im.file.blockBytes(block).subarray(0, packed.get('size')) : null,
      generated: im.get('source') === 4 && !block, color: im.get('gen_color'),
      alphaIgnored: im.get('alpha_mode') === 3,
    };
  }

  // ---- シーン

  function read(file) {
    const notices = [], note = (...entry) => { if (!notices.some((n) => n.join('\0') === entry.join('\0'))) notices.push(entry); };
    if (file.version < 280) note('This file was saved by Blender {0}. Files older than 2.80 may not be shown correctly.', (file.version / 100).toFixed(2));

    const cached = (make, map = new Map()) => {
      return (view) => {
        if (!view) return null;
        if (!map.has(view.offset)) map.set(view.offset, make(view));
        return map.get(view.offset);
      };
    };
    const image = cached(readImage);
    const material = cached((ma) => {
      const m = readMaterial(ma);
      for (const key of ['base', 'alpha', 'metallic', 'roughness', 'normal', 'emission']) if (m[key]?.image) m[key] = { ...m[key], image: image(m[key].image) };
      if (m.approximate) note('Material "{0}" uses nodes this viewer does not know. Its color is a guess.', m.name);
      return m;
    });
    const mesh = cached((me) => root.Mesh.read(me));

    // いま開いているシーンのビューレイヤーから、表示の状態を取る
    const scene = file.global?.ref('curscene') || file.ids('SC')[0];
    const layers = scene ? scene.list('view_layers') : [], wanted = file.global?.get('cur_view_layer');
    const layer = layers.find((l) => l.block.pointer === wanted) || layers[0];
    const visibility = new Map();
    for (const base of layer ? layer.list('object_bases') : []) {
      const ob = base.ref('object');
      if (ob) visibility.set(ob.offset, Boolean(base.get('flag') & 2));
    }
    const views = file.ids('OB').filter((ob) => !layer || visibility.has(ob.offset));

    // ---- アーマチュア
    const armature = cached((ob) => {
      const data = ob.ref('data');
      if (!data || data.struct.name !== 'bArmature') return null;
      const poses = new Map((ob.ref('pose')?.list('chanbase') || []).map((c) => [c.get('name'), c]));
      const resting = Boolean(data.get('flag') & 1), bones = new Map();
      const visit = (bone, parent) => {
        const name = bone.get('name'), rest = bone.get('arm_mat'), channel = poses.get(name), posed = channel?.get('pose_mat');
        // 一度も評価されていないポーズは、行列が0のまま保存される
        const matrix = !resting && posed && posed[15] ? posed : rest;
        const entry = {
          name, parent, depth: parent ? parent.depth + 1 : 0, rest,
          saved: matrix, base: matrix, matrix, // 保存時のポーズ、turn をかける前、かけた後
          turn: [0, 0, 0], // 保存時のポーズから足す回転。ボーンの軸まわりの角度(度)で、Blender の「XYZ オイラー角」と同じ順
          hinged: Boolean(bone.get('flag') & 512), // 「回転を継承」がオフ
          constrained: Boolean(channel?.list('constraints').length),
          length: bone.get('length') || Math.hypot(...bone.get('arm_tail').map((v, i) => v - bone.get('arm_head')[i])),
          deforms: !(bone.get('flag') & 4096),
        };
        bones.set(name, entry);
        bone.list('childbase').forEach((child) => visit(child, entry));
      };
      data.list('bonebase').forEach((bone) => visit(bone, null));
      return bones;
    });

    /**
     * turn に合わせてボーンの行列を直す。bones は親が先の並び。delta は、保存時のポーズからの動き。
     * コンストレイントは計算し直さないので、IKなどで動くボーンも、親についていくだけになる。
     */
    function turnBones(bones) {
      for (const bone of bones) {
        const { saved, turn, parent } = bone, [x, y, z] = saved.slice(12, 15);
        let delta = parent?.delta || null;
        if (delta && bone.hinged) delta = translation(...multiply(delta, translation(x, y, z)).slice(12, 15).map((v, i) => v - [x, y, z][i]));
        bone.base = delta ? multiply(delta, saved) : saved;
        if (turn.some(Boolean)) {
          const own = multiply(multiply(saved, euler(turn.map((v) => (v * Math.PI) / 180), 1)), invert(saved));
          delta = delta ? multiply(delta, own) : own;
        }
        bone.delta = delta;
        bone.matrix = delta ? multiply(delta, saved) : saved;
      }
    }
    const boneLines = (bones) => bones.flatMap((bone) => [...bone.matrix.slice(12, 15), ...multiply(bone.matrix, translation(0, bone.length, 0)).slice(12, 15)]);

    // ---- オブジェクトの位置
    const visiting = new Set(), places = new Map();
    const world = cached((ob) => {
      const saved = ob.get('object_to_world') || ob.get('obmat');
      if (visiting.has(ob.offset)) return IDENTITY;
      const constrained = ob.list('constraints').length > 0, kind = ob.get('partype') & 15, parent = ob.ref('parent');
      if ((constrained || (parent && (kind === 5 || kind === 6))) && Array.isArray(saved) && saved[15]) return saved;
      if (constrained) note('"{0}" has constraints, which are not calculated. Its position may differ.', ob.name);
      visiting.add(ob.offset);
      const sum = (a, b) => ob.get(a).map((v, i) => v + ob.get(b)[i]);
      const scale = ob.get('size').map((v, i) => v * (ob.get('dscale')?.[i] ?? 1));
      const turn = multiply(rotation(ob, 'd'), rotation(ob, ''));
      let matrix = multiply(multiply(translation(...sum('loc', 'dloc')), turn), scaling(...scale));
      if (parent) {
        let base = world(parent);
        const bone = kind === 7 && armature(parent)?.get(ob.get('parsubstr'));
        if (bone) base = multiply(multiply(base, bone.matrix), translation(0, bone.length, 0));
        else if (kind === 5 || kind === 6) note('"{0}" is parented to vertices, which is not calculated. Its position may differ.', ob.name);
        matrix = multiply(multiply(base, ob.get('parentinv')), matrix);
      }
      visiting.delete(ob.offset);
      return matrix;
    }, places);

    // ---- モディファイア
    function smoothAngle(modifier) {
      const group = modifier.ref('node_group');
      if (!group || !/^(Smooth by Angle|Auto Smooth)/.test(group.name)) return null;
      const settings = modifier.get('settings')?.ref('properties') || modifier.get('modifier').ref('system_properties');
      for (const p of settings ? settings.get('data').list('group') : []) {
        const at = p.offset + p.struct.fields.get('data').offset + file.struct('IDPropertyData').fields.get('val').offset;
        if (p.get('type') === 2) return file.data.getFloat32(at, true);
        if (p.get('type') === 8) return file.data.getFloat64(at, true);
      }
      return Math.PI / 6;
    }

    function modifiersOf(ob, groupNames, weighted) {
      const list = [], skeleton = (armatureOb, flag) => {
        const bones = armatureOb && armature(armatureOb);
        if (!bones) return;
        if (flag & 4) note('"{0}": the Preserve Volume option of the Armature modifier is not applied.', ob.name);
        if (flag & 2 && !weighted) note('"{0}" is moved by bone envelopes, which are not applied.', ob.name);
        if (!(flag & 1)) return;
        const matrices = [], refresh = () => {
          const into = multiply(invert(world(armatureOb)), world(ob)), back = invert(into);
          groupNames.forEach((name, i) => {
            const bone = bones.get(name);
            matrices[i] = bone?.deforms ? multiply(back, multiply(multiply(bone.matrix, invert(bone.rest)), into)) : null;
          });
        };
        refresh();
        list.push({ type: 'armature', matrices, refresh });
      };
      const modifiers = ob.list('modifiers');
      let angle;
      if ((ob.get('partype') & 15) === 4 && !modifiers.some((m) => m.get('modifier').get('type') === 8)) skeleton(ob.ref('parent'), ob.ref('parent')?.ref('data')?.get('deformflag'));
      for (const m of modifiers) {
        const head = m.get('modifier'), type = head.get('type');
        if (!(head.get('mode') & 1)) continue;
        if (type === 8) skeleton(m.ref('object'), m.get('deformflag'));
        else if (type === 5) {
          const flag = m.get('flag'), other = m.ref('mirror_ob');
          if (flag & 0x700) note('"{0}": the Bisect option of the Mirror modifier is not applied.', ob.name);
          for (const axis of [0, 1, 2]) {
            if (!(flag & (8 << axis))) continue;
            let matrix = null;
            if (other) {
              const into = multiply(invert(world(other)), world(ob));
              matrix = multiply(invert(into), multiply(scaling(...[0, 1, 2].map((a) => (a === axis ? -1 : 1))), into));
            }
            list.push({ type: 'mirror', axis, matrix, merge: !(flag & 128), tolerance: m.get('tolerance'), flipGroups: Boolean(flag & 64), flipU: Boolean(flag & 2), flipV: Boolean(flag & 4) });
          }
        } else if (type === 57 && smoothAngle(m) !== null) angle = smoothAngle(m);
        else note('"{0}": the {1} modifier is not applied.', ob.name, MODIFIERS[type] || `#${type}`);
      }
      return { list, angle };
    }

    // ---- 組み立て
    const objects = [], bones = [], refreshers = []; // refreshers は、ボーンを動かした後に位置と行列を直す手順
    for (const ob of views) {
      const type = ob.get('type'), visible = visibility.get(ob.offset) ?? true;
      const data = ob.ref('data');
      if (type === TYPES.ARMATURE) {
        const found = [...(armature(ob)?.values() || [])], entry = { name: ob.name, visible, matrix: world(ob), lines: boneLines(found), bones: found };
        bones.push(entry);
        refreshers.push(() => { entry.matrix = world(ob); entry.lines = boneLines(found); });
        continue;
      }
      if ([TYPES.CURVE, TYPES.SURFACE, TYPES.TEXT, TYPES.META, TYPES.CURVES].includes(type) && visible) note('"{0}" is not a mesh, so it is not shown.', ob.name);
      if (type === TYPES.EMPTY && ob.ref('dup_group') && visible) note('"{0}" is a collection instance, so it is not shown.', ob.name);
      if (type !== TYPES.MESH) continue;
      if (!data || data.struct.name !== 'Mesh') { note('"{0}" is linked from another .blend file, so it is not shown.', ob.name); continue; }
      const source = mesh(data), groupNames = source.groupNames?.length ? source.groupNames : ob.list('defbase').map((g) => g.get('name'));
      const { list, angle } = modifiersOf(ob, groupNames, Boolean(source.weights));
      const shape = new root.Mesh.Shape(source, list, groupNames, angle ?? source.autoSmoothAngle);
      const slots = (owner) => {
        const block = owner.target('mat'), count = owner.get('totcol');
        return Array.from({ length: count }, (_, i) => {
          const at = i * file.pointerSize;
          const pointer = block && at + file.pointerSize <= block.length && file.pointerAt(block.offset + at), found = pointer && file.find(pointer, block);
          return found ? file.view(found) : null;
        });
      };
      const own = slots(ob), shared = slots(data), bitBlock = ob.target('matbits'), bits = bitBlock ? file.blockBytes(bitBlock) : [];
      const materials = Array.from({ length: Math.max(own.length, shared.length) }, (_, i) => material(bits[i] ? own[i] : shared[i]));
      const object = {
        name: ob.name, visible, matrix: world(ob), shape, materials,
        keys: source.keys?.keys || null, relativeKeys: source.keys?.relative ?? false,
        pinned: ob.get('shapeflag') & 1 ? ob.get('shapenr') - 1 : -1,
      };
      objects.push(object);
      const skins = list.filter((m) => m.type === 'armature');
      refreshers.push((changed) => {
        object.matrix = world(ob);
        for (const skin of skins) skin.refresh();
        if (skins.length) changed.push(object);
      });
    }

    function pose() {
      const changed = [];
      for (const entry of bones) turnBones(entry.bones);
      places.clear(); // ボーンを親にするオブジェクトも動く
      for (const refresh of refreshers) refresh(changed);
      return changed;
    }
    return { version: file.version, objects, bones, notices, pose };
  }

  root.Scene = { read };
})(globalThis);
