'use strict';
// @MX:NOTE 화면 배치(작업 공간 띠 옆의 위젯 놓기)의 칸 격자 계산. 순수 함수. Part of the lib module: Node loads it through app/lib.js.
// @MX:SPEC docs/specs/app-shell.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
const { hierarchyOrder } = isNode ? require('./base') : globalThis.MaruLibParts;

const LAYOUT_KEY = 'maru.layout.v4';
const LAYOUT_KEY_V3 = 'maru.layout.v3'; // 옛 저장(읽기만 한다. 지우지 않는다)
const LAYOUT_KEY_V2 = 'maru.layout.v2'; // 옛 저장(읽기만 한다. 지우지 않는다)
const LAYOUT_KEY_V1 = 'maru.layout.v1'; // 더 옛 저장(읽기만 한다. 지우지 않는다)
const LAYOUT_PAD = 16; // 무대 가장자리·대화 칼럼과 위젯 사이
const LAYOUT_GAP = 12; // 위젯 사이
const LAYOUT_ROW_H = 64; // 행 높이(행 사이는 LAYOUT_GAP)
const LAYOUT_COL_W1 = 176; // 위젯 한 열의 폭(고정). 영역 안쪽 폭이 이보다 좁으면 그 영역의 위젯은 모두 칩
const LAYOUT_COLS_MAX = 4; // 위젯 영역의 최대 열 수(1×2 두 개 옆에 2열 위젯 하나가 한 줄에 들어간다)
const LAYOUT_ROWS_MAX = 120; // 한 영역에서 흐를 수 있는 행 수(위젯 10개가 모두 가장 커도 남는다)
const LAYOUT_COLS_DEF = 2; // 자동일 때 위젯 영역의 최대 열 수(칼럼이 가운데라 영역이 둘일 때)
const LAYOUT_COLS_DEF_ONE = 4; // 자동일 때 영역이 하나(칼럼이 왼쪽·오른쪽)면 최대 4열. 어느 쪽이든 위젯 열은 모두 4열까지
const LAYOUT_COL_MAX = 910; // 무대 크기를 모를 때의 칼럼 폭. 대화 칼럼 최대 폭: .read-col 860 + .read-body 안쪽 여백 24×2 + 테두리 2
const LAYOUT_COL_MIN = 560;
const LAYOUT_PREV_COL_MIN = 280; // 미리보기 칸과 나눠 쓸 때 대화 칼럼의 최소 폭(이보다 좁으면 칸이 덮는다)
const LAYOUT_CAL_MIN_W = 224; // 달력이 1열 폭으로 그려질 때 필요한 최소 폭(px)
const LAYOUT_POS = ['L', 'C', 'R']; // 대화 칼럼 위치: 왼쪽·가운데·오른쪽
const LAYOUT_IDS = ['status', 'inbox', 'todo', 'files', 'proj', 'sched', 'cal', 'squad', 'skills', 'usage'];
// 사용자 위젯(widgets.md): id 는 u- 로 시작한다. 배치에는 설치된 것만 앱이 더하고(layoutAddUser), 빠진 것은 뺀다(layoutKeepUser)
const LAYOUT_USER_RE = /^u-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const isUserId = (id) => typeof id === 'string' && id.length <= 40 && LAYOUT_USER_RE.test(id);
const LAYOUT_USER_SIZES = ['s', 'm', 'l'];
const LAYOUT_SIZES = ['s', 'm', 'l', 't']; // 작게 1×2, 보통 2×2, 크게 2×4, 길게 2×6 (열×행)
const SIZE_CELLS = { s: [1, 2], m: [2, 2], l: [2, 4], t: [2, 6] };
const LAYOUT_ALLOWED = {
  status: ['s', 'm'], inbox: ['m', 'l', 't'], todo: ['m', 'l', 't'], files: ['m', 'l', 't'], proj: ['m', 'l', 't'],
  sched: ['s', 'm'], cal: ['l'], squad: ['s', 'm'], skills: ['m', 'l'], usage: ['s', 'm'],
};
// 옛 v2 형식(칸 좌표)의 기본값. v3 기본값은 이것을 (side 별 row·col 순서) 순서로 바꾼 것이다
const LAYOUT_DEFAULT_W = {
  status: { open: true, side: 'R', col: 0, row: 0, size: 'm' },
  inbox: { open: true, side: 'R', col: 0, row: 2, size: 'l' },
  todo: { open: true, side: 'L', col: 0, row: 0, size: 'l' },
  files: { open: false, side: 'R', col: 0, row: 6, size: 'm' },
  proj: { open: false, side: 'L', col: 0, row: 4, size: 'm' },
  sched: { open: false, side: 'L', col: 0, row: 6, size: 's' }, // 예약(scheduled-actions): 예약이 있을 때만 칩이 보인다
  cal: { open: false, side: 'L', col: 0, row: 8, size: 'l' },
  squad: { open: false, side: 'R', col: 0, row: 8, size: 's' },
  skills: { open: false, side: 'R', col: 1, row: 8, size: 'm' },
  usage: { open: false, side: 'L', col: 1, row: 6, size: 's' },
};

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const toInt = (v) => (isNum(v) ? Math.round(v) : 0);
const posOf = (p) => (LAYOUT_POS.includes(p) ? p : 'C');

// 위젯 한 열은 176 으로 고정이고, 위젯 영역은 n열의 폭만 가진다. 대화 칼럼은 남는 폭을 모두 가진다(상한 없음).
// n: 사용자가 고른 1~4, 없으면 자동(대화가 910 이상 남는 가장 많은 열, 가운데면 2→1, 왼쪽·오른쪽이면 4→1).
// 칼럼이 560 보다 좁아지면 n 을 하나씩 줄이고, 1열도 안 되면 0열(위젯은 칩)로 칼럼이 무대를 거의 다 쓴다. 무대가 560 보다 좁으면 무대 폭.
const layoutAreaW = (n) => (n > 0 ? n * LAYOUT_COL_W1 + (n - 1) * LAYOUT_GAP : 0);
const layoutColNOk = (n) => Number.isInteger(n) && n >= 1 && n <= LAYOUT_COLS_MAX;
const colFor = (sw, pos, n) => (posOf(pos) === 'C' ? sw - 2 * (layoutAreaW(n) + 2 * LAYOUT_PAD) : sw - (layoutAreaW(n) + 2 * LAYOUT_PAD) - LAYOUT_PAD);
function layoutColW(stageW, pos, n) {
  if (!isNum(stageW) || stageW <= 0) return LAYOUT_COL_MAX;
  const sw = Math.floor(stageW);
  if (!layoutColNOk(n)) for (let m = posOf(pos) === 'C' ? LAYOUT_COLS_DEF : LAYOUT_COLS_DEF_ONE; m >= 1; m--) { const cw = colFor(sw, pos, m); if (cw >= LAYOUT_COL_MAX) return cw; } // 자동: 대화가 910 이상 남는 가장 많은 열(가운데 2→1, 왼쪽·오른쪽 4→1)
  for (let m = layoutColNOk(n) ? n : 1; m >= 1; m--) { const cw = colFor(sw, pos, m); if (cw >= LAYOUT_COL_MIN) return cw; }
  return Math.min(sw, Math.max(LAYOUT_COL_MIN, colFor(sw, pos, 0)));
}
const layoutColAuto = (stageW, pos) => layoutColW(stageW, pos, null);
// 원하는 칼럼 폭 w 에 가장 가까운 열 수(1~4). 끌기·키보드가 쓴다. 같으면 열이 많은 쪽(칼럼이 좁은 쪽)
function layoutColNFor(stageW, pos, w) {
  const sw = isNum(stageW) ? Math.floor(stageW) : 0; let best = LAYOUT_COLS_DEF; let bd = Infinity;
  for (let m = LAYOUT_COLS_MAX; m >= 1; m--) { const cw = colFor(sw, pos, m); if (m > 1 && cw < LAYOUT_COL_MIN) continue; const d = Math.abs(cw - w); if (d < bd) { bd = d; best = m; } } // 들어가지 않는 열 수는 고르지 않는다
  return best;
}

// 칼럼 위치·위젯 열 수 저장(maru.colw.v3). 글 {"v":3,"pos":"L","n":2} → { pos, n }(n 은 1~4 또는 null=자동).
// v3 이 없으면 옛 v2({"v":2,"pos","r"})에서 pos 만 가져온다(비율 r 은 새 규칙에서 뜻이 없다). 읽기 실패면 { pos:'C', n:null }
const LAYOUT_COLW_KEY = 'maru.colw.v3';
const LAYOUT_COLW_KEY_V2 = 'maru.colw.v2';
function layoutColLoad(raw, rawV2) {
  const def = { pos: 'C', n: null };
  if (raw != null && raw !== '') { try { const o = JSON.parse(raw); if (o && o.v === 3) return { pos: posOf(o.pos), n: layoutColNOk(o.n) ? o.n : null }; } catch (x) { /* 기본 */ } return def; } // v3 이 있으면 깨져도 v2 로 가지 않는다
  try { const o = JSON.parse(rawV2); if (o && o.v === 2) return { pos: posOf(o.pos), n: null }; } catch (x) { /* 기본 */ }
  return def;
}
const layoutColSerialize = (pos, n) => JSON.stringify({ v: 3, pos: posOf(pos), n: layoutColNOk(n) ? n : null });

// @MX:ANCHOR [layout-gutters] 대화 칼럼과 위젯 영역 사각형(위젯은 여기에만 놓인다)
// @MX:SPEC docs/specs/app-shell.md
// pos 'C': 칼럼이 가운데, 양옆에 같은 폭의 영역 둘. 'L': 칼럼이 무대 왼쪽 16px 에 붙고 오른쪽 영역 하나(R). 'R': 대칭(왼쪽 영역 L). 없는 영역은 w 가 0 이고 merged 가 남은 영역의 이름이다. 영역 가장자리는 모두 16px.
function layoutGutters(stageW, stageH, colW, pos) {
  const sw = isNum(stageW) && stageW > 0 ? Math.floor(stageW) : 0;
  const sh = isNum(stageH) && stageH > 0 ? Math.floor(stageH) : 0;
  const p = posOf(pos);
  const cw = isNum(colW) && colW > 0 ? Math.min(Math.floor(colW), sw) : layoutColAuto(sw, p);
  const h = Math.max(0, sh - 2 * LAYOUT_PAD);
  const colX = p === 'L' ? Math.min(LAYOUT_PAD, sw - cw) : p === 'R' ? Math.max(0, sw - cw - LAYOUT_PAD) : Math.floor((sw - cw) / 2);
  const rightX = colX + cw + LAYOUT_PAD;
  const w2 = Math.max(0, colX - 2 * LAYOUT_PAD);
  const L = { x: LAYOUT_PAD, y: LAYOUT_PAD, w: p === 'L' ? 0 : w2, h };
  const R = { x: rightX, y: LAYOUT_PAD, w: p === 'R' ? 0 : p === 'L' ? Math.max(0, sw - rightX - LAYOUT_PAD) : w2, h };
  return { stageW: sw, stageH: sh, colW: cw, colX, pos: p, merged: p === 'L' ? 'R' : p === 'R' ? 'L' : null, L, R };
}

// 미리보기 칸(폭 prevW)이 열려 있을 때 대화 칼럼의 자리(app-shell R18 (7)). 칸은 무대 끝 16px 에 붙고 칼럼과 12px 을 띄운다(pos R 이면 왼쪽, 아니면 오른쪽).
// 칸이 닿지 않으면 칼럼은 그대로다. 닿으면 칸 쪽 가장자리만 줄인다. pos C 에서 왼쪽 영역이 비었거나(leftUsed=false) 그대로 두면 560px 보다 좁아질 때는 왼쪽 여백까지 쓴다(cover: 왼쪽 위젯을 숨긴다).
// 줄인 폭이 280px 도 안 되면 나누지 않는다(칸이 칼럼을 덮는다). 돌려주는 값: { x, w, cut, cover }
function layoutPrevCol(gut, prevW, leftUsed) {
  const x0 = gut.colX; const w0 = gut.colW; const same = { x: x0, w: w0, cut: false, cover: false };
  if (!isNum(prevW) || prevW <= 0) return same;
  const edge = LAYOUT_PAD + Math.ceil(prevW) + LAYOUT_GAP; const r0 = x0 + w0;
  if (gut.pos === 'R') { const x = Math.max(x0, edge); return x === x0 || r0 - x < LAYOUT_PREV_COL_MIN ? same : { x, w: r0 - x, cut: true, cover: false }; }
  const right = Math.min(r0, gut.stageW - edge); if (right === r0) return same;
  let x = x0; let cover = false;
  if (gut.pos === 'C' && (!leftUsed || right - x0 < LAYOUT_COL_MIN)) { x = Math.min(x0, Math.max(LAYOUT_PAD, right - w0)); cover = leftUsed === true && x < x0; }
  return right - x < LAYOUT_PREV_COL_MIN ? same : { x, w: right - x, cut: true, cover };
}

// @MX:ANCHOR [layout-grid] 영역의 열 수·열 폭·행 수
// @MX:SPEC docs/specs/app-shell.md
// 행은 높이와 관계없이 LAYOUT_ROWS_MAX 까지 흐른다(영역이 스크롤된다). 영역 안쪽 폭 w 에서 n열 = w ≥ n×176 + (n-1)×12 인 최대 n(1~4). 176 미만이면 0열(그 영역의 위젯은 모두 칩). 열 폭 = (w - 12(n-1))/n. 행은 64px + 사이 12px.
function gridOf(rect) {
  const w = rect && isNum(rect.w) ? rect.w : 0; const h = rect && isNum(rect.h) ? rect.h : 0;
  let cols = 0;
  for (let n = 1; n <= LAYOUT_COLS_MAX; n++) if (w >= n * LAYOUT_COL_W1 + (n - 1) * LAYOUT_GAP) cols = n;
  const colW = cols ? (w - LAYOUT_GAP * (cols - 1)) / cols : 0;
  const viewRows = cols ? Math.max(0, Math.floor((h + LAYOUT_GAP) / (LAYOUT_ROW_H + LAYOUT_GAP))) : 0; // 영역 높이에 보이는 행 수
  const maxRows = cols ? LAYOUT_ROWS_MAX : 0; // 흐름은 아래로 계속 이어진다(넘치면 영역이 세로로 스크롤된다)
  return { cols, colW, maxRows, viewRows };
}

// 크기 단계의 칸 수. cols 가 1 이하이면 폭은 1열로 줄인다. 모르는 단계는 null
function sizeDims(size, cols) {
  const d = SIZE_CELLS[size]; if (!d) return null;
  return { c: cols >= 2 ? d[0] : 1, r: d[1] };
}

const layoutAllowed = (id) => (LAYOUT_ALLOWED[id] || (isUserId(id) ? LAYOUT_USER_SIZES : LAYOUT_SIZES)).slice();

// 저장된 단계가 허용 밖이면 행 수가 가장 가까운 허용 단계로(같으면 큰 쪽). 모르는 단계는 null
function layoutSizeFix(id, size) {
  const d = SIZE_CELLS[size]; if (!d) return null;
  const al = layoutAllowed(id); if (al.includes(size)) return size;
  let best = null;
  for (const s of al) {
    const dist = Math.abs(SIZE_CELLS[s][1] - d[1]);
    if (best === null || dist < best.dist || (dist === best.dist && SIZE_CELLS[s][0] * SIZE_CELLS[s][1] > SIZE_CELLS[best.s][0] * SIZE_CELLS[best.s][1])) best = { s, dist };
  }
  return best ? best.s : null;
}

// 열 수 cols 에서 모양(칸 수)이 같은 단계를 하나로 합친 목록(앞 단계가 대표). 1열이면 s(1×2)와 m(1×2)이 합쳐진다
function layoutSizeSteps(id, cols) {
  const seen = new Set(); const out = [];
  for (const s of layoutAllowed(id)) {
    const d = sizeDims(s, cols); const key = d.c + 'x' + d.r;
    if (!seen.has(key)) { seen.add(key); out.push(s); }
  }
  return out;
}
// size 와 모양이 같은 합친 목록의 대표 단계
function layoutSizeRep(id, size, cols) {
  const d = sizeDims(size, cols); if (!d) return size;
  return layoutSizeSteps(id, cols).find((s) => { const q = sizeDims(s, cols); return q.c === d.c && q.r === d.r; }) || size;
}

// 칸 좌표의 사각형(무대 좌표). p = { col, row, c, r }, g = 영역 사각형
function layoutCellRect(g, p) {
  const gr = gridOf(g);
  return { x: g.x + p.col * (gr.colW + LAYOUT_GAP), y: g.y + p.row * (LAYOUT_ROW_H + LAYOUT_GAP), w: p.c * gr.colW + (p.c - 1) * LAYOUT_GAP, h: p.r * LAYOUT_ROW_H + (p.r - 1) * LAYOUT_GAP };
}

// 무대 좌표 (px, py) 가 있는 영역과 칸. 칼럼 위이거나 칸이 없는 영역이면 null. row 는 0 이상(아래로 넘어도 마지막 행)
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
  for (const s of layoutSizeSteps(id, cols)) {
    const d = sizeDims(s, cols); const dist = (d.c - wCells) * (d.c - wCells) + (d.r - hRows) * (d.r - hRows);
    if (dist < bd - 1e-9) { bd = dist; best = s; }
  }
  return best;
}

// @MX:ANCHOR [layout-flow] 순서를 지켜 흘려 놓는다(iOS 홈 화면식): 기준점은 앞 위젯의 왼쪽 위 칸, 그 칸이나 읽기 순서로 뒤인 칸 중 처음 맞는 칸
// @MX:SPEC docs/specs/app-shell.md
// items: [{ id, size, fold? }](한 영역 것, 흐름 순서. fold 가 true 이면 높이 1행). cols·maxRows 는 gridOf 결과.
// 기준점보다 앞의 빈칸은 비워 두고 뒤의 빈칸은 쓴다. 넘친(over) 위젯은 기준점을 옮기지 않는다.
// 반환: { placed: [{ id, size, col, row, c, r }], over: [넘친 id] }. 높이가 넘치는 위젯은 over(자리를 차지하지 않는다).
function layoutFlow(items, cols, maxRows, colW) {
  const occ = []; const placed = []; const over = []; let anchor = { row: 0, col: 0 };
  const free = (row, col, c, r) => { for (let y = row; y < row + r; y++) for (let x = col; x < col + c; x++) if (occ[y] && occ[y][x]) return false; return true; };
  for (const it of items || []) {
    const d = sizeDims(it.size, cols) || { c: 1, r: 2 };
    const c = Math.min(d.c, Math.max(1, cols)); const r = it.fold === true ? 1 : d.r; let at = null;
    for (let row = anchor.row; cols > 0 && !at && row + r <= maxRows; row++) for (let col = row === anchor.row ? anchor.col : 0; !at && col + c <= cols; col++) if (free(row, col, c, r)) at = { row, col };
    if (!at || (it.id === 'cal' && c === 1 && isNum(colW) && colW < LAYOUT_CAL_MIN_W)) { over.push(it.id); continue; } // 달력은 1열 폭이 224 보다 좁으면 칩으로 접는다
    for (let y = at.row; y < at.row + r; y++) { occ[y] = occ[y] || []; for (let x = at.col; x < at.col + c; x++) occ[y][x] = true; }
    placed.push({ id: it.id, size: it.size, col: at.col, row: at.row, c, r }); anchor = at;
  }
  return { placed, over };
}

// 배치에 든 위젯 id: 기본 열 개 다음에 사용자 위젯(이름 순)
const idsOf = (layout) => { const w = (layout && layout.w) || {}; return [...LAYOUT_IDS, ...Object.keys(w).filter(isUserId).sort()]; };
// 모든 위젯 id(닫힌 것 포함)를 공통 order 순으로(같으면 idsOf 순). skipId 는 뺀다
function orderedIds(layout, skipId) {
  const w = (layout && layout.w) || {}; const ids = idsOf(layout);
  return ids.filter((id) => id !== skipId && w[id]).sort((a, b) => w[a].order - w[b].order || ids.indexOf(a) - ids.indexOf(b));
}
// 영역마다 열린 위젯 id 를 공통 order 순으로. 영역이 하나로 합쳐졌으면(gutters.merged) side 와 무관하게 공통 순서로 그 영역에 흐른다. skipId 는 뺀다
function areaIds(layout, gutters, skipId) {
  const w = (layout && layout.w) || {}; const open = orderedIds(layout, skipId).filter((id) => w[id].open === true);
  if (!gutters || !gutters.merged) return { L: open.filter((id) => w[id].side === 'L'), R: open.filter((id) => w[id].side === 'R') };
  return { L: [], R: [], [gutters.merged]: open };
}
const flowItems = (layout, ids) => ids.map((id) => ({ id, size: layout.w[id].size, fold: layout.w[id].fold === true }));

// 저장된 배치 전체를 지금 영역에 푼다. 영역에 안 들어가면 자동 접힘(auto)이다.
// 돌려주는 값: { <id>: { open: 펼쳐 보이는가, auto: 자리 없어 접혔는가, side: 그려지는 영역, index: 영역 안 순번(0부터), col, row, c, r, size, fold, rect } }(접힌 것은 rect 가 null)
function layoutResolve(layout, gutters) {
  const out = {}; const ar = areaIds(layout, gutters);
  for (const id of idsOf(layout)) {
    const s = layout && layout.w && layout.w[id];
    if (s && !s.open) out[id] = { open: false, auto: false, side: s.side, rect: null };
  }
  for (const side of ['L', 'R']) {
    const g = gridOf(gutters[side]); const res = layoutFlow(flowItems(layout, ar[side]), g.cols, g.maxRows, g.colW);
    res.placed.forEach((p, index) => { out[p.id] = { open: true, auto: false, side, index, col: p.col, row: p.row, c: p.c, r: p.r, size: p.size, fold: layout.w[p.id].fold === true, rect: layoutCellRect(gutters[side], p) }; });
    for (const id of res.over) out[id] = { open: false, auto: true, side, rect: null };
  }
  return out;
}

// 끌 때 놓을 순번: 영역 side 에서 id 를 뺀 흐름 위의 포인터 (px, py)(무대 좌표) 아래 위젯 앞이나 뒤, 빈 칸이면 그 칸보다 앞에 놓인 위젯 수. 0 이상 placed 수(id 제외) 이하
function layoutInsertAt(layout, id, gutters, side, px, py) {
  const g = gutters[side]; const gr = gridOf(g); if (!gr.cols) return 0;
  const ids = areaIds(layout, gutters, id)[side]; const f = layoutFlow(flowItems(layout, ids), gr.cols, gr.maxRows, gr.colW);
  const col = clamp(Math.floor((px - g.x) / (gr.colW + LAYOUT_GAP)), 0, gr.cols - 1); const row = Math.max(0, Math.floor((py - g.y) / (LAYOUT_ROW_H + LAYOUT_GAP)));
  for (let i = 0; i < f.placed.length; i++) {
    const q = layoutCellRect(g, f.placed[i]);
    if (px >= q.x && px <= q.x + q.w && py >= q.y && py <= q.y + q.h) return (f.placed[i].c < gr.cols ? px < q.x + q.w / 2 : py < q.y + q.h / 2) ? i : i + 1;
  }
  let n = 0; f.placed.forEach((p, i) => { if (p.row < row || (p.row === row && p.col < col)) n = i + 1; }); // 흐름이 실제로 놓은 자리 기준: 읽기 순서로 앞선 위젯 중 가장 뒤 순번의 다음
  return n;
}

// 영역 side 의 흐름에 id 를 index 번째(id 를 뺀 위젯들 사이)로 끼운 새 배치. 공통 순서에서 놓은 자리 바로 앞 위젯 뒤(앞 위젯이 없으면 영역의 첫 위젯 앞, 영역이 비면 맨 끝)에 넣고 모든 위젯 order 를 다시 매긴다.
// 영역이 합쳐졌으면 side 는 그대로, 아니면 side 를 그 영역으로 바꾼다.
function layoutInsert(layout, id, gutters, side, index, size, extra) {
  const cur = layout.w[id]; const area = gutters.merged || side; const before = areaIds(layout, gutters, id)[area]; const gr = gridOf(gutters[area]);
  const f = layoutFlow(flowItems(layout, before), gr.cols, gr.maxRows, gr.colW);
  const at = clamp(toInt(index), 0, f.placed.length); const all = orderedIds(layout, id);
  let pos = all.length;
  if (before.length) {
    if (at >= f.placed.length) pos = all.indexOf(before[before.length - 1]) + 1; // 넘친 위젯은 원래 자리에 둔다
    else if (at === 0) pos = all.indexOf(before[0]);
    else pos = all.indexOf(f.placed[at - 1].id) + 1;
  }
  const list = [...all.slice(0, pos), id, ...all.slice(pos)];
  const next = { ...layout, w: { ...layout.w } };
  next.w[id] = { ...cur, ...(extra || {}), open: true, side: gutters.merged ? cur.side : side, size: size && SIZE_CELLS[size] ? size : cur.size };
  list.forEach((k, i) => { next.w[k] = { ...next.w[k], order: i }; });
  return next;
}

// 새로 넘치는 위젯이 없고 id 가 놓였는가
const fitsAfter = (layout, next, id, gutters) => {
  const before = layoutResolve(layout, gutters); const fin = layoutResolve(next, gutters); const me = fin[id];
  return !!me && me.open && !Object.keys(fin).some((k) => fin[k].auto && !(before[k] && before[k].auto));
};

// @MX:ANCHOR [layout-drop-at] 놓을 자리 계산: 위젯을 영역의 index 번째에 끼워 넣고 나머지는 순서대로 다시 흐른다
// @MX:SPEC docs/specs/app-shell.md
// 위젯 id 를 영역 side 의 index 번째에 둔다(size 가 있으면 그 단계로, extra 는 함께 바꿀 값 예: { fold }). 넘침 비교는 바꾸기 전 배치와 한다.
// 반환: { layout: 새 배치(원본은 그대로), ok: 끌던 위젯이 놓이고 새로 넘치는 위젯이 없는가, side, index, size }. ok 가 거짓이면 layout 은 원본이다.
function layoutDropAt(layout, id, side, index, gutters, size, extra) {
  const cur = layout && layout.w && layout.w[id];
  if (!cur || (side !== 'L' && side !== 'R')) return { layout, ok: false, side, index, size };
  const next = layoutInsert(layout, id, gutters, side, index, size, extra);
  if (!fitsAfter(layout, next, id, gutters)) return { layout, ok: false, side, index, size: next.w[id].size };
  const me = layoutResolve(next, gutters)[id];
  return { layout: next, ok: true, side: me.side, index: me.index, size: me.size };
}

// 접힌 위젯을 펼 때: 저장된 크기로 먼저, 넘치면 더 작은 허용 단계로 차례로 줄여 본다. 모두 넘치면 ok:false.
function layoutUnfold(layout, id, side, index, gutters) {
  const cur = layout && layout.w && layout.w[id]; if (!cur) return { layout, ok: false };
  const all = layoutAllowed(id); const at = all.indexOf(cur.size);
  const sizes = [undefined, ...all.slice(0, at < 0 ? all.length : at).reverse()];
  let last = null;
  for (const size of sizes) { last = layoutDropAt(layout, id, side, index, gutters, size, { fold: false }); if (last.ok) return last; }
  return last;
}

// 칩을 눌러 펼칠 때: 저장된 자리·크기로 먼저, 안 되면 저장된 영역의 맨 끝에 첫 허용 단계로, 넘치면 다른 영역. 없으면 null.
// 반환: { layout: 펼친 새 배치, side, size }. 원본은 바꾸지 않는다.
function layoutPlaceNew(layout, id, gutters) {
  const cur = layout && layout.w && layout.w[id]; if (!cur) return null;
  const tries = [{ ...cur, open: true }];
  const regions = gutters.merged ? [gutters.merged] : cur.side === 'L' ? ['L', 'R'] : ['R', 'L'];
  for (const reg of regions) {
    const side = gutters.merged ? cur.side : reg; // 합쳐진 영역은 저장된 side 를 유지한다(공통 순서로 흐른다)
    const top = idsOf(layout).filter((k) => k !== id && layout.w[k]).reduce((m, k) => Math.max(m, layout.w[k].order), -1);
    tries.push({ open: true, side, order: top + 1, size: layoutAllowed(id)[0] });
  }
  for (const w of tries) {
    const next = { ...layout, w: { ...layout.w, [id]: w } };
    if (fitsAfter(layout, next, id, gutters)) return { layout: next, side: layoutResolve(next, gutters)[id].side, size: w.size };
  }
  return null;
}

// 키보드(R19 (4)): ↑/↓ 영역 안 순서 앞뒤, ←/→ 반대 영역으로(영역이 합쳐졌으면 무시), Alt+↑/↓ 크기 한 단계(↑ 작게, ↓ 크게).
// 반환: 방향키가 아니면 null. 아니면 { layout, moved, side, index(그 영역 안 순서, 1부터), size }. 못 옮기면 moved 거짓이고 layout 은 원본.
function layoutNudge(layout, id, key, mods, gutters) {
  const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key];
  const s = layout && layout.w && layout.w[id];
  if (!dir || !s) return null;
  const res = layoutResolve(layout, gutters); const me = res[id];
  const stay = { layout, moved: false, side: s.side, index: 0, size: s.size };
  if (!me || !me.open) return stay;
  const count = (sd) => Object.keys(res).filter((k) => res[k].open && res[k].side === sd).length;
  stay.index = me.index + 1; stay.size = me.size;
  let to;
  if (mods && mods.alt) {
    if (!dir[1]) return stay;
    const cols = gridOf(gutters[me.side]).cols; const al = layoutSizeSteps(id, cols); const k = al.indexOf(layoutSizeRep(id, me.size, cols)) + dir[1];
    if (k < 0 || k >= al.length) return stay;
    to = { side: me.side, index: me.index, size: al[k] };
  } else if (dir[1]) {
    const i = me.index + dir[1]; if (i < 0 || i > count(me.side) - 1) return stay;
    to = { side: me.side, index: i };
  } else {
    if (gutters.merged || !((me.side === 'L' && dir[0] > 0) || (me.side === 'R' && dir[0] < 0))) return stay;
    const o = me.side === 'L' ? 'R' : 'L';
    to = { side: o, index: Math.min(me.index, count(o)) };
  }
  const r = layoutDropAt(layout, id, to.side, to.index, gutters, to.size);
  if (!r.ok) return stay;
  return { layout: r.layout, moved: true, side: r.side, index: r.index + 1, size: r.size };
}

// 하위 세션 알림(cnote)의 위 자리: 첫 만남 띠가 보이면 그 아래로 내린다. bannerRect 는 보이는 띠의 사각형 또는 null
function cnoteTop(top, bannerRect, gap) {
  if (!bannerRect || !isNum(bannerRect.bottom) || bannerRect.bottom <= 0) return top;
  return Math.max(top, bannerRect.bottom + (isNum(gap) ? gap : 8));
}

// v2(칸 좌표)를 v3(순서)로: side 별로 (row, col) 순서를 order 로 매긴다. 위젯 모양은 이미 검증된 것이어야 한다
function layoutV2ToV3(o) {
  const w = {};
  for (const side of ['L', 'R']) {
    LAYOUT_IDS.filter((id) => o.w[id].side === side).sort((a, b) => o.w[a].row - o.w[b].row || o.w[a].col - o.w[b].col || LAYOUT_IDS.indexOf(a) - LAYOUT_IDS.indexOf(b))
      .forEach((id, order) => { const s = o.w[id]; w[id] = { open: s.open, side, order, size: s.size, ...(s.fold === true ? { fold: true } : {}) }; });
  }
  return { v: 3, w };
}
const layoutDefaultsV2 = () => { const w = {}; for (const id of LAYOUT_IDS) w[id] = Object.assign({}, LAYOUT_DEFAULT_W[id]); return { v: 2, w }; };
// v3(side 별 order)를 v4(공통 order)로: L 영역 위젯들(order 순) 다음에 R 영역 위젯들. 옛 합친 영역의 이음 순서와 같아 첫 화면이 그대로다. 닫힌 위젯도 같이 센다
function layoutV3ToV4(o) {
  const w = {}; const rank = (s) => (s === 'L' ? 0 : 1);
  LAYOUT_IDS.slice().sort((a, b) => rank(o.w[a].side) - rank(o.w[b].side) || o.w[a].order - o.w[b].order || LAYOUT_IDS.indexOf(a) - LAYOUT_IDS.indexOf(b))
    .forEach((id, order) => { w[id] = { ...o.w[id], order }; });
  return { v: 4, w };
}
const layoutDefaultsV3 = () => layoutV2ToV3(layoutDefaultsV2());
const layoutDefaults = () => layoutV3ToV4(layoutDefaultsV3());

// 옛 v1 높이(px)에서 가장 가까운 허용 단계. 높이가 같으면 칸이 더 큰 쪽
function sizeFromH(id, h) {
  const rows = (h + LAYOUT_GAP) / (LAYOUT_ROW_H + LAYOUT_GAP); let best = null; let bd = Infinity;
  for (const s of layoutAllowed(id)) {
    const [c, r] = SIZE_CELLS[s]; const dist = Math.abs(r - rows);
    if (dist < bd - 1e-9 || (Math.abs(dist - bd) <= 1e-9 && best && c * r > SIZE_CELLS[best][0] * SIZE_CELLS[best][1])) { bd = dist; best = s; }
  }
  return best;
}

// v1(maru.layout.v1: x·y·w·h 픽셀)을 v2 로 옮긴다: side 그대로, y 순서로 row, h 에서 가장 가까운 허용 단계, x·w 는 버린다. 틀린 줄은 그 위젯만 기본값.
function layoutFromV1(o) {
  const def = layoutDefaultsV2(); const ok = [];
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

// v2 를 검증해 틀린 줄은 그 위젯만 기본값으로 둔 v2 를 돌려준다
function layoutCheckV2(o) {
  const def = layoutDefaultsV2();
  for (const id of LAYOUT_IDS) {
    if (!Object.prototype.hasOwnProperty.call(o.w, id)) continue;
    const s = o.w[id];
    if (!s || typeof s !== 'object' || Array.isArray(s)) continue;
    const fixed = layoutSizeFix(id, s.size);
    if (typeof s.open !== 'boolean' || (s.side !== 'L' && s.side !== 'R') || !fixed) continue;
    if (!Number.isInteger(s.col) || !Number.isInteger(s.row) || s.col < 0 || s.col > 1 || s.row < 0 || s.row > 99) continue;
    def.w[id] = { open: s.open, side: s.side, col: s.col, row: s.row, size: fixed };
    if (s.fold === true) def.w[id].fold = true; // 제목을 눌러 접은 위젯(머리줄 한 줄, 격자 1행). size 는 그대로 둔다
  }
  return def;
}

// 저장된 글(또는 객체)을 검증한다. v4 가 아니면 v3·v2·v1 을 옮기고, 읽기 실패·판 다름이면 기본값. 모르는 id·모양이 틀린 줄은 버리고 그 위젯만 기본값.
function layoutLoad(raw) {
  let o = raw;
  if (typeof raw === 'string') { try { o = JSON.parse(raw); } catch (x) { return layoutDefaults(); } }
  if (!o || typeof o !== 'object' || Array.isArray(o) || !o.w || typeof o.w !== 'object' || Array.isArray(o.w)) return layoutDefaults();
  if (o.v === 1) return layoutV3ToV4(layoutV2ToV3(layoutFromV1(o)));
  if (o.v === 2) return layoutV3ToV4(layoutV2ToV3(layoutCheckV2(o)));
  if (o.v !== 3 && o.v !== 4) return layoutDefaults();
  const def = o.v === 3 ? layoutDefaultsV3() : layoutDefaults();
  for (const id of o.v === 4 ? [...LAYOUT_IDS, ...Object.keys(o.w).filter(isUserId).sort().slice(0, 24)] : LAYOUT_IDS) {
    if (!Object.prototype.hasOwnProperty.call(o.w, id)) continue;
    const s = o.w[id];
    if (!s || typeof s !== 'object' || Array.isArray(s)) continue;
    const fixed = layoutSizeFix(id, s.size);
    if (typeof s.open !== 'boolean' || (s.side !== 'L' && s.side !== 'R') || !fixed) continue;
    if (!Number.isInteger(s.order) || s.order < 0 || s.order > 999) continue;
    def.w[id] = { open: s.open, side: s.side, order: s.order, size: fixed };
    if (s.fold === true) def.w[id].fold = true;
  }
  if (o.v === 3) return layoutV3ToV4(def);
  const all = idsOf(def); all.sort((a, b) => def.w[a].order - def.w[b].order || idsOf(def).indexOf(a) - idsOf(def).indexOf(b)).forEach((id, i) => { def.w[id] = { ...def.w[id], order: i }; }); // 겹친 order 는 읽을 때 0부터 다시 매긴다
  return def;
}

// 설치된 사용자 위젯을 배치에 더한다(이미 있으면 그대로). 닫힌 채 오른쪽 맨 끝 순서로. 원본은 바꾸지 않는다
function layoutAddUser(layout, id, size) {
  if (!isUserId(id) || (layout.w && layout.w[id])) return layout;
  const top = idsOf(layout).filter((k) => layout.w[k]).reduce((m, k) => Math.max(m, layout.w[k].order), -1);
  return { ...layout, w: { ...layout.w, [id]: { open: false, side: 'R', order: top + 1, size: LAYOUT_USER_SIZES.includes(size) ? size : 'm' } } };
}
// keep 에 없는 사용자 위젯을 배치에서 뺀다(빼낸 위젯·다른 맥에서 옮겨 온 배치)
function layoutKeepUser(layout, keep) {
  const k = new Set(Array.isArray(keep) ? keep : []); const w = {};
  for (const [id, v] of Object.entries(layout.w || {})) if (!isUserId(id) || k.has(id)) w[id] = v;
  return { ...layout, w };
}

const START_KEY = 'maru.start.v1';
// @MX:ANCHOR [start-visible] 새 시작 화면을 보일지 판정한다(대화 0개, 하위 세션·끔·첫 글 보낸 뒤·이전 대화를 다시 여는 중(cleared)은 제외. /clear 뒤는 보인다)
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

// ---- 직군별 예시 문항(reading-view R54). 순수 판정 ----
const ROLE_KEY = 'maru.role.v1';
const ROLE_IDS = ['dev', 'design', 'pm', 'marketing', 'sales', 'data', 'content', 'research', 'other'];
const ROLE_ICONS = ['◉', '✓', '☰'];
// 저장값 {role, seen, closed}. 깨졌거나 낯선 값은 직군 없음·본 적 없음·닫지 않음
function roleLoad(raw) {
  let o = null; try { o = typeof raw === 'string' ? JSON.parse(raw) : null; } catch (e) { o = null; }
  const x = o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  return { role: typeof x.role === 'string' && ROLE_IDS.includes(x.role) ? x.role : null, seen: x.seen === true, closed: x.closed === true };
}
function roleSerialize(s) { const x = roleLoad(JSON.stringify(s)); return JSON.stringify({ role: x.role, seen: x.seen, closed: x.closed }); }
// 직군 → 예시 목록. 모르거나 기타이면 기본 예시(startExamples). 직군 예시는 3개이고 첫 만남이 보일 상황이면 맨 앞에 「나를 소개하기」
function roleExamples(role, meetShow) {
  if (typeof role !== 'string' || role === 'other' || !ROLE_IDS.includes(role)) return startExamples(meetShow);
  const ex = ROLE_ICONS.map((icon, i) => ({ key: 'start.r.' + role + '.' + (i + 1), icon }));
  return meetShow === true ? [{ key: 'start.ex.meet', icon: '🐾', meet: true }, ...ex] : ex;
}
// 시작 화면의 예시 표시 방식. fresh 가 참이 아니면(기억이 있거나 모름) 지금의 기본 격자('default'). 새 사용자: 닫았으면 'none', 처음이면 큰 격자 'grid', 본 뒤는 작은 칩 'mini'
function startMode(o) {
  const x = o && typeof o === 'object' ? o : {};
  if (x.fresh !== true) return 'default';
  const s = roleLoad(JSON.stringify(x.state || {}));
  return s.closed ? 'none' : s.seen ? 'mini' : 'grid';
}
// 예시를 눌렀을 때: 입력창이 비었거나 마지막으로 채운 예시 글 그대로이고 첨부·붙여넣은 글·보내는 중이 없으면 'fill', 아니면 초점만 'focus'
function startFillVerdict(o) {
  const x = o && typeof o === 'object' ? o : {};
  if (x.busy === true) return 'focus';
  const v = typeof x.value === 'string' ? x.value : '';
  return v.trim() === '' || (typeof x.last === 'string' && x.last !== '' && v === x.last) ? 'fill' : 'focus';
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
  START_KEY, startVisible, startOff, startExamples, ROLE_KEY, ROLE_IDS, roleLoad, roleSerialize, roleExamples, startMode, startFillVerdict,
  LAYOUT_KEY, LAYOUT_KEY_V3, LAYOUT_KEY_V2, LAYOUT_KEY_V1, LAYOUT_PAD, LAYOUT_GAP, LAYOUT_ROW_H, LAYOUT_COL_W1, LAYOUT_COLS_MAX, LAYOUT_ROWS_MAX, LAYOUT_COL_MAX, LAYOUT_COL_MIN, LAYOUT_POS, LAYOUT_IDS, LAYOUT_SIZES, LAYOUT_ALLOWED,
  layoutColAuto, layoutColW, layoutColNFor, layoutAreaW, LAYOUT_COLS_DEF, layoutColLoad, layoutColSerialize, LAYOUT_COLW_KEY, LAYOUT_COLW_KEY_V2, layoutGutters, layoutPrevCol, gridOf, sizeDims, layoutAllowed, layoutSizeFix, layoutSizeSteps, layoutSizeRep, layoutCellRect, layoutCellAt, layoutSizeNear, layoutFlow, layoutResolve, layoutInsertAt, layoutDropAt, layoutUnfold, layoutPlaceNew,
  layoutNudge, cnoteTop, layoutDefaults, layoutLoad, layoutAddUser, layoutKeepUser, LAYOUT_USER_SIZES,
};
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
