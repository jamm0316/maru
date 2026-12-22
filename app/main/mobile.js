'use strict';
// @MX:NOTE 메인 프로세스 조각: 모바일 화면(폰)이 붙는 작은 웹 서버. 짝짓기, 열쇠 확인, 허용된 IPC 만 대신 부르기, 알림 흘려보내기
// @MX:SPEC docs/specs/mobile.md
// main.js 가 다른 조각보다 먼저 읽어 들인다: 아래 ipcMain.handle 감싸기가 뒤 조각들의 처리기를 모두 적어 둬야 한다.
// 서버는 127.0.0.1 에만 귀를 연다(R5). 폰까지 바이트를 옮기는 일은 연결 층(Tailscale serve 등)이 한다(R12).
const { ipcMain } = require('electron');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const L = require('../lib');
Object.assign(module.exports, { mobileMark, eventOk, mobileStart, mobileStop, handlerOf });

// ---- 처리기 적어 두기: ipcMain.handle 을 감싸 채널 → 함수를 기억한다(등록 동작은 그대로) ----
const handlers = new Map();
const origHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (ch, fn) => { if (typeof ch === 'string' && typeof fn === 'function') handlers.set(ch, fn); return origHandle(ch, fn); };
function handlerOf(ch) { return handlers.get(ch) || null; }

// ---- 폰 요청의 표지: 이 조각만 만들 수 있는 이벤트. fromMain(system.js)이 이것을 맥 화면 대신 받아 준다 ----
const MARK = Symbol('maru-mobile');
function mobileMark() { return MARK; }
const liveEvents = new WeakSet();
function eventOk(e) { return !!e && e[MARK] === true && liveEvents.has(e); }
function mobileEvent(dev) {
  const e = { [MARK]: true, mobile: { id: dev.id }, sender: { send() {}, isDestroyed: () => false, id: -1 }, senderFrame: null };
  liveEvents.add(e);
  return e;
}

// ---- 설정과 기기(data/mobile.json, 열쇠는 해시만) ----
let ST = null; let WS = null;
const lazy = () => { if (!ST) { ST = require('./state'); WS = require('./workspaces'); } };
const DEFAULT_PORT = 47321;
let cfg = { enabled: false, port: DEFAULT_PORT, devices: [] };
let pair = null; // { code, at, used }
let fail = { fails: [], lockUntil: 0 };
let server = null;
const streams = new Set(); // { res, dev }
const file = () => (ST.ROOT ? path.join(ST.ROOT, 'data', 'mobile.json') : null);
function load() {
  lazy(); const f = file(); if (!f) return;
  try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); cfg = { enabled: j.enabled === true, port: Number.isInteger(j.port) && j.port >= 1024 && j.port <= 65535 ? j.port : DEFAULT_PORT, devices: L.mobileDevicesClean(j.devices) }; } catch { /* 없음·깨짐: 기본값 */ }
}
function save() {
  lazy(); const f = file(); if (!f || !ST.PERSIST) return;
  try { const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(cfg, null, 1), { mode: 0o600 }); fs.renameSync(tmp, f); } catch { /* 쓰기 실패: 다음에 다시 */ }
}
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const rand = (n) => crypto.randomBytes(n).toString('base64url');

// ---- 서버 ----
const BODY_MAX = 256 * 1024;
function hostOk(req) {
  const h = String(req.headers.host || '').toLowerCase();
  // DNS 다시 묶기 막기: 루프백 이름이거나 Tailscale 기기 이름(*.ts.net)만
  return h === `127.0.0.1:${cfg.port}` || h === `localhost:${cfg.port}` || /^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net(:443)?$/.test(h);
}
function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve) => {
    let n = 0; const parts = [];
    req.on('data', (c) => { n += c.length; if (n > BODY_MAX) { req.destroy(); resolve(null); } else parts.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch { resolve(null); } });
    req.on('error', () => resolve(null));
  });
}
function devOf(req) {
  const m = /^Bearer ([A-Za-z0-9_-]{40,128})$/.exec(String(req.headers.authorization || ''));
  if (!m) return null;
  return L.mobileKeyFind(cfg.devices, sha(m[1]), Date.now());
}
function wsSpace(id) { lazy(); const w = typeof id === 'string' ? ST.wsOf(id) : null; return w ? (w.space || 'me') : undefined; }

async function onPair(req, res) {
  const now = Date.now();
  if (L.mobileLocked(fail, now)) return send(res, 429, { ok: false, reason: 'locked' });
  const b = await readBody(req);
  const r = L.mobilePairUse(pair, b && b.code, now);
  pair = r.pair;
  if (!r.ok) { fail = L.mobileFailStep(fail, now, true); return send(res, 403, { ok: false, reason: 'code' }); }
  if (cfg.devices.length >= L.MOBILE_DEVICES_MAX) return send(res, 409, { ok: false, reason: 'full' });
  const name = L.mobileDevName(b && b.name);
  lazy();
  // 사용자가 맥에서 「연결」을 눌러야 한다(R8, 짝짓기 2단계)
  let yes = false;
  try { yes = (await WS.box({ type: 'question', buttons: [WS.tr('mobile.pair.ok'), WS.tr('common.cancel')], defaultId: 1, cancelId: 1, noLink: true, message: WS.tr('mobile.pair.title'), detail: WS.tr('mobile.pair.detail', { name }) })).response === 0; } catch { yes = false; }
  if (!yes) return send(res, 403, { ok: false, reason: 'denied' });
  const key = rand(32);
  const dev = { id: crypto.randomBytes(8).toString('hex'), name, hash: sha(key), created: now, last: now, company: false, answer: true };
  cfg.devices = L.mobileDevicesClean([...cfg.devices, dev]); save();
  send(res, 200, { ok: true, key, device: { id: dev.id, name } });
}
async function onCall(req, res, dev) {
  const b = await readBody(req);
  const chk = L.mobileCallCheck(b, dev, wsSpace);
  if (!chk.ok) return send(res, 400, { ok: false, reason: chk.reason });
  lazy();
  if (chk.name === 'mobile:ws-list') return send(res, 200, { ok: true, value: { list: L.mobileWsView(WS.wsView(), dev), active: ST.S.activeId } });
  const fn = handlerOf(chk.name);
  if (!fn) return send(res, 404, { ok: false, reason: 'no-handler' });
  try { const value = await fn(mobileEvent(dev), ...chk.args); send(res, 200, { ok: true, value: value === undefined ? null : value }); } catch { send(res, 500, { ok: false, reason: 'error' }); }
}
function onEvents(req, res, dev) {
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  const s = { res, dev }; streams.add(s); hookWin();
  res.write(JSON.stringify({ ch: 'hello', args: [] }) + '\n');
  const beat = setInterval(() => { try { res.write('{"ch":"ping","args":[]}\n'); } catch { /* 끊김 */ } }, 25000);
  req.on('close', () => { clearInterval(beat); streams.delete(s); });
}
// 맥 화면으로 가는 알림을 엿봐 허용된 것만 붙은 폰에 흘려보낸다(R6). 창이 새로 만들어져도 다시 감싼다
let hooked = null;
function hookWin() {
  lazy(); const win = ST.S.win;
  if (!win || win.isDestroyed() || hooked === win.webContents) return;
  const wc = win.webContents; const orig = wc.send.bind(wc); hooked = wc;
  wc.send = (ch, ...args) => { try { fanOut(ch, args); } catch { /* 폰 쪽 실패는 맥 화면에 영향 없음 */ } return orig(ch, ...args); };
}
function fanOut(ch, args) {
  if (!streams.size) return;
  for (const s of streams) {
    const out = L.mobileEventOut(ch, args, s.dev, wsSpace);
    if (out) { try { s.res.write(JSON.stringify(out) + '\n'); } catch { /* 끊김 */ } }
  }
}
async function route(req, res) {
  if (!hostOk(req)) return send(res, 421, { ok: false, reason: 'host' });
  const u = String(req.url || '').split('?')[0];
  if (req.method === 'POST' && u === '/api/pair') return onPair(req, res);
  if (u.startsWith('/api/')) {
    const now = Date.now();
    if (L.mobileLocked(fail, now)) return send(res, 429, { ok: false, reason: 'locked' });
    const dev = devOf(req);
    if (!dev) { fail = L.mobileFailStep(fail, now, true); return send(res, 401, { ok: false, reason: 'key' }); }
    if (now - dev.last > 60 * 1000) { dev.last = now; save(); }
    if (req.method === 'POST' && u === '/api/call') return onCall(req, res, dev);
    if (req.method === 'GET' && u === '/api/events') return onEvents(req, res, dev);
    return send(res, 404, { ok: false });
  }
  // 모바일 웹 앱(정적 파일)은 1b 에서 붙인다
  return send(res, 404, { ok: false });
}
function mobileStart() {
  lazy(); load();
  if (!cfg.enabled || server || !ST.ROOT) return false;
  server = http.createServer((req, res) => { route(req, res).catch(() => { try { send(res, 500, { ok: false }); } catch { /* 이미 보냄 */ } }); });
  server.on('error', () => { server = null; });
  server.listen(cfg.port, '127.0.0.1');
  return true;
}
function mobileStop() {
  for (const s of streams) { try { s.res.end(); } catch { /* 끊김 */ } }
  streams.clear();
  if (server) { try { server.close(); } catch { /* 이미 닫힘 */ } server = null; }
}
// 끊은 기기의 열린 흐름을 바로 닫는다(짝짓기 5단계)
function dropDevice(id) { for (const s of streams) if (s.dev.id === id) { try { s.res.end(); } catch { /* 끊김 */ } streams.delete(s); } }

// ---- 맥 화면(렌더러)용 IPC: 켜기·끄기, 짝짓기 코드 만들기, 기기 보기·끊기 ----
const fromMac = (e) => { const SYS = require('./system'); return SYS.fromMain(e) && !(e && e[MARK]); };
ipcMain.handle('mobile:status', (e) => {
  if (!fromMac(e)) return null; lazy(); load();
  return { enabled: cfg.enabled, running: !!server, port: cfg.port, devices: cfg.devices.map((d) => ({ id: d.id, name: d.name, last: d.last, company: d.company, answer: d.answer })) };
});
ipcMain.handle('mobile:set-enabled', (e, on) => {
  if (!fromMac(e) || typeof on !== 'boolean') return false; lazy(); load();
  cfg.enabled = on; save();
  if (on) mobileStart(); else { mobileStop(); pair = null; }
  return true;
});
ipcMain.handle('mobile:pair-start', (e) => {
  if (!fromMac(e) || !server) return null;
  pair = { code: rand(24), at: Date.now(), used: false };
  return { code: pair.code, expiresAt: pair.at + L.MOBILE_PAIR_CODE_MS, port: cfg.port };
});
ipcMain.handle('mobile:revoke', (e, id) => {
  if (!fromMac(e) || typeof id !== 'string') return false; lazy(); load();
  cfg.devices = cfg.devices.filter((d) => d.id !== id); save(); dropDevice(id);
  return true;
});
ipcMain.handle('mobile:set-device', (e, id, o) => {
  if (!fromMac(e) || typeof id !== 'string' || !o || typeof o !== 'object') return false; lazy(); load();
  const d = cfg.devices.find((x) => x.id === id); if (!d) return false;
  if (typeof o.company === 'boolean') d.company = o.company;
  if (typeof o.answer === 'boolean') d.answer = o.answer;
  save(); dropDevice(id); // 범위가 바뀌면 다시 붙게 한다
  return true;
});
