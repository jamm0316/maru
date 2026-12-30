'use strict';
// @MX:NOTE 메인 프로세스 조각: 상수, 작업 공간 표, 세션 파일, 캐시, 프로젝트·할 일, 스쿼드와 구획이 같이 쓰는 상태 객체 S. main.js 가 읽어 들인다(app/main/)
// @MX:SPEC docs/specs/app-shell.md
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { execFile } = require('child_process');
const L = require('../lib');
Object.assign(module.exports, {
  safeOwned, removeStateFile, ctxOf, gitOf, sessLive, sessPeek, sessView, talkSid, bumpReadStat, removeTalkFile, sessionHooked, readSubs, readSubList, readModelOf, readLiveReactOf, readSignalAtOf,
  readAgentState, wsState, pasteDirReady, pasteForget, pasteForgetWs, cleanOldStateFiles, cleanOldPastes, memDir, loadProjState, loadProjUi, recomputeProjects,
  fakeDayDetail, fakeMonthEvents, loadTodoDone, commitTodoDone, rememberMarks, readRegular, refresh, pythonBin, readSquadsNow, refreshSquads, claudeWrapper, userSkillsDir, spaceVarsOf,
  panels, viewSources, projSpaceOf, projStateFile, todoDoneFile
});

const APP_DIR = path.join(__dirname, '..'); // main.js 가 있는 app 폴더(조각 파일은 app/main/ 에 있다)
// 여러 구획이 같이 쓰는 최상위 상태. 속성 하나가 예전의 최상위 let 하나다.
const S = {
  updater: null, // 다른 모듈이 맡는 업데이트 계약. 없으면 '미설정'으로 취급
  homeNotice: null, // 'failed' | 'newer' | null (설정 화면 행과 상단 안내에 보인다)
  win: null,
  tray: null,
  reloads: [], screenDead: false,
  hangAsking: false,
  quitting: false,
  smokeOut: '',
  rendered: false,
  smokeDone: false,
  refreshed: false,
  activeId: null,
  screenLocked: false, // powerMonitor 의 lock-screen / unlock-screen 으로 추적한다
  cache: {
    status: null, todosRaw: [], todos: [], skills: [], notifs: [], battery: null, disk: null,
  },
  projState: {}, // 보이는 출처들의 프로젝트 상태를 합친 것(키마다 주인 칸 파일의 값). 쓰기는 주인 칸 파일 하나에만(commitProjState)
  projStateBy: {}, // { <칸>: 그 칸 data 의 project-state.json 내용 }
  projStateBad: new Set(), projUiBad: false, // 마지막에 읽지 못한 칸·파일(그동안 저장하지 않는다: 빈 값이 원래 내용을 덮지 않게)
  projUi: L.defaultProjectUi(), // 카테고리·프로젝트 순서, 접힘(data/project-ui.json). PERSIST 가 아니면 메모리에만 둔다
  todoDone: {}, // { <칸>: 그 칸 data 의 todo-done.txt 항목 배열 }. 항목의 주인 칸 파일에만 쓴다
  squads: [],
  picking: false,
  closing: false,
  quitAsking: false,
  restarting: false,
  profile: null, // 유효한 data/profile.json 이 있을 때만 객체
  claudeBin: undefined,
  cal: { pending: false, ok: false, events: [] },
  rem: { state: 'off', items: [] }, // 미리 알림(메모리에만): system.js readReminders
  finishNotice: null,
  openingTodo: false,
  approved: { auto: true, noticed: false, list: [] }, // 앱 소유 파일 하나가 확인을 건너뛰는 유일한 근거다(설정 auto 도 여기에 있다)
  consent: null, // { view, pending: { token, expiresAt, used }, resolve, timer }
  fakeConsent: false, // 시험 전용. '2' 는 요청한 팀이 설치돼 있지 않은 경우, '3' 은 설치된 팀이 하나도 없는 경우
  inboxSeenLoaded: false,
  squadAsking: false,
  setupState: null,
};
try { S.updater = require('../updater'); } catch { /* 미설정 */ }

// 소유자가 현재 사용자이고 group/other 쓰기 권한이 없어야 한다(저장소 스크립트를 실행하므로)
function safeOwned(st) { return st.uid === process.getuid() && (st.mode & 0o022) === 0; }
function isRepo(dir) {
  try {
    const d = fs.statSync(dir);
    const s = fs.statSync(path.join(dir, 'scripts', 'maru-status.sh'));
    const c = fs.statSync(path.join(dir, 'CLAUDE.md'));
    return d.isDirectory() && s.isFile() && c.isFile() && safeOwned(d) && safeOwned(s);
  } catch { return false; }
}
// 관리형 홈(~/.maru): 앱에 실려 온 payload 를 풀어 두는 곳. 개발 실행에서만 환경변수로 시험용 위치를 지정할 수 있다.
const absEnv = (k) => (!app.isPackaged && typeof process.env[k] === 'string' && path.isAbsolute(process.env[k]) ? path.normalize(process.env[k]) : null);
if (absEnv('MARU_APP_USERDATA')) app.setPath('userData', absEnv('MARU_APP_USERDATA')); // 시험 전용: 사용자 데이터 위치(패키징 빌드에서는 무시)
const MANAGED_HOME = absEnv('MARU_APP_MANAGED_HOME') || path.join(os.homedir(), '.maru');
const DEV_MANAGED = !!(absEnv('MARU_APP_MANAGED_HOME') && absEnv('MARU_APP_PAYLOAD')); // 개발 실행에서 payload 를 쓰려면 둘 다 필요(실제 ~/.maru 를 건드리지 않게)
const PAYLOAD_DIR = (DEV_MANAGED && absEnv('MARU_APP_PAYLOAD')) || path.join(process.resourcesPath || APP_DIR, 'payload');
const found = L.resolveRoot({
  env: process.env, home: os.homedir(), isPackaged: app.isPackaged, appDir: APP_DIR, managedHome: MANAGED_HOME,
  io: {
    readConfig: () => { const r = readRegular(path.join(os.homedir(), '.config', 'maru', 'root'), 4096, false); return r ? r.text : null; },
    isRepo,
    isManaged: (dir) => L.homeStatus(dir) === 'managed', // ~/.maru 는 마커가 있고 링크가 아니며 내 소유·쓰기 제한일 때만 채택
  },
});
// 관리형 홈: payload 버전과 다르면 조용히 다시 푼다(앱 자신의 코드). 홈이 앱보다 새것이면 건드리지 않고 알린다. 언어만 다르면 CLAUDE.md 만.
// 개발 checkout·~/maru 는 건드리지 않는다. 개발 실행에서는 MARU_APP_MANAGED_HOME 과 MARU_APP_PAYLOAD 가 둘 다 있을 때만.
if (found && found.source === 'managed' && (app.isPackaged || DEV_MANAGED)) {
  try {
    const mk = L.readMarker(found.root);
    const pf = L.loadProfile(path.join(found.root, 'data', 'profile.json'));
    const pv = L.readPayloadVersion(PAYLOAD_DIR);
    const act = pv ? L.managedAction(mk, pv, pf && pf.lang, L.readSyncing(found.root)) : 'none';
    let res = null;
    if (!pv) S.homeNotice = 'failed';
    else if (act === 'sync') res = L.syncPayload({ payloadDir: PAYLOAD_DIR, home: found.root, lang: pf ? pf.lang : L.defaultLang(app.getLocale()) });
    else if (act === 'lang') res = L.syncClaudeMd({ payloadDir: PAYLOAD_DIR, home: found.root, lang: pf.lang });
    else if (act === 'newer') S.homeNotice = 'newer';
    if (res && !res.ok) S.homeNotice = 'failed';
    if (S.homeNotice) L.appendSyncLog(found.root, 'sync ' + S.homeNotice + (res && res.reason ? ' ' + res.reason : (!pv ? ' payload-version' : '')));
    if (!S.homeNotice && L.readSyncing(found.root)) S.homeNotice = 'failed';
  } catch { S.homeNotice = 'failed'; }
}
const ROOT = found ? found.root : null; // null 이면 저장소를 못 찾은 것(패널 비움, 셸은 홈에서)
const MANAGED = !!(found && found.source === 'managed');
// 루트가 없는데 ~/.maru 가 마루가 만든 것이 아니거나 안전하지 않으면(덮어쓰지 않는다) 그 이유를 첫 설정 화면에 알린다
const HOME_BLOCK = !found ? ({ foreign: 'not-managed', symlink: 'home-symlink', owner: 'home-owner', mode: 'home-mode' })[L.homeStatus(MANAGED_HOME)] || null : null;
const SMOKE = process.env.MARU_APP_SMOKE === '1';
const REFRESH_MS = 30000;
const VERSION = app.getVersion();
const TEST_UI = !app.isPackaged && ['read', 'readrail', 'readwait', 'readkids', 'readfiles', 'setdiag', 'setconn', 'setbackup', 'setlearned', 'readsurfste', 'readsurfsteopen', 'readsurf', 'readsurftop', 'readsurfwx', 'readsurfpx', 'readmermaid', 'readmermaidbig', 'readbg', 'readempty', 'start', 'readcmd', 'readatt', 'readghost', 'readlive', 'readsurflive', 'readsask', 'readconn', 'readlivedone', 'readbusy', 'readqueue', 'readstop', 'readended', 'readfill', 'readpaste', 'readpasteopen', 'menu', 'readdrop', 'settings', 'update', 'project', 'party', 'squadnew', 'welcome', 'inbox', 'memory', 'memgraph', 'wslist', 'setup', 'day', 'readask', 'readasked', 'readhold', 'subnew', 'readmenu', 'readperm', 'readpermpart', 'readsurvey', 'wsdrag', 'memtoast', 'memupd', 'updcta', 'past', 'sched', 'schedcard', 'schedconsent', 'schededit', 'schededit-err', 'schedbrief', 'schedbrief-edit', 'schedbrief-consent', 'layout', 'widgets', 'widgetsappr', 'widgetgen', 'widgetgenapply', 'onboard', 'spaces', 'spacesme', 'spacesmenu', 'spacesreg', 'spacesmeet', 'spaceswarn', 'spacesread', 'spacesmeetread', 'spaceslogin', 'spacesrename', 'spacessame', 'tips', 'trick', 'recap', 'recappick', 'recapold', 'recapcta-make', 'recapcta-resume', 'recapcta-busy', 'recapcta-ready', 'recapcta-new', 'notices', 'noticespanel', 'noticesall', 'noticesprefs', 'noticesfilter', 'wsnotice', 'wsmenu', 'wsrename', 'hierarchy'].includes(process.env.MARU_APP_UI) ? process.env.MARU_APP_UI : null; // 시험 전용(패키징 빌드에서는 무시)
const FAKE_DAY = TEST_UI === 'day'; // 시험 전용: 지어낸 일지·회고·일정(디스크·osascript 없음)
const FAKE_HIER = TEST_UI === 'hierarchy' || TEST_UI === 'wsnotice' || TEST_UI === 'noticesfilter' || /^spaces/.test(TEST_UI || '') || TEST_UI === 'layout' || TEST_UI === 'wslist' || TEST_UI === 'subnew' || TEST_UI === 'wsmenu' || TEST_UI === 'wsrename' || TEST_UI === 'wsdrag'; // 시험 전용: 지어낸 작업 공간 계층(subnew 는 거기에 "하위 세션 열기" 창을, wsmenu 는 둘째 행의 우클릭 메뉴를, wsrename 은 둘째 행의 이름 편집을 연 채로 둔다, wsdrag 는 끌어 놓기 표시를 화면에 보인다)
const FAKE_RC = ['on', 'off', 'turning-on', 'turning-off', 'unknown'].includes(process.env.MARU_APP_RC || '') ? process.env.MARU_APP_RC : null; // 시험 전용: MARU_APP_UI=hierarchy 에서 모든 작업 공간의 원격 표시를 이 값으로 고정(화면 캡처용)
const FAKE_USAGE = !app.isPackaged && ['1', 'high'].includes(process.env.MARU_APP_USAGE || '') ? process.env.MARU_APP_USAGE : null; // 시험 전용: 하단 플랜 사용량 띠의 지어낸 값(1: 39%·45분 / 24%·4일, high: 96% / 83%). 패키징 빌드에서는 무시
const FAKE_PROJ = TEST_UI === 'project' || FAKE_DAY || TEST_UI === 'sched' || TEST_UI === 'schedcard' || TEST_UI === 'schedconsent' || TEST_UI === 'schededit' || TEST_UI === 'schededit-err' || /^schedbrief/.test(TEST_UI || '') || TEST_UI === 'widgets' || TEST_UI === 'widgetsappr' || /^widgetgen/.test(TEST_UI || ''); // 시험 전용: 프로젝트 목록도 지어낸 데이터(실제 data 를 읽지 않는다)
const FAKE_TALK = !app.isPackaged && (process.env.MARU_APP_TALK === '1' || TEST_UI === 'layout' || TEST_UI === 'widgets' || /^widgetgen/.test(TEST_UI || '') || TEST_UI === 'readfiles' || TEST_UI === 'readkids' || TEST_UI === 'readmermaid' || TEST_UI === 'readbg' || TEST_UI === 'readmermaidbig' || TEST_UI === 'readsurfste' || TEST_UI === 'readsurfsteopen' || TEST_UI === 'read' || TEST_UI === 'readrail' || TEST_UI === 'readwait' || TEST_UI === 'readsurf' || TEST_UI === 'readsurftop' || TEST_UI === 'readsurfwx' || TEST_UI === 'readsurfpx' || TEST_UI === 'readempty' || TEST_UI === 'readcmd' || TEST_UI === 'readatt' || TEST_UI === 'readghost' || TEST_UI === 'readlive' || (TEST_UI === 'readsurflive' || TEST_UI === 'readsask' || TEST_UI === 'readconn') || TEST_UI === 'readlivedone' || TEST_UI === 'readbusy' || TEST_UI === 'readqueue' || TEST_UI === 'readstop' || TEST_UI === 'readended' || TEST_UI === 'readfill' || TEST_UI === 'readhold' || TEST_UI === 'readpaste' || TEST_UI === 'readpasteopen' || TEST_UI === 'readdrop' || TEST_UI === 'readask' || TEST_UI === 'readasked' || TEST_UI === 'readmenu' || TEST_UI === 'readperm' || TEST_UI === 'readpermpart' || TEST_UI === 'readsurvey' || TEST_UI === 'spacesread' || TEST_UI === 'spacesmeetread'); // 시험 전용: 읽기 화면의 지어낸 대화(질문 3·답변 3). 읽기 화면 모드(MARU_APP_UI=read|readrail|readwait)는 변수 없이도 켠다. 패키징 빌드에서는 무시
const TEST_FX = !app.isPackaged && process.env.MARU_APP_FX === '1'; // 시험 전용: 가짜 작업 공간 3개(claude 대신 echo). 패키징 빌드에서는 무시
const PERSIST = !SMOKE && !TEST_FX && !FAKE_HIER && !FAKE_PROJ; // 작업 공간 목록을 data/workspaces.json 에 저장·복원할지
// 파티: 마루(지휘) + 저장소 .claude/agents/*.md 의 frontmatter(name, model). 읽기 실패·비면 기본 3개(lib.js)
const AGENT_FILE_MAX = 8192;
function readAgentParty() {
  if (!ROOT) return L.buildAgentParty([]);
  const dir = path.join(ROOT, '.claude', 'agents');
  const list = [];
  try {
    if (fs.lstatSync(dir).isSymbolicLink()) return L.buildAgentParty([]);
    for (const name of fs.readdirSync(dir).filter((n) => /^[A-Za-z0-9_-]{1,40}\.md$/.test(n)).sort()) {
      if (list.length >= L.PARTY_MAX) break;
      const r = readRegular(path.join(dir, name), AGENT_FILE_MAX, false); // 정규 파일만(심볼릭 링크 거부)
      const a = r ? L.parseAgentFile(r.text) : null;
      if (a) list.push(a);
    }
  } catch { /* 폴더 없음 */ }
  return L.buildAgentParty(list);
}
const partyCache = L.ttlCache(20000, readAgentParty);
function projectModel() { // 프로젝트 설정의 model(없으면 null)
  if (!ROOT) return null;
  const r = readRegular(path.join(ROOT, '.claude', 'settings.json'), 1 << 20, false);
  try { const m = r ? JSON.parse(r.text).model : null; return L.validModelId(m) ? m : null; } catch { return null; }
}


// ---- 작업 공간 표 ----  id(main 이 만든 임의 문자열) -> { id, cwd, title, term, sessionId, bracketed, seqTail, lastOutputAt, exited, unavailable, fx }
const wss = new Map();
const wsOf = (id) => L.lookupWs(wss, id); // 표에 없는·닫힌·이상한 id 는 null
// 화면 순서: 최상위는 만든 순서, 각 부모 바로 뒤에 하위 세션(만든 순서). ⌘숫자·트레이·저장 순서가 모두 이것을 따른다
const reportSum = new Map(); // 마루 작업 공간 id -> { count, items, lastAt } (읽지 않은 보고 요약; 2초마다 갱신)
const wsOrder = () => L.hierarchyOrder([...wss.values()]).map((x) => wss.get(x.id));
// 칸의 data 폴더: 개인(또는 모르는 칸)은 <저장소>/data, 회사 칸은 그 회사 data(회사 세션은 개인 data 를 못 쓴다). 찾을 수 없는 회사는
// 개인 폴더로 돌아가지 않고 쓰이지 않는 자리를 준다
function dataRootOf(space) {
  if (typeof space === 'string' && space.startsWith('company/') && L.validSpace(space)) {
    let cds = []; try { cds = require('./spaces').companyDataDirs(); } catch { cds = []; }
    const cd = cds.find((c) => c.space === space);
    return cd ? cd.data : path.join(ROOT, 'data', 'state', 'no-space', space.slice(8));
  }
  return path.join(ROOT, 'data');
}
// space 를 주면 그 칸의 폴더(작업 공간의 w.space). 안 주면 개인
const STATE_DIR = (space) => path.join(dataRootOf(space), 'state', 'app');
const PROMPT_DIR = (space) => path.join(STATE_DIR(space), 'prompts');
const REQUEST_DIR = () => path.join(ROOT, 'data', 'state', 'app', 'requests');
const stateFile = (w) => (ROOT && w.sessionId ? path.join(STATE_DIR(w.space), w.sessionId + '.json') : null);
function removeStateFile(w) { ASK.askCleanFiles(w); require('./connect-card').connDrop(w); w.lastTranscript = null; w.lastModel = null; w.hookModel = null; w.hooked = false; const f = stateFile(w); if (f) { try { fs.unlinkSync(f); } catch { /* 없음 */ } try { fs.unlinkSync(f.replace(/\.json$/, '.hooked')); } catch { /* 없음 */ } try { const sf = f.replace(/\.json$/, '.sess'); if (fs.lstatSync(sf).isFile()) fs.unlinkSync(sf); } catch { /* 없음 */ } try { const cf = f.replace(/\.json$/, '.ctx'); if (fs.lstatSync(cf).isFile()) fs.unlinkSync(cf); } catch { /* 없음 */ } try { const uf = f.replace(/\.json$/, '.surf.jsonl'); if (fs.lstatSync(uf).isFile()) fs.unlinkSync(uf); } catch { /* 없음 */ } } sessCache.delete(w.id); ctxCache.delete(w.id); gitCache.delete(w.id); ASK.askonDrop(w); w.askDone = []; w.sessSeenAt = null; w.sessSeenSid = null; w.sessSeenSrc = null; w.sessInN = null; clearSubs(w); } // 세션 시작 표지(.sess)도 함께 지운다(pty 를 새로 띄울 때·작업 공간을 닫을 때)
// 대화 기록 파일(<Claude 세션 id>.talk.jsonl; 훅이 훅 입력의 session_id 로 이름을 붙인다). 작업 공간을 닫을 때만 지운다(pty 다시 시작·앱 종료에서는 지우지 않는다: 같은 세션을 이어 열 수 있다). STATE_DIR 바로 아래의 일반 파일만
// 작업 공간의 현재 Claude 세션 값: 훅이 알려 준 uuid(상태 파일의 transcript; 훅이 파일 이름으로 쓰는 session_id 와 같은 값) 우선, 없으면 앱이 정한 claudeSid. /clear 로 세션이 바뀌면 값도 바뀐다
// ---- 세션 시작 표지(<앱이 터미널에 준 세션 값>.sess): 훅이 세션 시작·/clear·/compact 때 통째로 바꿔 쓴다. 내용은 믿지 않고 형식을 검사한다(L.sessParse) ----
const SESS_MAX_BYTES = 4096;
const sessFile = (w) => (ROOT && w.sessionId ? path.join(STATE_DIR(w.space), w.sessionId + '.sess') : null);
const sessCache = new Map(); // 작업 공간 id -> { file, mtime, size, sess }
const FAKE_SESS = !app.isPackaged && ['clear', 'compact', 'precompact'].includes(process.env.MARU_APP_SESS) ? process.env.MARU_APP_SESS : null; // 시험 전용: 표지가 있는 것처럼 화면만 그린다(디스크 없음)
function sessOf(w) {
  if (!w || !w.term) return null;
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return FAKE_SESS ? { at: Date.now(), sid: 'fake-session-0001', source: FAKE_SESS } : null; // 개발용·스모크 모드는 실제 디스크를 읽지 않는다
  const f = sessFile(w); if (!f) return null;
  let r = null;
  try {
    const dir = STATE_DIR(w.space); if (fs.lstatSync(dir).isSymbolicLink()) return null; // 폴더 확인
    const ls = fs.lstatSync(f);
    if (!ls.isFile() || ls.size < 1 || ls.size > SESS_MAX_BYTES) { sessCache.delete(w.id); return null; } // 보통 파일·크기 4KB 이하
    const c = sessCache.get(w.id);
    if (c && c.file === f && c.mtime === ls.mtimeMs && c.size === ls.size) return c.sess;
    const rr = readRegular(f, SESS_MAX_BYTES, false);
    r = rr && !rr.truncated ? L.sessParse(rr.text) : null;
    if (r) r = { ...r, mtimeMs: ls.mtimeMs }; // 표지 시각과 파일 mtime 이 어긋나면 L.sessAlive 가 버린다
    sessCache.set(w.id, { file: f, mtime: ls.mtimeMs, size: ls.size, sess: r });
  } catch { sessCache.delete(w.id); return null; }
  return r;
}
// ---- 컨텍스트 사용량(<앱이 터미널에 준 세션 값>.ctx): 상태줄 명령이 한 줄 JSON 으로 바꿔 쓴다. 내용은 믿지 않고 형식을 검사한다(L.ctxParse) ----
const ctxFile = (w) => (ROOT && w.sessionId ? path.join(STATE_DIR(w.space), w.sessionId + '.ctx') : null);
const ctxCache = new Map(); // 작업 공간 id -> { file, mtime, size, ctx }
const FAKE_CTX_ENV = process.env.MARU_APP_CTX !== undefined && process.env.MARU_APP_CTX.trim() !== '' ? Number(process.env.MARU_APP_CTX) : NaN;
function ctxOf(w) {
  if (!w || !w.term) return null;
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) { // 개발용·스모크 모드는 실제 디스크를 읽지 않는다. 읽기 화면 개발용 모드만 가짜 값을 준다
    if (!(TEST_UI && TEST_UI.startsWith('read'))) return null;
    const pct = !app.isPackaged && Number.isFinite(FAKE_CTX_ENV) && FAKE_CTX_ENV >= 0 && FAKE_CTX_ENV <= 100 ? FAKE_CTX_ENV : 42;
    return { at: Date.now(), pct, size: 1000000, tok: Math.round(pct * 10000) };
  }
  const f = ctxFile(w); if (!f) return null;
  let r = null;
  try {
    const dir = STATE_DIR(w.space); if (fs.lstatSync(dir).isSymbolicLink()) return null; // 폴더 확인
    const ls = fs.lstatSync(f);
    if (!ls.isFile() || ls.size < 1 || ls.size > SESS_MAX_BYTES) { ctxCache.delete(w.id); return null; } // 보통 파일·크기 4KB 이하
    const c = ctxCache.get(w.id);
    if (c && c.file === f && c.mtime === ls.mtimeMs && c.size === ls.size) return c.ctx;
    const rr = readRegular(f, SESS_MAX_BYTES, false);
    r = rr && !rr.truncated ? L.ctxParse(rr.text) : null;
    ctxCache.set(w.id, { file: f, mtime: ls.mtimeMs, size: ls.size, ctx: r });
  } catch { ctxCache.delete(w.id); return null; }
  return r;
}
// ---- 세션의 git 브랜치(읽기 화면 입력창 아래 표시): git 명령은 실행하지 않는다. 폴더에서 위로 올라가며(최대 12단계) .git 을 찾아 HEAD 한 줄만 읽는다. 작업 공간마다 캐시하고 폴더가 바뀌었거나 5초가 지났을 때만 다시 읽는다 ----
const gitCache = new Map(); // 작업 공간 id -> { dir, at, val }
function gitReadHead(startDir) { // -> { branch, worktree, detached } | null (읽기 오류는 모두 null)
  if (!L.validRecCwd(startDir)) return null;
  let dir = startDir;
  for (let i = 0; i <= L.GIT_UP_MAX; i++) {
    const dotGit = path.join(dir, '.git');
    let st = null; try { st = fs.lstatSync(dotGit); } catch { st = null; }
    if (st && st.isDirectory()) {
      const r = readRegular(path.join(dotGit, 'HEAD'), L.GIT_FILE_MAX, false);
      return r && !r.truncated ? L.gitRefLabel(L.gitHeadParse(r.text), '') : null;
    }
    if (st && st.isFile()) { // 워크트리: .git 파일의 gitdir 줄이 가리키는 폴더의 HEAD
      const p = readRegular(dotGit, L.GIT_FILE_MAX, false);
      const ptr = p && !p.truncated ? L.gitDirPointer(p.text) : null;
      if (!ptr) return null;
      const gd = path.isAbsolute(ptr) ? ptr : path.resolve(dir, ptr);
      const r = readRegular(path.join(gd, 'HEAD'), L.GIT_FILE_MAX, false);
      return r && !r.truncated ? L.gitRefLabel(L.gitHeadParse(r.text), path.basename(dir)) : null;
    }
    if (st) return null; // 링크 등 이상한 .git
    const up = path.dirname(dir); if (up === dir) return null;
    dir = up;
  }
  return null;
}
function gitOf(w) { // 렌더러에 줄 값 { branch, worktree, detached } | null
  if (!w || !w.term) return null;
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) { // 개발용·스모크 모드는 실제 디스크를 읽지 않는다. 읽기 화면 개발용 모드만 가짜 값을 준다
    return TEST_UI && TEST_UI.startsWith('read') ? { branch: 'feature/sample-branch', worktree: 'sample-wt', detached: false } : null;
  }
  const rec = readAgentState(w);
  const dir = rec && L.validRecCwd(rec.cwd) ? rec.cwd : w.cwd;
  const now = Date.now(); const c = gitCache.get(w.id);
  if (!L.gitCacheStale(c, dir, now)) return c.val;
  let val = null; try { val = gitReadHead(dir); } catch { val = null; }
  gitCache.set(w.id, { dir, at: now, val });
  return val;
}
// 살아 있는 표지(없으면 null): pty 시작보다 1초 넘게 앞서지 않고, 상태 기록이 없거나 표지가 상태 기록보다 뒤다. 표지를 처음 본 때(at 이 바뀔 때마다 한 번) 입력 횟수 기준값을 적는다
function sessLive(w) {
  const s = sessOf(w); if (!s) return null;
  const rec = readAgentState(w);
  const nowMs = Date.now();
  if (!L.sessAlive(s, rec ? rec.atMs : NaN, w.ptyStartAt, { now: nowMs })) return null;
  if (w.sessSeenAt !== s.at || w.sessSeenSid !== s.sid || w.sessSeenSrc !== s.source) { w.sessSeenAt = s.at; w.sessSeenSid = s.sid; w.sessSeenSrc = s.source; w.sessInN = L.sessBaseInN(s, w.ptyInAt, w.ptyInN, nowMs); notePrevOnClear(w, s); } // 기준 시각 = min(표지 시각, 처음 본 시각)
  return s;
}
// /clear 표지를 처음 본 때: 되돌아갈 옛 세션 id 를 적는다(읽기 화면의 「이전 대화 다시 열기」). 새 대화에 첫 글을 보내면 지금의 prevSid 규칙대로 버린다
function notePrevOnClear(w, s) {
  if (!WS.resumeActive() || !w.term) return;
  const old = L.clearPrevSid(s, OPEN.hookSessionUuid(w) || w.claudeSid);
  if (!old) return;
  let dec = null; try { dec = L.decideTodoOpen({ sid: old, cwd: w.cwd }, { projectsDir: OPEN.projectsDirs(w.space)[0], nowMs: Date.now(), uid: process.getuid(), force: true, workspaces: [], fs: OPEN.decisionFs }); } catch { dec = null; }
  if (!dec || dec.action !== 'resume') return; // 글을 한 번도 보내지 않은 세션에는 대화 기록이 없다: 다시 열 것이 없으므로 적지 않는다(ws:resume-prev 와 같은 판정)
  w.prevSid = old; w.prevClearSid = s.sid; WS.saveWsLater();
}
// sessLive 와 같은 판정이지만 기준값(sessSeen*·sessInN)을 쓰지 않는다: 목록 줄이 모든 작업 공간을 훑어도 보내기 판정의 입력을 바꾸지 않게 한다
function sessPeek(w) {
  const s = sessOf(w); if (!s) return null;
  const rec = readAgentState(w);
  return L.sessAlive(s, rec ? rec.atMs : NaN, w.ptyStartAt, { now: Date.now() }) ? s : null;
}
function sessView(w, now) { // 렌더러에 주는 표지: precompact 가 120초를 넘으면 압축이 실패한 것으로 보고 주지 않는다
  const s = sessLive(w); if (!s) return null;
  if (s.source === 'precompact' && !(now - s.at <= L.SESS_PRECOMPACT_MAX_MS)) return null;
  return { source: s.source, at: s.at };
}
function talkSid(w, peek) {
  const s = talkSidRaw(w, peek);
  if (s && w && typeof w.space === 'string' && w.space !== 'me' && sidSpaceCache.size < 512) sidSpaceCache.set(s, w.space); // 이 값으로 쓰는 훅 파일은 그 칸 state 폴더에 있다
  return s;
}
function talkSidRaw(w, peek) {
  const sl = peek ? sessPeek(w) : sessLive(w);// 표지가 살아 있으면 표지의 세션 값(/clear 뒤에 읽기 화면이 새 세션의 빈 기록을 읽는다). peek 는 목록 줄용(기준값을 쓰지 않는다)
  if (sl) return sl.sid;
  const h = OPEN.hookSessionUuid(w);
  if (L.isSessionId(h)) return h;
  return L.isSessionId(w.claudeSid) ? w.claudeSid : null;
}
// 세션 id 로 칸 state 폴더를 고른다(훅이 회사 칸 세션에서는 회사 data 에 쓴다). 작업 공간을 알면 space 를 직접 준다. 모르면 id 를 가진 작업 공간의 칸, 못 찾으면 개인
const sidSpaceCache = new Map();
function spaceOfSid(sid) {
  if (sidSpaceCache.has(sid)) return sidSpaceCache.get(sid);
  const list = [...wss.values()];
  const sp = L.spaceOfSid(list, sid, (w) => { try { return OPEN.hookSessionUuid(w); } catch { return null; } });
  if (sp !== 'me' && sidSpaceCache.size < 512) sidSpaceCache.set(sid, sp);
  return sp;
}
const stateDirOfSid = (sid, space) => STATE_DIR(space === undefined ? spaceOfSid(sid) : space);
const talkFileOf = (sid, space) => (ROOT && L.isSessionId(sid) ? path.join(stateDirOfSid(sid, space), sid + '.talk.jsonl') : null);
// 읽기 화면 사용 횟수(날짜별 켠 횟수·입력창으로 보낸 횟수만; 내용·세션·경로는 쓰지 않는다). 시험·스모크·가짜 데이터 모드에서는 쓰지 않는다. 쓰기 실패는 조용히 무시한다
const READ_STATS_FILE = 'read-stats.json'; // cleanOldStateFiles 가 지우지 않게 이 이름을 건너뛴다
function bumpReadStat(key) {
  if (!PERSIST || !ROOT || TEST_UI || FAKE_TALK) return;
  try {
    const f = path.join(STATE_DIR(), READ_STATS_FILE);
    L.readStatsSave(f, L.readStatsBump(L.readStatsLoad(f), L.readDayKey(new Date()), key, L.READ_STATS_KEEP_DAYS));
  } catch { /* 기능을 막지 않는다 */ }
}
const saskViewOf = (w) => (w.id === S.activeId && w.sask ? { id: w.sask.id, until: w.sask.until, s: w.sask.s, title: w.sask.title || '', parts: w.sask.parts.map((p) => ({ ...p, options: Array.isArray(p.options) ? p.options.slice() : undefined })) } : null); // 입력 부품 카드(live-surface R33): 활성 작업 공간만
const askViewOf = (w) => (w.id === S.activeId && w.ask ? L.askView(w.ask) : null);
const askLeftOf = (w) => w.id === S.activeId && !!w.askLeft && Date.now() / 1000 < w.askLeft.until; // 질문이 떠 있다가 그 작업 공간을 떠나거나 창이 숨어 카드가 사라졌다: 터미널에서 답하게 된다
const askedViewOf = (w) => (w.id === S.activeId && w.askedRec ? { id: w.askedRec.id, by: w.askedRec.by, state: w.askedRec.state, at: w.askedRec.at, answers: w.askedRec.answers.map((a) => ({ head: a.head, value: a.value })) } : null);
const talkCache = new Map(); // 작업 공간 id -> { sid, mtime, size, key, res }
// 활동 기록 파일(<세션 값>.act.jsonl; 한 턴의 도구 호출). 대화 기록 파일과 같은 폴더·같은 조건
const actFileOf = (sid, space) => (ROOT && L.isSessionId(sid) ? path.join(stateDirOfSid(sid, space), sid + '.act.jsonl') : null);
const actCache = new Map(); // 작업 공간 id -> { sid, mtime, size, key, res }
// sid: 닫기 직전(killPty 가 훅 상태를 지우기 전)에 구한 현재 세션 값. 이전 세션의 파일은 오래된 파일 정리가 지운다. 활동 기록 파일도 함께 지운다
function removeTalkFile(w, sid) {
  talkCache.delete(w.id); actCache.delete(w.id);
  const sp = w.space || 'me'; const act = actFileOf(sid, sp);
  for (const f of [talkFileOf(sid, sp), act, act && act.replace(/\.act\.jsonl$/, '.act.lock'), act && act.replace(/\.act\.jsonl$/, '.act-past.jsonl'), act && act.replace(/\.act\.jsonl$/, '.files.jsonl'), act && act.replace(/\.act\.jsonl$/, '.files.lock')]) { // 만든 파일 목록(.files.jsonl)과 그 잠금도 // 잠금 파일(훅이 만든다)도 함께 지운다
    if (!f) continue;
    try { if (fs.lstatSync(f).isFile()) fs.unlinkSync(f); } catch { /* 없음 */ }
  }
}
// 래퍼(maru-claude.sh)가 이 세션에 상태 훅을 붙였다는 표지(<id>.hooked, 일반 파일). 한 번 보면 그 세션 동안 기억한다(오래된 파일 정리가 표지를 지워도 유지)
function sessionHooked(w) {
  if (w.hooked) return true;
  const f = stateFile(w); if (!f) return false;
  try { if (fs.lstatSync(f.replace(/\.json$/, '.hooked')).isFile()) w.hooked = true; } catch { /* 없음 */ }
  return w.hooked === true;
}
// ---- 서브에이전트: <id>.subs/<agent_id> 파일 하나가 실행 중 하나(내용: agent_type). 정규 파일만, 최대 32개, 30분 넘으면 지운다 ----
const SUBS_MAX = 32; const SUBS_SCAN_MAX = 512; const SUBS_TTL_MS = 30 * 60 * 1000;
const subsDir = (w) => (ROOT && w.sessionId ? path.join(STATE_DIR(w.space), w.sessionId + '.subs') : null);
function clearSubs(w) {
  const d = subsDir(w); if (!d) return;
  try {
    if (!fs.lstatSync(d).isDirectory()) return; // 심볼릭 링크면 lstat 가 isDirectory false
    for (const n of fs.readdirSync(d)) { try { const f = path.join(d, n); if (fs.lstatSync(f).isFile()) fs.unlinkSync(f); } catch { /* 무시 */ } }
    fs.rmdirSync(d);
  } catch { /* 없음 */ }
}
function readSubs(w) { return L.summarizeSubs(readSubList(w).map((x) => x.type)); }
// 실행 중 서브에이전트 [{ id(agent_id), type, at(시작 = 파일 mtime, 밀리초) }]. readSubs 와 같은 거름(쉬는 세션·TTL·Esc 중단)
function readSubList(w) {
  const d = subsDir(w);
  if (!d || !w.term) return [];
  const st = wsState(w);
  if (!L.showSubs(readAgentState(w), st, Date.now(), SUBS_TTL_MS)) return []; // 세션이 쉬면 남은 것은 무시(단, 백그라운드 서브에이전트가 도는 중이면 idle 에도 보인다)
  const types = [];
  try {
    if (!fs.lstatSync(d).isDirectory()) return [];
    for (const n of fs.readdirSync(d).filter(L.validSubFileName).slice(0, SUBS_SCAN_MAX)) { // 전부 lstat 해 오래된 것을 지운 뒤에 32개로 자른다
      const f = path.join(d, n);
      try {
        const ls = fs.lstatSync(f);
        if (!ls.isFile()) continue;
        if (Date.now() - ls.mtimeMs > SUBS_TTL_MS) { fs.unlinkSync(f); continue; }
        if (w.subsCutoff && ls.mtimeMs <= w.subsCutoff) continue; // Esc 중단 전에 시작된 것: 끝났다고 본다(훅이 안 온다)
        const r = readRegular(f, 256, false);
        const t = r ? L.parseSubType(r.text) : null;
        if (t) types.push({ id: n, type: t, at: ls.mtimeMs });
      } catch { /* 무시 */ }
    }
  } catch { return []; }
  return types.slice(0, SUBS_MAX);
}
// ---- 마루(지휘) 모델: 상태 파일의 model -> transcript 마지막 assistant 항목 -> 프로젝트 설정 -> '—' ----
const TRANSCRIPT_TAIL = 256 * 1024;
const modelCache = new Map(); // 실제 경로 -> { mtimeMs, size, model }
// 작업 공간의 칸에 맞는 대화 기록 폴더 하나만 허용한다(개인 칸은 개인 계정 폴더, 회사 칸은 그 회사 claude/projects)
const projDirOf = (w) => path.join(require('./spaces').claudeDirFor(w && w.space), 'projects');
function transcriptModel(file, w) {
  try {
    const real = fs.realpathSync(file);
    if (!L.pathInside(real, fs.realpathSync(projDirOf(w))) || !real.endsWith('.jsonl')) return null;
    const st = fs.statSync(real);
    if (!st.isFile()) return null;
    const c = modelCache.get(real);
    if (c && c.mtimeMs === st.mtimeMs && c.size === st.size) return c.model;
    const r = readTail(real, TRANSCRIPT_TAIL); // 일반 파일만(O_NOFOLLOW), 끝 256KB
    const model = r ? L.parseTranscriptModel(r.text, r.truncated) : null;
    if (modelCache.size >= 50) modelCache.clear();
    modelCache.set(real, { mtimeMs: st.mtimeMs, size: st.size, model });
    return model;
  } catch { return null; }
}
function leadModel(w) {
  const rec = w ? readAgentState(w) : null;
  if (w && rec && rec.transcript) w.lastTranscript = rec.transcript; // 레코드에 없으면(훅 입력이 잘린 경우 등) 마지막 경로를 쓴다
  const tp = rec && rec.transcript ? rec.transcript : (w && w.lastTranscript);
  const id = (rec && rec.model) || (tp && transcriptModel(tp, w)) || null;
  if (w && id) w.lastModel = id; // 한 번도 못 읽었을 때만 프로젝트 설정값
  return L.shortModelName(id) || L.shortModelName(w && w.lastModel) || L.shortModelName(projectModel()) || '—';
}
// 답이 끝나기 전의 마루 반응(reading-view.md R42): 마지막 기록 항목이 질문이면 훅 기록이 가리키는 대화 기록(transcript) 꼬리에서 그 뒤의 반응 표지를 찾는다. 없으면 ''
const liveReactCache = new Map(); // 실제 경로 -> { mtimeMs, size, since, react }
function readLiveReactOf(w, sinceMs) {
  if (!w || !w.term || !Number.isFinite(sinceMs) || sinceMs <= 0) return '';
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return ''; // 개발용·스모크 모드는 디스크를 읽지 않는다
  try {
    const rec = readAgentState(w); const tp = rec && rec.transcript ? rec.transcript : null;
    if (!tp) return '';
    const real = fs.realpathSync(tp);
    if (!L.pathInside(real, fs.realpathSync(projDirOf(w))) || !real.endsWith('.jsonl')) return '';
    const st = fs.statSync(real);
    if (!st.isFile() || st.mtimeMs < sinceMs - 2000) return ''; // 질문 뒤로 바뀌지 않은 기록
    const c = liveReactCache.get(real);
    if (c && c.mtimeMs === st.mtimeMs && c.size === st.size && c.since === sinceMs) return c.react;
    const r = readTail(real, TRANSCRIPT_TAIL); // 일반 파일만(O_NOFOLLOW), 끝 256KB
    const react = r ? L.transcriptLiveReact(r.text, r.truncated, sinceMs) : '';
    if (liveReactCache.size >= 50) liveReactCache.clear();
    liveReactCache.set(real, { mtimeMs: st.mtimeMs, size: st.size, since: sinceMs, react });
    return react;
  } catch { return ''; }
}
// 작업 중 칸의 마지막 신호(reading-view.md R33): 훅 기록이 가리키는 대화 기록(transcript)의 mtime(ms). stat 만 하고 읽지 않는다. 모르면 0
function readSignalAtOf(w) {
  if (!w || !w.term) return 0;
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return 0; // 개발용·스모크 모드는 디스크를 읽지 않는다
  try {
    const rec = readAgentState(w); const tp = rec && rec.transcript ? rec.transcript : (w.lastTranscript || null);
    if (!tp) return 0;
    const projDir = projDirOf(w); const c = signalRealCache.get(w.id);
    let real;
    if (c && c.tp === tp && c.projDir === projDir) real = c.real; // 같은 경로면 realpath 를 다시 풀지 않는다(1초마다 두 번 하지 않게)
    else {
      real = fs.realpathSync(tp);
      if (!L.pathInside(real, fs.realpathSync(projDir)) || !real.endsWith('.jsonl')) { signalRealCache.delete(w.id); return 0; }
      signalRealCache.set(w.id, { tp, projDir, real });
    }
    const st = fs.statSync(real);
    return st.isFile() && Number.isFinite(st.mtimeMs) ? Math.floor(st.mtimeMs) : 0;
  } catch { signalRealCache.delete(w.id); return 0; } // 파일이 사라졌거나 못 읽으면 캐시를 버리고 다음에 다시 푼다
}
const signalRealCache = new Map(); // 작업 공간 id -> { tp, projDir, real }
// 읽기 화면의 모델 표시(reading-view.md R29): 훅 기록의 model 값 -> 훅 기록이 가리키는 대화 기록(transcript)의 마지막 답변 모델 순으로 쓴다. 실제 훅 기록(Stop·UserPromptSubmit)에는 model 이 없어 둘째 길이 주로 쓰인다. 프로젝트 설정값은 쓰지 않는다. 둘 다 없으면 이 pty 에서 마지막으로 본 값을 쓴다(pty 를 새로 띄우면 지운다)
function readModelOf(w) {
  if (!w || !w.term) return '';
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return TEST_UI && TEST_UI.startsWith('read') ? L.readModelLabel('claude-opus-5-5') : ''; // 개발용·스모크 모드는 디스크를 읽지 않는다. 읽기 화면 개발용 모드만 가짜 값을 준다
  try {
    const rec = readAgentState(w); const tp = rec && rec.transcript ? rec.transcript : null;
    const id = (rec && L.validModelId(rec.model) ? rec.model : null) || (tp ? transcriptModel(tp, w) : null);
    if (L.validModelId(id)) w.hookModel = id;
  } catch { /* 읽지 못하면 앞의 값 */ }
  return L.readModelLabel(w.hookModel);
}
// @MX:ANCHOR [shell-agent-state] 훅이 쓴 상태 파일을 읽는다
// @MX:SPEC docs/specs/app-shell.md
function readAgentState(w) {
  const f = stateFile(w);
  const r = f ? readRegular(f, 8192, false) : null; // 훅 기록(cwd 포함)이 들어가는 크기(lib.js AGENT_STATE_MAX 와 같다)
  return r ? L.clearedRec(L.refineAgentAt(L.parseAgentRecord(r.text), r.mtimeMs), sessOf(w), w.ptyStartAt, Date.now()) : null;
}
// busy | idle | waiting | none | pending(시작 전) | exited | unavailable(폴더 없음)
function wsState(w) {
  if (FAKE_HIER && w.fakeState) return w.fakeState; // 시험 전용: 가짜 상태
  if (w.unavailable) return 'unavailable';
  if (TEST_UI === 'party' && w.term) return 'busy'; // 시험 전용: 화면 확인용
  if (w.term) {
    const rec = readAgentState(w); const now = Date.now();
    if (L.escInterrupted(rec, w.escAt, now)) w.subsCutoff = w.escAt; // Esc 로 끊긴 턴의 서브에이전트 표시는 앱 화면에서만 지운다(파일은 그대로)
    return L.effectiveAgent(rec, now, w.lastOutputAt, undefined, w.escAt, w.staleRecAt);
  }
  return w.exited ? 'exited' : 'pending';
}
// ---- 읽기 화면 입력창의 붙여넣은 이미지: main 이 클립보드에서 직접 읽어 그 작업 공간 칸의 STATE_DIR(space)/paste/<hex>.png(사진처럼 크면 .jpg) 로 쓴다.
// 칸 폴더에 쓰는 까닭: 회사 세션은 개인 data 읽기가 막혀 있어(companySettingsMerge 의 deny) 개인 폴더의 그림 경로를 붙이면 이미지로 바뀌지 않는다. 렌더러는 경로를 모르고 표(token)만 가진다 ----
const PASTE_NAME_RE = /^[0-9a-f]{32}\.(?:png|jpg)$/;
// 받는 원본 바이트 상한. 요즘 사진·화면 캡처는 해상도가 높아 10MB 를 쉽게 넘는다. 저장할 때 줄여 다시 인코딩하므로(PASTE_OUT_MAX) 입구는 넉넉히 둔다
const PASTE_MAX_BYTES = 50 * 1024 * 1024; const PASTE_PER_WS = 12; // 한 번에 붙이는 수(READ_ATT_MAX)보다 조금 크게: 보내는 중인 표가 잠깐 겹친다
const pasteTokens = new Map(); // token -> { path(실제 파일 경로; 가짜 모드는 null), wsId, at }
const pasteDir = (space) => path.join(STATE_DIR(space), 'paste');
// 칸의 폴더를 준비한다(없으면 모드 700; 링크·폴더가 아니면 null). 경로 또는 null
function pasteDirReady(space) {
  if (!ROOT) return null;
  if (typeof space === 'string' && space.startsWith('company/')) { // 등록된 회사가 아니면 dataRootOf 가 개인 data 아래 자리를 준다: 회사 세션이 못 읽으니 저장하지 않는다
    let cds = []; try { cds = require('./spaces').companyDataDirs(); } catch { cds = []; }
    if (!cds.some((c) => c.space === space)) return null;
  }
  const d = pasteDir(space);
  try {
    fs.mkdirSync(STATE_DIR(space), { recursive: true, mode: 0o700 });
    let st = null; try { st = fs.lstatSync(d); } catch { /* 없음 */ }
    if (!st) { fs.mkdirSync(d, { mode: 0o700 }); st = fs.lstatSync(d); }
    return st.isDirectory() && !st.isSymbolicLink() ? d : null;
  } catch { return null; }
}
function pasteForget(token) { // 표를 버리고 파일을 지운다(링크는 지우지 않는다)
  const t = pasteTokens.get(token); pasteTokens.delete(token);
  if (t && t.path) { try { if (fs.lstatSync(t.path).isFile()) fs.unlinkSync(t.path); } catch { /* 이미 없음 */ } }
}
function pasteForgetWs(wsId) { for (const [k, v] of [...pasteTokens]) if (v.wsId === wsId) pasteForget(k); }
const STATE_MAX_AGE_MS = 24 * 3600 * 1000;
// 대화 기록은 더 오래 둔다: 앱이 이틀(48시간) 안의 세션을 이어 열 수 있으므로 그 사이에 지워지지 않게 72시간
const TALK_MAX_AGE_MS = 72 * 3600 * 1000;
// 오래된 상태 파일·임시 파일 정리(일반 파일만; 대화 기록은 TALK_MAX_AGE_MS, 나머지는 STATE_MAX_AGE_MS)
function cleanOldStateFiles() {
  if (!ROOT) return;
  const dir = STATE_DIR();
  try {
    if (fs.lstatSync(dir).isSymbolicLink()) return;
    for (const name of fs.readdirSync(dir)) {
      if (name === READ_STATS_FILE) continue; // 사용 횟수 파일은 날짜별 기록이라 나이로 지우지 않는다(60일은 bumpReadStat 이 자른다)
      if (name.endsWith('.askon') || name.endsWith('.saskon') || name.endsWith('.phone')) { ASK.askUnlinkFile(path.join(dir, name)); continue; } // 앱이 시작할 때 askon 은 전부 지운다(살아 있는 세션 것은 곧 다시 만든다). 일반 파일만
      if (!(name.startsWith('.') || name.includes('.ask.json.tmp.') || name.includes('.files.jsonl.tmp.') || name.includes('.act-past.jsonl.tmp.') || name.includes('.ask.ans.json.tmp') || name.endsWith('.json') || name.endsWith('.talk.jsonl') || name.endsWith('.act.jsonl') || name.endsWith('.act-past.jsonl') || name.endsWith('.act.lock') || name.endsWith('.files.jsonl') || name.endsWith('.files.lock') || name.endsWith('.subs') || name.endsWith('.hooked') || name.endsWith('.sess') || name.endsWith('.ctx') || name.endsWith('.surf.jsonl'))) continue;
      try { // 항목마다 따로 감싸 하나가 실패해도 나머지를 계속한다
        const f = path.join(dir, name);
        const st = fs.lstatSync(f);
        if (st.isDirectory() && name.endsWith('.subs') && Date.now() - st.mtimeMs > STATE_MAX_AGE_MS) { // 오래된 서브에이전트 폴더(안은 일반 파일만)
          for (const n of fs.readdirSync(f)) { try { const g = path.join(f, n); if (fs.lstatSync(g).isFile()) fs.unlinkSync(g); } catch { /* 무시 */ } }
          fs.rmdirSync(f); continue;
        }
        if (st.isFile() && Date.now() - st.mtimeMs > (name.endsWith('.talk.jsonl') || name.endsWith('.act.jsonl') || name.endsWith('.act-past.jsonl') || name.endsWith('.act.lock') || name.endsWith('.files.jsonl') || name.endsWith('.files.lock') ? TALK_MAX_AGE_MS : STATE_MAX_AGE_MS)) fs.unlinkSync(f);
      } catch { /* 이 항목만 건너뜀 */ }
    }
  } catch { /* 디렉터리 없음 */ }
  cleanOldPastes();
}
function cleanOldPastes() { // 붙여넣은 이미지: 이름이 <32자 hex>.png·.jpg 이고 24시간 넘은 일반 파일만(링크는 건드리지 않는다). 개인과 등록된 회사 칸 모두. 시작 때와 6시간마다
  if (!ROOT) return;
  let spaces = []; try { spaces = require('./spaces').companyDataDirs().map((c) => c.space); } catch { spaces = []; }
  for (const sp of [undefined, ...spaces]) {
    try {
      const pd = pasteDir(sp);
      const ps = fs.lstatSync(pd);
      if (ps.isDirectory() && !ps.isSymbolicLink()) {
        for (const name of fs.readdirSync(pd)) {
          if (!PASTE_NAME_RE.test(name)) continue;
          try { const f = path.join(pd, name); const st = fs.lstatSync(f); if (st.isFile() && Date.now() - st.mtimeMs > STATE_MAX_AGE_MS) fs.unlinkSync(f); } catch { /* 이 항목만 건너뜀 */ }
        }
      }
    } catch { /* 폴더 없음 */ }
  }
}
const INDEX_URL = pathToFileURL(path.join(APP_DIR, 'renderer', 'index.html')).href;
// 프로젝트·기억 캐시는 refresh() 가 통째로 바꾸는 cache 와 따로 둔다(예전에 cache = {...} 교체가 memMetasAt 을 지워 관련 기억이 항상 비던 회귀 방지)
const proj = { raw: { registry: [], entries: [] }, diaries: new Map(), owners: new Map(), list: [], view: { open: [], done: [], doneCount: 0, unsorted: [] } };
const memMetasCache = L.ttlCache(20000, () => { const md = memDir(); return md ? L.readMemoryMetas(md) : []; });

// ---- 프로젝트 추적(lib.js 의 순수 함수로 계산; 여기서는 파일 읽기·쓰기와 IPC 만) ----
const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
// 지금 칸이 보는 자료 출처(docs/specs/spaces.md 「소속과 원본」): 개인 칸은 개인 + active 회사들, 회사 칸은 그 회사 하나만(못 찾으면 []).
// -> [{ space, name, company, data, mem }]. 회사 칸에는 개인 경로가 들어가지 않는다
function viewSources(space) {
  const sp = require('./spaces');
  const cur = space === undefined ? sp.curSpace() : space;
  let r = null; try { r = sp.readSpaces(); } catch { r = null; }
  const scopes = L.viewSourceScopes(cur, r ? r.companies : []);
  let home = null; try { home = ROOT ? fs.realpathSync(ROOT) : null; } catch { home = null; }
  const out = [];
  for (const s of scopes) {
    if (s.space === 'me') {
      if (ROOT) out.push({ space: 'me', name: '', company: false, data: path.join(ROOT, 'data'), mem: memDir() });
      continue;
    }
    const p = home ? L.spacePaths({ root: sp.companyRoot(), slug: s.space.slice(8), maruHomeReal: home }) : null;
    if (p) out.push({ space: s.space, name: s.name, company: true, data: p.data, mem: p.mem });
  }
  return out;
}
const viewSourceOf = (space) => viewSources().find((x) => x.space === space) || null;
function projStateFile(space) { const s = viewSourceOf(space === undefined ? 'me' : space); return s ? path.join(s.data, 'project-state.json') : null; }
// 프로젝트(키)의 주인 칸. 모르면 개인
function projSpaceOf(key) { return (proj.owners && proj.owners.get(key)) || 'me'; }
const projUiFile = () => path.join(ROOT, 'data', 'project-ui.json');
let projUiLoaded = false;
function memDir() {
  if (!ROOT) return null;
  let real; try { real = fs.realpathSync(ROOT); } catch { return null; }
  return path.join(SYS.claudeDir(), 'projects', L.projectSlug(real), 'memory');
}
function loadProjState() {
  if (FAKE_PROJ) return;
  const by = {}; const bad = new Set();
  for (const src of viewSources()) {
    const f = path.join(src.data, 'project-state.json');
    const r = L.readProjectStateFile(f);
    if (r.status === 'error' || (r.status === 'corrupt' && !L.backupCorruptFile(f))) { // 망가진 파일은 .bak 으로 옮기고 새로 시작(workspaces.json 과 같다)
      bad.add(src.space); by[src.space] = S.projStateBy[src.space] || {}; continue; // 잠깐 못 읽었거나 옮기지 못함: 메모리 값을 두고, 다시 읽힐 때까지 저장하지 않는다(commitProjState)
    }
    by[src.space] = r.data;
  }
  S.projStateBy = by; S.projStateBad = bad;
  S.projState = L.mergeProjectStates(projParts(), proj.owners || new Map());
}
// 출처별 { space, name, company, registry, entries, todos, state }: 주인 칸 판정·합치기의 입력
function projParts() {
  const base = Array.isArray(proj.raw.parts) ? proj.raw.parts : [{ space: 'me', name: '', company: false, registry: proj.raw.registry, entries: proj.raw.entries }];
  return base.map((p) => ({ ...p, todos: S.cache.todos.filter((t) => (t.space || 'me') === p.space), state: S.projStateBy[p.space] }));
}
function loadProjUi() {
  if (!ROOT) return;
  const r = L.readProjectUiFile(projUiFile());
  const stuck = r.status === 'corrupt' && PERSIST && !L.backupCorruptFile(projUiFile()); // 시험·스모크 실행은 실제 data 를 건드리지 않는다
  S.projUiBad = r.status === 'error' || stuck; // 잠깐 못 읽음: 메모리 값을 두고, 다시 읽힐 때까지 저장하지 않는다(commitProjUi)
  if (S.projUiBad) return;
  S.projUi = r.data; // 없는 태그·키는 적용 때 무시되고(applyProjectUi), 다음 저장 때 사라진다(pruneProjectUi)
  projUiLoaded = true;
}
function recomputeProjects() {
  const parts = projParts();
  proj.owners = L.projectOwnerMap(parts);
  if (!FAKE_PROJ) S.projState = L.mergeProjectStates(parts, proj.owners);
  const nameOf = new Map(parts.filter((p) => p.company).map((p) => [p.space, p.name]));
  proj.list = L.buildProjects({ registry: proj.raw.registry, entries: proj.raw.entries, state: S.projState, todos: S.cache.todos, today: todayStr(), sorted: S.projUi.unsorted, picks: S.projUi.entrySort })
    .map((p) => { const sp = proj.owners.get(p.key) || 'me'; return { ...p, space: sp, ...(nameOf.has(sp) ? { spaceName: nameOf.get(sp) } : {}) }; });
  proj.view = { ...L.groupProjects(proj.list, S.projUi), collapsed: L.pruneProjectUi(S.projUi, proj.list).collapsed }; // 접힌 태그는 존재하는 것만 렌더러에 보낸다
  WS.syncMenu();
}
function readProjectsRaw() {
  const parts = []; const diaryParts = [];
  for (const src of viewSources()) { // 보이는 출처마다 읽어 합친다(회사 칸은 그 회사 하나)
    const reg = readHead(path.join(src.data, 'projects.txt'), L.PROJ_REG_MAX_BYTES);
    parts.push({ space: src.space, name: src.name, company: src.company, registry: reg ? L.parseProjectRegistry(reg.text, reg.truncated) : [], entries: src.mem ? L.readJournalEntries(src.mem) : [] });
    diaryParts.push({ company: src.company, name: src.name, diaries: src.mem ? L.readDiaries(src.mem) : new Map() }); // 하루 회고(셸이 쓴 diary/*.md, 읽기 전용): 일지와 같은 주기로만 읽는다
  }
  const seen = new Set(); const registry = [];
  for (const p of parts) for (const r of p.registry) if (!seen.has(r.key)) { seen.add(r.key); registry.push(r); } // 키가 겹치면 앞(개인) 것
  proj.raw = { registry, entries: L.mergeSourceEntries(parts.map((p) => p.entries)), parts };
  proj.diaries = L.mergeDiaries(diaryParts);
}
// ---- 시험 전용(MARU_APP_UI=project|day): 지어낸 중립 데이터. 디스크·캘린더를 읽지 않는다 ----
const fakeDayStr = (off) => { const d = new Date(); d.setDate(d.getDate() + off); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const FAKE_DAY_OFF = -1; // 하루 보기를 열어 둘 날(어제): 회고·일정·기록이 모두 있다
function fakeRefresh() {
  const E = [];
  const add = (off, time, kind, tag, slug, text) => E.push({ day: fakeDayStr(off), time, kind, importance: 5, tag, slug, text, seq: E.length });
  add(0, '09:10', 'done', 'garden', 'watering', 'Wired the reminder list to the plant detail screen');
  add(0, '11:40', 'todo', 'garden', 'watering', 'Add a seasonal interval for summer');
  add(-1, '09:30', 'done', 'garden', 'watering', 'Moved watering intervals into one shared table');
  add(-1, '10:05', 'decision', 'garden', 'watering', 'Keep intervals per plant, not per pot');
  add(-1, '14:20', 'done', 'recipes', 'site', 'Generated the first ten recipe pages');
  add(-1, '16:45', 'todo', 'recipes', 'site', 'Pick a typeface for the recipe titles');
  add(-1, '18:00', 'done', 'travel', null, 'Compared two autumn itineraries');
  add(-1, '19:10', 'done', '', null, 'Cleaned up the downloads folder');
  add(-2, '10:00', 'done', 'recipes', 'site', 'Wrote the import script for plain text recipes');
  add(-2, '12:00', 'done', 'garden', null, 'Measured soil moisture by hand'); // 분류 안 된 garden 기록(같은 카테고리의 프로젝트로 분류하기 화면 확인용)
  add(-3, '15:30', 'decision', 'recipes', 'site', 'Use a static generator, no server');
  add(-3, '16:10', 'done', 'travel', null, 'Listed trains for the autumn trip');
  add(-5, '09:00', 'done', 'garden', 'watering', 'Sketched the calendar-first home screen');
  add(-8, '13:00', 'done', 'garden', 'watering', 'Collected plant care notes into one file');
  add(-8, '17:30', 'done', 'notes', null, 'Reorganised the weekly review template');
  add(-12, '10:20', 'decision', 'garden', 'watering', 'Store intervals in days');
  add(-15, '11:00', 'done', 'recipes', 'site', 'Picked the page layout for recipes');
  add(-19, '09:40', 'done', 'travel', null, 'Made a packing checklist');
  add(-21, '14:00', 'done', 'garden', 'watering', 'Started the plant tracker prototype');
  const todos = L.parseTodos('garden/watering|8|Add a seasonal interval for summer|Continue the watering schedule work\ntravel|5|Book the train tickets|\nnotes|4|Tidy the weekly template|');
  S.cache = { status: null, todosRaw: todos, todos, skills: [], notifs: [], battery: null, disk: null };
  proj.raw = { registry: L.parseProjectRegistry('garden|watering|Watering reminders\nrecipes|site|Recipe site\ngarden|seed-log|Seed log\ntravel|packing|Packing checklist\n'), entries: E };
  proj.diaries = FAKE_DAY ? new Map([
    [fakeDayStr(-1), { title: 'A quiet day for the garden app', body: 'Most of the day went into the watering table. Moving the intervals into one place made the reminder code much shorter.\n\nIn the afternoon the recipe site got its first pages, and the typeface question is still open.' }],
    [fakeDayStr(-3), { title: 'Recipe site decisions', body: 'Settled on a static generator. No server to look after.' }],
    [fakeDayStr(-8), { title: 'Collecting notes', body: 'Gathered the plant care notes into a single file and tidied the weekly template.' }],
  ]) : new Map();
  S.projState = { 'garden/seed-log': { status: 'done', doneAt: fakeDayStr(-6) }, 'travel/packing': { status: 'done', doneAt: fakeDayStr(-19) } }; S.projUi = L.defaultProjectUi(); projUiLoaded = true; // 끝낸 프로젝트 둘(하나는 진행 중 카테고리와 같은 태그: 완료 목록 화면 확인용)
  recomputeProjects();
  S.refreshed = true;
}
// 시험 전용 가짜 상세(하루 보기): 가벼운 목록에 끝 시각·캘린더·장소·메모를 덧붙인다
function fakeDayDetail(day) {
  const ex = { 'Seed swap meetup': { endTime: '11:30', cal: 'Community', loc: 'Greenhouse hall, east entrance', notes: 'Bring labeled envelopes.\nSpare seed packets are welcome.\nTea provided.' }, 'Community garden day': { cal: 'Home' } };
  return (fakeMonthEvents(day.slice(0, 7))[day] || []).map((e) => ({ ...e, endDay: '', endTime: '', cal: '', loc: '', notes: '', ...(ex[e.title] || {}) }));
}
// 시험 전용 가짜 일정: 오늘 기준 며칠(그 달에 속하는 것만) + 다른 달에도 몇 개
function fakeMonthEvents(ym) {
  const out = {};
  const put = (day, allDay, time, title) => { if (day.startsWith(ym + '-')) (out[day] = out[day] || []).push({ allDay, time, title }); };
  put(fakeDayStr(-1), true, '', 'Community garden day'); put(fakeDayStr(-1), false, '10:30', 'Seed swap meetup');
  put(fakeDayStr(0), false, '15:00', 'Planning check-in'); put(fakeDayStr(2), false, '09:00', 'Farmers market'); put(fakeDayStr(7), true, '', 'Recipe photo shoot'); put(fakeDayStr(-6), false, '18:30', 'Cooking class');
  put(ym + '-05', false, '12:00', 'Lunch with a friend'); put(ym + '-24', true, '', 'Trip start');
  return out;
}
// main 이 가진 요약 목록에 있는 키만 인정한다(렌더러가 보낸 키는 이 목록과 대조)
const findProject = (key) => (typeof key === 'string' && key.length <= 40 ? proj.list.find((x) => x.key === key) || null : null);
const projectMetas = () => (FAKE_PROJ ? [] : memMetasCache.get()); // 시험용 가짜 데이터에서는 실제 기억 폴더를 읽지 않는다

// ---- 할 일 완료/안 함 표시(앱 소유 data/todo-done.txt; data/todos.txt 는 셸 소유라 건드리지 않는다) ----
const nowSec = () => Math.floor(Date.now() / 1000);
// 칸마다 그 칸 data 의 todo-done.txt 를 쓴다. 지금 칸이 보는 출처가 아니면 null(쓰지 않는다)
function todoDoneFile(space) { const s = viewSourceOf(space); return s ? path.join(s.data, 'todo-done.txt') : null; }
const todoDoneReady = () => viewSources().every((s) => Array.isArray(S.todoDone[s.space]));
function loadTodoDone() {
  if (!ROOT) return;
  const by = {};
  for (const src of viewSources()) {
    const f = path.join(src.data, 'todo-done.txt');
    const r = L.readTodoDoneFile(f);
    if (r.status === 'error') { by[src.space] = S.todoDone[src.space] || []; continue; } // EMFILE·EACCES 같은 일시 오류: 메모리 값을 그대로 두고 파일은 .bak 으로 치우지 않는다
    if (r.status === 'corrupt' && PERSIST) L.backupCorruptFile(f); // 시험·스모크 실행은 실제 data 를 건드리지 않는다
    by[src.space] = r.data;
  }
  S.todoDone = by;
}
function applyTodoFilter() {
  const parts = Array.isArray(S.cache.todoParts) ? S.cache.todoParts : [{ space: 'me', items: S.cache.todosRaw }];
  S.cache.todos = L.filterTodosBySource(parts, S.todoDone, nowSec(), L.filterTodos);
}
// 한 칸(항목의 주인)의 새 기록 목록을 쓰고(PERSIST 가 아니면 메모리에만) 화면용 목록·프로젝트 요약을 다시 만든다
function commitTodoDone(space, next) {
  const f = todoDoneFile(space);
  if (!f && (PERSIST || space !== 'me')) return false;
  if (PERSIST && (!ROOT || !L.saveTodoDone(f, next))) return false;
  S.todoDone = { ...S.todoDone, [space]: next }; applyTodoFilter(); recomputeProjects(); WS.refreshTray();
  return true;
}
const recentMarks = new Map(); // 되돌리기용: main 이 방금 쓴 줄만 기억한다(id -> { space(주인 칸), entries })
function rememberMarks(entries, space) {
  const id = crypto.randomBytes(8).toString('hex');
  if (recentMarks.size >= 20) recentMarks.delete(recentMarks.keys().next().value);
  recentMarks.set(id, { space: space || 'me', entries });
  return id;
}

// ---- 데이터 수집(고정 경로만) ----
function run(file, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: 10000, maxBuffer: 1 << 20, cwd: ROOT || os.homedir(), env: L.sanitizeHostEnv(process.env), ...opts }, (err, stdout) => {
      resolve(err ? null : String(stdout));
    });
  });
}

function readRegular(file, maxBytes, fromEnd) { return L.readRegular(file, maxBytes, fromEnd); } // 일반 파일만 읽는 공용 헬퍼(lib.js)
const readHead = (f, n) => readRegular(f, n, false);
const readTail = (f, n) => readRegular(f, n, true);

// 그 칸의 스킬 폴더(<칸 계정 폴더>/skills). space 를 안 주면 지금 칸. 회사 칸은 그 회사 claude 아래라 개인 ~/.claude 를 건드리지 않는다
function userSkillsDir(space) { const sp = require('./spaces'); return path.join(sp.claudeDirFor(space === undefined ? sp.curSpace() : space), 'skills'); }
// 그 칸의 자식 프로세스 환경 변수(SYS.childEnv 의 둘째 인자). 개인 칸은 {}(지금 그대로), 회사 칸은 그 회사 CLAUDE_CONFIG_DIR·MARU_DATA.
// 회사를 못 찾으면 개인으로 돌아가지 않고 쓰이지 않는 자리를 준다
function spaceVarsOf(space) {
  const sp = require('./spaces'); const s = space === undefined ? sp.curSpace() : space;
  if (!s || s === 'me') return {};
  const r = sp.envForSpace(s);
  if (r && r.ok && r.env) return r.env;
  return { MARU_SPACE: s, CLAUDE_CONFIG_DIR: sp.claudeDirFor(s), MARU_DATA: dataRootOf(s), MARU_SPACE_READS: '' };
}
function skillDirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() || d.isSymbolicLink())
      .map((d) => d.name);
  } catch { return []; }
}

// 오늘 할 일: 보이는 출처마다 todos.txt(없으면 suggestions.txt)를 읽고 항목에 주인 칸을 달아 합친다. 회사를 못 찾으면 [](개인 것으로 대신 보이지 않는다)
function readTodoParts() {
  return viewSources().map((src) => {
    const sug = readHead(path.join(src.data, 'suggestions.txt'), L.SUGGESTIONS_MAX_BYTES);
    const todoRes = readHead(path.join(src.data, 'todos.txt'), L.SUGGESTIONS_MAX_BYTES);
    return { space: src.space, items: L.annotateTodos(L.resolveTodos(todoRes, sug), src) }; // todos.txt 우선, 없거나 유효 항목이 없으면 suggestions.txt
  });
}
// 한 칸의 할 일만(폰의 먼저 말 걸기, mobile R27). 맥이 지금 보는 칸과 상관없이 그 칸의 원본을 읽고 완료·안 함을 거른다. suggestions.txt 로 채우지 않는다
function todosOf(space) {
  const src = viewSources(space).find((x) => x.space === space); if (!src) return [];
  const done = L.readTodoDoneFile(path.join(src.data, 'todo-done.txt'));
  return L.filterTodos(L.resolveTodos(readHead(path.join(src.data, 'todos.txt'), L.SUGGESTIONS_MAX_BYTES), null), done.status === 'error' ? S.todoDone[space] || [] : done.data, nowSec());
}
let refreshing = false;
async function refresh() {
  if (FAKE_PROJ) { fakeRefresh(); return; }
  if (refreshing || !ROOT) { if (!ROOT) S.refreshed = true; return; }
  refreshing = true;
  try {
    const [st, batt, df] = await Promise.all([
      run(path.join(ROOT, 'scripts', 'maru-status.sh'), ['--json', '--no-auth']),
      run('/usr/bin/pmset', ['-g', 'batt']),
      run('/bin/df', ['-k', '/']),
    ]);
    let status = null;
    try { status = st ? JSON.parse(st) : null; } catch { status = null; }

    const todoParts = readTodoParts(); // 회사 칸에는 개인 할 일이 들어오지 않는다(viewSources)
    const logs = ['dream', 'reflect'].map((k) => {
      const r = readTail(path.join(ROOT, 'data', 'logs', `${k}.log`), L.LOG_TAIL_BYTES);
      return r ? L.parseLogEvents(r.text, k, r.truncated) : [];
    });
    S.cache = {
      status,
      todoParts,
      todosRaw: todoParts.flatMap((p) => p.items), // 화면·번호·⌘목록은 출처마다 완료 표시를 걸러 낸 todos 를 쓴다
      todos: [],
      skills: L.mergeSkillNames(
        skillDirs(userSkillsDir()),
        skillDirs(path.join(ROOT, '.claude', 'skills')),
      ),
      notifs: L.mergeBriefing(logs, L.INBOX_NOTIF_MAX),
      battery: batt ? L.parseBattery(batt) : null,
      disk: df ? L.parseDiskFree(df) : null,
    };
    if (PERSIST || !todoDoneReady()) loadTodoDone(); // 시험·스모크에서는 처음(또는 새 출처가 보일 때) 한 번만 읽는다(메모리 변경을 덮지 않게)
    applyTodoFilter();
    loadProjState();
    if (PERSIST || !projUiLoaded) loadProjUi(); // 시험·스모크에서는 처음 한 번만 읽는다(메모리 변경을 덮지 않게)
    readProjectsRaw();
    recomputeProjects();
    if (PERSIST || !S.inboxSeenLoaded) INBOX.loadInboxSeen(); // 시험·스모크에서는 처음 한 번만 읽는다
    INBOX.checkSortAnswer(); // 마루가 쓴 분류 답이 있으면 반영(일지·레지스트리를 읽은 뒤)
    INBOX.autoSortTick(); // 새벽 정리 뒤 하루 한 번 분류 안 된 작업을 뒤에서 나눈다(첫 갱신을 마친 뒤부터)
    INBOX.refreshInbox(); // 기다리지 않는다(스쿼드 검증은 바뀐 제안에만 돌고 순서대로 하나씩)
    S.refreshed = true;
    WS.refreshTray();
  } finally { refreshing = false; }
}

// ---- 스쿼드: scripts/squads.py meta 한 줄 JSON 을 엄격 검증해 캐시한다. 실패·없음이면 빈 목록(앱은 그대로 동작) ----
const PY_CANDS = ['/Library/Developer/CommandLineTools/usr/bin/python3', '/opt/homebrew/bin/python3', '/usr/local/bin/python3']; // 저장소 스크립트(lib.sh)와 같은 도구 폴더 순서. /usr/bin/python3 셔임은 쓰지 않는다
function pythonBin() {
  for (const c of PY_CANDS) { try { fs.accessSync(c, fs.constants.X_OK); if (fs.statSync(c).isFile()) return c; } catch { /* 다음 후보 */ } }
  return null;
}
const fakeSquads = () => { const en = WS.curLang() === 'en'; return L.parseSquadMeta(JSON.stringify({ squads: [ // 시험 전용(MARU_APP_UI=party|squadnew, MARU_APP_CONSENT): 언어에 맞춘 지어낸 스쿼드
  { slug: 'dev', name: en ? 'Development' : '개발', description: '', source: 'builtin', lead: { agent: 'sq-dev-lead', model: 'sonnet' }, members: [
    { role: 'builder', agent: 'sq-dev-builder', model: 'sonnet' }, { role: 'tester', agent: 'sq-dev-tester', model: 'haiku' }, { role: 'reviewer', agent: 'sq-dev-reviewer', model: 'opus' }] },
  { slug: 'notes', name: en ? 'Writing' : '글쓰기', description: '', source: 'personal', lead: { agent: 'sq-notes-lead', model: 'inherit' }, members: [{ role: 'editor', agent: 'sq-notes-editor', model: 'sonnet' }] },
] })); };
let squadsBusy = false;
const FAKE_SQ_UI = TEST_UI === 'party' || TEST_UI === 'squadnew'; // 시험 전용: 지어낸 스쿼드(디스크를 읽지 않는다)
// 지금 설치돼 있는 유효한 스쿼드 목록을 squads.py meta 로 직접 읽는다(캐시 아님). 실패하면 빈 목록. 하위 세션 동의 창과 그 답의 검증에 쓴다
async function readSquadsNow() {
  if (FAKE_SQ_UI || S.fakeConsent) return fakeSquads();
  try {
    const script = ROOT ? path.join(ROOT, 'scripts', 'squads.py') : null;
    const py = script && SYS.isFileSafe(script) ? pythonBin() : null;
    const out = py ? await run(py, ['-I', script, 'meta'], { timeout: 3000, maxBuffer: L.SQUAD_META_MAX_BYTES, killSignal: 'SIGKILL', env: SYS.childEnv() }) : null;
    return out ? L.parseSquadMeta(out) : [];
  } catch { return []; }
}
async function refreshSquads() {
  if (squadsBusy || FAKE_SQ_UI) return;
  squadsBusy = true;
  try { S.squads = await readSquadsNow(); } finally { squadsBusy = false; }
}
// 작업 공간에서 claude 대신 실행할 래퍼: 저장소 scripts/maru-claude.sh 가 정규 실행 파일(링크 아님, 소유자·쓰기 권한 검사 통과)일 때만
// @MX:ANCHOR [shell-claude-wrapper] 실행기가 안전한 정규 파일일 때만 경로를 돌려준다
// @MX:SPEC docs/specs/app-shell.md
function claudeWrapper() {
  if (!ROOT || process.platform === 'win32') return null; // 래퍼는 bash 다: 윈도우에선 쓰지 않는다(platform R2)
  try {
    const f = path.join(ROOT, 'scripts', 'maru-claude.sh');
    const st = fs.lstatSync(f);
    if (!st.isFile() || !safeOwned(st)) return null;
    fs.accessSync(f, fs.constants.X_OK);
    return f;
  } catch { return null; }
}

// 플랜 사용량: 지금 칸 data 의 usage.json(scripts/usage-status.sh 가 칸마다 따로 쓴다. 회사 칸에는 회사 계정 값만, 없으면 null 이고 개인 값으로 대신하지 않는다). 파일 수정 시각이 바뀔 때만 다시 읽는다. 지어낸 값·시험·스모크에서는 실제 data 를 읽지 않는다.
let fakeUsage = null;
const usageCache = { file: '', mtime: -1, size: -1, val: null };
function readUsage() {
  if (FAKE_USAGE) {
    if (!fakeUsage) {
      const now = Math.floor(Date.now() / 1000);
      fakeUsage = FAKE_USAGE === 'high'
        ? { v: 1, at: now - 60, five_hour: { pct: 96, resets_at: now + 45 * 60 - 10 }, seven_day: { pct: 83, resets_at: now + 4 * 86400 + 3600 } }
        : { v: 1, at: now - 60, five_hour: { pct: 39, resets_at: now + 45 * 60 - 10 }, seven_day: { pct: 24, resets_at: now + 4 * 86400 + 3600 } };
    }
    return fakeUsage;
  }
  if (!ROOT || SMOKE || TEST_UI || TEST_FX || FAKE_PROJ) return null;
  try {
    const f = path.join(dataRootOf(require('./spaces').curSpace()), 'usage.json');
    const st = fs.lstatSync(f);
    if (!st.isFile()) return null;
    if (f !== usageCache.file || st.mtimeMs !== usageCache.mtime || st.size !== usageCache.size) {
      const r = readHead(f, L.USAGE_MAX_BYTES);
      usageCache.file = f; usageCache.mtime = st.mtimeMs; usageCache.size = st.size;
      usageCache.val = r ? L.parseUsage(r.text) : null;
    }
    return usageCache.val;
  } catch { usageCache.mtime = -1; return null; }
}

// 회사 칸의 로그인을 지웠을 때: 이전 계정의 사용량이 새 계정 값처럼 보이지 않게 그 회사 usage.json 만 지운다(다음 응답 때 다시 쓰인다)
function clearCompanyUsage(space) {
  if (typeof space !== 'string' || !space.startsWith('company/') || !ROOT) return;
  try { fs.unlinkSync(path.join(dataRootOf(space), 'usage.json')); } catch { /* 없음 */ }
}

// 레벨·「기억 N개」: 기억 보기와 같은 범위(어느 칸에서나 개인 + active 회사들). 20초 캐시. 시험 화면·읽기 실패는 status 의 값을 쓴다
const memCountCache = L.ttlCache(20000, () => {
  try {
    const sp = require('./spaces'); const r = sp.readSpaces(); let real; try { real = fs.realpathSync(ROOT); } catch { return null; }
    let n = 0;
    for (const s of L.memScopes(sp.curSpace(), r ? r.companies : [])) {
      const md = s.space === 'me' ? memDir() : path.join(sp.claudeDirFor(s.space), 'projects', L.projectSlug(real), 'memory');
      if (!md) continue;
      try { for (const e of fs.readdirSync(md, { withFileTypes: true })) if (e.isFile() && e.name.endsWith('.md') && e.name !== 'MEMORY.md' && !(s.space !== 'me' && e.name.startsWith('me--'))) n++; } catch { /* 폴더 없음 */ }
    }
    return n;
  } catch { return null; }
});
function memCountNow() { return memCountCache.get(); }
function partyView() {
  const lead = leadModel(wsOf(S.activeId));
  return [{ name: null, roleKey: 'lead', model: lead, lead: true }, ...partyCache.get().map((m) => (m.model === 'inherit' ? { ...m, model: lead } : m))];
}
function panels() {
  const st = S.cache.status || {};
  const party = partyView();
  const cnt = ROOT && !TEST_UI && !FAKE_PROJ ? memCountNow() : null;
  const lv = L.levelInfo(typeof cnt === 'number' ? cnt : typeof st.memoryFiles === 'number' ? st.memoryFiles : 0);
  return {
    rootMissing: !ROOT,
    rootName: ROOT ? path.basename(ROOT) : '-',
    level: lv,
    lastReflect: st.lastReflect || null,
    lastDream: st.lastDream || null,
    pendingSkillProposals: typeof st.pendingSkillProposals === 'number' ? st.pendingSkillProposals : 0,
    todos: S.cache.todos.map((t) => { if (t.space && t.space !== 'me') return t; const h = L.todoSrcHint(L.findTodoSrc(OPEN.srcCache.get(), t)); return h ? { ...t, src: h } : t; }), // src: 폴더 이름·시각만(경로 전체는 보내지 않는다)
    projects: proj.view, // 목록은 가볍게(요약만). 상세는 projects:detail 로 요청 시
    skills: S.cache.skills,
    inbox: INBOX.inboxView(),
    battery: S.cache.battery,
    disk: S.cache.disk,
    usage: readUsage(), // 플랜 사용량(없으면 null: 위젯에 값이 없다고 적는다). 남은 시간·경과는 렌더러가 지금 시각으로 계산한다
    party, // 기본 팀. name null = 앱 이름(i18n app.title)
    squads: L.squadView(FAKE_SQ_UI ? fakeSquads() : S.squads, party[0].model), // 스쿼드별 묶음(총괄 + 팀원)
    subs: TEST_UI === 'party' ? [{ type: 'worker', count: 2 }, { type: 'Explore', count: 1 }, { type: 'sq-dev-lead', count: 1 }, { type: 'sq-dev-builder', count: 2 }, { type: 'sq-ghost-lead', count: 1 }] : (wsOf(S.activeId) ? readSubs(wsOf(S.activeId)) : []),
    calendar: FAKE_DAY ? fakeMonthEvents(fakeDayStr(0).slice(0, 7))[fakeDayStr(0)].map((x) => ({ day: 'today', ...x })) : S.profile && S.profile.calendar && S.cal.ok ? require('./spaces').filterEvents(S.cal.events).items : [], // 칸별 목록으로 거른다 // 메모리에만 둔다(디스크·로그 금지)
    calendarNeedLists: !FAKE_DAY && !!(S.profile && S.profile.calendar) && require('./spaces').filterEvents([]).needLists,
    updateAvailable: TEST_UI === 'updcta' || SYS.upd.avail === true,
  };
}
// ---- 창 ----
const DEV_SIZE = !app.isPackaged && /^(\d{3,4})x(\d{3,4})$/.exec(process.env.MARU_APP_WINSIZE || ''); // 시험 전용: 화면 크기(예: 900x560)
const DEV_COLS = app.isPackaged ? null : L.parseColsEnv(process.env.MARU_APP_COLS); // 시험 전용: 시작 때 좌우 패널 너비(저장하지 않음). 패키징 빌드에서는 무시
const DEV_W = DEV_SIZE ? Number(DEV_SIZE[1]) : 0; const DEV_H = DEV_SIZE ? Number(DEV_SIZE[2]) : 0;

// 다른 파일이 쓰는 상수
Object.assign(module.exports, {
  todosOf,
  APP_DIR, S, MANAGED_HOME, PAYLOAD_DIR, found, ROOT, MANAGED, HOME_BLOCK, SMOKE, REFRESH_MS, VERSION, TEST_UI, FAKE_DAY, FAKE_HIER, FAKE_RC, FAKE_PROJ,
  FAKE_TALK, TEST_FX, PERSIST, wss, wsOf, reportSum, wsOrder, STATE_DIR, PROMPT_DIR, REQUEST_DIR, dataRootOf, clearCompanyUsage, spaceOfSid, stateDirOfSid, stateFile, sessCache, talkFileOf, askViewOf, saskViewOf, askLeftOf,
  askedViewOf, talkCache, actFileOf, actCache, SUBS_TTL_MS, PASTE_NAME_RE, PASTE_MAX_BYTES, PASTE_PER_WS, pasteTokens, pasteDir, INDEX_URL, proj,
  memMetasCache, todayStr, projUiFile, fakeDayStr, FAKE_DAY_OFF, findProject, projectMetas, nowSec, recentMarks, readHead, fakeSquads,
  FAKE_SQ_UI, DEV_COLS, DEV_W, DEV_H
});

// 다른 파일 가져오기: 위의 내보내기가 끝난 뒤에 읽는다(순환)
const ASK = require('./ask');
const WS = require('./workspaces');
const SYS = require('./system');
const OPEN = require('./open-past');
const INBOX = require('./inbox-setup');
