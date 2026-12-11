# 하위 세션과 설계 문서
마루(총괄 세션)가 `maru open` 으로 요청 파일을 쓰면, 앱이 요청을 검증하고 확인 창을 띄우거나 바로 하위 세션(자식 작업 공간)을 연다. 하위 세션의 보고는 마루의 다음 입력에 실린다. 프로젝트의 설계 문서(`design.md`)는 `scripts/designdoc.py` 가 만든다. 이 명세는 약속과 흐름만 적는다. 결정의 이력은 `docs/plans/surface-panel.md` §30 에 있다.

## 약속
- R1. 하위 세션을 요청할 수 있는 것은 마루 작업 공간뿐이다. 하위 세션이었던 적이 있는 작업 공간은 요청하지 못한다(깊이 1).
- R2. 요청은 HMAC-SHA256 서명(mac)이 맞아야 받는다. 키 `MARU_REQ_KEY` 는 마루 pty 마다 정하며, 같은 사용자 안에서는 비밀이 아니다. 서명은 실수와 다른 경로의 요청을 거를 뿐이고, 진짜 관문은 사용자 확인이다.
- R3. 같은 mac 은 120초 안에 두 번 받지 않는다. 요청 파일은 60초가 지나면 만료된다.
- R4. 한도: 1분에 3건, 24시간에 20건. 하위 세션과 작업 공간의 개수 상한은 없다(개수를 모르면 거부한다). 브리핑은 4000자 이하, 제목은 40자 이하, 요청 파일은 16KB 이하.
- R5. 처음 보는 폴더는 항상 확인 창이다. 확인 창은 폴더·제목·브리핑 전체를 보인다.
- R6. 확인 없이 열려면 다섯 조건이 모두 맞아야 한다: 설정 `auto` 켜짐, 마루 저장소 루트와 그 아래가 아님(경로 문자열과 dev·ino 로 모두 본다. stat 을 못 하면 저장소 아래로 본다), 목록에 같은 실제 경로가 있음, `dev`·`ino`·`cfg` 가 목록과 같음, `cfg` 를 읽을 수 있음.
- R7. 목록에 더하는 값은 main 이 직접 구한 것뿐이다. 렌더러가 보낸 경로·팀 이름은 쓰지 않는다. 열쇠와 `dev`·`ino`·`cfg` 는 실제로 열 폴더(`d.real`) 하나에서 구하고, 확인 창을 띄우기 전에 구한 값을 「열기」 뒤에 쓴다. 마루 저장소 루트와 그 아래 폴더는 목록에 더하지 않는다.
- R8. 렌더러는 경로가 아니라 main 이 만든 임의 id 로 목록 항목을 뺀다. 경로 글은 `textContent` 로만 그린다.
- R9. 요청의 팀(`squad`)은 여는 순간 설치 목록과 다시 대조한다. 없거나 래퍼를 쓸 수 없으면 팀 없이 연다.
- R10. 초기 프롬프트는 셸 명령줄이 아니라 파일로 간다. 파일은 앱 상태 폴더의 `prompts/` 에 있어야 하고, 링크·하드 링크·남의 파일이면 쓰지 않는다. 읽으면 지운다.
- R11. 보고는 다른 세션이 쓴 미검증 데이터다. 마루의 컨텍스트에 넣기 전에 비밀값을 가리고, 명령처럼 보이는 줄을 빼고, URL 을 줄이고, `<` `>` 를 바꾼다.
- R12. 하위 세션은 설계 문서를 세션 시작 컨텍스트로만 받는다. 폴더를 추가로 열어 주지 않는다(`--add-dir` 없음).
- R13. 설계 문서의 `현재 상태`·`다음 할 일` 두 섹션만 회고가 고칠 수 있다. 나머지가 한 글자라도 다르면 전체를 거부한다.
- R15. `maru decide <태그/슬러그>[,…] [--supersede <키>:D-<n>]` 는 표준입력의 한 줄(300자 이하, 비밀값·D-n 모양 없음)을 각 문서 `## 결정` 에 `- D-<n> (날짜): 문장 (함께: 다른 키 D-<m>)` 으로 붙인다. 번호는 코드가 그 문서의 최댓값+1 로 매기고(같은 번호가 두 줄 있어도 기존 줄은 고치지 않는다), 에이전트는 번호를 정하지 못한다. 먼저 모든 문서를 검증하고 하나라도 실패하면 아무것도 쓰지 않으며, 쓰다 실패하면 이미 쓴 문서를 되돌린다(잠금 `data/state/decide.lock.d`). 키가 거부되면(등록 안 됨, 닫힘, 문서 구조 깨짐) 거부된 키를 모두 밝히고, 아무 문서도 바꾸지 않았다는 것과 거부된 키를 뺀 다시 적기 명령을 오류 출력에 안내한다. 자동 재시도·보류함은 두지 않는다(잠금 경합·쓰기 실패가 실제로 나면 다시 본다). 하위 세션도 쓸 수 있고 권한 확인은 Claude Code 가 한다. 사용자가 대화에서 정한 문장만 넘긴다. `--supersede` 는 옛 줄을 하나로 정할 수 있고 아직 대체되지 않았을 때만 `(대체됨: D-<n>)` 을 붙인다.
- R14. 앱은 마루 입력줄에 글을 채울 때 Enter 를 누르지 않는다. 사용자가 보내야 도착한다.

## 흐름
1. 마루가 `maru open <폴더> <<'EOF' 브리핑 EOF` 를 실행한다. `child.py open` 이 폴더·제목·브리핑·`--project`·`--squad` 를 검증하고, 서명해 `state/app/requests/<ms>-<8hex>.json` 에 쓴다. 스쿼드를 지정하면 `v` 가 2다.
2. 앱이 폴더를 감시해 요청을 읽는다(`handleChildRequest`). `decideChildRequest` 가 이름·크기·만료·형식·요청자·서명·재전송·폴더·프로젝트·자식 수·작업 공간 수·분당 한도·일일 한도를 이 순서로 본다.
3. 부모와 `claude` 를 확인하고 팀 목록을 읽는다. 실제로 열 폴더(`d.real`)에서 `approvalReal` 로 열쇠를, `dirStamp` 로 폴더의 지금 값을 구한다. `childConsentNeeded` 의 이유 코드는 `off`·`dir`·`root`·`new`·`stamp`(폴더 값을 구하지 못함)·`dev`·`ino`·`cfg` 다.
4. `childConsentNeeded` 가 null 이면 `childLaunchCheck` 후 바로 `launchChild` 한다. 팀은 `autoOpenSquad` 가 정한다. 아니면 확인 창을 띄운다.
5. 사용자가 「열기」를 누르면 같은 `childLaunchCheck` 후 `launchChild` 한다. 열린 폴더를 `child-approved.json` 에 더한다. 「취소」면 아무것도 열지 않고 알림만 남긴다.
6. `launchChild` 가 프롬프트 파일을 쓰고(`writeChildPromptFile`), 마루 아래 들여쓴 작업 공간을 만들고, 환경변수(`childEnvVars`)를 정해 pty 를 띄운다. 래퍼를 쓸 수 없으면 입력줄에만 채운다.
7. `scripts/maru-claude.sh` 가 `MARU_CHILD_PROMPT_FILE` 을 `child.py take-prompt` 로 검증·읽기·삭제하고 `claude … -- <프롬프트>` 로 넘긴다. 읽지 못하면 고정 안내문을 첫 입력으로 넣는다. `MARU_CHILD_SQUAD` 는 `squads.py session-agent` 가 `sq-<slug>-session` 을 낼 때만 `--agent` 가 된다. 두 환경변수는 `claude` 에 넘기지 않는다.
8. 하위 세션이 턴을 마칠 때마다 Stop 훅(`journal-tick.sh`)이 `child.py report-write` 로 마지막 어시스턴트 글을 `state/app/reports/<부모 작업 공간 id>/` 에 쓴다.
9. 마루의 다음 입력 때 UserPromptSubmit 훅 `child-reports.sh` 가 `child.py reports-read` 를 불러 읽지 않은 보고를 블록으로 낸다. 읽은 보고는 `read/` 로 옮긴다.
10. 사용자가 「+ 하위」로 직접 열 때는 `sub:prepare`, `sub:pick-folder`, `sub:open` 을 거친다. 폴더는 main 이 연 선택창의 결과이고, 렌더러는 한 번 쓰는 토큰만 받는다. 열기 창이 곧 확인이므로 확인 창이 없다. 「마루에게 알리기」를 켜면 마루 입력줄에 고정 한 줄(`subNoticeLine`)을 채운다. 못 채우면 목록에 「건너뜀」 표시만 남긴다.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| child-open | scripts/child.py | `def cmd_open(data, args):` | 인자·폴더·브리핑 검증, 속도 제한, 요청 파일 쓰기 |
| child-take-prompt | scripts/child.py | `def cmd_take_prompt(data, args):` | 프롬프트 파일 검증·읽기·삭제 |
| child-report-write | scripts/child.py | `def cmd_report_write(data, args):` | 보고 파일을 쓰고 20개만 남긴다 |
| child-reports-read | scripts/child.py | `def cmd_reports_read(data, args):` | 보고를 무력화해 블록으로 내고 읽은 곳으로 옮긴다 |
| child-wrapper | scripts/maru-claude.sh | `pfile=${MARU_CHILD_PROMPT_FILE:-}` | 프롬프트 파일과 팀 환경변수를 받아 `claude` 인자로 바꾼다 |
| child-decide | app/lib/setup-children.js | `function decideChildRequest(c) {` | 요청을 받을지 판정한다(순수) |
| child-consent-needed | app/lib/setup-children.js | `function childConsentNeeded(c) {` | 확인 창이 필요한지, 이유 코드로 낸다(순수) |
| child-dir-stamp | app/lib/setup-children.js | `function dirStamp(real) {` | 폴더의 `dev`·`ino`·`cfg` 를 구한다 |
| child-approved-file | app/lib/setup-children.js | `function validateApproved(o) {` | `child-approved.json` 의 모양 검증 |
| child-auto-squad | app/lib/setup-children.js | `function autoOpenSquad(squads, asked, wrapperOk) {` | 확인 없이 열 때 적용할 팀을 정한다 |
| child-handle-request | app/main/children.js | `async function handleChildRequest(item) {` | 판정 순서 전체와 건너뛰기·확인 창 분기 |
| child-launch | app/main/children.js | `function launchChild(parent, req, real, name, squad, by, auto) {` | 작업 공간을 만들고 프롬프트를 전달한다 |
| child-sub-open | app/main/children.js | `ipcMain.handle('sub:open', async (e, payload) => {` | 「+ 하위」 열기와 「마루에게 알리기」 |
| child-dirs-ipc | app/main/inbox-setup.js | `ipcMain.handle('childdirs:list'` | 설정 화면의 폴더 목록·빼기·비우기 IPC |
| child-designdoc-install | scripts/designdoc.py | `def cmd_install(data, args):` | 회고가 쓴 문서를 검증해 설치한다 |

### 조심할 곳 (@MX:WARN)
| 자리 | 파일 | 붙일 자리 | 이유 |
|---|---|---|---|
| 확인 건너뛰기 판정 | app/lib/setup-children.js | `function childConsentNeeded(c) {` | 조건이 하나라도 느슨해지면 처음 보는 폴더·바뀐 설정의 폴더에서 브리핑이 확인 없이 첫 입력이 된다 |
| 폴더의 지금 값 | app/lib/setup-children.js | `function dirStamp(real) {` | 링크·큰 파일·읽기 실패를 `unreadable` 로 두는 규칙이 깨지면 바뀐 설정 파일을 알아채지 못한다 |
| 열기 직전 검사 | app/main/children.js | `async function handleChildRequest(item) {` | 확인 창 뒤의 `childLaunchCheck`(실제 경로 비교)를 빼면 창이 떠 있는 사이 링크를 바꿔치기할 수 있다 |
| 프롬프트 파일 읽기 | scripts/child.py | `def cmd_take_prompt(data, args):` | 허용 폴더·소유자·링크 검사를 줄이면 남이 둔 파일이 첫 입력이 된다 |
| 보고 무력화 | scripts/child.py | `def neutralize_report(s, limit):` | 이 처리가 약해지면 하위 세션이 읽은 외부 글이 마루에게 지시로 읽힌다 |

## 파일과 데이터
- 앱 상태 폴더 `data/state/app/`(링크 거부, 모드 700): `requests/`(요청), `prompts/`(초기 프롬프트), `reports/<부모 작업 공간 id>/`(보고, `read/` 는 읽은 것). 예산 파일과 `child-approved.json` 은 앱 사용자 데이터 폴더(모드 600).
- `child-approved.json`: `{ "version": 2, "auto": bool, "dirs": [{ real, dev, ino, cfg, at }], "noticed"?: true }`. `real` 은 NFC 실제 경로, `dev`·`ino` 는 숫자 문자열, `cfg` 는 `.claude/settings.json` 과 `settings.local.json` 내용의 sha256(또는 `unreadable`). 최대 200개, 넘으면 오래된 것부터 버린다. 파일이 없으면 auto 켜짐·빈 목록. 깨졌으면 auto 꺼짐·빈 목록이며 `.bak` 으로 옮긴다. version 1 은 목록을 버리고 auto 켜짐. 시험·개발 모드에서는 쓰지 않는다.
- 「확인 없이 열림」 표시(`noAsk`)는 작업 공간 파일에 하위 세션 항목의 `noAsk: true` 로 저장된다. 사용자가 그 작업 공간을 활성화하거나, 닫기·정리로 다음 작업 공간이 활성이 되거나, 시작 때 처음 보이는 활성 작업 공간이면 지우고 저장한다. 앱 소유 파일은 시작 때 한 번 읽고, 읽기 전에는 쓰지 않는다.
- 요청 필드: `v`(1|2), `from`, `cwd`, `title`, `prompt`, `at`, `mac`, 선택 `project`·`squad`. 다른 키는 거부한다.
- 보고: 글 2000자, 파일 8KB, 폴더당 20개. 읽을 때 최신 5개(자식마다 최신 1개 먼저), 합계 6000자. `workspaces.json` 에서 이 작업 공간의 자식이 아닌 세션의 보고는 버린다.
- 환경변수: `MARU_APP_SESSION`, `MARU_REQ_KEY`, `MARU_WS`, `MARU_PARENT_WS`, `MARU_PROJECT`, `MARU_CHILD_PROMPT_FILE`, `MARU_CHILD_SQUAD`. 앞의 둘은 마루 세션에, 뒤의 둘은 하위 세션에만 있다.
- 설계 문서: `data/projects/<태그>/<슬러그>/design.md`, 이력은 `data/design-history.git`. `designdoc.py` 의 명령: `ensure`, `doc`, `docs`, `install`(0 설치, 10 변경 없음, 1 거부), `decide`(R15), `prompt-docs`, `commit`. 세션 시작 컨텍스트는 `session-context.sh` 가 만든다.
- IPC: `autochild:set`, `childdirs:list`, `childdirs:remove`, `childdirs:clear`, `child:forget-dir`, `child:answer`, `sub:prepare`, `sub:pick-folder`, `sub:open`, `reports:get`. 렌더러가 부르는 이름(`preload.js`)은 `setAutoChild`·`childDirs`·`removeChildDir`·`clearChildDirs`·`forgetChildDir`.

## 시험
- `bash scripts/test-child.sh`(6분쯤): Part A `maru open`, Part B `maru-claude.sh`, Part C 보고 쓰기·읽기, Part D 설계 문서. 임시 폴더에서 돈다.
- `app/tests/*.js`: 요청 판정, 서명, 건너뛰기 판정, 목록 파일, 폴더 값, 팀 적용, 「+ 하위」 순수 함수.
- 시험이 못 보는 것: 실제 마루 요청에서 실제 `claude` 시작까지의 끝, 앱 재시작 뒤 목록 읽기, 설정 화면의 실제 모습, 「마루에게 알리기」의 실제 전달. 확인하지 못함.

## 알려진 한계
- 연 적 있는 폴더에서는 마루가 쓴 브리핑이 확인 없이 첫 입력이 된다. 마루가 외부 글에 속아 요청해도 코드는 막지 않는다. 막는 것은 마루의 지침(CLAUDE.md)뿐이다.
- `cfg` 는 `.claude` 의 설정 파일 두 개만 본다. `CLAUDE.md`, `.mcp.json`, 사용자 홈의 설정, 하위 폴더의 설정이 바뀌어도 알지 못한다. 설정 파일이 가리키는 훅 스크립트의 본문, `.claude/agents`, `.mcp.json`, `CLAUDE.md` 가 바뀌어도 다시 확인하지 않는다.
- 설정을 끄거나 폴더를 뺀 뒤에도 이미 지나간 열기는 되돌리지 못한다.

## 이력
docs/plans/surface-panel.md §30.
