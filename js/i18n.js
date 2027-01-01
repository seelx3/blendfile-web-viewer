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
    'Toon': 'トゥーン',
    'Texture only': 'テクスチャのみ',
    'Shape only': '形のみ',
    'Wireframe': 'ワイヤー',
    'None': 'なし',
    'Overlay': '重ねる',
    'Lines only': '線だけ',
    'Hide back faces': '裏面を隠す',
    'Bones': 'ボーン',
    'Grid': 'グリッド',
    'Fit view': '全体を表示',
    'Details': '詳細',
    'Help': '操作方法',
    'Language': '表示言語',
    '3D view': '3D表示',
    'These settings apply to all materials. lilToon settings made in Unity are not in the .blend file, so they are not used.': 'すべてのマテリアルに同じ設定を使います。Unityで決めたlilToonの設定は.blendファイルに入っていないため、反映されません。',
    'Shadow range': '影の範囲',
    'Shadow blur': '影のぼかし',
    'Shadow strength': '影の濃さ',
    'Light from the left or right': '光の向き(左右)',
    'Light from above or below': '光の向き(上下)',
    'Outline width': '輪郭線の太さ',
    'Rim light': 'リムライト',
    'Reset the toon settings': 'トゥーンの設定を初期値に戻す',
    'Differences from Blender': 'Blenderと違う点',
    'Objects': 'オブジェクト',
    'Shape keys': 'シェイプキー',
    'Search by name': '名前で検索',
    'Candidates': '候補',
    'Changes are saved automatically in the selected candidate.': '動かした値は、選んでいる候補に自動で保存します。',
    'Undo changes': '元に戻す',
    'Delete': '削除',
    'Name (optional)': '名前(省略可)',
    'Keep the current values': '今の値を残す',
    'Adjust': '調整',
    'Delete candidate': '候補の削除',
    'Copy values': '値をコピー',
    'Save to file': 'ファイルに保存',
    'Load': '読み込み',
    'Move keys with the same name together': '同じ名前のキーを連動させる',
    'Reset all': 'すべて初期値に戻す',
    'Load values': '値の読み込み',
    'Paste the copied values, or choose a saved file.': 'コピーした値を貼り付けるか、保存したファイルを選んでください。',
    'Values (JSON)': '値(JSON)',
    'Load the pasted values': '貼り付けた値を読み込む',
    'Some values differ between meshes': 'メッシュによって値が違うキーがあります',
    'Only one value can be written for each name. If you continue, the first value of each line is used.': '1つの名前に書き出せる値は1つだけです。続けると、各行の最初の値を書き出します。',
    'Cancel': 'キャンセル',
    'Continue': '続ける',
    'Menu': 'メニュー',
    'View': '視点',
    'Front': '正面',
    'Side': '横',
    'Diagonal': '斜め',
    'Orthographic': '平行投影',
    'Reference images': '下絵',
    'Paste an image': '画像を貼り付け',
    'pasted image': '貼り付けた画像',
    'The image was not pasted. If the browser asks, choose "Paste" or "Allow".': '画像を貼り付けませんでした。確認が出たら、「ペースト」か「許可」を選んでください。',
    'Could not read the copied image. Save it as a file, then use "Choose an image".': 'コピーした画像を読み込めません。ファイルに保存して、「画像を選ぶ」から選んでください。',
    'No copied image was found. Copy the image itself, then try again.': 'コピーした画像が見つかりません。画像そのものをコピーしてから、もう一度押してください。',
    'Use the copied image as a reference image': 'コピーした画像を下絵にする',
    'For the front': '正面用',
    'For the side': '横用',
    'Shown only in the orthographic view from the same direction.': '同じ向きの平行投影のときだけ表示します。',
    'Opacity': '不透明度',
    'Size': '大きさ',
    'Horizontal position': '左右の位置',
    'Vertical position': '上下の位置',
    'Flip left and right': '左右を反転',
    'Fit to the current view': '今の表示に合わせて置く',
    'Remove': '外す',
    'View from the front / from the side / switch the orthographic view': '正面から見る / 横から見る / 平行投影を切り替え',
    'Pose': 'ポーズ',
    'Choose a bone from the list, or show the bones and click one on the model.': '一覧からボーンを選ぶか、ボーンを表示してモデルの上で選んでください。',
    'Drag a ring on the model, or use the sliders.': 'モデルの上の輪をドラッグするか、スライダーで回します。',
    'Rotate around X': 'X軸で回す',
    'Rotate around Y': 'Y軸で回す',
    'Rotate around Z': 'Z軸で回す',
    'Reset this bone': 'このボーンを戻す',
    'Reset the pose': 'ポーズを元に戻す',
    'Show bones': 'ボーンを表示',
    'Search bones by name': 'ボーンを名前で検索',
    'Constraints such as IK are not recalculated, so some bones may move differently from Blender.': 'IKなどのコンストレイントは計算し直さないため、Blenderと動きが違うボーンがあります。',
    'Click or tap a bone': 'ボーンをクリックかタップ',
    'Select it, while the bones are shown. Drag its rings to rotate it': 'ボーンの表示中に、そのボーンを選ぶ。輪をドラッグすると回る',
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
    'Switch the wireframe: none, over the faces, lines only': 'ワイヤーフレームを、なし、面に重ねる、線だけの順に切り替え',
    'Show or hide the bones / grid': 'ボーン / グリッドの表示を切り替え',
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
    'Go back once more to leave the viewer. To stay, just keep using it.': 'もう一度戻ると、ビューアを閉じます。続けるときは、そのまま操作してください。',
    'Could not read the file: {0}': 'ファイルを読めませんでした: {0}',
    'Saved by Blender {0}. {1} triangles shown.': 'Blender {0}で保存。表示中の三角形は{1}枚。',
    'Not in the file. Add "{0}".': 'ファイルに含まれていません。「{0}」を追加してください。',
    'This image format cannot be shown.': 'この形式の画像は表示できません。',
    // ---- js/adjust.js
    'Not moved by the sliders, because Shape Key Lock is on in Blender: {0}': 'Blenderで「シェイプキーをロック」がオンのため、スライダーでは動きません: {0}',
    'Value of "{0}"': '「{0}」の値',
    'Put "{0}" back to its initial value': '「{0}」を初期値に戻す',
    'The value differs between meshes. Moving the slider makes it the same.': 'メッシュによって値が違います。スライダーを動かすとそろいます。',
    'The values were copied.': '値をコピーしました。',
    'Could not copy the values. Use "Save to file" instead.': '値をコピーできませんでした。「ファイルに保存」を使ってください。',
    'Values loaded: {0}': '{0}項目の値を読み込みました。',
    'Not in this model: {0}': 'このモデルに無い名前: {0}',
    'Out of range, so set to the nearest limit: {0}': '範囲を超えていたため、上限か下限にした項目: {0}',
    'Not in the loaded values, so left as they were: {0}': '読み込んだ値に無いため、変えていない項目: {0}',
    // ---- js/pose.js
    'Turned': '回転あり',
    // ---- js/candidates.js
    'Delete the candidate "{0}"? This cannot be undone.': '候補「{0}」を削除しますか?元に戻せません。',
    'The browser could not save the values. They will be lost when you close this page.': 'ブラウザに値を保存できませんでした。このページを閉じると消えます。',
    'Continued from "{0}". Choose "Initial values" to see the values in the file.': '前回の「{0}」の値に戻しました。ファイルの値は、候補の「初期値」で見られます。',
    'The earlier unsaved values were kept as "{0}".': '前の「調整中」の値を「{0}」として残しました。',
    'Candidate {0}': '候補{0}',
    'There is already a candidate named "{0}". Use another name.': '「{0}」という名前の候補がすでにあります。別の名前にしてください。',
    'Initial values': '初期値',
    'Unsaved': '調整中',
    // ---- js/reference.js
    'Choose an image': '画像を選ぶ',
    'Change the image': '画像を替える',
    'Could not read the image "{0}".': '画像「{0}」を読めませんでした。',
    // ---- js/keys.js
    'This is not JSON, or part of it is missing.': 'JSONとして読めません。一部が欠けている可能性があります。',
    'This is not a set of shape key values.': 'シェイプキーの値のデータではありません。',
    'This version of the shape key values is not supported.': 'シェイプキーの値のデータですが、この版には対応していません。',
    'There are no shape key values in it.': 'シェイプキーの値が入っていません。',
    'The value of "{0}" is not a number.': '「{0}」の値が数値ではありません。',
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
    '"{0}": the Preserve Volume option of the Armature modifier is not applied.': '「{0}」: アーマチュアモディファイアの「体積を維持」は反映していません。',
    '"{0}" is moved by bone envelopes, which are not applied.': '「{0}」: ボーンエンベロープによる変形は反映していません。',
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
