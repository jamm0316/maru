'use strict';
// @MX:NOTE 앱 안 알림(토스트·모아 보기) 판정: 알림 한 건의 모양, 목록 파일 읽기·쓰기, 토스트로 띄울지, 보이는 글. Part of the lib module: Node loads it through app/lib.js, the renderer through a script tag.
// @MX:SPEC docs/specs/notices.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
const { talkLine, logAtMs, plausibleLogAt } = isNode ? require('./base') : globalThis.MaruLibParts;
const { readRegular, writeJsonAtomic, looksSecret } = isNode ? require('./workspace-data') : globalThis.MaruLibParts;
const { cleanDisplay } = isNode ? require('./setup-children') : globalThis.MaruLibParts;
const { talkDropMarks, readReactOf, surfaceParse, talkPreview } = isNode ? require('./surface-talk') : globalThis.MaruLibParts;

const NOTICE_MAX = 200; // 앱이 만든 알림을 이만큼만 남긴다(오래된 것부터 버린다)
const NOTICE_KEEP_DAYS = 30; // 이보다 오래된 알림은 버린다
const NOTICE_FILE_MAX = 256 * 1024;
const NOTICE_NAME_MAX = 80; const NOTICE_LINE_MAX = 160;
const NOTICE_KINDS = ['turn', 'mem', 'sched'];
const NOTICE_TARGETS = ['ws', 'appr', 'mem', 'sched', 'bell'];
const NOTICE_TOAST_MS = 6000; const NOTICE_TOAST_LONG_MS = 12000; // 보통 알림 / 승인·답 기다림(사용자가 할 일이 있다)
const NOTICE_TOAST_SHOW = 3; // 한 번에 보이는 토스트 수. 넘치면 뒤로 겹친 장과 「N개 더」
const NOTICE_ID_RE = /^[a-z0-9]{6,24}$/;
const NOTICE_WS_RE = /^[A-Za-z0-9_-]{1,64}$/;
const NOTICE_SPACE_RE = /^(?:me|company\/[a-z0-9][a-z0-9-]{0,39})$/;
const NOTICE_AT_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
// 로그·결정 알림 중 토스트로 띄우는 것(사용자가 알아야 하는 실패·되돌림·마루가 적은 결정). 나머지(회고 완료·변경 없음 등)는 모아 보기에만
const NOTICE_TOAST_CODES = ['reflect.rollback', 'dream.rollback', 'dream.snapshotFail', 'reflect.fail', 'dream.fail', 'reflect.failAuth', 'dream.failAuth', 'reflect.failEnv', 'dream.failEnv', 'decision.auto'];
// 모아 보기 단추의 안 읽음 점을 켜지 않는 조용한 알림(자주 오고 할 일이 없다)
const NOTICE_QUIET_CODES = ['reflect.commit', 'reflect.noChange', 'reflect.quests', 'dream.commit', 'dream.noChange', 'dream.sweep', 'notice.mem'];
const noticeQuiet = (e) => !!e && NOTICE_QUIET_CODES.includes(e.code);

const clip = (s, max) => cleanDisplay(typeof s === 'string' ? s : '', max);
const okAt = (at) => typeof at === 'string' && NOTICE_AT_RE.test(at);

// 대상(누르면 갈 곳) 하나를 검사한다. 틀리면 null
function noticeTarget(t) {
  if (!t || typeof t !== 'object' || !NOTICE_TARGETS.includes(t.t)) return null;
  if (t.t === 'ws') return NOTICE_WS_RE.test(String(t.id || '')) ? { t: 'ws', id: t.id } : null;
  if (t.t === 'appr') return ['squad', 'skill', 'widget', 'decision'].includes(t.kind) && /^[A-Za-z0-9._-]{1,80}$/.test(String(t.slug || '')) ? { t: 'appr', kind: t.kind, slug: t.slug } : null;
  if (t.t === 'mem') return { t: 'mem', slug: typeof t.slug === 'string' && /^(?:company\/[a-z0-9][a-z0-9-]{0,39}\/)?[a-z0-9][a-z0-9_-]{0,79}$/.test(t.slug) ? t.slug : '' };
  if (t.t === 'sched') return /^[a-z0-9][a-z0-9-]{0,63}$/.test(String(t.id || '')) ? { t: 'sched', id: t.id } : null;
  return { t: 'bell' };
}
// @MX:ANCHOR [notice-valid] 앱이 만든 알림 한 건의 모양. 파일·IPC 에서 온 값은 이 함수를 지나야 쓴다
// @MX:SPEC docs/specs/notices.md
function validNotice(n) {
  if (!n || typeof n !== 'object' || !NOTICE_KINDS.includes(n.kind) || !okAt(n.at) || !NOTICE_ID_RE.test(String(n.id || ''))) return null;
  const target = noticeTarget(n.target); if (!target) return null;
  const out = { id: n.id, at: n.at, kind: n.kind, space: NOTICE_SPACE_RE.test(String(n.space || '')) ? n.space : 'me', name: clip(n.name, NOTICE_NAME_MAX), l1: clip(n.l1, NOTICE_LINE_MAX), l2: clip(n.l2, NOTICE_LINE_MAX), target };
  if (n.kind === 'turn') { if (!NOTICE_WS_RE.test(String(n.ws || ''))) return null; out.ws = n.ws; out.wait = n.wait === true; out.breed = typeof n.breed === 'string' && /^[a-z-]{1,24}$/.test(n.breed) ? n.breed : null; }
  if (n.kind === 'mem') out.n = Number.isInteger(n.n) && n.n > 0 && n.n < 1000 ? n.n : 1;
  if (n.kind === 'sched') out.ok = n.ok === true;
  return out;
}
// 오래된 것·형식 밖을 버리고 최신순으로 상한까지
function noticePrune(items, nowMs = Date.now()) {
  const min = nowMs - NOTICE_KEEP_DAYS * 86400000;
  const seen = new Set();
  return (Array.isArray(items) ? items : []).map(validNotice).filter((n) => {
    if (!n || seen.has(n.id)) return false; seen.add(n.id);
    const t = logAtMs(n.at); return Number.isFinite(t) && t >= min && t <= nowMs + 86400000;
  }).sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, NOTICE_MAX);
}
function noticeState(raw, nowMs = Date.now()) {
  const o = raw && typeof raw === 'object' ? raw : {};
  return { cleared: okAt(o.cleared) ? o.cleared : '', items: noticePrune(o.items, nowMs) };
}
function noticeAdd(st, n, nowMs = Date.now()) {
  const v = validNotice(n); const s = noticeState(st, nowMs);
  if (!v) return s;
  return { cleared: s.cleared, items: noticePrune([v, ...s.items], nowMs) };
}
// <data>/notices.json: { version:1, cleared, items } — 망가졌으면 null
function readNoticeFile(file, nowMs = Date.now()) {
  const r = readRegular(file, NOTICE_FILE_MAX, false);
  if (!r) return { status: 'missing', data: noticeState(null) };
  if (r.truncated) return { status: 'corrupt', data: noticeState(null) };
  let o = null; try { o = JSON.parse(r.text); } catch { o = null; }
  if (!o || o.version !== 1) return { status: 'corrupt', data: noticeState(null) };
  return { status: 'ok', data: noticeState(o, nowMs) };
}
function saveNoticeFile(file, st, nowMs = Date.now()) {
  const s = noticeState(st, nowMs);
  return writeJsonAtomic(file, { version: 1, cleared: s.cleared, items: s.items }, 'notices');
}
// 모아 보기 목록에 합치는 모양: 로그 알림과 같은 { at, code } 에 알림의 값을 붙인다
const noticeEvents = (st) => noticeState(st).items.map((n) => ({ ...n, code: 'notice.' + n.kind }));
// 「모두 지우기」 뒤의 것만
const noticeAfter = (list, cleared) => (Array.isArray(list) ? list : []).filter((e) => e && (!okAt(cleared) || (typeof e.at === 'string' && e.at > cleared)));

// 답의 마지막 기록 줄에서 알림 두 줄을 뽑는다: 화면 블록 제목이 있으면 [제목, 첫 문장], 없으면 [첫 문장, '']. 답이 아니거나 비밀처럼 보이면 null
function noticeTurnLines(tailText) {
  try {
    if (typeof tailText !== 'string') return null;
    const lines = talkDropMarks(tailText).split('\n');
    let i = lines.length - 1; while (i >= 0 && !lines[i].trim()) i--;
    if (i < 0) return null;
    const c = talkLine(lines[i]);
    if (!c || c.lost || c.role !== 'assistant' || !c.text) return null;
    const pv = talkPreview(tailText); const first = pv && pv.role === 'assistant' ? pv.text : '';
    let title = '';
    const body = readReactOf(c.text).text.split('\n'); let inSurf = false; let buf = []; let last = null;
    for (const raw of body) {
      const t = raw.trim();
      if (!inSurf && t === '```maru-surface') { inSurf = true; buf = []; continue; }
      if (inSurf && /^`{3,}$/.test(t)) { inSurf = false; last = buf.join('\n'); continue; }
      if (inSurf) buf.push(raw);
    }
    if (last !== null) { const s = surfaceParse(last); if (s.ok && s.title) title = clip(s.title, NOTICE_LINE_MAX); }
    if (title && looksSecret(title)) title = '';
    if (!title && !first) return null;
    return title ? { l1: title, l2: clip(first, NOTICE_LINE_MAX) } : { l1: clip(first, NOTICE_LINE_MAX), l2: '' };
  } catch { return null; }
}
// 새로 생긴 승인 대기: 처음 부를 때(prev=null)는 알리지 않고 기준만 잡는다
function noticeNewApprovals(prev, approvals) {
  const list = Array.isArray(approvals) ? approvals.filter((a) => a && typeof a.kind === 'string' && typeof a.slug === 'string') : [];
  const keys = new Set(list.map((a) => a.kind + ':' + a.slug));
  const fresh = prev instanceof Set ? list.filter((a) => !prev.has(a.kind + ':' + a.slug)) : [];
  return { keys, fresh };
}
// 새로 생긴 로그·결정 알림 중 토스트로 띄울 것: 처음(prev=null)은 가장 최근 시각만 기준으로 잡는다
function noticeNewEvents(prev, events, nowMs = Date.now()) {
  const list = (Array.isArray(events) ? events : []).filter((e) => e && typeof e.code === 'string' && plausibleLogAt(e.at, nowMs));
  const newest = list.reduce((m, e) => (e.at > m ? e.at : m), typeof prev === 'string' ? prev : '');
  const fresh = typeof prev === 'string' ? list.filter((e) => e.at > prev && NOTICE_TOAST_CODES.includes(e.code)) : [];
  return { at: newest, fresh };
}
// 앱이 앞에 있으면 앱 안 토스트, 뒤에 있으면(숨김·최소화·다른 앱·화면 잠김) 맥 알림
const noticeRoute = ({ visible, focused, locked }) => (visible && focused && !locked ? 'toast' : 'os');

// @MX:ANCHOR [notice-text] 알림 한 건의 보이는 글(머리·본문 두 줄·단추). 토스트·모아 보기·맥 알림이 같은 함수를 쓴다
// @MX:SPEC docs/specs/notices.md
// e: 앱 알림(code notice.*)·로그 알림(code reflect.*·dream.*·decision.auto)·승인 대기({ code:'appr', kind, slug, name }). T: (key, params) => 글
function noticeText(e, T) {
  const code = e && typeof e.code === 'string' ? e.code : '';
  if (code === 'notice.turn') {
    const l1 = e.l1 || (e.wait ? T('notice.turn.wait') : T('notice.turn.done'));
    return { head: e.name || T('notice.turn.head'), l1, l2: e.l1 ? e.l2 || '' : '', act: T('notice.act.view'), target: e.target };
  }
  if (code === 'notice.mem') return { head: T('notice.mem.head'), l1: e.n > 1 ? T('mem.toast.many', { t: e.name, n: e.n - 1 }) : T('mem.toast.one', { t: e.name }), l2: '', act: T('notice.act.mem'), target: e.target };
  if (code === 'notice.sched') return { head: e.name || T('notice.sched.head'), l1: T(e.ok ? 'notice.sched.ok' : 'notice.sched.fail'), l2: '', act: T('notice.act.view'), target: e.target };
  if (code === 'appr') return { head: T('notice.appr.head'), l1: T('inbox.kind.' + (['squad', 'widget', 'decision'].includes(e.kind) ? e.kind : 'skill')) + ' · ' + clip(e.name, NOTICE_LINE_MAX), l2: '', act: T('notice.act.appr'), target: { t: 'appr', kind: e.kind, slug: e.slug }, appr: true };
  const head = code.startsWith('dream.') ? T('notice.head.dream') : code === 'decision.auto' ? T('notice.head.decision') : T('notice.head.reflect');
  const l1 = code === 'decision.auto' ? clip(e.text, NOTICE_LINE_MAX) : T('ev.' + code, { n: e.n });
  return { head, l1, l2: '', act: '', target: { t: 'bell' } };
}
// 모아 보기의 날짜 묶음: 오늘·어제·그 전
function noticeDay(at, nowMs = Date.now()) {
  const t = logAtMs(at); if (!Number.isFinite(t)) return 'older';
  const d0 = new Date(nowMs); d0.setHours(0, 0, 0, 0);
  if (t >= d0.getTime()) return 'today';
  return t >= d0.getTime() - 86400000 ? 'yesterday' : 'older';
}
// 토스트 묶기: 같은 세션의 답 알림은 새것 하나로 합친다(앞의 것을 지운다). 상한을 넘으면 오래된 것부터 겹친 장으로 보낸다
function noticeToastMerge(stack, t) {
  const rest = (Array.isArray(stack) ? stack : []).filter((x) => !(t && t.ws && x.ws === t.ws) && !(t && t.key && x.key === t.key));
  return [t, ...rest];
}

const api = {
  NOTICE_MAX, NOTICE_KEEP_DAYS, NOTICE_KINDS, NOTICE_TOAST_MS, NOTICE_TOAST_LONG_MS, NOTICE_TOAST_SHOW, NOTICE_TOAST_CODES, NOTICE_QUIET_CODES, noticeQuiet, noticeTarget, validNotice,
  noticePrune, noticeState, noticeAdd, readNoticeFile, saveNoticeFile, noticeEvents, noticeAfter, noticeTurnLines, noticeNewApprovals, noticeNewEvents, noticeRoute,
  noticeText, noticeDay, noticeToastMerge,
};
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
