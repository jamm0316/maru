'use strict';
// @MX:NOTE 배포본에 싣지 않을 마루 개발용 구역(maru:dev:begin ~ maru:dev:end)을 CLAUDE.md 에서 빼는 도구
// @MX:SPEC docs/specs/cli-install.md
// 소스 저장소의 CLAUDE.md 에는 마루를 고치는 사람용 지침이 함께 있다. after-pack.js 가 서명 전에 payload 사본에서 그 구역만 뺀다.
const BEGIN = /^<!-- maru:dev:begin\b[^\n]*-->$/; const END = /^<!-- maru:dev:end -->$/;

// 구역이 하나도 없거나 짝이 맞지 않으면 예외(빌드 실패): 조용히 개발용 지침이 나가거나 사용자 지침이 잘리지 않게 한다
function stripDev(text) {
  const out = []; let inside = false; let n = 0;
  for (const line of String(text).split('\n')) {
    if (BEGIN.test(line)) { if (inside) throw new Error('maru:dev:begin 이 겹침'); inside = true; n++; continue; }
    if (END.test(line)) { if (!inside) throw new Error('짝 없는 maru:dev:end'); inside = false; continue; }
    if (line.includes('maru:dev:')) throw new Error('알 수 없는 maru:dev 표지');
    if (!inside) out.push(line);
  }
  if (inside) throw new Error('maru:dev:end 가 없음');
  if (!n) throw new Error('maru:dev 구역이 없음');
  return out.join('\n').trimEnd() + '\n';
}
module.exports = { stripDev };
