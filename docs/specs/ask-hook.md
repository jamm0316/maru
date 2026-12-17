# 질문 카드와 질문 훅
모델이 `AskUserQuestion` 도구를 부르면 PreToolUse 훅(`scripts/ask-hook.sh`)이 질문을 파일로 앱에 넘기고, 앱이 읽기 화면에 카드로 그려 사용자의 답을 서명해 돌려준다. 자세한 규격(검증 표, 서명 바이트, 판정 순서)은 `docs/plans/ask-hook.md` 에 있다. 이 명세는 약속과 흐름만 적는다.

## 약속
- R1. 훅은 어떤 오류에서도 출력 없이 종료 코드 0으로 끝난다. 그러면 Claude Code 가 터미널 선택 창을 띄운다. 훅의 표준출력은 답을 넘길 때의 JSON 한 줄뿐이다.
- R2. 훅은 사용자의 답이 없으면 답을 만들지 않는다. 기본값·추측·시간 초과 자동 답이 없다. 앱도 같다.
- R3. 서명이 맞지 않는 답은 받지 않는다. 앱이 시작할 때 RSA-2048 키 쌍을 메모리에만 만든다. 개인키는 파일·환경 변수·로그에 쓰지 않는다. 공개 모듈러스 n 만 `MARU_ASK_PUB` 로 pty 에 넘긴다.
- R4. 서명은 RSASSA-PKCS1-v1_5 + SHA-256 이다. 서명하는 글은 `maru-ask-v2`, `id`, `action`, 질문 순서대로 `<질문 hex>:<답 hex>` 를 `\n` 으로 이은 것이다. `terminal` 답과 `chat` 답도 서명한다(세 줄).
- R5. 약속 버전은 2다. 요청·답의 `v` 가 2가 아니면 받지 않는다.
- R6. 훅과 앱은 질문을 같은 규칙으로 검증한다. 질문 1~4개, 선택지 2~4개. 어긋나면 카드를 띄우지 않는다.
- R7. 앱은 요청의 `pid` 가 그 작업 공간의 pty 프로세스의 후손일 때만 카드를 띄운다. 다른 프로세스가 가짜 요청을 써도 카드가 뜨지 않는다.
- R8. 한 세션에 질문은 하나다. 같은 `id` 의 카드는 하나만 그린다.
- R9. 답 파일은 한 번만 쓴다. 임시 파일에 모드 600으로 쓰고 rename 한다. 자리에 링크나 폴더가 있으면 쓰지 않는다.
- R10. 앱은 `until` 까지 3초보다 적게 남았으면 답을 보내지 않는다.
- R11. 앱은 터미널에 키를 넣지 않는다. 권한 확인 창에는 반응하지 않는다.
- R12. 읽기 화면이 켜진 작업 공간의 질문은 앱이 받는다(읽기 화면 켜짐, 창이 보임, 잠기지 않음, pty 있음). 아니면 `askon` 을 두지 않으므로 터미널 선택 창이 뜬다. 활성 작업 공간인지는 보지 않는다. 다른 작업 공간을 보는 동안 나온 질문은 훅이 맡아 두고, 목록에 확인 필요로 보이며, 사용자가 그 작업 공간을 열면 카드가 뜬다. 기다리는 한도(540초)가 지나면 터미널 선택 창으로 넘어간다.
- R13. 앱은 질문 카드를 받을 수 있었는지의 이력(`askHistPush`, 상태가 바뀔 때만 한 줄, 30줄, 메모리에만)과 거부한 요청의 이유를 기억한다. 터미널로 넘어간 질문(짝 없는 `AskUserQuestion` 활동)이 있으면 읽기 화면의 대기 안내 뒤에 그 시각의 이유 한 줄(`askWhyAt`, 문구 `read.ask.why.*`)을 붙인다. 이 기록은 안내에만 쓰고 판정에는 쓰지 않는다.
- R14. 같은 훅이 PreModelSwitch 훅으로도 붙는다(앱 세션의 `--settings` 와 저장소 `.claude/settings.json`, timeout 600). `prompt_cache_warm` 이 true 일 때만(그때만 Claude Code 가 확인받는다) 질문 하나를 만든다: 머리 「모델 바꾸기」, 글은 두 모델 id·다시 보낼 토큰(`context_tokens`, 1000 이상일 때)·예상 비용(`estimated_cache_write_usd`, 0.01 이상일 때), 선택지 바꾸기·취소(`data/profile.json` 의 lang 이 en 이면 영어). 요청 id 는 `model-<16진수 16자>`. 요청·답 파일, 서명, 기다림은 AskUserQuestion 과 같다. 고른 값이 바꾸기면 `permissionDecision` allow, 취소·더 대화하기면 deny(`hookEventName` PreModelSwitch, `updatedInput` 없음). 터미널로·시간 초과·검증 실패는 출력이 없어 Claude Code 가 평소처럼 터미널에서 묻는다. 시험: `scripts/test-ask.sh` 「모델 바꾸기 확인」.

## 흐름
1. 앱이 `<sid>.askon`(빈 파일)을 만들고 10초마다 mtime 을 갱신한다.
2. 모델이 `AskUserQuestion` 을 부른다. 훅이 환경(`MARU_ASK=1`), `MARU_ASK_PUB`, 입력, `askon` 이 30초 안에 갱신됐는지를 본다.
3. 훅이 `<sid>.ask.json`(`v`, `id`, `pid`, `at`, `until`, `questions`)을 임시 파일 + hard link 로 쓰고 0.3초 간격으로 기다린다. 기본 540초, `MARU_ASK_WAIT` 으로 1~570초.
4. 앱이 1초 주기로 요청을 읽는다(`askReadReq`). 일반 파일·내 소유·64KB 이하·검증 통과일 때만 받는다. `ps` 로 `pid` 의 조상을 최대 16번 따라 올라가 pty 에 닿는지 확인한다.
5. 렌더러가 카드를 그린다. 한 개 고르기, 여러 개 고르기, 직접 입력, "이것에 대해 더 대화하기", "세션 화면에서 답하기"(1.9.3 전 "터미널에서 답하기": 질문을 세션에 돌려주고 읽기 화면의 「세션 화면」 카드를 연다)를 받는다. 모든 질문에 답이 있어야 보낼 수 있다. 고른 것은 주황(`--or`)으로 표시하고, 다시 누르면 풀린다. 직접 입력은 글이 없어도 골라지지만 글이 있어야 보낼 수 있다. 직접 입력 칸의 Enter 는 답이 다 있으면 보낸다.
6. 렌더러가 `read:ask-answer` 를 부른다. main 이 요청이 살아 있는지 다시 보고 값을 만들고 서명해 `<sid>.ask.ans.json` 을 쓴다.
7. 훅이 답을 읽고 검증한다. 통과한 `answer` 면 `permissionDecision: "allow"` 와 `updatedInput`(받은 입력 + `answers`)을 낸다. 선택 창은 생략된다. `chat` 이면 서명이 맞을 때만 `permissionDecision: "deny"` 와 고정된 이유 한 줄(사용자가 답하지 않았고 먼저 대화하려 한다)을 낸다. 서명이 틀리면 출력 없이 끝난다.
8. (`answer` 와 `chat` 모두) 앱이 답을 쓴 뒤 3초 안에 요청 파일이 사라지면 답한 상태(`ok`)를, 3초가 지나도 남아 있으면 실패 상태(`lost`)를 카드에 보인다(`askAckState`). 실패 상태의 문구는 확인하지 못함.
9. 훅이 끝나면 자기가 만든 요청·답·임시 파일만 지운다. 앱을 다시 켜면 남은 `askon` 과 요청을 지운다.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| ask-hook-main | scripts/ask-hook.sh | `def main():` | 훅의 판정 순서와 기다림 반복 |
| ask-hook-valid | scripts/ask-hook.sh | `def valid_questions(qs):` | 질문 검증 규칙(앱과 같다) |
| ask-hook-sig | scripts/ask-hook.sh | `def sig_ok(n, sig, msg):` | 서명을 기대값과 통째로 비교한다 |
| ask-hook-wire | scripts/maru-claude.sh | `[ "${MARU_ASK:-}" = 1 ] \|\| unset MARU_ASK_PUB` | 훅을 붙이고 `MARU_ASK`·`MARU_ASK_PUB` 를 넘기거나 지운다(시작 부분의 `unset MARU_ASK` 도 같은 배선) |
| ask-parse-request | app/lib/list-send.js | `function askParseRequest(text, nowSec) {` | 요청 파일 검증(순수) |
| ask-ancestor | app/lib/list-send.js | `function askAncestorOf(pid, target, ppidOf) {` | pid 가 pty 의 후손인지 판정(순수) |
| ask-sign-text | app/lib/list-send.js | `function askSignText(req, action, answers) {` | 서명할 글 M 을 만든다 |
| ask-build-answer | app/lib/list-send.js | `function askBuildAnswer(req, picks, nowSec) {` | 고른 번호·직접 입력을 답 값으로 바꾸고 검증한다 |
| ask-keypair | app/main/ask.js | `function askKeyPair() {` | 메모리 안의 RSA 키 쌍 |
| ask-askon | app/main/ask.js | `function askonKeep(w, sid, nowMs) {` | `askon` 을 만들고 10초마다 갱신한다 |
| ask-read-req | app/main/ask.js | `function askReadReq(w, sid, nowSec) {` | 요청 파일을 읽어 검증하고 캐시한다 |
| ask-write-ans | app/main/ask.js | `function askWriteAns(sid, text) {` | 답 파일을 임시 파일 + rename 으로 쓴다 |
| ask-poll | app/main/ask.js | `function askPollWs(w, nowMs) {` | 작업 공간마다 `askon` 유지와 요청 읽기를 되풀이한다 |
| ask-answer-ipc | app/main/open-past.js | `ipcMain.handle('read:ask-answer'` | 카드의 답을 받아 검증하고 서명해 쓴다 |
| ask-card | app/renderer/renderer-core.js | `function readAskBuild(a) {` | 질문 카드를 짓는다 |

### 조심할 곳 (@MX:WARN)
| 자리 | 파일 | 붙일 자리 | 이유 |
|---|---|---|---|
| 서명 비교 | scripts/ask-hook.sh | `def sig_ok(n, sig, msg):` | 서명을 파싱하지 않고 기대값과 통째로 비교한다. 느슨해지면 다른 프로세스가 사용자 대신 답을 쓸 수 있다 |
| 키 쌍 | app/main/ask.js | `function askKeyPair() {` | 개인키가 파일·환경 변수·로그로 나가면 서명이 의미를 잃는다 |
| 조상 확인 | app/main/ask.js | `async function askAncestorWalk(pid, target) {` | 이 확인이 가짜 요청을 막는다. 셸 없이 인자 배열로 `ps` 를 부르는 방식을 지킨다 |
| 답 보내기 | app/main/open-past.js | `ipcMain.handle('read:ask-answer'` | 앱이 답을 스스로 만들거나 터미널에 쓰는 코드가 들어가면 R2·R11 이 깨진다 |
| 요청 id 형식 | app/lib/list-send.js | `const ASK_ID_RE = ` | 훅의 `ID_RE` 와 어긋나 있다(아래). 한쪽을 좁히면 다른 쪽 검증이 의미를 잃는다 |

## 파일과 데이터
- 상태 폴더 `data/state/app/`: `<sid>.askon`(앱), `<sid>.ask.json`(훅), `<sid>.ask.ans.json`(앱). `<sid>` 는 Claude 세션 id(영문·숫자·`-`, 8~64자).
- 환경 변수: `MARU_ASK=1`(훅 켜짐), `MARU_ASK_PUB`(공개 n, 소문자 16진수 512자), `MARU_ASK_WAIT`, `MARU_NO_ASK=1`(끔), `AGENT_REFLECTING`(회고 중 끔).
- 훅 배선: `scripts/maru-claude.sh` 가 `--settings` 의 PreToolUse 에 matcher `AskUserQuestion`, timeout 600 을 넣는다. 마루 저장소 루트 세션은 `.claude/settings.json` 에서 온다.
- IPC: `read:ask-answer`(렌더러 → main). 렌더러가 보내는 것은 `askId`, `action`, 고른 번호와 직접 입력뿐이다. 서명과 값은 main 이 만든다.
- 한도: 요청·답 파일 64KB, 답 값 1~2000자, 훅 timeout 600초.

## 시험
- `bash scripts/test-ask.sh`: 훅의 판정 순서, 서명 검증, 파일 정리, 배선. 임시 폴더로 복사해 돈다. `openssl` 이 없으면 서명 묶음을 건너뛴다.
- `app/tests/*.js`: 요청 검증, 서명 글 M, 서명 왕복, 조상 판정, `askon` 조건, 답 만들기.
- 시험이 못 보는 것: 실제 claude 와 맞물린 동작(30초 신선도 판정, 선택 창 생략). 확인하지 못함.

## 문서와 코드의 차이
- 요청 `id` 형식이 다르다. 훅은 `[A-Za-z0-9_-]{1,80}`, 앱은 `[A-Za-z0-9_.:-]{1,128}` 이다. 훅이 더 좁으므로 훅이 통과시킨 `id` 는 앱도 받는다. 계획 문서는 훅 쪽만 적는다.
- 계획 문서의 앱 쪽 목록(§8)은 `askon` 조건을 "읽기 화면이 켜진 세션"으로만 적는다. 코드는 창 보임·잠기지 않음도 요구한다(`askWantOn`). 활성 작업 공간 조건은 2026-12-03 에 뺐다(다른 작업 공간을 보는 동안 나온 질문이 터미널로 넘어가 카드가 뜨지 않았다).
- 앱은 훅이 통과시켰지만 앱이 받지 않는 요청(형식 오류, 64KB 초과)에 `terminal` 답을 한 번 써서 훅을 물러나게 한다. `docs/plans/ask-hook.md` 에는 없고 `docs/plans/surface-panel.md` §29 에 있다.
- 임시 파일 이름이 다르다. 계획은 `.<sid>.ask.ans.tmp.<pid>`, 코드는 `.ask.ans.<무작위>.tmp` 이다. 규칙(같은 폴더, 모드 600, rename)은 같다.

## 이력
docs/plans/surface-panel.md §29, docs/plans/ask-hook.md 전체.
