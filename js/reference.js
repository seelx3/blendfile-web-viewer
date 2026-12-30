/*
 * 下絵。正面用と横用の画像を、モデルに半透明で重ねる。描くのは view.js の sheets。
 *
 *   const reference = new Reference({ view, say })
 *   reference.show()   // 視点や表示言語が変わったとき
 */
(function (root) {
  'use strict';

  const { t } = I18n;
  const $ = (selector) => document.querySelector(selector);
  const LARGEST = 2048; // スマホでも扱える大きさに縮める
  const FIELDS = ['opacity', 'size', 'x', 'y'];

  class Reference {
    constructor({ view, say }) {
      Object.assign(this, { view, say, side: 'front' });
      for (const button of document.querySelectorAll('[data-sheet]')) button.addEventListener('click', () => this.select(button.dataset.sheet));
      $('#pickSheet').addEventListener('click', () => $('#sheetFile').click());
      $('#sheetFile').addEventListener('change', (event) => {
        const [file] = event.target.files;
        event.target.value = '';
        if (file) this.load(file);
      });
      for (const field of FIELDS) {
        for (const input of document.querySelectorAll(`[data-field=${field}] input`)) {
          input.addEventListener(input.type === 'range' ? 'input' : 'change', () => {
            if (input.value !== '') this.change({ [field]: Math.min(input.max, Math.max(input.min, input.valueAsNumber)) });
            else this.show();
          });
          // スライダーに触れたままパネルを送ったときは、触れる前の値に戻す(adjust.js と同じ)
          if (input.type !== 'range') continue;
          let before;
          input.addEventListener('pointerdown', () => { before = view.sheets[this.side][field]; });
          input.addEventListener('pointercancel', () => this.change({ [field]: before }));
        }
      }
      $('#flipSheet').addEventListener('change', (event) => this.change({ flip: event.target.checked }));
      $('#placeSheet').addEventListener('click', () => { this.look(); view.placeSheet(this.side); this.show(); });
      $('#removeSheet').addEventListener('click', () => { view.setSheet(this.side, null); this.show(); });
    }

    /** 下絵が見える視点にする。 */
    look() {
      this.view.setOrthographic(true);
      this.view.look(this.side);
    }

    select(side) {
      this.side = side;
      if (this.view.sheets[side]) this.look();
      this.show();
    }

    change(values) {
      Object.assign(this.view.sheets[this.side], values);
      this.view.draw();
      this.show();
    }

    async load(file) {
      const { side } = this, url = URL.createObjectURL(file);
      try {
        const picture = new Image();
        picture.src = url;
        await picture.decode();
        const { naturalWidth: width, naturalHeight: height } = picture, scale = Math.min(1, LARGEST / Math.max(width, height));
        // canvas に描くと、スマホの写真の向きも正しくなる
        const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) });
        canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height);
        this.look();
        this.view.setSheet(side, canvas);
      } catch (e) {
        this.say('Could not read the image "{0}".', file.name);
      } finally {
        URL.revokeObjectURL(url);
      }
      this.show();
    }

    show() {
      const sheet = this.view.sheets[this.side];
      for (const button of document.querySelectorAll('[data-sheet]')) button.setAttribute('aria-pressed', String(button.dataset.sheet === this.side));
      $('#pickSheet').textContent = t(sheet ? 'Change the image' : 'Choose an image');
      $('#sheetTools').hidden = !sheet;
      if (!sheet) return;
      $('#sheetHidden').hidden = this.view.facing() === this.side;
      for (const field of FIELDS) for (const input of document.querySelectorAll(`[data-field=${field}] input`)) input.value = sheet[field];
      $('#flipSheet').checked = sheet.flip;
    }
  }

  root.Reference = Reference;
})(globalThis);
