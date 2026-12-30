'use strict';
// @MX:NOTE connect-card 시험이 따로 띄우는 자식 프로세스: electron·node-pty 를 대역으로 바꾸고 실제 카드 길(main/connect-card.js)을 임시 홈에서 돌린다. 맥 조회와 프로세스 확인만 대역이다
// @MX:SPEC docs/specs/connect-card.md
const Module = require('module'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
Object.defineProperty(process, 'platform', { value: 'darwin' });
const home = process.env.MARU_HOME; const orig = Module._load; const ipc = {};
const deep = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : k === 'isPackaged' ? false : deep()), set: () => true, apply: () => deep(), construct: () => deep() });
const electron = new Proxy({}, { get: (t, k) => (k === 'ipcMain' ? { handle: (n, f) => { ipc[n] = f; }, on() {}, removeHandler() {} } : k === 'app' ? new Proxy({}, { get: (a, m) => (m === 'getPath' ? () => home : m === 'isPackaged' ? false : deep()) }) : deep()) });
Module._load = function (req) { if (req === 'electron') return electron; if (req === 'node-pty') return deep(); return orig.apply(this, arguments); };
require('../main/mobile');
const L = require('../lib'); const ST = require('../main/state'); const ASK = require('../main/ask'); const SYS = require('../main/system'); const OPEN = require('../main/open-past'); const READ = require('../main/read-send'); const WS = require('../main/workspaces'); const CONN = require('../main/connect-card');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = '0f0fe4db-a4b5-491a-8941-5ebd41bb169e'; const UB = '1f0fe4db-a4b5-491a-8941-5ebd41bb169e';
let servers = []; let cal = 'notDetermined'; let uuid = UA; const sent = []; const opened = [];
SYS.readMcpList = async () => ({ ok: true, servers }); SYS.calHelperChoice = () => '/x/maru-cal'; SYS.fromMain = () => true;
SYS.exec = async (f, a) => (a[0] === 'status' ? { code: 0, stdout: cal } : a[0] === 'today' ? { code: cal === 'authorized' ? 0 : 1, stdout: '' } : { code: 1, stdout: '' });
SYS.openSettingsPane = (p) => { opened.push(p); }; ASK.askVerifyOf = () => 'ok'; OPEN.wsSessionUuid = () => uuid;
WS.wsChanged = () => {}; WS.sendToRenderer = (n) => { opened.push(n); };
let route = 'wait'; L.wakePath = () => route; READ.readSendChecked = async (w, text) => { sent.push(text); return { ok: true }; };
const gmail = (status) => [{ name: 'claude.ai Gmail', kind: 'http', target: 'gmail.mcp.example', status }];
let n = 0;
async function setup(o) {
  ST.wss.clear(); uuid = UA; route = 'wait'; sent.length = 0; opened.length = 0; cal = 'notDetermined'; servers = gmail('auth'); n += 1;
  const w = { id: 'w' + n, space: 'me', cwd: home, sessionId: 'app-conn-' + n, readOn: true, ptyGen: 1, term: { process: 'claude' }, claudeSid: UA, ...o };
  ST.wss.set(w.id, w); ST.S.activeId = w.id;
  const dir = ST.STATE_DIR(w.space); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); w.f = (e) => path.join(dir, w.sessionId + e);
  return w;
}
const ask = (w, o) => { const id = crypto.randomBytes(8).toString('hex'); const t = Math.floor(Date.now() / 1000); fs.writeFileSync(w.f('.conn.json'), JSON.stringify({ v: 1, id, pid: process.pid, at: t, until: t + 540, k: 'connector', name: 'Gmail', asked: false, ...o })); return id; };
const tick = async (k) => { for (let i = 0; i < (k || 1); i++) { CONN.connTick(); await sleep(15); } };
const ans = (w) => { try { const a = JSON.parse(fs.readFileSync(w.f('.conn.ans.json'), 'utf8')); fs.unlinkSync(w.f('.conn.ans.json')); fs.rmSync(w.f('.conn.json'), { force: true }); return a.action; } catch { return ''; } };
const act = (w, a) => ipc['conn:act']({}, w.id, w.conn ? w.conn.id : '', a);
const say = (w, ms) => { w.saidAt = w.readSendAt = Date.now() + ms; }; // 사용자가 말했다
const stepOf = (w) => (w.conn ? w.conn.step : '');
(async () => {
  const out = {};
  { const w = await setup({ readOn: false }); ask(w, { k: 'calendar', name: undefined }); await tick(2); out.hidden = [fs.existsSync(w.f('.connon')), stepOf(w)]; }
  { const w = await setup(); ask(w, { k: 'calendar', name: undefined }); await tick(2); const a = [stepOf(w), ans(w)]; cal = 'authorized'; act(w, 'go'); await sleep(30); out.calendar = [...a, stepOf(w), ans(w), CONN.connViewOf(w).go]; }
  { const w = await setup(); ask(w); await tick(2); act(w, 'skip'); const a = [stepOf(w), ans(w)]; out.skipGone = JSON.parse(fs.readFileSync(path.join(home, 'connect.json'), 'utf8')).pend[w.id] === undefined; await tick(); ask(w); await tick(2); const b = ans(w); ask(w, { asked: true }); await tick(2); out.rest = [...a, b, stepOf(w)]; }
  const linked = async () => { const w = await setup(); ask(w, { asked: true }); await tick(2); act(w, 'go'); servers = gmail('connected'); w.conn.lookAt = 0; await tick(2); return w; };
  { const w = await linked(); const a = [stepOf(w), ans(w)]; say(w, 1000); await tick(2); const b = stepOf(w); ask(w); await tick(2); out.keepGo = [...a, b, ans(w)]; }
  { const w = await linked(); w.draft = true; const r1 = act(w, 'resume').ok; const e1 = CONN.connViewOf(w).err; w.draft = false; const r2 = act(w, 'resume').ok; const o = opened.slice(); await tick(2); const none = sent.length; w.ptyGen = 2; route = 'plain'; await tick(); w.conn.nextAt = 0; await tick(2); out.resume = [r1, e1, r2, o, none, sent.map((x) => L.connIsGo(x)), stepOf(w), CONN.connViewOf(w).go]; out.used = JSON.parse(fs.readFileSync(path.join(home, 'connect.json'), 'utf8')).pend[w.id] === undefined; w.readSendAt = Date.now() + 1000; await tick(); out.auto = stepOf(w); say(w, 1000); await tick(); out.gone = stepOf(w); }
  { const w = await linked(); act(w, 'resume'); w.ptyGen = 2; route = 'plain'; say(w, 5); await tick(3); out.spoke = [sent.length, stepOf(w)]; }
  { const w = await linked(); uuid = UB; await tick(2); out.cleared = [act(w, 'resume').ok, stepOf(w)]; }
  { const w = await setup(); ask(w); await tick(2); const sign = ASK.saskDirReady; ASK.saskDirReady = () => false; act(w, 'skip'); const a = ans(w); ASK.saskDirReady = sign; w.conn.lookAt = Date.now(); await tick(2); out.retry = [a, ans(w), w.conn.live]; }
  { const w = await linked(); act(w, 'resume'); const p = JSON.parse(fs.readFileSync(path.join(home, 'connect.json'), 'utf8')).pend[w.id]; w.conn = null; w.connSeen = false; out.store = [p.step, Object.keys(p).includes('live')]; }
  { const w = await setup(); ask(w); await tick(2); const m = (a) => ipc['mobile:conn-act']({ mobile: true }, w.id, w.conn.id, a).ok; w.conn.via = 'login'; out.phone = [m('go'), m('pane'), ipc['mobile:conn-act']({}, w.id, w.conn.id, 'skip').ok, m('skip'), stepOf(w)]; }
  process.stdout.write('RESULT ' + JSON.stringify(out) + '\n'); process.exit(0);
})().catch((e) => { process.stdout.write('ERR ' + e.stack + '\n'); process.exit(1); });
