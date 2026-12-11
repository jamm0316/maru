'use strict';
// @MX:NOTE Live surface protocol maru-surf/1: parse op lines, apply put/patch to a store, build a snapshot for a time window, freeze a finished turn. Pure functions. Part of the lib module.
// @MX:SPEC docs/specs/live-surface.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;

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
const SURFP_KINDS = ['steps', 'note'];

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

// 부품 하나를 정리한다(모르는 종류·id 형식 오류면 null). 항목 위반은 dropped 로 센다.
function surfpPart(p, store) {
  if (!isObj(p) || !idOk(p.id)) return null;
  if (p.t === 'note') {
    const text = surfpFit(p.text, SURFP_TEXT_MAX);
    return text ? { id: p.id, t: 'note', text } : null;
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

function surfpPatch(store, op) {
  const sf = store.surfaces.find((x) => x.s === op.s);
  if (!sf) { store.dropped += 1; return false; }
  const parts = sf.parts.map((p) => (p.t === 'steps' ? Object.assign({}, p, { items: p.items.map((i) => Object.assign({}, i)) }) : Object.assign({}, p)));
  let changed = false;
  for (const pt of op.patches.slice(0, SURFP_PATCHES_MAX)) {
    if (!isObj(pt) || typeof pt.id !== 'string' || !isObj(pt.set)) { store.dropped += 1; continue; }
    const ids = pt.id.split('.');
    if (ids.length > 2 || !ids.every(idOk)) { store.dropped += 1; continue; }
    const part = parts.find((x) => x.id === ids[0]);
    if (!part) { store.dropped += 1; continue; }
    const set = pt.set;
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

// @MX:ANCHOR [surfp-freeze] 끝난 턴의 wait·run 항목을 unk(확인 안 됨)로 바꾼 사본. 신호 없이 ok 로 바꾸지 않는다
// @MX:SPEC docs/specs/live-surface.md
function surfFreeze(snap) {
  const out = { surfaces: [], dropped: snap && snap.dropped ? snap.dropped : 0 };
  if (!snap || !Array.isArray(snap.surfaces)) return out;
  for (const sf of snap.surfaces) {
    out.surfaces.push({
      s: sf.s, title: sf.title,
      parts: sf.parts.map((p) => (p.t === 'steps'
        ? Object.assign({}, p, { items: p.items.map((i) => (i.state === 'wait' || i.state === 'run' ? Object.assign({}, i, { state: 'unk' }) : Object.assign({}, i))) })
        : Object.assign({}, p))),
    });
  }
  return out;
}

const api = {
  SURFP_ID_RE, SURFP_LINE_MAX, SURFP_SURFACES_MAX, SURFP_PARTS_MAX, SURFP_ITEMS_MAX, SURFP_PATCHES_MAX, SURFP_STATES, SURFP_KINDS,
  surfOpParse, surfApply, surfHelloOf, surfOpsOf, surfBuild, surfFreeze,
};
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
