'use strict';
// @MX:NOTE 메인 프로세스 조각: 연결 카드(connect-card). 마루 MCP 서버의 connect 요청을 읽어 실제 상태를 확인하고, 없을 때만 대화 속 카드를 띄운다. 판정과 문구는 lib/connect.js
// @MX:SPEC docs/specs/connect-card.md
// 파일은 작업 공간의 앱 세션 id 로 이름 붙는다: <id>.connon(앱), <id>.conn.json(서버), <id>.conn.ans.json(앱). 앱은 맥의 허용 창과 로그인을 대신 누르지 않는다
const { app, ipcMain, shell, systemPreferences, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const L = require('../lib');
Object.assign(module.exports, { connTick, connViewOf, connWaiting, connDrop, connFocus, connStatus });
const ST = require('./state');
const { S, ROOT, SMOKE, TEST_UI, TEST_FX, PERSIST, FAKE_DAY, wsOf, wsOrder, STATE_DIR } = ST;
const ASK = require('./ask');
const WS = require('./workspaces');
const SYS = require('./system');
const OPEN = require('./open-past');
const READ = require('./read-send');
const MCP = require('./mcp-connect');

const ON_MS = 10000; const DONE_MAX = 8; const RUN_MAX_MS = 15 * 60 * 1000; const GO_MAX_MS = 3 * 60 * 1000;
const PANE = { calendar: 'calendars', reminders: 'reminders', automation: 'automation', accessibility: 'accessibility', screen: 'screen' };

// ---- 상태 확인: 창을 띄우지 않는 조회만 ----
const JXA = {
  screen: 'ObjC.import("CoreGraphics"); ObjC.bindFunction("CGPreflightScreenCaptureAccess", ["bool", []]); String($.CGPreflightScreenCaptureAccess())',
  // 앱 이름 -> 묶음 id 와 화면 이름(줄 둘). 없는 앱이면 빈 글(「어디에 있나요」 창을 띄우지 않는 길)
  app: 'ObjC.import("AppKit"); function run(a) { const w = $.NSWorkspace.sharedWorkspace; const p = w.fullPathForApplication(a[0]); if (p.isNil()) return ""; const b = $.NSBundle.bundleWithPath(p); if (b.isNil() || b.bundleIdentifier.isNil()) return ""; return b.bundleIdentifier.js + "\\n" + $.NSFileManager.defaultManager.displayNameAtPath(p).js; }',
  // 둘째 인자가 ask 면 맥이 한 번 묻는다(사용자가 「연결」을 누른 뒤에만)
  auto: 'ObjC.import("Foundation"); ObjC.import("CoreServices"); ObjC.bindFunction("AEDeterminePermissionToAutomateTarget", ["int", ["void *", "unsigned int", "unsigned int", "bool"]]); function run(a) { const d = $.NSAppleEventDescriptor.descriptorWithBundleIdentifier(a[0]); return String($.AEDeterminePermissionToAutomateTarget(d.aeDesc, 0x2a2a2a2a, 0x2a2a2a2a, a[1] === "ask")); }',
};
const osa = (script, args, timeout) => SYS.exec('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script, ...args], { timeout: timeout || 5000, maxBuffer: 1 << 14, cwd: os.homedir() });
const calHelper = (args, timeout) => { const h = SYS.calHelperChoice(); return h ? SYS.exec(h, args, { timeout, maxBuffer: 1 << 20, cwd: os.homedir() }) : null; };
const calWord = async (arg) => { const r = await calHelper([arg], 5000); const w = r && r.code === 0 ? L.calStatusWord(r.stdout) : 'unknown'; return w === 'ask' ? 'no' : w; };
// -> { status, label, bundle, name, via }
async function connStatus(k, name, space, target) {
  if (process.platform !== 'darwin') return { status: 'unknown' };
  if (k === 'calendar') return { status: await calWord('status') };
  if (k === 'reminders') return { status: await calWord('rstatus') };
  if (k === 'accessibility') { try { return { status: systemPreferences.isTrustedAccessibilityClient(false) === true ? 'ok' : 'no' }; } catch { return { status: 'unknown' }; } }
  if (k === 'screen') { const r = await osa(JXA.screen, []); return { status: r.code === 0 ? L.connBoolWord(r.stdout) : 'unknown' }; } // 켜진 앱의 값은 다시 열 때까지 옛것이라 새 프로세스로 묻는다
  if (k === 'automation') {
    let t = target;
    if (!t) { const r = await osa(JXA.app, [name]); const [bundle, label] = String(r.code === 0 ? r.stdout : '').trim().split('\n'); if (!/^[A-Za-z0-9.-]{3,155}$/.test(bundle || '')) return { status: 'none' }; const lb = String(label || '').replace(/\.app$/, ''); t = { bundle, label: L.connNameOk(lb) ? lb : name }; }
    const r = await osa(JXA.auto, [t.bundle, 'look']); const w = r.code === 0 ? L.connAutoWord(r.stdout) : 'unknown';
    return { status: w === 'off' ? 'no' : w, ...t }; // 꺼진 앱은 허용 여부를 물을 수 없다: 카드를 띄우고 「연결」 뒤에 앱을 켜서 묻는다
  }
  const r = await SYS.readMcpList(space);
  if (!r || !r.ok) return { status: 'unknown' };
  return L.connFindServer(r.servers, name);
}

// ---- 저장: 「지금 안 함」 쉼과 남은 카드(맥이 화면 기록을 켠 뒤 앱을 다시 열게 해도 「이어서 하기」가 남게) ----
const storeFile = () => path.join(app.getPath('userData'), 'connect.json');
let store = null;
function load() {
  if (store) return store;
  let o = null; if (PERSIST) { try { o = JSON.parse(fs.readFileSync(storeFile(), 'utf8')); } catch { /* 없음 */ } }
  store = { rest: L.connRestClean(o && o.rest, Date.now()), pend: o && o.pend && typeof o.pend === 'object' && !Array.isArray(o.pend) ? o.pend : {} };
  return store;
}
function save() { if (PERSIST && store) L.writeJsonAtomic(storeFile(), { v: 1, rest: L.connRestClean(store.rest, Date.now()), pend: store.pend }, 'connect'); }
const KEEP = ['id', 'k', 'name', 'label', 'bundle', 'server', 'via', 'step', 'at', 'denied', 'talk', 'dom'];
function keep(w) {
  if (!w.id) return; // 설정에서 바로 연 것은 카드가 아니다
  const c = w.conn; const st = load(); const had = JSON.stringify(st.pend[w.id] || null);
  if (c && ['ask', 'run', 'no', 'fail', 'done', 'going'].includes(c.step) && !(c.step === 'done' && !L.connNeedsGo(c))) st.pend[w.id] = { ...Object.fromEntries(KEEP.filter((k) => c[k] !== undefined).map((k) => [k, c[k]])), step: c.step === 'going' ? 'done' : c.step }; else delete st.pend[w.id]; // 이어서 하다 앱이 꺼지면 단추부터 다시
  if (JSON.stringify(st.pend[w.id] || null) !== had) save();
}
function restore(w, now) {
  if (w.connSeen) return; w.connSeen = true;
  const p = load().pend[w.id]; if (!p || w.conn) return;
  if (!L.CONN_KINDS.includes(p.k) || !/^[0-9a-f]{16,32}$/.test(String(p.id)) || !(now - p.at < L.CONN_KEEP_MS) || (p.label && !L.connNameOk(p.label))) { delete store.pend[w.id]; save(); return; }
  const c = { live: false, fed: false, stepAt: now, id: p.id, k: p.k, at: p.at, name: String(p.name || ''), label: String(p.label || ''), step: p.step === 'run' && !L.CONN_SWITCH.includes(p.k) ? 'ask' : L.connNext(p.step, '') };
  if (p.denied === true) c.denied = true;
  if (typeof p.bundle === 'string' && /^[A-Za-z0-9.-]{3,155}$/.test(p.bundle)) c.bundle = p.bundle;
  if (typeof p.server === 'string') c.server = p.server;
  if (L.validSessionUuid(p.talk)) c.talk = p.talk;
  if (typeof p.dom === 'string') c.dom = L.mcpLogoDomain('http', p.dom);
  if (p.via === 'claudeai' || p.via === 'login') c.via = p.via;
  if (['ask', 'run', 'no', 'fail', 'done'].includes(c.step)) w.conn = c;
}

// ---- 파일 약속 ----
const fileOf = (w, ext) => (ROOT && L.isSessionId(w.sessionId) ? path.join(STATE_DIR(w.space), w.sessionId + ext) : null);
function onKeep(w, now) { // connon: 이 세션이 앱에서 돌고 있다는 표지(10초마다 갱신). 예약 같은 뒤에서 도는 실행에는 없다
  const f = fileOf(w, '.connon'); if (!f || !ASK.saskDirReady(w)) return false;
  if (w.connonFile && w.connonFile !== f) { ASK.askUnlinkFile(w.connonFile); w.connonFile = null; }
  if (w.connonFile === f && now - w.connonAt < ON_MS) return true;
  try {
    let st = null; try { st = fs.lstatSync(f); } catch { /* 없음 */ }
    if (!st) fs.writeFileSync(f, '', { mode: 0o600, flag: 'wx' }); else if (st.isFile()) { const t = new Date(); fs.utimesSync(f, t, t); } else return false;
  } catch { return false; }
  w.connonFile = f; w.connonAt = now; return true;
}
function connDrop(w) { // 세션이 끝났다: 표지와 요청 파일만 지운다(카드는 남는다)
  if (w.connonFile) ASK.askUnlinkFile(w.connonFile); w.connonFile = null; w.connonAt = 0;
  for (const ext of ['.conn.json', '.conn.ans.json']) { const f = fileOf(w, ext); if (f) ASK.askUnlinkFile(f); }
  if (w.conn) w.conn.live = false;
}
function readReq(w, now) {
  const f = fileOf(w, '.conn.json'); if (!f) return null;
  let st; try { st = fs.lstatSync(f); } catch { return null; }
  if (!st.isFile() || st.size < 2 || st.size > L.CONN_REQ_MAX_BYTES || (typeof process.getuid === 'function' && st.uid !== process.getuid())) return null;
  const rr = ST.readRegular(f, L.CONN_REQ_MAX_BYTES, false); const p = rr && !rr.truncated ? L.connParseRequest(rr.text) : { ok: false };
  return p.ok && p.req.until > now / 1000 ? p.req : null;
}
// @MX:ANCHOR [conn-answer] 기다리는 도구에 서명한 답을 준다. 요청마다 한 번
// @MX:SPEC docs/specs/connect-card.md
function answer(w, id, action) {
  const done = w.connDone || (w.connDone = []); if (done.includes(id)) return false;
  const text = L.connSignText(id, action); const sig = text ? ASK.askSign(text) : ''; const json = sig ? L.connAnswerJson(id, action, sig) : null;
  const f = fileOf(w, '.conn.ans.json'); if (!json || !f || !ASK.saskDirReady(w)) return false;
  const tmp = path.join(path.dirname(f), '.conn.ans.' + crypto.randomBytes(6).toString('hex') + '.tmp');
  try {
    let st = null; try { st = fs.lstatSync(f); } catch { /* 없음 */ }
    if (st && !st.isFile()) return false;
    fs.writeFileSync(tmp, json, { mode: 0o600, flag: 'wx' }); fs.renameSync(tmp, f);
  } catch { ASK.askUnlinkFile(tmp); return false; }
  done.push(id); while (done.length > DONE_MAX) done.shift();
  return true;
}

// ---- 카드의 걸음 ----
function feed(w, c, a) { if (!answer(w, c.id, a)) { c.owe = a; return; } c.owe = ''; c.live = false; if (a === 'connected') c.fed = true; } // 못 쓰면 도구가 기다리는 동안 1초마다 다시 쓴다
function step(w, ev, err) {
  const c = w.conn; if (!c) return;
  const to = L.connNext(c.step, ev); if (to === c.step && !err) return;
  if (to !== c.step) { c.step = to; c.stepAt = Date.now(); c.lookAt = 0; }
  c.err = err || '';
  const a = L.connAnswerFor(c.step);
  if (a && c.live) feed(w, c, a);
  if (ev === 'skip') { load().rest[L.connKey(w.space, c.k, c.name)] = Date.now() + L.CONN_REST_MS; save(); }
  if (ev === 'got' && store && store.rest) { delete store.rest[L.connKey(w.space, c.k, c.name)]; save(); }
  keep(w); WS.wsChanged(false);
}
function clear(w) { w.conn = null; keep(w); WS.wsChanged(false); }
// 요청 하나를 받는다: 먼저 실제 상태를 확인하고, 없을 때만 카드를 띄운다(R3)
async function take(w, req) {
  w.connTaking = req.id;
  let s = { status: 'unknown' };
  try { s = L.connDecide({ space: w.space || 'me', req, status: 'no', rest: {}, now: Date.now() }).answer === 'space' ? { status: 'no' } : await connStatus(req.k, req.name, w.space || 'me'); } catch { /* 확인 못 함 */ }
  w.connTaking = '';
  const now = Date.now(); const live = readReq(w, now); if (!live || live.id !== req.id) return; // 확인하는 사이 요청이 사라졌다
  const d = L.connDecide({ space: w.space || 'me', req, status: s.status, rest: load().rest, now, bundle: s.bundle });
  const had = w.conn && w.conn.step === 'done' && w.conn.k === req.k && L.connNeedsGo(w.conn) && (w.conn.label || '') === (s.label || ''); // 이어 놓고 아직 「이어서 하기」를 안 눌렀다
  if (d.answer) { answer(w, req.id, d.answer === 'already' && had ? 'connected' : d.answer); return; }
  w.conn = { id: req.id, k: req.k, name: req.name, label: s.label || '', bundle: s.bundle, server: s.name, via: s.via, dom: s.dom || '', step: s.status === 'denied' ? 'no' : 'ask', at: now, stepAt: now, live: true, fed: false, denied: s.status === 'denied', phone: w.byPhone === true, talk: OPEN.wsSessionUuid(w) || undefined };
  keep(w); WS.wsChanged(false);
}
// 1초마다: 표지 유지, 요청 읽기, 상태 다시 보기, 이어서 하기
function connTick() {
  if (TEST_UI) { if (TEST_UI === 'readconn') fake(); return; }
  if (!ROOT || SMOKE || TEST_FX) return;
  const now = Date.now();
  for (const w of wsOrder()) {
    if (w.fx) continue;
    try {
      restore(w, now);
      if (!w.term || !L.isSessionId(w.sessionId) || !(w.readOn === true || w.byPhone === true) || !onKeep(w, now)) { if (w.connonFile) connDrop(w); } else {
        const req = readReq(w, now); const c = w.conn;
        if (c && c.live && (!req || req.id !== c.id)) c.live = false; // 도구가 기다림을 끝냈다(시간이 지났거나 턴이 끝났다): 카드는 남는다
        if (req && !(w.connDone || []).includes(req.id) && w.connTaking !== req.id && !(c && c.id === req.id) && ASK.askVerifyOf(w, 'conn:' + req.id, req.pid) === 'ok') take(w, req);
      }
      if (w.conn) look(w, now);
    } catch { /* 한 작업 공간의 실패가 다른 곳을 막지 않는다 */ }
  }
}
const spokeAt = (w) => Math.min(w.readSendAt || 0, w.saidAt || 0); // 사용자가 말한 시각: 앱이 넣는 글(지시·보고 깨우기)은 saidAt 을 올리지 않는다
const LOOK_MS = { run: 2000, ask: 10000, no: 5000, fail: 10000 };
function look(w, now) {
  const c = w.conn; const talk = OPEN.wsSessionUuid(w);
  if (c.talk && talk && talk !== c.talk) { clear(w); return; } // 새 대화가 되었다(/clear, 이어 열기 실패): 앞 대화의 카드는 뜻이 없다
  if (!c.talk && talk) c.talk = talk;
  if (c.owe && c.live) { feed(w, c, c.owe); keep(w); }
  if (c.step === 'going') { goTick(w, now); return; }
  if ((c.step === 'off' || (c.step === 'done' && (c.k !== 'connector' || !L.connNeedsGo(c)))) && spokeAt(w) > c.stepAt) { clear(w); return; } // 사용자가 새로 말을 걸었다: 끝난 카드는 물러난다. 서비스는 대화를 다시 열어야 쓸 수 있어 단추를 남긴다
  if (!c.live && now - c.at > L.CONN_KEEP_MS) { clear(w); return; }
  const every = c.k === 'connector' ? (c.step === 'run' ? (now - c.stepAt < 60000 ? 5000 : 15000) : 0) : LOOK_MS[c.step] || 0; // `claude mcp list` 는 몇 초가 걸려 로그인을 기다리는 동안만 읽는다
  if (c.step === 'run' && now - c.stepAt > RUN_MAX_MS) { step(w, 'stop'); return; }
  if (!every || c.looking || now - (c.lookAt || 0) < every) return;
  c.looking = true; c.lookAt = now;
  if (c.step === 'run' && c.via === 'login') { const j = MCP.connectState(c.server, w.space || 'me'); if (j.failed || j.unsupported || j.needPaste) { c.looking = false; step(w, 'error'); return; } if (!j.done && !j.none) { c.looking = false; return; } }
  connStatus(c.k, c.name, w.space || 'me', c.bundle ? { bundle: c.bundle, label: c.label } : null).then((s) => { if (w.conn === c && s.status === 'ok') step(w, 'got'); }, () => {}).finally(() => { c.looking = false; c.lookAt = Date.now(); });
}
// 「연결」을 눌렀다. 맥의 창·설정·브라우저를 연다
async function go(w, c, byPhone) {
  step(w, 'go');
  const mine = () => w.conn === c && c.step === 'run';
  const settle = (ok, refused) => { if (mine()) step(w, ok ? 'got' : refused ? 'refused' : 'error'); };
  if (c.k === 'calendar' || c.k === 'reminders') {
    if (c.denied) { SYS.openSettingsPane(PANE[c.k]); return; } // 한 번 거절한 것은 맥이 다시 묻지 않는다
    const r = await calHelper([c.k === 'calendar' ? 'today' : 'reminders'], 75000); const st = r ? L.calHelperExit(r.code) : 'fail';
    if (st === 'ok') { const on = S.profile && S.profile.calendar !== true ? { ...S.profile, calendar: true } : null; if (on && L.saveProfile(WS.profilePath(), on)) S.profile = on; if (c.k === 'calendar') SYS.readCalendar(); else SYS.readReminders(); }
    if (st === 'perm') c.denied = true;
    settle(st === 'ok', st === 'perm'); return;
  }
  if (c.k === 'automation') {
    if (c.denied) { SYS.openSettingsPane(PANE.automation); return; }
    await SYS.exec('/usr/bin/open', ['-g', '-b', c.bundle], { timeout: 15000 });
    for (let i = 0; i < 10 && mine(); i++) { // 막 켠 앱은 잠깐 뒤에야 물을 수 있다(-600)
      const r = await osa(JXA.auto, [c.bundle, 'ask'], 120000); const a = r.code === 0 ? L.connAutoWord(r.stdout) : 'unknown';
      if (a === 'off') { await new Promise((ok) => setTimeout(ok, 1000)); continue; }
      if (a === 'denied') c.denied = true;
      settle(a === 'ok', a === 'denied' || a === 'no'); return;
    }
    settle(false, false); return;
  }
  if (c.k === 'accessibility') { try { systemPreferences.isTrustedAccessibilityClient(true); } catch { /* 아래에서 설정을 연다 */ } SYS.openSettingsPane(PANE.accessibility); return; } // true: 맥의 목록에 Maru 를 올린다
  if (c.k === 'screen') { try { await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }); } catch { /* 거절돼 있으면 실패한다 */ } if (mine()) SYS.openSettingsPane(PANE.screen); return; }
  if (c.via === 'claudeai') { if (!byPhone) shell.openExternal(L.CLAUDE_AI_CONNECT_URL).catch(() => { /* 열기 실패는 「다시 열기」로 */ }); return; } // 폰은 스스로 연다
  const r = await MCP.connectStart(c.server, w.space || 'me'); if (!r || !r.ok) settle(false, false);
}

// ---- 이어서 하기: 서비스 연결은 세션을 이어서 다시 연 뒤, 앱의 고정 문장을 보낸다. 사용자가 눌렀을 때만 ----
function goStart(w, c) {
  if (S.picking || S.closing || S.quitAsking || S.restarting || S.quitting) return { ok: false, reason: 'busy' };
  if (w.term && ['busy', 'waiting'].includes(ST.wsState(w))) { step(w, '', 'busy'); return { ok: false, reason: 'busy' }; }
  if (w.term && L.bgCount(ST.readAgentState(w), ST.wsState(w), Date.now(), ST.SUBS_TTL_MS)) { step(w, '', 'bg'); return { ok: false, reason: 'busy' }; }
  if (w.term && c.k === 'connector' && (w.draft === true || (w.stashHeld && w.stashHeld === w.term))) { step(w, '', 'draft'); return { ok: false, reason: 'busy' }; } // 다시 열면 입력줄의 글이 사라진다
  c.goAt = Date.now(); c.sending = false; c.nextAt = 0; c.phase = 'send';
  if (c.k === 'connector' || !w.term) { // 다시 열어야 새 연결이 이 대화에 보인다(user-menu R8)
    const sid = OPEN.wsSessionUuid(w) || (L.validSessionUuid(w.claudeSid) ? w.claudeSid : null);
    if (!sid) { step(w, '', 'stuck'); return { ok: false, reason: 'stuck' }; }
    c.gen = w.ptyGen; c.phase = 'open';
    w.restartResume = sid; w.restartTicket = { src: 'resume-prev', at: Date.now(), gen: w.ptyGen }; w.startNote = 'resumed';
    WS.sendToRenderer('pty:restart-request', w.id);
  }
  step(w, 'resume'); return { ok: true };
}
function goTick(w, now) {
  const c = w.conn;
  if (!c.sending && spokeAt(w) > c.goAt) { clear(w); return; } // 그사이 사용자가 직접 말했다: 고정 문장을 덧붙이지 않는다
  if (now - c.goAt > GO_MAX_MS) { step(w, 'stuck', 'stuck'); return; }
  if (c.phase === 'open') { if (w.term && w.ptyGen !== c.gen) { c.phase = 'send'; c.nextAt = now + 2000; } return; }
  if (c.sending || now < (c.nextAt || 0) || !w.term) return;
  let route = 'wait'; try { route = L.wakePath(READ.readCtxOf(w, now)); } catch { /* 다음에 다시 */ }
  if (route === 'wait') return;
  c.sending = true; // 빈 입력줄을 화면에서 확인하고 넣는다(쓰던 글은 지우지 않는다)
  const end = (r) => { c.sending = false; if (w.conn !== c) return; if (r && r.ok === true) { c.used = true; step(w, 'sent'); } else if (r && r.reason === 'force-unsent') step(w, 'stuck', 'stuck'); else c.nextAt = Date.now() + 3000; };
  let p; try { p = READ.readSendChecked(w, L.connGoText(WS.curLang()), (cx) => L.readCanSendScreen(cx), { plain: true, screen: true, tell: true }); } catch { end(null); return; }
  Promise.resolve(p).then(end, () => end(null));
}

// ---- 화면 ----
function connViewOf(w) { return w.conn ? { ...L.connView(w.conn), lang: WS.curLang() } : null; }
function connWaiting(w) { return !!w.conn && w.conn.live === true && ['ask', 'no'].includes(w.conn.step); } // 다른 작업 공간에서 카드가 기다린다: 목록에 확인 필요로 보인다
function connFocus() { // 폰에서 「맥에서 눌러 주세요」를 본 뒤 맥 앞에 왔다: 그 대화로 한 번만 옮긴다
  const w = wsOrder().find((x) => x.conn && x.conn.phone === true && ['ask', 'run', 'no', 'fail'].includes(x.conn.step)); if (!w) return;
  w.conn.phone = false; if (w.id !== S.activeId && !(S.picking || S.closing || S.quitAsking || S.restarting)) WS.activate(w.id);
}
function fake() { // 시험 전용(MARU_APP_UI=readconn, MARU_APP_CONN=<종류>:<걸음>[:이름])
  const w = wsOf(S.activeId); if (!w || w.connFake) return; w.connFake = true;
  const [k, st, label] = String(process.env.MARU_APP_CONN || 'calendar:ask').split(':');
  w.conn = { id: '0123456789abcdef', k, name: label || '', label: label || '', via: k === 'connector' ? 'claudeai' : '', step: st || 'ask', at: Date.now(), stepAt: Date.now(), live: true, fed: false };
}
// @MX:ANCHOR [conn-act-ipc] 카드의 단추. 화면은 카드 id 와 동작 이름만 보낸다
// @MX:SPEC docs/specs/connect-card.md
// @MX:WARN 앱이 스스로 go·resume 을 부르는 길을 넣지 않는다
// @MX:REASON 권한 창과 로그인, 세션에 보내는 글은 사용자가 단추를 누른 뒤에만 시작한다
function act(w, id, a, byPhone) {
  const c = w && w.conn; if (!c || c.id !== id || !L.CONN_ACTS.includes(a)) return { ok: false, reason: 'stale' };
  if (byPhone && !L.connPhoneActOk(L.connView(c), a)) return { ok: false, reason: 'mac' };
  if (TEST_UI) { c.step = L.connNext(c.step, a); WS.wsChanged(false); return { ok: true }; }
  if (a === 'resume') return c.step === 'done' && L.connNeedsGo(c) ? goStart(w, c) : { ok: false, reason: 'stale' };
  if (a === 'skip') { step(w, 'skip'); return { ok: true }; }
  if (a === 'stop') { if (c.via === 'login') MCP.connectStop(c.server, w.space || 'me'); step(w, 'stop'); return { ok: true }; }
  if (a === 'pane') { if (!PANE[c.k]) return { ok: false, reason: 'stale' }; if (c.step === 'no') step(w, 'go'); SYS.openSettingsPane(PANE[c.k]); return { ok: true }; }
  if (a === 'open') { if (c.via === 'claudeai') { if (!byPhone) shell.openExternal(L.CLAUDE_AI_CONNECT_URL).catch(() => { /* 무시 */ }); } else if (!MCP.connectOpen(c.server, w.space || 'me').ok) return { ok: false, reason: 'stale' }; return { ok: true }; }
  if (c.step === 'run') return { ok: true };
  go(w, c, byPhone).catch(() => { if (w.conn === c && c.step === 'run') step(w, 'error'); });
  return { ok: true };
}
ipcMain.handle('conn:act', (e, id, cid, a) => (SYS.fromMain(e) ? act(wsOf(String(id)), String(cid), String(a), false) : { ok: false, reason: 'invalid' }));
ipcMain.handle('mobile:conn-act', (e, id, cid, a) => (e && e.mobile ? act(wsOf(String(id)), String(cid), String(a), true) : { ok: false, reason: 'invalid' }));

// 카드의 서비스 로고(data URL). 화면은 카드 id 만 보내고, 도메인은 앱이 정한 것만 쓴다. 못 받으면 ''(첫 글자로 그린다)
async function logo(w, cid) { const c = w && w.conn; return c && c.id === cid && c.dom && !TEST_UI ? MCP.logoFor(c.dom).catch(() => '') : ''; }
ipcMain.handle('conn:logo', (e, id, cid) => (SYS.fromMain(e) ? logo(wsOf(String(id)), String(cid)) : ''));
ipcMain.handle('mobile:conn-logo', (e, id, cid) => (e && e.mobile ? logo(wsOf(String(id)), String(cid)) : ''));

// ---- 설정 「연결」 묶음 ----
async function macStates() {
  if (TEST_UI || FAKE_DAY) return { calendar: 'ok', reminders: 'no', accessibility: 'no', screen: 'ok' };
  const out = {}; await Promise.all(['calendar', 'reminders', 'accessibility', 'screen'].map(async (k) => { try { out[k] = (await connStatus(k)).status; } catch { out[k] = 'unknown'; } })); return out;
}
const TEST_SERVERS = [{ name: 'claude.ai Notion', kind: 'http', target: 'mcp.notion.com', status: 'connected' }, { name: 'claude.ai Gmail', kind: 'http', target: 'gmail.mcp.example', status: 'auth' }];
async function rowsFor(space, svc) {
  const me = space === 'me'; const [mac, list] = await Promise.all([macStates(), svc ? (TEST_UI ? { ok: true, servers: TEST_SERVERS } : SYS.readMcpList(space)) : null]);
  const r = L.connRows(mac, list && list.ok ? list.servers : []); return { ok: true, mac: r.mac.filter((x) => me || !['calendar', 'reminders'].includes(x.k)), svc: r.svc, svcOk: !svc || !!(list && list.ok) };
}
ipcMain.handle('conn:rows', (e, svc) => (SYS.fromMain(e) ? rowsFor(require('./spaces').curSpace() || 'me', svc === true) : { ok: false }));
ipcMain.handle('mobile:conn-rows', (e, id) => { const w = wsOf(String(id)); return e && e.mobile && w ? rowsFor(w.space || 'me', true).then(L.connPhoneRows) : { ok: false }; });
// 설정에서 「연결」·「설정 열기」: 대화 속 카드가 아니라 바로 맥 창이나 시스템 설정을 연다
ipcMain.handle('conn:set', async (e, k) => {
  if (!SYS.fromMain(e) || !PANE[k] || TEST_UI) return { ok: false };
  if (['calendar', 'reminders'].includes(k) && (require('./spaces').curSpace() || 'me') !== 'me') return { ok: false };
  const s = k === 'automation' ? { status: 'denied' } : await connStatus(k);
  if ((k === 'calendar' || k === 'reminders') && s.status === 'no') { const w = { space: 'me', conn: null }; const c = { k, step: 'ask', live: false }; w.conn = c; await go(w, c, false); return { ok: true, state: w.conn.step }; }
  if (k === 'accessibility' && s.status !== 'ok') { try { systemPreferences.isTrustedAccessibilityClient(true); } catch { /* 설정만 연다 */ } }
  if (k === 'screen' && s.status !== 'ok') { try { await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }); } catch { /* 설정만 연다 */ } }
  SYS.openSettingsPane(PANE[k]); return { ok: true };
});
