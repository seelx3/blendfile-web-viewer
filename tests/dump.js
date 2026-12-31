/* 読み取った結果を JSON で出す。compare.py から呼ぶ。 node tests/dump.js <.blend> [ボーンの回転。{ アーマチュア: { ボーン: [x, y, z] } }] */
const fs = require('node:fs');

globalThis.fzstd = require('../vendor/fzstd.js');
for (const name of ['blend', 'mesh', 'scene']) require(`../js/${name}.js`);

(async () => {
  const { buffer, byteOffset, length } = fs.readFileSync(process.argv[2]);
  const scene = Scene.read(await Blend.parse(buffer.slice(byteOffset, byteOffset + length)));
  const objects = {}, turns = JSON.parse(process.argv[3] || '{}');
  if (process.argv[3]) {
    for (const o of scene.objects) o.shape.evaluate(o.keys?.map((k) => k.value), o.pinned); // 画面と同じく、前の形があるところから動かす
    for (const { name, bones } of scene.bones) for (const bone of bones) bone.turn = turns[name]?.[bone.name] || bone.turn;
    scene.pose();
  }
  for (const o of scene.objects) {
    const { positions: p, normals } = o.shape.evaluate(o.keys?.map((k) => k.value), o.pinned), m = o.matrix, world = [];
    for (let i = 0; i < p.length; i += 3) for (let a = 0; a < 3; a++) world.push(m[a] * p[i] + m[4 + a] * p[i + 1] + m[8 + a] * p[i + 2] + m[12 + a]);
    objects[o.name] = { visible: o.visible, positions: world, normals: Array.from(normals), materials: o.materials };
  }
  fs.writeSync(1, JSON.stringify({ version: scene.version, notices: scene.notices, objects }, (key, value) => (key === 'bytes' && value ? value.length : value)));
})();
