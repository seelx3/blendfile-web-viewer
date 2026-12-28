/*
 * 表示言語の切り替え。既定は英語で、選んだ言語はこのブラウザに記憶する。
 *
 *   I18n.t('Could not read the file: {0}', reason)   // 今の言語の文を返す。{0}, {1}... に値を入れる
 *   I18n.set('ja')                    // 切り替えて、index.html の文字を置き換える
 *
 * 英語の文がそのまま辞書の鍵になる。文を足したり変えたりしたら、下の JA も合わせる
 * (漏れは node tests/i18n.js で見つかる)。index.html の文は、文字の節ごとに1つの鍵になる。
 */
(function (root) {
  'use strict';

  const JA = {
    // ---- index.html
    'An unofficial tool for previewing Blender .blend files in the browser': 'Blenderの.blendファイルをブラウザでプレビューする、非公式のツール',
    'Open': '開く',
    'Add textures': 'テクスチャを追加',
    'You can also drop image files or a folder': '画像ファイルやフォルダのドロップでも追加できます',
    'Display': '表示',
    'Shaded': '陰影あり',
    'Texture only': 'テクスチャのみ',
    'Shape only': '形のみ',
    'Wireframe': 'ワイヤーフレーム',
    'Hide back faces': '裏面を隠す',
    'Bones': 'ボーン',
    'Grid': 'グリッド',
    'Fit view': '全体を表示',
    'Details': '詳細',
    'Help': '操作方法',
    'Language': '表示言語',
    '3D view': '3D表示',
    'Differences from Blender': 'Blenderと違う点',
    'Objects': 'オブジェクト',
    'Shape keys': 'シェイプキー',
    'Search by name': '名前で検索',
    'Reset': '元に戻す',
    'Images': '画像',
    'Open a .blend file': '.blendファイルを開く',
    'Drop a file here, or choose one with the button below. If the textures are separate files, drop the whole folder.': 'ここにドロップするか、下のボタンで選んでください。テクスチャが別ファイルのときは、フォルダごとドロップしてください。',
    'Choose a file': 'ファイルを選ぶ',
    'Everything is processed inside this browser; your files are never uploaded.': '処理はすべてこのブラウザの中で行い、ファイルを外部へ送信しません。',
    'This is an unofficial tool. It is not affiliated with or endorsed by the Blender Foundation.': '非公式のツールです。Blender Foundationとは関係がなく、承認も受けていません。',
    'Close': '閉じる',
    'Loading…': '読み込み中…',
    'Drag': 'ドラッグ',
    'Rotate the view': '視点を回す',
    'Mouse wheel, or pinch': 'マウスホイール、ピンチ',
    'Zoom in / out': '拡大・縮小',
    'Drag with the right button, or with two fingers': '右ボタンのドラッグ、2本指のドラッグ',
    'Pan the view': '視点を平行に動かす',
    'Fit everything in view, from the front': '正面から全体を表示',
    'Show or hide the wireframe / bones / grid': 'ワイヤーフレーム / ボーン / グリッドの表示を切り替え',
    'Show or hide the back side of faces (some materials always hide it, as set in Blender)': '面の裏側の表示を切り替え(Blenderで裏面を非表示にしたマテリアルは、常に隠れます)',
    'Show or hide the details panel': '詳細パネルの表示を切り替え',
    'Open a file': 'ファイルを開く',
    'It uses': '使用しているソフトウェア:',
    'three.js (MIT License)': 'three.js(MITライセンス)',
    'and': '、',
    'fzstd (MIT License)': 'fzstd(MITライセンス)',
    // ---- js/app.js
    'No .blend file or image was found.': '.blendファイルや画像が見つかりませんでした。',
    'Open a .blend file first, then add its textures.': '先に.blendファイルを開いてから、テクスチャを追加してください。',
    'The folder has {0} .blend files. The newest one, "{1}", was opened.': 'フォルダに.blendファイルが{0}個あります。いちばん新しい「{1}」を開きました。',
    'This file has no mesh to show.': '表示できるメッシュがありません。',
    'The viewer has been updated. The new version will be used the next time you open it.': 'ビューアが新しくなりました。次に開いたときから新しい版になります。',
    'Could not read the file: {0}': 'ファイルを読めませんでした: {0}',
    'Saved by Blender {0}. {1} triangles shown.': 'Blender {0}で保存。表示中の三角形は{1}枚。',
    'Not in the file. Add "{0}".': 'ファイルに含まれていません。「{0}」を追加してください。',
    'This image format cannot be shown.': 'この形式の画像は表示できません。',
    // ---- js/blend.js
    'This is not a .blend file.': '.blendファイルではありません。',
    'Big-endian .blend files are not supported.': 'ビッグエンディアンの.blendファイルには対応していません。',
    'This .blend format is newer than this viewer supports.': 'この.blendの形式は新しすぎて、まだ対応していません。',
    'The file is broken or cut off partway.': 'ファイルが壊れているか、途中で切れています。',
    'The compressed data is broken: {0}': '圧縮データが壊れています: {0}',
    // ---- js/scene.js
    'This file was saved by Blender {0}. Files older than 2.80 may not be shown correctly.': 'Blender {0}で保存されたファイルです。2.80より前のファイルは正しく表示できないことがあります。',
    'Material "{0}" uses nodes this viewer does not know. Its color is a guess.': 'マテリアル「{0}」には未対応のノードがあり、色は推測です。',
    '"{0}" has constraints, which are not calculated. Its position may differ.': '「{0}」のコンストレイントは計算しないため、位置が違うことがあります。',
    '"{0}" is parented to vertices, which is not calculated. Its position may differ.': '「{0}」の頂点ペアレントは計算しないため、位置が違うことがあります。',
    '"{0}": the Bisect option of the Mirror modifier is not applied.': '「{0}」: ミラーモディファイアの「二等分」は反映していません。',
    '"{0}": the {1} modifier is not applied.': '「{0}」: {1}モディファイアは反映していません。',
    '"{0}" is not a mesh, so it is not shown.': '「{0}」はメッシュではないため、表示していません。',
    '"{0}" is a collection instance, so it is not shown.': '「{0}」はコレクションインスタンスのため、表示していません。',
    '"{0}" is linked from another .blend file, so it is not shown.': '「{0}」は別の.blendファイルからリンクされているため、表示していません。',
  };

  const STORE = 'blend-viewer.language';
  const ATTRIBUTES = ['title', 'aria-label', 'placeholder', 'content'];
  let language = 'en';

  const lookup = (text) => (language === 'ja' && Object.hasOwn(JA, text) ? JA[text] : text);
  const t = (text, ...values) => lookup(text).replace(/\{(\d)\}/g, (_, i) => values[i]);

  // index.html の文字を読み込み時に控える。後から入るファイル名などは対象にならない。
  const slots = [];
  const known = (text) => Object.hasOwn(JA, text.trim());
  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode, original = node.data;
    if (known(original)) slots.push(() => { node.data = language === 'en' ? original : lookup(original.trim()); });
  }
  for (const element of document.querySelectorAll(ATTRIBUTES.map((a) => `[${a}]`).join())) {
    for (const name of ATTRIBUTES) {
      const original = element.getAttribute(name);
      if (original && known(original)) slots.push(() => element.setAttribute(name, lookup(original)));
    }
  }

  function show() {
    document.documentElement.lang = language;
    for (const update of slots) update();
    for (const button of document.querySelectorAll('[data-language]')) {
      button.setAttribute('aria-pressed', String(button.dataset.language === language));
    }
  }

  function set(next) {
    language = next === 'ja' ? 'ja' : 'en';
    try { localStorage.setItem(STORE, language); } catch (e) { /* 記憶できない環境では、その場だけ切り替わる */ }
    show();
  }

  try { if (localStorage.getItem(STORE) === 'ja') language = 'ja'; } catch (e) { /* 既定の英語のまま */ }
  show();

  root.I18n = { t, set, get language() { return language; }, JA };
})(globalThis);
