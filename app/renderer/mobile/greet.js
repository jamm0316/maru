'use strict';
// @MX:NOTE 폰을 열면 마루가 먼저 말을 거는 때와 권할 일을 고르는 규칙(mobile R27). 순수 함수라 시험에서 본다
// @MX:SPEC docs/specs/mobile.md
/* global module */
(function () {
const HOUR = 3600000;
const GAP_MS = HOUR; // 이만큼 비웠다가 열면 말을 건다(사용자 결정 2026-12-24). 뜸하거나 잦으면 이 값만 바꾼다
const REST_MS = 24 * HOUR; // 한 번 권한 일은 하루 쉰다
const NO_MS = 7 * 24 * HOUR; // 「다음에요」를 누른 일은 7일 쉰다(할 일의 안 함 표시와 같은 기간)
const SENT_MS = 5 * 60000; // 폰에서 보낸 때와 맥 기록의 때가 이 안이면 같은 말이다(보내기 지연·시계 차이)
// last: 이 칸을 폰에서 마지막으로 본 때, lastAt: 대화의 마지막 기록, askAt: 사용자가 마지막으로 한 말, sentAt: 폰에서 마지막으로 보낸 때(모두 ms, 없으면 0)
function due({ now, last, lastAt, askAt, sentAt }) {
  if (now - last < GAP_MS || now - lastAt < GAP_MS) return false;
  const byPhone = askAt <= last || (sentAt > 0 && Math.abs(askAt - sentAt) < SENT_MS);
  return !(last > 0 && lastAt > last && byPhone); // 폰에서 묻고 나간 뒤 온 답은 아직 못 읽었다: 그 답이 먼저다(그 뒤 맥에서 말했으면 읽은 것이다)
}
function hello({ now, last }) {
  const h = new Date(now).getHours();
  if (h >= 5 && h < 11) return 'grMorning';
  return !last ? 'grHi' : now - last >= 48 * HOUR ? 'grLong' : 'grBack';
}
const keyOf = (space, title) => space + '\n' + title;
// 쉬는 일(rest: { 열쇠: 끝나는 ms })을 뺀 첫 항목
function pick(list, rest, space, now) { return (Array.isArray(list) ? list : []).find((x) => x && x.title && x.prompt && !(rest[keyOf(space, x.title)] > now)) || null; }
function restAdd(rest, space, title, until, now) { return { ...Object.fromEntries(Object.entries(rest).filter((x) => x[1] > now).slice(-60)), [keyOf(space, title)]: until }; }
// 인사는 대화 기록에 없어 마루가 「응」의 뜻을 모른다: 글 전체가 맞장구일 때만 참
const YES = /^(응|어|웅|네|넵|넹|예|그래|그래요|좋아|좋아요|좋습니다|오케이|ㅇㅇ|ㅇㅋ|콜|해줘|해줘요|해주세요|해볼게|해볼게요|해보자|yes|yeah|yep|sure|ok|okay|doit|letsdoit|soundsgood)+$/i;
function isYes(text) { return YES.test(String(text || '').slice(0, 40).replace(/[^\p{L}]+/gu, '')); }
const api = { GAP_MS, REST_MS, NO_MS, due, hello, pick, restAdd, isYes };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else globalThis.MaruGreet = api;
})();
