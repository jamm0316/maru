'use strict';
// @MX:NOTE Live surface protocol maru-surf/1: parse op lines, apply put/patch to a store, build a snapshot for a time window, freeze a finished turn. Pure functions. Part of the lib module.
// @MX:SPEC docs/specs/live-surface.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
// 기존 화면 블록(surface-talk)의 한도·정규화 함수를 그대로 쓴다. surface-talk 는 이 파일보다 앞 순서다
const {
  SURF_STAT_LABEL_MAX, SURF_STAT_VALUE_MAX, SURF_STAT_NOTE_MAX, SURF_KV_KEY_MAX, SURF_KV_VALUE_MAX, SURF_BAR_TEXT_MAX,
  SURF_CARD_TITLE_MAX, SURF_CARD_DESC_MAX, SURF_CARD_TAG_MAX, SURF_CHECKS_MAX, SURF_CHECK_ITEM_MAX, SURF_CHECK_BASIS_MAX,
  SURF_NOTE_TEXT_MAX, SURF_WARN_COND_MAX, SURF_TABLES_MAX, SURF_TABLE_COLS, SURF_TABLE_ROWS, SURF_CELL_MAX, SURF_TITLE_MAX,
  SURF_UNIT_MAX, SURF_PTS_MAX, SURF_PTS_MIN, SURF_NUMTEXT_MAX, SURF_NUM_ABS_MAX, SURF_RANGE_MAX, SURF_STRIP_MAX,
  SURF_STRIP_SUB_MAX, SURF_STRIP_VALUE_MAX, SURF_LABELS_MAX, surfNum, surfIcon, surfTrend, surfCheckState, surfAxis, surfLabelIdx,
} = isNode ? require('./surface-talk') : globalThis.MaruLibParts;

const SURFP_ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const SURFP_LINE_MAX = 65536; // 한 줄 상한(문자 수)
const SURFP_SURFACES_MAX = 8; // 한 턴의 서피스
const SURFP_PARTS_MAX = 40; // 서피스당 부품
const SURFP_ITEMS_MAX = 40; // steps 항목
const SURFP_PATCHES_MAX = 40; // patch 한 번의 묶음
const SURFP_TITLE_MAX = 60;
const SURFP_LABEL_MAX = 80;
const SURFP_NOTE_MAX = 120;
const SURFP_TEXT_MAX = 300;
const SURFP_STATES = ['wait', 'run', 'ok', 'fail', 'skip'];
const SURFP_TASK_RE = /^[A-Za-z0-9_-]{1,80}$/; // steps 항목의 백그라운드 작업 id(R25). Claude Code 작업 id 이거나 에이전트가 정한 이름
const SURFP_BG_TTL_MS = 6 * 3600 * 1000; // 끝남 신호를 이만큼 못 받은 백그라운드 항목은 확인 안 됨으로 굳힌다(R25)
const SURFP_KINDS = ['steps', 'note', 'stat', 'kv', 'bar', 'card', 'check', 'warn', 'table', 'chart', 'range', 'strip'];
const SURFP_GRAPHS_MAX = 3; // 서피스당 그래프(chart)
const SURFP_LIST_KINDS = ['check', 'range', 'strip']; // 항목 목록 부품(patch 는 부품id.항목id)
// patch 가 바꾸는 필드(얕게). 목록 부품은 항목 필드. table·chart 는 patch 대신 put 으로 통째 교체한다
const SURFP_SET_FIELDS = {
  stat: ['value', 'note', 'trend', 'label'], kv: ['value', 'label'], bar: ['value', 'max', 'label'], card: ['title', 'desc', 'tag'], warn: ['text', 'cond'],
  check: ['state', 'label', 'why'], range: ['label', 'low', 'high', 'icon'], strip: ['head', 'value', 'small', 'icon'],
};

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
// 글자 한도(UTF-16): 공백을 줄이고 max 로 자른다. 서로게이트 쌍을 가르지 않는다.
function surfpFit(s, max) {
  if (typeof s !== 'string') return '';
  const v = s.replace(/\s+/g, ' ').trim();
  if (v.length <= max) return v;
  let e = max;
  const c = v.charCodeAt(e - 1);
  if (c >= 0xd800 && c <= 0xdbff) e -= 1;
  return v.slice(0, e).trim();
}
const idOk = (v) => typeof v === 'string' && SURFP_ID_RE.test(v);

// @MX:ANCHOR [surfp-parse] 파일 한 줄을 검증된 op 로 바꾼다(아니면 null)
// @MX:SPEC docs/specs/live-surface.md
function surfOpParse(line) {
  if (typeof line !== 'string' || line.length === 0 || line.length > SURFP_LINE_MAX) return null;
  let o;
  try { o = JSON.parse(line); } catch (x) { return null; }
  if (!isObj(o) || o.v !== 1) return null;
  const at = o.at;
  if (typeof at !== 'number' || !Number.isFinite(at) || at < 0) return null;
  if (o.op === 'hello') {
    if (!Number.isInteger(o.pid) || o.pid <= 0) return null;
    return { v: 1, op: 'hello', pid: o.pid, at };
  }
  if (!idOk(o.s)) return null;
  if (o.op === 'put') {
    if (!Array.isArray(o.parts)) return null;
    if (o.title !== undefined && typeof o.title !== 'string') return null;
    const r = { v: 1, op: 'put', s: o.s, at, parts: o.parts };
    if (typeof o.title === 'string') r.title = o.title;
    return r;
  }
  if (o.op === 'patch') {
    if (!Array.isArray(o.patches)) return null;
    return { v: 1, op: 'patch', s: o.s, at, patches: o.patches };
  }
  return null;
}

// 글 칸: 문자열과 유한한 수만 받는다(수는 글로 바꾼다). 나머지는 빈 글
function surfpTxt(v, max) { return typeof v === 'number' && Number.isFinite(v) ? surfpFit(String(v), max) : surfpFit(v, max); }
// 수 칸: 수 또는 엄격한 십진수 글(surfNum 과 같은 규칙, 절댓값 1e12 이하). 아니면 NaN
function surfpNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) && Math.abs(v) <= SURF_NUM_ABS_MAX ? (v === 0 ? 0 : v) : NaN;
  return surfNum(v);
}
// 길면 끝에 … 를 붙여 max 를 넘지 않게(strip 값)
function surfpDots(v, max) {
  const s = surfpTxt(v, 100000);
  return s.length <= max ? s : surfpFit(s, max - 1) + '…';
}

// 목록 부품(check·range·strip)의 항목 하나를 정리한다(id·필수 칸이 틀리면 null). patch 도 이 함수로 다시 정리한다
function surfpItem(kind, it) {
  if (!isObj(it) || !idOk(it.id)) return null;
  if (kind === 'check') {
    const state = surfCheckState(it.state); const label = surfpFit(it.label, SURF_CHECK_ITEM_MAX);
    if (!state || !label) return null;
    const o = { id: it.id, state, label }; const why = surfpFit(it.why, SURF_CHECK_BASIS_MAX);
    if (why) o.why = why;
    return o;
  }
  if (kind === 'range') {
    const label = surfpFit(it.label, SURF_STAT_LABEL_MAX); const low = surfpNum(it.low); const high = surfpNum(it.high);
    if (!label || Number.isNaN(low) || Number.isNaN(high)) return null;
    const o = { id: it.id, label, low, high }; const ic = surfIcon(it.icon);
    if (ic) o.icon = ic;
    return o;
  }
  const head = surfpFit(it.head, SURF_STAT_LABEL_MAX); const value = surfpDots(it.value, SURF_STRIP_VALUE_MAX);
  if (!head || !value) return null;
  const o = { id: it.id, head, value }; const small = surfpFit(it.small, SURF_STRIP_SUB_MAX); const ic = surfIcon(it.icon);
  if (small) o.small = small;
  if (ic) o.icon = ic;
  return o;
}

// 단일 값 부품 정리(stat·kv·bar·card·warn). 필수 칸이 비거나 틀리면 null
function surfpSingle(p) {
  const o = { id: p.id, t: p.t };
  if (p.t === 'stat') {
    const label = surfpTxt(p.label, SURF_STAT_LABEL_MAX); const value = surfpTxt(p.value, SURF_STAT_VALUE_MAX);
    if (!label || !value) return null;
    o.label = label; o.value = value;
    const note = surfpTxt(p.note, SURF_STAT_NOTE_MAX); const tr = surfTrend(p.trend);
    if (note) o.note = note;
    if (tr) o.trend = tr;
  } else if (p.t === 'kv') {
    const label = surfpTxt(p.label, SURF_KV_KEY_MAX); const value = surfpTxt(p.value, SURF_KV_VALUE_MAX);
    if (!label || !value) return null;
    o.label = label; o.value = value;
  } else if (p.t === 'bar') {
    const label = surfpTxt(p.label, SURF_STAT_LABEL_MAX); const value = surfpNum(p.value); const max = surfpNum(p.max);
    if (!label || Number.isNaN(value) || Number.isNaN(max) || !(max > 0)) return null;
    o.label = label; o.value = Math.min(Math.max(value, 0), max); o.max = max;
  } else if (p.t === 'card') {
    const title = surfpTxt(p.title, SURF_CARD_TITLE_MAX);
    if (!title) return null;
    o.title = title;
    const desc = surfpTxt(p.desc, SURF_CARD_DESC_MAX); const tag = surfpTxt(p.tag, SURF_CARD_TAG_MAX);
    if (desc) o.desc = desc;
    if (tag) o.tag = tag;
  } else {
    const text = surfpTxt(p.text, SURF_NOTE_TEXT_MAX);
    if (!text) return null;
    o.text = text;
    const cond = surfpTxt(p.cond, SURF_WARN_COND_MAX);
    if (cond) o.cond = cond;
  }
  return o;
}

function surfpTable(p, store) {
  if (!Array.isArray(p.head) || !p.head.length || !Array.isArray(p.rows)) return null;
  const head = p.head.slice(0, SURF_TABLE_COLS).map((c) => surfpTxt(c, SURF_CELL_MAX));
  if (!head.some(Boolean)) return null;
  if (p.head.length > SURF_TABLE_COLS || p.rows.length > SURF_TABLE_ROWS) store.dropped += 1;
  const rows = [];
  for (const r of p.rows.slice(0, SURF_TABLE_ROWS)) {
    if (!Array.isArray(r)) { store.dropped += 1; continue; }
    rows.push(head.map((_, k) => surfpTxt(r[k], SURF_CELL_MAX)));
  }
  const o = { id: p.id, t: 'table', head, rows };
  const title = surfpFit(p.title, SURF_TITLE_MAX);
  if (title) o.title = title;
  if (Array.isArray(p.align)) {
    const al = head.map((_, k) => (p.align[k] === 'left' || p.align[k] === 'right' || p.align[k] === 'center' ? p.align[k] : null));
    if (al.some(Boolean)) o.align = al;
  }
  return o;
}

// 그래프: 점의 값이 수가 아니면 글로 남기고, 그리는 쪽(surfLiveView)이 표로 대신 그린다(surface-block R9)
function surfpChart(p, store) {
  if ((p.kind !== 'line' && p.kind !== 'bars') || !Array.isArray(p.points)) return null;
  if (p.points.length > SURF_PTS_MAX) store.dropped += 1;
  const points = [];
  for (const q of p.points.slice(0, SURF_PTS_MAX)) {
    const label = isObj(q) ? surfpFit(q.label, SURF_STAT_LABEL_MAX) : '';
    if (!label) { store.dropped += 1; continue; }
    const n = surfpNum(q.value);
    points.push({ label, value: Number.isNaN(n) ? surfpTxt(q.value, SURF_NUMTEXT_MAX) : n });
  }
  if (!points.length) return null;
  const o = { id: p.id, t: 'chart', kind: p.kind, points };
  const title = surfpFit(p.title, SURF_TITLE_MAX); const unit = surfpFit(p.unit, SURF_UNIT_MAX);
  if (title) o.title = title;
  if (unit) o.unit = unit;
  return o;
}

// 부품 하나를 정리한다(모르는 종류·id 형식 오류면 null). 항목 위반은 dropped 로 센다.
function surfpPart(p, store) {
  if (!isObj(p) || !idOk(p.id)) return null;
  if (p.t === 'note') {
    const text = surfpFit(p.text, SURFP_TEXT_MAX);
    return text ? { id: p.id, t: 'note', text } : null;
  }
  if (p.t === 'stat' || p.t === 'kv' || p.t === 'bar' || p.t === 'card' || p.t === 'warn') return surfpSingle(p);
  if (p.t === 'table') return surfpTable(p, store);
  if (p.t === 'chart') return surfpChart(p, store);
  if (SURFP_LIST_KINDS.includes(p.t)) {
    if (!Array.isArray(p.items)) return null;
    const max = p.t === 'check' ? SURF_CHECKS_MAX : p.t === 'range' ? SURF_RANGE_MAX : SURF_STRIP_MAX;
    const list = []; const seen = new Set();
    for (const raw of p.items) {
      const it = surfpItem(p.t, raw);
      if (!it || seen.has(it.id) || list.length >= max) { store.dropped += 1; continue; }
      seen.add(it.id); list.push(it);
    }
    return list.length ? { id: p.id, t: p.t, items: list } : null;
  }
  if (p.t !== 'steps' || !Array.isArray(p.items)) return null;
  const items = [];
  const seen = new Set();
  for (const it of p.items) {
    if (!isObj(it) || !idOk(it.id) || seen.has(it.id)) { store.dropped += 1; continue; }
    const label = surfpFit(it.label, SURFP_LABEL_MAX);
    const state = it.state === undefined ? 'wait' : it.state;
    if (!label || !SURFP_STATES.includes(state)) { store.dropped += 1; continue; }
    if (items.length >= SURFP_ITEMS_MAX) { store.dropped += 1; continue; }
    seen.add(it.id);
    const o = { id: it.id, label, state };
    const note = surfpFit(it.note, SURFP_NOTE_MAX);
    if (note) o.note = note;
    if (typeof it.task === 'string' && SURFP_TASK_RE.test(it.task)) o.task = it.task; // R25 백그라운드 작업 id
    items.push(o);
  }
  const r = { id: p.id, t: 'steps', items };
  const title = surfpFit(p.title, SURFP_TITLE_MAX);
  if (title) r.title = title;
  return r;
}

function surfpPut(store, op) {
  let sf = store.surfaces.find((x) => x.s === op.s);
  if (!sf && store.surfaces.length >= SURFP_SURFACES_MAX) { store.dropped += 1; return false; }
  const parts = sf ? sf.parts.slice() : [];
  let changed = false;
  for (const raw of op.parts) {
    const p = surfpPart(raw, store);
    if (!p) { store.dropped += 1; continue; }
    const cap = p.t === 'chart' ? SURFP_GRAPHS_MAX : p.t === 'table' ? SURF_TABLES_MAX : 0; // 그래프 3, 표 12 (같은 id 를 바꾸는 것은 세지 않는다)
    if (cap && parts.filter((x) => x.t === p.t && x.id !== p.id).length >= cap) { store.dropped += 1; continue; }
    const at = parts.findIndex((x) => x.id === p.id);
    if (at >= 0) parts[at] = p;
    else if (parts.length >= SURFP_PARTS_MAX) { store.dropped += 1; continue; }
    else parts.push(p);
    changed = true;
  }
  const title = typeof op.title === 'string' ? surfpFit(op.title, SURFP_TITLE_MAX) : null;
  if (!changed && title === null) return false; // 부품이 하나도 들지 않은 새 서피스는 만들지 않는다(빈 상자·한도 차지 방지)
  if (!sf) { sf = { s: op.s, title: '', parts: [] }; store.surfaces.push(sf); }
  sf.parts = parts;
  if (title !== null) sf.title = title;
  return true;
}

// 점 없는 patch id: 부품 id 면 그대로, 아니면 steps·목록 부품 중 그 id 의 항목이 정확히 하나일 때 [부품id, 항목id]. 모델이 'find' 처럼 항목 id 만 쓰면 patch 가 조용히 버려졌다(2026-12-17)
function surfpBareId(parts, id) {
  if (parts.some((p) => p.id === id)) return [id];
  const hits = parts.filter((p) => (p.t === 'steps' || SURFP_LIST_KINDS.includes(p.t)) && Array.isArray(p.items) && p.items.some((x) => x.id === id));
  return hits.length === 1 ? [hits[0].id, id] : [id];
}
function surfpPatch(store, op) {
  const sf = store.surfaces.find((x) => x.s === op.s);
  if (!sf) { store.dropped += 1; return false; }
  const parts = sf.parts.map((p) => (Array.isArray(p.items) ? Object.assign({}, p, { items: p.items.map((i) => Object.assign({}, i)) }) : Object.assign({}, p)));
  let changed = false;
  for (const pt of op.patches.slice(0, SURFP_PATCHES_MAX)) {
    if (!isObj(pt) || typeof pt.id !== 'string' || !isObj(pt.set)) { store.dropped += 1; continue; }
    let ids = pt.id.split('.');
    if (ids.length > 2 || !ids.every(idOk)) { store.dropped += 1; continue; }
    if (ids.length === 1) ids = surfpBareId(parts, ids[0]); // R29: 부품 id 가 아니고 목록 항목 하나와만 맞으면 '부품id.항목id' 로 본다
    const part = parts.find((x) => x.id === ids[0]);
    if (!part) { store.dropped += 1; continue; }
    const set = pt.set;
    if (SURFP_SET_FIELDS[part.t]) { // 새 부품: 허용 필드만 얕게 바꾼 뒤 다시 정리한다. 틀리면 그 patch 항목만 버린다
      const pick = {}; for (const f of SURFP_SET_FIELDS[part.t]) if (Object.prototype.hasOwnProperty.call(set, f)) pick[f] = set[f];
      if (!Object.keys(pick).length) { store.dropped += 1; continue; } // 허용 필드가 하나도 없다
      if (ids.length === 2) {
        const at = SURFP_LIST_KINDS.includes(part.t) ? part.items.findIndex((x) => x.id === ids[1]) : -1;
        const ni = at >= 0 ? surfpItem(part.t, Object.assign({}, part.items[at], pick)) : null;
        if (!ni) { store.dropped += 1; continue; }
        part.items[at] = ni; changed = true;
      } else {
        const np = SURFP_LIST_KINDS.includes(part.t) ? null : surfpSingle(Object.assign({}, part, pick));
        if (!np) { store.dropped += 1; continue; }
        parts[parts.indexOf(part)] = np; changed = true;
      }
      continue;
    }
    if (part.t === 'table' || part.t === 'chart') { store.dropped += 1; continue; } // 통째 교체는 put 으로
    if (ids.length === 2) {
      const it = part.t === 'steps' ? part.items.find((x) => x.id === ids[1]) : null;
      if (!it) { store.dropped += 1; continue; }
      if (typeof set.state === 'string' && SURFP_STATES.includes(set.state)) { it.state = set.state; changed = true; }
      if (typeof set.note === 'string') {
        const n = surfpFit(set.note, SURFP_NOTE_MAX);
        if (n) it.note = n; else delete it.note;
        changed = true;
      }
      if (typeof set.label === 'string') {
        const l = surfpFit(set.label, SURFP_LABEL_MAX);
        if (l) { it.label = l; changed = true; }
      }
      if (typeof set.task === 'string') { // R25: 작업 id 를 달거나('' 이면) 뗀다
        if (SURFP_TASK_RE.test(set.task)) { it.task = set.task; changed = true; } else if (set.task === '' && it.task) { delete it.task; changed = true; }
      }
    } else if (part.t === 'steps') {
      if (typeof set.title === 'string') {
        const t = surfpFit(set.title, SURFP_TITLE_MAX);
        if (t) part.title = t; else delete part.title;
        changed = true;
      }
    } else if (typeof set.text === 'string') {
      const x = surfpFit(set.text, SURFP_TEXT_MAX);
      if (x) { part.text = x; changed = true; }
    }
  }
  if (!changed) return false;
  sf.parts = parts;
  return true;
}

// @MX:ANCHOR [surfp-apply] op 하나를 store 에 적용한다. 실패한 op 는 서피스를 바꾸지 않는다(dropped 만 센다)
// @MX:SPEC docs/specs/live-surface.md
function surfApply(store, op) {
  if (!store || !Array.isArray(store.surfaces) || !op) return false;
  if (typeof store.dropped !== 'number') store.dropped = 0;
  if (op.op === 'put' && Array.isArray(op.parts) && idOk(op.s)) return surfpPut(store, op);
  if (op.op === 'patch' && Array.isArray(op.patches) && idOk(op.s)) return surfpPatch(store, op);
  return false;
}

// 파일 글에서 마지막 hello 줄의 pid·at 을 낸다(없으면 null)
function surfHelloOf(text) {
  if (typeof text !== 'string') return null;
  let h = null;
  for (const line of text.split('\n')) {
    if (line.indexOf('"hello"') < 0) continue;
    const o = surfOpParse(line);
    if (o && o.op === 'hello') h = o;
  }
  return h;
}

// @MX:ANCHOR [surfp-build] 파일 글에서 시각 창 [sinceMs, untilMs) 의 op 를 순서대로 적용한 스냅숏을 만든다
// @MX:SPEC docs/specs/live-surface.md
// 파일 글을 한 번만 읽어 마지막 hello 뒤의 put·patch op 목록으로 만든다(턴마다 다시 읽지 않게). surfBuild 에 글 대신 넘길 수 있다
function surfOpsOf(text) {
  const ops = [];
  if (typeof text !== 'string') return ops;
  const lines = text.split('\n');
  let from = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].indexOf('"hello"') < 0) continue;
    const h = surfOpParse(lines[i]);
    if (h && h.op === 'hello') from = i + 1; // 글 안에 "hello" 가 든 put·patch 는 경계가 아니다
  }
  for (let i = from; i < lines.length; i++) {
    const op = surfOpParse(lines[i]);
    if (op && op.op !== 'hello') ops.push(op);
  }
  return ops;
}

function surfBuild(src, sinceMs, untilMs) {
  const store = { surfaces: [], dropped: 0 };
  const ops = Array.isArray(src) ? src : surfOpsOf(src);
  for (const op of ops) {
    if (op.at < sinceMs || op.at >= untilMs) continue;
    surfApply(store, op);
  }
  return store;
}

// @MX:ANCHOR [surfp-dedupe] R31: 한 턴에는 계획 체크리스트를 하나만 그린다(같은 체크리스트가 두 번·세 번 보이던 일)
// @MX:SPEC docs/specs/live-surface.md
// 계획 서피스 = steps 부품만 가진 모델 서피스(app-bg 제외). 한 턴 안에 둘 이상이면 마지막으로 put 된 것만 남긴다(모델이 다시 짠 계획이 가장 새 것).
// 앞 계획에 아직 도는 작업 항목(task 가 달린 wait·run)이 있으면 그 서피스는 남긴다(백그라운드 진행을 잃지 않게). ops 가 없으면 배열 순서를 put 순서로 본다. 원본 snap 은 바꾸지 않는다
function surfDedupe(snap, ops) {
  if (!snap || !Array.isArray(snap.surfaces) || snap.surfaces.length < 2) return snap;
  const lastPut = new Map();
  (Array.isArray(ops) ? ops : []).forEach((op, k) => { if (op && op.op === 'put') lastPut.set(op.s, k); });
  const isPlan = (sf) => sf.s !== SURFP_APP_BG && sf.parts.length > 0 && sf.parts.every((p) => p.t === 'steps');
  const order = (sf, i) => (lastPut.has(sf.s) ? lastPut.get(sf.s) : -1) * 1000 + i;
  const plans = snap.surfaces.map((sf, i) => ({ sf, i })).filter((x) => isPlan(x.sf));
  if (plans.length < 2) return snap;
  const keep = plans.reduce((m, x) => (order(x.sf, x.i) > order(m.sf, m.i) ? x : m)).i;
  const liveTask = (sf) => sf.parts.some((p) => p.items.some((it) => it.task && (it.state === 'wait' || it.state === 'run')));
  const drop = new Set(plans.filter((x) => x.i !== keep && !liveTask(x.sf)).map((x) => x.i));
  return drop.size ? Object.assign({}, snap, { surfaces: snap.surfaces.filter((_, i) => !drop.has(i)) }) : snap;
}

// @MX:ANCHOR [surfp-freeze] 끝난 턴의 wait·run 항목을 unk(확인 안 됨)로 바꾼 사본. 신호 없이 ok 로 바꾸지 않는다
// @MX:SPEC docs/specs/live-surface.md
// keepTask 가 참이면 작업 id(task)가 달린 wait·run 항목은 그대로 둔다(R25: 백그라운드 작업은 턴이 끝나도 돈다)
// keepTask 가 함수면 항목마다 keepTask(task id)로 정한다: 'keep' 이면 그대로, { state, note } 이면 그 상태로(시작 멈춤은 fail), 그 밖이면 unk(실제 작업과 이어지지 않은 항목, R25)
function surfFreeze(snap, keepTask) {
  const out = { surfaces: [], dropped: snap && snap.dropped ? snap.dropped : 0 };
  if (!snap || !Array.isArray(snap.surfaces)) return out;
  const live = (i) => i.state === 'wait' || i.state === 'run';
  const fate = (i) => {
    if (!live(i) || !i.task || !keepTask) return Object.assign({}, i, live(i) ? { state: 'unk' } : {});
    const v = typeof keepTask === 'function' ? keepTask(i.task) : 'keep';
    if (v === 'keep') return Object.assign({}, i);
    if (v && typeof v === 'object' && (v.state === 'fail' || v.state === 'unk')) return Object.assign({}, i, { state: v.state }, typeof v.note === 'string' && v.note ? { note: v.note } : {});
    return Object.assign({}, i, { state: 'unk' });
  };
  for (const sf of snap.surfaces) {
    out.surfaces.push({
      s: sf.s, title: sf.title,
      parts: sf.parts.map((p) => (p.t === 'steps'
        ? Object.assign({}, p, { items: p.items.map(fate) })
        : Object.assign({}, p))),
    });
  }
  return out;
}

// @MX:ANCHOR [surfp-task-keep] R25: 턴이 끝났을 때 작업 id 가 달린 항목을 살릴지 가르는 함수(surfFreeze 의 keepTask)를 만든다
// @MX:SPEC docs/specs/live-surface.md
// ctx: { kids: Map(하위 세션 작업 공간 id -> { done, startStuck }) 이 작업 공간의 하위 세션, stuckNote }
// `ws-` 로 시작하지 않는 task 는 예전 규칙대로 'keep'(6시간 TTL 은 호출하는 쪽이 건다). `ws-<16자 hex>` 가 열린 하위 세션이면 'keep', 시작 멈춤이면 { state:'fail', note }.
// 그 밖의 `ws-…`(지어낸 이름, 없는·완료한 하위 세션)는 굳힌다(null)
function surfTaskKeep(ctx) {
  const kids = ctx && ctx.kids instanceof Map ? ctx.kids : new Map();
  return (task) => {
    if (!String(task).startsWith('ws-')) return 'keep';
    const m = /^ws-([0-9a-f]{16})$/.exec(String(task));
    const k = m ? kids.get(m[1]) : null;
    if (!k || k.done === true) return null;
    return k.startStuck === true ? { state: 'fail', note: String(ctx.stuckNote || '') } : 'keep';
  };
}

// 스냅숏에 작업 id 가 달린 steps 항목이 있는 서피스 id 들(R25)
function surfBgIds(snap) {
  const ids = new Set();
  for (const sf of snap && Array.isArray(snap.surfaces) ? snap.surfaces : []) {
    if (sf.parts.some((p) => p.t === 'steps' && p.items.some((i) => i.task))) ids.add(sf.s);
  }
  return ids;
}

// @MX:ANCHOR [surfp-late] R25: 턴 창 뒤에 온 patch 를 그 턴의 백그라운드 서피스(작업 id 가 달린 steps 가 있는 서피스)에 이어 적용한다
// @MX:SPEC docs/specs/live-surface.md
// 같은 s 로 뒤에 put 이 오면 그 뒤의 op 는 새 서피스의 것이라 여기서 멈춘다. 원본 snap 은 바꾸지 않는다
function surfLate(snap, src, untilMs) {
  const ids = surfBgIds(snap);
  if (!ids.size || !Number.isFinite(untilMs)) return snap;
  const store = { surfaces: snap.surfaces.map((sf) => ({ s: sf.s, title: sf.title, parts: sf.parts.map((p) => (Array.isArray(p.items) ? Object.assign({}, p, { items: p.items.map((i) => Object.assign({}, i)) }) : Object.assign({}, p))) })), dropped: snap.dropped || 0 };
  const ops = Array.isArray(src) ? src : surfOpsOf(src);
  for (const op of ops) {
    if (op.at < untilMs || !ids.has(op.s)) continue;
    if (op.op === 'put') { ids.delete(op.s); continue; }
    if (op.op === 'patch') surfApply(store, op);
  }
  return store;
}

// @MX:ANCHOR [surfp-settle] R25: 대화에 온 백그라운드 작업 끝남 알림으로 작업 id 가 달린 wait·run 항목을 ok·fail 로 바꾼다
// @MX:SPEC docs/specs/live-surface.md
// tasks: Map(작업 id -> status). completed 는 ok, failed·killed·stopped 는 fail, 그 밖(running·없음)은 그대로. 이미 ok·fail·skip 인 항목은 바꾸지 않는다
function surfSettle(snap, tasks) {
  if (!snap || !Array.isArray(snap.surfaces) || !tasks || typeof tasks.get !== 'function' || !tasks.size) return snap;
  const to = (st) => (st === 'completed' ? 'ok' : st === 'failed' || st === 'killed' || st === 'stopped' ? 'fail' : '');
  return Object.assign({}, snap, {
    surfaces: snap.surfaces.map((sf) => Object.assign({}, sf, {
      parts: sf.parts.map((p) => (p.t === 'steps'
        ? Object.assign({}, p, { items: p.items.map((i) => { const n = i.task && (i.state === 'wait' || i.state === 'run') ? to(tasks.get(i.task)) : ''; return n ? Object.assign({}, i, { state: n }) : i; }) })
        : p)),
    })),
  });
}

// @MX:ANCHOR [surfp-app-bg] R27: 활동 기록의 백그라운드 호출(bg)로 앱이 직접 만드는 진행 목록 서피스(모델이 서피스를 그리지 않아도 보인다)
// @MX:SPEC docs/specs/live-surface.md
// acts: actParse 의 items, notes: talkTaskNotes. 창 [sinceMs, untilMs) 안에서 시작한 bg 호출마다 한 줄. 끝남 알림과는 id(에이전트 sa·셸 bt)로, 없으면 설명(sum)으로 한 번씩 짝짓는다.
// 짝이 completed 면 ok, failed·killed·stopped 면 fail, 없으면 run(6시간이 지나면 unk). 없으면 null
const SURFP_APP_BG = 'app-bg';
// used: 턴을 넘어 같은 알림을 두 번 쓰지 않게 surfOut 이 턴마다 같은 Set 을 넘긴다(알림 목록의 자리 번호)
function surfAppBg(acts, notes, sinceMs, untilMs, now, used0) {
  const bg = (Array.isArray(acts) ? acts : []).filter((a) => a && a.bg === true && !a.ag && Number.isFinite(a.at) && a.at >= sinceMs && a.at < untilMs).sort((a, b) => a.at - b.at).slice(0, SURFP_ITEMS_MAX);
  if (!bg.length) return null;
  const ns = (Array.isArray(notes) ? notes : []).filter((n) => n && typeof n.status === 'string' && n.status !== 'running' && Number.isFinite(n.at));
  const used = used0 instanceof Set ? used0 : new Set();
  const pick = (a) => {
    const key = a.sa || a.bt || '';
    let k = key ? ns.findIndex((n, i) => !used.has(i) && n.id === key && n.at >= a.at - 1000) : -1;
    if (k < 0 && !key && a.sum) k = ns.findIndex((n, i) => !used.has(i) && n.at >= a.at - 1000 && (a.tool === 'Bash' ? n.cmd === a.sum : n.name === a.sum));
    if (k < 0) return null;
    used.add(k); return ns[k];
  };
  const items = bg.map((a, i) => {
    const n = pick(a);
    const state = n ? (n.status === 'completed' ? 'ok' : 'fail') : (Number.isFinite(now) && now - a.at >= SURFP_BG_TTL_MS ? 'unk' : 'run');
    return { id: 'j' + (i + 1), label: surfpFit(a.sum || a.tool, SURFP_LABEL_MAX) || a.tool, state };
  });
  return { s: SURFP_APP_BG, title: '', app: true, parts: [{ id: 'jobs', t: 'steps', items }] };
}

const surfpCell = (v) => (v ? [{ s: 'text', v }] : []);
// @MX:ANCHOR [surfp-view] 정리된 JSON 부품을 기존 화면 블록(surfaceParse)이 내는 부품 객체로 바꾼다(어댑터). 렌더러가 readSurfPart 를 그대로 쓰게 한다
// @MX:SPEC docs/specs/live-surface.md
// steps·note 와 모르는 종류는 null(렌더러가 따로 그린다). 부품마다 독립이라 stat 하나는 stats 묶음 하나, 연달은 부품을 합치지 않는다
function surfLiveView(p) {
  if (!isObj(p) || !idOk(p.id)) return null;
  const t = p.t;
  if (t === 'stat') {
    const it = { label: p.label, value: p.value, note: p.note || '' };
    if (surfTrend(p.trend)) it.trend = surfTrend(p.trend);
    return { t: 'stats', items: [it] };
  }
  if (t === 'kv') return { t: 'kv', items: [{ k: p.label, v: p.value }] };
  if (t === 'bar') {
    if (!(p.max > 0) || !Number.isFinite(p.value)) return null;
    return { t: 'bars', items: [{ label: p.label, value: Math.min(Math.max(p.value, 0), p.max), max: p.max, text: surfpFit(String(p.value) + '/' + String(p.max), SURF_BAR_TEXT_MAX) }] };
  }
  if (t === 'card') return { t: 'cards', items: [{ title: p.title, desc: p.desc || '', tag: p.tag || '' }] };
  if (t === 'warn') { const o = { t: 'note', kind: 'warn', text: p.text }; if (p.cond) o.cond = p.cond; return o; }
  if (t === 'check') return Array.isArray(p.items) && p.items.length ? { t: 'checks', items: p.items.map((i) => ({ state: i.state, item: i.label, basis: i.why || '' })) } : null;
  if (t === 'strip') return Array.isArray(p.items) && p.items.length ? { t: 'strips', items: p.items.map((i) => ({ head: i.head, value: i.value, sub: i.small || '', icon: i.icon || '' })) } : null;
  if (t === 'range') {
    if (!Array.isArray(p.items) || !p.items.length) return null;
    const items = p.items.map((i) => {
      const sw = i.low > i.high; const lo = sw ? i.high : i.low; const hi = sw ? i.low : i.high;
      return { name: i.label, low: lo, high: hi, lowText: surfpFit(String(lo), SURF_NUMTEXT_MAX), highText: surfpFit(String(hi), SURF_NUMTEXT_MAX), icon: i.icon || '' };
    });
    return { t: 'ranges', items, min: Math.min(...items.map((x) => x.low)), max: Math.max(...items.map((x) => x.high)) };
  }
  if (t === 'table') {
    if (!Array.isArray(p.head) || !Array.isArray(p.rows)) return null;
    const o = { t: 'table', title: p.title || '', align: p.head.map((_, k) => (Array.isArray(p.align) && p.align[k]) || null), head: p.head.map(surfpCell), rows: p.rows.map((r) => p.head.map((_, k) => surfpCell(r[k]))) };
    return o;
  }
  if (t === 'chart') {
    if (!Array.isArray(p.points) || !p.points.length) return null;
    const title = p.title || ''; const unit = p.unit || '';
    const nums = p.points.map((q) => q.value);
    if (p.points.length >= SURF_PTS_MIN && nums.every((n) => typeof n === 'number' && Number.isFinite(n))) { // 값이 모두 수일 때만 그래프. 아니면 같은 데이터를 표로(R9)
      const points = p.points.map((q) => ({ name: q.label, value: q.value, text: surfpFit(String(q.value), SURF_NUMTEXT_MAX) }));
      return { t: 'chart', kind: p.kind, title, unit, points, axis: surfAxis(nums, p.kind === 'bars'), labels: surfLabelIdx(points.length, SURF_LABELS_MAX) };
    }
    return { t: 'chart', kind: p.kind, title, unit, fallback: true, rows: p.points.map((q) => [q.label, surfpFit(String(q.value), SURF_CELL_MAX)]) };
  }
  return null;
}

// ---- 입력 부품(live-surface.md R32~R37): surface_ask 요청 검증·답 만들기·서명할 글. 서버(scripts/surface_mcp.py)와 같은 규칙 ----
const SASK_VER = 1;
const SASK_ID_RE = /^[0-9a-f]{16,32}$/; // 요청 id(서버가 무작위로 만든다)
const SASK_REQ_MAX_BYTES = 65536; // 요청·답 파일 상한
const SASK_PARTS_MAX = 4; // 한 질문의 입력 부품
const SASK_OPTS_MIN = 2; const SASK_OPTS_MAX = 6; // 고르기 칸의 선택지
const SASK_LABEL_MAX = 80; const SASK_OPT_MAX = 40; const SASK_HINT_MAX = 80; const SASK_TITLE_MAX = 60;
const SASK_FIELD_MAX = 300; const SASK_FIELD_DEF = 200; // 한 줄 칸 글자 상한(UTF-16 단위)
const SASK_WAIT_MAX = 570; // 요청이 살아 있는 최대 초(서버의 기다림 한도)
// 줄바꿈·탭을 포함한 제어 문자와 방향 전환 문자(보이지 않는 글자가 소스에 들어가지 않게 코드 번호로 만든다)
const SASK_BAD = new RegExp('[\\u0000-\\u001F\\u007F-\\u009F' + [0x2028, 0x2029, 0x061C, 0x200E, 0x200F, 0x202A, 0x202B, 0x202C, 0x202D, 0x202E, 0x2066, 0x2067, 0x2068, 0x2069].map((c) => String.fromCodePoint(c)).join('') + ']');
const saskText = (v, max, req) => typeof v === 'string' && (req ? v.trim().length > 0 : true) && v.length <= max && !SASK_BAD.test(v);
// 요청 파일 한 개를 검증한다(순수). 시간 판정은 하지 않는다(부르는 쪽이 until 과 지금을 비교한다). -> { ok, req } | { ok:false }
function saskParseRequest(text) {
  const bad = { ok: false };
  if (typeof text !== 'string' || text.length > SASK_REQ_MAX_BYTES) return bad;
  let o; try { o = JSON.parse(text); } catch { return bad; }
  if (!o || typeof o !== 'object' || Array.isArray(o) || o.v !== SASK_VER) return bad;
  if (typeof o.id !== 'string' || !SASK_ID_RE.test(o.id)) return bad;
  if (!Number.isSafeInteger(o.pid) || o.pid < 2) return bad;
  if (!Number.isFinite(o.at) || !Number.isFinite(o.until) || !(o.until > o.at) || o.until - o.at > SASK_WAIT_MAX + 5) return bad;
  if (typeof o.s !== 'string' || !SURFP_ID_RE.test(o.s)) return bad;
  if (o.title !== undefined && !saskText(o.title, SASK_TITLE_MAX, true)) return bad;
  if (!Array.isArray(o.parts) || o.parts.length < 1 || o.parts.length > SASK_PARTS_MAX) return bad;
  const ids = new Set(); const parts = [];
  for (const p of o.parts) {
    if (!p || typeof p !== 'object' || Array.isArray(p) || typeof p.id !== 'string' || !SURFP_ID_RE.test(p.id) || ids.has(p.id)) return bad;
    ids.add(p.id);
    if (!saskText(p.label, SASK_LABEL_MAX, true)) return bad;
    if (p.t === 'select') {
      if (!Array.isArray(p.options) || p.options.length < SASK_OPTS_MIN || p.options.length > SASK_OPTS_MAX) return bad;
      if (!p.options.every((x) => saskText(x, SASK_OPT_MAX, true)) || new Set(p.options).size !== p.options.length) return bad;
      if (p.rec !== undefined && !p.options.includes(p.rec)) return bad;
      parts.push({ id: p.id, t: 'select', label: p.label, options: p.options.slice(), ...(p.rec !== undefined ? { rec: p.rec } : {}) });
    } else if (p.t === 'field') {
      if (p.hint !== undefined && !saskText(p.hint, SASK_HINT_MAX, false)) return bad;
      const max = p.max === undefined ? SASK_FIELD_DEF : p.max;
      if (!Number.isSafeInteger(max) || max < 1 || max > SASK_FIELD_MAX) return bad;
      if (p.opt !== undefined && typeof p.opt !== 'boolean') return bad;
      parts.push({ id: p.id, t: 'field', label: p.label, max, opt: p.opt === true, ...(p.hint ? { hint: p.hint } : {}) });
    } else return bad;
  }
  return { ok: true, req: { id: o.id, pid: o.pid, at: o.at, until: o.until, s: o.s, ...(o.title !== undefined ? { title: o.title } : {}), parts } };
}
// 화면의 값(부품 id -> 글)을 검증해 답 값으로 바꾼다(순수). 고르기는 선택지 중 하나, 한 줄 칸은 앞뒤 공백을 떼고 한도 안, 비울 수 있는 칸만 빈 글
function saskBuildAnswer(req, values) {
  if (!req || !Array.isArray(req.parts) || !values || typeof values !== 'object' || Array.isArray(values)) return { ok: false, reason: 'invalid' };
  const out = {}; const summary = [];
  for (const p of req.parts) {
    const raw = Object.prototype.hasOwnProperty.call(values, p.id) ? values[p.id] : undefined;
    if (p.t === 'select') {
      if (typeof raw !== 'string' || !p.options.includes(raw)) return { ok: false, reason: 'empty' };
      out[p.id] = raw;
    } else {
      const v = typeof raw === 'string' ? raw.trim() : '';
      if (!v && !p.opt) return { ok: false, reason: 'empty' };
      if (v.length > p.max || SASK_BAD.test(v)) return { ok: false, reason: 'invalid' };
      out[p.id] = v;
    }
    summary.push({ label: p.label, value: out[p.id] });
  }
  return { ok: true, values: out, summary };
}
const saskHex = (s) => Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, '0')).join('');
// 서명할 글(순수): maru-sask-v1, id, action, 답이면 부품 순서대로 <부품 id hex>:<값 hex>. 줄바꿈으로 잇는다
function saskSignText(req, action, values) {
  if (!req || typeof req.id !== 'string' || !SASK_ID_RE.test(req.id) || (action !== 'answer' && action !== 'skip')) return null;
  const lines = ['maru-sask-v1', req.id, action];
  if (action === 'answer') {
    if (!Array.isArray(req.parts) || !values) return null;
    for (const p of req.parts) { const v = values[p.id]; if (typeof v !== 'string') return null; lines.push(saskHex(p.id) + ':' + saskHex(v)); }
  }
  return lines.join('\n');
}
function saskAnswerJson(req, action, values, sig) {
  if (typeof sig !== 'string' || !/^[0-9a-f]{2,1024}$/.test(sig) || !req || (action !== 'answer' && action !== 'skip')) return null;
  return JSON.stringify({ v: SASK_VER, id: req.id, action, values: action === 'answer' ? values : {}, sig }) + '\n';
}

const api = {
  SURFP_ID_RE, SURFP_TASK_RE, SURFP_BG_TTL_MS, SURFP_LINE_MAX, SURFP_SURFACES_MAX, SURFP_PARTS_MAX, SURFP_ITEMS_MAX, SURFP_PATCHES_MAX, SURFP_STATES, SURFP_KINDS, SURFP_GRAPHS_MAX,
  surfOpParse, surfApply, surfHelloOf, surfOpsOf, surfBuild, surfDedupe, surfFreeze, surfTaskKeep,surfLate, surfSettle, surfAppBg, SURFP_APP_BG, surfLiveView,
  SASK_ID_RE, SASK_REQ_MAX_BYTES, SASK_PARTS_MAX, SASK_FIELD_MAX, SASK_WAIT_MAX, saskParseRequest, saskBuildAnswer, saskSignText, saskAnswerJson,
};
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
