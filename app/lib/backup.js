'use strict';
// @MX:NOTE 백업과 되살리기의 판정: 넣을 항목, tar 묶기·풀기, 이름, 언제 돌지, 옛 파일 고르기, 바꿔 놓기와 되돌리기
// @MX:SPEC docs/specs/backup.md
// Part of the lib module: Node 는 require, 렌더러는 script 태그로 읽는다(묶기·풀기는 Node 에서만 부른다).
(function () {
const isNode = typeof module !== 'undefined' && module.exports;

// [열쇠, data 아래 이름, 폴더인가]. memory 만 data 밖(계정 폴더의 기억 폴더)이다. 폰 연결 정보(mobile.json)와 이 맥의 자리(workspaces·spaces·state)는 넣지 않는다
const BACKUP_ITEMS = [['memory', null, true], ['profile', 'profile.json', false], ['todos', 'todos.txt', false], ['todosMaru', 'todos-maru.txt', false], ['todoDone', 'todo-done.txt', false],
  ['suggestions', 'suggestions.txt', false], ['projectList', 'projects.txt', false], ['projectState', 'project-state.json', false], ['projectConfig', 'project-config.json', false], ['projectSessions', 'project-sessions.json', false], ['projects', 'projects', true], ['rooms', 'rooms', true], ['recap', 'recap', true], ['tips', 'tips.json', false],
  ['skillProposals', 'skill-proposals', true], ['squadProposals', 'squad-proposals', true], ['squads', 'squads', true], ['widgets', 'widgets', true]];
const BACKUP_MAX = 512 * 1024 * 1024; // 풀었을 때 모두 합친 크기
const BACKUP_FILES_MAX = 50000;
const BACKUP_KEEP = 7;
const BACKUP_RETRY_MS = 3600 * 1000;
const BACKUP_LATE_MS = 3 * 86400 * 1000; // 이만큼 성공이 없으면 고칠 점으로 보인다
const BACKUP_ID_RE = /^[0-9a-f]{6}$/;
const itemOf = (key) => BACKUP_ITEMS.find((x) => x[0] === key) || null;

// 묶음 안의 이름 「<열쇠>/<경로>」(폴더 항목) 또는 「<열쇠>」(파일 항목). 밖으로 나가는 이름은 null
function backupEntry(name) {
  if (typeof name !== 'string' || !name || name.length > 1024 || /[\0\\]/.test(name)) return null;
  const parts = name.split('/'); const it = itemOf(parts[0]);
  if (!it || parts.some((p) => !p || p === '.' || p === '..')) return null;
  if (it[0] === 'rooms' && !(/^[0-9a-f]{12}$/.test(parts[1] || '') && (parts[2] === 'memory' ? parts.length > 3 : parts[2] === 'key' && parts.length === 3))) return null; // 따로 둔 메모리는 기억과 열쇠만(이력·되돌리기 자료는 넣지도 되살리지도 않는다)
  return it[2] === (parts.length > 1) ? { key: it[0], rel: parts.slice(1).join('/') } : null;
}

// ---- tar(ustar + GNU 긴 이름). 마루 없이도 Finder 에서 열리게 흔한 형식을 쓴다. 보통 파일만 담는다 ----
function tarHead(name, size, mtime, type, exec) {
  const h = Buffer.alloc(512); h.write(name.toString('latin1'), 0, 100, 'latin1');
  h.write(exec ? '0000700\0' : '0000600\0', 100); h.write('0000000\0', 108); h.write('0000000\0', 116);
  h.write(size.toString(8).padStart(11, '0') + '\0', 124); h.write(Math.max(0, Math.floor(mtime / 1000)).toString(8).padStart(11, '0') + '\0', 136);
  h.write('        ', 148); h.write(type, 156); h.write('ustar\u000000', 257, 'latin1');
  let sum = 0; for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148); return h;
}
const padTo = (n) => Buffer.alloc((512 - (n % 512)) % 512);
function tarPack(files) { // files: [{ name, data: Buffer, mtime, exec? }]
  const out = [];
  for (const f of files) {
    const nm = Buffer.from(f.name, 'utf8');
    if (nm.length > 100) { const l = Buffer.concat([nm, Buffer.alloc(1)]); out.push(tarHead(Buffer.from('././@LongLink'), l.length, 0, 'L'), l, padTo(l.length)); }
    out.push(tarHead(nm.subarray(0, 100), f.data.length, f.mtime || 0, '0', f.exec === true), f.data, padTo(f.data.length));
  }
  out.push(Buffer.alloc(1024)); return Buffer.concat(out);
}
// -> [{ name, data, mtime }]. 모르는 종류(링크·폴더 등)나 어긋난 합계가 있으면 던진다
function tarUnpack(buf) {
  const out = []; let at = 0; let long = null;
  const oct = (o, n) => { const s = buf.toString('latin1', o, o + n).replace(/[\0 ]+$/, ''); if (!/^[0-7]+$/.test(s)) throw new Error('tar'); return parseInt(s, 8); };
  for (;;) {
    if (at + 512 > buf.length) throw new Error('tar'); // 끝 표지 없이 잘린 묶음
    if (buf[at] === 0) return out;
    let sum = 0; for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : buf[at + i];
    if (oct(at + 148, 8) !== sum) throw new Error('tar');
    const size = oct(at + 124, 12); const type = String.fromCharCode(buf[at + 156]); const body = at + 512;
    if (body + size > buf.length || out.length >= BACKUP_FILES_MAX + 1) throw new Error('tar');
    const data = buf.subarray(body, body + size);
    if (type === 'L') long = data.toString('utf8').replace(/\0+$/, '');
    else if (type === '0') { let e = 0; while (e < 100 && buf[at + e]) e++; out.push({ name: long === null ? buf.toString('utf8', at, at + e) : long, data, mtime: oct(at + 136, 12) * 1000, exec: (oct(at + 100, 8) & 0o100) !== 0 }); long = null; } else throw new Error('tar');
    at = body + size + ((512 - (size % 512)) % 512);
  }
}

// @MX:ANCHOR [backup-collect] 한 칸의 자료를 읽어 묶을 파일 목록을 만든다. 폴더 안의 링크는 따라가지 않고 센다
// @MX:SPEC docs/specs/backup.md
// where: { memDir, dataDir }. -> { files, skipped, counts: { memory, projects } }. 너무 크면 'big', 항목 자체가 링크면 'link' 를 던진다(빠진 채 성공으로 알리지 않게)
function backupCollect(fs, where) {
  const path = require('path'); const files = []; let skipped = 0; let total = 0; const counts = {};
  const add = (name, p) => {
    let fd = null;
    try {
      fd = fs.openSync(p, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
      const st = fs.fstatSync(fd); if (!st.isFile()) { skipped++; return; }
      total += st.size; if (total > BACKUP_MAX || files.length >= BACKUP_FILES_MAX) throw Object.assign(new Error('big'), { code: 'big' });
      files.push({ name, data: fs.readFileSync(fd), mtime: st.mtimeMs, exec: (st.mode & 0o100) !== 0 });
    } finally { if (fd !== null) fs.closeSync(fd); }
  };
  const walk = (name, dir) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      if (d.name === '.DS_Store' || (/^rooms\/[^/]+$/.test(name) && d.name !== 'memory' && d.name !== 'key')) continue;
      const p = path.join(dir, d.name); const n = name + '/' + d.name;
      if (d.isDirectory()) walk(n, p); else if (d.isFile() && backupEntry(n)) add(n, p); else skipped++;
    }
  };
  for (const [key, rel, isDir] of BACKUP_ITEMS) {
    const p = key === 'memory' ? where.memDir : path.join(where.dataDir, rel); if (!p) continue;
    let st = null; try { st = fs.lstatSync(p); } catch (e) { if (e && e.code === 'ENOENT') continue; throw e; }
    if (st.isSymbolicLink()) throw Object.assign(new Error('link'), { code: 'link' });
    if ((isDir ? !st.isDirectory() : !st.isFile())) { skipped++; continue; }
    const n0 = files.length; if (isDir) walk(key, p); else add(key, p);
    counts[key] = files.length - n0;
  }
  return { files, skipped, counts };
}
function backupPack(col, meta) {
  const m = { v: 1, app: meta.app, at: new Date(meta.now).toISOString(), space: meta.space, files: col.files.length, counts: col.counts };
  return tarPack([{ name: 'manifest.json', data: Buffer.from(JSON.stringify(m, null, 2) + '\n'), mtime: meta.now }, ...col.files]);
}
// 묶음을 풀어 확인한다 -> { ok: true, meta, files: [{ key, rel, data, mtime }] } | { ok: false, reason: 'bad'|'space'|'newer' }
function backupOpen(buf, space) {
  let list; let m;
  try { list = tarUnpack(buf); m = list.length && list[0].name === 'manifest.json' ? JSON.parse(list[0].data.toString('utf8')) : null; } catch { return { ok: false, reason: 'bad' }; }
  if (!m || typeof m !== 'object' || !Number.isInteger(m.v) || !Number.isFinite(Date.parse(m.at)) || typeof m.space !== 'string') return { ok: false, reason: 'bad' };
  if (m.v > 1) return { ok: false, reason: 'newer' };
  if (m.files !== list.length - 1) return { ok: false, reason: 'bad' };
  if (m.space !== space) return { ok: false, reason: 'space', space: m.space };
  const files = []; const seen = new Set();
  for (const f of list.slice(1)) {
    const e = backupEntry(f.name); const id = f.name.normalize('NFC').toLowerCase(); // 맥은 대소문자를 가르지 않는다
    if (!e || seen.has(id)) return { ok: false, reason: 'bad' };
    seen.add(id); files.push({ ...e, data: f.data, mtime: f.mtime, exec: f.exec });
  }
  const n = (k) => files.filter((f) => f.key === k).length;
  return { ok: true, meta: { at: Date.parse(m.at), space: m.space, app: typeof m.app === 'string' ? m.app.slice(0, 30) : '' }, files, memories: files.filter((f) => f.key === 'memory' && /^[^/]+\.md$/.test(f.rel) && f.rel !== 'MEMORY.md').length, projects: n('projects') };
}

// ---- 이름과 정리 ----
const two = (n) => String(n).padStart(2, '0');
const backupTag = (space) => (space === 'me' ? 'me' : 'co-' + String(space).slice(8));
function backupStamp(ms) { const d = new Date(ms); return `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`; }
function backupName(space, id, ms) { return `maru-backup-${backupTag(space)}-${id}-${backupStamp(ms)}.tar.gz`; }
// @MX:ANCHOR [backup-prune] 지울 옛 백업 고르기: 이 맥의 이 칸이 만든 이름만, 백업이 있는 최근 7일치를 남긴다. 방금 쓴 것(just)은 고르지 않는다
// @MX:SPEC docs/specs/backup.md
// @MX:WARN 이름 맞추기를 느슨하게 하지 않는다
// @MX:REASON 지우면 되살릴 길이 없다. 다른 맥이나 앞 번호의 백업을 밀어내면 안 된다(자료가 크게 줄면 번호를 새로 만든다, backupFewer)
function backupPrune(names, space, id, just) {
  if (!BACKUP_ID_RE.test(id)) return [];
  const head = `maru-backup-${backupTag(space)}-${id}-`;
  const own = names.filter((n) => typeof n === 'string' && n.startsWith(head) && /^\d{8}-\d{6}\.tar\.gz$/.test(n.slice(head.length)));
  const day = (n) => n.slice(head.length, head.length + 8); const keep = [...new Set(own.map(day))].sort().reverse().slice(0, BACKUP_KEEP);
  return own.filter((n) => n !== just && !keep.includes(day(n)));
}
const backupFewer = (now, before) => Number.isFinite(before) && before > 4 && now < before / 2; // 지난번의 절반 밑으로 줄었다

// ---- 설정(<data>/backup.json) ----
function backupConf(o) { // 모르는 모양이면 null
  if (!o || typeof o !== 'object' || typeof o.dir !== 'string' || !o.dir.startsWith('/') || o.dir.length > 1024 || o.dir.includes('\0') || !BACKUP_ID_RE.test(o.id)) return null;
  const c = { dir: o.dir, id: o.id, on: o.on === true };
  for (const k of ['okAt', 'tryAt', 'since', 'files', 'mem']) if (Number.isFinite(o[k])) c[k] = o[k];
  if (typeof o.fail === 'string' && /^[a-z]{1,12}$/.test(o.fail)) c.fail = o.fail;
  return c;
}
const dayOf = (ms) => backupStamp(ms).slice(0, 8);
// 하루 한 번: 오늘 성공한 것이 없고, 마지막 시도에서 한 시간이 지났을 때
function backupDue(c, now) { return !!(c && c.on) && !(Number.isFinite(c.okAt) && dayOf(c.okAt) === dayOf(now)) && !(Number.isFinite(c.tryAt) && now >= c.tryAt && now - c.tryAt < BACKUP_RETRY_MS); }
const backupLate = (c, now) => !!(c && c.on && c.fail) && now - Math.max(c.okAt || 0, c.since || 0) > BACKUP_LATE_MS;

// @MX:ANCHOR [backup-swap] 지금 것을 비켜 두고 되살릴 것을 넣는다. 하나라도 실패하면 거꾸로 모두 되돌린다
// @MX:SPEC docs/specs/backup.md
// items: [{ key, to, staged, hold }]. io: { exists, rename }. -> { ok } | { ok: false, failed, code, stuck: [열쇠] }
function backupSwap(items, io) {
  const done = []; // [from, to, key]: 거꾸로 되돌린다
  for (const it of items) {
    try {
      if (io.exists(it.to)) { io.rename(it.to, it.hold); done.push([it.to, it.hold, it.key]); }
      io.rename(it.staged, it.to); done.push([it.staged, it.to, it.key]);
    } catch (e) {
      const stuck = [];
      for (const [a, b, key] of done.reverse()) { try { io.rename(b, a); } catch { if (!stuck.includes(key)) stuck.push(key); } }
      return { ok: false, failed: it.key, code: (e && e.code) || 'UNKNOWN', stuck };
    }
  }
  return { ok: true };
}

// @MX:ANCHOR [backup-recover] 바꿔 놓다가 앱이 꺼졌을 때: 적어 둔 목록으로 앞 상태로 되돌린다
// @MX:SPEC docs/specs/backup.md
// had: 바꾸기 전에 그 자리에 자료가 있었는가. -> 되돌리지 못한 열쇠 []
function backupRecover(items, io) {
  const stuck = [];
  for (const it of [...items].reverse()) {
    try {
      if (it.had ? !io.exists(it.hold) : io.exists(it.staged)) continue; // 아직 건드리지 않은 항목
      if (io.exists(it.to)) io.rename(it.to, it.staged);
      if (it.had) io.rename(it.hold, it.to);
    } catch { stuck.push(it.key); }
  }
  return stuck;
}

const api = { BACKUP_ITEMS, BACKUP_MAX, BACKUP_KEEP, backupEntry, tarPack, tarUnpack, backupCollect, backupPack, backupOpen, backupStamp, backupName, backupPrune, backupFewer, backupConf, backupDue, backupLate, backupSwap, backupRecover };
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
