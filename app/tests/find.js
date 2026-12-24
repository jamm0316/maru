'use strict';
// ⌘F 화면 글 찾기(docs/specs/find.md): 맞추기 계산과 메뉴·화면 연결
const { assert, L, I, fs, path, t, srcText, APP_DIR } = require('./helpers');
const seg = (...xs) => xs.map((x) => (typeof x === 'string' ? { text: x, brk: false } : x));
t('find: 대소문자 무시, 겹치지 않게 센다', () => {
  const r = L.findInSegments([{ text: 'Maru maru MARU aaa', brk: true }], 'maru');
  assert.deepStrictEqual(r.hits.map((h) => h.a), [[0, 0], [0, 5], [0, 10]]);
  assert.deepStrictEqual(L.findInSegments([{ text: 'aaaa', brk: true }], 'aa').hits.length, 2);
});
t('find: 한 덩어리 안에서는 조각을 이어 찾고, 덩어리 경계는 넘지 않는다', () => {
  const r = L.findInSegments(seg('하위 ', '세', '션 보고'), '하위 세션');
  assert.deepStrictEqual(r.hits, [{ a: [0, 0], b: [2, 1] }]);
  assert.strictEqual(L.findInSegments([{ text: 'abc', brk: true }, { text: 'def', brk: true }], 'cd').hits.length, 0);
  assert.strictEqual(L.findInSegments([{ text: 'abc', brk: true }, { text: 'def', brk: false }], 'cd').hits.length, 1);
});
t('find: 끝 자리는 조각 경계에서 앞 조각의 끝', () => {
  const r = L.findInSegments(seg('ab', 'cd'), 'ab');
  assert.deepStrictEqual(r.hits[0], { a: [0, 0], b: [0, 2] });
  const r2 = L.findInSegments(seg('ab', 'cd'), 'cd');
  assert.deepStrictEqual(r2.hits[0], { a: [1, 0], b: [1, 2] });
});
t('find: 빈 글·줄바꿈·너무 긴 글·잘못된 입력은 찾지 않는다', () => {
  for (const q of ['', 'a\nb', 'x'.repeat(L.FIND_Q_MAX + 1), null, 3]) assert.strictEqual(L.findInSegments(seg('a\nb x'), q).hits.length, 0);
  assert.strictEqual(L.findInSegments(null, 'a').hits.length, 0);
  assert.strictEqual(L.findInSegments([null, { text: 7 }, { text: 'a' }], 'a').hits.length, 1);
});
t('find: 최대 개수를 넘으면 more', () => {
  const r = L.findInSegments([{ text: 'a'.repeat(10), brk: true }], 'a', 4);
  assert.strictEqual(r.hits.length, 4); assert.strictEqual(r.more, true);
  assert.strictEqual(L.findInSegments([{ text: 'a'.repeat(4), brk: true }], 'a', 4).more, false);
});
t('find: 소문자로 바꾸면 길이가 달라지는 글은 그대로 비교(위치 어긋남 없음)', () => {
  const r = L.findInSegments([{ text: 'İx Ab', brk: true }], 'Ab');
  assert.deepStrictEqual(r.hits[0], { a: [0, 3], b: [0, 5] });
});
t('find: 번호 옮기기는 끝에서 돈다, 개수 표시', () => {
  assert.strictEqual(L.findStep(2, 3, 1), 0); assert.strictEqual(L.findStep(0, 3, -1), 2); assert.strictEqual(L.findStep(-1, 3, 1), 0);
  assert.strictEqual(L.findStep(-1, 3, -1), 2); assert.strictEqual(L.findStep(0, 0, 1), -1);
  assert.strictEqual(L.findCountLabel(0, 12, false), '1/12'); assert.strictEqual(L.findCountLabel(2, 1000, true), '3/1000+'); assert.strictEqual(L.findCountLabel(-1, 0, false), null);
});
t('find: 앱 메뉴 ⌘F·⌘G·⇧⌘G 가 ui:find 를 보내고 preload 가 세 값만 넘긴다', () => {
  const m = srcText('main/workspaces.js');
  for (const [acc, d] of [['CmdOrCtrl+F', 'open'], ['CmdOrCtrl+G', 'next'], ['CmdOrCtrl+Shift+G', 'prev']]) assert.ok(new RegExp("accelerator: '" + acc.replace(/\+/g, '\\+') + "'[^\\n]*sendToRenderer\\('ui:find', '" + d + "'\\)").test(m), acc);
  for (const r of ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll']) assert.ok(m.includes("{ role: '" + r + "' }"), r);
  assert.ok(m.includes("{ role: 'editMenu', label: tr('menu.edit'), submenu: ["));
  assert.ok(/if \(findOn\) \{ e\.preventDefault\(\); findClose\(true\); return; \}/.test(srcText('renderer/renderer-read.js')), '읽기 화면 Esc 가 찾기를 먼저 닫는다');
  const p = srcText('preload.js');
  assert.ok(/onFind: \(cb\) => \{ ipcRenderer\.on\('ui:find', \(_e, d\) => \{ if \(d === 'open' \|\| d === 'next' \|\| d === 'prev'\) cb\(d\);/.test(p));
});
t('find: 화면 연결(막대·스크립트 순서·문구·Esc 는 멈추기로 가지 않음)', () => {
  const html = fs.readFileSync(path.join(APP_DIR, 'renderer', 'index.html'), 'utf8');
  for (const id of ['find-bar', 'find-in', 'find-n', 'find-prev', 'find-next', 'find-x']) assert.ok(html.includes('id="' + id + '"'), id);
  assert.ok(html.indexOf('src="renderer-find.js"') > html.indexOf('src="renderer-onboard.js"') && html.indexOf('src="renderer-find.js"') < html.indexOf('src="renderer.js"'));
  assert.ok(html.indexOf('src="../lib/find-text.js"') > html.indexOf('src="../lib/space-ask.js"') && html.indexOf('src="../lib/find-text.js"') < html.indexOf('src="../lib.js"'));
  const rn = srcText('renderer/renderer-find.js');
  assert.ok(/e\.key === 'Escape'\) \{ e\.preventDefault\(\); e\.stopPropagation\(\); findClose\(true\)/.test(rn));
  assert.ok(!/innerHTML/.test(rn));
  assert.ok(/findInit\(\)/.test(srcText('renderer/renderer.js')));
  for (const k of ['menu.edit', 'menu.find', 'menu.findNext', 'menu.findPrev', 'menu.speech', 'find.aria', 'find.ph', 'find.none', 'find.prev.aria', 'find.next.aria', 'find.close.aria', 'find.count.aria']) {
    for (const lg of ['ko', 'en']) assert.ok(I.t(lg, k) && I.t(lg, k) !== k, lg + ' ' + k);
  }
  const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8');
  assert.ok(css.includes('::highlight(maru-find)') && css.includes('::highlight(maru-find-cur)'));
});

t('글자 크기(ui-theme R12): 단계·저장값·최소 창·메뉴', () => {
  assert.strictEqual(L.uiZoomLoad(''), 1.1); assert.strictEqual(L.uiZoomLoad('{"zoom":9}'), 1.1); assert.strictEqual(L.uiZoomLoad('null'), 1.1); assert.strictEqual(L.uiZoomLoad('{"zoom":0.9}'), 0.9);
  assert.strictEqual(L.uiZoomStep(1.1, 1), 1.25); assert.strictEqual(L.uiZoomStep(1.25, 1), 1.5); assert.strictEqual(L.uiZoomStep(1.5, 1), 1.5); assert.strictEqual(L.uiZoomStep(1.1, -1), 1); assert.strictEqual(L.uiZoomStep(0.9, -1), 0.8); assert.strictEqual(L.uiZoomStep(0.8, -1), 0.8); assert.strictEqual(L.uiZoomStep(0.9, 0), 1.1);
  assert.deepStrictEqual(L.uiZoomMinSize(1.1, { width: 1440, height: 875 }), [990, 616]);
  assert.deepStrictEqual(L.uiZoomMinSize(1.25, { width: 1024, height: 640 }), [1024, 640]);
  const area = { x: 0, y: 25, width: 1440, height: 875 };
  assert.strictEqual(L.uiZoomGrow({ x: 900, y: 25, width: 1400, height: 860 }, [1350, 840], area), null); // 이미 크면 자리도 그대로
  assert.deepStrictEqual(L.uiZoomGrow({ x: 400, y: 200, width: 1000, height: 600 }, [1350, 840], area), { x: 90, y: 60, width: 1350, height: 840 });
  assert.deepStrictEqual(L.uiZoomGrow({ x: -200, y: 100, width: 1400, height: 600 }, [1350, 700], area), { x: -200, y: 100, width: 1400, height: 700 }); // 늘지 않은 쪽은 옮기지 않는다
  const m = srcText('main/workspaces.js');
  for (const k of ['CmdOrCtrl+Plus', 'CmdOrCtrl+=', 'CmdOrCtrl+-', 'CmdOrCtrl+0']) assert.ok(m.includes("accelerator: '" + k + "'"), k);
  assert.ok(m.includes("on('dom-ready', uiZoomApply)") && m.includes('zoomFactor: uiZoomNow()'));
  assert.ok(/getZoomFactor\(\); r = \{ x: r\.x \* z/.test(srcText('main/recap.js')), '그림 저장 자리에 배율을 곱한다');
  // 설정 창 「일반」의 드롭다운: 단계는 lib 하나에서, main 은 그 단계만 받는다
  const st = srcText('renderer/renderer-settings.js'); const pre = srcText('preload.js');
  assert.ok(st.includes('out.push(zoomRow())') && st.includes('Lib.UI_ZOOM_STEPS.map('));
  assert.ok(m.includes('if (!L.UI_ZOOM_STEPS.includes(z) || z === uiZoomNow()) return;') && m.includes("sendToRenderer('ui:zoom', z)"));
  for (const c of ['ui-zoom:get', 'ui-zoom:set']) assert.ok(m.includes("ipcMain.handle('" + c + "'") && pre.includes("invoke('" + c + "'"), c);
  for (const k of ['menu.view', 'menu.textBigger', 'menu.textSmaller', 'menu.textReset', 'set.zoom.name', 'set.zoom.desc', 'set.zoom.def']) for (const lg of ['ko', 'en']) assert.ok(I.t(lg, k) !== k, lg + ' ' + k);
});
