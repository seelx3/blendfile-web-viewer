/*
 * 指で動かすスライダー。縦に送る途中で触れても反応せず、横に動かしたときだけ動く。
 *
 *   Slider.wrap(input)   // input[type=range] を包んだ要素を返す。画面にあるものは、その場で包む
 *
 * ブラウザのスライダーは、触れた瞬間に値がそこへ飛ぶ。指で操作する画面では style.css で input に
 * 触れないようにし、包んだ要素で受ける。つまみは指の下へ飛ばさず、指が動いた分だけ動かす。
 * マウスの画面では、ブラウザの動きのまま。
 */
(function (root) {
  'use strict';

  const SLOP = 8; // 向きを決めるまでに動かす画素数

  function wrap(input) {
    const track = document.createElement('div');
    track.className = 'track';
    input.replaceWith(track); // まだ画面に無ければ、何も起きない
    track.append(input);

    let start = null; // 触れた位置。横に動かし始めたら value と width も入る
    track.addEventListener('pointerdown', (event) => {
      if (event.target === track && event.isPrimary) start = { id: event.pointerId, x: event.clientX, y: event.clientY };
    });
    track.addEventListener('pointermove', (event) => {
      if (start?.id !== event.pointerId) return;
      if (start.width === undefined) {
        const x = event.clientX - start.x, y = event.clientY - start.y;
        if (Math.max(Math.abs(x), Math.abs(y)) < SLOP) return;
        if (Math.abs(x) <= Math.abs(y)) { start = null; return; } // 縦の動き。離すまで反応しない
        track.setPointerCapture(event.pointerId);
        // 向きを決めるまでの分は数えない。幅からは、つまみの大きさを除く
        start = { id: start.id, x: start.x + Math.sign(x) * SLOP, value: input.valueAsNumber, width: Math.max(1, track.clientWidth - 26) };
      }
      const before = input.value;
      input.value = start.value + ((event.clientX - start.x) / start.width) * (input.max - input.min);
      if (input.value !== before) input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    for (const type of ['pointerup', 'pointercancel']) track.addEventListener(type, () => { start = null; });
    return track;
  }

  root.Slider = { wrap };
})(globalThis);
