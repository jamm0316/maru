'use strict';
// 작업 중 표시(reading-view.md R33): 단계 판정·머리 한 줄·신호 연결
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
t('작업 중 칸: 터미널 미리보기를 그리지 않고 신호 연결이 있다(원문 검사)', () => {
  const core = srcText('renderer/renderer-core.js'); const css = fs.readFileSync(path.join(APP_DIR, 'renderer', 'style.css'), 'utf8');
  assert.ok(!/readPeek|read-peek|read\.peek/.test(core + css + fs.readFileSync(path.join(APP_DIR, 'i18n.js'), 'utf8')), '미리보기 흔적이 없다');
  assert.ok(!/readActT\.setAttribute\('aria-live'/.test(core), '머리(시간이 도는 줄)에는 aria-live 를 달지 않는다');
  assert.ok(/readBuildSr\.setAttribute\('aria-live', 'polite'\)/.test(core) && core.includes("el('span', 'sr-only')") && core.includes('Lib.buildStage('), '숨긴 별도 노드가 단계가 바뀔 때만 알린다');
  const rd = srcText('renderer/renderer-read.js'); assert.ok(/function readLiveDraft\(m, i\) \{\n\s*if \(window\.matchMedia && window\.matchMedia\('\(prefers-reduced-motion: reduce\)'\)\.matches\) return;/.test(rd), '움직임을 줄이면 윤곽 단계를 건너뛴다');
  assert.ok(/@media \(prefers-reduced-motion:reduce\)\{[^\n]*\.read-live-ol\{display:none\}/.test(css));
  assert.ok(srcText('main/state.js').includes('signalRealCache'), 'realpath 캐시');
  assert.ok(srcText('renderer/renderer-read.js').includes('readLiveFresh'), '새 턴 첫 서피스 연출');
  assert.ok(core.includes('res.lastSignalAt'), 'act:get 의 lastSignalAt 을 받는다');
  assert.ok(srcText('main/read-send.js').includes('lastSignalAt') && srcText('main/state.js').includes('function readSignalAtOf'));
  const all = core + rd + css + srcText('lib/surface-talk.js') + srcText('preload.js') + srcText('main/read-send.js');
  assert.ok(!/read-build-|\.read-build|'read-build'|read-reveal-|readReveal|buildCellPick|revealVerdict|reveal\.log/.test(all), '점 물결·파문 그림과 거기서 이어지던 답변 짜임이 없다(2026-12-30 사용자 결정)');
  assert.ok(rd.includes('if (newAns && !readTail && (near || force)') && core.includes('function readReset() { readAnsId = null;'), '막 온 긴 답은 머리에 멈춘다(R32)');
  for (const k of ['read.act.tools', 'read.act.quiet', 'read.act.long']) for (const lg of ['ko', 'en']) assert.ok(I.t(lg, k, { n: 2, t: '5s' }), k + ' ' + lg);
});
