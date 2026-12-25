'use strict';
// @MX:NOTE backup 시험이 따로 띄우는 자식 프로세스: electron·node-pty 를 대역으로 바꾸고 main/backup.js 의 IPC 로 켜기 → 저장 → 되살리기를 임시 폴더에서 돌린다. 인자: <임시 폴더>
const Module = require('module');
const fs = require('fs');
const path = require('path');
const T = fs.realpathSync(process.argv[2]); const home = path.join(T, 'home'); const root = path.join(T, 'maru'); const out = path.join(T, 'disk');
const calls = {}; const pick = { path: out, answer: 0 }; let relaunched = 0;
const deep = () => new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : deep()), apply: () => deep(), construct: () => deep() });
const app = new Proxy({ isPackaged: false, getPath: () => path.join(T, 'ud'), setPath() {}, getVersion: () => '9.9.9', on() {}, relaunch: () => { relaunched++; }, exit: () => process.exit(0), whenReady: () => new Promise(() => {}) }, { get: (t, k) => (k in t ? t[k] : deep()) });
const dialog = { showOpenDialog: async () => ({ canceled: false, filePaths: [pick.path] }), showMessageBox: async () => ({ response: pick.answer }) };
const ipcMain = { handle: (n, f) => { calls[n] = f; }, on() {} };
const el = new Proxy({ app, dialog, ipcMain }, { get: (t, k) => (k in t ? t[k] : deep()) });
const orig = Module._load;
Module._load = function (req) { if (req === 'electron') return el; if (req === 'node-pty') return deep(); return orig.apply(this, arguments); };
const A = path.resolve(__dirname, '..');
const ST = require(path.join(A, 'main', 'state.js'));
if (!ST.ROOT || fs.realpathSync(ST.ROOT) !== root) { process.stdout.write('ERR root ' + ST.ROOT + '\n'); process.exit(1); } // 실제 마루 자료를 건드리지 않게 먼저 확인한다
const SYS = require(path.join(A, 'main', 'system.js')); SYS.fromMain = () => true; require(path.join(A, 'lib.js')).resetAllowed = () => ({ ok: true }); // 임시 폴더에서만 돈다(위의 HOME·MARU_HOME)
require(path.join(A, 'main', 'backup.js'));
const mem = require(path.join(A, 'main', 'inbox-setup.js')).memDirOfSpace('me'); const data = path.join(root, 'data');
if (!mem || !mem.startsWith(home)) { process.stdout.write('ERR mem\n'); process.exit(1); }
const w = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const r = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
(async () => {
  const log = { mem: mem && mem.startsWith(home) }; const call = (n) => calls['backup:' + n]({}, 'me');
  w(path.join(mem, 'MEMORY.md'), '색인'); w(path.join(mem, 'a.md'), '하나'); w(path.join(mem, 'journal', '2026-01-01.md'), '일지'); w(path.join(data, 'todos.txt'), '할 일 1'); w(path.join(data, 'projects', 'shop', 'x', 'design.md'), '설계');
  w(path.join(data, 'mobile.json'), 'SECRET'); w(path.join(data, 'state', 'app', 'k'), 'SECRET');
  pick.path = path.join(data, 'projects'); log.inside = await call('pick'); pick.path = out;
  log.on = await call('pick'); log.files = fs.readdirSync(out); log.view = (await calls['backup:get']({})).list[0];
  const file = path.join(out, log.files[0]);
  w(path.join(mem, 'a.md'), '바뀜'); w(path.join(mem, 'b.md'), '새것'); w(path.join(data, 'todos.txt'), '할 일 2'); w(path.join(data, 'suggestions.txt'), '백업에 없던 것');
  fs.mkdirSync(path.join(data, 'state', 'lock.d')); fs.writeFileSync(path.join(data, 'state', 'lock.d', 'pid'), String(process.ppid)); log.locked = await call('now'); fs.rmSync(path.join(data, 'state', 'lock.d'), { recursive: true });
  pick.path = file; pick.answer = 1; log.cancel = await call('restore'); log.afterCancel = r(path.join(mem, 'a.md'));
  w(path.join(T, 'bad.tar.gz'), 'x'); pick.path = path.join(T, 'bad.tar.gz'); pick.answer = 0; log.bad = await call('restore');
  pick.path = file; log.restore = await call('restore');
  if (!log.restore.ok) throw new Error(JSON.stringify(log) + '\n' + r(path.join(T, 'ud', 'logs', 'app-errors.log')));
  log.after = { a: r(path.join(mem, 'a.md')), b: r(path.join(mem, 'b.md')), j: r(path.join(mem, 'journal', '2026-01-01.md')), todos: r(path.join(data, 'todos.txt')), sug: r(path.join(data, 'suggestions.txt')), mobile: r(path.join(data, 'mobile.json')) };
  const tr = fs.readdirSync(path.join(T, 'trash'))[0]; log.trash = r(path.join(T, 'trash', tr, 'memory', 'b.md')); log.kept = fs.readdirSync(path.join(data, 'backups'));
  log.left = [...fs.readdirSync(path.dirname(mem)), ...fs.readdirSync(data)].filter((n) => n.startsWith('.maru')); log.lock = fs.existsSync(path.join(data, 'state', 'lock.d'));
  const st = '20260101-010101-abcd'; const up = path.dirname(mem); // 기억만 비켜 둔 채 꺼진 상태를 만들고, 다시 켰을 때처럼 부른다
  fs.renameSync(mem, path.join(up, '.maru-before-restore-' + st + '-memory')); w(path.join(up, '.maru-restore-' + st, 'memory', 'z.md'), '풀던 것'); w(path.join(data, 'backup-restore.json'), JSON.stringify({ v: 1, stamp: st, items: [{ key: 'memory', had: true }] }));
  require(path.join(A, 'main', 'backup.js')).startBackup(); log.recover = { a: r(path.join(mem, 'a.md')), left: fs.readdirSync(up), j: r(path.join(data, 'backup-restore.json')) };
  process.stdout.write('RESULT ' + JSON.stringify(log) + '\n');
})().catch((e) => { process.stdout.write('ERR ' + e.stack + '\n'); process.exit(1); });
