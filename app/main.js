'use strict';
// @MX:NOTE Electron 메인 프로세스: 창, pty, IPC, 파일 읽고 쓰기를 맡는다
// @MX:SPEC docs/specs/app-shell.md
const { app, BrowserWindow, ipcMain, Menu, Tray, nativeImage, powerMonitor, session, systemPreferences, shell, clipboard, dialog, protocol } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { execFile } = require('child_process');
const pty = require('node-pty');
const L = require('./lib');
const I18N = require('./i18n');
// 여러 구획이 같이 쓰는 최상위 상태. 속성 하나가 예전의 최상위 let 하나다.
const S = {
  updater: null, // 다른 모듈이 맡는 업데이트 계약. 없으면 '미설정'으로 취급
  homeNotice: null, // 'failed' | 'newer' | null (설정 화면 행과 상단 안내에 보인다)
  win: null,
  tray: null,
  reloads: [],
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
  projState: {},
  projUi: L.defaultProjectUi(), // 카테고리·프로젝트 순서, 접힘(data/project-ui.json). PERSIST 가 아니면 메모리에만 둔다
  todoDone: [],
  squads: [],
  picking: false,
  closing: false,
  quitAsking: false,
  restarting: false,
  profile: null, // 유효한 data/profile.json 이 있을 때만 객체
  claudeBin: undefined,
  cal: { pending: false, ok: false, events: [] },
  finishNotice: null,
  openingTodo: false,
  approved: { auto: true, noticed: false, list: [] }, // 앱 소유 파일 하나가 확인을 건너뛰는 유일한 근거다(설정 auto 도 여기에 있다)
  consent: null, // { view, pending: { token, expiresAt, used }, resolve, timer }
  fakeConsent: false, // 시험 전용. '2' 는 요청한 팀이 설치돼 있지 않은 경우, '3' 은 설치된 팀이 하나도 없는 경우
  inboxSeenLoaded: false,
  squadAsking: false,
  setupState: null,
};
try { S.updater = require('./updater'); } catch { /* 미설정 */ }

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
const PAYLOAD_DIR = (DEV_MANAGED && absEnv('MARU_APP_PAYLOAD')) || path.join(process.resourcesPath || __dirname, 'payload');
const found = L.resolveRoot({
  env: process.env, home: os.homedir(), isPackaged: app.isPackaged, appDir: __dirname, managedHome: MANAGED_HOME,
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
const TEST_UI = !app.isPackaged && ['read', 'readrail', 'readwait', 'readsurfste', 'readsurfsteopen', 'readsurf', 'readsurftop', 'readsurfwx', 'readsurfpx', 'readmermaid', 'readmermaidbig', 'readempty', 'readcmd', 'readatt', 'readghost', 'readlive', 'readlivedone', 'readbusy', 'readstop', 'readended', 'readfill', 'readpaste', 'readpasteopen', 'menu', 'readdrop', 'settings', 'update', 'project', 'party', 'squadnew', 'welcome', 'inbox', 'memory', 'memgraph', 'wslist', 'setup', 'day', 'readask', 'readasked', 'readhold', 'subnew', 'readmenu', 'readperm', 'readpermpart', 'readsurvey', 'wsdrag', 'memtoast', 'memupd', 'updcta', 'past', 'wsmenu', 'wsrename', 'hierarchy'].includes(process.env.MARU_APP_UI) ? process.env.MARU_APP_UI : null; // 시험 전용(패키징 빌드에서는 무시)
const FAKE_DAY = TEST_UI === 'day'; // 시험 전용: 지어낸 일지·회고·일정(디스크·osascript 없음)
const FAKE_HIER = TEST_UI === 'hierarchy' || TEST_UI === 'wslist' || TEST_UI === 'subnew' || TEST_UI === 'wsmenu' || TEST_UI === 'wsrename' || TEST_UI === 'wsdrag'; // 시험 전용: 지어낸 작업 공간 계층(subnew 는 거기에 "하위 세션 열기" 창을, wsmenu 는 둘째 행의 우클릭 메뉴를, wsrename 은 둘째 행의 이름 편집을 연 채로 둔다, wsdrag 는 끌어 놓기 표시를 화면에 보인다)
const FAKE_RC = ['on', 'off', 'turning-on', 'turning-off', 'unknown'].includes(process.env.MARU_APP_RC || '') ? process.env.MARU_APP_RC : null; // 시험 전용: MARU_APP_UI=hierarchy 에서 모든 작업 공간의 원격 표시를 이 값으로 고정(화면 캡처용)
const FAKE_USAGE = !app.isPackaged && ['1', 'high'].includes(process.env.MARU_APP_USAGE || '') ? process.env.MARU_APP_USAGE : null; // 시험 전용: 하단 플랜 사용량 띠의 지어낸 값(1: 39%·45분 / 24%·4일, high: 96% / 83%). 패키징 빌드에서는 무시
const FAKE_PROJ = TEST_UI === 'project' || FAKE_DAY; // 시험 전용: 프로젝트 목록도 지어낸 데이터(실제 data 를 읽지 않는다)
const FAKE_TALK = !app.isPackaged && (process.env.MARU_APP_TALK === '1' || TEST_UI === 'readmermaid' || TEST_UI === 'readmermaidbig' || TEST_UI === 'readsurfste' || TEST_UI === 'readsurfsteopen' || TEST_UI === 'read' || TEST_UI === 'readrail' || TEST_UI === 'readwait' || TEST_UI === 'readsurf' || TEST_UI === 'readsurftop' || TEST_UI === 'readsurfwx' || TEST_UI === 'readsurfpx' || TEST_UI === 'readempty' || TEST_UI === 'readcmd' || TEST_UI === 'readatt' || TEST_UI === 'readghost' || TEST_UI === 'readlive' || TEST_UI === 'readlivedone' || TEST_UI === 'readbusy' || TEST_UI === 'readstop' || TEST_UI === 'readended' || TEST_UI === 'readfill' || TEST_UI === 'readhold' || TEST_UI === 'readpaste' || TEST_UI === 'readpasteopen' || TEST_UI === 'readdrop' || TEST_UI === 'readask' || TEST_UI === 'readasked' || TEST_UI === 'readmenu' || TEST_UI === 'readperm' || TEST_UI === 'readpermpart' || TEST_UI === 'readsurvey'); // 시험 전용: 읽기 화면의 지어낸 대화(질문 3·답변 3). 읽기 화면 모드(MARU_APP_UI=read|readrail|readwait)는 변수 없이도 켠다. 패키징 빌드에서는 무시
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
const STATE_DIR = () => path.join(ROOT, 'data', 'state', 'app');
const PROMPT_DIR = () => path.join(ROOT, 'data', 'state', 'app', 'prompts');
const REQUEST_DIR = () => path.join(ROOT, 'data', 'state', 'app', 'requests');
const stateFile = (w) => (ROOT && w.sessionId ? path.join(STATE_DIR(), w.sessionId + '.json') : null);
function removeStateFile(w) { askCleanFiles(w); w.lastTranscript = null; w.lastModel = null; w.hookModel = null; w.hooked = false; const f = stateFile(w); if (f) { try { fs.unlinkSync(f); } catch { /* 없음 */ } try { fs.unlinkSync(f.replace(/\.json$/, '.hooked')); } catch { /* 없음 */ } try { const sf = f.replace(/\.json$/, '.sess'); if (fs.lstatSync(sf).isFile()) fs.unlinkSync(sf); } catch { /* 없음 */ } try { const cf = f.replace(/\.json$/, '.ctx'); if (fs.lstatSync(cf).isFile()) fs.unlinkSync(cf); } catch { /* 없음 */ } } sessCache.delete(w.id); ctxCache.delete(w.id); gitCache.delete(w.id); askonDrop(w); w.askDone = []; w.sessSeenAt = null; w.sessSeenSid = null; w.sessSeenSrc = null; w.sessInN = null; clearSubs(w); } // 세션 시작 표지(.sess)도 함께 지운다(pty 를 새로 띄울 때·작업 공간을 닫을 때)
// 대화 기록 파일(<Claude 세션 id>.talk.jsonl; 훅이 훅 입력의 session_id 로 이름을 붙인다). 작업 공간을 닫을 때만 지운다(pty 다시 시작·앱 종료에서는 지우지 않는다: 같은 세션을 이어 열 수 있다). STATE_DIR 바로 아래의 일반 파일만
// 작업 공간의 현재 Claude 세션 값: 훅이 알려 준 uuid(상태 파일의 transcript; 훅이 파일 이름으로 쓰는 session_id 와 같은 값) 우선, 없으면 앱이 정한 claudeSid. /clear 로 세션이 바뀌면 값도 바뀐다
// ---- 세션 시작 표지(<앱이 터미널에 준 세션 값>.sess): 훅이 세션 시작·/clear·/compact 때 통째로 바꿔 쓴다. 내용은 믿지 않고 형식을 검사한다(L.sessParse) ----
const SESS_MAX_BYTES = 4096;
const sessFile = (w) => (ROOT && w.sessionId ? path.join(STATE_DIR(), w.sessionId + '.sess') : null);
const sessCache = new Map(); // 작업 공간 id -> { file, mtime, size, sess }
const FAKE_SESS = !app.isPackaged && ['clear', 'compact', 'precompact'].includes(process.env.MARU_APP_SESS) ? process.env.MARU_APP_SESS : null; // 시험 전용: 표지가 있는 것처럼 화면만 그린다(디스크 없음)
function sessOf(w) {
  if (!w || !w.term) return null;
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return FAKE_SESS ? { at: Date.now(), sid: 'fake-session-0001', source: FAKE_SESS } : null; // 개발용·스모크 모드는 실제 디스크를 읽지 않는다
  const f = sessFile(w); if (!f) return null;
  let r = null;
  try {
    const dir = STATE_DIR(); if (fs.lstatSync(dir).isSymbolicLink()) return null; // 폴더 확인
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
const ctxFile = (w) => (ROOT && w.sessionId ? path.join(STATE_DIR(), w.sessionId + '.ctx') : null);
const ctxCache = new Map(); // 작업 공간 id -> { file, mtime, size, ctx }
const FAKE_CTX_ENV = process.env.MARU_APP_CTX !== undefined && process.env.MARU_APP_CTX.trim() !== '' ? Number(process.env.MARU_APP_CTX) : NaN;
function ctxOf(w) {
  if (!w || !w.term) return null;
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) { // 개발용·스모크 모드는 실제 디스크를 읽지 않는다. 읽기 화면 개발용 모드만 가짜 값을 준다
    if (!(TEST_UI && TEST_UI.startsWith('read'))) return null;
    const pct = !app.isPackaged && Number.isFinite(FAKE_CTX_ENV) && FAKE_CTX_ENV >= 0 && FAKE_CTX_ENV <= 100 ? FAKE_CTX_ENV : 42;
    return { at: Date.now(), pct, size: 1000000 };
  }
  const f = ctxFile(w); if (!f) return null;
  let r = null;
  try {
    const dir = STATE_DIR(); if (fs.lstatSync(dir).isSymbolicLink()) return null; // 폴더 확인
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
  if (!resumeActive() || !w.term) return;
  const old = L.clearPrevSid(s, hookSessionUuid(w) || w.claudeSid);
  if (!old) return;
  let dec = null; try { dec = L.decideTodoOpen({ sid: old, cwd: w.cwd }, { projectsDir: projectsDirs()[0], nowMs: Date.now(), uid: process.getuid(), force: true, workspaces: [], fs: decisionFs }); } catch { dec = null; }
  if (!dec || dec.action !== 'resume') return; // 글을 한 번도 보내지 않은 세션에는 대화 기록이 없다: 다시 열 것이 없으므로 적지 않는다(ws:resume-prev 와 같은 판정)
  w.prevSid = old; w.prevClearSid = s.sid; saveWsLater();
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
  const sl = peek ? sessPeek(w) : sessLive(w); // 표지가 살아 있으면 표지의 세션 값(/clear 뒤에 읽기 화면이 새 세션의 빈 기록을 읽는다). peek 는 목록 줄용(기준값을 쓰지 않는다)
  if (sl) return sl.sid;
  const h = hookSessionUuid(w);
  if (L.isSessionId(h)) return h;
  return L.isSessionId(w.claudeSid) ? w.claudeSid : null;
}
const talkFileOf = (sid) => (ROOT && L.isSessionId(sid) ? path.join(STATE_DIR(), sid + '.talk.jsonl') : null);
// 읽기 화면 사용 횟수(날짜별 켠 횟수·입력창으로 보낸 횟수만; 내용·세션·경로는 쓰지 않는다). 시험·스모크·가짜 데이터 모드에서는 쓰지 않는다. 쓰기 실패는 조용히 무시한다
const READ_STATS_FILE = 'read-stats.json'; // cleanOldStateFiles 가 지우지 않게 이 이름을 건너뛴다
function bumpReadStat(key) {
  if (!PERSIST || !ROOT || TEST_UI || FAKE_TALK) return;
  try {
    const f = path.join(STATE_DIR(), READ_STATS_FILE);
    L.readStatsSave(f, L.readStatsBump(L.readStatsLoad(f), L.readDayKey(new Date()), key, L.READ_STATS_KEEP_DAYS));
  } catch { /* 기능을 막지 않는다 */ }
}
// ---- 읽기 화면 질문 카드(AskUserQuestion) ----
// 훅(scripts/ask-hook.sh)이 <세션 id>.ask.json 에 질문을 쓰고, 앱이 <세션 id>.ask.ans.json 에 사용자가 고른 답을 쓴다. 터미널에는 아무것도 쓰지 않는다.
// <세션 id>.askon 은 "사용자가 지금 이 세션의 읽기 화면을 볼 수 있다"는 빈 표지다(10초마다 mtime 갱신; 훅은 30초 안일 때만 질문을 넘긴다). 조건은 L.askWantOn: 읽기 화면이 켜져 있고·앱 창이 보이고(숨김·최소화 아님)·화면이 잠겨 있지 않고·pty 가 살아 있다. 깨지면 바로 지운다. 활성 작업 공간이 아니어도 둔다: 다른 작업 공간을 보는 동안 나온 질문은 훅이 맡아 두고 목록에 확인 필요로 보이며, 그 작업 공간을 열면 카드가 뜬다.
// 약속 v2: 요청 <sid>.ask.json 은 훅이 쓰고(pid 포함), 답 <sid>.ask.ans.json 은 앱이 쓴다(RSA 서명 포함). 서명 개인키는 이 프로세스의 메모리에만 있고, 공개키 n 만 pty 환경 변수 MARU_ASK_PUB 로 나간다.
// 앱은 답을 스스로 만들지 않는다: 기본 선택·시간 초과 자동 답·이전 답 재사용이 없다. 예외는 action:"terminal"(답이 아니라 "터미널로 물러나라"는 신호)뿐이다. action:"chat" 은 사용자가 카드에서 누른 「더 대화하기」이며 앱이 스스로 만들지 않는다. 권한 확인(도구 실행 허락)과 관련된 파일에는 반응하지 않는다.
const ASKON_MS = 10000; const ASK_DONE_MAX = 8; const ASKED_SHOW_MS = 120000; const ASK_REQ_IDENT_MAX = 1 << 20;
let askKeys = null; // { publicKey, privateKey }: 앱이 시작할 때 만든다. 어디에도 쓰지 않고 내보내지 않는다
// @MX:ANCHOR [ask-keypair] 메모리 안에만 두는 RSA 키 쌍을 만든다
// @MX:SPEC docs/specs/ask-hook.md
// @MX:WARN 개인키를 파일, 환경 변수, 로그로 내보내지 않는다
// @MX:REASON 개인키가 밖으로 나가면 서명이 의미를 잃는다
function askKeyPair() { if (!askKeys) askKeys = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicExponent: 65537 }); return askKeys; }
function askPubHexNow() { try { return L.askPubHex(askKeyPair().publicKey.export({ format: 'jwk' })); } catch { return ''; } }
function askSign(text) { try { return crypto.sign('sha256', Buffer.from(text, 'utf8'), { key: askKeyPair().privateKey, padding: crypto.constants.RSA_PKCS1_PADDING }).toString('hex'); } catch { return ''; } }
const askWinVisible = () => !!S.win && !S.win.isDestroyed() && S.win.isVisible() && !S.win.isMinimized();
function askPsPpid(pid) { // execFile(셸 없음, 인자 배열, 1초 한도)로 부모 pid 를 읽는다. 실패하면 null
  return new Promise((resolve) => {
    try {
      execFile('/bin/ps', ['-o', 'ppid=', '-p', String(pid)], { timeout: 1000, maxBuffer: 4096, windowsHide: true, env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' } }, (err, out) => {
        if (err) return resolve(null);
        const t = String(out).trim(); resolve(/^\d{1,10}$/.test(t) ? Number(t) : null);
      });
    } catch { resolve(null); }
  });
}
// @MX:WARN 셸 없이 인자 배열로 ps 를 부르는 방식을 지킨다
// @MX:REASON 이 조상 확인이 가짜 요청을 막는다
async function askAncestorWalk(pid, target) { // pid 에서 부모를 따라 올라가 target(그 작업 공간의 pty pid)에 닿으면 true. 최대 L.ASK_ANCESTOR_MAX 번
  if (!Number.isSafeInteger(pid) || pid <= 1 || !Number.isSafeInteger(target) || target <= 1) return false;
  let cur = pid;
  for (let i = 0; i < L.ASK_ANCESTOR_MAX; i++) {
    const p = await askPsPpid(cur); const r = L.askAncestorStep(p, target);
    if (r === 'ok') return true;
    if (r === 'fail') return false;
    cur = p;
  }
  return false;
}
function askVerifyOf(w, id, pid) { // 요청(id+pid)마다 한 번만 확인해 기억한다: 'ok' | 'bad' | 'pending'. 끝나기 전에는 카드를 그리지 않는다
  const m = w.askVerify instanceof Map ? w.askVerify : (w.askVerify = new Map());
  const key = id + ':' + pid; const target = w.term ? w.term.pid : 0;
  const e = m.get(key);
  if (e && e.target === target) return e.state;
  const rec = { target, state: 'pending' }; m.set(key, rec);
  while (m.size > 16) m.delete(m.keys().next().value);
  askAncestorWalk(pid, target).then((ok) => { rec.state = ok ? 'ok' : 'bad'; askPoll(); }, () => { rec.state = 'bad'; });
  return 'pending';
}
const ASK_FAKE = () => !!(SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK || FAKE_HIER); // 시험·스모크·가짜 데이터 모드: 실제 상태 폴더에 쓰지도 읽지도 않는다
const askFileOf = (sid, ext) => (ROOT && L.isSessionId(sid) ? path.join(STATE_DIR(), sid + ext) : null);
const askDoneOf = (w) => (Array.isArray(w.askDone) ? w.askDone : (w.askDone = []));
function askDirReady() { // 상태 폴더가 링크가 아닌 폴더인가(없으면 모드 700 으로 만든다)
  if (!ROOT) return false;
  try { fs.mkdirSync(STATE_DIR(), { recursive: true, mode: 0o700 }); const st = fs.lstatSync(STATE_DIR()); return st.isDirectory() && !st.isSymbolicLink(); } catch { return false; }
}
function askUnlinkFile(f) { if (!f) return; try { if (fs.lstatSync(f).isFile()) fs.unlinkSync(f); } catch { /* 없음 */ } } // 일반 파일만 지운다(링크·폴더는 건드리지 않는다)
function askonDrop(w, keepRec) { // askon 을 지우고 이 작업 공간의 질문 상태를 비운다(askDone 은 남긴다: 같은 요청이 다시 보여도 두 번 답하지 않는다). keepRec: 답한 기록(askedRec)은 남긴다
  const f = w.askonFile; w.askonFile = null; w.askonAt = 0; w.ask = null; w.askCache = null; w.askBad = null; if (!keepRec) w.askedRec = null;
  askUnlinkFile(f);
}
function askCleanFiles(w) { // pty 가 끝나거나 새로 뜰 때: 그 세션의 요청·답 파일을 일반 파일일 때만 지운다
  const sids = new Set();
  if (L.isSessionId(w.askSid)) sids.add(w.askSid);
  try { const s = talkSid(w); if (L.isSessionId(s)) sids.add(s); } catch { /* 세션 값을 모른다 */ }
  for (const s of sids) { askUnlinkFile(askFileOf(s, '.ask.json')); askUnlinkFile(askFileOf(s, '.ask.ans.json')); }
  w.askSid = null; w.askVerify = null; w.askLeft = null;
}
// @MX:ANCHOR [ask-askon] askon 을 만들고 10초마다 갱신한다
// @MX:SPEC docs/specs/ask-hook.md
function askonKeep(w, sid, nowMs) { // askon 을 만들고 10초마다 mtime 을 갱신한다. 만들 수 없으면(링크·폴더가 자리에 있다 등) false
  const f = askFileOf(sid, '.askon'); if (!f) return false;
  if (w.askonFile && w.askonFile !== f) { askUnlinkFile(w.askonFile); w.askonFile = null; w.ask = null; w.askCache = null; w.askBad = null; w.askedRec = null; } // 세션 id 가 바뀌었다
  w.askSid = sid;
  if (w.askonFile === f && nowMs - w.askonAt < ASKON_MS) return true;
  if (!askDirReady()) return false;
  try {
    let st = null; try { st = fs.lstatSync(f); } catch { /* 없음 */ }
    if (!st) fs.writeFileSync(f, '', { mode: 0o600, flag: 'wx' });
    else if (st.isFile()) { const t = new Date(); fs.utimesSync(f, t, t); } else return false;
  } catch { return false; }
  w.askonFile = f; w.askonAt = nowMs; return true;
}
// @MX:ANCHOR [ask-read-req] 요청 파일을 읽어 검증하고 캐시한다
// @MX:SPEC docs/specs/ask-hook.md
function askReadReq(w, sid, nowSec) { // <sid>.ask.json 을 검증해 읽는다. 살아 있는 요청이 아니면 null. 같은 파일(mtime·크기)은 다시 파싱하지 않는다
  const f = askFileOf(sid, '.ask.json'); if (!f) return null;
  let ls = null;
  w.askBad = null; // 받지 않은 요청의 { id, pid }(있으면 pid 확인 뒤 terminal 답으로 훅을 물러나게 한다)
  try { const dir = fs.lstatSync(STATE_DIR()); if (dir.isSymbolicLink()) return null; ls = fs.lstatSync(f); } catch { w.askCache = null; return null; }
  if (!ls.isFile() || ls.size < 2 || ls.size > ASK_REQ_IDENT_MAX || (typeof process.getuid === 'function' && ls.uid !== process.getuid())) { w.askCache = null; return null; }
  let parsed; let ident = null;
  const c = w.askCache;
  if (c && c.sid === sid && c.mtime === ls.mtimeMs && c.size === ls.size) { parsed = c.parsed; ident = c.ident; }
  else {
    const big = ls.size > L.ASK_REQ_MAX_BYTES; // 64KB 를 넘으면 받지 않는다. id 만 읽어 둔다(1MB 까지)
    const rr = readRegular(f, big ? ASK_REQ_IDENT_MAX : L.ASK_REQ_MAX_BYTES, false);
    parsed = rr && !rr.truncated && !big ? L.askParseRequest(rr.text, 0) : { ok: false, reason: 'invalid' }; // 시간 판정은 아래에서 따로 한다(캐시가 시간에 묶이지 않게)
    ident = !parsed.ok && rr && !rr.truncated ? L.askRequestIdent(rr.text) : null;
    w.askCache = { sid, mtime: ls.mtimeMs, size: ls.size, parsed, ident };
  }
  if (!parsed.ok) { w.askBad = ident; return null; }
  if (!(parsed.req.until > nowSec)) return null;
  return parsed.req;
}
function askReqFileExists(sid) { // 요청 파일이 아직 자리에 있는가(내용과 무관)
  const f = askFileOf(sid, '.ask.json'); if (!f) return false;
  try { fs.lstatSync(f); return true; } catch { return false; }
}
// @MX:ANCHOR [ask-write-ans] 답 파일을 임시 파일과 rename 으로 쓴다
// @MX:SPEC docs/specs/ask-hook.md
function askWriteAns(sid, text) { // 임시 파일 + rename, 모드 600. 자리에 링크·폴더가 있으면 쓰지 않는다
  const f = askFileOf(sid, '.ask.ans.json'); if (!f || !askDirReady()) return false;
  const tmp = path.join(STATE_DIR(), '.ask.ans.' + crypto.randomBytes(6).toString('hex') + '.tmp');
  try {
    let st = null; try { st = fs.lstatSync(f); } catch { /* 없음 */ }
    if (st && !st.isFile()) return false;
    fs.writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, f);
    return true;
  } catch { askUnlinkFile(tmp); return false; }
}
function askFakeReq(w) { // 시험 전용(MARU_APP_UI=readask): 지어낸 요청(디스크 없음)
  const en = curLang() === 'en';
  if (!w.askFakeUntil) w.askFakeUntil = Date.now() / 1000 + 540;
  return { id: 'devask1', at: w.askFakeUntil - 600, until: w.askFakeUntil, sid: 'dev', questions: [
    { question: en ? 'Which sections should I check first?\n(Several changed recently, so I want to set an order.)' : '어느 구역부터 확인할까요?\n(최근에 바뀐 곳이 여럿이라 순서를 정하려고 합니다.)', header: en ? 'Sections' : '구역', multi: true, options: [
      { label: en ? 'Section A' : '첫째 구역', description: en ? 'Newest changes, most likely to have issues' : '가장 최근에 바뀐 곳이라 문제가 있을 가능성이 큽니다' },
      { label: en ? 'Section B' : '둘째 구역', description: en ? 'Shared by many other parts' : '다른 곳이 많이 가져다 씁니다' },
      { label: en ? 'Section C' : '셋째 구역', description: '' },
      { label: en ? 'Section D' : '넷째 구역', description: en ? 'Untouched for a long time' : '오랫동안 손대지 않았습니다' }] },
    { question: en ? 'How should I report the result?' : '확인 결과를 어떻게 정리할까요?', header: en ? 'Report' : '정리 방식', multi: false, options: [
      { label: en ? 'Short summary' : '짧은 요약', description: en ? 'A few lines in this chat' : '이 대화에 몇 줄로 적습니다' },
      { label: en ? 'Table' : '표로 정리', description: en ? 'One row per item' : '항목마다 한 줄씩 보여 줍니다' },
      { label: en ? 'Saved document' : '문서로 저장', description: en ? 'Write a file you can share' : '나눠 볼 수 있는 파일로 남깁니다' }] }] };
}
function askAckPoll(w, nowMs) { // 답 파일을 쓴 뒤: 요청 파일이 3초 안에 사라지면(훅이 받아 끝냈다) 'ok', 3초가 지나도 남아 있으면 'lost'
  const r = w.askedRec; if (!r || r.state !== 'wait' || !r.sid) return;
  let gone = !askReqFileExists(r.sid);
  if (!gone) { const live = askReadReq(w, r.sid, nowMs / 1000); gone = !!live && live.id !== r.id; } // 다른 요청으로 바뀌었으면 그 요청은 끝난 것이다
  r.state = L.askAckState(gone, nowMs - r.at);
}
// @MX:ANCHOR [ask-poll] 작업 공간마다 askon 유지와 요청 읽기를 되풀이한다
// @MX:SPEC docs/specs/ask-hook.md
function askPollWs(w, nowMs) { // 한 작업 공간: askon 유지·요청 읽기. 상태가 바뀌었는지(true) 돌려준다
  const nowSec = nowMs / 1000;
  const sigOf = () => (w.ask ? w.ask.id : '') + '|' + (w.askedRec ? w.askedRec.id + ':' + w.askedRec.state : '') + '|' + (w.askLeft ? 'L' : '') + '|' + (Array.isArray(w.askHist) && w.askHist.length ? w.askHist[w.askHist.length - 1].at : '') + '|' + (w.askRej ? w.askRej.id : '');
  const before = sigOf();
  if (w.askedRec && nowMs - w.askedRec.at > ASKED_SHOW_MS && !(TEST_UI === 'readasked')) w.askedRec = null; // 확인용 기록은 잠시만 둔다
  if (w.askLeft && !(nowSec < w.askLeft.until)) w.askLeft = null;
  if (ASK_FAKE()) {
    if (TEST_UI === 'readask' && w.readOn === true && !askDoneOf(w).includes('devask1')) w.ask = askFakeReq(w);
    else if (TEST_UI === 'readasked' && !w.askedRec && w.readOn === true) {
      const en = curLang() === 'en';
      w.askedRec = { id: 'devask1', by: 'read', at: nowMs, state: 'ok', sid: 'dev', answers: [{ head: en ? 'Sections' : '구역', value: en ? 'Section A, Section D' : '첫째 구역, 넷째 구역' }, { head: en ? 'Report' : '정리 방식', value: en ? 'Table' : '표로 정리' }] };
    }
  } else {
    askAckPoll(w, nowMs);
    // 사용자가 지금 그 읽기 화면을 볼 수 있을 때만 askon 을 둔다(좁은 창에서 터미널이 읽기 영역을 덮은 동안은 readOn 이 거짓)
    const want = !w.fx && L.askWantOn({ readOn: w.readOn === true, winVisible: askWinVisible(), locked: S.screenLocked, hasTerm: !!w.term });
    const flags = { readOn: w.readOn === true, winVisible: askWinVisible(), locked: S.screenLocked, hasTerm: !!w.term }; // 이유 기록용(판정은 위 줄이 한다)
    const sid = want ? talkSid(w) : null;
    let why = w.fx ? '' : L.askOffReason({ ...flags, sidOk: !want || (!!sid && L.isSessionId(sid)) }); // 질문 카드를 받을 수 있는 상태인가(받을 수 없으면 그 이유). 터미널로 넘어간 질문 아래에 이유를 보이는 데만 쓴다
    if (!want || !sid || !L.isSessionId(sid)) {
      if (w.ask && w.term && !w.fx) w.askLeft = { until: w.ask.until }; // 떠 있던 카드가 조건이 깨져 사라졌다: 돌아오면 터미널에서 답하게 된다고 알린다
      if (w.askonFile || w.ask || w.askBad) askonDrop(w, true);
    } else if (!askonKeep(w, sid, nowMs)) { if (w.ask) w.ask = null; why = 'askonfail'; }
    else {
      const req = askReadReq(w, sid, nowSec);
      if (req && !askDoneOf(w).includes(req.id)) {
        const vs = askVerifyOf(w, req.id, req.pid); // 'ok' | 'bad' | 'pending'. 아래 줄의 판정과 같은 값(한 요청은 한 번만 확인하고 기억한다)
        if (askVerifyOf(w, req.id, req.pid) === 'ok') { if (!w.ask || w.ask.id !== req.id) { w.askedRec = null; w.askLeft = null; } w.ask = { ...req, sid }; } // 새 질문이 오면 지난 답 기록을 지운다
        else { w.ask = null; if (vs === 'bad' && !(w.askRej && w.askRej.id === req.id)) w.askRej = { id: req.id, at: nowMs, why: 'badpid' }; } // 확인이 끝나기 전·실패: 카드를 그리지 않고 답도 쓰지 않는다
      } else {
        // 떠 있던 카드가 답 없이 시간 한도를 넘겼다: 훅이 물러나 질문이 터미널로 갔다. 이유 한 줄에 쓸 기록을 남긴다(at 은 질문이 나온 시각)
        if (L.askTimedOut(w.ask, !req, !!w.ask && askDoneOf(w).includes(w.ask.id), nowSec) && !(w.askRej && w.askRej.id === w.ask.id)) w.askRej = { id: w.ask.id, at: w.ask.at * 1000, why: 'timeout' };
        w.ask = null;
        const bad = w.askBad;
        if (!req && bad && !(w.askRej && w.askRej.id === bad.id)) w.askRej = { id: bad.id, at: nowMs, why: 'badreq' };
        // 훅은 통과시켰지만 앱이 받지 않는 요청: pid 조상 확인이 통과하면 terminal 답을 한 번 써서 훅을 물러나게 한다
        if (!req && bad && !askDoneOf(w).includes(bad.id) && askVerifyOf(w, bad.id, bad.pid) === 'ok') {
          const text = L.askSignText({ id: bad.id }, 'terminal', {}); const sig = text ? askSign(text) : ''; const json = sig ? L.askAnswerJson({ id: bad.id }, 'terminal', {}, sig) : null;
          if (json) askWriteAns(sid, json);
          const done = askDoneOf(w); done.push(bad.id); while (done.length > ASK_DONE_MAX) done.shift();
        }
      }
    }
  }
  // eslint-disable-next-line no-undef -- Known defect, kept as is: `why` is declared with `let` inside the else block above, so this line throws when ASK_FAKE() is false.
  if (!ASK_FAKE() && why) w.askHist = L.askHistPush(w.askHist, nowMs, why);
  return before !== sigOf();
}
function askPoll() {
  if (!ROOT && !ASK_FAKE()) return;
  const nowMs = Date.now(); let changed = false;
  for (const w of wsOrder()) { try { if (askPollWs(w, nowMs)) changed = true; } catch { /* 한 작업 공간의 실패가 다른 곳을 막지 않는다 */ } }
  if (changed) wsChanged(false);
}
const askViewOf = (w) => (w.id === S.activeId && w.ask ? L.askView(w.ask) : null);
const askLeftOf = (w) => w.id === S.activeId && !!w.askLeft && Date.now() / 1000 < w.askLeft.until; // 질문이 떠 있다가 그 작업 공간을 떠나거나 창이 숨어 카드가 사라졌다: 터미널에서 답하게 된다
const askedViewOf = (w) => (w.id === S.activeId && w.askedRec ? { id: w.askedRec.id, by: w.askedRec.by, state: w.askedRec.state, at: w.askedRec.at, answers: w.askedRec.answers.map((a) => ({ head: a.head, value: a.value })) } : null);
const talkCache = new Map(); // 작업 공간 id -> { sid, mtime, size, key, res }
// 활동 기록 파일(<세션 값>.act.jsonl; 한 턴의 도구 호출). 대화 기록 파일과 같은 폴더·같은 조건
const actFileOf = (sid) => (ROOT && L.isSessionId(sid) ? path.join(STATE_DIR(), sid + '.act.jsonl') : null);
const actCache = new Map(); // 작업 공간 id -> { sid, mtime, size, key, res }
// sid: 닫기 직전(killPty 가 훅 상태를 지우기 전)에 구한 현재 세션 값. 이전 세션의 파일은 오래된 파일 정리가 지운다. 활동 기록 파일도 함께 지운다
function removeTalkFile(w, sid) {
  talkCache.delete(w.id); actCache.delete(w.id);
  for (const f of [talkFileOf(sid), actFileOf(sid), actFileOf(sid) && actFileOf(sid).replace(/\.act\.jsonl$/, '.act.lock')]) { // 잠금 파일(훅이 만든다)도 함께 지운다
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
const subsDir = (w) => (ROOT && w.sessionId ? path.join(STATE_DIR(), w.sessionId + '.subs') : null);
function clearSubs(w) {
  const d = subsDir(w); if (!d) return;
  try {
    if (!fs.lstatSync(d).isDirectory()) return; // 심볼릭 링크면 lstat 가 isDirectory false
    for (const n of fs.readdirSync(d)) { try { const f = path.join(d, n); if (fs.lstatSync(f).isFile()) fs.unlinkSync(f); } catch { /* 무시 */ } }
    fs.rmdirSync(d);
  } catch { /* 없음 */ }
}
function readSubs(w) {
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
        if (t) types.push(t);
      } catch { /* 무시 */ }
    }
  } catch { return []; }
  return L.summarizeSubs(types.slice(0, SUBS_MAX));
}
// ---- 마루(지휘) 모델: 상태 파일의 model -> transcript 마지막 assistant 항목 -> 프로젝트 설정 -> '—' ----
const TRANSCRIPT_TAIL = 256 * 1024;
const modelCache = new Map(); // 실제 경로 -> { mtimeMs, size, model }
function transcriptModel(file) {
  try {
    const real = fs.realpathSync(file);
    if (!L.pathInside(real, fs.realpathSync(path.join(claudeDir(), 'projects'))) || !real.endsWith('.jsonl')) return null;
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
  const id = (rec && rec.model) || (tp && transcriptModel(tp)) || null;
  if (w && id) w.lastModel = id; // 한 번도 못 읽었을 때만 프로젝트 설정값
  return L.shortModelName(id) || L.shortModelName(w && w.lastModel) || L.shortModelName(projectModel()) || '—';
}
// 읽기 화면의 모델 표시(reading-view.md R29): 훅 기록의 model 값 -> 훅 기록이 가리키는 대화 기록(transcript)의 마지막 답변 모델 순으로 쓴다. 실제 훅 기록(Stop·UserPromptSubmit)에는 model 이 없어 둘째 길이 주로 쓰인다. 프로젝트 설정값은 쓰지 않는다. 둘 다 없으면 이 pty 에서 마지막으로 본 값을 쓴다(pty 를 새로 띄우면 지운다)
function readModelOf(w) {
  if (!w || !w.term) return '';
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return TEST_UI && TEST_UI.startsWith('read') ? L.readModelLabel('claude-opus-5-5') : ''; // 개발용·스모크 모드는 디스크를 읽지 않는다. 읽기 화면 개발용 모드만 가짜 값을 준다
  try {
    const rec = readAgentState(w); const tp = rec && rec.transcript ? rec.transcript : null;
    const id = (rec && L.validModelId(rec.model) ? rec.model : null) || (tp ? transcriptModel(tp) : null);
    if (L.validModelId(id)) w.hookModel = id;
  } catch { /* 읽지 못하면 앞의 값 */ }
  return L.readModelLabel(w.hookModel);
}
// @MX:ANCHOR [shell-agent-state] 훅이 쓴 상태 파일을 읽는다
// @MX:SPEC docs/specs/app-shell.md
function readAgentState(w) {
  const f = stateFile(w);
  const r = f ? readRegular(f, 8192, false) : null; // 훅 기록(cwd 포함)이 들어가는 크기(lib.js AGENT_STATE_MAX 와 같다)
  return r ? L.refineAgentAt(L.parseAgentRecord(r.text), r.mtimeMs) : null;
}
// busy | idle | waiting | none | pending(시작 전) | exited | unavailable(폴더 없음)
function wsState(w) {
  if (FAKE_HIER && w.fakeState) return w.fakeState; // 시험 전용: 가짜 상태
  if (w.unavailable) return 'unavailable';
  if (TEST_UI === 'party' && w.term) return 'busy'; // 시험 전용: 화면 확인용
  if (w.term) {
    const rec = readAgentState(w); const now = Date.now();
    if (L.escInterrupted(rec, w.escAt, now)) w.subsCutoff = w.escAt; // Esc 로 끊긴 턴의 서브에이전트 표시는 앱 화면에서만 지운다(파일은 그대로)
    return L.effectiveAgent(rec, now, w.lastOutputAt, undefined, w.escAt);
  }
  return w.exited ? 'exited' : 'pending';
}
// ---- 읽기 화면 입력창의 붙여넣은 이미지: main 이 클립보드에서 직접 읽어 STATE_DIR/paste/<hex>.png 로 쓴다. 렌더러는 경로를 모르고 표(token)만 가진다 ----
const PASTE_NAME_RE = /^[0-9a-f]{32}\.png$/;
const PASTE_MAX_BYTES = 10 * 1024 * 1024; const PASTE_PER_WS = 12; // 한 번에 붙이는 수(READ_ATT_MAX)보다 조금 크게: 보내는 중인 표가 잠깐 겹친다
const pasteTokens = new Map(); // token -> { path(실제 파일 경로; 가짜 모드는 null), wsId, at }
const pasteDir = () => path.join(STATE_DIR(), 'paste');
// 폴더를 준비한다(없으면 모드 700; 링크·폴더가 아니면 null). 경로 또는 null
function pasteDirReady() {
  if (!ROOT) return null;
  const d = pasteDir();
  try {
    fs.mkdirSync(STATE_DIR(), { recursive: true, mode: 0o700 });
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
      if (name.endsWith('.askon')) { askUnlinkFile(path.join(dir, name)); continue; } // 앱이 시작할 때 askon 은 전부 지운다(살아 있는 세션 것은 곧 다시 만든다). 일반 파일만
      if (!(name.startsWith('.') || name.includes('.ask.json.tmp.') || name.includes('.ask.ans.json.tmp') || name.endsWith('.json') || name.endsWith('.talk.jsonl') || name.endsWith('.act.jsonl') || name.endsWith('.act.lock') || name.endsWith('.subs') || name.endsWith('.hooked') || name.endsWith('.sess') || name.endsWith('.ctx'))) continue;
      try { // 항목마다 따로 감싸 하나가 실패해도 나머지를 계속한다
        const f = path.join(dir, name);
        const st = fs.lstatSync(f);
        if (st.isDirectory() && name.endsWith('.subs') && Date.now() - st.mtimeMs > STATE_MAX_AGE_MS) { // 오래된 서브에이전트 폴더(안은 일반 파일만)
          for (const n of fs.readdirSync(f)) { try { const g = path.join(f, n); if (fs.lstatSync(g).isFile()) fs.unlinkSync(g); } catch { /* 무시 */ } }
          fs.rmdirSync(f); continue;
        }
        if (st.isFile() && Date.now() - st.mtimeMs > (name.endsWith('.talk.jsonl') || name.endsWith('.act.jsonl') || name.endsWith('.act.lock') ? TALK_MAX_AGE_MS : STATE_MAX_AGE_MS)) fs.unlinkSync(f);
      } catch { /* 이 항목만 건너뜀 */ }
    }
  } catch { /* 디렉터리 없음 */ }
  cleanOldPastes();
}
function cleanOldPastes() { // 붙여넣은 이미지: 이름이 <32자 hex>.png 이고 24시간 넘은 일반 파일만(링크는 건드리지 않는다). 시작 때와 6시간마다
  if (!ROOT) return;
  try {
    const pd = pasteDir();
    const ps = fs.lstatSync(pd);
    if (ps.isDirectory() && !ps.isSymbolicLink()) {
      for (const name of fs.readdirSync(pd)) {
        if (!PASTE_NAME_RE.test(name)) continue;
        try { const f = path.join(pd, name); const st = fs.lstatSync(f); if (st.isFile() && Date.now() - st.mtimeMs > STATE_MAX_AGE_MS) fs.unlinkSync(f); } catch { /* 이 항목만 건너뜀 */ }
      }
    }
  } catch { /* 폴더 없음 */ }
}
const INDEX_URL = pathToFileURL(path.join(__dirname, 'renderer', 'index.html')).href;
// 프로젝트·기억 캐시는 refresh() 가 통째로 바꾸는 cache 와 따로 둔다(예전에 cache = {...} 교체가 memMetasAt 을 지워 관련 기억이 항상 비던 회귀 방지)
const proj = { raw: { registry: [], entries: [] }, diaries: new Map(), list: [], view: { open: [], done: [], doneCount: 0, unsorted: [] } };
const memMetasCache = L.ttlCache(20000, () => { const md = memDir(); return md ? L.readMemoryMetas(md) : []; });

// ---- 프로젝트 추적(lib.js 의 순수 함수로 계산; 여기서는 파일 읽기·쓰기와 IPC 만) ----
const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const projStateFile = () => path.join(ROOT, 'data', 'project-state.json');
const projUiFile = () => path.join(ROOT, 'data', 'project-ui.json');
let projUiLoaded = false;
function memDir() {
  if (!ROOT) return null;
  let real; try { real = fs.realpathSync(ROOT); } catch { return null; }
  return path.join(claudeDir(), 'projects', L.projectSlug(real), 'memory');
}
function loadProjState() {
  if (FAKE_PROJ) return;
  const r = L.readProjectStateFile(projStateFile());
  if (r.status === 'corrupt') L.backupCorruptFile(projStateFile()); // 망가진 파일은 .bak 으로 옮기고 새로 시작(workspaces.json 과 같다)
  S.projState = r.data;
}
function loadProjUi() {
  if (!ROOT) return;
  const r = L.readProjectUiFile(projUiFile());
  if (r.status === 'corrupt' && PERSIST) L.backupCorruptFile(projUiFile()); // 시험·스모크 실행은 실제 data 를 건드리지 않는다
  S.projUi = r.data; // 없는 태그·키는 적용 때 무시되고(applyProjectUi), 다음 저장 때 사라진다(pruneProjectUi)
  projUiLoaded = true;
}
function recomputeProjects() {
  proj.list = L.buildProjects({ registry: proj.raw.registry, entries: proj.raw.entries, state: S.projState, todos: S.cache.todos, today: todayStr() });
  proj.view = { ...L.groupProjects(proj.list, S.projUi), collapsed: L.pruneProjectUi(S.projUi, proj.list).collapsed }; // 접힌 태그는 존재하는 것만 렌더러에 보낸다
  syncMenu();
}
function readProjectsRaw() {
  const md = memDir();
  const reg = readHead(path.join(ROOT, 'data', 'projects.txt'), L.PROJ_REG_MAX_BYTES);
  proj.raw = { registry: reg ? L.parseProjectRegistry(reg.text, reg.truncated) : [], entries: md ? L.readJournalEntries(md) : [] };
  proj.diaries = md ? L.readDiaries(md) : new Map(); // 하루 회고(셸이 쓴 diary/*.md, 읽기 전용): 일지와 같은 주기로만 읽는다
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
const todoDoneFile = () => path.join(ROOT, 'data', 'todo-done.txt');
let todoDoneLoaded = false;
function loadTodoDone() {
  if (!ROOT) return;
  const r = L.readTodoDoneFile(todoDoneFile());
  if (r.status === 'error') return; // EMFILE·EACCES 같은 일시 오류: 메모리 값을 그대로 두고 파일은 .bak 으로 치우지 않는다
  if (r.status === 'corrupt' && PERSIST) L.backupCorruptFile(todoDoneFile()); // 시험·스모크 실행은 실제 data 를 건드리지 않는다
  S.todoDone = r.data; todoDoneLoaded = true;
}
function applyTodoFilter() { S.cache.todos = L.filterTodos(S.cache.todosRaw, S.todoDone, nowSec()); }
// 새 기록 목록을 쓰고(PERSIST 가 아니면 메모리에만) 화면용 목록·프로젝트 요약을 다시 만든다
function commitTodoDone(next) {
  if (PERSIST && (!ROOT || !L.saveTodoDone(todoDoneFile(), next))) return false;
  S.todoDone = next; applyTodoFilter(); recomputeProjects(); refreshTray();
  return true;
}
const recentMarks = new Map(); // 되돌리기용: main 이 방금 쓴 줄만 기억한다(id -> entries)
function rememberMarks(entries) {
  const id = crypto.randomBytes(8).toString('hex');
  if (recentMarks.size >= 20) recentMarks.delete(recentMarks.keys().next().value);
  recentMarks.set(id, entries);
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

function skillDirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() || d.isSymbolicLink())
      .map((d) => d.name);
  } catch { return []; }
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

    const sug = readHead(path.join(ROOT, 'data', 'suggestions.txt'), L.SUGGESTIONS_MAX_BYTES);
    const todoRes = readHead(path.join(ROOT, 'data', 'todos.txt'), L.SUGGESTIONS_MAX_BYTES);
    const logs = ['dream', 'reflect'].map((k) => {
      const r = readTail(path.join(ROOT, 'data', 'logs', `${k}.log`), L.LOG_TAIL_BYTES);
      return r ? L.parseLogEvents(r.text, k, r.truncated) : [];
    });
    S.cache = {
      status,
      todosRaw: L.resolveTodos(todoRes, sug), // todos.txt 우선, 없거나 유효 항목이 없으면 suggestions.txt. 화면·번호·⌘목록은 완료 표시를 걸러 낸 todos 를 쓴다
      todos: [],
      skills: L.mergeSkillNames(
        skillDirs(path.join(os.homedir(), '.claude', 'skills')),
        skillDirs(path.join(ROOT, '.claude', 'skills')),
      ),
      notifs: L.mergeBriefing(logs, L.INBOX_NOTIF_MAX),
      battery: batt ? L.parseBattery(batt) : null,
      disk: df ? L.parseDiskFree(df) : null,
    };
    if (PERSIST || !todoDoneLoaded) loadTodoDone(); // 시험·스모크에서는 처음 한 번만 읽는다(메모리 변경을 덮지 않게)
    applyTodoFilter();
    loadProjState();
    if (PERSIST || !projUiLoaded) loadProjUi(); // 시험·스모크에서는 처음 한 번만 읽는다(메모리 변경을 덮지 않게)
    readProjectsRaw();
    recomputeProjects();
    if (PERSIST || !S.inboxSeenLoaded) loadInboxSeen(); // 시험·스모크에서는 처음 한 번만 읽는다
    refreshInbox(); // 기다리지 않는다(스쿼드 검증은 바뀐 제안에만 돌고 순서대로 하나씩)
    S.refreshed = true;
    refreshTray();
  } finally { refreshing = false; }
}

// ---- 스쿼드: scripts/squads.py meta 한 줄 JSON 을 엄격 검증해 캐시한다. 실패·없음이면 빈 목록(앱은 그대로 동작) ----
const PY_CANDS = ['/Library/Developer/CommandLineTools/usr/bin/python3', '/opt/homebrew/bin/python3', '/usr/local/bin/python3']; // 저장소 스크립트(lib.sh)와 같은 도구 폴더 순서. /usr/bin/python3 셔임은 쓰지 않는다
function pythonBin() {
  for (const c of PY_CANDS) { try { fs.accessSync(c, fs.constants.X_OK); if (fs.statSync(c).isFile()) return c; } catch { /* 다음 후보 */ } }
  return null;
}
const fakeSquads = () => { const en = curLang() === 'en'; return L.parseSquadMeta(JSON.stringify({ squads: [ // 시험 전용(MARU_APP_UI=party|squadnew, MARU_APP_CONSENT): 언어에 맞춘 지어낸 스쿼드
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
    const py = script && isFileSafe(script) ? pythonBin() : null;
    const out = py ? await run(py, ['-I', script, 'meta'], { timeout: 3000, maxBuffer: L.SQUAD_META_MAX_BYTES, killSignal: 'SIGKILL', env: childEnv() }) : null;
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
  if (!ROOT) return null;
  try {
    const f = path.join(ROOT, 'scripts', 'maru-claude.sh');
    const st = fs.lstatSync(f);
    if (!st.isFile() || !safeOwned(st)) return null;
    fs.accessSync(f, fs.constants.X_OK);
    return f;
  } catch { return null; }
}

// 플랜 사용량: data/usage.json(scripts/usage-status.sh 가 쓴다). 파일 수정 시각이 바뀔 때만 다시 읽는다. 지어낸 값·시험·스모크에서는 실제 data 를 읽지 않는다.
let fakeUsage = null;
const usageCache = { mtime: -1, size: -1, val: null };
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
    const f = path.join(ROOT, 'data', 'usage.json');
    const st = fs.lstatSync(f);
    if (!st.isFile()) return null;
    if (st.mtimeMs !== usageCache.mtime || st.size !== usageCache.size) {
      const r = readHead(f, L.USAGE_MAX_BYTES);
      usageCache.mtime = st.mtimeMs; usageCache.size = st.size;
      usageCache.val = r ? L.parseUsage(r.text) : null;
    }
    return usageCache.val;
  } catch { usageCache.mtime = -1; return null; }
}

function partyView() {
  const lead = leadModel(wsOf(S.activeId));
  return [{ name: null, roleKey: 'lead', model: lead, lead: true }, ...partyCache.get().map((m) => (m.model === 'inherit' ? { ...m, model: lead } : m))];
}
function panels() {
  const st = S.cache.status || {};
  const party = partyView();
  const lv = L.levelInfo(typeof st.memoryFiles === 'number' ? st.memoryFiles : 0);
  return {
    rootMissing: !ROOT,
    rootName: ROOT ? path.basename(ROOT) : '-',
    level: lv,
    lastReflect: st.lastReflect || null,
    lastDream: st.lastDream || null,
    pendingSkillProposals: typeof st.pendingSkillProposals === 'number' ? st.pendingSkillProposals : 0,
    todos: S.cache.todos.map((t) => { const h = L.todoSrcHint(L.findTodoSrc(srcCache.get(), t)); return h ? { ...t, src: h } : t; }), // src: 폴더 이름·시각만(경로 전체는 보내지 않는다)
    projects: proj.view, // 목록은 가볍게(요약만). 상세는 projects:detail 로 요청 시
    skills: S.cache.skills,
    inbox: inboxView(),
    battery: S.cache.battery,
    disk: S.cache.disk,
    usage: readUsage(), // 플랜 사용량(없으면 null: 띠를 숨긴다). 남은 시간·경과는 렌더러가 지금 시각으로 계산한다
    party, // 기본 팀. name null = 앱 이름(i18n app.title)
    squads: L.squadView(FAKE_SQ_UI ? fakeSquads() : S.squads, party[0].model), // 스쿼드별 묶음(총괄 + 팀원)
    subs: TEST_UI === 'party' ? [{ type: 'worker', count: 2 }, { type: 'Explore', count: 1 }, { type: 'sq-dev-lead', count: 1 }, { type: 'sq-dev-builder', count: 2 }, { type: 'sq-ghost-lead', count: 1 }] : (wsOf(S.activeId) ? readSubs(wsOf(S.activeId)) : []),
    calendar: FAKE_DAY ? fakeMonthEvents(fakeDayStr(0).slice(0, 7))[fakeDayStr(0)].map((x) => ({ day: 'today', ...x })) : S.profile && S.profile.calendar && S.cal.ok ? S.cal.events : [], // 메모리에만 둔다(디스크·로그 금지)
    updateAvailable: TEST_UI === 'updcta' || upd.avail === true,
  };
}

// ---- pty (작업 공간마다 하나) ----
const FX_DEFS = [{ name: 'blog', state: 'busy', start: true }, { name: 'maru-app', state: 'waiting', start: true }, { name: 'notes', state: 'idle', start: false }]; // 시험 전용 가짜 작업 공간
const SMOKE_LINE = 'maru-ok 한글 명조 정렬 테스트 가나다라마바사';
// Claude 화면이 떴다고 판정한 순간의 포그라운드 이름을 기억한다(읽기 화면 입력창이 보낼 때 같은 이름인지 본다). 셸 이름·빈 이름은 기억하지 않는다(그러면 허용 목록만 쓴다)
function rememberClaudeProc(w) {
  if (w.claudeProc) return;
  const p = termProc(w);
  if (p && !L.isShellProcessName(p)) w.claudeProc = p;
}
// 이 작업 공간의 pty 에 쓴 시각을 적는다(읽기 입력창의 "답변 뒤 터미널 입력 없음" 판정). pty 에 쓰는 모든 자리가 쓰기 직전에 부른다. 터미널의 자동 응답은 부르지 않는다(pty:write 처리기가 가린다)
// src: 이 입력의 출처 이름(user·rc·rate·choice·stop·meet·drop·sub·read·boot). 화면 안내 문구를 고르는 데만 쓰고 보내기 판정에는 쓰지 않는다
function markIn(w, src) { w.ptyInAt = Date.now(); w.ptyInN = (Number.isSafeInteger(w.ptyInN) ? w.ptyInN : 0) + 1; w.ptyInSrc = typeof src === 'string' ? src : ''; } // ptyInN: 시각과 함께 오르는 입력 횟수. 첫 메시지 길은 밀리초 시각의 같음이 아니라 이 횟수로 "입력이 없었다"를 본다
const PROC_WATCH_MS = 30000; // 앱이 claude 를 띄운 뒤 이 안에서만 이름을 다시 시도한다(래퍼 스크립트가 exec 하기 전에 붙여넣기 모드 켬이 온 경우)
function trackBracketed(w, d) { // 순서·청크 경계 처리는 lib.js 의 bpStep(순수 함수, 시험 대상)
  const wasUp = w.claudeUp === true;
  const n =L.bpStep({ tail: w.seqTail, bracketed: w.bracketed, awaitClaude: w.awaitClaude, sawOff: w.sawOff, claudeUp: w.claudeUp }, d);
  w.seqTail = n.tail; w.bracketed = n.bracketed; w.sawOff = n.sawOff; w.claudeUp = n.claudeUp;
  if (!w.claudeUp && w.awaitClaude && n.sawOn) w.claudeUp = L.claudeUpAfter({ claudeUp: false, awaitClaude: true, sawOn: true, procName: termProc(w) }); // 셸이 2004l 을 안 내도 포그라운드가 셸이 아니면 뜬 것(termProc 는 이때만 부른다)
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
  if (L.claudeUpAfter({ claudeUp: false, awaitClaude: true, sawOn: true, procName: termProc(w) })) { w.claudeUp = true; w.claudeUpAt = Date.now(); rememberClaudeProc(w); markClaudeSeen(w, false); return true; }
  return false;
}
function sendToRenderer(ch, ...args) { if (S.win && !S.win.isDestroyed()) S.win.webContents.send(ch, ...args); }
function writeFxState(w) {
  if (!TEST_FX || !ROOT || !w.sessionId || !w.fx) return;
  try { fs.mkdirSync(STATE_DIR(), { recursive: true }); fs.writeFileSync(stateFile(w), JSON.stringify({ state: w.fx.state, at: new Date().toISOString() }) + '\n'); } catch { /* 시험용 */ }
}

// 원격 제어 표시용 상태(작업 공간마다, 메모리에만): rcTail 터미널 마커 검색 꼬리, rcSeenAt 마커를 본 시각, rcAsked/rcAskedAt 사용자가 토글을 요청한 방향·시각, draft 입력줄에 보내지 않은 글이 있을 것 같은가
function rcReset(w) { w.rcTail = ''; w.rcSeenAt = 0; w.rcAsked = null; w.rcAskedAt = 0; w.draft = false; }
// @MX:ANCHOR [shell-spawn-pty] pty 를 띄우고 claude 실행 줄을 쓴다(이어 열기가 실패하면 한 번 새 세션으로 돌아간다)
// @MX:SPEC docs/specs/app-shell.md
function spawnPty(w, cols, rows) {
  if (w.term) return true;
  if (w.unavailable) { if (dirOk(w.cwd)) { w.unavailable = false; wsChanged(false); } else { dropPromptFile(w); return false; } } // 디스크가 다시 연결됐으면 시작 가능
  if (!dirOk(w.cwd)) { dropPromptFile(w); w.unavailable = true; wsChanged(false); return false; }
  const shellBin = process.env.SHELL || '/bin/zsh';
  // 하위 세션(또는 프로젝트 이름표가 남은 옛 하위 세션): 고정 id·부모의 고정 id·프로젝트·프로젝트 폴더·프롬프트 파일을 환경변수로 건넨다(셸에 타이핑하지 않는다). 프롬프트 파일은 처음 한 번만.
  // MARU_REQ_KEY(요청 인증 키)는 마루가 될 수 있는 작업 공간(최상위·저장소 루트·하위 세션이었던 적 없음)에만, 시작할 때마다 새로 정한다. 부모의 앱 세션 id 는 어떤 하위 세션에도 넘기지 않는다
  const ho = L.promptHandoff({ file: typeof w.childPromptFile === 'string' ? w.childPromptFile : null, wrapperOk: !!claudeWrapper() });
  const reqKey = !w.fx && L.maruEligible(w) ? crypto.randomBytes(32).toString('hex') : null;
  const env = L.ptyEnv({ host: process.env, ws: w.fx ? null : w.id, parentWs: w.parentId, project: w.project, promptFile: ho.env, reqKey, squad: w.origin === 'child' ? w.squad : null, askPub: askPubHexNow() }); // Claude Code 호스트 환경을 물려주지 않는다(로그인 셸이 프로필의 사용자 설정은 다시 읽는다)
  if (ho.deleteFile) dropPromptFile(w); // 승인 뒤 래퍼를 못 쓰게 됐다: 전달 파일은 지우고 같은 내용을 입력줄에(Enter 는 사용자가)
  const sid = L.newSessionId(() => crypto.randomUUID()); // 셸 env 에는 넣지 않고 claude 실행 명령에만 붙인다
  let self;
  try {
    self = pty.spawn(shellBin, ['-l'], { name: 'xterm-256color', cols, rows, cwd: w.cwd, env });
  } catch { dropPromptFile(w); w.exited = true; w.watchProc = false; w.sawUp = false; w.sawOnSeen = false; w.exitCode = null; w.exitedAt = Date.now(); wsChanged(false); return false; } // 앞 pty 의 표지를 남기지 않는다(남기면 띄우지도 못한 pty 가 끝남으로 보인다)
  w.spawnPromptFile = ho.env; w.childPromptFile = null; w.reqKey = reqKey; // 래퍼가 읽고 지운다. 아직 남아 있으면 끝날 때 앱이 지운다
  { const b = L.briefAtSpawn(ho, w.childBrief); w.childBrief = null; if (b) { setChildNote(wsOf(w.parentId), { kind: 'paste', title: w.title }); prefillChild(w, b); } }
  removeStateFile(w);
  w.readFills = []; // 읽기 화면 "채울 글 띠": pty 가 새로 뜨면 비운다
  w.sessionId = sid; w.term = self; w.exited = false; w.bracketed = false; w.seqTail = ''; w.lastOutputAt = 0; w.escAt = 0; w.subsCutoff = 0; w.stopOkAt = 0; w.stopInN = 0; w.stopTerm = null; w.stopReqAt = 0;
  const resume = L.validSessionUuid(w.pendingResume) ? w.pendingResume : null; // 할 일 클릭이 정한 이어 열기 대상(검증된 uuid 만). 한 번만 쓴다(다시 시작은 새 세션)
  w.resumeSid = resume; w.pendingResume = null; w.startedAt = Date.now(); w.cols = cols; w.rows = rows; w.launchResumed = !!resume;
  const pick = !resume && w.pendingPick === true; w.pendingPick = false;
  const fresh = !resume && !pick && !w.fx && !SMOKE && resumeActive() ? crypto.randomUUID().toLowerCase() : null; // 새 세션의 uuid 는 앱이 정한다(--session-id): 그 uuid 가 이 작업 공간의 claudeSid
  if (resume) { w.claudeSid = resume; w.claudeSidAt = Date.now(); saveWsLater(); } else if (fresh) { w.claudeSid = fresh; w.claudeSidAt = Date.now(); saveWsLater(); } else if (!w.fx) { w.claudeSid = null; w.claudeSidAt = null; }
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
      const hr = readAgentState(w); const nw = Date.now();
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
    else if (fb === 'fallback') { // 이어 열기 실패(No conversation found 등): 저장된 세션을 지우고 한 번만 새 세션으로 다시 띄운다(되풀이 금지)
      w.term = null; w.bracketed = false; w.resumeSid = null; w.claudeUp = false; w.claudeProc = ''; rcReset(w); removeStateFile(w);
      w.fellBack = true; w.claudeSid = null; w.claudeSidAt = null; w.prevSid = null; w.startNote = 'failed';
      sendToRenderer('pty:data', w.id, '\x1b[2J\x1b[3J\x1b[H');
      spawnPty(w, w.cols || 80, w.rows || 24);
      return;
    }
    dropPromptFile(w); w.reqKey = null;
    if (w.watchProc && w.claudeUp === true) w.sawUp = true; // claudeUp 이 참인 채 끝났다
    w.endSid = w.watchProc && w.sawUp ? wsSessionUuid(w) : null; // 끝난 세션 id(읽기 화면의 "이어서 열기"용): 상태 파일을 지우기 전에, w.term 이 아직 있을 때 구한다. 같은 표지(sawUp)를 쓴다
    w.exitCode = Number.isFinite(exitCode) ? exitCode : null; w.exitedAt = Date.now(); w.endedResumeCache = null; // 종료 코드 127 은 끝남으로 보지 않는다. exitedAt: 이어 열기의 "최근에 쓴 세션" 판정
    w.readFills = []; // pty 가 끝났다: 띠를 비운다
    w.term = null; w.bracketed = false; w.exited = true; w.resumeSid = null; w.claudeUp = false; w.claudeProc = ''; rcReset(w); removeStateFile(w); // 실행에 실패한 이어 열기 표시를 남기지 않는다
    sendToRenderer('pty:exit', w.id, exitCode);
    wsChanged(false);
  });
  // 스모크·시험에서는 claude 대신 echo. 평소에는 claude 가 있을 때만 교체(없으면 셸 유지)
  if (w.fx) { markIn(w, 'boot'); self.write('echo ' + SMOKE_LINE + '; echo fixture-' + w.fx.name + '\r'); writeFxState(w); }
  else if (SMOKE) { markIn(w, 'boot'); self.write('echo ' + SMOKE_LINE + '\r'); }
  else if (ROOT) { // 래퍼가 있으면 스쿼드를 실은 claude, 없으면 그냥 claude. 이어 열기면 --resume <uuid>
    // claude 위치는 점검과 같은 resolveClaude() 로 정한다(사용자 셸 PATH 에 없는 ~/.local/bin 등). 끝나면 쓴다: 그 사이 pty 가 끝났거나 바뀌었으면(w.term !== self) 쓰지 않는다. 찾지 못하면 예전처럼 PATH 의 claude
    const wrapper = claudeWrapper();
    withTimeout(resolveClaude(), 4000, null).then((found) => {
      if (w.term !== self) return;
      const bin = found || scanClaude([]); // 시간 안에 못 정했으면 고정 위치만 동기로 훑는다. 그래도 없으면 예전 형태
      const cmd = L.claudeLaunchCommand(sid, wrapper, resume, fresh, bin, pick); if (!cmd) return;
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
  const old = w.term; w.term = null; w.bracketed = false; w.reqKey = null; rcReset(w); removeStateFile(w);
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
  for (const w of wsOrder()) { if (w.term) { pids.push(w.term.pid); w.term = null; w.bracketed = false; rcReset(w); } removeStateFile(w); }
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
function restoreDecisions(data) {
  let wsMtime = NaN; try { wsMtime = fs.statSync(wsFile()).mtimeMs; } catch { /* 없음 */ }
  const aliveAtMs = L.pickAliveAt(readAliveMs(), data.aliveAt, wsMtime); // 알려진 것 중 가장 새 시각(없으면 NaN → 시각 비교를 하지 않는다)
  const mode = L.startupMode({ cleanExit: data.cleanExit === true, aliveAtMs, nowMs: Date.now() });
  startupInfo = { mode };
  return L.decideRestore(data.list, { enabled: resumeActive(), otherInstance: mode === 'other-instance', projectsDir: path.join(claudeDir(), 'projects'), nowMs: Date.now(), uid: process.getuid(), aliveAtMs, fs: { lstat: (p) => fs.lstatSync(p), stat: (p) => fs.statSync(p), realpath: (p) => fs.realpathSync(p) } });
}
// 훅(maru 폴더)이 알려 주는 transcript_path 가 앱이 아는 uuid 와 다르면(/clear·/resume 을 탭 안에서 썼다) 그것으로 바꾼다. 상태 파일 몇 개만 읽는다(폴더를 훑지 않는다). 바뀐 게 있으면 true
function syncHookSids() {
  if (!resumeActive()) return false;
  let changed = false;
  for (const w of wsOrder()) {
    if (!w.term) continue;
    const sid = hookSessionUuid(w);
    if (!sid) continue;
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
// @MX:ANCHOR [shell-ws-persist] 작업 공간 목록을 workspaces.json 에 쓴다
// @MX:SPEC docs/specs/app-shell.md
function saveWsNow(opts) {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  if (!PERSIST || !ROOT) return;
  const order = wsOrder();
  const on = resumeActive();
  if (on) syncHookSids();
  const keep = L.workspacesToSave(order.map((w) => ({ id: w.id, cwd: w.cwd, title: w.title, claudeSid: w.claudeSid, claudeSidAt: w.claudeSidAt, prevSid: w.prevSid, transient: !!w.fromTodo, parentId: w.parentId, project: w.project, origin: w.origin, squad: w.squad, by: w.by, noAsk: w.noAsk === true })), S.activeId, on);
  if (!keep) return;
  const clean = !!(opts && opts.clean);
  const body = L.workspacesJson(keep.list, keep.active, { cleanExit: clean });
  if (body === lastWsJson) return; // 내용이 그대로면 쓰지 않는다
  if (L.saveWorkspaces(wsFile(), keep.list, keep.active, { cleanExit: clean })) lastWsJson = body; // 사용 불가 항목도 그대로 둔다
  if (on) writeAlive();
}
function saveWsLater() { if (!saveTimer) saveTimer = setTimeout(saveWsNow, 1000); } // 활성 전환은 1초 모아서 저장
const saveWs = saveWsNow;
// structural: true = 목록이 바뀜(즉시 저장), 'active' = 활성만 바뀜(1초 뒤 저장), false = 상태만 바뀜.
function wsChanged(structural) {
  if (structural === true) saveWsNow(); else if (structural === 'active') saveWsLater();
  if (structural) { try { askPoll(); } catch { /* 질문 카드가 목록 갱신을 막지 않는다 */ } } // 작업 공간을 바꾸거나 닫으면 askon 을 바로 반영한다
  sendToRenderer('ws:changed');
  syncMenu();
  refreshTray();
}
// extra(선택): { id, parentId, project } — 저장된 하위 세션 관계를 되살릴 때(검증은 lib.js 가 이미 했다). 새 id 는 겹치지 않을 때만 쓴다
function addWorkspace(cwd, title, fx, unavailable, extra) {
  const x = extra || {};
  const id = L.validWsId(x.id) && !wss.has(x.id) ? x.id : crypto.randomBytes(8).toString('hex');
  const w = { id, cwd, title: L.uniqueTitle(L.managedWsTitle(title || L.workspaceTitle(cwd, tr('ws.untitled')), cwd, MANAGED && ROOT ? [ROOT, realOrNull(ROOT)] : [], tr('app.title')), [...wss.values()].map((o) => o.title)), term: null, sessionId: null, bracketed: false, seqTail: '', lastOutputAt: 0, exited: false, unavailable: !!unavailable, fx: fx || null,
    parentId: L.validWsId(x.parentId) ? x.parentId : null, project: L.isProjectKey(x.project) ? x.project : null, origin: x.origin === 'child' || L.validWsId(x.parentId) ? 'child' : null, squad: (x.origin === 'child' || L.validWsId(x.parentId)) && typeof x.squad === 'string' && /^[a-z0-9][a-z0-9-]{0,19}$/.test(x.squad) ? x.squad : null, by: (x.origin === 'child' || L.validWsId(x.parentId)) && x.by === 'user' ? 'user' : null, cwdReal: realOrNull(cwd), inRoot: false, isRoot: false, reqKey: null };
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
  const own = typeof f === 'string' && f.startsWith(PROMPT_DIR() + '/') && L.validAbsDir(f);
  if (own) try { fs.unlinkSync(f); } catch { /* 없음 */ }
  if (w && typeof w.childPromptFile === 'string' && w.childPromptFile.startsWith(PROMPT_DIR() + '/')) { try { fs.unlinkSync(w.childPromptFile); } catch { /* 없음 */ } w.childPromptFile = null; }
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
function initFakeHierarchy() {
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
  if (FAKE_HIER) { initFakeHierarchy(); return; }
  if (TEST_FX) {
    for (const d of FX_DEFS) { const c = path.join(base, 'projects', d.name); addWorkspace(dirOk(c) ? c : base, d.name, d); }
    S.activeId = wsOrder()[1].id;
    for (const w of wsOrder()) if (w.fx.start) spawnPty(w, 80, 24); // 시험: 일부는 미리 시작하고 나머지는 '시작 전'으로 둔다
    return;
  }
  if (PERSIST && ROOT) {
    const r = L.readWorkspacesFile(wsFile(), dirOk, { fallbackTitle: tr('ws.untitled') });
    if (r.status === 'corrupt') L.backupCorruptFile(wsFile()); // 망가진 파일은 .bak 으로 옮기고(예전 .bak 은 덮어씀) 새로 시작
    else if (r.status === 'ok' && r.data.list.length) {
      const dec = restoreDecisions(r.data);
      const made = r.data.list.map((e, i) => { // 폴더가 없어도 버리지 않는다. 하위 세션 관계·프로젝트 이름표도 되살린다(프롬프트 파일은 다시 만들지 않는다)
        const w = addWorkspace(e.cwd, e.title, null, e.unavailable, { id: e.id, parentId: e.parentId, project: e.project, origin: e.origin, squad: e.squad, by: e.by });
        if (e.noAsk === true) w.noAsk = true; // 「확인 없이 열림」 표시는 앱을 다시 켜도 남는다(그 작업 공간을 활성화할 때까지)
        const d = dec[i];
        if (d && d.action === 'resume') { w.pendingResume = d.sid; w.claudeSid = d.sid; w.claudeSidAt = e.claudeSidAt; w.startNote = 'resumed'; } // 알림·입력 없이 실행만: spawnPty 가 --resume 을 붙인다
        else if (d && d.prev) { w.prevSid = d.prev; if (d.note) w.startNote = d.note; } // 새로 시작하지만 "원래 세션 열기" 로 되돌릴 수 있게 포인터를 남긴다
        return w;
      });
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
  if (S.claudeBin && claudeOk(S.claudeBin)) return true; // 점검이 찾아 둔 경로(사용자 셸 PATH 밖일 수 있다)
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
  const outside = !!ROOT && !w.isRoot && !sessionHooked(w) && !w.fx && !SMOKE && !TEST_FX && !w.unavailable; // 훅이 도는 곳: 저장소 루트(프로젝트 설정) 또는 래퍼가 훅을 붙인 세션(표지). 그 밖은 '상태 알 수 없음'
  return L.stateDisplay({ state, hasTerm: !!w.term, outsideRoot: outside, reportedAt: reportedAtOf(w), lastOutputAt: w.lastOutputAt });
}
const wsView = () => {
  const now = Date.now();
  return L.hierarchyOrder([...wss.values()]).map((o) => {
    const w = wss.get(o.id); const state = wsState(w); const rec = readAgentState(w);
    const own = reportSum.get(w.id) || null;
    const reportAt = reportedAtOf(w);
    const ux = w.ask && w.id !== S.activeId ? 'waiting' : derivedState(w, state); // 다른 작업 공간에서 질문 카드가 기다리고 있다: 목록에 확인 필요로 보인다(열면 카드가 뜬다)
    const v = { id: w.id, title: w.title, path: L.shortenPath(w.cwd, os.homedir()), state, ux, bp: w.bracketed, bg: L.bgCount(rec, state, now, SUBS_TTL_MS), note: L.noteVisible({ kind: w.noteKind, shownAt: w.noteShownAt, now }) ? w.noteKind : null, prev: !!w.prevSid, prevClear: !!w.prevSid && !!w.prevClearSid && w.id === S.activeId, cc: !!w.term && L.isClaudeUi({ launched: !!ROOT && !w.fx && !SMOKE, state, claudeFound: claudeFound() }),
      sess: w.id === S.activeId && w.term ? sessView(w, now) : null, // 살아 있는 세션 시작 표지의 { source, at }(활성 작업 공간만; 아니면 null)
      sub: !w.fx && L.maruEligible(w), // 사용자가 이 작업 공간 아래에 하위 세션을 직접 열 수 있다(마루가 요청한 하위 세션의 부모와 같은 자격)
      parentId: o.depth === 1 ? w.parentId : null, depth: o.depth, project: w.project || null, team: L.teamChip(w.squad, FAKE_SQ_UI ? fakeSquads() : S.squads), loc: L.currentLocation({ recCwd: rec && rec.cwd, cwd: w.cwd, cwdReal: w.cwdReal }),
      reports: own ? own.count : 0, reportAt, flash: !!w.flashUntil && w.flashUntil > now, auto: !!w.autoStart && !w.term && !w.exited && !w.unavailable,
      cnote: w.childNote && now - w.childNote.at < CNOTE_MS ? { kind: w.childNote.kind, reason: w.childNote.reason || null, title: w.childNote.title || null, dir: w.childNote.dir || null, team: w.childNote.team || null, missing: w.childNote.missing || null, why: w.childNote.why || null, first: w.childNote.first === true } : null,
      trusted: !!w.parentId && w.origin === 'child' && !w.fx && !w.isRoot && !!w.cwdReal && S.approved.auto && L.approvedHas(S.approved.list, w.cwdReal.normalize('NFC')), // 하위 세션 줄의 메뉴 "열 때마다 확인"을 보일지: 이 폴더가 연 적 있는 폴더 목록에 있고 설정이 켜져 있을 때(목록에서 빼면 false)
      noask: w.noAsk === true, // 확인 없이 열린 작업 공간 알약(사용자가 그 작업 공간을 한 번 선택하면 사라진다)
      subs: w.parentId ? L.childSubNames(readSubs(w)) : [], unread: !!w.unread, rc: rcViewOf(w, rec, now),
      ...talkViewOf(w), comp: (() => { const sp = w.term ? sessPeek(w) : null; return !!sp && sp.source === 'precompact' && now - sp.at <= L.SESS_PRECOMPACT_MAX_MS; })(), // 목록 줄의 마지막 말·시각, 대화 압축 중(sessView 와 같은 120초 규칙; 보내기 판정은 이 값을 쓰지 않는다)
      fills: w.id === S.activeId ? L.readFillView(w.readFills) : [], // 읽기 화면 "채울 글 띠"(활성 작업 공간만)
      ask: askViewOf(w), asked: askedViewOf(w), askLeft: askLeftOf(w), askHist: w.id === S.activeId && Array.isArray(w.askHist) ? w.askHist.slice(-30) : [], askRej: w.id === S.activeId && w.askRej ? { at: w.askRej.at, why: w.askRej.why } : null, // 질문 카드: 질문 내용·답한 기록·카드가 사라진 안내는 활성 작업 공간만(다른 작업 공간의 질문은 내용을 보내지 않고 ux 'waiting' 으로만 알린다)
      ...(() => { const ended = w.id === S.activeId && readEndedOf(w, now); return { ended, endedResume: w.id === S.activeId && (TEST_UI === 'readended' || (ended && endedResumeCached(w, now))) }; })(), // 읽기 화면: 세션이 끝났다(활성 작업 공간만; readEndedOf 는 한 번만 부른다)·이어 열 수 있다(캐시)
      st: w.id === S.activeId && w.term ? (() => { const si = stopInfoOf(w); return !!si && L.stopValid(readCtxOf(w, now), si); })() : false, // st: Esc 로 멈춘 턴이 아직 유효하다(렌더러는 작업 중 보내기 모드가 아니라 보통 입력으로 다룬다)
      src: w.id === S.activeId && w.term ? (typeof w.ptyInSrc === 'string' ? w.ptyInSrc : '') : '', // 마지막 터미널 입력의 출처 이름: 잠금 안내 문구를 고르는 데만 쓴다(보내기 판정에는 쓰지 않는다)
      sr: w.id === S.activeId && w.term ? (() => { const cx = readCtxOf(w, now); const si = stopInfoOf(w); if (si && L.stopValid(cx, si)) { const rs = L.readCanSendStopped(L.stopUpCtx(L.ctxWithSubs(cx, subsCountOf(w)), si), si); return rs.ok ? '' : rs.reason; } return L.readSendRouteLock(cx, false); })() : '',
      eb: w.id === S.activeId && w.term ? escBackOf(w, now) : null, // eb: 터미널에서 Esc 로 끊은 턴의 직전에 보낸 글(읽기 화면 입력창을 채우는 데만 쓴다)
      sf: w.id === S.activeId && w.term ? (() => { const cx = readCtxOf(w, now); if (L.stopValid(cx, stopInfoOf(w))) return false; return L.readForceOk(L.readCanSend(cx), cx); })() : false, // 읽기 화면 우선 보내기로 나갈 상태인가(안내 문구용. 최종 판단은 read:send)
      bs: w.id === S.activeId && w.term ? (() => { const cx = readCtxOf(w, now); if (L.stopValid(cx, stopInfoOf(w))) return false; return L.readCanSend(cx).reason === 'busy' && L.readCanSendBusy(readCtxBusy(w, now)).ok; })() : false }; // bs: 작업 중에도 대기열에 넣어 보낼 수 있는가(렌더러는 입력창을 잠그지 않는다; 판단은 read:send 가 다시 한다) // sr: 읽기 화면 입력창의 미리 잠금용(활성 작업 공간만; 최종 판단은 read:send 가 다시 한다). rc 는 시간에 따라 바뀐다: 렌더러가 1초마다 ws:get 을 하므로 60초 진행 중 표시가 끝나는 순간도 따로 알릴 필요가 없다
    if (FAKE_HIER && w.fakeView) return { ...v, ...(FAKE_RC ? { rc: FAKE_RC, cc: true } : {}), ...w.fakeView, state: w.fakeView.state || state }; // fakeView 에 rc 를 직접 줄 수도 있다
    return v;
  });
};
const attention = () => wsOrder().filter((w) => { const s = derivedState(w, wsState(w)); return s === 'busy' || s === 'waiting' || s === 'unknown'; }); // 상태를 알 수 없는 실행 중 세션도 종료 확인에 센다
// 안 읽은 답변: 표시 상태가 바뀐 순간을 1초 주기(아래 setInterval)로 모든 작업 공간에서 본다. 보고 있음 = 활성 작업 공간 + 창 포커스
const looking = (w) => w.id === S.activeId && !!S.win && !S.win.isDestroyed() && S.win.isFocused();
function trackUnread() {
  if (FAKE_HIER) return;
  let changed = false;
  for (const w of wsOrder()) {
    const ux = derivedState(w, wsState(w)); const u = L.unreadNext({ prev: w.prevUx, next: ux, unread: !!w.unread, looking: looking(w) });
    w.prevUx = ux; if (u !== !!w.unread) { w.unread = u; changed = true; }
  }
  if (changed) wsChanged(false); // 저장하지 않는다(메모리 상태)
}
function clearUnread() { const w = wsOf(S.activeId); if (w && w.unread && looking(w)) { w.unread = false; wsChanged(false); } }
function activate(id) { if (!wsOf(id) || id === S.activeId) return; S.activeId = id; const w = wsOf(id); if (w && w.noAsk) w.noAsk = false; clearUnread(); wsChanged('active'); } // 확인 없이 열린 작업 공간은 사용자가 한 번 선택하면 알약을 지운다
function activateOffset(d) {
  const order = wsOrder(); if (order.length < 2) return;
  const i = order.findIndex((w) => w.id === S.activeId);
  activate(order[(i + d + order.length) % order.length].id);
}
function showWindow() {
  if (!S.win || S.win.isDestroyed()) { createWindow(); return; }
  if (S.win.isMinimized()) S.win.restore();
  S.win.show(); S.win.focus();
  try { app.focus({ steal: true }); } catch { /* 무시 */ }
}
const box = (opts) => (S.win && !S.win.isDestroyed() ? dialog.showMessageBox(S.win, opts) : dialog.showMessageBox(opts));

async function newWorkspaceFlow() {
  if (S.picking) return { ok: false, reason: 'busy' };
  const tooMany = () => box({ type: 'info', buttons: [tr('common.confirm')], noLink: true, message: tr('dlg.max.title', { n: L.WS_MAX }), detail: tr('dlg.max.detail') });
  if (wss.size >= L.WS_MAX) { showWindow(); await tooMany(); return { ok: false, reason: 'max' }; }
  S.picking = true;
  try {
    showWindow();
    const opts = { title: tr('dlg.pick.title'), buttonLabel: tr('dlg.pick.ok'), defaultPath: ROOT || os.homedir(), properties: ['openDirectory'] };
    const r = S.win && !S.win.isDestroyed() ? await dialog.showOpenDialog(S.win, opts) : await dialog.showOpenDialog(opts);
    if (r.canceled || !Array.isArray(r.filePaths) || r.filePaths.length !== 1) return { ok: false, reason: 'cancel' };
    let real = null; try { real = fs.realpathSync(r.filePaths[0]); } catch { real = null; }
    if (!real || !dirOk(real)) { await box({ type: 'warning', buttons: [tr('common.confirm')], noLink: true, message: tr('dlg.dir.title'), detail: tr('dlg.dir.detail') }); return { ok: false, reason: 'dir' }; }
    if (wss.size >= L.WS_MAX) { await tooMany(); return { ok: false, reason: 'max' }; }
    S.activeId = addWorkspace(real).id;
    wsChanged(true);
    return { ok: true };
  } finally { S.picking = false; }
}

async function closeWorkspace(id) {
  const w = wsOf(id);
  if (!w) return { ok: false, reason: 'invalid' };
  if (S.closing) return { ok: false, reason: 'busy' };
  S.closing = true;
  try {
    const st = wsState(w);
    if (L.confirmClose(st)) {
      const ans = await box({ type: 'warning', buttons: [tr('dlg.close.ok'), tr('common.cancel')], defaultId: 1, cancelId: 1, noLink: true, message: tr('dlg.close.title', { title: w.title }), detail: tr('dlg.close.detail') });
      if (ans.response !== 0) return { ok: false, reason: 'cancel' };
      if (!wss.has(id)) return { ok: true };
    }
    pastRemember(w);
    const tsid = talkSid(w); killPty(w); removeStateFile(w); removeTalkFile(w, tsid); dropPromptFile(w);
    const idx = wsOrder().findIndex((x) => x.id === id);
    wss.delete(id); reportSum.delete(id); pasteForgetWs(id);
    for (const k of wss.values()) if (k.parentId === id) k.parentId = null; // 부모를 닫아도 하위 세션은 닫지 않는다: 최상위가 되고 프로젝트 이름표는 남는다
    if (S.activeId === id) { const rest = wsOrder(); S.activeId = rest.length ? rest[Math.min(idx, rest.length - 1)].id : null; const nx = wsOf(S.activeId); if (nx) nx.noAsk = false; } // activate() 를 거치지 않고 활성이 된 작업 공간도 표시를 지운다
    wsChanged(true);
    return { ok: true };
  } finally { S.closing = false; }
}

// ---- 종료 ----
async function confirmQuit() {
  if (S.quitAsking) return;
  S.quitAsking = true;
  try {
    showWindow();
    const n = attention().length;
    const ans = await box({ type: 'warning', buttons: [tr('dlg.quit.ok'), tr('common.cancel')], defaultId: 1, cancelId: 1, noLink: true, message: tr('dlg.quit.title'), detail: tr('dlg.quit.detail', { n }) });
    if (ans.response === 0) { S.quitting = true; app.quit(); }
  } finally { S.quitAsking = false; }
}
function cleanup() { if (S.consent) finishConsent(S.consent, 'cancel'); saveWsNow({ clean: true }); killAllSync(); } // 정상 종료 표지와 함께 마지막으로 저장
async function restartActive() {
  const w = wsOf(S.activeId);
  if (!w || S.restarting) return;
  if (L.confirmRestart(wsState(w))) {
    S.restarting = true;
    try {
      const ans = await box({ type: 'warning', buttons: [tr('dlg.restart.ok'), tr('common.cancel')], defaultId: 1, cancelId: 1, noLink: true, message: tr('dlg.restart.title', { title: w.title }), detail: tr('dlg.restart.detail') });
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
function createTray() {
  try {
    for (const frame of L.TRAY_FRAME_NAMES) {
      const img = nativeImage.createFromPath(L.trayIconPath({ isPackaged: app.isPackaged, resourcesPath: process.resourcesPath, appDir: __dirname, frame }));
      if (img.isEmpty()) continue;
      img.setTemplateImage(true);
      trayImgs[frame] = img;
    }
    if (!trayImgs.sit) return;
    S.tray = new Tray(trayImgs.sit);
    trayShown = 'sit';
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
  const p = app.isPackaged ? null : { ...panels(), workspaces: wsView(), active: S.activeId };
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
// ⌘1~9: 왼쪽 패널 순서(작업 공간들, 이어서 보이는 프로젝트 줄). 렌더러의 번호 힌트와 같은 L.numberTargets 를 쓴다.
const wsCollapsed = () => (S.projUi && Array.isArray(S.projUi.wsCollapsed) ? S.projUi.wsCollapsed : []); // 접어 둔 부모의 고정 id
const visibleWsIds = () => L.visibleWsIds(L.hierarchyOrder([...wss.values()]), wsCollapsed(), S.activeId); // 접힌 부모의 하위 세션은 번호에서 뺀다(활성이면 보인다)
const gotoTargets = () => L.numberTargets(visibleWsIds(), L.visibleProjectKeys(proj.view.open, proj.view.collapsed));
function gotoLabel(n, t) {
  if (!t) return tr('menu.gotoNone', { n });
  if (t.kind === 'workspace') { const w = wsOf(t.id); return w ? tr('menu.gotoWs', { n }) + ' · ' + w.title : tr('menu.gotoNone', { n }); }
  const s = findProject(t.id);
  if (!s) return tr('menu.gotoNone', { n });
  return tr('menu.gotoProj', { n }) + ' · ' + s.title;
}
function gotoNumber(n) {
  const t = gotoTargets()[n - 1];
  if (!t) return;
  if (t.kind === 'workspace') { if (!wsOf(t.id)) return; activate(t.id); sendToRenderer('ui:goto', 'workspace', t.id); } // 렌더러는 열려 있던 프로젝트 상세를 닫는다
  else if (findProject(t.id)) sendToRenderer('ui:goto', 'project', t.id); // 모달이 열려 있으면 렌더러가 무시한다
}
const subMenuTarget = () => subParent(S.activeId) || wsOrder().find((w) => subParent(w.id)) || null;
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
    { role: 'editMenu' },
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
    }, ...(ROOT ? [{ label: tr('menu.firstMeeting'), click: () => { sendToRenderer('ui:meet'); } }] : [])] },
    { role: 'window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }] },
  ]));
}

// ---- 자식 프로세스 (고정 argv, 셸 문자열 보간 없음) ----
function childEnv(withClaude) {
  const env = L.sanitizeHostEnv(process.env);
  for (const k of Object.keys(env)) if (k.startsWith('ELECTRON_') || k.startsWith('MARU_APP')) delete env[k];
  const home = os.homedir();
  const extra = [path.join(home, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'];
  env.PATH = L.childPath({ extra, current: env.PATH, claudeBin: withClaude ? S.claudeBin : null, isDir: (d) => fs.statSync(d).isDirectory() }); // withClaude: resolveClaude() 가 찾은 claude 폴더를 맨 앞에(install.sh·점검용)
  if (ROOT) env.MARU_HOME = ROOT;
  return env;
}
// -> { err, code, stdout, stderr } (실패해도 reject 하지 않는다)
function exec(file, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: 10000, maxBuffer: 1 << 20, killSignal: 'SIGKILL', env: childEnv(), cwd: ROOT || os.homedir(), ...opts }, (err, stdout, stderr) => {
      resolve({ err: err || null, code: err ? (typeof err.code === 'number' ? err.code : null) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}
const withTimeout = (p, ms, fallback) => Promise.race([p, new Promise((r) => setTimeout(() => r(fallback), ms).unref())]);
const isFileSafe = (f) => { try { const st = fs.statSync(f); return st.isFile() && safeOwned(st); } catch { return false; } };

// pty 가 쓰는 claude: 로그인 셸의 `command -v claude`(없으면 흔한 설치 위치)
let resolving = null; // 진행 중인 탐색(겹친 호출이 나눠 쓴다)
let probeMissAt = 0; // 셸 탐색이 아무것도 못 찾은 시각: 30초간 다시 돌리지 않는다(고정 후보는 매번 본다)
// 셸 탐색 한 번: stdin 은 닫고(spawn ignore) 출력은 64KB 까지만 받는다. 시간이 지나면 죽이고 지금까지의 출력을 낸다(백그라운드 프로세스가 stdout 을 쥐고 있어도 멈추지 않는다)
function shellProbe(sh, args, ms) {
  return withTimeout(new Promise((resolve) => {
    let out = ''; let done = false; let child = null;
    const fin = () => { if (done) return; done = true; clearTimeout(timer); try { child && child.kill('SIGKILL'); } catch { /* 이미 끝남 */ } resolve(out); };
    const timer = setTimeout(fin, ms);
    try {
      child = require('child_process').spawn(sh, args, { stdio: ['ignore', 'pipe', 'ignore'], env: childEnv(), cwd: os.homedir() });
      child.stdout.on('data', (d) => { if (out.length < 65536) out += d.toString('utf8'); });
      child.on('error', fin); child.on('close', fin);
    } catch { fin(); }
  }), ms + 1000, '');
}
// 후보가 실제로 쓸 수 있는 claude 인가(실행 권한 + 일반 파일)
function claudeOk(c) { try { fs.accessSync(c, fs.constants.X_OK); return fs.statSync(c).isFile(); } catch { return false; } }
// 고정 위치와 nvm 버전 폴더(이름만 읽고 500개까지)를 순서대로 본다. lines: 셸 탐색이 알려 준 경로들. 동기
function scanClaude(lines) {
  const home = os.homedir(); let nvmDirs = [];
  try { nvmDirs = fs.readdirSync(path.join(home, '.nvm', 'versions', 'node')).slice(0, 500); } catch { /* nvm 없음 */ }
  for (const c of L.claudeCandidates({ home, lines, nvmDirs })) if (claudeOk(c)) return c;
  return null;
}
async function probeClaude(force) {
  const sh = process.env.SHELL || '/bin/zsh';
  const lines = [];
  if (force || Date.now() - probeMissAt >= 30000) {
    lines.push(L.parseClaudeProbe(await shellProbe(sh, ['-l', '-c', L.CLAUDE_PROBE_CMD], 6000)));
    // 로그인 셸은 .zshrc 를 읽지 않는다: nvm·fnm·volta 나 .zshrc 에서만 PATH 를 잡은 설치는 대화형으로 한 번 더 본다
    if (!lines[0] && /^(zsh|bash)$/.test(path.basename(sh))) lines.push(L.parseClaudeProbe(await shellProbe(sh, ['-l', '-i', '-c', L.CLAUDE_PROBE_CMD], 8000)));
  }
  const c = scanClaude(lines);
  if (c) { S.claudeBin = c; probeMissAt = 0; return c; }
  if (lines.length) probeMissAt = Date.now();
  return null;
}
// force: 사용자가 "다시 확인"을 눌렀을 때(캐시와 부정 캐시를 건너뛴다). 저장된 경로는 매번 다시 검증한다. 동시 호출은 진행 중인 탐색을 나눠 쓴다
async function resolveClaude(force) {
  if (force) S.claudeBin = null;
  else if (S.claudeBin) { if (claudeOk(S.claudeBin)) return S.claudeBin; S.claudeBin = null; }
  while (resolving) { if (!force) return resolving; await resolving; }
  resolving = probeClaude(force === true).catch(() => null).finally(() => { resolving = null; });
  return resolving;
}

// ---- 설정 화면: 읽기 전용 점검 ----
const claudeDir = () => (process.env.CLAUDE_CONFIG_DIR && path.isAbsolute(process.env.CLAUDE_CONFIG_DIR) ? process.env.CLAUDE_CONFIG_DIR : path.join(os.homedir(), '.claude'));
const row = (id, status, key, params, action, extra) => ({ id, status, detail: { key, params: params || {} }, action: action || null, ...(extra || {}) });

async function checkAuth() {
  const bin = await resolveClaude();
  if (!bin) return row('auth', 'unknown', 'auth.noClaude', null, 'copyLogin');
  const r = await exec(bin, ['auth', 'status'], { timeout: 10000, cwd: os.homedir(), env: childEnv(true) });
  const a = L.parseAuthStatus(r.stdout); // 이메일·조직 필드는 여기서 버려진다
  if (!a) return row('auth', 'unknown', 'auth.fail', null, 'copyLogin');
  if (!a.loggedIn) return row('auth', 'need', 'auth.out', null, 'copyLogin');
  if (a.state === 'expired') return row('auth', 'need', 'auth.expired', { date: a.expiresAt }, 'copyLogin');
  if (a.state === 'soon') return row('auth', 'need', 'auth.soon', { plan: a.plan, date: a.expiresAt, days: a.daysLeft }, 'copyLogin');
  return a.expiresAt ? row('auth', 'ok', 'auth.ok', { plan: a.plan, date: a.expiresAt }) : row('auth', 'ok', 'auth.okNoDate', { plan: a.plan });
}

function checkHome() {
  if (S.homeNotice === 'failed') return row('home', 'need', 'home.failed');
  if (S.homeNotice === 'newer') return row('home', 'need', 'home.newer');
  return row('home', 'ok', 'home.ok');
}
async function checkHooks() {
  const installable = !!ROOT && isFileSafe(path.join(ROOT, 'install.sh'));
  if (!ROOT) return row('hooks', 'unknown', 'hooks.noInstall');
  const f = path.join(claudeDir(), 'settings.json');
  const res = readRegular(f, 1 << 20, false);
  let settings = {};
  if (!res) {
    let exists = true;
    try { fs.lstatSync(f); } catch { exists = false; }
    if (exists) return row('hooks', 'unknown', 'hooks.fail');
  } else {
    if (res.truncated) return row('hooks', 'unknown', 'hooks.fail');
    try { settings = JSON.parse(res.text); } catch { return row('hooks', 'unknown', 'hooks.fail'); }
  }
  let real = ROOT; try { real = fs.realpathSync(ROOT); } catch { /* 그대로 */ }
  const st = L.hookStatus(settings, [ROOT, real]);
  const missing = L.HOOK_EVENTS.filter((e) => !st[e]);
  if (!missing.length) return row('hooks', 'ok', 'hooks.ok');
  return row('hooks', 'need', 'hooks.missing', { list: missing.join(', ') }, installable ? 'install' : null);
}

async function checkDream() {
  const r = await exec('/bin/launchctl', ['print', 'gui/' + process.getuid() + '/com.maru.dream'], { timeout: 5000 });
  if (r.code === 0) return row('dream', 'ok', 'dream.ok');
  if (r.code !== null) return row('dream', 'need', 'dream.no');
  return row('dream', 'unknown', 'set.fail');
}

function checkAccessibility() {
  let ok = false;
  try { ok = systemPreferences.isTrustedAccessibilityClient(false) === true; } catch { return row('acc', 'unknown', 'set.fail', null, 'openAccessibility'); }
  return ok ? row('acc', 'ok', 'acc.ok') : row('acc', 'need', 'acc.no', null, 'openAccessibility');
}
function checkScreen() {
  let s = 'unknown';
  try { s = systemPreferences.getMediaAccessStatus('screen'); } catch { /* unknown */ }
  if (s === 'granted') return row('screen', 'ok', 'screen.granted');
  if (s === 'denied' || s === 'restricted' || s === 'not-determined') return row('screen', 'need', 'screen.' + s, null, 'openScreen');
  return row('screen', 'unknown', 'screen.unknown', null, 'openScreen');
}
const checkAutomation = () => row('auto', 'unknown', 'auto.unknown', null, 'openAutomation');

function checkResume() {
  const on = L.resumeSessionsOn(S.profile);
  return row('resume', on ? 'ok' : 'optional', on ? 'resume.on' : 'resume.off', null, null, { toggle: { on, available: !!S.profile, kind: 'resume' } });
}
function checkWsPreview() {
  const on = L.wsPreviewOn(S.profile);
  return row('wspv', on ? 'ok' : 'optional', on ? 'wspv.on' : 'wspv.off', null, null, { toggle: { on, available: !!S.profile, kind: 'wspv' } });
}
function checkAutoChild() {
  const on = S.approved.auto;
  return row('autochild', on ? 'ok' : 'optional', on ? 'autochild.on' : 'autochild.off', null, null, { toggle: { on, available: true, kind: 'autochild' } });
}
async function checkCalendar() {
  const on = !!(S.profile && S.profile.calendar);
  const toggle = { on, available: !!S.profile };
  if (!on) return row('cal', 'optional', 'cal.off', null, null, { toggle });
  if (S.cal.pending) return row('cal', 'unknown', 'cal.pending', null, null, { toggle });
  const helper = calHelperChoice(); // 도우미가 있으면 권한 상태를 직접 묻는다(권한 창은 띄우지 않는다)
  if (helper) {
    const r = await exec(helper, ['status'], { timeout: 5000, maxBuffer: 1 << 10, cwd: os.homedir() });
    const w = r.code === 0 ? L.calStatusWord(r.stdout) : 'unknown';
    if (w === 'denied') { calDropAll(); return row('cal', 'need', 'cal.fail', null, 'openCalendars', { toggle }); } // 거부되면 캐시한 일정도 버린다
    if (w === 'ask') return calLastFail ? row('cal', 'need', 'cal.fail', null, 'openCalendars', { toggle }) : row('cal', 'unknown', 'cal.ask', null, null, { toggle }); // 요청이 무시·시간 초과로 끝났으면 실패로 보인다
  }
  if (S.cal.ok) return row('cal', 'ok', 'cal.ok', { n: S.cal.events.length }, null, { toggle });
  return row('cal', 'need', 'cal.fail', null, 'openCalendars', { toggle });
}

// 텔레그램: 토큰·.env 는 읽지 않는다. tmux 세션(maru-telegram)과 launchd 등록 여부만 본다.
async function checkTelegram() {
  for (const tmux of ['/opt/homebrew/bin/tmux', '/usr/local/bin/tmux', '/usr/bin/tmux']) {
    if (!fs.existsSync(tmux)) continue;
    const r = await exec(tmux, ['has-session', '-t', '=maru-telegram'], { timeout: 3000 });
    if (r.code === 0) return row('tg', 'ok', 'tg.running');
    break;
  }
  const l = await exec('/bin/launchctl', ['print', 'gui/' + process.getuid() + '/com.maru.telegram'], { timeout: 5000 });
  if (l.code === 0) return row('tg', 'ok', 'tg.registered');
  return row('tg', 'optional', 'tg.off');
}

function checkMemory() {
  if (!ROOT) return row('mem', 'unknown', 'set.fail');
  let real; try { real = fs.realpathSync(ROOT); } catch { return row('mem', 'unknown', 'set.fail'); }
  const mem = path.join(claudeDir(), 'projects', L.projectSlug(real), 'memory');
  let names;
  try { names = fs.readdirSync(mem, { withFileTypes: true }); } catch { return row('mem', 'need', 'mem.none'); }
  const n = names.filter((d) => d.isFile() && d.name.endsWith('.md') && d.name !== 'MEMORY.md').length;
  const d = new Date();
  const day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  let journal = false;
  try { journal = fs.lstatSync(path.join(mem, 'journal', day + '.md')).isFile(); } catch { /* 없음 */ }
  return row('mem', 'ok', 'mem.ok', { n, j: journal ? 'yes' : 'no' });
}

// 각 점검은 병렬·개별 타임아웃. 초과/예외는 '확인 불가'.
async function settingsRows(recheckCalendar) {
  if (recheckCalendar && S.profile && S.profile.calendar) await readCalendar();
  const guard = (id, fn, ms) => withTimeout(Promise.resolve().then(fn).catch(() => row(id, 'unknown', 'set.fail')), ms, row(id, 'unknown', 'set.fail'));
  return Promise.all([
    ...(MANAGED ? [guard('home', checkHome, 1000)] : []), guard('auth', checkAuth, 20000), guard('hooks', checkHooks, 5000), guard('dream', checkDream, 6000),
    guard('acc', checkAccessibility, 3000), guard('screen', checkScreen, 3000), guard('auto', checkAutomation, 1000),
    guard('cal', checkCalendar, 1000), guard('resume', checkResume, 1000), guard('autochild', checkAutoChild, 1000), guard('wspv', checkWsPreview, 1000), guard('tg', checkTelegram, 8000), guard('mem', checkMemory, 3000),
  ]);
}

// 시스템 설정 창 열기: 허용 목록(L.SETTINGS_PANES)의 딥링크만. 그 밖의 URL 은 열지 않는다.
function openSettingsPane(key) {
  const url = L.settingsPaneUrl(key);
  if (!url) return false;
  shell.openExternal(url).catch(() => { /* 열기 실패는 무시 */ });
  return true;
}

// ---- install.sh (미리보기 → 확인 → 실제 실행) ----
let installPreviewAt = 0;
let installPreviewHash = null; // 미리보기 때 install.sh 의 sha256
let installPreviewCount = 0;
const hashInstall = () => { try { return crypto.createHash('sha256').update(fs.readFileSync(installSh())).digest('hex'); } catch { return null; } };
let installBusy = false;
const installEnv = async () => { await resolveClaude(); return { ...childEnv(true), MARU_LANG: curLang(), MARU_HOME: ROOT }; }; // install.sh 에 언어와 홈을 알린다(claude 폴더가 PATH 맨 앞)
const installSh = () => (ROOT ? path.join(ROOT, 'install.sh') : null);
async function previewInstall() {
  if (!ROOT || !isFileSafe(installSh())) return { ok: false, reason: 'noInstall' };
  if (installBusy) return { ok: false, reason: 'busy' };
  installBusy = true;
  try {
    const r = await exec('/bin/bash', [installSh(), '--dry-run'], { timeout: 60000, maxBuffer: 1 << 20, env: await installEnv() });
    const output = L.cleanBlock(r.stdout + (r.stderr ? '\n' + r.stderr : ''));
    if (r.err) { installPreviewAt = 0; installPreviewHash = null; return { ok: false, reason: 'failed', output }; }
    installPreviewAt = Date.now(); installPreviewHash = hashInstall(); installPreviewCount = L.parseInstallSections(r.stdout).length;
    return { ok: true, output, sections: L.parseInstallSections(r.stdout) };
  } finally { installBusy = false; }
}
async function runInstall() {
  if (!ROOT || !isFileSafe(installSh())) return { ok: false, reason: 'noInstall' };
  if (installBusy) return { ok: false, reason: 'busy' };
  if (!installPreviewAt || Date.now() - installPreviewAt > 10 * 60 * 1000) return { ok: false, reason: 'expired' }; // 미리보기를 본 뒤에만
  const want = installPreviewHash; const count = installPreviewCount;
  installPreviewAt = 0; installPreviewHash = null;
  if (!want || hashInstall() !== want) return { ok: false, reason: 'changed' }; // 미리보기 이후 install.sh 가 바뀌면 거부
  installBusy = true;
  try {
    // main 에서도 한 번 더 확인(렌더러 대화상자와 별개)
    const ans = await dialog.showMessageBox(S.win, { type: 'question', buttons: [tr('hooks.apply'), tr('common.cancel')], defaultId: 1, cancelId: 1, noLink: true, message: tr('hooks.confirmTitle', { n: count }), detail: tr('hooks.mainConfirm') });
    if (ans.response !== 0) return { ok: false, reason: 'cancelled' };
    const env = await installEnv(); // await 는 해시 확인 전에 끝낸다(확인과 실행 사이에 끼지 않게)
    if (hashInstall() !== want) return { ok: false, reason: 'changed' };
    const r = await exec('/bin/bash', [installSh()], { timeout: 120000, maxBuffer: 1 << 20, env });
    if (!r.err && S.setupState) saveSetup({ connect: 'done' }); // 연결이 끝났음을 기록한다(첫 설정 상태)
    return { ok: !r.err, output: L.cleanBlock(r.stdout + (r.stderr ? '\n' + r.stderr : '')) };
  } finally { installBusy = false; }
}

// ---- 캘린더(opt-in, 메모리에만) ----
// 읽기 방식은 이 한 곳에서 고른다: 패키징된 앱(또는 소스 실행 + 개발용 옵트인 환경변수 MARU_APP_CAL_HELPER=1)이고 EventKit 도우미(maru-cal)가 심볼릭 링크 아닌 일반 파일·실행 가능·소유자가 현재 사용자나 root(group/other 쓰기 없음)이며 패키징 시 앱 Resources 안이면 그것을, 아니면 osascript(느리다)를 쓴다.
// 소스 실행에서는 macOS 가 권한 요청을 터미널/Electron 에 붙여 사용 목적 문구가 없으므로 옵트인 없이는 도우미를 쓰지 않는다. 원문 텍스트를 만드는 부분만 다르고 큐·캐시·파서는 같다.
// 도우미는 execFile 로 셸 없이 부르고 인자는 검증된 정수에서만 만든다. 일정 내용은 디스크·로그에 쓰지 않는다(종료 코드만 본다).
let calHelperOk = false; // 도우미가 한 번이라도 정상으로 읽었으면(권한 확인됨) 짧은 제한 시간을 쓴다
let calLastFail = false; // 마지막 도우미 읽기가 권한 문제가 아닌 실패(시간 초과·신호로 종료 등)였는지 — 설정 줄이 "처음 물어봅니다"를 계속 말하지 않게
const calAborts = new Set(); // 진행 중인 도우미 호출의 AbortController(끄면 모두 죽인다)
let calFirstGate = Promise.resolve(); // 권한을 아직 모를 때는 도우미 호출을 한 번에 하나씩(시스템 권한 창이 겹치지 않게)
function calHelperChoice() {
  if (!app.isPackaged && process.env.MARU_APP_CAL_HELPER !== '1') return null;
  const helper = app.isPackaged ? path.join(process.resourcesPath, 'native', 'maru-cal') : path.join(__dirname, 'native', 'bin', 'maru-cal');
  let isFile = false, executable = false, owned = false, realHelper = null, realResources = null;
  try {
    const st = fs.lstatSync(helper); // 심볼릭 링크는 따라가지 않는다
    isFile = st.isFile();
    owned = (st.uid === process.getuid() || st.uid === 0) && (st.mode & 0o022) === 0;
    fs.accessSync(helper, fs.constants.X_OK); executable = true;
    realHelper = fs.realpathSync(helper); if (app.isPackaged) realResources = fs.realpathSync(process.resourcesPath);
  } catch { /* 없음 */ }
  return L.calChooseReader({ helper, isFile, executable, owned, packaged: app.isPackaged, devOptIn: process.env.MARU_APP_CAL_HELPER === '1', realHelper, realResources }) === 'helper' ? helper : null;
}
// kind: 'today' | 'month' | 'day' -> { err, stdout, perm }
async function calRead(kind, y, m, d) {
  const helper = calHelperChoice();
  const hargs = helper ? L.calHelperArgs(kind, y, m, d) : null;
  if (helper && hargs) {
    const run = async () => {
      if (!calOn()) return { err: new Error('cal'), stdout: '', perm: false }; // 첫 읽기 대기열에서 기다리는 동안 꺼졌으면 띄우지 않는다
      const ac = new AbortController(); calAborts.add(ac);
      let r;
      try { r = await exec(helper, hargs, { timeout: calHelperOk ? L.CAL_HELPER_MS : L.CAL_HELPER_FIRST_MS, maxBuffer: 1 << 20, cwd: os.homedir(), signal: ac.signal }); } finally { calAborts.delete(ac); }
      if (ac.signal.aborted) return { err: new Error('cal'), stdout: '', perm: false }; // 꺼져서 죽인 호출: 결과를 버린다
      const st = L.calHelperExit(r.code);
      if (st === 'ok') { calHelperOk = true; calLastFail = false; } else if (st === 'perm') { calHelperOk = false; calLastFail = false; } else calLastFail = true;
      return { err: st === 'ok' ? null : (r.err || new Error('cal')), stdout: st === 'ok' ? r.stdout : '', perm: st === 'perm' };
    };
    if (calHelperOk) return run();
    const p = calFirstGate.then(run, run); calFirstGate = p.catch(() => {});
    return p;
  }
  const script = kind === 'today' ? L.CAL_SCRIPT : kind === 'month' ? L.calMonthScript(y, m) : kind === 'day' ? L.calDayScript(y, m, d) : null;
  if (!script) return { err: new Error('cal'), stdout: '', perm: false };
  const args = []; for (const line of script) args.push('-e', line);
  const r = await exec('/usr/bin/osascript', args, { timeout: L.CAL_OSA_MS, maxBuffer: 1 << 20, cwd: os.homedir() });
  return { err: r.err, stdout: r.stdout, perm: false };
}
// 달 단위 읽기(달력 카드·하루 보기): 'YYYY-MM' -> { state: 'pending'|'ok'|'fail', events, at, busy, used }. 최대 3달, 달마다 15분에 한 번만 다시 읽고, 읽기는 한 번에 하나(도우미 10초·osascript 90초 제한).
const calMonths = new Map(); let calMonthQueue = Promise.resolve();
const CAL_MONTH_TTL_MS = 15 * 60 * 1000; const CAL_MONTH_MAX = 3;
const calOn = () => FAKE_DAY || (!SMOKE && !FAKE_PROJ && !!(S.profile && S.profile.calendar)); // 스모크·설정 꺼짐이면 읽지 않는다
function ensureCalMonth(ym) {
  const p = L.parseYm(ym);
  if (!p || FAKE_DAY || !calOn()) return;
  let c = calMonths.get(ym);
  if (c && (c.busy || Date.now() - c.at < CAL_MONTH_TTL_MS)) return;
  if (!c) {
    while (calMonths.size >= CAL_MONTH_MAX) { let old = null; for (const [k, v] of calMonths) if (!v.busy && (!old || v.used < calMonths.get(old).used)) old = k; if (!old) return; calMonths.delete(old); }
    c = { state: 'pending', events: {}, at: 0, busy: false, used: Date.now() }; calMonths.set(ym, c);
  }
  c.busy = true;
  calMonthQueue = calMonthQueue.then(async () => {
    if (!calOn() || calMonths.get(ym) !== c) return;
    const r = await calRead('month', p.year, p.month);
    if (!calOn() || calMonths.get(ym) !== c) return; // 읽는 동안 꺼졌거나 밀려났으면 버린다
    c.busy = false; c.at = Date.now();
    c.perm = !!r.perm;
    if (r.perm) c.events = {}; // 권한이 없으면 옛 일정을 계속 보여 주지 않는다
    if (r.err) c.state = 'fail'; else { c.state = 'ok'; c.events = L.parseCalendarMonth(r.stdout, p.year, p.month); }
  }).catch(() => { c.busy = false; c.at = Date.now(); if (c.state === 'pending') c.state = 'fail'; });
}
// -> { state, events } (아직 읽지 않았으면 pending 이고 읽기를 시작한다)
function calMonthGet(ym) {
  if (FAKE_DAY) return { state: 'ok', events: fakeMonthEvents(ym) };
  ensureCalMonth(ym);
  const c = calMonths.get(ym);
  if (c) c.used = Date.now();
  return c ? { state: c.state, events: c.events, perm: !!c.perm && c.state === 'fail' } : { state: 'pending', events: {} };
}
// 하루 상세 읽기(하루 보기가 열려 있을 때만): 'YYYY-MM-DD' -> { state, events, at, busy, started, used, fails, okAt }. 최대 5일, 하루마다 5분에 한 번만 다시 읽고, 달 읽기와 같은 큐를 쓴다(읽기는 한 번에 하나). 메모리에만 둔다.
// used = 그 날을 마지막으로 요청한 때(days:detail 마다 갱신). 큐에서 차례가 왔을 때 used 가 오래됐으면(이미 떠난 날) 읽지 않고 건너뛴다. 다시 읽기가 실패하면 이전 상세를 연속 2번·15분까지만 남기고 그 뒤에는 'fail' 이다.
const calDays = new Map();
const CAL_DAY_TTL_MS = 5 * 60 * 1000; const CAL_DAY_MAX = 5;
function ensureCalDay(day) {
  if (!L.validDay(day) || FAKE_DAY || !calOn()) return;
  const y = +day.slice(0, 4), m = +day.slice(5, 7), d = +day.slice(8, 10);
  if (!L.calDayScript(y, m, d)) return; // 날짜 검증
  let c = calDays.get(day);
  if (c) c.used = Date.now();
  if (c && (c.busy || Date.now() - c.at < CAL_DAY_TTL_MS)) return;
  if (!c) {
    while (calDays.size >= CAL_DAY_MAX) { const old = L.calDayVictim([...calDays]); if (old === null) return; calDays.delete(old); } // 가득 차면 쉬는 것, 없으면 아직 시작하지 않은 대기 중 가장 오래된 것을 밀어낸다
    c = { state: 'pending', events: [], at: 0, busy: false, started: false, used: Date.now(), fails: 0, okAt: 0 }; calDays.set(day, c);
  }
  c.busy = true; c.started = false;
  const fail = () => { c.busy = false; c.at = Date.now(); c.fails++; c.state = c.state === 'pending' ? 'fail' : L.calDayAfterFail(c, c.at); if (c.state === 'fail') c.events = []; };
  calMonthQueue = calMonthQueue.then(async () => {
    if (!calOn() || calDays.get(day) !== c) return;
    if (L.calDayJobStale(c.used, Date.now())) { c.busy = false; if (c.state === 'pending') calDays.delete(day); return; } // 이미 떠난 날: 읽지 않고(달 큐를 늦추지 않는다) 건너뛴다
    c.started = true;
    const r = await calRead('day', y, m, d);
    if (!calOn() || calDays.get(day) !== c) return; // 읽는 동안 꺼졌거나 밀려났으면 버린다
    c.perm = !!r.perm;
    if (r.perm) { c.busy = false; c.at = Date.now(); c.fails++; c.state = 'fail'; c.events = []; return; } // 권한 없음: 옛 상세를 남기지 않는다
    const evs = r.err ? null : L.parseCalendarDay(r.stdout, y, m, d); // null = 읽기 실패(상한 초과·형식 오류), []는 일정 없음
    if (!evs) { fail(); return; }
    c.busy = false; c.at = Date.now(); c.state = 'ok'; c.events = evs; c.fails = 0; c.okAt = c.at;
  }).catch(() => { if (calDays.get(day) === c) fail(); });
}
// -> { state, events } (아직 읽지 않았으면 pending 이고 읽기를 시작한다)
function calDayGet(day) {
  if (FAKE_DAY) return { state: 'ok', events: fakeDayDetail(day) };
  ensureCalDay(day);
  const c = calDays.get(day);
  if (c) c.used = Date.now();
  return c ? { state: c.state, events: c.events, perm: !!c.perm && c.state === 'fail' } : { state: 'pending', events: [] };
}
let calRun = null;
function calDropAll() { S.cal = { pending: false, ok: false, events: [] }; calMonths.clear(); calDays.clear(); }
function readCalendar() {
  if (!S.profile || !S.profile.calendar) { calDropAll(); for (const ac of calAborts) ac.abort(); calRun = null; return Promise.resolve(); } // 꺼지면 달·하루 캐시도 모두 버리고 진행 중인 도우미 호출은 죽인다
  if (FAKE_PROJ) return Promise.resolve();
  if (calRun) return calRun;
  S.cal = { ...S.cal, pending: true };
  const mine = calRun = calRead('today').then((r) => {
    if (!S.profile || !S.profile.calendar) S.cal = { pending: false, ok: false, events: [] }; // 읽는 동안 꺼졌으면 버림
    else if (r.perm) calDropAll(); // 권한이 없으면 메모리의 옛 일정도 모두 버린다
    else S.cal = r.err ? { pending: false, ok: false, events: [] } : { pending: false, ok: true, events: L.parseCalendarOutput(r.stdout) };
  }).finally(() => { if (calRun === mine) calRun = null; });
  return mine;
}

// ---- 업그레이드(다른 모듈 updater.js 계약에 연결만) ----
const upd = { raw: null, view: { status: 'unconfigured', current: VERSION }, dmgPath: null, busy: false, avail: false }; // avail: 마지막으로 성공한 확인 기준(error 는 유지)
async function checkUpdates(fetchRepo) {
  if (!S.updater || typeof S.updater.checkForUpdates !== 'function') { upd.raw = null; upd.view = { status: 'unconfigured', current: VERSION }; return upd.view; }
  try {
    const r = await withTimeout(S.updater.checkForUpdates({ currentVersion: VERSION, repoRoot: ROOT, fetchRepo: fetchRepo === true }), 30000, { status: 'error', current: VERSION });
    upd.raw = r; upd.view = L.sanitizeUpdate(r, VERSION);
  } catch { upd.raw = null; upd.view = { status: 'error', current: VERSION }; }
  if (upd.view.status !== 'available') upd.dmgPath = null;
  upd.avail = L.updKeepAvailable(upd.avail, upd.view.status);
  return upd.view;
}
// 이전 업데이트의 마무리 결과(한 번만 보여 준다)
async function finishPendingInstall() {
  if (!S.updater || typeof S.updater.finishPendingInstall !== 'function') return;
  try {
    const r = await withTimeout(Promise.resolve(S.updater.finishPendingInstall()), 15000, null);
    if (r && typeof r === 'object' && ['installed', 'rolledBack', 'failed'].includes(r.status)) {
      S.finishNotice = { status: r.status, version: L.cleanVersion(r.version), message: typeof r.message === 'string' ? L.cleanBlock(r.message, 400).split('\n')[0].slice(0, 200) : '' };
    }
  } catch { /* 무시 */ }
}
const errText = (e) => L.cleanBlock(String(e && e.message ? e.message : ''), 300).split('\n')[0].slice(0, 200);

// ---- IPC (좁은 API만, 입력 검증) ----
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
// @MX:ANCHOR [shell-ipc-origin] IPC 를 보낸 창과 프레임을 확인한다
// @MX:SPEC docs/specs/app-shell.md
// @MX:WARN 이 검사를 느슨하게 하지 않는다
// @MX:REASON 느슨해지면 다른 프레임이나 창이 모든 IPC 를 부를 수 있다
function fromMain(e) {
  if (!S.win || S.win.isDestroyed() || e.sender !== S.win.webContents) return false;
  const fr = e.senderFrame;
  return !!fr && fr === S.win.webContents.mainFrame && fr.url === INDEX_URL;
}

// 모든 pty 채널은 작업 공간 id 를 받고, main 의 표에 없는 id 는 조용히 버린다
const wsFrom = (e, id) => (fromMain(e) ? wsOf(id) : null);
ipcMain.handle('pty:start', (e, id, cols, rows) => {
  const w = wsFrom(e, id);
  if (!w || !int(cols, 2, 1000) || !int(rows, 2, 1000)) return false;
  if (w.term) { // 렌더러가 다시 붙은 경우(화면 복구): 이어서 흘려보내고, 크기를 한 번 흔들어 앱이 다시 그리게 한다
    try { w.term.resize(cols > 2 ? cols - 1 : cols + 1, rows); setTimeout(() => { try { if (w.term) w.term.resize(cols, rows); } catch { /* 종료 */ } }, 60); } catch { /* 종료 직후 */ }
    return true;
  }
  if (w.exited) return true; // 끝난 세션은 자동으로 되살리지 않는다(다시 시작은 pty:restart)
  return spawnPty(w, cols, rows);
});
ipcMain.handle('pty:restart', (e, id, cols, rows) => {
  const w = wsFrom(e, id);
  if (!w || !int(cols, 2, 1000) || !int(rows, 2, 1000)) return false;
  // 요청 표지(restartTicket): read:restart 와 ws:resume-prev 가 적는다. 한 번 쓰면 지운다. 표지가 없으면 restartResume 은 쓰지 않고 지운다(터미널의 다시 시작 등은 지금처럼 새 세션)
  const tk = w.restartTicket; w.restartTicket = null;
  let back = null;
  if (tk && tk.src === 'read') { // 읽기 화면의 다시 시작: 3초 안·같은 끝난 pty·여전히 끝난 상태일 때만. 어긋나면 아무것도 하지 않는다(살아 있는 세션을 끊지 않는다)
    const resumeSid = w.restartResume; w.restartResume = null;
    if (!L.restartTicketOk(tk, Date.now(), w.ptyGen, readEndedOf(w, Date.now()))) return false;
    back = tk.mode === 'resume' && L.validSessionUuid(resumeSid) ? resumeSid : null;
  } else if (tk && tk.src === 'resume-prev' && Date.now() - tk.at < 10000) back = L.validSessionUuid(w.restartResume) ? w.restartResume : null; // 10초 넘게 남은 표지는 쓰지 않는다(렌더러가 요청을 받지 못한 경우) // "원래 세션 열기"(ws:resume-prev)가 정한 값을 그대로 쓴다
  w.restartResume = null;
  killPty(w);
  w.fellBack = false; w.resumeFailed = false; w.fromTodo = false;
  w.claudeSid = null; w.claudeSidAt = null; w.resumeSid = null; w.pendingResume = back; w.prevSid = null; // 새 세션이면 새 uuid 는 spawnPty 가 만든다
  saveWsLater();
  return spawnPty(w, cols, rows);
});
ipcMain.on('pty:write', (e, id, data) => {
  const w = wsFrom(e, id);
  if (!w || typeof data !== 'string' || data.length > 1 << 20 || !w.term) return;
  if (L.isUserInput(data)) w.typedN = (w.typedN || 0) + 1; // 터미널이 스스로 보내는 응답은 입력으로 세지 않는다
  if (L.shouldDropPrev({ data, typedN: w.typedN || 0, hasPrev: !!w.prevSid })) { w.prevSid = null; saveWsLater(); } // 새 세션에서 첫 프롬프트를 보냈다
  w.draft = L.draftStep(w.draft, data); // 입력줄에 보내지 않은 글이 있을 것 같은가(원격 토글이 쓰던 글을 건드리지 않게)
  if (!L.isPassiveTermInput(data)) markIn(w, 'user'); // 터미널의 자동 응답(포커스·커서 위치·장치 속성·상태 보고·시작 질문의 답)과 단추 없는 마우스 움직임 보고만 입력이 아니다. 조금이라도 다르면 입력(isUserInput 은 방향키까지 응답으로 봐서 쓰지 않는다)
  w.term.write(data);
});
// 터미널 Esc 로 끊은 턴의 직전 글. 대화 기록은 Esc 시각마다 한 번만 읽는다(1초 폴링마다 읽지 않는다)
function escBackOf(w, now) {
  if (!(w.escAt > 0) || now - w.escAt > L.ESC_BACK_MS) return null;
  const interrupted = L.escInterrupted(readAgentState(w), w.escAt, now);
  if (!interrupted) return null;
  if (!w.escBack || w.escBack.at !== w.escAt) w.escBack = { at: w.escAt, text: talkLastUserTextOf(w) };
  return L.escBackView(w.escAt, now, interrupted, w.escBack.text);
}
// 사용자가 이 작업 공간 터미널에서 Esc 를 눌렀다(렌더러가 신뢰된 keydown 만 보낸다). busy/waiting 일 때만 시각을 적는다. 상태 파일은 쓰지 않는다
ipcMain.on('pty:esc', (e, id) => {
  const w = wsFrom(e, id);
  if (!w || !w.term) return;
  const now = Date.now();
  const st = L.effectiveAgent(readAgentState(w), now, w.lastOutputAt, undefined, w.escAt);
  if (st === 'busy' || st === 'waiting') w.escAt = now;
});
ipcMain.on('pty:resize', (e, id, cols, rows) => {
  const w = wsFrom(e, id);
  if (!w || !int(cols, 2, 1000) || !int(rows, 2, 1000) || !w.term) return;
  try { w.term.resize(cols, rows); } catch { /* 종료 직후 */ }
});
ipcMain.handle('ws:get', (e) => {
  if (!fromMain(e)) return null;
  const cur = wsOf(S.activeId);
  if (TEST_UI === 'readfill' && cur && cur.term && !cur.devFillSeeded) { // pty 가 뜬 뒤에만(spawnPty 가 띠를 비운다) // 시험 전용(MARU_APP_UI=readfill): 지어낸 띠 2개. pty·터미널에 쓰지 않는다
    cur.devFillSeeded = true; const en = curLang() === 'en';
    cur.readFills = L.readFillPush([], { id: 'devfill1', text: en ? 'Continue the project. Start by listing what is left.' : '프로젝트를 이어서 하자. 남은 일부터 정리해 줘.' }, L.READ_FILL_MAX);
    cur.readFills = L.readFillPush(cur.readFills, { id: 'devfill2', text: en ? 'I opened a sub-session: docs-review (~/work/docs). Check its report when it arrives, and keep going from there with the next step.' : '하위 세션을 직접 열었어: 문서 점검 (~/work/docs). 보고가 오면 이어서 봐 줘. 그 결과에 따라 다음 단계도 같이 정하자.' }, L.READ_FILL_MAX);
  }
  const list = wsView();
  if (cur && cur.noteKind && !cur.noteShownAt) cur.noteShownAt = Date.now(); // 활성 탭에 처음 보여 준 시각(그때부터 몇 초)
  return { list, active: S.activeId, collapsed: wsCollapsed(), consent: consentView() };
});
// 새로 시작한 탭의 안내에서 "원래 세션 열기": 남겨 둔 prevSid 를 main 이 다시 검증하고(폴더·기록·소유자·열려 있는 탭), 이 탭을 그 세션으로 다시 시작한다
ipcMain.handle('ws:resume-prev', async (e, id) => {
  const w = wsFrom(e, id);
  if (!w || !L.validSessionUuid(w.prevSid) || !w.term || !ROOT || !resumeActive()) return { ok: false, reason: 'invalid' };
  if (S.openingTodo || S.picking || S.closing || S.quitAsking || S.restarting) return { ok: false, reason: 'busy-ui' };
  if (!claudeFound()) return { ok: false, reason: 'not-ready' };
  const dec = L.decideTodoOpen({ sid: w.prevSid, cwd: w.cwd }, { projectsDir: projectsDirs()[0], nowMs: Date.now(), uid: process.getuid(), force: true, workspaces: openWorkspacesForDecision().filter((x) => x.id !== w.id), fs: decisionFs });
  if (dec.action === 'switch') { activate(dec.wsId); return { ok: true, mode: 'switched' }; } // 이미 다른 탭에서 열려 있다
  if (dec.action !== 'resume') return { ok: false, reason: dec.reason === 'no-transcript' ? 'no-transcript' : 'no-folder' };
  if (dec.recent && !w.prevClearSid && !(await confirmBox(tr('dlg.resumeLive.title'), tr('dlg.resumeLive.detail'), tr('dlg.resumeLive.ok')))) return { ok: false, reason: 'cancel' };
  if (wsOf(id) !== w || !w.term) return { ok: false, reason: 'invalid' };
  w.restartResume = dec.sid; w.restartTicket = { src: 'resume-prev', at: Date.now(), gen: w.ptyGen }; // 렌더러가 화면을 비우고 pty:restart 를 부르면 spawnPty 가 --resume 을 붙인다. 표지의 출처(resume-prev)로 읽기 화면 길과 구분한다
  sendToRenderer('pty:restart-request', w.id);
  return { ok: true, mode: 'resuming' };
});
ipcMain.handle('ws:activate', (e, id) => { if (!wsFrom(e, id)) return false; activate(id); return true; });
ipcMain.handle('ws:new', (e) => (fromMain(e) ? newWorkspaceFlow() : { ok: false, reason: 'invalid' })); // 경로는 렌더러가 주지 않는다(main 의 폴더 선택창)
ipcMain.handle('ws:close', (e, id) => (wsFrom(e, id) ? closeWorkspace(id) : { ok: false, reason: 'invalid' }));
// 작업 공간 이름 변경: 제목은 main 이 다시 무해화·40자 상한을 적용하고(비면 거부, 기존 제목 유지), 다른 작업 공간과 겹치면 " 2" 를 붙인다(자기 자신의 현재 제목은 겹침 대상이 아니다)
// 작업 공간 폴더를 Finder 에서 보인다. 렌더러는 작업 공간 id 만 보낸다(경로는 main 이 가진 w.cwd). pty 에는 아무것도 쓰지 않는다
ipcMain.handle('ws:reveal', (e, id) => {
  const w = wsFrom(e, id);
  if (!w || typeof w.cwd !== 'string' || !w.cwd) return { ok: false, reason: 'invalid' };
  if (ASK_FAKE()) return { ok: false, reason: 'invalid' }; // 시험·스모크 모드는 바깥 앱을 부르지 않는다
  let lst = null; let st = null; let real = '';
  try { lst = fs.lstatSync(w.cwd); real = fs.realpathSync(w.cwd); st = fs.statSync(real); } catch { /* 없음: 판정이 no-folder 로 거부한다 */ }
  const v = L.wsRevealVerdict({ lst, st, real, uid: process.getuid() });
  if (!v.ok) return { ok: false, reason: v.reason };
  try { shell.showItemInFolder(v.path); } catch { return { ok: false, reason: 'no-folder' }; }
  return { ok: true };
});
// ---- 답변 속 경로 열기 ----
// 후보 글(답변 속 코드 조각)을 작업 공간 폴더 기준으로 풀고 판정한다. 통과하면 { ok: true, path: realpath }
// 작업 공간 폴더 밖을 가리키는 글은 파일 시스템을 보지 않고 거부한다(응답 없는 볼륨의 경로로 읽기 화면을 멈추지 못하게)
async function openResolve(w, text, base) {
  try {
    if (!w || typeof w.cwd !== 'string' || !w.cwd) return { ok: false, reason: 'invalid' };
    const c = L.readPathCand(text);
    if (!c) return { ok: false, reason: 'invalid' };
    const abs = path.resolve(c.startsWith('/') ? c : c.startsWith('~/') ? path.join(os.homedir(), c.slice(2)) : path.join(w.cwd, c));
    const baseReal = typeof base === 'string' && base ? base : await fs.promises.realpath(w.cwd);
    if (!L.pathInside(abs, path.resolve(w.cwd)) && !L.pathInside(abs, baseReal)) return { ok: false, reason: 'outside' };
    const lst = await fs.promises.lstat(abs); const real = await fs.promises.realpath(abs); const st = await fs.promises.stat(real);
    return L.readOpenVerdict({ lst, st, real, baseReal, uid: process.getuid() });
  } catch { return { ok: false, reason: 'no-file' }; }
}
// 대화 항목의 경로 후보 가운데 지금 열 수 있는 것에 토큰(o)을 붙인다. 토큰은 작업 공간마다 따로이고 경로 글 하나에 하나다
async function openAnnotate(w, items) {
  const list = L.readPathPieces(items, L.READ_OPEN_MAX);
  if (!list.length || !w) return;
  if (!w.openTok) { w.openTok = new Map(); w.openByTok = new Map(); }
  let baseReal = ''; try { baseReal = await fs.promises.realpath(w.cwd); } catch { return; }
  const seen = new Map();
  for (const { piece, cand } of list) {
    let ok = seen.get(cand);
    if (ok === undefined) { ok = (await openResolve(w, cand, baseReal)).ok; seen.set(cand, ok); }
    if (!ok) continue;
    let tok = w.openTok.get(cand);
    if (!tok) { tok = crypto.randomBytes(12).toString('hex'); L.readOpenTokPut(w.openTok, w.openByTok, cand, tok, L.READ_OPEN_TOKENS_MAX); }
    piece.o = tok;
  }
}
// @MX:ANCHOR [read-open-path] 답변 속 파일을 기본 앱으로 연다
// @MX:SPEC docs/specs/app-shell.md
// @MX:WARN 렌더러가 준 값은 작업 공간 id 와 토큰뿐이다. 경로는 main 이 토큰으로 찾고 누를 때 다시 판정한다
// @MX:REASON 답변 글은 신뢰할 수 없다. 판정 없이 열면 작업 공간 밖 파일이나 실행 파일이 열린다
ipcMain.handle('read:open-path', async (e, id, token) => {
  const w = wsFrom(e, id);
  if (!w || !L.validOpenToken(token)) return { ok: false, reason: 'invalid' };
  if (ASK_FAKE()) return { ok: false, reason: 'invalid' }; // 시험·스모크 모드는 바깥 앱을 부르지 않는다
  const cand = w.openByTok ? w.openByTok.get(token) : null;
  if (!cand) return { ok: false, reason: 'invalid' };
  const v = await openResolve(w, cand);
  if (!v.ok) return { ok: false, reason: v.reason };
  try { const err = await shell.openPath(v.path); if (err) return { ok: false, reason: 'open' }; } catch { return { ok: false, reason: 'open' }; }
  return { ok: true };
});
ipcMain.handle('ws:rename', (e, id, title) => {
  const w = wsFrom(e, id);
  if (!w) return { ok: false, reason: 'invalid' };
  const clean = L.cleanWsTitle(title);
  if (!clean) return { ok: false, reason: 'title' };
  const next = L.uniqueTitle(clean, [...wss.values()].filter((o) => o !== w).map((o) => o.title));
  if (next === w.title) return { ok: true, title: w.title }; // 같은 제목이면 아무것도 하지 않는다
  w.title = next;
  wsChanged(true); // 즉시 저장 + 화면·메뉴·트레이 갱신
  return { ok: true, title: next };
});
// 작업 공간 순서 바꾸기: beforeId 는 같은 형제 묶음(최상위끼리·한 부모의 자식끼리)의 id 이거나 null(묶음 맨 끝). 검증·계산은 L.reorderWs. 같은 Map 을 비우고 다시 넣어 순서만 바꾼다(객체는 그대로)
ipcMain.handle('ws:reorder', (e, id, beforeId) => {
  const w = wsFrom(e, id);
  if (!w || (beforeId !== null && (typeof beforeId !== 'string' || !wss.has(beforeId)))) return { ok: false, reason: 'invalid' };
  const next = L.reorderWs([...wss.values()].map((o) => ({ id: o.id, parentId: o.parentId })), id, beforeId);
  if (!next) return { ok: false, reason: 'invalid' };
  const all = new Map(wss); wss.clear(); for (const k of next) wss.set(k, all.get(k));
  wsChanged(true); // 즉시 저장 + 화면·메뉴(⌘숫자 이름)·트레이 갱신
  return { ok: true };
});
ipcMain.handle('panels:get', (e) => (fromMain(e) ? panels() : null));
// 렌더러가 본 항목(shown = 제목+"\n"+프롬프트)이 main 의 index 번 항목과 같을 때만 처리. 쓰는 문장은 항상 main 의 프롬프트.
// 대상은 활성 작업 공간뿐(id 가 활성이 아니면 거부).
ipcMain.handle('quest:fill', (e, id, index, shown) => {
  const w = wsFrom(e, id);
  if (!w || !int(index, 0, S.cache.todos.length - 1)) return { ok: false, reason: 'invalid' };
  if (w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  const item = L.matchTodo(S.cache.todos, index, shown);
  if (!item) return { ok: false, reason: 'stale' };
  if (!item.prompt) return { ok: false, reason: 'no-prompt' }; // 사용자가 직접 할 일
  return deliverPrompt(w, item.prompt);
});
// ---- 할 일 클릭 -> 원래 세션으로 이동 + 입력줄에 채우기(Enter 는 보내지 않는다) ----
// 렌더러는 항목의 정체(index + shown)만 보낸다. 출처(data/todo-src.txt)·세션·폴더·기록 파일은 모두 main 이 파일에서 다시 확인한다.
const todoSrcFile = () => path.join(ROOT, 'data', 'todo-src.txt');
const readSrcEntries = () => (ROOT ? L.readTodoSrcFile(todoSrcFile(), nowSec(), process.getuid()) : []);
const srcCache = L.ttlCache(3000, readSrcEntries); // 화면 힌트용(클릭 때는 항상 새로 읽는다)
const projectsDirs = () => {
  const base = path.join(claudeDir(), 'projects'); const out = [base];
  try { const r = fs.realpathSync(base); if (r !== base) out.push(r); } catch { /* 없음 */ }
  return out;
};
// 훅이 알려 주는(상태 파일의 transcript_path 또는 마지막으로 본 값) 세션 uuid
function hookSessionUuid(w) {
  if (!w || !w.term) return null;
  const dirs = projectsDirs();
  const rec = readAgentState(w);
  return (rec && rec.transcript ? L.transcriptSessionId(rec.transcript, dirs) : null) || (w.lastTranscript ? L.transcriptSessionId(w.lastTranscript, dirs) : null);
}
// 열려 있는 작업 공간 -> Claude 세션 uuid: 훅 값 → (--resume 으로 띄웠고 훅 상태·입력이 없을 때) 그 uuid → 앱이 정해 준 claudeSid
function wsSessionUuid(w) {
  if (!w || !w.term) return null;
  const rec = readAgentState(w);
  return L.sessionUuidOf({ hookSid: hookSessionUuid(w), resumeSid: w.resumeSid, hasState: !!rec, typed: (w.typedN || 0) > 0, claudeSid: w.claudeSid });
}
function openWorkspacesForDecision() {
  return wsOrder().filter((w) => w.term).map((w) => {
    const rec = readAgentState(w);
    return { id: w.id, sid: wsSessionUuid(w), atMs: Math.max(rec && Number.isFinite(rec.atMs) ? rec.atMs : 0, w.lastOutputAt || 0), live: true };
  }).filter((x) => x.sid);
}
const decisionFs = { lstat: (p) => fs.lstatSync(p), stat: (p) => fs.statSync(p), realpath: (p) => fs.realpathSync(p) };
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
  if (!ROOT || !resumeActive() || !claudeFound()) return { ok: false, reason: 'not-ready' };
  const sid = w.term ? wsSessionUuid(w) : (L.validSessionUuid(w.endSid) ? w.endSid : (L.validSessionUuid(w.claudeSid) ? w.claudeSid : null));
  if (!sid) return { ok: false, reason: 'no-session' };
  const dec = L.decideTodoOpen({ sid, cwd: w.cwd }, { projectsDir: projectsDirs()[0], nowMs: Date.now(), uid: process.getuid(), force: true, workspaces: openWorkspacesForDecision().filter((x) => x.id !== w.id), fs: decisionFs });
  return L.endedResumeVerdict(dec, sid);
}
// @MX:ANCHOR [read-restart] 끝난 세션을 새로 또는 이어서 띄운다
// @MX:SPEC docs/specs/reading-view.md
ipcMain.handle('read:restart', async (e, arg) => {
  const w = arg && typeof arg === 'object' && typeof arg.id === 'string' ? wsFrom(e, arg.id) : null;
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
      if (!dirOk(w.cwd)) return { ok: false, reason: 'no-folder' }; // 작업 폴더가 없으면 새 세션을 띄울 수 없다
    } else {
      const v = endedResumeOf(w); // 단추를 누를 때는 캐시를 쓰지 않고 다시 검증한다
      if (!v.ok) return { ok: false, reason: v.reason };
      if (v.mode === 'switch') { activate(v.wsId); return { ok: true, mode: 'switched' }; } // 이미 다른 탭에서 열려 있다
      if (L.endedResumeRecent({ lastMs: v.lastMs, endedAt: w.exitedAt })) { // 끝난 뒤 앱 밖에서 이 세션을 다시 썼을 수 있다: ws:resume-prev 와 같은 확인 창
        if (!(await confirmBox(tr('dlg.resumeLive.title'), tr('dlg.resumeLive.detail'), tr('dlg.resumeLive.ok')))) return { ok: false, reason: 'cancel' };
        if (!stillEnded()) return { ok: false, reason: 'not-ended' }; // 확인 창 뒤에는 상태를 다시 검증한다
        const v2 = endedResumeOf(w);
        if (!v2.ok || v2.mode !== 'resume' || v2.sid !== v.sid) return { ok: false, reason: v2.ok ? 'not-ended' : v2.reason };
      }
      resumeSid = v.sid;
    }
    if (!stillEnded()) return { ok: false, reason: 'not-ended' };
    // 요청 표지: pty:restart 가 3초 안에, 같은 끝난 pty 를 가리키고 여전히 끝난 상태일 때만 받는다. restartResume 은 이 표지와 함께만 쓴다
    w.restartResume = resumeSid; w.restartTicket = { src: 'read', mode: arg.mode, at: Date.now(), gen };
    sendToRenderer('pty:restart-request', w.id); // 기존 다시 띄우기 길만 쓴다(pty 에 직접 쓰지 않는다)
    return { ok: true, mode: arg.mode === 'resume' ? 'resuming' : 'starting' };
  } finally { w.readRestartBusy = false; }
});
const pendingFills = new Map(); // token -> { wsId, gen, text, at }: 시간 안에 못 채웠을 때 "채우기" 로 다시 시도할 문장(main 이 만든 값만). gen = 그 pty 의 앱 세션 id
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const READY_TIMEOUT_MS = 20000; const READY_EXISTING_MS = 3000; const READY_POLL_MS = 250; // 새로 연 작업 공간은 20초, 이미 떠 있던 작업 공간은 3초(입력줄이 아니면 오래 기다릴 이유가 없다)
// 채우기 전 마지막 확인: 에이전트가 일하는 중이면 채우지 않는다
const agentBusy = (w) => { const st = wsState(w); return st === 'busy' || st === 'waiting'; };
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
      elapsedMs: Date.now() - t0, timeoutMs, exists, active: S.activeId === w.id, hasTerm: !!w.term, state: exists ? wsState(w) : 'exited', claudeOnly,
      claudeUp: claudeUpNow(w), bracketed: w.bracketed === true, quietMs: Date.now() - (w.lastOutputAt || 0), procName: termProc(w), typed: (w.typedN || 0) > typed0,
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
async function fillNewSession(text, why, canForce) {
  let w = wsOf(S.activeId);
  if (!(w && w.term && isMaruWs(w))) {
    w = wsOrder().find((x) => x.term && isMaruWs(x)) || null;
    if (w) activate(w.id);
  }
  let claudeOnly = false;
  if (!w) {
    if (!ROOT || !dirOk(ROOT)) return { ok: false, reason: 'no-maru' };
    if (wss.size >= L.WS_MAX) return { ok: false, reason: 'max' };
    if (!claudeFound()) return { ok: false, reason: 'not-ready' };
    w = addWorkspace(fs.realpathSync(ROOT)); w.expectClaude = true; claudeOnly = true;
    S.activeId = w.id; wsChanged(true);
  }
  const r = await fillWhenReady(w, text, claudeOnly, claudeOnly ? READY_TIMEOUT_MS : READY_EXISTING_MS);
  return { ...r, mode: 'new', fallback: why, ...(canForce ? { canForce: true } : {}) };
}
async function openTodoFlow(item, text, choice) {
  if (choice === 'new') return fillNewSession(text, null, false); // 오래된 세션 안내에서 사용자가 새 세션을 골랐다
  const entries = readSrcEntries();
  const dec = L.decideTodoOpen(L.findTodoSrc(entries, item), { projectsDir: projectsDirs()[0], nowMs: Date.now(), uid: process.getuid(), force: choice === 'original', workspaces: openWorkspacesForDecision(), fs: decisionFs });
  if (dec.action === 'switch') {
    const w = wsOf(dec.wsId);
    if (!w) return { ok: false, reason: 'stale' };
    activate(w.id);
    return { mode: 'switched', ...(await fillWhenReady(w, text, false, READY_EXISTING_MS)) };
  }
  if (dec.action === 'resume') {
    if (wss.size >= L.WS_MAX) return { ok: false, reason: 'max' };
    if (!claudeFound()) return { ok: false, reason: 'not-ready' };
    if (dec.recent && !(await confirmBox(tr('dlg.resumeLive.title'), tr('dlg.resumeLive.detail'), tr('dlg.resumeLive.ok')))) return { ok: false, reason: 'cancel' }; // 방금까지 쓴 세션: 다른 곳에서 열려 있을 수 있다
    if (wss.size >= L.WS_MAX) return { ok: false, reason: 'max' };
    let real = null; try { real = fs.realpathSync(dec.cwd); } catch { real = null; }
    if (!real || !dirOk(real)) return fillNewSession(text, 'no-folder', false);
    const w = addWorkspace(real); w.pendingResume = dec.sid; w.expectClaude = true; w.fromTodo = true; // fromTodo: 설정이 꺼져 있으면 저장하지 않는 임시 작업 공간. pty 는 렌더러가 화면에 올릴 때 시작된다(spawnPty 가 --resume 을 붙인다)
    S.activeId = w.id; wsChanged(true);
    const rr = await fillWhenReady(w, text, true);
    if (!rr.ok && w.resumeFailed && wss.get(w.id) === w) { // 이어 열기 실패("No conversation found" 등): 이 탭은 닫고 "원래 세션을 열 수 없음" 경로로
      const tsid = talkSid(w); killPty(w); removeStateFile(w); removeTalkFile(w, tsid); const idx = wsOrder().findIndex((x) => x.id === w.id); wss.delete(w.id);
      if (S.activeId === w.id) { const rest = wsOrder(); S.activeId = rest.length ? rest[Math.min(idx, rest.length - 1)].id : null; const nx = wsOf(S.activeId); if (nx) nx.noAsk = false; } // activate() 를 거치지 않고 활성이 된 작업 공간도 표시를 지운다
      wsChanged(true);
      return fillNewSession(text, 'no-transcript', false);
    }
    return { mode: 'resumed', ...rr };
  }
  if (dec.reason === 'too-old') return { ok: true, filled: false, mode: 'choose', reason: 'too-old' }; // 어디에도 채우지 않고 사용자가 고르게 한다
  return fillNewSession(text, dec.reason, false);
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
  if (!resumeActive() || !w || w.fx || typeof w.cwd !== 'string') return;
  const sid = w.term ? wsSessionUuid(w) : (L.validSessionUuid(w.endSid) ? w.endSid : (L.validSessionUuid(w.claudeSid) ? w.claudeSid : null));
  if (!sid) return;
  try {
    const t = fs.lstatSync(L.transcriptFileFor(projectsDirs()[0], fs.realpathSync(w.cwd), sid));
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
    const rec = w.term ? readAgentState(w) : null;
    out.push({ id: w.id, wsId: w.id, sid, cwd: w.cwd, title: w.title, live: true, atMs: Math.max(rec && Number.isFinite(rec.atMs) ? rec.atMs : 0, w.lastOutputAt || 0, w.claudeSidAt || 0) });
  }
  return out;
}
const pastCtx = (force) => ({ projectsDir: projectsDirs()[0], nowMs: Date.now(), uid: process.getuid(), force: force === true, workspaces: pastOpenWs(), fs: decisionFs });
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
function pastScan(cwd, real, only) {
  const uid = process.getuid(); const out = [];
  try {
    const base = projectsDirs()[0]; const dir = path.join(base, L.projectSlug(real));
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
function pastRows(only) {
  if (FAKE_PAST) return fakePastRows();
  if (!ROOT) return [];
  const sc = pastScope();
  if (!sc) return [];
  const memo = new Map();
  const here = (x) => { // 같은 폴더의 항목만 남긴다
    if (!x || typeof x.cwd !== 'string') return false;
    if (!memo.has(x.cwd)) { let r = null; try { r = fs.realpathSync(x.cwd); } catch { r = null; } memo.set(x.cwd, r === sc.real); }
    return memo.get(x.cwd);
  };
  const closed = resumeActive() ? L.readPastFile(pastFile(), process.getuid()).filter(here) : [];
  const ctx = pastCtx(false); const forced = { ...ctx, force: true };
  return L.pastMerge({ files: pastScan(sc.cwd, sc.real, L.validSessionUuid(only) ? only : null), open: ctx.workspaces.filter(here), closed, todos: readSrcEntries().filter(here), max: L.PAST_SCAN_MAX }).map((row) => {
    let dec = L.decideTodoOpen({ sid: row.sid, cwd: row.cwd }, ctx);
    if (dec.action === 'new' && dec.reason === 'too-old') { const f = L.decideTodoOpen({ sid: row.sid, cwd: row.cwd }, forced); if (f.action === 'resume') dec = { ...dec, lastMs: f.lastMs }; } // 줄에 보일 마지막 시각
    return { row, dec };
  });
}
ipcMain.handle('past:list', (e) => {
  if (!fromMain(e)) return { ok: false, reason: 'invalid' };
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
    if (!(await confirmBox(tr('past.old.title'), tr('past.old.detail'), tr('past.old.ok')))) return { ok: false, reason: 'cancel' };
    dec = L.decideTodoOpen({ sid, cwd: hit.row.cwd }, pastCtx(true));
  }
  if (dec.action === 'switch') {
    const w = wsOf(dec.wsId);
    if (!w) return { ok: false, reason: 'stale' };
    activate(w.id);
    return { ok: true, mode: 'switched' };
  }
  if (dec.action !== 'resume') return { ok: false, reason: dec.reason === 'no-folder' ? 'no-folder' : 'no-transcript' }; // 새 세션을 만들지 않는다
  if (!claudeFound()) return { ok: false, reason: 'not-ready' };
  if (dec.recent && !L.pastSkipRecent(hit.row.closedAt, dec.lastMs)) { // 방금까지 쓴 대화: 다른 곳에서 열려 있을 수 있다. 앱이 스스로 닫은 대화면 묻지 않는다
    if (!(await confirmBox(tr('dlg.resumeLive.title'), tr('dlg.resumeLive.detail'), tr('dlg.resumeLive.ok')))) return { ok: false, reason: 'cancel' };
    dec = L.decideTodoOpen({ sid, cwd: hit.row.cwd }, pastCtx(true)); // 확인 창을 기다리는 동안 바뀌었을 수 있다
    if (dec.action === 'switch') { const o = wsOf(dec.wsId); if (!o) return { ok: false, reason: 'stale' }; activate(o.id); return { ok: true, mode: 'switched' }; }
    if (dec.action !== 'resume') return { ok: false, reason: dec.reason === 'no-folder' ? 'no-folder' : 'no-transcript' };
  }
  // 고른 대화를 활성 작업 공간에서 연다(/resume 과 같은 결과). 그 작업 공간의 claude 를 끝내고 --resume <uuid> 로 다시 띄운다
  const sameWs = (w) => { if (!w || w.fx || wsOf(S.activeId) !== w) return false; try { return fs.realpathSync(w.cwd) === fs.realpathSync(dec.cwd); } catch { return false; } };
  const w = wsOf(S.activeId);
  if (!sameWs(w)) return { ok: false, reason: 'stale' };
  if (w.term && ['busy', 'waiting'].includes(wsState(w))) { // 지금 대화가 일하는 중이거나 답을 기다리면 묻는다
    if (!(await confirmBox(tr('past.swap.title'), tr('past.swap.detail'), tr('past.swap.ok')))) return { ok: false, reason: 'cancel' };
    if (!sameWs(w)) return { ok: false, reason: 'stale' };
    const again = L.decideTodoOpen({ sid, cwd: hit.row.cwd }, pastCtx(true)); // 확인 창을 기다리는 동안 바뀌었을 수 있다
    if (again.action !== 'resume') return { ok: false, reason: 'stale' };
  }
  pastRemember(w); // 밀려나는 대화의 제목을 남긴다
  w.restartResume = dec.sid; w.restartTicket = { src: 'resume-prev', at: Date.now(), gen: w.ptyGen }; w.startNote = 'resumed'; // 렌더러가 화면을 비우고 pty:restart 를 부르면 spawnPty 가 --resume 을 붙인다(ws:resume-prev 와 같은 길)
  sendToRenderer('pty:restart-request', w.id);
  return { ok: true, mode: 'resumed' };
}
let openingPast = false;
const pastBusy = () => openingPast || S.openingTodo || S.picking || S.closing || S.quitAsking || S.restarting;
ipcMain.handle('past:open', async (e, sid) => {
  if (!fromMain(e) || !L.validSessionUuid(sid)) return { ok: false, reason: 'invalid' };
  if (FAKE_PAST) return { ok: false, reason: 'no-folder' };
  if (pastBusy()) return { ok: false, reason: 'busy-ui' };
  openingPast = true;
  try { return await openPastFlow(sid); } catch { return { ok: false, reason: 'invalid' }; } finally { openingPast = false; }
});
// 「폴더 골라 이어 열기」: 폴더는 main 의 선택 창이 정한다. 그 폴더에 작업 공간을 열고 세션 id 없는 --resume 으로 시작한다(Claude Code 의 대화 고르기 화면이 터미널에 뜬다)
ipcMain.handle('past:pick', async (e) => {
  if (!fromMain(e)) return { ok: false, reason: 'invalid' };
  if (FAKE_PAST) return { ok: false, reason: 'cancel' };
  if (pastBusy()) return { ok: false, reason: 'busy-ui' };
  if (wss.size >= L.WS_MAX) return { ok: false, reason: 'max' };
  if (!ROOT || !claudeFound()) return { ok: false, reason: 'not-ready' };
  S.picking = true;
  try {
    const opts = { title: tr('dlg.pick.title'), buttonLabel: tr('dlg.pick.ok'), defaultPath: os.homedir(), properties: ['openDirectory'] };
    const r = S.win && !S.win.isDestroyed() ? await dialog.showOpenDialog(S.win, opts) : await dialog.showOpenDialog(opts);
    if (r.canceled || !Array.isArray(r.filePaths) || r.filePaths.length !== 1) return { ok: false, reason: 'cancel' };
    let real = null; try { real = fs.realpathSync(r.filePaths[0]); } catch { real = null; }
    if (!real || !dirOk(real)) return { ok: false, reason: 'dir' };
    if (wss.size >= L.WS_MAX) return { ok: false, reason: 'max' };
    const w = addWorkspace(real); w.pendingPick = true; w.expectClaude = true;
    S.activeId = w.id; wsChanged(true);
    return { ok: true, mode: 'pick', id: w.id };
  } catch { return { ok: false, reason: 'invalid' }; } finally { S.picking = false; }
});
// @MX:ANCHOR [todo-open-ipc] 할 일 클릭을 받아 세션으로 이동한다
// @MX:SPEC docs/specs/todos.md
// @MX:WARN 출처 세션의 폴더와 기록 경로를 main 에서 다시 확인하고 Enter 를 보내지 않는다
// @MX:REASON 확인을 빼면 렌더러가 임의 폴더로 세션을 열게 된다(R9)
ipcMain.handle('todos:open', async (e, index, shown, choice) => {
  if (!fromMain(e) || !int(index, 0, Math.max(0, S.cache.todos.length - 1)) || typeof shown !== 'string' || !(choice === undefined || choice === null || choice === 'new' || choice === 'original')) return { ok: false, reason: 'invalid' };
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
  if (!fromMain(e) || typeof token !== 'string' || token.length > 32) return { ok: false, reason: 'invalid' };
  if (S.openingTodo || S.picking || S.closing || S.quitAsking || S.restarting) return { ok: false, reason: 'busy-ui' };
  const p = pendingFills.get(token);
  const w = p ? wsOf(p.wsId) : null;
  const chk = L.retryCheck(p, { exists: !!w && wss.get(w.id) === w && !!w.term, gen: w ? (w.sessionId || '') : '' }, Date.now()); // 같은 pty 이고 5분 안일 때만
  if (!chk.ok) { pendingFills.delete(token); return { ok: false, reason: 'stale' }; }
  if (w.id !== S.activeId) activate(w.id); // 사용자가 직접 누른 것이므로 그 작업 공간으로 옮긴다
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
  if (!fromMain(e) || !int(index, 0, Math.max(0, S.cache.todos.length - 1)) || (kind !== 'done' && kind !== 'skip') || typeof shown !== 'string') return { ok: false, reason: 'invalid' };
  const item = L.matchTodo(S.cache.todos, index, shown);
  if (!item) return { ok: false, reason: 'stale' };
  const entry = L.makeTodoDone(item, kind, nowSec());
  if (!entry) return { ok: false, reason: 'unsupported' }; // | · 개행 · 제어문자가 든 제목은 기록하지 않는다
  if (PERSIST) loadTodoDone(); // 파일을 직접 고친 경우를 반영
  if (!commitTodoDone(L.addTodoDone(S.todoDone, [entry], nowSec()))) return { ok: false, reason: 'save' };
  return { ok: true, id: rememberMarks([entry]) };
});
// 되돌리기: main 이 방금 쓴 그 줄만 파일에서 뺀다(id 는 main 이 준 것만)
ipcMain.handle('todos:undo', (e, id) => {
  if (!fromMain(e) || typeof id !== 'string' || !recentMarks.has(id)) return { ok: false, reason: 'invalid' };
  const entries = recentMarks.get(id);
  if (PERSIST) loadTodoDone();
  if (!commitTodoDone(L.removeTodoDone(S.todoDone, entries))) return { ok: false, reason: 'save' };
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
  markIn(w, 'sub'); w.term.write('\x1b[200~' + text + '\x1b[201~'); // 붙여넣기로 감싸 Enter 없이 입력줄에만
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
  wsChanged(false);
  return { ok: true, held: true };
}
// 읽기 화면 켜짐 알림(렌더러 -> main): 작업 공간마다 불리언만 받는다. 모르면 거짓(터미널에 쓰는 지금 동작)
ipcMain.on('read:on', (e, id, on) => {
  const w = wsFrom(e, id);
  if (!w || typeof on !== 'boolean') return;
  const changed = w.readOn !== on;
  w.readOn = on;
  if (changed) askPoll(); // 읽기 화면을 끄면 askon 을 바로 지운다
});
// 질문 카드의 답 보내기 / 터미널에서 답하기. 렌더러는 번호만 보낸다(label 글자는 쓰지 않는다): main 이 자기가 읽은 요청에서 label 을 찾아 값을 만든다.
// 순서: 보낸 창·작업 공간 -> 활성 -> 네이티브 창 없음 -> 지금 살아 있는 요청과 askId 일치 -> 시간 -> (answer) 번호·직접 입력 검증과 값 만들기 -> 세션 id·요청 파일이 아직 같은지 다시 확인 -> 답 파일 쓰기(임시 + rename, 모드 600) -> askId 닫기. 같은 요청에는 두 번 쓰지 않는다
// @MX:ANCHOR [ask-answer-ipc] 카드의 답을 받아 검증하고 서명해 쓴다
// @MX:SPEC docs/specs/ask-hook.md
// @MX:WARN 앱이 답을 스스로 만들거나 터미널에 쓰는 코드를 넣지 않는다
// @MX:REASON 넣으면 사용자 대신 답하게 되어 R2·R11 이 깨진다
ipcMain.handle('read:ask-answer', (e, id, payload) => {
  const w = wsFrom(e, id);
  if (!w || !payload || typeof payload !== 'object' || Array.isArray(payload) || (payload.action !== 'answer' && payload.action !== 'terminal' && payload.action !== 'chat')) return { ok: false, reason: 'invalid' };
  if (w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  if (S.picking || S.closing || S.quitAsking || S.restarting || S.openingTodo) return { ok: false, reason: 'busy-ui' };
  const ask = w.ask;
  if (!ask || typeof payload.askId !== 'string' || ask.id !== payload.askId || askDoneOf(w).includes(ask.id) || w.readOn !== true) return { ok: false, reason: 'stale' };
  const nowMs = Date.now();
  if (!L.askTimeLeftOk(ask.until, nowMs / 1000)) return { ok: false, reason: 'expired' }; // 3초 미만 남았으면 훅이 받기 전에 끝난다
  let built = null;
  if (payload.action === 'answer') { built = L.askBuildAnswer(ask, payload.picks, nowMs / 1000); if (!built.ok) return { ok: false, reason: built.reason }; }
  if (!ASK_FAKE()) {
    if (!w.term || talkSid(w) !== ask.sid) return { ok: false, reason: 'stale' };
    const live = askReadReq(w, ask.sid, nowMs / 1000); // 훅이 이미 끝났으면(요청 파일이 사라졌다) 쓰지 않는다
    if (!live || live.id !== ask.id || live.pid !== ask.pid) return { ok: false, reason: 'stale' };
    const signText = L.askSignText(ask, payload.action, built ? built.answers : {}); const sig = signText ? askSign(signText) : '';
    const json = sig ? L.askAnswerJson(ask, payload.action, built ? built.answers : {}, sig) : null;
    if (!json || !askWriteAns(ask.sid, json)) return { ok: false, reason: 'save' };
  }
  const done = askDoneOf(w); done.push(ask.id); while (done.length > ASK_DONE_MAX) done.shift();
  w.ask = null;
  const byRead = payload.action === 'answer';
  w.askedRec = { id: ask.id, by: byRead ? 'read' : payload.action === 'chat' ? 'chat' : 'terminal', at: nowMs, sid: ask.sid, state: (byRead || payload.action === 'chat') && !ASK_FAKE() ? 'wait' : 'ok', answers: built ? built.summary : [] }; // wait: 훅이 요청 파일을 지울 때까지 3초 기다린다(askAckPoll)
  wsChanged(false);
  return { ok: true };
});
// 띠에서 "채우기"/"버리기": 렌더러는 띠의 id 만 보낸다. main 이 대기열에서 빼면서(없으면 stale) 자기가 가진 글을 돌려준다. 활성 작업 공간만
ipcMain.handle('read:fill-take', (e, id, fid) => {
  const w = wsFrom(e, id);
  if (!w || typeof fid !== 'string' || fid.length > 32) return { ok: false, reason: 'invalid' };
  if (w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  const r = L.readFillTake(w.readFills, fid);
  if (!r) return { ok: false, reason: 'stale' };
  w.readFills = r.list; wsChanged(false);
  return { ok: true, text: r.item.text };
});
ipcMain.handle('read:fill-drop', (e, id, fid) => {
  const w = wsFrom(e, id);
  if (!w || typeof fid !== 'string' || fid.length > 32) return { ok: false, reason: 'invalid' };
  if (w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  const r = L.readFillTake(w.readFills, fid);
  if (!r) return { ok: false, reason: 'stale' };
  w.readFills = r.list; wsChanged(false);
  return { ok: true };
});
// 파일 끌어다 놓기: 렌더러(preload 의 webUtils)가 준 경로 문자열만 받는다. 활성 작업 공간에만, 파일 내용은 읽지 않는다.
// 모달·상세 화면은 렌더러가 먼저 막고, main 은 자기 네이티브 창이 열려 있을 때 거부한다.
ipcMain.handle('files:drop', (e, id, paths) => {
  const w = wsFrom(e, id);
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
  markIn(w, 'drop'); w.term.write(text); w.draft = true; // Enter 는 보내지 않는다
  return { ok: true };
});

// 읽기 화면 입력창에 파일 경로를 끼워 넣을 글(L.buildDropMessage: 경로마다 따옴표로 감싼 글)을 돌려준다. 터미널에는 아무것도 쓰지 않는다(markIn·draft 를 건드리지 않는다). 파일 내용은 읽지 않는다. 글만 돌려준다.
// 판정(순서·빈도 제한)은 L.readDropGate 가 한다: 그 작업 공간의 읽기 화면이 켜져 있다고 main 이 알고(w.readOn) pty 가 살아 있을 때만 받는다. 파일 시스템 확인(lstat)만 여기서 한다
ipcMain.handle('read:drop-paths', (e, id, paths) => {
  const w = wsFrom(e, id);
  const g = L.readDropGate({ hasWs: !!w, isArray: Array.isArray(paths), count: Array.isArray(paths) ? paths.length : 0, active: !!w && w.id === S.activeId, nativeBusy: !!(S.picking || S.closing || S.quitAsking || S.restarting), readOn: !!w && w.readOn === true, hasTerm: !!w && !!w.term, stamps: w ? w.readDropStamps : null, nowMs: monoMs(), paths });
  if (w && Array.isArray(g.stamps)) w.readDropStamps = g.stamps.slice(-L.READ_DROP_RATE_MAX);
  if (!g.ok) return { ok: false, reason: g.reason };
  for (const p of paths) {
    try { const st = fs.lstatSync(p); if (!(st.isFile() || st.isDirectory() || st.isSymbolicLink())) return { ok: false, reason: 'missing' }; } catch { return { ok: false, reason: 'missing' }; }
  }
  return { ok: true, text: g.text };
});

// ---- 원격 제어(Remote Control) 토글 ----
// 사용자가 누르면 활성 작업 공간 세션 입력줄에 고정 문장 `/remote-control` 을 붙여넣기로 감싸 넣고 Enter 를 보낸다(켜기·끄기 모두 같은 명령). 렌더러가 준 글은 어디에도 쓰지 않는다.
// 처음 쓸 때 Claude Code 가 터미널에서 묻는 동의는 앱이 대신 답하지 않는다. 연결 여부는 확인된 증거(훅 기록의 rc, 터미널의 "/remote-control is active")로만 정한다.
const RC_COMMAND = '\x1b[200~/remote-control\x1b[201~\r';
function rcViewOf(w, rec, now) {
  const base = { hookRc: rec ? rec.rc === true : undefined, hookAt: rec ? rec.atMs : NaN, seenAt: w.rcSeenAt || 0, asked: w.rcAsked || null, askedAt: w.rcAskedAt || 0, now };
  return L.rcView(base);
}
// 입력줄에 문장을 써 넣어도 되는지 가리는 입력(rcToggle 과 읽기 화면 입력창이 같은 판정을 쓴다)
function sendCtxOf(w, now) {
  const state = wsState(w); const quietMs = now - (w.lastOutputAt || 0); const bp = w.bracketed === true;
  // 훅 기록 전(none)의 준비 판정은 하위 세션 브리핑 채우기(prefillChild)와 같은 fillStep 이다: Claude 가 떴고(claudeUpNow) 붙여넣기 모드이며 출력이 READY_QUIET_MS 이상 조용하고 포그라운드가 셸이 아니다
  const ready = !!w.term && L.fillStep({ elapsedMs: 0, timeoutMs: 1, exists: true, active: true, hasTerm: true, state, claudeOnly: true, claudeUp: claudeUpNow(w), bracketed: bp, quietMs, procName: termProc(w), typed: false }).do === 'fill';
  return { hasTerm: !!w.term, shellFront: shellFront(w), bracketed: bp, state, dirty: w.draft === true, quietMs, ready,
    cc: !!w.term && L.isClaudeUi({ launched: !!ROOT && !w.fx && !SMOKE, state, claudeFound: claudeFound() }) };
}
// 문장을 쓴다(RC_COMMAND 고정 문장뿐). asked: 이번 요청의 방향
function rcSend(w, now, asked) {
  markIn(w, 'rc'); w.term.write(RC_COMMAND); // 원격 토글도 터미널 입력이다: 읽기 입력창은 다음 답변이 끝날 때까지 잠긴다
  // typedN 은 올리지 않는다: 이 문장은 사용자가 쓴 첫 프롬프트가 아니라서 shouldDropPrev(이전 세션 포인터 버리기)·sessionUuidOf(이어 열기 uuid 신뢰)가 달라지면 안 된다
  w.rcAsked = asked; w.rcAskedAt = now; w.draft = false;
  wsChanged(false);
  return { ok: true, asked };
}
let rcConfirming = false; // 「원격 확인 중」 확인 창이 떠 있는 동안 다시 누르지 못하게
async function rcToggle(w) {
  if (!w || w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  if (S.picking || S.closing || S.quitAsking || S.restarting || rcConfirming) return { ok: false, reason: 'busy-ui' };
  const now = Date.now();
  const view = rcViewOf(w, readAgentState(w), now);
  const can = L.rcCanSend({ ...sendCtxOf(w, now), view });
  if (can.ok) return rcSend(w, now, view === 'on' ? 'off' : 'on');
  if (can.reason !== 'unknown') return can;
  // 「원격 확인 중」: 나머지 조건이 모두 맞을 때만 확인 창을 띄우고, 승인하면 조건을 다시 보고 한 번 더 보낸다(rcCanSend 의 unknown 거부는 그대로다)
  const pre = L.rcCanSendConfirmed({ ...sendCtxOf(w, now), view });
  if (!pre.ok) return pre;
  rcConfirming = true;
  const term = w.term;
  let yes = false; let snap = null;
  try {
    yes = await confirmBox(tr('rc.confirm.title'), tr('rc.confirm.detail'), tr('rc.confirm.ok'));
    if (yes) snap = await readSnapOf(w); // 터미널 화면(읽기 보내기와 같은 읽기). 확인 창이 떠 있던 동안 질문 창이 떴을 수 있다
  } finally { rcConfirming = false; }
  if (!yes) return { ok: false, reason: 'cancel' };
  // 아래에는 기다리는 곳이 하나도 없다: 화면을 받은 같은 틱에서 조건을 다시 보고 곧바로 쓴다(readSendChecked 와 같은 순서)
  const now2 = Date.now();
  if (!wss.has(w.id) || w.id !== S.activeId || w.term !== term || S.picking || S.closing || S.quitAsking || S.restarting) return { ok: false, reason: 'inactive' };
  const view2 = rcViewOf(w, readAgentState(w), now2);
  const v = L.rcResendVerdict({ ctx: { ...sendCtxOf(w, now2), view: view2 }, boxOk: L.promptBoxCheck(snap).ok, rcAsked: w.rcAsked }); // 표시가 풀렸으면 보내지 않고, 화면에 빈 입력줄 상자가 없으면 쓰지 않는다
  if (v.act !== 'send') return { ok: false, reason: v.reason };
  return rcSend(w, now2, v.asked); // 앞 요청의 방향을 다시 요청한다
}
ipcMain.handle('rc:toggle', (e, id) => {
  const w = wsFrom(e, id);
  if (!w) return { ok: false, reason: 'invalid' };
  return rcToggle(w);
});
// 켜기를 요청했는데 60초 뒤 꺼짐으로 확정되면 이유를 한 번 알린다(요청마다 한 번, 요청 뒤 3분까지). 켜짐을 본 기록은 요청이 걸린 모든 작업 공간에서 남기고, 알림은 활성 작업 공간 몫만 띄운다. 표시 값 rcView 는 바꾸지 않는다
function trackRc() {
  const now = Date.now();
  for (const w of wsOrder()) {
    if (!w.term || !w.rcAsked) continue;
    const view = rcViewOf(w, readAgentState(w), now);
    if (view === 'on' && w.rcAsked === 'on') w.rcOnSeenAt = w.rcAskedAt; // 이 요청 동안 연결된 적이 있다: 나중에 꺼져도 「켜지지 않았다」고 알리지 않는다
    if (w.id !== S.activeId) continue;
    if (L.rcOnFailed({ asked: w.rcAsked, askedAt: w.rcAskedAt, view, now, seenOn: w.rcOnSeenAt === w.rcAskedAt, notedAt: w.rcNotedAt })) { w.rcNotedAt = w.rcAskedAt; sendToRenderer('ui:rc-fail', w.id); }
  }
}

// ---- 읽기 화면 입력창: 글을 붙여넣기로 감싸 넣고 Enter 를 보낸다 ----
// 렌더러의 판단을 믿지 않는다. 순서: 보낸 창·작업 공간 -> 글 정리(L.readCleanSend) -> 세션 검사(L.readCanSend: Claude 가 앞에 있고(포그라운드 이름 허용 목록) 훅의 원래 기록이 idle 이고 그 시각에 assistant 줄이 있고 그 뒤 터미널 입력이 없고 백그라운드 작업이 없고 출력이 조용하고 입력줄이 비어 있을 때만) -> 500ms 빈도 제한 -> 쓰기.
// 원칙: "방금 답변이 정상으로 끝났고 그 뒤로 터미널에 아무 입력도 없었다"가 확인될 때만 보낸다. 애매하면 거부한다(사용자는 터미널에 직접 치면 된다). 거부 이유: nosession·notclaude·waiting·busy·first·failed·touched·settling·draft
// 시각은 모두 밀리초다: 상태 기록의 atMs(훅의 초 단위 at 을 파일 mtime 으로 다듬은 값), 대화 기록의 at(초)은 L.talkLast 가 밀리초로 바꾼다, w.ptyInAt·w.ptyStartAt 은 Date.now()
// 쓰기는 RC_COMMAND 와 같은 모양(붙여넣기 시작·끝 표시 + \r 을 한 번에)이고, 입력 집계·초안 추적은 pty:write 와 같다(사용자가 쓴 프롬프트이므로 typedN 을 올린다)
const READ_SEND_GAP_MS = 500;
// 보내도 되는지 가리는 입력(L.readCanSend 의 c). 화면에 그리는 상태(derivedState)와 같은 값을 쓴다. 훅이 도는 곳: 저장소 루트(프로젝트 설정)와 래퍼가 훅을 붙인 세션(표지)
// 대화 기록 파일의 마지막 줄 { role, at(밀리초) } | null. 끝 2MB 만 동기로 읽고(기록 한 줄은 글 200000자까지라 2MB 를 넘지 않는다)(마지막 줄 하나만 필요하다) 파일의 mtime·크기가 같으면 캐시를 쓴다(sr 이 1초마다 불린다).
// 줄 해석·단위 변환(초 -> 밀리초)은 L.talkLast. 파일이 없거나 일반 파일이 아니거나 읽지 못하면 null(= 거부 쪽)
const TALK_TAIL_BYTES = 1 << 21;
const talkTailCache = new Map(); // 작업 공간 id -> { sid, mtime, size, last, pv(L.talkPreview 의 결과 | null) }
function talkLastOf(w) { const e = talkTailOf(w, false); return e ? e.last : null; } // 보내기 판정의 입력: 이전과 같은 값
// @MX:ANCHOR [shell-ws-row-talk] 작업 공간 목록 줄의 마지막 말과 시각을 만든다
// @MX:SPEC docs/specs/app-shell.md
// 작업 공간 목록 줄의 값: { preview: { role, text } | null, lastAt(밀리초) | null }. 끄기 설정(profile.wsPreview)이 꺼져 있으면 main 이 preview 를 비운다(시각은 남는다)
function talkViewOf(w) {
  const e = talkTailOf(w, true);
  const pv = e && e.pv && L.wsPreviewOn(S.profile) ? { role: e.pv.role, text: e.pv.text } : null;
  return { preview: pv, lastAt: e && e.last ? e.last.at : null };
}
function talkTailOf(w, peek) {
  const sid = talkSid(w, peek); const file = talkFileOf(sid);
  if (!file || SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return null;
  let fd = null;
  try {
    const ls = fs.lstatSync(file);
    if (!ls.isFile() || ls.size < 1 || ls.size > L.TALK_FILE_MAX) return null;
    const c = talkTailCache.get(w.id);
    if (c && c.sid === sid && c.mtime === ls.mtimeMs && c.size === ls.size) return c;
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size < 1 || st.size > L.TALK_FILE_MAX) return null;
    const len = Math.min(st.size, TALK_TAIL_BYTES); const buf = Buffer.alloc(len);
    const got = fs.readSync(fd, buf, 0, len, st.size - len);
    const last = got === len ? L.talkLastTwo(L.talkDropMarks(buf.toString('utf8')), len === st.size) : null; // 마지막 두 줄(앞 줄이 읽은 범위 밖이면 prev 는 null)
    const ent = { sid, mtime: st.mtimeMs, size: st.size, last, pv: got === len ? L.talkPreview(buf.toString('utf8')) : null }; // 미리 보기는 파일이 바뀔 때 한 번만 계산한다
    talkTailCache.set(w.id, ent);
    return ent;
  } catch { return null; } finally { if (fd !== null) { try { fs.closeSync(fd); } catch { /* 무시 */ } } }
}
function readCtxOf(w, now) {
  const cx = readCtxBase(w, now);
  const sl = sessLive(w);
  return sl ? L.sessCtx(cx, sl, { startAt: w.ptyStartAt, sessInN: w.sessInN, now }) : cx; // 표지가 없거나 살아 있지 않으면 cx 그대로(같은 객체)
}
function readCtxBase(w, now) {
  const state = wsState(w); const rec = readAgentState(w);
  const last = talkLastOf(w);
  return {
    rawState: rec ? (rec.state === 'waiting' && L.escInterrupted(rec, w.escAt, now) ? 'busy' : rec.state) : null, recAt: rec ? rec.atMs : NaN, talkRole: last ? last.role : null, talkAt: last ? last.at : NaN, talkUserAt: last && last.role === 'assistant' && last.prevRole === 'user' && Number.isFinite(last.prevAt) ? last.prevAt : null, inAt: Number.isFinite(w.ptyInAt) ? w.ptyInAt : NaN, startAt: Number.isFinite(w.ptyStartAt) ? w.ptyStartAt : NaN, // 새 규칙의 입력: 원래 기록(낮추지 않은 값)·시각(밀리초)·마지막 대화 줄·마지막 pty 입력·pty 시작
    hasTerm: !!w.term, cc: !!w.term && L.isClaudeUi({ launched: !!ROOT && !w.fx && !SMOKE, state, claudeFound: claudeFound() }),
    procName: termProc(w), knownName: w.claudeProc || '', hooked: !!ROOT && (w.isRoot === true || sessionHooked(w)), ux: derivedState(w, state),
    bg: L.bgCount(rec, state, now, SUBS_TTL_MS), bracketed: w.bracketed === true, quietMs: now - (w.lastOutputAt || 0), dirty: w.draft === true,
    inN: Number.isSafeInteger(w.ptyInN) ? w.ptyInN : 0, launchInN: Number.isSafeInteger(w.launchInN) ? w.launchInN : 0,
    launchInAt: Number.isFinite(w.launchInAt) ? w.launchInAt : 0, claudeUpAt: Number.isFinite(w.claudeUpAt) ? w.claudeUpAt : 0, claudeUp: w.claudeUp === true, now }; // 뒤 셋은 첫 메시지 길(L.readCanSendFirst)만 쓴다
}
// 첫 메시지 길의 화면 읽기: 렌더러에 그 작업 공간 xterm 의 보이는 화면을 요청한다(nonce 가 맞는 답만 받는다). 300ms 안에 답이 없으면 null. 판정은 main 이 L.promptBoxCheck 로 한다
const snapWait = new Map(); // nonce -> { id, res, timer }
function readSnapOf(w) {
  return new Promise((res) => {
    if (!S.win || S.win.isDestroyed()) { res(null); return; }
    const nonce = crypto.randomBytes(12).toString('hex');
    const timer = setTimeout(() => { snapWait.delete(nonce); res(null); }, 300);
    snapWait.set(nonce, { id: w.id, res, timer });
    try { S.win.webContents.send('read:snap-req', w.id, nonce); } catch { clearTimeout(timer); snapWait.delete(nonce); res(null); }
  });
}
ipcMain.on('read:snap', (e, id, nonce, snap) => {
  if (!fromMain(e) || typeof nonce !== 'string') return;
  const p = snapWait.get(nonce);
  if (!p || p.id !== id) return;
  snapWait.delete(nonce); clearTimeout(p.timer);
  const strs = (a) => Array.isArray(a) && a.length <= 1000 && a.every((s) => typeof s === 'string' && s.length <= 2000); // lib 의 PB_MAX_LINES·PB_MAX_LINE 과 같은 제한
  p.res(snap && typeof snap === 'object' && strs(snap.lines) && strs(snap.plain) && snap.plain.length === snap.lines.length ? snap : null); // plain(흐린 글자를 공백으로 바꾼 같은 줄들)이 lines 와 줄 수가 다르면 실패
});
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
// 첫 메시지(훅 기록이 아직 없는 세션)를 입력창으로 보낸다. 붙여넣기만 쓰고 화면에서 글이 상자 안에 보이는 것을 확인한 뒤에야 Enter 를 보낸다.
// 반환: { ok:true } | { ok:false, reason }. 이유 first-screen(화면 사전 확인 실패: 아무것도 쓰지 않았다), first-unsent(글은 넣었지만 Enter 는 보내지 않았다), 그 밖에는 L.readCanSendFirst 의 이유
function firstReasonOf(r) { return r && r.ok === false && r.reason === 'touched' ? { ok: false, reason: 'first-touched' } : r; } // 첫 메시지 길의 touched 는 "마지막 답변 뒤"가 아니라 "claude 를 띄운 뒤" 입력이 있었다는 뜻이다: 이름을 따로 준다
async function readSendFirst(w, text) {
  if (w.readFirstBusy) return { ok: false, reason: 'rate' };
  if (Date.now() - (w.readSendAt || 0) < READ_SEND_GAP_MS) return { ok: false, reason: 'rate' };
  w.readFirstBusy = true;
  const wsOk = () => w.id === S.activeId && !S.picking && !S.closing && !S.quitAsking && !S.restarting;
  try {
    const term = w.term;
    if (!term) return { ok: false, reason: 'nosession' };
    const p0 = firstReasonOf(L.readCanSendFirst(readCtxOf(w, Date.now())));
    if (!p0.ok) return p0;
    const snap = await readSnapOf(w);
    if (!L.promptBoxCheck(snap).ok) return { ok: false, reason: 'first-screen' }; // 아무것도 쓰지 않았다
    if (w.term !== term || !wsOk()) return { ok: false, reason: 'invalid' };
    const p1 = firstReasonOf(L.readCanSendFirst(readCtxOf(w, Date.now()))); // 화면을 읽는 사이에 바뀐 것이 없는지 쓰기 직전에 다시 본다
    if (!p1.ok) return p1;
    const paste = '\x1b[200~' + text + '\x1b[201~';
    const pasteAt = Date.now();
    markIn(w, 'read');
    try { term.write(paste); } catch { return { ok: false, reason: 'nosession' }; }
    w.draft = true; w.firstPasteInAt = w.ptyInAt; w.firstPasteInN = w.ptyInN; w.readSendAt = pasteAt; w.typedN = (w.typedN || 0) + 1;
    const t0 = Date.now();
    for (;;) {
      await sleepMs(L.READ_FIRST_POLL_MS);
      const live = w.term === term && wsOk();
      const snapAt = Date.now(); // 화면을 요청하기 직전 시각: 그 뒤에 출력이 있었다면 화면이 낡았을 수 있다
      const boxOk = live ? L.promptBoxCheck(await readSnapOf(w), text).ok : false;
      const n = Date.now();
      const v = L.firstSendVerdict({ elapsedMs: n - t0, now: n, pasteAt, lastOutputAt: w.lastOutputAt, snapAt, boxOk, ctx: readCtxOf(w, n), sameWs: live && wsOk(), sameTerm: w.term === term, ptyInN: w.ptyInN, firstPasteInN: w.firstPasteInN });
      if (v.act === 'wait') continue;
      if (v.act !== 'send') return { ok: false, reason: 'first-unsent' }; // 붙여넣은 글은 지우지 않는다. w.draft 는 참이라 다음 보내기는 draft 로 막힌다
      if (!(w.lastOutputAt < snapAt)) return { ok: false, reason: 'first-unsent' }; // Enter 직전에 한 번 더: 그 화면을 요청한 뒤로 출력이 없어야 한다
      markIn(w, 'read');
      try { term.write('\r'); } catch { return { ok: false, reason: 'first-unsent' }; }
      const data = paste + '\r';
      bumpReadStat('sent');
      if (L.shouldDropPrev({ data, typedN: w.typedN, hasPrev: !!w.prevSid })) { w.prevSid = null; saveWsLater(); }
      w.draft = L.draftStep(w.draft, data);
      return { ok: true };
    }
  } finally { w.readFirstBusy = false; }
}
// ---- 작업 중 보내기(Claude Code 의 대기열에 넣기)와 지금 보내기 ----
// 가장 중요한 원칙: 앱은 권한 확인 창·선택 창에 사용자 대신 답하지 않는다. 확신이 없으면 보내지 않는다(Enter 가 들어가면 기본 선택지가 눌린다).
// 순서: 판정(L.readCanSendBusy) -> 화면 사전 확인(상자가 비고 커서가 입력줄) -> 쓰기 직전 재판정 -> 글만 붙여넣기 -> 화면을 되풀이해 읽다가
// 넷(같은 작업 공간·pty, 글이 상자 안, 판정 유지, 다른 입력 없음)이 참인 화면을 받은 같은 틱에서 곧바로 \r. 시간이 다 되면 Enter 없이 busy-unsent.
// 지금 보내기(opts.now)는 대기열에 넣은 뒤 같은 방식으로 화면(상자 비어 있음 + 안내 글에 ctrl+x ctrl+s)을 확인하고 같은 틱에서 Ctrl+X Ctrl+S 를 쓴다.
// 남는 위험: 화면을 확인한 직후부터 Enter 가 닿기 전의 짧은 틈에 확인 창이 뜨면 그 창에 Enter 가 들어갈 수 있다. 짝 없는 pre 3초 규칙과 같은 틱 쓰기가 이 틈을 줄인다
// 활동 기록(.act.jsonl)에서 짝 없는 pre 의 가장 새 것의 나이(밀리초). 동기로 읽는다(화면을 받은 같은 틱에서 쓰려면 await 가 없어야 한다). 못 읽으면 NaN
function actOpenAgeOf(w, now) {
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return NaN;
  const file = actFileOf(talkSid(w)); if (!file) return NaN;
  let fd = null;
  try {
    const ls = fs.lstatSync(file);
    if (!ls.isFile() || ls.size > L.ACT_FILE_MAX) return NaN;
    if (path.dirname(fs.realpathSync(file)) !== fs.realpathSync(STATE_DIR())) return NaN;
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
    const st = fs.fstatSync(fd); if (!st.isFile() || st.size > L.ACT_FILE_MAX) return NaN;
    return L.actOpenPreAge(L.actParse(fs.readFileSync(fd, 'utf8')).items, now);
  } catch { return NaN; } finally { if (fd !== null) { try { fs.closeSync(fd); } catch { /* 무시 */ } } }
}
function readCtxBusy(w, now) {
  const s = sessView(w, now);
  return L.busyUpCtx({ ...readCtxOf(w, now), openPreAge: actOpenAgeOf(w, now), precompact: !!s && s.source === 'precompact' }); // claudeUp 은 보지 않는다(L.busyUpCtx 의 설명)
}
const BUSY_PASS = new Set(['nosession', 'notclaude', 'waiting', 'draft', 'busy-tool', 'busy-short']);
const busyReasonOf = (r) => ({ ok: false, reason: BUSY_PASS.has(r.reason) ? r.reason : 'busy' }); // 그 밖의 이유(작업 중이 아님·낡은 기록·활동 기록 없음 등)는 모두 busy
const READ_BUSY_SNAP_MS = 60;
async function readSendBusy(w, text, opts) {
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return { ok: false, reason: 'busy' };
  if (w.readFirstBusy) return { ok: false, reason: 'rate' };
  if (Date.now() - (w.readSendAt || 0) < READ_SEND_GAP_MS) return { ok: false, reason: 'rate' };
  w.readFirstBusy = true;
  const wsOk = () => w.id === S.activeId && !S.picking && !S.closing && !S.quitAsking && !S.restarting;
  const wantNow = !!(opts && opts.now === true);
  try {
    const term = w.term;
    if (!term) return { ok: false, reason: 'nosession' };
    if (L.busyTextRisky(text)) return { ok: false, reason: 'busy-short' }; // 아무것도 쓰지 않았다
    const p0 = L.readCanSendBusy(readCtxBusy(w, Date.now()));
    if (!p0.ok) return busyReasonOf(p0);
    const snap = await readSnapOf(w);
    if (!L.promptBoxCheck(snap).ok) return { ok: false, reason: 'busy-screen' }; // 아무것도 쓰지 않았다
    if (w.term !== term || !wsOk()) return { ok: false, reason: 'invalid' };
    const p1 = L.readCanSendBusy(readCtxBusy(w, Date.now())); // 화면을 읽는 사이에 바뀐 것이 없는지 쓰기 직전에 다시 본다
    if (!p1.ok) return busyReasonOf(p1);
    const paste = '\x1b[200~' + text + '\x1b[201~';
    const pasteAt = Date.now();
    markIn(w, 'read');
    try { term.write(paste); } catch { return { ok: false, reason: 'nosession' }; }
    w.draft = L.draftStep(w.draft, paste); w.readSendAt = pasteAt; w.typedN = (w.typedN || 0) + 1; // 붙여넣기는 초안이 있는 것으로 센다
    const pasteInN = w.ptyInN;
    const t0 = Date.now();
    for (;;) {
      await sleepMs(L.READ_BUSY_POLL_MS);
      const live = w.term === term && wsOk();
      const rq = Date.now();
      let sn = live ? await readSnapOf(w) : null;
      if (Date.now() - rq > READ_BUSY_SNAP_MS) sn = null; // 받는 데 오래 걸린 화면은 낡았을 수 있다: 버리고 다시 읽는다
      // 아래에는 기다리는 곳이 하나도 없다: 화면을 받은 같은 틱에서 판정하고 곧바로 쓴다
      const n = Date.now();
      const boxOk = live && sn ? L.promptBoxCheck(sn, text).ok : false;
      const v = L.busySendVerdict({ elapsedMs: n - t0, boxOk, ctx: readCtxBusy(w, n), sameWs: live && wsOk(), sameTerm: w.term === term, ptyInN: w.ptyInN, pasteInN });
      if (v.act === 'wait') continue;
      if (v.act !== 'send') return { ok: false, reason: 'busy-unsent' }; // 붙여넣은 글은 지우지 않는다. w.draft 는 참이라 다음 보내기는 draft 로 막힌다
      markIn(w, 'read');
      try { term.write('\r'); } catch { return { ok: false, reason: 'busy-unsent' }; }
      break;
    }
    const queuedInN = w.ptyInN;
    bumpReadStat('sent');
    if (L.shouldDropPrev({ data: paste + '\r', typedN: w.typedN, hasPrev: !!w.prevSid })) { w.prevSid = null; saveWsLater(); }
    w.draft = L.draftStep(w.draft, paste + '\r');
    if (!wantNow) return { ok: true, queued: true, now: false };
    const t1 = Date.now();
    for (;;) {
      await sleepMs(L.READ_BUSY_POLL_MS);
      const live = w.term === term && wsOk();
      const rq = Date.now();
      let sn = live ? await readSnapOf(w) : null;
      if (Date.now() - rq > READ_BUSY_SNAP_MS) sn = null; // 받는 데 오래 걸린 화면은 낡았을 수 있다: 버리고 다시 읽는다
      // 아래에도 기다리는 곳이 없다
      const n = Date.now();
      const boxOk = live && sn ? L.promptBoxCheck(sn).ok : false;
      const keyShown = live && sn ? L.queueKeyShown(sn.lines) : false;
      const v = L.nowSendVerdict({ elapsedMs: n - t1, boxOk, keyShown, ctx: readCtxBusy(w, n), sameWs: live && wsOk(), sameTerm: w.term === term, ptyInN: w.ptyInN, queuedInN });
      if (v.act === 'wait') continue;
      if (v.act !== 'send') return { ok: true, queued: true, now: false }; // 글은 대기열에 있다. 키는 쓰지 않았다
      markIn(w, 'read');
      try { term.write(L.READ_NOW_KEY); } catch { return { ok: true, queued: true, now: false }; }
      return { ok: true, queued: true, now: true };
    }
  } finally { w.readFirstBusy = false; }
}
// 슬래시 명령을 화면을 확인하며 보낸다(readSendFirst 와 같은 순서: 화면 사전 확인 -> 글만 붙여넣기 -> 화면 사후 확인 -> Enter 직전 확인 -> Enter). readSendFirst 는 답변 직후 상태에서 진입 판정(readCanSendFirst)을 넘지 못하므로 따로 둔다.
// gate(ctx) -> { ok } | { ok:false, reason }: 진입 판정과 쓰기 직전 재판정(답변 직후는 L.readCanSend, 훅 기록이 없는 세션은 L.readCanSendFirst). 이유 slash-nosession(공통 조건 불통과), slash-screen(아무것도 쓰지 않았다), slash-unsent(넣었으나 Enter 는 보내지 않았다)
// opts.plain: 슬래시 명령이 아닌 보통 글(사후 확인은 L.promptBoxCheck, 이유는 force-screen·force-unsent). opts.clear: 읽기 화면 우선 보내기. 입력줄 상자에 글이 남아 있으면 Ctrl+C 한 번으로 지우고, 상자가 빈 것을 화면에서 확인한 뒤에 이어 간다
// @MX:WARN opts.clear 의 Ctrl+C 는 화면에서 입력줄 상자에 글이 있고 `esc to interrupt` 가 없는 것을 본 같은 틱에서만 쓴다
// @MX:REASON 상자가 빈 화면의 Ctrl+C 는 종료 안내를 띄우고, 작업 중의 Ctrl+C 는 턴을 멈춘다
async function readSendChecked(w, text, gate, opts) {
  const plain = !!(opts && opts.plain === true); const clear = !!(opts && opts.clear === true);
  const screen = !!(opts && opts.screen === true); // 화면 확인 길(R34): 공통 조건에서 claudeUp 과 백그라운드 작업 수를 보지 않는다(L.readScreenBase 의 설명)
  const baseOf = screen ? L.readScreenBase : clear ? L.readForceBase : L.readFirstBase; // 우선 보내기는 claudeUp 을 보지 않는다(L.readForceBase 의 설명)
  const reasonBase = plain ? 'nosession' : 'slash-nosession'; const reasonScreen = plain ? 'force-screen' : 'slash-screen'; const reasonUnsent = plain ? 'force-unsent' : 'slash-unsent';
  if (w.readFirstBusy) return { ok: false, reason: 'rate' };
  if (Date.now() - (w.readSendAt || 0) < READ_SEND_GAP_MS) return { ok: false, reason: 'rate' };
  w.readFirstBusy = true;
  const wsOk = () => w.id === S.activeId && !S.picking && !S.closing && !S.quitAsking && !S.restarting;
  try {
    const term = w.term;
    if (!term) return { ok: false, reason: 'nosession' };
    const c0 = readCtxOf(w, Date.now());
    const p0 = gate(c0); if (!p0.ok) return p0;
    if (baseOf(c0)) return { ok: false, reason: reasonBase };
    const inN0 = w.ptyInN; let cleared = false; // 화면을 읽는 동안 터미널에 다른 입력이 들어오면 그 화면은 낡았다: 입력 횟수로 알아챈다
    let snap = await readSnapOf(w);
    if (w.ptyInN !== inN0) return { ok: false, reason: reasonScreen }; // 아무것도 쓰지 않았다
    const s0 = clear && snap ? L.stopScreenState(snap) : null;
    if (s0 && s0.key) return { ok: false, reason: 'busy' }; // `esc to interrupt` 가 보인다: 작업 중일 수 있다. 아무것도 쓰지 않았다
    if (s0 && s0.box === 'filled') { // 터미널 입력줄에 쓰던 글이 있다: 읽기 화면의 글이 우선이므로 지운다. 이 블록에서 화면을 읽은 뒤 쓰기까지 기다리는 곳이 없다
      if (w.term !== term || !wsOk()) return { ok: false, reason: 'invalid' };
      const cc = readCtxOf(w, Date.now()); // 입력 횟수는 위에서 화면을 받은 직후에 확인했고, 그 뒤로 기다리는 곳이 없다
      const pc = gate(cc); if (!pc.ok) return pc;
      if (baseOf(cc)) return { ok: false, reason: reasonBase };
      markIn(w, 'read');
      try { term.write(L.READ_STOP_CLEAR); } catch { return { ok: false, reason: 'nosession' }; }
      w.draft = L.draftStep(w.draft, L.READ_STOP_CLEAR);
      const clearInN = w.ptyInN; const tc = Date.now(); snap = null; cleared = true;
      for (;;) {
        await sleepMs(L.READ_FIRST_POLL_MS);
        if (w.term !== term || !wsOk() || w.ptyInN !== clearInN) return { ok: false, reason: 'force-cleared' }; // 지운 뒤 다른 입력이 있었다: 더 쓰지 않는다
        const sn = await readSnapOf(w);
        if (w.term !== term || !wsOk() || w.ptyInN !== clearInN) return { ok: false, reason: 'force-cleared' }; // 화면을 받는 동안 들어온 입력도 본다
        if (sn && L.promptBoxCheck(sn).ok) { const g = gate(readCtxOf(w, Date.now())); if (g.ok) { snap = sn; break; } if (g.reason !== 'settling') return { ok: false, reason: 'force-cleared' }; } // 지우면 화면이 다시 그려진다: 출력이 조용해질 때까지(settling) 기다린다. 다른 거부는 기다리지 않는다
        if (Date.now() - tc >= L.READ_FIRST_WAIT_MS) return { ok: false, reason: 'force-cleared' };
      }
    }
    const failPre = (r) => (cleared ? { ok: false, reason: 'force-cleared' } : r); // 지운 뒤의 거부는 지웠다는 사실을 알린다(Ctrl+C 한 번만 썼다)
    if (!L.promptBoxCheck(snap).ok) return failPre({ ok: false, reason: reasonScreen }); // 아무것도 쓰지 않았다
    if (w.term !== term || !wsOk()) return failPre({ ok: false, reason: 'invalid' });
    const c1 = readCtxOf(w, Date.now());
    const p1 = gate(c1); if (!p1.ok) return failPre(p1); // 화면을 읽는 사이에 바뀐 것이 없는지 쓰기 직전에 다시 본다
    if (baseOf(c1)) return failPre({ ok: false, reason: reasonBase });
    const paste = '\x1b[200~' + text + '\x1b[201~';
    const pasteAt = Date.now();
    markIn(w, 'read');
    try { term.write(paste); } catch { return { ok: false, reason: 'nosession' }; }
    w.draft = true; w.firstPasteInAt = w.ptyInAt; w.firstPasteInN = w.ptyInN; w.readSendAt = pasteAt; w.typedN = (w.typedN || 0) + 1;
    const t0 = Date.now();
    for (;;) {
      await sleepMs(L.READ_FIRST_POLL_MS);
      const live = w.term === term && wsOk();
      const snapAt = Date.now();
      const sn = live ? await readSnapOf(w) : null;
      const boxOk = sn ? (plain ? L.promptBoxCheck(sn, text).ok : L.promptBoxSlash(sn, text).ok) : false;
      const n = Date.now();
      const v = L.firstSendVerdict({ elapsedMs: n - t0, now: n, pasteAt, lastOutputAt: w.lastOutputAt, snapAt, boxOk, ctx: screen ? L.readScreenCtx(readCtxOf(w, n)) : clear ? { ...readCtxOf(w, n), claudeUp: true } : readCtxOf(w, n), sameWs: live && wsOk(), sameTerm: w.term === term, ptyInN: w.ptyInN, firstPasteInN: w.firstPasteInN });
      if (v.act === 'wait') continue;
      if (v.act !== 'send') return { ok: false, reason: reasonUnsent }; // 넣은 글은 지우지 않는다
      if (!(w.lastOutputAt < snapAt)) return { ok: false, reason: reasonUnsent };
      markIn(w, 'read');
      try { term.write('\r'); } catch { return { ok: false, reason: reasonUnsent }; }
      const data = paste + '\r';
      bumpReadStat('sent');
      if (L.shouldDropPrev({ data, typedN: w.typedN, hasPrev: !!w.prevSid })) { w.prevSid = null; saveWsLater(); }
      w.draft = L.draftStep(w.draft, data);
      return { ok: true };
    }
  } finally { w.readFirstBusy = false; }
}
// ---- Esc 로 멈추기(read:stop)와 멈춘 뒤 보내기 ----
// 원칙: 앱은 권한 확인 창·선택 창에 사용자 대신 답하지 않는다(그 창에서 Esc 는 거절이다). 확신이 없으면 \x1b 을 쓰지 않는다.
// 멈추기: 판정(L.stopVerdict: waiting·짝 없는 도구 호출 3초 이내 거부) -> 화면 확인(`esc to interrupt` 가 보이고 상자가 비어 있음) -> 같은 틱에서 Esc 한 번 -> 2초 안에 화면 재확인.
// 멈춘 턴에는 Stop 훅이 없어 상태 기록이 busy 로 남는다: 멈춤 확인 시각(w.stopOkAt)과 그때의 입력 횟수(w.stopInN)를 적고, 그 뒤 새 상태 기록·다른 입력이 없으면 "멈춤 유효"로 본다
function stopInfoOf(w) { return w && w.stopOkAt > 0 && w.term ? { okAt: w.stopOkAt, inN: w.stopInN, sameTerm: w.stopTerm === w.term } : null; }
function talkLastUserTextOf(w) { // 대화 기록 꼬리의 마지막 줄이 user 일 때 그 글(없으면 null). 끝 1MB 만 동기로 읽는다
  const sid = talkSid(w); const file = talkFileOf(sid);
  if (!file || SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return null;
  let fd = null;
  try {
    const ls = fs.lstatSync(file);
    if (!ls.isFile() || ls.size < 1 || ls.size > L.TALK_FILE_MAX) return null;
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size < 1 || st.size > L.TALK_FILE_MAX) return null;
    const len = Math.min(st.size, TALK_TAIL_BYTES); const buf = Buffer.alloc(len);
    const got = fs.readSync(fd, buf, 0, len, st.size - len);
    return got === len ? L.talkLastUserText(L.talkDropMarks(buf.toString('utf8')), len === st.size) : null;
  } catch { return null; } finally { if (fd !== null) { try { fs.closeSync(fd); } catch { /* 무시 */ } } }
}
// 코드 블록의 복사 단추: 발신 창을 확인하고 글(20만 자 이하)만 클립보드에 쓴다
ipcMain.handle('read:copy', (e, text) => {
  if (!fromMain(e) || typeof text !== 'string' || text === '' || text.length > 200000) return false;
  try { clipboard.writeText(text); return true; } catch { return false; }
});
// 활동 기록 파일이 아직 없는가(이 세션에서 도구를 한 번도 쓰지 않았다). 읽지 못한 것과 구분한다
function actMissing(w) {
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return false;
  const file = actFileOf(talkSid(w)); if (!file) return false;
  try { fs.lstatSync(file); return false; } catch (x) { return !!x && x.code === 'ENOENT'; }
}
// 멈추기 판정용 문맥: 활동 기록 파일이 없다는 것만으로는 "열린 도구 호출 없음"으로 보지 않는다(기록 훅이 이 세션에서 안 도는 것일 수도 있다).
// 이 pty 를 시작한 뒤에 쓰인 대화 기록 줄이 있을 때만(기록 훅이 실제로 돈다는 증거) Infinity 로 본다. 아니면 NaN 그대로라 거부된다
function stopCtxOf(w) {
  const c = readCtxBusy(w, Date.now());
  if (!Number.isNaN(c.openPreAge) || !actMissing(w)) return c;
  const tl = talkLastOf(w);
  return tl && Number.isFinite(tl.at) && Number.isFinite(w.ptyStartAt) && tl.at >= w.ptyStartAt ? { ...c, openPreAge: Infinity } : c;
}
// 하위 작업 폴더의 항목 수(읽지 못하면 1: 거부 쪽). 멈춘 턴의 기록은 busy 라 bgCount 가 늘 0 이어서 따로 센다
function subsCountOf(w) { try { let n = 0; for (const s of readSubs(w)) n += Number.isInteger(s.count) && s.count > 0 ? s.count : 1; return n; } catch { return 1; } }
ipcMain.handle('read:stop', async (e, id, inputClean) => { // inputClean: 렌더러의 "읽기 입력창이 비어 있고 첨부가 없다" 표지(불리언만 받는다). 참일 때만 Ctrl+C 를 쓴다
  const clean = inputClean === true;
  const w = wsFrom(e, typeof id === 'string' ? id : '');
  if (!w) return { ok: false, reason: 'invalid' };
  if (TEST_UI === 'readstop') return { ok: true, restored: '둘째 구역의 항목을 하나씩 확인하고 결과를 알려 줘.' }; // 시험 전용: 아무것도 쓰지 않고 가짜 성공과 되돌린 글(가상)을 돌려준다
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return { ok: false, reason: 'stop-screen' };
  const wsOk = () => w.id === S.activeId && !S.picking && !S.closing && !S.quitAsking && !S.restarting;
  if (!wsOk()) return { ok: false, reason: 'invalid' };
  const term = w.term;
  if (!term) return { ok: false, reason: 'nosession' };
  const t = Date.now();
  if (w.readFirstBusy || t - (w.stopReqAt || 0) < L.READ_STOP_GAP_MS) return { ok: false, reason: 'rate' };
  w.stopReqAt = t; w.readFirstBusy = true; // 보내기 길과 같은 잠금: 동시에 쓰지 않는다
  const snapOnce = async () => { const rq = Date.now(); const sn = await readSnapOf(w); return sn && Date.now() - rq <= L.READ_STOP_SNAP_MS ? sn : null; }; // 60ms 보다 오래 걸린 화면은 낡았을 수 있어 버린다
  try {
    const p0 = L.stopVerdict(stopCtxOf(w));
    if (!p0.ok) return { ok: false, reason: p0.reason };
    let sn = await snapOnce(); if (!sn) sn = await snapOnce(); // 한 번 더 읽는다
    if (sn && L.queueKeyShown(sn.lines)) return { ok: false, reason: 'stop-queued' }; // 대기열에 글이 있으면 Esc 가 멈추고 그 글을 보낸다: 아무것도 쓰지 않는다
    const s0 = sn ? L.stopScreenState(sn) : null;
    if (!s0 || s0.key !== true || s0.box !== 'empty') return { ok: false, reason: 'stop-screen' }; // 아무것도 쓰지 않았다
    // 아래에는 기다리는 곳이 없다: 화면을 받은 같은 틱에서 다시 판정하고 곧바로 쓴다
    if (w.term !== term || !wsOk()) return { ok: false, reason: 'invalid' };
    const p1 = L.stopVerdict(stopCtxOf(w));
    if (!p1.ok) return { ok: false, reason: p1.reason };
    if (L.queueKeyShown(sn.lines)) return { ok: false, reason: 'stop-queued' }; // 쓰기 직전에도 같은 화면으로 다시 본다
    w.stopOkAt = 0; // 새 멈춤을 확인하기 전까지 앞의 멈춤 정보는 쓰지 않는다
    markIn(w, 'stop');
    try { term.write(L.READ_STOP_ESC); } catch { return { ok: false, reason: 'nosession' }; }
    const writeInN = w.ptyInN; const t0 = Date.now();
    let box = ''; let snap = null;
    for (;;) {
      await sleepMs(L.READ_STOP_POLL_MS);
      const live = w.term === term && wsOk();
      const sn2 = live ? await snapOnce() : null;
      const v = L.stopConfirmVerdict({ elapsedMs: Date.now() - t0, state: sn2 ? L.stopScreenState(sn2) : null, sameWs: live, sameTerm: w.term === term, ptyInN: w.ptyInN, writeInN });
      if (v.act === 'wait') continue;
      if (v.act !== 'done') return { ok: false, reason: 'stop-unsure' }; // Esc 는 이미 썼지만 멈춤을 확인하지 못했다
      box = v.box; snap = sn2; break;
    }
    const okAt = Date.now();
    // 멈춤 확인을 적는다. 앱이 쓴 것(expN 번째 입력까지) 말고 pty 입력이 있었으면 적지 않는다(stopOkAt = 0)
    const confirm = (expN) => { if (w.ptyInN === expN) { w.stopOkAt = okAt; w.stopInN = w.ptyInN; w.stopTerm = term; w.draft = false; } else w.stopOkAt = 0; };
    if (box === 'empty') { // 답이 나온 뒤에 멈추면 Claude Code 는 글을 상자에 되돌리지 않는다: 읽기 화면 입력창에만 직전에 보낸 글을 돌려준다(터미널에는 쓰지 않는다)
      confirm(writeInN);
      const back = clean ? talkLastUserTextOf(w) : null;
      return back ? { ok: true, restored: back } : { ok: true };
    }
    // 되돌아온 글(답이 한 글자도 나오기 전에 멈추면 Claude Code 가 방금 보낸 글을 상자에 되돌린다). 같은 틱에서 이어 간다
    const txt = talkLastUserTextOf(w);
    const leftover = () => { if (w.term === term) { confirm(writeInN); w.draft = true; } return { ok: true, reason: 'stop-draft' }; }; // 멈추기는 성공했고 터미널 입력줄에 글이 남았다(보내기는 draft 로 막힌다)
    if (!clean || !txt || !L.stopClearOk(snap, txt)) return leftover(); // 입력창이 비어 있지 않거나, 글이 "같다"고 확인되지 않으면 Ctrl+C 를 쓰지 않는다
    markIn(w, 'stop');
    try { term.write(L.READ_STOP_CLEAR); } catch { return leftover(); }
    const clearInN = w.ptyInN; const t1 = Date.now();
    // Ctrl+C 를 쓴 뒤에는 확인이 어떻게 끝나든 글을 돌려준다(글이 사라지지 않게). 비워졌다고 확인하지 못했으면 터미널에 글이 남았을 수 있어 draft 로 막는다
    const cleared = (emptied) => { if (w.term === term) { confirm(clearInN); if (!emptied) w.draft = true; } return { ok: true, restored: txt }; };
    for (;;) {
      await sleepMs(L.READ_STOP_POLL_MS);
      const live = w.term === term && wsOk();
      const sn3 = live ? await snapOnce() : null;
      const emptied = !!sn3 && L.promptBoxCheck(sn3).ok;
      if (live && emptied && w.ptyInN === clearInN) return cleared(true);
      if (!live || w.ptyInN !== clearInN || Date.now() - t1 >= L.READ_STOP_WAIT_MS) return cleared(false);
    }
  } finally { w.readFirstBusy = false; }
});
// 멈춘 뒤 보내기(readSendChecked 와 같은 순서: 화면 사전 확인 -> 글만 붙여넣기 -> 화면 사후 확인 -> Enter 직전 확인 -> Enter).
// 진입 판정은 L.readCanSendStopped, 붙여넣은 뒤의 판정은 L.firstSendVerdict(멈춤이 유효하면 표시 상태를 idle 로 합성한 값). 화면에 `esc to interrupt` 가 보이면 보내지 않는다
async function readSendStopped(w, text, slash) {
  if (w.readFirstBusy) return { ok: false, reason: 'rate' };
  if (Date.now() - (w.readSendAt || 0) < READ_SEND_GAP_MS) return { ok: false, reason: 'rate' };
  w.readFirstBusy = true;
  const wsOk = () => w.id === S.activeId && !S.picking && !S.closing && !S.quitAsking && !S.restarting;
  const reasonScreen = slash ? 'slash-screen' : 'stop-send-screen'; const reasonUnsent = slash ? 'slash-unsent' : 'stop-send-unsent'; // 슬래시 글이 아니면 슬래시 문구를 쓰지 않는다
  const gate = (n) => { const si = stopInfoOf(w); const r = L.readCanSendStopped(L.stopUpCtx(L.ctxWithSubs(readCtxOf(w, n), subsCountOf(w)), si), si); return r.ok ? r : { ok: false, reason: r.reason === 'stop-invalid' ? 'busy' : r.reason }; };
  const boxIs = (sn) => { if (!sn) return false; const s = L.stopScreenState(sn); return s.key === false && (slash ? L.promptBoxSlash(sn, text).ok : L.promptBoxCheck(sn, text).ok); };
  try {
    const term = w.term;
    if (!term) return { ok: false, reason: 'nosession' };
    const p0 = gate(Date.now()); if (!p0.ok) return p0;
    const snap = await readSnapOf(w);
    const s0 = snap ? L.stopScreenState(snap) : null;
    if (!s0 || s0.box !== 'empty' || s0.key) return { ok: false, reason: reasonScreen }; // 아무것도 쓰지 않았다
    if (w.term !== term || !wsOk()) return { ok: false, reason: 'invalid' };
    const p1 = gate(Date.now()); if (!p1.ok) return p1;
    const paste = '\x1b[200~' + text + '\x1b[201~';
    const pasteAt = Date.now();
    markIn(w, 'read');
    try { term.write(paste); } catch { return { ok: false, reason: 'nosession' }; }
    w.stopInN = w.ptyInN; // 앱 자신의 붙여넣기는 멈춤을 깨지 않는다(다른 입력은 아래 firstSendVerdict 가 본다)
    w.draft = true; w.firstPasteInAt = w.ptyInAt; w.firstPasteInN = w.ptyInN; w.readSendAt = pasteAt; w.typedN = (w.typedN || 0) + 1;
    const t0 = Date.now();
    for (;;) {
      await sleepMs(L.READ_FIRST_POLL_MS);
      const live = w.term === term && wsOk();
      const snapAt = Date.now();
      const boxOk = live ? boxIs(await readSnapOf(w)) : false;
      const n = Date.now();
      const v = L.firstSendVerdict({ elapsedMs: n - t0, now: n, pasteAt, lastOutputAt: w.lastOutputAt, snapAt, boxOk, ctx: L.stopUpCtx(L.stoppedCtx(readCtxOf(w, n), stopInfoOf(w)), stopInfoOf(w)), sameWs: live && wsOk(), sameTerm: w.term === term, ptyInN: w.ptyInN, firstPasteInN: w.firstPasteInN });
      if (v.act === 'wait') continue;
      if (v.act !== 'send') return { ok: false, reason: reasonUnsent }; // 넣은 글은 지우지 않는다. w.draft 는 참이라 다음 보내기는 draft 로 막힌다
      if (!(w.lastOutputAt < snapAt)) return { ok: false, reason: reasonUnsent };
      markIn(w, 'read');
      try { term.write('\r'); } catch { return { ok: false, reason: reasonUnsent }; }
      w.stopOkAt = 0; // 새 턴이 시작된다: 멈춤 정보는 끝났다
      const data = paste + '\r';
      bumpReadStat('sent');
      if (L.shouldDropPrev({ data, typedN: w.typedN, hasPrev: !!w.prevSid })) { w.prevSid = null; saveWsLater(); }
      w.draft = L.draftStep(w.draft, data);
      return { ok: true };
    }
  } finally { w.readFirstBusy = false; }
}
// ---- 입력창의 명령 목록: 기본(/clear·/compact) + 작업 폴더·사용자 폴더의 .claude/skills/<이름>/SKILL.md, .claude/commands/<이름>.md + 플러그인의 스킬·명령(`플러그인:이름`) ----
// 보통 파일·폴더만(링크는 따라가지 않는다), 파일마다 앞 4KB, 폴더 항목은 각 200개까지(opendirSync 로 열어 200개에서 멈춘다), 200개까지. 작업 공간별로 30초 캐시. 알려진 내장 명령(L.SLASH_BLOCK)·clear·compact 와 이름이 겹치는 스킬·명령은 뺀다(L.slashDiskOk)
// 이 목록이 허용 목록이다: read:send 의 슬래시 명령은 이름이 여기에 정확히 있을 때만 쓴다
const CMD_MAX = 200; const CMD_DIR_SCAN = 200; const CMD_FILE_BYTES = 4096; const CMD_MANIFEST_BYTES = 262144; const CMD_CACHE_MS = 30000;
const cmdCache = new Map(); // 작업 공간 id -> { at, cwd, items }
const plainDirOf = (p) => { try { const st = fs.lstatSync(p); return st.isDirectory() && !st.isSymbolicLink(); } catch { return false; } };
function readDirLimited(p, max) { // 폴더 항목을 max 개까지만 읽는다
  const out = []; let dir = null;
  try { dir = fs.opendirSync(p); for (let i = 0; i < max; i++) { const d = dir.readSync(); if (!d) break; out.push(d); } } catch { /* 읽은 데까지 */ } finally { if (dir) { try { dir.closeSync(); } catch { /* 무시 */ } } }
  return out;
}
function commandItemsReal(cwd) {
  const items = [{ name: 'clear', desc: '', kind: 'builtin' }, { name: 'compact', desc: '', kind: 'builtin' }, { name: 'exit', desc: '', kind: 'builtin' }];
  const seen = new Set(items.map((x) => x.name));
  const add = (e, kind) => { if (!e || items.length >= CMD_MAX || seen.has(e.name) || !L.slashDiskOk(e.name)) return; seen.add(e.name); items.push({ name: e.name, desc: e.desc, kind }); };
  const roots = [];
  if (typeof cwd === 'string' && path.isAbsolute(cwd)) roots.push(cwd);
  const home = os.homedir(); if (!roots.includes(home)) roots.push(home);
  for (const root of roots) { // 작업 폴더가 먼저
    const cd = path.join(root, '.claude');
    if (!plainDirOf(cd)) continue;
    const sd = path.join(cd, 'skills');
    if (plainDirOf(sd)) {
      const ents = readDirLimited(sd, CMD_DIR_SCAN);
      for (const d of ents) {
        if (items.length >= CMD_MAX) break;
        if (!d.isDirectory() || d.isSymbolicLink()) continue;
        const f = path.join(sd, d.name, 'SKILL.md');
        try { if (!fs.lstatSync(f).isFile()) continue; } catch { continue; }
        const r = readRegular(f, CMD_FILE_BYTES, false); if (!r) continue;
        add(L.slashEntryParse(r.text, d.name, 'skill'), 'skill'); // 이름은 폴더 이름(frontmatter name 이 같을 때만 그것)
      }
    }
    const md = path.join(cd, 'commands');
    if (plainDirOf(md)) {
      const ents = readDirLimited(md, CMD_DIR_SCAN);
      for (const d of ents) {
        if (items.length >= CMD_MAX) break;
        if (!d.isFile() || d.isSymbolicLink() || !d.name.endsWith('.md')) continue;
        const r = readRegular(path.join(md, d.name), CMD_FILE_BYTES, false); if (!r) continue;
        add(L.slashEntryParse(r.text, d.name.slice(0, -3), 'command'), 'command'); // 이름은 파일 이름(frontmatter name 은 쓰지 않는다)
      }
    }
  }
  // 플러그인으로 들어온 스킬·명령: 이름은 `플러그인:스킬` 이다. 작업 폴더와 사용자 폴더의 것 뒤에 넣는다
  const pluginDir = (dir, plugin) => { // <dir>/skills/<이름>/SKILL.md 와 <dir>/commands/<이름>.md
    if (!plainDirOf(dir)) return;
    const sd = path.join(dir, 'skills');
    if (plainDirOf(sd)) {
      for (const d of readDirLimited(sd, CMD_DIR_SCAN)) {
        if (items.length >= CMD_MAX) break;
        if (!d.isDirectory() || d.isSymbolicLink()) continue;
        const name = L.slashPluginName(plugin, d.name); if (!name) continue;
        const r = readRegular(path.join(sd, d.name, 'SKILL.md'), CMD_FILE_BYTES, false); if (!r) continue;
        const e = L.slashEntryParse(r.text, d.name, 'skill'); if (e) add({ name, desc: e.desc }, 'skill');
      }
    }
    const md = path.join(dir, 'commands');
    if (plainDirOf(md)) {
      for (const d of readDirLimited(md, CMD_DIR_SCAN)) {
        if (items.length >= CMD_MAX) break;
        if (!d.isFile() || d.isSymbolicLink() || !d.name.endsWith('.md')) continue;
        const name = L.slashPluginName(plugin, d.name.slice(0, -3)); if (!name) continue;
        const r = readRegular(path.join(md, d.name), CMD_FILE_BYTES, false); if (!r) continue;
        const e = L.slashEntryParse(r.text, d.name.slice(0, -3), 'command'); if (e) add({ name, desc: e.desc }, 'command');
      }
    }
  };
  const hc = path.join(home, '.claude');
  const syncedOf = (p) => (plainDirOf(p) ? readDirLimited(p, 8).filter((d) => d.isDirectory() && !d.isSymbolicLink()).map((d) => path.join(p, d.name)) : []);
  for (const sdir of syncedOf(path.join(hc, 'skills', 'synced'))) { // 동기화된 스킬 가운데 플러그인으로 묶인 것: `이름:이름`
    const mf = readRegular(path.join(sdir, 'manifest.json'), CMD_MANIFEST_BYTES, false); if (!mf) continue;
    for (const nm of L.slashSyncedNames(mf.text)) {
      if (items.length >= CMD_MAX) break;
      const name = L.slashPluginName(nm, nm); if (!name || !plainDirOf(path.join(sdir, nm))) continue;
      const r = readRegular(path.join(sdir, nm, 'SKILL.md'), CMD_FILE_BYTES, false); if (!r) continue;
      const e = L.slashEntryParse(r.text, nm, 'skill'); if (e) add({ name, desc: e.desc }, 'skill');
    }
  }
  const pr = path.join(hc, 'plugins');
  for (const sdir of syncedOf(path.join(pr, 'synced'))) { // 동기화된 플러그인: 폴더 이름이 플러그인 이름
    for (const d of readDirLimited(sdir, 50)) { if (d.isDirectory() && !d.isSymbolicLink()) pluginDir(path.join(sdir, d.name), d.name); }
  }
  const ip = readRegular(path.join(pr, 'installed_plugins.json'), CMD_MANIFEST_BYTES, false); // 설치한 플러그인
  if (ip) { for (const p of L.slashInstalledPlugins(ip.text, pr)) pluginDir(p.dir, p.plugin); }
  return items;
}
function cmdItemsOf(w) { // 작업 공간의 명령 목록(캐시 사용). read:commands 와 read:send 의 허용 목록이 같은 함수를 쓴다
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return [{ name: 'clear', desc: '', kind: 'builtin' }, { name: 'compact', desc: '', kind: 'builtin' }, { name: 'exit', desc: '', kind: 'builtin' }, { name: 'review-notes', desc: 'Sample skill: summarize the notes of the day', kind: 'skill' }, { name: 'deploy-check', desc: 'Sample skill: check a release before shipping', kind: 'skill' }, { name: 'daily:standup', desc: 'Sample command: draft the daily stand-up', kind: 'command' }]; // 가짜 목록(디스크를 읽지 않는다)
  const now = Date.now(); const c = cmdCache.get(w.id);
  if (c && c.cwd === w.cwd && now - c.at < CMD_CACHE_MS) return c.items;
  let items = [];
  try { items = commandItemsReal(w.cwd); } catch { items = [{ name: 'clear', desc: '', kind: 'builtin' }, { name: 'compact', desc: '', kind: 'builtin' }, { name: 'exit', desc: '', kind: 'builtin' }]; }
  cmdCache.set(w.id, { at: now, cwd: w.cwd, items });
  return items;
}
ipcMain.handle('read:commands', (e, id) => {
  const w = wsFrom(e, id); // 발신 창·작업 공간 확인
  if (!w) return { items: [] };
  return { items: cmdItemsOf(w) };
});
// 읽기 화면을 사용자가 단추로 켰다는 표지. 같은 창에서 2초 안의 반복은 한 번만 센다
// 화면 블록을 그렸다('surf')·단추로 입력창을 채웠다('fill') 표지도 받는다. 횟수만 세고 내용은 받지 않는다
const readMarkAt = { on: 0, surf: 0, fill: 0 }; const READ_MARK_GAP = { on: 2000, surf: 1000, fill: 300 };
ipcMain.on('read:mark', (e, kind) => {
  if (!fromMain(e) || (kind !== 'on' && kind !== 'surf' && kind !== 'fill')) return;
  const now = Date.now();
  if (now - readMarkAt[kind] < READ_MARK_GAP[kind]) return;
  readMarkAt[kind] = now;
  bumpReadStat(kind);
});
const FAKE_READ_SEND = !!TEST_UI && (TEST_UI === 'readmermaid' || TEST_UI === 'readmermaidbig' || TEST_UI === 'readsurfste' || TEST_UI === 'readsurfsteopen' || TEST_UI === 'read' || TEST_UI === 'readrail' || TEST_UI === 'readwait' || TEST_UI === 'readsurf' || TEST_UI === 'readsurftop' || TEST_UI === 'readsurfwx' || TEST_UI === 'readsurfpx' || TEST_UI === 'readempty' || TEST_UI === 'readcmd' || TEST_UI === 'readatt' || TEST_UI === 'readghost' || TEST_UI === 'readbusy' || TEST_UI === 'readstop' || TEST_UI === 'readended' || TEST_UI === 'readfill' || TEST_UI === 'readhold' || TEST_UI === 'readpaste' || TEST_UI === 'readpasteopen' || TEST_UI === 'readdrop' || TEST_UI === 'readask' || TEST_UI === 'readasked' || TEST_UI === 'readmenu' || TEST_UI === 'readperm' || TEST_UI === 'readpermpart' || TEST_UI === 'readsurvey'); // 시험 전용: 실제로 쓰지 않고 성공만 돌려준다
// @MX:ANCHOR [read-send-ipc] 보내기 입구: 슬래시, 이미지, 세 길을 가른다
// @MX:SPEC docs/specs/reading-view.md
ipcMain.handle('read:send', async (e, arg) => {
  const w = arg && typeof arg === 'object' ? wsFrom(e, arg.id) : null;
  if (!w) return { ok: false, reason: 'invalid' };
  if (Array.isArray(arg.tokens) && arg.tokens.length > 0 && L.slashCmdOf(arg.text) && !L.slashPathLike(arg.text, cmdItemsOf(w))) return { ok: false, reason: 'img-slash' }; // 이미지와 슬래시 명령은 함께 보내지 않는다. 경로로 시작하는 글은 명령이 아니므로 보낸다
  if (Array.isArray(arg.tokens) && arg.tokens.length > 0) return readSendWithImages(w, arg); // 이미지가 있을 때만 따로 가는 길. tokens 가 없거나 비면 아래 기존 경로 그대로
  const c = L.readCleanSend(arg.text);
  if (!c.ok) return c;
  const slash = L.slashPathLike(c.text, cmdItemsOf(w)) ? null : L.slashCmdOf(c.text);
  if (slash) { // 슬래시 명령: 한 줄만. 이름이 이 작업 공간의 명령 목록(main 이 구한 것)에 정확히 있을 때만 보낸다(허용 목록). 없으면 아무것도 쓰지 않고 거부. 화면을 확인하며 보내는 길로
    if (c.text.includes('\n')) return { ok: false, reason: 'invalid' };
    const word = /^\/(\S+)/.exec(c.text); // 첫 낱말 전체가 이름과 같아야 한다(`/clear/x` 거부)
    if (!word || word[1].toLowerCase() !== slash || !L.slashAllowed(slash, cmdItemsOf(w))) return { ok: false, reason: 'slash-term' };
    if (SMOKE || FAKE_READ_SEND) return { ok: true };
    if (w.id !== S.activeId || S.picking || S.closing || S.quitAsking || S.restarting) return { ok: false, reason: 'invalid' };
    const sc = readCtxOf(w, Date.now());
    const scan = L.readCanSend(sc);
    if (scan.ok) return readSendChecked(w, c.text, (cx) => L.readCanSend(cx));
    if (scan.reason === 'first' && sc.rawState == null && sc.ux === 'none') return readSendChecked(w, c.text, (cx) => firstReasonOf(L.readCanSendFirst(cx)));
    if (L.stopValid(sc, stopInfoOf(w))) return readSendStopped(w, c.text, true); // Esc 로 멈춘 턴이 아직 유효하면 화면을 확인하며 보내는 길로(허용 목록 검사는 위에서 끝났다)
    if (L.readForceOk(scan, sc)) return readSendChecked(w, c.text, (cx) => L.readCanSendForce(cx), { clear: true }); // 읽기 화면 우선 보내기: 답변 뒤 터미널 입력·쓰던 글이 있어도 화면을 확인하고 보낸다
    return scan;
  }
  if (SMOKE || FAKE_READ_SEND) return { ok: true };
  if (w.id !== S.activeId || S.picking || S.closing || S.quitAsking || S.restarting) return { ok: false, reason: 'invalid' };
  const now = Date.now();
  const can = L.readCanSend(readCtxOf(w, now));
  if (!can.ok) {
    const ctx = readCtxOf(w, now);
    const rt = L.readSendRoute(ctx, L.stopValid(ctx, stopInfoOf(w))).route; // 갈 길은 lib 이 고른다. 미리 잠금(sr)과 같은 판정이다
    if (rt === 'stopped') return readSendStopped(w, c.text, false); // Esc 로 멈춘 턴이 아직 유효하면 거부 이유(busy·failed·touched)와 상관없이 화면을 확인하며 보내는 길로
    if (rt === 'first') return readSendFirst(w, c.text); // 훅 기록이 하나도 없는 세션의 첫 메시지: 화면을 확인하는 따로의 길
    if (rt === 'busy') return readSendBusy(w, c.text, { now: arg.now === true }); // 지금 턴이 진행 중: 대기열에 넣는 따로의 길(판정은 L.readCanSendBusy). 이미지·슬래시 명령은 위에서 이미 갈라졌다
    if (rt === 'force') return readSendChecked(w, c.text, (cx) => L.readCanSendForce(cx), { clear: true, plain: true }); // 읽기 화면 우선 보내기(R26): 답변 뒤 터미널 입력·쓰던 글이 있어도 화면을 확인하고 보낸다
    if (rt === 'screen') return readSendChecked(w, c.text, (cx) => L.readCanSendScreen(cx), { clear: true, plain: true, screen: true }); // 화면 확인 길(R34): 끊긴 턴·시작 전·백그라운드 작업만 남은 때도 터미널 화면에서 빈 입력줄 상자를 확인하고 보낸다
    return can;
  }
  if (now - (w.readSendAt || 0) < READ_SEND_GAP_MS) return { ok: false, reason: 'rate' };
  const data = '\x1b[200~' + c.text + '\x1b[201~\r';
  markIn(w, 'read'); // 읽기 입력도 터미널 입력이다: 다음 답변(새 idle 기록 + 새 assistant 줄)이 올 때까지 다시 보낼 수 없다(쓰기가 실패해도 적는다: 안전한 쪽)
  try { w.term.write(data); } catch { return { ok: false, reason: 'nosession' }; }
  w.readSendAt = now;
  bumpReadStat('sent');
  w.typedN = (w.typedN || 0) + 1;
  if (L.shouldDropPrev({ data, typedN: w.typedN, hasPrev: !!w.prevSid })) { w.prevSid = null; saveWsLater(); } // 새 세션에서 첫 프롬프트를 보냈다
  w.draft = L.draftStep(w.draft, data); // 붙여넣기 뒤의 Enter 가 초안을 비운다
  return { ok: true };
});

// ---- 읽기 화면 입력창: 이미지 붙이기 ----
// 클립보드의 이미지를 main 이 직접 읽어 파일로 쓰고 표(token)만 돌려준다. 경로는 렌더러에 주지 않는다
const FAKE_IMG = !!(SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK); // 시험 전용: 어떤 개발용 화면 모드에서도 실제 클립보드·디스크·세션 쓰기를 건드리지 않는다
const PASTE_PIXELS_MAX = 40000000; const PASTE_TOTAL_MAX = 48;
const PASTE_TOKEN_MS = 24 * 3600 * 1000;
function pastePurgeOld() { const now = Date.now(); for (const [k, v] of [...pasteTokens]) if (!v || !Number.isFinite(v.at) || now - v.at > PASTE_TOKEN_MS) pasteForget(k); } // 파일을 지우는 기한(24시간)과 같다. 렌더러가 잃어버린 표가 상한을 계속 채우지 않게 한다
const pasteBusy = new Set(); // 진행 중인 붙여넣기 요청이 있는 작업 공간 id
// @MX:ANCHOR [read-image-paste] 클립보드 이미지를 파일로 쓰고 토큰을 준다
// @MX:SPEC docs/specs/reading-view.md
ipcMain.handle('read:paste-image', async (e, id) => {
  const w = wsFrom(e, id);
  if (!w) return { ok: false, reason: 'invalid' };
  if (pasteBusy.has(w.id)) return { ok: false, reason: 'busy' };
  pastePurgeOld();
  if (pasteTokens.size >= PASTE_TOTAL_MAX || [...pasteTokens.values()].filter((v) => v.wsId === w.id).length >= PASTE_PER_WS) return { ok: false, reason: 'full' }; // 오래된 표를 지우지 않고 새 요청을 거부한다
  pasteBusy.add(w.id);
  try {
    await new Promise((r) => setImmediate(r)); // 같은 작업 공간의 되풀이 요청이 겹칠 수 있게 한 번 양보한다(busy 가 막는다)
    if (FAKE_IMG) return pasteFake(w);
    let img = null;
    try { img = clipboard.readImage(); } catch { img = null; }
    if (!img || img.isEmpty()) return { ok: false, reason: 'noimage' };
    return pasteImageSave(w, img);
  } finally { pasteBusy.delete(w.id); }
});
// 렌더러가 paste 이벤트의 파일 바이트를 보낸다. 받은 바이트는 파일로 쓰지 않는다: nativeImage 로 풀어 다시 인코딩한 PNG 만 쓴다
ipcMain.handle('read:paste-bytes', async (e, id, bytes) => {
  const w = wsFrom(e, id);
  if (!w) return { ok: false, reason: 'invalid' };
  if (pasteBusy.has(w.id)) return { ok: false, reason: 'busy' };
  pastePurgeOld();
  if (pasteTokens.size >= PASTE_TOTAL_MAX || [...pasteTokens.values()].filter((v) => v.wsId === w.id).length >= PASTE_PER_WS) return { ok: false, reason: 'full' };
  const isBytes = bytes instanceof Uint8Array || (bytes && bytes.buffer instanceof ArrayBuffer && typeof bytes.byteLength === 'number' && ArrayBuffer.isView(bytes));
  if (!isBytes) return { ok: false, reason: 'invalid' };
  if (bytes.byteLength < 1) return { ok: false, reason: 'noimage' };
  if (bytes.byteLength > PASTE_MAX_BYTES) return { ok: false, reason: 'toobig' };
  pasteBusy.add(w.id);
  try {
    await new Promise((r) => setImmediate(r));
    const buf0 = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const px = L.imgHeaderPixels(buf0); // 풀기 전에 머리의 가로×세로로 먼저 거른다(작게 압축된 아주 큰 이미지)
    if (px !== null && (!Number.isFinite(px) || px < 1 || px > PASTE_PIXELS_MAX)) return { ok: false, reason: px >= 1 ? 'toobig' : 'noimage' };
    let img = null;
    try { img = nativeImage.createFromBuffer(buf0); } catch { img = null; }
    if (!img || img.isEmpty()) return { ok: false, reason: 'noimage' };
    if (FAKE_IMG) return pasteFake(w); // 시험 모드도 해석까지는 실제와 같이 한다(디스크에는 쓰지 않는다)
    return pasteImageSave(w, img);
  } finally { pasteBusy.delete(w.id); }
});
const FAKE_THUMB = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='; // 개발용 가짜 응답의 미리보기
function pasteFake(w) { // 개발용 가짜 응답: 클립보드도 디스크도 건드리지 않는다
  const token = 'fake' + crypto.randomBytes(8).toString('hex');
  pasteTokens.set(token, { path: null, wsId: w.id, at: Date.now() });
  return { ok: true, token, w: 64, h: 48, bytes: 1234, thumb: FAKE_THUMB };
}
function pasteImageSave(w, img) { // 두 길(클립보드·바이트)이 같이 쓴다: 픽셀 수 검사 -> PNG 로 다시 인코딩 -> 크기 검사 -> wx·0600 저장 -> 표 발급
  let buf = null; let size = null;
  try { size = img.getSize(); } catch { return { ok: false, reason: 'noimage' }; }
  if (!size || !Number.isFinite(size.width) || !Number.isFinite(size.height) || size.width * size.height > PASTE_PIXELS_MAX) return { ok: false, reason: 'toobig' }; // 인코딩 전에 픽셀 수로 먼저 거른다
  try { buf = img.toPNG(); } catch { return { ok: false, reason: 'noimage' }; }
  if (!buf || !buf.length) return { ok: false, reason: 'noimage' };
  if (buf.length > PASTE_MAX_BYTES) return { ok: false, reason: 'toobig' };
  const dir = pasteDirReady();
  if (!dir) return { ok: false, reason: 'invalid' };
  const file = path.join(dir, crypto.randomBytes(16).toString('hex') + '.png');
  try { fs.writeFileSync(file, buf, { flag: 'wx', mode: 0o600 }); } catch { return { ok: false, reason: 'invalid' }; }
  const token = crypto.randomBytes(16).toString('hex');
  pasteTokens.set(token, { path: file, wsId: w.id, at: Date.now() });
  const out = { ok: true, token, w: size && Number.isInteger(size.width) ? size.width : 0, h: size && Number.isInteger(size.height) ? size.height : 0, bytes: buf.length };
  try { // 입력 상자 안 미리보기: 높이 144(원본이 더 작으면 그대로)의 data: PNG. 너무 길면 뺀다
    const th = size.height > 144 ? img.resize({ height: 144 }) : img;
    const url = th.toDataURL();
    if (typeof url === 'string' && url.startsWith('data:image/png;base64,') && url.length <= 400000) out.thumb = url;
  } catch { /* 미리보기는 없어도 된다 */ }
  return out;
}
ipcMain.handle('read:paste-drop', (e, id, token) => {
  const w = wsFrom(e, id);
  if (!w || typeof token !== 'string' || token.length > 64) return { ok: false, reason: 'invalid' };
  const t = pasteTokens.get(token);
  if (!t || t.wsId !== w.id) return { ok: false, reason: 'invalid' };
  pasteForget(token);
  return { ok: true };
});
// 쓰기 직전의 경로 확인(동기): main 이 만든 이름의 보통 파일이고 paste 폴더 안이며 제어 문자가 없다
function pastePathOk(p) {
  try {
    const bad = '\u0000-\u001f\u007f\u0080-\u009f  '; // 거부할 글자의 범위: 제어 문자와 줄 구분(U+2028·U+2029)
    if (typeof p !== 'string' || !p || !path.isAbsolute(p) || new RegExp('[' + bad + ']').test(p)) return false;
    if (!PASTE_NAME_RE.test(path.basename(p))) return false;
    if (!fs.lstatSync(p).isFile()) return false;
    const dirReal = fs.realpathSync(pasteDir());
    return fs.realpathSync(p) === path.join(dirReal, path.basename(p));
  } catch { return false; }
}
// 이미지가 있는 보내기의 입구. tokens 는 이 작업 공간의 살아 있는 표여야 한다. 경로는 pasteTokens 에서만 나온다
async function readSendWithImages(w, arg) {
  const tk = arg.tokens;
  if (tk.length > L.READ_ATT_MAX || !tk.every((t) => typeof t === 'string' && t.length <= 64) || new Set(tk).size !== tk.length) return { ok: false, reason: 'invalid' };
  const ents = tk.map((t) => pasteTokens.get(t));
  if (!ents.every((v) => v && v.wsId === w.id)) return { ok: false, reason: 'invalid' };
  if (typeof arg.text !== 'string') return { ok: false, reason: 'invalid' };
  let text = '';
  if (arg.text.trim() !== '') { const c = L.readCleanSend(arg.text); if (!c.ok) return c; text = c.text; }
  if (FAKE_IMG) { for (const t of tk) pasteTokens.delete(t); return { ok: true }; }
  if (w.id !== S.activeId || S.picking || S.closing || S.quitAsking || S.restarting) return { ok: false, reason: 'invalid' };
  const res = await readSendImages(w, text, ents.map((v) => v.path), { now: arg.now === true });
  if (res.ok) for (const t of tk) pasteTokens.delete(t); // 파일은 세션이 읽어야 하므로 남긴다(24시간 정리)
  return res;
}
// 이미지 보내기의 길: 글과 같은 길 판정(L.readSendRoute)을 따른다. 읽기 화면에서 보내면 글과 똑같이 터미널 입력줄로 간다(원칙). 반환 { ok:true, mode } | { ok:false, reason }
function readSendPlanImg(w) {
  const cx = readCtxOf(w, Date.now());
  const p = L.imgSendPlan(cx, L.stopValid(cx, stopInfoOf(w)));
  if (!p.ok) return p;
  const g = readSendGate(w, p.mode); return g.ok || (p.mode === 'first' && g.reason === 'settling') ? { ok: true, mode: p.mode } : g; // 첫 메시지 길의 settling 은 readSendImages 가 기다린다
}
// 고른 길의 진입 판정. plain·first·force·screen 은 통과해도 그 길의 공통 조건(L.imgModeBase)을 넘어야 한다: 못 넘으면 img-nosession.
// busy·stopped 는 글의 readSendBusy·readSendStopped 와 같은 판정이다
function readSendGate(w, mode) {
  const n = Date.now();
  if (mode === 'busy') { const r = L.readCanSendBusy(readCtxBusy(w, n)); return r.ok ? r : busyReasonOf(r); }
  if (mode === 'stopped') { const si = stopInfoOf(w); const r = L.readCanSendStopped(L.stopUpCtx(L.ctxWithSubs(readCtxOf(w, n), subsCountOf(w)), si), si); return r.ok ? r : { ok: false, reason: r.reason === 'stop-invalid' ? 'busy' : r.reason }; }
  const cx = readCtxOf(w, n);
  return L.imgGateVerdict(L.imgModeGate(mode, cx), cx, mode);
}
// 반환: { ok:true } | { ok:false, reason }. img-nosession: 진입 판정 거부. img-screen: 아무것도 쓰지 않았다. img-unsent: 일부를 넣었을 수 있으나 Enter 는 보내지 않았다(넣은 것은 지우지 않는다)
// force·screen 길(R26·R34)은 글과 같이 입력줄에 쓰던 글이 있으면 Ctrl+C 한 번으로 지우고 보낸다(지운 뒤 거부하면 force-cleared).
// busy 길은 글의 readSendBusy 처럼 대기열에 넣는다(화면을 받은 같은 틱에서 Enter, opts.now 면 이어서 지금 보내기 키). stopped 길은 readSendStopped 처럼 `esc to interrupt` 가 없는 빈 상자에서만 쓴다
async function readSendImages(w, text, paths, opts) {
  if (w.readFirstBusy) return { ok: false, reason: 'rate' };
  if (Date.now() - (w.readSendAt || 0) < READ_SEND_GAP_MS) return { ok: false, reason: 'rate' };
  w.readFirstBusy = true;
  const wsOk = () => w.id === S.activeId && !S.picking && !S.closing && !S.quitAsking && !S.restarting;
  try {
    const term = w.term;
    if (!term) return { ok: false, reason: 'nosession' };
    const plan = readSendPlanImg(w); if (!plan.ok) return plan;
    const mode = plan.mode; const canClear = mode === 'force' || mode === 'screen';
    const gate = () => readSendGate(w, mode);
    if (mode === 'first') { // 첫 메시지 길: Claude 화면이 막 떴으면 조용해질 때까지 기다린다(글의 readSendFirst 와 같은 한도)
      const tw = Date.now();
      for (;;) { const g = gate(); if (g.ok) break; if (g.reason !== 'settling' || Date.now() - tw >= L.READ_FIRST_WAIT_MS) return g; await sleepMs(L.READ_FIRST_POLL_MS); if (w.term !== term || !wsOk()) return { ok: false, reason: 'invalid' }; }
    }
    const inN0 = w.ptyInN; let cleared = false;
    let snap = await readSnapOf(w);
    if (w.ptyInN !== inN0) return { ok: false, reason: 'img-screen' }; // 화면을 읽는 동안 다른 입력이 있었다. 아무것도 쓰지 않았다
    if (mode === 'stopped') { const st = snap ? L.stopScreenState(snap) : null; if (!st || st.box !== 'empty' || st.key) return { ok: false, reason: 'stop-send-screen' }; } // 아무것도 쓰지 않았다
    const s0 = canClear && snap ? L.stopScreenState(snap) : null;
    if (s0 && s0.key) return { ok: false, reason: 'busy' }; // `esc to interrupt` 가 보인다. 아무것도 쓰지 않았다
    if (s0 && s0.box === 'filled') { // 읽기 화면의 글이 우선이다: 입력줄에 쓰던 글을 지운다(readSendChecked 와 같은 순서)
      if (w.term !== term || !wsOk()) return { ok: false, reason: 'invalid' };
      const pc = gate(); if (!pc.ok) return pc;
      markIn(w, 'read');
      try { term.write(L.READ_STOP_CLEAR); } catch { return { ok: false, reason: 'nosession' }; }
      w.draft = L.draftStep(w.draft, L.READ_STOP_CLEAR);
      const clearInN = w.ptyInN; const tc = Date.now(); snap = null; cleared = true;
      for (;;) {
        await sleepMs(L.READ_FIRST_POLL_MS);
        if (w.term !== term || !wsOk() || w.ptyInN !== clearInN) return { ok: false, reason: 'force-cleared' };
        const sn = await readSnapOf(w);
        if (w.term !== term || !wsOk() || w.ptyInN !== clearInN) return { ok: false, reason: 'force-cleared' };
        if (sn && L.promptBoxCheck(sn).ok) { const g = gate(); if (g.ok) { snap = sn; break; } if (g.reason !== 'settling') return { ok: false, reason: 'force-cleared' }; }
        if (Date.now() - tc >= L.READ_FIRST_WAIT_MS) return { ok: false, reason: 'force-cleared' };
      }
    }
    const failPre = (r) => (cleared ? { ok: false, reason: 'force-cleared' } : r);
    if (!L.promptBoxCheck(snap).ok) return failPre({ ok: false, reason: mode === 'busy' ? 'busy-screen' : 'img-screen' }); // 입력줄 상자가 비어 있지 않거나 찾지 못했다. 아무것도 쓰지 않았다
    if (w.term !== term || !wsOk()) return failPre({ ok: false, reason: 'invalid' });
    const g1 = gate(); if (!g1.ok) return failPre(g1); // 화면을 읽는 사이에 바뀐 것이 없는지 쓰기 직전에 다시 본다
    let lastN = -1; let lastAt = 0; let k = 0;
    const baseOk = () => { // 붙여넣은 뒤에도 유지돼야 하는 조건(초안 있음은 보지 않는다: 앱이 방금 붙여넣었다)
      const n = Date.now();
      if (mode === 'busy') return L.readCanSendBusy(readCtxBusy(w, n), { afterPaste: true }).ok;
      if (mode === 'stopped') { const si = stopInfoOf(w); const cx = readCtxOf(w, n); return L.stopValid(cx, si) && !L.readFirstBase(L.stopUpCtx(L.stoppedCtx(cx, si), si)); }
      return !L.imgModeBase(mode, readCtxOf(w, n));
    };
    const stillOk = () => w.term === term && wsOk() && L.isClaudeFront(termProc(w), w.claudeProc) && baseOk(); // 쓰기 직전마다 동기로 다시 본다
    const waitBox = async (count, txt, limitMs) => { // 상자 안 글이 표시 count 개(+ 글)로 보일 때까지. 그 사이 다른 입력·작업 공간 바뀜이 있으면 멈춘다
      const t0 = Date.now();
      for (;;) {
        await sleepMs(L.READ_FIRST_POLL_MS);
        if (!(w.term === term && wsOk() && w.ptyInN === lastN)) return false;
        if (L.promptBoxImages(await readSnapOf(w), count, txt).ok) return true;
        if (Date.now() - t0 >= limitMs) return false;
      }
    };
    const unsent = mode === 'busy' ? 'busy-unsent' : 'img-unsent';
    const wrote = () => { lastN = w.ptyInN; if (mode === 'stopped') w.stopInN = w.ptyInN; }; // 앱 자신의 붙여넣기는 멈춤을 깨지 않는다(readSendStopped 와 같다)
    for (const p of paths) {
      if (!pastePathOk(p)) return k === 0 ? failPre({ ok: false, reason: 'invalid' }) : { ok: false, reason: unsent };
      if (k > 0 && !stillOk()) return { ok: false, reason: unsent };
      const pasted = '\x1b[200~' + p + '\x1b[201~';
      lastAt = Date.now(); markIn(w, 'read');
      try { term.write(pasted); } catch { return k === 0 ? failPre({ ok: false, reason: 'nosession' }) : { ok: false, reason: unsent }; }
      w.draft = L.draftStep(w.draft, pasted); w.readSendAt = lastAt; wrote(); k++; // 붙여넣기는 초안이 있는 것으로 센다
      if (!(await waitBox(k, undefined, 2000))) return { ok: false, reason: unsent };
    }
    if (text) {
      if (!stillOk()) return { ok: false, reason: unsent };
      const pasted = '\x1b[200~' + text + '\x1b[201~';
      lastAt = Date.now(); markIn(w, 'read');
      try { term.write(pasted); } catch { return { ok: false, reason: unsent }; }
      w.draft = L.draftStep(w.draft, pasted); w.readSendAt = lastAt; wrote();
      if (!(await waitBox(k, text, L.READ_FIRST_WAIT_MS))) return { ok: false, reason: unsent };
    }
    const data = '\x1b[200~' + (text || 'image') + '\x1b[201~\r';
    const done = () => {
      bumpReadStat('sent');
      w.typedN = (w.typedN || 0) + 1;
      if (L.shouldDropPrev({ data, typedN: w.typedN, hasPrev: !!w.prevSid })) { w.prevSid = null; saveWsLater(); }
      w.draft = L.draftStep(w.draft, data);
    };
    if (mode === 'busy') { // 대기열에 넣기: readSendBusy 와 같은 판정(busySendVerdict). 화면을 받은 같은 틱에서 Enter
      const t0 = Date.now();
      for (;;) {
        await sleepMs(L.READ_BUSY_POLL_MS);
        const live = w.term === term && wsOk();
        const rq = Date.now();
        let sn = live ? await readSnapOf(w) : null;
        if (Date.now() - rq > READ_BUSY_SNAP_MS) sn = null; // 받는 데 오래 걸린 화면은 낡았을 수 있다
        // 아래에는 기다리는 곳이 없다
        const n = Date.now();
        const boxOk = live && sn ? L.promptBoxImages(sn, k, text || undefined).ok : false;
        const v = L.busySendVerdict({ elapsedMs: n - t0, boxOk, ctx: readCtxBusy(w, n), sameWs: live && wsOk(), sameTerm: w.term === term, ptyInN: w.ptyInN, pasteInN: lastN });
        if (v.act === 'wait') continue;
        if (v.act !== 'send') return { ok: false, reason: 'busy-unsent' };
        markIn(w, 'read');
        try { term.write('\r'); } catch { return { ok: false, reason: 'busy-unsent' }; }
        break;
      }
      done();
      const queuedInN = w.ptyInN;
      if (!(opts && opts.now === true)) return { ok: true, queued: true, now: false };
      const t1 = Date.now();
      for (;;) { // 지금 보내기: readSendBusy 와 같은 판정(nowSendVerdict)
        await sleepMs(L.READ_BUSY_POLL_MS);
        const live = w.term === term && wsOk();
        const rq = Date.now();
        let sn = live ? await readSnapOf(w) : null;
        if (Date.now() - rq > READ_BUSY_SNAP_MS) sn = null;
        // 아래에도 기다리는 곳이 없다
        const n = Date.now();
        const boxOk = live && sn ? L.promptBoxCheck(sn).ok : false;
        const keyShown = live && sn ? L.queueKeyShown(sn.lines) : false;
        const v = L.nowSendVerdict({ elapsedMs: n - t1, boxOk, keyShown, ctx: readCtxBusy(w, n), sameWs: live && wsOk(), sameTerm: w.term === term, ptyInN: w.ptyInN, queuedInN });
        if (v.act === 'wait') continue;
        if (v.act !== 'send') return { ok: true, queued: true, now: false }; // 대기열에 있다. 키는 쓰지 않았다
        markIn(w, 'read');
        try { term.write(L.READ_NOW_KEY); } catch { return { ok: true, queued: true, now: false }; }
        return { ok: true, queued: true, now: true };
      }
    }
    const t0 = Date.now();
    for (;;) { // Enter 직전 확인: firstSendVerdict 와 같은 조건(공통 조건은 고른 길의 것)
      await sleepMs(L.READ_FIRST_POLL_MS);
      const live = w.term === term && wsOk();
      const snapAt = Date.now();
      const sn = live ? await readSnapOf(w) : null;
      const boxOk = !!sn && L.promptBoxImages(sn, k, text || undefined).ok && (mode !== 'stopped' || L.stopScreenState(sn).key === false);
      const n = Date.now();
      const si = stopInfoOf(w);
      const ctx = mode === 'stopped' ? L.stopUpCtx(L.stoppedCtx(readCtxOf(w, n), si), si) : L.imgModeCtx(mode, readCtxOf(w, n));
      const v = L.firstSendVerdict({ elapsedMs: n - t0, now: n, pasteAt: lastAt, lastOutputAt: w.lastOutputAt, snapAt, boxOk, ctx, sameWs: live && wsOk(), sameTerm: w.term === term, ptyInN: w.ptyInN, firstPasteInN: lastN });
      if (v.act === 'wait') continue;
      if (v.act !== 'send') return { ok: false, reason: 'img-unsent' };
      if (!(w.lastOutputAt < snapAt)) return { ok: false, reason: 'img-unsent' };
      markIn(w, 'read');
      try { term.write('\r'); } catch { return { ok: false, reason: 'img-unsent' }; }
      if (mode === 'stopped') w.stopOkAt = 0; // 새 턴이 시작된다: 멈춤 정보는 끝났다
      break;
    }
    done();
    return { ok: true };
  } finally { w.readFirstBusy = false; }
}

// 선택 창에 쓰기 전에 동기로 보는 조건(작업 공간 활성·Claude 가 앞·권한 확인 중이 아님·작업 중이 아님). 막는 이유 또는 ''
function menuPickBlock(w, term) {
  if (!(w.term === term && w.id === S.activeId && !S.picking && !S.closing && !S.quitAsking && !S.restarting)) return 'invalid';
  if (!L.isClaudeFront(termProc(w), w.claudeProc)) return 'nosession';
  const cx = readCtxOf(w, Date.now());
  if (cx.hooked !== true) return 'nosession';
  if (cx.ux === 'waiting' || cx.rawState === 'waiting') return 'waiting';
  if (cx.ux === 'busy' || cx.rawState === 'busy') return 'busy';
  return '';
}
// 출력이 300ms 가라앉은 뒤에도 화면이 check 를 통과하는지 본다(전체 한도 1500ms). 통과하면 그때의 출력 표지(lastOutputAt)를, 아니면 null 을 돌려준다.
// 출력 표지가 바뀌었으면 처음부터 다시 읽는다. 호출한 쪽이 쓰기 직전에 표지·입력 횟수를 동기로 다시 본다
async function menuSettle(w, term, expectN, check) {
  const t0 = Date.now();
  for (;;) {
    if (Date.now() - t0 >= 1500 || menuPickBlock(w, term) || w.ptyInN !== expectN) return null;
    if (!check(await readSnapOf(w))) return null;
    const mark = w.lastOutputAt;
    await sleepMs(300);
    if (w.lastOutputAt !== mark) continue;
    if (menuPickBlock(w, term) || w.ptyInN !== expectN) return null;
    if (!check(await readSnapOf(w))) return null;
    if (w.lastOutputAt !== mark) continue;
    return { mark };
  }
}
// @MX:ANCHOR [read-menu-pick] 사용자가 읽기 화면에서 고른 선택지를 터미널의 선택 창에 넣는다
// @MX:SPEC docs/specs/reading-view.md
// @MX:WARN 방향키와 Enter 말고는 쓰지 않는다. 권한 확인 창에는 쓰지 않는다
// @MX:REASON 화면을 잘못 읽으면 다른 선택지가 눌린다. 권한 확인 창에 쓰면 사용자 대신 답하게 된다
ipcMain.handle('read:menu-pick', async (e, id, index, sig) => {
  const w = wsFrom(e, typeof id === 'string' ? id : '');
  if (!w || !Number.isInteger(index) || index < 0 || index > 8 || typeof sig !== 'string' || sig.length > 6000) return { ok: false, reason: 'invalid' };
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return { ok: false, reason: 'invalid' };
  const term = w.term;
  if (!term || w.id !== S.activeId) return { ok: false, reason: 'invalid' };
  if (w.menuPickBusy) return { ok: false, reason: 'rate' };
  if (Date.now() - (w.menuPickAt || 0) < 500) return { ok: false, reason: 'rate' };
  w.menuPickBusy = true;
  try {
    const b0 = menuPickBlock(w, term); if (b0) return { ok: false, reason: b0 };
    const n0 = w.ptyInN; let expectN = n0;
    const m0 = L.termMenu(await readSnapOf(w));
    if (!m0.ok || L.termMenuSig(m0) !== sig || index >= m0.opts.length) return { ok: false, reason: 'menu-gone' };
    const b1 = menuPickBlock(w, term); if (b1) return { ok: false, reason: b1 };
    if (m0.cur !== index) {
      const diff = index - m0.cur;
      const keys = (diff > 0 ? '\x1b[B' : '\x1b[A').repeat(Math.abs(diff));
      if (w.ptyInN !== n0) return { ok: false, reason: 'menu-gone' };
      const t0 = Date.now();
      markIn(w, 'choice');
      expectN = w.ptyInN;
      try { term.write(keys); } catch { return { ok: false, reason: 'nosession' }; }
      for (;;) {
        await sleepMs(L.READ_FIRST_POLL_MS);
        if (w.ptyInN !== expectN || menuPickBlock(w, term)) return { ok: false, reason: 'menu-moved' };
        const m = L.termMenu(await readSnapOf(w));
        if (m.ok && L.termMenuSig(m) === sig && m.cur === index) break;
        if (Date.now() - t0 >= 1500) return { ok: false, reason: 'menu-moved' };
      }
    }
    const ok = (s) => { const m = L.termMenu(s); return m.ok && L.termMenuSig(m) === sig && m.cur === index; };
    const st = await menuSettle(w, term, expectN, ok);
    if (!st) return { ok: false, reason: 'menu-moved' };
    if (menuPickBlock(w, term) || w.ptyInN !== expectN || w.lastOutputAt !== st.mark) return { ok: false, reason: 'menu-moved' };
    markIn(w, 'choice');
    try { term.write('\r'); } catch { return { ok: false, reason: 'menu-moved' }; }
    return { ok: true };
  } finally { w.menuPickBusy = false; w.menuPickAt = Date.now(); }
});
// 권한 질문 카드에 쓰기 전에 동기로 보는 조건(작업 공간 활성·Claude 가 앞·훅이 답 대기를 알림). 막는 이유 또는 ''.
// 선택 창(menuPickBlock)과 반대로 훅의 waiting 이 있어야 쓴다: 화면 글만으로는 쓰지 않는다
function permPickBlock(w, term) {
  if (!(w.term === term && w.id === S.activeId && !S.picking && !S.closing && !S.quitAsking && !S.restarting)) return 'invalid';
  if (!L.isClaudeFront(termProc(w), w.claudeProc)) return 'nosession';
  const cx = readCtxOf(w, Date.now());
  if (cx.hooked !== true) return 'nosession';
  if (cx.rawState !== 'waiting') return 'perm-notready';
  return '';
}
// menuSettle 과 같은 가라앉기 확인. 막는 조건만 permPickBlock 이다
async function permSettle(w, term, expectN, check) {
  const t0 = Date.now();
  for (;;) {
    if (Date.now() - t0 >= 1500 || permPickBlock(w, term) || w.ptyInN !== expectN) return null;
    if (!check(await readSnapOf(w))) return null;
    const mark = w.lastOutputAt;
    await sleepMs(300);
    if (w.lastOutputAt !== mark) continue;
    if (permPickBlock(w, term) || w.ptyInN !== expectN) return null;
    if (!check(await readSnapOf(w))) return null;
    if (w.lastOutputAt !== mark) continue;
    return { mark };
  }
}
// @MX:ANCHOR [read-perm-pick] 사용자가 읽기 화면의 권한 질문 카드에서 고른 답을 터미널의 권한 질문 상자에 넣는다(R35)
// @MX:SPEC docs/specs/reading-view.md
// @MX:WARN 방향키와 Enter 말고는 쓰지 않는다. 숫자 키를 쓰지 않는다. 사용자가 고른 선택지 말고는 넣지 않는다
// @MX:REASON 권한 질문의 답은 도구 실행을 허락한다. 화면을 잘못 읽거나 질문이 바뀐 뒤에 쓰면 사용자가 보지 않은 것을 허락하게 된다
ipcMain.handle('read:perm-pick', async (e, id, index, sig) => {
  const w = wsFrom(e, typeof id === 'string' ? id : '');
  if (!w || !Number.isInteger(index) || index < 0 || index > 5 || typeof sig !== 'string' || sig.length > 200000) return { ok: false, reason: 'invalid' };
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return { ok: false, reason: 'invalid' };
  const term = w.term;
  if (!term || w.id !== S.activeId) return { ok: false, reason: 'invalid' };
  if (w.menuPickBusy) return { ok: false, reason: 'rate' };
  if (Date.now() - (w.menuPickAt || 0) < 500) return { ok: false, reason: 'rate' };
  w.menuPickBusy = true;
  try {
    const b0 = permPickBlock(w, term); if (b0) return { ok: false, reason: b0 };
    const n0 = w.ptyInN; let expectN = n0;
    const same = (s, cur) => { const p = s && Number.isInteger(s.cursorY) && Number.isInteger(s.cols) ? L.termPerm(s) : { ok: false }; return p.ok && L.termPermSig(p) === sig && L.termPermCanPick(p, index) && (cur === undefined || p.cur === cur) ? p : null; };
    const p0 = same(await readSnapOf(w));
    if (!p0) return { ok: false, reason: 'perm-gone' };
    const b1 = permPickBlock(w, term); if (b1) return { ok: false, reason: b1 };
    if (p0.cur !== index) {
      const diff = index - p0.cur;
      const keys = (diff > 0 ? '\x1b[B' : '\x1b[A').repeat(Math.abs(diff));
      if (w.ptyInN !== n0) return { ok: false, reason: 'perm-gone' };
      const t0 = Date.now();
      markIn(w, 'choice');
      expectN = w.ptyInN;
      try { term.write(keys); } catch { return { ok: false, reason: 'nosession' }; }
      for (;;) {
        await sleepMs(L.READ_FIRST_POLL_MS);
        if (w.ptyInN !== expectN || permPickBlock(w, term)) return { ok: false, reason: 'perm-moved' };
        if (same(await readSnapOf(w), index)) break;
        if (Date.now() - t0 >= 1500) return { ok: false, reason: 'perm-moved' };
      }
    }
    const st = await permSettle(w, term, expectN, (s) => !!same(s, index));
    if (!st) return { ok: false, reason: 'perm-moved' };
    if (permPickBlock(w, term) || w.ptyInN !== expectN || w.lastOutputAt !== st.mark) return { ok: false, reason: 'perm-moved' };
    markIn(w, 'choice');
    try { term.write('\r'); } catch { return { ok: false, reason: 'perm-moved' }; }
    if (p0.opts[index].kind === 'no') w.escAt = Date.now(); // 거절은 턴을 끊는다. 훅은 이때 기록을 고치지 않아 waiting 이 남는다: Esc 로 끊은 턴과 같게 다룬다(escInterrupted)
    return { ok: true };
  } finally { w.menuPickBusy = false; w.menuPickAt = Date.now(); }
});
// @MX:ANCHOR [read-survey-pick] 사용자가 읽기 화면에서 고른 평점 답을 터미널에 넣는다
// @MX:SPEC docs/specs/reading-view.md
// @MX:WARN 숫자 키 한 글자만 쓴다. 입력줄이 비어 있지 않으면 쓰지 않는다
// @MX:REASON 숫자가 입력줄의 글로 들어가면 사용자가 쓰지 않은 글이 남는다
ipcMain.handle('read:survey-pick', async (e, id, key, sig) => {
  const w = wsFrom(e, typeof id === 'string' ? id : '');
  if (!w || typeof key !== 'string' || !/^[0-9]$/.test(key) || typeof sig !== 'string' || sig.length > 6000) return { ok: false, reason: 'invalid' };
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK) return { ok: false, reason: 'invalid' };
  const term = w.term;
  if (!term || w.id !== S.activeId) return { ok: false, reason: 'invalid' };
  if (w.menuPickBusy) return { ok: false, reason: 'rate' };
  if (Date.now() - (w.menuPickAt || 0) < 500) return { ok: false, reason: 'rate' };
  w.menuPickBusy = true;
  try {
    const b0 = menuPickBlock(w, term); if (b0) return { ok: false, reason: b0 };
    const expectN = w.ptyInN;
    const ok = (s) => { const m = L.termSurvey(s); return m.ok && m.sig === sig && m.opts.some((o) => o.key === key); };
    const st = await menuSettle(w, term, expectN, ok);
    if (!st) return { ok: false, reason: 'survey-gone' };
    if (menuPickBlock(w, term) || w.ptyInN !== expectN || w.lastOutputAt !== st.mark) return { ok: false, reason: 'survey-gone' };
    markIn(w, 'rate');
    try { term.write(key); } catch { return { ok: false, reason: 'nosession' }; }
    const t0 = Date.now();
    for (;;) {
      await sleepMs(L.READ_FIRST_POLL_MS);
      const s = await readSnapOf(w);
      if (s && !L.termSurvey(s).ok) return { ok: true };
      if (Date.now() - t0 >= 1500) return { ok: false, reason: 'survey-stay' };
    }
  } finally { w.menuPickBusy = false; w.menuPickAt = Date.now(); }
});

// ---- 하위 세션: 마루가 요청 파일로 다른 폴더의 세션을 연다 ----
// 요청 폴더·프롬프트 폴더·보고 폴더는 <루트>/data/state/app 아래. 인증(mac)·판정·예산·동의·전달 파일은 lib.js 의 순수 함수가 맡고, 여기서는 연결과 상태만 가진다.
// "묻지 않는 폴더"와 예산은 저장소 밖(앱 사용자 데이터 폴더)에 둔다: 저장소 안 파일로는 신뢰를 만들 수 없다.
const budgetFile = () => path.join(app.getPath('userData'), 'child-budget.json');
let budget = { list: [] };
const approvedFile = () => path.join(app.getPath('userData'), 'child-approved.json'); // 연 적 있는 폴더(예산 파일과 같은 폴더, 앱 소유)
let childStoresLoaded = false; // 앱 소유 파일을 읽은 뒤에만 setApproved 가 파일에 쓴다(읽지 않은 빈 값으로 덮어쓰지 않는다)
function loadChildStores() {
  childStoresLoaded = true;
  const b =L.readBudgetFile(budgetFile()); if (b.status === 'corrupt' && PERSIST) L.backupCorruptFile(budgetFile());
  budget = { list: b.list };
  const a = L.readApprovedFile(approvedFile());
  S.approved = { auto: a.auto, noticed: a.noticed, list: a.list }; // 깨졌으면 auto 꺼짐·빈 목록
  if (a.status === 'corrupt' && PERSIST) { L.backupCorruptFile(approvedFile()); L.saveApprovedFile(approvedFile(), S.approved); } // 손상 파일을 치운 뒤 "꺼짐" 을 새 파일로 남긴다(그대로 두면 다음 실행에서 파일이 없어 켜짐이 된다)
}
function setBudget(list) { budget = { list }; if (PERSIST) L.saveBudgetFile(budgetFile(), list); }
function setApproved(next) { S.approved = { ...S.approved, ...next }; if (PERSIST && childStoresLoaded) L.saveApprovedFile(approvedFile(), S.approved); }
const statId = (p) => { const s = fs.statSync(p, { bigint: true }); return { dev: String(s.dev), ino: String(s.ino) }; }; // 순수 함수에 주입하는 stat(dev·ino 문자열). 못 하면 던진다
function rootIdNow() { try { return ROOT ? statId(fs.realpathSync.native(ROOT)) : null; } catch { return null; } } // 저장소 루트의 dev·ino. 못 구하면 null(판정은 "저장소 아래" 쪽)
// 폴더가 마루 저장소 루트이거나 그 아래인가: 경로 문자열과 dev·ino 둘 다 본다(같은 폴더의 다른 표기도 잡는다)
const inMaruTree = (real) => !!ROOT && (L.isMaruRootTree(real, rootKey()) || L.isUnderMaruRootById(real, rootIdNow(), statId));
// 목록의 열쇠: fs.realpathSync.native 를 NFC 로 정규화한 실제 경로(틀리면 null)
function approvalReal(cwd) {
  try { const r = fs.realpathSync.native(cwd).normalize('NFC'); return L.validAbsDir(r) ? r : null; } catch { return null; }
}
function approveDir(real, stamp) { // real 은 main 이 직접 구한 NFC 실제 경로, stamp 는 확인 전에 구한 { dev, ino, cfg }
  if (!stamp || inMaruTree(real)) return; // 마루 저장소 루트와 그 아래는 목록에 더하지 않는다(어차피 늘 확인한다)
  setApproved({ list: L.approvedAdd(S.approved.list, { real, dev: stamp.dev, ino: stamp.ino, cfg: stamp.cfg }, Date.now()) });
}
const dirIds = new Map(); // 실제 경로 -> 렌더러에 보이는 임의 문자열(순번이 아니다). 빼기는 이 문자열로만 요청한다
function dirIdOf(real) { let id = dirIds.get(real); if (!id) { id = crypto.randomBytes(8).toString('hex'); dirIds.set(real, id); } return id; }
function dirRealOfId(id) { if (typeof id !== 'string') return null; for (const x of S.approved.list) if (dirIdOf(x.real) === id) return x.real; return null; }
const monoMs = () => Number(process.hrtime.bigint() / 1000000n); // 단조 시계: 벽시계를 되돌려도 분당 한도가 풀리지 않는다
const totalChildren = () => [...wss.values()].filter((w) => w.parentId).length; // 앱 전체(부모가 둘이어도 합쳐서)
const maruCandidate = (w) => !!w.term && L.maruEligible(w);
const reqHandled = new Set();
let logSt = null;
function childLog(kind, reason, name) { // 1분에 20줄까지(넘는 것은 세어 두었다가 다음 창에서 한 줄로 요약)
  if (!ROOT || !PERSIST) return;
  const g = L.logGate(logSt, Date.now()); logSt = g.st;
  if (g.summary > 0) L.appendSyncLog(ROOT, 'child suppressed ' + g.summary);
  if (g.action === 'log') L.appendSyncLog(ROOT, 'child ' + L.childLogLine(kind, reason, name));
}
function setChildNote(w, note) { if (w) { w.childNote = { ...note, at: Date.now() }; wsChanged(false); } }
// 거절: 항상 기록(한 줄). 알림은 mac 인증을 통과한 요청의 마루 작업 공간에만, 작업 공간마다 10초에 한 번
function refuseChild(reason, name, authedWsId) {
  childLog('refused', reason, name);
  const w = authedWsId ? wsOf(authedWsId) : null;
  if (!w || !L.maruEligible(w) || !L.noticeOk(w.lastNoticeAt, Date.now())) return;
  w.lastNoticeAt = Date.now();
  setChildNote(w, { kind: 'refused', reason: L.childReasonCode(reason) });
}
const wsFacts = () => wsOrder().map((w) => ({ id: w.id, sessionId: w.sessionId, hasTerm: !!w.term, proc: termProc(w), isRoot: w.isRoot === true, parentId: w.parentId, origin: w.origin, key: w.reqKey || null }));
function registryKeys() {
  const reg = ROOT ? readHead(path.join(ROOT, 'data', 'projects.txt'), L.PROJ_REG_MAX_BYTES) : null;
  return new Set(reg ? L.parseProjectRegistry(reg.text, reg.truncated).map((x) => x.key) : []);
}
function realDir(cwd) {
  try { const real = fs.realpathSync(cwd); return L.workspaceDirOk(fs.statSync(real), process.getuid()) ? real : null; } catch { return null; }
}
const windowReady = () => L.childWindowReady({ destroyed: !S.win || S.win.isDestroyed(), visible: !!S.win && !S.win.isDestroyed() && S.win.isVisible(), minimized: !!S.win && !S.win.isDestroyed() && S.win.isMinimized() });

// ---- 동의 창: main 이 상태를 가지고 renderer 는 보여 주기만 한다. 답은 한 번만 쓰는 토큰이 붙은 IPC 로만 온다 ----
const CONSENT_MS = 5 * 60 * 1000;
S.fakeConsent = !app.isPackaged && TEST_UI === 'hierarchy' && ['1', '2', '3'].includes(process.env.MARU_APP_CONSENT); // 시험 전용. '2' 는 요청한 팀이 설치돼 있지 않은 경우, '3' 은 설치된 팀이 하나도 없는 경우
function askConsent(view) {
  return new Promise((resolve) => {
    const c = { view, pending: { token: view.token, expiresAt: Date.now() + CONSENT_MS, used: false }, resolve, timer: null };
    c.timer = setTimeout(() => finishConsent(c, 'cancel'), CONSENT_MS);
    S.consent = c; wsChanged(false); // 렌더러가 ws:get 으로 창을 띄운다
  });
}
function finishConsent(c, answer, squad) {
  if (!c || S.consent !== c) return;
  clearTimeout(c.timer); c.pending.used = true; S.consent = null; wsChanged(false);
  c.resolve({ answer, squad: answer === 'open' && typeof squad === 'string' ? squad : null });
}
const consentView = () => (S.fakeConsent ? { ...L.consentView({ token: 'fake', folder: '/', title: 't', prompt: 'x', squads: process.env.MARU_APP_CONSENT === '3' ? [] : fakeSquads(), squad: process.env.MARU_APP_CONSENT === '2' || process.env.MARU_APP_CONSENT === '3' ? 'ghost' : 'notes' }), token: 'fake', folder: path.join(os.homedir(), 'work', 'a-rather-long-project-folder-name', 'sub-folder-with-a-long-name', 'api-server'), project: 'dev/api', title: 'api-server', paste: false,
  ...(() => { const brief = L.cleanPromptText(Array.from({ length: 14 }, (_, i) => (i % 5 === 4 ? '' : '설계 문서(docs/design.md)를 먼저 읽고 항목 ' + (i + 1) + ' 을 리팩터링해 주세요. 공개 API 는 바꾸지 마세요.')).join('\n') + '\n\n끝나면 무엇을 했고 무엇이 남았는지 짧게 보고하세요.'); return { brief, chars: [...brief].length, lines: brief.split('\n').length }; })() } : S.consent ? S.consent.view : null);
// squad: 사용자가 고른 팀(slug) 또는 null(팀 없이). 렌더러·요청의 말은 믿지 않고, 답을 받는 이 순간 main 이 직접 읽은 스쿼드 목록과 다시 대조한다.
// 목록에 없으면 열지 않고 창을 그대로 둔다(새 목록으로 다시 그려 사용자가 다시 고른다)
ipcMain.handle('child:answer', async (e, token, answer, squad) => {
  if (!fromMain(e)) return { ok: false };
  if (S.fakeConsent) { S.fakeConsent = false; wsChanged(false); return { ok: true }; }
  const c = S.consent;
  const r = L.consentAnswer(c && c.pending, token, answer, Date.now());
  if (r.result === 'invalid') return { ok: false };
  if (r.result === 'cancel') { finishConsent(c, 'cancel'); return { ok: true }; } // 열기를 처리하는 중(squad 다시 읽기를 기다리는 사이)에 와도 취소가 이긴다: finishConsent 가 끝으로 표시하므로 열기 쪽이 깨어나도 시작하지 않는다
  if (c.answering === true) return { ok: false };
  c.answering = true;
  try {
    const fresh = L.consentChoice(L.squadChoices(await readSquadsNow()), squad === undefined ? null : squad);
    if (S.consent !== c || c.pending.used) return { ok: false }; // 기다리는 사이 시간이 다 됐거나 끝났다
    if (!fresh.ok) { // 그사이 목록이 바뀌었다(또는 렌더러가 이상한 값을 보냈다): 새 목록으로 다시 보이고 팀은 "팀 없이" 로 되돌린다
      const again = L.squadChoices(await readSquadsNow());
      if (S.consent !== c || c.pending.used) return { ok: false }; // 다시 읽는 사이에 취소됐으면 창을 되살리지 않는다
      c.view = { ...c.view, squads: again, squad: null, squadMissing: false, squadChanged: true }; wsChanged(false);
      return { ok: false, reason: 'squad' };
    }
    finishConsent(c, 'open', fresh.squad);
    return { ok: true };
  } finally { c.answering = false; }
});

let childAccepted = []; // 받아들인 시각(단조 시계 ms)
let seenMacs = []; // 최근에 받은 mac(재전송 방지)
// @MX:ANCHOR [child-handle-request] 판정 순서 전체와 건너뛰기, 확인 창 분기
// @MX:SPEC docs/specs/child-sessions.md
// @MX:WARN 확인 창 뒤의 childLaunchCheck(실제 경로 비교)를 빼지 않는다
// @MX:REASON 빼면 창이 떠 있는 사이 링크를 바꿔치기할 수 있다
async function handleChildRequest(item) {
  if (item.text === null) { refuseChild(item.reason || 'file', item.name, null); return; }
  const keys = registryKeys();
  const d = L.decideChildRequest({
    name: item.name, size: item.size, mtimeMs: item.mtimeMs, text: item.text, nowMs: Date.now(), monoMs: monoMs(), requester: (f) => L.requesterOf(wsFacts(), f, claudeFound()), wsCount: wss.size, childCount: totalChildren,
    accepted: childAccepted, launches: budget.list, seen: seenMacs, realDir, projectKnown: (k) => keys.has(k),
  });
  if (!d.ok) { refuseChild(d.reason, item.name, d.parentId || null); return; } // 알림은 인증을 통과한 요청에만(parentId 가 있을 때)
  seenMacs = L.rememberMac(seenMacs, d.mac, Date.now());
  const mono = monoMs(); childAccepted = [...childAccepted.filter((t) => mono - t < L.CHILD_RATE_MS), mono].slice(-10);
  const parentId = d.parentId;
  if (!wsOf(parentId) || !claudeFound()) { refuseChild('start', item.name, parentId); return; }
  // 처음 보는 폴더는 동의를 받는다: 폴더·제목·맡길 내용 전체를 보여 주는 창이 관문이다. 건너뛰는 조건은 하나: 앱 소유 목록 파일의 auto 가 켜져 있고, 여는 순간 구한 실제 경로·폴더 번호·설정 파일 내용이 목록 항목과 모두 같을 때(위의 인증·한도·폴더 검증은 이미 모두 거쳤다)
  const wrapperOk = !!claudeWrapper();
  const teams = wrapperOk ? await readSquadsNow() : []; // 래퍼를 못 쓰면 팀을 적용할 수 없으니 고르는 칸을 보이지 않는다
  if (!wsOf(parentId) || S.quitting) { refuseChild(S.quitting ? 'busy' : 'from', item.name, parentId); return; } // 팀 목록을 읽는 사이 바뀌었다
  const realNow = realDir(d.req.cwd);
  const keyNow = approvalReal(d.real); // 목록의 열쇠(NFC 실제 경로)와 그 폴더의 지금 값. 실제로 열 폴더(d.real) 하나에서 모두 구한다. 확인 창을 띄우기 전에 구해 두고 「열기」 뒤 목록에 그 값을 쓴다
  const stampNow = keyNow ? L.dirStamp(keyNow) : null;
  const need = L.childConsentNeeded({ enabled: S.approved.auto, approved: S.approved.list, real: keyNow, rootReal: rootKey(), stamp: stampNow, stat: statId, rootId: rootIdNow() });
  if (need === null) {
    const par0 = wsOf(parentId);
    const why0 = L.childLaunchCheck({ quitting: S.quitting, windowOk: windowReady(), parentAlive: L.parentUsable({ exists: !!par0, eligible: !!par0 && L.maruEligible(par0) }), children: totalChildren(), wsCount: wss.size, realNow, approvedReal: d.real });
    if (why0) { refuseChild(why0, item.name, parentId); return; }
    const pick = L.autoOpenSquad(teams, d.req.squad, wrapperOk); // 마루가 고른 팀은 여는 순간 설치된 목록과 다시 대조한다
    const first = !S.approved.noticed; // 앱이 처음으로 확인을 건너뛴다: 안내를 한 번만 보인다
    const w0 = launchChild(par0, d.req, d.real, item.name, pick.squad, undefined, { dir: subDisplay(d.real), team: pick.name, missing: pick.missing, why: pick.why, first });
    if (w0) { w0.noAsk = true; if (first) setApproved({ noticed: true }); wsChanged(true); } // true: 「확인 없이 열림」 표시를 작업 공간 파일에 바로 저장한다
    return;
  }
  const ans = await askConsent(L.consentView({ token: crypto.randomBytes(16).toString('hex'), folder: d.real, project: d.req.project, title: d.req.title, prompt: d.req.prompt, paste: !wrapperOk, squads: teams, squad: d.req.squad }));
  if (ans.answer !== 'open') { childLog('cancelled', 'trust-cancel', item.name); setChildNote(wsOf(parentId), { kind: 'cancel' }); return; }
  // 동의를 기다리는 사이 바뀌었을 수 있다(앱 종료·창·부모·자리·링크 바꿔치기). 마루 pty 가 다시 시작됐어도 같은 작업 공간이면 계속한다(요청의 키는 이미 검증을 마쳤다)
  const par = wsOf(parentId);
  const why = L.childLaunchCheck({ quitting: S.quitting, windowOk: windowReady(), parentAlive: L.parentUsable({ exists: !!par, eligible: !!par && L.maruEligible(par) }), children: totalChildren(), wsCount: wss.size, realNow: realDir(d.req.cwd), approvedReal: d.real });
  if (why) { refuseChild(why, item.name, parentId); return; }
  const w2 = launchChild(par, d.req, d.real, item.name, ans.squad);
  if (w2 && keyNow && stampNow) approveDir(keyNow, stampNow); // 「열기」를 누르고 실제로 열린 폴더만 더한다(취소·거부는 더하지 않는다). 값은 확인 창을 띄우기 전에 구한 것이라 그 사이 설정 파일이 바뀌었으면 다음에 다시 확인한다
}
// 하위 세션을 만들고(마루 뒤에 들여써서) 시작한다. 래퍼를 쓸 수 있으면 프롬프트 파일(래퍼가 읽고 지운다), 아니면 입력줄에만 채우고 Enter 는 사용자가 누른다
// by: 'user' = 사용자가 직접 연 것(열기 창). 맡길 내용이 비면 전달 파일을 만들지 않고 보통의 빈 세션으로 시작한다(마루의 요청은 늘 비어 있지 않다)
// auto: 확인 창 없이 연 경우 { dir, team, missing, why } (알림 문구용)
// @MX:ANCHOR [child-launch] 작업 공간을 만들고 프롬프트를 전달한다
// @MX:SPEC docs/specs/child-sessions.md
function launchChild(parent, req, real, name, squad, by, auto) {
  let file = null;
  const text = L.childPromptText(curLang(), req.prompt, by);
  if (text && claudeWrapper()) file = L.writeChildPromptFile({ dir: PROMPT_DIR(), text, rand: () => crypto.randomBytes(8).toString('hex'), fsx: fs, uid: process.getuid() });
  if (!file && text && claudeWrapper()) childLog('warn', 'prompt-file', name);
  const w = addWorkspace(real, req.title, null, false, { parentId: parent.id, project: req.project, origin: 'child', squad: claudeWrapper() ? squad : null, by }); // 래퍼를 못 쓰는 경우(입력줄에만 채움)에는 팀을 적용할 수 없다
  w.expectClaude = true; w.autoStart = true; w.childPromptFile = file; w.childBrief = req.prompt; // childBrief: 시작 순간 래퍼를 못 쓰게 되면 같은 내용을 입력줄에 채우려고 시작 전까지만 들고 있는다
  if (wsCollapsed().includes(parent.id)) setWsCollapsed(L.expandParent(wsCollapsed(), parent.id)); // 하위 세션은 숨긴 채 시작하지 않는다
  setBudget(L.recordLaunch(budget.list, Date.now()));
  childLog('opened', auto ? 'noask' : file || !text ? 'auto' : 'paste', name); // noask: 확인 창 없이 열었다
  if (auto) setChildNote(parent, { kind: 'auto', title: w.title, dir: auto.dir, team: auto.team || null, missing: auto.missing || null, why: auto.why || null, first: auto.first === true });
  else setChildNote(parent, { kind: file || !text ? 'opened' : 'paste', title: w.title });
  wsChanged(true);
  L.cleanStalePromptFiles({ dir: PROMPT_DIR(), nowMs: Date.now(), fsx: fs, uid: process.getuid() });
  const plan = L.childBriefPlan({ hasFile: !!file, text });
  if (plan.pasteNow) { const b = w.childBrief; w.childBrief = null; prefillChild(w, b); } else if (!plan.keepBrief) w.childBrief = null; // 파일이 있으면 시작 순간까지 내용을 들고 있는다(래퍼를 못 쓰게 되면 spawnPty 가 입력줄에 채운다)
  return w;
}
const PREFILL_TIMEOUT_MS = 90000;
// 입력줄에 채운다(Enter 없음). 기다리는 판단은 fillStep(순수). 사용자가 그 사이 입력하면 그만둔다. 내용은 동의 창에서 이미 전부 보여 준 것이다
async function prefillChild(w, prompt) {
  const text = L.childPromptText(curLang(), prompt, w.by);
  if (!text) return;
  const t0 = Date.now(); const typed0 = w.typedN || 0;
  const note = (kind) => setChildNote(wsOf(w.parentId) || wsOrder().find((x) => L.maruEligible(x)), { kind, title: w.title });
  for (;;) {
    const exists = wss.get(w.id) === w;
    const d = L.fillStep({ elapsedMs: Date.now() - t0, timeoutMs: PREFILL_TIMEOUT_MS, exists, active: true, hasTerm: !!w.term, state: exists ? wsState(w) : 'exited', claudeOnly: true,
      claudeUp: claudeUpNow(w), bracketed: w.bracketed === true, quietMs: Date.now() - (w.lastOutputAt || 0), procName: termProc(w), typed: (w.typedN || 0) > typed0 });
    if (exists && w.term && w.readOn === true && d.do !== 'abort' && d.do !== 'cancel') { // 읽기 화면이 켜져 있다: 터미널에 쓰지 않고 그 세션의 입력창 위 띠로 남긴다(여러 줄 그대로)
      if (deliverPrompt(w, text, { lines: true }).ok) setChildNote(wsOf(w.parentId) || wsOrder().find((x) => L.maruEligible(x)), { kind: 'held', title: w.title }); else note('prefill');
      return;
    }
    if (d.do === 'abort' || d.do === 'cancel' || d.do === 'busy') return;
    if (d.do === 'stash') { note('prefill'); return; }
    if (d.do === 'fill') {
      if (!w.term || shellFront(w) || !w.bracketed) { note('prefill'); return; }
      markIn(w, 'sub'); w.term.write('\x1b[200~' + text + '\x1b[201~'); w.typedN = (w.typedN || 0) + 1; w.draft = true; // 붙여넣기로 감싸 Enter 없이 입력줄에만(ESC 는 이미 걸러졌다)
      return;
    }
    await delay(READY_POLL_MS);
  }
}
// ---- 사용자가 직접 여는 하위 세션(마루 작업 공간 아래) ----
// 폴더는 렌더러가 주지 않는다: main 이 연 폴더 선택창의 결과를 "초안"(한 번만 쓰는 토큰, 10분)에 담고, 렌더러는 표시용 문자열과 토큰만 받는다. 열기는 마루가 요청한 하위 세션과 같은 launchChild 로 만든다.
const subDrafts = new Map(); // token -> { parentId, real, display, expiresAt }
let subBusy = false; // 열기를 처리하는 중(폴더 선택창은 picking 을 쓴다)
const FAKE_SUB = !app.isPackaged && TEST_UI === 'subnew'; // 시험 전용: 폴더를 이미 고른 것으로 하고 지어낸 팀 둘을 보여 준다(디스크·선택창·세션 시작 없음)
function subParent(id) { const w = typeof id === 'string' ? wsOf(id) : null; return w && !w.fx && L.maruEligible(w) ? w : null; } // 마루가 요청한 하위 세션의 부모와 같은 자격
const subDisplay = (real) => L.shortenPath(real, os.homedir(), 60);
const rootKey = () => (ROOT ? approvalReal(ROOT) || '/' : null); // 마루 저장소 루트의 목록용 실제 경로. 구하지 못하면 '/' 로 봐 모든 폴더에 확인 창을 띄운다(안전한 쪽)
const isMaruRoot = (real) =>!!ROOT && L.isMaruRootDir(real, realDir(ROOT)); // 사용자가 연 하위 세션은 마루 자신의 폴더에서 열 수 없다(마루의 지침·훅이 자식으로 실행되지 않게). 마루가 요청한 경로에는 적용하지 않는다
ipcMain.handle('sub:prepare', async (e, parentId) => {
  if (!fromMain(e)) return { ok: false, reason: 'invalid' };
  const w = subParent(parentId); if (!w) return { ok: false, reason: 'parent' };
  const wrapperOk = FAKE_SUB || !!claudeWrapper();
  const teams = FAKE_SUB ? L.squadChoices(fakeSquads()) : wrapperOk ? L.squadChoices(await readSquadsNow()) : []; // 래퍼를 못 쓰면 팀을 적용할 수 없다
  return { ok: true, title: w.title, squads: teams, noWrapper: !wrapperOk };
});
ipcMain.handle('sub:pick-folder', async (e, parentId) => {
  if (!fromMain(e)) return { ok: false, reason: 'invalid' };
  const w = subParent(parentId); if (!w) return { ok: false, reason: 'parent' };
  if (FAKE_SUB) { const real = path.join(os.homedir(), 'work', 'api-server'); const token = crypto.randomBytes(16).toString('hex'); L.subDraftAdd(subDrafts, { token, parentId: w.id, real, display: subDisplay(real), nowMs: Date.now() }); return { ok: true, token, display: subDisplay(real) }; }
  if (S.picking || S.closing || S.quitAsking || S.restarting || subBusy) return { ok: false, reason: 'busy' };
  S.picking = true;
  try {
    showWindow();
    const opts = { title: tr('dlg.pick.title'), buttonLabel: tr('dlg.pick.ok'), defaultPath: os.homedir(), properties: ['openDirectory'] }; // 처음 위치는 사용자의 홈 폴더(부모의 폴더는 마루 자신의 폴더라서 그대로 열기만 눌러도 거기로 들어가 버린다)
    const r = S.win && !S.win.isDestroyed() ? await dialog.showOpenDialog(S.win, opts) : await dialog.showOpenDialog(opts);
    if (r.canceled || !Array.isArray(r.filePaths) || r.filePaths.length !== 1) return { ok: false, reason: 'cancel' };
    const real = realDir(r.filePaths[0]); // 마루가 요청한 폴더와 같은 검증: 실제 경로, 내 폴더, 정규화된 절대 경로
    if (!real || !L.validAbsDir(real)) return { ok: false, reason: 'dir' };
    if (isMaruRoot(real)) return { ok: false, reason: 'maru' };
    if (subParent(w.id) !== w) return { ok: false, reason: 'parent' }; // 선택창이 열린 사이 부모가 닫혔다
    const token = crypto.randomBytes(16).toString('hex'); // 32 hex
    if (!L.subDraftAdd(subDrafts, { token, parentId: w.id, real, display: subDisplay(real), nowMs: Date.now() })) return { ok: false, reason: 'dir' };
    return { ok: true, token, display: subDisplay(real) };
  } finally { S.picking = false; }
});
// payload: { parent, token, title, brief, squad, notify } 만(경로 없음). 모두 main 이 다시 검증한다
// @MX:ANCHOR [child-sub-open] 「+ 하위」 열기와 「마루에게 알리기」를 받는다
// @MX:SPEC docs/specs/child-sessions.md
ipcMain.handle('sub:open', async (e, payload) => {
  if (!fromMain(e)) return { ok: false, reason: 'invalid' };
  const p = L.parseSubOpen(payload);
  if (!p.ok) return { ok: false, reason: p.reason };
  if (FAKE_SUB) return { ok: true };
  if (subBusy || S.picking || S.closing || S.quitAsking || S.restarting || S.quitting) return { ok: false, reason: 'busy' };
  subBusy = true;
  try {
    const par = subParent(p.parent); if (!par) return { ok: false, reason: 'parent' };
    const dr = L.subDraftCheck(subDrafts, p.token, p.parent, Date.now()); if (!dr.ok) return { ok: false, reason: dr.reason };
    if (!claudeFound()) return { ok: false, reason: 'start' };
    let squad = null;
    if (p.squad !== null) { // 렌더러의 말을 믿지 않고 지금 main 이 직접 읽은 목록과 다시 대조한다(래퍼를 못 쓰면 팀을 적용할 수 없다)
      const fresh = claudeWrapper() ? L.consentChoice(L.squadChoices(await readSquadsNow()), p.squad) : { ok: false };
      if (!fresh.ok) return { ok: false, reason: 'squad' };
      squad = fresh.squad;
      if (subParent(p.parent) !== par || !L.subDraftCheck(subDrafts, p.token, p.parent, Date.now()).ok) return { ok: false, reason: 'busy' }; // 기다리는 사이 바뀌었다
    }
    const real = realDir(dr.draft.real); if (isMaruRoot(real)) return { ok: false, reason: 'maru' }; const now = Date.now(); const mono = monoMs();
    const why = L.subLimitCheck({ childCount: totalChildren(), wsCount: wss.size, accepted: childAccepted, monoMs: mono, launches: budget.list, nowMs: now })
      || L.childLaunchCheck({ quitting: S.quitting, windowOk: windowReady(), parentAlive: L.parentUsable({ exists: !!wsOf(p.parent), eligible: true }), children: totalChildren(), wsCount: wss.size, realNow: real, approvedReal: dr.draft.real });
    if (why) { childLog('refused', why, 'ui'); return { ok: false, reason: why === 'cwd' ? 'dir' : why === 'from' ? 'parent' : why }; }
    childAccepted = [...childAccepted.filter((t) => mono - t < L.CHILD_RATE_MS), mono].slice(-10);
    const title = p.title || [...L.cleanQuestText(path.basename(real))].slice(0, L.SUB_TITLE_MAX).join('').trim(); // 비우면 폴더 이름
    L.subDraftUse(subDrafts, p.token); // 만들기 전에 토큰을 쓴다: 이후 어떤 일이 실패해도 같은 토큰으로 다시 열어 하위 세션이 둘이 되는 일이 없다
    const w = launchChild(par, { title, prompt: p.brief, project: null }, real, 'ui', squad, 'user');
    try { const key = approvalReal(real); const stamp = key ? L.dirStamp(key) : null; if (key && stamp) approveDir(key, stamp); } catch { /* 목록에 못 더해도 하위 세션은 이미 열렸다 */ } // 사용자가 직접 연 폴더(main 이 구한 NFC 실제 경로와 그 폴더의 지금 값)
    let notified = false;
    try {
      if (p.notify) { // 마루 입력줄에 고정 문장 한 줄(Enter 없음). 준비 조건은 squads:request-create 와 같다. 못 하면 조용히 건너뛰고 목록에 짧게 알린다
        const line = L.subNoticeLine(tr, w.title, subDisplay(real));
        if (line && par.term && par.readOn === true) notified = deliverPrompt(par, line).ok; // 읽기 화면이 켜져 있으면 마루가 일하는 중이어도 띠로 남긴다
        else if (line && par.term && par.bracketed && !agentBusy(par) && !S.squadAsking) notified = writePrompt(par, line).ok;
        if (!notified) setChildNote(par, { kind: 'subskip', title: w.title });
      }
    } catch { notified = false; try { setChildNote(par, { kind: 'subskip', title: w.title }); } catch { /* 알림 건너뜀 표시도 못 하면 그대로 둔다 */ } } // 하위 세션은 이미 열렸다
    return { ok: true, id: w.id, notified };
  } catch { return { ok: false, reason: 'fail' }; } finally { subBusy = false; }
});
let reqScanning = false; let reqWatcher = null; let reqScanTimer = null;
const childChannelOn = () => PERSIST && !!ROOT && !TEST_UI;
async function scanChildRequests() {
  if (reqScanning || !childChannelOn() || S.quitting || !windowReady()) return; // 창이 안 보이면 받지 않는다(요청은 디스크에서 기다리다 60초 뒤 만료)
  reqScanning = true;
  try {
    const r = L.takeChildRequests({ dir: REQUEST_DIR(), fsx: fs, uid: process.getuid(), rand: () => crypto.randomBytes(6).toString('hex'), handled: reqHandled, nowMs: Date.now() });
    if (!r.dirOk) return; // 폴더가 안전하지 않으면 채널 전체를 무시한다
    for (const it of r.items) { try { await handleChildRequest(it); } catch { /* 한 건의 오류가 다음 건을 막지 않는다 */ } }
  } catch { /* 다음 훑기에 */ } finally { reqScanning = false; }
}
function scheduleScan() { if (reqScanTimer) return; reqScanTimer = setTimeout(() => { reqScanTimer = null; scanChildRequests(); }, 200); reqScanTimer.unref(); }
function watchRequests() {
  if (reqWatcher) return;
  try { reqWatcher = fs.watch(REQUEST_DIR(), { persistent: false }, () => scheduleScan()); reqWatcher.on('error', () => { try { reqWatcher.close(); } catch { /* 무시 */ } reqWatcher = null; }); } catch { reqWatcher = null; }
}
// 보고 폴더 읽기(읽기 전용·비동기): 마루 작업 공간마다 <상태 폴더>/reports/<고정 작업 공간 id>
let reportsBusy = false;
async function refreshReports() {
  if (!ROOT || reportsBusy) return;
  reportsBusy = true;
  try {
    const uid = process.getuid(); const live = new Set();
    for (const w of wsOrder()) {
      if (!L.maruEligible(w)) continue; // 마루 작업 공간(pty 가 없어도): 보고는 고정 id 로 모인다
      live.add(w.id);
      const kids = wsOrder().filter((k) => k.parentId === w.id).map((k) => ({ id: k.id, title: k.title, project: k.project }));
      const list = await L.readReportsDir({ dir: path.join(STATE_DIR(), 'reports', w.id), fsp: fs.promises, uid, nowMs: Date.now() });
      if (wss.get(w.id) !== w) continue;
      const sum = L.summarizeReports(list, kids);
      const prev = reportSum.has(w.id) ? reportSum.get(w.id) : { count: 0, items: [], lastAt: {} };
      reportSum.set(w.id, sum);
      const now = Date.now();
      if (L.reportFlash({ prev: prev.count, next: sum.count, active: S.activeId === w.id, lastFlashAt: w.lastFlashAt, nowMs: now })) { w.flashUntil = now + REPORT_FLASH_MS; w.lastFlashAt = now; }
      if (prev.count !== sum.count || JSON.stringify(prev.lastAt) !== JSON.stringify(sum.lastAt) || prev.items.length !== sum.items.length) wsChanged(false);
    }
    for (const id of [...reportSum.keys()]) if (!live.has(id)) { reportSum.delete(id); wsChanged(false); }
  } catch { /* 다음 번에 */ } finally { reportsBusy = false; }
}
function startChildChannel() {
  if (!childChannelOn()) return;
  const uid = process.getuid();
  try { fs.mkdirSync(REQUEST_DIR(), { recursive: true, mode: 0o700 }); } catch { /* 없으면 아래 검사에서 무시된다 */ }
  L.purgeChildRequests({ dir: REQUEST_DIR(), fsx: fs, uid }); // 앱이 꺼져 있던 동안의 요청·가져간 임시 파일은 처리하지 않고 지운다
  L.cleanStalePromptFiles({ dir: PROMPT_DIR(), nowMs: Date.now(), fsx: fs, uid });
  watchRequests();
  setInterval(() => { // 와처가 놓쳐도 2초 안에 본다(창이 있는 동안만)
    if (!S.win || S.win.isDestroyed()) return;
    if (!reqWatcher) watchRequests();
    scanChildRequests(); refreshReports();
  }, 2000).unref();
}
// ---- 대화 기록 읽기(읽기 화면): <세션 값>.talk.jsonl -> { key, items, more }. mtime·size 가 같으면 캐시. 읽기는 비동기(최대 16MB) ----
let fakeTalk = null;
function fakeTalkRes() {
  if (!fakeTalk && TEST_UI === 'readempty') fakeTalk = { key: 'fake', items: [], more: false }; // 시험 전용: 대화가 빈 읽기 화면
  if (!fakeTalk && (TEST_UI === 'readsurf' || TEST_UI === 'readsurftop')) { // 시험 전용: 화면 블록이 든 답변 둘(지난 답변 하나, 마지막 답변 하나). 데이터는 모두 가상이다
    const t0 = Math.floor(Date.now() / 1000) - 3600; const row = (i, role, text) => JSON.stringify({ v: 1, at: t0 + i * 60, role, text });
    const fence = (lines) => '```maru-surface\n' + lines.join('\n') + '\n```\n';
    const prior = '가상 점검을 끝냈습니다. 요약을 화면으로 남깁니다.\n\n' + fence([
      'title: 지난 점검 요약', 'stat: 항목 수 | 12 | 점검함', 'stat: 오류 | 0', 'bar: 진행 | 3 / 4', 'kv: 구역 | 가', 'note: 나머지는 다음에 봅니다.',
      'choice: 지난 선택지입니다.', '- 지난 선택지 하나', '- 지난 선택지 둘', 'next: 지난 다음 질문']);
    const last = '이번 점검 결과입니다. 숫자와 결정할 일을 화면으로 정리했습니다.\n\n' + fence([
      'title: 가상 점검 결과', 'sub: 가상 구역 나를 오늘 한 번 훑은 결과입니다.',
      'stat: 시험 | 448 | 실패 0', 'stat: 스크립트 | 6 | 모두 통과', 'stat: 소요 | 12분', 'stat: 경고 | 2 | 확인 필요 | warn', 'stat: 열린 일 | 5',
      'section: 원인 후보 | 가능성이 높은 순서', 'card: 설정 누락 | 새 항목이 설정 파일에 없을 수 있습니다. | 설정', 'card: 오래된 캐시 | 이전 결과가 남아 같은 값이 보일 수 있습니다. | 캐시', 'card: 순서 문제 | 두 단계가 거꾸로 실행되었을 수 있습니다.', 'card: 이름 충돌 | 같은 이름의 두 항목이 서로 덮어쓸 수 있습니다. | 이름',
      'section: 진행 | 단계별 현황', 'bar: 구현 단계 | 6 / 6', 'bar: 실제 사용 확인 | 1 / 7', 'bar: 문서 | 40%',
      'kv: 구역 | 나', 'kv: 번호 | 0a1b2c3', 'kv: 상태 | 점검 중',
      'note: 시험 환경이 가상입니다.', 'warn: 새 상자는 아직 적용 전입니다.',
      'table: 남은 확인', '| 항목 | 상태 |', '|---|---|', '| 첫째 확인 | 확인 전 |', '| 둘째 확인 | 확인 전 |',
      'choice: 다음에 무엇을 할까요?', '- 다음 단계로 넘어가 줘', '- 남은 확인만 먼저 해 줘', '- 지금은 멈춰 줘',
      'next: 남은 위험을 자세히 알려 줘', 'next: 다음 범위를 다시 보여 줘']);
    const lines = [row(0, 'user', '이번 구역을 점검해 줘.'), row(1, 'assistant', prior), row(2, 'user', '결과를 한 화면으로 보여 줘.'), row(3, 'assistant', last)];
    const r = L.talkParse(lines.join('\n'));
    fakeTalk = { key: 'fake', items: r.items, more: r.more };
  }
  if (!fakeTalk && (TEST_UI === 'readmermaid' || TEST_UI === 'readmermaidbig')) { // 시험 전용: mermaid 코드 블록 셋(시퀀스 그림, 순서도, 문법이 틀린 블록)이 든 답변. 데이터는 모두 가상이다
    const t0 = Math.floor(Date.now() / 1000) - 3600; const row = (i, role, text) => JSON.stringify({ v: 1, at: t0 + i * 60, role, text });
    const fence = (lines) => '```mermaid\n' + lines.join('\n') + '\n```\n';
    const seq = fence([
      'sequenceDiagram', '  participant U as 사용자', '  participant A as 앱', '  participant H as 훅', '  participant S as 저장소', '  participant R as 검토자',
      '  U->>A: 질문 입력', '  A->>H: 기록 요청', '  rect rgb(255, 243, 191)', '  loop 항목마다', '    H->>S: 한 줄 덧붙이기', '    S-->>H: 완료', '  end', '  end',
      '  Note over H,S: 기록은 훅만 쓴다', '  H-->>A: 기록 끝', '  A->>R: 검토 요청', '  R-->>U: 결과 알림']);
    const flow = fence([
      'flowchart TD', '  A[시작] --> B{입력이 비었나}', '  B -- 예 --> C[안내를 보인다]', '  B -- 아니오 --> D[글을 정리한다]',
      '  D --> E{16000자 이하인가}', '  E -- 예 --> F[보낸다]', '  E -- 아니오 --> G[거부한다]', '  C --> H[끝]', '  F --> H', '  G --> H', '  style F fill:#d3f9d8,stroke:#2f9e44', '  style G fill:#5c1a1a']);
    const bad = fence(['flowchart TD', '  A[시작] --> --> B{', '  B ---> ((']);
    const a1 = '가상 흐름을 그림으로 정리했습니다. 먼저 시퀀스 그림입니다.\n\n' + seq + '\n다음은 순서도입니다.\n\n' + flow + '\n마지막은 문법이 틀린 블록입니다. 코드로 보여야 합니다.\n\n' + bad;
    const lines = [row(0, 'user', '흐름을 그림으로 보여 줘.'), row(1, 'assistant', a1)];
    const r = L.talkParse(lines.join('\n'));
    fakeTalk = { key: 'fake', items: r.items, more: r.more };
  }
  if (!fakeTalk && (TEST_UI === 'readsurfste' || TEST_UI === 'readsurfsteopen')) { // 시험 전용: 새 답변 형식(§27)의 "작업 결과 보고". readsurfsteopen 은 첫 closed 구역을 펼친 채로 그린다. 데이터는 모두 가상이다(지명·회사·제품 이름 없음)
    const t0 = Math.floor(Date.now() / 1000) - 3600; const row = (i, role, text) => JSON.stringify({ v: 1, at: t0 + i * 60, role, text });
    const fence = (lines) => '```maru-surface\n' + lines.join('\n') + '\n```\n';
    const a = '정리는 끝났지만 실제 장비에서는 아직 돌려 보지 못했습니다.\n\n' + fence([
      'title: 정리는 끝났고 확인 못 한 것이 둘 있다', 'sub: 가상 구역 나의 설정 파일 정리 결과입니다.',
      'stat: 바꾼 파일 | 14개 | 모두 저장됨', 'stat: 시험 | 448개 | 실패 0 | up', 'stat: 걸린 시간 | 12분 | 지난번보다 짧음',
      'check: no | 실제 장비에서 실행 | 가상 환경만 있음', 'check: no | 오래된 설정 파일 읽기 | 파일 형식이 달라 열지 못함', 'check: skip | 문서 갱신 | 요청 범위 밖',
      'warn: 오래된 설정 파일은 새 판에서 읽히지 않는다 | 이전 판에서 만든 파일을 그대로 쓸 때', 'warn: 이름이 같은 두 항목 중 하나가 사라질 수 있다 | 두 구역을 한꺼번에 합칠 때',
      'section: 바꾼 항목 | 판정에 영향 없음 | closed',
      'card: 설정 읽기 | 새 판은 예전 파일을 읽을 때 빈 칸을 기본값으로 채웁니다. | 안전', 'card: 이름 규칙 | 이름이 겹치면 뒤에 오는 항목이 앞의 항목을 덮어씁니다. | 주의', 'card: 캐시 비우기 | 시작할 때 한 번만 비우므로 실행 중에는 옛 값이 남습니다. | 캐시',
      'section: 시험 기록 | 통과한 시험의 범위 | closed',
      'card: 단위 시험 | 448개를 돌렸고 실패는 없었습니다. | 통과', 'card: 연결 시험 | 가상 서버로만 돌려서 실제 연결은 보지 못했습니다. | 미확인',
      'choice: 다음에 무엇을 할까요?', '- 장비에서 실행해 줘', '- 문서도 고쳐 줘', '- 여기서 마무리해 줘']);
    const r = L.talkParse([row(0, 'user', '방금 정리한 설정의 작업 결과를 보고해 줘.'), row(1, 'assistant', a)].join('\n'));
    fakeTalk = { key: 'fake', items: r.items, more: r.more };
  }
  if (!fakeTalk && (TEST_UI === 'readsurfwx' || TEST_UI === 'readsurfpx')) { // 시험 전용: 질문에 맞게 고른 항목(수치 카드·strip·range·bars·line·table)이 든 답변. 데이터는 모두 가상이다(지명·회사·사람 이름 없음)
    const t0 = Math.floor(Date.now() / 1000) - 3600; const row = (i, role, text) => JSON.stringify({ v: 1, at: t0 + i * 60, role, text });
    const fence = (lines) => '```maru-surface\n' + lines.join('\n') + '\n```\n';
    const wx = TEST_UI === 'readsurfwx';
    const q = wx ? '가상 도시 하나시의 이번 주 날씨를 알려 줘.' : '가상 지역 둘레의 집값 추이를 알려 줘.';
    const a = wx ? '하나시는 주 초반에 맑고 주 중반에 비가 옵니다. 일주일 흐름을 화면으로 정리했습니다.\n\n' + fence([
      'title: 하나시 이번 주 날씨', 'sub: 가상 데이터입니다. 월요일부터 일요일까지입니다.',
      'stat: 오늘 | 21도 | 맑음', 'stat: 최고 | 27도 | 금요일 | up', 'stat: 최저 | 9도 | 수요일 | down', 'stat: 비 올 확률 | 70% | 목요일 | flat',
      'section: 요일별 | 하루씩 나열',
      'strip: 월 | 21도 | 맑음 | sun', 'strip: 화 | 22도 | 구름 | cloud', 'strip: 수 | 17도 | 비 | rain', 'strip: 목 | 15도 | 강한 비 | storm', 'strip: 금 | 27도 | 바람 | wind', 'strip: 토 | 24도 | 안개 | fog', 'strip: 일 | 12도 | 밤에 눈 | snow', 'strip: 다음 월 | 20도 | 맑음 | moon',
      'section: 일 최저~최고 기온 | 단위는 도입니다',
      'range: 월 | 12 | 21 | sun', 'range: 화 | 13 | 22 | cloud', 'range: 수 | 9 | 17 | rain', 'range: 목 | 10 | 15 | storm', 'range: 금 | 14 | 27 | wind',
      'bars: 요일별 강수량 | mm', '- 월 | 0', '- 화 | 1.5', '- 수 | 12', '- 목 | 34.5', '- 금 | 3', '- 토 | 0', '- 일 | 6',
      'next: 우산이 필요한 날만 알려 줘']) : '둘레 지역 집값은 최근 7개월 동안 꾸준히 올랐습니다. 추이를 화면으로 정리했습니다.\n\n' + fence([
      'title: 둘레 지역 집값 추이', 'sub: 가상 데이터입니다. 평균 매매가 지수입니다.',
      'stat: 평균 지수 | 112.4 | 지난달보다 1.8 | up', 'stat: 거래량 | 340건 | 지난달보다 22건 | down', 'stat: 전세 지수 | 98.0 | 변화 없음 | flat', 'stat: 매물 | 1,250건 | 지난달 대비',
      'line: 월별 평균 매매가 지수 | 지수', '- 4월 | 104.2', '- 5월 | 105.9', '- 6월 | 107.1', '- 7월 | 108.8', '- 8월 | 109.5', '- 9월 | 110.6', '- 10월 | 112.4',
      'bars: 구역별 거래액 | 원', '- 가구역 | 987654321000', '- 나구역 | 123456789000', '- 다구역 | 45678901234', '- 라구역 | 9876543210', '- 마구역 | 1234567', '- 바구역 | 98765',
      'bars: 열여덟 구간 거래 건수 | 건', ...Array.from({ length: 18 }, (_, k) => '- 구간' + (k + 1) + ' | ' + (100 + k * 37)),
      'table: 구역별 현황', '| 구역 | 지수 | 변화 | 거래량 |', '|---|---:|---:|---:|', '| 가구역 | 115.0 | 2.1 | 120 |', '| 나구역 | 110.3 | 1.5 | 140 |', '| 다구역 | 111.9 | 1.7 | 80 |',
      'warn: 지수는 가상 값이며 실제 시세가 아닙니다.', 'next: 구역별 변화를 자세히 알려 줘']);
    const r = L.talkParse([row(0, 'user', q), row(1, 'assistant', a)].join('\n'));
    fakeTalk = { key: 'fake', items: r.items, more: r.more };
  }
  if (!fakeTalk && TEST_UI === 'readlivedone') { // 시험 전용: 턴이 끝난 대화(마지막 항목이 답변). 질문 82초 뒤에 답변. 데이터는 모두 가상이다
    const t0 = Math.floor(Date.now() / 1000) - 300; const row = (at, role, text) => JSON.stringify({ v: 1, at, role, text });
    const r = L.talkParse([row(t0, 'user', '가상 구역의 점검 목록을 만들어 줘.'), row(t0 + 20, 'assistant', '## 점검 목록\n\n- 첫째 구역\n'), row(t0 + 100, 'user', '둘째 구역의 항목을 확인해 줘.'), JSON.stringify({ v: 1, at: t0 + 130, role: 'mark', kind: 'ask', qa: [{ q: '둘째 구역에서 어느 항목부터 볼까요?', a: '출입문 (권장)' }, { q: '결과를 어디에 적을까요?', a: '점검 목록 문서에 바로 적는다' }] }), row(t0 + 182, 'assistant', '## 결과\n\n- 둘째 구역: 이상 없음\n')].join('\n'));
    fakeTalk = { key: 'fake', items: r.items, more: r.more, marks: r.marks };
  }
  if (!fakeTalk && (TEST_UI === 'readlive' || TEST_UI === 'readbusy' || TEST_UI === 'readstop')) { // readbusy·readstop 도 같은 가짜 대화(작업 중) // 시험 전용: 마지막 항목이 답 없는 질문인 대화(턴 도중). 데이터는 모두 가상이다
    const t0 = Math.floor(Date.now() / 1000) - 600; const row = (i, role, text) => JSON.stringify({ v: 1, at: t0 + i * 60, role, text });
    const r = L.talkParse([row(0, 'user', '가상 구역의 점검 목록을 만들어 줘.'), row(1, 'assistant', '## 점검 목록\n\n- 첫째 구역\n- 둘째 구역\n'), row(2, 'user', '둘째 구역의 항목을 하나씩 확인하고 결과를 알려 줘.')].join('\n'));
    fakeTalk = { key: 'fake', items: r.items, more: r.more };
  }
  if (!fakeTalk) {
    const t0 =Math.floor(Date.now() / 1000) - 3600; const row = (i, role, text) => JSON.stringify({ v: 1, at: t0 + i * 60, role, text });
    const lines = [
      row(0, 'user', '이번 주 독서 모임 준비 상황을 정리해 줘.'),
      row(1, 'assistant', '## 준비 현황\n\n**진행 중**인 일은 세 가지입니다. 먼저 `모임표.txt` 를 확인했습니다.\n\n- 장소 예약: 완료\n- 간식 주문: 대기\n- 발제문 공유: 초안 작성 중\n\n| 항목 | 담당 | 남은 일수 |\n|---|---|---:|\n| 장소 | 총무 | 0 |\n| 간식 | 살림 | 2 |\n| 발제문 | 발제자 | 12 |\n'),
      row(2, 'user', '발제문 마감을 줄이려면 어떻게 해야 해?'),
      row(3, 'assistant', '### 제안\n\n마감을 앞당기려면 **초안 공유 날짜**부터 정하세요.\n\n1. 초안을 이틀 안에 올린다\n2. 댓글은 하루 동안만 받는다\n3. 최종본을 고정한다\n\n공유 글 양식은 아래와 같습니다.\n\n```text\n제목: 이번 주 발제문\n마감: 목요일 저녁\n```\n'),
      row(4, 'user', '간식 예산도 표로 보여 줘.'),
      row(5, 'assistant', '<!-- maru-react: 👍 -->\n## 간식 예산\n\n합계는 **38,000원**이고 `예산.csv` 기준입니다.\n\n| 품목 | 수량 | 금액 |\n|---|---:|---:|\n| 차 | 6 | 12,000 |\n| 쿠키 | 4 | 14,000 |\n| 과일 | 2 | 12,000 |\n\n- 남는 돈: 2,000원\n- 다음 모임에 이월\n\n```text\n합계 = 12000 + 14000 + 12000\n```\n'),
    ];
    const r = L.talkParse(lines.join('\n'));
    fakeTalk = { key: 'fake', items: r.items, more: r.more };
  }
  if (fakeTalk && !fakeTalk.openDone) { fakeTalk.openDone = true; for (const { piece } of L.readPathPieces(fakeTalk.items, L.READ_OPEN_MAX)) piece.o = '0'.repeat(24); } // 시험 전용: 경로 단추의 모양만 본다(눌러도 열지 않는다)
  return fakeTalk;
}
const talkInflight = new Map(); // 작업 공간 id -> { sid, job }: 진행 중인 읽기. 같은 세션 값의 겹친 호출만 한 번 읽는 것을 나눠 쓴다(job 은 호출자와 무관한 { key, res } 를 돌려준다)
async function readTalk(w, key) {
  const empty = { key: '', items: [], more: false };
  if (FAKE_TALK) { const f = fakeTalkRes(); return key === f.key ? { key: f.key, same: true } : f; }
  const sid = talkSid(w); const file = talkFileOf(sid); if (!file || SMOKE || TEST_UI || TEST_FX || FAKE_PROJ) return empty;
  const answer = (k, res) => (L.talkSame(key, k) ? { key: k, same: true } : { key: k, items: res.items, more: res.more, marks: Array.isArray(res.marks) ? res.marks : [] }); // 호출자마다 자기 key 로 판정
  try {
    const ls = await fs.promises.lstat(file); // 없으면 던진다
    if (!ls.isFile() || ls.size > L.TALK_FILE_MAX) return empty;
    const c = talkCache.get(w.id);
    if (c && c.sid === sid && c.mtime === ls.mtimeMs && c.size === ls.size) return answer(c.key, c.res);
    const inf = talkInflight.get(w.id);
    if (inf && inf.sid === sid) { const r = await inf.job; return r ? answer(r.key, r.res) : empty; }
    const job = (async () => {
      let fh = null;
      try {
        // O_NONBLOCK: lstat 과 open 사이에 파일이 FIFO 로 바뀌어도 open 이 막히지 않는다
        fh = await fs.promises.open(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0)); // 링크를 따라가지 않는다
        const st = await fh.stat(); // 읽는 파일 자체의 크기·시각(위 lstat 이후 바뀌었을 수 있다)
        if (!st.isFile() || st.size > L.TALK_FILE_MAX) return null;
        const text = await fh.readFile({ encoding: 'utf8' });
        const res = L.talkParse(text); const k = L.talkKey(sid, st.mtimeMs, st.size);
        try { await openAnnotate(w, res.items); } catch { /* 경로 단추 없이 그린다 */ }
        if (wss.get(w.id) === w && talkSid(w) === sid) talkCache.set(w.id, { sid, mtime: st.mtimeMs, size: st.size, key: k, res });
        return { key: k, res };
      } finally { if (fh) { try { await fh.close(); } catch { /* 무시 */ } } }
    })();
    const rec = { sid, job }; talkInflight.set(w.id, rec);
    try { const r = await job; return r ? answer(r.key, r.res) : empty; } finally { if (talkInflight.get(w.id) === rec) talkInflight.delete(w.id); }
  } catch { return empty; } // 파일 없음·읽기 실패
}
// @MX:ANCHOR [read-talk-get] 기록 파일을 읽어 렌더러에 넘긴다
// @MX:SPEC docs/specs/reading-view.md
ipcMain.handle('talk:get', async (e, arg) => {
  const empty = { key: '', items: [], more: false };
  const w = arg && typeof arg === 'object' ? wsFrom(e, arg.id) : null;
  if (!w) return empty;
  const key = typeof arg.key === 'string' && arg.key.length <= 160 ? arg.key : '';
  let ctx = null; try { const c0 = ctxOf(w); ctx = L.ctxView(c0, { now: Date.now(), startAt: w.ptyStartAt }); const sl = ctx ? sessLive(w) : null; if (ctx && sl && sl.source === 'clear' && Number.isFinite(sl.at) && sl.at > c0.at) ctx = { ...ctx, pct: 0, level: 'low' }; } catch { ctx = null; } // /clear 뒤 새 값이 오기 전에는 앞 대화의 값을 보이지 않는다 // 컨텍스트 사용량: 대화가 그대로(same)여도 매번 같이 준다
  let git = null; try { git = gitOf(w); } catch { git = null; } // 세션이 있는 폴더의 git 브랜치(없으면 null: 화면이 숨긴다)
  let model = ''; try { model = readModelOf(w); } catch { model = ''; } // 모델 표시(없으면 빈 글: 화면이 숨긴다)
  try { return { ...(await readTalk(w, key)), ctx, git, model }; } catch { return { ...empty, ctx, git, model }; }
});
// ---- 사용자 말풍선의 그림(읽기 화면): 훅 기록이 가리키는 대화 기록(.jsonl)에서 그림 n 을 찾아 PNG data: 글로 돌려준다 ----
// 렌더러는 작업 공간 id·그림 번호·말풍선 시각·크기 종류만 준다(경로는 받지 않는다). 대화 기록은 ~/.claude/projects 아래의 보통 .jsonl 파일일 때만 읽는다
// 풀기 전에 머리의 가로×세로로 거르고(붙여넣기와 같은 상한), nativeImage 로 다시 인코딩한 PNG 만 내보낸다(기록의 바이트를 그대로 내보내지 않는다)
const READ_IMG_FILE_MAX = 512 * 1024 * 1024; const READ_IMG_URL_MAX = L.READ_IMG_URL_MAX; const READ_IMG_BIG = 1600;
const READ_IMG_LINE_MAX = 4 * L.READ_IMG_DATA_MAX; const READ_IMG_ROWS_MAX = 2000; const READ_IMG_CHUNK = 1024 * 1024;
const readImgThumbs = new Map(); const readImgBigs = new Map(); const readImgBusy = new Set();
const readImgIdx = new Map(); // 실제 경로 -> { ino, end(색인한 바이트), rows: [{ pos, len, at, ids }], job }
// 대화 기록에서 그림이 든 줄의 자리만 색인한다. 파일이 늘면 늘어난 부분만 읽는다. 한 줄이 READ_IMG_LINE_MAX 를 넘으면 그 줄은 들지 않고 건너뛴다
async function transcriptIndexScan(fh, idx, size) {
  const buf = Buffer.allocUnsafe(READ_IMG_CHUNK); const mark = Buffer.from('"imagePasteIds"');
  let off = idx.end; let start = idx.end; let held = []; let heldLen = 0; let over = false;
  while (off < size) {
    const { bytesRead } = await fh.read(buf, 0, Math.min(READ_IMG_CHUNK, size - off), off); if (!bytesRead) break;
    let s = 0;
    for (;;) {
      const nl = buf.indexOf(10, s); if (nl < 0 || nl >= bytesRead) break;
      const len = off + nl - start;
      if (!over && len <= READ_IMG_LINE_MAX) {
        const line = held.length ? Buffer.concat([...held, buf.subarray(s, nl)]) : buf.subarray(s, nl);
        if (line.indexOf(mark) >= 0) { const m = L.transcriptImageMeta(line.toString('utf8')); if (m) { idx.rows.push({ pos: start, len, at: m.at, ids: m.ids }); if (idx.rows.length > READ_IMG_ROWS_MAX) idx.rows.shift(); } }
      }
      held = []; heldLen = 0; over = false; s = nl + 1; start = off + s;
    }
    if (s < bytesRead && !over) { heldLen += bytesRead - s; if (heldLen > READ_IMG_LINE_MAX) { over = true; held = []; } else held.push(Buffer.from(buf.subarray(s, bytesRead))); }
    off += bytesRead;
  }
  idx.end = start; // 끝나지 않은 마지막 줄은 다음에 다시 읽는다
}
async function transcriptImage(file, n, at) {
  const real = await fs.promises.realpath(file);
  if (!L.pathInside(real, fs.realpathSync(path.join(claudeDir(), 'projects'))) || !real.endsWith('.jsonl')) return null;
  const fh = await fs.promises.open(real, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const st = await fh.stat(); if (!st.isFile() || st.size > READ_IMG_FILE_MAX) return null;
    let idx = readImgIdx.get(real);
    if (!idx || idx.ino !== st.ino || st.size < idx.end) { idx = { ino: st.ino, end: 0, rows: [], job: Promise.resolve() }; L.cachePut(readImgIdx, real, idx, 8); }
    const mine = idx; // 같은 파일의 색인은 한 번에 하나만 돈다
    mine.job = mine.job.then(() => (st.size > mine.end ? transcriptIndexScan(fh, mine, st.size) : null)).catch(() => {});
    await mine.job;
    const row = L.transcriptIndexPick(mine.rows, n, at); if (!row || row.len > READ_IMG_LINE_MAX) return null;
    const lb = Buffer.allocUnsafe(row.len); const { bytesRead } = await fh.read(lb, 0, row.len, row.pos); if (bytesRead !== row.len) return null;
    const c = L.transcriptImageOf(lb.toString('utf8'), n);
    return c && c.at === row.at ? c : null;
  } finally { try { await fh.close(); } catch { /* 무시 */ } }
}
ipcMain.handle('read:img', async (e, arg) => {
  const no = { ok: false };
  const w = arg && typeof arg === 'object' ? wsFrom(e, arg.id) : null;
  const n = w && Number.isInteger(arg.n) && arg.n >= 1 && arg.n <= 99999 ? arg.n : 0; const at = w && typeof arg.at === 'number' && Number.isFinite(arg.at) && arg.at > 0 ? Math.floor(arg.at) : 0; const big = !!w && arg.big === true;
  if (!w || !n || !at) return no;
  if (FAKE_TALK) return { ok: true, url: FAKE_THUMB, w: 64, h: 48 };
  if (SMOKE || TEST_UI || TEST_FX || FAKE_PROJ) return no;
  let tp = null; try { const rec = readAgentState(w); tp = rec && rec.transcript ? rec.transcript : (w.lastTranscript || null); } catch { tp = null; }
  // 이어 연 세션은 첫 글을 보내기 전에는 훅이 경로를 알리지 않는다. 그때는 세션 id 로 대화 기록 파일을 찾는다
  if (!tp) { try { const sid = wsSessionUuid(w); const f = sid && typeof w.cwd === 'string' ? L.transcriptFileFor(projectsDirs()[0], fs.realpathSync(w.cwd), sid) : null; if (f && fs.lstatSync(f).isFile()) tp = f; } catch { tp = null; } }
  if (!tp) return no;
  const key = tp + '|' + n + '|' + at + '|' + (big ? 'b' : 't');
  const cache = big ? readImgBigs : readImgThumbs; const hit = cache.get(key); if (hit) return hit;
  if (readImgBusy.size >= 4 || readImgBusy.has(key)) return { ok: false, retry: true }; // 한꺼번에 많이 풀지 않는다(화면이 다시 묻는다)
  readImgBusy.add(key);
  try {
    const c = await transcriptImage(tp, n, at); if (!c) return no;
    const buf = Buffer.from(c.data, 'base64');
    const px = L.imgHeaderPixels(buf); if (px === null || !Number.isFinite(px) || px < 1 || px > PASTE_PIXELS_MAX) return no;
    let img = null; try { img = nativeImage.createFromBuffer(buf); } catch { img = null; }
    if (!img || img.isEmpty()) return no;
    const size = img.getSize(); if (!size || !(size.width > 0) || !(size.height > 0)) return no;
    let out = img;
    if (!big) { if (size.height > 144) out = img.resize({ height: 144 }); }
    else if (Math.max(size.width, size.height) > READ_IMG_BIG) out = size.width >= size.height ? img.resize({ width: READ_IMG_BIG }) : img.resize({ height: READ_IMG_BIG });
    let url = out.toDataURL();
    if (big && url.length > READ_IMG_URL_MAX) url = (size.width >= size.height ? img.resize({ width: 800 }) : img.resize({ height: 800 })).toDataURL(); // 너무 크면 한 번 더 줄인다
    if (typeof url !== 'string' || !url.startsWith('data:image/png;base64,') || url.length > READ_IMG_URL_MAX) return no;
    const res = { ok: true, url, w: size.width, h: size.height };
    L.cachePut(cache, key, res, big ? 6 : 60); // 큰 그림과 작은 그림은 캐시를 따로 둔다(큰 그림은 6개까지)
    return res;
  } catch { return no; } finally { readImgBusy.delete(key); }
});
// ---- 활동 기록 읽기(읽기 화면 3부): <세션 값>.act.jsonl -> { key, items, more }. readTalk 과 같은 안전 장치(폴더·보통 파일·크기·O_NONBLOCK·캐시 key) ----
let fakeAct = null;
function fakeActRes() { // 시험 전용(MARU_APP_UI=readlive): 가상 활동 6개(끝남 4, 실패 1, 진행 중 1). 데이터는 모두 가상이다
  if (!fakeAct) {
    const t0 = Math.floor(Date.now() / 1000) - 90; let n = 0;
    const rec = (k, id, tool, extra) => JSON.stringify(Object.assign({ v: 1, at: t0 + (n++) * 5, k, id, tool }, extra));
    const lines = [
      rec('pre', 'a1', 'Read', { sum: 'sample/목록.txt' }), rec('post', 'a1', 'Read', { ms: 40 }),
      rec('pre', 'a2', 'Grep', { sum: '구역 둘째' }), rec('post', 'a2', 'Grep', { ms: 120 }),
      rec('pre', 'a3', 'Bash', { sum: '가상 점검 스크립트 실행' }), rec('post', 'a3', 'Bash', { ms: 8400, err: true }),
      rec('pre', 'a4', 'Edit', { sum: 'sample/결과.txt' }), rec('post', 'a4', 'Edit', { ms: 15 }),
      rec('pre', 'a5', 'WebFetch', { sum: 'docs.example.test' }), rec('post', 'a5', 'WebFetch', { ms: 950 }),
      rec('pre', 'a6', 'Agent', { sum: '남은 항목 확인' }),
    ];
    const r = L.actParse(lines.join('\n'));
    fakeAct = { key: 'fakeact', items: r.items, more: r.more };
  }
  return fakeAct;
}
const actInflight = new Map(); // 작업 공간 id -> { sid, job }
async function readAct(w, key) {
  const empty = { key: '', items: [], more: 0 };
  if (FAKE_TALK && TEST_UI === 'readlivedone') { // 시험 전용: 마지막 질문(t0+100) 뒤의 활동 7개(모두 끝남)
    if (!fakeAct) {
      const t0 = Math.floor(Date.now() / 1000) - 300 + 105; const tools = ['Read', 'Grep', 'Bash', 'Read', 'Edit', 'Bash', 'Read']; const lines = [];
      tools.forEach((tool, i) => { lines.push(JSON.stringify({ v: 1, at: t0 + i * 8, k: 'pre', id: 'd' + i, tool, sum: 'sample/항목' + i })); lines.push(JSON.stringify({ v: 1, at: t0 + i * 8 + 1, k: 'post', id: 'd' + i, tool, ms: 300 + i * 100 })); });
      const r = L.actParse(lines.join('\n')); fakeAct = { key: 'fakeactdone', items: r.items, more: r.more };
    }
    return key === fakeAct.key ? { key: fakeAct.key, same: true } : fakeAct;
  }
  if (FAKE_TALK) { if (TEST_UI !== 'readlive' && TEST_UI !== 'readbusy' && TEST_UI !== 'readstop') return empty; const f = fakeActRes(); return key === f.key ? { key: f.key, same: true } : f; }
  const sid = talkSid(w); const file = actFileOf(sid); if (!file || SMOKE || TEST_UI || TEST_FX || FAKE_PROJ) return empty;
  const answer = (k, res) => (L.talkSame(key, k) ? { key: k, same: true } : { key: k, items: res.items, more: res.more });
  try {
    const ls = await fs.promises.lstat(file); // 없으면 던진다
    if (!ls.isFile() || ls.size > L.ACT_FILE_MAX) return empty;
    const real = await fs.promises.realpath(file); const dirReal = await fs.promises.realpath(STATE_DIR());
    if (path.dirname(real) !== dirReal) return empty; // 실제 경로가 data/state/app 바로 아래가 아니면 읽지 않는다
    const c = actCache.get(w.id);
    if (c && c.sid === sid && c.mtime === ls.mtimeMs && c.size === ls.size) return answer(c.key, c.res);
    const inf = actInflight.get(w.id);
    if (inf && inf.sid === sid) { const r = await inf.job; return r ? answer(r.key, r.res) : empty; }
    const job = (async () => {
      let fh = null;
      try {
        fh = await fs.promises.open(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
        const st = await fh.stat();
        if (!st.isFile() || st.size > L.ACT_FILE_MAX) return null;
        const text = await fh.readFile({ encoding: 'utf8' });
        const res = L.actParse(text); const k = L.talkKey(sid, st.mtimeMs, st.size);
        if (wss.get(w.id) === w && talkSid(w) === sid) actCache.set(w.id, { sid, mtime: st.mtimeMs, size: st.size, key: k, res });
        return { key: k, res };
      } finally { if (fh) { try { await fh.close(); } catch { /* 무시 */ } } }
    })();
    const rec = { sid, job }; actInflight.set(w.id, rec);
    try { const r = await job; return r ? answer(r.key, r.res) : empty; } finally { if (actInflight.get(w.id) === rec) actInflight.delete(w.id); }
  } catch { return empty; }
}
ipcMain.handle('act:get', async (e, arg) => {
  const empty = { key: '', items: [], more: 0 };
  const w = arg && typeof arg === 'object' ? wsFrom(e, arg.id) : null;
  if (!w) return empty;
  const key = typeof arg.key === 'string' && arg.key.length <= 160 ? arg.key : '';
  try { return await readAct(w, key); } catch { return empty; }
});
ipcMain.handle('reports:get', async (e, id) => {
  const w = wsFrom(e, id);
  if (!w) return null;
  if (FAKE_HIER) return w.fakeView && w.fakeView.reports ? { items: [
    { at: Date.now() - 180000, title: 'blog-draft', project: 'blog/draft', text: '초안 3편 정리를 끝냈습니다.\n남은 일: 마지막 편의 사진 캡션.', bg: 0, known: true },
    { at: Date.now() - 400000, title: 'api-server', project: 'dev/api', text: '', bg: 0, known: true },
    { at: Date.now() - 600000, title: null, project: null, text: 'unknown sender <b>not html</b>', bg: 1, known: false }] } : { items: [] };
  if (!L.maruEligible(w)) return { items: [] };
  await refreshReports();
  const s = reportSum.get(w.id);
  return { items: s ? s.items.map((x) => ({ at: x.at, title: x.title, project: x.project, text: x.text, bg: x.bg, known: x.known })) : [] };
});
function setWsCollapsed(ids) { // 접힘 상태는 부모의 고정 id 로 화면 상태 파일(project-ui.json)에 둔다
  if (PERSIST) loadProjUi();
  const next = { ...S.projUi }; delete next.wsCollapsed;
  if (ids.length) next.wsCollapsed = ids.slice(-L.WS_COLLAPSED_MAX);
  const r = commitProjUi(next);
  if (r.ok) wsChanged(false);
  return r;
}
ipcMain.handle('ws:set-collapsed', (e, id, on) => {
  const w = wsFrom(e, id);
  if (!w || typeof on !== 'boolean' || w.parentId || ![...wss.values()].some((k) => k.parentId === w.id)) return { ok: false, reason: 'invalid' };
  const set = new Set(wsCollapsed());
  if (on) set.add(w.id); else set.delete(w.id);
  return setWsCollapsed([...set]);
});
// ---- 알림과 승인함: 승인 대기(스쿼드·스킬 제안) + 알림(dream·reflect 로그 이벤트). 제안 폴더·로그는 모두 믿지 않는다(lib.js 가 엄격히 훑는다) ----
const proposalBase = (kind) => (ROOT ? path.join(ROOT, 'data', kind === 'squad' ? 'squad-proposals' : 'skill-proposals') : null);
const skillTrashDir = () => path.join(ROOT, 'data', 'skill-proposals-trash'); // 앱 소유 휴지 폴더(영구 삭제 아님)
const inboxSeenFile = () => path.join(ROOT, 'data', 'inbox-seen.json');
let inboxSeen = '';
function loadInboxSeen() {
  if (!ROOT) return;
  const r = L.readInboxSeenFile(inboxSeenFile(), Date.now()); // 하루 넘게 미래인 값은 손상으로 본다
  if (r.status === 'corrupt' && PERSIST) L.backupCorruptFile(inboxSeenFile()); // 망가진 파일은 .bak 으로 옮기고 새로 시작
  inboxSeen = r.data; S.inboxSeenLoaded = true;
}
// checks: slug -> { sig, at, c, p } — c: 검증 결과(undefined=실행 중, null=실행·형식 실패), p: 그 Promise.
// 제안 파일이 바뀌지 않았으면(sig 같음) 검증을 다시 돌리지 않고, 실행 중이면 같은 Promise 를 나눠 쓴다(목록·상세가 같은 검증을 공유).
const inbox = { approvals: [], checks: new Map() };
const fmtLogAt = L.fmtLogAt;
// 시험 전용(MARU_APP_UI=inbox): 가짜 승인·알림. 동작 버튼은 아무것도 하지 않는다.
const fakeInbox = () => {
  const ago = (min) => fmtLogAt(new Date(Date.now() - min * 60000));
  return {
    approvals: [
      { kind: 'squad', slug: 'research-desk', name: '조사 데스크', description: '여러 출처를 나눠 조사하고 한 장으로 합쳐 보고하는 팀', members: 3, state: 'ok', digest: 'a'.repeat(64), builtin: false },
      { kind: 'squad', slug: 'ops-runner', name: '운영 도우미', description: '반복 점검 스크립트를 돌리는 팀', members: 2, state: 'risk', digest: 'b'.repeat(64), builtin: true },
      { kind: 'skill', slug: 'weekly-review', name: 'weekly-review', description: '한 주의 일지를 모아 회고 문서 초안을 만든다', invalid: false },
    ],
    notifs: [{ at: ago(12), code: 'reflect.commit' }, { at: ago(95), code: 'reflect.quests', n: 3 }, { at: ago(60 * 9), code: 'dream.commit' }, { at: ago(60 * 9 + 2), code: 'dream.sweep', n: 2 }, { at: ago(60 * 30), code: 'dream.noChange' }],
    seen: ago(60 * 5),
  };
};
function inboxView() {
  const f = TEST_UI === 'inbox' ? fakeInbox() : null;
  const m = L.markUnseen(f ? f.notifs : S.cache.notifs, f ? f.seen : inboxSeen);
  return { approvals: f ? f.approvals : inbox.approvals, notifications: m.list, unseen: m.unseen };
}
// 알림을 본 것으로 표시: 기준은 main 이 가진 가장 최근 알림 시각(렌더러가 시각을 보내지 않는다)
ipcMain.handle('inbox:mark-seen', (e) => {
  if (!fromMain(e)) return { ok: false, reason: 'invalid' };
  const now = Date.now();
  const at = L.seenToStore(S.cache.notifs, now); // min(가장 최근 알림 시각, 지금): 미래 시각이 기준으로 박히지 않게 한다
  if (TEST_UI === 'inbox' || !at || at <= inboxSeen) return { ok: true };
  if (PERSIST && !L.saveInboxSeen(inboxSeenFile(), at)) return { ok: false, reason: 'save' };
  inboxSeen = at;
  return { ok: true };
});
// squads.py 호출: 고정 argv·셸 없음·python3 -I·시간/출력 상한·한 번에 하나씩(큐). 데이터 위치는 환경변수로 명시한다.
let squadsQueue = Promise.resolve();
function squadsCli(args) {
  const job = async () => {
    const script = ROOT ? path.join(ROOT, 'scripts', 'squads.py') : null;
    const py = script && isFileSafe(script) ? pythonBin() : null;
    if (!py) return null;
    const env = { ...childEnv(), MARU_DATA: path.join(ROOT, 'data'), MARU_SQUAD_PROPOSALS: proposalBase('squad'), MARU_SQUADS_BUILTIN: path.join(ROOT, 'squads') };
    return exec(py, ['-I', script, ...args], { timeout: 8000, maxBuffer: 128 * 1024, env });
  };
  const p = squadsQueue.then(job, job);
  squadsQueue = p.then(() => {}, () => {});
  return p;
}
async function checkSquad(slug) { // -> L.parseSquadCheck 결과 | null(실행·형식 실패)
  if (!L.validProposalSlug('squad', slug)) return null;
  const r = await squadsCli(['check', '--json', path.join(proposalBase('squad'), slug)]);
  return r && (r.code === 0 || r.code === 1) ? L.parseSquadCheck(r.stdout.trim(), slug) : null;
}
const checkState = (c) => (!c ? 'unknown' : !c.ok ? 'invalid' : c.risks.length ? 'risk' : 'ok');
const CHECK_RETRY_MS = 30000; // 실행·형식 실패(null)는 이 시간이 지나면 다시 시도한다
function checkCached(slug, sig) { // -> Promise<검증 결과 | null>
  const e = inbox.checks.get(slug);
  if (e && e.sig === sig && (e.c !== null || Date.now() - e.at < CHECK_RETRY_MS)) return e.p;
  const ent = { sig, at: Date.now(), c: undefined, p: null };
  ent.p = checkSquad(slug).then((c) => { ent.c = c; ent.at = Date.now(); return c; }, () => { ent.c = null; ent.at = Date.now(); return null; });
  inbox.checks.set(slug, ent);
  return ent.p;
}
const approvalOfSquad = (x) => {
  const e = inbox.checks.get(x.slug); const c = e && e.sig === x.sig ? e.c : undefined;
  return { kind: 'squad', slug: x.slug, name: x.name, description: x.description, members: x.members, state: c === undefined ? 'unknown' : checkState(c),
    digest: c && c.ok ? c.digest : '', builtin: !!(c && c.ok && c.existsBuiltin) }; // digest: 이 행이 그려진 검증 결과의 것(설치 때 main 이 다시 대조한다)
};
let inboxRefreshing = false; let inboxRefreshAgain = false;
async function refreshInbox(again) { // again: 동작이 끝난 뒤 호출 — 이미 도는 중이면 끝난 뒤 한 번 더 돈다(처리한 항목이 남아 있지 않게)
  if (!ROOT || TEST_UI === 'inbox') return;
  if (inboxRefreshing) { if (again) inboxRefreshAgain = true; return; }
  inboxRefreshing = true;
  try {
    do {
      inboxRefreshAgain = false;
      try { await refreshInboxOnce(); } catch { /* 다음 주기에 재시도 */ }
    } while (inboxRefreshAgain);
  } finally { inboxRefreshing = false; }
}
async function refreshInboxOnce() {
  const uid = process.getuid();
  const sq = L.listProposals('squad', proposalBase('squad'), uid);
  const sk = L.listProposals('skill', proposalBase('skill'), uid);
  const view = () => [...sq.map(approvalOfSquad), ...sk.map((x) => ({ kind: 'skill', slug: x.slug, name: x.name, description: x.description, invalid: x.invalid === true }))];
  inbox.approvals = view();
  for (const x of sq) {
    const e = inbox.checks.get(x.slug);
    if (e && e.sig === x.sig && (e.c !== null || Date.now() - e.at < CHECK_RETRY_MS)) continue;
    await checkCached(x.slug, x.sig);
    inbox.approvals = view();
  }
  for (const k of [...inbox.checks.keys()]) if (!sq.some((x) => x.slug === k)) inbox.checks.delete(k);
  inbox.approvals = view();
}
// 렌더러가 보낸 {kind, slug} 는 문자열 형식만 보고, main 이 지금 폴더를 다시 훑어 있는 것만 인정한다
const currentApproval = (kind, slug) => {
  if (!ROOT || !L.validProposalSlug(kind, slug)) return null;
  return L.listProposals(kind, proposalBase(kind), process.getuid()).find((x) => x.slug === slug) || null;
};
ipcMain.handle('inbox:detail', async (e, kind, slug) => {
  if (!fromMain(e)) return null;
  if (TEST_UI === 'inbox') {
    const a = fakeInbox().approvals.find((x) => x.kind === kind && x.slug === slug);
    if (!a) return null;
    return { kind, slug, name: a.name, description: a.description, files: [{ name: a.kind === 'squad' ? 'squad.md' : 'SKILL.md', size: 120 }], skipped: 0,
      sections: [{ name: a.kind === 'squad' ? 'squad.md' : 'SKILL.md', text: '---\nname: ' + a.name + '\ndescription: ' + a.description + '\n---\n\n(smoke)' }],
      check: a.kind === 'squad' ? { state: a.state, reason: '', warns: [], risks: a.state === 'risk' ? ['lead.md: 총괄 도구에 Bash 가 있음'] : [], existsPersonal: false, existsBuiltin: !!a.builtin, digest: a.digest, summary: { members: a.members, models: ['sonnet'], tools: ['Agent', 'Read'] } } : null };
  }
  const it = currentApproval(kind, slug);
  const d = it ? L.proposalDetail(kind, proposalBase(kind), slug, process.getuid()) : null;
  if (!d) return null;
  let check = null;
  if (kind === 'squad') {
    const c = await checkCached(slug, it.sig); // 목록과 같은 검증(진행 중이면 그것을 기다린다)을 쓴다. 설치 때는 main 이 따로 새로 검사한다
    check = { state: checkState(c), reason: c && !c.ok ? c.reason : '', warns: c && c.ok ? c.warns : [], risks: c && c.ok ? c.risks : [], existsPersonal: !!(c && c.ok && c.existsPersonal), existsBuiltin: !!(c && c.ok && c.existsBuiltin), digest: c && c.ok ? c.digest : '', summary: c && c.ok ? L.summarizeSquadCheck(c) : null };
  }
  return { kind, slug, name: it.name, description: it.description, ...d, check };
});
let inboxActing = false; // 확인 창이 떠 있거나 설치·거절을 하는 동안은 다른 동작을 받지 않는다
async function inboxAction(e, fn) {
  if (!fromMain(e) || TEST_UI === 'inbox') return { ok: false, reason: 'invalid' };
  if (inboxActing) return { ok: false, reason: 'busy' };
  inboxActing = true;
  try { return await fn(); } finally { inboxActing = false; refreshInbox(true); }
}
const confirmBox = async (message, detail, okLabel) => (await box({ type: 'warning', buttons: [okLabel, tr('common.cancel')], defaultId: 1, cancelId: 1, noLink: true, message, detail })).response === 0;
const personalSquadExists = (slug) => { try { const st = fs.lstatSync(path.join(ROOT, 'data', 'squads', slug)); return st.isDirectory() && !st.isSymbolicLink(); } catch { return false; } };
// shownDigest: 렌더러가 마지막으로 보여 준 검증 결과의 digest. 형식(64 hex)만 보고, main 이 새로 돌린 검사와 같을 때만 확인 창으로 간다(범위를 좁히기만 한다).
ipcMain.handle('inbox:install-squad', (e, slug, shownDigest) => inboxAction(e, async () => {
  if (typeof shownDigest !== 'string' || !/^[0-9a-f]{64}$/.test(shownDigest)) return { ok: false, reason: 'invalid' };
  if (!currentApproval('squad', slug)) return { ok: false, reason: 'invalid' };
  const c = await checkSquad(slug); // 캐시를 쓰지 않는 새 검사
  if (!c) return { ok: false, reason: 'check-failed' };
  if (!c.ok) return { ok: false, reason: 'rejected', detail: c.reason };
  if (c.digest !== shownDigest) { inbox.checks.delete(slug); return { ok: false, reason: 'changed' }; } // 사용자가 본 것과 다르다: 목록·상세를 다시 그리게 한다
  if (c.existsBuiltin) return { ok: false, reason: 'builtin' }; // 내장 스쿼드를 같은 이름의 개인 스쿼드가 덮어쓰게 되므로 앱에서는 설치하지 않는다(터미널에서만)
  if (c.risks.length) return { ok: false, reason: 'risky', risks: c.risks }; // 위험 신호가 있으면 앱은 설치하지 않는다(터미널에서 --ack-warnings 는 사용자가 직접)
  if (c.existsPersonal) return { ok: false, reason: 'exists' }; // 앱은 --replace 를 쓰지 않는다
  const sum = L.summarizeSquadCheck(c);
  const roster = sum.roster.map((x) => x.role + ' (' + x.model + '): ' + (x.tools.join(', ') || '-') + (x.skills && x.skills.length ? ' · skills: ' + x.skills.join(', ') : '')).join('\n');
  const yes = await confirmBox(tr('dlg.sqInstall.title', { name: c.name }), tr('dlg.sqInstall.detail', { slug, n: sum.members, roster }), tr('inbox.act.install'));
  if (!yes) return { ok: false, reason: 'cancel' };
  if (!currentApproval('squad', slug)) return { ok: false, reason: 'invalid' };
  // --expect-digest: 확인 창에 보인 내용 그대로일 때만 설치된다(그사이 파일이 바뀌면 squads.py 가 거부). 위험 신호가 있으면 squads.py 도 거부한다.
  const r = await squadsCli(['install', path.join(proposalBase('squad'), slug), '--expect-digest', c.digest]);
  if (!r) return { ok: false, reason: 'check-failed' };
  if (r.code === 3) return { ok: false, reason: 'changed' };
  // 시간 초과·비정상 종료여도 설치가 이미 끝났을 수 있다: 개인 스쿼드 폴더가 생겼는지 다시 보고 그대로 알린다(없던 폴더였음을 위에서 확인했다)
  if (r.code !== 0 && !personalSquadExists(slug)) return { ok: false, reason: 'install-failed' };
  const rm = await squadsCli(['remove', '--proposal', slug]);
  refreshSquads();
  return { ok: true, name: c.name, removed: !!rm && rm.code === 0 };
}));
ipcMain.handle('inbox:reject', (e, kind, slug) => inboxAction(e, async () => {
  const it = currentApproval(kind, slug);
  if (!it) return { ok: false, reason: 'invalid' };
  const isSquad = kind === 'squad';
  const yes = await confirmBox(tr('dlg.reject.title', { name: it.name }), tr(isSquad ? 'dlg.reject.detail.squad' : 'dlg.reject.detail.skill'), tr('inbox.act.reject'));
  if (!yes) return { ok: false, reason: 'cancel' };
  if (!currentApproval(kind, slug)) return { ok: false, reason: 'invalid' };
  if (isSquad) { const r = await squadsCli(['remove', '--proposal', slug]); return r && r.code === 0 ? { ok: true } : { ok: false, reason: 'trash' }; }
  const r = L.trashProposalDir(proposalBase('skill'), skillTrashDir(), slug, process.getuid());
  return r.ok ? { ok: true } : { ok: false, reason: r.reason === 'missing' ? 'invalid' : 'trash' };
}));
// 스킬 "설치 요청": 앱은 아무것도 복사하지 않는다. 고정 문장(slug 뿐)을 활성 마루 작업 공간의 입력줄에 채운다(Enter 는 보내지 않는다. projects:continue 와 같다).
const isMaruWs = (w) => { try { return !!ROOT && fs.realpathSync(w.cwd) === fs.realpathSync(ROOT); } catch { return false; } };
ipcMain.handle('inbox:request-skill', (e, id, slug) => inboxAction(e, async () => {
  const w = wsFrom(e, id);
  const it = w ? currentApproval('skill', slug) : null;
  if (!w || !it || it.invalid) return { ok: false, reason: 'invalid' }; // SKILL.md 를 읽을 수 없는 제안은 버튼 상태와 무관하게 main 이 거부한다
  if (w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  if (!isMaruWs(w)) return { ok: false, reason: 'not-maru' };
  if (!w.term) return { ok: false, reason: 'no-term' };
  // 붙여넣기 모드(bracketed)는 claude 입력줄뿐 아니라 셸 프롬프트도 켠다. state 파일(첫 질문 뒤에야 생김)로도 "claude 가 떴다"를 확정할 수 없어 구분하지 못한다 — 확인 창에서 사용자에게 알린다.
  if (!w.bracketed && w.readOn !== true) return { ok: false, reason: 'not-ready' }; // 읽기 화면이 켜져 있으면 터미널에 쓰지 않으므로 붙여넣기 모드를 따지지 않는다
  const text = L.skillRequestText(tr, slug);
  if (!text) return { ok: false, reason: 'invalid' };
  if (!(await confirmBox(tr('dlg.skRequest.title', { slug }), tr('dlg.skRequest.detail', { text }), tr('inbox.act.request')))) return { ok: false, reason: 'cancel' };
  if (wsOf(id) !== w || w.id !== S.activeId) return { ok: false, reason: 'inactive' }; // 묻는 동안 바뀌었을 수 있다
  return deliverPrompt(w, text);
}));
// "스쿼드 만들기" 요청: 앱은 스쿼드 파일을 쓰지 않는다. 사용자가 적은 일(정리·검사를 통과한 한 줄)을 고정 문장에 끼워 마루 작업 공간의 입력줄에 채울 뿐이다(Enter 는 보내지 않는다).
// 대상은 마루 세션(저장소 루트, 하위 세션 아님)이고 준비 조건은 스킬 "설치 요청" 과 같다: pty 가 있고, 셸이 전경이 아니고, 붙여넣기 모드(bracketed)가 켜져 있다. 렌더러는 글만 준다(작업 공간 id·경로는 받지 않는다)
ipcMain.handle('squads:request-create', (e, text) => {
  if (!fromMain(e)) return { ok: false, reason: 'invalid' };
  const ask = L.cleanSquadAsk(text);
  if (!ask) return { ok: false, reason: 'invalid' };
  if (S.squadAsking || S.picking || S.closing || S.quitAsking || S.restarting) return { ok: false, reason: 'busy' };
  S.squadAsking = true;
  try {
    const maru = [wsOf(S.activeId), ...wsOrder()].filter((w, i, a) => w && !w.fx && a.indexOf(w) === i && L.maruEligible(w) && isMaruWs(w)); // 활성 탭이 마루면 그것부터
    if (!maru.length) return { ok: false, reason: 'no-maru' };
    const w = maru.find((x) => x.term);
    if (!w) return { ok: false, reason: 'no-term' };
    const held = w.readOn === true; // 읽기 화면이 켜져 있으면 터미널에 쓰지 않고 띠로 남긴다: 붙여넣기 모드·일하는 중 여부를 따지지 않는다
    if (!held && !w.bracketed) return { ok: false, reason: 'not-ready' };
    if (!held && agentBusy(w)) return { ok: false, reason: 'agent-busy' }; // 마루가 일하는 중이면 입력줄을 건드리지 않는다
    const line = tr('squadnew.askLine', { ask });
    const r = deliverPrompt(w, line);
    if (!r.ok) return { ok: false, reason: r.reason === 'no-term' ? 'no-term' : 'not-ready' };
    activate(w.id); // 그 탭으로 옮긴다(이미 활성이면 아무 일도 없다)
    return { ok: true, id: w.id, ...(r.held ? { held: true } : {}) };
  } finally { S.squadAsking = false; }
});
// "새 프로젝트" 요청: 앱은 projects.txt 를 쓰지 않는다(docs/specs/todos.md R1). 고정 문장을 마루 작업 공간의 입력줄에 채울 뿐이다(Enter 는 보내지 않는다).
// 대상과 준비 조건은 "스쿼드 만들기" 요청과 같다. 렌더러는 아무 값도 주지 않는다(이름은 사용자가 입력창에서 이어 적고, 태그·슬러그는 마루가 정한다)
ipcMain.handle('projects:request-new', (e) => {
  if (!fromMain(e)) return { ok: false, reason: 'invalid' };
  if (S.squadAsking || S.picking || S.closing || S.quitAsking || S.restarting) return { ok: false, reason: 'busy' };
  S.squadAsking = true;
  try {
    const maru = [wsOf(S.activeId), ...wsOrder()].filter((w, i, a) => w && !w.fx && a.indexOf(w) === i && L.maruEligible(w) && isMaruWs(w));
    if (!maru.length) return { ok: false, reason: 'no-maru' };
    const w = maru.find((x) => x.term);
    if (!w) return { ok: false, reason: 'no-term' };
    const held = w.readOn === true;
    if (!held && !w.bracketed) return { ok: false, reason: 'not-ready' };
    if (!held && agentBusy(w)) return { ok: false, reason: 'agent-busy' };
    const r = deliverPrompt(w, tr('proj.new.askLine'));
    if (!r.ok) return { ok: false, reason: r.reason === 'no-term' ? 'no-term' : 'not-ready' };
    activate(w.id);
    return { ok: true, id: w.id, ...(r.held ? { held: true } : {}) };
  } finally { S.squadAsking = false; }
});
// ---- 기억 보기(읽기 전용) ----
// 시험 전용(MARU_APP_UI=memory|memgraph): 지어낸 중립 기억 25개. 실제 기억 폴더는 읽지 않는다.
function fakeMemories() {
  const day = 86400000; const base = Date.UTC(2026, 5, 20);
  // 화면용 한국어 제목·설명(영어는 아래 name·description 을 그대로 쓴다): 언어를 바꾸면 같은 기억이 다른 글로 보이는지 확인하는 용도
  const KO = {
    'likes-short-answers': ['짧은 답을 선호함', '결론을 먼저 말하고 자세한 내용은 물을 때만'],
    'works-night-hours': ['저녁 시간에 작업함', '세션이 주로 저녁 식사 뒤라서 아침 일정은 피함'],
    'knows-typescript': ['타입스크립트에 익숙함', '타입과 도구의 기본 설명은 건너뜀'],
    'uses-two-monitors': ['모니터 두 대를 씀', '왼쪽 화면에 터미널, 오른쪽 화면에 브라우저'],
    'weekly-review-habit': ['금요일마다 한 주를 돌아봄', '금요일 오후에 짧은 글로 주간 회고'],
    'reply-format': ['답변 형식', '대화 답변은 일반 문단으로, 무거운 제목은 쓰지 않음'],
    'ask-before-delete': ['지우기 전에 먼저 물음', '확인 없이는 파일을 지우지 않음'],
    'dry-run-first': ['먼저 시험 실행', '일괄 변경은 실행 전에 무엇이 바뀌는지 보여 줌'],
    'no-emoji': ['커밋에 이모지 쓰지 않음', '커밋 메시지는 글자만 씀'],
    'test-before-claim': ['끝났다고 하기 전에 시험', '테스트를 돌리고 정확한 결과를 보고함'],
    'small-commits': ['작은 커밋', '커밋 하나에 논리적 변경 하나'],
    'commit-style': ['커밋 메시지 형식', '명령형 제목 60자 이내, 본문에는 이유를 씀'],
    'note-template': ['노트 양식', '주간·프로젝트 노트에 쓰는 제목들'],
    'flaky-test-notes': ['불안정한 테스트 메모', '간헐적으로 실패하는 테스트와 다시 돌리는 법'],
    'ci-pipeline-overview': ['CI 파이프라인 개요', '단계: 린트, 단위 테스트, 패키징, 배포'],
    'backup-before-migrate': ['옮기기 전에 백업', '형식을 바꾸기 전에 데이터 폴더를 따로 복사함'],
    'release-checklist': ['릴리스 점검표', '릴리스 후보를 만드는 순서'],
    'changelog-rules': ['변경 기록 규칙', '사용자 입장의 문장, 추가·변경·수정으로 묶음'],
    'garden-app-redesign': ['정원 앱 다시 설계', '식물 관리 앱을 달력 중심 화면으로 바꾸는 중'],
    'garden-watering-model': ['물 주기 일정 모델', '식물별 간격에 계절 보정을 더함'],
    'design-tokens': ['디자인 토큰', '앱들이 함께 쓰는 색과 간격'],
    'recipe-site-launch': ['레시피 사이트 공개', '정적 레시피 사이트, 다음 달 공개 목표'],
    'recipe-import-script': ['레시피 가져오기 스크립트', '글자 파일 레시피를 사이트 형식으로 바꿈'],
    'budget-tracker': ['가계부', '분류별 차트가 있는 월별 예산 표'],
    'travel-plan-autumn': ['가을 여행 계획', '대략의 일정과 짐 목록'],
  };
  const M = (slug, type, name, description, tags, links, body, ago) => ({ slug, type, name, description, tags, links, body, modified: base - ago * day, titles: { ko: KO[slug][0], en: name }, descs: { ko: KO[slug][1], en: description } });
  return L.buildMemoryModel([
    M('likes-short-answers', 'user', 'Prefers short answers', 'Wants the conclusion first and details only when asked', ['style'], ['reply-format'], 'Lead with the result.\nKeep explanations to a few lines unless asked for more.\nSee [[reply-format]] for the layout.', 2),
    M('works-night-hours', 'user', 'Works in the evening', 'Most sessions happen after dinner, so avoid morning-only schedules', ['routine'], ['weekly-review-habit'], 'Sessions are usually between 20:00 and 24:00.\nRelated: [[weekly-review-habit]].', 9),
    M('knows-typescript', 'user', 'Comfortable with TypeScript', 'Skip basic explanations of types and tooling', ['style', 'tooling'], [], 'Strong with TypeScript and Node.\nLess familiar with native build chains.', 30),
    M('uses-two-monitors', 'user', 'Uses two monitors', 'Terminal on the left screen, browser on the right', ['routine'], [], 'Keep terminal output narrow enough for half a screen.', 41),
    M('weekly-review-habit', 'user', 'Reviews the week on Fridays', 'A short written review every Friday afternoon', ['routine', 'notes'], ['works-night-hours', 'note-template'], 'Friday review: what shipped, what slipped, what next.\nTemplate lives in [[note-template]].', 12),
    M('reply-format', 'feedback', 'Reply format', 'Plain paragraphs, no heavy headings in chat answers', ['style'], ['likes-short-answers'], 'Use plain paragraphs.\nAvoid nested bullets.\nWhy: long structured replies were skipped.\nSee [[likes-short-answers]].', 3),
    M('ask-before-delete', 'feedback', 'Ask before deleting', 'Never remove files without confirmation', ['safety'], ['dry-run-first'], 'Deleting needs an explicit yes.\nPrefer moving to trash.\nRelated: [[dry-run-first]].', 5),
    M('dry-run-first', 'feedback', 'Dry run first', 'Show what a bulk change would do before doing it', ['safety', 'tooling'], ['ask-before-delete', 'backup-before-migrate'], 'For bulk edits print a dry run.\nHow to apply: run the same command with the apply flag.', 7),
    M('no-emoji', 'feedback', 'No emoji in commits', 'Commit messages stay plain text', ['style', 'git'], ['commit-style'], 'Plain text only in commit messages.\nSee [[commit-style]].', 16),
    M('test-before-claim', 'feedback', 'Test before claiming done', 'Run the suite and report the exact result', ['testing'], ['flaky-test-notes'], 'Never say it works without running it.\nQuote the count printed by the runner.\nSee [[flaky-test-notes]].', 1),
    M('small-commits', 'feedback', 'Small commits', 'One logical change per commit', ['git'], ['commit-style'], 'Split unrelated changes.\nSee [[commit-style]].', 22),
    M('commit-style', 'reference', 'Commit message style', 'Imperative subject under 60 characters, body explains why', ['git', 'style'], ['small-commits', 'no-emoji'], 'Subject: imperative mood.\nBody: why, not what.\nRelated: [[small-commits]], [[no-emoji]].', 25),
    M('note-template', 'reference', 'Note template', 'Headings used for weekly and project notes', ['notes'], [], 'Sections: Goal, Done, Open, Next.\nKeep each under five lines.', 33),
    M('flaky-test-notes', 'reference', 'Flaky test notes', 'Known intermittent tests and how to rerun them', ['testing'], ['ci-pipeline-overview'], 'Two timing tests fail under load.\nRerun once before investigating.\nPipeline: [[ci-pipeline-overview]].', 11),
    M('ci-pipeline-overview', 'reference', 'CI pipeline overview', 'Stages: lint, unit tests, package, publish', ['testing', 'tooling'], ['flaky-test-notes', 'release-checklist'], 'Stages run in order.\nPublishing is manual.\nSee [[release-checklist]].', 14),
    M('backup-before-migrate', 'reference', 'Backup before migrating', 'Copy the data folder aside before any format change', ['safety', 'tooling'], ['dry-run-first'], 'cp the data folder to a dated copy first.\nSee [[dry-run-first]].', 19),
    M('release-checklist', 'reference', 'Release checklist', 'Steps to cut a release candidate', ['release'], ['ci-pipeline-overview', 'changelog-rules'], 'Bump the version, run tests, write notes.\nSee [[changelog-rules]].', 8),
    M('changelog-rules', 'reference', 'Changelog rules', 'User-facing wording, grouped by added/changed/fixed', ['release', 'notes'], ['release-checklist'], 'Write for users.\nGroup entries.\nRelated: [[release-checklist]].', 27),
    M('garden-app-redesign', 'project', 'Garden app redesign', 'Moving the plant tracker to a calendar-first layout', ['garden', 'design'], ['garden-watering-model', 'design-tokens'], 'Goal: calendar-first home screen.\nDepends on [[garden-watering-model]] and [[design-tokens]].', 4),
    M('garden-watering-model', 'project', 'Watering schedule model', 'Per-plant intervals with seasonal adjustment', ['garden'], ['garden-app-redesign'], 'Intervals are stored per plant.\nSeasonal factor applies in summer.\nUsed by [[garden-app-redesign]].', 6),
    M('design-tokens', 'project', 'Design tokens', 'Shared colours and spacing for the apps', ['design', 'tooling'], ['garden-app-redesign', 'recipe-site-launch'], 'Tokens exported as JSON.\nConsumers: [[garden-app-redesign]], [[recipe-site-launch]].', 10),
    M('recipe-site-launch', 'project', 'Recipe site launch', 'Static recipe site, target launch next month', ['recipes', 'release'], ['design-tokens', 'recipe-import-script'], 'Static generator, no server.\nImport recipes with [[recipe-import-script]].', 13),
    M('recipe-import-script', 'project', 'Recipe import script', 'Converts plain text recipes to the site format', ['recipes', 'tooling'], ['recipe-site-launch', 'dry-run-first'], 'Reads text files, writes JSON.\nAlways dry run first: [[dry-run-first]].\nMissing target: [[no-such-memory]].', 17),
    M('budget-tracker', 'project', 'Budget tracker', 'Monthly budget spreadsheet with category charts', ['finance'], [], 'Three tabs: income, spending, summary.\nCharts refresh on open.', 35),
    M('travel-plan-autumn', 'project', 'Autumn trip plan', 'Rough itinerary and packing list', ['travel'], ['note-template'], 'Itinerary draft in progress.\nUses [[note-template]].', 44),
  ]);
}
let fakeMemCache = null;
// 비동기 읽기: 캐시에는 Promise 가 들어가므로 읽는 중에 온 요청은 같은 Promise 를 나눠 쓴다(중복 읽기 없음). 실패해도 거부하지 않고 빈 목록을 준다.
const memListCache = L.ttlCache(L.MEMV_CACHE_TTL_MS, () => { const md = memDir(); return (md ? L.readMemoryFiles(md) : Promise.resolve({ items: [], skipped: 0 })).catch(() => ({ items: [], skipped: 0 })); });
// 기억 알림: 기억 폴더의 파일 이름을 주기로 보고, 새로 생긴 파일만 화면에 알린다(제목·종류·slug 만 보낸다. 본문은 보내지 않는다)
let memKnown = null; const memTries = new Map(); let memMtimes = new Map();
// 기억 파일 하나를 읽어 화면에 보낼 값(제목·종류·slug)으로. 링크·하드링크·읽기 실패는 null
function memToastItem(md, n) {
  try { const p = path.join(md, n); const st = fs.lstatSync(p); if (st.isFile() && st.nlink === 1) { const r = L.readRegular(p, L.MEMV_FILE_MAX_BYTES, false); const it = r ? L.parseMemoryFile(r.text, n.slice(0, -3), st.mtimeMs) : null; return it ? { slug: it.slug, type: it.type, name: it.name, titles: it.titles } : null; } } catch {}
  return null;
}
function memWatch() {
  const md = memDir(); if (!md || !S.win || S.win.isDestroyed()) return;
  let names; try { names = fs.readdirSync(md); } catch { return; }
  const cur = new Map(); // 수정 시각: 회고가 고친 기억을 「기억 보러가기」가 바로 열게 한다
  for (const n of L.memFileNames(names)) { try { const st = fs.lstatSync(path.join(md, n)); if (st.isFile()) cur.set(n, st.mtimeMs); } catch {} }
  if (memKnown === null) { memKnown = new Set(L.memFileNames(names)); memMtimes = cur; return; } // 첫 점검: 켤 때 있던 기억은 알리지 않는다
  const fresh = L.memNewNames(memKnown, names);
  const changed = L.memChangedNames(memMtimes, cur).filter((n) => memKnown.has(n)); memMtimes = cur;
  if (!fresh.length && !changed.length) return;
  const out = [];
  fresh.forEach((n, k) => {
    if (k >= L.MEM_TOAST_MAX) { memKnown.add(n); return; }
    const it = memToastItem(md, n);
    if (!it) { const c = (memTries.get(n) || 0) + 1; if (c < L.MEM_TOAST_TRIES) { memTries.set(n, c); return; } } // 쓰는 중일 수 있다: 다음 점검에서 다시 본다
    memTries.delete(n); memKnown.add(n);
    if (it) out.push(it);
  });
  const upd = changed.slice(0, L.MEM_TOAST_MAX).map((n) => memToastItem(md, n)).filter(Boolean);
  if (!out.length && !upd.length) return;
  memListCache.reset(); memMetasCache.reset(); // 「기억 보러가기」가 새 기억·고친 기억을 바로 찾게 한다
  if (out.length) sendToRenderer('mem:new', out);
  if (upd.length) sendToRenderer('mem:upd', upd); // 본문은 보내지 않는다
}
// 화면은 이 목록만 받는다(경로·파일 이름은 보내지 않는다). 기억 내용은 로그에 남기지 않는다.
ipcMain.handle('memories:list', (e) => {
  if (!fromMain(e)) return null;
  if (TEST_UI === 'memory' || TEST_UI === 'memgraph' || TEST_UI === 'memtoast' || TEST_UI === 'memupd') { if (!fakeMemCache) fakeMemCache = fakeMemories(); return { items: fakeMemCache, skipped: 0 }; }
  return memListCache.get();
});
// 기억의 출처 'url:' 항목을 바깥 브라우저로 연다. https 만, main 이 읽은 기억 목록에 있는 출처만(화면이 임의 주소를 보낼 수 없다).
ipcMain.handle('memories:open-url', (e, src) => {
  if (!fromMain(e) || typeof src !== 'string' || src.length > 200) return false;
  const url = L.memSourceUrl(src);
  if (!url) return false;
  const cur = memListCache.get();
  const known = cur && Array.isArray(cur.items) && cur.items.some((m) => m.okf && Array.isArray(m.okf.sources) && m.okf.sources.includes(src));
  if (!known) return false;
  shell.openExternal(url).catch(() => { /* 열기 실패는 무시 */ });
  return true;
});
// ---- 프로젝트 IPC: 키는 main 의 요약 목록과 대조하고, 문장·이름·상태는 main 이 가진 값으로 다시 만든다 ----
ipcMain.handle('projects:detail', (e, key) => {
  if (!fromMain(e)) return null;
  const s = findProject(key);
  if (!s) return null;
  const d = L.buildProjectDetail({ summary: s, registry: proj.raw.registry, entries: proj.raw.entries, state: S.projState, todos: S.cache.todos, memories: projectMetas(), list: proj.list, today: todayStr() });
  if (d && Array.isArray(d.todos)) { // 눌러서 원래 세션으로 갈 수 있는 항목 표시(프롬프트가 있을 때)와 출처 힌트
    const src = srcCache.get();
    d.todos = d.todos.map((t) => { const it = S.cache.todos[t.idx]; const h = it ? L.todoSrcHint(L.findTodoSrc(src, it)) : null; return { ...t, canOpen: !!(it && it.prompt), ...(h ? { src: h } : {}) }; });
  }
  return d;
});
// 달력 카드·하루 보기: 인자는 'YYYY-MM' / 'YYYY-MM-DD' 문자열뿐이고 main 이 다시 검증한다. 일지·회고는 이미 읽어 둔 캐시(proj)만 쓰고 디스크를 다시 읽지 않는다.
ipcMain.handle('days:month', (e, ym) => {
  if (!fromMain(e) || !L.parseYm(ym)) return null;
  const on = calOn();
  return { ym, today: todayStr(), days: L.buildMonthSummary({ entries: proj.raw.entries, diaries: proj.diaries, events: on ? calMonthGet(ym).events : null, ym }), calendarOn: on };
});
ipcMain.handle('days:detail', (e, day) => {
  if (!fromMain(e) || !L.validDay(day) || !L.parseYm(day.slice(0, 7))) return null;
  const on = calOn();
  let events = { state: 'off', items: [] };
  if (on) { // 상세(day 읽기)가 준비되면 그것을, 아니면 달 캐시의 가벼운 목록을 detail 표지와 함께 준다(렌더러가 행을 먼저 그리고 상세는 나중에 채운다)
    const dd = calDayGet(day);
    if (dd.state === 'ok') events = { state: 'ok', detail: 'ok', items: dd.events };
    else { const r = calMonthGet(day.slice(0, 7)); events = { state: r.state, detail: dd.state, perm: !!(r.perm || dd.perm), items: r.state === 'ok' ? (r.events[day] || []) : [] }; }
  }
  const d = proj.diaries.get(day) || null;
  return { day, isToday: day === todayStr(), diary: d ? { title: d.title, body: d.body } : null, groups: L.buildDayGroups({ entries: proj.raw.entries, day, registry: proj.raw.registry, state: S.projState }), calendarOn: on, events };
});
function commitProjState(next) {
  if (!next || !L.projectStateFits(next)) return { ok: false, reason: 'size' }; // 읽기 상한을 넘는 상태는 쓰지 않는다(다음 읽기에서 손상으로 치워지므로)
  if (FAKE_PROJ || !ROOT || !L.saveProjectState(projStateFile(), next)) return { ok: false, reason: 'save' }; // 시험용 가짜 데이터는 저장하지 않는다
  S.projState = next; recomputeProjects();
  return { ok: true };
}
// "완료로 옮기기": 남은 일이 있으면 네이티브 창으로 먼저 알리고, 승인하면 그 항목들을 '안 함'으로 기록한 뒤 완료 처리한다.
// "다시 열기"는 그 기록을 되돌리지 않는다(되돌아오려면 회고가 다시 올려야 하고, 기록은 7일 뒤 풀린다).
let projDoneAsking = false;
const todoMarkId = (item) => item.tag + '\n' + (item.project || '') + '\n' + L.todoKey(item); // 같은 항목인지 가르는 키(태그·프로젝트·제목·프롬프트)
ipcMain.handle('projects:set-status', async (e, key, status) => {
  const s = fromMain(e) ? findProject(key) : null;
  if (!s || s.kind !== 'project' || (status !== 'open' && status !== 'done')) return { ok: false, reason: 'invalid' };
  loadProjState(); // 파일을 직접 고친 경우를 반영
  const pend = status === 'done' ? L.projectOpenTodos({ summary: s, registry: proj.raw.registry, state: S.projState, todos: S.cache.todos }) : [];
  if (!pend.length) return commitProjState(L.stateWithStatus(S.projState, s.key, status, todayStr()));
  if (projDoneAsking) return { ok: false, reason: 'busy' };
  projDoneAsking = true;
  try {
    const shownKeys = new Set(pend.map((p) => todoMarkId(p.item))); // 창을 띄운 시점에 보여 준 항목만 기록한다
    const ans = await box({ type: 'warning', buttons: [tr('dlg.projDone.ok'), tr('common.cancel')], defaultId: 1, cancelId: 1, noLink: true, message: tr('dlg.projDone.title', { n: pend.length }), detail: tr('dlg.projDone.detail') });
    if (ans.response !== 0) return { ok: false, reason: 'cancel' };
    const s2 = findProject(key); // 묻는 동안 목록이 바뀌었을 수 있다: 다시 대조하고 그 시점의 남은 일을 쓴다
    if (!s2 || s2.kind !== 'project') return { ok: false, reason: 'invalid' };
    loadProjState();
    const t = nowSec();
    const nextState = L.stateWithStatus(S.projState, s2.key, 'done', todayStr());
    if (!nextState || !L.projectStateFits(nextState)) return { ok: false, reason: 'size' }; // 저장할 수 없는 상태면 표시를 쓰기 전에 거부한다
    const entries = L.projectOpenTodos({ summary: s2, registry: proj.raw.registry, state: S.projState, todos: S.cache.todos }).filter((p) => shownKeys.has(todoMarkId(p.item))).map((p) => L.makeTodoDone(p.item, 'skip', t)).filter(Boolean);
    if (PERSIST) loadTodoDone();
    if (entries.length && !commitTodoDone(L.addTodoDone(S.todoDone, entries, t))) return { ok: false, reason: 'save' };
    const r = commitProjState(nextState);
    if (!r.ok && entries.length) { // 완료 처리가 실패하면 방금 쓴 줄을 거둔다. 거두지도 못하면 따로 알린다
      if (PERSIST) loadTodoDone();
      if (!commitTodoDone(L.removeTodoDone(S.todoDone, entries))) return { ok: false, reason: 'rollback' };
    }
    return r;
  } finally { projDoneAsking = false; }
});
ipcMain.handle('projects:rename', (e, key, title) => {
  const s = fromMain(e) ? findProject(key) : null;
  if (!s || s.kind !== 'project') return { ok: false, reason: 'invalid' };
  if (!L.cleanProjectTitle(title)) return { ok: false, reason: 'title' }; // 1~40자, 무해화 후에도 비면 거부
  loadProjState();
  return commitProjState(L.stateWithTitle(S.projState, s.key, title));
});
ipcMain.handle('projects:merge', (e, key, into) => {
  if (!fromMain(e) || !findProject(key) || !findProject(into) || !L.canMerge(proj.list, key, into)) return { ok: false, reason: 'invalid' };
  loadProjState();
  return commitProjState(L.stateWithMerge(S.projState, key, into));
});
// 순서·접힘: 렌더러가 보낸 태그·키는 main 이 가진 목록과 대조하고, 다른 카테고리로의 이동은 거부한다. 저장은 pruneProjectUi 를 거친다.
function commitProjUi(next) {
  const v = L.pruneProjectUi(next, proj.list);
  if (!L.projectUiFits(v)) return { ok: false, reason: 'size' };
  if (PERSIST && (!ROOT || !L.saveProjectUi(projUiFile(), v))) return { ok: false, reason: 'save' };
  S.projUi = v; recomputeProjects();
  return { ok: true };
}
ipcMain.handle('projects:set-collapsed', (e, tag, on) => {
  if (!fromMain(e) || typeof on !== 'boolean' || typeof tag !== 'string' || !proj.list.some((x) => x.tag === tag)) return { ok: false, reason: 'invalid' };
  if (PERSIST) loadProjUi(); // 파일을 직접 고친 경우를 반영
  const set = new Set(S.projUi.collapsed);
  if (on) set.add(tag); else set.delete(tag);
  return commitProjUi({ ...S.projUi, collapsed: [...set] });
});
// kind 'cat': id=태그를 beforeId(태그, null=맨 끝) 앞으로. kind 'proj': id=프로젝트 키를 같은 카테고리의 beforeId(키, null=프로젝트 줄 맨 끝) 앞으로.
ipcMain.handle('projects:reorder', (e, kind, id, beforeId) => {
  if (!fromMain(e) || typeof id !== 'string' || (beforeId !== null && typeof beforeId !== 'string')) return { ok: false, reason: 'invalid' };
  if (PERSIST) loadProjUi();
  let next = null;
  if (kind === 'cat') {
    const order = L.moveInOrder(proj.view.open.map((g) => g.tag), id, beforeId);
    if (order) next = { ...S.projUi, catOrder: order };
  } else if (kind === 'proj') {
    const g = proj.view.open.find((x) => x.items.some((it) => it.kind === 'project' && it.key === id));
    const order = g ? L.moveInOrder(g.items.filter((it) => it.kind === 'project').map((it) => it.key), id, beforeId) : null; // beforeId 가 다른 카테고리 키이면 null
    if (order) next = { ...S.projUi, projOrder: { ...S.projUi.projOrder, [g.tag]: order } };
  }
  return next ? commitProjUi(next) : { ok: false, reason: 'invalid' };
});
// 프로젝트 "이어서 하기": 지시문은 i18n 템플릿 + main 이 가진 제목뿐(모델이 쓴 일지 문장은 섞지 않는다). 대상은 활성 작업 공간뿐.
ipcMain.handle('projects:continue', (e, id, key, shown) => {
  const w = wsFrom(e, id);
  const s = w ? findProject(key) : null;
  if (!w || !s || s.kind !== 'project') return { ok: false, reason: 'invalid' };
  if (w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  if (typeof shown !== 'string' || shown !== s.title) return { ok: false, reason: 'stale' };
  return deliverPrompt(w, tr('project.continue', { title: s.title }));
});
// ---- 첫 설정·첫 만남 (상태는 <홈>/data/setup.json, 프로필과 따로) ----
const SETUP_FAKE = TEST_UI === 'setup'; // 시험 전용: 가짜 상태로 화면만 그린다(아무것도 만들지 않음)
const setupFile = () => path.join(ROOT, 'data', 'setup.json');
function loadSetup() {
  if (!ROOT) { S.setupState = null; return; }
  // setup.json 이 없거나 망가졌어도 마커와 유효한 프로필이 있으면 홈은 이미 만든 것으로 본다(첫 설정을 처음부터 다시 하지 않는다)
  S.setupState = L.loadSetupState(setupFile()) || (MANAGED ? L.deriveSetupState({ marker: L.readMarker(ROOT), profile: S.profile }) : null) || L.defaultSetupState();
}
// 관리형 홈에만 파일로 저장한다. 개발 checkout·~/maru 에는 새 파일을 만들지 않고 메모리에만 둔다.
function saveSetup(patch) {
  if (!ROOT || !S.setupState) return false;
  const next = { ...S.setupState, ...patch };
  const v = L.validateSetupState(next);
  if (!v) return false;
  if (MANAGED && !L.saveSetupState(setupFile(), v)) return false;
  S.setupState = v;
  return true;
}
const nowIso = () => new Date().toISOString();
const isExecFile = (p) => { try { const st = fs.statSync(p); fs.accessSync(p, fs.constants.X_OK); return st.isFile(); } catch { return false; } };
// 도구를 실제로 실행해 본다(install.sh 와 같은 기준). CLT 가 없을 때 /usr/bin 의 git·python3 은 설치 창을 띄우므로 실행하지 않고 '없음' 으로 본다.
async function runTool(name, args, cltOk) {
  const p = L.findInPath(name, childEnv().PATH, isExecFile);
  if (!p) return 'missing';
  if (p.startsWith('/usr/bin/') && (name === 'git' || name === 'python3') && !cltOk) return 'missing';
  const r = await exec(p, args, { timeout: 8000, cwd: os.homedir() });
  return r.code === 0 ? 'ok' : 'broken';
}
async function checkPrereqs(force) {
  const clt = (await exec('/usr/bin/xcode-select', ['-p'], { timeout: 4000, cwd: os.homedir() })).code === 0;
  const bin = await resolveClaude(force === true);
  const claudeP = bin ? exec(bin, ['--version'], { timeout: 15000, cwd: os.homedir(), env: childEnv(true) }).then((r) => (r.code === 0 ? 'ok' : 'broken')) : Promise.resolve('missing');
  const [claude, git, python3, jq, perl] = await Promise.all([claudeP, runTool('git', ['--version'], clt), runTool('python3', ['--version'], clt), runTool('jq', ['--version'], clt), runTool('perl', ['-e', 'exit 0'], clt)]);
  let auth = null;
  if (claude === 'ok') { const r = await exec(bin, ['auth', 'status'], { timeout: 10000, cwd: os.homedir(), env: childEnv(true) }); auth = L.parseAuthStatus(r.stdout); }
  let macosVersion = null; try { macosVersion = process.getSystemVersion(); } catch { /* 모름 */ }
  const list = L.modelPrereqs({ macos: process.platform === 'darwin', macosVersion, claude, auth, git, python3, jq, perl });
  return { list, ready: L.prereqsReady(list) };
}
let prereqRun = null; // 점검이 겹쳐 돌지 않게 같은 약속을 나눠 쓴다
const FAKE_CLAUDE = ['missing', 'broken'].includes(process.env.MARU_APP_SETUP_CLAUDE) ? process.env.MARU_APP_SETUP_CLAUDE : 'ok'; // 시험 전용: claude 없음·고장 화면
const FAKE_PREREQS = L.modelPrereqs({ macos: true, macosVersion: '15.2', claude: FAKE_CLAUDE, auth: { loggedIn: false }, git: 'ok', python3: 'ok', jq: FAKE_CLAUDE === 'ok' ? 'missing' : 'ok', perl: 'ok' });
const SETUP_STEPS = ['lang', 'prereq', 'home', 'connect', 'done'];
ipcMain.handle('setup:get', (e) => {
  if (!fromMain(e)) return null;
  if (SETUP_FAKE) { const st = SETUP_STEPS.includes(process.env.MARU_APP_SETUP_STEP) ? process.env.MARU_APP_SETUP_STEP : 'prereq'; return { needed: true, stage: st === 'connect' || st === 'done' ? 'connect' : 'welcome', step: st, unfinished: false, fake: true }; }
  const sg = L.setupStage({ found, state: S.setupState });
  return { needed: sg.needed, stage: sg.stage, unfinished: L.setupUnfinished({ found, state: S.setupState }) && !sg.needed, blocked: HOME_BLOCK, fake: false };
});
ipcMain.handle('setup:prereqs', async (e, force) => {
  if (!fromMain(e)) return null;
  if (SETUP_FAKE) return { list: FAKE_PREREQS, ready: false };
  try { if (force === true && prereqRun) await prereqRun.catch(() => {}); if (!prereqRun) prereqRun = checkPrereqs(force === true).finally(() => { prereqRun = null; }); return await prereqRun; } catch { return null; }
});
// ---- 첫 설정: 터미널에서 설치·로그인 ----
// 명령 문자열은 lib.js 의 setupCommand 한 곳에서 정한다(SETUP_INSTALL_CMD). 렌더러는 종류(enum)만 보낸다.
const CLAUDE_GUIDE_URL = 'https://code.claude.com/docs/en/setup';
const setupCmdDir = () => path.join(app.getPath('userData'), 'setup-cmd');
// 소유자가 나이고 심볼릭 링크가 아닌 0700 폴더를 보장한다(아니면 null)
function ensureSetupCmdDir() {
  const d = setupCmdDir();
  try {
    fs.mkdirSync(d, { recursive: true, mode: 0o700 });
    const st = fs.lstatSync(d);
    if (!st.isDirectory() || st.isSymbolicLink() || st.uid !== process.getuid()) return null;
    if ((st.mode & 0o777) !== 0o700) fs.chmodSync(d, 0o700);
    return d;
  } catch { return null; }
}
// 임시 파일 -> rename 으로 원자적으로 쓴다. 종류마다 파일 이름은 고정
function writeSetupScript(kind, text) {
  const d = ensureSetupCmdDir(); if (!d) return null;
  const f = path.join(d, kind + '.command'); const tmp = path.join(d, '.tmp-' + process.pid + '-' + Date.now());
  try {
    fs.writeFileSync(tmp, text, { mode: 0o700, flag: 'wx' });
    fs.chmodSync(tmp, 0o700); fs.renameSync(tmp, f);
    return f;
  } catch { try { fs.unlinkSync(tmp); } catch { /* 없음 */ } return null; }
}
const openTerminalApp = (file) => new Promise((resolve) => execFile('/usr/bin/open', ['-a', 'Terminal', file], { timeout: 10000 }, (err) => resolve(!err)));
let setupTermBusy = false;
// launch: 시험에서만 바꾸는 실행기(file -> Promise<boolean>)
async function setupTerminal(kind, lang, launch = openTerminalApp) {
  if (!L.SETUP_KINDS.includes(kind) || setupTermBusy || SETUP_FAKE) return { ok: false, reason: 'invalid' };
  setupTermBusy = true;
  try {
    const lg = I18N.isLang(lang) ? lang : curLang(); const t = (k, p) => I18N.t(lg, k, p);
    let bin = null;
    if (kind === 'login') { bin = await resolveClaude(); if (!bin) return { ok: false, reason: 'prereq' }; }
    const cmd = L.setupCommand(kind, bin);
    if (!cmd) return { ok: false, reason: 'prereq' };
    const r = await box({ type: 'question', title: t('setup.term.confirmTitle'), message: t(kind === 'login' ? 'setup.term.confirmLogin' : 'setup.term.confirmInstall'), detail: t('setup.term.confirmDetail', { cmd }), buttons: [t('setup.term.run'), t('setup.term.cancel')], defaultId: 1, cancelId: 1, noLink: true });
    if (r.response !== 0) return { ok: false, reason: 'cancelled' };
    const text = L.buildSetupScript({ kind, claudeBin: bin, strings: { run: t('setup.term.line', { cmd }), done: t('setup.term.done'), fail: t('setup.term.fail', { code: '{code}' }) } });
    if (!text) return { ok: false, reason: 'prereq' };
    const f = writeSetupScript(kind, text);
    if (!f) return { ok: false, reason: 'write' };
    return (await launch(f)) ? { ok: true } : { ok: false, reason: 'launch' };
  } catch { return { ok: false, reason: 'launch' }; } finally { setupTermBusy = false; }
}
ipcMain.handle('setup:terminal', (e, kind, lang) => (fromMain(e) ? setupTerminal(typeof kind === 'string' ? kind : '', lang) : { ok: false, reason: 'invalid' }));
ipcMain.handle('setup:open-guide', (e) => { if (!fromMain(e)) return false; shell.openExternal(CLAUDE_GUIDE_URL).catch(() => { /* 열기 실패는 무시 */ }); return true; });
let homeBusy = false;
// 홈 만들기: 입력(이름·언어)은 main 이 다시 검증한다. 네이티브 확인 뒤 payload 를 풀고 프로필·상태를 저장한 다음 앱을 다시 띄운다(ROOT 가 모듈 상수라서 가장 단순하고 안정적인 방법).
ipcMain.handle('setup:create-home', async (e, input) => {
  if (!fromMain(e) || SETUP_FAKE || homeBusy) return { ok: false, reason: 'invalid' };
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((k) => k !== 'name' && k !== 'lang')) return { ok: false, reason: 'invalid' };
  const name = typeof input.name === 'string' ? L.cleanName(input.name) : '';
  if (!name) return { ok: false, reason: 'name' };
  if (!I18N.isLang(input.lang)) return { ok: false, reason: 'invalid' };
  if (ROOT && !(MANAGED && S.setupState && !S.setupState.homeAt)) return { ok: false, reason: 'exists' }; // 이미 쓸 수 있는 홈이 있으면 만들지 않는다
  const lg = input.lang; const t = (k, p) => I18N.t(lg, k, p);
  homeBusy = true; let keepBusy = false;
  try {
    const home = MANAGED_HOME;
    if (HOME_BLOCK) return { ok: false, reason: HOME_BLOCK }; // 마루가 만들지 않은 ~/.maru 는 덮어쓰지 않는다
    if (!(await resolveClaude())) return { ok: false, reason: 'prereq' }; // 렌더러의 점검 결과를 믿지 않고 main 이 한 번 더 확인
    const ans = await box({ type: 'question', buttons: [t('su.home.create'), t('common.cancel')], defaultId: 1, cancelId: 1, noLink: true, message: t('su.home.confirmTitle'), detail: t('su.home.confirmDetail', { path: L.shortenPath(home, os.homedir()) }) });
    if (ans.response !== 0) return { ok: false, reason: 'cancelled' };
    const r = L.syncPayload({ payloadDir: PAYLOAD_DIR, home, lang: lg });
    if (!r.ok) return { ok: false, reason: r.reason };
    const at = nowIso();
    const pfile = path.join(home, 'data', 'profile.json'); const sfile = path.join(home, 'data', 'setup.json');
    const merged = L.mergeProfile(L.loadProfile(pfile), name, lg, at); // 기존 유효한 프로필(캘린더 설정·만든 날짜)은 지킨다
    if (!L.saveProfile(pfile, merged)) return { ok: false, reason: 'save' };
    const prev = L.loadSetupState(sfile) || L.deriveSetupState({ marker: null, profile: null }) || L.defaultSetupState();
    if (!L.saveSetupState(sfile, { ...prev, homeAt: prev.homeAt || at })) return { ok: false, reason: 'save' };
    keepBusy = true; // 앱이 다시 시작될 때까지 다른 요청을 받지 않는다
    setTimeout(() => { S.quitting = true; cleanup(); app.relaunch(); app.exit(0); }, 400);
    return { ok: true, relaunch: true };
  } finally { if (!keepBusy) homeBusy = false; }
});
ipcMain.handle('setup:connect-later', (e) => (fromMain(e) && !SETUP_FAKE && ROOT && MANAGED && S.setupState && S.setupState.connect !== 'done' ? { ok: saveSetup({ connect: 'later' }) } : { ok: false }));
ipcMain.handle('setup:finish', (e) => (fromMain(e) && !SETUP_FAKE && ROOT && MANAGED && S.setupState ? { ok: S.setupState.doneAt ? true : saveSetup({ doneAt: nowIso() }) } : { ok: false }));
// 첫 만남: 기억 파일이 0개이고 metAt·dismissedAt 이 없을 때만 배너
ipcMain.handle('meet:get', async (e) => {
  if (!fromMain(e)) return { show: false };
  if (SETUP_FAKE) return { show: false };
  if (!ROOT || !S.profile || !S.setupState) return { show: false };
  const probe = L.probeMemoryDir(memDir()); // 읽지 못한 것(링크·권한)은 "비어 있음"으로 보지 않는다
  const memories = probe === 'ok' ? await memListCache.get() : null;
  return { show: L.firstMeetingBanner({ memories, probe, state: S.setupState, profile: S.profile }) };
});
ipcMain.handle('meet:dismiss', (e) => (fromMain(e) && S.setupState ? { ok: S.setupState.dismissedAt ? true : saveSetup({ dismissedAt: nowIso() }) } : { ok: false }));
// 첫 만남 준비 판단: 비동기 사실 모으기(설정 파일·auth status)와 동기 판정(meetGate)을 나눈다. 판정은 lib.js firstMeetingGate(순수)
const claudeConfigJson = () => (process.env.CLAUDE_CONFIG_DIR && path.isAbsolute(process.env.CLAUDE_CONFIG_DIR) ? path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json') : path.join(os.homedir(), '.claude.json'));
const CLAUDE_CFG_MAX = 4 << 20; // 설정 파일 읽기 상한(넘으면 모름). readRegular 는 O_NOFOLLOW 로 연다
// -> { onboarded: true|false|null, loggedIn: true|false|null }. 파일이 없으면 모름(null): 셸 프로필에만 CLAUDE_CONFIG_DIR 가 있어 엉뚱한 파일을 볼 수 있다. auth status 는 onboarded 가 true 가 아닐 때만 부른다
async function meetFacts() {
  const cfg = readRegular(claudeConfigJson(), CLAUDE_CFG_MAX, false);
  const onboarded = !cfg || cfg.truncated ? null : L.parseOnboarded(cfg.text);
  let loggedIn = null;
  if (onboarded !== true) {
    const bin = await resolveClaude();
    if (bin) { const r = await exec(bin, ['auth', 'status'], { timeout: 10000, cwd: os.homedir(), env: childEnv(true) }); const a = L.parseAuthStatus(r.stdout); loggedIn = a ? a.loggedIn : null; }
  }
  return { onboarded, loggedIn };
}
// 동기 판정: 호출한 시점의 작업 공간·터미널 상태를 그대로 본다(await 가 끼지 않는다). term: 사실을 모으기 전에 잡아 둔 pty 객체
function meetGate(id, w, term, facts) {
  if (wsOf(id) !== w || w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  if (!term || w.term !== term) return { ok: false, reason: 'no-term' };
  return L.firstMeetingGate({ hasTerm: true, procName: termProc(w), bracketed: w.bracketed === true, awaitClaude: w.awaitClaude === true, claudeUp: claudeUpNow(w), quietMs: Date.now() - (w.lastOutputAt || 0), onboarded: facts.onboarded, hookState: !!readAgentState(w), loggedIn: facts.loggedIn });
}
// 출력이 막 있었던 것(quiet)만 걸렸으면 350ms 간격으로 최대 3번 다시 본다(터미널 상태·term 신원은 매번 다시 읽는다). meetBusy 는 그동안 유지된다
async function meetGateWait(id, w, term, facts) {
  let g = meetGate(id, w, term, facts);
  for (let i = 0; i < 3 && !g.ok && g.reason === 'not-ready' && g.why === 'quiet'; i++) { await delay(350); g = meetGate(id, w, term, facts); }
  return g;
}
let meetBusy = false; // 확인 창·검사가 진행 중이면 두 번째 요청은 무시(더블 클릭으로 확인 창·붙여넣기가 둘 되지 않게)
// 시작/다시 하기: 스킬 "설치 요청" 과 같은 보호(활성 마루 작업 공간만, 붙여넣기 준비, 네이티브 확인, Enter 는 보내지 않음). 고정 문장 /first-meeting 만 쓴다.
ipcMain.handle('meet:start', async (e, id) => {
  const w = wsFrom(e, id);
  if (!w || !ROOT) return { ok: false, reason: 'invalid' };
  if (w.id !== S.activeId) return { ok: false, reason: 'inactive' };
  if (!isMaruWs(w)) return { ok: false, reason: 'not-maru' };
  if (meetBusy) return { ok: false, reason: 'busy' };
  meetBusy = true;
  try {
    const text = L.FIRST_MEETING_TEXT;
    const paste = L.firstMeetingPaste(text); // 고정 문장일 때만(일반 퀘스트 필터는 '/' 로 시작하는 문장을 거부한다)
    if (!paste) return { ok: false, reason: 'invalid' };
    const term0 = w.term;
    const f0 = await meetFacts();
    const g0 = await meetGateWait(id, w, term0, f0); // 첫 설정(테마·로그인) 화면에는 입력줄이 없다: 준비가 확인될 때만 확인 창을 띄운다
    if (!g0.ok) return { ok: false, reason: g0.reason, why: g0.why };
    if (!(await confirmBox(tr('meet.confirm.title'), tr('meet.confirm.detail', { text }), tr('meet.start')))) return { ok: false, reason: 'cancel' };
    const facts = await meetFacts(); // 비동기 일은 여기까지. 아래 판정과 쓰기 사이에는 await 가 없다
    const g = await meetGateWait(id, w, term0, facts); // 성공하면 바로 아래 쓰기까지 await 가 없다
    if (!g.ok) return { ok: false, reason: g.reason, why: g.why };
    markIn(w, 'meet'); w.term.write(paste); w.draft = true; // Enter 는 보내지 않는다
    if (S.setupState && !S.setupState.metAt) saveSetup({ metAt: nowIso() });
    return { ok: true };
  } finally { meetBusy = false; }
});
ipcMain.handle('profile:get', (e) => (fromMain(e) ? {
  cols: DEV_COLS, colsStore: !SMOKE && !TEST_UI && !TEST_FX && !DEV_COLS, uiUnsorted: !app.isPackaged && process.env.MARU_APP_UNSORTED === 'open', uiDoneOpen: !app.isPackaged && process.env.MARU_APP_DONE === 'open', uiDay: FAKE_DAY ? fakeDayStr(FAKE_DAY_OFF) : null, uiDayOpen: FAKE_DAY && !app.isPackaged && process.env.MARU_APP_DAY_OPEN === '1',
  homeNotice: S.homeNotice, managed: MANAGED, profile: SETUP_FAKE ? null : S.profile, defaultLang: SETUP_FAKE && I18N.isLang(process.env.MARU_APP_LANG) ? process.env.MARU_APP_LANG : L.defaultLang(app.getLocale()), version: VERSION, uiOpen: TEST_UI, uiLang: !app.isPackaged && (TEST_UI === 'memory' || TEST_UI === 'memgraph') && I18N.isLang(process.env.MARU_APP_LANG) ? process.env.MARU_APP_LANG : null, uiLangSwitch: !app.isPackaged && TEST_UI === 'memgraph' && I18N.isLang(process.env.MARU_APP_LANGSWITCH) ? process.env.MARU_APP_LANGSWITCH : null, uiMemZoom: !app.isPackaged && TEST_UI === 'memgraph' && Number(process.env.MARU_APP_MEMZOOM) >= 0.5 && Number(process.env.MARU_APP_MEMZOOM) <= 6 ? Number(process.env.MARU_APP_MEMZOOM) : 0, uiMemSel: !app.isPackaged && TEST_UI === 'memgraph' && process.env.MARU_APP_MEMSEL === '1', uiMemHover: !app.isPackaged && TEST_UI === 'memgraph' && process.env.MARU_APP_MEMHOVER === '1',
} : null));
// patch: { name?: string, lang?: 'ko'|'en' } 만 허용. 이름은 main 이 다시 정리·검증한다. 첫 저장에는 name 이 필요하다.
// @MX:ANCHOR [shell-profile-save] 이름과 언어만 받아 프로필을 검증해 저장한다
// @MX:SPEC docs/specs/app-shell.md
ipcMain.handle('profile:set', (e, patch) => {
  if (!fromMain(e) || !patch || typeof patch !== 'object' || Array.isArray(patch)) return { ok: false, reason: 'invalid' };
  if (Object.keys(patch).some((k) => k !== 'name' && k !== 'lang')) return { ok: false, reason: 'invalid' };
  let name = S.profile ? S.profile.name : '';
  let lang = S.profile ? S.profile.lang : L.defaultLang(app.getLocale());
  if ('name' in patch) name = typeof patch.name === 'string' ? L.cleanName(patch.name) : '';
  if ('lang' in patch) { if (!I18N.isLang(patch.lang)) return { ok: false, reason: 'invalid' }; lang = patch.lang; }
  if (!name) return { ok: false, reason: 'name' };
  if (!ROOT) return { ok: false, reason: 'save' };
  const next = { ...(S.profile && typeof S.profile.resumeSessions === 'boolean' ? { resumeSessions: S.profile.resumeSessions } : {}), ...(S.profile && typeof S.profile.wsPreview === 'boolean' ? { wsPreview: S.profile.wsPreview } : {}), name, lang, calendar: S.profile ? S.profile.calendar : false, createdAt: S.profile ? S.profile.createdAt : new Date().toISOString() };
  if (!L.saveProfile(profilePath(), next)) return { ok: false, reason: 'save' };
  const langChanged = !!S.profile && S.profile.lang !== lang;
  S.profile = next; buildMenu(); refreshTray(true);
  let claudeMd = null; // 관리형 홈에서 언어가 바뀌면 CLAUDE.md 만 다시 쓴다(새 세션부터 적용)
  if (langChanged && MANAGED) claudeMd = L.syncClaudeMd({ payloadDir: PAYLOAD_DIR, home: ROOT, lang }).ok ? 'synced' : 'failed';
  return { ok: true, profile: S.profile, claudeMd };
});
ipcMain.handle('calendar:set', async (e, on) => {
  if (!fromMain(e) || typeof on !== 'boolean' || !S.profile || !ROOT) return { ok: false };
  const next = { ...S.profile, calendar: on };
  if (!L.saveProfile(profilePath(), next)) return { ok: false };
  S.profile = next;
  await readCalendar();
  return { ok: true };
});
ipcMain.handle('autochild:set', (e, on) => { // 마루가 여는 하위 세션: 연 적 있는 폴더는 확인 없이 열기. 앱 소유 파일 child-approved.json 의 auto(파일이 없으면 켜짐)
  if (!fromMain(e) || typeof on !== 'boolean') return { ok: false };
  setApproved({ auto: on }); wsChanged(false);
  return { ok: true };
});
// 설정 화면의 연 적 있는 폴더 목록: 렌더러는 경로가 아니라 main 이 만든 임의 id 로 빼기를 요청한다
// @MX:ANCHOR [child-dirs-ipc] 설정 화면의 폴더 목록, 빼기, 비우기 IPC
// @MX:SPEC docs/specs/child-sessions.md
ipcMain.handle('childdirs:list', (e) => (fromMain(e) ? { ok: true, dirs: [...S.approved.list].reverse().map((x) => ({ id: dirIdOf(x.real), path: x.real, at: x.at })) } : { ok: false }));
ipcMain.handle('childdirs:remove', (e, id) => {
  if (!fromMain(e)) return { ok: false };
  const real = dirRealOfId(id); if (!real) return { ok: false };
  setApproved({ list: L.approvedRemove(S.approved.list, real) }); dirIds.delete(real); wsChanged(false);
  return { ok: true };
});
ipcMain.handle('childdirs:clear', (e) => {
  if (!fromMain(e)) return { ok: false };
  setApproved({ list: [] }); dirIds.clear(); wsChanged(false);
  return { ok: true };
});
// 하위 세션 줄의 메뉴 "이 폴더는 열 때마다 확인": 렌더러는 작업 공간 id 만 준다. 폴더는 main 이 그 작업 공간에서 직접 구한 실제 경로(활성 여부와 무관). 목록에서 빼는 것과 같다
ipcMain.handle('child:forget-dir', (e, id) => {
  const w = wsFrom(e, id);
  if (!w || !w.parentId || w.origin !== 'child' || w.fx) return { ok: false };
  const reals = new Set([approvalReal(w.cwd), typeof w.cwdReal === 'string' ? w.cwdReal.normalize('NFC') : null].filter((r) => typeof r === 'string' && L.validAbsDir(r)));
  if (reals.size === 0) return { ok: false };
  let list = S.approved.list;
  for (const r of reals) { list = L.approvedRemove(list, r); dirIds.delete(r); }
  setApproved({ list }); wsChanged(false);
  return { ok: true };
});
ipcMain.handle('resume:set', (e, on) => { // 다시 열 때 세션 이어 가기. profile.json 의 선택 항목 resumeSessions(없으면 켜짐)
  if (!fromMain(e) || typeof on !== 'boolean' || !S.profile || !ROOT) return { ok: false };
  const next = { ...S.profile, resumeSessions: on };
  if (!L.saveProfile(profilePath(), next)) return { ok: false };
  S.profile = next;
  if (!on) pastForget();
  if (!on) for (const w of wsOrder()) { w.claudeSid = null; w.claudeSidAt = null; w.prevSid = null; } // 끄면 저장된 세션도 지운다(다음 저장에서 파일에서 빠진다)
  saveWsLater();
  return { ok: true };
});
ipcMain.handle('wspv:set', (e, on) => { // 작업 공간 목록에 마지막 말 보이기. profile.json 의 선택 항목 wsPreview(없으면 켜짐)
  if (!fromMain(e) || typeof on !== 'boolean' || !S.profile || !ROOT) return { ok: false };
  const next = { ...S.profile, wsPreview: on };
  if (!L.saveProfile(profilePath(), next)) return { ok: false };
  S.profile = next; wsChanged(false);
  return { ok: true };
});
ipcMain.handle('settings:get', async (e, recheckCalendar) => (fromMain(e) ? { rows: await settingsRows(recheckCalendar === true) } : null));
ipcMain.handle('settings:open-pane', (e, key) => fromMain(e) && openSettingsPane(key));
ipcMain.handle('settings:copy-login', async (e) => { if (!fromMain(e)) return false; const bin = await resolveClaude(); clipboard.writeText(L.setupCommand('login', bin) || 'claude auth login'); return true; }); // 찾은 절대 경로가 있으면 그것으로(PATH 에 없어도 붙여넣어 돌게)
ipcMain.handle('hooks:preview', (e) => (fromMain(e) ? previewInstall() : { ok: false, reason: 'invalid' }));
ipcMain.handle('hooks:install', (e) => (fromMain(e) ? runInstall() : { ok: false, reason: 'invalid' }));
ipcMain.handle('update:check', (e) => (fromMain(e) ? checkUpdates(true) : null)); // 사용자가 업그레이드를 눌렀을 때만 저장소 fetch
ipcMain.handle('update:notice', (e) => { if (!fromMain(e)) return null; const n = S.finishNotice; S.finishNotice = null; return n; });
ipcMain.handle('update:download', async (e) => {
  if (!fromMain(e) || upd.busy || upd.view.status !== 'available' || !upd.raw || !S.updater || typeof S.updater.downloadAndVerify !== 'function') return { ok: false };
  upd.busy = true; upd.dmgPath = null;
  let last = -1;
  try {
    const r = await S.updater.downloadAndVerify(upd.raw, (p) => {
      const pct = Math.max(0, Math.min(100, Math.round((Number(p) || 0) * 100)));
      if (pct !== last && S.win && !S.win.isDestroyed()) { last = pct; S.win.webContents.send('update:progress', pct); }
    });
    if (!r || typeof r.dmgPath !== 'string' || !path.isAbsolute(r.dmgPath)) throw new Error('invalid result');
    upd.dmgPath = r.dmgPath;
    return { ok: true };
  } catch (err) { return { ok: false, message: errText(err) }; } finally { upd.busy = false; }
});
ipcMain.handle('update:install', async (e) => {
  if (!fromMain(e) || upd.busy || !upd.dmgPath || !S.updater || typeof S.updater.installAndRelaunch !== 'function') return { ok: false };
  upd.busy = true;
  try { await S.updater.installAndRelaunch(upd.dmgPath, { beforeQuit: () => { S.quitting = true; } }); return { ok: true }; } catch (err) { return { ok: false, message: errText(err) }; } finally { upd.busy = false; }
});
ipcMain.handle('update:pull', async (e) => {
  if (!fromMain(e) || upd.busy || !ROOT || !upd.view.repoBehind || !S.updater || typeof S.updater.pullRepo !== 'function') return { ok: false };
  upd.busy = true;
  try {
    const r = await S.updater.pullRepo(ROOT);
    return { ok: !!(r && r.ok), message: L.cleanBlock(r && typeof r.message === 'string' ? r.message : '', 400).split('\n')[0].slice(0, 200) };
  } catch (err) { return { ok: false, message: errText(err) }; } finally { upd.busy = false; }
});
ipcMain.on('app:rendered', (e) => {
  if (!fromMain(e)) return;
  if (S.refreshed) S.rendered = true;
  if (SMOKE) checkSmoke();
});

// ---- mermaid 격리 프레임용 주소 체계(§31) ----
// 불투명 출처의 프레임은 file:// 하위 자원을 싣지 못해, 전용 체계로 고정된 세 파일만 내준다. 권한은 standard·secure 뿐이다(fetch·CORS·CSP 우회·스트림 없음).
protocol.registerSchemesAsPrivileged([{ scheme: 'maru-mm', privileges: { standard: true, secure: true } }]);
// 키(Lib.mermaidFrameKey 의 결과) -> 고정 파일과 형. 요청 주소로 경로를 이어 붙이지 않는다
const MM_FRAME_FILES = {
  'index.html': { file: path.join(__dirname, 'renderer', 'mermaid-frame.html'), type: 'text/html; charset=utf-8', csp: true },
  'mermaid-frame.js': { file: path.join(__dirname, 'renderer', 'mermaid-frame.js'), type: 'text/javascript; charset=utf-8', csp: false },
  'vendor/mermaid.min.js': { file: path.join(__dirname, 'renderer', 'vendor', 'mermaid.min.js'), type: 'text/javascript; charset=utf-8', csp: false },
};
async function handleMermaidFrame(request) {
  if (request.method !== 'GET') return new Response('', { status: 405, headers: { Allow: 'GET' } });
  const key = L.mermaidFrameKey(request.url);
  const ent = key ? MM_FRAME_FILES[key] : null;
  if (!ent) return new Response('', { status: 404 });
  try {
    const body = await fs.promises.readFile(ent.file);
    const headers = { 'Content-Type': ent.type, 'X-Content-Type-Options': 'nosniff' };
    if (ent.csp) headers['Content-Security-Policy'] = L.MERMAID_FRAME_CSP;
    return new Response(body, { status: 200, headers });
  } catch { return new Response('', { status: 404 }); }
}
// ---- 창 ----
const DEV_SIZE = !app.isPackaged && /^(\d{3,4})x(\d{3,4})$/.exec(process.env.MARU_APP_WINSIZE || ''); // 시험 전용: 화면 크기(예: 900x560)
const DEV_COLS = app.isPackaged ? null : L.parseColsEnv(process.env.MARU_APP_COLS); // 시험 전용: 시작 때 좌우 패널 너비(저장하지 않음). 패키징 빌드에서는 무시
const DEV_W = DEV_SIZE ? Number(DEV_SIZE[1]) : 0; const DEV_H = DEV_SIZE ? Number(DEV_SIZE[2]) : 0;
// 창 바탕색: style.css :root 의 --bg 와 같아야 한다(app/test.js 가 같은지 검사한다)
// @MX:ANCHOR [ui-win-bg] 창 바탕색(--bg 와 같아야 한다)
// @MX:SPEC docs/specs/ui-theme.md
// @MX:WARN 이 값을 style.css 의 --bg 와 따로 바꾸지 않는다
// @MX:REASON 어긋나면 창을 열 때 바탕이 번쩍인다(시험이 비교한다)
const WIN_BG = '#0B0B0C';
// @MX:ANCHOR [shell-window] 창과 보안 옵션을 만들고 렌더러를 복구한다(닫기는 숨기기)
// @MX:SPEC docs/specs/app-shell.md
function createWindow() {
  S.win = new BrowserWindow({
    width: DEV_W || 1440, height: DEV_H || 900, minWidth: 900, minHeight: 560,
    backgroundColor: WIN_BG, title: tr('app.title'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      webSecurity: true, spellcheck: false,
    },
  });
  S.win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  S.win.webContents.on('will-navigate', (e) => e.preventDefault());
  S.win.webContents.on('will-redirect', (e) => e.preventDefault());
  // 하위 프레임(mermaid 그림 프레임)의 이동: 정확히 전용 주소일 때만 허용한다. 최상위 프레임은 위 will-navigate 가 맡는다
  S.win.webContents.on('will-frame-navigate', (e) => { if (e.isMainFrame) return; if (e.url !== 'maru-mm://frame/index.html') e.preventDefault(); });
  S.win.webContents.on('will-attach-webview', (e) => e.preventDefault());
  S.win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // 화면(렌더러) 복구: pty 는 main 에 그대로 있으므로 다시 불러오기만 하면 된다. 다시 붙을 때 작업 공간 목록을 렌더러가 새로 요청하고,
  // 붙여넣기 모드(bracketed)는 main 이 가진 값을 쓴다. 1분에 3번을 넘게 죽으면 더는 자동으로 다시 불러오지 않는다.
  S.win.webContents.on('render-process-gone', (_e, d) => {
    if (!d || d.reason === 'clean-exit' || S.quitting) return;
    const now = Date.now(); S.reloads = S.reloads.filter((t) => now - t < 60000);
    if (S.reloads.length >= 3) return;
    S.reloads.push(now);
    try { if (S.win && !S.win.isDestroyed()) S.win.webContents.reload(); } catch { /* 무시 */ }
  });
  S.win.webContents.on('unresponsive', async () => {
    if (S.hangAsking || S.quitting) return;
    S.hangAsking = true;
    try {
      const ans = await box({ type: 'warning', buttons: [tr('dlg.hang.reload'), tr('dlg.hang.wait')], defaultId: 0, cancelId: 1, noLink: true, message: tr('dlg.hang.title'), detail: tr('dlg.hang.detail') });
      if (ans.response === 0 && S.win && !S.win.isDestroyed()) S.win.webContents.forcefullyCrashRenderer();
    } finally { S.hangAsking = false; }
  });
  // 닫기(빨간 버튼·⌘W)는 숨기기만 한다. pty 는 계속 돈다. 실제 종료는 ⌘Q·트레이 "종료"(before-quit)에서.
  S.win.on('close', (e) => { if (!S.quitting) { e.preventDefault(); S.win.hide(); } });
  S.win.on('focus', clearUnread); // 창이 다시 포커스를 받으면 활성 작업 공간의 안 읽음을 끈다
  for (const ev of ['show', 'hide', 'minimize', 'restore']) S.win.on(ev, () => { try { askPoll(); } catch { /* 무시 */ } }); // 창이 숨거나 최소화되면 질문 카드의 askon 을 바로 지운다
  S.win.on('closed', () => { S.win = null; });
}

app.whenReady().then(() => {
  if (TEST_FX && !(found && found.source === 'env')) { console.error('MARU_APP_FX 에는 시험용 저장소(MARU_HOME)가 필요합니다'); app.exit(1); return; }
  S.profile = ROOT ? L.loadProfile(profilePath()) : null;
  loadSetup();
  buildMenu();
  session.defaultSession.protocol.handle('maru-mm', handleMermaidFrame); // 창은 기본 세션을 쓴다
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.on('will-download', (e) => e.preventDefault());
  cleanOldStateFiles();
  askKeyPair(); // 질문 카드 답의 서명 키 쌍: 시작할 때 만들어 메모리에만 둔다
  initWorkspaces();
  if (PERSIST) loadChildStores(); // 하위 세션 통로가 꺼져 있어도 앱 소유 파일은 한 번 읽는다(읽기 전에는 setApproved 가 파일을 쓰지 않는다)
  startChildChannel(); // 요청 폴더 감시·보고 읽기(저장소가 있고 저장 모드일 때만)
  createWindow();
  createTray();
  refresh();
  setInterval(refresh, REFRESH_MS).unref();
  if (!(SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK)) setInterval(memWatch, L.MEM_TOAST_POLL_MS).unref(); // 기억 알림: 시험 실행에서는 실제 기억 폴더를 보지 않는다
  refreshSquads(); setInterval(refreshSquads, 60000).unref(); // 스쿼드 목록은 시작 때와 60초마다(1초 폴링에 넣지 않는다)
  // 훅이 쓰는 상태 파일은 이벤트가 없으므로 1초마다 읽어 트레이를 갱신한다
  setInterval(() => {
    if (TEST_FX) for (const w of wsOrder()) if (w.term) writeFxState(w);
    for (const w of wsOrder()) if (w.unavailable && dirOk(w.cwd)) { w.unavailable = false; wsChanged(false); } // 디스크가 다시 연결됨
    askPoll(); // 질문 카드: askon 유지(10초마다 mtime)와 질문 요청 읽기
    trackUnread();
    trackRc();
    refreshTray();
  }, 1000).unref();
  if (!SMOKE && !FAKE_PROJ) { readCalendar(); setInterval(readCalendar, 15 * 60 * 1000).unref(); } // 스모크에서는 캘린더를 읽지 않는다
  if (!SMOKE) { finishPendingInstall().then(() => checkUpdates(true)); setInterval(() => checkUpdates(true), 6 * 3600 * 1000).unref(); }
  if (!(SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK)) setInterval(cleanOldPastes, 6 * 3600 * 1000).unref(); // 보낸 이미지 파일: 24시간 넘은 것을 6시간마다 지운다
  if (SMOKE) setTimeout(() => { console.error('SMOKE FAIL: 15초 초과 (pty-output/rendered 미충족)'); app.exit(1); }, 15000);
});
// 시스템 종료·재시작·로그아웃: 확인 창으로 막지 않는다. 이 신호 뒤에 오는 before-quit 은 확인된 것으로 취급한다.
app.whenReady().then(() => {
  powerMonitor.on('shutdown', () => { S.quitting = true; cleanup(); });
  powerMonitor.on('lock-screen', () => { S.screenLocked = true; try { askPoll(); } catch { /* 무시 */ } }); // 화면이 잠기면 사용자가 카드를 볼 수 없다: askon 을 지운다
  powerMonitor.on('unlock-screen', () => { S.screenLocked = false; try { askPoll(); } catch { /* 무시 */ } });
});
app.on('activate', showWindow); // Dock 아이콘 클릭
app.on('before-quit', (e) => {
  if (S.quitting) return;
  if (!(!app.isPackaged && (SMOKE || TEST_FX)) && attention().length) { e.preventDefault(); confirmQuit(); return; }
  S.quitting = true; cleanup();
});
app.on('will-quit', cleanup);
app.on('window-all-closed', () => { if (S.quitting) { cleanup(); app.quit(); } }); // 창만 닫힌 것은 종료가 아니다
