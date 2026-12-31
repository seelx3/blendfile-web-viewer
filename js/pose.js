/*
 * ポーズ。ボーンを一覧かモデルの上で選び、スライダーか輪で回す。形の計算は scene.js、輪は view.js が受け持つ。
 *
 *   const pose = new Pose({ view, repose, showBones, reveal })
 *     // repose() は形の描き直し、showBones() はボーンの表示、reveal() はこの欄を見せる
 *   pose.open(scene)   // ファイルを開いたとき
 *   pose.show()        // 表示言語を変えたときなど、作り直すとき
 *
 * 回転は、保存時のポーズに足す角度(度)として bone.turn に入れる。保存はしない。
 */
(function (root) {
  'use strict';

  const { t } = I18n;
  const $ = (selector) => document.querySelector(selector);
  const round = (value) => Math.round(value * 10) / 10 || 0; // || 0 は -0 を避けるため

  class Pose {
    constructor({ view, repose, showBones, reveal }) {
      Object.assign(this, { view, repose, showBones, entries: [], selected: null, buttons: new Map() });
      this.rows = [...document.querySelectorAll('[data-turn]')].map((row) => [...row.querySelectorAll('input')]);
      this.rows.forEach((inputs, axis) => {
        for (const input of inputs) {
          input.addEventListener(input.type === 'range' ? 'input' : 'change', () => {
            if (input.value === '') { this.sync(); return; } // 数字として読めない入力は、元の値に戻す
            const turn = [...this.selected.bone.turn];
            turn[axis] = Math.min(180, Math.max(-180, input.valueAsNumber));
            this.turn(turn);
          });
          if (input.type === 'range') Slider.wrap(input);
        }
      });
      $('#searchBones').addEventListener('input', () => this.list());
      $('#resetBone').addEventListener('click', () => this.turn([0, 0, 0]));
      $('#resetPose').addEventListener('click', () => {
        for (const { bones } of this.entries) for (const bone of bones) bone.turn = [0, 0, 0];
        this.repose();
        this.sync();
      });
      view.onTurn = (turn) => this.turn(turn);
      view.onPick = (found) => {
        this.select(found);
        reveal();
        const list = $('#bones'), button = this.buttons.get(found.bone);
        if (button) list.scrollTop = button.offsetTop - list.offsetTop - list.clientHeight / 2;
      };
    }

    open(scene) {
      this.entries = scene.bones.filter((entry) => entry.bones.length);
      this.selected = null;
      $('#searchBones').value = '';
    }

    select({ entry, bone }) {
      this.selected = { entry, bone };
      this.view.selectBone(this.selected);
      this.sync();
    }

    turn(turn) {
      this.selected.bone.turn = turn;
      this.repose();
      this.sync();
    }

    show() {
      $('#pose').hidden = !this.entries.length;
      $('#poseNote').hidden = !this.entries.some(({ bones }) => bones.some((bone) => bone.constrained));
      this.list();
    }

    list() {
      const word = $('#searchBones').value.trim().toLowerCase(), out = [];
      this.buttons = new Map();
      for (const entry of this.entries) {
        const bones = entry.bones.filter((bone) => bone.name.toLowerCase().includes(word));
        if (bones.length && this.entries.length > 1) out.push(Object.assign(document.createElement('h3'), { textContent: entry.name }));
        for (const bone of bones) {
          const button = Object.assign(document.createElement('button'), { textContent: bone.name });
          if (!word) button.style.paddingLeft = `${10 + Math.min(bone.depth, 10) * 8}px`; // 親子を字下げで示す
          button.addEventListener('click', () => { this.showBones(); this.select({ entry, bone }); $('#boneName').scrollIntoView({ block: 'nearest' }); });
          this.buttons.set(bone, button);
          out.push(button);
        }
      }
      $('#bones').replaceChildren(...out);
      this.sync();
    }

    /** 値と印を、今の状態に合わせる。 */
    sync() {
      const bone = this.selected?.bone, turned = (one) => one.turn.some(Boolean);
      $('#poseHint').hidden = Boolean(bone);
      $('#boneTools').hidden = $('#resetBone').hidden = !bone;
      if (bone) {
        $('#boneName').textContent = bone.name;
        this.rows.forEach((inputs, axis) => { for (const input of inputs) input.value = round(bone.turn[axis]); });
        $('#resetBone').disabled = !turned(bone);
      }
      $('#resetPose').disabled = !this.entries.some(({ bones }) => bones.some(turned));
      for (const [one, button] of this.buttons) {
        button.setAttribute('aria-pressed', String(one === bone));
        button.classList.toggle('turned', turned(one));
        button.title = turned(one) ? t('Turned') : '';
      }
    }
  }

  root.Pose = Pose;
})(globalThis);
