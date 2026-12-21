# 하위 세션과 설계 문서
마루(총괄 세션)가 `maru open` 으로 요청 파일을 쓰면, 앱이 요청을 검증하고 확인 창을 띄우거나 바로 하위 세션(자식 작업 공간)을 연다. 하위 세션의 보고는 마루의 다음 입력에 실린다. 프로젝트의 설계 문서(`design.md`)는 `scripts/designdoc.py` 가 만든다. 이 명세는 약속과 흐름만 적는다. 결정의 이력은 `docs/plans/surface-panel.md` §30 에 있다.

## 약속
- R1. 하위 세션을 요청할 수 있는 것은 마루 작업 공간뿐이다. 하위 세션이었던 적이 있는 작업 공간은 요청하지 못한다(깊이 1).
- R2. 요청은 HMAC-SHA256 서명(mac)이 맞아야 받는다. 키 `MARU_REQ_KEY` 는 마루 pty 마다 정하며, 같은 사용자 안에서는 비밀이 아니다. 서명은 실수와 다른 경로의 요청을 거를 뿐이고, 진짜 관문은 사용자 확인이다.
- R3. 같은 mac 은 120초 안에 두 번 받지 않는다. 요청 파일은 60초가 지나면 만료된다.
- R4. 한도: 1분에 3건, 24시간에 20건. 하위 세션과 작업 공간의 개수 상한은 없다(개수를 모르면 거부한다). 브리핑은 4000자 이하, 제목은 40자 이하, 요청 파일은 16KB 이하.
- R5. 설정 `anyDir`(기본 켜짐)이 켜져 있으면 처음 보는 폴더·설정이 바뀐 폴더도 확인 없이 연다(사용자 결정 2026-12-14: 마루가 묻지 않고 자동으로 열고 팀도 스스로 고른다). `auto` 가 꺼져 있거나, 마루 저장소 루트와 그 아래이거나, 경로가 정규형이 아니면 늘 확인 창이다. `anyDir` 을 끄면 처음 보는 폴더는 확인 창이다. 확인 없이 연 폴더는 목록에 더하지 않는다. 확인 창은 폴더·제목·브리핑 전체를 보인다.
- R6. `anyDir` 이 꺼져 있을 때 확인 없이 열려면 다섯 조건이 모두 맞아야 한다: 설정 `auto` 켜짐, 마루 저장소 루트와 그 아래가 아님(경로 문자열과 dev·ino 로 모두 본다. stat 을 못 하면 저장소 아래로 본다), 목록에 같은 실제 경로가 있음, `dev`·`ino`·`cfg` 가 목록과 같음, `cfg` 를 읽을 수 있음.
- R7. 목록에 더하는 값은 main 이 직접 구한 것뿐이다. 렌더러가 보낸 경로·팀 이름은 쓰지 않는다. 열쇠와 `dev`·`ino`·`cfg` 는 실제로 열 폴더(`d.real`) 하나에서 구하고, 확인 창을 띄우기 전에 구한 값을 「열기」 뒤에 쓴다. 마루 저장소 루트와 그 아래 폴더는 목록에 더하지 않는다.
- R8. 렌더러는 경로가 아니라 main 이 만든 임의 id 로 목록 항목을 뺀다. 경로 글은 `textContent` 로만 그린다.
- R9. 요청의 팀(`squad`)은 여는 순간 설치 목록과 다시 대조한다. 없거나 래퍼를 쓸 수 없으면 팀 없이 연다.
- R10. 초기 프롬프트는 셸 명령줄이 아니라 파일로 간다. 파일은 앱 상태 폴더의 `prompts/` 에 있어야 하고, 링크·하드 링크·남의 파일이면 쓰지 않는다. 읽으면 지운다.
- R11. 보고는 다른 세션이 쓴 미검증 데이터다. 마루의 컨텍스트에 넣기 전에 비밀값을 가리고, 명령처럼 보이는 줄을 빼고, URL 을 줄이고, `<` `>` 를 바꾼다.
- R12. 하위 세션은 설계 문서를 세션 시작 컨텍스트로만 받는다. 폴더를 추가로 열어 주지 않는다(`--add-dir` 없음).
- R13. 설계 문서의 `현재 상태`·`다음 할 일` 두 섹션만 회고가 고칠 수 있다. 나머지가 한 글자라도 다르면 전체를 거부한다.
- R15. `maru decide <태그/슬러그>[,…] [--supersede <키>:D-<n>]` 는 표준입력의 한 줄(300자 이하, 비밀값·D-n 모양 없음)을 각 문서 `## 결정` 에 `- D-<n> (날짜): 문장 (함께: 다른 키 D-<m>)` 으로 붙인다. 번호는 코드가 그 문서의 최댓값+1 로 매기고(같은 번호가 두 줄 있어도 기존 줄은 고치지 않는다), 에이전트는 번호를 정하지 못한다. 먼저 모든 문서를 검증하고 하나라도 실패하면 아무것도 쓰지 않으며, 쓰다 실패하면 이미 쓴 문서를 되돌린다(잠금 `data/state/decide.lock.d`). 키가 거부되면(등록 안 됨, 닫힘, 문서 구조 깨짐) 거부된 키를 모두 밝히고, 아무 문서도 바꾸지 않았다는 것과 거부된 키를 뺀 다시 적기 명령을 오류 출력에 안내한다. 자동 재시도·보류함은 두지 않는다(잠금 경합·쓰기 실패가 실제로 나면 다시 본다). 하위 세션도 쓸 수 있고 권한 확인은 Claude Code 가 한다. 사용자가 대화에서 정한 문장만 넘긴다. `--supersede` 는 옛 줄을 하나로 정할 수 있고 아직 대체되지 않았을 때만 `(대체됨: D-<n>)` 을 붙인다.
- R16. `maru tell <id>` 는 마루가 연 하위 세션 하나에만 표준입력의 글을 보낸다(요청 `v: 3`, 키는 `v`·`from`·`to`·`prompt`·`at`·`mac` 뿐). 대상의 `parentId` 가 요청자와 다르면 거부한다(`tell-target`). 새 세션을 열지 않는다. 글에는 마루가 보낸 이어 지시임을 밝히는 고정 머리말을 붙인다. 한도: 1분에 6건, 24시간에 60건, 작업 공간마다 대기 3건, 대기 30분.
- R17. 전달 길: pty 가 없으면(멈춤·완료·앱 재시작) 원래 대화(`claudeSid`)를 `--resume` 으로 이어 열고 글을 첫 입력 파일로 준다(R10 과 같은 파일 규칙). 살아 있고 보내도 되면(Claude 가 입력을 기다리고 사용자 초안이 없음) 붙여넣기+Enter 로 보낸다. 일하는 중이면 끝날 때까지 기다렸다 보낸다. 하위 세션 입력줄에 Enter 를 누르는 것은 이 길뿐이며, 마루 입력줄에는 누르지 않는다(R14).
- R18. 대상을 못 찾거나 후보가 둘 이상이면 마루는 보내지 않고 사용자에게 묻는다(지침 몫, `maru ws list` 가 후보를 보인다). `child.py tell` 은 `workspaces.json` 에서 그 id 가 이 마루의 하위 세션인지 먼저 본다.
- R19. 「완료」는 하위 세션에만 있다. 일하는 중이거나 확인을 기다리면 못 한다. 완료하면 pty 를 끊고 `done`·`doneAt`·`claudeSid`·마지막 보고(`finalReport`, 2000자)를 남기며 띠 아래 「완료」 묶음(프로젝트 → 폴더 → 기타, 묶음마다 최신 5개)으로 옮긴다. 6초 안에 되돌릴 수 있다. 완료 줄을 누르거나 이어 지시를 받으면 다시 연다. 완료 30일 뒤에는 작업 공간에서 빼고 지난 대화로 넘긴다.
- R20. 앱을 다시 켤 때 2일 넘게 쉰 세션을 새 대화로 시작하는 규칙(`decideRestore`)은 하위 세션에 적용하지 않는다.
- R21. 하위 세션 질문 카드: 하위 세션 보고에 마지막 `maru-surface` 블록이 따로 담긴다(`surf`, 2500자, 자르기 전에 뽑음). 마루 작업 공간의 읽기 화면 대화 맨 아래(마루의 질문 카드 다음, `#read-kidq`)에 하위 세션마다 최신 보고 하나의 선택지를 펼친 카드(「하위 세션 질문 · <제목> · 세션 열기」 머리, 15px 굵은 질문, 선택지 단추, 5개까지)로 보인다. 맨 아래를 보고 있었으면 카드가 보이게 내린다(`kidAsks`, 3초마다 묻는다. 처음엔 입력창 위 접힌 띠였으나 잘 안 보인다는 사용자 요청으로 2026-12-14 옮김). 보이지 않는 때: 그 뒤 새 보고·이어 지시가 있음, 하위 세션이 일하는 중이거나 입력줄에 글이 있음, 완료됨, 24시간 지남, 이미 답함. 선택지는 main 이 보고 파일을 다시 읽어 `kidAskOf` 로 다시 뽑는다. 명령처럼 보이는 글·비밀값 가림 표시·정리하면 바뀌는 글·120자 초과가 하나라도 있으면 묶음을 버린다. 렌더러는 (보고 이름, 번호)만 보낸다. 누르면 확인 없이(사용자 결정 2026-12-14) 그 선택지 글을 머리말 없이 그 하위 세션에만 보낸다(R17 의 길). 보내기 전에 보고 이름을 `child-asked.json`(앱 사용자 데이터, 최근 50개)에 적어 두 번 보내지 않는다. 보낸 뒤 「답함 · 제목: 글」을 5초 보이고, 보고 폴더에 「답함」 표지(`answered`, 글 없음)를 남겨 마루가 다음 입력 때 「사용자가 답함」 한 줄을 받는다. 이 표지는 보고 수에 넣지 않는다. 하위 세션 자기 화면의 선택지(surface-block R5)는 그대로 채우기만 한다. 총괄도 같은 질문을 묻는다(사용자 요청 2026-12-21: 보고가 질문으로 끝났는데 총괄이 묻지 않고 경고로 바꿔 전해 하위 세션 안에서 끝났다): `child.py reports-read` 가 보고의 마지막 `maru-surface` 블록에서 `choice` 와 바로 뒤 `- ` 선택지(빈 줄 하나와 `* ` 글머리 허용, 2~5개, 120자 이하, 정리하면 바뀌거나 맨 앞이 `! / #` 이거나 도구 명령처럼 보이거나 비밀값이 섞이면 그 묶음을 버림, 2500자 넘는 블록은 보지 않음, 앱의 `surfaceParse`·`kidAskOf` 와 같은 뜻)를 뽑아, 이번에 읽는 보고 가운데 질문으로 끝나는 가장 새 보고 하나(마루의 choice 는 한 답에 한 묶음)의 끝에 「(앱 표지) 이 보고는 사용자에게 고르라고 묻는 질문으로 끝난다」 줄을 붙인다. 총괄 지침(`prompts/sections/child-sessions*.md`)은 이번 답 끝에서 같은 질문을 마루의 `choice` 로 묻고, 고른 글을 `maru tell` 로 그 세션에 보내게 한다.
- R21a. 하위 세션의 질문 도구 카드(사용자 요청 2026-12-17): 하위 세션이 `AskUserQuestion` 으로 기다리는 중이고 앱이 그 질문을 받았으면(ask-hook R12, `w.ask` 는 pid 확인을 마친 살아 있는 요청뿐) `kidAsks` 가 그 하위 세션의 보고 선택지 대신 `kind:'form'` 항목(`askView` 모양)을 낸다. 3초 미만 남았거나 이미 답한 질문은 내지 않는다. 마루 화면의 같은 자리(`#read-kidq`)에 「하위 세션 질문 · <제목> · 세션 열기」 머리와 그 질문 카드(한 개·여러 개 고르기, 직접 입력, 「답 보내기」)를 그린다. 기본으로 골라진 것은 없고, 골라 둔 것은 다시 그려도 지킨다. 단추는 「답 보내기」와 「답하지 않고 새 지시 먼저」(ask-hook 의 `chat` 답: 질문을 거절해 하위 세션의 턴이 끝나고, 질문 때문에 대기하던 이어 지시(R17 대기열)가 먼저 들어간다. 사용자가 누를 때만, 앱이 스스로 고르지 않는다) 둘이다(터미널에서 답하기는 「세션 열기」로 하위 세션에서). 렌더러는 (마루 id, 하위 세션 id, 질문 id, 동작, 번호·직접 입력 글)만 보낸다(`kidask:form-answer`, 동작은 answer·chat 만). main 은 보낸 창이 마루이고 마루가 활성이며 하위 세션이 그 마루의 하위 세션(완료·가짜 아님)일 때만 받고, 그 뒤는 자기 카드와 같은 함수(`askAnswerFor`: 요청이 살아 있는지 다시 보고 값을 만들고 서명해 답 파일을 쓴다)가 한다. 실패가 지난 질문(stale·expired)이면 「이미 답했거나 지나갔습니다」 줄을 5초 보이고, 아니면 카드 안에 이유를 보인다. 보낸 뒤 「답함 · 제목: 고른 답」을 5초 보인다. 「선택지 띠 답」(`kidask:answer`)으로는 이 카드에 보내지 않는다.
- R22. 위임 원칙(지침 몫, 사용자 결정 2026-12-14): 총괄 세션(`maru open`·`maru tell` 이 되는 세션)은 대화·조회·지시만 한다. 대상 폴더에 쓰기, git 쓰기, 빌드·시험·설치는 크기와 상관없이 하위 세션에 맡기고 「<제목> 세션에 넘겼어요.」 한 줄로 턴을 끝낸다. 같은 PR·브랜치·티켓으로 이어지는 일은 그 하위 세션에 `maru tell` 로 보내고, 맞는 세션이 없을 때만 새로 연다. 사용자가 「여기서 바로 해」라고 하면 그 일만 직접 한다. 이를 돕도록 하위 세션 보고에 그때의 git 브랜치(`branch`, 안전한 글자 80자, 1초 안에 못 얻으면 뺀다)를 담고, `maru ws list` 는 「브랜치」 열에 하위 세션마다 가장 최근 보고(읽은 것 포함, 「답함」 표지 제외)의 브랜치를, 없으면 폴더의 지금 브랜치에 「(폴더)」를 붙여, git 이 아니면 `-` 를 보인다.
- R23. 하위 세션이 총괄에 Claude Code 의 세션 간 글(`<cross-session-message from-name=…>`)로 보고를 보내면, 하위가 아닌 작업 공간(완료한 하위 세션도 하위로 본다)의 읽기 화면은 그 글을 「마루의 지시」 말풍선(reading-view R52)이 아니라 R55 의 접힌 「하위 세션 보고 · <이름>」 줄로 그린다. 원문은 줄을 누르면 펼친다. 정리해 전하는 일은 마루의 답이 맡는다. 하위 세션 화면에서는 R52 그대로다(`talkXsNote`, `readCurIsKid`).
- R24. 띠의 「보고 n」을 눌러 여는 하위 세션 보고 창은 보고 글 속 `maru-surface` 블록을 원문 대신 평문 줄로 보인다(`reportPlainText`: 제목·「이름: 값 (설명)」·✓✗– 확인·⚠ 위험·[섹션]·선택지 「· 」 줄). 닫히지 않은 블록도 같다. 다른 코드 블록은 그대로다.
- R25. 총괄 세션의 코드 읽기 막기(사용자 결정 2026-12-14): 총괄 세션은 다른 프로젝트의 소스 코드를 읽거나 검색하지 않고, 코드를 읽어야 답할 수 있는 질문은 그 건의 작업 세션에 맡긴다(CLAUDE.md 「위임 원칙」, 늘 불러옴). `scripts/lead-guard.sh` 가 마루 폴더의 `.claude/settings.json` PreToolUse(Read·Grep·Bash)로 돌며, 대상 경로가 마루 밖이고 git 저장소 안(홈·/ 의 `.git` 은 세지 않음)이거나 코드 확장자면 `permissionDecision: deny` 와 「`maru ws list` → `maru tell`」 안내를 낸다. Bash 는 heredoc 본문(브리핑 글)을 빼고, 명령 치환(`$(…)`·backtick) 속 명령을 따로 떼어, 마디마다 `cd` 와 `이름=값` 변수를 따라가며 경로 인자와 `-c` 글 속 경로를 보고, git status·log(패치 옵션 없이)·show(--stat 류만, `HEAD:파일` 은 막음)·branch·rev-parse·worktree list, ls·cd·echo·`maru` 같은 조회는 통과시킨다. 서브에이전트의 호출도 막는다. Glob(파일 목록)은 ls 와 같게 보아 걸지 않는다. 통과: 메인 세션의 마지막 사용자 글에 「여기서 바로 해」(영어 do it right here, 서브에이전트에는 통하지 않음) / 마루 저장소·그 워크트리·`MARU_HOME`·`~/.claude`(기억) / 하위 세션(`MARU_PARENT_WS`)·회고(`AGENT_REFLECTING`)·`MARU_LEAD_GUARD=off`. 입력이 깨졌거나 python3 가 없으면 조용히 통과한다. 맞는 작업 세션이 없으면 총괄은 묻지 않고 그 프로젝트 폴더로 바로 `maru open` 해서 확인을 맡긴다(사용자 요청 2026-12-21, 「열어도 될까요?」로 턴을 끝내지 않음. 폴더 후보가 둘 이상이고 고를 수 없을 때만 묻는다). 막는 안내 글도 같은 말을 한다.
- R26. 자동 깨움(사용자 결정 2026-12-14, 1.7.1): 마루 작업 공간의 보고 폴더에 안 읽은 보고(「답함」 표지 제외, 앱이 쓴 예약 결과 보고 포함: schedules R20)가 있고 마루가 쉬고 있으면, 앱이 고정 문장(`wakeText`, `[마루 자동 알림] …` / `[Maru auto notice] …`) 하나를(2026-12-16 문장에 「예약 결과」를 더했고, 앞 판 문장도 `WAKE_TEXT_OLD` 로 알아본다) 붙여넣기+Enter 로 보내 턴을 연다. 보고 글은 넣지 않는다. UserPromptSubmit 훅(`child-reports.sh`)이 늘 하던 대로 미검증 데이터 블록으로 붙이고 읽은 곳으로 옮긴다. 보내는 때(`wakeDue`): 설정 `autoWake`(child-approved.json, 없으면 켜짐)가 켜짐 / pty 가 있음(멈춘 마루를 새로 띄우지 않는다) / 보낼 길이 있음(`wakePath`: 앞 턴이 답으로 끝난 idle 이면 바로 쓴다(`direct`). 끊긴 턴·앱 재시작 뒤 아직 턴이 없는 pty·답 뒤 입력·백그라운드 작업만 남음이면 R34 의 화면 확인 길(`screen`, `readSendChecked` plain·screen·tell, 지우지 않음)로 빈 입력줄 상자를 확인한 뒤 넣는다. 화면 확인이 실패하면 같은 보고에 대해 10초에서 두 배씩 5분까지 늘려 다시 본다. 글만 넣고 Enter 를 못 보냈으면 다시 넣지 않고 간격·상한에 센다. 2026-12-18: 앞 턴이 답 없이 끝난 마루에서 깨움이 기다리기만 해 예약 결과가 사용자의 다음 메시지에 묻혔다) / 사용자 초안 없음(`direct` 길만. 화면 확인 길은 상자가 빈 것을 화면으로 본다) / 가장 새 보고가 3초 지남(동시에 끝난 보고를 묶는다) / 그 보고로 아직 안 깨움 / 앞 깨움에서 20초 지남 / 1시간에 12번 아래. 읽기 화면은 이 문장을 말풍선이 아니라 「하위 세션 보고 · 보고가 와서 마루가 확인합니다」 한 줄로 그린다(`talkUserSys` 가 `wake`). 지시문(prompts/sections/child-sessions)은 이 턴을 사용자의 요청으로 보지 않고 보고만 짧게 전하게 한다.
- R27. 자동 완료(사용자 결정 2026-12-14, 1.7.1): 30초마다, 설정 `autoDone`(없으면 켜짐)이 켜져 있으면 하위 세션 중 마지막 보고 뒤 10분(`AUTO_DONE_IDLE_MS`) 동안 아무 입력(이어 지시·읽기 입력·pty 입력)이 없는 것을 R19 의 완료로 옮긴다(`autoDoneDue`, `markDone`). 옮기려면 R30 의 일 목록이 모두 done 이어야 한다. 옮기지 않는 때: 지금 보는 작업 공간 / 상태가 `idle` 이 아님 / 최신 보고에 아직 답하지 않은 질문(R21)이 있음 / 보고의 백그라운드 수(`bg`)가 0 보다 큼 / 기다리는 이어 지시가 있음 / pty 가 없음. 옮기면 마루 줄에 「조용해진 하위 세션을 완료로 옮겼습니다: <제목>」 알림을 단다. 되돌리기·다시 열기는 R19 그대로다.
- R14. 앱은 마루 입력줄에 글을 채울 때 Enter 를 누르지 않는다. 사용자가 보내야 도착한다. 예외는 R26 의 자동 깨움 하나다(사용자 결정 2026-12-14): 앱의 고정 문장만 보내고, 밖에서 온 글은 넣지 않는다.
- R28. 이어 지시를 넣을 때 `claudeUp` 은 보지 않는다(앱을 다시 켜며 되살린 작업 공간은 늘 거짓이라 대기만 하다 30분 뒤 버려졌다, 2026-12-14). 길은 `tellPath` 가 고른다: `readCanSend` 가 통과하면 바로 붙여넣기+Enter, 이 pty 가 뜬 뒤 훅 기록이 하나도 없으면(되살린 뒤 아직 턴이 없음, `first`) 화면 확인 길(`readCanSendScreen` + `readSendChecked`, reading-view R34 와 같은 화면 확인, 쓰던 글은 지우지 않음)로 활성 작업 공간이 아니어도 넣는다. 답변 뒤 압축(자동 압축·`/compact`)만 있었던 세션도 같은 화면 확인 길로 넣는다: 압축은 답변 줄 없이 쉬는 중 기록을 새 시각으로 남겨 `readCanSend` 가 `failed` 를 내지만 끊긴 턴이 아니다(`tellAfterCompact`: 원래 기록·표시가 idle, 대화 기록이 압축 표시로 끝남, 마지막 대화 줄이 그 앞의 답변, 쉬는 중 기록이 압축 시각 이후. 2026-12-21, 이어 지시 세 건이 30분 대기 뒤 버려졌다). 권한 확인 창(`waiting`)·일하는 중(`busy`, 백그라운드 작업 포함)·입력줄에 쓰던 글(`draft`·`touched`)·그 밖의 끊긴 턴(`failed`, Esc 로 중단한 턴 등)·Claude 가 앞에 없음은 기다린다. 글만 넣고 Enter 를 못 보냈으면 다시 넣지 않고 마루 작업 공간에 `tell-unsent` 로 알린다. 기다리면 까닭(`TELL_WHYS`)을 세 곳에 보인다: 하위 세션 줄의 「지시 대기 n · 까닭」, 마루 작업 공간 알림(`tell-queued`, 까닭 포함, 지시마다 한 번), 보낸 쪽. 보낸 쪽을 위해 앱은 요청 `at` 마다 결과(`tellLog`: sent·spawned·queued(+why)·full·refused·unsent·timeout, 최근 5개, 하위 세션만)를 `workspaces.json` 에 적고(저장 본문을 만드는 `workspacesJson` 이 `keepLive` 로 `tellLog`·`startStuck`·`startWait` 를 남긴다. 예전에는 이 단계가 지워 보낸 쪽이 결과를 보지 못했다), `child.py tell` 은 4초까지 기다려 그 결과(넣음·이어 엶·대기와 까닭·못 넣음)를 출력하며, `maru ws list` 상태 열은 「열림 · 지시 대기 n(까닭)」을 보인다. 대기열과 `tellLog` 는 메모리에만 있어 앱을 끄면 사라진다(다시 켜면 `tellLog` 도 비운다).
- R29. 하위 세션을 등록 기다림 없이 열기(사용자 결정 2026-12-14, 1.7.2): 총괄은 하위 세션에 맡길 일이면 프로젝트 등록보다 `maru open` 을 먼저 하고, 등록이 대기·실패면 `--project` 없이 연다. 실패한 명령은 같은 모양으로 되풀이하지 않는다(CLAUDE.md 「위임 원칙」·「학습 루프」, prompts/sections/learning-loop). `maru project add` 는 회고·새벽 정리와 같은 잠금(`state/lock.d`)을 기다리지 않고 한 번만 시도한다(`MARU_PROJECT_LOCK_TRIES` 기본 1). 못 잡으면 한 줄을 `state/projects-pending/<시각>-<pid>-<난수>.txt`(폴더 700·파일 600, 같은 태그/슬러그는 하나, 20개까지)에 남기고 「등록 대기」로 rc 5 를 낸다. 잠금을 쥔 쪽(회고·정리가 잠금을 놓기 직전의 EXIT trap 과 `apply_projects`, 다음 `project add`)이 `merge_pending_projects` 로 같은 병합 본체(`_projects_merge`)에 넘기고 지운다(환경 실패면 남겨 다음에 다시). 뒤에서 도는 「분류 맡기기」는 `MARU_PROJECT_LOCK_TRIES=5` 로 기다린다. `maru project list` 는 대기 줄을 「(등록 대기) 태그/슬러그 — 제목」으로 덧붙인다. 대기 파일도 못 남기면 rc 4.
- R30. 보고 전하기 길이(지침 몫, 사용자 결정 2026-12-15): 총괄은 하위 세션 보고를 결론 1~2줄·사용자가 확인하거나 정할 일·「자세한 건 하위 세션 보고를 펼쳐 보세요」로만 전하고, 보고의 표·단계를 화면 블록이나 긴 글로 다시 쓰지 않는다. 사용자가 직접 청하거나 여러 보고를 합쳐 비교할 때만 예외. 까닭: 같은 내용을 두 세션이 출력해 토큰을 두 번 쓰고 총괄 맥락이 불어난다.
- R30. 맥락으로 완료 판단(사용자 결정 2026-12-14, 1.7.2: 「진행중·완료로 상태 관리하고 마지막 대화를 기준으로 판단」). 하위 세션에는 매 턴 `context-delta.sh` 가 일 목록 규칙을 붙인다(`MARU_PARENT_WS`·`MARU_WS` 가 형식에 맞고 서로 다를 때만). 하위 세션은 답마다 끝에 `<!-- maru-tasks: [{"task","state":"done|open","note"?}] -->` 한 줄로 그 세션이 맡은 일을 모두 적고, 대화 맥락으로 각 상태를 정한다(남은 단계·기다리는 답·사용자 결정이 없을 때만 done, 모르면 open). `child.py report-write` 는 표지를 보고의 `tasks`(1~12개, 제목·메모 80자)로 담고 모든 표지 줄을 글에서 뗀다. 모양이 틀리면 목록 없음. 읽기 화면(`readReactOf`)과 일지 요약(`digest.py`)은 표지 줄을 그리지 않는다. 자동 완료(R27)는 목록의 일이 모두 done 일 때만 한다(`tasksAllDone`). 보고에 목록이 없으면(예전 세션·빠뜨림) 조용함 조건을 통과한 뒤 그 보고 한 건에 한 번, 하위 세션 대화 기록 꼬리(없으면 보고 글)를 haiku 에 데이터로 주고 같은 모양의 목록을 받는다(`doneJudgePrompt`, `parseDoneJudge`). 실패·시간 초과(90초)·모양 틀림이면 완료하지 않는다.
- R31. 보고는 넉넉히 보내고 필요하면 꺼내 본다(사용자 결정 2026-12-16: 중간 요약 모델도, 전체 맥락 전달도 아님). ① 하위 세션은 마지막 답을 4000자까지 보고에 담는다. 넘으면 `cut_at_boundary` 가 앞 60% 뒤의 마지막 문단·줄·문장 경계에서 자르고 「…」를 붙이며, 가린 전문(20000자)을 `reports/<마루>/full/<같은 이름>.txt` 에 둔다. ② `reports-read` 는 합계 12000자를 보고 수로 나누고, 같은 경계 자르기로 줄인다. 잘렸거나 전문 파일이 있으면 「(뒷부분 잘림: 필요하면 maru ws report <id> 로 전문을 본다)」 한 줄을 붙인다. ③ `maru ws report <id>` 는 이 마루의 하위 세션 하나의 최신 보고(안 읽은 것과 `read/` 중 가장 새것)의 전문을, 없으면 보고 본문을 R11 처리를 거쳐 nonce 블록으로 보인다. 다른 마루의 하위 세션이면 거부한다. ④ 하위 세션에는 매 턴 `context-delta.sh` 가 보고 틀 규칙을 붙인다: 결론 → 근거(항목마다 확인 방법: 실행·측정으로 확인 / 코드·문서로 추정 / 확인 못 함) → 확인 못 한 것 → 사용자가 정할 일. 「추정」으로 보고하기 전에 안전한 확인(설정·라우트 읽기, 로컬·개발 실행, 읽기 전용 조회)을 직접 하고, 운영 호출·남의 자격 증명·쓰기·발신이 필요한 확인은 하지 않고 필요한 것만 적는다. ⑤ 총괄은(사용자 결정 2026-12-16, `reports-read` 블록 머리말의 「예외(R31)」 문장. 절 파일 `prompts/sections/child-sessions*.md` 은 한 번 주입 상한 8000자에 여유가 없어 넣지 않는다) 사용자 질문의 답이 걸린 항목이 추정·확인 못 함이면 확실한 정도를 붙여 답하지 않고 그 세션에 `maru tell` 로 확인을 맡긴 뒤 결과로 답한다. ⑤의 확인에 운영 호출 등이 필요하면 먼저 사용자에게 묻는다. 앱의 표시 상한(`REPORT_MAX_BYTES`·`REPORT_TEXT_MAX`)도 32KB·4000자로 맞춘다.
- R14. 앱은 마루 입력줄에 글을 채울 때 Enter 를 누르지 않는다. 사용자가 보내야 도착한다.
- R32. 완료 요청(사용자 요청 2026-12-16: 「완료도 총괄이 직접, 하위 세션도 완료로 넘기라고 하면 완료하고 닫기」). 요청 `v: 4` 를 같은 `requests/` 에 쓴다. ① 마루: `maru ws done <id>` 가 `{v,from,to,at,mac}`(mac = HMAC(키, "4\nfrom\nto\nat\ndone"))를 쓰고, 앱은 요청자가 마루이고 대상이 그 마루의 하위 세션일 때 바로 R19 의 완료(`markDone`, pty 끊기)를 한다. 일하는 중·권한 확인 중·대기 지시가 있으면 `busy` 로 거절한다. ② 하위 세션 자신: 서명 키가 없으므로 `maru done` 은 mac 없는 `{v,from,to,at}` 를 쓰고, 앱은 `from` 의 pty 가 하위 세션이고 그 id 가 `to` 와 같을 때만 받는다(다른 세션을 닫지 못한다). 그 턴이 아직 도는 중이라 바로 옮기지 않고 `doneAsk` 로 적어 두었다가, 2초마다 `pumpDoneAsks` 가 Stop 훅이 요청 뒤에 쉼을 적었고(출력이 잠깐 없는 것은 쉼으로 보지 않는다) 그 쉼이 3초 이어지고 대기 지시가 없으면 옮긴다(`doneAskStep`). 요청을 쓴 시각 뒤에 새 입력(이어 지시·읽기 입력·pty 입력)이 있으면 취소, 30분이 지나면 버린다. 옮기지 못하면 마루 줄에 알린다. 한도는 마루 요청과 자기 완료를 따로 센다(1분 6건씩). 겹친 요청이 먼저 옮겼으면 뒤 요청의 결과도 `done` 이다. `maru ws list` 상태 열에 「완료 대기」를 보인다. 결과는 `tellLog` 에 `done`·`later`·`busy`·`cancel`·`timeout` 으로 남아 보낸 쪽이 읽는다. 옮기면 마루 줄에 「마루가 하위 세션을 완료로 옮겼습니다」 / 「하위 세션이 스스로 완료로 넘어가 닫혔습니다」 알림을 단다. 하위 세션에는 매 턴 규칙(`context-delta.sh`, R30 과 같은 줄)으로 사용자가 완료를 청할 때만 `maru done` 을 쓰게 한다. 되돌리기·다시 열기는 R19 그대로다.
- R33. 하위 세션에 매 턴 붙는 규칙(`scripts/context-delta.sh` 의 「하위 세션 진행 규칙」 줄)은 보고까지 한 턴에 마치라고 하고, 뒤에서 실제로 도는 일이 없으면 「정리해서 보고하겠다」고 말하고 턴을 끝내지 말며, 도는 일이 있으면 그 작업 단위 체크리스트를 보이라고 적는다(2026-12-17 사용자 지적: 하위 세션이 「판정을 정리해 보고를 씁니다」라고 하고 턴이 끝남). 맡긴 일 머리말은 16KB 전달 한도(4000자 프롬프트) 때문에 늘리지 않는다. 모든 앱 세션에 붙는 서피스 서버 지시(live-surface R26·R28)와 같은 규칙이다.
- R34. 시작 멈춤(사용자 요청 2026-12-17: 하위 세션이 시작 화면에서 멈춰 첫 턴이 안 열렸는데 앱·총괄 모두 몰랐고 체크리스트가 「진행 중」으로 보였다). 프롬프트 파일을 넘겨 새 pty 로 띄운 하위 세션이 `START_STUCK_MS`(90초) 안에 훅 상태 기록(`readAgentState`)을 하나도 만들지 못하면 `startStuckJudge` 가 멈춤으로 가린다. 래퍼가 훅을 붙인 세션(`sessionHooked`)만 본다(기록이 안 생기는 곳은 알 수 없다). 판정은 2초 반복(`startStuckSweep`)이 한다. 멈춤이면 `w.startStuck=true`, 부모에 알림(`kind:'start-stuck'`, 「<제목> 세션이 시작 화면에서 멈춰 첫 지시가 들어가지 않았어요…」), `childLog('warn','start-stuck')`. 훅 기록이 생기거나 pty 가 끝나거나 새로 뜨면 푼다. `workspaces.json` 에 `startStuck` 을 쓰고(완료한 세션은 빼고) 앱을 다시 켤 때는 읽지 않는다. 멈춤이 풀리면(훅 기록이 생김) 부모에 `kind:'start-resumed'`(「<제목> 세션이 시작됐어요」)를 보낸다. 같은 조건에서 90초 전까지는 `startWaitJudge` 가 `w.startWait=true` 로 두고(저장, 훅 기록이 생기거나 멈춤으로 바뀌면 풂) `maru ws list` 상태 열은 「시작 확인 중」/`starting`, 멈춤이면 「시작 멈춤(첫 지시 안 들어감)」을 보이고, `maru tell` 결과는 멈춘 세션이면 한 줄을 먼저 알린다. 폴더 신뢰 질문에 앱이 대신 답하지 않는다. 총괄은 `maru open` 뒤 `maru ws list` 가 「열림」이 될 때까지 진행 중이라 말하지 않고 체크리스트 항목을 wait 로 둔다. 「시작 멈춤」이면 사용자에게 알린다(prompts/sections/child-sessions). 알려진 한계: claude 가 곧바로 끝난 경우는 판정하지 않는다(pty 가 없으면 멈춤·확인 중 표시를 푼다). 하위 세션 체크리스트 항목의 처리는 live-surface R25.
- R35. 열기 결과 돌려주기(사용자 지적 2026-12-21: 회사 칸에서 열기가 거절됐는데 총괄이 「열기 요청이 들어갔다, 승인 창이 뜨면 승인해 달라」고 말했다). 앱은 열기 요청을 판정할 때마다 요청한 총괄 작업 공간의 `openLog`(요청의 at 마다 하나, 최근 5개)에 `opened`·`asking`(확인 창)·`refused`(+까닭 코드: 판정 이유, `cancel`, `start`)를 적고(`openLogSet`), `workspaces.json` 에 최상위 작업 공간만 저장한다(`openLogClean`, 앱을 다시 켜면 비움). 인증 전 거절은 누가 보냈는지 몰라 적지 않는다. `child.py open` 은 `MARU_WS` 가 있으면 `MARU_OPEN_WAIT`(기본 8초, 30초 상한) 동안 그 기록을 기다려 「열었습니다」(0)·「확인 창을 띄웠습니다」(0)·「열지 못했습니다 - 까닭」(4, stderr)·「앱의 답이 아직 없습니다」(0)를 낸다. 총괄은 「열었습니다」일 때만 열었다고 말한다(CLAUDE.md 「위임 원칙」, prompts/sections/child-sessions).

## 흐름
1. 마루가 `maru open <폴더> <<'EOF' 브리핑 EOF` 를 실행한다. `child.py open` 이 폴더·제목·브리핑·`--project`·`--squad` 를 검증하고, 서명해 `state/app/requests/<ms>-<8hex>.json` 에 쓴다. 스쿼드를 지정하면 `v` 가 2다.
2. 앱이 폴더를 감시해 요청을 읽는다(`handleChildRequest`). `--project` 는 요청한 총괄의 칸의 `projects.txt` 로 확인한다(`registryKeys(item.space)`: 회사 칸은 회사 data. 2026-12-21 전에는 개인 목록만 보아 회사 칸의 `--project` 가 늘 `project-unknown` 으로 거절됐다). `decideChildRequest` 가 이름·크기·만료·형식·요청자·서명·재전송·폴더·프로젝트·자식 수·작업 공간 수·분당 한도·일일 한도를 이 순서로 본다.
3. 부모와 `claude` 를 확인하고 팀 목록을 읽는다. 실제로 열 폴더(`d.real`)에서 `approvalReal` 로 열쇠를, `dirStamp` 로 폴더의 지금 값을 구한다. `childConsentNeeded` 의 이유 코드는 `off`·`dir`·`root`·`new`·`stamp`(폴더 값을 구하지 못함)·`dev`·`ino`·`cfg` 다.
4. `childConsentNeeded` 가 null 이면 `childLaunchCheck` 후 바로 `launchChild` 한다. 팀은 `autoOpenSquad` 가 정한다. 아니면 확인 창을 띄운다.
5. 사용자가 「열기」를 누르면 같은 `childLaunchCheck` 후 `launchChild` 한다. 열린 폴더를 `child-approved.json` 에 더한다. 「취소」면 아무것도 열지 않고 알림만 남긴다.
6. `launchChild` 가 프롬프트 파일을 쓰고(`writeChildPromptFile`), 마루 아래 들여쓴 작업 공간을 만들고, 환경변수(`childEnvVars`)를 정해 pty 를 띄운다. 래퍼를 쓸 수 없으면 입력줄에만 채운다.
7. `scripts/maru-claude.sh` 가 `MARU_CHILD_PROMPT_FILE` 을 `child.py take-prompt` 로 검증·읽기·삭제하고 `claude … -- <프롬프트>` 로 넘긴다. 읽지 못하면 고정 안내문을 첫 입력으로 넣는다. `MARU_CHILD_SQUAD` 는 `squads.py session-agent` 가 `sq-<slug>-session` 을 낼 때만 `--agent` 가 된다. 두 환경변수는 `claude` 에 넘기지 않는다.
8. 하위 세션이 턴을 마칠 때마다 Stop 훅(`journal-tick.sh`)이 `child.py report-write` 로 마지막 어시스턴트 글을 `state/app/reports/<부모 작업 공간 id>/` 에 쓴다.
9. 마루의 다음 입력 때 UserPromptSubmit 훅 `child-reports.sh` 가 `child.py reports-read` 를 불러 읽지 않은 보고를 블록으로 낸다. 읽은 보고는 `read/` 로 옮긴다.
10. 사용자가 「+ 하위」로 직접 열 때는 `sub:prepare`, `sub:pick-folder`, `sub:open` 을 거친다. 폴더는 main 이 연 선택창의 결과이고, 렌더러는 한 번 쓰는 토큰만 받는다. 열기 창이 곧 확인이므로 확인 창이 없다. 「마루에게 알리기」를 켜면 마루 입력줄에 고정 한 줄(`subNoticeLine`)을 채운다. 못 채우면 목록에 「건너뜀」 표시만 남긴다.
11. 이어 지시: 마루가 `maru ws list` 로 하위 세션 id 를 찾고 `maru tell <id> <<'EOF' 글 EOF` 를 실행한다. `child.py tell` 이 서명한 v3 요청을 같은 `requests/` 에 쓰고, 앱의 `handleChildRequest` 가 `isTellRequest` 로 갈라 `handleTellRequest` → `decideTellRequest` → `tellDeliver`(R17)로 보낸다. 대기 글은 2초마다 `pumpTells` 가 `tellPath`(R28)로 다시 보고 보낸다.
12. 완료: 읽기 화면 머리의 「완료」나 작업 공간 오른쪽 메뉴가 `ws:done` 을 부른다(`markDone`). 마루의 `maru ws done <id>`·하위 세션의 `maru done` 은 v4 요청으로 `handleDoneRequest` → `decideDoneRequest` 를 거친다(R32). 되돌리기·다시 열기는 `ws:undone`. 한 시간마다 `sweepDone` 이 30일 지난 완료를 지난 대화로 넘긴다.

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
| child-tell | scripts/child.py | `def cmd_tell(data, args):` | 대상 확인 후 이어 지시 요청 파일 쓰기 |
| child-ws-report | scripts/child.py | `def cmd_ws_report(data, args):` | 하위 세션 하나의 최신 보고 전문 꺼내기(R31) |
| child-tell-decide | app/lib/setup-children.js | `function decideTellRequest(c) {` | 이어 지시를 받을지 판정한다(순수) |
| child-done-rules | app/lib/setup-children.js | `function doneAllowed(` | 완료 가능 여부, 30일 만료, 완료 묶음 |
| child-asks | app/main/children.js | `async function kidAsks(parentId) {` | 아직 답하지 않은 하위 세션 질문(R21) |
| read-xs-kid-note | app/lib/list-send.js | `function talkXsNote(text) {` | 총괄에 들어온 세션 간 글을 보고 줄 모양으로(R23) |
| child-ask-of | app/lib/surface-talk.js | `function kidAskOf(surf) {` | 보고의 화면 블록에서 답할 수 있는 질문(순수) |
| report-plain | app/lib/surface-talk.js | `function reportPlainText(text) {` | 보고 창에 보일 글: 화면 블록 원문을 평문 줄로(순수) |
| child-wake-rules | app/lib/setup-children.js | `function wakeDue(c) {` | 자동 깨움 판정(R26)과 자동 완료 판정 `autoDoneDue`(R27) |
| child-start-stuck | app/lib/setup-children.js | `function startStuckJudge(c) {` | 시작 멈춤 판정(R34). 반복은 children.js `startStuckSweep` |
| child-tell-handle | app/main/children.js | `function handleTellRequest(item) {` | 이어 지시 전달(이어 열기·보내기·대기) |
| tell-path | app/lib/list-send.js | `function tellPath(c) {` | 이어 지시를 바로·화면 확인 뒤 넣을지, 기다릴지와 까닭(순수) |
| child-done | app/main/children.js | `function markDone(` | 완료로 옮기기 |
| child-done-decide | app/lib/setup-children.js | `function decideDoneRequest(c) {` | 완료 요청(v4)을 받을지 판정(R32) |
| child-done-request | app/main/children.js | `async function handleDoneRequest(item) {` | 완료 요청 처리와 자기 완료 대기(`pumpDoneAsks`) |
| child-ws-done | scripts/child.py | `def cmd_ws_done(data, args):` | 마루의 완료 요청 쓰기 |
| child-done-self | scripts/child.py | `def cmd_done_self(data, args):` | 하위 세션의 자기 완료 요청 쓰기 |
| child-designdoc-install | scripts/designdoc.py | `def cmd_install(data, args):` | 회고가 쓴 문서를 검증해 설치한다 |
| lead-guard | scripts/lead-guard.sh | `"$py" -I -c "$code" "$ROOT"` | 총괄 세션의 다른 프로젝트 코드 읽기 판정(R25) |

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
- `child-approved.json`: `{ "version": 2, "auto": bool, "anyDir": bool(없으면 켜짐, 깨진 파일은 꺼짐), "dirs": [{ real, dev, ino, cfg, at }], "noticed"?: true }`. `real` 은 NFC 실제 경로, `dev`·`ino` 는 숫자 문자열, `cfg` 는 `.claude/settings.json` 과 `settings.local.json` 내용의 sha256(또는 `unreadable`). 최대 200개, 넘으면 오래된 것부터 버린다. 파일이 없으면 auto 켜짐·빈 목록. 깨졌으면 auto 꺼짐·빈 목록이며 `.bak` 으로 옮긴다. version 1 은 목록을 버리고 auto 켜짐. 시험·개발 모드에서는 쓰지 않는다.
- 「확인 없이 열림」 표시(`noAsk`)는 작업 공간 파일에 하위 세션 항목의 `noAsk: true` 로 저장된다. 사용자가 그 작업 공간을 활성화하거나, 닫기·정리로 다음 작업 공간이 활성이 되거나, 시작 때 처음 보이는 활성 작업 공간이면 지우고 저장한다. 앱 소유 파일은 시작 때 한 번 읽고, 읽기 전에는 쓰지 않는다.
- 이어 지시 요청 필드(v3): `v`, `from`, `to`, `prompt`, `at`, `mac`. 서명 문자열은 `3`·from·to·at·sha256(prompt) 를 줄바꿈으로 잇는다.
- 완료 필드: 하위 세션 항목에만 `done: true`, `doneAt`(ms), `finalReport`(4000자 이하로 저장, 읽을 때 2000자)를 `workspaces.json` 에 둔다.
- 요청 필드: `v`(1|2), `from`, `cwd`, `title`, `prompt`, `at`, `mac`, 선택 `project`·`squad`. 다른 키는 거부한다.
- 보고: 글 4000자(넘으면 줄 경계에서 자르고 전문 20000자를 `full/<같은 이름>.txt` 에 따로, 20개), 파일 32KB, 폴더당 20개. 읽을 때 최신 5개(자식마다 최신 1개 먼저), 합계 12000자(R31). `workspaces.json` 에서 이 작업 공간의 자식이 아닌 세션의 보고는 버린다.
- 환경변수: `MARU_APP_SESSION`, `MARU_REQ_KEY`, `MARU_WS`, `MARU_PARENT_WS`, `MARU_PROJECT`, `MARU_CHILD_PROMPT_FILE`, `MARU_CHILD_SQUAD`. 앞의 둘은 마루 세션에, 뒤의 둘은 하위 세션에만 있다.
- 설계 문서: `data/projects/<태그>/<슬러그>/design.md`, 이력은 `data/design-history.git`. `designdoc.py` 의 명령: `ensure`, `doc`, `docs`, `install`(0 설치, 10 변경 없음, 1 거부), `decide`(R15), `prompt-docs`, `commit`. 세션 시작 컨텍스트는 `session-context.sh` 가 만든다.
- IPC: `kidask:list`, `kidask:answer`(preload `kidAsks`·`kidAnswer`), `anychild:set`(preload `setAnyChild`), `ws:done`, `ws:undone`(preload `markDone`·`unmarkDone`), `autochild:set`, `childdirs:list`, `childdirs:remove`, `childdirs:clear`, `child:forget-dir`, `child:answer`, `sub:prepare`, `sub:pick-folder`, `sub:open`, `reports:get`. 렌더러가 부르는 이름(`preload.js`)은 `setAutoChild`·`childDirs`·`removeChildDir`·`clearChildDirs`·`forgetChildDir`.

## 시험
- `bash scripts/test-todos.sh`(R29): 잠금을 쥔 동안 `project add` 가 3초 안에 rc 5·대기 파일 하나(600)·같은 키 중복 없음·en 문구, `list` 의 대기 줄, 잠금을 잡은 `add` 와 `apply_projects` 가 대기 줄을 합치고 지움.
- `bash scripts/test-child.sh`(6분쯤): Part A `maru open`, Part B `maru-claude.sh`, Part C 보고 쓰기·읽기, Part D 설계 문서. 임시 폴더에서 돈다.
- `app/tests/child-ask.js`: 보고 줄 해석, 질문 뽑기, 보고 파일의 surf·answered, child.py 의 블록 담기, 연결.
- `app/tests/child-tell-done.js`: 이어 지시 판정·서명(파이썬과 같은지)·전달 길, 완료 묶음·만료, 저장 왕복, 2일 규칙 제외, 보고의 브랜치와 `maru ws list` 브랜치 열(R22, 실제 git·report-write·ws-list 를 돈다).
- `app/tests/child-tell-done.js`(R26·R27): `wakeDue` 의 조건마다 거부, `wakeText` 를 읽기 화면이 알림 줄로 알아봄, `autoDoneDue` 의 조건마다 거부, child-approved.json 의 `autoWake`·`autoDone` 저장 왕복.
- R30: `app/tests/child-tell-done.js`(목록이 모두 done 일 때만·판정 대체·보고 목록 읽기·판정 지시문과 출력·읽기 화면 표지 숨김), `scripts/test-child.sh`(보고 쓰기의 tasks), `scripts/test-ctxdelta.sh`(하위 세션에만 규칙).
- `bash scripts/test-lead-guard.sh`: 다른 프로젝트 코드의 Read·Grep·Bash 막기, 허용 조회, 예외 세 가지, 하위 세션·회고·끔 통과, 깨진 입력, settings.json 배선, CLAUDE.md 의 규칙(R25).
- `app/tests/*.js`: 요청 판정, 서명, 건너뛰기 판정, 목록 파일, 폴더 값, 팀 적용, 「+ 하위」 순수 함수.
- 시험이 못 보는 것: 실제 마루 요청에서 실제 `claude` 시작까지의 끝, 앱 재시작 뒤 목록 읽기, 설정 화면의 실제 모습, 「마루에게 알리기」의 실제 전달. 확인하지 못함.

## 알려진 한계
- R23 은 보낸 세션이 정말 그 작업 공간의 하위인지 보지 않는다(세션 간 글의 이름은 작업 공간 제목과 다를 수 있다). 최상위 작업 공간에 다른 세션이 보낸 글도 「하위 세션 보고」로 보인다.
- 기본 설정(`anyDir` 켜짐)에서는 마루 저장소 밖의 어느 폴더에서든 마루가 쓴 브리핑이 확인 없이 첫 입력이 된다. 연 적 있는 폴더에서는 `anyDir` 을 꺼도 그렇다. 마루가 외부 글에 속아 요청해도 코드는 막지 않는다. 막는 것은 마루의 지침(CLAUDE.md)뿐이다.
- `cfg` 는 `.claude` 의 설정 파일 두 개만 본다. `CLAUDE.md`, `.mcp.json`, 사용자 홈의 설정, 하위 폴더의 설정이 바뀌어도 알지 못한다. 설정 파일이 가리키는 훅 스크립트의 본문, `.claude/agents`, `.mcp.json`, `CLAUDE.md` 가 바뀌어도 다시 확인하지 않는다.
- 설정을 끄거나 폴더를 뺀 뒤에도 이미 지나간 열기는 되돌리지 못한다.
- 이어 지시로 실제 `claude --resume <id> -- <글>` 이 이어지는지, 일하는 중 대기 글이 끝난 뒤 들어가는지는 맥에서 확인하지 못했다.
- 되살린 세션에 화면 확인 길로 이어 지시가 들어가는지(R28)는 맥에서 확인하지 못했다. 대기 중인 지시는 앱을 끄면 사라진다(보낸 쪽은 `maru ws list` 에서 대기 표시가 없어진 것으로만 안다).
- 30일 지난 완료는 기록 파일이 있을 때만 지난 대화에 남는다. 「요약만」 표시는 아직 없다. 완료 줄을 누르면 요약 화면 없이 바로 다시 연다.
- 「이어 열기」 설정이 꺼져 있으면 대화 id 를 저장하지 않아, 앱을 다시 켠 뒤 완료 세션은 원래 대화로 잇지 못하고 새로 시작한다. 이어 지시는 `claudeSid` 로 잇는다(`endSid` 는 보지 않는다).
- `maru ws list` 는 열림·완료만 보이고 지금 일하는 중인지는 보이지 않는다. 브랜치는 마지막 턴이 끝난 때의 것이라, 하위 세션이 그 뒤 브랜치를 바꿨으면 다르다. 보고는 같은 사용자로 도는 하위 세션이 쓰므로 다른 세션 id 로 브랜치를 꾸밀 수 있다(미검증, 목록 끝 안내와 지침이 참고로만 쓰게 한다). 보고가 없는 세션은 폴더 브랜치를 하나씩 1초 제한으로 묻는다.
- 하위 세션이 끝났을 때 마루를 깨우는 일(자동 깨움)은 2차다. 지금은 마루의 다음 입력 때 보고가 들어간다.
- R25 의 Bash 판정은 낱말 수준이다. 앞 명령의 출력이나 `export`·파일에서 온 변수로 만든 경로, 스크립트 파일 안의 읽기는 보지 못한다. 「여기서 바로 해」는 마지막 사용자 글만 본다(같은 턴 안에서만 통한다).
- R26·R27 은 맥에서 실측하지 않았다. 자동 깨움은 Claude Code 가 따로 넣는 `[Cross-session idle notice]`(reading-view R55)와 겹쳐 한 번 더 턴을 열 수 있다. 자동 완료는 조용함에 더해 하위 세션이 스스로 단 일 목록(R30)으로 판단한다. 목록은 모델의 판단이라 틀릴 수 있다(되돌릴 수 있다). 목록 없는 보고의 haiku 판정은 보고마다 한 번 모델을 부른다. R30 은 맥에서 실측하지 않았다. 「초안 없음」은 터미널 입력줄만 본다(읽기 화면 입력창에 쓰던 글은 main 이 모른다). 깨움 상태(간격·시간당 횟수)는 메모리에만 있어 앱을 다시 켜면 처음부터 센다. 꺼 둔 설정은 이전 판 앱이 파일을 다시 쓰면 켜짐으로 돌아간다.

## 이력
docs/plans/surface-panel.md §30.
