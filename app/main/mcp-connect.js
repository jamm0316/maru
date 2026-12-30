'use strict';
// @MX:NOTE MCP 창의 로고(파비콘 직접 받기·캐시)와 연결 단추(숨긴 pty 로 `claude mcp login`). 판정은 lib/skill-revise.js
// @MX:SPEC docs/specs/user-menu.md
const { ipcMain, shell, net, app } = require('electron');
const path = require('path');
const fs = require('fs');
const L = require('../lib');
Object.assign(module.exports, { logoFor, connectStart, connectState, connectOpen, connectStop }); // 대화 속 연결 카드(connect-card)가 같은 길을 쓴다
const ST = require('./state');
const SYS = require('./system');
const SP = require('./spaces');

// ---- 로고: https://<등록 도메인>/favicon.ico 를 앱이 직접 받는다(제3자 파비콘 서비스 없음) ----
const LOGO_TTL = 7 * 24 * 3600 * 1000;
const LOGO_MISS_TTL = 24 * 3600 * 1000;
const LOGO_MS = 3000;
const LOGO_PAR = 3;
const logoDir = () => path.join(app.getPath('userData'), 'mcp-logos');
let logoActive = 0; const logoWait = [];
const logoSlot = () => new Promise((res) => { const go = () => { logoActive++; res(); }; if (logoActive < LOGO_PAR) go(); else logoWait.push(go); });
const logoFree = () => { logoActive--; const n = logoWait.shift(); if (n) n(); };
function logoCacheRead(domain) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(logoDir(), domain + '.json'), 'utf8'));
    if (!j || typeof j.at !== 'number') return null;
    if (Date.now() - j.at > (j.mime ? LOGO_TTL : LOGO_MISS_TTL)) return null;
    return j.mime && typeof j.b64 === 'string' ? { url: 'data:' + j.mime + ';base64,' + j.b64 } : { url: '' };
  } catch { return null; }
}
function logoCacheWrite(domain, mime, b64) {
  try { fs.mkdirSync(logoDir(), { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(logoDir(), domain + '.json'), JSON.stringify({ at: Date.now(), mime, b64 })); } catch { /* 캐시 실패는 무시 */ }
}
// 같은 등록 도메인 안의 이동만 따라간다(안쪽 주소로 새지 않게). 최대 2번
async function logoFetch(domain) {
  let url = 'https://' + domain + '/favicon.ico';
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), LOGO_MS);
  try {
    for (let hop = 0; hop < 3; hop++) {
      const res = await net.fetch(url, { redirect: 'manual', signal: ac.signal, credentials: 'omit', headers: { Accept: 'image/*' } });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location'); let nx;
        try { nx = new URL(loc, url); } catch { return null; }
        const cur = new URL(url).hostname.toLowerCase(); const nh = nx.hostname.toLowerCase();
        const strip = (h) => h.replace(/^www\./, '');
        if (nx.protocol !== 'https:' || nx.port || nx.username || nx.password || strip(nh) !== strip(cur)) return null; // 같은 호스트이거나 www. 를 붙이거나 뗀 것만
        url = nx.href; continue;
      }
      if (!res.ok || !res.body) return null;
      const len = Number(res.headers.get('content-length'));
      if (len > L.MCP_LOGO_MAX) return null;
      const chunks = []; let n = 0; const rd = res.body.getReader();
      for (;;) {
        const { done, value } = await rd.read();
        if (done) break;
        n += value.length; if (n > L.MCP_LOGO_MAX) { try { await rd.cancel(); } catch { /* 끝남 */ } return null; }
        chunks.push(Buffer.from(value));
      }
      const buf = Buffer.concat(chunks);
      const mime = L.mcpLogoMime(buf);
      return mime ? { mime, b64: buf.toString('base64') } : null;
    }
    return null;
  } catch { return null; } finally { clearTimeout(timer); }
}
async function logoFor(domain) {
  if (L.mcpLogoDomain('http', domain) !== domain) return '';
  const c = logoCacheRead(domain);
  if (c) return c.url;
  await logoSlot();
  try {
    const r = await logoFetch(domain);
    if (r) { logoCacheWrite(domain, r.mime, r.b64); return 'data:' + r.mime + ';base64,' + r.b64; }
    logoCacheWrite(domain, '', '');
    return '';
  } finally { logoFree(); }
}
// 도메인 배열 -> { <도메인>: data URL } (못 받은 것은 빠진다)
async function mcpLogos(domains) {
  const out = {};
  if (ST.TEST_UI || !Array.isArray(domains)) return out;
  const space = SP.curSpace() || 'me';
  const uniq = [...new Set(domains.filter((d) => typeof d === 'string' && SYS.mcpKnownDomain(space, d)))].slice(0, 50); // 지금 칸의 마지막 MCP 목록에서 나온 도메인만
  await Promise.all(uniq.map(async (d) => { const u = await logoFor(d); if (u) out[d] = u; }));
  return out;
}
ipcMain.handle('mcp:logos', (e, domains) => (SYS.fromMain(e) ? mcpLogos(domains) : {}));

// ---- 연결: 그 칸 환경으로 숨긴 pty 에서 `claude mcp login <이름>` ----
const LOGIN_MS = 10 * 60 * 1000;
const jobs = new Map(); // `${칸}|${이름}` -> { p, out, url, needPaste, success, unknown, exited, code, timer, opened }
const jobKey = (space, name) => space + '|' + name;
function jobStop(key) {
  const x = jobs.get(key); if (!x) return;
  jobs.delete(key); clearTimeout(x.timer);
  if (!x.exited) { try { x.p.kill(); } catch { /* 이미 끝남 */ } }
}
function connectStart(name, sp) {
  const space = sp || SP.curSpace() || 'me';
  if (!L.mcpNameOk(name) || !SYS.mcpKnownName(space, name)) return Promise.resolve({ ok: false, reason: 'name' });
  const key = jobKey(space, name);
  const have = jobs.get(key);
  if (have && !have.exited) return Promise.resolve({ ok: true });
  jobStop(key);
  return (async () => {
    const bin = await SYS.resolveClaude();
    if (!bin || typeof bin !== 'string' || !bin.startsWith('/')) return { ok: false, reason: 'no-claude' };
    const env = SYS.mcpEnvFor(space);
    if (!env) return { ok: false, reason: 'space' };
    const p = SP.spawnHidden(bin, ['mcp', 'login', name], env);
    if (!p) return { ok: false, reason: 'launch' };
    const x = { p, out: '', url: '', needPaste: false, success: false, unknown: false, exited: false, code: null, timer: null, opened: false };
    jobs.set(key, x);
    p.onData((d) => {
      x.out = (x.out + d).slice(-20000);
      const r = L.mcpLoginParse(x.out);
      if (r.url) x.url = r.url;
      x.needPaste = r.needPaste && !r.success; x.success = r.success; x.unknown = r.unknown;
      // 브라우저가 없어 claude 가 주소만 보여 준 경우(붙여 넣기 요구)에만 앱이 연다. 있으면 claude 가 직접 연다
      if (x.url && x.needPaste && !x.opened) { x.opened = true; shell.openExternal(x.url).catch(() => { /* 열기 실패는 무시 */ }); }
    });
    p.onExit(({ exitCode }) => { x.exited = true; x.code = exitCode; x.needPaste = false; });
    x.timer = setTimeout(() => jobStop(key), LOGIN_MS);
    return { ok: true };
  })();
}
// -> { ok, running, url(있다는 표시만), needPaste, done, unsupported, failed }
function connectStop(name, sp) { jobStop(jobKey(sp || SP.curSpace() || 'me', name)); }
function connectState(name, sp) {
  const x = jobs.get(jobKey(sp || SP.curSpace() || 'me', name));
  if (!x) return { ok: true, running: false, none: true };
  const unsupported = x.unknown && x.exited && x.code !== 0;
  const done = x.exited && x.code === 0 || x.success;
  return { ok: true, running: !x.exited, hasUrl: !!x.url, needPaste: x.needPaste, done: !!done, unsupported, failed: x.exited && x.code !== 0 && !unsupported };
}
function connectPaste(name, url) {
  const x = jobs.get(jobKey(SP.curSpace() || 'me', name));
  if (!x || x.exited || !x.needPaste || !L.mcpPasteOk(url)) return { ok: false };
  try { x.p.write(url.trim() + '\r'); } catch { return { ok: false }; }
  x.needPaste = false; x.out = '';
  return { ok: true };
}
function connectOpen(name, sp) {
  const x = jobs.get(jobKey(sp || SP.curSpace() || 'me', name));
  if (!x || !L.mcpLoginUrlOk(x.url)) return { ok: false };
  shell.openExternal(x.url).catch(() => { /* 열기 실패는 무시 */ });
  return { ok: true };
}
const strOk = (v) => typeof v === 'string' && v.length <= 80;
ipcMain.handle('mcp:connect', (e, name) => (SYS.fromMain(e) && strOk(name) && !ST.TEST_UI ? connectStart(name) : { ok: false, reason: 'invalid' }));
ipcMain.handle('mcp:connect-state', (e, name) => (SYS.fromMain(e) && strOk(name) ? connectState(name) : { ok: false }));
ipcMain.handle('mcp:connect-paste', (e, a) => (SYS.fromMain(e) && a && strOk(a.name) && typeof a.url === 'string' ? connectPaste(a.name, a.url) : { ok: false }));
ipcMain.handle('mcp:connect-open', (e, name) => (SYS.fromMain(e) && strOk(name) ? connectOpen(name) : { ok: false }));
ipcMain.handle('mcp:connect-cancel', (e, name) => { if (SYS.fromMain(e) && strOk(name)) jobStop(jobKey(SP.curSpace() || 'me', name)); return { ok: true }; });
app.on('will-quit', () => { for (const k of [...jobs.keys()]) jobStop(k); });
