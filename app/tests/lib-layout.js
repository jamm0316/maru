'use strict';
// lib 순수 함수: 화면 배치(대화 칼럼 폭·위치, 위젯 칸 흐름) — app-shell R19
const { assert, L, t } = require('./helpers');
t('layoutGutters: 무대 1376×844 에서 양 여백은 칼럼 720 양옆, 칼럼과 겹치지 않는다', () => {
  const g = L.layoutGutters(1376, 844, 720);
  assert.deepStrictEqual(g.L, { x: 16, y: 16, w: 296, h: 812 }); assert.deepStrictEqual(g.R, { x: 1064, y: 16, w: 296, h: 812 });
  assert.ok(g.L.x + g.L.w + 16 <= g.colX && g.R.x - 16 >= g.colX + g.colW);
  const n = L.layoutGutters(836, 700, L.layoutColW(836, 'C', null)); assert.ok(n.L.w < L.LAYOUT_COL_W1 && n.R.w < L.LAYOUT_COL_W1);
  const odd = L.layoutGutters(1101, 800, L.layoutColW(1101, 'C', null)); assert.strictEqual(odd.R.x, odd.colX + odd.colW + 16); assert.strictEqual(odd.L.w, odd.R.w); // 오른쪽 시작점을 8 배수로 올리지 않는다
});
t('layoutColW: 자동은 910 에서 위젯 영역마다 1열(142+32)이 남게 560 까지, 무대 폭 예시 1376·1728·2560 의 칼럼 폭과 영역 열 수', () => {
  assert.strictEqual(L.LAYOUT_COL_MAX, 910); assert.strictEqual(L.layoutColW(2560, 'C', null), 910); assert.strictEqual(L.layoutColW(0, 'C', null), 910);
  assert.strictEqual(L.layoutColW(1376, 'C', null), 910); assert.strictEqual(L.layoutColW(1100, 'C', null), 752); assert.strictEqual(L.layoutColW(900, 'C', null), 560); assert.strictEqual(L.layoutColW(400, 'C', null), 400);
  assert.strictEqual(L.layoutColW(1100, 'L', null), 910); assert.strictEqual(L.layoutColW(1000, 'L', null), 810); assert.strictEqual(L.layoutColW(1000, 'R', null), 810); assert.strictEqual(L.layoutColAuto(1100, 'C'), 752);
  for (const [sw, pos, cols] of [[1376, 'C', [1, 1]], [1728, 'C', [2, 2]], [2560, 'C', [3, 3]], [1376, 'L', [0, 2]], [1728, 'R', [3, 0]], [1100, 'C', [1, 1]]]) {
    const g = L.layoutGutters(sw, 844, L.layoutColW(sw, pos, null), pos);
    assert.deepStrictEqual([L.gridOf(g.L).cols, L.gridOf(g.R).cols], cols, sw + pos);
  }
  const a = L.layoutGutters(1376, 844, 910, 'L'); assert.deepStrictEqual([a.colX, a.merged, a.L.w, a.R.x, a.R.w], [16, 'R', 0, 942, 418]);
  const b = L.layoutGutters(1376, 844, 910, 'R'); assert.deepStrictEqual([b.colX, b.merged, b.R.w, b.L.x, b.L.w], [450, 'L', 0, 16, 418]);
  assert.strictEqual(L.layoutGutters(1376, 844, 910).merged, null); assert.strictEqual(L.layoutGutters(1376, 844, 910, 'x').pos, 'C');
  assert.strictEqual(L.layoutColW(1376, 'C', 0.5), 688); assert.strictEqual(L.layoutColW(1376, 'C', 0.2), 560); assert.strictEqual(L.layoutColW(2560, 'C', 0.9), 910); assert.strictEqual(L.layoutColW(500, 'C', 0.5), 500);
  assert.strictEqual(L.layoutColW(1376, 'C', 0), 910); assert.strictEqual(L.layoutColW(1376, 'C', 1.5), 910); assert.strictEqual(L.layoutColW(1376, 'C', 'x'), 910);
});
t('layoutColLoad·layoutColSerialize: maru.colw.v2 = {v:2,pos,r}, 옛 v1·깨진 값은 가운데·자동', () => {
  assert.strictEqual(L.LAYOUT_COLW_KEY, 'maru.colw.v2');
  assert.deepStrictEqual(L.layoutColLoad('{"v":2,"pos":"L","r":0.6}'), { pos: 'L', r: 0.6 }); assert.deepStrictEqual(L.layoutColLoad('{"v":2,"pos":"R","r":null}'), { pos: 'R', r: null });
  for (const bad of ['{"v":1,"w":680}', 'nope', null, undefined, '', '[]', '{"v":2,"pos":"Q","r":5}']) assert.deepStrictEqual(L.layoutColLoad(bad), { pos: 'C', r: null }, String(bad));
  assert.deepStrictEqual(L.layoutColLoad('{"v":2,"pos":"L","r":0}'), { pos: 'L', r: null });
  assert.strictEqual(L.layoutColSerialize('C', 0.5), '{"v":2,"pos":"C","r":0.5}'); assert.strictEqual(L.layoutColSerialize('x', null), '{"v":2,"pos":"C","r":null}');
});
t('gridOf·sizeDims: n열 = 폭 ≥ n×142+(n-1)×12 인 최대 n(1~3), 열 폭 (폭-12(n-1))/n, 142 미만 0열, 행 64+12, 1열에서는 폭 1열', () => {
  assert.deepStrictEqual(L.gridOf({ w: 296, h: 812 }), { cols: 2, colW: 142, maxRows: 10 });
  assert.deepStrictEqual(L.gridOf({ w: 295, h: 140 }), { cols: 1, colW: 295, maxRows: 2 });
  assert.deepStrictEqual(L.gridOf({ w: 450, h: 140 }), { cols: 3, colW: 142, maxRows: 2 }); assert.strictEqual(L.gridOf({ w: 449, h: 140 }).cols, 2); assert.strictEqual(L.gridOf({ w: 2000, h: 140 }).cols, 3);
  assert.strictEqual(L.gridOf({ w: 142, h: 76 }).cols, 1); assert.deepStrictEqual(L.gridOf({ w: 141, h: 800 }), { cols: 0, colW: 0, maxRows: 0 });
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
  const g = L.layoutGutters(1376, 844, 720);
  assert.deepStrictEqual(L.layoutCellRect(g.R, { col: 1, row: 2, c: 1, r: 2 }), { x: 1064 + 154, y: 16 + 152, w: 142, h: 140 });
  assert.deepStrictEqual(L.layoutCellRect(g.R, { col: 0, row: 0, c: 2, r: 4 }), { x: 1064, y: 16, w: 296, h: 292 });
  assert.deepStrictEqual(L.layoutCellAt(g, 1100, 100), { side: 'R', col: 0, row: 1 }); assert.strictEqual(L.layoutCellAt(g, 600, 100), null);
  assert.strictEqual(L.layoutSizeNear('status', 2, 1.2, 2), 's'); assert.strictEqual(L.layoutSizeNear('status', 2, 1.8, 2), 'm'); assert.strictEqual(L.layoutSizeNear('inbox', 2, 2, 4.9), 'l'); assert.strictEqual(L.layoutSizeNear('inbox', 2, 2, 5.6), 't');
});
t('layoutFlow: 순서대로 첫 맞는 자리(위→아래, 왼→오른), 접힌 것은 1행, 넘치면 over 이며 자리를 차지하지 않는다, 1열은 폭 1열', () => {
  const ids = (r) => r.placed.map((p) => p.id + ':' + p.col + ',' + p.row);
  assert.deepStrictEqual(ids(L.layoutFlow([{ id: 'a', size: 'm' }, { id: 'b', size: 'l' }], 2, 10)), ['a:0,0', 'b:0,2']);
  assert.deepStrictEqual(ids(L.layoutFlow([{ id: 'a', size: 's' }, { id: 'b', size: 's' }, { id: 'c', size: 's' }], 2, 10)), ['a:0,0', 'b:1,0', 'c:0,2']); // 같은 줄이 차면 아래로
  assert.deepStrictEqual(ids(L.layoutFlow([{ id: 'a', size: 's' }, { id: 'b', size: 'm' }, { id: 'c', size: 's' }], 2, 10)), ['a:0,0', 'b:0,2', 'c:1,0']); // 앞 위젯 옆 빈 곳에 첫 맞는 자리
  assert.deepStrictEqual(ids(L.layoutFlow([{ id: 'a', size: 's' }, { id: 'b', size: 's' }, { id: 'c', size: 's' }], 3, 10)), ['a:0,0', 'b:1,0', 'c:2,0']); // 3열
  assert.deepStrictEqual(ids(L.layoutFlow([{ id: 'a', size: 'm' }, { id: 'b', size: 's' }, { id: 'c', size: 's' }], 3, 10)), ['a:0,0', 'b:2,0', 'c:0,2']); // 훑는 순서(위→아래, 왼→오른)의 첫 맞는 자리
  const o = L.layoutFlow([{ id: 'a', size: 'l' }, { id: 'b', size: 'l' }, { id: 'c', size: 't' }, { id: 'd', size: 's' }], 2, 10);
  assert.deepStrictEqual([ids(o), o.over], [['a:0,0', 'b:0,4', 'd:0,8'], ['c']]);
  const one = L.layoutFlow([{ id: 'a', size: 'm' }, { id: 'b', size: 's' }], 1, 10);
  assert.deepStrictEqual(one.placed.map((p) => [p.id, p.col, p.row, p.c]), [['a', 0, 0, 1], ['b', 0, 2, 1]]);
  assert.deepStrictEqual(L.layoutFlow([{ id: 'a', size: 's' }], 0, 0).over, ['a']);
  const f = L.layoutFlow([{ id: 'a', size: 'l', fold: true }, { id: 'b', size: 'm' }], 2, 10); assert.deepStrictEqual(f.placed.map((p) => [p.id, p.row, p.r, p.size]), [['a', 0, 1, 'l'], ['b', 1, 2, 'm']]);
});
t('layoutResolve: 기본 배치 모양, 영역 열 수 1·2·3, 영역이 모자라면 자동 접힘, 저장값은 그대로', () => {
  const lay = L.layoutDefaults(); const wide = L.layoutGutters(1376, 844, 720);
  const a = L.layoutResolve(lay, wide);
  assert.deepStrictEqual([a.status.open, a.inbox.open, a.todo.open, a.files.open], [true, true, true, false]);
  assert.deepStrictEqual([a.status.row, a.inbox.row, a.todo.row, a.status.size, a.inbox.size, a.todo.size, a.inbox.index], [0, 2, 0, 'm', 'l', 'l', 1]);
  assert.deepStrictEqual(a.status.rect, { x: 1064, y: 16, w: 296, h: 140 }); assert.deepStrictEqual(a.inbox.rect, { x: 1064, y: 168, w: 296, h: 292 }); // 위젯 사이 12px
  const std = L.layoutGutters(1376, 844, 910); const s1 = L.layoutResolve(lay, std); // 910 칼럼: 영역 201 → 1열
  assert.ok(s1.status.open && s1.status.c === 1 && s1.status.rect.w === std.R.w && s1.inbox.row === 2);
  const big = L.layoutGutters(2560, 1000, 910); const s3 = L.layoutResolve(lay, big); // 영역 793 → 3열, 보통(2열) 폭 + 오른쪽 한 열
  assert.strictEqual(L.gridOf(big.R).cols, 3); assert.deepStrictEqual([s3.status.c, s3.status.col, s3.inbox.col, s3.inbox.row], [2, 0, 0, 2]);
  const tiny = L.layoutGutters(836, 844, L.layoutColW(836, 'C', null)); const c = L.layoutResolve(lay, tiny);
  assert.deepStrictEqual([c.status.open, c.status.auto, c.inbox.auto, c.todo.auto], [false, true, true, true]);
  const low = L.layoutGutters(1376, 300, 720); const d = L.layoutResolve(lay, low); // 높이 268 → 3행: inbox(4행)는 접힌다
  assert.deepStrictEqual([d.status.open, d.inbox.open, d.inbox.auto], [true, false, true]);
  assert.deepStrictEqual(lay, L.layoutDefaults()); assert.deepStrictEqual(L.layoutResolve(lay, wide), a);
  const left = L.layoutGutters(1376, 844, 910, 'L'); const m = L.layoutResolve(lay, left); // 영역이 합쳐지면 L 쪽(todo) 먼저, 그다음 R 쪽(status, inbox)
  assert.deepStrictEqual(['todo', 'status', 'inbox'].map((k) => [m[k].side, m[k].index]), [['R', 0], ['R', 1], ['R', 2]]); assert.deepStrictEqual([m.todo.size, m.todo.row, m.status.row, m.inbox.row], ['l', 0, 4, 6]);
  assert.strictEqual(m.inbox.open, true); // 높이 812 = 10행: todo 4 + status 2 + inbox 4 = 10 이라 모두 들어간다
});
t('layoutDropAt: 영역의 순번에 끼워 넣으면 나머지가 순서대로 다시 흐르고, 새로 넘치면 ok 거짓, 합쳐진 영역은 옮긴 위젯만 side 가 바뀐다', () => {
  const lay = L.layoutDefaults(); const g = L.layoutGutters(1376, 844, 720);
  const r1 = L.layoutDropAt(lay, 'inbox', 'R', 0, g); const x1 = L.layoutResolve(r1.layout, g);
  assert.ok(r1.ok); assert.deepStrictEqual([x1.inbox.row, x1.status.row, r1.layout.w.inbox.order, r1.layout.w.status.order], [0, 4, 0, 1]); assert.deepStrictEqual(lay, L.layoutDefaults()); // 원본은 그대로
  const r2 = L.layoutDropAt(lay, 'todo', 'R', 1, g); const x2 = L.layoutResolve(r2.layout, g); // 반대 영역 사이로
  assert.ok(r2.ok); assert.deepStrictEqual([x2.todo.side, x2.status.row, x2.todo.row, x2.inbox.row, r2.layout.w.todo.side], ['R', 0, 2, 6, 'R']);
  const r3 = L.layoutDropAt(lay, 'status', 'L', 9, g); const x3 = L.layoutResolve(r3.layout, g); // 순번이 넘쳐도 맨 끝
  assert.deepStrictEqual([r3.ok, x3.status.side, x3.status.row, x3.inbox.row], [true, 'L', 4, 0]);
  const full = L.layoutDefaults(); full.w.inbox.size = 't';
  const r4 = L.layoutDropAt(full, 'todo', 'R', 0, g); assert.strictEqual(r4.ok, false); assert.strictEqual(r4.layout, full);
  assert.strictEqual(L.layoutDropAt(lay, 'status', 'R', 0, L.layoutGutters(836, 844, 560)).ok, false); // 0열 영역
  const rs = L.layoutDropAt(lay, 'status', 'R', 0, g, 's'); assert.strictEqual(L.layoutResolve(rs.layout, g).status.size, 's'); // 크기 바꾸기
  assert.ok(L.layoutDropAt(lay, 'status', 'R', 0, g, 'm').ok);
  const fo = L.layoutDefaults(); fo.w.inbox = { ...fo.w.inbox, size: 't', fold: true }; fo.w.files = { ...fo.w.files, open: true, side: 'R', order: 2, size: 'l' };
  assert.ok(L.layoutResolve(fo, g).files.open); // 접힌 동안은 들어간다
  const un = L.layoutDropAt(fo, 'inbox', 'R', 1, g, undefined, { fold: false }); assert.strictEqual(un.ok, false); assert.strictEqual(un.layout, fo); // 펴면 files 가 넘치므로 펴지 않는다(바꾸기 전 배치와 비교)
  const fz = L.layoutDropAt(fo, 'inbox', 'R', 1, g, undefined, { fold: true }); assert.ok(fz.ok && fz.layout.w.inbox.fold === true);
  const gm = L.layoutGutters(1376, 844, 910, 'L'); const mg = L.layoutDropAt(lay, 'inbox', 'R', 0, gm); const xm = L.layoutResolve(mg.layout, gm); // 합쳐진 영역: todo(L) 앞으로
  assert.deepStrictEqual([mg.ok, xm.inbox.index, xm.todo.index, mg.layout.w.inbox.side, mg.layout.w.todo.side, mg.layout.w.status.side], [true, 0, 1, 'L', 'L', 'R']);
});
t('layoutInsertAt: 포인터 아래 위젯의 앞·뒤, 빈 칸이면 그 칸 앞의 위젯 수', () => {
  const lay = L.layoutDefaults(); const g = L.layoutGutters(1376, 844, 720);
  assert.strictEqual(L.layoutInsertAt(lay, 'status', g, 'R', 1100, 30), 0); assert.strictEqual(L.layoutInsertAt(lay, 'status', g, 'R', 1100, 300), 1);
  assert.strictEqual(L.layoutInsertAt(lay, 'status', g, 'R', 1100, 600), 1); assert.strictEqual(L.layoutInsertAt(lay, 'status', g, 'R', 1100, 10), 0);
  assert.strictEqual(L.layoutInsertAt(lay, 'status', L.layoutGutters(836, 844, 560), 'R', 700, 100), 0); // 0열 영역
  const s = L.layoutDefaults(); s.w.squad = { ...s.w.squad, open: true, order: 2 }; s.w.skills = { ...s.w.skills, open: true, order: 3 }; const g3 = L.layoutGutters(2560, 844, 910); // 3열: 작은 위젯 둘이 한 줄
  assert.deepStrictEqual([1771, 2200, 2300, 2500].map((x) => L.layoutInsertAt(s, 'status', g3, 'R', x, 30)), [0, 1, 1, 2]); // inbox 왼쪽 반·오른쪽 반, squad 왼쪽 반·오른쪽 반(squad 는 inbox 오른쪽 한 열)
  const g2 = L.layoutGutters(1500, 844, 720); const q = L.layoutDefaults(); // 2열: s, m, s(접힘) — 접힌 셋째가 첫 줄 빈 곳에 놓인다
  for (const k of ['todo', 'status', 'inbox']) q.w[k] = { ...q.w[k], open: false };
  q.w.sched = { ...q.w.sched, open: true, side: 'R', order: 0, size: 's' }; q.w.proj = { ...q.w.proj, open: true, side: 'R', order: 1, size: 'm' }; q.w.usage = { ...q.w.usage, open: true, side: 'R', order: 2, size: 's', fold: true };
  const rr = L.layoutResolve(q, g2); assert.deepStrictEqual([rr.sched.row, rr.proj.row, rr.usage.row, rr.usage.col], [0, 2, 0, 1]);
  const cw = (g2.R.w - 16) / 2; assert.strictEqual(L.layoutInsertAt(q, 'status', g2, 'R', g2.R.x + cw + 30 + 8, g2.R.y + 58 + 8 + 10), 3); // 접힌 셋째 아래 빈 칸: 읽기 순서로 앞선 것 중 가장 뒤 순번의 다음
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
  const f = L.layoutPlaceNew(lay, 'sched', gm); assert.ok(f); assert.deepStrictEqual([f.layout.w.sched.side, f.layout.w.sched.size], ['L', 's']);
});
t('layoutPlaceNew: 저장된 자리로, 안 들어가면 저장된 영역의 맨 끝에 첫 허용 단계로, 넘치면 다른 영역, 없으면 null', () => {
  const lay = L.layoutDefaults(); const g = L.layoutGutters(1376, 844, 720);
  const f = L.layoutPlaceNew(lay, 'files', g); assert.deepStrictEqual([f.side, f.size, L.layoutResolve(f.layout, g).files.row], ['R', 'm', 6]); assert.strictEqual(lay.w.files.open, false);
  assert.deepStrictEqual([L.layoutPlaceNew(lay, 'sched', g).side, L.layoutPlaceNew(lay, 'sched', g).size], ['L', 's']); // 기본 저장 영역이 왼쪽
  assert.deepStrictEqual([L.layoutPlaceNew(lay, 'cal', g).side, L.layoutPlaceNew(lay, 'cal', g).size], ['L', 'l']);
  lay.w.cal.side = 'R'; assert.strictEqual(L.layoutPlaceNew(lay, 'cal', g).side, 'R');
  lay.w.inbox.size = 't'; assert.strictEqual(L.layoutPlaceNew(lay, 'cal', g).side, 'L'); // 오른쪽은 8행이라 크게(4행)가 안 들어간다
  lay.w.todo.size = 't'; lay.w.files.open = true; lay.w.files.side = 'L'; lay.w.files.size = 'l'; assert.strictEqual(L.layoutPlaceNew(lay, 'cal', g), null);
  assert.strictEqual(L.layoutPlaceNew(L.layoutDefaults(), 'files', L.layoutGutters(836, 844, 560)), null);
  const sv = L.layoutDefaults(); sv.w.files = { ...sv.w.files, side: 'L' }; assert.strictEqual(L.layoutPlaceNew(sv, 'files', g).side, 'L'); // 저장된 영역 먼저
  const end = L.layoutDefaults(); end.w.files = { ...end.w.files, order: 0, size: 't' }; const pe = L.layoutPlaceNew(end, 'files', g); assert.deepStrictEqual([pe.size, pe.layout.w.files.order], ['m', 5]); // 저장된 길게(6행)가 안 들어가면 맨 끝 보통
  const gm = L.layoutGutters(1376, 1000, 910, 'L'); const mp = L.layoutPlaceNew(L.layoutDefaults(), 'files', gm); assert.deepStrictEqual([mp.side, L.layoutResolve(mp.layout, gm).files.index], ['R', 3]); // 합쳐진 영역
  assert.strictEqual(L.layoutPlaceNew(L.layoutDefaults(), 'files', L.layoutGutters(1376, 844, 910, 'L')), null); // 10행이 다 찬다
});
t('layoutNudge: ↑/↓ 순서 앞뒤, ←/→ 반대 영역(합쳐졌으면 무시), Alt+↑/↓ 크기 한 단계, 못 움직이면 moved 거짓, 방향키 아니면 null', () => {
  const g = L.layoutGutters(1376, 844, 720); const lay = L.layoutDefaults();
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
  assert.deepStrictEqual([mu.moved, mu.side, mu.index, mu.layout.w.status.side, xm.status.index, xm.todo.index], [true, 'R', 1, 'L', 0, 1]);
  assert.strictEqual(L.layoutNudge(lay, 'status', 'a', {}, g), null);
  assert.strictEqual(L.cnoteTop(40, null, 8), 40); assert.strictEqual(L.cnoteTop(40, { bottom: 120 }, 8), 128); assert.strictEqual(L.cnoteTop(300, { bottom: 120 }, 8), 300);
});
