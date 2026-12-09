# 읽기 화면
앱이 띄운 claude 세션의 질문과 최종 답변을 대화 기록 파일로 받아 화면에 그리고, 입력창의 글을 터미널의 claude 입력줄로 안전할 때만 보낸다.

## 약속
- R1. 대화 기록은 훅(`scripts/talk-log.sh`)만 쓴다. 앱은 읽기만 한다. 앱이 띄운 세션(`MARU_APP_SESSION` 형식 통과)에서만 쓴다.
- R2. 기록 파일 이름은 훅 입력의 `session_id`(영문·숫자·`-`, 8~64자)다. 같은 Claude 세션을 이어 열면 같은 파일에 이어 쓴다.
- R3. 기록 한 줄은 `{"v":1,"at","role":"user"|"assistant","text"[,"cut"][,"lost"]}` 이고 모드 600이다. 글은 200000자에서 자른다. 훅 입력은 4194304바이트까지 읽는다. 줄 수 240 초과나 8MB 초과면 200줄·6MB 이하로 줄인다. 답한 질문: PostToolUse 훅(`talk-log.sh post`)은 도구가 AskUserQuestion 이고 기록 파일이 이미 있으면 표지 한 줄 `{"v":1,"at","role":"mark","kind":"ask","qa":[{"q","a"}]}` 을 덧붙인다(질문 4개까지, 질문 300자·답 500자까지, 선택지 목록과 설명은 쓰지 않는다. 실패했거나 끊긴 질문은 쓰지 않는다). 앱의 질문 카드로 답했든 터미널에서 답했든 같다. `talkMarks` 가 꼴을 검사하고, 읽기 화면은 그 시각의 자리에 「질문에 답함」 상자(`.read-asked`, `readAskedEl`)로 질문과 고른 답을 그린다(글은 textContent). 같은 초에 끝난 답변보다 앞에 놓는다. 이 상자가 그려지면 질문 카드 자리의 「답한 카드」는 그리지 않는다(`readAskedInTalk`).
- R4. 앱은 판정이 모호하면 보내지 않는다. 권한 질문에는 스스로 답하지 않는다: 사용자가 읽기 화면의 권한 질문 카드에서 고른 답만 넣는다(R35). 폴더 신뢰 질문과 원격 동의 질문에는 답하지 않는다. 선택 창에는 사용자가 읽기 화면의 선택 창 카드에서 고른 선택지만 넣는다. 평점 질문에는 사용자가 읽기 화면의 카드에서 고른 숫자 키만 넣는다.
- R5. 보낼 글은 `readCleanSend` 를 거친다. 16000자(UTF-16 단위) 이하만 보낸다. 렌더러의 판단은 믿지 않고 main 이 다시 판정한다.
- R6. 보내기 판정은 세 길로 나뉜다. 쉬는 중은 `readCanSend`, 세션의 첫 메시지는 `readCanSendFirst`, 작업 중은 `readCanSendBusy`.
- R7. 시험이 이 세 함수의 본문을 해시로 고정한다. 판정을 바꾸려면 새 함수를 만든다.
- R8. 슬래시 명령은 한 줄만 보낸다. 이름이 그 작업 공간의 명령 목록에 정확히 있을 때만 보낸다. 이미지와 함께 보내지 않는다(거부 이유 `img-slash`). 경로로 시작하는 글은 슬래시 명령이 아니며 보통 글로 보낸다(`slashPathLike`). 조건은 넷이다: 글이 `/` 로 시작한다, 첫 낱말에 `/` 가 더 있다, 첫 낱말 뒤에 글이 더 있다, 첫 마디(`/Users/a` 의 `users`)와 그 앞머리가 `SLASH_BLOCK`, `SLASH_BASE`, 명령 목록에 없다. 첫 낱말 뒤의 공백은 빈칸·탭·줄바꿈만 센다. 이 예외는 쉬는 중의 보통 길과 그림 길에만 적용한다. 작업 중 보내기(`readBusyBlock`), 붙여넣기 카드(`readPasteCmdBlock`), 맡아 두기(`compHoldAdd`)는 `/` 로 시작하는 글을 전처럼 모두 막는다. 경로 하나만 쓴 글(`/usr/bin`)과 `/clear/x` 는 전처럼 거부한다.
- R9. 앱이 만든 글(채울 글)은 읽기 화면이 켜져 있으면 터미널에 쓰지 않고 채울 글 띠의 대기열에 둔다. 사용자가 눌러야 입력창에 들어간다.
- R10. 이미지·붙여넣은 글 카드·끌어온 경로는 입력창 안의 일이다. 터미널에는 쓰지 않는다.
- R11. 블록 단추(선택지, next)는 입력창에 채우기만 한다. 보내지 않는다(`surface-block.md`).
- R12. `mermaid` 코드 블록은 격리 프레임(`sandbox="allow-scripts"`, `allow-same-origin` 없음, 자체 CSP)에서만 그린다. 프레임은 전용 주소 `maru-mm://frame/index.html` 로 열고, main 이 이 체계로 고정된 세 파일(`mermaidFrameKey` 가 판정)만 내준다. 메인 문서는 mermaid 마크업을 받지 않고 프레임이 보낸 높이 수만 쓴다(`mermaidReply`). 한도: 코드 20000자, 한 답변에 그림 6개, 5초(`mermaidDrawVerdict`). 못 그리거나 닫히지 않은 블록은 코드로 보인다. 그림 상자는 테두리와 출처 표지(「mermaid 그림」)가 있다. 프레임 안 링크는 지우고(프레임 스크립트) 이동은 막는다(main 의 `will-frame-navigate`). 읽기 화면을 다시 그릴 때 같은 열쇠(`mermaidBoxKey`)의 그림 상자는 재사용한다. 「크게 보기」(또는 그림 자체를 누름)는 제자리 펼침이 아니라 모달(창 가로 약 92%·세로 약 88%, 앱의 다른 모달과 같은 방식: Esc·「닫기」·배경 클릭으로 닫힘, 포커스는 모달 안, 닫으면 「크게 보기」 단추로 복귀)을 연다. 모달 본문은 새 격리 프레임 하나(같은 sandbox·주소·메시지 약속·5초 한도)이고 코드와 `fit: true`(불리언일 때만)를 보내 프레임이 그림을 보이는 영역에 맞춰 키운다(비율 유지, 원래의 4배까지, 맞춘 배율이 0.5 미만이면 가로 폭에 맞추고 세로로 스크롤). 그림 클릭은 프레임이 `{id, open:true}` 만 보내고(모달 프레임은 보내지 않음) 메인은 `event.source` 와 모양(`mermaidOpenMsg`)을 확인한 뒤 연다. 모달은 한 번에 하나이고, 읽기 화면을 다시 그려도 닫히지 않으며, 작업 공간을 바꾸거나 읽기 화면을 닫으면 닫힌다. 닫으면 그 프레임과 수신 항목을 없앤다. 메인 `index.html` 의 CSP 에는 `frame-src maru-mm:` 만 더하고 다른 지시어는 바꾸지 않는다.
- R13. 입력창에 커서가 없을 때 `/` 를 누르면 입력창으로 커서만 옮긴다(`readSlashFocus`). 글자는 넣지 않는다. 다른 입력칸·터미널·편집 영역에 커서가 있거나 창이 떠 있으면 아무것도 하지 않는다.

- R14. 압축은 대화 이력에 남는다. PreCompact 훅(`talk-log.sh compact`)이 기록 파일에 `{"v":1,"at","role":"mark","kind":"compact","trigger":"manual"|"auto"}` 한 줄을 덧붙인다(기록 파일이 없거나 링크이면 쓰지 않는다). `talkParse` 는 이 줄을 항목에 넣지 않고 `marks`(최대 50)로 돌려주고, 렌더러가 항목 사이에 구분 줄(`.read-mark`)로 그린다. 같은 압축의 mark 가 있으면 표지 `compact` 의 임시 한 줄은 보이지 않는다. 압축 중 상태 줄(`.read-status.comp`)은 상자 없이 작업 중 머리(R33)처럼 돌아가는 고리와 글 한 줄로 보인다.

- R15. 압축 중(표지 `precompact`)에도 입력창에 쓸 수 있다. Enter 는 터미널에 쓰지 않고 글을 "맡아 둔 글"로 옮긴다(작업 공간마다 하나, 렌더러 메모리에만 둔다, `compHoldAdd`). 이미지·슬래시 명령은 맡지 않는다. 합친 길이는 `READ_SEND_MAX` 이하. 압축 중에 `readSend` 를 부르지 않는다. 권한 확인 대기와 다른 잠금 이유는 바뀌지 않는다.
- R16. 압축이 끝나면(또는 표지 120초 만료) 렌더러가 `compHoldVerdict` 가 `send` 일 때만 평소의 보내기 길(`window.maru.readSend`)로 한 번 보낸다. 조건: 활성·읽기 화면 보임·모달 없음·보내는 중 아님·질문 카드 없음·세션 안 끝남·`readLock()` 이 ''·끝난 뒤 1.5초 지남. 거부되면 다시 시도하지 않고 글을 입력창 앞에 붙여 되돌린다. 끝난 뒤 60초 안에 조건이 안 맞으면 포기하고 되돌린다. 띠의 「취소」도 되돌린다.
- R17. 입력창 아래에 세션이 있는 폴더의 git 브랜치를 보인다(`gitReadHead`). git 명령은 실행하지 않는다. 폴더(훅 기록의 `cwd`, 없으면 작업 공간 폴더)에서 위로 12단계까지 `.git` 을 찾아 `HEAD`(4KB 이하 일반 파일)만 읽는다. 워크트리(`.git` 이 파일)는 `gitdir:` 줄을 따라간다. 작업 공간마다 캐시하고 폴더가 바뀌었거나 5초가 지났을 때만 다시 읽는다. 읽을 수 없으면 숨긴다.
- R18. mermaid 그림에서 코드가 칠한 구역(`rect rgb(...)`, `style … fill` 등) 위의 글자와 선은 대비가 낮을 때만 색을 바꾼다. 프레임이 그린 뒤 바탕색을 계산해 밝은 색(`--ink`)과 어두운 색(`--bg`) 중 더 잘 보이는 쪽을 쓴다(`fixContrast`, 글자 대비 3 미만, 선 2 미만). 화살촉은 색을 바꾼 사본을 만들어 그 선에만 건다.
- R19. 선택 창 카드(`read-menu-*`)는 터미널 화면의 바닥 줄이 `Enter to confirm` 으로 시작하고 `❯` 선택지가 2~9개일 때만 뜬다(`termMenu`). 숫자로 시작하는 선택지, 권한 확인 문구, 입력줄 상자, 상자 테두리(`╰╯╭╮│`) 위의 머리글은 거부한다. 같은 창인지는 머리글과 선택지로 비교한다(`termMenuSig`). 사용자가 선택지를 누르면 `read:menu-pick` 이 화면을 읽고 방향키와 Enter 만 쓴다. Esc 와 다른 글은 쓰지 않는다.
- R20. 쓰기 직전에 훅이 있는 세션인지, 권한 확인 중이거나 작업 중이 아닌지, 사용자 입력이 없었는지 본다. 출력이 300ms 가라앉은 뒤 화면을 한 번 더 읽어 같을 때만 쓴다. 1500ms 안에 못 맞추면 쓰지 않는다.
- R21. 평점 질문 카드는 입력줄 상자 위의 `숫자: 글` 줄이 `promptBoxCheck` 의 `survey` 이유일 때만 뜬다(`termSurvey`). 입력줄이 비어 있어야 한다. `read:survey-pick` 은 숫자 키 한 글자만 쓴다. Enter·Esc 는 쓰지 않는다. 보내기를 막는 규칙은 그대로다.
- R22. 읽기 화면이 켜지면 터미널은 접혀 시작한다. 접힌 터미널은 자리를 차지하지 않는다. 열고 접기는 읽기 화면 머리의 `#read-term` 단추로만 한다. 터미널에 답할 질문이 떠 있으면 이 단추에 주황 점을 단다. 터미널이 읽기 화면 옆에 열려 있는 동안 터미널 머리줄의 원격 토글은 숨긴다(읽기 머리줄의 토글이 같은 일을 한다).
- R23. 앱이 터미널에 글을 보낸 직후 사용자가 터미널의 질문을 볼 수 있어야 한다. 원격 토글이 문장을 보내는 데 성공하면, 읽기 화면에서 터미널이 접혀 있을 때 터미널을 열고 포커스를 터미널에 준다. 첫 만남 시작(`meet:start`)이 성공해도 같다. 앱이 열자마자 터미널을 미리 열지 않고, Claude Code 의 질문에 대신 답하지 않는다.
- R24. 원격 표시가 「원격 확인 중」(`unknown`)일 때 토글을 누르면 확인 창을 한 번 띄운다. 승인하면 `rcCanSend` 의 나머지 조건(세션, 셸 아님, 입력줄 준비, busy·waiting 아님, 조용함, 초안 없음)을 다시 확인하고 `/remote-control` 을 한 번 더 보낸다(`rcCanSendConfirmed`). `rcCanSend` 의 `unknown` 거부는 그대로다. 승인된 재전송은 터미널 화면 검사(`promptBoxCheck`: 빈 입력줄 상자가 보임)를 통과할 때만 쓴다. 통과하지 못하면 쓰지 않고 `screen` 으로 거부하며, 렌더러는 터미널을 열고 「터미널에 질문이 떠 있을 수 있습니다」를 보인다. 화면을 읽은 뒤 쓰기까지 `await` 를 두지 않는다. 확인 창이 떠 있는 동안 표시가 풀렸으면(`unknown` 이 아니면) 보내지 않고 `resolved` 로 거부한다(`rcResendVerdict`). 시간 제한으로 상태를 풀거나 상태를 비우는 단추는 두지 않는다. 켜기를 요청했는데 60초 뒤 꺼짐으로 확정되고 그 요청 동안 연결된 적이 없으면 이유를 한 번 알린다(`rcOnFailed`, 요청마다 한 번, 요청 뒤 3분까지만). 켜짐을 봤는지는 요청이 걸린 모든 작업 공간에서 기록한다. 읽기 화면이 켜져 있으면 원격 안내(실패 알림·거부 안내)를 오른쪽 열이 아니라 읽기 입력창 아래 안내 줄에 띄운다(`rcNote`).
- R25. 마지막 터미널 입력의 출처(`markIn(w, 출처)`)를 기록해 잠금 안내 문구를 고르는 데만 쓴다. `readCanSend*` 와 `touched` 판정은 출처를 보지 않는다. 출처가 앱이 쓴 입력(`rc`·`rate`·`choice`·`stop`·`meet`·`drop`·`sub`)이면 입력창 아래 안내가 원인과 「터미널 열기」를 알리고, 사용자의 직접 입력(`user`)이거나 모르면 기존 문구(`read.input.touched`)를 쓴다.
- R26. 읽기 화면 우선 보내기: 읽기 입력창의 글이 터미널 입력줄보다 우선한다. `readCanSend` 가 `touched`(답변 뒤 터미널 입력)나 `draft`(입력줄에 쓰던 글 추측)로만 막으면 `readForceOk` 가 `readCanSendForce` 로 다시 판정하고, 통과하면 화면을 확인하며 보내는 길(`readSendChecked`, `opts.clear`)로 간다. `readCanSendForce` 는 두 조건만 빼고 `readCanSend` 의 나머지 거부를 그대로 둔다. 순서: 화면에서 입력줄 상자를 찾는다 → `esc to interrupt` 가 보이면 거부 → 상자에 글이 있으면 같은 틱에서 Ctrl+C 한 번으로 지우고 빈 상자를 다시 확인 → 붙여넣기 → 글이 상자 안에 보이는 것을 확인 → Enter. 상자를 찾지 못하거나 선택 창·평점 질문 흔적이 있으면 아무것도 쓰지 않고 거부한다(보통 글 `force-screen`, 슬래시 명령 `slash-screen`). 슬래시 명령을 넣은 뒤의 확인(`promptBoxSlash`)은 명령 후보 목록에 고른 줄(`❯ /이름`)이 있으면 그 이름이 보낼 이름과 같을 때만 Enter 를 쓴다. 후보 목록의 자리는 상자 아래 전부와, 상자 위 경계선에 빈 줄 없이 붙은 줄 묶음이다. 그보다 위에 다른 이름의 `❯ /이름` 줄이 있으면 거부한다. 다만 후보 목록의 자리에서 보낼 이름과 같은 고른 줄을 봤으면 위의 줄은 지나간 대화에 남은 명령 줄로 보고 넘긴다(`/compact` 뒤에 `/clear` 를 보내는 경우). 화면을 읽는 동안 터미널 입력 횟수(`ptyInN`)가 바뀌면 그 화면을 버리고 거부한다. 지운 뒤에 거부하면 이유는 `force-cleared` 다. `readForceOk` 는 `readFirstBase` 도 함께 본다. 이미지가 붙은 글도 같은 길로 간다(R39). 화면 상태의 `sf` 가 참이면 입력창 아래에 `read.input.force` 안내를 보인다. `readCanSend*` 세 함수의 본문과 해시 시험은 그대로다. 공통 조건은 `readForceBase` 다: `readFirstBase` 에서 `claudeUp` 만 뺀다. `claudeUp` 은 앱이 claude 를 기다리며 띄운 작업 공간에서만 참이 되고 시작 때 되살린 작업 공간에서는 늘 거짓이기 때문이다. `readCanSendForce` 통과(이 pty 가 뜬 뒤의 Stop 기록과 답변 줄)가 claude 가 떠 있었다는 근거다. 지운 뒤에는 화면이 다시 그려지므로 `settling` 이 풀릴 때까지 기다린다(최대 `READ_FIRST_WAIT_MS`). 실제 세션 확인(2026-12-04, Claude Code 2.1.336): 글이 있는 입력줄의 Ctrl+C 한 번은 글만 지우고 「Press Ctrl-C again to exit」를 잠깐 보인다. 이 안내가 보이는 동안에도 빈 상자 확인은 통과하고 붙여넣기는 정상으로 들어간다. `/model` 선택 창이 떠 있으면 아무것도 쓰지 않고 `force-screen` 으로 거부한다.
- R27. 중단 단추(`#read-stop`): 읽기 입력창에서 보내기 단추 왼쪽에 있다. `readStopBtnShow` 가 참일 때만 보인다(화면이 작업 중, 대화 압축 중 아님, 질문 카드 없음, 세션이 끝나지 않음). 답 대기(권한 질문)에서는 보이지 않는다. 누르면 Esc 와 같은 `readStopNow()` 만 부른다. 새 IPC 는 없다. 판정과 쓰기는 `read:stop` 이 그대로 한다.
- R28. 「터미널에서 답하기」 단추(`#read-wait-term`): 입력창 아래 안내(`#read-input-note`) 옆에 있다. `readWaitBtnShow` 가 참일 때만 보인다(터미널이 답을 기다림, 질문 카드 없음, 세션이 끝나지 않음). 누르면 `termOpenFocus()` 로 터미널을 열고 포커스만 준다. pty 에 쓰지 않는다. 머리줄 「터미널 열기」 단추의 주황 점은 터미널이 접혀 있을 때의 표지로 그대로 둔다. 권한 질문 카드(R35)가 떠 있는 동안에는 이 단추를 보이지 않는다.
- R29. 모델 표시(`#read-model`): 입력창 아래 컨텍스트 표시 왼쪽에 있다. 누를 수 없다. `talk:get` 응답의 `model` 을 `textContent` 로 그린다. main 의 `readModelOf` 는 훅 기록의 `model`, 그다음 훅 기록이 가리키는 대화 기록(transcript)의 마지막 답변 모델 순으로 쓰고 `readModelLabel` 로 짧은 이름을 만든다. 실제 훅 기록(Stop·UserPromptSubmit)에는 `model` 이 없어 둘째 길이 주로 쓰인다(2026-12-04 실제 세션 확인). 프로젝트 설정값은 쓰지 않는다. 둘 다 없으면 이 pty 에서 마지막으로 본 값을 쓴다. 값이 없으면 숨긴다. 모델·모드 바꾸기는 없다. 세션 도중 `/model` 로 바꾼 값은 바꾼 모델의 답변이 대화 기록에 쓰인 뒤에 반영된다(추정, 실제 세션에서 미확인).
- R30. 사용자 말풍선의 붙여넣은 글: 그리는 쪽만 바꾼다(보내는 글 `readPasteSend` 는 그대로다). `readUserParts`(lib)가 가른다. 여는 줄과 닫는 줄이 각각 한 줄을 통째로 차지하고 짝이 맞을 때만 붙여넣은 글로 본다. 표지는 `<PASTEDn>` 과 `<pasted_content id="…">`(id 없는 꼴 포함) 둘이다. 짝이 없거나 속이 비면 글자 그대로 둔다. 글 전체가 `pasted_content` 한 덩이뿐이면(Claude Code 가 붙여넣은 입력 전체를 감싼 꼴) 겉만 한 번 벗기고 그 안에서는 `<PASTEDn>` 만 가른다. 붙여넣은 글은 말풍선 위 카드(`.read-q-paste`, 줄 수와 첫 줄)로 그리고, 누르면 읽기 전용 창(`#dlg-readpaste`)에 전체 글을 `textContent` 로 보인다. 한 글에서 8개까지만 가른다. 접힌 글이 6줄을 넘으면 아래쪽을 흐리게 한다(`.read-q-t.fold.over`).
- R31. 사용자 말풍선의 그림: 글의 `[Image #N]` 마다 말풍선 위에 작은 그림(`.read-q-img`)을 둔다(한 글에 10개까지). 글의 `[Image #N]` 표시는 지우지 않는다. 렌더러는 작업 공간 id, 그림 번호, 말풍선 시각만 보낸다(`read:img`). main 은 훅 기록이 가리키는 대화 기록이 `~/.claude/projects` 아래의 보통 `.jsonl` 파일일 때만 읽는다(링크를 풀어 낸 실제 경로로 판정한다, 512MB 이하). main 은 그림이 든 줄의 자리만 색인하고, 파일이 늘면 늘어난 부분만 읽는다. 큰 그림과 작은 그림의 캐시는 따로 둔다(큰 그림 6개, 작은 그림 60개). 번호는 붙여넣은 글 카드를 뺀 말풍선 글에서만 뽑는다. 화면은 방금(600초 안) 보낸 글의 「그림 없음」을 15초만 기억한다. 사용자 줄의 `imagePasteIds` 에서 번호의 순번을 찾아 같은 순번의 `image` 블록(base64, PNG·JPEG)을 고른다. 같은 번호가 여러 줄에 있으면 말풍선 시각에 가장 가까운 줄을 쓰고, 600초보다 멀면 쓰지 않는다. 풀기 전에 머리의 가로×세로로 거르고(붙여넣기와 같은 상한), 다시 인코딩한 `data:image/png` 글만 돌려준다(작은 그림은 높이 144, 큰 그림은 긴 변 1600). 렌더러는 정규식과 길이 상한을 통과한 값만 `img.src` 에 넣는다. 기록에서 찾지 못한 그림은 그리지 않는다. 누르면 크게 보기 창(`#dlg-readimg`)이 뜬다.
- R32. 끝 따라가기: 작업 공간을 옮겨 읽기 화면에 들어오면 대화의 맨 아래를 보인다. 들어온 뒤 사용자가 위로 올리기 전까지는, 목록 높이가 늦게 바뀌어도(mermaid 프레임, 작은 그림, 접힘, 늦게 온 항목) 맨 아래를 다시 맞춘다(`readTail`, 목록의 ResizeObserver). 사용자가 휠·키보드·스크롤 막대로 위로 올리면 바로 풀고 그 자리를 지킨다. scroll 이벤트마다 `lib.js` 의 `readTailStep` 이 정한다: 맨 아래(남은 거리 1px 이하)면 자리를 새로 기억한다. 기억한 자리보다 1px 넘게 올라갔고 전체 높이가 줄지 않았으면 사용자가 올린 것으로 보고 푼다(보낸 뒤 8초 따라가기도 같이 푼다). 1px 이하로 올라갔으면 기억한 자리를 바꾸지 않고 기다린다. 올라가지 않았는데 맨 아래가 아니면 다시 맞춘다. 입력창이 줄어 보이는 높이가 커진 것은 사용자가 올린 것이 아니다. 풀린 뒤에는 앞의 규칙(맨 아래 80px 안이면 따라간다)만 남는다. mermaid 그림과 작은 그림이 늦게 자리를 차지할 때도 이 80px 규칙으로 따라간다. 작업 공간을 다시 옮기면 다시 켠다.
- R33. 작업 중 표시: 세션이 작업 중이거나 답을 기다리는 동안 대화 끝에 활동 상자(`.read-act`)를 보인다. 마지막 항목이 답변이어도 보인다. 대화 기록에는 답변이 턴이 끝날 때 한 번 적히므로, 이 경우는 답변 뒤에 질문 없이 세션이 다시 일하는 때다(백그라운드 에이전트의 결과가 돌아옴 등). 상자의 기준은 대화의 마지막 항목이다(`lib.js` 의 `actLiveBase`, `actLiveItems`, `actLiveFrom`). 마지막 항목이 질문이면 질문 시각 - 1초보다 뒤의 활동을 쓰고 머리의 지난 시간은 질문부터 센다. 마지막 항목이 답변이면 그 답변 시각보다 뒤의 활동만 쓰고(이미 답한 턴의 활동을 다시 보이지 않는다) 지난 시간은 그 첫 활동부터 센다. 활동이 아직 없으면 시간을 비운다. 답변이 적힌 지 3초(`ACT_LIVE_GRACE_MS`)가 안 됐으면 상자를 보이지 않는다(`actLiveShow`): 턴이 끝난 직후 상태가 잠깐 작업 중으로 남는 동안 빈 상자가 깜박이지 않게 한다. 그동안은 상태 줄의 회색 글이 보인다. 상자가 보이는 동안 상태 줄의 회색 글(`read.busy`)과 턴 요약 줄(`.read-act-sum`)은 내지 않는다(`actSumKind`). 상자가 꺼지면 요약 칸을 다시 만든다. 주황은 「답을 기다림」의 색이라 작업 중 표시에 쓰지 않는다.
- R34. 화면 확인 길: 읽기 화면에서 터미널을 열어야만 풀리던 거부를 터미널 화면 확인으로 대신한다. `readCanSend` 가 `failed`(답변으로 끝나지 않은 턴), `first`(훅 기록 없음, 낡은 기록, 대화 기록 없음), `touched`, `draft` 로 막거나 백그라운드 작업만 남아 `busy` 로 막으면 `readScreenOk` 가 `readCanSendScreen` 으로 다시 판정한다. 통과하면 R26 과 같은 `readSendChecked` 로 보낸다: 빈 입력줄 상자가 보이고 `esc to interrupt` 와 선택 창 흔적이 없을 때만 쓰고, 상자에 글이 남아 있으면 Ctrl+C 한 번으로 지운 뒤 다시 확인한다. `waiting`(권한 확인 대기, `ux` 나 원래 기록)과 진행 중인 턴(`ux` 가 `busy`, 또는 `ux` 가 `none` 이고 원래 기록이 `busy`)은 넘기지 않는다. `ux` 가 `idle` 로 낮춰졌고 원래 기록이 `busy` 인 상태는 끊긴 턴일 수도, 훅이 알리지 않은 확인 창일 수도 있어서 넘기되 화면 확인이 가린다. 상자 안에 커서 표시가 붙은 번호 선택지가 보이면 쓰던 글로 보지 않고 아무것도 쓰지 않는다. 훅 기록이 없는 세션의 첫 메시지는 첫 메시지 길(`readSendFirst`)이 받을 수 있으면 그 길이 먼저다. 이미지를 붙인 글과 슬래시 명령은 이 길로 가지 않는다. 곧 풀릴 수 있는 잠금(`settling`, `notclaude`, 훅이 설치된 세션의 `nosession`, `first`, `first-touched`, `failed`)에서는 Enter 가 글을 맡아 두고(R15 와 같은 구조, 꼬리표 「준비되면 보냄」) 잠금이 풀리면 한 번 보낸다. main 이 `settling` 으로 거부하면(아무것도 쓰지 않았다) 글을 맡은 채로 두고 다섯 번까지 다시 보낸다. 60초 안에 풀리지 않으면 글을 입력창으로 되돌린다. 다른 작업 공간에 가 있는 동안에는 이 시간을 세지 않는다. 이미지, 붙여넣은 글 카드, 슬래시 명령은 맡지 않는다. 빈 화면의 「터미널 열기」 단추와 「터미널에서 보내세요」 류의 안내는 두지 않는다. 머리줄의 「터미널 열기」는 그대로다.
- R35. 권한 질문 카드: 세션이 도구를 쓰기 전에 띄우는 권한 질문 상자를 읽기 화면이 카드로 그린다. `termPerm` 이 터미널 화면 글에서 상자를 읽는다. 상자 모양은 맨 위 `─` 가로줄, 제목 줄, 설명 줄, `╌` 점선, 내용, `╌` 점선, `Do you want …?` 질문 줄, 번호 선택지(커서 표시 `❯` 하나, 번호는 1부터 이어짐, 이어지는 줄은 6칸 들여쓰기), 끝 안내 줄이다. 상자 아래에 다른 글이 있거나 모양이 어긋나면 카드를 그리지 않는다. 가로줄과 점선은 0번 칸에서 시작해 터미널 폭을 채운 줄만 인정한다. 내용이나 머리에 선처럼 보이는 줄이 있거나 맨 위 가로줄 위에 점선이 또 있으면 그리지 않는다(내용 안의 가짜 머리를 읽지 않게). 질문 줄은 한 줄이어야 한다. 질문이나 제목에 `trust`(폴더 신뢰 질문)나 `Remote Control`(원격 동의 질문)이 들면 읽지 않는다. 선택 창 판정(`termMenu`, R19)은 권한 상자를 읽지 않는다. 답의 종류는 선택지 첫 줄로 가른다: 한 줄짜리 `Yes` 는 이번만 허용, `No` 로 시작하면 거절, 그 밖은 모두 「다음부터 묻지 않게 하는 답」이다. 거절 선택지가 없으면 카드를 그리지 않는다. 카드는 뒤의 종류를 다른 선택지와 떼어 아래 묶음에 두고 터미널의 글과 줄바꿈을 그대로 보인다. 카드는 화면에 상자가 보이면 바로 그린다. 선택지는 훅이 답 대기를 알린 뒤에만 누를 수 있다(상자가 뜬 뒤 몇 초 걸린다. 그동안 「답을 넣을 준비를 기다리는 중」을 보인다). 쓰기(`read:perm-pick`): 훅 기록이 `waiting` 인지 보고, 화면을 다시 읽어 비교 값(`termPermSig`: 전체를 읽었는지, 제목, 설명, 내용, 질문, 선택지)이 카드와 같은지 맞춘 뒤, 방향키로 고른 선택지까지 옮기고, 커서 표시가 그 선택지에 있고 출력이 가라앉은 것을 확인한 뒤 Enter 를 쓴다. 숫자 키는 쓰지 않는다. 그 사이 다른 입력이 있었거나 화면이 바뀌면 쓰지 않는다. 내용이 길어 상자의 윗부분이 화면 밖으로 밀리면(`↑ N more lines`) 읽은 만큼만 보이고 거절만 고를 수 있다(`termPermCanPick`). 맨 위 가로줄이 보이는데 `↑ N more lines` 가 있거나, 가로줄이 보이지 않는데 그 표시가 없으면 카드를 그리지 않는다. 전체 화면 모드의 세션은 밀린 줄을 터미널에 남기지 않아 위로 감긴 줄에서 읽을 수 없다(실제 세션에서 확인). 거절을 넣으면 세션은 턴을 끊고 입력을 기다린다. 훅은 이때 기록을 고치지 않아 `waiting` 이 남는다. 앱은 거절을 넣은 시각을 Esc 로 끊은 시각과 같게 적고(`escAt`), 그 뒤로는 남은 `waiting` 기록을 끊긴 턴으로 읽는다(`escInterrupted`). 그래서 다음 글은 화면 확인 길(R34)로 나간다. 터미널에서 Esc 로 답 대기를 끊었을 때도 같다. 거절 뒤에 새 답 대기 기록이 오면 다시 답 대기다. 카드의 답이 들어간 뒤 3초 동안은 남은 답 대기 기록 때문에 「터미널에서 답하세요」와 「터미널에서 답하기」 단추를 보이지 않는다. 카드가 떠 있는 동안 입력창에 글을 쓸 수 있고, 보내기는 답한 뒤에 풀린다. 입력창 안내는 「위 권한 질문에 답하면 보낼 수 있습니다」이고 「터미널에서 답하기」 단추(R28)는 보이지 않는다. 화면에서 권한 상자를 읽지 못한 답 대기에는 R28 이 그대로다. 카드의 설명에는 상자의 `Tip:` 줄과 그 줄이 낱말 단위로 꺾인 다음 줄을 넣지 않는다. 카드가 사라지면 입력창의 안내도 그때 거둔다.
- R36. `/clear` 뒤 이전 대화 다시 열기: 세션 시작 표지(`source: clear`)를 처음 본 때 앱은 그때 아는 옛 세션 id(훅 상태 파일의 값, 없으면 앱이 기억한 값)를 `prevSid` 에 적는다(`clearPrevSid`). 옛 id 가 uuid 가 아니거나, 표지의 새 id 와 같거나, 그 id 의 대화 기록 파일이 없으면(글을 한 번도 보내지 않은 세션) 적지 않는다. 대화가 빈 읽기 화면은 「대화를 비웠습니다.」와 「이전 대화 다시 열기」 단추를 보인다. 단추는 이미 있는 「원래 세션 열기」 경로(`ws:resume-prev`)로 세션을 `--resume` 으로 다시 띄운다. pty 에 글을 쓰지 않는다. 이 탭에서 방금 쓰던 세션이므로 「다른 곳에서 열려 있다면」 확인 창은 띄우지 않는다. 새 대화에 첫 글이나 명령을 보내면 단추가 사라진다: 입력에서 `shouldDropPrev` 가, 주기 동기화에서 `prevSidDrop` 이 포인터를 버린다. `/clear` 직후에는 훅 상태 파일이 아직 옛 세션을 가리키므로 주기 동기화는 훅이 새 세션을 가리킬 때에만 버린다. `/clear` 를 이어서 여러 번 해도 글을 보낸 마지막 대화로 돌아간다. 옛 대화의 기록 파일이 없으면 「이전 대화의 기록을 찾지 못해 다시 열 수 없습니다.」를 보인다. 다시 열기가 받아들여지면 화면은 3초 동안 같은 빈 화면(단추는 꺼짐)을 유지한다. 폴더가 없어 열지 못한 때에도 「기록을 찾지 못했다」는 문구를 보인다.
- R37. 사용자가 쓰지 않은 사용자 기록: 글이 `<task-notification`, `<agent-message`, `<teammate-message` 로 시작하는 사용자 기록은 말풍선으로 그리지 않는다(`talkUserSys`). 그 자리에 앱의 고정 문구 한 줄(`read.note.task`, `read.note.agent`)을 구분 줄 모양으로 그린다. 알림의 글은 그리지 않는다. 항목은 대화 목록에 그대로 남아 턴 판정은 바뀌지 않는다. 「다시 보내기」의 글로는 쓰지 않는다.
- R38. 읽기 화면은 받은 답변을 일부만 그리지 않는다. 「터미널에서 확인하세요」로 넘기지 않는다. 답변 글 해석(`mdParse`)의 한도(입력 512KB, 블록 210000, 표 40열·205000행, 코드 410000줄, 조각 글자 410000)는 기록 훅이 남기는 답변 한 편(200000자)이 닿지 않는 값으로 둔다. 화면 블록은 `surface-block.md` 의 R7 을 따른다. 남은 예외는 넷이다. 200000자를 넘는 답변은 훅이 잘라 적는다(`cut`). 훅 입력이 4MB 를 넘으면 글을 적지 못한다(`lost`). 표에서 머리줄보다 칸이 많은 줄의 넘는 칸은 그리지 않는다(마크다운 표의 규칙). 대화 전체의 블록 수가 3000 을 넘으면 더 오래된 대화는 그리지 않는다(가장 최근 답변은 늘 모두 그린다).
- R39. 이미지를 붙인 글도 글과 같은 원칙을 따른다: 읽기 화면에서 보내면 터미널 입력줄로 들어가 프롬프트로 실행된다. 길은 글과 같은 판정(`readSendRoute`)으로 고른다(`imgSendPlan`). `plain`·`first`·`force`·`screen`·`busy`·`stopped` 길이면 보내고, `deny` 길은 글의 거부 이유를 그대로 돌려준다. `busy` 길은 글의 `readSendBusy` 처럼 대기열에 넣는다(`busySendVerdict`, 화면을 받은 같은 틱에서 Enter, 지금 보내기면 이어서 `nowSendVerdict`). `stopped` 길은 `readSendStopped` 처럼 `esc to interrupt` 가 없는 빈 상자에서만 쓰고, 앱 자신의 붙여넣기마다 멈춤 입력 횟수(`stopInN`)를 옮긴다. 작업 중에도 이미지는 잠그지 않는다(`readBusyBlock` 은 슬래시 명령만 막는다). 길마다 공통 조건이 다르다(`imgModeBase`): `first` 는 `readFirstBase`, `plain`·`force` 는 `readForceBase`(시작 때 되살린 작업 공간은 `claudeUp` 이 늘 거짓이라 보지 않는다), `screen` 은 `readScreenBase`. `force`·`screen` 길은 입력줄에 쓰던 글이 있으면 글과 같이 Ctrl+C 한 번으로 지운 뒤 보낸다(지운 뒤 거부하면 `force-cleared`). 경로 붙여넣기 → `[Image #n]` 표시 확인 → 글 붙여넣기 → Enter 직전 확인(`firstSendVerdict`, 문맥은 `imgModeCtx`) 순서는 그대로다.
- R40. 작업 중 보내기(대기열)와 멈춘 뒤 보내기는 `claudeUp` 을 보지 않는다(`busyUpCtx`·`stopUpCtx`). 시작 때 되살린 작업 공간은 `claudeUp` 이 늘 거짓이어서 글도 이 두 길에서 막혔다. 대신하는 근거: 작업 중 길은 이 pty 가 뜬 뒤의 busy 기록(`recAt >= startAt`), 멈춘 뒤 길은 유효한 멈춤(`stopValid`: 이 pty 에서 화면으로 확인한 Esc). 이름 기억·붙여넣기 모드·waiting 거부는 그대로다.
- R41. Esc 로 끊은 턴은 직전에 보낸 글을 읽기 화면 입력창에 되돌린다(입력창이 비어 있고 첨부가 없을 때만, 터미널에는 쓰지 않는다). 읽기 화면의 멈추기(`read:stop`)는 Claude Code 가 글을 상자에 되돌리지 않은 경우(답이 나온 뒤 멈춤, 상자 `empty`)에도 대화 기록의 마지막 user 글(`talkLastUserTextOf`)을 `restored` 로 돌려준다. 터미널에서 누른 Esc 는 `escInterrupted` 가 참이 된 뒤 Esc 마다 한 번, `ESC_BACK_MS`(60초) 안에서 화면 상태 `eb`(`escBackView`)로 알리고 렌더러가 채운다(`readEscBackTick`). 안내는 `stoprestored`.
- R42. 말풍선 단추 상자(`.read-acts`): 질문과 답변마다 반응·답글·복사 아이콘 단추를 이 순서로 둔다. 상자는 테두리가 있고 질문은 말풍선 위 오른쪽, 답변은 위 왼쪽에 뜬다. 상자는 항목 위 여백(`.read-item` padding-top)과 목록 간격 안에만 앉아 이 항목과 앞 항목의 글을 덮지 않으며, 항목에 마우스를 올리거나 초점이 있을 때만 보인다. 반응 칩은 말풍선 아래 줄(`.read-bar`)에 둔다. 복사는 질문의 글 전체, 답변의 원래 마크다운(`talkParse` 가 주는 `copy`, 20만 자 이하)을 `read:copy` 로 넣는다. 사용자의 반응은 `READ_REACT_PICKS` 의 이모지 하나만 달고, 이 맥의 localStorage(`READ_REACT_KEY`, 500개)에만 둔다. 세션에 보내지 않는다. 마루의 반응은 답변의 첫 줄이나 마지막 줄이 `<!-- maru-react: 이모지 -->` 하나일 때만이다(`readReactOf`). 그 줄은 그리지 않고 바로 앞 질문 아래에 칩으로 보인다. 이모지가 아닌 값은 그대로 글로 둔다. 반응만 있는 답변은 말풍선을 그리지 않는다. 마루가 언제 반응하는지는 `CLAUDE.md` 「읽기 화면의 이모지 반응」이 정한다.
- R43. 답글: 답글 단추를 누르면 그 말풍선의 글(질문은 붙여넣은 글 카드를 뺀 글, 답변은 `copy`)을 입력창 위 인용 줄(`#read-reply`, 꺾인 화살표·한 줄 인용·×)에 둔다. 작업 공간마다 하나이고 렌더러 메모리에만 둔다. 보낼 때 `readReplySend` 가 인용을 `<reply-to>` 와 `</reply-to>` 줄로 감싸 보낼 글(카드까지 합친 글) 맨 앞에 붙인다. 인용은 `READ_REPLY_MAX`(2000자)에서 자르고, 태그 한 줄처럼 보이는 줄은 앞에 공백을 넣어 감싸기와 카드 가르기를 깨지 않는다(`readReplyQuote`). 슬래시 명령은 답글과 함께 보내지 않고(`replycmd`, 경로로 시작하는 글은 보낸다), 합친 길이가 `READ_SEND_MAX` 를 넘으면 보내지 않는다(`replylong`). 보내기에 성공하면 인용 줄을 지우고, 거부되면 그대로 둔다. 지난 사용자 말풍선은 `readUserParts` 가 `<reply-to>` 블록을 `reply` 로 떼고, 말풍선 위에 한 줄(`.read-q-reply`)로 보인다. Esc 로 되돌아온 글에 인용이 있으면 인용 줄로 되돌린다(`readBackText`). 마루가 이 태그를 어떻게 읽는지는 `CLAUDE.md` 「읽기 화면의 답글」이 정한다.

## 흐름
1. 훅(`user`: 질문 제출, `assistant`: 응답 끝)이 `data/state/app/<sid>.talk.jsonl` 에 한 줄을 덧붙인다.
2. 도구 호출 훅(`pre`·`post`)은 `<sid>.act.jsonl` 에 활동 요약을 쓴다. 요약은 도구별로 정한 칸만 쓰고 비밀값처럼 보이는 글은 비운다.
3. main 의 `talk:get` 이 파일을 연다(크기 16MB 이하). `talkParse` 로 해석하고 수정 시각·크기로 캐시한다.
4. 렌더러가 `readRender` 로 답변을 그린다. 마지막 답변의 `maru-surface` 블록은 부품으로 바꾼다.
5. 사용자가 Enter 를 누르면 렌더러가 `read:send` 를 부른다. main 이 글을 정리하고 세션 상태를 보고 세 길 중 하나로 보낸다.
6. 보내기는 터미널에 붙여넣기 모드(`ESC[200~ … ESC[201~`)로 글을 쓰고 Enter 를 넣는다. 확신이 없으면 거부 이유(`busy`, `waiting`, `draft`, `settling`, `first`, `touched`, `failed`, `notclaude`, `nosession`)를 돌려준다. `touched`·`draft` 는 R26 의 길로 넘어가므로 그 길도 막힐 때만 사용자에게 보인다.
7. Esc 는 `read:stop` 으로 간다. 멈춘 뒤의 보내기는 `readCanSendStopped` 와 화면 확인을 거친다.
8. 세션이 끝나면 입력창 대신 "다시 시작" 상자를 보인다. `read:restart` 가 `new` 나 `resume` 으로 pty 를 새로 띄운다.

### 보내기 세 길
| 길 | 조건 | 함수 |
|---|---|---|
| 쉬는 중 | 마지막 기록이 정상 종료(Stop)이고, 사용자가 터미널에 입력하지 않았고, 출력이 가라앉았고, 입력줄이 비어 있다 | `readCanSend` |
| 첫 메시지 | 이 pty 에 훅 기록이 없고, claude 실행 줄 뒤 입력이 없고, 출력이 1초 조용하고, claude 가 뜬 지 2초 지났다 | `readCanSendFirst`, `firstSendVerdict` |
| 작업 중 | 권한 확인 중이 아니고, 열린 도구 호출이 3초보다 오래됐다. 대기열에 넣거나 Ctrl+X Ctrl+S 로 지금 보낸다 | `readCanSendBusy`, `busySendVerdict`, `nowSendVerdict` |

### 부가 기능
| 기능 | 규칙 |
|---|---|
| Esc 멈춤 | Esc 한 번을 쓴다. 입력창이 비고 첨부가 없을 때만 Ctrl+C 를 쓴다(`stopVerdict`, `READ_STOP_ESC`, `READ_STOP_CLEAR`). 질문 카드가 떠 있으면 멈추지 않는다 |
| 세션 다시 시작 | 끝난 세션만(`readEndedOf`). 1초에 한 번. 확인 창을 기다리는 동안 두 번째 요청을 받지 않는다 |
| 슬래시 명령 | 내장은 `clear`, `compact`, `exit` 만(`SLASH_BASE`). 디스크의 스킬·명령은 `SLASH_BLOCK` 에 없을 때만. 읽는 곳은 작업 폴더와 사용자 폴더의 `.claude/skills`·`.claude/commands`, 그리고 플러그인(`~/.claude/skills/synced` 의 plugin 출처 스킬, `~/.claude/plugins/synced`, `installed_plugins.json` 의 설치 폴더)이다. 플러그인의 것은 이름이 `플러그인:이름` 이다(`slashPluginName`). 모두 200개까지. 글 중간의 `/낱말`(`slashTokenAt`)에는 스킬·사용자 명령만 목록으로 띄우고 그 조각만 채운다(`slashTokenFill`). 이 글은 명령이 아니라 보통 글로 보낸다 |
| 이미지 | 클립보드·바이트·끌어다 놓기로 첨부한다. 한 번에 10장까지(`READ_ATT_MAX`). main 이 파일로 쓰고 토큰만 렌더러에 준다. 바이트는 10MB 이하. 보낼 때 `readSendWithImages`. 끌어온 이미지를 main 이 풀지 못하면(webp·gif·avif 등) 렌더러가 PNG 로 바꿔 한 번 더 보낸다(`readDropPng`, 4천만 픽셀·10MB 이하) |
| 채울 글 띠 | 최대 `READ_FILL_MAX`(3)개. "채우기"는 `read:fill-take`, "버리기"는 `read:fill-drop`. 첨부가 있으면 채우지 않는다. 입력창에 글이 있으면 그 뒤에 덧붙인다(`readFillAppend`, 단추 글은 「뒤에 덧붙이기」). 합친 글이 `READ_SEND_MAX` 를 넘으면 붙이지 않는다 |
| 붙여넣기 카드 | 여러 줄이거나 800자 이상이면 접는다. 카드 최대 5개. 보낼 때 카드 글마다 위아래에 `<PASTEDn>` 줄을 넣는다(`readPasteSend`, n 은 붙여넣은 순서). 이름 줄까지 합친 길이가 16000자 이하. 슬래시로 시작하면 카드를 막는다(`readPasteCmdBlock`) |
| 파일 끌어다 놓기 | 경로 1~10개. 경로마다 큰따옴표로 감싼다(`buildDropMessage`). 10초에 20번까지. 이미지는 첨부 길로 간다. 거부 안내는 읽기 입력창 아래에도 4초 보인다(`readDropNote`) |
| 컨텍스트 사용량 | 상태줄 명령(`scripts/usage-status.sh`)이 `<sid>.ctx` 에 `{v,at,pct,size}` 를 쓴다. `ctxView` 가 70% 이상 mid, 90% 이상 high |

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| read-talk-hook | scripts/talk-log.sh | `MAXTEXT, MAXREAD, HIGH, KEEP = ` | 기록 줄 한도(글 200000자, 줄 240, 남길 200줄)를 정한다 |
| read-talk-get | app/main/read-send.js | `ipcMain.handle('talk:get'` | 기록 파일을 읽어 렌더러에 넘긴다 |
| read-clean-send | app/lib/list-send.js | `function readCleanSend(` | 보낼 글을 정리하고 16000자 한도를 본다 |
| read-can-send | app/lib/list-send.js | `function readCanSend(c) {` | 쉬는 중 보내기 판정 |
| read-can-send-first | app/lib/list-send.js | `function readCanSendFirst(c) {` | 첫 메시지 보내기 판정 |
| read-can-send-busy | app/lib/list-send.js | `function readCanSendBusy(c, o) {` | 작업 중 보내기 판정 |
| read-send-ipc | app/main/read-send.js | `ipcMain.handle('read:send'` | 보내기 입구. 슬래시·이미지·세 길을 가른다 |
| read-menu-pick | app/main/ask.js | `ipcMain.handle('read:menu-pick'` | 사용자가 고른 선택지를 터미널의 선택 창에 방향키와 Enter 로 넣는다 |
| read-survey-pick | app/main/ask.js | `ipcMain.handle('read:survey-pick'` | 사용자가 고른 평점 답의 숫자 키 한 글자를 터미널에 넣는다 |
| read-stop-verdict | app/lib/list-send.js | `function stopVerdict(c) {` | Esc 멈춤을 해도 되는지 판정한다 |
| read-restart | app/main/open-past.js | `ipcMain.handle('read:restart'` | 끝난 세션을 새로 또는 이어서 띄운다 |
| read-slash | app/lib/surface-talk.js | `function slashAllowed(name, items) {` | 슬래시 명령 허용 목록 판정 |
| read-image-paste | app/main/read-send.js | `ipcMain.handle('read:paste-image'` | 클립보드 이미지를 파일로 쓰고 토큰을 준다 |
| read-fill-push | app/lib/list-send.js | `function readFillPush(` | 채울 글 대기열에 글을 넣는다 |
| read-paste-fold | app/lib/list-send.js | `function readPasteShouldFold(` | 붙여넣은 글을 카드로 접을지 정한다 |
| read-drop-message | app/lib/todos-input.js | `function buildDropMessage(paths) {` | 끌어온 경로를 입력창 글로 만든다 |
| read-ctx-view | app/lib/surface-talk.js | `function ctxView(` | 컨텍스트 사용량을 화면 값으로 바꾼다 |
| read-git-head | app/lib/list-send.js | `function gitHeadParse(text) {` | HEAD 파일 글을 브랜치·분리된 HEAD 로 해석한다 |
| read-comp-hold | app/lib/list-send.js | `function compHoldVerdict(s) {` | 압축 중 맡아 둔 글을 보낼지 판정한다 |
| read-mermaid | app/lib/read-display.js | `function mermaidDrawVerdict(` | mermaid 블록을 그릴지 정하고(lib), 격리 프레임에 그리게 한다(renderer, frame) |
| read-user-parts | app/lib/list-send.js | `function readUserParts(` | 사용자 글에서 붙여넣은 글을 가른다 |
| read-can-send-screen | app/lib/list-send.js | `function readCanSendScreen(` | 화면을 확인하며 보내는 길의 진입 판정 |
| term-perm | app/lib/surface-talk.js | `function termPerm(` | 터미널 화면에서 권한 질문 상자를 읽는다 |
| read-react | app/lib/surface-talk.js | `function readReactOf(` | 답변의 반응 표지 줄을 떼고 이모지를 꺼낸다(R42). 렌더러의 `readBarEl` 이 복사·반응 줄을 그린다 |
| read-reply-quote | app/lib/list-send.js | `function readReplyQuote(` | 답글 인용을 정리한다(R43). `readReplySend` 가 `<reply-to>` 로 감싸고 `readReplySplit` 이 떼어 낸다. 렌더러의 `renderReadReply` 가 입력창 위 인용 줄을 그린다 |
| read-perm-pick | app/main/ask.js | `ipcMain.handle('read:perm-pick'` | 사용자가 권한 질문 카드에서 고른 답을 터미널의 권한 질문 상자에 넣는다(R35) |

### 조심할 곳 (@MX:WARN)
| 자리 | 파일 | 붙일 자리 | 이유 |
|---|---|---|---|
| readCanSend 본문 | app/lib/list-send.js | `function readCanSend(c) {` | 시험이 본문 해시로 고정한다. 판정이 느슨해지면 셸이나 다른 프로그램에 글이 들어간다 |
| readCanSendForce | app/lib/list-send.js | `function readCanSendForce(c) {` | `touched`·`draft` 밖의 거부를 풀면 훅 기록이 없는 창(선택 창, 원격 동의 질문)에 Enter 가 들어간다. 화면 확인 없이 이 판정만으로 쓰지 않는다 |
| readSendChecked 의 지우기 | app/main/read-send.js | `async function readSendChecked(` | Ctrl+C 는 상자에 글이 있는 화면을 본 같은 틱에서만 쓴다. 빈 상자의 Ctrl+C 는 종료 안내를 띄우고 작업 중의 Ctrl+C 는 턴을 멈춘다 |
| readCanSendBusy 본문 | app/lib/list-send.js | `function readCanSendBusy(c, o) {` | 해시 고정. 권한 확인 창에 글이 들어갈 수 있다 |
| 앱 글을 입력줄에 넣는 입구 | app/main/open-past.js | `function deliverPrompt(w, raw, opts) {` | 읽기 화면이 켜졌는지에 따라 터미널 쓰기와 채울 글 띠 대기열이 갈린다. 잘못 고치면 사용자 몰래 글이 입력줄에 들어간다 |
| 활동 기록 줄이기 | scripts/talk-log.sh | `def shrink():` | 잠금을 잡고 읽어 오래된 줄을 버린다. 잠금 규칙을 어기면 동시에 쓰는 훅끼리 줄이 깨진다 |

## 파일과 데이터
- `data/state/app/<sid>.talk.jsonl`(대화), `.act.jsonl`(활동), `.sess`(세션 시작 표지), `.ctx`(컨텍스트). 모두 훅이나 상태줄 명령이 쓴다.
- 환경 변수: `MARU_APP_SESSION`(앱 세션 표지), `MARU_NO_TALK_LOG=1`(기록 끔), `AGENT_REFLECTING`(회고 중 끔). `CLAUDE_CODE_ENTRYPOINT=sdk-cli` 이면 기록하지 않는다.
- IPC(`app/preload.js`): `talk:get`, `read:send`, `read:menu-pick`, `read:survey-pick`, `read:stop`, `read:restart`, `read:commands`, `read:on`, `read:snap`, `read:mark`, `read:copy`, `read:paste-image`, `read:paste-bytes`, `read:paste-drop`, `read:fill-take`, `read:fill-drop`, `read:drop-paths`.

## 시험
- `app/tests/*.js`: 순수 판정 함수(보내기 세 길, 멈춤, 슬래시, 카드, 채우기, 끌어다 놓기, 컨텍스트)와 세 판정 함수의 본문 해시.
- `scripts/test-talk.sh`: 훅의 기록 형식, 줄이기, 거부 조건.
- 시험이 못 보는 것: 실제 claude 화면과의 맞물림(출력 가라앉음 판정, 붙여넣기 모드). 확인하지 못함.

## 이력
docs/plans/surface-panel.md §1~§24, §28.
