# 앱 뼈대
Electron 앱의 뼈대다. 작업 공간(wss)마다 pty 하나를 띄우고, 그 안에서 실행기 `scripts/maru-claude.sh` 로 Claude Code 를 시작한다. 창, 메뉴, 렌더러가 부를 수 있는 IPC, 설정, 상태 파일 읽기, 업데이트도 이 도메인이다.

## 약속
- R1. 렌더러는 `app/preload.js` 가 노출한 `window.maru` 함수만 부른다. 경로·URL·명령은 보내지 않는다. 작업 공간 id, 키, 짧은 문자열, 불리언만 보낸다.
- R2. main 은 모든 IPC 에서 `fromMain(e)` 로 보낸 창과 프레임 주소(INDEX_URL)를 확인한다. 작업 공간 id 가 main 의 표에 없으면 조용히 버린다.
- R3. 창은 `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` 다. 새 창, 이동, 리다이렉트, webview 는 막는다. 권한 요청과 다운로드는 거절한다.
- R4. pty 환경은 `ptyEnv` 가 만든다. 호스트 환경에서 Claude Code 가 물려준 변수를 지우고, `MARU_APP*`, `MARU_WS`, `MARU_PARENT_*`, `MARU_PROJECT`, `MARU_CHILD_*`, `MARU_REQ*`, `MARU_ASK_PUB` 와 `ELECTRON_*` 를 지운다. 앱이 정한 값만 다시 얹는다.
- R5. 요청 인증 키(`MARU_REQ_KEY`)는 마루가 될 수 있는 작업 공간(`maruEligible`)에만 준다. 하위 세션에는 주지 않는다.
- R6. 앱은 Claude Code 의 권한 질문과 선택 창에 사용자 대신 답하지 않는다. 확신이 없으면 pty 에 아무것도 쓰지 않는다. 질문 카드의 `terminal` 동작은 답이 아니라 "터미널로 물러나라"는 신호다.
- R7. 앱은 실행기를 정규 파일(링크 아님), 소유자와 쓰기 권한 검사, 실행 권한 확인을 모두 통과할 때만 쓴다. 하나라도 어긋나면 그냥 `claude` 를 부른다.
- R8. 창의 닫기는 숨기기다. pty 는 계속 돈다. 종료는 ⌘Q 나 트레이 "종료"뿐이고, 주의가 필요한 작업 공간이 있으면 확인 창을 먼저 띄운다.
- R9. 시험·캡처용 환경 변수는 `app.isPackaged` 가 거짓일 때만 듣는다. 예외: `MARU_APP_SMOKE=1` 은 패키징 빌드에서도 한 줄 찍고 끝난다. 시험 모드는 실제 `data/` 를 읽거나 쓰지 않는다.
- R10. 업데이트는 서명 검증을 통과한 파일만 설치한다. 서명 키가 없으면 앱 업데이트는 "미설정"이다.
- R11. 작업 공간은 최대 6개다(`WS_MAX`). 목록은 `data/workspaces.json` 에 저장하고, 시험·스모크 모드에서는 저장하지 않는다.

## 흐름
1. 시작: `resolveRoot` 가 저장소 위치를 찾는다. 순서는 `MARU_HOME`, `~/.config/maru/root` 첫 줄, (개발 실행) 앱 폴더의 부모, `~/maru`, 관리형 홈(`~/.maru`)이다.
2. 저장소가 없으면 첫 설정 화면이 뜬다. 있으면 `data/profile.json` 을 읽고 메뉴, 작업 공간 복원, 창, 트레이를 만든다.
3. 렌더러가 `pty:start` 를 부른다. main 의 `spawnPty` 가 로그인 셸(`$SHELL -l`)을 pty 로 띄운다. 환경은 `ptyEnv` 가 만든다.
4. 저장소 실행기가 쓸 수 있으면 `claudeLaunchCommand` 가 한 줄을 만들고 main 이 그 줄을 셸에 쓴다. 이어 열기면 `--resume <uuid>`, 새 세션이면 앱이 정한 `--session-id <uuid>` 가 붙는다.
5. 실행기(`maru-claude.sh`)는 스쿼드 JSON 과 `--settings`(상태 훅, 기록 훅, 질문 훅, 사용량 상태줄)를 붙여 `claude` 를 exec 한다. 실패해도 스쿼드나 훅 없이 뜬다.
6. 훅이 `data/state/app/<세션 id>.json` 에 상태를 쓴다. main 은 `readAgentState` 로 읽는다. 이벤트가 없어서 1초마다 읽어 트레이와 목록을 고친다.
7. `refresh()` 가 30초마다 상태 스크립트, 배터리, 디스크, 할 일 파일을 읽어 `panels()` 의 값을 만든다. 렌더러는 `panels:get` 으로 가져간다.
8. 하위 세션 요청 폴더(`data/state/app/requests`)는 `fs.watch` 로 읽는다. 질문 카드 요청은 1초마다 `askPoll` 이 읽는다.
9. 6시간마다와 시작 때 `checkUpdates` 가 새 버전을 확인한다. 설치는 사용자가 누를 때만 한다.

## 코드 위치
| 앵커 이름 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| shell-root-resolve | app/lib.js | `function resolveRoot(` | 저장소 위치를 순서대로 찾는다 |
| shell-claude-wrapper | app/main.js | `function claudeWrapper()` | 실행기가 안전한 정규 파일일 때만 경로를 돌려준다 |
| shell-launch-command | app/lib.js | `function claudeLaunchCommand(` | 셸에 쓸 claude 실행 한 줄을 만든다(`--resume`, `--session-id`) |
| shell-pty-env | app/lib.js | `function ptyEnv(` | pty 환경을 만든다(`sanitizeHostEnv` 로 호스트 변수 정리) |
| shell-spawn-pty | app/main.js | `function spawnPty(` | pty 를 띄우고 claude 실행 줄을 쓴다. 이어 열기 실패 시 한 번 새 세션으로 돌아간다 |
| shell-wrapper-script | scripts/maru-claude.sh | `exec claude --agents` | 스쿼드와 훅을 붙여 claude 를 exec 하는 끝줄 |
| shell-window | app/main.js | `function createWindow()` | 창과 보안 옵션, 렌더러 복구, 닫기는 숨기기 |
| shell-ipc-origin | app/main.js | `function fromMain(e)` | IPC 를 보낸 창과 프레임을 확인한다 |
| shell-preload | app/preload.js | `contextBridge.exposeInMainWorld('maru'` | 렌더러가 할 수 있는 일의 전체 목록 |
| shell-menu | app/main.js | `function buildMenu()` | 앱 메뉴와 ⌘숫자 이동 |
| shell-profile-save | app/main.js | `ipcMain.handle('profile:set'` | 이름과 언어만 받아 프로필을 검증해 저장한다 |
| shell-agent-state | app/main.js | `function readAgentState(w)` | 훅이 쓴 상태 파일을 읽는다 |
| shell-ws-persist | app/main.js | `function saveWsNow(` | 작업 공간 목록을 `data/workspaces.json` 에 쓴다 |
| shell-updater-verify | app/updater.js | `async function downloadAndVerify(` | 서명, 체크섬 순서로 검증해 받는다 |
| shell-smoke | app/main.js | `function checkSmoke()` | 스모크 판정과 화면 캡처 |

### 조심할 곳
- `app/main.js` 의 `function fromMain(e)` — @MX:WARN 후보. 이유: 이 검사가 느슨해지면 다른 프레임이나 창이 모든 IPC 를 부를 수 있다.
- `app/lib.js` 의 `function ptyEnv(` — 이유: 지우는 변수 목록이 줄면 밖에서 온 `MARU_*` 값이 하위 세션의 인증이나 경로를 바꾼다.
- `app/lib.js` 의 `function readCanSendBusy(` 와 `function readCanSendStopped(` — 이유: 권한 창이 떠 있을 때 Enter 나 Esc 가 들어가면 기본 선택지나 거절이 사용자 대신 눌린다(R6).
- `app/updater.js` 의 `async function downloadAndVerify(` — 이유: 서명 검증보다 앞에서 체크섬 파일을 믿으면 변조된 앱이 설치된다.
- `scripts/maru-claude.sh` 의 `[ "${MARU_ASK:-}" = 1 ] || unset MARU_ASK_PUB` 줄 — 이유: 밖에서 온 값이 남으면 질문 훅이 켜진 것으로 오해한다.

## 파일과 데이터
- 읽기·쓰기: `data/profile.json`(name, lang, calendar, createdAt, 선택 resumeSessions·autoChild), `data/workspaces.json`, `data/state/app-alive`.
- 상태 폴더 `data/state/app/`: `<id>.json`(상태), `<id>.hooked`(훅 표지), `<id>.sess`, `<id>.ctx`, `<id>.talk.jsonl`, `<id>.act.jsonl`, `requests/`, `prompts/`, `paste/`. 상태 파일은 24시간, 대화 기록은 72시간이 지나면 지운다.
- 실행기가 읽는 환경 변수: `MARU_APP_SESSION`(앱 세션 표지), `MARU_NO_SQUADS`, `MARU_NO_STATE_HOOKS`, `MARU_NO_TALK_LOG`, `MARU_NO_ASK`, `MARU_NO_SURFACE`, `MARU_NO_USAGE_STATUS`, `MARU_CHILD_PROMPT_FILE`, `MARU_CHILD_SQUAD`.
- 시험·캡처용(개발 실행에서만): `MARU_APP_SMOKE`(pty 출력과 화면 그리기를 확인하고 종료. 15초 안에 못 하면 실패), `MARU_APP_SHOT`(스모크 때 PNG 저장 경로), `MARU_APP_WINSIZE`(예: `900x560`), `MARU_APP_COLS`(좌우 패널 너비), `MARU_APP_UI`(화면 모드 이름 목록은 main.js 의 `TEST_UI`), `MARU_APP_FX=1`(가짜 작업 공간 3개, 시험용 `MARU_HOME` 필요), `MARU_APP_TALK`, `MARU_APP_USAGE`, `MARU_APP_RC`, `MARU_APP_SESS`, `MARU_APP_CTX`, `MARU_APP_CONSENT`, `MARU_APP_LANG`, `MARU_APP_SETUP_STEP`, `MARU_APP_SETUP_CLAUDE`, `MARU_APP_UNSORTED`, `MARU_APP_DONE`, `MARU_APP_USERDATA`, `MARU_APP_MANAGED_HOME` 와 `MARU_APP_PAYLOAD`(둘 다 있어야 payload 사용), `MARU_APP_CAL_HELPER`.
- 업데이트: `MARU_UPDATE_REPO`(패키징 앱은 무시), `package.json` 의 `maru.updateRepo` 와 `maru.updatePublicKey`.
- IPC 핸들러(`ipcMain.handle/on` 줄 86개)의 채널 이름은 `pty:*`, `ws:*`, `panels:get`, `todos:*`, `projects:*`, `days:*`, `settings:*`, `profile:*`, `update:*`, `setup:*`, `read:*`, `child:*`, `sub:*`, `inbox:*` 등이다. 전체 이름은 `preload.js` 에서 찾는다.
- 창: 기본 1440x900, 최소 900x560, 바탕색은 `WIN_BG`(#0B0B0C, 팔레트의 `--bg` 와 같다).
- 업데이트 동작: 앱은 릴리스 서버에서 DMG, `SHA256SUMS`, `SHA256SUMS.sig` 를 받는다. ed25519 서명을 먼저 검증하고 체크섬을 대조한다. 허용 호스트는 고정 목록이다. 설치는 교체 헬퍼가 하고 실패하면 되돌린다. 저장소 갱신은 `git pull --ff-only` 만 쓴다.

## 시험
- `cd app && npm test`(`node test.js`)가 순수 함수, 정적 검사(IPC 목록, innerHTML 금지, 환경 변수 처리), i18n 일치를 본다.
- `app/updater.test.js` 가 업데이트 모듈을 따로 본다. 이 명세를 쓰는 중에는 실행하지 않았다.
- 시험이 못 보는 것: 실제 Claude Code 와의 연결, 설치된 앱의 교체와 재시작, macOS 권한 창. 확인하지 못함.

## 이력
- docs/plans/ 에 이 도메인만 다루는 문서는 확인하지 못함. 관련 결정은 `docs/manual.ko.md` 「읽기 화면」과 「구조」, `docs/plans/ask-hook.md`.
