# 사용자 메뉴, 설정 창, MCP 연결 창, 스킬 「수정」·「설치」
사용자 이름을 누르면 뜨는 메뉴의 묶음, 읽기 전용 MCP 연결 창, 승인함의 스킬 「수정」(말로 고치기·이전판·되돌리기)을 다룬다. 「처음부터 다시 시작」의 동작은 [app-reset.md](app-reset.md) 가 정한다.

## 약속
- R1. 사용자 메뉴에는 바로 하는 일만 둔다. 순서: (있을 때만) 설정 마무리, 나를 소개하기(`menu.meet`, 프로필이 있고 첫 만남 창으로 답을 보낸 적이 없을 때) / 설정, 마루 리캡…, 사용법 안내… / 업그레이드 확인, 버전(비활성). 이름·언어·화면 모드·시작 화면·안내 켜고 끄기와 MCP·폰 연결은 설정 창에 있다. 띠 접기는 띠의 단추, 화면 배치 처음대로는 「배치」 창이 한다.
- R2. 승인함은 메뉴에 두지 않는다. 종 단추와 승인함 위젯·칩이 알린다.
- R3. 사용자 메뉴에는 「처음부터 다시 시작」이 없다. 앱 메뉴(`workspaces.js`)의 같은 항목은 그대로다.
- R4. (「고급」의 「진단 파일」 줄은 diag.md R5) 설정 창 「고급」 묶음 맨 아래에 「처음부터 다시 시작…」 단추(`.btn.danger`, `--neg` 테두리)와 한 줄 설명을 둔다. 프로필이 있을 때만 보인다. 누르면 설정 창을 열어 둔 채 `startReset(true)` 로 app-reset R1~R11 과 같은 확인 창과 옮기기가 돈다(개인 칸에 회사가 있으면 칸 체크 상자 창이 먼저 뜬다).
- R5. MCP 연결 창은 서버를 추가·삭제·끄기·연결 해제하지 않는다. 앱이 하는 쓰기는 R24 의 「연결」(로그인) 하나뿐이다.
- R6. 목록은 main 의 `readMcpList(space)`(`app/main/system.js`) 하나가 `claude mcp list` 출력만 읽어 만든다. `~/.claude.json`, `.mcp.json` 은 열지 않는다. 칸(R22)마다 겹침을 따로 막고(진행 중인 한 번을 나눠 쓴다) 결과는 캐시하지 않는다.
- R7. 비밀값 규칙: `L.parseMcpList` 가 명령은 실행 파일 이름 하나, 주소는 호스트 하나만 남기고 인자·환경 변수·헤더·쿼리를 버린다. 이름의 토큰 모양 글은 가린다. 화면에는 `textContent` 로만 그린다.
- R8. 상태는 연결됨·인증 필요·연결 실패·승인 대기·꺼짐·알 수 없음 여섯 가지다. 범위(local·project·user)와 마지막 오류 글은 `claude mcp list` 가 주지 않아 보이지 않는다. 「/mcp 열기」는 고정 문장 `/mcp` 만 입력줄에 채운다(Enter 는 사용자). 열린 세션은 `/mcp` 로 다시 연결하거나 다시 열어야 바뀐 연결이 적용된다는 안내를 창에 쓴다.
- R9. 스킬 「수정」: 사용자가 고칠 점을 쓰면(1~500자, 비밀처럼 보이면 거부) main 이 지금 판을 이전판으로 보관하고 고정 문장(`inbox.skillRevise`)을 입력줄에 채운다. Enter 는 사용자가 누른다. 앱은 스킬 파일을 고치지 않는다.
- R10. 이전판은 `data/skill-proposals-history/<slug>/<n>/` 에 일반 파일만 복사한다(하위 폴더·링크는 제안 목록과 같은 규칙으로 건너뛴다). slug 마다 5개를 둔다. 마지막 보관본과 내용이 같으면 새로 만들지 않는다. 5개를 넘는 가장 오래된 것은 `data/skill-proposals-trash/` 로 옮긴다.
- R11. 고치는 일은 에이전트가 `data/skill-proposals/<slug>/` 안에서만 한다. 문장이 그렇게 시키고 `~/.claude/skills` 에는 쓰지 않는다. 설치는 R17 의 「설치」 확인 창 뒤에만 한다(memory-loop R7).
- R12. 제안 파일이 바뀌면(`sig` 가 달라지면) 열어 둔 상세를 다시 받아, 가장 최근 이전판과의 차이와 다시 검사 결과를 보인다.
- R13. 차이 보기는 파일마다 줄 단위(앞뒤 2줄만 남김)로 보이고, 이전판은 `<select>` 로 고른다. 파일 하나가 400줄을 넘으면 줄 수만 알린다.
- R14. 다시 검사(`L.skillRecheck`): SKILL.md 읽기·name·description·이름 규칙·바로가기·크기 문제는 알린다. 바깥 주소·명령 줄·실행 파일은 주의로 알린다. 내려받아 실행하는 줄·강제 삭제·sudo·이전 지시 무시 문장은 위험이고 「설치 권하지 않음」을 붙인다. 문제나 위험이 있으면 「설치」는 확인 창 전에 거부한다(R18). 주의는 확인 창에 적는다.
- R15. 「이전 판으로 되돌리기」: 확인 창 뒤, 이전판 n 을 임시 폴더에 복사하고 지금 판을 이전판으로 보관한 다음 지금 폴더를 휴지 폴더로 옮기고 임시 폴더를 제자리에 둔다. 되돌리기도 되돌릴 수 있다. 시작할 때 앞 시도가 남긴 `.revert-<slug>` 가 있으면 휴지 폴더로 치우고 진행한다. 중간에 실패하면 만든 임시 폴더와 반쯤 찬 이전판 폴더를 휴지 폴더로 옮긴다(영구 삭제 없음).
- R16. 스킬을 거절하면 제안 폴더와 같이 `data/skill-proposals-history/<slug>/` 도 휴지 폴더로 옮긴다. 영구 삭제는 하지 않는다.
- R17. 스킬 「설치」: 승인함 스킬 줄과 상세의 「설치」는 프롬프트를 거치지 않는다. main `inbox:install-skill` 이 다시 검사 → 네이티브 확인 창(설치 자리 `~/.claude/skills/<slug>`, 같은 이름이 설치돼 있으면 바꾼다는 말, 주의 목록) → `L.skillInstall` 순서로 설치하고 결과 한 줄만 승인함에 알린다.
- R18. 다시 검사에서 문제(`problems`)가 있으면 `sk-problem`, 위험(`risks`)이 있으면 `sk-risky` 로 확인 창 전에 거부한다. 위험에는 `bang`(Claude Code 가 스킬을 불러올 때 셸로 실행하는 느낌표+백틱 표기와 느낌표 코드 울타리)이 들며, `maru_ui.content_blockers` 도 같은 표기를 설치 불가로 본다. 확인 창을 보는 동안 제안 `sig` 가 바뀌면 `changed` 로 설치하지 않는다.
- R19. `skillInstall` 은 제안 폴더의 일반 파일만 `~/.claude/skills/.maru-install-<slug>` 에 복사한 뒤 rename 한다. 하위 폴더·링크·이름 규칙 밖 파일·크기 초과가 있거나 SKILL.md 가 없으면 `layout` 으로 설치하지 않는다. 같은 이름의 설치본은 `data/skill-proposals-trash/` 로 옮긴다(영구 삭제 없음). 설치 뒤 제안 폴더와 이전판 폴더도 휴지 폴더로 옮긴다.
- R20. 설치·거절을 마친 제안은 main 이 승인함 목록에서 바로 뺀다(`dropApproval`, 같은 sig 동안 다시 올리지 않음. 설치 확인 뒤 교체가 실패하면 앞 설치본을 제자리로 되돌린다). `inboxAction` 은 목록을 새로 만든 뒤 결과를 돌려준다. 그래서 렌더러가 결과 뒤에 받는 목록에 처리한 카드가 없다.
- R22. 칸별 목록: `readMcpList` 는 창을 연 칸의 환경(`mcpEnvFor` = `envForSpace`, 회사면 그 회사 `CLAUDE_CONFIG_DIR`, 개인 자격 증명 변수 제외)으로 돈다. 회사 환경을 못 만들면 개인으로 돌아가지 않고 `reason: 'space'`. 창 머리에 「지금 칸: …」(`set.cur.*`)를 보인다.
- R23. 로고: 서버마다 둥근 사각 아이콘. 원격이면 호스트의 등록 도메인(`L.mcpLogoDomain`)의 `https://<도메인>/favicon.ico` 를 main(`mcp:logos`)이 직접 받는다(제3자 파비콘 서비스 없음). `userData/mcp-logos` 에 7일 캐시(실패는 1일), 64KB·png/jpeg/gif/ico/webp 만, 3초, 동시 3개, 같은 등록 도메인 안의 이동만 따른다. 실패·stdio 는 이름 첫 글자 아바타(이름 해시로 `:root` 색 변수 하나). 「claude.ai 」 접두는 떼고 작은 꼬리표로 보인다(`L.mcpDisplay`).
- R24. 「연결」 단추(`L.mcpConnectKind`): 상태가 인증 필요·연결 실패인 원격 서버에만. main `mcp:connect` 가 그 칸 환경의 숨긴 pty(`spawnHidden`)에서 `claude mcp login <이름>` 을 돌린다. 이름은 마지막 목록에 있고 `L.mcpNameOk` 를 지킬 때만. 터미널을 열지 않는다(app/CLAUDE.md 제품 전제).
- R25. 진행: 출력은 `L.mcpLoginParse` 로 읽는다. `claude` 가 브라우저를 직접 연다. 주소만 보여 주고 리디렉션 주소 붙여 넣기를 요구하면(`needPaste`) 앱이 기본 브라우저로 한 번 열고 창 안 입력칸으로 받는다(`mcp:connect-paste`, `L.mcpPasteOk`). 진행 중에는 스피너와 「브라우저에서 계속하세요」. 끝나면(종료 코드 0·성공 문구) 목록을 다시 읽는다. 10분 시한, 창을 닫으면 끝낸다. 실패하면 한 줄 오류·「다시」·「/mcp 열기」 안내.
- R26. `mcp login` 이 없는 판(알 수 없는 명령 출력)이면 `/mcp` 채우기(R 흐름 2)로 대신한다.
- R27. claude.ai 커넥터(이름이 「claude.ai 」로 시작)의 「연결」은 `connect:claudeai-open` 으로 claude.ai 커넥터 설정을 연다. 회사 칸이면 그 회사 계정 브라우저에서 열라고 한 줄 안내한다. stdio 서버가 실패하면 단추 없이 원인 안내 한 줄.
- R28. 「/mcp 열기」는 창 아래쪽 작은 보조 단추다. 연결된 서버에는 단추가 없다(연결 해제는 범위 밖). `claude mcp login` 출력 문구는 공식 문서 기준이라 맥에서 확인한다(미검증).
- R21. 승인함의 「결정 후보」 줄(`app/main/candidates.js`, memory-loop R24)은 설명 줄에 쉬운 말 맥락, 작은 줄에 프로젝트 키를 보이고 「결정으로 적기」(`inbox:candidate` accept → 설계 문서 `## 결정`)와 「거절」만 있다. 마루가 적은 결정은 알림 줄(`decision.auto`)에 문장·맥락·키와 「되돌리기」(`inbox:candidate` undo, 알림 목록의 id 만)로 보이고, 되돌린 줄은 「되돌림」으로 남는다. 본 것 표시·배지는 로그 알림과 함께 센다. main 은 받은 id 가 자기 목록에 없거나 스크립트가 그 id 를 못 찾으면(이미 처리했거나 회고가 줄을 바꿈) 목록만 다시 받고 `{ok:true, gone:true}` 를 돌려주며, 화면은 문구 없이 그 줄을 뺀다. 결정 기록이 거부되면 그 까닭 한 줄을 보인다(`inbox.err.candFail`).

- R29. 설정 창은 왼쪽 묶음 8개(일반·계정·연결·캘린더·하위 세션·기억·익힌 일·고급. 「연결」은 맥 권한과 서비스를 함께 두며 connect-card R10)와 오른쪽 줄로 나눈다(「익힌 일」의 화면은 skill-learn R69, 맨 위 「때 맞춰 꺼내 주기」 스위치와 줄의 질문·맡김 표시는 R71·R73·R78). 묶음과 순서는 `L.settingsGroups` 하나가 정한다. 마지막에 본 묶음을 다시 연다. 회사 값은 같은 묶음의 「회사 · 이름」 소제목 아래에 둔다.
- R30. 줄은 이름, 한 줄 설명, 조작 하나다. 정상인 상태는 적지 않는다. 고칠 것(`L.settingsRowBad`)만 설명 자리에 「!」와 함께 보이고 왼쪽 묶음에도 「!」를 붙인다. 권한을 안 준 것은 고장이 아니므로 「허용 안 됨」만 보인다.
- R31. 스위치는 켜면 그 일이 일어난다는 뜻으로만 쓴다(「모두 멈춤」 같은 반대 뜻 금지). 다시 그려도 초점이 남도록 `data-k` 는 줄마다 다르다. 값을 다시 읽는 동안에도 조작을 막지 않고, 늦게 온 옛 답은 버린다. 선택 목록을 펼친 동안에는 다시 그리기를 미룬다. 칸이 바뀌면 앞 칸의 값을 먼저 지운다.
- R32. 「폴더를 열 때 확인」은 저장값 `auto`·`anyDir` 두 개를 셋 중 하나(매번·처음 보는 폴더만·확인 안 함)로 고르게 한다. 새벽 정리는 훅과 함께 깔리므로 「자동 기억」 한 줄이 둘을 대표한다.

## 흐름
1. 설정 「계정과 연결」 → 「MCP 연결」 → `openMcp` → `maru.mcpList()` → main `mcp:list` → `readMcpList`.
2. 「/mcp 열기」 → `maru.mcpFill(id)` → main `mcp:fill`(활성 작업 공간, 첫 만남과 같은 준비 조건) → 입력줄에 `/mcp`. 한 번에 하나만 받고(`busy`), 터미널 입력줄이나 읽기 화면 입력창에 쓰던 글이 있으면 `draft` 로 거절한다. 렌더러 단추는 기다리는 동안 꺼 둔다.
3. 승인함 스킬 줄의 「수정」 → 상세의 고칠 점 칸 → `maru.inboxReviseSkill` → main `inbox:revise-skill`(`skillSnapshot` → `deliverPrompt`).
4. 에이전트가 제안 폴더를 고치면 승인함이 `sig` 변화를 알고 상세를 다시 받는다(`inbox:detail` 이 `history`·`recheck` 를 함께 준다).
5. 차이는 `inbox:skill-diff`, 되돌리기는 `inbox:revert-skill`.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| settings-render | app/renderer/renderer-settings.js | `function renderSettings()` | 설정 창의 묶음과 줄을 그린다 |
| mcp-read-list | app/main/system.js | `const mcpReading = new Map();` | 지금 칸의 `claude mcp list` 출력으로 연결 목록을 만든다 |
| (연결·로고) | app/main/mcp-connect.js | 파일 전체 | 로고 받기·캐시, `claude mcp login` 숨긴 pty |
| inbox-revise-skill | app/main/inbox-setup.js | `ipcMain.handle('inbox:revise-skill'` | 이전판 보관 뒤 고정 문장을 입력줄에 채운다 |
| inbox-install-skill | app/main/inbox-setup.js | `ipcMain.handle('inbox:install-skill'` | 다시 검사 → 확인 창 → `skillInstall` 로 바로 설치한다 |

## 파일과 데이터
- 순수 함수(`app/lib/skill-revise.js`): `parseMcpList`, `cleanReviseAsk`, `skillReviseText`, `skillHistoryList`, `skillSnapshot`, `skillDiff`, `lineDiff`, `skillRevert`, `skillHistoryTrash`, `skillRecheck`, `skillInstall`. `mcpFillPaste` 는 `app/lib/setup-children.js` 에 있다.
- 쓰는 폴더: `data/skill-proposals-history/<slug>/<n>/`, `data/skill-proposals-trash/`(옮기기만), `~/.claude/skills/<slug>/`(R17 확인 창 뒤에만).
- IPC: `mcp:list`, `mcp:fill`, `inbox:revise-skill`, `inbox:skill-diff`, `inbox:revert-skill`, `inbox:install-skill`. 렌더러에는 `maru.mcpList` 등으로만 열려 있다.

## 시험
- `cd app && node test.js`: `parseMcpList`(비밀값 버리기·상태·종류), 이전판 보관·5개 한도·휴지 폴더 이동·되돌리기·차이·다시 검사(임시 폴더), 메뉴·위험 칸·IPC·문구 연결 정적 검사.
- 시험이 못 보는 것: 실제 `claude mcp list` 출력, 읽기 화면에서 `/mcp` 채우기, 화면 모양. 직접 열어서 본다.

## 칸별 목록(설정, 두 계정)
- 설정 「캘린더」 묶음의 「목록마다 쓸 칸」(누르면 펼친다): 캘린더·미리 알림 목록마다 「개인 / 회사: <이름>」을 고른다. 정하지 않은 목록은 개인. 회사(active)가 없으면 줄이 없다.
- 저장: 개인 `data/spaces.json` 의 `lists: { calendar: {"<목록>":"company/<slug>"}, reminders: {…} }`(정리는 `normalizeSpaceLists`: 없는 회사·개인·모르는 값은 버림, 비면 키 없음). 저장할 때 회사마다 `<회사 data>/state/lists.json`(그 회사 몫만)을 쓴다.
- 목록 이름은 앱이 이미 읽은 일정·미리 알림에서 얻는다(읽어 본 것만 보인다). 전역 `openSpaceListsSettings()` 가 설정을 열고 이 구역으로 간다(건물 메뉴·달력 위젯 안내 단추).

## 이력
- 구조안은 1.6.3 사용자 메뉴 작업 기록에 있다(`docs/plans/` 에는 없다).
