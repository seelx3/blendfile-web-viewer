/*
 * トゥーン表示の調整欄。値はこのブラウザに記憶し、どのファイルでも同じものを使う。
 *
 *   const shading = new Shading({ view })
 *   shading.show()   // 表示の種類が変わったとき
 */
(function (root) {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const STORE = 'blend-viewer.toon';

  class Shading {
    constructor({ view }) {
      Object.assign(this, { view, values: { ...Toon.DEFAULTS } });
      this.rows = Object.keys(Toon.DEFAULTS).map((name) => [name, [...document.querySelectorAll(`[data-toon=${name}] input`)]]);
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem(STORE)); } catch (e) { /* 初期値のまま */ }
      for (const [name, inputs] of this.rows) {
        const clamp = (value) => Math.min(inputs[0].max, Math.max(inputs[0].min, value));
        if (Number.isFinite(saved?.[name])) this.values[name] = clamp(saved[name]);
        for (const input of inputs) {
          input.addEventListener(input.type === 'range' ? 'input' : 'change', () => {
            if (input.value !== '') this.change({ [name]: clamp(input.valueAsNumber) });
            else this.show(); // 数字として読めない入力は、元の値に戻す
          });
          if (input.type === 'range') Slider.wrap(input);
        }
      }
      $('#resetToon').addEventListener('click', () => this.change(Toon.DEFAULTS));
      view.setToon(this.values);
    }

    change(values) {
      Object.assign(this.values, values);
      try { localStorage.setItem(STORE, JSON.stringify(this.values)); } catch (e) { /* 記憶できない環境では、その場だけ変わる */ }
      this.view.setToon(this.values);
      this.show();
    }

    show() {
      $('#toon').hidden = this.view.mode !== 'toon';
      for (const [name, inputs] of this.rows) for (const input of inputs) input.value = this.values[name];
      $('#resetToon').disabled = Object.entries(Toon.DEFAULTS).every(([name, value]) => this.values[name] === value);
    }
  }

  root.Shading = Shading;
})(globalThis);
