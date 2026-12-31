/* 頂点が重なる所で、輪郭線の向きを確かめる。 node tests/toon.js */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

globalThis.window = globalThis;
for (const name of ['vendor/three.js', 'js/mesh.js', 'js/toon.js']) (0, eval)(`${fs.readFileSync(path.join(__dirname, '..', name), 'utf8')}\n;${name === 'vendor/three.js' ? 'globalThis.THREE = THREE;' : ''}`);

// 正面を向いた2枚の板。上の板の下の辺(頂点 0, 1)と、下の板の上の辺(頂点 6, 7)が重なっている。奥へ少し曲げて、向きを変えてある
const POSITIONS = [0, 0, 0, 1, 0, 0, 1, 1, 1, 0, 1, 1, 0, -1, 1, 1, -1, 1, 1, 0, 0, 0, 0, 0];
const UP = Math.SQRT1_2;

function shape({ moves = {}, weights = null, modifiers = [], groupNames = [] }) {
  const base = Float32Array.from(POSITIONS), moved = Uint32Array.from(Object.keys(moves), Number);
  const keys = [
    { positions: base, moved: new Uint32Array(0), delta: new Float32Array(0), value: 0 },
    { positions: base, moved, delta: Float32Array.from(Object.values(moves).flat()), value: 0 },
  ];
  return new Mesh.Shape({
    vertexCount: 8, positions: base, cornerVert: Int32Array.from([0, 1, 2, 3, 4, 5, 6, 7]), faceStart: Int32Array.from([0, 4, 8]),
    faceMaterial: new Int32Array(2), faceSharp: new Uint8Array(2), sharpEdges: [], uvs: new Map(), customNormals: null, freeNormals: null,
    weights, keys: { keys, relative: true }, groupNames,
  }, modifiers, groupNames, null);
}
const together = (one, a, b) => { const twins = one.twins(); return twins[a] === twins[b]; };
/** 頂点 v の、輪郭線の向き。 */
function way(one, v, value) {
  const { positions } = one.evaluate([0, value]), at = Array.from(one.corners, (c) => one.mesh.cornerVert[c]), twins = one.twins();
  const out = Toon.outward(Float32Array.from(at.flatMap((n) => [...positions.subarray(n * 3, n * 3 + 3)])), at.map((n) => twins[n]));
  return [...out.subarray(at.indexOf(v) * 3, at.indexOf(v) * 3 + 3)];
}
const near = (actual, expected) => actual.forEach((n, i) => assert(Math.abs(n - expected[i]) < 1e-5, `${actual} ≠ ${expected}`));

{ // 継ぎ目。いつも一緒に動くなら平均の向きにして、線を切らない
  for (const moves of [{}, { 0: [0, 0, 1], 1: [0, 0, 1], 6: [0, 0, 1], 7: [0, 0, 1] }]) {
    const seam = shape({ moves });
    assert(together(seam, 0, 7) && together(seam, 1, 6) && !together(seam, 0, 1));
    near(way(seam, 0, 0).slice(0, 2), [0, 0]);
  }
}
{ // 閉じた唇。シェイプキーで離れるなら、閉じている間も別々にして、開いたときに縁の線を出す
  const lips = shape({ moves: { 6: [0, -0.5, 0], 7: [0, -0.5, 0] } });
  assert(!together(lips, 0, 7) && !together(lips, 1, 6));
  for (const v of [0, 7]) assert(Math.abs(way(lips, v, 0)[1]) > UP - 1e-5 && way(lips, 0, 1)[1] * way(lips, 7, 1)[1] < 0);
}
{ // ボーンだけで離れるときも同じ。動きに関わらない頂点グループの違いは見ない
  const weights = { start: Uint32Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8]), groups: Uint32Array.from([0, 0, 0, 0, 1, 1, 1, 1]), weights: new Float32Array(8).fill(1) };
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], rig = (matrices) => shape({ weights, groupNames: ['頭', '顎'], modifiers: [{ type: 'armature', matrices }] });
  assert(!together(rig([identity, identity]), 0, 7));
  assert(together(rig([null, null]), 0, 7));
}
{ // ミラー。写しの側でも、継ぎ目はつなぎ、唇は分ける
  const modifiers = [{ type: 'mirror', axis: 0, matrix: null, merge: true, tolerance: 0.001 }];
  const pair = shape({ modifiers }), find = (from) => { for (let v = 8; v < pair.mesh.vertexCount; v++) if (pair.mesh.origin[v] === from) return v; return -1; };
  assert(together(pair, 0, 7) && together(pair, find(1), find(6)));
  const lips = shape({ moves: { 6: [0, -0.5, 0], 7: [0, -0.5, 0] }, modifiers });
  assert(!together(lips, find(1), find(6)) && !together(lips, 1, find(1)));
  assert.equal(pair.rest.length, pair.mesh.vertexCount * 3);
}
console.log('OK');
