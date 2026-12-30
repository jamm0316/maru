'use strict';
// @MX:NOTE 앱 안 알림(토스트·모아 보기) 판정: 알림 한 건의 모양, 목록 파일 읽기·쓰기, 토스트로 띄울지, 보이는 글. Part of the lib module: Node loads it through app/lib.js, the renderer through a script tag.
// @MX:SPEC docs/specs/notices.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
const { talkLine, logAtMs, plausibleLogAt } = isNode ? require('./base') : globalThis.MaruLibParts;
const { readRegular, writeJsonAtomic, looksSecret } = isNode ? require('./workspace-data') : globalThis.MaruLibParts;
const { cleanDisplay, TELL_HEADER } = isNode ? require('./setup-children') : globalThis.MaruLibParts;
const { talkUserSys } = isNode ? require('./list-send') : globalThis.MaruLibParts;
const { talkDropMarks, readReactOf, surfaceParse, talkPreview, talkSayLines } = isNode ? require('./surface-talk') : globalThis.MaruLibParts;

const NOTICE_MAX = 200; // 앱이 만든 알림을 이만큼만 남긴다(오래된 것부터 버린다)
const NOTICE_KEEP_DAYS = 30; // 이보다 오래된 알림은 버린다
const NOTICE_FILE_MAX = 256 * 1024;
const NOTICE_NAME_MAX = 80; const NOTICE_LINE_MAX = 160;
const NOTICE_KINDS = ['turn', 'mem', 'sched', 'recap', 'skill'];
const NOTICE_TARGETS = ['ws', 'appr', 'mem', 'sched', 'recap', 'skill', 'bell'];
const NOTICE_SKILL_RE = /^[a-z0-9][a-z0-9-]{0,40}$/; // 익힌 절차 이름(scripts/skill-learn.py NAME_RE 와 같다)
const NOTICE_RECAP_RE = /^\d{4}-(?:H1|Y)$/;
const NOTICE_TOAST_MS = 6000; const NOTICE_TOAST_LONG_MS = 12000; // 보통 알림 / 승인·답 기다림(사용자가 할 일이 있다)
const NOTICE_TOAST_SHOW = 3; // 한 번에 보이는 토스트 수. 넘치면 뒤로 겹친 장과 「N개 더」
const NOTICE_ID_RE = /^[a-z0-9]{6,24}$/;
const NOTICE_WS_RE = /^[A-Za-z0-9_-]{1,64}$/;
const NOTICE_SPACE_RE = /^(?:me|company\/[a-z0-9][a-z0-9-]{0,39})$/;
const NOTICE_AT_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
// 로그·결정 알림 중 토스트로 띄우는 것(사용자가 알아야 하는 실패·되돌림·마루가 적은 결정). 나머지(회고 완료·변경 없음 등)는 모아 보기에만
const NOTICE_TOAST_CODES = ['reflect.rollback', 'dream.rollback', 'dream.snapshotFail', 'reflect.fail', 'dream.fail', 'reflect.failAuth', 'dream.failAuth', 'reflect.failEnv', 'dream.failEnv', 'reflect.failInvalid', 'reflect.badFile', 'reflect.histFail', 'decision.auto'];
// 모아 보기 단추의 안 읽음 점을 켜지 않는 조용한 알림(자주 오고 할 일이 없다)
const NOTICE_QUIET_CODES = ['reflect.commit', 'reflect.noChange', 'reflect.quests', 'dream.commit', 'dream.noChange', 'dream.sweep', 'notice.mem'];
const noticeQuiet = (e) => !!e && NOTICE_QUIET_CODES.includes(e.code);
// 알림 종류(나와의 관계 순)와 종류마다 알리는 정도. on: 토스트(앱이 뒤면 맥 알림)·종 단추 점·「나에게 필요한 것」 / list: 「전체」에만 조용히 / off: 남기지 않는다
const NOTICE_CLASSES = ['wait', 'appr', 'fail', 'mine', 'prog', 'mem', 'bg'];
const NOTICE_LEVELS = ['on', 'list', 'off'];
const NOTICE_PREFS_DEFAULT = { wait: 'on', appr: 'on', fail: 'on', mine: 'on', prog: 'list', mem: 'list', bg: 'list' };
const NOTICE_NO_OFF = ['wait', 'appr', 'fail', 'mine']; // 놓치면 안 되는 넷은 「목록만」까지만 낮춘다(꺼도 원본이 남는 셋만 끌 수 있다)
const NOTICE_TURN_CLS = ['wait', 'mine', 'prog'];
const NOTICE_FAIL_CODES = NOTICE_TOAST_CODES.filter((c) => c !== 'decision.auto');
// 저장된 설정을 검사해 빈 곳은 기본값으로 채운다
function noticePrefs(raw) {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const out = {};
  for (const c of NOTICE_CLASSES) {
    const v = Object.prototype.hasOwnProperty.call(o, c) && NOTICE_LEVELS.includes(o[c]) ? o[c] : NOTICE_PREFS_DEFAULT[c];
    out[c] = v === 'off' && NOTICE_NO_OFF.includes(c) ? 'list' : v;
  }
  return out;
}
// @MX:ANCHOR [notice-class] 알림 한 건의 종류. 모아 보기 탭·종 단추 점·토스트가 같은 함수를 쓴다
// @MX:SPEC docs/specs/notices.md
function noticeClass(e) {
  const code = e && typeof e.code === 'string' ? e.code : '';
  if (code === 'appr') return 'appr';
  if (code === 'notice.turn') return NOTICE_TURN_CLS.includes(e.cls) ? e.cls : e.wait === true ? 'wait' : 'prog'; // 종류가 없는 옛 알림: 답 기다림만 필요한 것으로
  if (code === 'notice.mem' || code === 'decision.auto') return 'mem';
  if (code === 'notice.sched') return e.due === true ? 'mine' : e.ok === true ? 'bg' : 'fail'; // due: 맡긴 절차의 때(사용자가 「시작」할 일)
  if (code === 'notice.recap') return e.ok === true ? 'mine' : 'fail'; // 사용자가 「만들기」를 누른 일
  if (code === 'notice.skill') return 'mine'; // 묻지 않고 설치한 것이라 놓치지 않게 알린다
  if (NOTICE_FAIL_CODES.includes(code)) return 'fail';
  return 'bg';
}
// 세션별 알림 설정(R16)이 정한 단계가 알림에 찍혀 있으면(wsLv) 그것을 따른다
const noticeLevel = (e, prefs) => (e && e.code === 'notice.turn' && (e.wsLv === 'on' || e.wsLv === 'list') ? e.wsLv : noticePrefs(prefs)[noticeClass(e)]);
// 세션별 알림 설정(R16): need(답 기다림만 알림) | all(이 세션의 답은 모두 알림) | list(모두 목록만) | mute(정한 때까지 목록만). 없으면 기본 설정
const NOTICE_WS_MODES = ['need', 'all', 'list', 'mute'];
const NOTICE_MUTE_MS = 60 * 60 * 1000;
const NOTICE_WS_PREFS_MAX = 200;
function noticeWsPrefs(raw, nowMs = Date.now()) {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const out = {}; let n = 0;
  for (const id of Object.keys(o)) {
    if (n >= NOTICE_WS_PREFS_MAX) break;
    const v = o[id];
    if (!NOTICE_WS_RE.test(id) || !v || typeof v !== 'object' || !NOTICE_WS_MODES.includes(v.m)) continue;
    if (v.m === 'mute') { if (!Number.isFinite(v.until) || v.until <= nowMs || v.until > nowMs + 2 * NOTICE_MUTE_MS) continue; out[id] = { m: 'mute', until: v.until }; } else out[id] = { m: v.m };
    n++;
  }
  return out;
}
// 그 세션 설정이 이 답 알림의 단계를 바꾸면 'on'|'list', 아니면 null(기본 설정을 따른다)
function noticeWsLevel(cls, o, nowMs = Date.now()) {
  if (!o || !NOTICE_WS_MODES.includes(o.m) || !NOTICE_TURN_CLS.includes(cls)) return null;
  if (o.m === 'mute') return Number.isFinite(o.until) && o.until > nowMs ? 'list' : null;
  if (o.m === 'all') return 'on';
  if (o.m === 'need') return cls === 'wait' ? 'on' : 'list';
  return 'list';
}

const clip = (s, max) => cleanDisplay(typeof s === 'string' ? s : '', max);
const okAt = (at) => typeof at === 'string' && NOTICE_AT_RE.test(at);

// 대상(누르면 갈 곳) 하나를 검사한다. 틀리면 null
function noticeTarget(t) {
  if (!t || typeof t !== 'object' || !NOTICE_TARGETS.includes(t.t)) return null;
  if (t.t === 'ws') return NOTICE_WS_RE.test(String(t.id || '')) ? { t: 'ws', id: t.id } : null;
  if (t.t === 'appr') return ['squad', 'skill', 'widget', 'decision'].includes(t.kind) && /^[A-Za-z0-9._-]{1,80}$/.test(String(t.slug || '')) ? { t: 'appr', kind: t.kind, slug: t.slug } : null;
  if (t.t === 'mem') return { t: 'mem', slug: typeof t.slug === 'string' && /^(?:company\/[a-z0-9][a-z0-9-]{0,39}\/)?[a-z0-9][a-z0-9_-]{0,79}$/.test(t.slug) ? t.slug : '' };
  if (t.t === 'sched') return /^[a-z0-9][a-z0-9-]{0,63}$/.test(String(t.id || '')) ? { t: 'sched', id: t.id } : null;
  if (t.t === 'recap') return NOTICE_RECAP_RE.test(String(t.id || '')) && NOTICE_SPACE_RE.test(String(t.space || '')) ? { t: 'recap', id: t.id, space: t.space } : null;
  if (t.t === 'skill') return NOTICE_SKILL_RE.test(String(t.id || '')) && NOTICE_SPACE_RE.test(String(t.space || '')) ? { t: 'skill', id: t.id, space: t.space } : null;
  return { t: 'bell' };
}
// @MX:ANCHOR [notice-valid] 앱이 만든 알림 한 건의 모양. 파일·IPC 에서 온 값은 이 함수를 지나야 쓴다
// @MX:SPEC docs/specs/notices.md
function validNotice(n) {
  if (!n || typeof n !== 'object' || !NOTICE_KINDS.includes(n.kind) || !okAt(n.at) || !NOTICE_ID_RE.test(String(n.id || ''))) return null;
  const target = noticeTarget(n.target); if (!target) return null;
  const out = { id: n.id, at: n.at, kind: n.kind, space: NOTICE_SPACE_RE.test(String(n.space || '')) ? n.space : 'me', name: clip(n.name, NOTICE_NAME_MAX), l1: clip(n.l1, NOTICE_LINE_MAX), l2: clip(n.l2, NOTICE_LINE_MAX), target };
  if (n.kind === 'turn') { if (!NOTICE_WS_RE.test(String(n.ws || ''))) return null; out.ws = n.ws; out.wait = n.wait === true; if (NOTICE_TURN_CLS.includes(n.cls)) out.cls = n.cls; if (n.wsLv === 'on' || n.wsLv === 'list') out.wsLv = n.wsLv; out.breed = typeof n.breed === 'string' && /^[a-z-]{1,24}$/.test(n.breed) ? n.breed : null; }
  if (n.kind === 'mem') out.n = Number.isInteger(n.n) && n.n > 0 && n.n < 1000 ? n.n : 1;
  if (n.kind === 'sched' || n.kind === 'recap') out.ok = n.ok === true;
  if (n.kind === 'recap' && n.ask === true) out.ask = true;
  if (n.kind === 'sched' && n.due === true) { out.due = true; out.late = n.late === true; }
  if (n.kind === 'skill') { out.off = n.off === true; out.undone = n.undone === true; if (!out.off && target.t !== 'skill') return null; }
  if (n.kind === 'skill' && n.ask === true) { if (!Number.isInteger(n.dow) || n.dow < 0 || n.dow > 6) return null; out.ask = true; out.dow = n.dow; }
  return out;
}
// 익힌 절차의 상태 파일(<data>/state/maru-skills.json, skill-learn R61)에서 알림에 쓸 것만 뽑는다. 깨졌으면 빈 값
function skillLearnedState(text) {
  let o = null; try { o = JSON.parse(text); } catch { o = null; }
  if (!o || o.v !== 1 || !Array.isArray(o.skills)) return { off: null, skills: [] };
  // approved 는 사용자가 승인함에서 설치한 것이라 「익혔어요」를 알리지 않는다
  const skills = o.skills.filter((e) => e && e.approved !== true && NOTICE_SKILL_RE.test(String(e.name || '')) && Number.isInteger(e.created) && ['trial', 'verified', 'resting'].includes(e.status))
    .map((e) => ({ name: e.name, label: clip(e.label, NOTICE_NAME_MAX) || e.name, created: e.created }));
  return { off: Number.isInteger(o.off) ? o.off : null, skills };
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
  return { cleared: okAt(o.cleared) ? o.cleared : '', items: noticePrune(o.items, nowMs), prefs: noticePrefs(o.prefs), wsPrefs: noticeWsPrefs(o.wsPrefs, nowMs) };
}
function noticeAdd(st, n, nowMs = Date.now()) {
  const v = validNotice(n); const s = noticeState(st, nowMs);
  if (!v) return s;
  return { ...s, items: noticePrune([v, ...s.items], nowMs) };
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
  return writeJsonAtomic(file, { version: 1, cleared: s.cleared, items: s.items, prefs: s.prefs, wsPrefs: s.wsPrefs }, 'notices');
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
// 폰 푸시 본문(mobile R33): 마지막 답의 말을 이어 붙인 미리 보기. 문장이 끝난 줄은 띄어 잇고, 제목·목록 줄은 줄을 바꾼다. 비밀처럼 보이는 줄은 뺀다. 말로 읽히는 줄이 없으면 null(그때는 알림의 첫 줄을 쓴다)
const NOTICE_SAY_MAX = 160;
function noticeTurnSay(tailText) {
  try {
    if (typeof tailText !== 'string') return null;
    const c = talkLine(talkDropMarks(tailText).trimEnd().split('\n').pop());
    if (!c || c.lost || c.role !== 'assistant' || !c.text) return null;
    const text = c.text.replace(/<!--[\s\S]*?-->/g, '').replace(/!?\[([^\]\n]*)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, '$1')
      .replace(/^.*\|.*\n[ \t]*:?-+:?[ \t]*\|[-:| \t]*(?:\n.*\|.*)*/gm, '') // 앞 막대가 없는 표
      .replace(/^(?: {4}|\t)(?!\s*(?:[-*+]|\d+[.)])\s).*$/gm, ''); // 들여쓴 코드(안쪽 목록은 둔다)
    const said = talkSayLines(text, 12); if (!said.length) return null;
    let s = '';
    for (const l of said.filter((x) => !looksSecret(x))) s += (!s ? '' : /[.!?…。~)\p{Extended_Pictographic}\uFE0F]$/u.test(s) ? ' ' : '\n') + l;
    if (!s || looksSecret(s)) return '';
    const cps = Array.from(s);
    return cps.length > NOTICE_SAY_MAX ? cps.slice(0, NOTICE_SAY_MAX - 1).join('').trimEnd() + '…' : s;
  } catch { return null; }
}
// 답을 시작한 사용자 기록(답의 마지막 기록 앞에서 가장 가까운 사용자 줄): { by, at } | null.
// by: 'user'(사람이 쓴 글로 보임) | 'tell'(마루의 이어 지시) | 'wake'·'idle'(하위 세션 보고) | 'task'(뒤 작업 끝남) | 'agent'(다른 에이전트의 글)
function noticeTurnOpener(tailText) {
  try {
    if (typeof tailText !== 'string') return null;
    const lines = talkDropMarks(tailText).split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i].trim()) continue;
      const c = talkLine(lines[i]);
      if (!c || c.role !== 'user' || c.lost) continue;
      const sys = talkUserSys(c.text);
      if (sys) return { by: sys, at: c.at };
      const t = c.text.trimStart();
      return { by: Object.values(TELL_HEADER).some((h) => t.startsWith(h)) ? 'tell' : 'user', at: c.at };
    }
    return null;
  } catch { return null; }
}
// 답 알림의 종류(R13). wait: 답 기다림. child: 마루가 연 하위 세션. sentByUser: 이 턴을 연 글을 사람이 앱에서 보냈다.
// handed: 이 턴에서 하위 세션을 열거나 이어 지시를 보냈다. kidsBusy: 이 작업 공간의 하위 세션 중 아직 일하는 것이 있다
function noticeTurnClass({ wait, child, opener, sentByUser, handed, kidsBusy }) {
  if (wait) return 'wait';
  const by = opener && opener.by;
  if (child) return by === 'user' && sentByUser ? 'mine' : 'prog'; // 마루가 맡긴 일의 끝은 마루가 전할 때 알린다
  if (handed) return 'prog'; // 「~세션에 넘겼어요」
  if (by && by !== 'user' && kidsBusy) return 'prog'; // 하위 세션 중간 보고를 전한 턴
  return 'mine';
}
// 모아 보기 거르기(R17): 칸·세션·종류. 빈 값은 모두. 칸이 없는 알림(로그·결정)은 개인 칸으로 본다
function noticeFilter(list, f) {
  const q = f && typeof f === 'object' ? f : {};
  return (Array.isArray(list) ? list : []).filter((e) => e && (!q.space || (e.space || 'me') === q.space) && (!q.ws || e.ws === q.ws) && (!q.cls || noticeClass(e) === q.cls));
}
// 거르기 칩의 선택지: 목록에 있는 칸과 세션(최신 이름). 세션은 최근 것부터 최대 30개
function noticeFilterOpts(list) {
  const spaces = []; const ws = [];
  for (const e of Array.isArray(list) ? list : []) {
    if (!e) continue;
    const sp = e.space || 'me'; if (!spaces.includes(sp)) spaces.push(sp);
    if (e.ws && NOTICE_WS_RE.test(e.ws) && !ws.some((x) => x.id === e.ws) && ws.length < 30) ws.push({ id: e.ws, name: clip(e.name, NOTICE_NAME_MAX) || e.ws });
  }
  return { spaces, ws };
}
// 새로 생긴 승인 대기: 처음 부를 때(prev=null)는 알리지 않고 기준만 잡는다
function noticeNewApprovals(prev, approvals) {
  const list = Array.isArray(approvals) ? approvals.filter((a) => a && typeof a.kind === 'string' && typeof a.slug === 'string') : [];
  const keys = new Set(list.map((a) => a.kind + ':' + a.slug));
  const fresh = prev instanceof Set ? list.filter((a) => !prev.has(a.kind + ':' + a.slug)) : [];
  return { keys, fresh };
}
// 새로 생긴 로그·결정 알림 중 토스트로 띄울 것: 처음(prev=null)은 가장 최근 시각만 기준으로 잡는다
function noticeNewEvents(prev, events, nowMs = Date.now(), prefs = null) {
  const list = (Array.isArray(events) ? events : []).filter((e) => e && typeof e.code === 'string' && plausibleLogAt(e.at, nowMs));
  const newest = list.reduce((m, e) => (e.at > m ? e.at : m), typeof prev === 'string' ? prev : '');
  const fresh = typeof prev === 'string' ? list.filter((e) => e.at > prev && noticeLevel(e, prefs) === 'on') : [];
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
  if (code === 'notice.sched' && e.due) return { head: T('notice.skill.head'), l1: T(e.late ? 'notice.routine.late' : 'notice.routine.due', { t: e.name }), l2: '', act: T('sched.routine.start'), start: String((e.target && e.target.id) || ''), target: e.target };
  if (code === 'notice.sched') return { head: e.name || T('notice.sched.head'), l1: T(e.ok ? 'notice.sched.ok' : 'notice.sched.fail'), l2: '', act: T('notice.act.view'), target: e.target };
  if (code === 'notice.recap') { const id = String((e.target && e.target.id) || ''); return { head: T('rc.brand'), l1: T(e.ask ? 'notice.recap.ask' : e.ok ? 'notice.recap.ok' : 'notice.recap.fail', { name: T(id.endsWith('H1') ? 'rc.name.half' : 'rc.name.year', { y: id.slice(0, 4) }) }), l2: '', act: T('notice.act.view'), target: e.target }; }
  if (code === 'notice.skill' && e.ask) return { head: T('notice.skill.head'), l1: T('notice.routine.ask', { t: e.name, d: T('routine.dow.' + e.dow) }), l2: '', act: T('notice.act.view'), act2: '', target: e.target };
  if (code === 'notice.skill') {
    const can = !e.off && !e.undone;
    return { head: T('notice.skill.head'), l1: e.off ? T('notice.skill.off') : T(e.undone ? 'notice.skill.undone' : 'notice.skill.done', { t: e.name }), l2: '', act: can ? T('notice.act.view') : '', act2: can ? T('inbox.act.undo') : '', target: can ? e.target : { t: 'bell' } };
  }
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
  NOTICE_CLASSES, NOTICE_LEVELS, NOTICE_PREFS_DEFAULT, NOTICE_NO_OFF, noticePrefs, noticeClass, noticeLevel, noticeTurnOpener, noticeTurnClass,
  NOTICE_WS_MODES, NOTICE_MUTE_MS, noticeWsPrefs, noticeWsLevel, noticeFilter, noticeFilterOpts,
  noticePrune, noticeState, noticeAdd, readNoticeFile, saveNoticeFile, noticeEvents, noticeAfter, noticeTurnLines, noticeTurnSay, noticeNewApprovals, noticeNewEvents, noticeRoute,
  noticeText, noticeDay, noticeToastMerge, skillLearnedState,
};
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
