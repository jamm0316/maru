'use strict';
// @MX:NOTE 예약 실행(예약기): 1분 타이머, 대기열, 실행기 실행, 등록 요청과 확인 창, 화면용 IPC
// @MX:SPEC docs/specs/schedules.md
// 판정(정의 검사, 승인 해시, 놓침 계산, 대기열, 실행 기록 파싱)은 lib/schedules.js 에 있고 여기는 파일·프로세스·IPC 만 맡는다.
const { app, ipcMain, shell, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { spawn } = require('child_process');
const L = require('../lib');
// 다른 파일이 쓰는 이름. 다른 조각을 읽기 전에 내보낸다(순환)
Object.assign(module.exports, {
  startScheduler, current, resignReports, viewItems, offerRoutine, scheduleCount, routineList, removeRoutine, touchRoutines, closeRoutineConsent
});
const ST = require('./state');
const { S, ROOT, TEST_UI, PERSIST } = ST;

const FAKE = !app.isPackaged && ['sched', 'schedcard', 'schedconsent', 'schededit', 'schededit-err', 'schedbrief', 'schedbrief-edit', 'schedbrief-consent'].includes(TEST_UI); // 시험 전용: 지어낸 예약(디스크를 읽지 않는다)
const channelOn = () => PERSIST && !!ROOT && !TEST_UI;
const uid = () => process.getuid();
const rand = () => crypto.randomBytes(6).toString('hex');
const TICK_MS = 60 * 1000;
const REQ_SCAN_MS = 2000;
const CONSENT_MS = 10 * 60 * 1000;
const FEEDBACK_MAX = 500;

// ---- 파일 위치 ----
const dataDir = () => path.join(ROOT, 'data');
const storeFile = () => path.join(dataDir(), 'schedules.json');
// 실행 기록 폴더: 회사 칸 예약은 그 회사 data 에 쓰이므로(실행기의 MARU_DATA) 거기서 읽는다. 회사를 못 찾으면 개인 쪽(빈 폴더)
const idSpace = new Map(); // id -> 칸(entries() 가 갱신)
function runsBase(id) {
  const sp = idSpace.get(id);
  if (sp && sp !== 'me') { try { const r = require('./spaces').envForSpace(sp); if (r.ok && r.env.MARU_DATA) return r.env.MARU_DATA; } catch { /* 개인 쪽으로 */ } }
  return dataDir();
}
const runsDir = (id) => path.join(runsBase(id), 'schedule-runs', id); // id 는 L.SCHED_ID_RE 를 통과한 값만 넣는다
const reqDir = () => path.join(dataDir(), 'state', 'app', 'schedule-requests');
const approvedFile = () => path.join(app.getPath('userData'), 'schedule-approved.json'); // 승인 해시: 저장소 밖
const stateFile = () => path.join(app.getPath('userData'), 'schedule-state.json'); // 타이머 커서와 읽은 시각

function readJson(file, max) {
  const r = L.readRegular(file, max, false);
  if (!r || r.truncated) return null;
  try { return JSON.parse(r.text); } catch { return null; }
}
// -> { ok, paused, schedules }. 파일이 없으면 빈 저장소, 깨졌으면 ok: false(덮어쓰지 않는다)
function loadStore() {
  let present = true; try { fs.lstatSync(storeFile()); } catch { present = false; }
  if (!present) return { ok: true, paused: false, schedules: [] };
  const r = L.readRegular(storeFile(), L.SCHED_STORE_MAX_BYTES, false);
  return r && !r.truncated ? L.schedParseStore(r.text) : { ok: false };
}
const saveStore = (st) => L.writeJsonAtomic(storeFile(), { version: 1, paused: st.paused, schedules: st.schedules }, 'schedules');
function loadHashes() {
  const o = readJson(approvedFile(), 64 * 1024);
  return o && o.version === 1 && o.hashes && typeof o.hashes === 'object' ? o.hashes : {};
}
const saveHashes = (hashes) => L.writeJsonAtomic(approvedFile(), { version: 1, hashes }, 'schedule-approved');
let appState = null; // { version, cursors, read }
function state() {
  if (!appState) {
    const o = readJson(stateFile(), 64 * 1024);
    appState = { version: 1, cursors: o && o.cursors && typeof o.cursors === 'object' ? o.cursors : {}, read: o && o.read && typeof o.read === 'object' ? o.read : {} };
  }
  return appState;
}
const saveState = () => L.writeJsonAtomic(stateFile(), state(), 'schedule-state');
const entries = (store) => {
  const list = store.ok ? L.schedEntries(store.schedules, loadHashes()) : [];
  for (const e of list) idSpace.set(e.id, L.schedSpaceOf(e.raw));
  return list;
};
const entryOf = (id) => (typeof id === 'string' && L.SCHED_ID_RE.test(id) ? entries(loadStore()).find((e) => e.id === id) || null : null);

// ---- 실행 기록 읽기(폴더 수정 시각이 같으면 앞에서 읽은 것) ----
const runCache = new Map(); // id -> { stamp, runs }
function runsOf(id) {
  let stamp = 0; try { stamp = fs.statSync(runsDir(id)).mtimeMs; } catch { return []; }
  const c = runCache.get(id);
  if (c && c.stamp === stamp) return c.runs;
  const runs = L.schedReadRuns(runsDir(id), fs);
  runCache.set(id, { stamp, runs });
  return runs;
}
function writeRecord(id, record) {
  const name = L.schedWriteRun(runsDir(id), record, Date.parse(record.due || record.ended), fs, rand());
  runCache.delete(id);
  if (name) appWritten.add(id + '/' + name);
  changed();
}
const appWritten = new Set(); // 앱이 쓴 기록(실행기가 기록을 남겼는지 볼 때 뺀다)
function changed() { if (S.win && !S.win.isDestroyed()) S.win.webContents.send('schedules:changed'); }
function note(kind, params) { if (S.win && !S.win.isDestroyed()) S.win.webContents.send('schedules:note', { kind, ...(params || {}) }); }

// ---- 채팅 보고(R20): 실행이 끝나면 결과를 마루의 보고 폴더에 서명해 남긴다. 자동 깨움(child R26)이 마루의 턴을 열어 채팅으로 전한다 ----
// routine 은 예외다: 실행이 없으므로 모델 턴을 여는 길을 타지 않고 앱 알림(notices.routineDue)으로만 알린다
let pendReports = []; // 보낼 마루(키가 있는 pty)가 없을 때 들고 있는 보고 [{ id, title, text }]. 앱을 끄면 사라진다(결과는 예약 화면에 남는다)
const keyOk = (w) => !!w && !w.fx && L.maruEligible(w) && typeof w.reqKey === 'string' && /^[0-9a-f]{64}$/.test(w.reqKey);
function writeReport(w, r) {
  const dir = path.join(ST.STATE_DIR(w.space), 'reports', w.id); let at = Date.now(); let f = '';
  const from = L.schedReportFrom(r.id); if (!from) return true; // 버린다
  try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); } catch { /* 아래 쓰기가 실패한다 */ }
  for (let k = 0; k < 5; k++, at++) { f = path.join(dir, at + '-' + from + '.json'); if (!fs.existsSync(f)) break; } // 같은 밀리초의 다른 보고를 덮어쓰지 않는다
  const body = L.schedReportBody(w.reqKey, r.id, r.title, at, r.text);
  if (!body) return true;
  const tmp = f + '.tmp' + rand();
  try { fs.writeFileSync(tmp, JSON.stringify(body), { mode: 0o600, flag: 'wx' }); if (!fs.existsSync(f)) fs.renameSync(tmp, f); else fs.unlinkSync(tmp); return true; } catch { try { fs.unlinkSync(tmp); } catch { /* 없음 */ } return false; }
}
// 마루 pty 가 새 키로 다시 뜨면(R20) 아직 안 읽은 예약 보고를 새 키로 다시 서명한다(옛 키 서명은 마루가 믿지 않아 보고가 빠진다)
function resignReports(w) {
  if (!keyOk(w) || !channelOn()) return;
  const dir = path.join(ST.STATE_DIR(w.space), 'reports', w.id);
  let names = []; try { names = fs.readdirSync(dir).filter((n) => /^\d{13}-sched-[a-z0-9-]{1,32}\.json$/.test(n)); } catch { return; }
  for (const n of names) {
    const f = path.join(dir, n);
    try {
      const st = fs.lstatSync(f); if (!st.isFile() || st.uid !== uid() || st.size > L.REPORT_MAX_BYTES) continue;
      const o = JSON.parse(fs.readFileSync(f, 'utf8'));
      const id = typeof o.from === 'string' ? o.from.slice(6) : '';
      const body = o && o.sched && typeof o.sched.title === 'string' ? L.schedReportBody(w.reqKey, id, o.sched.title, o.at, o.text) : null;
      if (!body) continue;
      const tmp = f + '.tmp' + rand();
      fs.writeFileSync(tmp, JSON.stringify(body), { mode: 0o600, flag: 'wx' }); fs.renameSync(tmp, f);
    } catch { /* 다음 보고 */ }
  }
}
function flushReports() {
  if (!pendReports.length || !channelOn()) return;
  const left = [];
  for (const r of pendReports) { // 보고는 그 예약이 도는 칸의 마루로 간다(회사 칸 결과가 개인 채팅에 나오지 않는다)
    const w = L.schedReportTarget(S.activeId ? ST.wsOf(S.activeId) : null, ST.wsOrder(), (id) => ST.wsOf(id), keyOk, r.space);
    if (!w || !writeReport(w, r)) left.push(r); // 그 칸의 마루가 뜨면 다음 타이머(1분)에 보낸다
  }
  pendReports = left;
}
function chatReport(id, def, text) {
  if (!text || !channelOn() || (def && def.kind === 'routine')) return;
  pendReports = L.schedReportQueue(pendReports, { id, title: (def && def.title) || id, text, space: L.schedSpaceOf(def) });
  flushReports();
}
// 실행 하나의 보고: 이 실행이 남긴 가장 새 기록을 글로 옮긴다
function reportRun(id, def, startedAt) {
  try {
    const run = runsOf(id).find((r) => r.at >= startedAt - 5000);
    if (run) chatReport(id, def, L.schedReportText(def, run, require('./workspaces').curLang()));
  } catch { /* 보고가 실패해도 실행 기록은 남아 있다 */ }
}

// ---- 대기열과 실행기 ----
let queue = L.schedQueueNew();
let job = null; // 돌고 있는 실행: { id, due, child, timer }
function request(id, due) {
  const r = L.schedEnqueue(queue, { id, due });
  queue = r.q;
  if (r.result === 'skipped') { writeRecord(id, L.schedRecord('skipped', due, Date.now())); return; }
  if (r.result === 'start') startJob(queue.running);
  changed();
}
function advance() {
  job = null;
  const r = L.schedAdvance(queue);
  queue = r.q;
  if (r.job) startJob(r.job);
  changed();
}
function runNames(id) { try { return new Set(fs.readdirSync(runsDir(id))); } catch { return new Set(); } }
async function startJob(next) {
  const { id, due } = next;
  const mine = { id, due, child: null, timer: null };
  job = mine;
  let done = false; // 이 실행의 마무리(advance)는 한 번만
  let ran = false; let def = null; // ran: 실행기를 띄웠다. def: 보고에 쓸 제목·종류(시작 때의 정의)
  const startedAt = Date.now();
  const fail = (status, errors) => { // 마무리: 기록을 남기고 대기열을 넘긴다. 기록이 실패해도 대기열은 풀린다
    if (done) return;
    done = true;
    clearTimeout(mine.timer);
    try {
      if (status) writeRecord(id, L.schedRecord(status, due, Date.now(), startedAt, errors));
      if (status || ran) reportRun(id, def || { title: id }, startedAt); // R20: 돌았거나 실패를 기록한 실행은 모두 채팅으로 보고한다
    } finally { advance(); }
  };
  try {
    // 익힌 절차 알림(R76): 실행기도 claude 도 띄우지 않는다. 기록을 남기고 앱 알림으로 알리기만 한다
    const rs = loadStore();
    const r0 = entries(rs).find((x) => x.id === id);
    if (r0 && r0.def && r0.def.kind === 'routine') {
      def = { title: r0.def.title, kind: 'routine', space: L.schedSpaceOf(r0.def), skill: r0.def.skill };
      const ok = !S.quitting && !rs.paused && r0.ready && r0.raw.enabled && !holdOf(r0.def);
      fail(ok ? 'ok' : null);
      if (ok) require('./notices').routineDue(id, r0.def, false);
      return;
    }
    const claude = await SYS.resolveClaude();
    // 기다리는 동안 파일이 바뀌었을 수 있다: 시작 직전에 승인·멈춤·꺼짐을 다시 본다
    const store = loadStore();
    const e = entries(store).find((x) => x.id === id);
    if (S.quitting || store.paused || !e || !e.ready || !e.raw.enabled) { fail(null); return; }
    const sp = e.def.kind === 'brief' ? L.schedSpaceOf(e.def) : 'me'; // 공고 수집은 늘 me
    def = { title: e.def.title, kind: e.def.kind, space: sp };
    const spEnv = require('./spaces').envForSpace(sp); // 회사 칸인데 회사를 못 찾으면 개인 계정으로 돌리지 않는다
    if (!spEnv.ok) { fail('blocked', ['space ' + spEnv.reason]); return; }
    const py = ST.pythonBin();
    // 종류가 실행기를 고른다: 공고 수집은 schedule_run.py, 아침 요약은 brief_run.py(로컬 파일만 읽는다, docs/specs/brief.md)
    const script = path.join(ROOT, 'scripts', e.def.kind === 'brief' ? 'brief_run.py' : 'schedule_run.py');
    if (!py || !SYS.isFileSafe(script)) { fail('blocked', [py ? 'runner not found' : 'python3 not found']); return; }
    const before = runNames(id);
    // MARU_SCHEDULE_DEF: 승인 해시를 확인한 바로 그 항목. 실행기가 파일을 다시 읽는 사이에 바뀐 내용이 돌지 않는다
    const env = { ...SYS.childEnv(true, spEnv.env), MARU_DATA: spEnv.env.MARU_DATA || dataDir(), MARU_LANG: require('./workspaces').curLang(), MARU_SCHEDULE_DUE: new Date(due).toISOString(), MARU_SCHEDULE_DEF: JSON.stringify(e.raw) };
    if (claude) env.MARU_CLAUDE_BIN = claude;
    delete env.MARU_BRIEF_CALENDAR;
    // 참고 일정(brief R20): 정의에 calendar 가 있고 설정이 켜져 있고 권한이 있어 읽힐 때만. env 로만 넘기고 디스크에 쓰지 않는다
    if (e.def.kind === 'brief' && Array.isArray(e.def.inputs) && e.def.inputs.includes('calendar') && S.profile && S.profile.calendar) {
      try {
        await SYS.readCalendar();
        const on = !!(S.profile && S.profile.calendar && S.cal && S.cal.ok);
        const cal = L.briefCalendarEnv(on ? require('./spaces').filterEventsFor(sp, S.cal.events) : [], { inputs: e.def.inputs, on });
        if (cal) env.MARU_BRIEF_CALENDAR = cal;
      } catch { /* 일정을 못 읽어도 요약은 돈다 */ }
    }
    let timedOut = false;
    const finish = (code) => {
      if (done) return;
      runCache.delete(id);
      const wrote = [...runNames(id)].some((n) => n.endsWith('.json') && !n.startsWith('.') && !before.has(n) && !appWritten.has(id + '/' + n));
      if (timedOut) fail('timeout');
      else if (!wrote && L.schedExitStatus(code)) fail(L.schedExitStatus(code), ['runner exit ' + code]);
      else fail(null);
    };
    const child = spawn(py, ['-I', script, id], { cwd: ROOT, env, stdio: 'ignore', detached: true }); // detached: 시간이 넘으면 그룹째 죽여 모델 프로세스도 남기지 않는다
    child.on('error', () => finish(null));
    child.on('exit', (code) => finish(code));
    mine.child = child; ran = true;
    const killGroup = (sig) => { try { process.kill(-child.pid, sig); } catch { /* 이미 끝남 */ } };
    mine.timer = setTimeout(() => {
      timedOut = true;
      killGroup('SIGTERM');
      setTimeout(() => { if (!done) killGroup('SIGKILL'); }, 3000).unref();
    }, L.SCHED_RUN_TIMEOUT_MS);
    changed();
  } catch (err) {
    // 실행기가 이미 떴으면 그 종료가 마무리한다(여기서 넘기면 동시에 둘이 돈다)
    if (!mine.child) fail('blocked', [L.cleanDisplay('runner start failed: ' + (err && err.message), 200)]);
  }
}

// ---- 타이머 ----
// @MX:ANCHOR [sched-tick] 1분마다 예정 시각을 판정해 실행·놓침을 정한다
// @MX:SPEC docs/specs/schedules.md
function tick() {
  if (!channelOn() || S.quitting) return;
  const store = loadStore();
  if (!store.ok) return;
  // routine 은 스위치가 꺼졌거나 절차가 바뀌었으면 쉬는 것으로 본다: 놓침도 쌓지 않는다(R79)
  const list = entries(store).map((e) => ({ id: e.id, def: e.def, active: !store.paused && e.ready && e.raw.enabled === true && !holdOf(e.def) }));
  const plan = L.schedPlanTick(list, state().cursors, Date.now());
  state().cursors = plan.cursors;
  saveState();
  const live = new Set(list.filter((x) => x.active).map((x) => x.id));
  queue = L.schedDropWait(queue, (id) => live.has(id));
  const missedN = new Map();
  for (const m of plan.missed) { writeRecord(m.id, L.schedRecord('missed', m.due, Date.now())); missedN.set(m.id, (missedN.get(m.id) || 0) + 1); }
  for (const [mid, n] of missedN) { // R20: 놓침은 예약마다 한 번에 묶어 알린다
    const e = list.find((x) => x.id === mid);
    if (e && e.def && e.def.kind === 'routine') require('./notices').routineDue(mid, e.def, true);
    else chatReport(mid, e && e.def, L.schedReportText(e && e.def, null, require('./workspaces').curLang(), n));
  }
  for (const r of plan.runs) request(r.id, r.due);
  flushReports();
}

// ---- 등록 요청(maru schedule add) 과 확인 창 ----
let consent = null; // { view, pending, def, timer }
const handled = new Set();
const windowReady = () => !!S.win && !S.win.isDestroyed() && S.win.isVisible() && !S.win.isMinimized();
function consentView(def, replace) {
  const kind = def.kind === 'brief' || def.kind === 'routine' ? def.kind : 'jobs';
  const jobs = kind === 'jobs';
  return {
    replace, id: def.id, title: def.title, kind, days: def.days, times: def.times, next: L.schedNextDue(def, Date.now()),
    sources: jobs ? def.sources : [], links: jobs ? def.links : [], criteria: jobs ? def.criteria : '', inputs: kind === 'brief' ? def.inputs : [],
  };
}
function offer(def, replace, done, check) {
  const token = crypto.randomBytes(16).toString('hex');
  const c = { def, done: done || null, check: check || null, pending: { token, expiresAt: Date.now() + CONSENT_MS, used: false }, view: { token, ...consentView(def, replace) }, timer: null };
  c.timer = setTimeout(() => endConsent(c), CONSENT_MS);
  c.timer.unref();
  consent = c;
  changed();
}
function endConsent(c) {
  if (consent !== c) return;
  clearTimeout(c.timer); c.pending.used = true; consent = null;
  if (c.done) c.done(c.result || 'cancel'); // 'saved' | 'fail' | 'cancel'(취소·10분 만료)
  changed();
}
// 떠 있는 routine 확인 창을 답으로 적지 않고 닫는다(스위치 끄기·「맞지 않음」·「등록」 때의 재확인 실패)
function dropConsent(c) { c.done = null; endConsent(c); }
function closeRoutineConsent(space, skill) {
  const d = consent && consent.def;
  if (d && d.kind === 'routine' && L.schedSpaceOf(d) === space && (!skill || d.skill === skill)) dropConsent(consent);
}
// 「맡기기」(skill-learn R74): 앱이 만든 routine 정의를 같은 확인 창에 올린다. 요청 파일을 거치지 않는다
// -> 'ok' | 'busy'(다른 확인 창이 떠 있음) | 'full' | 'fail'
function offerRoutine(def, done, check) {
  if (!channelOn() || !def || def.kind !== 'routine') return 'fail';
  if (consent) return 'busy';
  const store = loadStore();
  if (!store.ok || store.schedules.some((r) => r && r.id === def.id)) return 'fail';
  if (store.schedules.length >= L.SCHED_MAX) return 'full';
  offer(def, false, done, check);
  return 'ok';
}
// 예약 수. 저장소가 깨졌으면 null
function scheduleCount() { const s = loadStore(); return s.ok ? s.schedules.length : null; }
function routineList() {
  return entries(loadStore()).filter((e) => e.def && e.def.kind === 'routine')
    .map((e) => ({ id: e.id, space: L.schedSpaceOf(e.def), skill: e.def.skill, days: e.def.days, times: e.def.times, ready: e.ready, enabled: e.raw.enabled === true }));
}
function removeRoutine(id) { const e = entryOf(id); return !!e && !!e.raw && e.raw.kind === 'routine' && remove(id).ok; }
// 스위치를 바꾼 뒤. space 는 방금 켠 칸: 그 칸 routine 의 타이머 커서만 지금으로 옮긴다(꺼 둔 동안의 시각은 돌리지도 놓침으로 적지도 않는다)
function touchRoutines(space) {
  if (!channelOn()) return;
  if (space) {
    for (const r of routineList().filter((x) => x.space === space)) state().cursors[r.id] = Date.now();
    saveState();
  }
  changed();
}
// routine 이 지금 돌 수 없는 까닭: 'off' | 'gone' | 'edited' | null. 다른 종류는 늘 null
function holdOf(def) { return def && def.kind === 'routine' ? require('./learned').routineHold(L.schedSpaceOf(def), def.skill) : null; }
function handleRequest(item) {
  const nowMs = Date.now();
  if (item.text === null) { note('invalid', { reason: item.reason || 'file' }); return; }
  if (nowMs - Number(item.name.slice(0, 13)) > L.SCHED_REQ_STALE_MS) { note('stale'); return; }
  let o = null; try { o = JSON.parse(item.text); } catch { o = null; }
  const n = L.schedNormalize(o, false);
  if (!n.ok) { note('invalid', { reason: n.reason }); return; }
  if (item.space) { // 회사 data 에서 온 요청: 공고 수집은 개인(me) 고정이라 거부하고 이유를 남긴다. 요약은 그 회사 칸으로 붙인다(요청이 적은 space 는 무시)
    if (n.def.kind !== 'brief') { note('invalid', { reason: 'company-jobs' }); return; }
    n.def = { ...n.def, space: item.space };
  }
  const store = loadStore();
  if (!store.ok) { note('store'); return; }
  const old = store.schedules.find((r) => r && r.id === n.def.id);
  if (old && old.kind === 'routine') { note('invalid', { reason: 'routine' }); return; } // 맡긴 절차 알림은 요청 파일로 바꾸지 못한다
  const replace = !!old;
  if (!replace && store.schedules.length >= L.SCHED_MAX) { note('full'); return; }
  offer(n.def, replace);
}
function scanRequests() {
  if (consent || !channelOn() || S.quitting || !windowReady()) return;
  try {
    const r = L.takeChildRequests({ dir: reqDir(), fsx: fs, uid: uid(), rand, handled, nowMs: Date.now(), limit: 1, maxBytes: L.SCHED_REQ_MAX_BYTES });
    for (const it of r.items) handleRequest(it);
    if (consent) return;
    for (const cd of require('./spaces').companyDataDirs()) { // 회사 칸의 요청: 그 회사 data/state/app/schedule-requests
      if (consent) break;
      const rc = L.takeChildRequests({ dir: path.join(cd.data, 'state', 'app', 'schedule-requests'), fsx: fs, uid: uid(), rand, handled, nowMs: Date.now(), limit: 1, maxBytes: L.SCHED_REQ_MAX_BYTES });
      for (const it of rc.items) handleRequest({ ...it, space: cd.space });
    }
  } catch { /* 다음 훑기에 */ }
}
// 「등록」: 파일에 정의를 쓰고 그 해시를 앱 설정 폴더에 남긴다. -> 성공 여부
// @MX:ANCHOR [sched-register] 확인 창의 「등록」만 schedules.json 과 승인 해시를 쓴다
// @MX:SPEC docs/specs/schedules.md
function register(def) {
  const store = loadStore();
  if (!store.ok) return false;
  const i = store.schedules.findIndex((r) => r && r.id === def.id);
  if (i < 0 && store.schedules.length >= L.SCHED_MAX) return false;
  const created = i >= 0 && typeof store.schedules[i].created === 'string' ? store.schedules[i].created : new Date().toISOString();
  const raw = { ...def, enabled: true, created };
  const list = store.schedules.filter((r) => !r || r.id !== def.id);
  list.splice(i >= 0 ? i : list.length, 0, raw);
  if (!saveStore({ paused: store.paused, schedules: list })) return false;
  if (!saveHashes({ ...loadHashes(), [def.id]: L.schedHash(raw) })) return false;
  state().cursors[def.id] = Date.now(); saveState();
  return true;
}

// ---- 화면용 ----
const FAKE_NOW = () => Date.now();
function fakeDefs() {
  return [
    { id: 'robot-jobs', title: '로봇 분야 새 공고', kind: 'jobs', days: 'weekdays', times: ['09:00', '18:00'], criteria: '백엔드 또는 인프라 직무를 우선합니다.\n원격 근무가 되면 가산합니다.\n영업·마케팅 직무는 맞지 않음으로 판정합니다.',
      sources: [{ company: 'Example Robotics', type: 'lever', url: 'https://api.lever.co/v0/postings/example-robotics?mode=json' }, { company: 'Sample Cloud', type: 'html', url: 'https://careers.example.org/jobs', match: '/jobs/' }, { company: 'Placeholder Labs', type: 'sitemap', url: 'https://placeholder.example.net/sitemap.xml', match: '/careers/' }],
      links: [{ company: 'Example Foods', url: 'https://example.com/careers' }, { company: 'Sample Games', url: 'https://example.net/recruit' }] },
    { id: 'design-jobs', title: '디자인 직군 공고 모음', kind: 'jobs', days: 'daily', times: ['08:30'], criteria: '제품 디자인.', sources: [{ company: 'Sample Cloud', type: 'html', url: 'https://careers.example.org/design' }], links: [] },
    { id: 'old-watch', title: '직접 고친 예약', kind: 'jobs', days: 'daily', times: ['12:00'], criteria: '시험', sources: [{ company: 'Example Foods', type: 'html', url: 'https://example.com/jobs' }], links: [] },
    { id: 'morning-brief', title: '아침 요약', kind: 'brief', days: 'weekdays', times: ['08:30'], inputs: L.BRIEF_INPUTS.slice() },
  ];
}
let fakePaused = false;
const fakeNotFit = new Set();
function fakeRuns(id) {
  const now = FAKE_NOW(); const h = 3600000;
  const item = (company, title, grade, isNew, slug) => ({ company, title, url: 'https://careers.example.org/jobs/' + slug, grade, reasons: grade === '맞지않음' ? ['영업 직무입니다.', '개발 업무가 없습니다.'] : ['요구 기술이 판정 기준과 겹칩니다.', '원격 근무가 가능하다고 적혀 있습니다.'], isNew });
  const run = (status, ago, items, errors, pending) => ({ name: 'f' + ago, status, at: now - ago * h, due: now - ago * h, started: now - ago * h, ended: now - ago * h, pending: pending || 0, items: items || [], errors: errors || [] });
  if (id === 'morning-brief') {
    const b = (source, text, verdict, reason) => ({ source, text, verdict, reason, isNew: true, key: L.briefKeyOf(source, text), keyed: true });
    return [
      { ...run('ok', 1, [{ ...b('followup', '발표 뒤 이력서 반영', '알림', '자격증 결과가 이직 준비 목표의 재료다'), prompt: '자격증 발표 결과를 이력서에 반영하는 초안을 만들어 줘', event: '자격증 발표', goal: '이직 준비' },
        b('reports', '[예시 작업] 하위 세션: 결제 모듈 리팩터를 마쳤고 시험 120건이 통과했다. 병합 여부를 정해야 한다', '알림', '사용자의 결정을 기다리는 일이라 오늘 할 일을 바꾼다'),
        b('todos', '[career] 지원서 초안 정리 (중요도 8, 마감 금요일)', '알림', '마감이 사흘 남아 지금 알려야 제때 닿는다'),
        b('journal', '[남은 일] 예시 프로젝트의 설계 문서 검토는 아직 하지 않았다', '보류', ''),
        b('inbox', '@maru 커피는 디카페인으로', '보류', '')]), kind: 'brief' },
      { ...run('skipped', 25, [], ['사용량 기준 five_hour 92>=90']), kind: 'brief' },
    ];
  }
  if (id !== 'robot-jobs') return id === 'design-jobs' ? [run('fetch_failed', 5, [], ['careers.example.org: HTTP 500'])] : [];
  return [
    run('ok', 2, [item('Sample Cloud', 'Backend Engineer, Platform', '상', true, '101'), item('Example Robotics', 'Infrastructure Engineer (Remote)', '중', true, '102'), item('Placeholder Labs', 'Account Executive', '맞지않음', true, '103')], [], 4),
    run('skipped', 11), run('missed', 26), run('timeout', 35), run('blocked', 50, [], ['placeholder.example.net: robots.txt 가 막음']),
    run('ok', 59, [item('Example Robotics', 'Software Engineer, Tools', '하', true, '090')]),
  ];
}
function viewItem(e, store) {
  const runs = FAKE ? fakeRuns(e.id) : runsOf(e.id);
  const last = runs[0] || null;
  const enabled = FAKE ? fakeEnabledOf(e.id) : e.raw.enabled === true;
  const hold = FAKE ? null : holdOf(e.def);
  const running = job && job.id === e.id ? 'running' : queue.wait.some((j) => j.id === e.id) ? 'queued' : null;
  const readAt = FAKE ? (e.id === 'robot-jobs' ? 0 : Infinity) : Number(state().read[e.id]) || 0;
  return {
    id: e.id, title: e.def ? e.def.title : L.cleanDisplay(e.raw && e.raw.title, 60) || e.id, enabled, state: e.ready ? (!enabled ? 'off' : hold ? 'hold' : 'ok') : 'check', hold,
    routine: !!e.def && e.def.kind === 'routine', running, next: e.ready && enabled && !hold && !store.paused ? L.schedNextDue(e.def, Date.now()) : null,
    last: last ? { status: last.status, at: last.at } : null, unread: !!last && last.at > readAt,
  };
}
let fakeList = null; // 편집·삭제를 메모리 안에서 흉내 낸다(디스크는 건드리지 않는다)
const fakeEnabled = new Map(); const fakeEdited = new Set();
const fakeDefsNow = () => (fakeList || (fakeList = fakeDefs()));
function fakeStore() {
  return { paused: fakePaused, entries: fakeDefsNow().map((def) => ({ id: def.id, def, raw: { ...def, enabled: fakeEnabledOf(def.id) }, ready: def.id !== 'old-watch' || fakeEdited.has(def.id) })) };
}
const fakeEnabledOf = (id) => (fakeEnabled.has(id) ? fakeEnabled.get(id) : id !== 'design-jobs');
function current() {
  if (FAKE) return fakeStore();
  if (!ROOT || ST.FAKE_PROJ || ST.SMOKE) return { paused: false, entries: [] };
  const store = loadStore();
  return { paused: store.ok && store.paused, entries: entries(store) };
}
function viewItems() { return view().items; } // 앱 안 알림(notices.js)이 예약 결과가 새로 왔는지 본다
function view() {
  const c = current();
  const fakeConsent = TEST_UI === 'schedconsent' ? fakeDefs()[0] : TEST_UI === 'schedbrief-consent' ? fakeDefs()[3] : null;
  const c0 = FAKE && fakeConsent && !fakeAnswered ? { token: 'fake', ...consentView(fakeConsent, false) } : consent ? consent.view : null;
  return { paused: c.paused, items: c.entries.map((e) => viewItem(e, c)), consent: c0 };
}
let fakeAnswered = false;
function feedbackOf(id) {
  if (FAKE) return Object.fromEntries([...fakeNotFit].map((u) => [u, { verdict: 'not_fit' }]));
  const o = readJson(path.join(runsDir(id), 'feedback.json'), L.SCHED_STORE_MAX_BYTES);
  return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
}
// 예약 화면의 「채팅 보고」 줄(R20): 마루 작업 공간 보고 폴더에서 이 예약의 가장 새 보고를 찾는다. 읽은 곳(read/)에 있으면 마루가 그 보고를 받은 것이다(옮긴 시각은 ctime)
function chatStateOf(id, runs) {
  try {
    const re = new RegExp('^(\\d{13})-sched-' + id + '\\.json$'); const found = [];
    for (const w of ST.wsOrder()) {
      if (!L.maruEligible(w) || w.fx) continue;
      const base = path.join(ST.STATE_DIR(w.space), 'reports', w.id);
      for (const [dir, read] of [[base, false], [path.join(base, 'read'), true]]) {
        let names = []; try { names = fs.readdirSync(dir); } catch { continue; }
        for (const n of names) {
          const m = re.exec(n); if (!m) continue;
          let readAt = 0; try { const st = fs.lstatSync(path.join(dir, n)); if (!st.isFile() || st.uid !== uid()) continue; readAt = read ? st.ctimeMs : 0; } catch { continue; }
          found.push({ at: Number(m[1]), read, readAt, ws: typeof w.title === 'string' ? w.title : '' });
        }
      }
    }
    const last = (Array.isArray(runs) ? runs : [])[0];
    const lastAt = last ? Date.parse(last.ended || last.started || '') : NaN;
    return L.schedReportChat(found, pendReports.some((r) => r.id === id), lastAt);
  } catch { return null; }
}
function detail(id) {
  const c = current();
  const e = c.entries.find((x) => x.id === id);
  if (!e) return null;
  const runs = FAKE ? fakeRuns(e.id) : runsOf(e.id);
  const v = viewItem(e, c);
  const brief = !!e.def && e.def.kind === 'brief';
  const routine = !!e.def && e.def.kind === 'routine';
  return {
    ...v, kind: brief ? 'brief' : routine ? 'routine' : 'jobs', inputs: brief ? e.def.inputs : [],
    paused: c.paused, days: e.def ? e.def.days : null, times: e.def ? e.def.times : [], links: e.def && !brief && !routine ? e.def.links : [],
    items: brief ? L.briefLatestItems(runs, dismissedKeysOf(e.id)) : L.schedMergeRuns(runs, feedbackOf(e.id)),
    pending: runs.find((r) => r.status === 'ok') ? runs.find((r) => r.status === 'ok').pending : 0,
    runs: runs.map((r) => ({ status: r.status, at: r.at, errors: r.errors })),
    chat: FAKE ? (brief ? { state: 'told', ws: 'maru', at: FAKE_NOW() - 29 * 60000 } : { state: 'wait', ws: 'maru', at: FAKE_NOW() - 60000 }) : chatStateOf(e.id, runs),
  };
}
// 상세를 열면 읽음
function markRead(id) {
  if (FAKE || !channelOn()) return;
  const runs = runsOf(id);
  if (!runs.length || state().read[id] >= runs[0].at) return;
  state().read[id] = runs[0].at; saveState(); changed();
}
// 화면이 열 수 있는 주소는 그 예약의 「직접 확인」 링크와 결과 항목의 https 주소뿐이다
function openable(id, url) {
  const d = detail(id);
  const safe = L.schedUrl(url);
  return !!d && !!safe && (d.links.some((l) => l.url === safe) || d.items.some((i) => i.url === safe)) ? safe : null;
}
function setPaused(on) {
  if (FAKE) { fakePaused = on; changed(); return true; }
  if (!channelOn()) return false;
  const store = loadStore();
  if (!store.ok || !saveStore({ paused: on, schedules: store.schedules })) return false;
  for (const id of entries(store).map((e) => e.id)) state().cursors[id] = Date.now(); // 멈춘 동안의 예정 시각은 기록하지 않는다
  saveState();
  if (on) queue = L.schedDropWait(queue, () => false);
  changed();
  return true;
}
function setEnabled(id, on) {
  if (FAKE) { fakeEnabled.set(id, on); changed(); return true; }
  if (!channelOn()) return false;
  const store = loadStore();
  const e = entries(store).find((x) => x.id === id);
  if (!store.ok || !e || !e.ready) return false;
  const list = store.schedules.map((r) => (r === e.raw ? { ...r, enabled: on } : r));
  if (!saveStore({ paused: store.paused, schedules: list })) return false;
  state().cursors[id] = Date.now(); saveState();
  if (!on) queue = L.schedDropWait(queue, (x) => x !== id);
  changed();
  return true;
}
// 편집 창에 채울 정의. 「확인 필요」 항목도 있는 만큼 채운다
function editGet(id) {
  const e = current().entries.find((x) => x.id === id);
  return e ? { id, ...L.schedEditForm(FAKE ? { ...e.raw, enabled: fakeEnabledOf(id) } : e.raw), state: e.ready ? 'ok' : 'check' } : null;
}
// 편집 창의 「변경사항 저장」: 사용자가 직접 누른 저장은 승인이다. 확인 창 없이 정의와 승인 해시를 쓴다.
// @MX:ANCHOR [sched-update] 편집 창 저장만 사용자의 승인으로 정의·해시를 바꾼다(등록과 같은 검사, id 불변)
// @MX:SPEC docs/specs/schedules.md
function update(id, input) {
  if (FAKE) {
    const i = fakeDefsNow().findIndex((d) => d.id === id);
    if (i < 0) return { ok: false, reason: 'missing' };
    const c = L.schedEditCheck(id, input, new Date().toISOString(), fakeList[i].kind);
    if (!c.ok) return { ok: false, reason: 'invalid', errors: c.errors };
    const { enabled, created, ...def } = c.def; // eslint-disable-line no-unused-vars
    fakeList[i] = def; fakeEnabled.set(id, enabled); fakeEdited.add(id); changed();
    return { ok: true };
  }
  if (!channelOn()) return { ok: false, reason: 'store' };
  const store = loadStore();
  if (!store.ok) return { ok: false, reason: 'store' };
  const r = L.schedEditSave(store.schedules, loadHashes(), id, input, new Date().toISOString());
  if (!r.ok) return { ok: false, reason: r.reason, errors: r.errors };
  if (r.dropped.length && !trash(id, r.dropped)) return { ok: false, reason: 'store' };
  // 해시를 먼저 쓴다: 정의 쓰기가 실패하면 옛 정의는 「확인 필요」가 되어 돌지 않는다
  if (!saveHashes(r.hashes) || !saveStore({ paused: store.paused, schedules: r.schedules })) return { ok: false, reason: 'store' };
  state().cursors[id] = Date.now(); saveState(); // 지난 시각을 놓침으로 쌓지 않는다. 돌고 있는 실행은 그대로 끝난다
  if (!r.raw.enabled) queue = L.schedDropWait(queue, (x) => x !== id);
  changed();
  return { ok: true };
}
// 빠진 정의를 data/schedule-runs/.trash 에 남긴다(영구 삭제하지 않는다)
function trash(id, body, name) {
  const dir = path.join(dataDir(), 'schedule-runs', '.trash');
  try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); } catch { return false; }
  return L.writeJsonAtomic(path.join(dir, name || L.schedTrashName(id, Date.now())), body, 'schedule-trash');
}
// 지우기: 정의는 .trash 로 옮기고 실행 기록 폴더는 남긴다
function remove(id) {
  if (FAKE) {
    const n = fakeDefsNow().length; fakeList = fakeList.filter((d) => d.id !== id);
    if (fakeList.length === n) return { ok: false, reason: 'missing' };
    changed(); return { ok: true };
  }
  if (!channelOn()) return { ok: false, reason: 'store' };
  const store = loadStore();
  if (!store.ok) return { ok: false, reason: 'store' };
  const gone = store.schedules.find((r) => r && r.id === id && r.kind === 'routine');
  const p = L.schedDeletePlan(store.schedules, loadHashes(), id, Date.now());
  if (!p.ok) return { ok: false, reason: 'missing' };
  if (!trash(id, p.trashBody, p.trashName)) return { ok: false, reason: 'store' };
  // 해시를 먼저 지운다: 정의 쓰기가 실패해도 남은 항목은 「확인 필요」가 되어 돌지 않는다
  if (!saveHashes(p.hashes) || !saveStore({ paused: store.paused, schedules: p.schedules })) return { ok: false, reason: 'store' };
  delete state().cursors[id]; delete state().read[id]; saveState();
  queue = L.schedDropWait(queue, (x) => x !== id);
  if (gone) require('./learned').routineStopped(L.schedSpaceOf(gone), gone.skill); // 「그만 맡기기」와 예약 화면의 삭제가 같은 길이다(R78)
  changed();
  return { ok: true };
}
function setNotFit(id, url, on) {
  const safe = openable(id, url);
  if (!safe) return false;
  if (FAKE) { if (on) fakeNotFit.add(safe); else fakeNotFit.delete(safe); return true; }
  if (!channelOn() || !entryOf(id)) return false;
  const fb = feedbackOf(id);
  delete fb[safe];
  if (on) fb[safe] = { verdict: 'not_fit', at: new Date().toISOString() };
  const kept = Object.fromEntries(Object.entries(fb).slice(-FEEDBACK_MAX));
  fs.mkdirSync(runsDir(id), { recursive: true, mode: 0o700 });
  return L.writeJsonAtomic(path.join(runsDir(id), 'feedback.json'), kept, 'feedback');
}

// ---- 아침 요약 「시작」·「맞지 않음」(brief R18·R19) ----
const dismissedFile = (id) => path.join(runsDir(id), 'dismissed.jsonl');
const fakeDismissed = new Set(); // 시험 모드: 메모리에만 둔다(파일을 쓰지 않는다)
function dismissedKeysOf(id) {
  if (FAKE) return fakeDismissed;
  const r = L.readRegular(dismissedFile(id), 512 * 1024, true); // 링크·일반 파일이 아니면 null. 잘린 첫 줄은 해석에서 빠진다
  return L.briefDismissedKeys(r ? r.text : '', Date.now());
}
function briefVisible(id) { return L.briefLatestItems(FAKE ? fakeRuns(id) : runsOf(id), dismissedKeysOf(id)); }
// 렌더러는 예약 id, 위치, 본 글만 준다. 항목은 main 이 읽은 목록에서 대조해 고른다(todos R8 과 같다). act: 'start' | 'dismiss'
// @MX:ANCHOR [brief-act] 아침 요약의 「시작」(입력줄 채우기만)과 「맞지 않음」(dismissed.jsonl 쓰기)을 처리한다
// @MX:SPEC docs/specs/brief.md
// @MX:WARN 「시작」은 입력줄에 채우기만 하고 Enter 를 보내지 않는다. 채우기는 todos 와 같은 deliverPrompt 만 쓴다
// @MX:REASON 사용자 몰래 마루에게 일을 시키면 R19 가 깨진다
function briefAct(id, act, index, shown) {
  const def = FAKE ? fakeDefsNow().find((d) => d.id === id) : (entryOf(id) || {}).def;
  if (!def || def.kind !== 'brief') return { ok: false, reason: 'invalid' };
  const chk = L.briefActCheck(briefVisible(id), act, index, shown);
  if (!chk.ok) return chk;
  const item = chk.item;
  if (act === 'dismiss') {
    if (FAKE) { if (item.key) fakeDismissed.add(item.key); changed(); return { ok: true }; }
    if (!channelOn() || !item.key || item.keyed !== true) return { ok: false, reason: 'invalid' };
    const file = dismissedFile(id);
    let st = null; try { st = fs.lstatSync(file); } catch { /* 아직 없음 */ }
    if (st && !st.isFile()) return { ok: false, reason: 'store' }; // 링크나 폴더이면 쓰지 않는다
    const cur = st ? L.readRegular(file, 512 * 1024, true) : null;
    const next = L.briefDismissAdd(cur ? cur.text : '', item, Date.now());
    if (!next || !require('../lib/base').writeTextAtomic(file, next, 'dismissed')) return { ok: false, reason: 'store' };
    changed();
    return { ok: true };
  }
  if (FAKE) return { ok: true, fake: true }; // 시험 모드는 작업 공간에 아무것도 쓰지 않는다
  const WSM = require('./workspaces');
  return fillMaru(idSpace.get(id) || 'me', L.briefStartFor(item, WSM.curLang()));
}
// 그 칸의 마루 입력줄에 글을 채운다(Enter 는 보내지 않는다). 「시작」 단추들이 같이 쓴다
function fillMaru(space, text) {
  if (S.openingTodo || S.picking || S.closing || S.quitAsking || S.restarting) return { ok: false, reason: 'busy' };
  const WSM = require('./workspaces'); const OPEN = require('./open-past');
  const w = L.schedReportTarget(S.activeId ? ST.wsOf(S.activeId) : null, ST.wsOrder(), (x) => ST.wsOf(x), (x) => !!x && !x.fx && L.maruEligible(x), space);
  if (!w) return { ok: false, reason: 'no-maru' };
  if (!w.term) return { ok: false, reason: 'no-term' };
  const held = w.readOn === true;
  if (!held && !w.bracketed) return { ok: false, reason: 'not-ready' };
  if (!held && OPEN.agentBusy(w)) return { ok: false, reason: 'agent-busy' };
  const r = OPEN.deliverPrompt(w, text);
  if (!r.ok) return { ok: false, reason: r.reason === 'no-term' ? 'no-term' : 'not-ready' };
  WSM.activate(w.id);
  return { ok: true, id: w.id, ...(r.held ? { held: true } : {}) };
}
// routine 의 「시작」(R77): 승인 해시와 절차 상태를 다시 보고 고정 문장을 채운다. Enter 는 사용자가 누른다
function routineStart(id) {
  const e = entryOf(id);
  if (!channelOn() || !e || !e.ready || !e.def || e.def.kind !== 'routine' || !L.LEARNED_NAME_RE.test(e.def.skill)) return { ok: false, reason: 'invalid' };
  const hold = holdOf(e.def);
  if (hold) return { ok: false, reason: hold };
  return fillMaru(L.schedSpaceOf(e.def), require('./workspaces').tr('routine.start.send', { label: L.cleanLabel(e.def.title) || e.def.skill, name: e.def.skill }));
}

// ---- IPC: 렌더러의 값(id, url, 토큰)은 여기서 다시 확인한다 ----
const okId = (id) => typeof id === 'string' && L.SCHED_ID_RE.test(id);
ipcMain.handle('schedules:get', (e) => (SYS.fromMain(e) ? view() : null));
ipcMain.handle('schedules:detail', (e, id) => {
  if (!SYS.fromMain(e) || !okId(id)) return null;
  const d = detail(id);
  if (d) markRead(id);
  return d;
});
ipcMain.handle('schedules:edit-get', (e, id) => (SYS.fromMain(e) && okId(id) ? editGet(id) : null));
ipcMain.handle('schedules:update', (e, id, def) => (SYS.fromMain(e) && okId(id) ? update(id, def) : { ok: false, reason: 'denied' }));
ipcMain.handle('schedules:delete', (e, id) => (SYS.fromMain(e) && okId(id) ? remove(id) : { ok: false, reason: 'denied' }));
ipcMain.handle('schedules:set-paused', (e, on) => ({ ok: SYS.fromMain(e) && typeof on === 'boolean' && setPaused(on) }));
ipcMain.handle('schedules:set-enabled', (e, id, on) => ({ ok: SYS.fromMain(e) && okId(id) && typeof on === 'boolean' && setEnabled(id, on) }));
ipcMain.handle('schedules:not-fit', (e, id, url, on) => ({ ok: SYS.fromMain(e) && okId(id) && typeof url === 'string' && typeof on === 'boolean' && setNotFit(id, url, on) }));
ipcMain.handle('schedules:brief-act', (e, id, act, index, shown) => {
  if (!SYS.fromMain(e) || !okId(id) || typeof act !== 'string' || !Number.isInteger(index) || typeof shown !== 'string' || shown.length > 1000) return { ok: false, reason: 'invalid' };
  try { return briefAct(id, act, index, shown); } catch { return { ok: false, reason: 'invalid' }; }
});
ipcMain.handle('schedules:routine-start', (e, id) => {
  if (!SYS.fromMain(e) || !okId(id)) return { ok: false, reason: 'invalid' };
  try { return routineStart(id); } catch { return { ok: false, reason: 'invalid' }; }
});
ipcMain.handle('schedules:open', (e, id, url) => {
  if (!SYS.fromMain(e) || !okId(id) || typeof url !== 'string') return false;
  const safe = openable(id, url);
  if (!safe) return false;
  if (!FAKE) shell.openExternal(safe).catch(() => { /* 열기 실패는 무시 */ });
  return true;
});
ipcMain.handle('schedules:answer', (e, token, answer) => {
  if (!SYS.fromMain(e)) return { ok: false };
  if (FAKE) { fakeAnswered = true; changed(); return { ok: true }; }
  const c = consent;
  const r = L.consentAnswer(c && c.pending, token, answer, Date.now());
  if (r.result === 'invalid') return { ok: false };
  if (r.result === 'cancel') { endConsent(c); return { ok: true }; }
  let still; try { still = !c.check || c.check(); } catch { still = false; }
  if (!still) { dropConsent(c); return { ok: false }; }
  let ok = false;
  try { ok = register(c.def); } finally { c.result = ok ? 'saved' : 'fail'; endConsent(c); }
  note(ok ? 'saved' : 'store');
  changed();
  return { ok };
});

function startScheduler() {
  if (!channelOn()) return;
  try { fs.mkdirSync(reqDir(), { recursive: true, mode: 0o700 }); } catch { /* 없으면 훑기의 폴더 검사에서 무시된다 */ }
  setInterval(scanRequests, REQ_SCAN_MS).unref();
  setInterval(tick, TICK_MS).unref();
  powerMonitor.on('resume', tick); // 잠자기에서 깨면 바로 판정한다
  setTimeout(tick, 5000).unref();
}

// 다른 파일 가져오기: 위의 내보내기가 끝난 뒤에 읽는다(순환)
const SYS = require('./system');
