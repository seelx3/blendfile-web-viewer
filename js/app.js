/* 画面の操作。ファイルを受け取り、scene.js で読み、view.js に渡す。シェイプキーの調整は adjust.js、候補の比較は candidates.js、トゥーン表示の調整は shading.js、ポーズは pose.js、下絵は reference.js が受け持つ。 */
(function () {
  'use strict';

  const { t } = I18n;
  const $ = (selector) => document.querySelector(selector);
  const view = new View($('#canvas'));
  const textures = new Map(); // 受け取った画像。小文字のファイル名 → File
  let scene = null, fileName = '', message = null;

  // ---- 開く

  const isBlend = (file) => /\.blend$/i.test(file.name);
  const isPicture = (file) => file.type.startsWith('image/') || /\.(tga|psd|dds|exr|hdr|tiff?)$/i.test(file.name);
  const pause = () => new Promise((resolve) => { requestAnimationFrame(() => setTimeout(resolve)); });

  async function take(files) {
    const blends = files.filter(isBlend).sort((a, b) => b.lastModified - a.lastModified), pictures = files.filter(isPicture);
    if (!blends.length && !pictures.length) return say('No .blend file or image was found.');
    if (!blends.length && !scene) return say('Open a .blend file first, then add its textures.');
    say(null);
    guard();
    $('#busy').hidden = false;
    await pause(); // 重い処理の前に「読み込み中」を描かせる
    try {
      if (blends.length) {
        const next = Scene.read(await Blend.parse(await blends[0].arrayBuffer()));
        textures.clear();
        scene = next;
        fileName = blends[0].name;
        view.show(scene);
        adjust.open(scene, fileName);
        candidates.open(fileName);
        pose.open(scene);
      }
      for (const file of pictures) textures.set(file.name.toLowerCase(), file);
      await view.loadTextures(textures);
      refresh();
      if (blends.length) { // 詳細パネルが出て、モデルを描く場所の形が変わった後に合わせ直す
        redrawNow(); // 前回の値に戻した形で合わせる
        view.fit();
      }
      if (blends.length > 1) say('The folder has {0} .blend files. The newest one, "{1}", was opened.', blends.length, fileName);
      else if (!scene.objects.length) say('This file has no mesh to show.');
    } catch (e) {
      if (!(e instanceof Blend.BlendError)) console.error(e);
      say(...(e instanceof Blend.BlendError ? [e.message, ...e.values] : ['Could not read the file: {0}', e.message]));
    } finally {
      $('#busy').hidden = true;
    }
  }

  /** ドロップされたフォルダの中身も集める。 */
  async function dropped(transfer) {
    const entries = [...transfer.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
    if (!entries.length) return [...transfer.files];
    const files = [];
    const visit = async (entry) => {
      if (entry.isFile) files.push(await new Promise((resolve, reject) => { entry.file(resolve, reject); }));
      else if (entry.isDirectory) {
        const reader = entry.createReader();
        for (;;) { // 1回で最大100件しか返らない
          const batch = await new Promise((resolve, reject) => { reader.readEntries(resolve, reject); });
          if (!batch.length) break;
          for (const child of batch) await visit(child);
        }
      }
    };
    for (const entry of entries) await visit(entry);
    return files;
  }

  // ---- 表示

  /** 「文, 値...」で1文、「[文, 値...], ...」で1行ずつ並べて知らせる。null で消す。 */
  function say(...entry) {
    message = entry[0] ? entry : null;
    showMessage();
  }

  /** 読むだけでよいお知らせ。しばらくすると消える。 */
  function tell(...entry) {
    say(...entry);
    const mine = message;
    setTimeout(() => { if (message === mine) say(null); }, 8000);
  }

  function showMessage() {
    $('#message').hidden = !message;
    if (message) $('#message p').textContent = Array.isArray(message[0]) ? message.map((line) => t(...line)).join('\n') : t(...message);
  }

  const element = (tag, text, ...children) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    node.append(...children);
    return node;
  };

  function refresh() {
    const ready = Boolean(scene);
    $('#empty').hidden = ready;
    $('#panel').hidden = !ready || !pressed('panel');
    for (const node of document.querySelectorAll('[data-needs=scene]')) {
      node.hidden = !ready;
    }
    $('#file').textContent = fileName;
    document.title = ready ? `${fileName} - Blend File Web Viewer` : 'Blend File Web Viewer';
    showMessage();
    if (!ready) return;

    const triangles = scene.objects.reduce((sum, o) => sum + (view.isVisible(o) ? o.shape.corners.length / 3 : 0), 0);
    const version = `${Math.floor(scene.version / 100)}.${scene.version % 100}`;
    $('#summary').textContent = t('Saved by Blender {0}. {1} triangles shown.', version, triangles.toLocaleString(I18n.language));

    $('#notices').hidden = !scene.notices.length;
    $('#notices ul').replaceChildren(...scene.notices.map((n) => element('li', t(...n))));

    $('#objects ul').replaceChildren(...scene.objects.map((object) => {
      const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: view.isVisible(object) });
      box.addEventListener('change', () => { view.setVisible(object, box.checked); refresh(); });
      return element('li', '', element('label', '', box, element('span', object.name)));
    }));

    const states = { ok: null, missing: 'Not in the file. Add "{0}".', failed: 'This image format cannot be shown.' };
    $('#images').hidden = !view.images.size;
    $('#images ul').replaceChildren(...[...view.images].map(([image, { state }]) => element('li', image.name, ...(states[state] ? [element('small', t(states[state], image.fileName))] : []))));
    adjust.show();
    pose.show();
    shading.show();
    showViews();
    showTabs();
  }

  let queued = new Set(), posed = false, waiting = 0;
  function redraw(objects) {
    waiting ||= requestAnimationFrame(redrawNow);
    for (const o of objects) queued.add(o);
  }
  /** ボーンを回した後に呼ぶ。 */
  function repose() { posed = true; redraw([]); }
  function redrawNow() {
    cancelAnimationFrame(waiting);
    const list = queued;
    queued = new Set();
    waiting = 0;
    if (posed) { for (const o of scene.pose()) list.add(o); view.pose(); }
    posed = false;
    for (const o of list) view.update(o);
  }

  // ---- 縦長の画面の配置。詳細パネルの欄を、タブで1つずつ見せる(style.css の 700px)

  const narrow = matchMedia('(max-width: 700px)');
  let page = 'adjust';

  function showTabs() {
    // シェイプキーやボーンの無いモデル
    const empty = [...($('#keys').hidden ? ['adjust', 'compare'] : []), ...($('#pose').hidden ? ['pose'] : [])];
    if (empty.includes(page)) page = 'about';
    $('#panel').dataset.page = page;
    for (const tab of document.querySelectorAll('#tabs button')) {
      tab.disabled = empty.includes(tab.dataset.tab);
      tab.setAttribute('aria-selected', String(tab.dataset.tab === page && pressed('panel')));
    }
  }

  /** 開いているタブを押すとパネルを閉じて、モデルを大きく見せる。 */
  function openTab(name) {
    const moved = name !== page;
    if (!moved || !pressed('panel')) flip('panel');
    page = name;
    refresh();
    $('#panel').scrollTop = 0;
    // ポーズの欄にいる間だけボーンを見せる。自分で切り替えたときは、そのままにする
    if (moved && name === 'pose' && !view.showBones) { showBones(true); lent = true; }
    else if (name !== 'pose' && lent) showBones(false);
  }

  let lent = false; // タブに合わせて、ボーンを表示しているか
  function showBones(on) {
    view.showBones = on;
    lent = false;
    for (const node of document.querySelectorAll('[data-cmd=bones]')) node.setAttribute('aria-pressed', String(on));
    view.toggle();
  }

  /** モデルの上でボーンを選んだとき、パネルが開いていれば、その欄を見せる。 */
  function revealPose() {
    if (!pressed('panel')) return;
    if (narrow.matches) { if (page !== 'pose') openTab('pose'); $('#panel').scrollTop = 0; }
    else { $('#pose').open = true; $('#pose').scrollIntoView({ block: 'start' }); }
  }

  /** 貼り付けた下絵を調整できるよう、その欄を見せる。 */
  function revealReference() {
    if (narrow.matches) { if (page !== 'reference' || !pressed('panel')) openTab('reference'); return; }
    if (!pressed('panel')) commands.panel();
    $('#reference').open = true;
    $('#reference').scrollIntoView({ block: 'nearest' });
  }

  /** 縦長の画面では見出しを出さないので、折りたたんだ欄も開いておく。 */
  function unfold() { if (narrow.matches) for (const section of document.querySelectorAll('#panel details')) section.open = true; }

  function openMenu(open) {
    $('#more').classList.toggle('open', open);
    button('menu').setAttribute('aria-expanded', String(open));
  }

  const adjust = new Adjust({ redraw, say, tell });
  const candidates = new Candidates({ adjust, say, tell });
  const pose = new Pose({ view, repose, showBones: () => { if (!view.showBones) showBones(true); }, reveal: revealPose });

  const shading = new Shading({ view });
  const reference = new Reference({ view, say, tell });
  function showViews() {
    document.querySelector('[data-cmd=ortho]').setAttribute('aria-pressed', String(view.isOrthographic));
    reference.show();
  }
  view.onLook = showViews;

  // ---- 操作

  const button = (cmd) => $(`#bar [data-cmd=${cmd}]`);
  const pressed = (cmd) => button(cmd).getAttribute('aria-pressed') === 'true';
  const flip = (cmd) => { button(cmd).setAttribute('aria-pressed', String(!pressed(cmd))); return pressed(cmd); };

  const commands = {
    open: () => $('#picker').click(),
    addTextures: () => $('#pictures').click(),
    wireframe: () => {
      const select = $('#wireframe');
      select.selectedIndex = (select.selectedIndex + 1) % select.length;
      select.dispatchEvent(new Event('change'));
    },
    backs: () => { view.hideBacks = flip('backs'); view.applyMaterials(); },
    bones: () => {
      showBones(!view.showBones);
      if (view.showBones && !view.selected && !narrow.matches) revealPose(); // 選び方を見せる
    },
    grid: () => { view.showGrid = flip('grid'); view.toggle(); },
    fit: () => view.fit(),
    front: () => view.look('front'),
    side: () => view.look('side'),
    diagonal: () => view.look('diagonal'),
    ortho: () => view.setOrthographic(!view.isOrthographic),
    panel: () => { flip('panel'); refresh(); },
    menu: () => openMenu(!$('#more').classList.contains('open')),
    help: () => $('#help').showModal(),
  };

  for (const node of document.querySelectorAll('[data-cmd]')) node.addEventListener('click', () => commands[node.dataset.cmd]());
  for (const tab of document.querySelectorAll('#tabs button')) tab.addEventListener('click', () => openTab(tab.dataset.tab));
  narrow.addEventListener('change', unfold);
  unfold();
  // メニューは、外を押すか、画面が変わる操作を選んだら閉じる。表示の切り替えは続けて選べるよう、開いたままにする
  addEventListener('pointerdown', (event) => { if (!event.target.closest('#more, [data-cmd=menu]')) openMenu(false); });
  for (const cmd of ['addTextures', 'fit', 'help']) button(cmd).addEventListener('click', () => openMenu(false));
  for (const id of ['#picker', '#pictures']) {
    $(id).addEventListener('change', (event) => {
      const files = [...event.target.files];
      event.target.value = '';
      if (files.length) take(files);
    });
  }
  $('#mode').addEventListener('change', (event) => { view.mode = event.target.value; view.applyMaterials(); shading.show(); });
  $('#wireframe').addEventListener('change', (event) => { view.wireframe = event.target.value; view.applyMaterials(); });
  $('#dismiss').addEventListener('click', () => say(null));
  for (const node of document.querySelectorAll('[data-language]')) node.addEventListener('click', () => { I18n.set(node.dataset.language); refresh(); });

  addEventListener('keydown', (event) => {
    if (event.key === 'Escape') openMenu(false);
    if ($('dialog[open]') || !$('#busy').hidden) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o') { event.preventDefault(); commands.open(); return; }
    if (event.ctrlKey || event.metaKey || event.altKey || event.target.matches('input[type=search], input[type=text], input[type=number], select')) return;
    if (event.key === '?') commands.help();
    const cmd = { f: 'fit', w: 'wireframe', c: 'backs', b: 'bones', g: 'grid', p: 'panel', 1: 'front', 3: 'side', 5: 'ortho' }[event.key.toLowerCase()];
    if (cmd && scene) commands[cmd]();
  });

  // 画像の貼り付け(Ctrl+V)は下絵にする。入力欄では、文字もコピーされていれば文字を優先する
  addEventListener('paste', async (event) => {
    if (!scene || $('dialog[open]') || !$('#busy').hidden) return;
    const file = [...event.clipboardData.files].find((f) => f.type.startsWith('image/'));
    if (!file || (event.target.matches?.('input') && event.clipboardData.types.includes('text/plain'))) return;
    event.preventDefault();
    await reference.load(file, t('pasted image'));
    revealReference();
  });

  addEventListener('dragover', (event) => { event.preventDefault(); document.body.classList.add('dropping'); });
  addEventListener('dragleave', (event) => { if (!event.relatedTarget) document.body.classList.remove('dropping'); });
  addEventListener('drop', async (event) => {
    event.preventDefault();
    document.body.classList.remove('dropping');
    if ($('#busy').hidden) take(await dropped(event.dataTransfer));
  });

  // ---- 「戻る」で誤って閉じるのを防ぐ
  //
  // Androidでは、画面の端からのスワイプが「戻る」になる。ファイルを開いたら履歴を1つ足しておき、1回目の「戻る」はそれを消すだけにする。
  // 足し直すのは、次に画面を操作したとき。Chromeの「戻る」ボタンは、操作を受けていないページが足した履歴を飛ばすので、
  // 「戻る」の直後に足しても効かない。操作せずにもう一度戻れば、そのまま閉じる。

  const GUARD = 'guard';
  const guarded = () => history.state === GUARD; // 再読み込みしても履歴は残るので、変数では持たない
  let leaving = null; // 出している案内

  function guard() {
    if (!guarded()) history.pushState(GUARD, '');
    if (leaving && message === leaving) say(null);
    leaving = null;
  }

  addEventListener('popstate', () => {
    if (guarded()) return guard(); // 「進む」で戻ってきた。案内を消す
    openMenu(false);
    say('Go back once more to leave the viewer. To stay, just keep using it.');
    leaving = message;
  });
  // 端からのスワイプは pointerdown の後に取り消されるので、離したときに見る。マウスの「戻る」ボタンは操作に数えない
  for (const type of ['pointerup', 'click']) {
    addEventListener(type, (event) => { if (scene && !guarded() && event.button <= 2 && navigator.userActivation?.isActive !== false) guard(); }, true);
  }

  refresh();

  // ---- オフライン対応(sw.js)
  //
  // http: では登録しない。手元のサーバーで開発や検証をするとき、控えの古いファイルが出るのを防ぐため。

  if (location.protocol === 'https:' && 'serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data === 'updated' && !message) say('The viewer has been updated. The new version will be used the next time you open it.');
    });
    addEventListener('load', () => {
      const { controller } = navigator.serviceWorker; // 初めて開いたときはない
      if (controller) controller.postMessage('refresh');
      navigator.serviceWorker.register('sw.js').catch((e) => console.warn('オフライン対応:', e));
    });
  }
})();
