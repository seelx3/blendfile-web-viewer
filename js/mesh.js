/*
 * .blend のメッシュを取り出し、シェイプキーとモディファイアをかけて、描ける形にする。
 *
 *   const data = Mesh.read(me)                      // 'ME' のデータブロックから
 *   const shape = new Mesh.Shape(data, modifiers)   // 面のつながりを決める(1回だけ)
 *   shape.evaluate(keyValues)                       // { positions, normals }。キーの値やボーンの行列を変えるたびに呼ぶ
 *
 * 保存形式は版で3通りある: MVert/MLoop/MPoly(〜3.5)、名前つきの CustomData(3.6〜4.5)、
 * AttributeStorage(5.0〜)。項目ごとに新しい形から順に探すので、混ざったファイルも読める。
 * モディファイアは、アバターで使われるミラーとアーマチュアだけを計算する。
 */
(function (root) {
  'use strict';

  // CustomData の種類(DNA_customdata_types.h)と、AttributeStorage の種類(BKE_attribute.hh)
  const CUSTOM = { 0: 'MVert', 2: 'MDeformVert', 3: 'MEdge', 11: 'int', 16: 'MLoopUV', 25: 'MPoly', 26: 'MLoop', 41: 'short2', 48: 'float3', 49: 'float2', 50: 'bool' };
  const STORAGE = { 0: 'bool', 2: 'short2', 3: 'int', 4: 'int2', 6: 'float2', 7: 'float3' };
  const ARRAYS = { bool: [Uint8Array, 1], short2: [Int16Array, 2], int: [Int32Array, 1], int2: [Int32Array, 2], float2: [Float32Array, 2], float3: [Float32Array, 3] };
  const DOMAINS = ['vert', 'edge', 'face', 'corner'];

  // ---- 読み取り

  function typed(file, block, kind, count, single = false) {
    const [Type, width] = ARRAYS[kind], need = (single ? 1 : count) * width * Type.BYTES_PER_ELEMENT;
    if (block.length < need) return null;
    const values = new Type(file.bytes.slice(block.offset, block.offset + need).buffer);
    if (!single) return values;
    const out = new Type(count * width);
    for (let i = 0; i < out.length; i++) out[i] = values[i % width];
    return out;
  }

  /** メッシュの付属データを { domain, name, kind, values } の並びにする。構造体のものは block のまま渡す。 */
  function readAttributes(me, counts) {
    const { file } = me, out = [];
    const storage = me.get('attribute_storage');
    for (const attribute of storage ? storage.array('dna_attributes', storage.get('dna_attributes_num'), 'Attribute') : []) {
      const kind = STORAGE[attribute.get('data_type')], domain = DOMAINS[attribute.get('domain')];
      const holder = kind && domain && attribute.ref('data'), block = holder && holder.target('data');
      if (!block) continue;
      const nameBlock = attribute.target('name'), bytes = nameBlock ? file.blockBytes(nameBlock) : new Uint8Array();
      const name = new TextDecoder().decode(bytes.subarray(0, Math.max(0, bytes.indexOf(0))));
      const single = attribute.get('storage_type') === 1 || Boolean(holder.get('is_single'));
      const values = typed(file, block, kind, counts[domain], single);
      if (values) out.push({ domain, name, kind, values });
    }
    for (const [field, domain] of [['vdata', 'vert'], ['edata', 'edge'], ['pdata', 'face'], ['ldata', 'corner']]) {
      const data = me.get(field);
      for (const layer of data.array('layers', data.get('totlayer'), 'CustomDataLayer')) {
        const block = layer.target('data'), name = layer.get('name');
        const kind = layer.get('type') === 11 || !block ? 'int' : CUSTOM[layer.get('type')];
        if (!block) continue;
        // .edge_verts の種類の番号は版によって違うので、名前で見分ける
        const actual = name === '.edge_verts' ? 'int2' : kind;
        if (!actual) continue;
        const entry = { domain, name: layer.get('type') === 41 ? 'custom_normal' : name, kind: actual, active: layer.get('active_rnd') };
        if (ARRAYS[actual]) entry.values = typed(file, block, actual, counts[domain]);
        else entry.block = block;
        if (entry.values || entry.block) out.push(entry);
      }
    }
    return out;
  }

  /** 構造体の配列から、1項目を抜き出す。 */
  function column(file, block, structName, field, count, Type) {
    const struct = file.struct(structName), info = struct.fields.get(field);
    const n = Math.min(count, Math.floor(block.length / struct.size)), out = new Type(count * info.length);
    for (let i = 0; i < n; i++) {
      const value = file.read(info, block.offset + i * struct.size + info.offset, block);
      if (info.length === 1) out[i] = value; else out.set(value, i * info.length);
    }
    return out;
  }

  function readWeights(file, block, count) {
    const struct = file.struct('MDeformVert'), item = file.struct('MDeformWeight');
    const pointer = struct.fields.get('dw').offset, total = struct.fields.get('totweight').offset;
    const group = item.fields.get('def_nr').offset, weight = item.fields.get('weight').offset;
    const start = new Uint32Array(count + 1), groups = [], weights = [];
    for (let i = 0; i < count; i++) {
      start[i] = groups.length;
      const at = block.offset + i * struct.size;
      if (at + struct.size > block.offset + block.length) continue;
      const n = file.data.getInt32(at + total, true), address = n > 0 && file.pointerAt(at + pointer);
      const source = address && file.find(address, block);
      if (!source) continue;
      for (let j = 0; j < n && (j + 1) * item.size <= source.length; j++) {
        groups.push(file.data.getUint32(source.offset + j * item.size + group, true));
        weights.push(file.data.getFloat32(source.offset + j * item.size + weight, true));
      }
    }
    start[count] = groups.length;
    return { start, groups: Uint32Array.from(groups), weights: Float32Array.from(weights) };
  }

  function readKeys(me, vertexCount) {
    const key = me.ref('key');
    if (!key) return null;
    const views = key.list('block');
    const keys = views.map((k) => {
      const block = k.target('data'), count = k.get('totelem');
      return {
        name: k.get('name'), value: k.get('curval'), muted: Boolean(k.get('flag') & 1), relative: k.get('relative'),
        min: k.get('slidermin'), max: k.get('slidermax'), group: k.get('vgroup'),
        positions: block && count === vertexCount ? typed(me.file, block, 'float3', count) : null,
      };
    });
    if (!keys.length || keys.some((k) => !k.positions)) return null;
    // 基準との差が0の頂点は飛ばせるように、動く頂点だけを控える
    for (const k of keys) {
      const base = (keys[k.relative] || keys[0]).positions, moved = [];
      for (let v = 0; v < vertexCount; v++) {
        const i = v * 3;
        if (k.positions[i] !== base[i] || k.positions[i + 1] !== base[i + 1] || k.positions[i + 2] !== base[i + 2]) moved.push(v);
      }
      k.moved = Uint32Array.from(moved);
      k.delta = new Float32Array(moved.length * 3);
      moved.forEach((v, n) => { for (let a = 0; a < 3; a++) k.delta[n * 3 + a] = k.positions[v * 3 + a] - base[v * 3 + a]; });
    }
    return { keys, relative: key.get('type') === 1 };
  }

  function read(me) {
    const { file } = me;
    const counts = { vert: me.get('totvert'), edge: me.get('totedge'), face: me.get('totpoly'), corner: me.get('totloop') };
    const attributes = readAttributes(me, counts);
    const named = (domain, name, kind) => attributes.find((a) => a.domain === domain && a.name === name && a.kind === kind)?.values;
    const struct = (domain, kind) => attributes.find((a) => a.domain === domain && a.kind === kind && a.block)?.block;
    const verts = struct('vert', 'MVert') || me.target('mvert'), edges = struct('edge', 'MEdge') || me.target('medge');
    const loops = struct('corner', 'MLoop') || me.target('mloop'), polys = struct('face', 'MPoly') || me.target('mpoly');

    const positions = named('vert', 'position', 'float3') || (verts && column(file, verts, 'MVert', 'co', counts.vert, Float32Array)) || new Float32Array(counts.vert * 3);
    const cornerVert = named('corner', '.corner_vert', 'int') || (loops && column(file, loops, 'MLoop', 'v', counts.corner, Int32Array)) || new Int32Array(0);

    const offsetBlock = me.has('poly_offset_indices') && me.target('poly_offset_indices');
    let faceStart = offsetBlock && typed(file, offsetBlock, 'int', counts.face + 1);
    if (!faceStart) {
      faceStart = new Int32Array(counts.face + 1);
      if (polys) {
        faceStart.set(column(file, polys, 'MPoly', 'loopstart', counts.face, Int32Array));
        faceStart[counts.face] = counts.corner;
      }
    }
    const legacyFlag = polys && !offsetBlock ? column(file, polys, 'MPoly', 'flag', counts.face, Uint8Array) : null;
    const faceMaterial = named('face', 'material_index', 'int') || (polys && !offsetBlock ? column(file, polys, 'MPoly', 'mat_nr', counts.face, Int32Array) : new Int32Array(counts.face));
    const faceSharp = named('face', 'sharp_face', 'bool') || (legacyFlag ? legacyFlag.map((f) => (f & 1 ? 0 : 1)) : new Uint8Array(counts.face));

    const edgeVerts = named('edge', '.edge_verts', 'int2');
    let edgeSharp = named('edge', 'sharp_edge', 'bool'), pairs = edgeVerts;
    if (!pairs && edges) {
      const a = column(file, edges, 'MEdge', 'v1', counts.edge, Int32Array), b = column(file, edges, 'MEdge', 'v2', counts.edge, Int32Array);
      pairs = Int32Array.from({ length: counts.edge * 2 }, (_, i) => (i & 1 ? b : a)[i >> 1]);
      edgeSharp ||= column(file, edges, 'MEdge', 'flag', counts.edge, Int32Array).map((f) => (f & 512 ? 1 : 0));
    }
    const sharpEdges = [];
    if (edgeSharp && pairs) for (let e = 0; e < counts.edge; e++) if (edgeSharp[e]) sharpEdges.push([pairs[e * 2], pairs[e * 2 + 1]]);

    // UVマップ。名前がドットで始まるのは内部用
    const uvLayers = attributes.filter((a) => a.domain === 'corner' && !a.name.startsWith('.') && ((a.kind === 'float2' && a.values) || (a.kind === 'MLoopUV' && a.block)));
    const uvs = new Map(uvLayers.map((a) => [a.name, a.values || column(file, a.block, 'MLoopUV', 'uv', counts.corner, Float32Array)]));
    const chosen = me.has('default_uv_map_attribute') && me.target('default_uv_map_attribute');
    let activeUv = chosen ? new TextDecoder().decode(file.blockBytes(chosen)).split('\0')[0] : '';
    if (!uvs.has(activeUv)) activeUv = (uvLayers[uvLayers[0]?.active || 0] || uvLayers[0])?.name;

    // 自動スムーズ(〜4.0)。それ以降の版ではモディファイアになった
    const autoSmooth = file.version < 401 && Boolean(me.get('flag') & 32);
    const weights = struct('vert', 'MDeformVert') || me.target('dvert');
    // 壊れたファイルで範囲の外を読まないようにする
    const sound = cornerVert.every((v) => v >= 0 && v < counts.vert) && faceStart.every((s, i) => s >= 0 && s <= cornerVert.length && (!i || s >= faceStart[i - 1]));
    if (!sound) throw new root.Blend.BlendError('The file is broken or cut off partway.');
    return {
      vertexCount: counts.vert, positions, cornerVert, faceStart, faceMaterial, faceSharp, sharpEdges, uvs, activeUv,
      customNormals: file.version >= 401 || autoSmooth ? named('corner', 'custom_normal', 'short2') : null,
      freeNormals: named('corner', 'custom_normal', 'float3'),
      autoSmoothAngle: autoSmooth ? me.get('smoothresh') : null,
      weights: weights ? readWeights(file, weights, counts.vert) : null,
      groupNames: me.has('vertex_group_names') ? me.list('vertex_group_names').map((g) => g.get('name')) : null,
      keys: readKeys(me, counts.vert),
    };
  }

  // ---- モディファイア

  const flipName = (name) => {
    const swap = { l: 'r', r: 'l', L: 'R', R: 'L', left: 'right', right: 'left', Left: 'Right', Right: 'Left', LEFT: 'RIGHT', RIGHT: 'LEFT' };
    const number = name.match(/\.\d{3}$/)?.[0] || '', body = number ? name.slice(0, -4) : name;
    const hit = body.match(/^(.*[ ._-])([lrLR])$/) || body.match(/^(.*?)(left|right|Left|Right|LEFT|RIGHT)$/);
    if (hit) return hit[1] + swap[hit[2]] + number;
    const head = body.match(/^([lrLR])([ ._-].*)$/) || body.match(/^(left|right|Left|Right|LEFT|RIGHT)(.*)$/);
    return head ? swap[head[1]] + head[2] + number : name;
  };

  /** 1軸ぶんのミラー。面のつながりを作り替え、頂点を動かす手順を返す。 */
  function mirror(mesh, positions, { axis, matrix, merge, tolerance, flipGroups, flipU, flipV, groupNames }) {
    const n = mesh.vertexCount, target = new Int32Array(n), merged = [], copied = [];
    const M = matrix, reflect = (p, i, out, o) => {
      const x = p[i], y = p[i + 1], z = p[i + 2];
      for (let a = 0; a < 3; a++) out[o + a] = M ? M[a] * x + M[4 + a] * y + M[8 + a] * z + M[12 + a] : (a === axis ? -p[i + a] : p[i + a]);
    };
    const q = [0, 0, 0];
    for (let v = 0; v < n; v++) {
      reflect(positions, v * 3, q, 0);
      const d = (q[0] - positions[v * 3]) ** 2 + (q[1] - positions[v * 3 + 1]) ** 2 + (q[2] - positions[v * 3 + 2]) ** 2;
      if (merge && d <= tolerance * tolerance) { target[v] = v; merged.push(v); }
      else { target[v] = n + copied.length; copied.push(v); }
    }
    const corners = mesh.cornerVert.length, faces = mesh.faceStart.length - 1;
    const double = (values) => { const out = new values.constructor(values.length * 2); out.set(values); out.set(values, values.length); return out; };
    const cornerVert = double(mesh.cornerVert), faceStart = new Int32Array(faces * 2 + 1), source = new Int32Array(corners);
    faceStart.set(mesh.faceStart);
    for (let f = 0; f < faces; f++) {
      const s = mesh.faceStart[f], e = mesh.faceStart[f + 1];
      faceStart[faces + f + 1] = corners + e;
      // 裏返るので、最初の角はそのままにして残りを逆順にする
      for (let c = s; c < e; c++) {
        source[c] = c === s ? s : e - (c - s);
        cornerVert[corners + c] = target[mesh.cornerVert[source[c]]];
      }
    }
    const uvs = new Map([...mesh.uvs].map(([name, uv]) => {
      const out = double(uv);
      for (let c = 0; c < corners; c++) {
        const u = uv[source[c] * 2], v = uv[source[c] * 2 + 1];
        out[(corners + c) * 2] = flipU ? 1 - u : u;
        out[(corners + c) * 2 + 1] = flipV ? 1 - v : v;
      }
      return [name, out];
    }));
    let weights = mesh.weights;
    if (weights) {
      const names = groupNames || [], flipped = names.map((name) => { const i = flipGroups ? names.indexOf(flipName(name)) : -1; return i; });
      const start = [...weights.start], groups = [...weights.groups], values = [...weights.weights];
      for (const v of copied) {
        for (let i = weights.start[v]; i < weights.start[v + 1]; i++) {
          const g = weights.groups[i];
          groups.push(flipped[g] >= 0 ? flipped[g] : g);
          values.push(weights.weights[i]);
        }
        start.push(groups.length);
      }
      weights = { start: Uint32Array.from(start), groups: Uint32Array.from(groups), weights: Float32Array.from(values) };
    }
    const next = {
      ...mesh, vertexCount: n + copied.length, cornerVert, faceStart, uvs, weights,
      faceMaterial: double(mesh.faceMaterial), faceSharp: double(mesh.faceSharp),
      sharpEdges: mesh.sharpEdges.concat(mesh.sharpEdges.map(([a, b]) => [target[a], target[b]])),
      // 左右で向きの基準が変わるので、カスタム法線は使わず左右対称に計算し直す
      customNormals: null, freeNormals: null,
      origin: Int32Array.from({ length: n + copied.length }, (_, v) => { const from = v < n ? v : copied[v - n]; return mesh.origin ? mesh.origin[from] : from; }),
      side: Uint8Array.from({ length: n + copied.length }, (_, v) => (v < n ? mesh.side?.[v] || 0 : (mesh.side?.[copied[v - n]] || 0) * 2 + 1)),
    };
    const move = (p) => {
      const out = new Float32Array(next.vertexCount * 3);
      out.set(p);
      for (let i = 0; i < copied.length; i++) reflect(p, copied[i] * 3, out, (n + i) * 3);
      for (const v of merged) {
        reflect(p, v * 3, q, 0);
        for (let a = 0; a < 3; a++) out[v * 3 + a] = (p[v * 3 + a] + q[a]) / 2;
      }
      return out;
    };
    return { mesh: next, move };
  }

  /** ボーンの行列で頂点を動かす。matrices は頂点グループの番号ごとの行列(ボーンでなければ null)。中身は後から書き換わる。 */
  function deform(mesh, matrices) {
    const { start, groups, weights } = mesh.weights;
    return (p) => {
      const out = Float32Array.from(p);
      for (let v = 0; v < mesh.vertexCount; v++) {
        const x = p[v * 3], y = p[v * 3 + 1], z = p[v * 3 + 2];
        let total = 0, sx = 0, sy = 0, sz = 0;
        for (let i = start[v]; i < start[v + 1]; i++) {
          const m = matrices[groups[i]], w = weights[i];
          if (!m || !w) continue;
          total += w;
          sx += w * (m[0] * x + m[4] * y + m[8] * z + m[12]);
          sy += w * (m[1] * x + m[5] * y + m[9] * z + m[13]);
          sz += w * (m[2] * x + m[6] * y + m[10] * z + m[14]);
        }
        if (total > 1e-4) { out[v * 3] = sx / total; out[v * 3 + 1] = sy / total; out[v * 3 + 2] = sz / total; }
      }
      return out;
    };
  }

  // ---- 法線

  function faceNormals(mesh, p) {
    const faces = mesh.faceStart.length - 1, out = new Float32Array(faces * 3), { cornerVert, faceStart } = mesh;
    for (let f = 0; f < faces; f++) {
      let x = 0, y = 0, z = 0;
      for (let c = faceStart[f], e = faceStart[f + 1], b = e - 1; c < e; b = c++) {
        const i = cornerVert[b] * 3, j = cornerVert[c] * 3;
        x += (p[i + 1] - p[j + 1]) * (p[i + 2] + p[j + 2]);
        y += (p[i + 2] - p[j + 2]) * (p[i] + p[j]);
        z += (p[i] - p[j]) * (p[i + 1] + p[j + 1]);
      }
      const l = Math.hypot(x, y, z);
      if (l) { out[f * 3] = x / l; out[f * 3 + 1] = y / l; out[f * 3 + 2] = z / l; } else out[f * 3 + 2] = 1;
    }
    return out;
  }

  /**
   * 頂点のまわりで、なめらかにつながる角の並び(扇)を作る。
   * list[start[i]..start[i+1]] が1つの扇で、先頭の角の辺がカスタム法線の角度の基準になる。
   */
  function buildFans(mesh, angle, p) {
    const { cornerVert, faceStart, faceSharp, vertexCount: n } = mesh, corners = cornerVert.length;
    const prev = new Int32Array(corners), next = new Int32Array(corners), face = new Int32Array(corners);
    for (let f = 0; f + 1 < faceStart.length; f++) {
      for (let c = faceStart[f], e = faceStart[f + 1]; c < e; c++) {
        face[c] = f;
        prev[c] = c === faceStart[f] ? e - 1 : c - 1;
        next[c] = c === e - 1 ? faceStart[f] : c + 1;
      }
    }
    const pair = (a, b) => Math.min(a, b) * n + Math.max(a, b);
    const sharp = new Set(mesh.sharpEdges.map(([a, b]) => pair(a, b)));
    // 辺ごとに、それを使う角を集める。ちょうど2枚の面が逆向きに使う辺だけがなめらかになれる
    const first = new Map(), across = new Int32Array(corners).fill(-1), used = new Map();
    for (let c = 0; c < corners; c++) {
      const key = pair(cornerVert[c], cornerVert[next[c]]), count = (used.get(key) || 0) + 1;
      used.set(key, count);
      if (count === 1) first.set(key, c);
      else {
        const other = first.get(key);
        if (count === 2 && cornerVert[other] !== cornerVert[c]) { across[c] = other; across[other] = c; }
        else if (across[other] >= 0) { across[across[other]] = -1; across[other] = -1; }
      }
    }
    const normals = angle === null ? null : faceNormals(mesh, p), limit = angle === null ? 0 : Math.cos(angle);
    for (let c = 0; c < corners; c++) {
      const other = across[c];
      if (other < 0) continue;
      const f = face[c] * 3, g = face[other] * 3;
      if (faceSharp[face[c]] || faceSharp[face[other]] || sharp.has(pair(cornerVert[c], cornerVert[next[c]]))
        || (normals && normals[f] * normals[g] + normals[f + 1] * normals[g + 1] + normals[f + 2] * normals[g + 2] < limit)) across[c] = across[other] = -1;
    }
    // 角 c から前の辺を越えた先は、その辺を自分の辺に持つ角
    const list = new Int32Array(corners), start = [], cyclic = [], done = new Uint8Array(corners);
    let at = 0;
    const walk = (c) => {
      start.push(at);
      const from = c;
      let closed = false;
      do {
        done[c] = 1;
        list[at++] = c;
        const over = across[prev[c]];
        closed = over === from;
        c = over;
      } while (c >= 0 && !done[c]);
      cyclic.push(closed);
    };
    for (let c = 0; c < corners; c++) if (across[c] < 0 && !done[c]) walk(c);
    for (let c = 0; c < corners; c++) if (!done[c]) walk(c);
    start.push(at);
    return { list, start, cyclic, prev, next, face };
  }

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return l ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, 0]; };
  const arc = (x) => Math.acos(Math.max(-1, Math.min(1, x)));

  /** 頂点の動いた面に 1 を立てる。1つも動いていなければ null。 */
  function movedFaces({ cornerVert, faceStart, vertexCount }, before, after) {
    const verts = new Uint8Array(vertexCount), faces = new Uint8Array(faceStart.length - 1);
    let any = false;
    for (let v = 0; v < vertexCount; v++) {
      const i = v * 3;
      if (before[i] !== after[i] || before[i + 1] !== after[i + 1] || before[i + 2] !== after[i + 2]) { verts[v] = 1; any = true; }
    }
    if (!any) return null;
    for (let f = 0; f < faces.length; f++) for (let c = faceStart[f]; c < faceStart[f + 1]; c++) if (verts[cornerVert[c]]) { faces[f] = 1; break; }
    return faces;
  }

  /** previous は前回の結果。渡すと、動いた面にかかる扇だけを計算し直す(扇の計算がいちばん重い)。 */
  function cornerNormals(mesh, fans, p, previous) {
    const moved = previous && movedFaces(mesh, previous.positions, p);
    if (previous && !moved) return previous.normals;
    const flat = faceNormals(mesh, p), { cornerVert, customNormals: custom } = mesh;
    const out = previous ? Float32Array.from(previous.normals) : new Float32Array(cornerVert.length * 3);
    const still = (s, e) => { for (let k = s; k < e; k++) if (moved[fans.face[fans.list[k]]]) return false; return true; };
    const edge = (from, to) => unit([p[to * 3] - p[from * 3], p[to * 3 + 1] - p[from * 3 + 1], p[to * 3 + 2] - p[from * 3 + 2]]);
    for (let i = 0; i + 1 < fans.start.length; i++) {
      const s = fans.start[i], e = fans.start[i + 1], v = cornerVert[fans.list[s]];
      if (previous && still(s, e)) continue;
      const last = fans.list[e - 1], needSpace = custom && (() => {
        for (let k = s; k < e; k++) if (custom[fans.list[k] * 2] || custom[fans.list[k] * 2 + 1]) return true;
        return false;
      })();
      let normal = [0, 0, 0], reference, other;
      const edges = [];
      // 面の角度で重みをつけて平均する
      for (let k = s; k < e; k++) {
        const c = fans.list[k], f = fans.face[c] * 3;
        const a = other && k > s ? other : edge(v, cornerVert[fans.next[c]]), b = edge(v, cornerVert[fans.prev[c]]);
        if (k === s) { reference = a; edges.push(a); }
        other = b;
        edges.push(b);
        const w = arc(dot(a, b));
        normal[0] += flat[f] * w; normal[1] += flat[f + 1] * w; normal[2] += flat[f + 2] * w;
      }
      if (e - s === 1) { const f = fans.face[last] * 3; normal = [flat[f], flat[f + 1], flat[f + 2]]; }
      else {
        normal = unit(normal);
        if (!normal[0] && !normal[1] && !normal[2]) { const f = fans.face[fans.list[s]] * 3; normal = [flat[f], flat[f + 1], flat[f + 2]]; }
      }
      const space = needSpace && normalSpace(normal, reference, other, e - s > 1 ? edges : null);
      // Blender は、扇の中のカスタム値を平均してから使う
      let applied = normal;
      if (space) {
        let x = 0, y = 0;
        for (let k = s; k < e; k++) { x += custom[fans.list[k] * 2]; y += custom[fans.list[k] * 2 + 1]; }
        applied = space(Math.trunc(x / (e - s)), Math.trunc(y / (e - s)));
      }
      for (let k = s; k < e; k++) out.set(applied, fans.list[k] * 3);
    }
    if (mesh.freeNormals) out.set(mesh.freeNormals);
    return out;
  }

  /** カスタム法線は、自動計算の法線からの2つの角度で保存されている(Blender の CornerNormalSpace と同じ計算)。 */
  function normalSpace(normal, reference, other, edges) {
    const dr = dot(reference, normal), dother = dot(other, normal);
    if (Math.abs(dr) >= 0.9999 || Math.abs(dother) >= 0.9999) return null;
    const alpha = edges ? edges.reduce((sum, d) => sum + arc(dot(d, normal)), 0) / edges.length : (arc(dr) + arc(dother)) / 2;
    const flatten = (d, along) => unit([d[0] - normal[0] * along, d[1] - normal[1] * along, d[2] - normal[2] * along]);
    const x = flatten(reference, dr), o = flatten(other, dother);
    const y = unit([normal[1] * x[2] - normal[2] * x[1], normal[2] * x[0] - normal[0] * x[2], normal[0] * x[1] - normal[1] * x[0]]);
    const along = dot(x, o), full = Math.PI * 2;
    const beta = along < 0.9999 ? (dot(y, o) < 0 ? full - arc(along) : arc(along)) : full;
    return (a, b) => {
      if (!a && !b) return normal;
      const fa = a / 32767, fb = b / 32767, t = (fa > 0 ? alpha : full - alpha) * fa, u = (fb > 0 ? beta : full - beta) * fb;
      const sin = Math.sin(t), cos = Math.cos(t), sx = sin * Math.cos(u), sy = sin * Math.sin(u);
      return [0, 1, 2].map((i) => normal[i] * cos + x[i] * sx + y[i] * sy);
    };
  }

  // ---- 描ける形へ

  /** 面を三角形に分ける。返すのは角の番号で、マテリアルの番号ごとにまとめる。 */
  function triangulate(mesh, p) {
    const buckets = new Map(), { cornerVert, faceStart } = mesh, normals = faceNormals(mesh, p);
    const at = (c, n) => {
      // 面をいちばん広く見える向きで平面に投げる
      const i = cornerVert[c] * 3, ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
      if (az >= ax && az >= ay) return n[2] > 0 ? [p[i], p[i + 1]] : [p[i + 1], p[i]];
      if (ax >= ay) return n[0] > 0 ? [p[i + 1], p[i + 2]] : [p[i + 2], p[i + 1]];
      return n[1] > 0 ? [p[i + 2], p[i]] : [p[i], p[i + 2]];
    };
    const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    for (let f = 0; f + 1 < faceStart.length; f++) {
      const s = faceStart[f], size = faceStart[f + 1] - s, material = mesh.faceMaterial[f];
      if (size < 3) continue;
      if (!buckets.has(material)) buckets.set(material, []);
      const out = buckets.get(material);
      if (size === 3) { out.push(s, s + 1, s + 2); continue; }
      const n = [normals[f * 3], normals[f * 3 + 1], normals[f * 3 + 2]];
      const rest = Array.from({ length: size }, (_, i) => ({ c: s + i, q: at(s + i, n) }));
      if (size === 4) {
        const [a, b, c, d] = rest.map((r) => r.q);
        // 凹んだ四角形は、凹みを通る対角線で分ける
        if (cross(a, b, c) > 0 && cross(a, c, d) > 0) out.push(s, s + 1, s + 2, s, s + 2, s + 3);
        else out.push(s, s + 1, s + 3, s + 1, s + 2, s + 3);
        continue;
      }
      while (rest.length > 3) {
        let ear = rest.findIndex((r, i) => {
          const a = rest[(i + rest.length - 1) % rest.length], b = rest[(i + 1) % rest.length];
          if (cross(a.q, r.q, b.q) <= 0) return false;
          return !rest.some((t) => t !== a && t !== r && t !== b && cross(a.q, r.q, t.q) >= 0 && cross(r.q, b.q, t.q) >= 0 && cross(b.q, a.q, t.q) >= 0);
        });
        if (ear < 0) ear = 1; // つぶれた面など。欠けさせずに分ける
        const a = rest[(ear + rest.length - 1) % rest.length], b = rest[(ear + 1) % rest.length];
        out.push(a.c, rest[ear].c, b.c);
        rest.splice(ear, 1);
      }
      out.push(rest[0].c, rest[1].c, rest[2].c);
    }
    const groups = [], corners = [];
    for (const [material, list] of [...buckets].sort((a, b) => a[0] - b[0])) {
      groups.push({ material, start: corners.length, count: list.length });
      for (const c of list) corners.push(c);
    }
    return { corners: Uint32Array.from(corners), groups };
  }

  class Shape {
    /**
     * modifiers は { type: 'mirror', ... } と { type: 'armature', matrices } の並び。
     * angle は「自動スムーズ」の角度(ラジアン)。無ければ null。
     */
    constructor(data, modifiers = [], groupNames = data.groupNames || [], angle = data.autoSmoothAngle) {
      this.data = data;
      this.groupNames = groupNames;
      this.steps = [];
      let mesh = data, p = this.applyKeys(data.keys?.keys.map((k) => k.value));
      this.rest = data.keys?.keys[0].positions || data.positions; // シェイプキーとボーンで動かす前の、すべての頂点の位置
      this.pulls = new Set(data.keys?.keys.map((k) => this.groupNames.indexOf(k.group))); // 動きに関わる頂点グループの番号
      for (const modifier of modifiers) {
        let step = null;
        if (modifier.type === 'mirror') {
          const result = mirror(mesh, p, { ...modifier, groupNames });
          mesh = result.mesh;
          step = result.move;
          this.rest = step(this.rest);
        } else if (mesh.weights) {
          step = deform(mesh, modifier.matrices);
          modifier.matrices.forEach((m, group) => { if (m) this.pulls.add(group); });
        }
        if (step) { this.steps.push(step); p = step(p); }
      }
      this.mesh = mesh;
      this.fans = buildFans(mesh, angle ?? null, p);
      Object.assign(this, triangulate(mesh, p));
    }

    /** pinned は「シェイプキーをロック」で1つだけ表示しているキーの番号。 */
    applyKeys(values, pinned = -1) {
      const { keys: set, positions, weights } = this.data;
      if (!set) return positions;
      const { keys, relative } = set;
      if (pinned >= 0 && keys[pinned]) return keys[pinned].positions;
      const out = Float32Array.from(keys[0].positions);
      if (!relative) return out;
      keys.forEach((k, index) => {
        const value = values[index];
        if (!index || k.muted || !value) return;
        const group = k.group ? this.groupNames.indexOf(k.group) : -1;
        for (let n = 0; n < k.moved.length; n++) {
          const v = k.moved[n];
          let w = value;
          if (group >= 0) {
            let mask = 0;
            if (weights) for (let i = weights.start[v]; i < weights.start[v + 1]; i++) if (weights.groups[i] === group) mask = weights.weights[i];
            w *= mask;
          }
          for (let a = 0; a < 3; a++) out[v * 3 + a] += k.delta[n * 3 + a] * w;
        }
      });
      return out;
    }

    /**
     * 頂点ごとの番号。別々の頂点でも、同じ位置にあり、いつも一緒に動くものは同じ番号にする(継ぎ目で分かれた頂点など)。
     * 閉じた唇のように、今は重なっていても、シェイプキーやボーンで離れるものは分ける。
     */
    twins() {
      const { mesh, rest, pulls } = this, { weights } = mesh, count = mesh.vertexCount, round = (v) => Math.round(v * 1e5);
      const signs = Array.from({ length: count }, (_, v) => {
        const sign = `${rest[v * 3]},${rest[v * 3 + 1]},${rest[v * 3 + 2]}`;
        const pull = [];
        if (weights) for (let i = weights.start[v]; i < weights.start[v + 1]; i++) if (pulls.has(weights.groups[i]) && weights.weights[i] >= 0.0005) pull.push(`${weights.groups[i]}:${weights.weights[i].toFixed(3)}`);
        return pull.length ? `${sign}/${pull.sort()}` : sign;
      });
      const seen = new Map();
      for (const sign of signs) seen.set(sign, (seen.get(sign) || 0) + 1);
      // シェイプキーの動きは、重なっている頂点の分だけ比べる。数が多いので、文字にせず2つの数にまとめる
      const pairs = new Map(), first = new Int32Array(count), second = new Int32Array(count);
      signs.forEach((sign, v) => { if (seen.get(sign) > 1) { const from = mesh.origin ? mesh.origin[v] : v; if (pairs.has(from)) pairs.get(from).push(v); else pairs.set(from, [v]); } });
      this.data.keys?.keys.forEach(({ moved, delta }, index) => {
        for (let n = 0; n < moved.length; n++) {
          const list = pairs.get(moved[n]), x = round(delta[n * 3]), y = round(delta[n * 3 + 1]), z = round(delta[n * 3 + 2]);
          if (!list || (!x && !y && !z)) continue;
          for (const v of list) {
            // ミラーの写しは逆へ動くので、元の側とは分ける
            for (const part of [index, x, y, z, mesh.side ? mesh.side[v] : 0]) {
              first[v] = Math.imul(first[v] ^ part, 0x01000193) + 1;
              second[v] = Math.imul(second[v] + part, 0x5bd1e995) ^ (second[v] >>> 15);
            }
          }
        }
      });
      const numbers = new Map();
      return Uint32Array.from(signs, (sign, v) => {
        const all = `${sign}|${first[v]}|${second[v]}`;
        if (!numbers.has(all)) numbers.set(all, numbers.size);
        return numbers.get(all);
      });
    }

    evaluate(values, pinned) {
      let positions = this.applyKeys(values, pinned);
      for (const step of this.steps) positions = step(positions);
      this.last = { positions, normals: cornerNormals(this.mesh, this.fans, positions, this.last) };
      return this.last;
    }
  }

  root.Mesh = { read, Shape };
})(globalThis);
