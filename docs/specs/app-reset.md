# 처음부터 다시 시작(초기화)
사용자 메뉴와 앱 메뉴의 「처음부터 다시 시작」은 개인 기억·이름·할 일·제안을 휴지통 폴더 하나로 옮기고 앱을 다시 시작한다. 옛 「첫 만남 다시 하기」(`/first-meeting` 붙여넣기)를 바꾼 것이다. 새 사용자에게 보이는 첫 만남 띠(`meet:start`)는 그대로 둔다. 앱 뼈대 규칙은 [app-shell.md](app-shell.md) 를 따른다.

## 약속
- R1. 옮길 것: 기억 폴더(`CLAUDE_CONFIG_DIR` 를 따르는 `memDir`), `data/profile.json`, `todos.txt`, `todo-done.txt`, `suggestions.txt`, `skill-proposals/`, `squad-proposals/`. 휴지통(`~/.Trash`)의 「마루 초기화 <시각>」 폴더 하나로 `rename` 한다. 영구 삭제는 하지 않는다. 있는 항목만 옮긴다.
- R2. 남길 것: `data/state/`, 홈 설치본, Claude Code 연결, 위젯, 일정, 스쿼드, `workspaces.json`, `child-*.json`, 프로젝트(`project-state.json`, `project-ui.json`, `projects.txt`, `data/projects/`), 배치·테마·띠 `localStorage`, Claude Code 대화 기록(`*.jsonl`). 프로젝트와 대화 기록을 옮길지는 사용자에게 묻는 중이다(기본은 남김).
- R3. 확인 창은 한 번이다. 기본 단추는 「취소」다. 창에 기억·할 일·제안 개수와 휴지통 폴더 이름을 보인다. 요청이 겹치면 두 번째는 무시한다(`resetBusy`, `meetBusy`, `homeBusy` 가 서로 막는다).
- R4. 순서: 확인 → `data/state/reset-at`(epoch 초) 쓰기 → 휴지통 폴더 만들기 → 항목을 하나씩 옮기기 → `setup.json` 의 `metAt`·`dismissedAt` 만 비우기 → 앱 다시 시작. `homeAt`·`connect`·`doneAt` 은 남긴다(`homeAt` 을 비우면 홈을 다시 깔고 한 번 더 다시 시작한다).
- R5. 어느 단계든 실패하면 옮긴 항목을 거꾸로 제자리에 돌리고 `reset-at` 도 이전 값으로 돌린다. `setup.json` 을 쓰지 못한 때도 같다. 오류 창에 실패 항목을 보이고, 되돌리지 못한 항목이 있으면 그 이름도 보인다. 이 순서는 `resetRun` 이 정한다.
- R6. 렌더러는 성공하면 `maru.role.v1`(직군)을 지운다. 다시 시작 뒤에는 프로필이 없으므로 이름 창, 환영 단계, 첫 만남 띠 순서로 이어진다.
- R7. 회고 차단: `scripts/lib.sh` 의 `reset_blocks` 는 `data/state/reset-at` 이 있고 대화 기록 파일의 생성 시각이 그보다 이르면 참이다. `reflect.sh`(훅 모드·실행 모드)와 `dream.sh` 의 놓친 세션 훑기는 그런 기록을 회고하지 않는다. 시각 파일이 없거나 생성 시각을 알 수 없으면 막지 않는다. 초기화 전에 만든 대화 기록을 이어 쓰면 그 대화는 계속 회고하지 않는다.
- R8. 막는 곳: 패키지 앱은 관리형 홈(`~/.maru`)에서만 한다. 개발 실행은 홈·`CLAUDE_CONFIG_DIR`·`MARU_APP_USERDATA` 가 모두 임시 폴더 아래일 때만 한다(`resetAllowed`). 개발 실행의 휴지통 위치는 `MARU_APP_TRASH`(절대 경로)로 바꾼다.

## 흐름
1. 메뉴 → 렌더러 `startReset` → `maru.resetStart()` → main `reset:start`.
2. main 이 `resetAllowed` 로 허용 여부를 보고, 개수를 세어 확인 창을 띄운다.
3. 확인하면 `resetPlan` 이 옮길 목록을 만들고 `reset-at` 을 쓴다.
4. `resetRun` 이 폴더를 만들고 항목을 옮기며 마지막에 `resetSetupState` 로 `setup.json` 을 쓴다.
5. 실패하면 되돌리고 오류 창을 띄운다. 성공하면 600ms 뒤 `app.relaunch()` 한다.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| shell-reset-start | app/main/inbox-setup.js | `ipcMain.handle('reset:start'` | 확인, 휴지통으로 옮기기와 되돌리기, 첫 만남 표시 비우기, 다시 시작 |

## 파일과 데이터
- 순수 함수: `app/lib/setup-children.js` 의 `resetAllowed`, `resetPlan`, `resetRun`, `resetSetupState`, `resetAtText`, `resetBlocksReflect`, `resetStamp`.
- 쓰는 파일: `data/state/reset-at`(epoch 초 한 줄), `data/setup.json`. 옮기는 파일은 R1.
- IPC: `reset:start`(렌더러 `maru.resetStart`), 앱 메뉴가 보내는 `ui:reset`(`maru.onReset`).
- 환경 변수(개발 실행에서만): `MARU_APP_TRASH`.

## 시험
- `cd app && node test.js`: 순수 함수(옮길 목록, 실패 때 되돌리기, 허용 판정, 상태 비우기, 회고 차단 판정)와 i18n·IPC 정적 검사.
- `scripts/test-reset.sh`: `reset_blocks` 와 `reflect.sh`·`dream.sh` 의 건너뛰기를 임시 폴더에서 본다.
- 시험이 못 보는 것: 실제 휴지통 이동, 앱 다시 시작 뒤 이름 창. 임시 폴더 실행으로만 본다.

## 이력
- 기획 판정은 `docs/plans/` 에 없다. 이번 변경이 처음이다.
