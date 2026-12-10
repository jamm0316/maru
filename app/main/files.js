'use strict';
// @MX:NOTE 메인 프로세스 조각: 이 세션이 만든 파일 목록과 앱 안 미리보기(파일 읽기·기본 앱으로 열기·Finder 보기)
// @MX:SPEC docs/specs/app-shell.md
// 출처는 훅(scripts/talk-log.sh post)이 적은 data/state/app/<세션 id>.files.jsonl 하나다. 답변 글은 목록의 출처가 아니다.
// 렌더러는 작업 공간 id 와 토큰만 보낸다(경로를 받지 않는다). main 은 토큰으로 경로를 찾고, 읽을 때마다 다시 판정한다(L.fileOpenVerdict).
const { ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const L = require('../lib');
Object.assign(module.exports, { knownPaths, resolveCand, filesLogOf });
const ST = require('./state');
const { ROOT, FAKE_TALK, wss } = ST;
const FILES_LIST_TTL_MS = 10000;
const SYS = require('./system');
const ASK = require('./ask');
function filesLogOf(sid) { return ROOT && L.isSessionId(sid) ? path.join(ST.STATE_DIR(), sid + '.files.jsonl') : null; }
const home = () => os.homedir();

// ---- 시험·캡처 전용(MARU_APP_UI=readfiles 등 가짜 대화 모드): 임시 폴더에 지어낸 파일을 만든다. 실제 data/ 는 읽지 않는다 ----
let fakeDir = '';
// 쪽마다 한 줄(한글은 Adobe-Korea1 CMap 으로, 글꼴을 싣지 않는다)인 작은 PDF. 시험 화면에서 pdf.js 와 CMap 받기 길을 거친다
function fakePdf(lines) {
  const objs = []; const n = lines.length; const pageIds = lines.map((_, i) => 5 + i * 2);
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = '<< /Type /Pages /Kids [' + pageIds.map((x) => x + ' 0 R').join(' ') + '] /Count ' + n + ' >>';
  objs[3] = '<< /Type /Font /Subtype /Type0 /BaseFont /HYGoThic-Medium /Encoding /UniKS-UCS2-H /DescendantFonts [4 0 R] >>';
  objs[4] = '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HYGoThic-Medium /CIDSystemInfo << /Registry (Adobe) /Ordering (Korea1) /Supplement 1 >> /FontDescriptor << /Type /FontDescriptor /FontName /HYGoThic-Medium /Flags 6 /FontBBox [0 -148 1001 880] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 880 /StemV 93 >> >>';
  lines.forEach((t, i) => {
    let hex = ''; for (const ch of t) hex += ch.charCodeAt(0).toString(16).padStart(4, '0');
    const body = 'BT /F1 28 Tf 60 700 Td <' + hex + '> Tj ET';
    objs[pageIds[i]] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ' + (pageIds[i] + 1) + ' 0 R >>';
    objs[pageIds[i] + 1] = '<< /Length ' + body.length + ' >>\nstream\n' + body + '\nendstream';
  });
  let out = '%PDF-1.4\n'; const off = [];
  for (let i = 1; i < objs.length; i++) { off[i] = out.length; out += i + ' 0 obj\n' + objs[i] + '\nendobj\n'; }
  const x = out.length; out += 'xref\n0 ' + objs.length + '\n0000000000 65535 f \n';
  for (let i = 1; i < objs.length; i++) out += String(off[i]).padStart(10, '0') + ' 00000 n \n';
  return out + 'trailer\n<< /Size ' + objs.length + ' /Root 1 0 R >>\nstartxref\n' + x + '\n%%EOF\n';
}
function fakeFiles() {
  if (fakeDir) return fakeDir;
  fakeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maru-files-'));
  const w = (n, c) => fs.writeFileSync(path.join(fakeDir, n), c);
  w('독서모임-발제문.md', '# 이번 주 발제문\n\n모임 전에 **세 가지 질문**을 함께 생각해 봅니다.\n\n## 질문\n\n1. 주인공은 왜 떠났나?\n2. 마지막 장면의 뜻은?\n3. 나라면 어떻게 했을까?\n\n> 한 사람당 5분씩 이야기합니다.\n\n| 순서 | 발제자 | 시간 |\n|---|---|---:|\n| 1 | 총무 | 5분 |\n| 2 | 살림 | 5분 |\n\n```text\n마감: 목요일 저녁\n```\n');
  w('간식-예산.csv', '품목,수량,금액\n차,6,"12,000"\n쿠키,4,"14,000"\n과일,2,"12,000"\n');
  w('정리.py', 'import csv\n\n\ndef total(path):\n    with open(path) as f:\n        return sum(int(r["금액"].replace(",", "")) for r in csv.DictReader(f))\n');
  w('안내.html', '<!doctype html><html><body style="font-family:sans-serif;padding:16px"><h1>모임 안내</h1><p>목요일 저녁 7시, 도서관 2층.</p><script>document.body.innerHTML="스크립트가 돌면 안 된다"</script></body></html>');
  w('표지.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120"><rect width="240" height="120" rx="12" fill="#2a2a2a"/><text x="24" y="68" font-size="22" fill="#eee">독서 모임</text></svg>');
  w('회의록.pdf', fakePdf(['회의록 1쪽: 다음 모임은 목요일', '2쪽: 간식 예산 38,000원', '3쪽: 끝']));
  const lines = ['회의록.pdf', '표지.svg', '안내.html', '정리.py', '간식-예산.csv', '독서모임-발제문.md'].map((n, i) => JSON.stringify({ v: 1, at: Math.floor(Date.now() / 1000) - (6 - i) * 600, tool: 'Write', p: path.join(fakeDir, n) }));
  lines.splice(1, 0, JSON.stringify({ v: 1, at: Math.floor(Date.now() / 1000) - 4000, tool: 'Write', p: path.join(fakeDir, '지운-초안.md') }));
  fakeLog = lines.join('\n') + '\n';
  return fakeDir;
}
let fakeLog = '';

// 기록 파일 글(없거나 읽지 못하면 빈 글). 링크를 따라가지 않고, 보통 파일이고 1MB 이하일 때만.
// 열린 파일의 시각·크기로 만든 key 가 prevKey 와 같으면 읽지 않고 { same: true } 를 돌려준다(2초마다 부르므로)
function readLog(w, prevKey) {
  if (FAKE_TALK) { fakeFiles(); return prevKey === 'fake' ? { same: true, key: 'fake' } : { text: fakeLog, key: 'fake' }; }
  if (ASK.ASK_FAKE()) return { text: '', key: '' };
  const f = filesLogOf(ST.talkSid(w)); if (!f) return { text: '', key: '' };
  let fd = -1;
  try {
    fd = fs.openSync(f, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size > L.FILE_LOG_MAX) return { text: '', key: '' };
    const key = f + ':' + st.mtimeMs + ':' + st.size + ':' + st.ino;
    if (prevKey && key === prevKey) return { same: true, key };
    return { text: fs.readFileSync(fd, 'utf8'), key };
  } catch { return { text: '', key: '' }; } finally { if (fd >= 0) { try { fs.closeSync(fd); } catch { /* 무시 */ } } }
}
// 기록의 항목 [{ p, at, tool }] (기록이 그대로면 다시 읽지 않는다)
function logEntries(w) {
  const c = w.filesLog; const r = readLog(w, c ? c.key : '');
  if (r.same && c) return c;
  const entries = L.filesFromLog(r.text, L.FILE_LIST_MAX);
  const v = { key: r.key, entries, set: new Set(entries.map((x) => x.p)) }; w.filesLog = v; w.filesList = null;
  return v;
}
// 이 세션이 만든·고친 파일의 절대 경로 모음(답변 속 경로가 작업 공간 밖이어도 이 모음에 있으면 미리보기를 연다)
function knownPaths(w) { return logEntries(w).set; }
// 판정: 경로 하나 -> { ok, path(realpath), out, st } | { ok:false, reason }
// 작업 공간 밖(realpath 기준)이면 이 세션이 만든 파일(기록의 경로 글이나 그 realpath)일 때만 통과한다: 작업 공간 안의 폴더 링크로 밖 파일을 열지 못하게
async function judge(w, abs) {
  try {
    const fake = FAKE_TALK ? fakeFiles() : '';
    const lst = await fs.promises.lstat(abs); const real = await fs.promises.realpath(abs); const st = await fs.promises.stat(real);
    let baseReal = ''; try { baseReal = fake ? await fs.promises.realpath(fake) : await fs.promises.realpath(w.cwd); } catch { baseReal = ''; }
    const v = L.fileOpenVerdict({ lst, st, real, baseReal, home: fake ? baseReal : home(), uid: process.getuid() });
    if (v.ok && v.out) { const k = knownPaths(w); if (!k.has(abs) && !k.has(real)) return { ok: false, reason: 'outside' }; }
    return v.ok ? { ...v, st } : v;
  } catch { return { ok: false, reason: 'no-file' }; }
}
// 답변 속 경로 글(후보) -> 열 수 있으면 절대 경로. 작업 공간 폴더 안이거나 이 세션이 만든 파일(known)일 때만 파일 시스템을 본다
async function resolveCand(w, cand, known) {
  if (!w || typeof w.cwd !== 'string' || !w.cwd) return null;
  const c = L.readPathCand(cand, true); if (!c) return null;
  const abs = path.resolve(c.startsWith('/') ? c : c.startsWith('~/') ? path.join(home(), c.slice(2)) : path.join(w.cwd, c));
  let baseReal = ''; try { baseReal = await fs.promises.realpath(w.cwd); } catch { baseReal = ''; }
  const inside = L.pathInside(abs, path.resolve(w.cwd)) || L.pathInside(abs, baseReal);
  if (!inside && !(known && known.has(abs))) return null; // 작업 공간 밖이고 이 세션이 만들지 않은 파일은 파일 시스템을 보지 않는다
  const v = await judge(w, abs);
  return v.ok ? abs : null;
}
// 토큰 -> 절대 경로. 만든 파일 목록의 토큰(w.fileByTok) 또는 답변 속 경로 토큰(w.openByTok, 경로 글)
async function pathOfTok(w, tok) {
  if (!w || !L.validOpenToken(tok)) return null;
  const p = w.fileByTok ? w.fileByTok.get(tok) : null;
  if (p) return p;
  const cand = w.openByTok ? w.openByTok.get(tok) : null;
  return cand ? resolveCand(w, cand, knownPaths(w)) : null;
}
function fileTok(w, p) {
  if (!w.fileTok) { w.fileTok = new Map(); w.fileByTok = new Map(); }
  let t = w.fileTok.get(p);
  if (!t) { t = crypto.randomBytes(12).toString('hex'); L.readOpenTokPut(w.fileTok, w.fileByTok, p, t, L.READ_OPEN_TOKENS_MAX); }
  return t;
}

// @MX:ANCHOR [files-list] 이 세션이 만든 파일 목록
// @MX:SPEC docs/specs/app-shell.md
// @MX:WARN 렌더러에는 이름·짧은 폴더·범주·시각·토큰만 준다. 절대 경로를 주지 않는다
// @MX:REASON 렌더러는 경로를 다루지 않는다(app-shell R1). 경로는 main 이 토큰으로만 찾는다
ipcMain.handle('files:list', async (e, id) => {
  const w = SYS.wsFrom(e, id); if (!w) return { ok: false, items: [] };
  const lg = logEntries(w); const c = w.filesList;
  if (c && c.key === lg.key && Date.now() - c.at < FILES_LIST_TTL_MS) return { ok: true, items: c.items }; // 기록이 그대로면 10초 동안 파일 시스템을 다시 보지 않는다
  const list = lg.entries; const items = [];
  const hm = FAKE_TALK ? fakeFiles() : home();
  for (const x of list) {
    let gone = false; let at = x.at * 1000; let out = false;
    try { await fs.promises.lstat(x.p); } catch { gone = true; }
    if (!gone) { const v = await judge(w, x.p); if (!v.ok) { if (v.reason !== 'no-file') continue; gone = true; } else { at = v.st.mtimeMs; out = v.out; } } // 링크·남의 것·밖의 비밀 폴더는 목록에서 뺀다
    items.push({ t: fileTok(w, x.p), name: path.basename(x.p), dir: L.fileShortDir(path.dirname(x.p), hm), cat: L.fileCatOf(x.p), at, gone, out });
  }
  items.sort((a, b) => b.at - a.at);
  if (wss.get(w.id) === w) w.filesList = { key: lg.key, at: Date.now(), items };
  return { ok: true, items };
});

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };
async function readHead(p, max) {
  const fh = await fs.promises.open(p, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
  try {
    const st = await fh.stat(); if (!st.isFile()) throw new Error('no-file');
    const n = Math.min(st.size, max); const buf = Buffer.alloc(n); let off = 0;
    while (off < n) { const { bytesRead } = await fh.read(buf, off, n - off, off); if (!bytesRead) break; off += bytesRead; }
    return { buf: buf.subarray(0, off), size: st.size, mtime: st.mtimeMs };
  } finally { await fh.close(); }
}
// @MX:ANCHOR [files-read] 미리보기 칸에 그릴 내용을 읽는다
// @MX:SPEC docs/specs/app-shell.md
// @MX:WARN 읽기 전에 늘 다시 판정한다. 비밀값 이름·이진·상한 넘는 그림은 내용을 보내지 않는다
// @MX:REASON 토큰을 받은 뒤 파일이 링크나 남의 파일로 바뀔 수 있다
ipcMain.handle('files:read', async (e, id, tok, key) => {
  const w = SYS.wsFrom(e, id); const p = await pathOfTok(w, tok);
  if (!p) return { ok: false, reason: 'invalid' };
  const name = path.basename(p); const hm = FAKE_TALK ? fakeFiles() : home();
  const head = { name, dir: L.fileShortDir(path.dirname(p), hm), cat: L.fileCatOf(p), canOpen: L.READ_OPEN_EXTS.includes(L.readOpenExt(p)) };
  const v = await judge(w, p);
  if (!v.ok) return { ok: true, ...head, kind: 'gone', gone: true, key: 'gone' };
  const k = v.st.mtimeMs + ':' + v.st.size;
  if (typeof key === 'string' && key === k) return { ok: true, same: true, key: k };
  const base = { ok: true, ...head, out: v.out, size: v.st.size, mtime: v.st.mtimeMs, key: k };
  let kind = L.fileKindOf(p);
  try {
    if (kind === 'img') {
      if (v.st.size > L.FILE_IMG_MAX) return { ...base, kind: 'card', why: 'big' };
      const r = await readHead(v.path, L.FILE_IMG_MAX);
      return { ...base, kind: 'img', data: 'data:' + (MIME[L.readOpenExt(p)] || 'application/octet-stream') + ';base64,' + r.buf.toString('base64') };
    }
    if (kind === 'card') return { ...base, kind: 'card', why: L.fileSecretName(p) ? 'secret' : '' };
    if (kind === 'pdf') { // pdf.js 격리 프레임이 그린다(R18). 바이트만 보낸다
      if (v.st.size > L.PDF_BYTES_MAX) return { ...base, kind: 'card', why: 'big' };
      const r = await readHead(v.path, L.PDF_BYTES_MAX);
      if (r.buf.subarray(0, 1024).indexOf('%PDF-') < 0) return { ...base, kind: 'card', why: 'binary' };
      return { ...base, kind: 'pdf', bytes: new Uint8Array(r.buf.buffer, r.buf.byteOffset, r.buf.length) };
    }
    const r = await readHead(v.path, L.FILE_TEXT_MAX);
    if (L.fileLooksBinary(r.buf)) return { ...base, kind: 'card', why: 'binary' };
    let text = r.buf.toString('utf8'); if (r.size > r.buf.length) text = text.replace(/\uFFFD$/, '');
    if (kind === 'other') kind = 'text';
    return { ...base, kind, text, cut: r.size > r.buf.length, sep: L.readOpenExt(p) === 'tsv' ? '\t' : ',' };
  } catch { return { ok: true, ...head, kind: 'gone', gone: true, key: 'gone' }; }
});
// 기본 앱으로 열기: 바깥 앱은 허용 확장자(READ_OPEN_EXTS)만. 판정한 realpath 만 연다
ipcMain.handle('files:open', async (e, id, tok) => {
  const w = SYS.wsFrom(e, id); const p = await pathOfTok(w, tok);
  if (!p || ASK.ASK_FAKE()) return { ok: false, reason: 'invalid' }; // 시험·스모크 모드는 바깥 앱을 부르지 않는다
  const v = await judge(w, p);
  if (!v.ok || !L.READ_OPEN_EXTS.includes(L.readOpenExt(v.path))) return { ok: false, reason: v.ok ? 'ext' : v.reason };
  try { const err = await shell.openPath(v.path); if (err) return { ok: false, reason: 'open' }; } catch { return { ok: false, reason: 'open' }; }
  return { ok: true };
});
// Finder 에서 보기: 판정한 realpath 를 보이기만 한다(열지 않는다)
ipcMain.handle('files:reveal', async (e, id, tok) => {
  const w = SYS.wsFrom(e, id); const p = await pathOfTok(w, tok);
  if (!p || ASK.ASK_FAKE()) return { ok: false, reason: 'invalid' };
  const v = await judge(w, p); if (!v.ok) return { ok: false, reason: v.reason };
  try { shell.showItemInFolder(v.path); } catch { return { ok: false, reason: 'open' }; }
  return { ok: true };
});
// PDF 프레임이 달라는 CMap·표준 글꼴: 이름을 L.pdfAssetName 으로 확인하고 앱에 실린 고정 폴더에서만 읽는다(작업 공간 파일과 무관)
const PDF_ASSET_DIR = path.join(__dirname, '..', 'renderer', 'vendor', 'pdfjs');
const pdfAssets = new Map();
ipcMain.handle('files:pdf-asset', async (e, kind, name) => {
  const rel = L.pdfAssetName(kind, name); if (!rel) return null;
  if (pdfAssets.has(rel)) return pdfAssets.get(rel);
  try {
    const b = await fs.promises.readFile(path.join(PDF_ASSET_DIR, ...rel.split('/')));
    const u = new Uint8Array(b.buffer, b.byteOffset, b.length); if (pdfAssets.size < 64) pdfAssets.set(rel, u); return u;
  } catch { return null; }
});
