'use strict';
// @MX:NOTE 메인 프로세스 조각: 기능 소개(시점별 사용법 안내)의 상태 파일(<홈>/data/tips.json)과 고르기 IPC. 판정은 lib/tips.js 의 pickTip(순수). main.js 가 읽어 들인다
// @MX:SPEC docs/specs/tips.md
const { ipcMain } = require('electron');
const path = require('path');
const L = require('../lib');
const ST = require('./state');
const { S, ROOT, MANAGED, TEST_UI } = ST;
const SYS = require('./system');

// 시험 전용(MARU_APP_UI=tips): 가짜 상태로 소개 하나만 띄운다(MARU_APP_TIP=<이름>, 없으면 mem). 파일을 읽지도 쓰지도 않는다
// 시험 전용(MARU_APP_UI=trick): 가짜 상태로 오늘의 재주 카드 하나(MARU_APP_TRICK=<이름>, 없으면 brief). 앞의 칸은 봄으로 그린다. 파일을 읽지도 쓰지도 않는다
const FAKE_TIPS = TEST_UI === 'tips';
const FAKE_TRICK = TEST_UI === 'trick';
const FAKE = FAKE_TIPS || FAKE_TRICK;
const fakeTrick = () => (L.TRICK_IDS.includes(process.env.MARU_APP_TRICK || '') ? process.env.MARU_APP_TRICK : 'brief');
const fakeTip = () => (L.TIP_IDS.includes(process.env.MARU_APP_TIP || '') ? process.env.MARU_APP_TIP : 'mem');
const fakeShown = new Set();

const tipsFile = () => path.join(ROOT, 'data', 'tips.json');
// 관리형 홈에서만 파일로 저장한다. 개발 checkout·~/maru 에서는 소개를 띄우지 않으므로 파일을 만들지 않는다
const enabled = () => FAKE || (!!ROOT && MANAGED);
let tips = null; // 메모리의 상태(처음 쓸 때 파일에서 읽는다. 없거나 망가졌으면 기본값)
function state() {
  if (!tips) tips = (FAKE || !enabled() ? null : L.loadTipsState(tipsFile())) || L.defaultTipsState();
  return tips;
}
function commit(next) {
  if (!next) return false;
  if (!FAKE && enabled() && !L.saveTipsState(tipsFile(), next)) return false;
  tips = next;
  return true;
}

// 렌더러가 보낸 값은 모양만 받는다(숫자·불리언·소개 이름). 설정 상태와 관리형 여부는 main 이 직접 채운다
function cleanFacts(f) {
  const o = f && typeof f === 'object' && !Array.isArray(f) ? f : {};
  const num = (v) => (Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), 1e6) : 0);
  const targets = {};
  if (o.targets && typeof o.targets === 'object') for (const id of L.TIP_IDS) if (typeof o.targets[id] === 'boolean') targets[id] = o.targets[id];
  return { memories: num(o.memories), level: num(o.level), todos: num(o.todos), projects: num(o.projects), replyCount: num(o.replyCount), precompact: o.precompact === true, memViewOpen: o.memViewOpen === true, targets };
}
function cleanBlockers(b) {
  const o = b && typeof b === 'object' && !Array.isArray(b) ? b : {};
  return { meeting: o.meeting === true, modal: o.modal === true, ask: o.ask === true, update: o.update === true, busy: o.busy === true };
}

ipcMain.handle('tips:get', (e) => {
  if (!SYS.fromMain(e)) return { enabled: false, off: false, seen: {}, trick: { seen: {}, used: {} } };
  const st = state();
  return { enabled: enabled(), off: st.off, seen: st.seen, trick: { seen: st.trick.seen, used: st.trick.used } };
});
// @MX:ANCHOR [tips-ipc] 소개를 고르고 「보인 것」으로 적는 IPC. 상태 파일은 관리형 홈의 data/tips.json 뿐이다(setup.json 은 쓰지 않는다)
// @MX:SPEC docs/specs/tips.md
// 지금 띄울 소개 하나를 고른다. 고른 것은 「보인 것」으로 적고 하루 1개 기록을 남긴다(저장하지 못하면 띄우지 않는다)
ipcMain.handle('tips:pick', (e, facts, blockers) => {
  if (!SYS.fromMain(e) || !enabled() || FAKE_TRICK) return { id: null };
  const b = cleanBlockers(blockers);
  if (FAKE) {
    const id = fakeTip();
    const ok = !fakeShown.has(id) && !b.modal && !b.ask && !b.update && !b.meeting && (cleanFacts(facts).targets[id] !== false);
    if (ok) fakeShown.add(id);
    return { id: ok ? id : null };
  }
  const setup = S.setupState || {};
  const f = { ...cleanFacts(facts), managed: MANAGED, setup: { doneAt: setup.doneAt, metAt: setup.metAt, dismissedAt: setup.dismissedAt } };
  const now = Date.now();
  const r = L.pickTip({ now, state: state(), facts: f, blockers: b });
  let next = r.mark.length ? L.tipSeenState(state(), r.mark, now) : state();
  if (r.id) next = L.tipShownState(next, r.id, now);
  if (next !== state() && !commit(next)) return { id: null };
  return { id: r.id };
});
// 「알겠어요」: 본 것으로 적는다(다시 뜨지 않는다)
ipcMain.handle('tips:ok', (e, id) => {
  if (!SYS.fromMain(e) || !enabled() || !L.TIP_IDS.includes(id)) return { ok: false };
  return { ok: commit(L.tipSeenState(state(), [id], Date.now())) };
});
// 그 기능을 썼다: 쓴 기능으로 적는다. 소개는 조건을 채울 때 본 것으로 바뀐다(pickTip)
ipcMain.handle('tips:used', (e, id) => {
  if (!SYS.fromMain(e) || !enabled() || !L.TIP_IDS.includes(id)) return { ok: false };
  if (state().used[id]) return { ok: true };
  return { ok: commit(L.tipUsedState(state(), id, Date.now())) };
});

// ---- 오늘의 재주(docs/specs/tricks.md) ----
// 텔레그램 점검은 tmux·launchctl 을 부르므로 10분 동안 결과를 쓴다. 막히거나 늦으면 신호 없이 둔다
const TG_TTL_MS = 10 * 60 * 1000;
let tgCache = { at: 0, on: false };
async function telegramOn() {
  if (Date.now() - tgCache.at < TG_TTL_MS) return tgCache.on;
  const r = await SYS.withTimeout(Promise.resolve().then(() => SYS.checkTelegram()).catch(() => null), 3000, null);
  if (!r) { tgCache = { at: Date.now(), on: false }; return false; } // 늦으면 10분 동안 다시 부르지 않는다
  tgCache = { at: Date.now(), on: r.status === 'ok' };
  return tgCache.on;
}
// 씀 신호: main 이 직접 채운다(렌더러가 보낸 값은 쓰지 않는다)
async function trickSignals() {
  let widgets = 0; try { widgets = require('./widgets').installedCount(); } catch { /* 위젯 모듈이 없으면 신호 없음 */ }
  let briefs = 0; try { const es = require('./schedules').current().entries; briefs = (Array.isArray(es) ? es : []).filter((x) => x && x.def && x.def.kind === 'brief').length; } catch { /* 신호 없음 */ }
  return { widgets, briefs, telegram: await telegramOn() };
}
// @MX:ANCHOR [trick-ipc] 오늘의 재주를 고르고 「봄」으로 적는 IPC. tips.json 의 trick 칸만 쓴다. 씀 신호(위젯·예약·텔레그램)는 여기서 직접 채운다
// @MX:SPEC docs/specs/tricks.md
ipcMain.handle('tips:trick', async (e, facts, blockers, opts) => {
  if (!SYS.fromMain(e) || !enabled()) return { id: null };
  if (FAKE_TRICK) {
    const id = fakeTrick(); const i = L.TRICK_IDS.indexOf(id);
    const dots = L.TRICK_IDS.map((x, k) => (k < i ? 'past' : k === i ? 'today' : 'rest'));
    return { id, again: false, n: i + 1, dots, last: i === L.TRICK_IDS.length - 1, fake: true };
  }
  if (FAKE) return { id: null };
  const peek = !!(opts && typeof opts === 'object' && opts.peek === true); // 시작 화면: 고르기만 하고 봄으로 적지 않는다(카드는 그날 첫 답이 끝날 때 붙는다)
  const setup = S.setupState || {};
  const base = { ...cleanFacts(facts), managed: MANAGED, setup: { doneAt: setup.doneAt, metAt: setup.metAt, dismissedAt: setup.dismissedAt } };
  const now = Date.now();
  if (!L.tipsGateOpen(state(), base, now)) return { id: null }; // 끔·개발용 홈·첫 설정 전·첫 만남 유예면 씀 신호(파일·텔레그램 점검)도 읽지 않는다
  const f = { ...base, ...(await trickSignals()) };
  const r = L.pickTrick({ now, state: state(), facts: f, blockers: cleanBlockers(blockers) });
  let next = r.mark.length ? L.trickUsedState(state(), r.mark, now) : state();
  if (r.id && !r.again && !peek) next = L.trickShownState(next, r.id, now);
  if (next !== state() && !commit(next)) return { id: null };
  if (!r.id) return { id: null };
  return { id: r.id, again: r.again, n: r.n, dots: r.dots, last: r.last };
});
// 「해 보기」: 그 재주를 씀으로 적는다
ipcMain.handle('tips:trick-used', (e, id) => {
  if (!SYS.fromMain(e) || !enabled() || !L.TRICK_IDS.includes(id)) return { ok: false };
  if (state().trick.used[id]) return { ok: true };
  return { ok: commit(L.trickUsedState(state(), id, Date.now())) };
});
// 「다음에」: 봄을 되돌려 내일 같은 칸을 다시 보인다(3번째는 그대로 봄)
ipcMain.handle('tips:trick-later', (e, id) => {
  if (!SYS.fromMain(e) || !enabled() || !L.TRICK_IDS.includes(id)) return { ok: false };
  return { ok: commit(L.trickLaterState(state(), id)) };
});
ipcMain.handle('tips:set-off', (e, off) => {
  if (!SYS.fromMain(e) || !enabled() || typeof off !== 'boolean') return { ok: false };
  return { ok: commit(L.validateTipsState({ ...state(), off })), off };
});
