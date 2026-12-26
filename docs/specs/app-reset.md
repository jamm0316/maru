# 처음부터 다시 시작(초기화)
설정 창 「고급」 묶음 맨 아래 단추와 앱 메뉴의 「처음부터 다시 시작」은(사용자 메뉴에는 없다. [user-menu.md](user-menu.md) R3·R4) 개인 기억·이름·할 일·제안을 휴지통 폴더 하나로 옮기고 앱을 다시 시작한다. 옛 「첫 만남 다시 하기」(`/first-meeting` 붙여넣기)를 바꾼 것이다. 새 사용자에게 보이는 첫 만남 띠(`meet:start`)는 그대로 둔다. 앱 뼈대 규칙은 [app-shell.md](app-shell.md) 를 따른다.

## 약속
- R1. 옮길 것: 기억 폴더(`CLAUDE_CONFIG_DIR` 를 따르는 `memDir`), `data/profile.json`, `todos.txt`, `todos-maru.txt`, `todo-done.txt`, `suggestions.txt`, `skill-proposals/`, `squad-proposals/`, `tips.json`(기능 소개 기록, tips.md), `recap/`(마루 리캡, recap.md), `rooms/`(프로젝트가 따로 둔 메모리, project-memory.md). 휴지통(`~/.Trash`)의 「마루 초기화 <시각>」 폴더 하나로 `rename` 한다. 영구 삭제는 하지 않는다. 있는 항목만 옮긴다. 휴지통 폴더는 재귀 없이 새로 만든다. 같은 분에 이미 있으면(`EEXIST`) 이름 뒤에 「 2」「 3」… 을 붙여 20번까지 다시 만들고, 넘으면 실패로 끝낸다(앞서 옮긴 것을 덮지 않는다). 옮기기 전마다 대상 경로가 없는지 보고, 있으면 덮지 않고 `EEXIST` 실패로 되돌린다.
- R2. 남길 것: `data/state/`, 홈 설치본, Claude Code 연결, 위젯, 일정, 스쿼드, `workspaces.json`, `child-*.json`, 프로젝트(`project-state.json`, `project-ui.json`, `projects.txt`, `data/projects/`), 배치·테마·띠 `localStorage`, Claude Code 대화 기록(`*.jsonl`). 프로젝트와 대화 기록을 옮길지는 사용자에게 묻는 중이다(기본은 남김).
- R3. 확인 창은 한 번이다(기존 네이티브 확인 창, `type: 'warning'`). 단추는 [「처음부터 다시 시작」, 「취소」], `defaultId`·`cancelId` 는 1(취소)이고 `response === 0` 일 때만 실행한다. 본문에 `이름, 기억 n개, 할 일 n개, 제안 n개`(개수 0인 항목은 뺀다. 한국어는 마지막 글자 받침으로 을·를을 고른다. `resetItemsText`)와 휴지통 폴더 이름의 시각(`2026-12-13 14.05`, 콜론 없음, `resetStamp`)을 보인다. 시각은 확인 창을 띄우기 전에 한 번 정해 본문과 폴더 이름이 같은 값을 쓴다. 「할 일」은 `todos.txt` 항목만 센다(`todo-done.txt` 는 옮기되 세지 않는다). 「제안」은 `suggestions.txt` 문장 수 + `skill-proposals`·`squad-proposals` 항목 수다. 요청이 겹치면 두 번째는 무시한다(`resetBusy`, `meetBusy`, `homeBusy` 가 서로 막는다).
- R4. 순서: 확인 → 기억 쓰기 잠금 얻기(R10) → `data/state/reset-at`(epoch 초) 쓰기 → 휴지통 폴더 만들기 → 항목을 하나씩 옮기기 → `setup.json` 의 `metAt`·`dismissedAt` 만 비우기 → 잠금 풀기 → 앱 다시 시작. `homeAt`·`connect`·`doneAt` 은 남긴다(`homeAt` 을 비우면 홈을 다시 깔고 한 번 더 다시 시작한다).
- R5. 어느 단계든 실패하면 옮긴 항목을 거꾸로 제자리에 돌리고 `reset-at` 도 이전 값으로 돌린다. `setup.json` 을 쓰지 못한 때도 같다. 이 순서는 `resetRun` 이 정하고, 실패 때 오류 코드(`EXDEV` 등, 알 수 없으면 `UNKNOWN`)를 돌려준다. 실패 창은 둘이다. 실패 A(모두 되돌림): `type: 'warning'`, 단추 「확인」, 옮기지 못한 항목·오류 코드를 보이고 다시 시작하지 않는다. 실패 B(되돌리기도 실패): `type: 'error'`, 단추 [「휴지통 폴더 열기」, 「닫기」], `defaultId` 0, `cancelId` 1, 휴지통에 남은 항목과 원래 자리(`resetStuckLines`)·오류 코드를 보이고 다시 시작하지 않는다. 「열기」는 `shell.showItemInFolder` 로 폴더를 보여 주기만 한다. 실패 A 처럼 모두 되돌렸으면 만든 휴지통 폴더는 `rmdir`(재귀 없음, 비어 있을 때만 지워진다)로 지운다. 되돌리지 못한 항목이 있으면 폴더를 남긴다.
- R6. 렌더러는 성공하면 `maru.role.v1`(직군)을 지운다. 옮기는 동안 main 이 `ui:reset-busy` 를 보내 앱 안 `.backdrop` + `.dialog.narrow`(`role="status"`, 단추 없음)에 「처음부터 다시 시작하는 중…」을 보인다. 실패하면 이것을 먼저 닫고 실패 창을 띄운다. 다시 시작 뒤에는 프로필이 없으므로 이름 창, 환영 단계, 첫 만남 띠 순서로 이어지고, 이름 창에는 첫 실행에만 `#name-reset-note`(「이전 기억은 휴지통의 「마루 초기화 <시각>」 폴더에 있습니다.」)를 보인다. 시각은 `data/state/reset-note` 에 적고(`profile:get` 의 `resetNote`), 이름을 새로 저장하면 지운다. 번호가 붙었으면 실제 폴더 이름의 시각과 번호(`2026-12-13 14.05 2`)를 적는다.
- R7. 회고 차단: `scripts/lib.sh` 의 `reset_blocks` 는 `data/state/reset-at` 이 있고 대화 기록 파일의 생성 시각이 그보다 이르면 참이다. `reflect.sh`(훅 모드·실행 모드)와 `dream.sh` 의 놓친 세션 훑기는 그런 기록을 회고하지 않는다. 시각 파일이 없거나 생성 시각을 알 수 없으면 막지 않는다. 초기화 전에 만든 대화 기록을 이어 쓰면 그 대화는 계속 회고하지 않는다.
- R8. 막는 곳: 패키지 앱은 관리형 홈(`~/.maru`)과 개발 checkout 홈(`~/maru`) 모두에서 한다(D-7). 개발 실행은 홈·`CLAUDE_CONFIG_DIR`·`MARU_APP_USERDATA` 가 모두 임시 폴더 아래일 때만 한다(`resetAllowed`). 개발 실행의 휴지통 위치는 `MARU_APP_TRASH`(절대 경로)로 바꾼다.
- R9. 다시 시작한 뒤 옛 세션을 이어 열지 않는다. 앱이 켜질 때 `restoreDecisions`(app/main/workspaces.js)가 `decideRestore` 결과에서, 대화 기록(`<projects>/<slug>/<sid>.jsonl`)의 생성 시각이 `reset-at` 보다 이른 세션을 새로 시작으로 바꾼다(`resetBlocksRestore`). 「원래 세션 열기」 포인터(`prev`)도 같다. 작업 공간 목록·폴더·`workspaces.json` 은 건드리지 않는다. 생성 시각을 모르면 막지 않는다. 초기화 뒤에 만든 새 세션은 생성 시각이 `reset-at` 보다 늦어 평소처럼 이어 열린다.
- R10. 기억 쓰기 잠금: 확인 뒤 `data/state/lock.d`(`scripts/lib.sh` 의 `acquire_lock` 과 같은 경로)를 얻어야 옮긴다. 오래된 잠금 규칙도 같다(2시간 넘음, pid 가 죽음, pid 없이 1분 넘은 빈 잠금은 넘겨받는다). 기다리지 않고 한 번만 시도한다. 얻지 못하면(`held`) 아무것도 옮기지 않고 「마루가 기억을 정리하는 중입니다」 안내창(`reset.locked.*`, 단추 「확인」)을 띄운다. 잠금은 옮기기와 `setup.json` 쓰기가 끝나면(성공·실패 모두) 푼다. 내 pid 가 아닌 잠금은 풀지 않는다(`resetLockTry`, `resetLockRelease`). 회고(`reflect.sh`)는 잠금을 기다리는 사이 초기화될 수 있으므로 잠금을 쥔 뒤 `reset_blocks` 를 한 번 더 본다. 앱이 잠금 디렉터리를 만들고 pid 를 쓰지 못하면 그 빈 잠금을 지우고, 나이를 보기 전에 풀린 잠금은 다시 시도한다. `reset-at` 은 초 단위로 올림해 적는다.
- R11. 칸 고르기(칸 설계 [spaces.md](spaces.md)): 개인 칸에서 active 회사가 있으면 렌더러가 칸 체크 상자 창(`#dlg-reset-pick`, 개인·회사 이름들, 처음에는 모두 비어 있고 하나도 안 고르면 「계속」이 꺼져 있다)을 먼저 보이고, 고른 칸 배열을 `reset:start` 로 보낸다(고를 칸이 하나뿐이면 창 없이 곧장 R3 확인 창). 회사 칸에서 열면 그 회사 하나만 고를 수 있다(개인·다른 회사는 `resetScopesPick` 이 main 에서 걸러 낸다, 한 방향 공유). 고른 칸마다 R1 과 같은 항목(그 칸 data 아래 같은 파일들, 그 칸 `claudeDirFor` 의 기억 폴더)을 같은 휴지통 폴더 아래 칸별 하위 폴더(`개인/`, `회사-<slug>/`)로 옮긴다. 칸마다 그 칸 `data/state/lock.d` 를 쥐고 `reset-at` 을 쓰며(R4·R10), 하나라도 실패하면 모두 되돌린다(R5). 회사 로그인·회사 등록(`spaces.json`)·회사 `settings.json` 은 옮기지 않는다. 개인을 고르지 않으면 `setup.json`·`reset-note` 를 건드리지 않아 첫 만남으로 돌아가지 않고, 렌더러도 `maru.role.v1` 을 지우지 않는다(`reset:start` 결과 `me:false`). 확인 창 본문(R3)은 개인이 있으면 지금처럼 + 회사 이름 줄, 회사만이면 `reset.co.detail`. 못 고친 길: 회사 칸 옛 대화를 앱이 다시 켤 때 이어 열지 않는 R9 판정은 개인 `reset-at` 만 본다(회사 칸 이어 열기는 막지 못함).

## 흐름
1. 설정 창 「고급」 묶음의 단추(`startReset(true)`) 또는 앱 메뉴(`ui:reset`) → 렌더러 `startReset` → `maru.resetStart()` → main `reset:start`.
2. main 이 `resetAllowed` 로 허용 여부를 보고, 개수를 세어 확인 창을 띄운다.
3. 확인하면 `resetPlan` 이 옮길 목록을 만들고 `reset-at` 을 쓴다.
4. `resetRun` 이 폴더를 만들고 항목을 옮기며 마지막에 `resetSetupState` 로 `setup.json` 을 쓴다.
5. 실패하면 되돌리고 오류 창을 띄운다. 성공하면 600ms 뒤 `app.relaunch()` 한다.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| shell-reset-start | app/main/inbox-setup.js | `ipcMain.handle('reset:start'` | 확인, 휴지통으로 옮기기와 되돌리기, 첫 만남 표시 비우기, 다시 시작 |

## 파일과 데이터
- 순수 함수: `app/lib/setup-children.js` 의 `resetAllowed`, `resetPlan`, `resetRun`, `resetSetupState`, `resetAtText`, `resetBlocksReflect`, `resetBlocksRestore`, `resetLockTry`, `resetLockRelease`, `resetStamp`.
- 순수 함수(문구): `koEulReul`, `resetItemsText`, `resetLabel`, `resetStuckLines`.
- 쓰는 파일: `data/state/reset-at`(epoch 초 한 줄), `data/state/reset-note`(휴지통 폴더 이름의 시각), `data/setup.json`. 옮기는 파일은 R1.
- 순수 함수(칸): `resetPlan({scopes})`(회사 항목 key 는 `co:<slug>:<항목>`), `resetScopesPick`, `resetLabel`.
- IPC: `reset:scopes`(고를 칸 목록, `maru.resetScopes`), `reset:start`(렌더러 `maru.resetStart(칸 배열)`), 앱 메뉴가 보내는 `ui:reset`(`maru.onReset`), 옮기는 동안 main 이 보내는 `ui:reset-busy`(`maru.onResetBusy`).
- 환경 변수(개발 실행에서만): `MARU_APP_TRASH`.

## 시험
- `cd app && node test.js`: 순수 함수(옮길 목록, 실패 때 되돌리기, 허용 판정, 상태 비우기, 회고 차단 판정)와 i18n·IPC 정적 검사.
- `scripts/test-reset.sh`: `reset_blocks` 와 `reflect.sh`·`dream.sh` 의 건너뛰기를 임시 폴더에서 본다.
- 시험이 못 보는 것: 실제 휴지통 이동, 앱 다시 시작 뒤 이름 창. 임시 폴더 실행으로만 본다.

## 이력
- 기획 판정은 `docs/plans/` 에 없다. 이번 변경이 처음이다.
