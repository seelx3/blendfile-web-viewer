/*
 * 画面を実際に動かして確かめる。Playwright が必要。
 *
 *   python tests/sample.py sample.blend
 *   node tests/ui.js sample.blend [画面の写しを置くフォルダ]
 *
 * index.html を直接開き(file:)、パソコンとスマホの画面幅で、同じ操作をする。
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const sample = path.resolve(process.argv[2]), shots = process.argv[3];
const SCREENS = {
  pc: { viewport: { width: 1280, height: 800 } },
  phone: { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true },
};

async function check(browser, name, options) {
  const context = await browser.newContext({ ...options, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', (r) => { if (!/^(file|blob|data):/.test(r.url())) errors.push(`外部への通信: ${r.url()}`); });
  await page.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
  await page.click('[data-language=ja]');
  const shot = async (label) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}-${label}.png`) }); };
  const frame = async () => { await page.waitForTimeout(150); return (await page.locator('#stage').screenshot({ style: '#views, #message { visibility: hidden }' })).toString('base64'); };
  const tab = async (label) => { const node = page.locator(`#tabs button[data-tab=${label}]`); if (name === 'phone' && await node.getAttribute('aria-selected') !== 'true') await node.click(); };
  const fit = async () => { if (name === 'phone') await page.click('[data-cmd=menu]'); await page.click('[data-cmd=fit]'); };
  const same = async (expected, text) => assert(await frame() === expected, text); // 画像を丸ごと表示させない
  const key = (label) => page.locator('#sliders .key', { has: page.locator(`span:text-is("${label}")`) });
  const number = (label) => key(label).locator('input[type=number]');
  const type = async (label, value) => { await tab('adjust'); await number(label).fill(value); await number(label).press('Enter'); };
  const read = async () => JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  const message = () => page.textContent('#message p');
  const load = async (text) => { await tab('compare'); await page.click('#loadValues'); await page.fill('#valuesText', text); await page.click('#applyValues'); };
  const values = (map) => JSON.stringify({ format: 'blend-shape-values', version: 1, file: 'x.blend', values: map });

  await page.setInputFiles('#picker', sample);
  await page.waitForSelector('#sliders .key');

  // 長押しで文字の選択が始まらない。入力欄では選べる。パソコンでは、欄の文字も選べる
  const selects = (id) => page.locator(id).evaluate((e) => getComputedStyle(e).userSelect);
  for (const id of ['#canvas', '#file', '#language [data-language=ja]', '#views button >> nth=0']) assert.equal(await selects(id), 'none', id);
  for (const id of ['#search', '#candidateName', '#valuesText', '#message p']) assert.equal(await selects(id), 'text', id);
  assert.equal(await selects('#objects li >> nth=0'), name === 'phone' ? 'none' : 'text');

  // 面の裏側は、はじめは隠れている
  assert.equal(await page.getAttribute('[data-cmd=backs]', 'aria-pressed'), 'true');

  // 切り替えのボタンは、押した指やマウスが載ったままでも、オンとオフで見た目が違う。スマホでは、押した跡も残らない
  const look = (node) => node.evaluate((e) => { const s = getComputedStyle(e); return [s.backgroundColor, s.boxShadow].join(' '); });
  await tab('pose');
  await page.evaluate(() => { document.querySelector('#pose').open = true; });
  if (name === 'phone') await page.click('[data-cmd=menu]');
  const toggles = ['#bar [data-cmd=backs]', '#bar [data-cmd=bones]', '#bar [data-cmd=grid]', '#views [data-cmd=ortho]', '#pose [data-cmd=bones]'];
  for (const id of toggles) {
    const node = page.locator(id), looks = {};
    for (let i = 0; i < 2; i++) {
      await node.click();
      const on = await node.getAttribute('aria-pressed');
      looks[on] = await look(node);
      if (name === 'phone') {
        await page.mouse.move(0, 0);
        assert.equal(looks[on], await look(node), `押した跡が残っている: ${id}`);
      }
    }
    assert(looks.true && looks.false && looks.true !== looks.false, `オンとオフの見た目が同じ: ${id}`);
  }
  if (name === 'phone') assert.equal(await page.locator('[data-cmd=menu]').getAttribute('aria-expanded'), 'false');
  await tab('adjust');

  // 連動。4つのメッシュの「目_大きさ」が1本になる
  assert.deepEqual(await page.locator('#sliders .key span').allTextContents(), ['目_大きさ', '頬_幅', '口_開き', 'まつげ_長さ']);
  await tab('adjust');
  assert(await key('目_大きさ').locator('small').isVisible(), '値の食い違いを示していない');
  await shot('opened');

  // 食い違いがあれば、書き出す前に知らせる
  await tab('compare');
  await page.click('#copyValues');
  assert.match(await page.textContent('#conflict li'), /頭: 0\.00.*まつげ: 0\.35/);
  await shot('conflict');
  await page.click('#conflict button:text-is("キャンセル")');
  await tab('compare');
  await page.click('#copyValues');
  await page.click('#writeAnyway');
  await page.waitForSelector('#message:not([hidden])');
  assert.deepEqual(await read(), { format: 'blend-shape-values', version: 1, file: path.basename(sample), values: { 目_大きさ: 0, 頬_幅: 0, 口_開き: 0, 無効: 0.5, まつげ_長さ: 0 } });
  await page.click('#dismiss');

  // スライダーを動かすと、値がそろって形が変わる
  const before = await frame();
  const slider = key('目_大きさ').locator('input[type=range]');
  await tab('adjust');
  await slider.scrollIntoViewIfNeeded();
  const box = await slider.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  assert(Number(await number('目_大きさ').inputValue()) > 0.7);
  await tab('adjust');
  assert(await key('目_大きさ').locator('small').isHidden());
  assert.notEqual(await frame(), before, '形が変わっていない');

  // 数値の入力。範囲に収め、読めないものは元に戻す
  await type('頬_幅', '-0.255');
  assert.equal(await number('頬_幅').inputValue(), '-0.255');
  await type('頬_幅', '-7');
  assert.equal(await number('頬_幅').inputValue(), '-1.00');
  await type('頬_幅', '');
  assert.equal(await number('頬_幅').inputValue(), '-1.00');
  await tab('adjust');
  await key('頬_幅').locator('button').click();
  assert.equal(await number('頬_幅').inputValue(), '0.00');
  await tab('adjust');
  assert(await key('頬_幅').locator('button').isDisabled());

  // メッシュごと
  await tab('adjust');
  await page.uncheck('#link');
  assert.deepEqual(await page.locator('#sliders h3').allTextContents(), ['まつげ', '瞳.L', '瞳.R', '頭']);
  assert.equal(await page.locator('#sliders .key').count(), 9);
  await shot('by-mesh');
  await tab('adjust');
  await page.click('#resetKeys');
  assert.equal(await key('目_大きさ').first().locator('input[type=number]').inputValue(), '0.35');
  await tab('adjust');
  await page.check('#link');

  // 保存したファイルを読み込むと、値が戻る
  await type('目_大きさ', '0.4');
  await type('頬_幅', '-0.2');
  await tab('compare');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#saveValues')]);
  assert.equal(download.suggestedFilename(), path.basename(sample).replace('.blend', '.values.json'));
  const saved = fs.readFileSync(await download.path());
  assert.deepEqual(JSON.parse(saved).values, { 目_大きさ: 0.4, 頬_幅: -0.2, 口_開き: 0, 無効: 0.5, まつげ_長さ: 0 });
  await tab('adjust');
  await page.click('#resetKeys');
  await tab('compare');
  await page.click('#loadValues');
  await page.setInputFiles('#valuesFile', { name: 'v.json', mimeType: 'application/json', buffer: saved });
  await page.waitForSelector('#load:not([open])', { state: 'attached' });
  assert.equal(await number('目_大きさ').inputValue(), '0.40');
  assert.equal(await number('頬_幅').inputValue(), '-0.20');

  // 貼り付け。無い名前を知らせ、読めないものは断る
  await load('{"format":');
  assert.match(await page.textContent('#loadError'), /JSONとして読めません/);
  await shot('load');
  await page.click('#load button:text-is("キャンセル")');
  await load(values({ 目_大きさ: 3, 鼻_高さ: 0.5 }));
  assert.match(await message(), /1項目.*\n.*無い名前: 鼻_高さ\n.*目_大きさ\n.*頬_幅, 口_開き/);
  assert.equal(await number('目_大きさ').inputValue(), '1.00');
  await shot('loaded');
  await page.click('#dismiss');

  // スマホの配置。モデルを広く見せ、タブとメニューで欄を切り替える
  if (name === 'phone') {
    const height = async (id) => (await page.locator(id).boundingBox()).height;
    assert(await height('#bar') < 50, '上の欄が1段に収まっていない');
    assert(await height('#stage') > options.viewport.height * 0.5, 'モデルが小さい');
    for (const label of ['compare', 'pose', 'reference', 'about', 'adjust']) {
      await tab(label);
      assert(await page.locator('#panel').evaluate((e) => e.scrollWidth <= e.clientWidth), `横にはみ出している: ${label}`);
      await shot(`tab-${label}`);
    }
    // スライダーに触れて縦に送ったときは値を変えず、横に動かしたときだけ変える
    const session = await context.newCDPSession(page);
    const swipe = async (x, y, dx, dy) => {
      const send = (type, points) => session.send('Input.dispatchTouchEvent', { type, touchPoints: points });
      await send('touchStart', [{ x, y }]);
      for (let i = 1; i <= 10; i++) { await send('touchMove', [{ x: x + dx * i / 10, y: y + dy * i / 10 }]); await page.waitForTimeout(16); }
      await send('touchEnd', []);
      await page.waitForTimeout(300);
    };
    await page.click('#resetKeys');
    await page.locator('#panel').evaluate((e) => { e.scrollTop = 0; });
    const track = await key('頬_幅').locator('input[type=range]').boundingBox(), middle = track.y + track.height / 2;
    await page.evaluate(() => { window.moved = 0; addEventListener('input', () => { window.moved++; }); });
    for (const [label, dx, dy, scrolls] of [['縦', 2, -90, true], ['斜め', 50, -90, true], ['送れる端での縦', 2, 90, false], ['触れただけ', 0, 0, false]]) {
      await swipe(100, middle, dx, dy);
      assert.equal(await page.locator('#panel').evaluate((e) => e.scrollTop) > 0, scrolls, `パネルの動きが違う: ${label}`);
      assert.equal(await page.evaluate(() => window.moved), 0, `スライダーが反応した: ${label}`);
      await page.locator('#panel').evaluate((e) => { e.scrollTop = 0; });
    }
    await swipe(100, middle, 100, 3); // つまみから離れた所からでも、動かした分だけ動く
    const value = Number(await number('頬_幅').inputValue());
    assert(value > 0.3 && value < 0.7, `横に動かした分と違う: ${value}`);
    await swipe(300, middle, -290, 0);
    await swipe(300, middle, -290, 0);
    assert.equal(await number('頬_幅').inputValue(), '-1.00');
    const open = await height('#stage');
    await page.click('#tabs [data-tab=adjust]'); // 開いているタブを押すと閉じる
    assert(await page.locator('#panel').isHidden() && await height('#stage') > open);
    await page.click('#tabs [data-tab=adjust]');
    assert(await page.locator('#panel').isVisible());
    await page.click('[data-cmd=menu]');
    await shot('menu');
    await page.mouse.click(100, 400);
    assert(await page.locator('#more').isHidden());
  }

  // 開いた直後と「全体を表示」で同じ大きさになる
  await page.reload();
  await page.setInputFiles('#picker', sample);
  await page.waitForSelector('#sliders .key');
  const opened = await frame();
  await fit();
  await same(opened, '開いたときの大きさが、画面の配置に合っていない');

  // ワイヤーフレーム。どの表示にも重なり、Wキーで なし → 面に重ねる → 線だけ の順に切り替わる
  await fit();
  const noWire = await frame();
  await page.locator('#canvas').focus();
  const wire = [];
  for (const expected of ['over', 'only', 'none']) {
    await page.keyboard.press('w');
    assert.equal(await page.locator('#wireframe').inputValue(), expected);
    wire.push(await frame());
    if (expected !== 'none') await shot(`wire-${expected}`);
  }
  assert(wire[2] === noWire && new Set(wire).size === 3, 'ワイヤーフレームの切り替えが、表示に出ない');
  // 画面の狭いスマホでは欄がメニューの中にあるので、値を直接変える
  const pick = (id, value) => page.locator(id).evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event('change')); }, value);
  for (const mode of ['toon', 'texture', 'clay', 'lit']) {
    await pick('#mode', mode);
    const plain = await frame();
    await pick('#wireframe', 'over');
    assert.notEqual(await frame(), plain, `線が重なっていない: ${mode}`);
    await shot(`wire-${mode}`);
    await pick('#wireframe', 'none');
    await same(plain, `線を消しても戻らない: ${mode}`);
  }

  // 視点と平行投影。向きだけが変わり、押し直せば同じ表示に戻る
  await fit();
  const front = await frame();
  await page.click('[data-cmd=diagonal]');
  assert.notEqual(await frame(), front);
  await page.click('[data-cmd=front]');
  await same(front);
  await page.click('[data-cmd=ortho]');
  await page.click('[data-cmd=side]');
  const bare = await frame();
  await page.click('[data-cmd=diagonal]');
  const diagonal = await frame();
  await page.click('[data-cmd=ortho]');

  // トゥーン表示。設定の欄は、選んでいる間だけ出る。形を変えると、輪郭線もついてくる
  const mode = async (value) => { if (name === 'phone') await page.click('[data-cmd=menu]'); await page.selectOption('#mode', value); if (name === 'phone') await page.mouse.click(100, 400); };
  const toon = async (label, value) => { await tab('about'); const input = page.locator(`[data-toon=${label}] input[type=number]`); await input.fill(value); await input.press('Enter'); };
  await fit();
  await tab('about');
  assert(await page.locator('#toon').isHidden());
  const shaded = await frame();
  await mode('toon');
  assert(await page.locator('#toon').isVisible() && await page.locator('#resetToon').isDisabled());
  const cartoon = await frame();
  assert.notEqual(cartoon, shaded, 'トゥーン表示に変わっていない');
  await shot('toon');
  for (const [label, value] of [['range', '70'], ['blur', '60'], ['strength', '20'], ['across', '90'], ['up', '-40'], ['outline', '0'], ['rim', '100']]) {
    await toon(label, value);
    assert.notEqual(await frame(), cartoon, `設定が効いていない: ${label}`);
    await page.click('#resetToon');
    await same(cartoon, `設定が戻っていない: ${label}`);
  }
  await toon('outline', '9');
  assert.equal(await page.locator('[data-toon=outline] input[type=number]').inputValue(), '5');
  const cheeks = await number('頬_幅').inputValue();
  await type('頬_幅', '0.8');
  const bent = await frame();
  await mode('lit'); // 選び直すと、すべて作り直す
  await mode('toon');
  await same(bent, '輪郭線が形についてきていない');
  await type('頬_幅', cheeks);
  await page.click('[data-cmd=ortho]');
  await tab('about');
  await page.click('#resetToon');
  await shot('toon-ortho');
  await page.click('[data-cmd=ortho]');
  await fit();
  await same(cartoon, 'トゥーン表示が元に戻らない');
  await mode('lit');
  await same(shaded, '元の表示に戻らない');

  // 下絵。左上だけが緑の、赤い絵を重ねる。選ぶと、見える視点に切り替わる
  const picture = Buffer.from(await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 300, height: 400 }), c = canvas.getContext('2d');
    c.fillStyle = '#f00'; c.fillRect(0, 0, 300, 400);
    c.fillStyle = '#0f0'; c.fillRect(0, 0, 150, 200);
    return canvas.toDataURL().split(',')[1];
  }), 'base64');
  const field = async (name, value) => { const input = page.locator(`[data-field=${name}] input[type=number]`); await input.fill(value); await input.press('Enter'); };
  /** 3D表示の、中央から (x, y) 画素の位置の色。 */
  const color = async (x, y) => page.evaluate(async ([data, dx, dy]) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const c = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d');
    c.drawImage(image, 0, 0);
    const [r, g] = c.getImageData(image.width / 2 + dx, image.height / 2 + dy, 1, 1).data;
    return r > 250 && g < 5 ? '赤' : g > 250 && r < 5 ? '緑' : 'ほか';
  }, [await frame(), x, y]);
  const corners = async () => [await color(-40, -40), await color(40, -40), await color(-40, 40)].join('');
  for (const side of ['front', 'side']) {
    await tab('reference');
    await page.click(`[data-sheet=${side}]`);
    await page.setInputFiles('#sheetFile', { name: 'a.png', mimeType: 'image/png', buffer: picture });
    await page.waitForSelector('#sheetTools:not([hidden])');
    assert.equal(await corners(), 'ほかほかほか');
    await shot(`reference-${side}`);
    await field('opacity', '100');
    assert.equal(await corners(), '緑赤赤', side);
    await page.check('#flipSheet');
    assert.equal(await corners(), '赤緑赤', side);
    await page.uncheck('#flipSheet');
    await field('x', '30'); // 右へ動かすと、中央は緑の側になる
    assert.equal(await color(20, -40), '緑', side);
    await field('x', '0');
    await field('y', '30');
    assert.equal(await color(-40, 40), '赤', side);
    await field('y', '-30');
    assert.equal(await color(-40, 20), '緑', side);
    await field('y', '0');
  }
  // 貼り付け。コピーした画像を、ボタンとキーで下絵にする
  const copy = (type, text) => page.evaluate(async ([kind, data]) => {
    const bytes = kind === 'text/plain' ? data : Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const blob = new Blob([bytes], { type: kind });
    await navigator.clipboard.write([new ClipboardItem({ [kind]: blob })]);
  }, [type, text]);
  await page.click('#removeSheet');
  await copy('text/plain', 'x');
  await page.click('#pasteSheet');
  await page.waitForSelector('#message:not([hidden])');
  assert.match(await message(), /コピーした画像が見つかりません/);
  await page.click('#dismiss');
  assert(await page.locator('#sheetTools').isHidden());
  await page.evaluate(() => { const { clipboard } = navigator; clipboard.read = async () => { delete clipboard.read; throw new DOMException('', 'NotAllowedError'); }; }); // Safariで「ペースト」の外を押したとき
  await page.click('#pasteSheet');
  await page.waitForSelector('#message:not([hidden])');
  assert.match(await message(), /貼り付けませんでした/);
  await page.click('#dismiss');
  await copy('image/png', picture.toString('base64'));
  await page.click('#pasteSheet');
  await page.waitForSelector('#sheetTools:not([hidden])');
  await shot('reference-paste');
  await field('opacity', '100');
  assert.equal(await corners(), '緑赤赤', '貼り付けた画像が下絵になっていない');
  await page.click('#removeSheet');
  if (name === 'phone') await tab('adjust');
  else await page.click('[data-cmd=panel]');
  await page.focus('#canvas');
  await page.keyboard.press('Control+V');
  await page.locator('#sheetTools').waitFor(); // 下絵の欄も開く
  await field('opacity', '100');
  assert.equal(await corners(), '緑赤赤', 'キーで貼り付けた画像が下絵になっていない');

  await field('opacity', '0');
  await same(bare, '下絵が無いときと同じにならない');
  await field('opacity', '100');
  await page.click('[data-cmd=diagonal]');
  await same(diagonal, '斜めで下絵が見えている');
  await tab('reference');
  assert(await page.locator('#sheetHidden').isVisible());
  await page.click('[data-cmd=side]');
  await page.click('[data-cmd=ortho]');
  assert.equal(await color(-40, -40), 'ほか', '透視投影で下絵が見えている');
  await tab('reference');
  await page.click('[data-sheet=side]');
  assert.equal(await corners(), '緑赤赤');
  await page.setInputFiles('#sheetFile', { name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('x') });
  await page.waitForSelector('#message:not([hidden])');
  assert.match(await message(), /bad\.png/);
  await page.click('#dismiss');
  await tab('reference');
  for (const side of ['side', 'front']) { await page.click(`[data-sheet=${side}]`); await page.click('#removeSheet'); }
  assert(await page.locator('#sheetTools').isHidden());
  await page.click('[data-cmd=ortho]');
  await fit();

  // ポーズ。一覧から選ぶと、モデルの上で強調される。その場所を押しても同じボーンを選べる
  const spot = async (kind) => page.evaluate(async ([data, kind]) => { // 3D表示の中で、色の合う画素の並び。画面での位置にする
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const c = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d'), out = [];
    c.drawImage(image, 0, 0);
    const pixels = c.getImageData(0, 0, image.width, image.height).data, { left, top } = document.querySelector('#stage').getBoundingClientRect();
    const ok = { 橙: (r, g, b) => r > 170 && g > 80 && g < 170 && b < 90 && r - b > 110, 青: (r, g, b) => b > 200 && r < 40 && g < 40 }[kind];
    for (let i = 0; i < pixels.length; i += 4) if (ok(pixels[i], pixels[i + 1], pixels[i + 2])) out.push([left + ((i / 4) % image.width), top + Math.floor(i / 4 / image.width)]);
    return out;
  }, [await frame(), kind]);
  const marker = async () => { const all = await spot('橙'); assert(all.length > 20, '選んだボーンが強調されていない'); return all[all.length >> 1]; };
  const bone = (label) => page.locator(`#bones button:text-is("${label}")`);
  const angle = async (axis) => Number(await page.locator(`[data-turn="${axis}"] input[type=number]`).inputValue());
  const turn = async (axis, value) => { const input = page.locator(`[data-turn="${axis}"] input[type=number]`); await input.fill(value); await input.press('Enter'); };
  const press = async ([x, y]) => (name === 'phone' ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  const shown = () => page.getAttribute('#pose [data-cmd=bones]', 'aria-pressed');
  await page.locator('#objects li', { hasText: '頭' }).locator('input').evaluate((e) => e.click()); // 強調の色と見分けやすくする
  await tab('pose');
  assert.equal(await shown(), String(name === 'phone')); // スマホでは、欄を開くとボーンが出る
  assert.deepEqual(await page.locator('#bones button').allTextContents(), ['上腕', '前腕', '手']);
  assert(await page.locator('#resetPose').isDisabled() && await page.locator('#boneTools').isHidden());
  await bone('前腕').click();
  assert.equal(await shown(), 'true');
  const straight = await frame(), forearm = await marker();
  await shot('pose-selected');
  await bone('上腕').click();
  await press(forearm);
  assert.equal(await page.textContent('#boneName'), '前腕');
  await same(straight, '選び直すと、表示が変わった');
  await turn(2, '-60');
  await page.waitForTimeout(100);
  assert.notEqual(await frame(), straight, 'ボーンが回っていない');
  assert.equal(await bone('前腕').getAttribute('class'), 'turned');
  await shot('pose-turned');
  await turn(2, '500');
  assert.equal(await angle(2), 180);
  await page.click('#resetBone');
  await same(straight, '戻した形が、元と違う');

  // 輪をドラッグすると、視点はそのままでボーンだけが回る
  await fit();
  const ring = await spot('青'), solid = await spot('橙'), rest = await frame();
  assert(ring.length > 20, '輪が出ていない');
  const [grab, drop] = [ring[ring.length >> 1], ring[0]];
  const touch = await context.newCDPSession(page);
  const send = (type, ...points) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  if (name === 'phone') { await send('touchStart', grab); await send('touchMove', drop); await send('touchEnd'); }
  else { await page.mouse.move(...grab); await page.mouse.down(); await page.mouse.move(...drop, { steps: 5 }); await page.mouse.up(); await page.mouse.move(5, 300); }
  await page.waitForTimeout(100);
  assert(Math.abs(await angle(2)) > 5 && !await angle(0) && !await angle(1), 'Z軸の輪で回っていない');
  await shot('pose-ring');
  await page.click('#resetPose');
  await same(rest, '輪で回したときに視点が動いたか、戻っていない');

  // 輪の上から2本指で広げたときは、回さずに拡大する
  if (name === 'phone') {
    await send('touchStart', grab);
    await send('touchMove', drop);
    assert.notEqual(await angle(2), 0);
    const [x, y] = drop;
    await send('touchStart', drop, [x + 40, y]);
    assert.equal(await angle(2), 0);
    await send('touchMove', [x - 1, y], [x + 41, y]); // 広げたのは2画素なので、見た目は5%ほどしか変わらない
    const extent = (all) => { const xs = all.map((p) => p[0]), low = Math.min(...xs), high = Math.max(...xs); return [high - low, (low + high) / 2, all[all.length >> 1][1]]; };
    const was = extent(solid), now = extent(await spot('橙'));
    assert(now.every((v, i) => Math.abs(v - was[i]) <= 6), `2本目の指で視点が飛んだ(幅、位置): ${was} → ${now}`);
    for (const d of [20, 40, 60]) await send('touchMove', [x - d, y], [x + 40 + d, y]);
    await send('touchEnd');
    assert.equal(await angle(2), 0, '2本指の操作でボーンが回った');
    assert.notEqual(await frame(), rest, '2本指で拡大できない');
    await tab('adjust');
    assert.equal(await shown(), 'false');
    await tab('pose');
    await bone('手').click();
    await page.click('#pose [data-cmd=bones]'); // 自分で隠したら、パネルを閉じて開き直しても隠れたまま
    for (let i = 0; i < 2; i++) { await page.click('#tabs [data-tab=pose]'); assert.equal(await shown(), 'false'); }
  } else await page.click('#pose [data-cmd=bones]');
  await page.fill('#searchBones', '腕');
  assert.equal(await page.locator('#bones button').count(), 2);
  await page.fill('#searchBones', '');
  await tab('adjust');
  await page.locator('#objects li', { hasText: '頭' }).locator('input').evaluate((e) => e.click());
  await fit();

  // 候補。動かした値は選んでいる候補に入り、切り替えても視点は変わらない
  const chip = (label) => page.locator(`#candidates button:text-is("${label}")`);
  const chips = () => page.locator('#candidates button').allTextContents();
  const choose = async (label) => { await tab('compare'); await chip(label).click(); };
  const chosen = () => page.locator('#candidates [aria-pressed=true]').textContent();
  const eye = () => number('目_大きさ').inputValue(), cheek = () => number('頬_幅').inputValue(), mouth = () => number('口_開き').inputValue();
  const keep = async (text) => { await tab('compare'); await page.fill('#candidateName', text); await page.press('#candidateName', 'Enter'); };
  const undo = async () => { await tab('compare'); await page.click('#undo'); };
  const reopen = async () => {
    await page.reload();
    await page.setInputFiles('#picker', sample);
    await page.waitForSelector('#sliders .key');
  };
  await choose('初期値');
  assert(await page.locator('#candidateTools').isHidden());
  const canvas = await page.locator('#canvas').boundingBox();
  await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + 60);
  await page.mouse.down();
  await page.mouse.move(canvas.x + canvas.width / 2 + 60, canvas.y + 80, { steps: 4 });
  await page.mouse.up();
  const initial = await frame();
  if (await chip('調整中').count()) { await choose('調整中'); await page.click('#remove'); await page.click('#removeNow'); }
  assert.deepEqual(await chips(), ['初期値']);

  // 「初期値」から動かすと「調整中」になり、名前を付けて残すと候補になる
  await type('目_大きさ', '0.8');
  assert.deepEqual([await chips(), await chosen()], [['初期値', '調整中'], '調整中']);
  await keep('大きい目');
  assert.deepEqual([await chips(), await chosen()], [['初期値', '大きい目'], '大きい目']);
  const large = await frame();
  await keep('');
  await type('頬_幅', '0.5'); // 候補1だけが変わる
  assert.deepEqual([await chips(), await chosen()], [['初期値', '大きい目', '候補1'], '候補1']);
  await choose('大きい目');
  assert.equal(await cheek(), '0.00');
  await same(large, '候補の形か視点が違う');
  await choose('初期値');
  await same(initial, '初期値の形か視点が違う');
  await choose('候補1');
  assert.equal(await cheek(), '0.50');
  await keep('大きい目');
  assert.match(await message(), /すでにあります/);
  await page.click('#dismiss');

  // 「元に戻す」。選んだ時点か、まとめて変える前に戻る
  await choose('大きい目');
  await choose('候補1');
  assert(await page.locator('#undo').isDisabled());
  await type('頬_幅', '0.6');
  await type('目_大きさ', '-1');
  await tab('compare');
  await page.locator('#candidates').scrollIntoViewIfNeeded();
  await shot('candidates');
  await undo();
  assert.deepEqual([await eye(), await cheek(), await chosen()], ['0.80', '0.50', '候補1']);
  await type('頬_幅', '0.6');
  await tab('adjust');
  await page.click('#resetKeys');
  assert.equal(await eye(), '0.00');
  await undo();
  assert.deepEqual([await eye(), await cheek()], ['0.80', '0.60']);
  await load(values({ 目_大きさ: -0.3 }));
  await page.click('#dismiss');
  await undo();
  assert.equal(await eye(), '0.80');

  // 前の「調整中」があるときに「初期値」から別の値を作っても、前の値は候補として残る
  await choose('初期値');
  await type('口_開き', '0.4');
  await choose('初期値');
  await type('口_開き', '0.9');
  assert.match(await message(), /「候補2」として残しました/);
  await page.click('#dismiss');
  assert.deepEqual(await chips(), ['初期値', '大きい目', '候補1', '候補2', '調整中']);
  await undo();
  assert.deepEqual([await chosen(), await mouth()], ['初期値', '0.00']);
  await choose('候補2');
  assert.equal(await mouth(), '0.40');
  await choose('初期値');
  await type('口_開き', '0.7');

  // 動かした直後に閉じても、開き直すと続きから始まる
  await reopen();
  assert.deepEqual([await chosen(), await mouth()], ['調整中', '0.70']);
  assert.match(await message(), /前回の「調整中」/);
  await shot('continued');
  await page.click('#dismiss');
  await choose('候補1');
  await type('頬_幅', '-0.45');
  await page.waitForTimeout(700); // 閉じるときの保存に頼らず、時間がたてば保存される
  assert.match(await page.evaluate((file) => localStorage.getItem(`blend-viewer.candidates:${file}`), path.basename(sample)), /-0\.45/);
  await reopen();
  assert.deepEqual([await chosen(), await eye(), await cheek()], ['候補1', '0.80', '-0.45']);

  // 別のタブで変えた候補が、こちらにも出る
  const other = await context.newPage();
  await other.goto(page.url());
  await other.setInputFiles('#picker', sample);
  await other.waitForSelector('#sliders .key');
  const theirs = other.locator('#sliders .key', { has: other.locator('span:text-is("頬_幅")') }).locator('input[type=number]');
  if (name === 'phone') await other.click('#tabs [data-tab=adjust]').catch(() => {});
  await theirs.evaluate((e) => { e.value = '0.25'; e.dispatchEvent(new Event('change')); });
  await page.waitForFunction(() => [...document.querySelectorAll('#sliders input[type=number]')].some((e) => e.value === '0.25'));
  await other.close();

  // 削除すると「初期値」に戻る。ほかのファイルには影響しない
  await choose('候補1');
  await page.click('#remove');
  await page.click('#removeNow');
  assert.deepEqual([await chips(), await chosen()], [['初期値', '大きい目', '候補2', '調整中'], '初期値']);
  await page.setInputFiles('#picker', { name: 'other.blend', mimeType: '', buffer: fs.readFileSync(sample) });
  await page.waitForFunction(() => document.querySelector('#file').textContent === 'other.blend');
  assert.deepEqual(await chips(), ['初期値']);

  await load(values({ 鼻_高さ: 0.5 }));
  await page.click('[data-language=en]');
  assert.match(await message(), /Not in this model: 鼻_高さ/);

  // ファイル名が長くても、上のボタンは縮まず、文字が隣に重ならない
  for (const language of ['ja', 'en']) {
    await page.click(`[data-language=${language}]`);
    await page.evaluate(() => { document.querySelector('#file').textContent = `${'長いファイル名_'.repeat(20)}.blend`; });
    assert.deepEqual(await page.locator('#bar > button:visible').evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent)), [], `縮んだボタン: ${language}`);
  }

  // 「戻る」1回では閉じずに知らせる。操作を続けると知らせは消え、次の「戻る」でも閉じない
  const back = () => page.evaluate(() => new Promise((resolve) => { addEventListener('popstate', () => resolve(), { once: true }); history.back(); }));
  const length = await page.evaluate(() => history.length);
  for (let i = 0; i < 2; i++) {
    await back();
    assert.match(await message(), /Go back once more/);
    if (!i) await shot('leaving');
    await press([100, 300]);
    assert(await page.locator('#message').isHidden(), '操作しても、知らせが残っている');
    assert.equal(await page.evaluate(() => history.length), length, '履歴が増え続けている');
  }

  for (const id of ['html', '#panel']) assert(await page.locator(id).evaluate((e) => e.scrollWidth <= e.clientWidth), `横にはみ出している: ${id}`);
  assert.deepEqual(errors, []);
  await context.close();
  console.log(`OK ${name}`);
}

// 控え(クリップボードなど)が混ざらないよう、別々のブラウザで同時に動かす
Promise.all(Object.entries(SCREENS).map(async ([name, options]) => {
  const browser = await chromium.launch();
  try { await check(browser, name, options); } finally { await browser.close(); }
})).catch((e) => { console.error(e); process.exitCode = 1; });
