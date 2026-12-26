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

const api = { LEARNED_NAME_RE, LEARNED_ACTS, LEARNED_REASONS, learnedParse, learnedActCheck, learnedReason, learnedView };
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
