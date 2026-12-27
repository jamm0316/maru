'use strict';
// lib 순수 함수: 화면 배치(대화 칼럼 폭·위치, 위젯 칸 흐름) — app-shell R19
const { assert, L, t } = require('./helpers');
t('layoutGutters: 무대 1376×844 에서 양 여백은 칼럼 720 양옆, 칼럼과 겹치지 않는다', () => {
  const g = L.layoutGutters(1376, 844, 720);
  assert.deepStrictEqual(g.L, { x: 16, y: 16, w: 296, h: 812 }); assert.deepStrictEqual(g.R, { x: 1064, y: 16, w: 296, h: 812 });
  assert.ok(g.L.x + g.L.w + 16 <= g.colX && g.R.x - 16 >= g.colX + g.colW);
  const n = L.layoutGutters(836, 700, L.layoutColW(836, 'C', null)); assert.ok(n.L.w < L.LAYOUT_COL_W1 && n.R.w < L.LAYOUT_COL_W1); // 좁으면 0열
  const odd = L.layoutGutters(1101, 800, L.layoutColW(1101, 'C', null)); assert.strictEqual(odd.R.x, odd.colX + odd.colW + 16); assert.strictEqual(odd.L.w, odd.R.w); // 오른쪽 시작점을 8 배수로 올리지 않는다
});
t('layoutPrevCol(app-shell R18 (7)): 미리보기 칸이 열리면 대화 칼럼은 칸 옆 12px 까지만 오고, 닿지 않으면 그대로다', () => {
  const at = (sw, pos, n, pw, used) => { const g = L.layoutGutters(sw, 844, L.layoutColW(sw, pos, n), pos); return [g, L.layoutPrevCol(g, pw, used)]; };
  const [g0, c0] = at(1376, 'L', null, 0, false); assert.deepStrictEqual(c0, { x: g0.colX, w: g0.colW, cut: false, cover: false }, '닫혀 있으면 그대로');
  const [g1, c1] = at(3120, 'L', null, 480, false); assert.strictEqual(c1.cut, false, '넓어서 닿지 않는다'); assert.strictEqual(c1.w, g1.colW);
  const [, c2] = at(1105, 'L', null, 480, false); assert.deepStrictEqual(c2, { x: 16, w: 1105 - 16 - 480 - 12 - 16, cut: true, cover: false });
  const [g3, c3] = at(1376, 'R', null, 480, false); assert.strictEqual(c3.x, 508); assert.strictEqual(c3.x + c3.w, g3.colX + g3.colW, '칸이 왼쪽이면 오른쪽 끝은 그대로');
  const [g4, c4] = at(1376, 'C', null, 480, true); assert.deepStrictEqual([c4.x, c4.w, c4.cover], [g4.colX, 1376 - 508 - g4.colX, false], '왼쪽 위젯은 그대로 둔다');
  const [, c5] = at(1100, 'C', null, 480, true); assert.deepStrictEqual([c5.x, c5.w, c5.cover], [16, 576, true], '560 보다 좁아지면 왼쪽 위젯 자리까지 쓴다');
  const [, c6] = at(1376, 'C', null, 480, false); assert.deepStrictEqual([c6.x, c6.w, c6.cover], [16, 852, false], '왼쪽이 비었으면 그 자리를 쓴다');
  for (let sw = 604; sw < 2600; sw += 37) for (const pos of ['L', 'C', 'R']) for (const used of [true, false]) for (const want of [360, 480, 5000]) {
    const pw = L.prevWClamp(want, sw); const [, c] = at(sw, pos, null, pw, used); const k = [sw, pos, used, want].join(' ');
    assert.ok(c.w >= 280 && c.x >= 0 && c.x + c.w <= sw, k); assert.ok(pos === 'R' ? c.x >= 16 + pw + 12 : c.x + c.w <= sw - 16 - pw - 12, '겹치지 않는다 ' + k);
  }
});
t('layoutColW: 위젯 열은 176 고정, 대화 칼럼은 남는 폭 전부(상한 없음). 자동은 대화가 910 이상 남는 가장 많은 열(가운데 2→1, 왼쪽·오른쪽 4→1), 고른 열 수는 560 까지 지키고 모자라면 줄인다', () => {
  assert.strictEqual(L.LAYOUT_COL_W1, 176); assert.deepStrictEqual([L.layoutAreaW(1), L.layoutAreaW(2), L.layoutAreaW(3), L.layoutAreaW(4)], [176, 364, 552, 740]); assert.strictEqual(L.layoutColW(0, 'C', null), 910);
  for (const [sw, pos, n, cw, cols] of [[1376, 'C', null, 960, [1, 1]], [1728, 'C', null, 936, [2, 2]], [2560, 'C', null, 1768, [2, 2]], [3120, 'L', null, 2332, [0, 4]], [1376, 'L', null, 964, [0, 2]], [1728, 'R', null, 940, [4, 0]], [1440, 'L', null, 1028, [0, 2]],
    [1100, 'C', null, 684, [1, 1]], [900, 'C', null, 836, [0, 0]], [400, 'C', null, 400, [0, 0]], [1376, 'C', 2, 584, [2, 2]], [1376, 'C', 3, 584, [2, 2]], [3120, 'L', 3, 2520, [0, 3]], [2560, 'C', 4, 1016, [4, 4]], [1728, 'C', 1, 1312, [1, 1]]]) {
    assert.strictEqual(L.layoutColW(sw, pos, n), cw, sw + pos + n);
    const g = L.layoutGutters(sw, 844, cw, pos); assert.deepStrictEqual([L.gridOf(g.L).cols, L.gridOf(g.R).cols], cols, sw + pos + n);
  }
  assert.strictEqual(L.layoutColW(1376.6, 'C', null), 960); assert.strictEqual(L.layoutColAuto(1728, 'C'), 936); assert.strictEqual(L.layoutColW(1376, 'C', 0.5), 960); // 옛 비율 값은 자동으로
  assert.deepStrictEqual([L.layoutColNFor(1376, 'C', 1000), L.layoutColNFor(1376, 'C', 300), L.layoutColNFor(3120, 'L', 2600)], [1, 2, 3]);
  const a = L.layoutGutters(1376, 844, 910, 'L'); assert.deepStrictEqual([a.colX, a.merged, a.L.w, a.R.x, a.R.w], [16, 'R', 0, 942, 418]);
  const b = L.layoutGutters(1376, 844, 910, 'R'); assert.deepStrictEqual([b.colX, b.merged, b.R.w, b.L.x, b.L.w], [450, 'L', 0, 16, 418]);
  assert.strictEqual(L.layoutGutters(1376, 844, 910).merged, null); assert.strictEqual(L.layoutGutters(1376, 844, 910, 'x').pos, 'C');
});
t('layoutColLoad·layoutColSerialize: maru.colw.v3 = {v:3,pos,n}, 없으면 v2 에서 pos 만, 깨진 값은 가운데·자동', () => {
  assert.strictEqual(L.LAYOUT_COLW_KEY, 'maru.colw.v3'); assert.strictEqual(L.LAYOUT_COLW_KEY_V2, 'maru.colw.v2');
  assert.deepStrictEqual(L.layoutColLoad('{"v":3,"pos":"L","n":3}'), { pos: 'L', n: 3 }); assert.deepStrictEqual(L.layoutColLoad('{"v":3,"pos":"R","n":null}'), { pos: 'R', n: null });
  assert.deepStrictEqual(L.layoutColLoad('{"v":3,"pos":"L","n":5}'), { pos: 'L', n: null }); assert.deepStrictEqual(L.layoutColLoad(null, '{"v":2,"pos":"R","r":0.6}'), { pos: 'R', n: null });
  assert.deepStrictEqual(L.layoutColLoad('{"v":3,"pos":"C","n":1}', '{"v":2,"pos":"R","r":0.6}'), { pos: 'C', n: 1 }); // v3 이 먼저
  for (const bad of ['{"v":1,"w":680}', 'nope', null, undefined, '', '[]', '{"v":2,"pos":"Q","r":5}']) assert.deepStrictEqual(L.layoutColLoad(bad), { pos: 'C', n: null }, String(bad));
  assert.strictEqual(L.layoutColSerialize('C', 2), '{"v":3,"pos":"C","n":2}'); assert.strictEqual(L.layoutColSerialize('x', 0.5), '{"v":3,"pos":"C","n":null}');
});
t('gridOf·sizeDims: n열 = 폭 ≥ n×176+(n-1)×12 인 최대 n(1~4), 열 폭 (폭-12(n-1))/n, 176 미만 0열, 행 64+12, 1열에서는 폭 1열', () => {
  assert.deepStrictEqual(L.gridOf({ w: 364, h: 812 }), { cols: 2, colW: 176, maxRows: 120, viewRows: 10 });
  assert.deepStrictEqual(L.gridOf({ w: 363, h: 140 }), { cols: 1, colW: 363, maxRows: 120, viewRows: 2 });
  assert.deepStrictEqual(L.gridOf({ w: 552, h: 140 }), { cols: 3, colW: 176, maxRows: 120, viewRows: 2 }); assert.strictEqual(L.gridOf({ w: 551, h: 140 }).cols, 2); assert.strictEqual(L.gridOf({ w: 739, h: 140 }).cols, 3); assert.deepStrictEqual(L.gridOf({ w: 740, h: 140 }), { cols: 4, colW: 176, maxRows: 120, viewRows: 2 }); assert.strictEqual(L.gridOf({ w: 2000, h: 140 }).cols, 4);
  assert.strictEqual(L.gridOf({ w: 176, h: 76 }).cols, 1); assert.deepStrictEqual(L.gridOf({ w: 175, h: 800 }), { cols: 0, colW: 0, maxRows: 0, viewRows: 0 });
  assert.deepStrictEqual([L.sizeDims('s', 2), L.sizeDims('m', 2), L.sizeDims('l', 2), L.sizeDims('t', 2)], [{ c: 1, r: 2 }, { c: 2, r: 2 }, { c: 2, r: 4 }, { c: 2, r: 6 }]);
  assert.deepStrictEqual(L.sizeDims('t', 1), { c: 1, r: 6 }); assert.strictEqual(L.sizeDims('x', 2), null);
  assert.deepStrictEqual(L.layoutAllowed('cal'), ['l']); assert.deepStrictEqual(L.layoutAllowed('skills'), ['m', 'l']); assert.deepStrictEqual(L.layoutAllowed('status'), ['s', 'm']); assert.deepStrictEqual(L.layoutAllowed('inbox'), ['m', 'l', 't']);
  // 허용 밖 저장값은 행 수가 가장 가까운 허용 단계로(같으면 큰 쪽)
  assert.strictEqual(L.layoutSizeFix('cal', 't'), 'l'); assert.strictEqual(L.layoutSizeFix('skills', 's'), 'm'); assert.strictEqual(L.layoutSizeFix('inbox', 's'), 'm'); assert.strictEqual(L.layoutSizeFix('status', 'l'), 'm'); assert.strictEqual(L.layoutSizeFix('status', 'm'), 'm'); assert.strictEqual(L.layoutSizeFix('status', 'x'), null);
  const fx = JSON.stringify({ v: 3, w: { cal: { open: true, side: 'L', order: 0, size: 't' }, skills: { open: true, side: 'R', order: 0, size: 's' } } }); const fr = L.layoutLoad(fx);
  assert.strictEqual(fr.w.cal.size, 'l'); assert.strictEqual(fr.w.skills.size, 'm'); assert.strictEqual(L.layoutDefaults().w.skills.size, 'm');
  // 1열에서는 모양이 같은 단계(작게 1×2 와 보통 1×2)를 하나로 합친다
  assert.deepStrictEqual(L.layoutSizeSteps('status', 1), ['s']); assert.deepStrictEqual(L.layoutSizeSteps('status', 2), ['s', 'm']); assert.deepStrictEqual(L.layoutSizeSteps('inbox', 1), ['m', 'l', 't']); assert.deepStrictEqual(L.layoutSizeSteps('skills', 1), ['m', 'l']);
  assert.strictEqual(L.layoutSizeRep('status', 'm', 1), 's'); assert.strictEqual(L.layoutSizeRep('status', 'm', 2), 'm');
  {
    const g1 = L.layoutGutters(808, 400, 560, 'L'); const gr1 = L.gridOf(g1.R);
    const lay1 = L.layoutDefaults(); for (const k of Object.keys(lay1.w)) lay1.w[k].open = false; lay1.w.status = { open: true, side: 'R', order: 0, size: 'm' };
    assert.strictEqual(gr1.cols, 1); assert.strictEqual(L.layoutNudge(lay1, 'status', 'ArrowDown', { alt: true }, g1).moved, false); // 단계가 하나뿐이면 Alt+↓ 는 못 한다
    assert.strictEqual(L.layoutResolve(lay1, g1).status.size, 'm'); // 저장값은 그대로
  }
  // 달력: 1열 폭이 224 보다 좁으면 칩으로 접힌다
  assert.deepStrictEqual(L.layoutFlow([{ id: 'cal', size: 'l' }], 1, 10, 223).over, ['cal']); assert.strictEqual(L.layoutFlow([{ id: 'cal', size: 'l' }], 1, 10, 224).placed.length, 1); assert.strictEqual(L.layoutFlow([{ id: 'cal', size: 'l' }], 2, 10, 142).placed.length, 1);
  const g = L.layoutGutters(1376, 844, 584); // 영역마다 2열(364)
  assert.deepStrictEqual(L.layoutCellRect(g.R, { col: 1, row: 2, c: 1, r: 2 }), { x: 996 + 188, y: 16 + 152, w: 176, h: 140 });
  assert.deepStrictEqual(L.layoutCellRect(g.R, { col: 0, row: 0, c: 2, r: 4 }), { x: 996, y: 16, w: 364, h: 292 });
  assert.deepStrictEqual(L.layoutCellAt(g, 1100, 100), { side: 'R', col: 0, row: 1 }); assert.strictEqual(L.layoutCellAt(g, 600, 100), null);
  assert.strictEqual(L.layoutSizeNear('status', 2, 1.2, 2), 's'); assert.strictEqual(L.layoutSizeNear('status', 2, 1.8, 2), 'm'); assert.strictEqual(L.layoutSizeNear('inbox', 2, 2, 4.9), 'l'); assert.strictEqual(L.layoutSizeNear('inbox', 2, 2, 5.6), 't');
});
t('layoutFlow: 순서대로 첫 맞는 자리(위→아래, 왼→오른), 접힌 것은 1행, 넘치면 over 이며 자리를 차지하지 않는다, 1열은 폭 1열', () => {
  const ids = (r) => r.placed.map((p) => p.id + ':' + p.col + ',' + p.row);
  assert.deepStrictEqual(ids(L.layoutFlow([{ id: 'a', size: 'm' }, { id: 'b', size: 'l' }], 2, 10)), ['a:0,0', 'b:0,2']);
  assert.deepStrictEqual(ids(L.layoutFlow([{ id: 'a', size: 's' }, { id: 'b', size: 's' }, { id: 'c', size: 's' }], 2, 10)), ['a:0,0', 'b:1,0', 'c:0,2']); // 같은 줄이 차면 아래로
  assert.deepStrictEqual(ids(L.layoutFlow([{ id: 'a', size: 's' }, { id: 'b', size: 'm' }, { id: 'c', size: 's' }], 2, 10)), ['a:0,0', 'b:0,2', 'c:0,4']); // 순서를 지킨다: 기준점(b) 앞의 빈칸(1,0)은 비워 둔다
  assert.deepStrictEqual(ids(L.layoutFlow([{ id: 'a', size: 's' }, { id: 'b', size: 's' }, { id: 'c', size: 's' }], 3, 10)), ['a:0,0', 'b:1,0', 'c:2,0']); // 3열
  assert.deepStrictEqual(ids(L.layoutFlow([{ id: 'a', size: 'm' }, { id: 'b', size: 's' }, { id: 'c', size: 's' }], 3, 10)), ['a:0,0', 'b:2,0', 'c:0,2']); // 훑는 순서(위→아래, 왼→오른)의 첫 맞는 자리
  const o = L.layoutFlow([{ id: 'a', size: 'l' }, { id: 'b', size: 'l' }, { id: 'c', size: 't' }, { id: 'd', size: 's' }], 2, 10);
  assert.deepStrictEqual([ids(o), o.over], [['a:0,0', 'b:0,4', 'd:0,8'], ['c']]);
  const one = L.layoutFlow([{ id: 'a', size: 'm' }, { id: 'b', size: 's' }], 1, 10);
  assert.deepStrictEqual(one.placed.map((p) => [p.id, p.col, p.row, p.c]), [['a', 0, 0, 1], ['b', 0, 2, 1]]);
  assert.deepStrictEqual(L.layoutFlow([{ id: 'a', size: 's' }], 0, 0).over, ['a']);
  const f = L.layoutFlow([{ id: 'a', size: 'l', fold: true }, { id: 'b', size: 'm' }], 2, 10); assert.deepStrictEqual(f.placed.map((p) => [p.id, p.row, p.r, p.size]), [['a', 0, 1, 'l'], ['b', 1, 2, 'm']]);
});
t('layoutResolve: 기본 배치 모양, 영역 열 수 1·2·3, 0열이면 자동 접힘, 높이가 모자라도 아래로 이어진다, 저장값은 그대로', () => {
  const lay = L.layoutDefaults(); const wide = L.layoutGutters(1376, 844, 720);
  const a = L.layoutResolve(lay, wide);
  assert.deepStrictEqual([a.status.open, a.inbox.open, a.todo.open, a.files.open], [true, true, true, false]);
  assert.deepStrictEqual([a.status.row, a.inbox.row, a.todo.row, a.status.size, a.inbox.size, a.todo.size, a.inbox.index], [0, 2, 0, 'm', 'l', 'l', 1]);
  assert.deepStrictEqual(a.status.rect, { x: 1064, y: 16, w: 296, h: 140 }); assert.deepStrictEqual(a.inbox.rect, { x: 1064, y: 168, w: 296, h: 292 }); // 위젯 사이 12px
  const std = L.layoutGutters(1376, 844, 910); const s1 = L.layoutResolve(lay, std); // 910 칼럼: 영역 201 → 1열
  assert.ok(s1.status.open && s1.status.c === 1 && s1.status.rect.w === std.R.w && s1.inbox.row === 2);
  const big = L.layoutGutters(2400, 1000, 910); const s3 = L.layoutResolve(lay, big); // 영역 713 → 3열, 보통(2열) 폭 + 오른쪽 한 열
  assert.strictEqual(L.gridOf(big.R).cols, 3); assert.deepStrictEqual([s3.status.c, s3.status.col, s3.inbox.col, s3.inbox.row], [2, 0, 0, 2]);
  const tiny = L.layoutGutters(836, 844, L.layoutColW(836, 'C', null)); const c = L.layoutResolve(lay, tiny);
  assert.deepStrictEqual([c.status.open, c.status.auto, c.inbox.auto, c.todo.auto], [false, true, true, true]);
  const low = L.layoutGutters(1376, 300, 720); const d = L.layoutResolve(lay, low); // 높이 268 → 보이는 3행이어도 inbox(4행)는 아래로 이어진다(영역이 스크롤된다)
  assert.deepStrictEqual([d.status.open, d.inbox.open, d.inbox.auto, d.inbox.row], [true, true, false, 2]);
  assert.deepStrictEqual(lay, L.layoutDefaults()); assert.deepStrictEqual(L.layoutResolve(lay, wide), a);
  const left = L.layoutGutters(1376, 844, 910, 'L'); const m = L.layoutResolve(lay, left); // 영역이 합쳐지면 L 쪽(todo) 먼저, 그다음 R 쪽(status, inbox)
  assert.deepStrictEqual(['todo', 'status', 'inbox'].map((k) => [m[k].side, m[k].index]), [['R', 0], ['R', 1], ['R', 2]]); assert.deepStrictEqual([m.todo.size, m.todo.row, m.status.row, m.inbox.row], ['l', 0, 4, 6]);
  assert.strictEqual(m.inbox.open, true); // 높이 812 = 10행: todo 4 + status 2 + inbox 4 = 10 이라 모두 들어간다
});
t('layoutDropAt: 영역의 순번에 끼워 넣으면 나머지가 순서대로 다시 흐르고, 높이를 넘쳐도 아래로 이어지며 0열 영역만 ok 거짓, 합쳐진 영역은 옮긴 위젯만 side 가 바뀐다', () => {
  const lay = L.layoutDefaults(); const g = L.layoutGutters(1376, 844, 720);
  const r1 = L.layoutDropAt(lay, 'inbox', 'R', 0, g); const x1 = L.layoutResolve(r1.layout, g);
  assert.ok(r1.ok); assert.deepStrictEqual([x1.inbox.row, x1.status.row, r1.layout.w.inbox.order, r1.layout.w.status.order], [0, 4, 5, 6]); assert.deepStrictEqual(lay, L.layoutDefaults()); // 원본은 그대로
  const r2 = L.layoutDropAt(lay, 'todo', 'R', 1, g); const x2 = L.layoutResolve(r2.layout, g); // 반대 영역 사이로
  assert.ok(r2.ok); assert.deepStrictEqual([x2.todo.side, x2.status.row, x2.todo.row, x2.inbox.row, r2.layout.w.todo.side], ['R', 0, 2, 6, 'R']);
  const r3 = L.layoutDropAt(lay, 'status', 'L', 9, g); const x3 = L.layoutResolve(r3.layout, g); // 순번이 넘쳐도 맨 끝
  assert.deepStrictEqual([r3.ok, x3.status.side, x3.status.row, x3.inbox.row], [true, 'L', 4, 0]);
  const full = L.layoutDefaults(); full.w.inbox.size = 't';
  const r4 = L.layoutDropAt(full, 'todo', 'R', 0, g); assert.strictEqual(r4.ok, true); assert.strictEqual(L.layoutResolve(r4.layout, g).inbox.row, 6); // 보이는 10행을 넘어 아래로
  assert.strictEqual(L.layoutDropAt(lay, 'status', 'R', 0, L.layoutGutters(836, 844, 560)).ok, false); // 0열 영역
  const rs = L.layoutDropAt(lay, 'status', 'R', 0, g, 's'); assert.strictEqual(L.layoutResolve(rs.layout, g).status.size, 's'); // 크기 바꾸기
  assert.ok(L.layoutDropAt(lay, 'status', 'R', 0, g, 'm').ok);
  const fo = L.layoutDefaults(); fo.w.inbox = { ...fo.w.inbox, size: 't', fold: true }; fo.w.files = { ...fo.w.files, open: true, side: 'R', order: 2, size: 'l' };
  assert.ok(L.layoutResolve(fo, g).files.open);
  const un = L.layoutDropAt(fo, 'inbox', 'R', 1, g, undefined, { fold: false }); assert.strictEqual(un.ok, true); assert.ok(L.layoutResolve(un.layout, g).files.open); // 펴면 files 는 아래로 밀려 영역 밖(스크롤)으로 이어진다
  const fz = L.layoutDropAt(fo, 'inbox', 'R', 1, g, undefined, { fold: true }); assert.ok(fz.ok && fz.layout.w.inbox.fold === true);
  const gm = L.layoutGutters(1376, 844, 910, 'L'); const mg = L.layoutDropAt(lay, 'inbox', 'R', 0, gm); const xm = L.layoutResolve(mg.layout, gm); // 합쳐진 영역: todo(L) 앞으로
  assert.deepStrictEqual([mg.ok, xm.inbox.index, xm.todo.index, mg.layout.w.inbox.side, mg.layout.w.todo.side, mg.layout.w.status.side], [true, 0, 1, 'R', 'L', 'R']);
});
t('layoutInsertAt: 포인터 아래 위젯의 앞·뒤, 빈 칸이면 그 칸 앞의 위젯 수', () => {
  const lay = L.layoutDefaults(); const g = L.layoutGutters(1376, 844, 720);
  assert.strictEqual(L.layoutInsertAt(lay, 'status', g, 'R', 1100, 30), 0); assert.strictEqual(L.layoutInsertAt(lay, 'status', g, 'R', 1100, 300), 1);
  assert.strictEqual(L.layoutInsertAt(lay, 'status', g, 'R', 1100, 600), 1); assert.strictEqual(L.layoutInsertAt(lay, 'status', g, 'R', 1100, 10), 0);
  assert.strictEqual(L.layoutInsertAt(lay, 'status', L.layoutGutters(836, 844, 560), 'R', 700, 100), 0); // 0열 영역
  const s = L.layoutDefaults(); s.w.squad = { ...s.w.squad, open: true, order: 10 }; s.w.skills = { ...s.w.skills, open: true, order: 11 }; const g3 = L.layoutGutters(2400, 844, 910); // 3열: 작은 위젯 둘이 한 줄
  assert.deepStrictEqual([1691, 2000, 2180, 2350].map((x) => L.layoutInsertAt(s, 'status', g3, 'R', x, 30)), [0, 1, 1, 2]); // inbox 왼쪽 반·오른쪽 반, squad 왼쪽 반·오른쪽 반(squad 는 inbox 오른쪽 한 열)
  const g2 = L.layoutGutters(1500, 844, 720); const q = L.layoutDefaults(); // 2열: s, m, s(접힘) — 순서를 지키므로 접힌 셋째는 둘째 아래에 놓인다
  for (const k of ['todo', 'status', 'inbox']) q.w[k] = { ...q.w[k], open: false };
  q.w.sched = { ...q.w.sched, open: true, side: 'R', order: 20, size: 's' }; q.w.proj = { ...q.w.proj, open: true, side: 'R', order: 21, size: 'm' }; q.w.usage = { ...q.w.usage, open: true, side: 'R', order: 22, size: 's', fold: true };
  const rr = L.layoutResolve(q, g2); assert.deepStrictEqual([rr.sched.row, rr.proj.row, rr.usage.row, rr.usage.col], [0, 2, 4, 0]);
  const cw = (g2.R.w - 16) / 2; assert.strictEqual(L.layoutInsertAt(q, 'status', g2, 'R', g2.R.x + cw + 30 + 8, g2.R.y + 58 + 8 + 10), 1); // 첫 줄 빈 칸(1행 둘째 열): 읽기 순서로 앞선 것은 첫째뿐이라 그 다음 순번
});
t('layoutInsert: 닫힌 위젯도 같은 side 면 상대 순서를 지켜 order 가 겹치지 않는다', () => {
  const g = L.layoutGutters(1376, 844, 720); const lay = L.layoutDefaults();
  const r = L.layoutDropAt(lay, 'todo', 'R', 1, g); assert.ok(r.ok);
  for (const sd of ['L', 'R']) { const os = Object.keys(r.layout.w).filter((k) => r.layout.w[k].side === sd).map((k) => r.layout.w[k].order); assert.strictEqual(new Set(os).size, os.length); }
  const w = r.layout.w; assert.ok(w.proj.order < w.sched.order && w.sched.order < w.usage.order && w.usage.order < w.cal.order); // 닫힌 L 쪽 위젯의 상대 순서
  assert.ok(w.status.order < w.todo.order && w.todo.order < w.inbox.order && w.inbox.order < w.files.order);
});
t('layoutPlaceNew: 합쳐진 영역에서 다시 켤 때 저장된 side 를 유지', () => {
  const gm = L.layoutGutters(1376, 844, 910, 'L'); const lay = L.layoutDefaults(); lay.w.inbox.size = 't'; lay.w.sched.size = 't'; // 저장된 크기가 안 들어가 맨 끝에 첫 허용 단계로 놓는 길
  const f = L.layoutPlaceNew(lay, 'sched', gm); assert.ok(f); assert.strictEqual(f.layout.w.sched.side, 'L');
});
t('layoutPlaceNew: 저장된 자리·크기로 편다(높이가 모자라도 아래로 이어진다), 0열이면 다른 영역, 둘 다 0열이면 null', () => {
  const lay = L.layoutDefaults(); const g = L.layoutGutters(1376, 844, 720);
  const f = L.layoutPlaceNew(lay, 'files', g); assert.deepStrictEqual([f.side, f.size, L.layoutResolve(f.layout, g).files.row], ['R', 'm', 6]); assert.strictEqual(lay.w.files.open, false);
  assert.deepStrictEqual([L.layoutPlaceNew(lay, 'sched', g).side, L.layoutPlaceNew(lay, 'sched', g).size], ['L', 's']); // 기본 저장 영역이 왼쪽
  assert.deepStrictEqual([L.layoutPlaceNew(lay, 'cal', g).side, L.layoutPlaceNew(lay, 'cal', g).size], ['L', 'l']);
  lay.w.cal.side = 'R'; assert.strictEqual(L.layoutPlaceNew(lay, 'cal', g).side, 'R');
  lay.w.inbox.size = 't'; assert.strictEqual(L.layoutPlaceNew(lay, 'cal', g).side, 'R'); // 높이가 모자라도 저장된 영역 아래로
  lay.w.todo.size = 't'; lay.w.files.open = true; lay.w.files.side = 'L'; lay.w.files.size = 'l'; assert.strictEqual(L.layoutPlaceNew(lay, 'cal', g).side, 'R');
  assert.strictEqual(L.layoutPlaceNew(L.layoutDefaults(), 'files', L.layoutGutters(836, 844, 560)), null);
  const sv = L.layoutDefaults(); sv.w.files = { ...sv.w.files, side: 'L' }; assert.strictEqual(L.layoutPlaceNew(sv, 'files', g).side, 'L'); // 저장된 영역 먼저
  const end = L.layoutDefaults(); end.w.files = { ...end.w.files, order: 0, size: 't' }; const pe = L.layoutPlaceNew(end, 'files', g); assert.deepStrictEqual([pe.size, pe.layout.w.files.order], ['t', 0]); // 저장된 길게(6행)·순번 그대로
  const gm = L.layoutGutters(1376, 1000, 910, 'L'); const mp = L.layoutPlaceNew(L.layoutDefaults(), 'files', gm); assert.deepStrictEqual([mp.side, L.layoutResolve(mp.layout, gm).files.index], ['R', 3]); // 합쳐진 영역
  assert.ok(L.layoutPlaceNew(L.layoutDefaults(), 'files', L.layoutGutters(1376, 844, 910, 'L'))); // 10행이 다 차도 아래로
});
t('layoutNudge: ↑/↓ 순서 앞뒤, ←/→ 반대 영역(합쳐졌으면 무시), Alt+↑/↓ 크기 한 단계, 못 움직이면 moved 거짓, 방향키 아니면 null', () => {
  const g = L.layoutGutters(1376, 844, 584); const lay = L.layoutDefaults(); // 영역마다 2열(364)
  const up = L.layoutNudge(lay, 'inbox', 'ArrowUp', {}, g); const xu = L.layoutResolve(up.layout, g);
  assert.deepStrictEqual([up.moved, up.index, up.side, xu.inbox.row, xu.status.row], [true, 1, 'R', 0, 4]);
  assert.strictEqual(L.layoutNudge(lay, 'status', 'ArrowUp', {}, g).moved, false);
  const dn = L.layoutNudge(lay, 'status', 'ArrowDown', {}, g); assert.deepStrictEqual([dn.moved, dn.index], [true, 2]); assert.strictEqual(L.layoutResolve(dn.layout, g).inbox.row, 0);
  assert.strictEqual(L.layoutNudge(lay, 'inbox', 'ArrowDown', {}, g).moved, false);
  const lf = L.layoutNudge(lay, 'inbox', 'ArrowLeft', {}, g); assert.deepStrictEqual([lf.moved, lf.side, lf.index], [true, 'L', 2]);
  assert.strictEqual(L.layoutNudge(lay, 'inbox', 'ArrowRight', {}, g).moved, false); assert.strictEqual(L.layoutNudge(lay, 'todo', 'ArrowLeft', {}, g).moved, false);
  const rt = L.layoutNudge(lay, 'todo', 'ArrowRight', {}, g); assert.deepStrictEqual([rt.moved, rt.side], [true, 'R']);
  const sz = L.layoutNudge(lay, 'status', 'ArrowUp', { alt: true }, g); assert.deepStrictEqual([sz.moved, sz.size], [true, 's']);
  assert.strictEqual(L.layoutNudge(lay, 'status', 'ArrowDown', { alt: true }, g).moved, false); // 이미 가장 큰 허용 단계
  const big = L.layoutNudge(lay, 'inbox', 'ArrowDown', { alt: true }, g); assert.deepStrictEqual([big.moved, big.size], [true, 't']);
  assert.strictEqual(L.layoutNudge(lay, 'status', 'ArrowLeft', { alt: true }, g).moved, false);
  const gm = L.layoutGutters(1376, 844, 910, 'L'); // 영역이 하나로 합쳐진 자리: ←/→ 는 무시, ↑ 은 L 쪽 위젯 앞으로 넘어간다
  assert.strictEqual(L.layoutNudge(lay, 'inbox', 'ArrowLeft', {}, gm).moved, false); assert.strictEqual(L.layoutNudge(lay, 'todo', 'ArrowRight', {}, gm).moved, false);
  const mu = L.layoutNudge(lay, 'status', 'ArrowUp', {}, gm); const xm = L.layoutResolve(mu.layout, gm);
  assert.deepStrictEqual([mu.moved, mu.side, mu.index, mu.layout.w.status.side, xm.status.index, xm.todo.index], [true, 'R', 1, 'R', 0, 1]);
  assert.strictEqual(L.layoutNudge(lay, 'status', 'a', {}, g), null);
  assert.strictEqual(L.cnoteTop(40, null, 8), 40); assert.strictEqual(L.cnoteTop(40, { bottom: 120 }, 8), 128); assert.strictEqual(L.cnoteTop(300, { bottom: 120 }, 8), 300);
});
// 순서 흐름(iOS 홈 화면식): order 는 L·R 전체에 하나뿐인 공통 순서다. 3열 12행 영역 = 무대 1600×1000, 칼럼 L 자리(영역 하나로 합쳐짐)
const seq = (list, extra) => { // list: [id, side, size, open?, fold?] 순서대로 공통 order 를 준다. 나머지는 닫힘
  const lay = L.layoutDefaults(); for (const k of L.LAYOUT_IDS) lay.w[k] = { ...lay.w[k], open: false, order: 100 + L.LAYOUT_IDS.indexOf(k) };
  list.forEach(([id, side, size, open, fold], i) => { lay.w[id] = { open: open !== false, side, order: i, size, ...(fold ? { fold: true } : {}) }; });
  return { ...lay, ...(extra || {}) };
};
const at = (r, id) => [r[id].row, r[id].col];
t('4열 영역: 작게 둘 옆에 보통 하나가 한 줄에 들어간다(3열이면 아래로)', () => {
  const g4 = L.layoutGutters(2400, 1000, 910, 'L'); assert.strictEqual(L.gridOf(g4.R).cols, 4);
  const lay = seq([['status', 'R', 's'], ['usage', 'R', 's'], ['sched', 'R', 'm']]);
  assert.deepStrictEqual(['status', 'usage', 'sched'].map((k) => at(L.layoutResolve(lay, g4), k)), [[0, 0], [0, 1], [0, 2]]);
  const g3 = L.layoutGutters(1600, 1000, 910, 'L'); assert.strictEqual(L.gridOf(g3.R).cols, 3);
  assert.deepStrictEqual(at(L.layoutResolve(lay, g3), 'sched'), [2, 0]);
});
t('순서 흐름: 공통 순서대로 놓이고 앞 빈칸은 비워 둔다, 합친 영역은 side 와 무관하다', () => {
  const gm = L.layoutGutters(1600, 1000, 910, 'L'); const gr = L.gridOf(gm.R); assert.deepStrictEqual([gm.merged, gr.cols, gr.viewRows], ['R', 3, 12]);
  const one = seq([['usage', 'L', 's'], ['status', 'R', 's'], ['cal', 'L', 'l'], ['proj', 'L', 'm'], ['inbox', 'R', 'l', true, true]]);
  const r1 = L.layoutResolve(one, gm); // ① 사용량(0,0) STATUS(0,1) 달력(2,0) 프로젝트(6,0) 알림(8,0)
  assert.deepStrictEqual(['usage', 'status', 'cal', 'proj', 'inbox'].map((k) => at(r1, k)), [[0, 0], [0, 1], [2, 0], [6, 0], [8, 0]]);
  // ② 합친 영역에서 달력(L)을 STATUS(R) 뒤로 끼우면 ① 이 되고 side 는 그대로, 가운데로 돌아가면 영역별 상대 순서
  const base = seq([['usage', 'L', 's'], ['status', 'R', 's'], ['proj', 'L', 'm'], ['cal', 'L', 'l'], ['inbox', 'R', 'l', true, true]]);
  const d = L.layoutDropAt(base, 'cal', 'R', 2, gm); assert.ok(d.ok); assert.strictEqual(d.layout.w.cal.side, 'L');
  assert.deepStrictEqual(['usage', 'status', 'cal', 'proj', 'inbox'].map((k) => d.layout.w[k].order), [0, 1, 2, 3, 4]);
  assert.deepStrictEqual(['usage', 'status', 'cal', 'proj', 'inbox'].map((k) => at(L.layoutResolve(d.layout, gm), k)), [[0, 0], [0, 1], [2, 0], [6, 0], [8, 0]]);
  const gc = L.layoutGutters(2560, 1000, 910); const rc = L.layoutResolve(d.layout, gc); assert.strictEqual(gc.merged, null);
  assert.deepStrictEqual(['usage', 'cal', 'proj'].map((k) => [rc[k].side, rc[k].index]), [['L', 0], ['L', 1], ['L', 2]]); assert.deepStrictEqual(['status', 'inbox'].map((k) => [rc[k].side, rc[k].index]), [['R', 0], ['R', 1]]);
  // ③ A s·B s·C m·D s·E s
  const s3 = seq([['usage', 'R', 's'], ['status', 'R', 's'], ['proj', 'R', 'm'], ['sched', 'R', 's'], ['squad', 'R', 's']]); const r3 = L.layoutResolve(s3, gm);
  assert.deepStrictEqual(['usage', 'status', 'proj', 'sched', 'squad'].map((k) => at(r3, k)), [[0, 0], [0, 1], [2, 0], [2, 2], [4, 0]]);
  // ④ 빈칸(0,2)에 예약 s 를 놓으면 STATUS 뒤 순번
  const px = gm.R.x + 2 * (gr.colW + 12) + 10; const py = gm.R.y + 10; const ix = L.layoutInsertAt(one, 'sched', gm, 'R', px, py); assert.strictEqual(ix, 2);
  const d4 = L.layoutDropAt(one, 'sched', 'R', ix, gm); assert.ok(d4.ok); const r4 = L.layoutResolve(d4.layout, gm); assert.deepStrictEqual([r4.sched.index, ...at(r4, 'sched')], [2, 0, 2]);
  // 위젯 위: 영역보다 좁으면 가로 절반, 영역이 꽉 차면 세로 절반 / 맨 아래는 맨 끝
  assert.strictEqual(L.layoutInsertAt(one, 'sched', gm, 'R', gm.R.x + 5, gm.R.y + 5), 0); assert.strictEqual(L.layoutInsertAt(one, 'sched', gm, 'R', gm.R.x + gr.colW - 5, gm.R.y + 5), 1);
  assert.strictEqual(L.layoutInsertAt(one, 'sched', gm, 'R', gm.R.x + 5, gm.R.y + 900), 5);
  // ⑤ 높이를 넘치는 끌기도 아래로 이어진다
  const full = seq([['inbox', 'R', 't'], ['files', 'R', 't']]); const o5 = L.layoutDropAt(full, 'todo', 'R', 2, gm, 't'); assert.strictEqual(o5.ok, true); assert.strictEqual(L.layoutResolve(o5.layout, gm).todo.row, 12);
  // 넘친 위젯은 기준점을 옮기지 않는다
  const ov = L.layoutFlow([{ id: 'a', size: 's' }, { id: 'b', size: 't' }, { id: 'c', size: 's' }], 2, 6); assert.deepStrictEqual([ov.over, ov.placed.map((p) => [p.id, p.row, p.col])], [['b'], [['a', 0, 0], ['c', 0, 1]]]);
});
t('순서 흐름: 1열 영역에서도 순서를 지키고, 달력 224 규칙을 유지한다', () => {
  const f = L.layoutFlow([{ id: 'a', size: 's' }, { id: 'b', size: 'm' }, { id: 'c', size: 's' }], 1, 10); assert.deepStrictEqual(f.placed.map((p) => [p.id, p.row, p.col]), [['a', 0, 0], ['b', 2, 0], ['c', 4, 0]]);
  const g1 = L.layoutGutters(1100, 844, L.layoutColW(1100, 'C', null)); assert.strictEqual(L.gridOf(g1.R).cols, 1);
  const lay = seq([['usage', 'R', 's'], ['status', 'R', 's']]); const d = L.layoutDropAt(lay, 'usage', 'R', 1, g1); assert.ok(d.ok); assert.deepStrictEqual(['status', 'usage'].map((k) => d.layout.w[k].order), [0, 1]);
  assert.deepStrictEqual(L.layoutFlow([{ id: 'cal', size: 'l' }], 1, 10, 223).over, ['cal']);
});
t('layoutLoad: v3(side 별 order)는 L 영역 다음 R 영역의 공통 order 로 옮기고 닫힌 위젯도 센다', () => {
  const v3 = { v: 3, w: { status: { open: true, side: 'R', order: 0, size: 's' }, todo: { open: true, side: 'L', order: 5, size: 'l' }, cal: { open: false, side: 'L', order: 2, size: 'l' } } };
  const r = L.layoutLoad(JSON.stringify(v3)); assert.strictEqual(r.v, 4);
  const ord = L.LAYOUT_IDS.slice().sort((a, b) => r.w[a].order - r.w[b].order); assert.ok(ord.indexOf('cal') < ord.indexOf('todo') && ord.indexOf('todo') < ord.indexOf('status'));
  assert.deepStrictEqual(ord.map((k) => r.w[k].order), ord.map((k, i) => i)); assert.deepStrictEqual(L.layoutLoad(JSON.stringify(r)), r);
});
t('layoutUnfold: 높이가 모자라도 저장 크기 그대로 펴서 아래로 이어진다(영역이 스크롤된다)', () => {
  const g0 = L.layoutGutters(1376, 1000, 720); const lay = L.layoutDefaults(); const x = L.layoutResolve(lay, g0).inbox;
  const f = L.layoutDropAt(lay, 'inbox', x.side, x.index, g0, undefined, { fold: true }); assert.ok(f.ok); // 큰 창에서 접고 창을 줄인 상황
  const g = L.layoutGutters(1376, 300, 720); const y = L.layoutResolve(f.layout, g).inbox; assert.ok(y.open);
  const u = L.layoutUnfold(f.layout, 'inbox', y.side, y.index, g); assert.ok(u.ok); assert.strictEqual(u.size, 'l'); assert.strictEqual(u.layout.w.inbox.fold, false);
});
