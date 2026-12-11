'use strict';
// @MX:NOTE 화면 배치(작업 공간 띠 옆의 위젯 놓기)의 칸 격자 계산. 순수 함수. Part of the lib module: Node loads it through app/lib.js.
// @MX:SPEC docs/specs/app-shell.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
const { hierarchyOrder } = isNode ? require('./base') : globalThis.MaruLibParts;

const LAYOUT_KEY = 'maru.layout.v2';
const LAYOUT_KEY_V1 = 'maru.layout.v1'; // 옛 저장(읽기만 한다. 지우지 않는다)
const LAYOUT_PAD = 16; // 무대 가장자리·대화 칼럼과 위젯 사이
const LAYOUT_GAP = 12; // 위젯 사이
const LAYOUT_ROW_H = 64; // 행 높이(행 사이는 LAYOUT_GAP)
const LAYOUT_COL2_MIN = 292; // 여백 안쪽 폭이 이 이상이면 2열
const LAYOUT_COL1_MIN = 142; // 이 이상이면 1열, 미만이면 그 여백의 위젯은 모두 칩
const LAYOUT_MIN_W = 160; // 칼럼 폭을 정할 때 양 여백에 남기는 위젯 폭
const LAYOUT_COL_MAX = 720;
const LAYOUT_COL_MIN = 560;
const LAYOUT_IDS = ['status', 'inbox', 'todo', 'files', 'proj', 'sched', 'cal', 'squad', 'skills', 'usage'];
const LAYOUT_SIZES = ['s', 'm', 'l', 't']; // 작게 1×2, 보통 2×2, 크게 2×4, 길게 2×6 (열×행)
const SIZE_CELLS = { s: [1, 2], m: [2, 2], l: [2, 4], t: [2, 6] };
const LAYOUT_ALLOWED = {
  status: ['s', 'm'], inbox: ['m', 'l', 't'], todo: ['m', 'l', 't'], files: ['m', 'l', 't'], proj: ['m', 'l', 't'],
  sched: ['s', 'm'], cal: ['l', 't'], squad: ['s', 'm'], skills: ['s', 'm'], usage: ['s', 'm'],
};
const LAYOUT_DEFAULT_W = {
  status: { open: true, side: 'R', col: 0, row: 0, size: 'm' },
  inbox: { open: true, side: 'R', col: 0, row: 2, size: 'l' },
  todo: { open: true, side: 'L', col: 0, row: 0, size: 'l' },
  files: { open: false, side: 'R', col: 0, row: 6, size: 'm' },
  proj: { open: false, side: 'L', col: 0, row: 4, size: 'm' },
  sched: { open: false, side: 'L', col: 0, row: 6, size: 's' }, // 예약(scheduled-actions): 예약이 있을 때만 칩이 보인다
  cal: { open: false, side: 'L', col: 0, row: 8, size: 'l' },
  squad: { open: false, side: 'R', col: 0, row: 8, size: 's' },
  skills: { open: false, side: 'R', col: 1, row: 8, size: 's' },
  usage: { open: false, side: 'L', col: 1, row: 6, size: 's' },
};

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const toInt = (v) => (isNum(v) ? Math.round(v) : 0);

// 무대 너비에서 대화 칼럼 너비: 720, 양 여백에 위젯 최소 폭이 들어가도록 줄어들되 560 아래로는 가지 않는다(무대가 더 좁으면 무대 전체)
function layoutColW(stageW) {
  if (!isNum(stageW) || stageW <= 0) return LAYOUT_COL_MAX;
  const want = clamp(stageW - 2 * (LAYOUT_MIN_W + 2 * LAYOUT_PAD), LAYOUT_COL_MIN, LAYOUT_COL_MAX);
  return Math.min(want, Math.floor(stageW));
}

// 사용자가 끌어 정한 칼럼 폭. 저장값(560~4000 의 숫자)이 없으면 layoutColW 그대로, 있으면 560~1200 으로 묶고 무대 폭을 넘지 않는다
const LAYOUT_COLW_KEY = 'maru.colw.v1';
const LAYOUT_COLW_USER_MAX = 1200;
const layoutColWOk = (w) => isNum(w) && w >= LAYOUT_COL_MIN && w <= 4000;
function layoutColWUser(stageW, saved) {
  if (!layoutColWOk(saved)) return layoutColW(stageW);
  const want = clamp(Math.round(saved), LAYOUT_COL_MIN, LAYOUT_COLW_USER_MAX);
  return isNum(stageW) && stageW > 0 ? Math.min(want, Math.floor(stageW)) : want;
}
// 저장 글 {"v":1,"w":px} → 폭(px) 또는 null
function layoutColWLoad(raw) {
  try { const o = JSON.parse(raw); return o && o.v === 1 && layoutColWOk(o.w) ? Math.round(o.w) : null; } catch (x) { return null; }
}

// @MX:ANCHOR [layout-gutters] 대화 칼럼 양옆 여백 사각형(위젯은 여기에만 놓인다)
// @MX:SPEC docs/specs/app-shell.md
// 대화 칼럼(가운데)을 뺀 양쪽 여백의 사각형(무대 좌표). 바깥 여백과 칼럼 쪽 여백은 모두 16px 로 같다.
function layoutGutters(stageW, stageH, colW) {
  const sw = isNum(stageW) && stageW > 0 ? Math.floor(stageW) : 0;
  const sh = isNum(stageH) && stageH > 0 ? Math.floor(stageH) : 0;
  const cw = isNum(colW) && colW > 0 ? Math.min(Math.floor(colW), sw) : layoutColW(sw);
  const left = Math.floor((sw - cw) / 2);
  const w = Math.max(0, left - 2 * LAYOUT_PAD);
  const h = Math.max(0, sh - 2 * LAYOUT_PAD);
  return {
    stageW: sw, stageH: sh, colW: cw, colX: left,
    L: { x: LAYOUT_PAD, y: LAYOUT_PAD, w, h },
    R: { x: left + cw + LAYOUT_PAD, y: LAYOUT_PAD, w, h },
  };
}

// @MX:ANCHOR [layout-grid] 여백 사각형의 열 수·열 폭·행 수
// @MX:SPEC docs/specs/app-shell.md
// 여백 안쪽 폭 292 이상이면 2열(열 폭 (폭-12)/2), 142~291 이면 1열, 미만이면 0열(그 여백의 위젯은 모두 칩). 행은 64px + 사이 12px.
function gridOf(rect) {
  const w = rect && isNum(rect.w) ? rect.w : 0; const h = rect && isNum(rect.h) ? rect.h : 0;
  const cols = w >= LAYOUT_COL2_MIN ? 2 : w >= LAYOUT_COL1_MIN ? 1 : 0;
  const colW = cols === 2 ? (w - LAYOUT_GAP) / 2 : cols === 1 ? w : 0;
  const maxRows = cols ? Math.max(0, Math.floor((h + LAYOUT_GAP) / (LAYOUT_ROW_H + LAYOUT_GAP))) : 0;
  return { cols, colW, maxRows };
}

// 크기 단계의 칸 수. cols 가 1 이하이면 폭은 1열로 줄인다. 모르는 단계는 null
function sizeDims(size, cols) {
  const d = SIZE_CELLS[size]; if (!d) return null;
  return { c: cols >= 2 ? d[0] : 1, r: d[1] };
}

const layoutAllowed = (id) => (LAYOUT_ALLOWED[id] || LAYOUT_SIZES).slice();

// 칸 좌표의 사각형(무대 좌표). p = { col, row, c, r }, g = 여백 사각형
function layoutCellRect(g, p) {
  const gr = gridOf(g);
  return { x: g.x + p.col * (gr.colW + LAYOUT_GAP), y: g.y + p.row * (LAYOUT_ROW_H + LAYOUT_GAP), w: p.c * gr.colW + (p.c - 1) * LAYOUT_GAP, h: p.r * LAYOUT_ROW_H + (p.r - 1) * LAYOUT_GAP };
}

// 무대 좌표 (px, py) 가 있는 여백과 칸. 칼럼 위이거나 칸이 없는 여백이면 null. row 는 0 이상(아래로 넘어도 마지막 행)
function layoutCellAt(gutters, px, py) {
  const side = px < gutters.colX ? 'L' : px > gutters.colX + gutters.colW ? 'R' : null; if (!side) return null;
  const g = gutters[side]; const gr = gridOf(g); if (!gr.cols) return null;
  const col = clamp(Math.floor((px - g.x) / (gr.colW + LAYOUT_GAP)), 0, gr.cols - 1);
  const row = clamp(Math.floor((py - g.y) / (LAYOUT_ROW_H + LAYOUT_GAP)), 0, Math.max(0, gr.maxRows - 1));
  return { side, col, row };
}

// 크기 바꾸기: 칸 단위로 잰 폭·높이(wCells, hRows: 위젯 왼쪽 위에서 포인터까지)에 가장 가까운 허용 단계. 같으면 앞 단계
function layoutSizeNear(id, cols, wCells, hRows) {
  let best = null; let bd = Infinity;
  for (const s of layoutAllowed(id)) {
    const d = sizeDims(s, cols); const dist = (d.c - wCells) * (d.c - wCells) + (d.r - hRows) * (d.r - hRows);
    if (dist < bd - 1e-9) { bd = dist; best = s; }
  }
  return best;
}

// @MX:ANCHOR [layout-compact] 세로 압축: 위젯을 위로 빈틈없이 붙인다(같은 열에 겹치면 아래로 민다)
// @MX:SPEC docs/specs/app-shell.md
// items: [{ id, col, row, size, fold? }](한 여백 것. fold 가 true 이면 높이 1행으로 센다). cols·maxRows 는 gridOf 결과. pinId 가 있으면 그 위젯을 제 자리에 먼저 두고 나머지가 피한다.
// 반환: { placed: [{ id, size, col, row, c, r }], over: [넘친 id] }. 여백 높이를 넘는 위젯은 over(자리를 차지하지 않는다).
function layoutCompact(items, cols, maxRows, pinId) {
  const list = (items || []).map((it, i) => {
    const d = sizeDims(it.size, cols) || { c: 1, r: 2 };
    return { id: it.id, size: it.size, c: d.c, r: it.fold === true ? 1 : d.r, col: clamp(toInt(it.col), 0, Math.max(0, cols - d.c)), row: Math.max(0, toInt(it.row)), i };
  });
  list.sort((a, b) => (a.id === pinId ? -1 : b.id === pinId ? 1 : 0) || a.row - b.row || a.col - b.col || a.i - b.i);
  const placed = []; const over = [];
  for (const x of list) {
    if (cols <= 0) { over.push(x.id); continue; }
    const hit = (row) => placed.find((p) => x.col < p.col + p.c && p.col < x.col + x.c && row < p.row + p.r && p.row < row + x.r);
    let row = x.row; let h;
    if (x.id !== pinId) {
      while ((h = hit(row))) row = h.row + h.r; // 겹치면 그 아래로 민다
      while (row > 0 && !hit(row - 1)) row--; // 위로 붙인다
    }
    if (row + x.r > maxRows) { over.push(x.id); continue; }
    placed.push({ id: x.id, size: x.size, col: x.col, row, c: x.c, r: x.r });
  }
  return { placed, over };
}

const sideItems = (layout, side, order, skipId) => (order || LAYOUT_IDS)
  .filter((id) => id !== skipId && layout && layout.w && layout.w[id] && layout.w[id].open === true && layout.w[id].side === side)
  .map((id) => ({ id, col: layout.w[id].col, row: layout.w[id].row, size: layout.w[id].size, fold: layout.w[id].fold === true }));
const gridsOf = (gutters) => ({ L: gridOf(gutters.L), R: gridOf(gutters.R) });

// 저장된 배치 전체를 지금 여백에 푼다(여백마다 세로 압축). 여백에 안 들어가면 자동 접힘(auto)이다.
// 돌려주는 값: { <id>: { open: 펼쳐 보이는가, auto: 자리 없어 접혔는가, side, col, row, c, r, size, rect } }(접힌 것은 rect 가 null)
function layoutResolve(layout, gutters, order) {
  const out = {}; const gr = gridsOf(gutters);
  for (const id of order || LAYOUT_IDS) {
    const s = layout && layout.w && layout.w[id];
    if (s && !s.open) out[id] = { open: false, auto: false, side: s.side, rect: null };
  }
  for (const side of ['L', 'R']) {
    const g = gr[side]; const res = layoutCompact(sideItems(layout, side, order), g.cols, g.maxRows);
    for (const p of res.placed) out[p.id] = { open: true, auto: false, side, col: p.col, row: p.row, c: p.c, r: p.r, size: p.size, fold: layout.w[p.id].fold === true, rect: layoutCellRect(gutters[side], p) };
    for (const id of res.over) out[id] = { open: false, auto: true, side, rect: null };
  }
  return out;
}

// @MX:ANCHOR [layout-drop-at] 놓을 자리 계산: 위젯을 (여백, 칸)에 두고 나머지는 압축 결과대로 밀려난다
// @MX:SPEC docs/specs/app-shell.md
// 위젯 id 를 side 의 (col, row) 에 둔다(size 가 있으면 그 단계로). 놓인 자리에 겹친 위젯은 아래로 밀리고 빈틈은 위로 붙는다.
// 반환: { layout: 새 배치(원본은 그대로), ok: 끌던 위젯이 놓이고 새로 넘치는 위젯이 없는가, side, col, row, size }. ok 가 거짓이면 layout 은 원본이다.
function layoutDropAt(layout, id, side, col, row, gutters, size, extra) { // extra: 끌던 위젯에 함께 바꿀 값(예: { fold }). 넘침 비교는 바꾸기 전 배치와 한다
  const cur = layout && layout.w && layout.w[id];
  if (!cur || (side !== 'L' && side !== 'R')) return { layout, ok: false, side, col, row, size };
  const sz = size && SIZE_CELLS[size] ? size : cur.size; const gr = gridsOf(gutters);
  const before = layoutResolve(layout, gutters);
  const next = { ...layout, w: { ...layout.w } };
  next.w[id] = { ...cur, ...(extra || {}), open: true, side, col: toInt(col), row: Math.max(0, toInt(row)), size: sz };
  for (const sd of ['L', 'R']) { // 1) 끌던 위젯을 제 자리에 먼저 두고 나머지가 피한다
    const g = gr[sd]; const res = layoutCompact(sideItems(next, sd), g.cols, g.maxRows, sd === side ? id : undefined);
    for (const p of res.placed) next.w[p.id] = { ...next.w[p.id], col: p.col, row: p.row };
    for (const o of res.over) if (o !== id) next.w[o] = { ...next.w[o], row: g.maxRows }; // 넘친 위젯은 옛 행이 압축 순서를 흔들지 않게 맨 아래로
  }
  const fin = layoutResolve(next, gutters); // 2) 다시 위로 붙인다
  for (const k of Object.keys(fin)) if (fin[k].open) next.w[k] = { ...next.w[k], col: fin[k].col, row: fin[k].row };
  const me = fin[id]; const worse = Object.keys(fin).some((k) => fin[k].auto && !(before[k] && before[k].auto));
  if (!me || !me.open || worse) return { layout, ok: false, side, col, row, size: sz };
  return { layout: next, ok: true, side: me.side, col: me.col, row: me.row, size: me.size };
}

// 칩을 눌러 펼칠 때(R19 (5)): 저장된 여백부터(없으면 오른쪽), 그 여백 압축 결과 맨 아래에 첫 허용 단계로 붙인다. 넘치면 다른 여백. 없으면 null.
// 반환: { side, col, row, size }(저장값에 쓸 자리). layout 은 바꾸지 않는다.
function layoutPlaceNew(layout, id, gutters) {
  const size = layoutAllowed(id)[0]; const gr = gridsOf(gutters);
  const saved = layout && layout.w && layout.w[id] && layout.w[id].side;
  for (const side of saved === 'L' ? ['L', 'R'] : ['R', 'L']) { // 저장된 여백 먼저
    const g = gr[side]; const d = sizeDims(size, g.cols); if (!g.cols || !d) continue;
    const { placed } = layoutCompact(sideItems(layout, side, null, id), g.cols, g.maxRows);
    let best = null;
    for (let col = 0; col + d.c <= g.cols; col++) {
      const row = placed.reduce((m, p) => (col < p.col + p.c && p.col < col + d.c ? Math.max(m, p.row + p.r) : m), 0);
      if (!best || row < best.row) best = { col, row };
    }
    if (best && best.row + d.r <= g.maxRows) return { side, col: best.col, row: best.row, size };
  }
  return null;
}

// 키보드(R19 (6)): ↑/↓ 같은 여백 안 앞뒤 위젯과 자리 바꾸기, ←/→ 반대 여백으로(2열이면 옆 열로), Alt+↑/↓ 크기 한 단계(↑ 작게, ↓ 크게).
// 반환: 방향키가 아니면 null. 아니면 { layout, moved, side, index(그 여백 안 순서, 1부터), size }. 못 옮기면 moved 거짓이고 layout 은 원본.
function layoutNudge(layout, id, key, mods, gutters) {
  const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key];
  const s = layout && layout.w && layout.w[id];
  if (!dir || !s) return null;
  const res = layoutResolve(layout, gutters); const me = res[id];
  const stay = { layout, moved: false, side: s.side, index: 0, size: s.size };
  if (!me || !me.open) return stay;
  const order = (side) => Object.keys(res).filter((k) => res[k].open && res[k].side === side).sort((a, b) => res[a].row - res[b].row || res[a].col - res[b].col);
  const mine = order(me.side); const idx = mine.indexOf(id); stay.index = idx + 1; stay.size = me.size;
  let to = null;
  if (mods && mods.alt) {
    if (!dir[1]) return stay;
    const al = layoutAllowed(id); const k = al.indexOf(me.size) + dir[1];
    if (k < 0 || k >= al.length) return stay;
    to = { side: me.side, col: me.col, row: me.row, size: al[k] };
  } else if (dir[1]) {
    const t = res[mine[idx + dir[1]]]; if (!t) return stay;
    to = { side: me.side, col: t.col, row: dir[1] < 0 ? t.row : t.row + t.r };
  } else {
    const cols = gridOf(gutters[me.side]).cols;
    if (me.c === 1 && cols === 2 && ((dir[0] > 0 && me.col === 0) || (dir[0] < 0 && me.col === 1))) to = { side: me.side, col: me.col + dir[0], row: me.row };
    else if ((me.side === 'L' && dir[0] > 0) || (me.side === 'R' && dir[0] < 0)) {
      const o = me.side === 'L' ? 'R' : 'L'; const oc = gridOf(gutters[o]).cols;
      to = { side: o, col: o === 'R' ? 0 : Math.max(0, oc - 1), row: me.row };
    } else return stay;
  }
  const r = layoutDropAt(layout, id, to.side, to.col, to.row, gutters, to.size);
  if (!r.ok) return stay;
  const after = layoutResolve(r.layout, gutters); const ord = Object.keys(after).filter((k) => after[k].open && after[k].side === r.side).sort((a, b) => after[a].row - after[b].row || after[a].col - after[b].col);
  const index = ord.indexOf(id) + 1;
  if (!to.size && r.side === me.side && r.col === me.col && index === idx + 1) return stay; // 순서가 바뀌지 않았다
  return { layout: r.layout, moved: true, side: r.side, index, size: r.size };
}

// 하위 세션 알림(cnote)의 위 자리: 첫 만남 띠가 보이면 그 아래로 내린다. bannerRect 는 보이는 띠의 사각형 또는 null
function cnoteTop(top, bannerRect, gap) {
  if (!bannerRect || !isNum(bannerRect.bottom) || bannerRect.bottom <= 0) return top;
  return Math.max(top, bannerRect.bottom + (isNum(gap) ? gap : 8));
}

function layoutDefaults() {
  const w = {};
  for (const id of LAYOUT_IDS) w[id] = Object.assign({}, LAYOUT_DEFAULT_W[id]);
  return { v: 2, w };
}

// 옛 v1 높이(px)에서 가장 가까운 허용 단계. 높이가 같으면 칸이 더 큰 쪽
function sizeFromH(id, h) {
  const rows = (h + LAYOUT_GAP) / (LAYOUT_ROW_H + LAYOUT_GAP); let best = null; let bd = Infinity;
  for (const s of layoutAllowed(id)) {
    const [c, r] = SIZE_CELLS[s]; const dist = Math.abs(r - rows);
    if (dist < bd - 1e-9 || (Math.abs(dist - bd) <= 1e-9 && best && c * r > SIZE_CELLS[best][0] * SIZE_CELLS[best][1])) { bd = dist; best = s; }
  }
  return best;
}

// v1(maru.layout.v1: x·y·w·h 픽셀)를 v2 로 옮긴다: side 그대로, y 순서로 row, h 에서 가장 가까운 허용 단계, x·w 는 버린다. 틀린 줄은 그 위젯만 기본값.
function layoutFromV1(o) {
  const def = layoutDefaults(); const ok = [];
  for (const id of LAYOUT_IDS) {
    if (!Object.prototype.hasOwnProperty.call(o.w, id)) continue;
    const s = o.w[id];
    if (!s || typeof s !== 'object' || Array.isArray(s)) continue;
    if (typeof s.open !== 'boolean' || (s.side !== 'L' && s.side !== 'R')) continue;
    if (![s.x, s.y, s.w, s.h].every((n) => isNum(n) && n >= 0)) continue;
    if (s.w < 160 || s.h < 96 || s.w > 4000 || s.h > 4000 || s.x > 4000 || s.y > 4000) continue;
    ok.push({ id, s });
  }
  for (const side of ['L', 'R']) {
    ok.filter((e) => e.s.side === side).sort((a, b) => a.s.y - b.s.y).forEach((e, i) => { def.w[e.id] = { open: e.s.open, side, col: 0, row: i, size: sizeFromH(e.id, e.s.h) }; });
  }
  return def;
}

// 저장된 글(또는 객체)을 검증한다. v2 가 아니면 v1 을 옮기고, 읽기 실패·판 다름이면 기본값. 모르는 id·모양이 틀린 줄은 버리고 그 위젯만 기본값.
function layoutLoad(raw) {
  let o = raw;
  if (typeof raw === 'string') { try { o = JSON.parse(raw); } catch (x) { return layoutDefaults(); } }
  if (!o || typeof o !== 'object' || Array.isArray(o) || !o.w || typeof o.w !== 'object' || Array.isArray(o.w)) return layoutDefaults();
  if (o.v === 1) return layoutFromV1(o);
  const def = layoutDefaults();
  if (o.v !== 2) return def;
  for (const id of LAYOUT_IDS) {
    if (!Object.prototype.hasOwnProperty.call(o.w, id)) continue;
    const s = o.w[id];
    if (!s || typeof s !== 'object' || Array.isArray(s)) continue;
    if (typeof s.open !== 'boolean' || (s.side !== 'L' && s.side !== 'R') || !layoutAllowed(id).includes(s.size)) continue;
    if (!Number.isInteger(s.col) || !Number.isInteger(s.row) || s.col < 0 || s.col > 1 || s.row < 0 || s.row > 99) continue;
    def.w[id] = { open: s.open, side: s.side, col: s.col, row: s.row, size: s.size };
    if (s.fold === true) def.w[id].fold = true; // 제목을 눌러 접은 위젯(머리줄 한 줄, 격자 1행). size 는 그대로 둔다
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
  LAYOUT_KEY, LAYOUT_KEY_V1, LAYOUT_PAD, LAYOUT_GAP, LAYOUT_ROW_H, LAYOUT_COL2_MIN, LAYOUT_COL1_MIN, LAYOUT_COL_MAX, LAYOUT_COL_MIN, LAYOUT_IDS, LAYOUT_SIZES, LAYOUT_ALLOWED,
  layoutColW, layoutColWUser, layoutColWLoad, LAYOUT_COLW_KEY, LAYOUT_COLW_USER_MAX, layoutGutters, gridOf, sizeDims, layoutAllowed, layoutCellRect, layoutCellAt, layoutSizeNear, layoutCompact, layoutResolve, layoutDropAt, layoutPlaceNew,
  layoutNudge, cnoteTop, layoutDefaults, layoutLoad,
};
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
