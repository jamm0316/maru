'use strict';
// @MX:NOTE 메인 프로세스 조각: 칸마다 자료를 사용자가 고른 폴더에 하루 한 번 저장하고, 고른 백업 파일로 되살린다. 판정은 lib/backup.js
// @MX:SPEC docs/specs/backup.md
const { app, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const zlib = require('zlib');
const crypto = require('crypto');
const { promisify } = require('util');
Object.assign(module.exports, { startBackup });
const L = require('../lib');
const ST = require('./state');
const { S, ROOT, MANAGED, PERSIST, SMOKE, TEST_UI, TEST_FX, FAKE_TALK } = ST;
const SYS = require('./system');
const WS = require('./workspaces');
const DIAG = require('./diag');

const FAKE = TEST_UI === 'setbackup'; // 시험 전용: 지어낸 상태
const TICK_MS = 10 * 60 * 1000;
const gzip = promisify(zlib.gzip); const gunzip = promisify(zlib.gunzip);
let busy = false; // 저장·되살리기는 한 번에 하나만

const newId = () => crypto.randomBytes(3).toString('hex');
const tr = (k, p) => WS.tr(k, p);
const confFile = (space) => path.join(ST.dataRootOf(space), 'backup.json');
function readConf(space) { const r = L.readRegular(confFile(space), 16 * 1024, false); if (!r || r.truncated) return null; try { return L.backupConf(JSON.parse(r.text)); } catch { return null; } }
const saveConf = (space, c) => L.writeJsonAtomic(confFile(space), c, 'backup');
// 지금 칸에서 볼 수 있는 칸: 개인 칸은 개인과 active 회사, 회사 칸은 그 회사만
function shown() {
  const SP = require('./spaces'); const sp = SP.readSpaces(); const v = L.settingsShown({ cur: SP.curSpace(), companies: sp ? sp.companies : [] });
  return [...(v.me ? [{ space: 'me', name: '' }] : []), ...v.companies.map((c) => ({ space: c.space, name: c.name }))];
}
const mine = (e, space) => (SYS.fromMain(e) && ROOT && PERSIST && !TEST_UI ? shown().find((s) => s.space === space) || null : null);
const whereOf = (space) => ({ memDir: require('./inbox-setup').memDirOfSpace(space), dataDir: ST.dataRootOf(space) });

// ---- 폴더 ----
const icloudRoot = () => path.join(os.homedir(), 'Library', 'Mobile Documents', 'com~apple~CloudDocs');
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const under = (p, root) => p === root || p.startsWith(root + path.sep);
// 'cloud' | 'disk'(다른 디스크) | 'same'(이 맥 안: 맥이 고장 나면 함께 사라진다)
function placeOf(dir) {
  if (under(dir, icloudRoot()) || under(dir, path.join(os.homedir(), 'Library', 'CloudStorage'))) return 'cloud';
  try { return fs.statSync(dir).dev === fs.statSync(os.homedir()).dev ? 'same' : 'disk'; } catch { return 'disk'; }
}
const dirLabel = (dir) => (under(dir, icloudRoot()) ? path.join('iCloud Drive', path.relative(icloudRoot(), dir)) : under(dir, os.homedir()) ? path.join('~', path.relative(os.homedir(), dir)) : dir);

// 기억 쓰기 잠금(lib.sh 의 lock.d)을 쥔 채 fn 을 돌린다. 회고·새벽 정리가 쓰는 중이면 'locked'
async function withLock(space, fn) {
  const state = path.join(ST.dataRootOf(space), 'state'); fs.mkdirSync(state, { recursive: true, mode: 0o700 });
  const io = require('./inbox-setup').resetLockIo; const lockDir = path.join(state, 'lock.d');
  const lk = L.resetLockTry({ lockDir, pid: process.pid, io });
  if (!lk.ok) throw Object.assign(new Error('locked'), { code: lk.reason === 'held' ? 'locked' : 'read' });
  try { return await fn(); } finally { L.resetLockRelease({ lockDir, pid: process.pid, io }); }
}
// 묶어서 dir 에 쓰고, 다시 읽어 맞는지 본 뒤에야 제 이름을 준다
async function writeArchive(space, col, dir, name) {
  const gz = await gzip(L.backupPack(col, { app: app.getVersion(), now: Date.now(), space }));
  const tmp = path.join(dir, `.${name}.${crypto.randomBytes(3).toString('hex')}.tmp`);
  try {
    const fd = fs.openSync(tmp, 'wx', 0o600); try { fs.writeFileSync(fd, gz); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    const back = L.backupOpen(await gunzip(await fs.promises.readFile(tmp), { maxOutputLength: L.BACKUP_MAX * 2 }), space);
    if (!back.ok || back.files.length !== col.files.length) throw Object.assign(new Error('verify'), { code: 'write' });
    fs.renameSync(tmp, path.join(dir, name));
  } catch (e) { try { fs.rmSync(tmp, { force: true }); } catch { /* 무시 */ } throw e; }
}
// @MX:ANCHOR [backup-run] 한 칸을 한 번 백업한다. 결과는 backup.json 에 남긴다
// @MX:SPEC docs/specs/backup.md
async function runBackup(space) {
  if (busy) return { ok: false, reason: 'busy' };
  const c = readConf(space); if (!c || !c.on) return { ok: false, reason: 'off' };
  busy = true; const now = Date.now(); let reason = ''; let skipped = 0; let n = 0;
  try {
    if (!isDir(c.dir)) reason = 'folder'; // 외장 디스크를 뺐거나 폴더를 지웠다. 새로 만들지 않는다(마운트 자리에 헛폴더를 만들지 않게)
    else {
      const col = await withLock(space, () => L.backupCollect(fs, whereOf(space))); skipped = col.skipped; n = col.files.length;
      if (!n) reason = 'empty';
      else {
        const mem = col.counts.memory || 0;
        if (L.backupFewer(n, c.files) || L.backupFewer(mem, c.mem)) c.id = newId(); // 자료나 기억이 크게 줄었다(잃었을 수 있다): 번호를 새로 만들어 앞 백업이 밀려나지 않게 한다
        const name = L.backupName(space, c.id, now); await writeArchive(space, col, c.dir, name); c.files = n; c.mem = mem;
        for (const f of L.backupPrune(fs.readdirSync(c.dir), space, c.id, name)) { try { fs.unlinkSync(path.join(c.dir, f)); } catch { /* 다음에 다시 */ } }
      }
    }
  } catch (e) { reason = ['locked', 'big', 'link', 'read', 'write'].includes(e && e.code) ? e.code : 'write'; if (reason !== 'locked') DIAG.note('main', e); } finally { busy = false; }
  const cur = readConf(space); // 그사이 끄거나 폴더를 바꿨으면 그 값을 지킨다
  if (cur && cur.dir === c.dir) { const next = { ...cur, tryAt: now }; if (reason) next.fail = reason; else { delete next.fail; next.okAt = now; next.id = c.id; next.files = c.files; next.mem = c.mem; } saveConf(space, next); }
  return reason ? { ok: false, reason } : { ok: true, skipped };
}
const everySpace = () => { const sp = require('./spaces').readSpaces(); return ['me', ...(sp ? sp.companies : []).filter((c) => c.state === 'active').map((c) => 'company/' + c.slug)]; };
function tick() { // 하루 한 번. 회사 칸이 열려 있지 않아도 켜 둔 칸은 모두 돈다
  if (busy || S.quitting) return;
  const due = everySpace().filter((s) => L.backupDue(readConf(s), Date.now())); if (!due.length) return;
  (async () => { for (const s of due) await runBackup(s); })().catch((e) => DIAG.note('main', e));
}
function startBackup() {
  if (!ROOT || !PERSIST || SMOKE || TEST_UI || TEST_FX || FAKE_TALK) return;
  for (const s of everySpace()) { try { recoverRestore(s); } catch (e) { DIAG.note('main', e); } }
  setTimeout(async () => { for (const s of everySpace()) await require('./projects').roomSync(s); }, 3000).unref(); // 되살리기를 마저 되돌린 뒤에: 프로젝트가 따로 둔 메모리의 자리를 설정에 맞춘다(project-memory R2)
  setTimeout(tick, 90 * 1000).unref(); setInterval(tick, TICK_MS).unref();
}

// ---- 설정 창 ----
function viewOf(s) {
  const c = readConf(s.space); if (!c || !c.on) return { ...s, on: false };
  return { ...s, on: true, dir: dirLabel(c.dir), place: placeOf(c.dir), okAt: c.okAt || 0, fail: c.fail || '', late: L.backupLate(c, Date.now()) };
}
const FAKE_VIEW = [{ space: 'me', name: '', on: true, dir: 'iCloud Drive/Maru 백업', place: 'cloud', okAt: Date.now() - 3600000, fail: '', late: false }, { space: 'company/acme', name: 'Acme', on: false }];
ipcMain.handle('backup:get', (e) => (!SYS.fromMain(e) || !ROOT ? { ok: false } : { ok: true, list: FAKE ? FAKE_VIEW : shown().map(viewOf) }));
ipcMain.handle('backup:now', async (e, space) => (mine(e, space) ? runBackup(space) : { ok: false, reason: 'off' }));
ipcMain.handle('backup:off', (e, space) => { const c = mine(e, space) && readConf(space); return c ? { ok: saveConf(space, { ...c, on: false }) } : { ok: false }; });
// 폴더를 고르고 켠 뒤 바로 한 번 저장한다. 개인 칸만 iCloud Drive 를 먼저 권한다(회사 자료는 사용자가 폴더를 직접 고를 때만)
ipcMain.handle('backup:pick', async (e, space) => {
  if (!mine(e, space)) return { ok: false, reason: 'off' };
  let dir = null; const cloud = space === 'me' && isDir(icloudRoot());
  if (cloud) {
    const a = await WS.box({ type: 'question', buttons: [tr('backup.pick.icloud'), tr('backup.pick.other'), tr('common.cancel')], defaultId: 0, cancelId: 2, noLink: true, message: tr('backup.pick.title'), detail: tr('backup.pick.detail') });
    if (a.response === 2) return { ok: false, reason: 'cancel' };
    if (a.response === 0) { dir = path.join(icloudRoot(), tr('backup.folder')); try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); } catch { return { ok: false, reason: 'write' }; } }
  }
  if (!dir) {
    const r = await dialog.showOpenDialog(S.win, { title: tr('backup.name'), message: tr(space === 'me' ? 'backup.pick.msg' : 'backup.pick.msg.co'), buttonLabel: tr('backup.pick.btn'), properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return { ok: false, reason: 'cancel' };
    dir = r.filePaths[0];
  }
  let real; try { real = fs.realpathSync(dir); } catch { return { ok: false, reason: 'folder' }; }
  const sp = require('./spaces').readSpaces(); const every = ['me', ...(sp ? sp.companies : []).map((x) => 'company/' + x.slug)].map(whereOf); // 어느 칸의 자료 안에 두어도 그 칸의 백업이 이 파일을 담는다
  for (const p of [ROOT, SYS.claudeDir(), ...every.flatMap((w) => [w.dataDir, w.memDir])]) { if (!p) continue; let q = p; try { q = fs.realpathSync(p); } catch { /* 없음 */ } if (q && under(real, q)) return { ok: false, reason: 'inside' }; }
  const old = readConf(space);
  const c = { ...(old && old.dir === real ? old : old ? { files: old.files, mem: old.mem } : {}), dir: real, on: true, id: old ? old.id : newId(), since: Date.now() }; delete c.fail;
  if (!saveConf(space, c)) return { ok: false, reason: 'write' };
  return runBackup(space);
});

// ---- 되살리기 ----
const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
const swapIo = { exists, rename: (x, y) => fs.renameSync(x, y) };
const journalFile = (space) => path.join(ST.dataRootOf(space), 'backup-restore.json');
const sidePaths = (to, key, stamp) => ({ staged: path.join(path.dirname(to), `.maru-restore-${stamp}`, key), hold: path.join(path.dirname(to), `.maru-before-restore-${stamp}-${key}`) });
// 앞서 되살리다가 앱이 꺼졌으면 앞 상태로 돌려놓는다. 자료를 읽기 전에, 켤 때 한 번
function recoverRestore(space) {
  const f = journalFile(space); if (!exists(f)) return;
  let o = null; try { o = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* 깨짐 */ }
  if (!o || !/^\d{8}-\d{6}-[0-9a-f]{4}$/.test(o.stamp) || !Array.isArray(o.items)) return;
  const w = whereOf(space); const items = [];
  for (const [key, rel] of L.BACKUP_ITEMS) { const x = o.items.find((i) => i && i.key === key); if (!x) continue; const to = key === 'memory' ? w.memDir : path.join(w.dataDir, rel); items.push({ key, had: x.had === true, to, ...sidePaths(to, key, o.stamp) }); }
  const stuck = L.backupRecover(items, swapIo); DIAG.note('main', { name: 'RestoreInterrupted', message: '' });
  if (stuck.length) return; // 적어 둔 것을 남겨 다음에 다시 해 본다
  for (const d of new Set(items.map((it) => path.dirname(it.staged)))) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* 풀어 둔 사본 */ } }
  fs.rmSync(f, { force: true });
}
function toTrash(items, stamp) { // 비켜 둔 앞 자료는 지우지 않고 휴지통의 폴더 하나로 옮긴다. 못 옮기면 그 자리에 둔다(보관한 백업 파일은 이미 있다)
  const root = !app.isPackaged && process.env.MARU_APP_TRASH && path.isAbsolute(process.env.MARU_APP_TRASH) ? process.env.MARU_APP_TRASH : path.join(os.homedir(), '.Trash');
  const dir = path.join(root, '마루 되살리기 전 ' + stamp);
  try { fs.mkdirSync(dir, { mode: 0o700 }); } catch { return; }
  for (const it of items) { try { fs.renameSync(it.hold, path.join(dir, path.basename(it.to))); } catch { /* 없었거나 다른 디스크: 그 자리에 둔다 */ } }
}
// @MX:ANCHOR [backup-restore] 고른 파일을 확인 → 지금 상태를 먼저 보관 → 바꿔 놓기(실패하면 되돌리기) → 앱 다시 시작
// @MX:SPEC docs/specs/backup.md
// @MX:WARN 지금 상태를 보관하지 못했으면 바꾸지 않는다. 비켜 둔 자료를 지우지 않는다
// @MX:REASON 옛 백업으로 잘못 되살렸을 때 돌아올 길이 이것뿐이다
ipcMain.handle('backup:restore', async (e, space) => {
  const s = mine(e, space); if (!s) return { ok: false, reason: 'off' };
  const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
  const allow = L.resetAllowed({ packaged: app.isPackaged, managed: MANAGED, root: real(ROOT), claudeDir: real(SYS.claudeDir()), userData: real(app.getPath('userData')), tmpRoots: [os.tmpdir(), '/tmp', '/private/tmp'].map(real) });
  if (!allow.ok) return { ok: false, reason: 'dev' };
  if (busy) return { ok: false, reason: 'busy' };
  busy = true; let keep = false; let stage = null; let phase = 'save';
  try {
    const c = readConf(space); const kept = path.join(ST.dataRootOf(space), 'backups');
    const pick = await dialog.showOpenDialog(S.win, { title: tr('backup.restore.name'), message: tr('backup.restore.msg'), ...(c && isDir(c.dir) ? { defaultPath: c.dir } : {}), properties: ['openFile'], filters: [{ name: 'Maru', extensions: ['gz'] }] });
    if (pick.canceled || !pick.filePaths[0]) return { ok: false, reason: 'cancel' };
    let bk;
    try { if (fs.statSync(pick.filePaths[0]).size > L.BACKUP_MAX) throw new Error('big'); bk = L.backupOpen(await gunzip(await fs.promises.readFile(pick.filePaths[0]), { maxOutputLength: L.BACKUP_MAX * 2 }), space); } catch { bk = { ok: false, reason: 'bad' }; }
    if (!bk.ok) return { ok: false, reason: bk.reason };
    if (!bk.files.length) return { ok: false, reason: 'bad' };
    const when = new Date(bk.meta.at).toLocaleString(WS.curLang() === 'en' ? 'en-US' : 'ko-KR', { dateStyle: 'long', timeStyle: 'short' });
    const a = await WS.box({ type: 'warning', buttons: [tr('backup.restore.ok'), tr('common.cancel')], defaultId: 1, cancelId: 1, noLink: true, message: tr('backup.restore.title', { when }), detail: tr('backup.restore.detail', { who: s.name || tr('backup.me'), n: bk.memories }) });
    if (a.response !== 0) return { ok: false, reason: 'cancel' };

    const w = whereOf(space); const stamp = L.backupStamp(Date.now()) + '-' + crypto.randomBytes(2).toString('hex');
    fs.mkdirSync(kept, { recursive: true, mode: 0o700 });
    const r = await withLock(space, async () => {
      const now = L.backupCollect(fs, w); // 지금 상태를 먼저 백업 파일로 남긴다(되돌리고 싶으면 이 파일로 되살린다)
      if (now.files.length) await writeArchive(space, now, kept, `before-restore-${stamp}.tar.gz`);
      phase = 'swap'; const items = [];
      for (const [key, rel] of L.BACKUP_ITEMS) {
        const fsOf = bk.files.filter((f) => f.key === key); if (!fsOf.length) continue;
        const to = key === 'memory' ? w.memDir : path.join(w.dataDir, rel);
        const base = path.dirname(to); fs.mkdirSync(base, { recursive: true, mode: 0o700 });
        const st = path.dirname(sidePaths(to, key, stamp).staged); if (!stage) stage = new Set(); stage.add(st); // 같은 디스크 안에서 이름만 바꾸게 옆에 풀어 둔다
        for (const f of fsOf) { const p = path.join(st, key, f.rel); fs.mkdirSync(path.dirname(p), { recursive: true, mode: 0o700 }); const fd = fs.openSync(p, 'wx', f.exec ? 0o700 : 0o600); try { fs.writeFileSync(fd, f.data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); } const t = new Date(f.mtime || Date.now()); fs.utimesSync(p, t, t); }
        items.push({ key, had: exists(to), to, ...sidePaths(to, key, stamp) });
      }
      if (!L.writeJsonAtomic(journalFile(space), { v: 1, stamp, items: items.map((it) => ({ key: it.key, had: it.had })) }, 'restore')) throw new Error('journal'); // 바꾸는 도중 앱이 꺼지면 다음에 켤 때 이것으로 되돌린다
      const sw = L.backupSwap(items, swapIo);
      if (sw.ok || !sw.stuck.length) fs.rmSync(journalFile(space), { force: true });
      if (sw.ok) toTrash(items, stamp); else if (sw.stuck.length) stage = null; // 남은 것은 다음에 켤 때 다시 되돌려 본다
      return sw;
    });
    if (!r.ok) return { ok: false, reason: r.stuck.length ? 'stuck' : 'swap' };
    keep = true; require('./projects').forget(true);
    setTimeout(() => { S.quitting = true; WS.cleanup(); DIAG.end(); app.relaunch(); app.exit(0); }, 600);
    return { ok: true, relaunch: true };
  } catch (err) { if (!err || err.code !== 'locked') DIAG.note('main', err); return { ok: false, reason: err && ['locked', 'link'].includes(err.code) ? err.code : phase }; } finally {
    for (const d of stage || []) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* 풀어 둔 사본일 뿐이다 */ } }
    if (!keep) busy = false;
  }
});
ipcMain.handle('backup:show', (e, space) => { const c = mine(e, space) && readConf(space); if (!c || !isDir(c.dir)) return false; shell.showItemInFolder(c.okAt ? path.join(c.dir, L.backupName(space, c.id, c.okAt)) : c.dir); return true; });
