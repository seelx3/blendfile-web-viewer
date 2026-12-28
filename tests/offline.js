/* 画面で使うファイルが、すべて sw.js の一覧にあるかを調べる。 node tests/offline.js */
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const files = [...read('sw.js').match(/const FILES = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
const used = [...read('index.html').matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]);
const icons = JSON.parse(read('manifest.webmanifest')).icons.map((i) => i.src);
const problems = [
  ...['index.html', ...used, ...icons].filter((name) => !files.includes(name)).map((name) => `一覧にない: ${name}`),
  ...files.filter((name) => !fs.existsSync(path.join(root, name))).map((name) => `ファイルがない: ${name}`),
];
for (const problem of problems) console.log(problem);
console.log(problems.length ? 'NG' : `OK ${files.length}件`);
process.exitCode = problems.length ? 1 : 0;
