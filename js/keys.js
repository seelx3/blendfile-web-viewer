/*
 * シェイプキーを名前でまとめ、値を JSON と行き来させる。画面には触らない。
 *
 *   const items = Keys.byName(scene.objects)   // 同じ名前のキーを1つにまとめた並び
 *   const sets = Keys.byMesh(scene.objects)    // メッシュごとの並び。[{ objects, items }]
 *   Keys.write(fileName, items)                // JSON の文字列
 *   Keys.apply(items, Keys.parse(text))        // 読み込んで反映する。戻り値は、反映できなかった名前
 *
 *   Keys.restore(items, Keys.snapshot(items))  // 候補の比較用。メッシュごとの食い違いも残る
 *
 * item は { name, min, max, shown, uses: [{ key, objects }] }。shown が false のものは、Blender で
 * 無効にしたキーなどで、動かしても形が変わらない。画面には出さないが、書き出しには含める。
 */
(function (root) {
  'use strict';

  const FORMAT = 'blend-shape-values', VERSION = 1;

  class ValuesError extends Error {
    constructor(message, ...values) { super(message); this.values = values; }
  }

  /** .blend の値は単精度なので、0.35 が 0.3499999940395355 になる。比べる前と書き出す前に丸める。 */
  const round = (value) => Math.round(value * 1e4) / 1e4 || 0; // || 0 は -0 を避けるため

  function item(name, uses, shown) {
    const mins = uses.map(({ key }) => key.min), maxes = uses.map(({ key }) => key.max);
    return { name, uses, shown, min: round(Math.min(...mins)), max: round(Math.max(...maxes)) };
  }

  /** 同じメッシュを使うオブジェクトはシェイプキーも共有するので、キーの組ごとに1つにまとめる。 */
  function keySets(objects) {
    const sets = new Map();
    for (const object of objects) {
      if (!object.relativeKeys || object.keys.length < 2) continue;
      if (!sets.has(object.keys)) sets.set(object.keys, []);
      sets.get(object.keys).push(object);
    }
    return [...sets].map(([keys, users]) => {
      for (const key of keys) key.initial ??= key.value;
      return { keys: keys.slice(1), objects: users, live: users.some((o) => o.pinned < 0) };
    });
  }

  function byMesh(objects) {
    return keySets(objects).filter((set) => set.live).map((set) => ({
      objects: set.objects,
      items: set.keys.filter((key) => !key.muted).map((key) => item(key.name, [{ key, objects: set.objects }], true)),
    }));
  }

  /** キーの多いメッシュ(ふつうは頭)から順に並べる。ファイルの中の並びはオブジェクト名の順で、意味がない。 */
  function byName(objects) {
    const names = new Map();
    for (const { keys, objects: users, live } of keySets(objects).sort((a, b) => b.keys.length - a.keys.length)) {
      for (const key of keys) {
        if (!names.has(key.name)) names.set(key.name, []);
        names.get(key.name).push({ key, objects: users, works: live && !key.muted });
      }
    }
    return [...names].map(([name, all]) => {
      const working = all.filter((use) => use.works);
      return item(name, working.length ? working : all, working.length > 0);
    });
  }

  /** 「シェイプキーをロック」で1つのキーに固定され、動かせないオブジェクト。 */
  const locked = (objects) => objects.filter((o) => o.relativeKeys && o.keys.length > 1 && o.pinned >= 0);

  const value = ({ uses }) => round(uses[0].key.value);
  const differs = ({ uses }) => uses.some(({ key }) => round(key.value) !== round(uses[0].key.value));
  const changed = ({ uses }) => uses.some(({ key }) => round(key.value) !== round(key.initial));
  const clamp = ({ min, max }, number) => Math.min(max, Math.max(min, number));
  const set = (target, number) => { for (const { key } of target.uses) key.value = clamp(target, number); };
  const reset = ({ uses }) => { for (const { key } of uses) key.value = key.initial; };

  function write(file, items) {
    const values = Object.create(null); // 「__proto__」という名前のキーも書き出せるように
    for (const one of items) values[one.name] = value(one);
    return JSON.stringify({ format: FORMAT, version: VERSION, file, values }, null, 2);
  }

  /** 戻り値は、名前 → 値の Map。 */
  function parse(text) {
    let data;
    try { data = JSON.parse(text.trim()); } catch (e) { throw new ValuesError('This is not JSON, or part of it is missing.'); }
    if (data?.format !== FORMAT) throw new ValuesError('This is not a set of shape key values.');
    if (data.version !== VERSION) throw new ValuesError('This version of the shape key values is not supported.');
    if (!data.values || typeof data.values !== 'object' || Array.isArray(data.values)) throw new ValuesError('There are no shape key values in it.');
    const values = new Map(Object.entries(data.values));
    for (const [name, number] of values) if (!Number.isFinite(number)) throw new ValuesError('The value of "{0}" is not a number.', name);
    return values;
  }

  /** unknown はモデルに無い名前、limited は範囲に収めた名前、kept は values に無く、変えなかった名前。 */
  function apply(items, values) {
    const names = new Set(items.map((one) => one.name)), limited = [], kept = [];
    for (const one of items) {
      if (!values.has(one.name)) { if (one.shown) kept.push(one.name); continue; }
      const number = values.get(one.name);
      if (round(clamp(one, number)) !== round(number)) limited.push(one.name);
      set(one, number);
    }
    const unknown = [...values.keys()].filter((name) => !names.has(name));
    return { applied: values.size - unknown.length, unknown, limited, kept };
  }

  const own = (object, name) => (object && Object.hasOwn(object, name) ? object[name] : undefined);

  /**
   * 今の値の控え。values は名前 → 値、mixed は食い違う名前だけの、名前 → オブジェクト名 → 値。
   * 前の控えを渡すと、今のモデルに無い名前の値を引き継ぐ。
   */
  function snapshot(items, old = {}) {
    const values = Object.assign(Object.create(null), old.values), mixed = Object.assign(Object.create(null), old.mixed);
    for (const one of items) {
      values[one.name] = value(one);
      delete mixed[one.name];
      if (!differs(one)) continue;
      mixed[one.name] = Object.create(null);
      for (const { key, objects } of one.uses) mixed[one.name][objects[0].name] = round(key.value);
    }
    return { values, mixed };
  }

  /** 控えた値。控えに無い項目(後から増えたキーなど)は初期値にする。 */
  function kept(one, { key, objects }, { values, mixed }) {
    const number = own(own(mixed, one.name), objects[0].name) ?? own(values, one.name);
    return Number.isFinite(number) ? clamp(one, number) : key.initial;
  }

  const restore = (items, saved) => { for (const one of items) for (const use of one.uses) use.key.value = kept(one, use, saved); };
  const matches = (items, saved) => items.every((one) => one.uses.every((use) => round(use.key.value) === round(kept(one, use, saved))));

  /** 2つの控えが、このモデルでは同じ値になるか。 */
  const equal = (items, a, b) => items.every((one) => one.uses.every((use) => round(kept(one, use, a)) === round(kept(one, use, b))));

  root.Keys = { ValuesError, byMesh, byName, locked, round, value, differs, changed, set, reset, write, parse, apply, snapshot, restore, matches, equal };
})(globalThis);
