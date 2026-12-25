// node check-copy.js — every data-i18n key used in index.html exists in en and ko, and no copy key is unused.
const fs = require('fs'), vm = require('vm');
const ctx = { window: {} }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(__dirname + '/copy.js', 'utf8'), ctx);
const C = ctx.window.MARU_COPY, html = fs.readFileSync(__dirname + '/index.html', 'utf8');
const used = new Set();
for (const m of html.matchAll(/data-i18n="([^"]+)"/g)) used.add(m[1]);
for (const m of html.matchAll(/data-i18n-attr="([^"]+)"/g)) m[1].split(';').forEach(p => used.add(p.slice(p.indexOf(':') + 1).trim()));
['meta.title', 'meta.description', 'install.copied', 'send.link', 'send.done'].forEach(k => used.add(k));
let bad = 0;
for (const l of ['en', 'ko']) {
  for (const k of used) if (!C[l][k]) { console.log('missing', l, k); bad++; }
  for (const k of Object.keys(C[l])) if (!used.has(k)) { console.log('unused', l, k); bad++; }
}
const a = Object.keys(C.en).sort().join(), b = Object.keys(C.ko).sort().join();
if (a !== b) { console.log('en/ko key sets differ'); bad++; }
// The dog is built from the phone app's dog: it must match its source.
if (fs.readFileSync(__dirname + '/assets/dog3d.js', 'utf8') !== require('./make-dog.js')()) { console.log('assets/dog3d.js is stale: run node make-dog.js'); bad++; }
// Every character on the page is in the font subset.
const have = new Set(fs.readFileSync(__dirname + '/assets/fonts/chars.txt', 'utf8'));
const lost = [...new Set(Object.values(C.en).concat(Object.values(C.ko)).join(''))].filter(c => c > ' ' && !have.has(c));
if (lost.length) { console.log('not in the font, run make-font.sh:', lost.join('')); bad++; }
console.log(bad ? 'FAIL' : 'OK', used.size, 'keys');
process.exit(bad ? 1 : 0);
