'use strict';
// @MX:NOTE 메인 프로세스 조각: 모바일 화면(폰)이 붙는 작은 웹 서버. 짝짓기, 열쇠 확인, 허용된 IPC 만 대신 부르기, 알림 흘려보내기
// @MX:SPEC docs/specs/mobile.md
// main.js 가 다른 조각보다 먼저 읽어 들인다: 아래 ipcMain.handle 감싸기가 뒤 조각들의 처리기를 모두 적어 둬야 한다.
// 서버는 127.0.0.1 에만 귀를 연다(R5). 폰까지 바이트를 옮기는 일은 연결 층(Tailscale serve 등)이 한다(R12).
const { ipcMain, shell } = require('electron');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const L = require('../lib');
const { execFile } = require('child_process');
Object.assign(module.exports, { mobileEventVerdict, mobileStart, mobileStop, handlerOf, mobileNotify });

// ---- 처리기 적어 두기: ipcMain.handle 을 감싸 채널 → 함수를 기억한다(등록 동작은 그대로) ----
const handlers = new Map();
const origHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (ch, fn) => { if (typeof ch === 'string' && typeof fn === 'function') handlers.set(ch, fn); return origHandle(ch, fn); };
function handlerOf(ch) { return handlers.get(ch) || null; }

// ---- 폰 요청의 표지: 이 조각만 만들 수 있는 이벤트. fromMain(system.js)이 이것을 맥 화면 대신 받아 준다 ----
const MARK = Symbol('maru-mobile');
const liveEvents = new WeakSet();
function eventOk(e) { return !!e && e[MARK] === true && liveEvents.has(e); }
// fromMain 이 묻는다: 폰 표지가 없으면 null(맥 화면 검사로), 있으면 이 조각이 만든 이벤트인지
function mobileEventVerdict(e) { return e && typeof e === 'object' && Object.prototype.hasOwnProperty.call(e, MARK) ? eventOk(e) : null; }
function mobileEvent(dev) {
  const e = { [MARK]: true, mobile: { id: dev.id, company: dev.company === true }, sender: { send() {}, isDestroyed: () => false, id: -1 }, senderFrame: null };
  liveEvents.add(e);
  return e;
}

// ---- 설정과 기기(data/mobile.json, 열쇠는 해시만) ----
let ST = null; let WS = null;
const lazy = () => { if (!ST) { ST = require('./state'); WS = require('./workspaces'); } };
const DEFAULT_PORT = 47321;
let cfg = { enabled: false, port: DEFAULT_PORT, devices: [] };
let pair = null; // { code, at, used }
let fail = { fails: [], lockUntil: 0 }; // 틀린 열쇠
let pairFail = { fails: [], lockUntil: 0 }; // 틀린 짝짓기 코드(따로 센다: 짝지은 폰을 막지 않게)
const STREAMS_PER_DEV = 3;
let server = null;
const streams = new Set(); // { res, dev }
const file = () => (ST.ROOT ? path.join(ST.ROOT, 'data', 'mobile.json') : null);
function load() {
  lazy(); const f = file(); if (!f) return;
  try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); cfg = { enabled: j.enabled === true, port: Number.isInteger(j.port) && j.port >= 1024 && j.port <= 65535 ? j.port : DEFAULT_PORT, devices: L.mobileDevicesClean(j.devices), ...(PUSH.vapidOk(j.vapid) ? { vapid: { d: j.vapid.d, x: j.vapid.x, y: j.vapid.y } } : {}) }; } catch { /* 없음·깨짐: 기본값 */ }
}
function save() {
  lazy(); const f = file(); if (!f || !ST.PERSIST) return;
  try { const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(cfg, null, 1), { mode: 0o600 }); fs.renameSync(tmp, f); } catch { /* 쓰기 실패: 다음에 다시 */ }
}
let tsEnable = ''; // Tailscale 이 알려 준 Serve 켜기 주소(login.tailscale.com 만)
const PUSH = require('./mobile-push');
const PUSH_SUBJECT = 'https://github.com/jamm0316/maru'; // 푸시 서버가 요구하는 연락처(앱의 공개 저장소, 사용자 정보가 아니다)
const PUSH_GAP_MS = 20 * 1000; // 같은 기기에 푸시를 이보다 자주 보내지 않는다
const pushAt = new Map(); // 기기 id → 마지막으로 보낸 때
const permSigs = new Map(); // ws id → { tok, raw }: 폰에 보인 권한 질문의 표와 맥 쪽 원문
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const rand = (n) => crypto.randomBytes(n).toString('base64url');
const shortCode = () => Array.from({ length: 8 }, () => L.MOBILE_PAIR_SHORT_ABC[crypto.randomInt(L.MOBILE_PAIR_SHORT_ABC.length)]).join(''); // 홈 화면 앱에서 손으로 치는 코드

// ---- 서버 ----
const BODY_MAX = 256 * 1024; const CALL_BODY_MAX = 4.5 * 1024 * 1024; // 짝짓기는 작게, 열쇠를 낸 요청만 사진(base64)을 담을 만큼
function hostOk(req) {
  const h = String(req.headers.host || '').toLowerCase();
  // DNS 다시 묶기 막기: 루프백 이름이거나 Tailscale 기기 이름(*.ts.net)만
  if (h === `127.0.0.1:${cfg.port}` || h === `localhost:${cfg.port}`) return true;
  if (!/^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net(:443)?$/.test(h)) return false;
  // Tailscale funnel(공개 인터넷)으로 온 요청은 받지 않는다(R5). serve 는 tailnet 사용자 표지를 붙인다
  if (req.headers['tailscale-funnel-request'] !== undefined) return false;
  return typeof req.headers['tailscale-user-login'] === 'string' && req.headers['tailscale-user-login'].length > 0;
}
// 다른 사이트의 페이지가 보낸 요청 막기: Origin 이 있으면 같은 Host 여야 하고, POST 는 JSON 만
function originOk(req) {
  const o = req.headers.origin;
  if (o !== undefined) { let host = ''; try { host = new URL(String(o)).host.toLowerCase(); } catch { return false; } if (host !== String(req.headers.host || '').toLowerCase()) return false; }
  if (req.method === 'POST' && !/^application\/json(;|$)/i.test(String(req.headers['content-type'] || ''))) return false;
  return true;
}
function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  res.end(body);
}
function readBody(req, max) {
  const lim = Number.isInteger(max) ? max : BODY_MAX;
  return new Promise((resolve) => {
    let n = 0; const parts = [];
    req.on('data', (c) => { n += c.length; if (n > lim) { req.destroy(); resolve(null); } else parts.push(c); });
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

// 짝짓기: 폰이 만든 표(ticket)로 같은 요청을 되풀이해 묻는다(명세 「짝짓기와 인증」 2단계). 요청 하나를 「연결」을 누를 때까지 잡아 두면
// 폰이 1분쯤 뒤 스스로 끊거나 화면이 꺼질 때 답을 잃어, 맥에는 연결됐는데 폰은 「연결하지 못했어요」가 된다.
const tickets = new Map(); // 표 → { state: 'wait'|'ok'|'denied'|'full', key, dev }. 정해지고 10분 뒤 지운다
function ticketReply(res, x) {
  if (x.state === 'wait') return send(res, 200, { ok: true, state: 'wait' });
  if (x.state === 'ok') return send(res, 200, { ok: true, state: 'ok', key: x.key });
  return send(res, x.state === 'full' ? 409 : 403, { ok: false, reason: x.state });
}
// 폰 연결 창에 기기 목록이 바뀌었다고 알린다. live: 지금 창의 QR 코드를 아직 쓸 수 있는지, name: 방금 연결된 기기
function tellMac(name) { lazy(); const w = ST.S.win; try { if (w && !w.isDestroyed()) w.webContents.send('mobile:changed', { live: !!pair, name: name || '' }); } catch { /* 창이 닫히는 중 */ } }
async function onPair(req, res) {
  const b = await readBody(req); const now = Date.now();
  const tk = b && typeof b.ticket === 'string' && L.MOBILE_KEY_RE.test(b.ticket) ? b.ticket : '';
  const had = tk ? tickets.get(tk) : null;
  if (had && b.cancel === true && had.state === 'wait') had.state = 'denied'; // 폰이 기다리기를 그만뒀다: 뒤늦게 「연결」을 눌러도 저장하지 않는다
  if (had) return ticketReply(res, had);
  if (b && b.cancel === true) return send(res, 200, { ok: false, reason: 'denied' });
  if (L.mobileLocked(pairFail, now)) return send(res, 429, { ok: false, reason: 'locked' });
  if (!tk) return send(res, 400, { ok: false, reason: 'ticket' });
  const r = L.mobilePairUse(pair, b.code, now);
  pair = r.pair;
  if (!r.ok) { pairFail = L.mobileFailStep(pairFail, now, true); return send(res, 403, { ok: false, reason: 'code' }); }
  const x = { state: 'wait', key: '', dev: '' }; tickets.set(tk, x);
  pairAsk(tk, x, L.mobileDevName(b.name));
  return ticketReply(res, x);
}
// 사용자가 맥에서 「연결」을 눌러야 한다(R8, 짝짓기 2단계). 정해지면 표에 적고 폰은 다음 물음에서 받아 간다
async function pairAsk(tk, x, name) {
  lazy(); const asked = Date.now();
  const end = (state) => { x.state = state; setTimeout(() => tickets.delete(tk), L.MOBILE_TICKET_MS).unref(); tellMac(state === 'ok' ? name : ''); };
  if (cfg.devices.length >= L.MOBILE_DEVICES_MAX) return end('full');
  let yes = false;
  try { yes = (await WS.box({ type: 'question', buttons: [WS.tr('mobile.pair.ok'), WS.tr('common.cancel')], defaultId: 1, cancelId: 1, noLink: true, message: WS.tr('mobile.pair.title'), detail: WS.tr('mobile.pair.detail', { name }) })).response === 0; } catch { yes = false; }
  const now = Date.now();
  if (!yes || x.state !== 'wait' || !cfg.enabled || !server || now - asked > L.MOBILE_TICKET_MS) return end('denied'); // 확인 창이 떠 있는 동안 꺼졌거나 폰이 이미 기다리기를 그만뒀으면 저장하지 않는다
  if (cfg.devices.length >= L.MOBILE_DEVICES_MAX) return end('full'); // 확인 창이 떠 있는 동안 다른 폰이 채웠다
  x.key = rand(32); x.dev = crypto.randomBytes(8).toString('hex');
  cfg.devices = L.mobileDevicesClean([...cfg.devices, { id: x.dev, name, hash: sha(x.key), created: now, last: now, company: false, answer: true }]); save();
  end('ok');
}
// 폰이 열쇠를 받아 쓰기 시작했거나 기기를 끊었으면 맥에 남은 열쇠 원문을 버린다
function ticketDrop(id) { for (const [k, x] of tickets) if (x.dev === id) tickets.delete(k); }
async function onCall(req, res, dev) {
  const b = await readBody(req, CALL_BODY_MAX);
  const chk = L.mobileCallCheck(b, dev, wsSpace);
  if (!chk.ok) {
    if (chk.reason === 'not-allowed') console.error('[mobile] 허용 목록 밖 요청 거절: ' + String(b && b.name).slice(0, 64).replace(/[^\w:.-]/g, '?')); // R6: 거절을 남긴다
    return send(res, 400, { ok: false, reason: chk.reason });
  }
  lazy();
  if (chk.name === 'mobile:perm') {
    const w = ST.wsOf(chk.args[0]); let p = null;
    if (w && w.term && w.id === ST.S.activeId) { let snap = null; try { snap = await require('./read-send').readSnapOf(w); } catch { snap = null; } const r = snap && Number.isInteger(snap.cursorY) && Number.isInteger(snap.cols) ? L.termPerm(snap) : null; const m = snap && !(r && r.ok) ? L.termMenu(snap) : null; const rm = L.mobileResumeMenu(m); if (rm) { const raw = L.termMenuSig(m); const tok = sha(raw).slice(0, 32); permSigs.set(w.id, { tok, raw, menu: true }); p = { ...rm, sig: tok }; } else if (r && r.ok) { const raw = L.termPermSig(r); const tok = sha(raw).slice(0, 32); permSigs.set(w.id, { tok, raw }); p = { ...r, sig: tok }; } } // 원문 sig(경로 등 날글)는 맥에 두고 폰에는 표만 준다(R7)
    return send(res, 200, { ok: true, value: L.mobileCallOut('mobile:perm', p) });
  }
  // 맥에 「마루 종료」 같은 확인 창이 떠 있으면 보내기가 모두 막힌다. 폰에서 쓰는 사람은 그 창을 누를 수 없으므로 취소로 거두고 보낸다(R24)
  if (L.mobileNeedsMac(chk.name)) { const why = await WS.phoneUnask(); if (why) return send(res, 200, { ok: true, value: { ok: false, reason: why } }); }
  if (chk.name === 'read:perm-pick') { const k = permSigs.get(chk.args[0]); if (!k || !L.mobileSafeEq(k.tok, chk.args[2])) return send(res, 200, { ok: true, value: { ok: false, reason: 'changed' } }); chk.args[2] = k.raw; permSigs.delete(chk.args[0]); if (k.menu) { if (chk.args[1] !== 0 && chk.args[1] !== 1) return send(res, 200, { ok: true, value: { ok: false, reason: 'changed' } }); chk.name = 'read:menu-pick'; } } // 이어 열기 창(R26)은 권한 질문이 아니라 선택 창 처리기로 넘긴다
  if (chk.name === 'mobile:push-key') { if (!PUSH.vapidOk(cfg.vapid)) { cfg.vapid = PUSH.vapidNew(); save(); } return send(res, 200, { ok: true, value: PUSH.vapidPublic(cfg.vapid) }); }
  if (chk.name === 'mobile:push-sub') { const d = cfg.devices.find((x) => x.id === dev.id); if (d) { if (chk.args[0]) d.push = chk.args[0]; else delete d.push; save(); } return send(res, 200, { ok: true, value: !!d }); }
  if (chk.name === 'mobile:forget-me') { cfg.devices = cfg.devices.filter((d) => d.id !== dev.id); save(); send(res, 200, { ok: true, value: true }); dropDevice(dev.id); tellMac(''); return; }
  if (chk.name === 'mobile:ws-list') { const act = ST.S.activeId; return send(res, 200, { ok: true, value: { list: L.mobileWsView(WS.wsView(), dev, require('./projects').nameOf), active: L.mobileSpaceOk(wsSpace(act), dev) ? act : null, company: dev.company === true } }); } // company: 이 기기에 회사 칸을 켰는지(폰이 회사 탭 안내에 쓴다)
  const chat = require('./mobile-chats');
  const act = chat.chatDo(chk.name); if (act) { let v = null; try { v = await act(...chk.args); } catch { v = { ok: false, reason: 'error' }; } return send(res, 200, { ok: true, value: L.mobileCallOut(chk.name, v) }); }
  const fn = handlerOf(chk.name);
  if (!fn) return send(res, 404, { ok: false, reason: 'no-handler' });
  try { const value = await fn(mobileEvent(dev), ...chk.args); if (chk.name === 'read:send' && value && value.ok === true) chat.nameFrom(chk.args[0]); send(res, 200, { ok: true, value: L.mobileCallOut(chk.name, value) }); } catch { send(res, 500, { ok: false, reason: 'error' }); }
}
function onEvents(req, res, dev) {
  // 폰이 뒤로 가거나 망이 바뀌면 끊긴 줄 모르는 흐름이 남는다: 한도에 닿으면 새 흐름을 거절하지 않고 그 기기의 가장 오래된 흐름을 닫는다(거절하면 폰이 「맥이 쉬는 중」에 갇힌다)
  const mine = [...streams].filter((x) => x.dev.id === dev.id);
  for (let k = 0; k <= mine.length - STREAMS_PER_DEV; k++) endStream(mine[k]);
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  const s = { res, dev }; streams.add(s); hookWin();
  res.write(JSON.stringify({ ch: 'hello', args: [] }) + '\n');
  const beat = setInterval(() => {
    // 끊긴 기기·만료된 열쇠의 흐름은 닫는다. 창이 새로 만들어졌으면 다시 감싼다
    if (!cfg.devices.some((d) => d.id === dev.id && L.mobileKeyFind([d], d.hash, Date.now()))) { endStream(s); return; }
    hookWin(); writeLine(s, '{"ch":"ping","args":[]}\n');
  }, 15000); // 폰은 45초 동안 아무 줄도 없으면 끊긴 것으로 보고 다시 붙는다
  s.beat = beat;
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
  for (const s of [...streams]) {
    const out = L.mobileEventOut(ch, args, s.dev, wsSpace);
    if (out) writeLine(s, JSON.stringify(out) + '\n');
  }
}
// 느린 폰: 쓰기 버퍼가 차면 그 흐름을 닫는다(폰이 다시 붙어 talkGet 으로 채운다, R11)
function writeLine(s, line) { try { if (!s.res.write(line)) endStream(s); } catch { endStream(s); } }
function endStream(s) { if (s.beat) clearInterval(s.beat); streams.delete(s); try { s.res.end(); } catch { /* 끊김 */ } }
// 모바일 웹 앱(정적 파일): 고정 표에 있는 것만. 열쇠 없이 받지만 자료는 들어 있지 않다
const RDIR = path.join(__dirname, '..', 'renderer');
const STATIC = {
  '/': [path.join(RDIR, 'mobile', 'index.html'), 'text/html; charset=utf-8'],
  '/m.js': [path.join(RDIR, 'mobile', 'm.js'), 'text/javascript; charset=utf-8'],
  '/m.css': [path.join(RDIR, 'mobile', 'm.css'), 'text/css; charset=utf-8'],
  '/connect.js': [path.join(RDIR, '..', 'lib', 'connect.js'), 'text/javascript; charset=utf-8'],
  '/place.js': [path.join(RDIR, '..', 'lib', 'place.js'), 'text/javascript; charset=utf-8'],
  '/bubbles.js': [path.join(RDIR, 'mobile', 'bubbles.js'), 'text/javascript; charset=utf-8'],
  '/greet.js': [path.join(RDIR, 'mobile', 'greet.js'), 'text/javascript; charset=utf-8'],
  '/file.js': [path.join(RDIR, 'mobile', 'file.js'), 'text/javascript; charset=utf-8'],
  '/dog3d.js': [path.join(RDIR, 'mobile', 'dog3d.js'), 'text/javascript; charset=utf-8'],
  '/maru3d.js': [path.join(RDIR, 'maru3d.js'), 'text/javascript; charset=utf-8'],
  ...Object.fromEntries(['golden', 'poodle', 'maltese', 'corgi', 'beagle'].map((b) => ['/dogs/face-' + b + '.png', [path.join(RDIR, 'dogs', 'face-' + b + '.png'), 'image/png']])), // 작업 공간 강아지 얼굴(맥 띠와 같은 그림)
  '/dogsprites.js': [path.join(RDIR, 'dogsprites.js'), 'text/javascript; charset=utf-8'],
  '/sw.js': [path.join(RDIR, 'mobile', 'sw.js'), 'text/javascript; charset=utf-8'],
  '/manifest.webmanifest': [path.join(RDIR, 'mobile', 'manifest.webmanifest'), 'application/manifest+json; charset=utf-8'],
  '/icon-192.png': [path.join(RDIR, 'mobile', 'icon-192.png'), 'image/png'],
  '/icon-512.png': [path.join(RDIR, 'mobile', 'icon-512.png'), 'image/png'],
  '/apple-touch-icon.png': [path.join(RDIR, 'mobile', 'icon-180.png'), 'image/png'],
};
// 파일 보기의 격리 틀(R28): PDF(pdf.js)와 html·오피스. 화면은 이 틀을 sandbox="allow-scripts"(불투명 출처)로만 싣고, 내용은 postMessage 로 넘긴다
const PDFJS = path.join(RDIR, 'vendor', 'pdfjs');
const FRAMES = {
  '/file/pdf.html': [path.join(RDIR, 'pdf-frame.html'), 'text/html; charset=utf-8'],
  '/file/pdf-frame.js': [path.join(RDIR, 'pdf-frame.js'), 'text/javascript; charset=utf-8'],
  '/file/vendor/pdfjs/pdf.min.js': [path.join(PDFJS, 'pdf.min.js'), 'text/javascript; charset=utf-8'],
  '/file/vendor/pdfjs/pdf.worker.min.js': [path.join(PDFJS, 'pdf.worker.min.js'), 'text/javascript; charset=utf-8'],
  '/file/doc.html': [path.join(RDIR, 'mobile', 'doc-frame.html'), 'text/html; charset=utf-8'],
  '/file/doc-frame.js': [path.join(RDIR, 'mobile', 'doc-frame.js'), 'text/javascript; charset=utf-8'],
};
// 불투명 출처에서는 'self' 가 맞지 않아 주소를 직접 적는다. host 는 hostOk 를 지난 값이다
function frameCsp(host) { const h = `https://${host} http://${host}`; return `sandbox allow-scripts; default-src 'none'; script-src ${h}; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-ancestors ${h}`; }
function sendFrame(req, res, [f, type]) {
  let body; try { body = fs.readFileSync(f); } catch { return send(res, 404, { ok: false }); }
  const csp = frameCsp(String(req.headers.host).toLowerCase());
  if (type.startsWith('text/html')) body = String(body).replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, ''); // 맥 앱용 주소(maru-mm://)가 적힌 메타 대신 응답 머리의 CSP 를 쓴다
  res.writeHead(200, { 'Content-Type': type, 'Content-Security-Policy': csp, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  res.end(body);
}
// PDF 의 CMap·표준 글꼴: 앱에 실린 고정 폴더에서 이름을 확인하고 준다(사용자 파일이 아니다)
function pdfAsset(u) { const m = /^\/file\/asset\/(cmap|font)\/([A-Za-z0-9._-]{1,80})$/.exec(u); const rel = m ? L.pdfAssetName(m[1], m[2]) : null; return rel ? path.join(PDFJS, ...rel.split('/')) : null; }
const CSP = "default-src 'none'; frame-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
function sendStatic(res, [f, type]) {
  let body; try { body = fs.readFileSync(f); } catch { return send(res, 404, { ok: false }); }
  res.writeHead(200, { 'Content-Type': type, 'Content-Security-Policy': CSP, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
  res.end(body);
}
async function route(req, res) {
  if (!hostOk(req)) return send(res, 421, { ok: false, reason: 'host' });
  const u = String(req.url || '').split('?')[0];
  if (req.method === 'POST' && u === '/api/pair') return originOk(req) ? onPair(req, res) : send(res, 403, { ok: false, reason: 'origin' });
  if (u.startsWith('/api/')) {
    if (!originOk(req)) return send(res, 403, { ok: false, reason: 'origin' });
    const now = Date.now();
    const dev = devOf(req); // 맞는 열쇠는 잠금보다 먼저 통과한다(남이 틀린 열쇠로 짝지은 폰을 막지 못하게)
    if (!dev) {
      if (L.mobileLocked(fail, now)) return send(res, 429, { ok: false, reason: 'locked' });
      if (req.headers.authorization !== undefined) fail = L.mobileFailStep(fail, now, true);
      return send(res, 401, { ok: false, reason: 'key' });
    }
    ticketDrop(dev.id);
    if (now - dev.last > 60 * 1000) { dev.last = now; save(); }
    if (req.method === 'POST' && u === '/api/call') return onCall(req, res, dev);
    if (req.method === 'GET' && u === '/api/events') return onEvents(req, res, dev);
    return send(res, 404, { ok: false });
  }
  if (req.method === 'GET' && Object.prototype.hasOwnProperty.call(FRAMES, u)) return sendFrame(req, res, FRAMES[u]);
  if (req.method === 'GET' && pdfAsset(u)) return sendStatic(res, [pdfAsset(u), 'application/octet-stream']);
  if (req.method === 'GET' && Object.prototype.hasOwnProperty.call(STATIC, u)) return sendStatic(res, STATIC[u]);
  return send(res, 404, { ok: false });
}
// @MX:ANCHOR [mobile-push] 앱 알림 하나를 폰 푸시로(notices.js push 가 부른다). 답 기다림·내 일 끝남만, 폰 화면이 열려 있지 않은 기기에만
// @MX:SPEC docs/specs/mobile.md
function mobileNotify(n) {
  try {
    lazy(); // 켜져 있으면 mobileStart 가 이미 읽어 둔 cfg 를 쓴다(알림마다 디스크를 다시 읽지 않는다)
    if (!cfg.enabled || !server || !PUSH.vapidOk(cfg.vapid)) return;
    const now = Date.now();
    for (const d of cfg.devices) {
      const p = L.mobilePushPick(n, d); if (!p) continue;
      if ([...streams].some((s) => s.dev.id === d.id)) continue; // 폰 화면이 열려 있으면 화면 안 알림으로 충분하다
      if (now - (pushAt.get(d.id) || 0) < PUSH_GAP_MS) continue;
      pushAt.set(d.id, now);
      const sub = d.push;
      PUSH.send(sub, JSON.stringify(p), cfg.vapid, PUSH_SUBJECT).then((r) => {
        if (!r.gone) return;
        const x = cfg.devices.find((y) => y.id === d.id);
        if (x && x.push && x.push.endpoint === sub.endpoint) { delete x.push; save(); } // 끝난 구독은 지운다
      }).catch(() => { /* 보내기 실패: 다음 알림에 다시 */ });
    }
  } catch { /* 폰 푸시 실패는 맥 알림에 영향 없음 */ }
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
  for (const s of [...streams]) endStream(s);
  if (server) { try { server.close(); } catch { /* 이미 닫힘 */ } server = null; }
}
// 끊은 기기의 열린 흐름을 바로 닫는다(짝짓기 5단계)
function dropDevice(id) { ticketDrop(id); for (const s of [...streams]) if (s.dev.id === id) endStream(s); }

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
// 짝짓기 시작: 한 번 쓰는 코드와, Tailscale 이름이 있으면 폰이 열 주소·QR 칸을 준다(코드는 맥 화면에만 보인다)
ipcMain.handle('mobile:pair-start', async (e) => {
  if (!fromMac(e) || !server) return null;
  pair = { code: rand(24), short: shortCode(), at: Date.now(), used: false };
  const ts = await tsInfo();
  const url = ts.dns ? `https://${ts.dns}/#p=${pair.code}` : null;
  return { expiresAt: pair.at + L.MOBILE_PAIR_CODE_MS, short: pair.short.slice(0, 4) + '-' + pair.short.slice(4), url, qr: url ? qrCells(url) : null, ts: { found: ts.found, online: ts.online, serving: ts.serving } };
});
// Tailscale 연결 켜기: 사용자가 맥 화면에서 누른 때만. tailnet 안에서만 HTTPS 로 127.0.0.1 서버를 들여보낸다(funnel 아님, R5)
ipcMain.handle('mobile:ts-serve', async (e) => {
  if (!fromMac(e) || !server) return { ok: false, reason: 'off' };
  const bin = tsBin(); if (!bin) return { ok: false, reason: 'no-tailscale' };
  // 이미 다른 것이 tailnet 주소의 「/」를 쓰고 있으면 덮어쓰지 않는다(사용자의 기존 serve 설정 보호)
  const sv = await run(bin, ['serve', 'status', '--json']);
  if (L.mobileServeBusy(sv.out, cfg.port)) return { ok: false, reason: 'busy' };
  const r = await run(bin, ['serve', '--bg', `http://127.0.0.1:${cfg.port}`]);
  if (r.ok) { tsEnable = ''; return { ok: true, reason: '' }; }
  // tailnet 에서 Serve 가 꺼져 있으면 CLI 가 켜는 주소를 내고 기다린다: 그 주소를 맥 화면 단추로 연다
  tsEnable = L.mobileTsEnableLink(r.out);
  return { ok: false, reason: tsEnable ? 'enable' : 'serve' };
});
ipcMain.handle('mobile:ts-enable', (e) => {
  if (!fromMac(e) || !tsEnable) return false;
  shell.openExternal(tsEnable).catch(() => { /* 열기 실패는 무시 */ });
  return true;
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

// ---- Tailscale(연결 층 첫 구현, R12). 앱 안 CLI 를 뒤에서 부른다(사용자에게 명령을 시키지 않는다) ----
const TS_BINS = ['/Applications/Tailscale.app/Contents/MacOS/Tailscale', '/opt/homebrew/bin/tailscale', '/usr/local/bin/tailscale'];
function tsBin() { for (const b of TS_BINS) { try { fs.accessSync(b, fs.constants.X_OK); return b; } catch { /* 다음 */ } } return null; }
function run(bin, args) {
  return new Promise((resolve) => { execFile(bin, args, { timeout: 8000, maxBuffer: 1 << 20 }, (err, out) => resolve({ ok: !err, out: String(out || '') })); });
}
async function tsInfo() {
  const bin = tsBin(); if (!bin) return { found: false, online: false, dns: null, serving: false };
  const st = await run(bin, ['status', '--json']); let dns = null; let online = false;
  try { const j = JSON.parse(st.out); const d = j && j.Self && typeof j.Self.DNSName === 'string' ? j.Self.DNSName.replace(/\.$/, '').toLowerCase() : ''; if (/^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(d)) dns = d; online = !!(j && j.Self && j.Self.Online); } catch { /* 모양이 다름 */ }
  const sv = await run(bin, ['serve', 'status', '--json']);
  const serving = sv.ok && sv.out.includes(`127.0.0.1:${cfg.port}`);
  return { found: true, online, dns, serving, magic: !!dns };
}
// QR 칸(0·1 글자열). 그리기는 맥 화면이 캔버스로 한다(마크업을 넘기지 않는다)
function qrCells(text) {
  const qrcode = require('../renderer/vendor/qrcode.js');
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(); let cells = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) cells += q.isDark(r, c) ? '1' : '0';
  return { n, cells };
}
