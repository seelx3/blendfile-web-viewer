/*
 * 今の値を候補として残し、切り替えて見比べる。値だけを変えるので、視点はそのまま。
 * 動かした値は、選んでいる候補に自動で保存する。「初期値」は書き換えず、代わりに「調整中」へ保存する。
 *
 *   const candidates = new Candidates({ adjust, say, tell })  // tell は、しばらくすると消えるお知らせ
 *   candidates.open(fileName)   // adjust.open の後に呼ぶ。同じ名前のファイルの候補と、最後の値が戻る
 *
 * 作り直しや保存は、値が変わったときに adjust から呼ばれて行う。
 */
(function (root) {
  'use strict';

  const { t } = I18n;
  const $ = (selector) => document.querySelector(selector);
  // どちらも、この後にファイル名が続く
  const STORE = 'blend-viewer.candidates:'; // 候補の並び
  const LAST = 'blend-viewer.last:'; // 最後の状態。{ draft, onDraft, name }
  const INITIAL = { values: {} }; // 値の無い項目は初期値になるので、空ならすべて初期値
  const WAIT = 500; // 動かし終えてから保存するまでのミリ秒

  const stored = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } };
  const valid = (one) => Boolean(one && typeof one.values === 'object' && one.values);

  class Candidates {
    constructor({ adjust, say, tell }) {
      Object.assign(this, { adjust, say, tell, list: [], draft: null, active: INITIAL, back: null, fileName: '', timer: 0, warned: false });
      adjust.onChange = () => { this.follow(); this.show(); };
      adjust.onBulk = () => this.mark();
      $('#candidateForm').addEventListener('submit', (event) => { event.preventDefault(); this.add($('#candidateName').value.trim()); });
      $('#undo').addEventListener('click', () => this.undo());
      $('#remove').addEventListener('click', () => {
        $('#removeText').textContent = t('Delete the candidate "{0}"? This cannot be undone.', this.label(this.active));
        $('#removal').showModal();
      });
      $('#removeNow').addEventListener('click', () => {
        if (this.active === this.draft) this.draft = null;
        this.list = this.list.filter((one) => one !== this.active);
        this.use(INITIAL);
        $('#removal').close();
      });
      // 待っている間に閉じたり、別のアプリに切り替えたりしても失わないように
      addEventListener('pagehide', () => this.flush());
      document.addEventListener('visibilitychange', () => { if (document.hidden) this.flush(); });
      // 別のタブで同じファイルの候補を変えたら、こちらにも反映する
      addEventListener('storage', (event) => {
        if (!this.fileName || event.key !== STORE + this.fileName) return;
        const { name } = this.active;
        this.read();
        if (name === undefined) this.show();
        else this.use(this.list.find((one) => one.name === name) || INITIAL);
      });
    }

    open(fileName) {
      this.flush();
      this.fileName = fileName;
      this.read();
      const last = stored(LAST + fileName);
      this.draft = valid(last?.draft) ? last.draft : null;
      const active = (last?.onDraft ? this.draft : this.list.find((one) => one.name === last?.name)) || INITIAL;
      this.use(active);
      if (active !== INITIAL && this.adjust.items.length) this.tell('Continued from "{0}". Choose "Initial values" to see the values in the file.', this.label(active));
    }

    read() {
      const list = stored(STORE + this.fileName);
      this.list = Array.isArray(list) ? list.filter((one) => valid(one) && typeof one.name === 'string') : [];
    }

    // ---- 保存

    later() {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.save(), WAIT);
    }

    /** 保存を待っていれば、すぐに行う。 */
    flush() { if (this.timer) this.save(); }

    save() {
      clearTimeout(this.timer);
      this.timer = 0;
      const { list, draft, active, fileName } = this;
      const put = (key, value) => { if (value) localStorage.setItem(key, JSON.stringify(value)); else localStorage.removeItem(key); };
      try {
        put(STORE + fileName, list.length && list);
        put(LAST + fileName, (draft || active !== INITIAL) && { draft, onDraft: active === draft, name: active.name });
      } catch (e) {
        if (!this.warned) this.say('The browser could not save the values. They will be lost when you close this page.');
        this.warned = true; // 動かすたびには知らせない
      }
    }

    /** 動かした値を、選んでいる候補に書く。 */
    follow() {
      const { items } = this.adjust;
      if (Keys.matches(items, this.active)) return;
      if (this.active === INITIAL) {
        // 前の「調整中」は、番号の付いた候補にして残す。同じ値の候補があれば要らない
        if (this.draft && !this.list.some((one) => Keys.equal(items, one, this.draft))) {
          const name = this.number();
          this.list.push({ name, ...this.draft });
          this.tell('The earlier unsaved values were kept as "{0}".', name);
        }
        this.active = this.draft = { values: {} };
      }
      Object.assign(this.active, Keys.snapshot(items, this.active));
      this.later();
    }

    // ---- 操作

    label(one) { return one === INITIAL ? t('Initial values') : one === this.draft ? t('Unsaved') : one.name; }

    /** 使っていない番号の名前。 */
    number() {
      let number = 1;
      while (this.list.some((one) => one.name === t('Candidate {0}', number))) number++;
      return t('Candidate {0}', number);
    }

    /** 今の値を「元に戻す」の戻り先にする。 */
    mark() { this.back = { ...Keys.snapshot(this.adjust.items), initial: this.active === INITIAL }; }

    use(one) {
      const { items } = this.adjust;
      if (this.draft && one !== this.draft && Keys.equal(items, this.draft, INITIAL)) this.draft = null;
      this.active = one;
      Keys.restore(items, one);
      this.mark();
      this.later();
      this.adjust.changed(items);
    }

    undo() {
      const { items } = this.adjust, { back } = this;
      if (back.initial) { this.active = INITIAL; this.draft = null; }
      Keys.restore(items, back);
      this.later();
      this.adjust.changed(items); // 候補を選んでいれば、戻した値がその候補に書かれる
    }

    add(name) {
      if (name && this.list.some((one) => one.name === name)) {
        this.say('There is already a candidate named "{0}". Use another name.', name);
        return;
      }
      const one = { name: name || this.number(), ...Keys.snapshot(this.adjust.items) };
      if (this.active === this.draft) this.draft = null; // 名前を付けて残したので、要らなくなる
      this.list.push(one);
      $('#candidateName').value = '';
      this.use(one);
    }

    show() {
      const row = $('#candidates'), nodes = [...row.children], chips = [INITIAL, ...this.list, ...(this.draft ? [this.draft] : [])];
      chips.forEach((one, index) => {
        // 押したボタンを作り直すとフォーカスが外れるので、使い回す
        const chip = nodes[index] || row.appendChild(document.createElement('button'));
        chip.textContent = this.label(one);
        chip.setAttribute('aria-pressed', String(one === this.active));
        chip.onclick = () => { if (one !== this.active) this.use(one); };
      });
      for (const extra of nodes.slice(chips.length)) extra.remove();
      $('#candidateTools').hidden = this.active === INITIAL;
      $('#undo').disabled = !this.back || Keys.matches(this.adjust.items, this.back);
    }
  }

  root.Candidates = Candidates;
})(globalThis);
