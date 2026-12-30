/* シェイプキーのまとめ方と、値の JSON の読み書きを確かめる。 node tests/keys.js */
const assert = require('node:assert/strict');
require('../js/keys.js');

const key = (name, value = 0, min = -1, max = 1, muted = false) => ({ name, value: Math.fround(value), min: Math.fround(min), max: Math.fround(max), muted });
const object = (name, keys, pinned = -1) => ({ name, relativeKeys: true, pinned, keys: [key('Basis'), ...keys] });
const names = (items) => items.map((item) => item.name);
const model = () => [
  object('頭', [key('目'), key('頬', 0.35), key('無効', 0.5, 0, 1, true), key('一部だけ無効', 0.1, 0, 1, true)]),
  object('瞳', [key('目', 0, -0.3, 1.5), key('目 '), key('一部だけ無効')]),
  object('固定', [key('目', 0.9), key('固定だけ', 0.2)], 0),
  { name: 'キーなし', keys: null, relativeKeys: false, pinned: -1 },
];
const refuse = (text, message) => assert.throws(() => Keys.parse(text), (e) => e instanceof Keys.ValuesError && e.message.includes(message));

{ // まとめ方。名前が完全に同じものだけをまとめ、範囲は最小と最大に合わせる
  const objects = model(), items = Keys.byName(objects), eye = items[0];
  assert.deepEqual(names(items), ['目', '頬', '無効', '一部だけ無効', '目 ', '固定だけ']);
  assert.deepEqual(names(items.filter((item) => !item.shown)), ['無効', '固定だけ']);
  assert.deepEqual([eye.min, eye.max, eye.uses.length], [-1, 1.5, 2]); // 固定されたメッシュは数えない
  assert.deepEqual(Keys.locked(objects).map((o) => o.name), ['固定']);
  assert.deepEqual(Keys.byMesh(objects).map((set) => names(set.items)), [['目', '頬'], ['目', '目 ', '一部だけ無効']]);
  Keys.set(eye, 9);
  assert.deepEqual(eye.uses.map((use) => use.key.value), [1.5, 1.5]);
  assert(Keys.changed(eye) && !Keys.differs(eye));
  eye.uses[1].key.value = 0.2;
  assert(Keys.differs(eye));
  Keys.reset(eye);
  assert(!Keys.changed(eye) && !Keys.differs(eye));
}

{ // 同じメッシュを使うオブジェクトは1つにまとめる
  const [first] = model(), second = { ...first, name: '複製' };
  assert.equal(Keys.byName([first, second])[0].uses.length, 1);
}

{ // 書き出し。初期値のままの項目も含め、単精度の端数は出さない
  const items = Keys.byName(model());
  assert.deepEqual(JSON.parse(Keys.write('顔.blend', items)), {
    format: 'blend-shape-values', version: 1, file: '顔.blend',
    values: { 目: 0, 頬: 0.35, 無効: 0.5, 一部だけ無効: 0, '目 ': 0, 固定だけ: 0.2 },
  });
}

{ // 書き出した値を読み込むと、同じ値になる。変わった名前も通る
  const objects = [object('頭', [key('目', -0.42), key('__proto__', 0.7)])], text = Keys.write('a.blend', Keys.byName(objects));
  const other = Keys.byName([object('頭', [key('目'), key('__proto__')])]);
  assert.deepEqual(Keys.apply(other, Keys.parse(`\uFEFF${text}\n`)), { applied: 2, unknown: [], limited: [], kept: [] });
  assert.equal(Keys.write('a.blend', other), text);
}

{ // 反映できなかったものを知らせる
  const items = Keys.byName(model());
  const result = Keys.apply(items, new Map([['目', 5], ['頬', -0.2], ['鼻', 1], ['constructor', 1]]));
  assert.deepEqual(result, { applied: 2, unknown: ['鼻', 'constructor'], limited: ['目'], kept: ['一部だけ無効', '目 '] });
  assert.deepEqual([Keys.value(items[0]), Keys.value(items[1])], [1.5, -0.2]);
}

{ // 候補の控え。食い違いも残り、控えに無い項目は初期値に戻る
  const items = Keys.byName(model());
  items[0].uses[1].key.value = 0.6;
  Keys.set(items[1], -0.5);
  const saved = JSON.parse(JSON.stringify(Keys.snapshot(items)));
  assert(Keys.matches(items, saved) && !Keys.matches(items, { values: {} }));
  Keys.restore(items, { values: {} });
  assert(items.every((item) => !Keys.changed(item)));
  Keys.restore(items, saved);
  assert.deepEqual([...items[0].uses.map((use) => use.key.value), Keys.value(items[1])], [0, 0.6, -0.5]);
  // 今のモデルに無い名前の値は、書き直しても残る
  const merged = Keys.snapshot(items, { values: { 鼻: 0.3, 頬: 1 }, mixed: { 頬: { 頭: 1 }, 鼻: { 頭: 0.3 } } });
  assert.deepEqual([merged.values.鼻, merged.values.頬, Object.keys(merged.mixed)], [0.3, -0.5, ['鼻', '目']]);
  delete saved.values.頬;
  Keys.restore(items, saved);
  assert.equal(Keys.value(items[1]), 0.35);
}

refuse('{"format":"blend-shape-values","ver', 'not JSON');
for (const text of ['null', '3', '[]', '{"目":1}']) refuse(text, 'not a set');
refuse('{"format":"blend-shape-values","version":2,"values":{}}', 'version');
refuse('{"format":"blend-shape-values","version":1,"values":[1]}', 'no shape key values');
refuse('{"format":"blend-shape-values","version":1,"values":{"目":"0.5"}}', 'not a number');
refuse('{"format":"blend-shape-values","version":1,"values":{"目":1e999}}', 'not a number');
console.log('OK');
