'use strict';
// @MX:NOTE 빌드가 코드 서명에 쓸 신원을 환경 변수에서 정한다
// @MX:SPEC docs/specs/app-shell.md
// MARU_SIGN_IDENTITY: 키체인에 있는 코드 서명 인증서의 이름. 없으면 '-'(임시 서명)로 빌드한다.
// 임시 서명은 빌드마다 지정 요구 조건(cdhash)이 달라 macOS 권한이 업그레이드 때 풀린다. 같은 인증서로 서명하면 유지된다.
// 인증서·개인 키·암호는 저장소에 두지 않는다. 이 값은 이름뿐이다.
const ADHOC = '-';
const HELPER_ID = 'com.maru.app.maru-cal';
// 환경 변수 값 -> codesign --sign 에 줄 값. 비었으면 임시 서명. 꼴이 틀리면 던진다(조용히 임시 서명으로 바꾸지 않는다)
function signIdentity(v) {
  if (v === undefined || v === null || v === '') return ADHOC;
  if (typeof v !== 'string') throw new Error('MARU_SIGN_IDENTITY 는 글이어야 합니다');
  const s = v.trim();
  if (!s || s === ADHOC) return ADHOC;
  if (s.startsWith('-') || [...s].length > 200 || /[\u0000-\u001F\u007F]/.test(s)) throw new Error('MARU_SIGN_IDENTITY 의 꼴이 틀렸습니다');
  return s;
}
const isAdhoc = (id) => id === ADHOC;
module.exports = { ADHOC, HELPER_ID, signIdentity, isAdhoc };
