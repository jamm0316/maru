# 세션 어댑터(Claude Code 터미널 화면 읽기)
앱은 Claude Code 를 pty 에서 돌리고, 훅·기록 파일로 알 수 없는 상태(권한 질문 상자, 선택 창, 입력줄 상자, 작업 중 표시, Claude Code 화면인지)를 터미널 화면 글로 판별한다. 이 도메인은 그 화면 읽기를 한 모듈(`app/lib/cc-screen.js`)에 모아, Claude Code 의 화면 모양이 바뀌었을 때 고칠 곳과 깨진 곳을 한 곳에서 보이게 한다. 각 판별의 규칙 자체는 원래 명세(reading-view.md R19·R21·R24·R26·R34·R35, app-shell.md)가 정한다.

## 약속
- R1. Claude Code 터미널 화면 글이나 그 출력 바이트를 정규식·문자열 규칙으로 읽어 상태를 가르는 순수 함수와 상수는 모두 `app/lib/cc-screen.js` 에 둔다. 다른 `lib/` 파일, `main/`, `renderer/` 는 화면 글을 직접 정규식으로 가르지 않고 이 모듈의 함수를 부른다.
- R2. `cc-screen` 은 lib 순서에서 `base` 바로 뒤에 온다(`lib.js` 의 require 목록, `renderer/index.html` 의 script 태그, `tests/helpers.js` 의 `LIB_PARTS`). `base` 밖의 lib 파일을 쓰지 않는다.
- R3. 옮긴 함수의 이름, 인자, 돌려주는 값, 판정은 옮기기 전과 같다. `require('./lib')` 와 `window.MaruLib` 로 같은 이름이 그대로 보인다.
- R4. 화면에 기대지 않는 신호는 이 모듈에 넣지 않는다: 훅 상태 파일, 기록(jsonl), 프로세스 이름·조상(`isClaudeFront`, `claudeSeenStep`), 사용자 키 입력 추적(`draftStep`, 붙여넣기 모드 `bpStep`), 터미널(xterm)이 스스로 보내는 응답 가르기(`isTermReply`), 첫 실행 화면 추정(`parseOnboarded` 등 설정 파일·로그인 신호), 시간 판정.
- R5. 판정(보내도 되는지, 멈춰도 되는지 같은 `readCanSend*`, `stopVerdict`)은 제자리에 둔다. 판정은 이 모듈의 읽기 결과를 받아 쓴다.
- R6. `CC_SCREEN` 은 어댑터 서술자다: `id` 는 `claude-code-tui`, `checked` 는 화면 견본을 맞춘 Claude Code 판(문자열). 견본을 새 판으로 바꾸면 이 값도 바꾼다.
- R7. 회귀 견본: `app/tests/cc-screen.js` 가 실제 화면 모양의 견본(권한 상자 옛·새 모양, 선택 창, 평점 질문, 빈·글 있는·접힌·이미지 입력줄 상자, 작업 중 표시, 대기열 표시)을 이 모듈의 읽기 함수 전부에 넣고 기대 값을 맞춘다. Claude Code 를 올린 뒤 이 시험이 깨지면 화면 모양이 바뀐 것이다.

## 흐름
1. 렌더러가 xterm 버퍼에서 화면 줄을 뽑는다(`termScreenLines`). main 은 pty 출력으로 스냅숏을 만든다(`readSnapOf`).
2. 화면 줄을 `cc-screen` 의 읽기 함수에 넣는다: `termPerm`, `termMenu`, `termSurvey`, `termPeek`, `promptBoxCheck`, `promptEdgeRows`, `stopScreenState`, `queueKeyShown` 등.
3. 읽기 결과를 판정 함수(`readCanSend*`, `stopVerdict`, 카드 그리기)가 받는다.
4. 사용자 답을 넣기 직전에는 화면을 다시 읽어 같은 읽기 함수로 비교한다(`read:perm-pick`, `read:menu-pick`).

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| cc-screen | app/lib/cc-screen.js | `const CC_SCREEN =` | 어댑터 서술자와 화면 읽기 함수 모음의 시작 |

## 파일과 데이터
- `app/lib/cc-screen.js`: 화면 읽기 함수와 상수.
- `app/tests/cc-screen.js`: 회귀 견본 시험.

## 시험
- `cd app && node test.js`: 견본 화면 회귀(R7)와 기존 판별 시험.
- 시험이 못 보는 것: 견본에 없는 새 화면 모양. 실제 Claude Code 를 올린 뒤에는 맥에서 권한 질문·선택 창·멈추기를 한 번씩 확인한다.

## 이력
- 노션 「마루 1.6 범위와 이후 아이디어」의 제품·구조 절(세션 어댑터 층). 다음 단계는 Agent SDK 를 두 번째 어댑터로 시험하는 것이다.
