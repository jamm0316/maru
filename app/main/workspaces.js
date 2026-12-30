'use strict';
// @MX:NOTE 메인 프로세스 조각: pty, 작업 공간 관리, 세션 이어 가기, 종료, 트레이, 프로필·언어. main.js 가 읽어 들인다(app/main/)
// @MX:SPEC docs/specs/app-shell.md
const { app, BrowserWindow, Menu, Tray, nativeImage, systemPreferences, dialog, ipcMain, nativeTheme, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const pty = require('node-pty');
const L = require('../lib');
const I18N = require('../i18n');
Object.assign(module.exports, {
  markIn, claudeUpNow, sendToRenderer, writeFxState, spawnPty, killPty, dirOk, saveWsLater, wsChanged, renameWs, addWorkspace, initWorkspaces, claudeFound, derivedState,
  trackUnread, activate, phoneUnask, showWindow, newWorkspaceFlow, pickNewFolder, newFolderDefault, createNewWorkspace, closeWorkspace, ensureLead, confirmQuit, cleanup, createTray, refreshTray, checkSmoke, syncMenu, buildMenu,
  createWindow, dropPromptFile
});
const ST = require('./state');
const { APP_DIR, S, found, ROOT, MANAGED, SMOKE, TEST_UI, FAKE_HIER, FAKE_RC, TEST_FX, PERSIST, wss, wsOf, reportSum, wsOrder, STATE_DIR, PROMPT_DIR, stateFile, sessCache, saskViewOf, askViewOf, askLeftOf, askedViewOf, SUBS_TTL_MS, fakeSquads, FAKE_SQ_UI, DEV_W, DEV_H } = ST;
const ASK = require('./ask');
const DIAG = require('./diag');
const SPACES = require('./spaces');
const SYS = require('./system');
const OPEN = require('./open-past');
const READ = require('./read-send');
const KIDS = require('./children');
const PLAT = require('./platform');

// ---- pty (작업 공간마다 하나) ----
const FX_DEFS = [{ name: 'blog', state: 'busy', start: true }, { name: 'maru-app', state: 'waiting', start: true }, { name: 'notes', state: 'idle', start: false }]; // 시험 전용 가짜 작업 공간
const SMOKE_LINE = 'maru-ok 한글 명조 정렬 테스트 가나다라마바사';
// Claude 화면이 떴다고 판정한 순간의 포그라운드 이름을 기억한다(읽기 화면 입력창이 보낼 때 같은 이름인지 본다). 셸 이름·빈 이름은 기억하지 않는다(그러면 허용 목록만 쓴다)
function rememberClaudeProc(w) {
  if (w.claudeProc) return;
  const p = OPEN.termProc(w);
  if (p && L.isClaudeFront(p, p)) w.claudeProc = p; // 셸과 실행 줄의 env 는 기억하지 않는다(env 를 기억하면 그 세션은 끝까지 보내기·고르기가 막힌다)
}
// 이 작업 공간의 pty 에 쓴 시각을 적는다(읽기 입력창의 "답변 뒤 터미널 입력 없음" 판정). pty 에 쓰는 모든 자리가 쓰기 직전에 부른다. 터미널의 자동 응답은 부르지 않는다(pty:write 처리기가 가린다)
// src: 이 입력의 출처 이름(user·rc·rate·choice·stop·meet·drop·sub·read·boot). 화면 안내 문구를 고르는 데만 쓰고 보내기 판정에는 쓰지 않는다
function markIn(w, src) { w.ptyInAt = Date.now(); w.ptyInN = (Number.isSafeInteger(w.ptyInN) ? w.ptyInN : 0) + 1; w.ptyInSrc = typeof src === 'string' ? src : ''; if (src === 'read' || src === 'user') w.saidAt = w.ptyInAt; } // ptyInN: 시각과 함께 오르는 입력 횟수. 첫 메시지 길은 밀리초 시각의 같음이 아니라 이 횟수로 "입력이 없었다"를 본다
const PROC_WATCH_MS = 30000; // 앱이 claude 를 띄운 뒤 이 안에서만 이름을 다시 시도한다(래퍼 스크립트가 exec 하기 전에 붙여넣기 모드 켬이 온 경우)
function trackBracketed(w, d) { // 순서·청크 경계 처리는 lib.js 의 bpStep(순수 함수, 시험 대상)
  const wasUp = w.claudeUp === true;
  const n =L.bpStep({ tail: w.seqTail, bracketed: w.bracketed, awaitClaude: w.awaitClaude, sawOff: w.sawOff, claudeUp: w.claudeUp }, d);
  w.seqTail = n.tail; w.bracketed = n.bracketed; w.sawOff = n.sawOff; w.claudeUp = n.claudeUp;
  if (!w.claudeUp && w.awaitClaude && n.sawOn) w.claudeUp = L.claudeUpAfter({ claudeUp: false, awaitClaude: true, sawOn: true, procName: OPEN.termProc(w) }); // 셸이 2004l 을 안 내도 포그라운드가 셸이 아니면 뜬 것(termProc 는 이때만 부른다)
  if (!wasUp && w.claudeUp) { w.claudeUpAt = Date.now(); rememberClaudeProc(w); } // 방금 떴다고 판정했다: 이때만 이름을 읽는다. claudeUpAt: 첫 메시지 길(readCanSendFirst)이 뜬 지 2초를 센다
  // 앱이 claude 를 띄운 모든 작업 공간(awaitClaude 가 아니어도): 붙여넣기 모드 켬을 본 뒤 포그라운드가 셸이 아니면 그 이름을 기억한다. 이름을 기억해야 node 로 도는 설치도 읽기 입력창을 쓸 수 있다.
  // 켬을 본 뒤 이름이 아직 셸(래퍼)이면 PROC_WATCH_MS 안에서 다음 출력에 다시 본다. 한 번 기억하면(또는 시간이 지나면) termProc 를 부르지 않는다
  markClaudeSeen(w, n.sawOn === true);
}
// "Claude 가 이 pty 에서 실제로 떴다" 표지(sawUp): claudeProc(이름 기억)와 따로 둔다. 판단은 lib.js 의 claudeSeenStep(순수 함수).
// claudeUp 이 참이 되는 모든 자리(trackBracketed·claudeUpNow)가 부른다. 셸의 붙여넣기 모드 켬만으로는 참이 되지 않는다(이름을 기억하거나 claudeUp 이 참일 때만)
function markClaudeSeen(w, sawOn) {
  if (w.watchProc !== true) return;
  const inWindow = Date.now() - (w.startedAt || 0) < PROC_WATCH_MS;
  const base = { watchProc: true, sawUp: w.sawUp === true, claudeUp: w.claudeUp === true, sawOn, sawOnSeen: w.sawOnSeen === true, inWindow };
  let s = L.claudeSeenStep({ ...base, claudeProc: w.claudeProc || '' });
  w.sawOnSeen = s.sawOnSeen;
  if (s.tryName) { rememberClaudeProc(w); s = L.claudeSeenStep({ ...base, claudeProc: w.claudeProc || '' }); } // 켬을 본 뒤 이름이 아직 셸(래퍼)이면 PROC_WATCH_MS 안에서 다음 출력에 다시 본다
  w.sawUp = s.sawUp;
}
// 판단하는 자리(fillStep·firstMeetingGate)에서 쓰는 claudeUp: 저장된 값이 거짓이어도 입력 모드가 켜져 있고 포그라운드가 셸이 아니면 뜬 것으로 본다(참이 되면 저장한다)
function claudeUpNow(w) {
  if (w.claudeUp === true) return true;
  if (!w.awaitClaude || w.bracketed !== true) return false;
  if (L.claudeUpAfter({ claudeUp: false, awaitClaude: true, sawOn: true, procName: OPEN.termProc(w) })) { w.claudeUp = true; w.claudeUpAt = Date.now(); rememberClaudeProc(w); markClaudeSeen(w, false); return true; }
  return false;
}
function sendToRenderer(ch, ...args) { if (S.win && !S.win.isDestroyed()) S.win.webContents.send(ch, ...args); }
function writeFxState(w) {
  if (!TEST_FX || !ROOT || !w.sessionId || !w.fx) return;
  try { fs.mkdirSync(STATE_DIR(), { recursive: true }); fs.writeFileSync(stateFile(w), JSON.stringify({ state: w.fx.state, at: new Date().toISOString() }) + '\n'); } catch { /* 시험용 */ }
}

// 원격 제어 표시용 상태(작업 공간마다, 메모리에만): rcTail 터미널 마커 검색 꼬리, rcSeenAt 마커를 본 시각, rcAsked/rcAskedAt 사용자가 토글을 요청한 방향·시각, draft 입력줄에 보내지 않은 글이 있을 것 같은가
function rcReset(w) { w.rcTail = ''; w.rcSeenAt = 0; w.rcAsked = null; w.rcAskedAt = 0; w.draft = false; }
// 하위 세션(개인·회사 칸, 완료에서 다시 열기·이어 지시·앱 재시작 뒤 모두 이 길): 정해 둔 대화가 없거나 그 기록이 없으면 남겨 둔 원래 대화(prevSid)를 그 칸의 기록 폴더에서 다시 찾아 잇는다(child R19).
// 끝내 못 찾으면 말없이 빈 대화로 열지 않고 'failed' 안내를 붙인다. 사용자가 고른 새로 시작(pty:restart)은 prevSid 를 비우고 ptyGen 이 있어 여기 걸리지 않는다
const bootAt = Date.now();
function relinkChild(w) {
  if (w.origin !== 'child' || w.fx || w.pendingFork === true || w.pendingPick === true || w.fellBack === true || !resumeActive()) return;
  const others = OPEN.pastOpenWs().filter((x) => x.id !== w.id); // 아직 띄우지 않은 탭이 이어 열기로 한 대화도 센다
  const decide = (sid) => resetGuard([L.decideTodoOpen({ sid, cwd: w.cwd }, { projectsDir: projectsDirFor(w), nowMs: Date.now(), uid: process.getuid(), force: true, workspaces: others, fs: OPEN.decisionFs })], [w])[0];
  const p = L.childResumePick({ pending: w.pendingResume, prev: w.prevClearSid ? null : w.prevSid, decide, since: Math.max(bootAt, w.startedAt || 0, w.exitedAt || 0, w.doneAt || 0) });
  if (p.from === 'prev') { w.pendingResume = p.sid; w.prevSid = null; w.startNote = 'resumed'; }
  else if (!p.sid && !w.startNote && !(w.ptyGen > 0) && (w.finalReport || L.validSessionUuid(w.prevSid))) w.startNote = 'failed';
}
// 띄울 때 쓸 이어 열기 대상·고르기·새 세션 id(w 를 바꾸지 않는다). 새 세션의 uuid 는 앱이 정한다(--session-id): 그 uuid 가 이 작업 공간의 claudeSid
function launchPick(w) {
  const resume = L.validSessionUuid(w.pendingResume) ? w.pendingResume : null; // 할 일 클릭이 정한 이어 열기 대상(검증된 uuid 만). 한 번만 쓴다(다시 시작은 새 세션)
  const forkLaunch = !!resume && w.pendingFork === true; // 갈래(child R38): resume 은 줄기의 대화
  const pick = !resume && w.pendingPick === true;
  const fresh = !resume && !pick && !w.fx && !SMOKE && resumeActive() ? crypto.randomUUID().toLowerCase() : null;
  return { resume, forkLaunch, pick, fresh };
}
// @MX:ANCHOR [shell-spawn-pty] pty 를 띄우고 claude 실행 줄을 쓴다(이어 열기가 실패하면 한 번 새 세션으로 돌아간다)
// @MX:SPEC docs/specs/app-shell.md
function spawnPty(w, cols, rows) {
  if (w.term) return true;
  if (w.unavailable) { if (dirOk(w.cwd)) { w.unavailable = false; wsChanged(false); } else { dropPromptFile(w); return false; } } // 디스크가 다시 연결됐으면 시작 가능
  if (!dirOk(w.cwd)) { dropPromptFile(w); w.unavailable = true; wsChanged(false); return false; }
  const shellBin = process.env.SHELL || '/bin/zsh';
  const sp = SPACES.envForSpace(w.space); // 칸: 회사 칸인데 회사를 못 찾거나 active 가 아니면 세션을 띄우지 않는다(개인 계정으로 대신 띄우지 않는다)
  if (sp.ok && w.space && w.space !== 'me') SPACES.syncCompanySettings(SPACES.readSpaces()); // 회사 pty 를 띄우기 직전에 그 회사 settings 가 지금 목록 기준인지 맞춘다
  if (sp.ok && w.space && w.space !== 'me') SPACES.ensureCompanyFirstRun(w.space, w.cwd); // 첫 실행 화면·폴더 신뢰 질문이 회사 세션을 막지 않게
  if (!sp.ok) {
    dropPromptFile(w); w.exited = true; w.watchProc = false; w.sawUp = false; w.sawOnSeen = false; w.exitCode = null; w.exitedAt = Date.now();
    sendToRenderer('pty:data', w.id, '\r\n[maru] ' + (sp.reason === 'platform' ? tr('platform.noCompany') : tr('space.error') + ' (' + sp.reason + ')') + '\r\n');
    wsChanged(false);
    return false;
  }
  // 하위 세션(또는 프로젝트 이름표가 남은 옛 하위 세션): 고정 id·부모의 고정 id·프로젝트·프로젝트 폴더·프롬프트 파일을 환경변수로 건넨다(셸에 타이핑하지 않는다). 프롬프트 파일은 처음 한 번만.
  // MARU_REQ_KEY(요청 인증 키)는 마루가 될 수 있는 작업 공간(최상위·저장소 루트·하위 세션이었던 적 없음)에만, 시작할 때마다 새로 정한다. 부모의 앱 세션 id 는 어떤 하위 세션에도 넘기지 않는다
  const ho = L.promptHandoff({ file: typeof w.childPromptFile === 'string' ? w.childPromptFile : null, wrapperOk: !!ST.claudeWrapper() });
  const reqKey = !w.fx && L.maruEligible(w) ? crypto.randomBytes(32).toString('hex') : null;
  const env = L.ptyEnv({ host: process.env, ws: w.fx ? null : w.id, parentWs: w.parentId, project: w.project, promptFile: ho.env, reqKey, squad: w.origin === 'child' ? w.squad : null, askPub: ASK.askPubHexNow(), spaceVars: sp.env, forkRoot: w.fork === true ? (w.cwdReal || w.cwd) : null }); // Claude Code 호스트 환경을 물려주지 않는다(로그인 셸이 프로필의 사용자 설정은 다시 읽는다)
  if (ho.deleteFile) dropPromptFile(w); // 승인 뒤 래퍼를 못 쓰게 됐다: 전달 파일은 지우고 같은 내용을 입력줄에(Enter 는 사용자가)
  const sid = L.newSessionId(() => crypto.randomUUID()); // 셸 env 에는 넣지 않고 claude 실행 명령에만 붙인다
  relinkChild(w); // 하위 세션의 원래 대화를 다시 찾는다(child R19): launchPick 보다 먼저
  const pre = launchPick(w); // 이어 열기·고르기·새 세션 id 를 띄우기 전에 정한다(윈도우는 셸 없이 claude 를 바로 띄워서 인자가 먼저 있어야 한다, platform R2)
  let self;
  try {
    if (PLAT.isWin()) { // 윈도우: 로그인 셸이 없다. claude 를 바로 띄우고, 시험·스모크만 cmd.exe 를 띄운다
      const bin = w.fx || SMOKE ? null : PLAT.findWinClaude();
      const spec = w.fx || SMOKE ? { file: PLAT.winComspec(), args: [], env: {} } : L.winLaunchSpec({ claudeBin: bin, comspec: PLAT.winComspec(), sid, resumeId: pre.resume, freshId: pre.fresh, pick: pre.pick, fork: pre.forkLaunch, spaceVars: sp.env });
      if (!spec || !spec.file) {
        dropPromptFile(w); w.exited = true; w.watchProc = false; w.sawUp = false; w.sawOnSeen = false; w.exitCode = null; w.exitedAt = Date.now();
        sendToRenderer('pty:data', w.id, '\r\n[maru] ' + tr(pre.forkLaunch ? 'platform.noFork' : 'platform.noClaude') + '\r\n');
        wsChanged(false);
        return false;
      }
      const wenv = { ...env, ...spec.env };
      const pk = Object.keys(wenv).find((k) => k.toUpperCase() === 'PATH') || 'PATH'; // 윈도우 환경 이름은 대소문자를 가리지 않는다(Path): 있던 이름에 쓴다
      wenv[pk] = L.winChildPath({ current: wenv[pk], claudeBin: bin }); // PATH 밖에서 찾은 claude 폴더를 맨 뒤에 붙인다
      self = pty.spawn(spec.file, spec.args, { name: 'xterm-256color', cols, rows, cwd: w.cwd, env: wenv });
    } else self = pty.spawn(shellBin, ['-l'], { name: 'xterm-256color', cols, rows, cwd: w.cwd, env });
  } catch { dropPromptFile(w); w.exited = true; w.watchProc = false; w.sawUp = false; w.sawOnSeen = false; w.exitCode = null; w.exitedAt = Date.now(); wsChanged(false); return false; } // 앞 pty 의 표지를 남기지 않는다(남기면 띄우지도 못한 pty 가 끝남으로 보인다)
  w.startHandoff = !!ho.env; w.startSeen = false; w.startStuck = false; w.startWait = false; w.startNoted = false; w.startAsk = false; w.startBox = false; w.startPickAt = 0; w.trustTries = 0; // 프롬프트 파일을 넘겨 띄웠나(R34 시작 멈춤 판정). 새로 띄우면 멈춤 표시를 푼다
  w.spawnPromptFile = ho.env; w.childPromptFile = null; w.reqKey = reqKey; // 래퍼가 읽고 지운다. 아직 남아 있으면 끝날 때 앱이 지운다
  if (reqKey) try { require('./schedules').resignReports(w); } catch { /* 예약 보고 다시 서명 실패: 그 보고만 빠진다(결과는 예약 화면에 남는다) */ } // schedules R20
  { const b = L.briefAtSpawn(ho, w.childBrief); w.childBrief = null; if (b) { KIDS.setChildNote(wsOf(w.parentId), { kind: 'paste', title: w.title }); KIDS.prefillChild(w, b); } }
  ST.removeStateFile(w);
  w.readFills = []; // 읽기 화면 "채울 글 띠": pty 가 새로 뜨면 비운다
  w.sessionId = sid; w.term = self; w.exited = false; w.bracketed = false; w.seqTail = ''; w.lastOutputAt = 0; w.escAt = 0; w.staleRecAt = 0; w.subsCutoff = 0; w.stopOkAt = 0; w.stopInN = 0; w.stopTerm = null; w.stopReqAt = 0;
  const resume = pre.resume; // 할 일 클릭이 정한 이어 열기 대상(검증된 uuid 만). 한 번만 쓴다(다시 시작은 새 세션)
  const forkLaunch = pre.forkLaunch; w.pendingFork = false; // 갈래(child R38): resume 은 줄기의 대화. 새 대화 id 는 Claude 가 정하고 훅이 알려 준다(syncHookSids)
  w.resumeSid = forkLaunch ? null : resume; w.pendingResume = null; w.startedAt = Date.now(); w.cols = cols; w.rows = rows; w.launchResumed = !!resume;
  const pick = pre.pick; w.pendingPick = false;
  const fresh = pre.fresh; // 새 세션의 uuid 는 앱이 정한다(--session-id): 그 uuid 가 이 작업 공간의 claudeSid
  if (forkLaunch) { w.claudeSid = null; w.claudeSidAt = null; } // 줄기의 대화 id 를 갈래의 것으로 적지 않는다(적으면 다음 이어 열기가 줄기 대화에 쓴다)
  else if (resume) { w.claudeSid = resume; w.claudeSidAt = Date.now(); saveWsLater(); } else if (fresh) { w.claudeSid = fresh; w.claudeSidAt = Date.now(); saveWsLater(); } else if (!w.fx) { w.claudeSid = null; w.claudeSidAt = null; }
  if (w.startNote) { w.noteKind = w.startNote; w.noteShownAt = null; w.startNote = null; } // 이어 열었거나 새로 시작한 이유(탭 안내용): 처음 보일 때까지 남고, 보인 뒤 몇 초만 // 앱을 다시 켜며 이어 열었거나 새로 시작한 이유(탭 안내용, 몇 초만)
  w.awaitClaude = !!w.expectClaude || !!resume; w.expectClaude = false; w.sawOff = false; w.claudeUp = false; w.claudeProc = ''; w.typedN = 0; rcReset(w);
  w.launchInAt = 0; w.launchInN = 0; w.firstPasteInAt = 0; w.firstPasteInN = 0; w.claudeUpAt = 0; w.sessSeenAt = null; w.sessSeenSid = null; w.sessSeenSrc = null; w.sessInN = null; sessCache.delete(w.id); // 첫 메시지 길: claude 실행 줄을 쓴 직후의 ptyInAt·ptyInN, 첫 붙여넣기 직후의 같은 값, claudeUp 이 참이 된 시각(새 pty 마다 지운다)
  w.endSid = null; w.ptyStartAt = Date.now(); w.ptyInAt = 0; w.ptyInN = 0; w.ptyInSrc = ''; w.watchProc = false; w.sawUp = false; w.sawOnSeen = false; // 읽기 입력창의 판정용: pty 를 띄운 시각, 그 pty 에 마지막으로 쓴 시각(markIn), 앱이 claude 실행 줄을 썼는가(이름 기억 대상), Claude 가 실제로 떴는가(sawUp: claudeSeenStep), 붙여넣기 모드 켬을 봤는가(sawOnSeen)
  w.ptyGen = (Number.isSafeInteger(w.ptyGen) ? w.ptyGen : 0) + 1; w.exitCode = null; w.exitedAt = 0; w.endedResumeCache = null; w.restartTicket = null; w.restartResume = null; // ptyGen: 끝난 pty 를 가리키는 세대 값(다시 시작 요청 표지가 쓴다)
  self.onData((d) => {
    if (w.term !== self) return;
    w.lastOutputAt = Date.now();
    trackBracketed(w, d);
    const rs = L.rcScan(w.rcTail, d); w.rcTail = rs.tail;
    if (rs.active) { // 터미널에 "/remote-control is active" 가 보였다. 글자일 뿐이라 켜 달라고 한 직후(5분)이고 그 뒤 훅 기록이 아직 없을 때만 증거로 받는다
      const hr = ST.readAgentState(w); const nw = Date.now();
      if (L.rcMarkerOk({ asked: w.rcAsked, askedAt: w.rcAskedAt, hookAt: hr ? hr.atMs : NaN, now: nw })) { w.rcSeenAt = nw; wsChanged(false); }
    }
    if (SMOKE) S.smokeOut += d;
    sendToRenderer('pty:data', w.id, d);
    if (SMOKE) checkSmoke();
  });
  self.onExit(({ exitCode }) => {
    if (w.term !== self) return;
    const fb = L.resumeFailureDecision({ resumed: w.launchResumed === true, exitCode, ageMs: Date.now() - (w.startedAt || 0), ready: w.claudeUp === true, fellBack: w.fellBack === true });
    if (fb === 'fallback' && w.fromTodo) w.resumeFailed = true; // 할 일 클릭으로 연 탭: 흐름이 알아서 "원래 세션을 열 수 없음" 경로로 간다
    else if (fb === 'fallback') { // 이어 열기 실패(No conversation found 등): 한 번만 새 세션으로 다시 띄운다(되풀이 금지)
      w.term = null; w.bracketed = false; w.resumeSid = null; w.claudeUp = false; w.claudeProc = ''; rcReset(w); ST.removeStateFile(w);
      if (!L.validSessionUuid(w.prevSid) && L.validSessionUuid(w.claudeSid)) { w.prevSid = w.claudeSid; w.prevClearSid = null; } // 이번에 못 연 것이지 대화가 없어졌다는 뜻이 아니다: id 를 남겨 「원래 세션 열기」와 다음 재시작이 다시 찾게 한다
      w.fellBack = true; w.claudeSid = null; w.claudeSidAt = null; w.startNote = 'failed';
      sendToRenderer('pty:data', w.id, '\x1b[2J\x1b[3J\x1b[H');
      spawnPty(w, w.cols || 80, w.rows || 24);
      return;
    }
    dropPromptFile(w); w.reqKey = null;
    if (w.watchProc && w.claudeUp === true) w.sawUp = true; // claudeUp 이 참인 채 끝났다
    w.endSid = w.watchProc && w.sawUp ? OPEN.wsSessionUuid(w) : null; // 끝난 세션 id(읽기 화면의 "이어서 열기"용): 상태 파일을 지우기 전에, w.term 이 아직 있을 때 구한다. 같은 표지(sawUp)를 쓴다
    w.exitCode = Number.isFinite(exitCode) ? exitCode : null; w.exitedAt = Date.now(); w.endedResumeCache = null; // 종료 코드 127 은 끝남으로 보지 않는다. exitedAt: 이어 열기의 "최근에 쓴 세션" 판정
    w.readFills = []; // pty 가 끝났다: 띠를 비운다
    w.term = null; w.bracketed = false; w.exited = true; w.resumeSid = null; w.claudeUp = false; w.claudeProc = ''; rcReset(w); ST.removeStateFile(w); // 실행에 실패한 이어 열기 표시를 남기지 않는다
    sendToRenderer('pty:exit', w.id, exitCode);
    wsChanged(false);
  });
  // 스모크·시험에서는 claude 대신 echo. 평소에는 claude 가 있을 때만 교체(없으면 셸 유지)
  if (w.fx) { markIn(w, 'boot'); self.write('echo ' + SMOKE_LINE + '; echo fixture-' + w.fx.name + '\r'); writeFxState(w); }
  else if (SMOKE) { markIn(w, 'boot'); self.write('echo ' + SMOKE_LINE + '\r'); }
  else if (PLAT.isWin()) { // 윈도우: claude 는 이미 떴다(platform R2). 맥에서 실행 줄을 쓸 때 세우는 표지를 여기서 세운다
    w.claudeUp = false; w.claudeUpAt = 0; w.claudeProc = ''; w.sawOff = false; w.typedN = 0; w.startedAt = Date.now();
    w.watchProc = true; w.sawUp = false; markIn(w, 'boot'); w.sawOnSeen = false; w.launchInAt = w.ptyInAt; w.launchInN = w.ptyInN;
  } else if (ROOT) { // 래퍼가 있으면 스쿼드를 실은 claude, 없으면 그냥 claude. 이어 열기면 --resume <uuid>
    // claude 위치는 점검과 같은 resolveClaude() 로 정한다(사용자 셸 PATH 에 없는 ~/.local/bin 등). 끝나면 쓴다: 그 사이 pty 가 끝났거나 바뀌었으면(w.term !== self) 쓰지 않는다. 찾지 못하면 예전처럼 PATH 의 claude
    const wrapper = ST.claudeWrapper();
    SYS.withTimeout(SYS.resolveClaude(), 4000, null).then((found) => {
      if (w.term !== self) return;
      const bin = found || SYS.scanClaude([]); // 시간 안에 못 정했으면 고정 위치만 동기로 훑는다. 그래도 없으면 예전 형태
      const cmd = w.fork === true && !wrapper ? null : L.claudeLaunchCommand(sid, wrapper, resume, fresh, bin, pick, sp.env, forkLaunch); if (!cmd) return; // 갈래(R38)는 쓰기 막기 훅을 붙이는 래퍼 없이 띄우지 않는다(재시작 복원·이어 열기 포함) // 칸 변수는 명령 바로 앞에도 붙인다(로그인 셸 프로필의 export 가 덮지 못하게)
      // 기다리는 동안 맨 셸에서 Enter 가 눌렸다면 셸의 붙여넣기 모드 끔→켬이 claudeUp 으로 잘못 셀 수 있다: 줄을 쓰기 직전에 되돌린다(awaitClaude·launchResumed 는 그대로)
      w.claudeUp = false; w.claudeUpAt = 0; w.claudeProc = ''; w.sawOff = false; w.typedN = 0; w.startedAt = Date.now(); // startedAt: 이어 열기 빠른 실패 판정(resumeFailureDecision)을 claude 를 실제로 띄운 때부터 센다
      w.watchProc = true; w.sawUp = false; markIn(w, 'boot'); w.sawOnSeen = false; w.launchInAt = w.ptyInAt; w.launchInN = w.ptyInN; // launchInAt·launchInN: 이 뒤 pty 입력이 없었는지 첫 메시지 길이 본다. 앱이 이 pty 에서 claude 를 띄운다: Claude 화면이 뜬 때 포그라운드 이름을 기억한다(trackBracketed)
      try { self.write(cmd); } catch { /* 이미 끝난 pty */ }
    }).catch(() => {});
  }
  wsChanged(false);
  return true;
}

// pty 의 프로세스 그룹에 SIGHUP(터미널을 닫을 때와 같다). 2초 안에 안 끝나면 SIGKILL.
const dying = new Set();
function killPty(w) {
  const old = w.term; w.term = null; w.bracketed = false; w.reqKey = null; rcReset(w); ST.removeStateFile(w);
  if (!old) return;
  let dead = false; const pid = old.pid;
  dying.add(pid); // 닫는 중인 그룹: 이 사이에 앱이 끝나면 killAllSync 가 마저 정리한다
  try { old.onExit(() => { dead = true; dying.delete(pid); }); } catch { /* 무시 */ }
  try { process.kill(-pid, 'SIGHUP'); } catch { try { old.kill(); } catch { /* 이미 종료 */ } }
  setTimeout(() => { if (!dead) { try { process.kill(-pid, 'SIGKILL'); } catch { /* 이미 종료 */ } } dying.delete(pid); }, 2000);
}

// 종료 경로: 모든 프로세스 그룹에 SIGHUP → 짧게(300ms) 기다림 → SIGKILL. 타이머에 기대지 않고 동기로 끝낸다.
function killAllSync() {
  const pids = [...dying]; dying.clear();
  for (const w of wsOrder()) { if (w.term) { pids.push(w.term.pid); w.term = null; w.bracketed = false; rcReset(w); } ST.removeStateFile(w); }
  if (!pids.length) return;
  for (const pid of pids) { try { process.kill(-pid, 'SIGHUP'); } catch { /* 이미 종료 */ } }
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300); } catch { /* 무시 */ }
  for (const pid of pids) { try { process.kill(-pid, 'SIGKILL'); } catch { /* 이미 종료 */ } }
}

// ---- 작업 공간 관리 ----
function dirOk(p) { try { return L.workspaceDirOk(fs.statSync(fs.realpathSync(p)), process.getuid()); } catch { return false; } }
const wsFile = () => path.join(ROOT, 'data', 'workspaces.json');
let saveTimer = null;
// ---- 다시 켤 때 세션 이어 가기(설정 "다시 열 때 세션 이어 가기", 기본 켜짐) ----
// 새로 여는 모든 작업 공간은 앱이 정한 uuid 로 `claude --session-id <uuid>` 를 실행하고 그 uuid 가 곧 claudeSid 다(파일 시스템으로 짐작하지 않는다).
// 시험·스모크·가짜 작업 공간 모드에서는 아무것도 이어 열지 않고 새 필드를 쓰지도 않는다(PERSIST 가 이미 그 모드들을 거른다)
const resumeActive = () => PERSIST && !!ROOT && !TEST_UI && L.resumeSessionsOn(S.profile);
const aliveFile = () => path.join(ROOT, 'data', 'state', 'app-alive'); // 앱이 살아 있는 동안 30초마다 시각을 적는 작은 파일(workspaces.json 은 내용이 바뀔 때만 쓴다)
function writeAlive() {
  if (!PERSIST || !ROOT) return;
  try { fs.mkdirSync(path.dirname(aliveFile()), { recursive: true, mode: 0o700 }); fs.writeFileSync(aliveFile(), String(Date.now()) + '\n', { mode: 0o600 }); } catch { /* 없어도 동작한다 */ }
}
function readAliveMs() {
  try {
    const st = fs.lstatSync(aliveFile());
    if (!st.isFile() || st.size > 64 || st.uid !== process.getuid()) return NaN;
    const n = Number(fs.readFileSync(aliveFile(), 'utf8').trim());
    return Number.isFinite(n) && n > 1e11 ? n : st.mtimeMs;
  } catch { return NaN; }
}
let startupInfo = { mode: 'normal' };
const projectsDirFor = (e) => { const of = (space) => path.join(SPACES.claudeDirFor(space || 'me'), 'projects'); try { return of(e && e.space); } catch { return of('me'); } };
// 초기화 이전에 만든 대화는 이어 열지 않는다(app-reset R9). 앱을 켤 때의 판정과 하위 세션을 띄우기 직전의 판정(relinkChild)이 함께 쓴다
function resetGuard(dec, entries) {
  const birthSecOf = (sid, cwd, e) => { // 대화 기록 파일의 생성 시각(초). 실제 경로와 적힌 경로를 차례로 본다
    let real = cwd; try { real = fs.realpathSync(cwd); } catch { /* 폴더가 없으면 적힌 대로 */ }
    for (const c of [real, cwd]) { try { return fs.lstatSync(L.transcriptFind(projectsDirFor(e), c, sid, OPEN.decisionFs)).birthtimeMs / 1000; } catch { /* 다음 후보 */ } }
    return NaN;
  };
  // 초기화 시각은 칸마다 따로 적힌다: 개인 칸 것 하나로 보면 개인만 초기화해도 회사 칸 대화 id 가 지워진다
  return (Array.isArray(dec) ? dec : []).map((d, i) => {
    const e = entries[i]; const sp = e && e.space ? e.space : 'me';
    let resetAtSec = NaN; try { resetAtSec = Number(fs.readFileSync(path.join(sp === 'me' ? path.join(ROOT, 'data') : ST.dataRootOf(sp), 'state', 'reset-at'), 'utf8').trim()); } catch { /* 초기화한 적 없음 */ }
    return L.resetBlocksRestore([d], [e], { resetAtSec, birthSecOf })[0];
  });
}
function restoreDecisions(data) {
  let wsMtime = NaN; try { wsMtime = fs.statSync(wsFile()).mtimeMs; } catch { /* 없음 */ }
  const aliveAtMs = L.pickAliveAt(readAliveMs(), data.aliveAt, wsMtime); // 알려진 것 중 가장 새 시각(없으면 NaN → 시각 비교를 하지 않는다)
  const mode = L.startupMode({ cleanExit: data.cleanExit === true, aliveAtMs, nowMs: Date.now() });
  startupInfo = { mode };
  // 대화 기록 폴더는 작업 공간의 칸을 따른다: 회사 칸 세션은 그 회사 CLAUDE_CONFIG_DIR 아래에 기록된다(spaces R8). 개인 폴더만 보면 앱을 다시 켤 때 회사 칸 세션이 모두 새로 시작했다
  const dec = L.decideRestore(data.list, { enabled: resumeActive(), otherInstance: mode === 'other-instance', projectsDirFor, nowMs: Date.now(), uid: process.getuid(), aliveAtMs, fs: OPEN.decisionFs });
  return resetGuard(dec, data.list); // 초기화 이전의 대화 기록은 이어 열지 않고 새로 시작한다(app-reset R9)
}
// 훅(maru 폴더)이 알려 주는 transcript_path 가 앱이 아는 uuid 와 다르면(/clear·/resume 을 탭 안에서 썼다) 그것으로 바꾼다. 상태 파일 몇 개만 읽는다(폴더를 훑지 않는다). 바뀐 게 있으면 true
function syncHookSids() {
  if (!resumeActive()) return false;
  let changed = false;
  for (const w of wsOrder()) {
    if (!w.term) continue;
    const sid = OPEN.hookSessionUuid(w);
    if (!sid) continue;
    if (w.fork === true && ((wss.get(w.trunkId) || {}).claudeSid === sid)) continue; // 갈래(R38)가 줄기 대화 id 를 제 것으로 적으면 다음 이어 열기가 줄기 대화에 쓴다
    if (sid !== w.claudeSid) { w.claudeSid = sid; w.claudeSidAt = Date.now(); changed = true; }
    if (L.prevSidDrop(sid, w.prevSid, w.prevSid ? w.prevClearSid : null)) { w.prevSid = null; w.prevClearSid = null; changed = true; } // 훅이 보였다 = 새 세션에서 첫 프롬프트가 나갔다: 옛 세션 포인터를 버린다. /clear 로 적은 포인터는 훅이 새 세션을 가리킬 때만 버린다
  }
  return changed;
}
setInterval(() => { // 살아 있는 동안만(설정이 꺼져 있으면 아무것도 하지 않는다)
  if (!resumeActive() || S.quitting || !wsOrder().some((w) => w.term)) return;
  writeAlive();
  if (syncHookSids()) saveWsLater();
}, 30000).unref();
let lastWsJson = null; // 마지막으로 쓴(또는 읽은) 본문: 같으면 다시 쓰지 않는다
let wsFileStuck = false; // 못 읽은 목록을 .bak 으로도 못 옮겼다: 이번 실행 동안 저장하지 않는다(원래 목록을 덮지 않게)
// @MX:ANCHOR [shell-ws-persist] 작업 공간 목록을 workspaces.json 에 쓴다
// @MX:SPEC docs/specs/app-shell.md
function saveWsNow(opts) {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  if (!PERSIST || !ROOT || wsFileStuck) return;
  const order = wsOrder();
  const on = resumeActive();
  if (on) syncHookSids();
  try { require('./projects').noteSessions(); } catch { /* 프로젝트 기록이 작업 공간 저장을 막지 않는다 */ }
  const keep = L.workspacesToSave(order.map(L.wsSaveRow), S.activeId, on);
  if (!keep) return;
  const clean = !!(opts && opts.clean);
  const body = L.workspacesJson(keep.list, keep.active, { cleanExit: clean });
  if (body === lastWsJson) return; // 내용이 그대로면 쓰지 않는다
  if (L.saveWorkspaces(wsFile(), keep.list, keep.active, { cleanExit: clean })) lastWsJson = body; // 사용 불가 항목도 그대로 둔다
  saveCompanyWs(keep);
  if (on) writeAlive();
}
// 회사 칸 총괄 세션(maru ws list·tell·보고)이 읽는 사본: 그 회사 data/workspaces.json 에 그 칸의 작업 공간만 담는다(개인 칸 이름·폴더는 넣지 않는다)
const lastCompanyWs = new Map();
function saveCompanyWs(keep) {
  let cds = []; try { cds = require('./spaces').companyDataDirs(); } catch { cds = []; }
  for (const cd of cds) {
    try {
      const idx = []; keep.list.forEach((e, i) => { if (e && e.space === cd.space) idx.push(i); });
      const list = idx.map((i) => keep.list[i]); const a = idx.indexOf(keep.active);
      const body = L.workspacesJson(list, a >= 0 ? a : 0, {});
      if (lastCompanyWs.get(cd.space) === body) continue;
      if (L.saveWorkspaces(path.join(cd.data, 'workspaces.json'), list, a >= 0 ? a : 0, {})) lastCompanyWs.set(cd.space, body);
    } catch { /* 그 회사 사본만 건너뛴다 */ }
  }
}
function saveWsLater() { if (!saveTimer) saveTimer = setTimeout(saveWsNow, 1000); } // 활성 전환은 1초 모아서 저장
const saveWs = saveWsNow;
// 작업 공간 이름 바꾸기: 맥 화면(ws:rename)·폰 목록·마루의 이름 바꾸기 요청(rename.md)이 함께 쓴다 -> { ok, title } | { ok: false, reason: 'title' }
function renameWs(w, title) {
  const clean = L.cleanWsTitle(title);
  if (!clean) return { ok: false, reason: 'title' };
  w.phoneNew = false; // 사용자가 지은 이름을 폰의 첫 말이 덮지 않는다(mobile R26)
  const next = L.uniqueTitle(clean, [...wss.values()].filter((o) => o !== w).map((o) => o.title));
  if (next !== w.title) { w.title = next; wsChanged(true); } // 즉시 저장 + 화면·메뉴·트레이 갱신. 같은 제목이면 아무것도 하지 않는다
  return { ok: true, title: next };
}
// structural: true = 목록이 바뀜(즉시 저장), 'active' = 활성만 바뀜(1초 뒤 저장), false = 상태만 바뀜.
function wsChanged(structural) {
  if (structural === true) saveWsNow(); else if (structural === 'active') saveWsLater();
  if (structural) { try { ASK.askPoll(); } catch { /* 질문 카드가 목록 갱신을 막지 않는다 */ } } // 작업 공간을 바꾸거나 닫으면 askon 을 바로 반영한다
  sendToRenderer('ws:changed');
  syncMenu();
  refreshTray();
}
// extra(선택): { id, parentId, project } — 저장된 하위 세션 관계를 되살릴 때(검증은 lib.js 가 이미 했다). 새 id 는 겹치지 않을 때만 쓴다
function addWorkspace(cwd, title, fx, unavailable, extra) {
  const x = extra || {};
  const id = L.validWsId(x.id) && !wss.has(x.id) ? x.id : crypto.randomBytes(8).toString('hex');
  const w = { id, cwd, title: L.uniqueTitle(L.managedWsTitle(title || L.workspaceTitle(cwd, tr('ws.untitled')), cwd, MANAGED && ROOT ? [ROOT, realOrNull(ROOT)] : [], tr('app.title')), [...wss.values()].map((o) => o.title)), term: null, sessionId: null, bracketed: false, seqTail: '', lastOutputAt: 0, exited: false, unavailable: !!unavailable, fx: fx || null,
    parentId: L.validWsId(x.parentId) ? x.parentId : null, space: ((s) => (L.validSpace(s) && s !== 'me' ? s : 'me'))(x.space || (wss.get(x.parentId) || {}).space || SPACES.curSpace()), project: L.isProjectKey(x.project) ? x.project : null, origin: x.origin === 'child' || L.validWsId(x.parentId) ? 'child' : null, squad: (x.origin === 'child' || L.validWsId(x.parentId)) && typeof x.squad === 'string' && /^[a-z0-9][a-z0-9-]{0,19}$/.test(x.squad) ? x.squad : null, by: (x.origin === 'child' || L.validWsId(x.parentId)) && x.by === 'user' ? 'user' : null, breed: L.validBreed(x.breed) ? x.breed : null, cwdReal: realOrNull(cwd), inRoot: false, isRoot: false, reqKey: null };
  w.inRoot = insideRoot(w.cwdReal); const rr = realOrNull(ROOT); w.isRoot = !!rr && w.cwdReal === rr; // isRoot: 저장소 루트 폴더(마루 세션 후보)
  wss.set(id, w);
  return w;
}
const realOrNull = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
// 폴더(실제 경로)가 저장소(훅이 도는 곳) 안인가. 만들 때 한 번 센다
function insideRoot(real) {
  if (!ROOT || !real) return false;
  const root = realOrNull(ROOT);
  return !!root && (real === root || L.pathInside(real, root));
}
function dropPromptFile(w) { // 래퍼가 읽지 못한 전달 파일을 지운다(이미 없으면 무시)
  if (!ROOT || !w) return;
  const f = w && w.spawnPromptFile; if (w) w.spawnPromptFile = null;
  const own = typeof f === 'string' && f.startsWith(PROMPT_DIR(w.space) + '/') && L.validAbsDir(f);
  if (own) try { fs.unlinkSync(f); } catch { /* 없음 */ }
  if (w && typeof w.childPromptFile === 'string' && w.childPromptFile.startsWith(PROMPT_DIR(w.space) + '/')) { try { fs.unlinkSync(w.childPromptFile); } catch { /* 없음 */ } w.childPromptFile = null; }
}
// 시험 전용(MARU_APP_UI=hierarchy): 마루 + 하위 세션 3개 + 일반 작업 공간 하나를 가짜 상태로 그린다(아무것도 저장·실행하지 않는다)
function initFakeWsList() { // 시험 전용(MARU_APP_UI=wslist): 목록 줄의 상태별 모양(작업 중·안 읽음·답 기다림·압축 중·하위 세션·마지막 말 없음·사용자 글·어제·날짜). 글은 모두 지어낸 것이다
  const now = Date.now(); const d = new Date(now);
  const at = (back, h, m) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - back, h, m).getTime();
  const mk = (title, dir, state, view, opts) => { const w = addWorkspace(path.isAbsolute(dir) ? dir : path.join(os.homedir(), 'work', dir), title, null, false, opts); w.fakeState = state; w.fakeView = { cc: true, subs: [], loc: null, ...view }; return w; };
  const busy = mk('가계부 정리', ROOT || os.homedir(), 'busy', { ux: 'busy', preview: { role: 'assistant', text: '3월 지출 항목을 분류하고 있습니다. 식비와 교통비를 먼저 묶었습니다.' }, lastAt: now - 4 * 60000 });
  mk('블로그 초안', 'blog', 'idle', { ux: 'idle', unread: true, preview: { role: 'assistant', text: '초안을 다 썼습니다. 제목 후보 세 개 중 하나를 골라 주세요.' }, lastAt: now - 40 * 60000 });
  mk('배포 점검', 'deploy', 'busy', { ux: 'waiting', preview: { role: 'assistant', text: '이 명령을 실행해도 될까요?' }, lastAt: now - 9 * 60000 });
  mk('문서 번역', 'docs', 'busy', { ux: 'busy', comp: true, preview: { role: 'assistant', text: '번역을 이어 가겠습니다.' }, lastAt: at(1, 18, 5) });
  const lead = mk('일지 요약', 'journal', 'idle', { ux: 'idle', preview: { role: 'user', text: '지난주 일지를 세 줄로 요약해 줘' }, lastAt: at(3, 9, 30), sub: true, reports: 1 });
  mk('api-서버', 'api-server', 'pending', { state: 'idle', ux: 'turnEnded', preview: { role: 'assistant', text: '시험 12개가 모두 통과했습니다.' }, lastAt: now - 3600000, reportAt: now - 3 * 60000, project: 'dev/api' }, { parentId: lead.id, project: 'dev/api' });
  mk('메모', 'notes', 'pending', { ux: 'pending', preview: null, lastAt: null });
  S.activeId = busy.id;
}
// 시험 전용(MARU_APP_UI=spaces*): 개인·회사 칸의 지어낸 작업 공간(지어낸 회사 Acme). 디스크를 읽지 않는다
function initFakeSpaces() {
  const base = ROOT || os.homedir(); const now = Date.now();
  const mk = (title, cwd, space, fakeState, view) => { const w = addWorkspace(cwd, title, null, false, { space }); w.fakeState = fakeState; w.fakeView = view; return w; };
  const co = 'company/acme';
  const me = mk(tr('app.title'), base, 'me', 'idle', { ux: 'idle', preview: null, lastAt: null });
  mk('블로그 초안', path.join(os.homedir(), 'work', 'blog'), 'me', 'idle', { ux: 'idle', unread: TEST_UI !== 'spacesme', preview: { role: 'assistant', text: '초안을 다 썼습니다.' }, lastAt: now - 40 * 60000 });
  mk('메모', path.join(os.homedir(), 'notes'), 'me', 'pending', { ux: 'pending', preview: null, lastAt: null });
  const lead = mk(tr('app.title'), base, co, 'idle', { ux: 'idle', preview: null, lastAt: null });
  mk('주간 보고', path.join(os.homedir(), 'work', 'weekly'), co, 'idle', { ux: 'idle', preview: { role: 'assistant', text: '이번 주 보고를 정리했어요.' }, lastAt: now - 90 * 60000 });
  mk('고객 문의', path.join(os.homedir(), 'work', 'support'), co, TEST_UI === 'spacesme' ? 'pending' : 'idle', { ux: TEST_UI === 'spacesme' ? 'pending' : 'idle', preview: null, lastAt: null });
  S.activeId = SPACES.curSpace() === co ? lead.id : me.id;
}
function initFakeHierarchy() {
  if (/^spaces/.test(TEST_UI || '')) { initFakeSpaces(); return; }
  if (TEST_UI === 'wslist') { initFakeWsList(); return; }
  const base = ROOT || os.homedir(); const now = Date.now();
  const maru = addWorkspace(base, tr('app.title')); maru.fakeState = 'idle'; maru.fakeView = { sub: true, reports: 2, flash: false, cnote: { kind: 'opened', title: 'blog-draft' } };
  const mk = (title, cwd, project, fakeState, view) => { const w = addWorkspace(cwd, title, null, false, { parentId: maru.id, project }); w.fakeState = fakeState; w.fakeView = view; return w; };
  mk('blog-draft', path.join(os.homedir(), 'work', 'blog'), 'blog/draft', 'pending', { state: 'idle', ux: 'turnEnded', reportAt: now - 3 * 60000, loc: null, subs: [], cc: true });
  mk('api-server', path.join(os.homedir(), 'work', 'api-server'), 'dev/api', 'pending', { state: 'none', ux: 'unknown', unread: true, loc: 'handlers', subs: [], cc: true, team: { slug: 'dev', name: fakeSquads()[0].name } });
  mk('ledger', path.join(os.homedir(), 'work', 'ledger'), null, 'busy', { ux: 'busy', loc: null, subs: ['Explore', 'worker'], cc: true });
  const notes = addWorkspace(path.join(os.homedir(), 'notes'), 'notes'); notes.fakeState = 'pending'; notes.fakeView = { ux: 'pending' };
  S.activeId = maru.id;
}
function initWorkspaces() {
  const base = ROOT || os.homedir();
  SPACES.restoreCurSpace(); // 마지막 칸 복원(active 가 아니면 개인)
  if (FAKE_HIER) { initFakeHierarchy(); return; }
  if (TEST_FX) {
    for (const d of FX_DEFS) { const c = path.join(base, 'projects', d.name); addWorkspace(dirOk(c) ? c : base, d.name, d); }
    S.activeId = wsOrder()[1].id;
    for (const w of wsOrder()) if (w.fx.start) spawnPty(w, 80, 24); // 시험: 일부는 미리 시작하고 나머지는 '시작 전'으로 둔다
    return;
  }
  if (PERSIST && ROOT) {
    const read = () => L.readWorkspacesFile(wsFile(), dirOk, { fallbackTitle: tr('ws.untitled') });
    let r = read();
    for (let i = 0; i < 5 && r.status === 'error'; i++) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); r = read(); } // 잠깐의 읽기 오류면 잠시 뒤 다시 읽는다
    if (r.status === 'corrupt' || r.status === 'error') wsFileStuck = !L.backupCorruptFile(wsFile()); // 끝내 못 읽은 파일은 .bak 으로 옮기고 새로 시작(새 목록이 옛 목록을 덮지 않게)
    else if (r.status === 'ok' && r.data.list.length) {
      const dec = restoreDecisions(r.data);
      const made = r.data.list.map((e, i) => { // 폴더가 없어도 버리지 않는다. 하위 세션 관계·프로젝트 이름표도 되살린다(프롬프트 파일은 다시 만들지 않는다)
        const w = addWorkspace(e.cwd, e.title, null, e.unavailable, { id: e.id, parentId: e.parentId, space: e.space || 'me', project: e.project, origin: e.origin, squad: e.squad, by: e.by, breed: e.breed });
        if (e.noAsk === true) w.noAsk = true;
        if (e.fork === true && L.validWsId(e.trunkId)) { w.fork = true; w.trunkId = e.trunkId; } // 갈래(child R38): 다시 띄워도 MARU_FORK_ROOT 로 쓰기 막는 훅을 붙인다
        if (e.done === true) { w.done = true; w.doneAt = e.doneAt || null; w.finalReport = e.finalReport || ''; } // 완료한 하위 세션: 띠 아래 「완료」 묶음에 둔다(열면 원래 대화로 이어 연다) // 「확인 없이 열림」 표시는 앱을 다시 켜도 남는다(그 작업 공간을 활성화할 때까지)
        const d = dec[i];
        if (d && d.action === 'resume') { w.pendingResume = d.sid; w.claudeSid = d.sid; w.claudeSidAt = e.claudeSidAt; w.startNote = 'resumed'; } // 알림·입력 없이 실행만: spawnPty 가 --resume 을 붙인다
        else if (d && d.prev) { w.prevSid = d.prev; if (d.note) w.startNote = d.note; } // 새로 시작하지만 "원래 세션 열기" 로 되돌릴 수 있게 포인터를 남긴다
        return w;
      });
      if (made[r.data.active].done === true) made[r.data.active].done = false; // 활성이던 작업 공간은 완료 묶음에 두지 않는다
      S.activeId = made[r.data.active].id; // 목록 순서가 화면 순서(wsOrder)와 다를 수 있어 만든 배열로 찾는다
      made[r.data.active].noAsk = false; // 처음 보이는 활성 작업 공간은 사용자가 보고 있다: 표시를 지운다
      if (startupInfo.mode === 'other-instance') { for (const w of wsOrder()) if (w.startNote === 'other' && w.id !== S.activeId) w.startNote = null; } // 다른 앱 창 안내는 한 번만(활성 탭)
      writeAlive(); saveWsLater(); // 정상 종료 표지를 지우고(내용이 바뀐다) 지금부터 살아 있음을 적는다
      return;
    }
  }
  S.activeId = addWorkspace(base).id; // 파일이 없거나 비면 저장소 루트 하나(예전 동작)
  saveWsNow();
}
// claude 실행 파일이 있는지(30초 캐시). 있으면 시작 명령의 exec 로 pty 가 Claude Code 가 된다
let claudeFoundAt = 0; let claudeFoundVal = false;
function claudeFound() {
  if (S.claudeBin && SYS.claudeOk(S.claudeBin)) return true; // 점검이 찾아 둔 경로(사용자 셸 PATH 밖일 수 있다)
  const now = Date.now();
  if (now - claudeFoundAt < 30000) return claudeFoundVal;
  claudeFoundAt = now; claudeFoundVal = false;
  const dirs = (process.env.PATH || '').split(':').concat([path.join(os.homedir(), '.claude', 'local'), path.join(os.homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin']);
  for (const d of dirs) { if (!d || !path.isAbsolute(d)) continue; try { fs.accessSync(path.join(d, 'claude'), fs.constants.X_OK); claudeFoundVal = true; break; } catch { /* 다음 */ } }
  return claudeFoundVal;
}
// cc: 이 작업 공간 화면이 Claude Code 인지(렌더러가 Cmd+←/→ 를 alternate screen 에서도 보낼지 정한다). 시험용 가짜 작업 공간·스모크는 아님
const REPORT_FLASH_MS = 6000; const CNOTE_MS = 15000;
const reportedAtOf = (w) => { const ps = w.parentId ? reportSum.get(w.parentId) : null; return ps && ps.lastAt[w.id] ? ps.lastAt[w.id] : null; }; // 이 하위 세션이 읽히지 않은 보고를 남긴 마지막 시각
// 목록·트레이·종료 확인이 함께 쓰는 표시 상태: 훅이 도는 저장소 밖에서는 'unknown'(보고가 있으면 'turnEnded')
function derivedState(w, state) {
  const outside = !!ROOT && !w.isRoot && !ST.sessionHooked(w) && !w.fx && !SMOKE && !TEST_FX && !w.unavailable; // 훅이 도는 곳: 저장소 루트(프로젝트 설정) 또는 래퍼가 훅을 붙인 세션(표지). 그 밖은 '상태 알 수 없음'
  return L.stateDisplay({ state, hasTerm: !!w.term, outsideRoot: outside, reportedAt: reportedAtOf(w), lastOutputAt: w.lastOutputAt });
}
const CONN = () => require('./connect-card'); // 뒤에 실리는 조각이라 부를 때 읽는다
const wsView = () => {
  const now = Date.now();
  return L.hierarchyOrder([...wss.values()]).map((o) => {
    const w = wss.get(o.id); const state = ST.wsState(w); const rec = ST.readAgentState(w);
    const own = reportSum.get(w.id) || null;
    const reportAt = reportedAtOf(w);
    const ux = (w.ask || w.sask || CONN().connWaiting(w)) && w.id !== S.activeId ? 'waiting' : derivedState(w, state); // 다른 작업 공간에서 질문 카드가 기다리고 있다: 목록에 확인 필요로 보인다(열면 카드가 뜬다)
    const v = { id: w.id, title: w.title, space: w.space || 'me', breed: w.breed || null, path: L.shortenPath(w.cwd, os.homedir()), state, ux, bp: w.bracketed, bg: L.bgCount(rec, state, now, SUBS_TTL_MS), note: L.noteVisible({ kind: w.noteKind, shownAt: w.noteShownAt, now }) ? w.noteKind : null, prev: !!w.prevSid, prevClear: !!w.prevSid && !!w.prevClearSid && w.id === S.activeId, cc: !!w.term && L.isClaudeUi({ launched: !!ROOT && !w.fx && !SMOKE, state, claudeFound: claudeFound() }),
      sess: w.id === S.activeId && w.term ? ST.sessView(w, now) : null, // 살아 있는 세션 시작 표지의 { source, at }(활성 작업 공간만; 아니면 null)
      sub: !w.fx && L.maruEligible(w), // 사용자가 이 작업 공간 아래에 하위 세션을 직접 열 수 있다(마루가 요청한 하위 세션의 부모와 같은 자격)
      parentId: o.depth === 1 ? w.parentId : null, depth: o.depth, project: w.project || null, team: L.teamChip(w.squad, FAKE_SQ_UI ? fakeSquads() : S.squads), loc: L.currentLocation({ recCwd: rec && rec.cwd, cwd: w.cwd, cwdReal: w.cwdReal }),
      reports: own ? own.count : 0, reportAt, flash: !!w.flashUntil && w.flashUntil > now, auto: !!w.autoStart && !w.term && !w.exited && !w.unavailable,
      cnote: w.childNote && now - w.childNote.at < CNOTE_MS ? { kind: w.childNote.kind, reason: w.childNote.reason || null, title: w.childNote.title || null, dir: w.childNote.dir || null, team: w.childNote.team || null, missing: w.childNote.missing || null, why: w.childNote.why || null, first: w.childNote.first === true } : null,
      trusted: !!w.parentId && w.origin === 'child' && !w.fx && !w.isRoot && !!w.cwdReal && S.approved.auto && L.approvedHas(KIDS.dirsOf(w.space), w.cwdReal.normalize('NFC')), // 하위 세션 줄의 메뉴 "열 때마다 확인"을 보일지: 이 폴더가 연 적 있는 폴더 목록에 있고 설정이 켜져 있을 때(목록에서 빼면 false)
      kidOf: !!w.parentId || w.origin === 'child', done: w.done === true, doneAt: w.done === true && Number.isFinite(w.doneAt) ? w.doneAt : null, doneNote: w.done === true && typeof w.finalReport === 'string' ? Array.from(w.finalReport).slice(0, 300).join('') : '', // 완료 묶음(띠 아래)과 「완료」 단추
      tq: Array.isArray(w.tellQueue) && w.tellQueue.length ? { n: w.tellQueue.length, why: L.TELL_WHYS.includes(w.tellQueue[0].why) ? w.tellQueue[0].why : 'checking' } : null, // 기다리는 이어 지시 수와 맨 앞의 까닭(줄에 「지시 대기」로 보인다)
      noask: w.noAsk === true, // 확인 없이 열린 작업 공간 알약(사용자가 그 작업 공간을 한 번 선택하면 사라진다)
      subs: w.parentId ? L.childSubNames(ST.readSubs(w)) : [], unread: !!w.unread, rc: SYS.rcViewOf(w, rec, now),
      ...READ.talkViewOf(w), comp: (() => { const sp = w.term ? ST.sessPeek(w) : null; return !!sp && sp.source === 'precompact' && now - sp.at <= L.SESS_PRECOMPACT_MAX_MS; })(), // 목록 줄의 마지막 말·시각, 대화 압축 중(sessView 와 같은 120초 규칙; 보내기 판정은 이 값을 쓰지 않는다)
      fills: w.id === S.activeId ? L.readFillView(w.readFills) : [], // 읽기 화면 "채울 글 띠"(활성 작업 공간만)
      conn: CONN().connViewOf(w), sask: saskViewOf(w), ask: askViewOf(w), asked: askedViewOf(w), askLeft: askLeftOf(w), askHist: w.id === S.activeId && Array.isArray(w.askHist) ? w.askHist.slice(-30) : [], askRej: w.id === S.activeId && w.askRej ? { at: w.askRej.at, why: w.askRej.why } : null, // 질문 카드: 질문 내용·답한 기록·카드가 사라진 안내는 활성 작업 공간만(다른 작업 공간의 질문은 내용을 보내지 않고 ux 'waiting' 으로만 알린다)
      ...(() => { const ended = w.id === S.activeId && OPEN.readEndedOf(w, now); return { ended, endedResume: w.id === S.activeId && (TEST_UI === 'readended' || (ended && OPEN.endedResumeCached(w, now))) }; })(), // 읽기 화면: 세션이 끝났다(활성 작업 공간만; readEndedOf 는 한 번만 부른다)·이어 열 수 있다(캐시)
      st: w.id === S.activeId && w.term ? (() => { const si = READ.stopInfoOf(w); return !!si && L.stopValid(READ.readCtxOf(w, now), si); })() : false, // st: Esc 로 멈춘 턴이 아직 유효하다(렌더러는 작업 중 보내기 모드가 아니라 보통 입력으로 다룬다)
      src: w.id === S.activeId && w.term ? (typeof w.ptyInSrc === 'string' ? w.ptyInSrc : '') : '', // 마지막 터미널 입력의 출처 이름: 잠금 안내 문구를 고르는 데만 쓴다(보내기 판정에는 쓰지 않는다)
      sr: w.id === S.activeId && w.term ? (() => { const cx = READ.readCtxOf(w, now); const si = READ.stopInfoOf(w); if (si && L.stopValid(cx, si)) { const rs = L.readCanSendStopped(L.stopUpCtx(L.ctxWithSubs(cx, READ.subsCountOf(w)), si), si); return rs.ok ? '' : rs.reason; } return L.readSendRouteLock(cx, false); })() : '',
      eb: w.id === S.activeId && w.term ? SYS.escBackOf(w, now) : null, // eb: 터미널에서 Esc 로 끊은 턴의 직전에 보낸 글(읽기 화면 입력창을 채우는 데만 쓴다)
      sf: w.id === S.activeId && w.term ? (() => { const cx = READ.readCtxOf(w, now); if (L.stopValid(cx, READ.stopInfoOf(w))) return false; return L.readForceOk(L.readCanSend(cx), cx); })() : false, // 읽기 화면 우선 보내기로 나갈 상태인가(안내 문구용. 최종 판단은 read:send)
      bs: w.id === S.activeId && w.term ? (() => { const cx = READ.readCtxOf(w, now); if (L.stopValid(cx, READ.stopInfoOf(w))) return false; return L.readCanSend(cx).reason === 'busy' && ((r) => r.ok || r.reason === 'busy-tool')(L.readCanSendBusy(READ.readCtxBusy(w, now), { afterPaste: true })); })() : false }; // bs: 작업 중에도 대기열에 넣어 보낼 수 있는가(도구를 막 부른 몇 초와 입력줄에 쓰던 글은 main 이 알아서 넘기므로 잠그지 않는다, R56. 렌더러는 입력창을 잠그지 않는다; 판단은 read:send 가 다시 한다) // sr: 읽기 화면 입력창의 미리 잠금용(활성 작업 공간만; 최종 판단은 read:send 가 다시 한다). rc 는 시간에 따라 바뀐다: 렌더러가 1초마다 ws:get 을 하므로 60초 진행 중 표시가 끝나는 순간도 따로 알릴 필요가 없다
    if (KIDS.startWaiting(w)) v.ux = 'waiting'; // 시작 질문에서 멈춘 하위 세션(child R34a). derivedState 에 넣지 않는다: readCtxOf 도 그 값을 써서 카드의 고르기(menuPickBlock)가 막힌다
    if (FAKE_HIER && w.fakeView) return { ...v, ...(FAKE_RC ? { rc: FAKE_RC, cc: true } : {}), ...w.fakeView, state: w.fakeView.state || state }; // fakeView 에 rc 를 직접 줄 수도 있다
    return v;
  });
};
const attention = () => wsOrder().filter((w) => { const s = derivedState(w, ST.wsState(w)); return s === 'busy' || s === 'waiting' || s === 'unknown'; }); // 상태를 알 수 없는 실행 중 세션도 종료 확인에 센다
// 안 읽은 답변: 표시 상태가 바뀐 순간을 1초 주기(아래 setInterval)로 모든 작업 공간에서 본다. 보고 있음 = 활성 작업 공간 + 창 포커스
const looking = (w) => w.id === S.activeId && !!S.win && !S.win.isDestroyed() && S.win.isFocused();
function trackUnread() {
  if (FAKE_HIER) return;
  let changed = false;
  for (const w of wsOrder()) {
    const ux = derivedState(w, ST.wsState(w)); const u = L.unreadNext({ prev: w.prevUx, next: ux, unread: !!w.unread, looking: looking(w) });
    if (u && !w.unread) { try { require('./notices').turnEnded(w, ux); } catch { /* 알림이 실패해도 안 읽음 표시는 그대로 */ } }
    w.prevUx = ux; if (u !== !!w.unread) { w.unread = u; changed = true; }
  }
  if (changed) wsChanged(false); // 저장하지 않는다(메모리 상태)
}
function clearUnread() { const w = wsOf(S.activeId); if (w && w.unread && looking(w)) { w.unread = false; wsChanged(false); } }
function activate(id) { if (!wsOf(id) || id === S.activeId) return; S.activeId = id; const w = wsOf(id); if (w && w.noAsk) w.noAsk = false; if (w && w.done === true) { w.done = false; w.doneAt = null; } // 완료 세션을 고르면 다시 연다(완료 줄을 누른 것과 같다)
  clearUnread(); wsChanged('active'); } // 확인 없이 열린 작업 공간은 사용자가 한 번 선택하면 알약을 지운다
function activateOffset(d) {
  const order = wsOrder().filter((w) => w.done !== true); if (order.length < 2) return; // 완료 묶음은 다음·이전 이동에서 뺀다
  const i = order.findIndex((w) => w.id === S.activeId);
  activate(order[(i + d + order.length) % order.length].id);
}
function showWindow() {
  if (!S.win || S.win.isDestroyed()) { createWindow(); return; }
  if (S.win.isMinimized()) S.win.restore();
  S.win.show(); S.win.focus();
  try { app.focus({ steal: true }); } catch { /* 무시 */ }
  if (S.screenDead) DIAG.screenDead();
}
const box = (opts) => (S.win && !S.win.isDestroyed() ? dialog.showMessageBox(S.win, opts) : dialog.showMessageBox(opts));
// 종료·닫기·다시 시작을 묻는 창: 떠 있는 동안 보내기를 모두 막으므로(S.quitAsking 등) 폰에서 말을 보내면 취소로 거둘 수 있게 한다(mobile R24). 기본값·취소가 모두 「취소」인 창에만 쓴다
const askCuts = new Set();
async function askBox(opts) { const c = new AbortController(); askCuts.add(c); try { return await box({ ...opts, signal: c.signal }); } finally { askCuts.delete(c); } }
async function phoneUnask() { // -> 막는 창이 없으면 ''. 폴더 고르기처럼 거둘 수 없는 창이면 'macbox', 앱이 끝나는 중이면 'quitting'
  const on = () => S.picking || S.closing || S.quitAsking || S.restarting;
  if (S.quitting) return 'quitting';
  if (!on()) return '';
  if (S.picking) return 'macbox'; // 어차피 못 보낸다: 다른 창도 그대로 둔다
  for (const c of askCuts) c.abort();
  for (let i = 0; i < 30 && on(); i++) await new Promise((k) => setTimeout(k, 50));
  return S.quitting ? 'quitting' : on() ? 'macbox' : '';
}

// 새 작업 공간: 메뉴(⌘T)·트레이·띠 단추는 렌더러의 「새 채팅」 창을 연다. 창에서 폴더를 고르면(pickNewFolder) main 이 경로를 검증해
// 짧게 사는 표(token)로만 렌더러에 알리고, 「만들기」(createNewWorkspace)는 그 표와 이름·강아지만 받는다. 렌더러는 경로를 보내지 않는다(R1)
function newWorkspaceFlow() { showWindow(); sendToRenderer('ui:open-new-ws'); return { ok: true }; }
const NEW_DRAFT_MS = 10 * 60 * 1000;
let newDraft = null; // { token, real, at } 하나뿐: 다시 고르면 바뀐다
async function pickNewFolder() {
  if (S.picking || S.closing || S.quitAsking) return { ok: false, reason: 'busy' };
  if (wss.size >= L.WS_MAX) return { ok: false, reason: 'max' };
  S.picking = true;
  try {
    showWindow();
    const opts = { title: tr('dlg.pick.title'), buttonLabel: tr('dlg.pick.ok'), defaultPath: ROOT || os.homedir(), properties: ['openDirectory'] };
    const r = S.win && !S.win.isDestroyed() ? await dialog.showOpenDialog(S.win, opts) : await dialog.showOpenDialog(opts);
    if (r.canceled || !Array.isArray(r.filePaths) || r.filePaths.length !== 1) return { ok: false, reason: 'cancel' };
    let real = null; try { real = fs.realpathSync(r.filePaths[0]); } catch { real = null; }
    if (!real || !dirOk(real)) return { ok: false, reason: 'dir' };
    newDraft = { token: crypto.randomBytes(16).toString('hex'), real, at: Date.now() };
    return { ok: true, token: newDraft.token, display: L.shortenPath(real, os.homedir(), 48), name: L.workspaceTitle(real, tr('ws.untitled')) };
  } finally { S.picking = false; }
}
// 창을 'new' 모드로 열 때 렌더러가 부른다(인자 없음): 마루 폴더(ROOT)를 검사해 표를 만든다. 없거나 검사에 실패하면 { ok: false } 이고 빈 칸이다
function newFolderDefault() {
  const d = L.newWsDefault(ROOT, { realpath: fs.realpathSync, dirOk, home: os.homedir(), managed: MANAGED, product: tr('app.title'), untitled: tr('ws.untitled') });
  if (!d) return { ok: false, reason: 'none' };
  newDraft = { token: crypto.randomBytes(16).toString('hex'), real: d.real, at: Date.now() };
  return { ok: true, token: newDraft.token, display: d.display, name: d.name };
}
function createNewWorkspace(p) {
  const o = p && typeof p === 'object' ? p : {};
  const d = newDraft;
  if (!d || typeof o.token !== 'string' || o.token !== d.token || Date.now() - d.at > NEW_DRAFT_MS) return { ok: false, reason: 'expired' };
  if (S.picking || S.closing || S.quitAsking) return { ok: false, reason: 'busy' };
  if (wss.size >= L.WS_MAX) return { ok: false, reason: 'max' };
  if (!dirOk(d.real)) { newDraft = null; return { ok: false, reason: 'dir' }; }
  const title = L.cleanWsTitle(typeof o.title === 'string' ? o.title : '') || null; // 비우면 폴더 이름
  if (o.breed !== null && o.breed !== undefined && !L.validBreed(o.breed)) return { ok: false, reason: 'invalid' };
  newDraft = null;
  S.activeId = addWorkspace(d.real, title, null, false, { breed: o.breed || null }).id;
  wsChanged(true);
  return { ok: true };
}

// asked: 폰에서 이미 물어보고 닫는 때(mobile R26). 맥 확인 창을 띄우지 않는다
async function closeWorkspace(id, asked) {
  const w = wsOf(id);
  if (!w) return { ok: false, reason: 'invalid' };
  if (S.closing) return { ok: false, reason: 'busy' };
  S.closing = true;
  try {
    const st = ST.wsState(w);
    if (L.confirmClose(st) && asked !== true) {
      const ans = await askBox({ type: 'warning', buttons: [tr('dlg.close.ok'), tr('common.cancel')], defaultId: 1, cancelId: 1, noLink: true, message: tr('dlg.close.title', { title: w.title }), detail: tr('dlg.close.detail') });
      if (ans.response !== 0) return { ok: false, reason: 'cancel' };
      if (!wss.has(id)) return { ok: true };
    }
    OPEN.pastRemember(w);
    const tsid = ST.talkSid(w); killPty(w); ST.removeStateFile(w); ST.removeTalkFile(w, tsid); dropPromptFile(w);
    const idx = wsOrder().findIndex((x) => x.id === id);
    wss.delete(id); reportSum.delete(id); ST.pasteForgetWs(id); READ.forgetWs(id);
    for (const k of wss.values()) if (k.parentId === id) k.parentId = null; // 부모를 닫아도 하위 세션은 닫지 않는다: 최상위가 되고 프로젝트 이름표는 남는다
    if (S.activeId === id) { const rest = wsOrder(); S.activeId = rest.length ? rest[Math.min(idx, rest.length - 1)].id : null; const nx = wsOf(S.activeId); if (nx) nx.noAsk = false; } // activate() 를 거치지 않고 활성이 된 작업 공간도 표시를 지운다
    wsChanged(true);
    return { ok: true };
  } finally { S.closing = false; }
}

// 회사 칸의 총괄(마루) 작업 공간: 그 칸에 없으면 하나 만든다(기존 총괄 작업 공간과 같은 폴더, space 만 다르다). -> { ok, id, created }
function ensureLead(space) {
  if (!L.validSpace(space) || space === 'me') return { ok: false };
  const spx = SPACES.readSpaces(); // 없는 회사·active 가 아닌 회사에는 총괄 작업 공간을 만들지 않는다
  if (!spx || !spx.companies.some((c) => 'company/' + c.slug === space && c.state === 'active')) return { ok: false };
  const have = [...wss.values()].find((w) => w.space === space && !w.parentId && w.isRoot);
  if (have) return { ok: true, id: have.id, created: false };
  if (wss.size >= L.WS_MAX || !ROOT) return { ok: false };
  const w = addWorkspace(ROOT, tr('app.title'), null, false, { space });
  S.activeId = w.id;
  wsChanged(true);
  return { ok: true, id: w.id, created: true };
}
// ---- 종료 ----
async function confirmQuit() {
  if (S.quitAsking) return;
  S.quitAsking = true;
  try {
    showWindow();
    const n = attention().length;
    const ans = await askBox({ type: 'warning', buttons: [tr('dlg.quit.ok'), tr('common.cancel')], defaultId: 1, cancelId: 1, noLink: true, message: tr('dlg.quit.title'), detail: tr('dlg.quit.detail', { n }) });
    if (ans.response === 0) { S.quitting = true; app.quit(); }
  } finally { S.quitAsking = false; }
}
function cleanup() { if (S.consent) KIDS.finishConsent(S.consent, 'cancel'); saveWsNow({ clean: true }); killAllSync(); } // 정상 종료 표지와 함께 마지막으로 저장
async function restartActive() {
  const w = wsOf(S.activeId);
  if (!w || S.restarting) return;
  if (L.confirmRestart(ST.wsState(w))) {
    S.restarting = true;
    try {
      const ans = await askBox({ type: 'warning', buttons: [tr('dlg.restart.ok'), tr('common.cancel')], defaultId: 1, cancelId: 1, noLink: true, message: tr('dlg.restart.title', { title: w.title }), detail: tr('dlg.restart.detail') });
      if (ans.response !== 0) return;
    } finally { S.restarting = false; }
    if (!wss.has(w.id)) return;
  }
  sendToRenderer('pty:restart-request', w.id);
}

// ---- 트레이(메뉴 막대) ----
let traySig = '';
// 장면 이름 → 그림. 달리는 동안만 타이머가 돈다.
const trayImgs = {};
let trayTimer = null, trayTick = 0, trayShown = '';
// 맥은 템플릿 그림(운영체제가 칠함). 윈도우는 작업 표시줄이 어두우면 흰 그림, 밝으면 검은 그림(platform R8)
function trayLight() {
  if (process.platform !== 'win32') return false;
  try { return nativeTheme.shouldUseDarkColorsForSystemIntegratedUI !== false; } catch { return true; }
}
function loadTrayImgs() {
  const light = trayLight();
  for (const frame of L.TRAY_FRAME_NAMES) {
    const img = nativeImage.createFromPath(L.trayIconPath({ isPackaged: app.isPackaged, resourcesPath: process.resourcesPath, appDir: APP_DIR, frame, light }));
    if (img.isEmpty()) { delete trayImgs[frame]; continue; }
    if (process.platform === 'darwin') img.setTemplateImage(true);
    trayImgs[frame] = img;
  }
}
function createTray() {
  try {
    loadTrayImgs();
    if (!trayImgs.sit) return;
    S.tray = new Tray(trayImgs.sit);
    trayShown = 'sit';
    if (process.platform === 'win32') {
      S.tray.on('click', () => { try { S.tray.popUpContextMenu(); } catch { /* 메뉴를 못 띄워도 앱은 동작한다 */ } }); // 윈도우는 왼쪽 누름에 메뉴가 안 뜬다
      nativeTheme.on('updated', () => { try { loadTrayImgs(); const f = trayShown; trayShown = ''; traySetFrame(f); } catch { /* 그대로 둔다 */ } });
    }
    refreshTray(true);
  } catch { S.tray = null; } // 트레이 없이도 앱은 동작한다
}
function traySetFrame(frame) {
  if (!S.tray || frame === trayShown || !trayImgs[frame]) return;
  try { S.tray.setImage(trayImgs[frame]); trayShown = frame; } catch { /* 그림을 못 바꿔도 앱은 동작한다 */ }
}
// 일하는 작업 공간이 있으면 달리는 장면을 돌리고, 없으면 타이머를 끄고 앉힌다
function trayAnimate(states) {
  let reduced = false;
  try { reduced = systemPreferences.getAnimationSettings().prefersReducedMotion === true; } catch { reduced = false; }
  if (L.trayAnimates(states, reduced)) {
    if (trayTimer || !trayImgs.run0) return;
    traySetFrame('run0');
    trayTimer = setInterval(() => { trayTick++; traySetFrame(L.trayFrame(['busy'], trayTick, false)); }, L.TRAY_RUN_MS);
    return;
  }
  if (trayTimer) { clearInterval(trayTimer); trayTimer = null; }
  trayTick = 0;
  traySetFrame(L.trayFrame(states, 0, reduced));
}
function refreshTray(force) {
  if (!S.tray) return;
  const view = wsView().map((w) => ({ ...w, state: w.ux || w.state })); // 목록과 같은 표시 상태(알 수 없음·턴 끝남)
  trayAnimate(view.map((w) => w.state));
  const sig = JSON.stringify([view, S.activeId, L.trayTodoTitles(S.cache.todos), curLang()]);
  if (!force && sig === traySig) return;
  traySig = sig;
  const model = L.trayMenuModel({ workspaces: view, activeId: S.activeId, todos: S.cache.todos, t: tr });
  const tpl = model.map((m) => {
    if (m.type === 'separator') return { type: 'separator' };
    if (m.type === 'header' || m.type === 'todo') return { label: m.label, enabled: false };
    if (m.type === 'workspace') return { label: m.label, type: 'checkbox', checked: m.checked, click: () => { activate(m.id); showWindow(); } };
    const act = {
      show: () => showWindow(),
      new: () => { newWorkspaceFlow(); },
      settings: () => { showWindow(); sendToRenderer('ui:open-settings'); },
      quit: () => app.quit(),
    }[m.id];
    return { label: m.label, click: act };
  });
  S.tray.setContextMenu(Menu.buildFromTemplate(tpl));
  S.tray.setTitle(L.trayTitle(view.map((w) => w.state)));
  S.tray.setToolTip(tr('tray.tip'));
}

// 개발 스모크(MARU_APP_SMOKE=1 MARU_APP_UI=readmermaid, 패키징 빌드 아님)에서만: mermaid 프레임이 메인 프레임과 다른 프로세스에서 도는지 한 줄로 찍는다. 판정만 찍고 동작은 바꾸지 않는다
function mermaidFramePidLine() {
  if (app.isPackaged || process.env.MARU_APP_SMOKE !== '1' || TEST_UI !== 'readmermaid') return;
  try {
    const mf = S.win.webContents.mainFrame;
    const pid = (f) => (Number.isInteger(f.osProcessId) ? f.osProcessId : f.processId);
    const subs = mf.framesInSubtree.filter((f) => f !== mf && /^maru-mm:/.test(f.url));
    const same = subs.length > 0 && subs.every((f) => pid(f) === pid(mf));
    console.log('MERMAID FRAME pid same=' + same + ' count=' + subs.length);
  } catch (x) { console.log('MERMAID FRAME pid same=false count=0'); }
}

// @MX:ANCHOR [shell-smoke] 스모크 판정과 화면 캡처
// @MX:SPEC docs/specs/app-shell.md
function checkSmoke() {
  if (S.smokeDone || !S.rendered || !S.refreshed || !/^maru-ok 한글 .*\r?$/m.test(S.smokeOut.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ''))) return;
  S.smokeDone = true;
  const p = app.isPackaged ? null : { ...ST.panels(), workspaces: wsView(), active: S.activeId };
  console.log('SMOKE OK pty-output=maru-ok panels-rendered=true root-source=' + (found ? found.source : 'none') + ' packaged=' + app.isPackaged);
  if (app.isPackaged) { app.exit(ROOT ? 0 : 1); return; } // 패키징 빌드의 스모크는 한 줄을 찍자마자 스스로 끝낸다(상주 모드로 쓸 수 없다)
  if (!ROOT) { console.error('SMOKE FAIL: 저장소를 찾지 못함'); app.exit(1); return; }
  if (!app.isPackaged) console.log(JSON.stringify(p, null, 2)); // 패널 내용은 개발 실행에서만 출력
  const shot = app.isPackaged ? null : process.env.MARU_APP_SHOT; // 선택(개발 전용): 스모크 때 화면 캡처 경로. 패키징 빌드에서는 무시
  if (shot && S.win) {
    setTimeout(() => { mermaidFramePidLine(); S.win.webContents.capturePage().then((img) => { fs.writeFileSync(shot, img.toPNG()); app.exit(0); }, () => app.exit(0)); }, TEST_UI ? 4000 : TEST_FX ? 2000 : 800);
    return;
  }
  app.exit(0);
}

// ---- 프로필·언어 ----
const profilePath = () => path.join(ROOT, 'data', 'profile.json');
const curLang = () => (S.profile ? S.profile.lang : L.defaultLang(app.getLocale()));
// @MX:ANCHOR [ui-main-tr] main 쪽 문구 함수
// @MX:SPEC docs/specs/ui-theme.md
const tr = (k, p) => I18N.t(curLang(), k, p);
// ⌘1~9: 지금 칸의 띠에 보이는 작업 공간 순서만 센다(12-17: 넘치는 번호가 프로젝트로 넘어가던 이동은 뺐다). 렌더러의 번호 힌트와 같은 L.numberTargets 를 쓴다.
const wsCollapsed = () => (S.projUi && Array.isArray(S.projUi.wsCollapsed) ? S.projUi.wsCollapsed : []); // 접어 둔 부모의 고정 id
const visibleWsIds = () => L.visibleWsIds(L.hierarchyOrder(L.spaceRailList([...wss.values()].filter((w) => w.done !== true), SPACES.curSpace())), wsCollapsed(), S.activeId); // ⌘숫자는 지금 칸의 띠 순서만 센다 // 접힌 부모의 하위 세션은 번호에서 뺀다(활성이면 보인다)
const gotoTargets = () => L.numberTargets(visibleWsIds(), []);
function gotoLabel(n, t) {
  if (!t) return tr('menu.gotoNone', { n });
  const w = t.kind === 'workspace' ? wsOf(t.id) : null;
  return w ? tr('menu.gotoWs', { n }) + ' · ' + w.title : tr('menu.gotoNone', { n });
}
function gotoNumber(n) {
  const t = gotoTargets()[n - 1];
  if (!t) return;
  if (t.kind !== 'workspace' || !wsOf(t.id)) return;
  activate(t.id); sendToRenderer('ui:goto', 'workspace', t.id); // 렌더러는 열려 있던 프로젝트 상세를 닫는다
}
const subMenuTarget = () => KIDS.subParent(S.activeId) || wsOrder().find((w) => KIDS.subParent(w.id)) || null;
let menuSig = null; let menuBuilt = false;
function syncMenu() { // 번호 -> 대상 매핑이나 제목이 바뀌었을 때만 메뉴를 다시 만든다
  if (!menuBuilt) return;
  const sig = JSON.stringify([curLang(), gotoTargets().map((t, i) => gotoLabel(i + 1, t)), !!subMenuTarget()]);
  if (sig !== menuSig) buildMenu();
}
// @MX:ANCHOR [shell-menu] 앱 메뉴와 ⌘숫자 이동을 만든다
// @MX:SPEC docs/specs/app-shell.md
function buildMenu() {
  const targets = gotoTargets();
  menuSig = JSON.stringify([curLang(), targets.map((t, i) => gotoLabel(i + 1, t)), !!subMenuTarget()]); menuBuilt = true;
  const goto = Array.from({ length: L.GOTO_MAX }, (_, i) => ({ label: gotoLabel(i + 1, targets[i]), accelerator: 'CmdOrCtrl+' + (i + 1), click: () => gotoNumber(i + 1) })); // 대상이 없는 번호도 키는 삼킨다(터미널로 새지 않게)
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { role: 'editMenu', label: tr('menu.edit'), submenu: [ // 기본 편집 메뉴 + 찾기(⌘F·⌘G·⇧⌘G, docs/specs/find.md). 찾기는 렌더러가 읽기 화면에서 한다
      { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
      { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle' }, { role: 'delete' }, { role: 'selectAll' },
      { type: 'separator' },
      { label: tr('menu.find'), accelerator: 'CmdOrCtrl+F', click: () => { showWindow(); sendToRenderer('ui:find', 'open'); } },
      { label: tr('menu.findNext'), accelerator: 'CmdOrCtrl+G', click: () => { sendToRenderer('ui:find', 'next'); } },
      { label: tr('menu.findPrev'), accelerator: 'CmdOrCtrl+Shift+G', click: () => { sendToRenderer('ui:find', 'prev'); } },
      ...(process.platform === 'darwin' ? [{ type: 'separator' }, { label: tr('menu.speech'), submenu: [{ role: 'startSpeaking' }, { role: 'stopSpeaking' }] }] : []),
    ] },
    { label: tr('menu.view'), submenu: [ // 앱 전체 글자 크기(ui-theme R12). 미리보기 칸에 포커스가 있으면 칸이 키를 먼저 받아 그 칸만 확대한다
      { label: tr('menu.textBigger'), accelerator: 'CmdOrCtrl+Plus', click: () => uiZoomBy(1) },
      { label: tr('menu.textBigger'), accelerator: 'CmdOrCtrl+=', visible: false, acceleratorWorksWhenHidden: true, click: () => uiZoomBy(1) }, // Shift 없이 누른 ⌘=
      { label: tr('menu.textSmaller'), accelerator: 'CmdOrCtrl+-', click: () => uiZoomBy(-1) },
      { label: tr('menu.textReset'), accelerator: 'CmdOrCtrl+0', click: () => uiZoomBy(0) },
    ] },
    { label: tr('menu.workspace'), submenu: [
      { label: tr('menu.newWs'), accelerator: 'CmdOrCtrl+T', click: () => { newWorkspaceFlow(); } },
      { label: tr('menu.past'), click: () => { showWindow(); sendToRenderer('ui:open-past'); } },
      { label: tr('menu.newSub'), enabled: !!subMenuTarget(), click: () => { const t = subMenuTarget(); if (t) { showWindow(); sendToRenderer('ui:open-sub', t.id); } } }, // 활성 작업 공간이 마루면 그 아래, 아니면 첫 마루 작업 공간 아래
      { label: tr('menu.closeWs'), accelerator: 'CmdOrCtrl+W', click: () => {
        if (!S.win || S.win.isDestroyed() || !S.win.isVisible()) return;
        if (wss.size === 0) S.win.hide(); else sendToRenderer('ui:close-request'); // 열린 창·메뉴가 있으면 렌더러가 그것부터 닫는다
      } },
      { type: 'separator' },
      { label: tr('menu.nextWs'), accelerator: 'CmdOrCtrl+Shift+]', click: () => activateOffset(1) },
      { label: tr('menu.prevWs'), accelerator: 'CmdOrCtrl+Shift+[', click: () => activateOffset(-1) },
      { label: tr('menu.spaceNext'), accelerator: 'CmdOrCtrl+Alt+Right', click: () => { showWindow(); sendToRenderer('ui:space-step', 1); } }, // 개인·회사 칸 옮기기(spaces)
      { label: tr('menu.spacePrev'), accelerator: 'CmdOrCtrl+Alt+Left', click: () => { showWindow(); sendToRenderer('ui:space-step', -1); } },
      { label: tr('menu.rail'), accelerator: 'CmdOrCtrl+\\', click: () => { sendToRenderer('ui:rail-toggle'); } }, // 작업 공간 띠 펼치기/접기(렌더러가 단추와 같은 처리)
      { type: 'separator' },
      ...goto,
    ] },
    { label: tr('menu.terminal'), submenu: [{
      label: tr('menu.restart'), accelerator: 'CmdOrCtrl+Shift+R',
      click: () => { restartActive(); },
    }, {
      label: tr('menu.rc'), // 단축키 없음
      click: () => { sendToRenderer('ui:rc-toggle'); }, // 렌더러가 단추와 같은 처리(열린 창·상세 화면 확인)를 거쳐 rc:toggle 을 부른다
    }] },
    { label: tr('set.title'), submenu: [{
      label: tr('menu.openSettings'), accelerator: 'CmdOrCtrl+,',
      click: () => { sendToRenderer('ui:open-settings'); },
    }, ...(ROOT ? [{ label: tr('menu.reset'), click: () => { sendToRenderer('ui:reset'); } }] : [])] },
    { role: 'window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }] },
  ]));
}
// 창 바탕색: style.css :root 의 --bg 와 같아야 한다(app/tests/*.js 가 같은지 검사한다)
// @MX:ANCHOR [ui-win-bg] 창 바탕색(--bg 와 같아야 한다)
// @MX:SPEC docs/specs/ui-theme.md
// @MX:WARN 이 값을 style.css 의 --bg 와 따로 바꾸지 않는다
// @MX:REASON 어긋나면 창을 열 때 바탕이 번쩍인다(시험이 비교한다)
const WIN_BG = '#0A0A0D';
// 화이트 모드의 창 바탕색: :root[data-theme="light"] 의 --bg 와 같아야 한다
const WIN_BG_LIGHT = '#FFFFFF';
ipcMain.on('win:theme', (e, mode) => {
  if (!SYS.fromMain(e) || (mode !== 'dark' && mode !== 'light')) return;
  if (S.win && !S.win.isDestroyed()) S.win.setBackgroundColor(mode === 'light' ? WIN_BG_LIGHT : WIN_BG);
});
// @MX:ANCHOR [ui-zoom] 앱 전체 글자 크기(화면 배율)를 읽고 적용하고 저장한다
// @MX:SPEC docs/specs/ui-theme.md
const uiZoomFile = () => path.join(app.getPath('userData'), 'ui-zoom.json');
let uiZoom = 0; // 0 = 아직 읽지 않음
function uiZoomNow() {
  if (!uiZoom) { let raw = ''; try { raw = fs.readFileSync(uiZoomFile(), 'utf8'); } catch { /* 처음 */ } uiZoom = L.uiZoomLoad(raw); }
  return uiZoom;
}
function uiZoomApply() {
  if (!S.win || S.win.isDestroyed()) return;
  S.win.webContents.setZoomFactor(uiZoomNow());
  if (DEV_W) return;
  const b = S.win.getBounds(); const area = screen.getDisplayMatching(b).workArea; const min = L.uiZoomMinSize(uiZoomNow(), area);
  S.win.setMinimumSize(min[0], min[1]);
  const to = L.uiZoomGrow(b, min, area); if (to) S.win.setBounds(to); // 최소 크기를 올려도 열린 창은 저절로 커지지 않는다
}
function uiZoomBy(dir) { uiZoomSet(L.uiZoomStep(uiZoomNow(), dir)); }
function uiZoomSet(z) { // 메뉴와 설정 창이 함께 쓴다. 단계에 있는 값만 받는다
  if (!L.UI_ZOOM_STEPS.includes(z) || z === uiZoomNow()) return;
  uiZoom = z; uiZoomApply(); sendToRenderer('ui:zoom', z); // 설정 창이 열려 있으면 고른 값을 맞춘다
  try { fs.writeFileSync(uiZoomFile(), JSON.stringify({ zoom: z })); } catch { /* 저장하지 못해도 이번 실행에는 적용된다 */ }
}
ipcMain.handle('ui-zoom:get', (e) => (SYS.fromMain(e) ? uiZoomNow() : null));
ipcMain.handle('ui-zoom:set', (e, z) => { if (!SYS.fromMain(e)) return null; uiZoomSet(z); return uiZoomNow(); });
// @MX:ANCHOR [shell-window] 창과 보안 옵션을 만들고 렌더러를 복구한다(닫기는 숨기기)
// @MX:SPEC docs/specs/app-shell.md
function createWindow() {
  S.win = new BrowserWindow({
    width: DEV_W || 1440, height: DEV_H || 900, minWidth: 900, minHeight: 560,
    backgroundColor: nativeTheme.shouldUseDarkColors ? WIN_BG : WIN_BG_LIGHT, title: tr('app.title'),
    webPreferences: {
      preload: path.join(APP_DIR, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      webSecurity: true, spellcheck: false, zoomFactor: uiZoomNow(),
    },
  });
  S.win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  try { S.win.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp'); } catch { /* 옛 Electron */ } // 앱은 WebRTC 를 쓰지 않는다. 위젯 프레임의 STUN 연결을 한 겹 더 막는다(widgets R6)
  S.win.webContents.on('will-navigate', (e) => e.preventDefault());
  S.win.webContents.on('will-redirect', (e) => e.preventDefault());
  // 하위 프레임(mermaid 그림 프레임)의 이동: 정확히 전용 주소일 때만 허용한다. 최상위 프레임은 위 will-navigate 가 맡는다
  S.win.webContents.on('will-frame-navigate', (e) => { if (e.isMainFrame) return; if (e.url !== 'maru-mm://frame/index.html' && e.url !== 'maru-mm://pdf/index.html' && e.url !== 'about:srcdoc' && !(L.widgetFrameKey(e.url) || {}).id) e.preventDefault(); else if (L.widgetFrameKey(e.url) && e.frame && L.widgetFrameKey(String(e.frame.url || ''))) e.preventDefault(); }); // about:srcdoc: 파일 미리보기의 html(sandbox iframe, app-shell R18). 그 안의 링크 이동은 막힌다
  S.win.webContents.on('will-attach-webview', (e) => e.preventDefault());
  S.win.webContents.on('dom-ready', uiZoomApply); // 다시 불러온 화면에도 같은 배율
  S.win.loadFile(path.join(APP_DIR, 'renderer', 'index.html'));
  // 화면(렌더러) 복구: pty 는 main 에 그대로 있으므로 다시 불러오기만 하면 된다. 다시 붙을 때 작업 공간 목록을 렌더러가 새로 요청하고,
  // 붙여넣기 모드(bracketed)는 main 이 가진 값을 쓴다. 1분에 3번을 넘게 죽으면 더는 자동으로 다시 불러오지 않는다.
  S.win.webContents.on('render-process-gone', (_e, d) => {
    if (!d || d.reason === 'clean-exit' || S.quitting) return;
    const now = Date.now(); S.reloads = S.reloads.filter((t) => now - t < 60000);
    DIAG.note('page-gone', null, d);
    if (S.reloads.length >= 3) { DIAG.note('page-dead'); DIAG.screenDead(); return; } // 더 불러오지 않고 안내 창을 띄운다(diag R7)
    S.reloads.push(now);
    try { if (S.win && !S.win.isDestroyed()) S.win.webContents.reload(); } catch { /* 무시 */ }
  });
  S.win.webContents.on('unresponsive', async () => {
    if (S.hangAsking || S.quitting) return;
    S.hangAsking = true; DIAG.note('page-hang');
    try {
      const ans = await box({ type: 'warning', buttons: [tr('dlg.hang.reload'), tr('dlg.hang.wait')], defaultId: 0, cancelId: 1, noLink: true, message: tr('dlg.hang.title'), detail: tr('dlg.hang.detail') });
      if (ans.response === 0 && S.win && !S.win.isDestroyed()) S.win.webContents.forcefullyCrashRenderer();
    } finally { S.hangAsking = false; }
  });
  // 닫기(빨간 버튼·⌘W)는 숨기기만 한다. pty 는 계속 돈다. 실제 종료는 ⌘Q·트레이 "종료"(before-quit)에서.
  S.win.on('close', (e) => { if (!S.quitting) { e.preventDefault(); S.win.hide(); } });
  S.win.on('focus', () => { try { CONN().connFocus(); } catch { /* 옮기지 못해도 카드는 그대로다 */ } });
  S.win.on('focus', clearUnread); // 창이 다시 포커스를 받으면 활성 작업 공간의 안 읽음을 끈다
  for (const ev of ['show', 'hide', 'minimize', 'restore']) S.win.on(ev, () => { try { ASK.askPoll(); } catch { /* 무시 */ } }); // 창이 숨거나 최소화되면 질문 카드의 askon 을 바로 지운다
  S.win.on('closed', () => { S.win = null; });
}

// 다른 파일이 쓰는 상수
Object.assign(module.exports, {
  resumeActive, REPORT_FLASH_MS, wsView, attention, box, profilePath, curLang, tr, wsCollapsed
});
