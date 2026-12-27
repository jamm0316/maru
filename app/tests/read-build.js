'use strict';
// 작업 중 칸의 조립 골격(reading-view.md R33): 단계 판정·블록 걸음·신호 연결
const { assert, L, I, fs, path, t, srcText, APP_DIR } = require('./helpers');
t('buildPhase: 30초 넘으면 long, 도는 도구가 없고 신호가 15초 넘게 없으면 quiet, 2분 넘으면 quietLong', () => {
  const now = 1000000; const p = (o) => L.buildPhase({ now, turnAt: now - 5000, lastSignalAt: now - 1000, running: false, ...o });
  assert.deepStrictEqual(p({}), { long: false, quiet: false, quietLong: false, quietSec: 0 });
  assert.strictEqual(p({ turnAt: now - 30000 }).long, false);
  assert.strictEqual(p({ turnAt: now - 30001 }).long, true);
  assert.strictEqual(p({ lastSignalAt: now - 15000 }).quiet, false);
  assert.deepStrictEqual(p({ lastSignalAt: now - 20500 }), { long: false, quiet: true, quietLong: false, quietSec: 20 });
  assert.strictEqual(p({ lastSignalAt: now - 120000 }).quietLong, false);
  assert.strictEqual(p({ lastSignalAt: now - 120001 }).quietLong, true);
  const busy = p({ lastSignalAt: now - 300000, running: true }); assert.strictEqual(busy.quiet, false); assert.strictEqual(busy.quietLong, false); // 도는 도구가 있으면 조용함이 아니다
  assert.strictEqual(p({ lastSignalAt: 0 }).quiet, false); // 신호를 모르면 조용하다고 하지 않는다
  for (const v of [null, undefined, 5, {}, { now: NaN }]) assert.deepStrictEqual(L.buildPhase(v), { long: false, quiet: false, quietLong: false, quietSec: 0 });
});
t('revealSeenStep·revealVerdict: 캔버스를 본 시간을 질문(턴)별로 모으고, 1.5초 넘게 본 그 턴의 답변만 짠다(R21)', () => {
  let s = null; s = L.revealSeenStep(s, 'w', '100', 0, 160); assert.strictEqual(s.ms, 0); assert.strictEqual(s.h, 160);
  assert.strictEqual(L.revealVerdict(s, 'w', '100', 100), 'short');
  s = L.revealSeenStep(s, 'w', '100', 1000, 0); s = L.revealSeenStep(s, 'w', '100', 2000, 150); assert.strictEqual(s.ms, 2000); assert.strictEqual(s.h, 150);
  assert.strictEqual(L.revealVerdict(s, 'w', '100', 9000), 'ok', '마지막으로 본 뒤 7초가 지나도 같은 턴이면 짠다(훅이 늦게 써도)');
  assert.strictEqual(L.revealVerdict(s, 'w', '100', 2000 + L.REVEAL_STALE_MS + 1), 'stale');
  assert.strictEqual(L.revealVerdict(s, 'x', '100', 2500), 'other-ws'); assert.strictEqual(L.revealVerdict(s, 'w', '200', 2500), 'other-turn'); assert.strictEqual(L.revealVerdict(null, 'w', '100', 0), 'unseen');
  const g = L.revealSeenStep(L.revealSeenStep(null, 'w', '1', 0, 160), 'w', '1', 60000, 0); assert.strictEqual(g.ms, 2000, '숨었다 다시 보인 틈은 2초까지만 센다');
  assert.strictEqual(L.revealSeenStep(s, 'w', '300', 3000, 160).ms, 0, '새 질문이면 처음부터');
  assert.strictEqual(L.revealSeenStep(s, '', '100', 3000, 1), s, '작업 공간·질문을 모르면 그대로');
});
t('buildCellPick: 쓰는 칸을 피해 무작위로 고르고, 빈 칸이 없으면 -1. 파문 4 상한', () => {
  const all = L.BUILD_COLS * L.BUILD_ROWS; assert.strictEqual(all, 24);
  assert.strictEqual(L.buildCellPick([], () => 0), 0);
  assert.strictEqual(L.buildCellPick([0, 1], () => 0), 2);
  assert.strictEqual(L.buildCellPick([], () => 0.9999), all - 1);
  assert.strictEqual(L.buildCellPick(Array.from({ length: all }, (_, i) => i), () => 0), -1);
  assert.strictEqual(L.buildCellPick(null, () => NaN), 0);
  for (let i = 0; i < 50; i++) { const c = L.buildCellPick([3, 4, 5]); assert.ok(c >= 0 && c < all && ![3, 4, 5].includes(c)); }
  assert.strictEqual(L.BUILD_MARKS_MAX, 4); assert.strictEqual(L.buildMarkText, undefined); // 글 표지는 없다
});
t('buildItemsInfo: 끝난 수·도는 도구·마지막 신호(시작 또는 시작+걸린 시간)', () => {
  assert.deepStrictEqual(L.buildItemsInfo(null), { done: 0, running: false, last: 0 });
  const r = L.buildItemsInfo([{ at: 1000, done: true, ms: 500 }, { at: 3000, done: false }, { at: 'x' }, null]);
  assert.deepStrictEqual(r, { done: 1, running: true, last: 3000 });
  assert.strictEqual(L.buildItemsInfo([{ at: 1000, done: true, ms: 4000 }]).last, 5000);
});
t('buildSigFold: 처음 받은 값은 기준선(n 이 늘지 않음), 이후 바뀔 때만 증가, 새로 만들면 다시 기준선', () => {
  let s = L.buildSigFold(null); assert.deepStrictEqual(s, { v: null, base: false, n: 0 });
  s = L.buildSigFold(s, 5000); assert.deepStrictEqual(s, { v: 5000, base: true, n: 0 });
  s = L.buildSigFold(s, 5000); assert.strictEqual(s.n, 0);
  s = L.buildSigFold(s, 6000); assert.strictEqual(s.n, 1);
  assert.strictEqual(L.buildSigFold(s, NaN), s); assert.strictEqual(L.buildSigFold(s, undefined), s);
  assert.strictEqual(L.buildSigFold(L.buildSigFold(null), 0).n, 0); // 0 도 기준선
  const z = L.buildSigFold(null, '[]'); assert.strictEqual(z.n, 0); assert.strictEqual(L.buildSigFold(z, '[1]').n, 1); // 문자열 서명도 처음 값은 기준선
});
t('buildHasSurf: 마지막 항목이 답변이면 이전 턴 서피스로 치지 않는다', () => {
  const u = (at) => ({ role: 'user', at }); const a = (at) => ({ role: 'assistant', at });
  assert.strictEqual(L.buildHasSurf([u(10)], [10]), true);
  assert.strictEqual(L.buildHasSurf([u(10), a(11)], [10]), false);
  assert.strictEqual(L.buildHasSurf([u(10), a(11), u(20)], [10]), false);
  assert.strictEqual(L.buildHasSurf([u(10), a(11), u(20)], [20]), true);
  assert.strictEqual(L.buildHasSurf([], [1]), false); assert.strictEqual(L.buildHasSurf(null, null), false);
});
t('buildStage: 숨김 0, 오래 1, 조용 2, 아주 오래 3', () => {
  const p = (o) => ({ long: false, quiet: false, quietLong: false, ...o });
  assert.strictEqual(L.buildStage(p({}), false), 0); assert.strictEqual(L.buildStage(p({ long: true }), false), 1);
  assert.strictEqual(L.buildStage(p({ long: true, quiet: true }), false), 2); assert.strictEqual(L.buildStage(p({ quiet: true, quietLong: true }), false), 3);
  assert.strictEqual(L.buildStage(p({ quietLong: true }), true), 0); assert.strictEqual(L.buildStage(null, false), 0);
});
t('actHead: 확인 대기 > 오래 걸림 > 조용함 > 일하는 중 > 생각하는 중', () => {
  const ph = (o) => ({ long: false, quiet: false, quietLong: false, quietSec: 0, ...o });
  assert.strictEqual(L.actHead({ ph: ph({}), n: 0 }).kind, 'think');
  assert.deepStrictEqual(L.actHead({ ph: ph({}), n: 3 }), { kind: 'work', n: 3, sec: 0 });
  assert.deepStrictEqual(L.actHead({ ph: ph({ quiet: true, quietSec: 20 }), n: 3 }), { kind: 'quiet', n: 3, sec: 20 });
  assert.strictEqual(L.actHead({ ph: ph({ quiet: true, quietLong: true, quietSec: 130 }), n: 3 }).kind, 'long');
  assert.strictEqual(L.actHead({ wait: true, ph: ph({ quiet: true }), n: 3 }).kind, 'wait');
  assert.strictEqual(L.actHead(null).kind, 'think');
  assert.strictEqual(L.actErrCount([{ err: true }, { done: true }, null, { err: 1 }]), 2); assert.strictEqual(L.actErrCount(undefined), 0);
});
t('활동 상자 머리(C안): 문구 키 한영 짝·머리 누르기·aria-expanded·턴이 바뀌면 접힘·오류 N(원문 검사)', () => {
  const core = srcText('renderer/renderer-core.js'); const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8');
  for (const k of ['think', 'work', 'quiet', 'wait']) for (const lg of ['ko', 'en']) assert.ok(I.STR[lg]['read.act.head.' + k], k + ' ' + lg);
  for (const k of ['read.act.err', 'read.act.steps', 'read.act.steps.close']) for (const lg of ['ko', 'en']) assert.ok(I.STR[lg][k], k + ' ' + lg);
  assert.strictEqual(I.STR.ko['read.act.head.think'], '생각하는 중'); assert.strictEqual(I.STR.ko['read.act.head.wait'], '확인을 기다려요');
  assert.strictEqual(I.STR.ko['read.act.head.work'].replace('{n}', '4'), '일하는 중 · 도구 4번'); assert.strictEqual(I.STR.ko['read.act.head.quiet'].replace('{t}', '4초'), '잠깐 조용해요 · 4초 전');
  assert.ok(!/read\.act\.busy/.test(core), '머리에 「작업 중」을 쓰지 않는다');
  assert.ok(core.includes("readActHead.setAttribute('role', 'button')") && core.includes('readActHead.tabIndex = 0') && /e\.key === 'Enter' \|\| e\.key === ' '/.test(core), '키보드로 누른다');
  assert.ok(core.includes("setAttribute('aria-expanded', String(readActExpanded))"), 'aria-expanded 를 맞춘다');
  assert.ok(/function readBuildReset\(\)[^}]*readActSetExpanded\(false\)/.test(core) && /readActOpen = false; readActSetExpanded\(false\)/.test(core), '턴이 바뀌거나 상자가 꺼지면 접는다(저장하지 않는다)');
  assert.ok(core.includes("T('read.act.err', { n: ec })") && core.includes('readSumErrText(turn)'), '머리와 요약 줄에 오류 N');
  assert.ok(/\.read-act:not\(\.is-open\) \.read-act-rows-host\{display:none\}/.test(css), '목록은 평소 접힌다');
  assert.ok(/\.read-act-err\{color:var\(--mute\)/.test(css), '오류 글은 경고색이 아니다');
});
t('답변 글의 줄: 글만 720px 에서 줄을 바꾸고 표·코드에는 걸지 않는다(ui-theme R14)', () => {
  const css = srcText('renderer/style.css');
  assert.ok(css.includes('.read-a>:is(p,ul,ol,blockquote,.read-h){max-width:720px;word-break:keep-all}'), '글만 고른다');
  assert.ok(css.includes('html[lang="en"] .read-a>:is(p,ul,ol,blockquote,.read-h){word-break:normal}'), '영문은 되돌린다');
  assert.ok(/\.read-col\{width:100%;max-width:1200px/.test(css), '대화 폭은 그대로 둔다');
});
t('작업 중 칸: 터미널 미리보기를 그리지 않고 조립 골격·신호 연결이 있다(원문 검사)', () => {
  const core = srcText('renderer/renderer-core.js'); const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8');
  assert.ok(!/readPeek|read-peek|read\.peek/.test(core + css + fs.readFileSync(path.join(APP_DIR, 'i18n.js'), 'utf8')), '미리보기 흔적이 없다');
  assert.ok(core.includes("el('div', 'read-build')") && core.includes("setAttribute('aria-hidden', 'true')"));
  assert.ok(!/readActT\.setAttribute\('aria-live'/.test(core), '머리(시간이 도는 줄)에는 aria-live 를 달지 않는다');
  assert.ok(/readBuildSr\.setAttribute\('aria-live', 'polite'\)/.test(core) && core.includes("el('span', 'sr-only')") && core.includes('Lib.buildStage('), '숨긴 별도 노드가 단계가 바뀔 때만 알린다');
  assert.ok(/readBuildEl\.hidden = hide; if \(hide \|\| ph\.quiet\) readBuildClear\(\)/.test(core), '숨기거나 조용해지면 표지·흐린 점을 걷는다');
  const rd = srcText('renderer/renderer-read.js'); assert.ok(/function readLiveDraft\(m, i\) \{\n\s*if \(window\.matchMedia && window\.matchMedia\('\(prefers-reduced-motion: reduce\)'\)\.matches\) return;/.test(rd), '움직임을 줄이면 윤곽 단계를 건너뛴다');
  assert.ok(/@media \(prefers-reduced-motion:reduce\)\{[^\n]*\.read-build::before,\.read-build::after,\.read-build-ripple\{display:none\}[^\n]*\.read-live-ol\{display:none\}/.test(css));
  assert.ok(srcText('main/state.js').includes('signalRealCache'), 'realpath 캐시');
  assert.ok(srcText('renderer/renderer-read.js').includes('readLiveFresh'), '새 턴 첫 서피스 연출');
  assert.ok(core.includes('res.lastSignalAt'), 'act:get 의 lastSignalAt 을 받는다');
  assert.ok(srcText('main/read-send.js').includes('lastSignalAt') && srcText('main/state.js').includes('function readSignalAtOf'));
  const rv = srcText('renderer/renderer-read.js') + srcText('renderer/renderer-core.js');
  assert.ok(/function readRevealCheck\(hidden\)/.test(rv) && rv.includes("readRevealCheck(false);") && rv.includes("readRevealCheck(true); return;"), '답변 짜임은 렌더 끝에서만 판정한다(live-surface.md R21)');
  assert.ok(/if \(readRevealLastId !== readCurId\) \{[^\n]*return; \}/.test(rv), '작업 공간을 옮기거나 처음 그릴 때는 짜지 않는다');
  assert.ok(rv.includes("const verdict = Lib.revealVerdict(readRevealSeen, readCurId, Lib.readLastQKey(readItems), Date.now())") && rv.includes("if (verdict !== 'ok')"), '캔버스를 이 턴에 본 적이 없는 답변은 그대로 놓는다(턴으로 묶는다)');
  assert.ok(rv.includes('readRevealPend = { key, h: seen.h, until: Date.now() + 4000 }') && rv.includes('if (readRevealTry(key, p.h, null)) readRevealPend = null;'), '노드가 늦게 생기는 답변은 4초까지 다시 찾는다');
  assert.ok(rv.includes("readRevealing.key === ik && readRevealing.node.parentNode === readList"), '짜이는 중에는 같은 답변 노드를 둔다');
  assert.ok(core.includes("if (!readBuildEl.hidden && !readActEl.hidden && document.visibilityState === 'visible') readRevealSeen = Lib.revealSeenStep(readRevealSeen, readCurId, Lib.readLastQKey(readItems), Date.now(), readBuildEl.offsetHeight);"), '캔버스가 보이는 동안 그 질문의 시간과 높이를 모은다');
  assert.ok(srcText('preload.js').includes("readDiag: (line) => ipcRenderer.send('read:diag'") && srcText('main/read-send.js').includes("ipcMain.on('read:diag'") && srcText('main/read-send.js').includes("'reveal.log'"), '짜임 판정을 reveal.log 에 남긴다');
  assert.ok(core.includes('function readReset() { readRevealStop(false); readRevealPend = null; readRevealLastId = null; readRevealSeen = null;') && core.includes("if (!wrap.isConnected) { readRevealStop(false, 'detached'); return; }"), '작업 공간을 옮기거나 노드가 떼어지면 멈춘다');
  assert.ok(/wrap\.style\.transition = 'height ' \+ G \+ 'ms [^']*'; wrap\.style\.height = H \+ 'px';/.test(core), '캔버스 높이에서 실제 높이로 커진다');
  assert.ok(rv.includes('n.dataset.ik === key') && rv.includes('wrap.dataset.ik = ik'), '그 답변의 노드에만 건다');
  assert.ok(/\.read-reveal-grid,\.read-reveal-ol\{display:none\}/.test(css), '움직임을 줄이면 격자·윤곽 없음');
  for (const r of ['.read-reveal{position:relative;overflow:hidden;', '.read-reveal .rv-b{opacity:0}', '.read-reveal .rv-b.rv-in{animation:read-live-in ', '.read-reveal-ol.on{opacity:', '.read-reveal-grid.out{opacity:0}']) assert.ok(css.split('\n').some((l) => l.startsWith(r)), '짜임 모양 규칙이 있다(PR 62 에서 지워져 실제 앱에서 한 번에 놓였다): ' + r);
  for (const k of ['read.act.tools', 'read.act.quiet', 'read.act.long']) for (const lg of ['ko', 'en']) assert.ok(I.t(lg, k, { n: 2, t: '5s' }), k + ' ' + lg);
});
t('revealWavePhase·revealHandoffScroll·revealGridBox: 캔버스 자리와 물결을 답변 격자가 이어받는다(R21)', () => {
  assert.strictEqual(L.revealWavePhase(7000, 2800), 1400); assert.strictEqual(L.revealWavePhase(7000, 4100), 2900);
  for (const [c, p] of [[NaN, 2800], [-1, 2800], [100, 0], [null, 2800], [100, NaN]]) assert.strictEqual(L.revealWavePhase(c, p), 0, '못 읽으면 0');
  assert.deepStrictEqual(L.revealHandoffScroll(300, 340, 100, 900), { scrollTo: 140, residual: 0 }, '스크롤 한 번으로 맞춘다');
  assert.deepStrictEqual(L.revealHandoffScroll(300, 340, 895, 900), { scrollTo: 900, residual: 35 }, '끝에 막히면 남는 차이를 돌려준다(답변 노드가 더 아래)');
  assert.deepStrictEqual(L.revealHandoffScroll(300, 260, 10, 900), { scrollTo: 0, residual: -30 }, '위쪽에 막힘');
  assert.deepStrictEqual(L.revealHandoffScroll(NaN, 260, 10, 900), { scrollTo: 10, residual: 0 });
  assert.strictEqual(L.revealGridBox(40, 700, 40.4, 700.5), null, '같으면 손대지 않는다');
  assert.deepStrictEqual(L.revealGridBox(24, 760, 60, 700), { left: -36, width: 760 });
  assert.strictEqual(L.revealGridBox(24, 0, 60, 700), null);
  const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8'); const core = srcText('renderer/renderer-core.js');
  assert.ok(css.includes('.read-reveal-grid.hand{') && /\.read-reveal-grid\.hand\{[^}]*\.9px,transparent 1\.2px[^}]*background-size:8px 8px/.test(css) && /\.read-reveal-grid\.hand\{[^}]*var\(--box\)/.test(css), '격자 규격은 캔버스와 같다(8px 간격 .9px, 바탕 --box)');
  assert.ok(css.includes('.read-build::before,.read-reveal-grid.hand::before{') && css.includes('.read-build::after,.read-reveal-grid.hand::after{'), '물결 규칙은 캔버스와 한 곳을 쓴다');
  assert.ok(css.includes('.read-reveal-grid.hand.out{opacity:.3}') && css.includes('animation-play-state:paused'), 'G 에 바깥 격자를 흐리고 물결을 멈춘다');
  assert.ok(core.includes('readBuildEl.getAnimations({ subtree: true })') && core.includes('Lib.revealHandoffScroll(') && core.includes('Lib.revealGridBox('), '캔버스 자리·물결 시점을 잰다');
  const rd = srcText('renderer/renderer-read.js'); const iSnap = rd.indexOf('readRevealSnapNow = readRevealSnap();'); const iAct = rd.indexOf('readActRender(false); // 활동 상자를 보일지');
  assert.ok(iSnap > 0 && iAct > iSnap, '상자를 숨기기(readActRender) 전에 캔버스를 잰다');
  assert.ok(core.includes('readRevealTry(key, p.h, null)') && !/readRevealPend = \{[^}]*snap/.test(core), '노드를 기다렸다 다시 찾을 때는 잰 값을 쓰지 않는다(오래된 자리·물결 시점)');
  assert.ok(/n\.style\.height = ''; n\.style\.transition = ''; n\.style\.transform = ''/.test(core) || (core.includes("n.style.transform = ''")), '짜임이 끊기면 transform 을 걷는다');
});
