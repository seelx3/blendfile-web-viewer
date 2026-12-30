/*
 * シェイプキーの調整。スライダーを並べ、値を書き出したり読み込んだりする。計算は keys.js が行う。
 *
 *   const adjust = new Adjust({ redraw, say })  // redraw(objects) は形の描き直し、say は app.js のお知らせ
 *   adjust.open(scene, fileName)                // ファイルを開いたとき
 *   adjust.show()                               // 表示言語を変えたときなど、作り直すとき
 *   adjust.onChange = () => {}                  // 値が変わったときに呼ばれる
 */
(function (root) {
  'use strict';

  const { t } = I18n;
  const $ = (selector) => document.querySelector(selector);
  const element = (tag, properties, ...children) => {
    const node = Object.assign(document.createElement(tag), properties);
    node.append(...children);
    return node;
  };
  /** 小数点以下は2桁にそろえ、それより細かい値はそのまま見せる。 */
  const digits = (value) => (Number(value.toFixed(2)) === value ? value.toFixed(2) : String(value));

  class Adjust {
    constructor({ redraw, say }) {
      Object.assign(this, { redraw, say, objects: [], items: [], fileName: '' });
      $('#link').addEventListener('change', () => this.show());
      $('#search').addEventListener('input', () => this.show());
      $('#resetKeys').addEventListener('click', () => { for (const item of this.items) Keys.reset(item); this.changed(this.items); });
      $('#copyValues').addEventListener('click', () => this.checked(() => this.copy()));
      $('#saveValues').addEventListener('click', () => this.checked(() => this.save()));
      $('#loadValues').addEventListener('click', () => {
        $('#valuesText').value = '';
        this.fail();
        $('#load').showModal();
      });
      $('#applyValues').addEventListener('click', () => this.load($('#valuesText').value));
      $('#pickValues').addEventListener('click', () => $('#valuesFile').click());
      $('#valuesFile').addEventListener('change', async (event) => {
        const [file] = event.target.files;
        if (!file) return;
        try { this.load(await file.text()); } catch (e) { this.fail('Could not read the file: {0}', e.message); }
        event.target.value = '';
      });
      $('#writeAnyway').addEventListener('click', () => { $('#conflict').close(); this.pending(); });
    }

    open(scene, fileName) {
      this.objects = scene.objects;
      this.items = Keys.byName(scene.objects);
      this.fileName = fileName;
    }

    /** 値をまとめて変えた後に呼ぶ。 */
    changed(items) {
      this.redraw(new Set(items.flatMap((item) => item.uses.flatMap((use) => use.objects))));
      this.show();
    }

    // ---- スライダー

    show() {
      const word = $('#search').value.trim().toLowerCase(), linked = $('#link').checked, out = [];
      const locked = Keys.locked(this.objects);
      $('#keys').hidden = $('#compare').hidden = !this.items.length;
      $('#locked').hidden = !locked.length;
      $('#locked').textContent = t('Not moved by the sliders, because Shape Key Lock is on in Blender: {0}', locked.map((o) => o.name).join(', '));
      const sets = linked ? [{ items: this.items.filter((item) => item.shown) }] : Keys.byMesh(this.objects);
      for (const { objects, items } of sets) {
        const rows = items.filter((item) => item.name.toLowerCase().includes(word)).map((item) => this.row(item));
        if (rows.length) out.push(...(objects ? [element('h3', { textContent: objects.map((o) => o.name).join(', ') })] : []), ...rows);
      }
      $('#sliders').replaceChildren(...out);
      this.onChange?.();
    }

    row(item) {
      const { name, min, max } = item;
      const slider = element('input', { type: 'range', min, max, step: 0.01, ariaLabel: name });
      const number = element('input', { type: 'number', min, max, step: 0.01, ariaLabel: t('Value of "{0}"', name) });
      const back = element('button', { textContent: '↺', title: t('Put "{0}" back to its initial value', name), ariaLabel: t('Put "{0}" back to its initial value', name) });
      const mixed = element('small', { textContent: t('The value differs between meshes. Moving the slider makes it the same.') });
      const sync = () => {
        slider.value = Keys.value(item);
        number.value = digits(Keys.value(item));
        back.disabled = !Keys.changed(item);
        mixed.hidden = !Keys.differs(item);
      };
      const move = (change) => {
        change();
        sync();
        // このキーで動く頂点の無いメッシュは、描き直さない
        this.redraw(item.uses.filter(({ key }) => key.moved.length).flatMap((use) => use.objects));
        this.onChange?.();
      };
      slider.addEventListener('input', () => move(() => Keys.set(item, slider.valueAsNumber)));
      // 指でパネルを送ろうとしてスライダーに触れたときは、触れる前の値に戻す(送り始めると pointercancel が来る)
      let before = [];
      slider.addEventListener('pointerdown', () => { before = item.uses.map(({ key }) => key.value); });
      slider.addEventListener('pointercancel', () => move(() => item.uses.forEach(({ key }, i) => { key.value = before[i]; })));
      // 数字として読めない入力は、元の値に戻す
      number.addEventListener('change', () => (number.value === '' ? sync() : move(() => Keys.set(item, Keys.round(number.valueAsNumber)))));
      back.addEventListener('click', () => move(() => Keys.reset(item)));
      sync();
      return element('div', { className: 'key' }, element('span', { textContent: name }), number, back, slider, mixed);
    }

    // ---- 書き出し

    /** 1つの名前に値は1つしか書けないので、食い違いがあれば先に知らせる。 */
    checked(write) {
      const conflicts = this.items.filter((item) => item.shown && Keys.differs(item));
      if (!conflicts.length) { write(); return; }
      this.pending = write;
      $('#conflict ul').replaceChildren(...conflicts.map((item) => element('li', {},
        element('strong', { textContent: item.name }),
        element('span', { textContent: item.uses.map(({ key, objects }) => `${objects[0].name}: ${digits(Keys.round(key.value))}`).join(' / ') }))));
      $('#conflict').showModal();
    }

    async copy() {
      const text = Keys.write(this.fileName, this.items);
      try {
        await navigator.clipboard.writeText(text);
      } catch (e) { // http: では clipboard が無い
        if (!copyOldWay(text)) { this.say('Could not copy the values. Use "Save to file" instead.'); return; }
      }
      this.say('The values were copied.');
    }

    save() {
      const url = URL.createObjectURL(new Blob([Keys.write(this.fileName, this.items)], { type: 'application/json' }));
      element('a', { href: url, download: `${this.fileName.replace(/\.blend$/i, '')}.values.json` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }

    // ---- 読み込み

    fail(...entry) {
      $('#loadError').hidden = !entry.length;
      $('#loadError').textContent = entry.length ? t(...entry) : '';
    }

    load(text) {
      let result;
      try {
        result = Keys.apply(this.items, Keys.parse(text));
      } catch (e) {
        if (!(e instanceof Keys.ValuesError)) throw e;
        this.fail(e.message, ...e.values);
        return;
      }
      $('#load').close();
      this.changed(this.items);
      const lines = [], note = (...entry) => lines.push(entry), list = (names) => names.join(', ');
      note('Values loaded: {0}', result.applied);
      if (result.unknown.length) note('Not in this model: {0}', list(result.unknown));
      if (result.limited.length) note('Out of range, so set to the nearest limit: {0}', list(result.limited));
      if (result.kept.length) note('Not in the loaded values, so left as they were: {0}', list(result.kept));
      this.say(...lines);
    }
  }

  function copyOldWay(text) {
    const area = element('textarea', { value: text, readOnly: true });
    document.body.append(area);
    area.select();
    const done = document.execCommand('copy');
    area.remove();
    return done;
  }

  root.Adjust = Adjust;
})(globalThis);
