'use strict';
// 작업 중 칸의 진행 체크리스트(reading-view.md R33a): 판정 함수·원문 검사
const { assert, L, I, fs, path, t, srcText, APP_DIR } = require('./helpers');
t('actChkOn: 도구 기록이 있고 서피스·확인 대기·압축 중이 아닐 때만 체크리스트(R33a)', () => {
  assert.strictEqual(L.actChkOn({ n: 1, surf: false, calm: false }), true);
  assert.strictEqual(L.actChkOn({ n: 0 }), false, '기록이 없으면 물결');
  assert.strictEqual(L.actChkOn({ n: 3, surf: true }), false, '서피스가 맡은 턴(R9)');
  assert.strictEqual(L.actChkOn({ n: 3, calm: true }), false, '확인 대기·압축 중');
  for (const v of [null, undefined, 5, {}, { n: NaN }, { n: '2' }]) assert.strictEqual(L.actChkOn(v), false);
});
t('actChkInfo: 끝난·실패·도는 줄을 센다. 도는 줄이 없고 줄이 있으면 allDone', () => {
  assert.deepStrictEqual(L.actChkInfo([{ done: true }, { done: true, err: true }, {}]), { done: 2, err: 1, run: 1, total: 3, allDone: false });
  assert.strictEqual(L.actChkInfo([{ done: true }, { done: true, err: true }]).allDone, true);
  assert.strictEqual(L.actChkInfo([]).allDone, false);
  assert.deepStrictEqual(L.actChkInfo(null), { done: 0, err: 0, run: 0, total: 0, allDone: false });
});
t('원문: 체크리스트는 물결 칸 안에 놓이고 배색은 :root 변수만, 주황·고정 색이 없고, 움직임 줄임에서 멈춘다', () => {
  const css = srcText('renderer/style.css'); const core = srcText('renderer/renderer-core.js');
  const rules = css.split('\n').filter((l) => /^\.read-build\.chk|^\.read-chk|^\.read-act\.is-chk|@keyframes read-chk-in/.test(l)).join('\n');
  assert.ok(rules.includes('.read-build.chk{height:auto;min-height:160px'), '물결 칸의 높이를 잇는다');
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgb\(|--warn|--amber|orange/.test(rules), '고정 색·주황 없음');
  assert.ok(/prefers-reduced-motion:reduce\)\{[^\n]*\.read-build\.chk \.read-chk\{animation:none\}/.test(css));
  assert.ok(/readBuildEl\.append\(readChkEl\)/.test(core) && /readChkPaint\(mine\)/.test(core), '도구 기록으로 앱이 직접 그린다');
  assert.ok(/readChkSeen\) readSumOpen = true/.test(core), '끝난 뒤 요약을 펼쳐 목록을 남긴다');
  assert.ok(I.STR.ko['read.act.chk.aria'] && I.STR.en['read.act.chk.aria'], '문구는 한·영 모두');
});
