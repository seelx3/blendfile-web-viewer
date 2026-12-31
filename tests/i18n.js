/* 日本語の訳の漏れと、使われなくなった訳を探す。 node tests/i18n.js */
const fs = require('node:fs');
const path = require('node:path');

const read = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const unescape = (text) => text.replace(/\\'/g, "'");
const source = read('js/i18n.js');
const dictionary = source.slice(source.indexOf('const JA'), source.indexOf('const STORE'));
const keys = new Set([...dictionary.matchAll(/^ {4}'((?:[^'\\]|\\.)*)':/gm)].map((m) => unescape(m[1])));

const used = new Set();
const html = read('index.html').replace(/<script[\s\S]*?<\/script>/g, '');
const SAME = /^(EN|日本語|English|Blend File Web Viewer|[A-Z\d?%]( \/ [A-Z\d])*|Ctrl\+\w|\.|°|px)$/; // 両方の言語で同じもの
for (const [, text] of html.matchAll(/>([^<]+)</g)) if (text.trim()) used.add(text.trim());
for (const [, text] of html.matchAll(/ (?:title|aria-label|placeholder)="([^"]+)"/g)) used.add(text);
used.add(html.match(/name="description" content="([^"]+)"/)[1]);
for (const name of ['app', 'adjust', 'blend', 'candidates', 'keys', 'mesh', 'pose', 'reference', 'scene', 'shading']) {
  const code = read(`js/${name}.js`);
  for (const [, text] of code.matchAll(/(?:\bsay|\btell|\bfail|\bnote|\bt|BlendError|ValuesError|\[e\.message, \.\.\.e\.values\] :) ?[([]'((?:[^'\\]|\\.)*)'/g)) used.add(unescape(text));
  for (const [, a, b] of code.matchAll(/\bt\(\w+ \? '([^']+)' : '([^']+)'\)/g)) used.add(a).add(b);
  for (const [, text] of code.matchAll(/(?:missing|failed): '((?:[^'\\]|\\.)*)'/g)) used.add(unescape(text));
}
const missing = [...used].filter((text) => !keys.has(text) && !SAME.test(text)), unused = [...keys].filter((text) => !used.has(text));
for (const text of missing) console.log(`訳が無い: ${text}`);
for (const text of unused) console.log(`使われていない: ${text}`);
console.log(missing.length || unused.length ? 'NG' : `OK ${keys.size}件`);
process.exitCode = missing.length || unused.length ? 1 : 0;
