'use strict';
// @MX:NOTE 기능 소개(시점별 사용법 안내) 판정. 어떤 소개를 지금 띄울지 고르는 순수 함수와 <홈>/data/tips.json 의 모양·읽기·쓰기. Part of the lib module: Node loads it through app/lib.js.
// @MX:SPEC docs/specs/tips.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
const { readRegular, writeJsonAtomic } = isNode ? require('./workspace-data') : globalThis.MaruLibParts;

// 소개 일곱 개. 배열 순서가 우선순위다(조건을 채운 소개가 여럿이면 앞의 것 하나만 띄운다). memfix 는 mem 의 다음 단계다
const TIP_IDS = ['mem', 'memfix', 'level', 'todo', 'proj', 'newchat', 'reply'];
const TIP_MEM_AT = 10; // 기억 보기 소개: 기억 개수
const TIP_REPLY_AT = 5; // 답글 소개: 한 대화에서 보낸 메시지 수
const TIP_SHOWN_MAX = 3; // 이 횟수만큼 보이면 본 것으로 적는다
const TIP_GRACE_MS = 24 * 60 * 60 * 1000; // 첫 만남을 마치거나 닫은 뒤 띄우지 않는 시간
const TIPS_MAX_BYTES = 4096;

// 오늘의 재주 일곱 개. 배열 순서가 날짜로 넘어가는 순서다(docs/specs/tricks.md R1)
const TRICK_IDS = ['cal', 'widget', 'brief', 'proj', 'mac', 'squad', 'tg'];
const TRICK_SHOWN_MAX = 3; // 이 횟수만큼 보이면 「다음에」를 눌러도 본 것으로 둔다

function defaultTipsState() { return { v: 1, off: false, seen: {}, shown: {}, used: {}, lastShownAt: null, trick: { seen: {}, used: {}, shown: {} } }; }
const isoOrNull = (s) => (typeof s === 'string' && s.length <= 40 && /^\d{4}-\d{2}-\d{2}T/.test(s) && Number.isFinite(Date.parse(s)) ? s : null);
const plain = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
// 상태 파일의 값 -> 검증한 상태|null. 알 수 없는 키와 알 수 없는 소개 이름은 버린다. 값이 나쁜 칸은 기본값으로 둔다
function validateTipsState(o) {
  if (!plain(o) || o.v !== 1) return null;
  const out = defaultTipsState();
  out.off = o.off === true;
  for (const id of TIP_IDS) {
    if (plain(o.seen)) { const t = isoOrNull(o.seen[id]); if (t) out.seen[id] = t; }
    if (plain(o.used)) { const t = isoOrNull(o.used[id]); if (t) out.used[id] = t; }
    if (plain(o.shown) && Number.isInteger(o.shown[id]) && o.shown[id] > 0) out.shown[id] = Math.min(o.shown[id], 99);
  }
  out.lastShownAt = isoOrNull(o.lastShownAt);
  const tk = plain(o.trick) ? o.trick : {};
  for (const id of TRICK_IDS) {
    if (plain(tk.seen)) { const t = isoOrNull(tk.seen[id]); if (t) out.trick.seen[id] = t; }
    if (plain(tk.used)) { const t = isoOrNull(tk.used[id]); if (t) out.trick.used[id] = t; }
    if (plain(tk.shown) && Number.isInteger(tk.shown[id]) && tk.shown[id] > 0) out.trick.shown[id] = Math.min(tk.shown[id], 99);
  }
  return out;
}
function parseTipsState(res) {
  if (!res || res.truncated || typeof res.text !== 'string') return null;
  try { return validateTipsState(JSON.parse(res.text)); } catch { return null; }
}
function loadTipsState(file) { return parseTipsState(readRegular(file, TIPS_MAX_BYTES, false)); } // 없거나 망가졌으면 null(부르는 쪽이 기본값을 쓴다)
function saveTipsState(file, st) { const v = validateTipsState(st); return v ? writeJsonAtomic(file, v, 'tips') : false; }

const localDay = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); };
// 소개의 조건을 채웠는가. facts: { memories, level, todos, projects, precompact, replyCount, memViewOpen }
function tipCond(id, facts, state) {
  const f = facts || {};
  const n = (v) => (Number.isFinite(v) ? v : 0);
  if (id === 'mem') return n(f.memories) >= TIP_MEM_AT;
  if (id === 'memfix') return !!state.seen.mem && f.memViewOpen === true;
  if (id === 'level') return n(f.level) >= 2;
  if (id === 'todo') return n(f.todos) >= 1;
  if (id === 'proj') return n(f.projects) >= 1;
  if (id === 'newchat') return f.precompact === true;
  if (id === 'reply') return n(f.replyCount) >= TIP_REPLY_AT;
  return false;
}
// 소개·재주가 함께 쓰는 피로 규칙의 앞부분: 끔·개발용 홈·첫 설정 전·첫 만남 뒤 24시간이면 닫힌다
function tipsGateOpen(st, f, now) {
  if (st.off || f.managed !== true || !Number.isFinite(now)) return false; // 개발용 홈(관리형이 아님)은 저장하지 못해 같은 소개가 되풀이되므로 띄우지 않는다
  const setup = f.setup || {};
  if (!isoOrNull(setup.doneAt)) return false; // 첫 설정이 끝나기 전
  const metEnd = Math.max(Date.parse(isoOrNull(setup.metAt) || '') || 0, Date.parse(isoOrNull(setup.dismissedAt) || '') || 0);
  if (metEnd && now - metEnd < TIP_GRACE_MS) return false; // 첫 만남을 마치거나 닫은 뒤 24시간
  return true;
}
// @MX:ANCHOR [tips-pick] 지금 띄울 기능 소개 하나를 고르는 판정(순수). 피로 규칙(첫 설정·첫 만남 유예·하루 1개·겹침)이 여기에 있다
// @MX:SPEC docs/specs/tips.md
// 지금 띄울 소개를 고른다(순수).
// now: 지금 시각(ms). state: 검증한 tips 상태. facts: tipCond 가 읽는 값 + managed(관리형 홈인가), setup({ doneAt, metAt, dismissedAt }), targets({ id: 가리킬 요소가 보이는가 }).
// blockers: { meeting, modal, ask, update, busy } 하나라도 참이면 미룬다.
// -> { id: 소개 이름|null, mark: [이미 쓴 기능이라 본 것으로 적을 이름] }
function pickTip({ now, state, facts, blockers }) {
  const none = { id: null, mark: [] };
  const st = validateTipsState(state) || defaultTipsState();
  const f = facts || {}; const b = blockers || {};
  if (!tipsGateOpen(st, f, now)) return none;
  const mark = [];
  for (const id of TIP_IDS) if (!st.seen[id] && st.used[id] && tipCond(id, f, st)) mark.push(id); // 이미 쓴 기능은 소개하지 않고 본 것으로 적는다
  if (b.meeting || b.modal || b.ask || b.update || b.busy) return { id: null, mark };
  const last = Date.parse(st.lastShownAt || '');
  if (Number.isFinite(last) && localDay(last) === localDay(now)) return { id: null, mark }; // 하루에 하나
  const targets = f.targets || {};
  for (const id of TIP_IDS) {
    if (st.seen[id] || mark.includes(id) || (st.shown[id] || 0) >= TIP_SHOWN_MAX) continue;
    if (!tipCond(id, f, st) || targets[id] === false) continue;
    return { id, mark };
  }
  return { id: null, mark };
}
// 소개를 띄웠다고 적은 새 상태(순수). 세 번째로 보이면 본 것으로 적는다
function tipShownState(state, id, now) {
  const st = validateTipsState(state) || defaultTipsState();
  if (!TIP_IDS.includes(id)) return st;
  const at = new Date(now).toISOString();
  const n = (st.shown[id] || 0) + 1;
  const next = { ...st, shown: { ...st.shown, [id]: n }, lastShownAt: at };
  if (n >= TIP_SHOWN_MAX) next.seen = { ...st.seen, [id]: at };
  return validateTipsState(next);
}
// 본 것으로 적은 새 상태(순수). 이미 적었으면 그대로
function tipSeenState(state, ids, now) {
  const st = validateTipsState(state) || defaultTipsState();
  const at = new Date(now).toISOString();
  const seen = { ...st.seen };
  for (const id of ids) if (TIP_IDS.includes(id) && !seen[id]) seen[id] = at;
  return validateTipsState({ ...st, seen });
}
// 쓴 기능으로 적은 새 상태(순수)
function tipUsedState(state, id, now) {
  const st = validateTipsState(state) || defaultTipsState();
  if (!TIP_IDS.includes(id) || st.used[id]) return st;
  return validateTipsState({ ...st, used: { ...st.used, [id]: new Date(now).toISOString() } });
}

// @MX:ANCHOR [trick-pick] 오늘의 재주 하나를 고르는 판정(순수). 순서·하루 한도(tips 말풍선과 lastShownAt 공유)·씀 신호가 여기에 있다
// @MX:SPEC docs/specs/tricks.md
// now, state: pickTip 과 같다. facts: managed, setup, projects, widgets(설치된 위젯 수), briefs(brief 예약 수), telegram(점검이 켜짐). blockers: pickTip 과 같다.
// -> { id: 재주 이름|null, again: 오늘 이미 띄운 재주를 다시 알리는 것(카드는 붙이지 않는다), mark: [씀으로 적을 이름], n: 「재주 n/7」, dots: 일곱 칸('past'|'today'|'rest'), last: 오늘 칸이 마지막 남은 칸인가 }
function pickTrick({ now, state, facts, blockers }) {
  const none = { id: null, again: false, mark: [] };
  const st = validateTipsState(state) || defaultTipsState();
  const f = facts || {}; const b = blockers || {};
  if (!tipsGateOpen(st, f, now)) return none;
  const num = (v) => (Number.isFinite(v) ? v : 0);
  const tr = st.trick;
  const sig = { widget: num(f.widgets) >= 1, brief: num(f.briefs) >= 1, proj: num(f.projects) >= 1 || !!st.used.proj, tg: f.telegram === true };
  const mark = TRICK_IDS.filter((id) => sig[id] && !tr.used[id]);
  const used = (id) => !!tr.used[id] || mark.includes(id);
  const done = (id) => !!tr.seen[id] || used(id);
  const build = (id, again) => {
    const dots = TRICK_IDS.map((x) => (x === id ? 'today' : done(x) ? 'past' : 'rest'));
    return { id, again, mark, n: dots.filter((d) => d !== 'rest').length, dots, last: TRICK_IDS.every((x) => x === id || done(x)) };
  };
  const today = localDay(now);
  for (const id of TRICK_IDS) { // 오늘 이미 띄운 재주
    const at = Date.parse(tr.seen[id] || '');
    if (Number.isFinite(at) && localDay(at) === today && !used(id)) return build(id, true);
  }
  if (b.meeting || b.modal || b.ask || b.update || b.busy) return { ...none, mark };
  const last = Date.parse(st.lastShownAt || '');
  if (Number.isFinite(last) && localDay(last) === today) return { ...none, mark }; // 하루에 하나(tips 와 함께)
  const id = TRICK_IDS.find((x) => !done(x));
  return id ? build(id, false) : { ...none, mark };
}
const trickCopy = (st) => validateTipsState(st) || defaultTipsState();
// 재주 카드를 띄웠다고 적은 새 상태(순수): 봄·보인 횟수·lastShownAt
function trickShownState(state, id, now) {
  const st = trickCopy(state);
  if (!TRICK_IDS.includes(id)) return st;
  const at = new Date(now).toISOString();
  const tr = st.trick;
  return validateTipsState({ ...st, lastShownAt: at, trick: { ...tr, seen: { ...tr.seen, [id]: at }, shown: { ...tr.shown, [id]: (tr.shown[id] || 0) + 1 } } });
}
// 「다음에」: 봄을 되돌려 내일 같은 칸을 다시 보인다. 3번 보였으면 봄으로 둔다
function trickLaterState(state, id) {
  const st = trickCopy(state);
  const tr = st.trick;
  if (!TRICK_IDS.includes(id) || (tr.shown[id] || 0) >= TRICK_SHOWN_MAX || tr.used[id]) return st;
  const seen = { ...tr.seen }; delete seen[id];
  return validateTipsState({ ...st, trick: { ...tr, seen } });
}
// 「해 보기」·씀 신호: 씀으로 적는다
function trickUsedState(state, ids, now) {
  const st = trickCopy(state);
  const tr = st.trick;
  const used = { ...tr.used };
  for (const id of [].concat(ids)) if (TRICK_IDS.includes(id) && !used[id]) used[id] = new Date(now).toISOString();
  return validateTipsState({ ...st, trick: { ...tr, used } });
}

const api = {
  TIP_IDS, TIP_MEM_AT, TIP_REPLY_AT, TIP_SHOWN_MAX, TIP_GRACE_MS, TRICK_IDS, TRICK_SHOWN_MAX, defaultTipsState, validateTipsState, parseTipsState, loadTipsState, saveTipsState,
  pickTip, tipShownState, tipSeenState, tipUsedState, tipsGateOpen, pickTrick, trickShownState, trickLaterState, trickUsedState,
};
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
