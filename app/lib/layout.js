'use strict';
// @MX:NOTE 화면 배치(작업 공간 띠 옆의 위젯 놓기)의 자리 계산. 순수 함수. Part of the lib module: Node loads it through app/lib.js.
// @MX:SPEC docs/specs/app-shell.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
const { hierarchyOrder } = isNode ? require('./base') : globalThis.MaruLibParts;

const LAYOUT_KEY = 'maru.layout.v1';
const LAYOUT_GRID = 8; // 격자와 위젯 사이 간격
const LAYOUT_PAD = 16; // 무대 가장자리·대화 칼럼과 위젯 사이
const LAYOUT_MIN_W = 160;
const LAYOUT_MIN_H = 96;
const LAYOUT_COL_MAX = 720;
const LAYOUT_COL_MIN = 560;
const LAYOUT_IDS = ['status', 'inbox', 'todo', 'files', 'proj', 'sched', 'cal', 'squad', 'skills', 'usage'];
const LAYOUT_DEFAULT_W = {
  status: { open: true, side: 'R', x: 0, y: 0, w: 296, h: 128 },
  inbox: { open: true, side: 'R', x: 0, y: 136, w: 296, h: 200 },
  todo: { open: false, side: 'L', x: 0, y: 0, w: 248, h: 184 },
  files: { open: false, side: 'R', x: 0, y: 344, w: 296, h: 200 },
  proj: { open: false, side: 'L', x: 0, y: 192, w: 248, h: 200 },
  sched: { open: false, side: 'L', x: 0, y: 192, w: 248, h: 160 }, // 예약(scheduled-actions): 예약이 있을 때만 칩이 보인다
  cal: { open: false, side: 'L', x: 0, y: 400, w: 248, h: 240 },
  squad: { open: false, side: 'R', x: 0, y: 552, w: 296, h: 136 },
  skills: { open: false, side: 'R', x: 0, y: 696, w: 296, h: 120 },
  usage: { open: false, side: 'L', x: 0, y: 648, w: 248, h: 120 },
};

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// @MX:ANCHOR [layout-snap] 위젯 자리를 8px 격자에 맞춘다
// @MX:SPEC docs/specs/app-shell.md
// 8px 격자에 맞춘다.
function layoutSnap(v) { return Math.round(v / LAYOUT_GRID) * LAYOUT_GRID; }

// 무대 너비에서 대화 칼럼 너비: 720, 양 여백에 위젯 최소 폭이 들어가도록 줄어들되 560 아래로는 가지 않는다(무대가 더 좁으면 무대 전체)
function layoutColW(stageW) {
  if (!isNum(stageW) || stageW <= 0) return LAYOUT_COL_MAX;
  const want = clamp(stageW - 2 * (LAYOUT_MIN_W + 2 * LAYOUT_PAD), LAYOUT_COL_MIN, LAYOUT_COL_MAX);
  return Math.min(want, Math.floor(stageW));
}

// @MX:ANCHOR [layout-gutters] 대화 칼럼 양옆 여백 사각형(위젯은 여기에만 놓인다)
// @MX:SPEC docs/specs/app-shell.md
// 대화 칼럼(가운데)을 뺀 양쪽 여백의 사각형(무대 좌표). 위젯은 여기에만 놓인다.
function layoutGutters(stageW, stageH, colW) {
  const sw = isNum(stageW) && stageW > 0 ? Math.floor(stageW) : 0;
  const sh = isNum(stageH) && stageH > 0 ? Math.floor(stageH) : 0;
  const cw = isNum(colW) && colW > 0 ? Math.min(Math.floor(colW), sw) : layoutColW(sw);
  const left = Math.floor((sw - cw) / 2);
  const w = Math.max(0, left - 2 * LAYOUT_PAD);
  const h = Math.max(0, sh - 2 * LAYOUT_PAD);
  const rx0 = left + cw + LAYOUT_PAD; const rx = Math.ceil(rx0 / LAYOUT_GRID) * LAYOUT_GRID; // 오른쪽 여백의 시작점은 8 배수로 올린다(오른쪽 끝은 그대로)
  return {
    stageW: sw, stageH: sh, colW: cw, colX: left,
    L: { x: LAYOUT_PAD, y: LAYOUT_PAD, w, h },
    R: { x: rx, y: LAYOUT_PAD, w: Math.max(0, w - (rx - rx0)), h },
  };
}

// 사각형이 어느 여백 쪽인가(가운데 기준)
function layoutSide(rect, gutters) {
  const mid = gutters.stageW / 2;
  return rect.x + rect.w / 2 < mid ? 'L' : 'R';
}

// @MX:ANCHOR [layout-clash] 위젯끼리 겹침 판정(사이 8px)
// @MX:SPEC docs/specs/app-shell.md
// 사각형이 others 중 하나와 gap(기본 8px) 안에서 겹치는가
function layoutClash(rect, others, gap) {
  const g = isNum(gap) ? gap : LAYOUT_GRID;
  return (others || []).some((o) => o && rect.x < o.x + o.w + g && o.x < rect.x + rect.w + g && rect.y < o.y + o.h + g && o.y < rect.y + rect.h + g);
}

// 사각형이 여백(g)을 벗어나지 않는가
function layoutInside(rect, g) {
  return rect.x >= g.x && rect.y >= g.y && rect.x + rect.w <= g.x + g.w && rect.y + rect.h <= g.y + g.h;
}

// @MX:ANCHOR [layout-place-drop] 끌기를 놓을 자리 또는 원래 자리
// @MX:SPEC docs/specs/app-shell.md
// 끌기를 놓았을 때: 격자에 맞추고 여백 안으로 넣는다. 다른 위젯과 겹치면(또는 칼럼 쪽이면) 끌기 전 자리(w.from)를 돌려준다.
// w = { x, y, w, h, from: {x,y,w,h} } (무대 좌표). 돌려주는 값 = { x, y, w, h, side, moved }
function layoutPlaceDrop(w, others, gutters) {
  const from = w.from;
  const back = () => ({ x: from.x, y: from.y, w: from.w, h: from.h, side: layoutSide(from, gutters), moved: false });
  const cx = w.x + w.w / 2;
  if (cx > gutters.colX && cx < gutters.colX + gutters.colW) return back(); // 중심이 대화 칼럼 위: 놓을 수 없다
  const side = layoutSide(w, gutters);
  const g = gutters[side];
  if (g.w < LAYOUT_MIN_W || g.h < LAYOUT_MIN_H) return back();
  const rw = clamp(layoutSnap(w.w), LAYOUT_MIN_W, Math.floor(g.w / LAYOUT_GRID) * LAYOUT_GRID);
  const rh = clamp(layoutSnap(w.h), LAYOUT_MIN_H, Math.floor(g.h / LAYOUT_GRID) * LAYOUT_GRID);
  if (rw > g.w || rh > g.h) return back();
  const maxX = g.x + Math.floor((g.w - rw) / LAYOUT_GRID) * LAYOUT_GRID; const maxY = g.y + Math.floor((g.h - rh) / LAYOUT_GRID) * LAYOUT_GRID; // g.x·g.y 는 8 배수이므로 결과도 격자 위
  const r = { x: clamp(layoutSnap(w.x), g.x, maxX), y: clamp(layoutSnap(w.y), g.y, maxY), w: rw, h: rh };
  if (layoutClash(r, others, LAYOUT_GRID)) return back();
  return { x: r.x, y: r.y, w: r.w, h: r.h, side, moved: true };
}

// 키보드로 옮기기·크기 바꾸기(R19 (5)): 방향키 한 번 = 8px(Shift 는 32px), Alt 는 크기. 놓을 자리 규칙은 끌기와 같다(layoutPlaceDrop).
// 반환: layoutPlaceDrop 과 같은 모양 + moved(자리·크기가 실제로 바뀌었는가). 방향키가 아니면 null
function layoutNudge(from, key, mods, others, gutters) {
  const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key];
  if (!dir || !from) return null;
  const m = mods || {};
  const step = m.alt ? LAYOUT_GRID : m.shift ? LAYOUT_GRID * 4 : LAYOUT_GRID;
  const w = m.alt
    ? { x: from.x, y: from.y, w: from.w + dir[0] * step, h: from.h + dir[1] * step }
    : { x: from.x + dir[0] * step, y: from.y + dir[1] * step, w: from.w, h: from.h };
  const p = layoutPlaceDrop({ ...w, from }, others, gutters);
  const changed = p.x !== from.x || p.y !== from.y || p.w !== from.w || p.h !== from.h;
  return { ...p, moved: p.moved && changed };
}

// 하위 세션 알림(cnote)의 위 자리: 첫 만남 띠가 보이면 그 아래로 내린다. bannerRect 는 보이는 띠의 사각형 또는 null
function cnoteTop(top, bannerRect, gap) {
  if (!bannerRect || !isNum(bannerRect.bottom) || bannerRect.bottom <= 0) return top;
  return Math.max(top, bannerRect.bottom + (isNum(gap) ? gap : 8));
}

// @MX:ANCHOR [layout-find-free] 칩을 펼칠 빈자리 찾기
// @MX:SPEC docs/specs/app-shell.md
// 펼칠 자리 찾기: 오른쪽 여백 위에서부터 8px 씩, 없으면 왼쪽 여백. w = { w, h }. 없으면 null.
function layoutFindFree(w, others, gutters) {
  for (const side of ['R', 'L']) {
    const g = gutters[side];
    if (g.w < LAYOUT_MIN_W || g.h < LAYOUT_MIN_H) continue;
    const ww = Math.min(Math.max(w.w, LAYOUT_MIN_W), Math.floor(g.w / LAYOUT_GRID) * LAYOUT_GRID); const hh = Math.max(w.h, LAYOUT_MIN_H);
    if (hh > g.h) continue;
    for (let y = g.y; y + hh <= g.y + g.h; y += LAYOUT_GRID) {
      const r = { x: g.x, y, w: ww, h: hh };
      if (!layoutClash(r, others, LAYOUT_GRID)) return { x: r.x, y: r.y, w: r.w, h: r.h, side };
    }
  }
  return null;
}

// @MX:ANCHOR [layout-fit] 저장된 자리를 지금 여백에 맞춘다
// @MX:SPEC docs/specs/app-shell.md
// 저장된 자리(여백 안 상대 좌표)를 지금 여백에 맞춘다. 여백이 최소 크기보다 작으면 펼칠 수 없다(fits=false).
// 여백이 줄었으면 폭·높이·자리를 여백 안으로 당긴다. 돌려주는 rect 는 무대 좌표.
function layoutFit(saved, gutters) {
  const side = saved && saved.side === 'L' ? 'L' : 'R';
  const g = gutters[side];
  if (!saved || g.w < LAYOUT_MIN_W || g.h < LAYOUT_MIN_H) return { fits: false, side, rect: null };
  const w = layoutSnap(clamp(saved.w, LAYOUT_MIN_W, Math.floor(g.w / LAYOUT_GRID) * LAYOUT_GRID)); const h = layoutSnap(clamp(saved.h, LAYOUT_MIN_H, Math.floor(g.h / LAYOUT_GRID) * LAYOUT_GRID));
  const x = clamp(layoutSnap(saved.x), 0, Math.floor((g.w - w) / LAYOUT_GRID) * LAYOUT_GRID); const y = clamp(layoutSnap(saved.y), 0, Math.floor((g.h - h) / LAYOUT_GRID) * LAYOUT_GRID); // 여백 안에 머물며 격자에 맞춘다
  return { fits: true, side, rect: { x: g.x + x, y: g.y + y, w, h } };
}

// 저장된 배치 전체를 지금 여백에 푼다. 순서(order)대로 보며 여백에 안 들어가거나 앞의 위젯과 겹치면 자동 접힘(auto)으로 둔다.
// 돌려주는 값: { <id>: { open: 펼쳐 보이는가, auto: 자리 없어 접혔는가, rect } }
function layoutResolve(layout, gutters, order) {
  const out = {}; const placed = [];
  for (const id of order || LAYOUT_IDS) {
    const s = layout && layout.w && layout.w[id];
    if (!s) continue;
    if (!s.open) { out[id] = { open: false, auto: false, rect: null }; continue; }
    const f = layoutFit(s, gutters);
    if (!f.fits || layoutClash(f.rect, placed, LAYOUT_GRID)) { out[id] = { open: false, auto: true, rect: null }; continue; }
    placed.push(f.rect); out[id] = { open: true, auto: false, rect: f.rect, side: f.side };
  }
  return out;
}

function layoutDefaults() {
  const w = {};
  for (const id of LAYOUT_IDS) w[id] = Object.assign({}, LAYOUT_DEFAULT_W[id]);
  return { v: 1, w };
}

// 저장된 글(또는 객체)을 검증한다. 읽기 실패·판 다름이면 기본값. 모르는 id, 숫자가 아닌 값, 음수, 모양이 틀린 줄은 버리고 그 위젯만 기본값.
function layoutLoad(raw) {
  const def = layoutDefaults();
  let o = raw;
  if (typeof raw === 'string') { try { o = JSON.parse(raw); } catch (x) { return def; } }
  if (!o || typeof o !== 'object' || Array.isArray(o) || o.v !== 1 || !o.w || typeof o.w !== 'object' || Array.isArray(o.w)) return def;
  for (const id of LAYOUT_IDS) {
    if (!Object.prototype.hasOwnProperty.call(o.w, id)) continue;
    const s = o.w[id];
    if (!s || typeof s !== 'object' || Array.isArray(s)) continue;
    if (typeof s.open !== 'boolean' || (s.side !== 'L' && s.side !== 'R')) continue;
    if (![s.x, s.y, s.w, s.h].every((n) => isNum(n) && n >= 0)) continue;
    if (s.w < LAYOUT_MIN_W || s.h < LAYOUT_MIN_H || s.w > 4000 || s.h > 4000 || s.x > 4000 || s.y > 4000) continue;
    def.w[id] = { open: s.open, side: s.side, x: Math.round(s.x), y: Math.round(s.y), w: Math.round(s.w), h: Math.round(s.h) };
  }
  return def;
}

const START_KEY = 'maru.start.v1';
// @MX:ANCHOR [start-visible] 새 시작 화면을 보일지 판정한다(대화 0개, 하위 세션·/clear 뒤·끔·첫 글 보낸 뒤는 제외)
// @MX:SPEC docs/specs/reading-view.md
function startVisible(o) {
  const x = o && typeof o === 'object' ? o : {};
  return x.loaded === true && Array.isArray(x.items) && x.items.length === 0 && x.kid !== true && x.off !== true && x.cleared !== true;
}
function startOff(raw) { return raw === 'off'; }
function startExamples(meetShow) { // 고정 목록. 첫 만남이 보일 상황이면 맨 앞이 「나를 소개하기」이고 나머지 3개
  const ex = [{ key: 'start.ex.1', icon: '📅' }, { key: 'start.ex.2', icon: '📂' }, { key: 'start.ex.3', icon: '🔎' }, { key: 'start.ex.4', icon: '✍️' }];
  return meetShow === true ? [{ key: 'start.ex.meet', icon: '🐾', meet: true }, ...ex.slice(0, 3)] : ex;
}

// ---- 작업 공간 띠(#rail) 펼침·접힘과 묶음(app-shell R19 (1)). 순수 판정 ----
const RAIL_KEY = 'maru.rail.v1';
const RAIL_NARROW_W = 1100; // 이 폭 이하에서는 펼친 띠가 무대를 밀지 않고 위에 뜬다
const railLoad = (raw) => (raw === 'closed' ? 'closed' : 'open'); // 저장값. 없거나 낯선 값은 펼침(새·기존 사용자 모두)
// width: 창 폭, saved: 'open'|'closed', peek: 좁은 창에서 사용자가 지금 펼쳤는가. -> 'open'(밀어냄) | 'closed' | 'overlay'(위에 뜸)
function railMode(width, saved, peek) {
  if (!(Number.isFinite(width) && width > RAIL_NARROW_W)) return peek === true ? 'overlay' : 'closed';
  return saved === 'closed' ? 'closed' : 'open';
}
// list: 작업 공간 [{ id, parentId? }]. 부모와 보이는 하위 세션을 한 묶음으로 나눈다(순서는 hierarchyOrder).
// 접힌 부모(collapsedIds)의 하위 세션은 숨기되 활성인 것은 보인다. -> [{ id, kids: [보이는 하위 id], hidden: [숨은 하위 id], boxed: 보이는 하위가 있는가 }]
function railGroups(list, collapsedIds, activeId) {
  const closed = new Set(Array.isArray(collapsedIds) ? collapsedIds : []);
  const out = [];
  for (const x of hierarchyOrder(list)) {
    if (x.depth === 0) { out.push({ id: x.id, kids: [], hidden: [], boxed: false }); continue; }
    const g = out[out.length - 1];
    if (closed.has(g.id) && x.id !== activeId) g.hidden.push(x.id); else { g.kids.push(x.id); g.boxed = true; }
  }
  return out;
}
// 숨은 하위 세션들이 부모 아이콘에 올릴 신호. 대기가 안 읽음보다 앞선다. items: [{ ux?, state?, unread? }] -> 'waiting'|'unread'|''
function railSignal(items) {
  const a = Array.isArray(items) ? items.filter(Boolean) : [];
  if (a.some((w) => (w.ux || w.state) === 'waiting')) return 'waiting';
  return a.some((w) => w.unread === true) ? 'unread' : '';
}

const api = {
  RAIL_KEY, RAIL_NARROW_W, railLoad, railMode, railGroups, railSignal,
  START_KEY, startVisible, startOff, startExamples,
  LAYOUT_KEY, LAYOUT_GRID, LAYOUT_PAD, LAYOUT_MIN_W, LAYOUT_MIN_H, LAYOUT_COL_MAX, LAYOUT_COL_MIN, LAYOUT_IDS, layoutSnap, layoutColW, layoutGutters, layoutSide,
  layoutClash, layoutInside, layoutPlaceDrop, layoutNudge, cnoteTop, layoutFindFree, layoutFit, layoutResolve, layoutDefaults, layoutLoad,
};
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
