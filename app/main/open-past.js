'use strict';
// @MX:NOTE 메인 프로세스 조각: 할 일 클릭으로 세션 이동, 세션이 끝난 뒤 다시 시작, 지난 대화 창. main.js 가 읽어 들인다(app/main/)
// @MX:SPEC docs/specs/app-shell.md
const { ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const L = require('../lib');
Object.assign(module.exports, {
  hookSessionUuid, wsSessionUuid, openWorkspacesForDecision, pastOpenWs, pastRows, pastCtx, readEndedOf, endedResumeCached, pastForget, pastRemember, writePrompt, deliverPrompt
});
const ST = require('./state');
const { S, ROOT, SMOKE, TEST_UI, FAKE_PROJ, FAKE_TALK, TEST_FX, PERSIST, wss, wsOf, wsOrder, nowSec, recentMarks } = ST;
const ASK = require('./ask');
const WS = require('./workspaces');
const SYS = require('./system');
const TUI = require('./session-tui');
const INBOX = require('./inbox-setup');

// ---- 할 일 클릭 -> 원래 세션으로 이동 + 입력줄에 채우기(Enter 는 보내지 않는다) ----
// 렌더러는 항목의 정체(index + shown)만 보낸다. 출처(data/todo-src.txt)·세션·폴더·기록 파일은 모두 main 이 파일에서 다시 확인한다.
const todoSrcFile = () => path.join(ROOT, 'data', 'todo-src.txt');
const readSrcEntries = () => (ROOT ? L.readTodoSrcFile(todoSrcFile(), nowSec(), process.getuid()) : []);
const srcCache = L.ttlCache(3000, readSrcEntries); // 화면 힌트용(클릭 때는 항상 새로 읽는다)
// space: 그 칸의 대화 기록 폴더(개인은 개인 계정, 회사는 그 회사 claude). 안 주면 활성 작업 공간의 칸(없으면 지금 칸)
const activeSpace = () => { const a = wsOf(S.activeId); return a && a.space ? a.space : require('./spaces').curSpace(); };
const projectsDirs = (space) => {
  const base = path.join(require('./spaces').claudeDirFor(space === undefined ? activeSpace() : space), 'projects'); const out = [base];
  try { const r = fs.realpathSync(base); if (r !== base) out.push(r); } catch { /* 없음 */ }
  return out;
};
// 훅이 알려 주는(상태 파일의 transcript_path 또는 마지막으로 본 값) 세션 uuid
function hookSessionUuid(w) {
  if (!w || !w.term) return null;
  const dirs = projectsDirs(w.space || 'me');
  const rec = ST.readAgentState(w);
  return (rec && rec.transcript ? L.transcriptSessionId(rec.transcript, dirs) : null) || (w.lastTranscript ? L.transcriptSessionId(w.lastTranscript, dirs) : null);
}
// 열려 있는 작업 공간 -> Claude 세션 uuid: 훅 값 → (--resume 으로 띄웠고 훅 상태·입력이 없을 때) 그 uuid → 앱이 정해 준 claudeSid
function wsSessionUuid(w) {
  if (!w || !w.term) return null;
  const rec = ST.readAgentState(w);
  return L.sessionUuidOf({ hookSid: hookSessionUuid(w), resumeSid: w.resumeSid, hasState: !!rec, typed: (w.typedN || 0) > 0, claudeSid: w.claudeSid });
}
function openWorkspacesForDecision() {
  return wsOrder().filter((w) => w.term).map((w) => {
    const rec = ST.readAgentState(w);
    return { id: w.id, sid: wsSessionUuid(w), atMs: Math.max(rec && Number.isFinite(rec.atMs) ? rec.atMs : 0, w.lastOutputAt || 0), live: true };
  }).filter((x) => x.sid);
}
const decisionFs = { lstat: (p) => fs.lstatSync(p), stat: (p) => fs.statSync(p), realpath: (p) => fs.realpathSync(p), readdir: (p) => fs.readdirSync(p), readText: (p) => fs.readFileSync(p, 'utf8') };
// ---- 읽기 화면: 세션이 끝난 뒤 다시 시작(read:restart) ----
// 끝났다는 판정은 L.readEnded(순수). 애매하면 거짓이다. 시험·스모크 모드는 개발용 모드 readended 일 때만 참이다
function readEndedOf(w, now) {
  if (!w) return false;
  if (TEST_UI === 'readended') return true;
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK || w.fx) return false;
  return L.readEnded({ busyUi: !!(S.picking || S.closing || S.quitAsking || S.restarting || S.openingTodo), launched: w.watchProc === true, sawUp: w.sawUp === true,
    exited: w.exited === true && !w.term, exitCode: w.exitCode }); // pty 가 끝난 경우만 참이다(셸이 앞에 있는 pty 는 끝남으로 보지 않는다)
}
// 끝난 세션을 이어 열 수 있는가의 캐시: wsView 가 1초마다 부르므로 무거운 검사(기록 파일 확인)를 pty 가 끝난 뒤 처음 한 번, 이어서 최대 10초마다만 한다. 단추를 누를 때(read:restart)는 쓰지 않고 다시 검증한다
const ENDED_RESUME_CACHE_MS = 10000;
function endedResumeCached(w, now) {
  const c = w.endedResumeCache;
  if (c && c.gen === w.ptyGen && now - c.at >= 0 && now - c.at < ENDED_RESUME_CACHE_MS) return c.ok;
  const ok = endedResumeOf(w).ok === true;
  w.endedResumeCache = { gen: w.ptyGen, at: now, ok };
  return ok;
}
// 끝난 세션을 이어 열 수 있는가: 세션 id 는 main 이 가진 값만 쓴다(ws:resume-prev 와 같은 검증: 폴더·기록·소유자·다른 탭에서 열림)
function endedResumeOf(w) {
  if (!ROOT || !WS.resumeActive() || !WS.claudeFound()) return { ok: false, reason: 'not-ready' };
  const sid = w.term ? wsSessionUuid(w) : (L.validSessionUuid(w.endSid) ? w.endSid : (L.validSessionUuid(w.claudeSid) ? w.claudeSid : null));
  if (!sid) return { ok: false, reason: 'no-session' };
  const dec = L.decideTodoOpen({ sid, cwd: w.cwd }, { projectsDir: projectsDirs(w.space || 'me')[0], nowMs: Date.now(), uid: process.getuid(), force: true, workspaces: openWorkspacesForDecision().filter((x) => x.id !== w.id), fs: decisionFs });
  return L.endedResumeVerdict(dec, sid);
}
// @MX:ANCHOR [read-restart] 끝난 세션을 새로 또는 이어서 띄운다
// @MX:SPEC docs/specs/reading-view.md
ipcMain.handle('read:restart', async (e, arg) => {
  const w = arg && typeof arg === 'object' && typeof arg.id === 'string' ? SYS.wsFrom(e, arg.id) : null;
  if (!w || (arg.mode !== 'new' && arg.mode !== 'resume')) return { ok: false, reason: 'invalid' };
  if (w.id !== S.activeId || S.picking || S.closing || S.quitAsking || S.restarting || S.openingTodo) return { ok: false, reason: 'busy-ui' };
  const t = Date.now();
  if (w.readRestartBusy === true || t - (w.readRestartAt || 0) < 1000) return { ok: false, reason: 'rate' }; // readRestartBusy: 확인 창을 기다리는 동안 두 번째 요청을 받지 않는다
  w.readRestartAt = t;
  if (!readEndedOf(w, t)) return { ok: false, reason: 'not-ended' }; // 처리 직전에 다시 판정한다
  if (TEST_UI === 'readended') return { ok: true, mode: arg.mode === 'resume' ? 'resuming' : 'starting' }; // 시험 전용: pty 를 건드리지 않는다
  const gen = w.ptyGen;
  const stillEnded = () => wsOf(w.id) === w && w.id === S.activeId && w.ptyGen === gen && !S.picking && !S.closing && !S.quitAsking && !S.restarting && !S.openingTodo && readEndedOf(w, Date.now());
  let resumeSid = null;
  w.readRestartBusy = true;
  try {
    if (arg.mode === 'new') {
      if (!WS.dirOk(w.cwd)) return { ok: false, reason: 'no-folder' }; // 작업 폴더가 없으면 새 세션을 띄울 수 없다
    } else {
      const v = endedResumeOf(w); // 단추를 누를 때는 캐시를 쓰지 않고 다시 검증한다
      if (!v.ok) return { ok: false, reason: v.reason };
      if (v.mode === 'switch') { WS.activate(v.wsId); return { ok: true, mode: 'switched' }; } // 이미 다른 탭에서 열려 있다
      if (L.endedResumeRecent({ lastMs: v.lastMs, endedAt: w.exitedAt })) { // 끝난 뒤 앱 밖에서 이 세션을 다시 썼을 수 있다: ws:resume-prev 와 같은 확인 창
        if (!(await INBOX.confirmBox(WS.tr('dlg.resumeLive.title'), WS.tr('dlg.resumeLive.detail'), WS.tr('dlg.resumeLive.ok')))) return { ok: false, reason: 'cancel' };
        if (!stillEnded()) return { ok: false, reason: 'not-ended' }; // 확인 창 뒤에는 상태를 다시 검증한다
        const v2 = endedResumeOf(w);
        if (!v2.ok || v2.mode !== 'resume' || v2.sid !== v.sid) return { ok: false, reason: v2.ok ? 'not-ended' : v2.reason };
      }
      resumeSid = v.sid;
    }
    if (!stillEnded()) return { ok: false, reason: 'not-ended' };
    // 요청 표지: pty:restart 가 3초 안에, 같은 끝난 pty 를 가리키고 여전히 끝난 상태일 때만 받는다. restartResume 은 이 표지와 함께만 쓴다
    w.restartResume = resumeSid; w.restartTicket = { src: 'read', mode: arg.mode, at: Date.now(), gen };
    WS.sendToRenderer('pty:restart-request', w.id); // 기존 다시 띄우기 길만 쓴다(pty 에 직접 쓰지 않는다)
    return { ok: true, mode: arg.mode === 'resume' ? 'resuming' : 'starting' };
  } finally { w.readRestartBusy = false; }
});
const pendingFills = new Map(); // token -> { wsId, gen, text, at }: 시간 안에 못 채웠을 때 "채우기" 로 다시 시도할 문장(main 이 만든 값만). gen = 그 pty 의 앱 세션 id
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const READY_TIMEOUT_MS = 20000; const READY_EXISTING_MS = 3000; const READY_POLL_MS = 250; // 새로 연 작업 공간은 20초, 이미 떠 있던 작업 공간은 3초(입력줄이 아니면 오래 기다릴 이유가 없다)
// 채우기 전 마지막 확인: 에이전트가 일하는 중이면 채우지 않는다
const agentBusy = (w) => { const st = ST.wsState(w); return st === 'busy' || st === 'waiting'; };
function stashFill(w, text, reason) {
  const token = crypto.randomBytes(8).toString('hex');
  if (pendingFills.size >= 5) pendingFills.delete(pendingFills.keys().next().value);
  pendingFills.set(token, { wsId: w.id, gen: w.sessionId || '', text, at: Date.now() });
  return { ok: true, filled: false, reason, token, text };
}
// w 의 입력줄이 준비될 때까지 기다렸다가 채운다. 판단은 lib.js fillStep(순수). claudeOnly: 우리가 연 작업 공간 — Claude Code 가 입력을 받기 시작한 뒤에만.
async function fillWhenReady(w, text, claudeOnly, timeoutMs = READY_TIMEOUT_MS) {
  const t0 = Date.now(); const typed0 = w.typedN || 0;
  for (;;) {
    const exists = wss.get(w.id) === w;
    const d = L.fillStep({
      elapsedMs: Date.now() - t0, timeoutMs, exists, active: S.activeId === w.id, hasTerm: !!w.term, state: exists ? ST.wsState(w) : 'exited', claudeOnly,
      claudeUp: WS.claudeUpNow(w), bracketed: w.bracketed === true, quietMs: Date.now() - (w.lastOutputAt || 0), procName: termProc(w), typed: (w.typedN || 0) > typed0,
    });
    if (d.do === 'abort') return { ok: false, reason: d.reason };
    if (exists && w.term && w.readOn === true && (d.do === 'busy' || d.do === 'stash' || d.do === 'fill')) { // 읽기 화면이 켜져 있다: 터미널이 준비되지 않았거나 일하는 중이어도 띠로 남긴다(터미널에 쓰지 않는다)
      const r = deliverPrompt(w, text);
      return r.ok ? { ok: true, filled: true, held: true, ...(S.activeId !== w.id ? { heldTitle: String(w.title || '').slice(0, 80) } : {}) } : stashFill(w, text, r.reason || 'not-ready'); // 활성이 아닌 작업 공간에 띄웠으면 제목을 알린다
    }
    if (d.do === 'busy') return { ok: true, filled: false, reason: 'agent-busy' };
    if (d.do === 'cancel') return { ok: true, filled: false, reason: 'typed' }; // 기다리는 사이 사용자가 입력했다: 덧붙이지 않는다
    if (d.do === 'stash') return stashFill(w, text, d.reason);
    if (d.do === 'fill') { const r = writePrompt(w, text); return r.ok ? { ok: true, filled: true } : stashFill(w, text, r.reason || 'not-ready'); }
    await delay(READY_POLL_MS);
  }
}
// 원래 세션을 쓸 수 없을 때: 활성 마루 작업 공간(없으면 다른 마루 작업 공간, 그것도 없으면 새로 열어)에 채운다
// space: 이 글이 속한 칸(개인 data 의 할 일은 me). 그 칸의 마루 작업 공간에만 채우고, 새로 만드는 작업 공간도 그 칸으로 만든다
async function fillNewSession(text, why, canForce, space) {
  const sp = space && L.validSpace(space) ? space : 'me';
  const inSp = (x) => (x.space || 'me') === sp;
  let w = wsOf(S.activeId);
  if (!(w && w.term && INBOX.isMaruWs(w) && inSp(w))) {
    w = wsOrder().find((x) => x.term && INBOX.isMaruWs(x) && inSp(x)) || null;
    if (w) WS.activate(w.id);
  }
  let claudeOnly = false;
  if (!w) {
    if (!ROOT || !WS.dirOk(ROOT)) return { ok: false, reason: 'no-maru' };
    if (wss.size >= L.WS_MAX) return { ok: false, reason: 'max' };
    if (!WS.claudeFound()) return { ok: false, reason: 'not-ready' };
    w = WS.addWorkspace(fs.realpathSync(ROOT), undefined, null, false, { space: sp }); w.expectClaude = true; claudeOnly = true;
    S.activeId = w.id; WS.wsChanged(true);
  }
  const r = await fillWhenReady(w, text, claudeOnly, claudeOnly ? READY_TIMEOUT_MS : READY_EXISTING_MS);
  return { ...r, mode: 'new', fallback: why, ...(canForce ? { canForce: true } : {}) };
}
async function openTodoFlow(item, text, choice) {
  // 회사 항목은 출처 세션을 찾지 않는다(개인 세션 id 를 회사 계정으로 이어 열면 안 된다). 지금 칸의 마루 작업 공간에 채우기만 한다
  if (item && item.space && item.space !== 'me') return fillNewSession(text, null, false, require('./spaces').curSpace());
  // 할 일 출처(data/todo-src.txt)는 개인 data 의 것이다: 개인 항목은 칸이 me. 개인 세션을 회사 계정으로 이어 열지 않는다
  if (choice === 'new') return fillNewSession(text, null, false, 'me'); // 오래된 세션 안내에서 사용자가 새 세션을 골랐다
  const entries = readSrcEntries();
  const dec = L.decideTodoOpen(L.findTodoSrc(entries, item), { projectsDir: projectsDirs('me')[0], nowMs: Date.now(), uid: process.getuid(), force: choice === 'original', workspaces: openWorkspacesForDecision(), fs: decisionFs });
  if (dec.action === 'switch') {
    const w = wsOf(dec.wsId);
    if (!w) return { ok: false, reason: 'stale' };
    WS.activate(w.id);
    return { mode: 'switched', ...(await fillWhenReady(w, text, false, READY_EXISTING_MS)) };
  }
  if (dec.action === 'resume') {
    if (wss.size >= L.WS_MAX) return { ok: false, reason: 'max' };
    if (!WS.claudeFound()) return { ok: false, reason: 'not-ready' };
    if (dec.recent && !(await INBOX.confirmBox(WS.tr('dlg.resumeLive.title'), WS.tr('dlg.resumeLive.detail'), WS.tr('dlg.resumeLive.ok')))) return { ok: false, reason: 'cancel' }; // 방금까지 쓴 세션: 다른 곳에서 열려 있을 수 있다
    if (wss.size >= L.WS_MAX) return { ok: false, reason: 'max' };
    let real = null; try { real = fs.realpathSync(dec.cwd); } catch { real = null; }
    if (!real || !WS.dirOk(real)) return fillNewSession(text, 'no-folder', false, 'me');
    const w = WS.addWorkspace(real, undefined, null, false, { space: 'me' }); w.pendingResume = dec.sid; w.expectClaude = true; w.fromTodo = true; // fromTodo: 설정이 꺼져 있으면 저장하지 않는 임시 작업 공간. pty 는 렌더러가 화면에 올릴 때 시작된다(spawnPty 가 --resume 을 붙인다)
    S.activeId = w.id; WS.wsChanged(true);
    const rr = await fillWhenReady(w, text, true);
    if (!rr.ok && w.resumeFailed && wss.get(w.id) === w) { // 이어 열기 실패("No conversation found" 등): 이 탭은 닫고 "원래 세션을 열 수 없음" 경로로
      const tsid = ST.talkSid(w); WS.killPty(w); ST.removeStateFile(w); ST.removeTalkFile(w, tsid); const idx = wsOrder().findIndex((x) => x.id === w.id); wss.delete(w.id); require('./read-send').forgetWs(w.id);
      if (S.activeId === w.id) { const rest = wsOrder(); S.activeId = rest.length ? rest[Math.min(idx, rest.length - 1)].id : null; const nx = wsOf(S.activeId); if (nx) nx.noAsk = false; } // activate() 를 거치지 않고 활성이 된 작업 공간도 표시를 지운다
      WS.wsChanged(true);
      return fillNewSession(text, 'no-transcript', false, 'me');
    }
    return { mode: 'resumed', ...rr };
  }
  if (dec.reason === 'too-old') return { ok: true, filled: false, mode: 'choose', reason: 'too-old' }; // 어디에도 채우지 않고 사용자가 고르게 한다
  return fillNewSession(text, dec.reason, false, 'me');
}
// ---- 지난 대화 창 ----
// @MX:SPEC docs/specs/app-shell.md
// 목록은 창을 열 때마다 새로 만든다. 범위는 활성 작업 공간의 폴더다. 그 폴더의 대화 기록 파일이 줄을 정하고(Claude Code 의 /resume 과 같은 출처), 앱 기록(열린 작업 공간, 닫은 대화 기록, 할 일 출처)은 칩과 제목을 보탠다.
// 대화 기록 파일에서는 제목에 쓸 한 줄만 찾는다(pastTitleFromChunk). 찾은 제목은 저장하지 않는다.
// 렌더러는 세션 uuid 만 보낸다. 폴더는 main 이 다시 만든 목록에서 찾는다. pty 에 글을 쓰지 않는다(이어 열기는 시작 인자로 한다)
const FAKE_PAST = TEST_UI === 'past';
const pastFile = () => path.join(ROOT, 'data', 'past-sessions.json');
function pastForget() { if (PERSIST && ROOT) { try { fs.unlinkSync(pastFile()); } catch { /* 없음 */ } } }
// 작업 공간을 닫을 때 그 세션을 닫은 대화 기록에 적는다. 대화 기록 파일이 있는 세션만 적는다
function pastRemember(w) {
  if (!WS.resumeActive() || !w || w.fx || typeof w.cwd !== 'string') return;
  const sid = w.term ? wsSessionUuid(w) : (L.validSessionUuid(w.endSid) ? w.endSid : (L.validSessionUuid(w.claudeSid) ? w.claudeSid : null));
  if (!sid) return;
  try {
    const t = fs.lstatSync(L.transcriptFind(projectsDirs(w.space || 'me')[0], fs.realpathSync(w.cwd), sid, decisionFs)); // 없으면 null → 던진다
    if (!t.isFile()) return;
  } catch { return; }
  const cur = L.readPastFile(pastFile(), process.getuid());
  const next = L.pastPut(cur, { sid, cwd: w.cwd, title: w.title, at: Date.now() });
  if (next !== cur) L.savePastFile(pastFile(), next);
}
// 열린 작업 공간의 세션. 아직 pty 를 띄우지 않은 작업 공간(복원된 비활성 탭, 방금 만든 탭)도 넣는다: 빼면 같은 세션을 두 작업 공간이 이어 연다
function pastOpenWs() {
  const out = [];
  for (const w of wsOrder()) {
    if (w.fx) continue;
    let sid = null;
    if (w.term) sid = wsSessionUuid(w);
    else if (!w.exited) sid = L.validSessionUuid(w.pendingResume) ? w.pendingResume : (L.validSessionUuid(w.claudeSid) ? w.claudeSid : null);
    if (!sid) continue;
    const rec = w.term ? ST.readAgentState(w) : null;
    out.push({ id: w.id, wsId: w.id, sid, cwd: w.cwd, title: w.title, live: true, atMs: Math.max(rec && Number.isFinite(rec.atMs) ? rec.atMs : 0, w.lastOutputAt || 0, w.claudeSidAt || 0) });
  }
  return out;
}
function pastCtx(force, space) { return { projectsDir: projectsDirs(space)[0], nowMs: Date.now(), uid: process.getuid(), force: force === true, workspaces: pastOpenWs(), fs: decisionFs }; }
function fakePastRows() { // 시험 전용(MARU_APP_UI=past): 지어낸 줄. 디스크를 읽지 않는다
  const now = Date.now();
  const mk = (i, title, dir, backMin, dec) => ({ row: { sid: '00000000-0000-4000-8000-00000000000' + i, cwd: path.join(os.homedir(), 'work', dir), title, atMs: now - backMin * 60000, wsId: null }, dec });
  return [
    mk(1, '결제 화면 고치기', 'shop-web', 12, { action: 'switch', wsId: 'x' }),
    mk(2, '주간 보고서 초안', 'reports', 190, { action: 'resume' }),
    mk(3, '검색 속도 조사', 'search-api', 1500, { action: 'resume' }),
    mk(4, '알림 문구 정리', 'notify', 4400, { action: 'new', reason: 'too-old' }),
    mk(5, '옛 실험 폴더', 'tmp-lab', 8700, { action: 'new', reason: 'no-folder' }),
  ];
}
// 한 폴더의 대화 기록 파일 목록(새것부터 PAST_SCAN_MAX 개). 일반 파일·내 소유만 본다. 제목을 찾지 못한 파일은 뺀다(빈 대화)
function pastScan(cwd, real, only, space) {
  const uid = process.getuid(); const out = [];
  try {
    const base = projectsDirs(space)[0]; const dir = path.join(base, L.projectSlug(real));
    for (const d of [base, dir]) { if (!fs.lstatSync(d).isDirectory()) return []; } // 링크 폴더는 보지 않는다(decideTodoOpen 과 같다)
    const found = [];
    for (const name of only ? [only + '.jsonl'] : fs.readdirSync(dir)) { // only: 고른 세션 하나만 본다(열 때)
      if (!name.endsWith('.jsonl') || !L.validSessionUuid(name.slice(0, -6))) continue;
      let st = null; try { st = fs.lstatSync(path.join(dir, name)); } catch { continue; }
      if (!st.isFile() || st.uid !== uid || !(st.size > 0)) continue;
      found.push({ sid: name.slice(0, -6), file: path.join(dir, name), atMs: st.mtimeMs });
    }
    found.sort((a, b) => b.atMs - a.atMs);
    for (const f of found.slice(0, L.PAST_SCAN_MAX)) {
      const tail = L.readRegular(f.file, L.PAST_PEEK_BYTES, true);
      let title = tail ? L.pastTitleFromChunk(tail.text, tail.truncated) : ''; // 긴 대화의 끝 조각에서는 붙인 제목만 찾는다
      if (!title && tail && tail.truncated) { const head = L.readRegular(f.file, L.PAST_PEEK_BYTES, false); title = head ? L.pastTitleFromChunk(head.text) : ''; } // 긴 대화: 첫 질문은 파일 처음에 있다
      if (title) out.push({ sid: f.sid, cwd, title, atMs: f.atMs });
    }
  } catch { return out; }
  return out;
}
// 목록의 범위: 활성 작업 공간의 폴더. 없으면 null(빈 목록)
function pastScope() {
  const w = wsOf(S.activeId);
  if (!w || w.fx || typeof w.cwd !== 'string') return null;
  try { return { w, cwd: w.cwd, real: fs.realpathSync(w.cwd) }; } catch { return null; }
}
// scope: 폰은 활성 작업 공간 대신 마루 폴더와 칸을 정해서 부른다({ cwd, real, space }, mobile R26)
function pastRows(only, scope) {
  if (FAKE_PAST) return fakePastRows();
  if (!ROOT) return [];
  const sc = scope || pastScope();
  if (!sc) return [];
  const memo = new Map();
  const here = (x) => { // 같은 폴더의 항목만 남긴다
    if (!x || typeof x.cwd !== 'string') return false;
    if (!memo.has(x.cwd)) { let r = null; try { r = fs.realpathSync(x.cwd); } catch { r = null; } memo.set(x.cwd, r === sc.real); }
    return memo.get(x.cwd);
  };
  const closed = WS.resumeActive() ? L.readPastFile(pastFile(), process.getuid()).filter(here) : [];
  const ctx = pastCtx(false, sc.space); const forced = { ...ctx, force: true };
  return L.pastMerge({ files: pastScan(sc.cwd, sc.real, L.validSessionUuid(only) ? only : null, sc.space), open: ctx.workspaces.filter(here), closed, todos: readSrcEntries().filter(here), max: L.PAST_SCAN_MAX }).map((row) => {
    let dec = L.decideTodoOpen({ sid: row.sid, cwd: row.cwd }, ctx);
    if (dec.action === 'new' && dec.reason === 'too-old') { const f = L.decideTodoOpen({ sid: row.sid, cwd: row.cwd }, forced); if (f.action === 'resume') dec = { ...dec, lastMs: f.lastMs }; } // 줄에 보일 마지막 시각
    return { row, dec };
  });
}
ipcMain.handle('past:list', (e) => {
  if (!SYS.fromMain(e)) return { ok: false, reason: 'invalid' };
  const now = Date.now(); const rows = [];
  try {
    for (const x of pastRows()) {
      const v = L.pastRowView(x.row, x.dec);
      if (v) rows.push({ sid: v.sid, title: v.title, folder: v.folder, path: L.shortenPath(x.row.cwd, os.homedir(), 200), ago: L.pastAgo(v.atMs, now), chip: v.chip });
    }
  } catch { return { ok: false, reason: 'invalid' }; }
  return { ok: true, rows };
});
async function openPastFlow(sid) {
  const hit = pastRows(sid).find((x) => x.row.sid === sid);
  if (!hit) return { ok: false, reason: 'stale' };
  let dec = hit.dec;
  if (dec.action !== 'switch' && dec.action !== 'resume' && dec.reason === 'too-old') { // 2일 넘게 지난 대화: 사용자가 고른다
    if (!(await INBOX.confirmBox(WS.tr('past.old.title'), WS.tr('past.old.detail'), WS.tr('past.old.ok')))) return { ok: false, reason: 'cancel' };
    dec = L.decideTodoOpen({ sid, cwd: hit.row.cwd }, pastCtx(true));
  }
  if (dec.action === 'switch') {
    const w = wsOf(dec.wsId);
    if (!w) return { ok: false, reason: 'stale' };
    WS.activate(w.id);
    return { ok: true, mode: 'switched' };
  }
  if (dec.action !== 'resume') return { ok: false, reason: dec.reason === 'no-folder' ? 'no-folder' : 'no-transcript' }; // 새 세션을 만들지 않는다
  if (!WS.claudeFound()) return { ok: false, reason: 'not-ready' };
  if (dec.recent && !L.pastSkipRecent(hit.row.closedAt, dec.lastMs)) { // 방금까지 쓴 대화: 다른 곳에서 열려 있을 수 있다. 앱이 스스로 닫은 대화면 묻지 않는다
    if (!(await INBOX.confirmBox(WS.tr('dlg.resumeLive.title'), WS.tr('dlg.resumeLive.detail'), WS.tr('dlg.resumeLive.ok')))) return { ok: false, reason: 'cancel' };
    dec = L.decideTodoOpen({ sid, cwd: hit.row.cwd }, pastCtx(true)); // 확인 창을 기다리는 동안 바뀌었을 수 있다
    if (dec.action === 'switch') { const o = wsOf(dec.wsId); if (!o) return { ok: false, reason: 'stale' }; WS.activate(o.id); return { ok: true, mode: 'switched' }; }
    if (dec.action !== 'resume') return { ok: false, reason: dec.reason === 'no-folder' ? 'no-folder' : 'no-transcript' };
  }
  // 고른 대화를 활성 작업 공간에서 연다(/resume 과 같은 결과). 그 작업 공간의 claude 를 끝내고 --resume <uuid> 로 다시 띄운다
  const sameWs = (w) => { if (!w || w.fx || wsOf(S.activeId) !== w) return false; try { return fs.realpathSync(w.cwd) === fs.realpathSync(dec.cwd); } catch { return false; } };
  const w = wsOf(S.activeId);
  if (!sameWs(w)) return { ok: false, reason: 'stale' };
  if (w.term && ['busy', 'waiting'].includes(ST.wsState(w))) { // 지금 대화가 일하는 중이거나 답을 기다리면 묻는다
    if (!(await INBOX.confirmBox(WS.tr('past.swap.title'), WS.tr('past.swap.detail'), WS.tr('past.swap.ok')))) return { ok: false, reason: 'cancel' };
    if (!sameWs(w)) return { ok: false, reason: 'stale' };
    const again = L.decideTodoOpen({ sid, cwd: hit.row.cwd }, pastCtx(true)); // 확인 창을 기다리는 동안 바뀌었을 수 있다
    if (again.action !== 'resume') return { ok: false, reason: 'stale' };
  }
  pastRemember(w); // 밀려나는 대화의 제목을 남긴다
  w.restartResume = dec.sid; w.restartTicket = { src: 'resume-prev', at: Date.now(), gen: w.ptyGen }; w.startNote = 'resumed'; // 렌더러가 화면을 비우고 pty:restart 를 부르면 spawnPty 가 --resume 을 붙인다(ws:resume-prev 와 같은 길)
  WS.sendToRenderer('pty:restart-request', w.id);
  return { ok: true, mode: 'resumed' };
}
let openingPast = false;
const pastBusy = () => openingPast || S.openingTodo || S.picking || S.closing || S.quitAsking || S.restarting;
ipcMain.handle('past:open', async (e, sid) => {
  if (!SYS.fromMain(e) || !L.validSessionUuid(sid)) return { ok: false, reason: 'invalid' };
  if (FAKE_PAST) return { ok: false, reason: 'no-folder' };
  if (pastBusy()) return { ok: false, reason: 'busy-ui' };
  openingPast = true;
  try { return await openPastFlow(sid); } catch { return { ok: false, reason: 'invalid' }; } finally { openingPast = false; }
});
// 「폴더 골라 이어 열기」: 폴더는 main 의 선택 창이 정한다. 그 폴더에 작업 공간을 열고 세션 id 없는 --resume 으로 시작한다(Claude Code 의 대화 고르기 화면이 터미널에 뜬다)
ipcMain.handle('past:pick', async (e) => {
  if (!SYS.fromMain(e)) return { ok: false, reason: 'invalid' };
  if (FAKE_PAST) return { ok: false, reason: 'cancel' };
  if (pastBusy()) return { ok: false, reason: 'busy-ui' };
  if (wss.size >= L.WS_MAX) return { ok: false, reason: 'max' };
  if (!ROOT || !WS.claudeFound()) return { ok: false, reason: 'not-ready' };
  S.picking = true;
  try {
    const opts = { title: WS.tr('dlg.pick.title'), buttonLabel: WS.tr('dlg.pick.ok'), defaultPath: os.homedir(), properties: ['openDirectory'] };
    const r = S.win && !S.win.isDestroyed() ? await dialog.showOpenDialog(S.win, opts) : await dialog.showOpenDialog(opts);
    if (r.canceled || !Array.isArray(r.filePaths) || r.filePaths.length !== 1) return { ok: false, reason: 'cancel' };
    let real = null; try { real = fs.realpathSync(r.filePaths[0]); } catch { real = null; }
    if (!real || !WS.dirOk(real)) return { ok: false, reason: 'dir' };
    if (wss.size >= L.WS_MAX) return { ok: false, reason: 'max' };
    const w = WS.addWorkspace(real, undefined, null, false, { space: activeSpace() }); w.pendingPick = true; w.expectClaude = true;
    S.activeId = w.id; WS.wsChanged(true);
    return { ok: true, mode: 'pick', id: w.id };
  } catch { return { ok: false, reason: 'invalid' }; } finally { S.picking = false; }
});
// @MX:ANCHOR [todo-open-ipc] 할 일 클릭을 받아 세션으로 이동한다
// @MX:SPEC docs/specs/todos.md
// @MX:WARN 출처 세션의 폴더와 기록 경로를 main 에서 다시 확인하고 Enter 를 보내지 않는다
// @MX:REASON 확인을 빼면 렌더러가 임의 폴더로 세션을 열게 된다(R9)
ipcMain.handle('todos:open', async (e, index, shown, choice) => {
  if (!SYS.fromMain(e) || !SYS.int(index, 0, Math.max(0, S.cache.todos.length - 1)) || typeof shown !== 'string' || !(choice === undefined || choice === null || choice === 'new' || choice === 'original')) return { ok: false, reason: 'invalid' };
  if (S.openingTodo || S.picking || S.closing || S.quitAsking || S.restarting) return { ok: false, reason: 'busy-ui' };
  const item = L.matchTodo(S.cache.todos, index, shown);
  if (!item) return { ok: false, reason: 'stale' };
  if (!item.prompt) return { ok: false, reason: 'no-prompt' }; // 사용자가 직접 할 일
  const text = L.cleanQuestText(item.prompt);
  if (!text || !L.isSafeQuestStart(text)) return { ok: false, reason: 'unsafe-start' };
  S.openingTodo = true;
  try { return await openTodoFlow(item, text, choice || null); } catch { return { ok: false, reason: 'invalid' }; } finally { S.openingTodo = false; }
});
// 시간 안에 못 채운 문장을 사용자가 "채우기" 로 다시 시도: main 이 낸 토큰만 받고, 문장·대상은 main 이 기억한 값. 같은 안전장치(writePrompt)를 탄다
ipcMain.handle('todos:retry-fill', (e, token) => {
  if (!SYS.fromMain(e) || typeof token !== 'string' || token.length > 32) return { ok: false, reason: 'invalid' };
  if (S.openingTodo || S.picking || S.closing || S.quitAsking || S.restarting) return { ok: false, reason: 'busy-ui' };
  const p = pendingFills.get(token);
  const w = p ? wsOf(p.wsId) : null;
  const chk = L.retryCheck(p, { exists: !!w && wss.get(w.id) === w && !!w.term, gen: w ? (w.sessionId || '') : '' }, Date.now()); // 같은 pty 이고 5분 안일 때만
  if (!chk.ok) { pendingFills.delete(token); return { ok: false, reason: 'stale' }; }
  if (w.id !== S.activeId) WS.activate(w.id); // 사용자가 직접 누른 것이므로 그 작업 공간으로 옮긴다
  const held = w.readOn === true; // 읽기 화면이 켜져 있으면 일하는 중이어도 띠로 남긴다(deliverPrompt)
  if (!held && agentBusy(w)) return { ok: true, filled: false, reason: 'agent-busy' };
  const r = deliverPrompt(w, p.text); // 셸 앞면·붙여넣기 모드 확인은 writePrompt 가 한다
  if (r.ok) pendingFills.delete(token);
  return r.ok ? { ok: true, filled: true, ...(r.held ? { held: true } : {}) } : { ok: false, reason: r.reason };
});
// 할 일 완료/안 함: 렌더러가 본 항목(shown)이 main 의 index 번 항목과 같을 때만. 기록하는 태그·제목은 항상 main 이 가진 항목의 값이다.
// @MX:ANCHOR [todo-mark-ipc] 완료와 안 함을 기록한다
// @MX:SPEC docs/specs/todos.md
ipcMain.handle('todos:mark', (e, index, shown, kind) => {
  if (!SYS.fromMain(e) || !SYS.int(index, 0, Math.max(0, S.cache.todos.length - 1)) || (kind !== 'done' && kind !== 'skip') || typeof shown !== 'string') return { ok: false, reason: 'invalid' };
  const item = L.matchTodo(S.cache.todos, index, shown);
  if (!item) return { ok: false, reason: 'stale' };
  const entry = L.makeTodoDone(item, kind, nowSec());
  if (!entry) return { ok: false, reason: 'unsupported' }; // | · 개행 · 제어문자가 든 제목은 기록하지 않는다
  const owner = item.space || 'me'; // 표시는 항목의 주인 칸 todo-done.txt 에만 쓴다
  if (PERSIST) ST.loadTodoDone(); // 파일을 직접 고친 경우를 반영
  if (!ST.commitTodoDone(owner, L.addTodoDone(S.todoDone[owner], [entry], nowSec()))) return { ok: false, reason: 'save' };
  return { ok: true, id: ST.rememberMarks([entry], owner) };
});
// 되돌리기: main 이 방금 쓴 그 줄만 파일에서 뺀다(id 는 main 이 준 것만)
ipcMain.handle('todos:undo', (e, id) => {
  if (!SYS.fromMain(e) || typeof id !== 'string' || !recentMarks.has(id)) return { ok: false, reason: 'invalid' };
  const { space: owner, entries } = recentMarks.get(id); // 되돌리기도 그 줄을 쓴 주인 칸 파일에서만 뺀다
  if (PERSIST) ST.loadTodoDone();
  if (!ST.commitTodoDone(owner, L.removeTodoDone(S.todoDone[owner], entries))) return { ok: false, reason: 'save' };
  recentMarks.delete(id);
  return { ok: true };
});
// 입력줄에 한 줄을 채운다(자동 Enter 없음). 할 일 클릭과 프로젝트 "이어서 하기"가 같은 경로·같은 안전장치를 쓴다.
const termProc = (w) => { try { return w.term && typeof w.term.process === 'string' ? w.term.process : ''; } catch { return ''; } };
// 포그라운드가 셸·login 이면(claude 가 안 떠 있다) 어떤 경로로도 문장을 쓰지 않는다. 명시한 이름만 거부한다
const shellFront = (w) => L.isShellProcessName(termProc(w));
function writePrompt(w, raw) {
  if (!w.term) return { ok: false, reason: 'no-term' };
  if (shellFront(w)) return { ok: false, reason: 'shell' };
  const text = L.cleanQuestText(raw);
  if (!text || !L.isSafeQuestStart(text)) return { ok: false, reason: 'unsafe-start' };
  if (!w.bracketed) return { ok: false, reason: 'not-ready' }; // 붙여넣기 모드가 꺼진 상태(선택 메뉴 등)에서는 쓰지 않는다. 셸 프롬프트도 켜져 있어 claude 입력줄인지까지는 가리지 못한다
  TUI.write(w, '\x1b[200~' + text + '\x1b[201~', 'sub'); // 붙여넣기로 감싸 Enter 없이 입력줄에만
  w.typedN = (w.typedN || 0) + 1; w.draft = true;
  return { ok: true };
}
// 앱이 만든 글을 입력줄에 넣는 모든 길의 입구. 읽기 화면이 켜진 작업 공간(w.readOn)이면 터미널에 쓰지 않고 읽기 입력창 위의 "채울 글 띠" 대기열에 넣는다(w.draft·터미널 입력 집계를 건드리지 않는다). 아니면 writePrompt(지금 동작).
// 돌려주는 값: 띠에 넣었으면 { ok: true, held: true }. 켜짐은 렌더러가 알려 준 값이고 모르면 거짓이다. 띠의 글은 writePrompt 와 같은 검사를 한 번 더 거친다(L.readFillClean). 사용자가 띠에서 누른 뒤에도 보내기는 읽기 입력창의 보통 검사(read:send)를 탄다
// @MX:WARN 읽기 화면이 켜졌는지에 따라 터미널 쓰기와 띠 대기열이 갈리는 분기를 바꾸지 않는다
// @MX:REASON 잘못 고치면 사용자 몰래 글이 입력줄에 들어간다
function deliverPrompt(w, raw, opts) {
  if (w.readOn !== true) return writePrompt(w, raw);
  if (!w.term) return { ok: false, reason: 'no-term' }; // pty 가 없으면(끝났거나 아직 안 떴다) 띠를 만들지 않는다. 띠는 pty 가 새로 뜰 때 비우므로 뜬 뒤에만 쌓는다
  const text = L.readFillClean(raw, !!(opts && opts.lines));
  if (!text) return { ok: false, reason: 'unsafe-start' };
  w.readFills = L.readFillPush(w.readFills, { id: crypto.randomBytes(6).toString('hex'), text }, L.READ_FILL_MAX);
  WS.wsChanged(false);
  return { ok: true, held: true };
}
// 읽기 화면 켜짐 알림(렌더러 -> main): 작업 공간마다 불리언만 받는다. 모르면 거짓(터미널에 쓰는 지금 동작)
ipcMain.on('read:on', (e, id, on) => {
  const w = SYS.wsFrom(e, id);
  if (!w || typeof on !== 'boolean') return;
  const changed = w.readOn !== on;
  w.readOn = on;
  if (changed) ASK.askPoll(); // 읽기 화면을 끄면 askon 을 바로 지운다
});
// 읽기 화면 입력창에 글이나 첨부가 있는지(렌더러 -> main): 불리언만 받는다. 자동 압축이 쓰던 글을 덮지 않도록 w.readTaDraft 에 둔다(R46)
ipcMain.on('read:ta-draft', (e, id, on) => {
  const w = SYS.wsFrom(e, id);
  if (!w || typeof on !== 'boolean') return;
  w.readTaDraft = on;
});
// 질문 카드의 답 보내기 / 터미널에서 답하기. 렌더러는 번호만 보낸다(label 글자는 쓰지 않는다): main 이 자기가 읽은 요청에서 label 을 찾아 값을 만든다.
// 순서: 보낸 창·작업 공간 -> 활성 -> 네이티브 창 없음 -> 지금 살아 있는 요청과 askId 일치 -> 시간 -> (answer) 번호·직접 입력 검증과 값 만들기 -> 세션 id·요청 파일이 아직 같은지 다시 확인 -> 답 파일 쓰기(임시 + rename, 모드 600) -> askId 닫기. 같은 요청에는 두 번 쓰지 않는다
// @MX:ANCHOR [ask-answer-ipc] 카드의 답을 받아 검증하고 서명해 쓴다
// @MX:SPEC docs/specs/ask-hook.md
// @MX:WARN 앱이 답을 스스로 만들거나 터미널에 쓰는 코드를 넣지 않는다
// @MX:REASON 넣으면 사용자 대신 답하게 되어 R2·R11 이 깨진다
// @MX:ANCHOR [sask-answer-ipc] 입력 부품 카드의 답을 받아 검증하고 서명해 쓴다(live-surface R35). 렌더러는 요청 id·action·부품별 값만 보낸다
// @MX:SPEC docs/specs/live-surface.md
// @MX:WARN 앱이 답을 스스로 만들거나 모델 글(choice·next 단추)에서 답을 만드는 길을 넣지 않는다
// @MX:REASON 사용자가 「보내기」를 누른 값만 세션에 가야 한다. 서명이 그 보증이다
ipcMain.handle('read:sask-answer', (e, id, payload) => {
  const w = SYS.wsFrom(e, id);
  if (!w || !payload || typeof payload !== 'object' || Array.isArray(payload) || (payload.action !== 'answer' && payload.action !== 'skip')) return { ok: false, reason: 'invalid' };
  if (w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  if (S.picking || S.closing || S.quitAsking || S.restarting || S.openingTodo) return { ok: false, reason: 'busy-ui' };
  const req = w.sask;
  if (!req || typeof payload.askId !== 'string' || req.id !== payload.askId || ASK.saskDoneOf(w).includes(req.id) || w.readOn !== true) return { ok: false, reason: 'stale' };
  const nowMs = Date.now();
  if (!L.askTimeLeftOk(req.until, nowMs / 1000)) return { ok: false, reason: 'expired' }; // 3초 미만 남았으면 서버가 받기 전에 끝난다
  let built = null;
  if (payload.action === 'answer') { built = L.saskBuildAnswer(req, payload.values); if (!built.ok) return { ok: false, reason: built.reason }; }
  const values = built ? built.values : {};
  if (!ASK.ASK_FAKE()) {
    if (!w.term) return { ok: false, reason: 'stale' };
    const live = ASK.saskReadReq(w, nowMs / 1000); // 서버가 이미 끝냈으면(요청 파일이 사라졌다) 쓰지 않는다
    if (!live || live.id !== req.id || live.pid !== req.pid) return { ok: false, reason: 'stale' };
    const text = L.saskSignText(req, payload.action, values); const sig = text ? ASK.askSign(text) : '';
    const json = sig ? L.saskAnswerJson(req, payload.action, values, sig) : null;
    if (!json || !ASK.saskWriteAns(w, json)) return { ok: false, reason: 'save' };
  }
  const done = ASK.saskDoneOf(w); done.push(req.id); while (done.length > ASK.SASK_DONE_MAX) done.shift();
  w.sask = null;
  WS.wsChanged(false);
  return { ok: true };
});
ipcMain.handle('read:ask-answer', (e, id, payload) => {
  const w = SYS.wsFrom(e, id);
  if (!w || !payload || typeof payload !== 'object' || Array.isArray(payload) || (payload.action !== 'answer' && payload.action !== 'terminal' && payload.action !== 'chat')) return { ok: false, reason: 'invalid' };
  if (w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  return askAnswerFor(w, payload);
});
// 하위 세션의 질문 카드를 마루(총괄) 화면에서 답한다(child-sessions R21a). 렌더러는 (마루 id, 하위 세션 id, 답) 만 보낸다.
// 활성 작업 공간은 마루여야 하고, 하위 세션은 그 마루의 하위 세션이어야 한다. 「답 보내기」와 「답하지 않고 새 지시 먼저」(chat: 질문을 거절해 기다리던 이어 지시가 들어가게 한다)만 받는다. 터미널에서 답하기는 하위 세션을 열어서 한다.
// 그 뒤의 검증·서명·쓰기는 read:ask-answer 와 같은 함수(askAnswerFor)가 한다
ipcMain.handle('kidask:form-answer', (e, parentId, kidId, payload) => {
  const par = SYS.wsFrom(e, parentId);
  if (!par || typeof kidId !== 'string' || !payload || typeof payload !== 'object' || Array.isArray(payload) || (payload.action !== 'answer' && payload.action !== 'chat')) return { ok: false, reason: 'invalid' };
  if (par.id !== S.activeId) return { ok: false, reason: 'inactive' };
  const w = wsOf(kidId);
  if (!w || w.parentId !== par.id || w.done === true || w.fx) return { ok: false, reason: 'stale' };
  const r = askAnswerFor(w, payload); return r.ok ? { ...r, log: require('./children').kidLogOf(par.id) } : r;
});
function askAnswerFor(w, payload, how) { // how: 하위 세션 질문의 기록 줄에 적을 까닭(child R21c). 없으면 동작으로 정한다
  if (S.picking || S.closing || S.quitAsking || S.restarting || S.openingTodo) return { ok: false, reason: 'busy-ui' };
  const ask = w.ask;
  if (!ask || typeof payload.askId !== 'string' || ask.id !== payload.askId || ASK.askDoneOf(w).includes(ask.id) || w.readOn !== true) return { ok: false, reason: 'stale' };
  const nowMs = Date.now();
  if (!L.askTimeLeftOk(ask.until, nowMs / 1000)) return { ok: false, reason: 'expired' }; // 3초 미만 남았으면 훅이 받기 전에 끝난다
  let built = null;
  if (payload.action === 'answer') { built = L.askBuildAnswer(ask, payload.picks, nowMs / 1000); if (!built.ok) return { ok: false, reason: built.reason }; }
  if (!ASK.ASK_FAKE()) {
    if (!w.term || ST.talkSid(w) !== ask.sid) return { ok: false, reason: 'stale' };
    const live = ASK.askReadReq(w, ask.sid, nowMs / 1000); // 훅이 이미 끝났으면(요청 파일이 사라졌다) 쓰지 않는다
    if (!live || live.id !== ask.id || live.pid !== ask.pid) return { ok: false, reason: 'stale' };
    const signText = L.askSignText(ask, payload.action, built ? built.answers : {}); const sig = signText ? ASK.askSign(signText) : '';
    const json = sig ? L.askAnswerJson(ask, payload.action, built ? built.answers : {}, sig) : null;
    if (!json || !ASK.askWriteAns(ask.sid, json)) return { ok: false, reason: 'save' };
  }
  const done = ASK.askDoneOf(w); done.push(ask.id); while (done.length > ASK.ASK_DONE_MAX) done.shift();
  w.ask = null;
  const byRead = payload.action === 'answer'; if (byRead) w.saidAt = nowMs; // 카드로 한 답도 사용자의 말이다(child R21b)
  w.askedRec = { id: ask.id, by: byRead ? 'read' : payload.action === 'chat' ? 'chat' : 'terminal', at: nowMs, sid: ask.sid, state: (byRead || payload.action === 'chat') && !ASK.ASK_FAKE() ? 'wait' : 'ok', answers: built ? built.summary : [] }; // wait: 훅이 요청 파일을 지울 때까지 3초 기다린다(askAckPoll)
  if (payload.action === 'answer' || payload.action === 'chat') require('./children').kidLogForm(w, ask, how || (byRead ? 'answered' : 'skipped'), built ? built.summary : []);
  WS.wsChanged(false);
  return { ok: true };
}
// 띠에서 "채우기"/"버리기": 렌더러는 띠의 id 만 보낸다. main 이 대기열에서 빼면서(없으면 stale) 자기가 가진 글을 돌려준다. 활성 작업 공간만
ipcMain.handle('read:fill-take', (e, id, fid) => {
  const w = SYS.wsFrom(e, id);
  if (!w || typeof fid !== 'string' || fid.length > 32) return { ok: false, reason: 'invalid' };
  if (w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  const r = L.readFillTake(w.readFills, fid);
  if (!r) return { ok: false, reason: 'stale' };
  w.readFills = r.list; WS.wsChanged(false);
  return { ok: true, text: r.item.text };
});
ipcMain.handle('read:fill-drop', (e, id, fid) => {
  const w = SYS.wsFrom(e, id);
  if (!w || typeof fid !== 'string' || fid.length > 32) return { ok: false, reason: 'invalid' };
  if (w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  const r = L.readFillTake(w.readFills, fid);
  if (!r) return { ok: false, reason: 'stale' };
  w.readFills = r.list; WS.wsChanged(false);
  return { ok: true };
});
// 파일 끌어다 놓기: 렌더러(preload 의 webUtils)가 준 경로 문자열만 받는다. 활성 작업 공간에만, 파일 내용은 읽지 않는다.
// 모달·상세 화면은 렌더러가 먼저 막고, main 은 자기 네이티브 창이 열려 있을 때 거부한다.
ipcMain.handle('files:drop', (e, id, paths) => {
  const w = SYS.wsFrom(e, id);
  if (!w || !Array.isArray(paths) || paths.length < 1) return { ok: false, reason: 'invalid' };
  if (paths.length > L.DROP_MAX) return { ok: false, reason: 'too-many' };
  if (w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  if (S.picking || S.closing || S.quitAsking || S.restarting) return { ok: false, reason: 'busy-ui' };
  if (!paths.every(L.validDropPath)) return { ok: false, reason: 'invalid' };
  for (const p of paths) { // lstat: 링크는 따라가지 않고 그대로 허용. 일반 파일·폴더·링크만
    try { const st = fs.lstatSync(p); if (!(st.isFile() || st.isDirectory() || st.isSymbolicLink())) return { ok: false, reason: 'missing' }; } catch { return { ok: false, reason: 'missing' }; }
  }
  if (!w.term) return { ok: false, reason: 'no-term' };
  if (!w.bracketed) return { ok: false, reason: 'not-ready' }; // 붙여넣기 모드가 아니면 쓰지 않는다(writePrompt 와 같다)
  if (shellFront(w)) return { ok: false, reason: 'shell' };
  const text = L.buildDropPaste(paths);
  if (!text) return { ok: false, reason: 'invalid' };
  TUI.write(w, text, 'drop'); w.draft = true; // Enter 는 보내지 않는다
  return { ok: true };
});

// 다른 파일이 쓰는 상수
Object.assign(module.exports, {
  askAnswerFor, srcCache, projectsDirs, decisionFs, delay, READY_POLL_MS, agentBusy, termProc, shellFront
});
