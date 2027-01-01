/*
 * 下絵。正面用と横用の画像を、モデルに半透明で重ねる。描くのは view.js の sheets。
 *
 *   const reference = new Reference({ view, say, tell })
 *   reference.load(file)   // 選んでいる側(正面用か横用)の下絵にする
 *   reference.show()   // 視点や表示言語が変わったとき
 */
(function (root) {
  'use strict';

  const { t } = I18n;
  const $ = (selector) => document.querySelector(selector);
  const LARGEST = 2048; // スマホでも扱える大きさに縮める
  const FIELDS = ['opacity', 'size', 'x', 'y'];

  class Reference {
    constructor({ view, say, tell }) {
      Object.assign(this, { view, say, tell, side: 'front' });
      for (const button of document.querySelectorAll('[data-sheet]')) button.addEventListener('click', () => this.select(button.dataset.sheet));
      $('#pickSheet').addEventListener('click', () => $('#sheetFile').click());
      $('#sheetFile').addEventListener('change', (event) => {
        const [file] = event.target.files;
        event.target.value = '';
        if (file) this.load(file);
      });
      $('#pasteSheet').hidden = !navigator.clipboard?.read; // http: では使えない
      $('#pasteSheet').addEventListener('click', () => this.paste());
      for (const field of FIELDS) {
        for (const input of document.querySelectorAll(`[data-field=${field}] input`)) {
          input.addEventListener(input.type === 'range' ? 'input' : 'change', () => {
            if (input.value !== '') this.change({ [field]: Math.min(input.max, Math.max(input.min, input.valueAsNumber)) });
            else this.show();
          });
          if (input.type === 'range') Slider.wrap(input);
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

    /**
     * コピーした画像を読む。iPadとiPhoneには貼り付けのキーが無いので、ボタンから呼ぶ。
     * Safariは押した直後にしか読ませず、「ペースト」の確認を出す。確認の外を押すと NotAllowedError になる。
     */
    async paste() {
      let blob = null;
      try {
        for (const item of await navigator.clipboard.read()) {
          const type = item.types.find((name) => name.startsWith('image/'));
          if (type) { blob = await item.getType(type); break; }
        }
      } catch (e) {
        if (e.name === 'NotAllowedError') this.tell('The image was not pasted. If the browser asks, choose "Paste" or "Allow".');
        else this.say('Could not read the copied image. Save it as a file, then use "Choose an image".');
        return;
      }
      if (blob) await this.load(blob, t('pasted image'));
      else this.tell('No copied image was found. Copy the image itself, then try again.');
    }

    async load(file, name = file.name) {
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
        this.say('Could not read the image "{0}".', name);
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
