# 칸(개인·회사 계정)
개인 계정과 회사 Claude 계정을 한 마루에서 나눠 쓴다. 개인 칸은 모든 칸을 읽고(sysadmin), 회사 칸은 그 회사 것만 읽는다. 경계는 디스크 분리(계정마다 CLAUDE_CONFIG_DIR·MARU_DATA)와 회사 설정 파일의 샌드박스·권한 거부다.

## 약속
- R1 회사 칸 세션의 환경에는 개인 경로(개인 `~/.claude`, 개인 data)가 든 값을 넣지 않는다.
- R2 회사 칸 작업 공간인데 회사를 못 찾거나 active 가 아니면 세션을 띄우지 않는다. 개인 계정으로 대신 띄우지 않는다(로그인 전용 작업 공간만 예외).
- R3 회사 `claude/settings.json` 은 개인 `~/.claude`·개인 data·다른 회사 폴더를 `sandbox.credentials.files` deny 와 `permissions.deny` `Read(//절대경로/**)`·`Edit(//…)` 둘 다로 막는다. 빗금 하나(`/x`)는 설정 파일 기준 상대 경로라 절대 경로를 막지 못한다(맥 실측 2026-12-17, Claude Code 2.1.348).
- R4 스크립트는 `MARU_SPACE=me` 일 때만 `MARU_SPACE_READS` 를 읽는다(`scripts/spaces.py`).
- R6 회사 칸도 개인 칸과 같은 학습 루프 훅(회고·일지·주입·변경분·행동 단서)과 새벽 정리를 돈다. 칸은 저장 위치만 바꾼다(`memory-loop.md` R50).
- R5 개인 칸에서 쓴 줄은 소속이 한 회사로 분명할 때만 그 회사에도 쓴다. 판정 못 하면 개인에만.
- R7 마루의 정책(말투·글쓰기 규칙·스킬)은 모든 칸에 같고 칸은 저장 위치만 다르다. `syncCompanySettings` 가 active 회사마다 `scripts/claude-assets.sh`(install.sh 와 같은 코드·저장소 원본, 개인 `~/.claude` 는 읽지 않는다)를 숨겨 돌려 회사 `claude/CLAUDE.md` 마루 블록(표식 밖 글 보존)과 recall·korean-plain-writing 스킬(`.maru` 표식 있는 것만 덮어씀)을 깐다. uninstall.sh 가 같은 표식 항목을 지운다.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| shell-spaces | `app/lib/workspace-data.js` | `[shell-spaces]` | 칸 판정과 세션 환경(순수) |

## 앱
계약 원문은 공유 폴더 `two-accounts/contract.md`. 화면(띠·등록 창)은 시안 승인 뒤에 따로 한다.
- 칸은 `me` 또는 `company/<slug>`(slug: 영소문자·숫자·하이픈 1~32자, 맨 앞은 글자). 작업 공간의 `space` 필드(기본 `me`, 저장 때 회사 칸만 적는다). 하위 세션은 부모의 칸을 물려받는다.
- 회사 폴더: 뿌리 `MARU_COMPANY_ROOT`(기본 `~/maru-company`) 아래 `<slug>/claude`(그 회사의 CLAUDE_CONFIG_DIR), `<slug>/data`(MARU_DATA). 회사 기억 폴더는 `claude/projects/<maruSlug(MARU_HOME 의 realpath)>/memory`(`scripts/lib.sh` 의 `maru_slug` 와 같은 규칙).
- 목록은 개인 `data/spaces.json`(`v`, `asked`, `last`, `companies[{slug,name,state,created}]`, state 는 pending·active·archived). 앱 본체만 읽고 쓰며(원자적 쓰기), 회사 세션에는 넘기지 않는다. 읽을 때 모르는 값은 버린다.
- 세션 env(`spaceEnv`): 공통 `MARU_SPACE`·`MARU_SPACE_NAME`. 개인 칸은 CLAUDE_CONFIG_DIR·MARU_DATA 를 그대로 두고 `MARU_SPACE_READS`(active 회사의 이름·기억 폴더·data 의 JSON 배열)를 넣는다. 회사 칸은 CLAUDE_CONFIG_DIR·MARU_DATA 를 회사 것으로 바꾸고 `MARU_SPACE_READS` 는 빈 값이다. 개인 경로가 든 값은 넣지 않는다. pty(`ptyEnv`)와 앱 자식 프로세스(`childEnv`)에 같은 값을 쓴다.
- 회사 칸 작업 공간인데 회사를 못 찾거나 active 가 아니면 세션을 띄우지 않고 오류를 보인다. 개인 계정으로 대신 띄우지 않는다. spaces.json 을 못 읽으면 개인 칸은 지금 그대로 뜬다.
- 등록(`registerCompany`): 폴더를 만들고 `claude/settings.json` 에 sandbox·permissions 키만 합쳐 쓰고(개인 `~/.claude`·개인 data·다른 회사 폴더 deny, 그 회사 claude·data 만 쓰기 허용) state 를 pending 으로 둔다. 취소는 폴더를 휴지통으로 보낸다(pending 만). `claude auth status` 를 그 회사의 CLAUDE_CONFIG_DIR 로 돌려 로그인이 확인되면 active. 로그인 시작(`startCompanyLogin`)은 숨긴 pty 로 `claude auth login` 을 돌린다(아래 ②). 이름 바꾸기(`renameCompany`, `spaceRenameCheck`)는 spaces.json 의 name 만 바꾸고 slug·폴더·기억 소속(company/<slug>)은 그대로다. settings.json 의 sandbox 키 모양은 맥에서 확인하지 못함.
- settings 다시 쓰기(`syncCompanySettings`): 등록·취소·active 전환·칸 전환·앱 시작·회사 pty 를 띄우기 직전에 모든 회사의 settings.json 을 지금 목록 기준으로 다시 합친다(먼저 등록한 회사도 나중 회사 폴더를 막는다. 이미 넣은 deny 는 남긴다). 개인 data·개인 계정 폴더는 realpath 까지 막고, 개인 계정 파일(`<계정 폴더>/.claude.json`, 계정 폴더 변수가 없으면 `~/.claude.json`)은 `/**` 없이 그 파일로 막는다. 같으면 쓰지 않는다.
- 회사 칸도 같은 학습 루프 훅·새벽 정리(R6, `memory-loop.md` R50): `syncCompanySettings` 가 `companySettingsMerge({ maruHome })` 로 회사 settings.json 의 `hooks` 에 개인(`install.sh`)과 같은 마루 훅 묶음(`maruHooks`)을 넣는다. 마루 스크립트를 가리키는 명령 항목만 교체하고 사용자가 직접 넣은 다른 훅은 지우지 않으며, 다시 합쳐도 같은 결과다. 새벽 정리(`dream.sh`)는 active 회사마다 그 칸 환경으로 한 번 더 돈다. 설정 화면의 훅 점검은 `checkHooksFor(space)` 가 칸별로 낸다(화면 구획은 아래 「설정 창 구획」). 못 고친 길: 훅이 회사 샌드박스 안에서 도는지는 맥에서 확인하지 못함(훅이 샌드박스 밖에서 도는 것으로 알고 있으나 미검증).
- 실행 줄(R1 보강): 셸이 `-l` 이라 프로필의 export 가 pty env 를 덮을 수 있다. `claudeLaunchCommand` 가 `exec env CLAUDE_CONFIG_DIR=… MARU_DATA=… MARU_SPACE=… MARU_SPACE_NAME=… MARU_SPACE_READS=… <claude>` 로 칸 변수를 명령 바로 앞에 붙인다(개인 칸은 MARU_SPACE*·READS 만). 스크립트 쪽 방어: `MARU_SPACE=company/<slug>` 인데 `CLAUDE_CONFIG_DIR` 가 `…/<slug>/claude` 로 끝나지 않으면(`spaces.config_mismatch`) `mempick` 은 모델을 부르지 않고 `reads()` 는 비운다.
- 대화 기록 폴더: 작업 공간의 칸에 맞는 계정 폴더 하나만 허용한다(`spaces.claudeDirFor`: 개인 칸 개인 계정, 회사 칸 그 회사 `claude`). 지난 대화·대화 기록 읽기가 같다. 할 일(개인 data 의 `todo-src`)은 늘 개인 칸이라 이어 열기·마루 작업 공간 채우기·새로 만드는 작업 공간이 개인 칸으로 가고, 개인 sid 를 회사 계정으로 resume 하지 않는다.
- 회사 칸 요청 채널: 회사 총괄의 `maru open/tell/done` 은 자기 `MARU_DATA/state/app/requests`(`child.py req_base`, 칸 변수가 어긋나면 저장소 data), `maru schedule add` 는 자기 data 의 `schedule-requests` 에 쓴다. 앱은 active 회사들의 두 폴더도 훑는다(`companyDataDirs`). 회사 요청은 보낸 작업 공간(from)이 그 회사 칸일 때만 받고(하위 세션은 부모 칸 상속), 예약은 `space` 를 그 회사로 붙이며 공고 수집(jobs)은 개인 고정이라 거부한다(`note('invalid', company-jobs)`).
  - 상태 폴더: 회사 칸 세션이 쓰는 상태는 모두 자기 `MARU_DATA/state/app` 아래다. 스크립트는 `child.py app_base()`(요청·프롬프트·보고·`workspaces.json`)와 `scripts/app-data.sh`(훅 `agent-state.sh`·`ask-hook.sh`·`talk-log.sh`·`child-reports.sh`, `maru-claude.sh` 의 표지·화면 블록 폴더)가 같은 규칙으로 고른다: 회사 칸 변수(`MARU_SPACE`, `CLAUDE_CONFIG_DIR` 끝 `/<슬러그>/claude`, `MARU_DATA` 절대 경로)가 맞을 때만 회사 data, 아니면 저장소 data.
  - 앱: `state.js` `dataRootOf(space)`·`STATE_DIR(space)`·`PROMPT_DIR(space)` 가 작업 공간의 칸(`w.space`)에 맞는 폴더를 준다(찾을 수 없는 회사는 개인으로 돌아가지 않고 쓰이지 않는 자리). 프롬프트 파일·보고 폴더 읽기·상태 파일(`<세션>.json`·`.sess`·`.ctx`·`.subs`)이 이를 쓴다. `saveCompanyWs`(`workspaces.js`)가 저장할 때마다 각 active 회사 data 의 `workspaces.json` 에 그 칸 작업 공간만 담은 사본을 쓴다(`maru ws list`·`tell` 이 읽는다, 개인 칸 이름·폴더는 안 들어간다). 회사 요청은 `L.companyRequestOk` 로 보낸 작업 공간과 tell·done 대상이 모두 그 회사 칸일 때만 받는다.
  - 훅 파일 읽기(대화 `.talk.jsonl`·활동 `.act.jsonl`·질문 `.ask.json`·`.files.jsonl`·`.surf.jsonl`·`.ctx`): 작업 공간을 아는 길은 `w.space` 로 그 칸 `STATE_DIR` 을 쓴다(`talkFileOf(sid, space)`·`actFileOf(sid, space)`·`stateDirOfSid`). 세션 id 만 아는 길(`askFileOf`)은 `state.js` `spaceOfSid`(순수 `L.spaceOfSid`: 작업 공간의 claudeSid·resumeSid·훅 uuid 로 칸을 찾고, `talkSid` 가 본 값은 기억해 둔다)로 칸을 정하고, 못 찾으면 개인. `.surf.jsonl` 감시(fs.watch)도 그 칸 폴더를 본다.
  - 칸을 따르는 영역(2026-12-17, 한 방향 공유: 회사 칸은 개인 기억·대화·자료를 보거나 개인 쪽에 쓰지 않고, 개인 칸은 회사도 본다). 지금 칸(`curSpace`)이나 그 작업 공간의 칸(`w.space`)의 `dataRootOf`·`claudeDirFor` 를 쓰고, 자식 프로세스는 `state.js` `spaceVarsOf(space)`(개인 `{}`, 회사 그 회사 CLAUDE_CONFIG_DIR·MARU_DATA)를 `childEnv` 에 넘긴다:
    - 위젯(`widgets.js` `dataDir`·`widgetsCli`)·결정 후보(`candidates.js` `runPy`): 지금 칸 data 와 환경. 사용량 위젯 값은 별도(위 못 고친 길).
    - 스쿼드(`inbox-setup.js` `squadsCli`)·스킬 제안·휴지·이전판(`proposalBase`·`skillTrashDir`·`skillHistDir`)·스쿼드 설치 확인(`personalSquadExists`): 지금 칸 data, 스킬 폴더는 `userSkillsDir(space)` = `claudeDirFor(칸)/skills`(`MARU_SKILLS_DIR` 로 squads.py 에 넘긴다). 스킬 설치 확인 창은 개인 칸이면 `~/.claude/skills/<이름>`, 회사 칸이면 「회사 칸의 스킬 폴더(~ 로 줄인 경로)」를 보이고, 확인하는 사이 칸이 바뀌면 설치하지 않는다.
    - 입력창 명령 목록(`read-send.js` `commandItemsReal(cwd, space)`): 작업 폴더 `.claude` 와 그 칸의 계정 폴더만(회사 칸은 개인 `~/.claude` 를 읽지 않는다). 읽기 보내기 실패 로그·피드백 줄도 그 칸 data.
    - 연 적 있는 폴더 목록(`children.js` `dirsOf`·`setDirs`): 개인 칸은 앱 소유 `child-approved.json`, 회사 칸은 같은 앱 소유 폴더의 `child-dirs-<회사>.json`(회사 data 는 회사 세션이 쓸 수 있어 쓰지 않는다). 설정 창 목록·빼기·비우기는 지금 칸, 확인 건너뛰기 판정·신뢰 표시는 그 작업 공간의 칸. 설정(auto·anyDir 등)은 앱 전체다.
    - 스크립트: `lead-guard.sh` 는 `CLAUDE_CONFIG_DIR` 도 마루 자기 폴더로 보고 `MARU_DATA/profile.json` 의 언어를 읽는다. 첫 만남 스킬은 `$CLAUDE_CONFIG_DIR/CLAUDE.md`(없으면 `~/.claude`). `maru_ui.py` `repo_skills` 는 개인 계정이 아니라 저장소 자신의 `.claude/skills` 라 그대로다.
    - 개인 전용으로 남긴 것: 할 일·일지·`projects.txt`·프로젝트 상태·`profile.json`·`workspaces.json`·`past-sessions.json`·정리 분류(`state/sort`)·알림 읽음 표시(`inbox-seen.json`)·`dream`/`reflect` 로그 알림. 앱 초기화는 칸을 고른다([app-reset.md](app-reset.md) R11). MCP 창은 다음 작업.
  - 기억 보기(2026-12-17, 사용자 결정 변경: 「나눠 보여 달란 적 없다, 옵시디언처럼 하나로」): 어느 칸에서 열든 개인 + active 회사들(보관·대기 회사는 뺀다)을 하나로 보이고 회사 항목에 「회사 · <이름>」 꼬리표(`L.memScopes` 는 칸을 보지 않는다, `inbox-setup.js` `memListCache`). 목록·그래프·상세·개수가 같다. 회사 항목의 화면 슬러그는 `company/<slug>/<파일>`(`mergeMemoryScopes`, 같은 이름이 겹치지 않는다). 말로 고치기·되돌리기는 `L.memSlugParse` 가 보이는 칸의 슬러그만 받고, 고칠 기억의 주인 칸 환경(`spaceVarsOf(주인)`)으로 돈다: 개인 기억은 개인 계정, 회사 기억은 그 회사(회사 칸 화면에서도 개인 기억을 회사 계정에 보내지 않는다). 기억 알림(`memWatch`)은 칸별 상태로 전체를 본다. 첫 만남 배너(`meet:get`)는 개인 기억 기준이라 회사 칸에서는 개인 폴더를 읽지 않는다. 레벨·「기억 N개」(`state.js` `memCountNow`)는 어느 칸에서나 같은 전체 수다. 앱 화면(로컬)만의 규칙이고 회사 칸 Claude 세션(훅·주입·검색)이 개인 기억을 읽지 못하는 규칙(R4)은 그대로다. 읽기 화면 「찾은 기억」 줄: `ctxdelta.py` 가 회사 기억 항목에 `c`(회사 이름)를 실어 표지에 남기고 `renderer-read.js` 가 「회사 · <이름>」을 따로 그린다. 시험: `app/tests/projects-memory.js`, `scripts/test-spaces.sh`.
  - 못 고친 길: `usage-status.sh` 의 사용량(`data/usage.json`)은 아직 개인 폴더만 읽는다. 오래된 상태 파일 정리(`cleanOldStateFiles`)는 개인 폴더만 돈다.
- `ensureLead` 는 그 회사가 있고 active 일 때만 총괄 작업 공간을 만든다.
- IPC: `spaces:list`(칸 목록과 지금 칸 `cur`)·`spaces:register`·`spaces:cancel`·`spaces:check-login`·`spaces:set-last`(지금 칸도 바꾼다)·`spaces:asked`·`spaces:login-start`·`spaces:login-state`·`spaces:login-code`·`spaces:login-open`·`spaces:login-end`·`spaces:rename`·`spaces:ensure-lead`. 렌더러가 준 값은 main 에서 다시 검사한다.
- 화면(`renderer-spaces.js`, 시안 승인 2026-12-17): 띠 순서는 위에서부터 `.rail-top`(로고·이름·띠 접기) → `.space-sw`(칸 단추 둘, 아래 여백 8px) → `#workspaces` → 새 채팅·지난 대화 → 경험치 → 사용자 칩이다. 접힌 띠(64px)는 32px 단추 둘(아이콘 18px, 세로 간격 4px, 지금 칸은 --sel 바탕 + 왼쪽 2px --ink 막대, 툴팁 「개인 칸」「회사 칸 · <회사>」), 펼친 띠(224px)는 높이 32px·--box 틀에 같은 너비 두 조각(지금 칸 --sel + 1px --line2 + 700). 회사가 없으면 건물 조각은 「회사 추가」로 등록 창을 연다. 건물 단추는 지금 회사 칸이면 그 회사, 아니면 마지막 칸의 회사, 아니면 첫 active 회사(`spaceCompanyShown`). 두 번째 이상 회사는 건물 메뉴에서 고른다(회사 셋 이상 다듬기는 2차).
  - 칸 전환: 띠에는 지금 칸의 작업 공간만 보인다(`spaceRailList`). 새 작업 공간·새 채팅은 main 의 지금 칸(`spaces.js` `curSpace`)으로 만들어지고 하위 세션은 부모의 칸을 따른다. 칸을 바꾸면 그 칸의 마지막 활성 작업 공간을 열고(없으면 회사 칸은 `ensureLead` 가 총괄 작업 공간을 하나 만든다), 마지막 칸을 `spaces:set-last` 로 저장해 앱을 켜면 복원한다(active 회사가 아니면 개인). ⌘숫자·알림으로 다른 칸의 작업 공간이 활성이 되면 칸이 따라 바뀐다. 앱 메뉴 ⌘⌥→/⌘⌥← 는 개인 → active 회사 순서로 칸을 옮긴다(`spaceStep`, 끝에서는 그대로). 숨긴 칸의 안 읽음·답 대기는 그 칸 단추에 작은 점(`.space-btn .sb`, 기존 알림 표지 규칙, 답 대기가 안 읽음보다 앞선다, `spaceBadges`).
  - 회사 칸 표지: 입력창 위 `.space-note`(건물 12px + 「회사 칸 · <회사>」, --soft). 개인 칸에는 없다.
  - 건물 메뉴(`#space-menu`, role=menu): 회사가 이미 지금 칸일 때 건물을 다시 누르거나 우클릭·Shift+F10. 회사마다 menuitemradio, 구분선, 「회사 추가…」「<회사> 일정 목록 정하기…」(`openSpaceListsSettings()`, 없으면 설정만), 「<회사> 이름 바꾸기…」(같은 등록 창을 단계 없이 쓴다), 로그인 전 회사가 있으면 「<회사> 로그인 이어 하기…」. 「지난 회사…」·「보관…」은 2차에서 넣는다.
  - 등록 창(`#dlg-spaces`, 440px): ① 이름(slug 제안은 `suggestCompanySlug`, 한글만 있으면 폴더 이름 칸이 나온다)·중복 검사(`spaceRegisterCheck`, main 이 다시 검사) → `spaces:register` → ② 로그인: 터미널을 보이지 않는다(`app/CLAUDE.md` 제품 전제). `spaces:login-start` 가 그 회사 CLAUDE_CONFIG_DIR 로 `claude auth login` 을 숨긴 pty 에서 돌리고(작업 공간을 만들지 않는다, pending 이어도 로그인만 허용하는 예외 `spaceEnv` 의 `loginOnly`), claude 가 브라우저를 연다. 오른쪽 위 떠 있는 카드(`#space-login`)는 3초마다 `spaces:login-state`(출력에서 읽은 로그인 주소·코드 요청, `authLoginParse`)와 `spaces:check-login`(auth status)을 본다. 주소가 있으면 「브라우저 다시 열기」(claude.ai·claude.com·anthropic.com https 만, `authLoginUrlOk`), 코드를 붙여 넣으라고 하면 카드에 입력칸(`authCodeOk`)을 연다. active 가 되면 ③ 성공. 닫기·10분 초과·로그인 명령 실패면 ③ 실패(자동 재시도 없음, 「다시 로그인」「나중에」). 「나중에」면 건물 메뉴에 「로그인 이어 하기」. 「등록 취소」는 `spaces:cancel`(폴더를 휴지통으로).
  - 첫 만남 카드(`#space-meet`): 개인 첫 설정이 끝난 뒤(`firstMeetingGate` 가 setup 이 아닌 상태와 같은 때: 첫 설정 덮개가 없고 이름이 있음) `spaces.json` 의 `asked` 가 false 이고 회사가 없을 때만 한 번(`spaceMeetShow`). 「건너뛰기」(primary, 첫 포커스)·「예, 추가할게요」 어느 쪽이든 `spaces:asked` 로 `asked=true` 를 저장한다.
  - 로그인 풀림: 회사 칸 진입 때와 60초마다 active 회사의 auth status 를 확인해 풀렸으면 건물 단추에 --warn 세모, 본문 영역 위쪽 띠 「<회사> 로그인이 풀렸어요」「다시 로그인」(`spaceExpired`). 띠(`#space-exp`)는 위 막대(`.read-top`, 읽기 화면이 없으면 `.term-bar`) 바로 아래에 흐름으로 자리를 차지하고 겹치지 않는다. 세모는 펼친 띠에서 조각 오른쪽 안쪽 여백(이름 글자 밖)에 둔다.
  - 숨은 칸의 안 읽음 점: 펼침은 조각 오른쪽 끝 안쪽 여백(조각에 오른쪽 안쪽 여백 20px), 접힘은 단추 오른쪽 위 모서리. 색은 기존 알림 표지 그대로.
  - 첫 만남 카드는 읽기 화면이 떠 있으면 그 영역 위쪽 가운데(`spMeetPaint`), 아니면 기본 자리.
  - 시험 화면: `MARU_APP_UI=spaces`(회사 칸)·`spacesme`(개인 칸)·`spacesmenu`·`spacesreg`·`spacesmeet`·`spaceswarn`(위는 터미널 화면). 읽기 화면으로 여는 것: `spacesread`(회사 칸, 가짜 대화, 입력창 위 표지)·`spacesmeetread`(개인 칸 시작 화면에 첫 만남 카드). 지어낸 회사 Acme·지어낸 작업 공간만 쓰고 실제 data 를 읽지 않는다(시험 모드의 spaces.json 은 메모리). 접힌 띠는 `MARU_APP_WINSIZE=1000x800`.
- 계정 표시(12-17): 건물 메뉴 맨 위에 회사 로그인 이메일(`auth status` 의 email 만), 「<회사> 로그인 계정 바꾸기…」는 확인 창 뒤 그 회사 폴더만 `auth logout` 하고 숨긴 로그인 카드를 연다. 개인과 같은 이메일이면 띠 「같은 계정」 경고(`authSameAccount`).
- 첫 실행 화면 없애기(12-17): 회사 pty 를 띄우기 직전과 로그인 직후 회사 `claude/.claude.json` 에 `hasCompletedOnboarding`·`theme`(없을 때, 개인 첫 설정과 같이 맥 화면 모드 기준)·마루 폴더와 세션 작업 폴더의 `hasTrustDialogAccepted` 를 채운다(`companyFirstRunMerge`). 있는 값은 그대로, 바꿀 것이 없으면 쓰지 않는다. 글자 스타일 고르기·폴더 신뢰 질문이 회사 세션을 막아 터미널 화면에서 답해야 했던 일을 막는다.
- 설정 창 구획(12-17, 사용자 결정: 설정도 개인·회사를 나눈다): `system.js` `settingsRows` 가 `{ sections: [{ id: 'mac'|'me'|'company/<slug>', title(i18n 열쇠), name?, rows, locked? }], cur, curName }` 를 준다. 머리(제목 옆)에 「지금 칸: 개인」「지금 칸: 회사 · <이름>」. 구획 제목은 위험 칸의 h3 와 같은 계열이고 회사가 둘 이상이면 접어 둔다(`details`).
  - 「이 맥 전체」(mac): 마루 폴더·새벽 정리·손쉬운 사용·화면 기록·자동화·캘린더·세션 이어 가기·작업 공간 마지막 말·하위 세션 4종·예약 멈춤(모든 칸에 적용된다는 한 줄).
  - 「개인」(me): Claude 로그인(`checkAuth`)·훅(`checkHooks`)·연 적 있는 폴더·기억 폴더·칸별 목록. 「회사 · <이름>」: 그 회사 로그인(`checkCompanyAuth` → `checkCompanyLogin`, 이메일은 싣지 않는다)·훅(`checkHooksFor(space)`, 빠졌으면 「설치」= `settings:company-hooks` → `syncCompanySettings`)·연 적 있는 폴더·기억 폴더(`checkMemoryFor(space)`, `claudeDirFor`). 회사 로그인 단추는 기존 숨긴 로그인 카드(`spLoginBegin`)로 이어지고 끝나면 설정 줄을 다시 읽는다. 터미널 안내 없음.
  - 한 방향 공유: 개인 칸은 개인 + 모든 active 회사, 회사 칸은 이 맥 전체 + 지금 회사만(`L.settingsShown`). 회사 칸의 개인 구획은 `locked`(rows 비어 있음)라 main 이 개인 값을 점검하지도 보내지도 않고, 렌더러는 「개인 설정은 개인 칸에서 바꿀 수 있어요」와 개인 칸으로 가는 단추(설정 창을 닫고 `spGo('me')`)만 그린다. `childdirs:list|remove|clear` 는 space 를 받되 회사 칸에서는 그 회사 밖을 거절한다(`dirsSpace`).
  - 설정 창이 열린 채 칸이 바뀌면(`spRenderAll` → `settingsSpaceChanged`) 다시 읽는다. 시험: `tests/reset.js`(`settingsShown`·소스 점검).
- ⌘숫자(12-17): 지금 칸의 띠 순서만 센다(`spaceRailList`). 칸을 바꾸면 메뉴를 다시 맞춘다. 작업 공간 수를 넘는 번호는 아무 데도 가지 않는다(프로젝트 줄로 넘어가던 이동은 뺐다). ⌘ 를 누르고 있는 동안 띠의 작업 공간마다 ⌘숫자 표(`.kbd`)가 뜬다: 펼친 띠는 줄 오른쪽 끝(보고 표지는 그동안 숨김), 접힌 띠는 얼굴 오른쪽 위 모서리.
- 사용자 칩 계정 줄(12-17): 왼쪽 아래 이름 아래 둘째 줄에 지금 칸 로그인 계정 「(이메일)」(11px, `--mute`). 로컬 부분이 12자를 넘으면 앞 8자…@도메인(`acctShort`). 모름은 「확인 중…」, 풀림은 「로그인 안 됨」, 이메일 없는 로그인은 「로그인됨」. 접힌 띠에서는 줄을 숨기고 칩 title 로. 개인 값은 `spaces:my-account`.
- 오늘 할 일(12-17): 지금 칸의 data 의 todos.txt·suggestions.txt 를 읽는다(`todoDataDir`). 회사를 못 찾으면 비운다. 칸 전환 때 다시 읽는다.
- 코드: 순수 함수는 `app/lib/workspace-data.js` 의 `@MX:ANCHOR [shell-spaces]`, 파일·IPC 는 `app/main/spaces.js`, 시험은 `app/tests/spaces.js`.

## 기억과 스크립트
계약: 환경 `MARU_SPACE`(`me` | `company/<slug>`), 개인 칸에만 `MARU_SPACE_READS`(JSON 배열 `{space,name,mem,data}`). 코드는 `scripts/spaces.py` 한 곳에서 읽는다. `reads()` 는 `MARU_SPACE=me` 일 때만 값을 내고, 회사 칸·모르는 칸에서는 `MARU_SPACE_READS` 가 있어도 빈 목록이다(방어).
- 주입(`session-context.sh`): 개인 칸은 회사 일지·기억 색인 줄 앞에 `[회사:이름]`. 전체 상한(`TOTAL_CAP`)은 그대로다. 일지는 개인이 먼저 2/3 안에서 채우고 회사가 남는 자리(최소 1/3)를 쓴다. 회사 색인은 `MEM_CAP` 의 1/3 까지. 회사 칸은 자기 MEM 만. 변경분 훅(`ctxdelta.py`)의 기준선·바뀐 기억은 자기 MEM 만 보고, 회사 기억은 턴 검색(`recall.py`)으로만 들어온다.
- 회상(`recall.py`): 개인 칸은 회사 기억·일지를 후보에 넣는다(id `co:<슬러그>:…`, 설명 앞 `[회사:이름]`). 색인 캐시는 그 회사 `data/state/recall-cache.json` 에 따로 둔다. 대화 검색 스킬(`search.py`)은 개인 칸에서 회사 계정 폴더의 대화도 훑고 `[회사:이름]` 을 붙인다. 회사 칸은 자기 `CLAUDE_CONFIG_DIR` 만, 그 변수를 모르면 아무것도 읽지 않는다.
- 기억 고르기(`mempick.py`): 후보는 위와 같은 규칙으로 만들어진 것뿐이다(회사 후보의 파일 열쇠는 `<슬러그>:<파일>`). 모델은 세션 환경 그대로(CLAUDE_CONFIG_DIR) 돌고 풀은 세션의 `data/state/pick` 이라 칸마다 따로다. 회사 칸인데 `CLAUDE_CONFIG_DIR` 가 없으면 모델을 부르지 않는다.
- 쓰기: `apply_journal`(회고 적용 구역)은 개인 칸에서 쓴 줄의 태그가 한 회사의 `data/projects.txt` 에만 있고 개인에는 없으면 그 회사 `journal/` 에도 같은 블록으로 쓴다. 판정 못 하면(태그 없음, 개인에도 있음, 둘 이상 회사) 개인에만. `maru remember`(`inbox.py`)는 같은 규칙으로 그 회사 수신함(`data/state/inbox.txt`)에도 적고 `--undo` 도 같이 뺀다. 회사 칸의 회고·`dream.sh` 는 자기 MEM 만 쓴다.
- 아침 요약(`brief_run.py`): 개인 칸은 회사 할 일·일지·프로젝트 결정을 `[회사:이름]` 으로 합친다. 회사 칸은 자기 것만.
- 시험 `scripts/test-spaces.sh`: 개인 칸 카나리가 회사 칸의 주입·회상·고르기 후보·요약에 안 나오는지(방어 `MARU_SPACE_READS` 포함), 개인 칸에서 `[회사:…]` 표시, 회사 태그 줄의 회사 일지·수신함 복사.

## 시험
- `app/tests/spaces.js`: slug·경로·spaces.json 정규화·env(회사 env 에 개인 경로 없음)·settings 합치기·칸 상속·띠 판정.
- `scripts/test-spaces.sh` 의 「회사 칸 하위 세션 길」: 회사 칸 env 의 `maru open` 요청·`ws list`·보고 쓰기·읽기 훅·훅 상태가 회사 data 아래에만 쓰이고 개인 data 에 새 파일이 없는지. `app/tests/spaces.js`: 칸이 다른 요청 버림(`companyRequestOk`).
- `scripts/test-spaces.sh`: R7 claude-assets(블록 갱신·사용자 글 보존·멱등·스킬 덮어쓰기 규칙). 개인 칸 카나리가 회사 칸의 주입·회상·고르기 후보·요약에 안 나오는지, `[회사:…]` 표시, 회사 태그 줄 복사, 회사 칸 안내 줄.
- 못 보는 것: 실제 맥 샌드박스·로그인·캘린더(맥에서 확인).

## 이력
설계 초안: 노션 MARU-DOC-22. 계약: 공유 폴더 `two-accounts/contract.md`.
