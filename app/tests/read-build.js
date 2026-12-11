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
t('buildMarkText: 도구 이름(mcp 는 끝 이름, 18자)과 턴 시작부터 경과 t+N.Ns, 인자는 넣지 않는다', () => {
  assert.strictEqual(L.buildMarkText({ tool: 'Read', at: 10000, ms: 2400 }, 0), 'Read · t+12.4s');
  assert.strictEqual(L.buildMarkText({ tool: 'mcp__maru__surface_put', at: 5000, ms: null }, 4000), 'surface_put · t+1.0s');
  assert.strictEqual(L.buildMarkText({ tool: 'AVeryLongToolNameThatGoesOn', at: 1, ms: 0 }, null), 'AVeryLongToolName…');
  assert.strictEqual(L.buildMarkText({ tool: 'Bash', at: 1000 }, 5000), 'Bash'); // 턴 시작보다 앞이면 시간 없이
  for (const v of [null, {}, { tool: '' }, { tool: 5 }]) assert.strictEqual(L.buildMarkText(v, 0), '');
});
t('buildCellPick: 쓰는 칸을 피해 무작위로 고르고, 빈 칸이 없으면 -1. 표지 4·흐린 점 14 상한', () => {
  const all = L.BUILD_COLS * L.BUILD_ROWS; assert.strictEqual(all, 24);
  assert.strictEqual(L.buildCellPick([], () => 0), 0);
  assert.strictEqual(L.buildCellPick([0, 1], () => 0), 2);
  assert.strictEqual(L.buildCellPick([], () => 0.9999), all - 1);
  assert.strictEqual(L.buildCellPick(Array.from({ length: all }, (_, i) => i), () => 0), -1);
  assert.strictEqual(L.buildCellPick(null, () => NaN), 0);
  for (let i = 0; i < 50; i++) { const c = L.buildCellPick([3, 4, 5]); assert.ok(c >= 0 && c < all && ![3, 4, 5].includes(c)); }
  assert.strictEqual(L.BUILD_MARKS_MAX, 4); assert.strictEqual(L.BUILD_AMB_MAX, 14); assert.strictEqual(L.BUILD_AMB_PER_TICK, 4);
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
t('작업 중 칸: 터미널 미리보기를 그리지 않고 조립 골격·신호 연결이 있다(원문 검사)', () => {
  const core = srcText('renderer/renderer-core.js'); const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8');
  assert.ok(!/readPeek|read-peek|read\.peek/.test(core + css + fs.readFileSync(path.join(APP_DIR, 'i18n.js'), 'utf8')), '미리보기 흔적이 없다');
  assert.ok(core.includes("el('div', 'read-build')") && core.includes("setAttribute('aria-hidden', 'true')"));
  assert.ok(!/readActT\.setAttribute\('aria-live'/.test(core), '머리(시간이 도는 줄)에는 aria-live 를 달지 않는다');
  assert.ok(/readBuildSr\.setAttribute\('aria-live', 'polite'\)/.test(core) && core.includes("el('span', 'sr-only')") && core.includes('Lib.buildStage('), '숨긴 별도 노드가 단계가 바뀔 때만 알린다');
  assert.ok(/addEventListener\('animationcancel'/.test(core), '흐린 점은 끝·취소 둘 다에서 걷는다');
  assert.ok(/readBuildEl\.hidden = hide; if \(hide \|\| ph\.quiet\) readBuildClear\(\)/.test(core), '숨기거나 조용해지면 표지·흐린 점을 걷는다');
  assert.ok(/readBuildAmbient\(\) \{[^\n]*\n\s*if \(readBuildEl\.hidden \|\| readBuildEl\.classList\.contains\('quiet'\) \|\| readCalmMotion\(\)/.test(core), '흐린 점은 조용함·숨김·움직임 줄임에서 멈춘다');
  const rd = srcText('renderer/renderer-read.js'); assert.ok(/function readLiveDraft\(m, i\) \{\n\s*if \(window\.matchMedia && window\.matchMedia\('\(prefers-reduced-motion: reduce\)'\)\.matches\) return;/.test(rd), '움직임을 줄이면 윤곽 단계를 건너뛴다');
  assert.ok(/@media \(prefers-reduced-motion:reduce\)\{[^\n]*\.read-build-amb\{display:none\}[^\n]*\.read-live-ol\{display:none\}/.test(css));
  assert.ok(srcText('main/state.js').includes('signalRealCache'), 'realpath 캐시');
  assert.ok(srcText('renderer/renderer-read.js').includes('readLiveFresh'), '새 턴 첫 서피스 연출');
  assert.ok(core.includes('res.lastSignalAt'), 'act:get 의 lastSignalAt 을 받는다');
  assert.ok(srcText('main/read-send.js').includes('lastSignalAt') && srcText('main/state.js').includes('function readSignalAtOf'));
  const rv = srcText('renderer/renderer-read.js') + srcText('renderer/renderer-core.js');
  assert.ok(/function readRevealCheck\(hidden\)/.test(rv) && rv.includes("readRevealCheck(false);") && rv.includes("readRevealCheck(true); return;"), '답변 짜임은 렌더 끝에서만 판정한다(live-surface.md R21)');
  assert.ok(/if \(readRevealLastId !== readCurId\) \{[^\n]*return; \}/.test(rv), '작업 공간을 옮기거나 처음 그릴 때는 짜지 않는다');
  assert.ok(/arm\.id !== readCurId \|\| Date\.now\(\) - arm\.at > 5000 \|\| arm\.at - arm\.since < 1500\) return;/.test(rv), '캔버스를 본 적이 없는 답변은 그대로 놓는다');
  assert.ok(rv.includes("readRevealing.key === ik && readRevealing.node.parentNode === readList"), '짜이는 중에는 같은 답변 노드를 둔다');
  assert.ok(core.includes('readRevealArm = { id: readCurId, at: now, since: keep ? readRevealArm.since : now, h: readBuildEl.offsetHeight }'), '캔버스가 보일 때 높이를 적는다');
  assert.ok(core.includes('function readReset() { readRevealStop(false);') && /if \(!wrap\.isConnected\) \{ readRevealStop\(false\); return; \}/.test(core), '작업 공간을 옮기거나 노드가 떼어지면 멈춘다');
  assert.ok(/wrap\.style\.transition = 'height ' \+ G \+ 'ms [^']*'; wrap\.style\.height = H \+ 'px';/.test(core), '캔버스 높이에서 실제 높이로 커진다');
  assert.ok(rv.includes('n.dataset.ik === key') && rv.includes('wrap.dataset.ik = ik'), '그 답변의 노드에만 건다');
  assert.ok(/\.read-reveal-grid,\.read-reveal-ol\{display:none\}/.test(css), '움직임을 줄이면 격자·윤곽 없음');
  for (const k of ['read.act.tools', 'read.act.quiet', 'read.act.long']) for (const lg of ['ko', 'en']) assert.ok(I.t(lg, k, { n: 2, t: '5s' }), k + ' ' + lg);
});
