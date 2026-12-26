'use strict';
// @MX:NOTE 설정 「익힌 일」(skill-learn R68~R70)의 순수 함수: 뒤에서 부른 skill-learn.py 답 읽기, 조작 인자 검증, 화면에 그릴 모양.
// @MX:SPEC docs/specs/skill-learn.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;

const LEARNED_NAME_RE = /^[a-z0-9][a-z0-9-]{0,40}$/; // scripts/skill-learn.py NAME_RE 와 같다
const LEARNED_ACTS = ['rest', 'wake', 'pin', 'unpin', 'restore', 'revert'];
const LEARNED_PILL = { trial: 'try', verified: 'ok', resting: 'rest', archived: 'arch' };
const LEARNED_REASONS = ['gone', 'edited', 'name'];

const lrText = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

// `skill-learn.py list` 의 JSON 한 줄 -> { skills, others } | null. 이름 꼴·상태 밖의 것은 버린다
function learnedParse(stdout) {
  let o; try { o = JSON.parse(stdout); } catch { return null; }
  if (!o || o.ok !== true || !Array.isArray(o.skills) || !Array.isArray(o.others)) return null;
  const skills = o.skills.filter((s) => s && LEARNED_NAME_RE.test(String(s.name || '')) && (s.status === 'reverted' || Object.prototype.hasOwnProperty.call(LEARNED_PILL, s.status)) && Number.isInteger(s.made))
    .map((s) => ({ name: s.name, label: lrText(s.label, 40) || s.name, description: lrText(s.description, 200), body: lrText(s.body, 8000), status: s.status,
      uses: Number.isInteger(s.uses) && s.uses > 0 ? s.uses : 0, last_used: /^\d{4}-\d{2}-\d{2}$/.test(String(s.last_used)) ? s.last_used : null,
      pinned: s.pinned === true, made: s.made, n: Number.isInteger(s.n) && s.n > 0 ? s.n : null, edited: s.edited === true }));
  const others = o.others.filter((s) => s && typeof s.name === 'string').slice(0, 100).map((s) => ({ name: lrText(s.name, 60), description: lrText(s.description, 200) }));
  return { skills, others };
}
// 렌더러가 보낸 조작이 지금 칸의 것이고 꼴이 맞는가. 상태 파일에 있는 이름인지는 main 과 skill-learn.py 가 다시 본다
function learnedActCheck(act, space, name, cur) {
  return LEARNED_ACTS.includes(act) && typeof space === 'string' && space === cur && typeof name === 'string' && LEARNED_NAME_RE.test(name);
}
// skill-learn.py 종료 코드 -> 화면에 알릴 까닭
function learnedReason(code) { return code === 2 ? 'gone' : code === 3 ? 'edited' : code === 4 ? 'name' : 'fail'; }

function learnedDay(sec, lang) { return new Date(sec * 1000).toLocaleDateString(lang === 'en' ? 'en-US' : 'ko-KR', { month: 'long', day: 'numeric' }); }
function learnedIsoDay(iso, lang) { const [y, m, d] = iso.split('-').map(Number); return learnedDay(new Date(y, m - 1, d, 12).getTime() / 1000, lang); }

// 화면 모양. seen: 이 칸에서 마지막으로 본 것 가운데 가장 새 made(초). T(key, params) 는 렌더러의 번역 함수
// 「새로 익힘」은 수습 중이고 익힌 지 7일 안인 것만(처음 열었을 때 오래된 것·쉬는 것까지 새것으로 보이지 않게)
const LEARNED_NEW_DAYS = 7;
function learnedView(data, { T, lang, seen, now }) {
  const nowSec = Math.floor((now || Date.now()) / 1000);
  const rows = (data ? data.skills : []).map((s) => {
    if (s.status === 'reverted') return { kind: 'done', name: s.name, title: s.label };
    const meta = [];
    meta.push(s.uses ? T('learned.meta.used', { n: s.uses }) : T('learned.meta.unused'));
    meta.push(s.uses && s.last_used ? T('learned.meta.last', { d: learnedIsoDay(s.last_used, lang) }) : T('learned.meta.made', { d: learnedDay(s.made, lang) }));
    if (s.n) meta.push(T('learned.meta.from', { n: s.n }));
    const live = s.status !== 'archived';
    return { kind: 'row', name: s.name, title: s.label, desc: s.description, body: s.body, meta: meta.join(' · '), status: s.status, pill: LEARNED_PILL[s.status],
      on: s.status === 'trial' || s.status === 'verified', sw: live && !s.edited, pinned: s.pinned, edited: s.edited, isNew: s.status === 'trial' && s.made > (seen || 0) && s.made > nowSec - LEARNED_NEW_DAYS * 86400 };
  });
  return { rows, count: rows.filter((r) => r.kind === 'row').length, newCount: rows.filter((r) => r.isNew).length,
    newest: (data ? data.skills : []).reduce((m, s) => Math.max(m, s.made), 0), others: data ? data.others : [], empty: !!data && !rows.length && !data.others.length };
}

// ---- 맡긴다 1차(R71~R80): 요일 판정과 스위치·질문 상태. 판정은 여기 한 곳에만 있다 ----
const ROUTINE_WINDOW = 42; const ROUTINE_MIN_WEEKS = 4; const ROUTINE_HOUR = 8; const ROUTINE_TIME = '09:00'; const ROUTINE_MAX_NO = 2;
const ROUTINE_WAIT_MS = 30 * 24 * 3600 * 1000;
const ROUTINE_ANSWERS = ['yes', 'no', 'cancel', 'stop'];
const ROUTINE_SCHED_RE = /^[a-z0-9-]{1,32}$/;
const lrObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
// 없는 날짜(2026-02-31)는 Date 가 다음 달로 넘기므로, 다시 만든 날짜가 같을 때만 받는다
const dayNo = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso));
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === m[2] - 1 && d.getUTCDate() === +m[3] ? d.getTime() / 86400000 : null;
};
const dowOfDay = (n) => new Date(n * 86400000).getUTCDay();
const localDay = (ms) => { const d = new Date(ms); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };

// skill-use.jsonl -> Map(이름 -> 쓰인 날짜의 Set). 깨진 줄은 건너뛴다
function routineUse(text) {
  const out = new Map();
  for (const line of String(text || '').split('\n')) {
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (!lrObj(o) || dayNo(o.d) === null || !lrObj(o.s)) continue;
    for (const [name, v] of Object.entries(o.s)) {
      if (!LEARNED_NAME_RE.test(name) || !lrObj(v) || !((Number(v.user) || 0) + (Number(v.model) || 0) > 0)) continue;
      if (!out.has(name)) out.set(name, new Set());
      out.get(name).add(o.d);
    }
  }
  return out;
}
// 어제까지 42일에서 요일 하나가 세 조건을 모두 지나면 { dow, weeks, last }, 아니면 null. today: 이 맥의 날짜 YYYY-MM-DD
function routineDay(dates, today) {
  const now = dayNo(today);
  if (now === null) return null;
  const used = new Set();
  for (const d of dates || []) { const n = dayNo(d); if (n !== null && n >= now - ROUTINE_WINDOW && n <= now - 1) used.add(n); }
  for (let dow = 0; dow < 7; dow++) {
    const mine = [...used].filter((n) => dowOfDay(n) === dow);
    const newest = now - 1 - ((dowOfDay(now - 1) - dow + 7) % 7);
    if (mine.length >= ROUTINE_MIN_WEEKS && (used.has(newest) || used.has(newest - 7)) && mine.length * 5 >= used.size * 3) return { dow, weeks: mine.length, last: Math.max(...mine) };
  }
  return null;
}
// data/state/skill-routine.json -> { v: 1, on, items: { 이름: { at, answer, no, sched, retry? } } } | null(깨짐). 사용자 글은 담지 않는다
function routineParse(text) {
  let o; try { o = JSON.parse(text); } catch { return null; }
  if (!lrObj(o) || o.v !== 1 || typeof o.on !== 'boolean' || !lrObj(o.items)) return null;
  const items = {};
  for (const [name, v] of Object.entries(o.items)) {
    if (!LEARNED_NAME_RE.test(name) || !lrObj(v) || !Number.isFinite(v.at)) continue;
    items[name] = { at: v.at, answer: ROUTINE_ANSWERS.includes(v.answer) ? v.answer : null, no: Number.isInteger(v.no) && v.no > 0 ? v.no : 0, sched: typeof v.sched === 'string' && ROUTINE_SCHED_RE.test(v.sched) ? v.sched : null, ...(v.retry === true ? { retry: true } : {}) };
  }
  return { v: 1, on: o.on, items };
}
const routineNew = () => ({ v: 1, on: true, items: {} });
// 깨진 상태 파일을 대신할 새 상태: 거절 기록을 알 수 없으므로 모든 절차를 30일 동안 묻지 않는다
const routineRecovered = (names, nowMs) => ({ v: 1, on: true, items: Object.fromEntries(names.map((n) => [n, { at: nowMs, answer: 'cancel', no: 0, sched: null }])) });
// maru-skills.json -> 마루 절차 [{ name, label, status, shas }]. 같은 이름은 뒤의 것이 이긴다
function routineSkills(text) {
  let o; try { o = JSON.parse(text); } catch { return []; }
  if (!lrObj(o) || o.v !== 1 || !Array.isArray(o.skills)) return [];
  const out = new Map();
  for (const e of o.skills) {
    if (!lrObj(e) || !LEARNED_NAME_RE.test(String(e.name || ''))) continue;
    const label = typeof e.label === 'string' ? cleanLabel(e.label) : '';
    out.set(e.name, { name: e.name, label: label || e.name, status: e.status, shas: [e.sha256, e.next_sha].filter((x) => typeof x === 'string') });
  }
  return [...out.values()];
}
// 한 줄 이름: 제어·방향 바꿈·폭 없는 글자, 줄바꿈, 낫표·따옴표·백틱·꺾쇠를 빼고 40자. 「시작」 문장과 알림의 제목은 이 함수를 지난다
const cleanLabel = (s) => [...String(s).replace(/[\p{Cc}\p{Cf}\u2028\u2029「」『』"'`<>«»‹›‘-‟〈-》＂＇＜＞｀]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, 40).join('');
// retry: 「등록」의 저장이 실패한 물음. 30일을 기다리지 않고 다음 날 다시 물을 수 있다
const routineAskable = (item, nowMs) => !item || (item.no < ROUTINE_MAX_NO && (item.retry ? localDay(item.at) < localDay(nowMs) : nowMs - item.at >= ROUTINE_WAIT_MS));
const routineOpen = (item, nowMs) => !!item && item.answer === null && nowMs - item.at < ROUTINE_WAIT_MS;
// 오늘 물을 하나. spaces: [{ space, st, skills(지금 돌 수 있는 것), use(skill-use.jsonl 글), given(맡긴 이름의 Set) }]. count: 예약 수
// -> { space, name, label, dow } | null. 08:00 전, 오늘 이미 물음(모든 칸), 예약이 상한이면 null
function routineChoose(spaces, count, max, nowMs) {
  const today = localDay(nowMs);
  if (new Date(nowMs).getHours() < ROUTINE_HOUR || !Number.isInteger(count) || count >= max) return null;
  // 마지막으로 물은 시각이 미래면(시계를 되돌림) 하루 1건을 셀 수 없으므로 묻지 않는다
  if (spaces.some((s) => s.st && Object.values(s.st.items).some((i) => i.at > nowMs || localDay(i.at) === today))) return null;
  const found = [];
  for (const s of spaces) {
    if (!s.st || !s.st.on) continue;
    const use = routineUse(s.use);
    for (const k of s.skills) {
      if (k.status !== 'verified' || s.given.has(k.name) || !routineAskable(s.st.items[k.name], nowMs)) continue;
      const d = routineDay(use.get(k.name), today);
      if (d) found.push({ space: s.space, name: k.name, label: k.label, dow: d.dow, weeks: d.weeks, last: d.last });
    }
  }
  found.sort((a, b) => b.weeks - a.weeks || b.last - a.last || (a.name < b.name ? -1 : 1));
  return found.length ? { space: found[0].space, name: found[0].name, label: found[0].label, dow: found[0].dow } : null;
}
// 물음(answer null)·답을 적은 새 상태. 「맞지 않음」만 횟수를 센다
function routineSet(st, name, answer, nowMs, sched, retry) {
  const old = st.items[name];
  return { ...st, items: { ...st.items, [name]: { at: nowMs, answer, no: (old ? old.no : 0) + (answer === 'no' ? 1 : 0), sched: sched || null, ...(retry ? { retry: true } : {}) } } };
}

const api = { LEARNED_NAME_RE, LEARNED_ACTS, LEARNED_REASONS, learnedParse, learnedActCheck, learnedReason, learnedView,
  ROUTINE_WINDOW, ROUTINE_TIME, ROUTINE_HOUR, ROUTINE_WAIT_MS, routineUse, routineDay, routineParse, routineNew, routineRecovered, routineSkills, cleanLabel, routineAskable, routineOpen, routineChoose, routineSet, localDay };
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
