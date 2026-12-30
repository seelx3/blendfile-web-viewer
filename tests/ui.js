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
  const frame = async () => { await page.waitForTimeout(150); return (await page.locator('#stage').screenshot()).toString('base64'); };
  const key = (label) => page.locator('.key', { has: page.locator(`span:text-is("${label}")`) });
  const number = (label) => key(label).locator('input[type=number]');
  const type = async (label, value) => { await number(label).fill(value); await number(label).press('Enter'); };
  const read = async () => JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  const message = () => page.textContent('#message p');
  const load = async (text) => { await page.click('#loadValues'); await page.fill('#valuesText', text); await page.click('#applyValues'); };
  const values = (map) => JSON.stringify({ format: 'blend-shape-values', version: 1, file: 'x.blend', values: map });

  await page.setInputFiles('#picker', sample);
  await page.waitForSelector('.key');

  // 連動。4つのメッシュの「目_大きさ」が1本になる
  assert.deepEqual(await page.locator('.key span').allTextContents(), ['目_大きさ', '頬_幅', '口_開き', 'まつげ_長さ']);
  assert(await key('目_大きさ').locator('small').isVisible(), '値の食い違いを示していない');
  await shot('opened');

  // 食い違いがあれば、書き出す前に知らせる
  await page.click('#copyValues');
  assert.match(await page.textContent('#conflict li'), /頭: 0\.00.*まつげ: 0\.35/);
  await shot('conflict');
  await page.click('#conflict button:text-is("キャンセル")');
  await page.click('#copyValues');
  await page.click('#writeAnyway');
  await page.waitForSelector('#message:not([hidden])');
  assert.deepEqual(await read(), { format: 'blend-shape-values', version: 1, file: path.basename(sample), values: { 目_大きさ: 0, 頬_幅: 0, 口_開き: 0, 無効: 0.5, まつげ_長さ: 0 } });
  await page.click('#dismiss');

  // スライダーを動かすと、値がそろって形が変わる
  const before = await frame();
  const slider = key('目_大きさ').locator('input[type=range]');
  await slider.scrollIntoViewIfNeeded();
  const box = await slider.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  assert(Number(await number('目_大きさ').inputValue()) > 0.7);
  assert(await key('目_大きさ').locator('small').isHidden());
  assert.notEqual(await frame(), before, '形が変わっていない');

  // 数値の入力。範囲に収め、読めないものは元に戻す
  await type('頬_幅', '-0.255');
  assert.equal(await number('頬_幅').inputValue(), '-0.255');
  await type('頬_幅', '-7');
  assert.equal(await number('頬_幅').inputValue(), '-1.00');
  await type('頬_幅', '');
  assert.equal(await number('頬_幅').inputValue(), '-1.00');
  await key('頬_幅').locator('button').click();
  assert.equal(await number('頬_幅').inputValue(), '0.00');
  assert(await key('頬_幅').locator('button').isDisabled());

  // メッシュごと
  await page.uncheck('#link');
  assert.deepEqual(await page.locator('#sliders h3').allTextContents(), ['まつげ', '瞳.L', '瞳.R', '頭']);
  assert.equal(await page.locator('.key').count(), 9);
  await shot('by-mesh');
  await page.click('#resetKeys');
  assert.equal(await key('目_大きさ').first().locator('input[type=number]').inputValue(), '0.35');
  await page.check('#link');

  // 保存したファイルを読み込むと、値が戻る
  await type('目_大きさ', '0.4');
  await type('頬_幅', '-0.2');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#saveValues')]);
  assert.equal(download.suggestedFilename(), path.basename(sample).replace('.blend', '.values.json'));
  const saved = fs.readFileSync(await download.path());
  assert.deepEqual(JSON.parse(saved).values, { 目_大きさ: 0.4, 頬_幅: -0.2, 口_開き: 0, 無効: 0.5, まつげ_長さ: 0 });
  await page.click('#resetKeys');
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

  // 候補。切り替えても視点は変わらず、残していない値にも戻れる
  const chip = (label) => page.locator(`#candidates button:text-is("${label}")`);
  const chips = () => page.locator('#candidates button').allTextContents();
  await page.click('#resetKeys');
  await chip('初期値').click();
  const canvas = await page.locator('#canvas').boundingBox();
  await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + 60);
  await page.mouse.down();
  await page.mouse.move(canvas.x + canvas.width / 2 + 60, canvas.y + 80, { steps: 4 });
  await page.mouse.up();
  const initial = await frame();
  await type('目_大きさ', '0.8');
  assert.deepEqual(await chips(), ['初期値(変更あり)']);
  await page.fill('#candidateName', '大きい目');
  await page.press('#candidateName', 'Enter');
  const large = await frame();
  await type('頬_幅', '0.5');
  await page.click('#candidateForm button');
  assert.deepEqual(await chips(), ['初期値', '大きい目', '候補1']);
  await type('口_開き', '0.5');
  await chip('大きい目').click();
  assert.deepEqual(await chips(), ['初期値', '大きい目', '候補1', '調整中']);
  assert.equal(await frame(), large, '候補の形か視点が違う');
  await chip('初期値').click();
  assert.equal(await frame(), initial, '初期値の形か視点が違う');
  await chip('調整中').click();
  assert.equal(await number('口_開き').inputValue(), '0.50');
  assert.equal(await chip('調整中').getAttribute('aria-pressed'), 'true');
  await type('口_開き', '0.6');
  await chip('調整中').click();
  await chip('大きい目').click();
  await type('口_開き', '0.9'); // 「調整中」があるときに別の値を作っても、押すたびに行き来できる
  for (const value of ['0.60', '0.90', '0.60']) {
    await chip('調整中').click();
    assert.equal(await number('口_開き').inputValue(), value);
  }
  await page.fill('#candidateName', '大きい目');
  await page.press('#candidateName', 'Enter');
  assert.match(await message(), /すでにあります/);
  await page.click('#dismiss');
  await chip('候補1').click();
  await type('頬_幅', '0.6');
  await page.locator('#candidates').scrollIntoViewIfNeeded();
  await shot('candidates');
  await page.click('#overwrite');
  assert(await page.locator('#overwrite').isDisabled());

  // 同じ名前のファイルを開き直すと、候補が戻る
  await page.reload();
  await page.setInputFiles('#picker', sample);
  await page.waitForSelector('.key');
  assert.deepEqual(await chips(), ['初期値', '大きい目', '候補1']);
  await chip('候補1').click();
  assert.equal(await number('頬_幅').inputValue(), '0.60');
  await page.click('#remove');
  await page.click('#removeNow');
  assert.deepEqual(await chips(), ['初期値', '大きい目']);
  await page.setInputFiles('#picker', { name: 'other.blend', mimeType: '', buffer: fs.readFileSync(sample) });
  await page.waitForFunction(() => document.querySelector('#file').textContent === 'other.blend');
  assert.deepEqual(await chips(), ['初期値']);

  await load(values({ 鼻_高さ: 0.5 }));
  await page.click('[data-language=en]');
  assert.match(await message(), /Not in this model: 鼻_高さ/);

  for (const id of ['html', '#panel']) assert(await page.locator(id).evaluate((e) => e.scrollWidth <= e.clientWidth), `横にはみ出している: ${id}`);
  assert.deepEqual(errors, []);
  await context.close();
  console.log(`OK ${name}`);
}

(async () => {
  const browser = await chromium.launch();
  try { for (const [name, options] of Object.entries(SCREENS)) await check(browser, name, options); } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exitCode = 1; });
