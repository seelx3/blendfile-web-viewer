/*
 * 今の値を候補として残し、切り替えて見比べる。値だけを変えるので、視点はそのまま。
 *
 *   const candidates = new Candidates({ adjust, say })
 *   candidates.open(fileName)   // adjust.open の後に呼ぶ。同じ名前のファイルで残した候補が戻る
 *   candidates.show()           // 作り直すとき。値が変わったときは、adjust から自動で呼ばれる
 */
(function (root) {
  'use strict';

  const { t } = I18n;
  const $ = (selector) => document.querySelector(selector);
  const STORE = 'blend-viewer.candidates:'; // この後にファイル名が続く
  const INITIAL = { values: {} }; // 値の無い項目は初期値になるので、空ならすべて初期値

  class Candidates {
    constructor({ adjust, say }) {
      Object.assign(this, { adjust, say, list: [], draft: null, active: null, fileName: '' });
      adjust.onChange = () => this.show();
      $('#candidateForm').addEventListener('submit', (event) => { event.preventDefault(); this.add($('#candidateName').value.trim()); });
      $('#overwrite').addEventListener('click', () => {
        Object.assign(this.active, Keys.snapshot(adjust.items));
        this.save();
      });
      $('#remove').addEventListener('click', () => {
        $('#removeText').textContent = t('Delete the candidate "{0}"? This cannot be undone.', this.active.name);
        $('#removal').showModal();
      });
      $('#removeNow').addEventListener('click', () => {
        this.list = this.list.filter((one) => one !== this.active);
        this.active = null;
        this.save();
        $('#removal').close();
      });
      // 別のタブで同じファイルの候補を変えたら、こちらにも反映する
      addEventListener('storage', (event) => { if (event.key === STORE + this.fileName) { this.read(); this.show(); } });
    }

    open(fileName) {
      Object.assign(this, { fileName, draft: null, active: INITIAL });
      this.read();
    }

    read() {
      let list = [];
      try { list = JSON.parse(localStorage.getItem(STORE + this.fileName)) || []; } catch (e) { /* 読めないときは候補なしで始める */ }
      this.list = list.filter((one) => one && typeof one.name === 'string' && one.values);
      if (this.active !== INITIAL && this.active !== this.draft) this.active = this.list.find((one) => one.name === this.active?.name) || null;
    }

    save() {
      try {
        if (this.list.length) localStorage.setItem(STORE + this.fileName, JSON.stringify(this.list));
        else localStorage.removeItem(STORE + this.fileName);
      } catch (e) {
        this.say('The browser could not save the candidates. They will be lost when you close this page.');
      }
      this.show();
    }

    add(name) {
      if (!name) { // 空なら、使っていない番号を付ける
        let number = 1;
        while (this.list.some((one) => one.name === t('Candidate {0}', number))) number++;
        name = t('Candidate {0}', number);
      } else if (this.list.some((one) => one.name === name)) {
        this.say('There is already a candidate named "{0}". Use another name.', name);
        return;
      }
      this.active = { name, ...Keys.snapshot(this.adjust.items) };
      if (this.draft && Keys.matches(this.adjust.items, this.draft)) this.draft = null;
      this.list.push(this.active);
      $('#candidateName').value = '';
      this.save();
    }

    /** どこにも残していない値から切り替えるときは、「調整中」として控え、戻れるようにする。 */
    use(one) {
      const { items } = this.adjust, back = one === this.draft;
      if (back && this.active === one) return; // 「調整中」から動かした値を、押し直して消さない
      if (![INITIAL, ...this.list, this.draft].some((other) => other && Keys.matches(items, other))) this.draft = Keys.snapshot(items);
      this.active = back && this.draft !== one ? null : one;
      Keys.restore(items, one);
      this.adjust.changed(items);
    }

    show() {
      const { items } = this.adjust, chips = [[INITIAL, t('Initial values')], ...this.list.map((one) => [one, one.name])];
      if (this.draft) chips.push([this.draft, t('Unsaved')]);
      const row = $('#candidates'), nodes = [...row.children];
      chips.forEach(([one, name], index) => {
        // 押したボタンを作り直すとフォーカスが外れるので、使い回す
        const chip = nodes[index] || row.appendChild(document.createElement('button'));
        const edited = one === this.active && one !== this.draft && !Keys.matches(items, one);
        chip.textContent = edited ? t('{0} (changed)', name) : name;
        chip.setAttribute('aria-pressed', String(one === this.active));
        chip.onclick = () => this.use(one);
      });
      for (const extra of nodes.slice(chips.length)) extra.remove();
      const kept = this.list.includes(this.active);
      $('#candidateTools').hidden = !kept;
      if (kept) $('#overwrite').disabled = Keys.matches(items, this.active);
    }
  }

  root.Candidates = Candidates;
})(globalThis);
