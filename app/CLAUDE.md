# app/ 를 고칠 때

데스크톱 앱(Electron)이다. 이 파일은 `app/` 아래 파일을 다룰 때만 읽힌다.

## 찾는 법
- `docs/specs/README.md` 의 도메인 표 → 명세 한 개 → `grep -n '@MX:ANCHOR' <파일>` → 그 줄 주변만 읽는다.
- `main.js`, `renderer/renderer*.js`(스무 파일), `tests/*.js`(주제별 여섯 파일, 각각 1,600줄 안팎) 는 통째로 읽지 않는다. `main.js` 는 4천 줄이 넘는다. `lib/` 의 파일도 필요한 줄만 읽는다.

## 파일의 역할
- `lib/*.js`: 순수 함수(판정, 파싱, 모양 만들기). 주제별 파일 8개다. 한 파일은 자기보다 앞 순서의 파일만 쓴다(순서는 `lib.js` 의 `require` 목록). 새 함수는 그 파일 끝의 `api` 와 `lib.js` 의 이름 목록 두 곳에 넣는다.
- `lib.js`: `lib/` 의 파일을 모아 내보내는 진입점. `require('./lib')` 와 렌더러의 `window.MaruLib` 가 이 객체다. `lib/` 에 파일을 더하면 `lib.js` 의 `require` 목록, `renderer/index.html` 의 script 태그, `tests/helpers.js` 의 `LIB_PARTS` 에 같은 순서로 넣는다.
- `main.js`: 파일·프로세스·IPC. 렌더러가 보낸 값은 여기서 다시 확인한다.
- `preload.js`: 렌더러가 부를 수 있는 IPC 의 전부.
- `renderer/`: 화면. 외부에서 온 글은 `textContent` 로만 그린다. 화면 코드는 `renderer-core.js`, `renderer-startdog.js`, `renderer-read.js`, `renderer-fill.js`, `renderer-kids.js`, `renderer-widgets.js`, `renderer-side.js`, `renderer-prev.js`, `renderer-done.js`, `renderer-notices.js`, `renderer-newws.js`, `renderer-tips.js`, `renderer-rail.js`, `renderer-spaces.js`, `renderer-onboard.js`, `renderer-find.js`, `renderer-recap.js`, `renderer-projects.js`, `renderer-settings.js`, `renderer.js` 스무 파일이다. `index.html` 의 script 태그가 이 순서로 싣는다.
- `renderer/maru3d.js`: PC 화면의 두 발로 선 3D 마루와 친구들(`MaruBody.put`, 종류 5). 모양을 고치면 `tools/make-dogs.js` 로 `renderer/dogs/*.png` 를 다시 만든다. 폰은 `renderer/mobile/dog3d.js` 를 따로 쓴다. 한쪽을 고쳐도 다른 쪽은 바뀌지 않는다.
- `i18n.js`: 화면 문구. 한국어와 영어를 같이 넣는다.

## 제품 전제: 터미널을 쓰지 않는다
사용자 결정(2026-12-04, 12-17 다시 확인). 기획·디자인·개발·검토 모두 이 전제를 먼저 본다.
- 사용자가 터미널을 보거나 열거나 명령을 쳐야만 끝나는 흐름을 만들지 않는다. 로그인·설치·설정·질문 답하기 모두 앱 화면에서 끝난다.
- 앱이 뒤에서 명령을 돌린다(자식 프로세스·숨긴 pty). 입력이 필요하면 앱 화면(카드·입력칸·버튼)이나 브라우저에서 받는다.
- 화면 문구에 「터미널에서 하세요」, 「아래 터미널에서」, `/login` 같은 명령 안내를 쓰지 않는다. 답을 「터미널에서 확인하세요」로 자르지 않는다.
- 「터미널 열기」는 고급 사용자를 위한 선택지로만 남긴다. 기본 흐름이 그것에 기대면 안 된다.
- Claude Code 가 대화형으로만 하는 일(예: `/login`)이 있으면 먼저 비대화형 명령(예: `claude auth login`, `claude auth status`)을 찾는다. 없으면 앱이 숨긴 pty 로 대신 입력하고 화면에서 입력을 받는다.
- 어긴 예: 1.9.1 회사 계정 로그인이 「아래 터미널에서 /login」을 시켜 막혔다.

## 규칙
- 판정은 `lib/` 에 두고 `tests/` 의 주제에 맞는 파일에 시험을 쓴다.
- 색은 `renderer/style.css` 의 `:root` 변수만 쓴다.
- 한 줄 끝의 `//` 주석 뒤에 코드를 붙이지 않는다.
- `@MX:WARN` 구역은 `@MX:REASON` 을 읽고 고친다. 보내기 규칙(`readCanSend*`)은 느슨하게 만들지 않는다. 예외는 둘이다: 읽기 화면 우선 보내기(`readCanSendForce`, `docs/specs/reading-view.md` R26)는 `touched`·`draft` 만 풀고 터미널 화면 확인을 거친다. 화면 확인 길(`readCanSendScreen`, R34)은 끊긴 턴·시작 전·백그라운드 작업만 남은 때를 풀고 같은 화면 확인을 거친다. `waiting` 과 진행 중인 턴(`ux` 가 `busy`)은 풀지 않는다.
- 앱은 Claude Code 의 권한 질문에 스스로 답하지 않는다. 사용자가 읽기 화면의 권한 질문 카드에서 고른 답만 방향키와 Enter 로 넣는다(`termPerm`, `read:perm-pick`, R35). 훅이 답 대기를 알렸고 화면의 질문이 카드와 같을 때만 쓴다. 폴더 신뢰 질문은 마루가 연 하위 세션과 사용자가 만든 프로젝트에서 연 대화에서만 앱이 「예」를 고른다(`termTrust`, `trustYes`, child R34b, projects R7, 사용자 결정 2026-12-25·26). 그 밖의 세션에서는 사용자가 신뢰 질문 카드에서 고른 답만 넣는다(`read:menu-pick`, R19a). 원격 동의 질문에는 답하지 않는다. pty 에 사용자가 쓰지 않은 글을 넣지 않는다. 예외는 둘이다: 읽기 화면 우선 보내기가 터미널 입력줄에 남은 글을 지우는 Ctrl+C 한 번(R26), 읽기 화면의 「자동 압축」과 「대화 지우기」가 보내는 `/compact`·`/clear` 한 줄(R46. 자동 압축은 토글이 켜지고 조건이 모두 맞을 때만, 지우기는 사용자가 확인 창에서 확인했을 때만).
- 화면 배치를 바꾸는 일은 시안을 먼저 보이고 승인을 받는다.
- `main/*.js` 맨 위 `Object.assign(module.exports, {…})` 에 넣는 이름은 `function` 선언으로 쓴다. `const f = () => …` 는 순환 require 때 초기화 전이라 앱이 켜지자마자 죽는다(1.9.4, `docs/wiki/Startup-Crash-1.9.4.md`). `tests/main-load.js` 가 이를 잡는다.

## 확인
- 시험: `cd app && node test.js`. `updater.test.js` 는 돌리지 않는다(바깥 호스트에 접속한다).
- 화면: `MARU_APP_SMOKE=1 MARU_APP_UI=<모드> MARU_APP_WINSIZE=1440x900 MARU_APP_SHOT=<png 경로> ./node_modules/.bin/electron . | head -1`. 모드 이름은 `grep -n "MARU_APP_UI" main.js renderer/renderer*.js` 로 찾는다.
- 캡처에는 실제 작업 이름이 찍힐 수 있다. 공개 자료에 쓰지 않는다.
- 시험과 캡처는 실제 `data/` 를 쓰지 않는다.
