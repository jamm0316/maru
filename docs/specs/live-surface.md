# 살아 있는 읽기 화면 (maru-surf/1)
에이전트가 마루 전용 MCP 도구로 id 붙은 「단계」 부품을 내보내고, 같은 id 로 상태를 고치면 읽기 화면이 그 부품만 바꿔 그린다. Claude Code 기록 형식에 묶이지 않은 마루 자체 규칙이다. 부품은 `steps`·`note` 와, 기존 화면 블록(`surface-block.md`)의 부품 열 가지(`stat`·`kv`·`bar`·`card`·`check`·`warn`·`table`·`chart`·`range`·`strip`)다.

## 약속
- R1. 에이전트의 출력은 op 한 줄 JSON(`v:1`)을 `data/state/app/<MARU_APP_SESSION>.surf.jsonl` 에 덧붙이는 것뿐이다. 앱이 이 파일을 읽어 그린다. 대화 기록(`talk.jsonl`)과 섞지 않는다.
- R2. 서버(`scripts/surface_mcp.py`)는 환경(`MARU_APP_SESSION`)이 없거나 id 형식이 틀리거나 크기·종류가 어긋나면 오류 결과를 돌려주고 아무것도 쓰지 않는다. 성공 결과는 짧은 `ok` 다.
- R3. 파일은 모드 600, `O_NOFOLLOW`, 폴더·파일이 링크이거나 내 소유가 아니면 쓰지 않는다. 서버 프로세스마다 첫 쓰기 때 `{"v":1,"op":"hello","pid":<서버 pid>,"at":<ms>}` 를 한 번 쓴다(다시 띄운 서버가 옛 pid 아래에 이어 쓰지 않게). 쓰고 나서 1MB 를 넘게 되면 쓰기 전에 갈아엎는다: hello + 최근 put·patch 꼬리(512KB 이하, 잘린 첫 줄과 옛 hello 는 뺀다) + 새 줄. 갈아엎은 뒤의 patch 가 앞의 put 을 잃지 않게 하려는 것이다. 서버는 steps 항목 수(40)·label(80자)·state 값도 확인해 틀리면 오류를 돌려준다.
- R4. 앱은 일반 파일, 내 소유, 링크 아님, 1MB 이하일 때만 읽는다. 마지막 hello 의 pid 가 그 작업 공간 pty 의 후손일 때만 믿는다(`askAncestorWalk`, `ask-hook.md` R7 과 같은 확인). 결과는 hello 마다 한 번만 확인해 기억한다.
- R5. 판정은 엔진 무관 순수 함수(`app/lib/surface-proto.js`)에 둔다. id 규칙은 `[a-z0-9][a-z0-9_-]{0,31}`(서피스 s, 부품, 항목 모두), 한 줄 상한 64KB.
- R6. 실패한 op 는 서피스를 바꾸지 않는다(`dropped` 만 센다). 한도: 서피스 8개/턴, 부품 40개/서피스, steps 항목 40개, patch 40개/호출. 넘친 것은 버리고 `dropped` 를 센다. 글자 한도는 UTF-16 단위(label 80, note 120, text 300, title 60).
- R7. 부품 종류는 아래 부품 표의 열두 가지뿐이다(`SURFP_KINDS`). 다른 종류(choice·next·section·text 포함)는 버린다. steps·note 의 patch 는 steps 항목의 `state`·`note`·`label`, steps 부품의 `title`, note 의 `text` 만 바꾸고 그 밖의 필드는 무시한다. 새 부품의 patch 는 R15.
- R8. 턴은 질문 항목 시각 ~ 다음 질문 항목 시각이다. 알림 줄(`sys`)은 경계가 아니고, 앞 턴에 답변 항목이 아직 없으면 그 뒤 질문(작업 중에 끼워 보낸 글)도 경계가 아니다(진행 중인 서피스가 굳지 않게). 그 창의 op 만 적용한다(`surfBuild`). 끝난 턴(답변 항목이 있거나 다음 질문이 있음)은 `surfFreeze` 로 `wait`·`run` 항목을 `unk`(확인 안 됨)로 바꾼다. 신호 없이 `ok` 로 바꾸지 않는다(거짓 체크 금지).
- R9. 읽기 화면은 서피스를 그 턴의 질문 바로 아래, 그 턴의 답 글 위에 그린다(2026-12-16 사용자 결정: 작업 단위 체크리스트가 먼저 보이고 끝나면 그 아래에 답 글. 진행 중인 턴이면 작업 중 표시보다 위). 출처 표지 「에이전트가 만든 화면」과 강조 규칙(`surface-block.md` R4·R12·R13)을 따른다. 상태색은 아이콘·글자에만 쓴다. 서피스가 있는 턴은 작업 중 칸의 조립 골격(`.read-build`, reading-view.md R33)을 숨긴다(진짜 화면이 서피스 자리에서 짜인다). 대신 갱신 중에 처음 놓이는 부품 노드(`p:` 키)에는 짜임 연출을 한 번 준다: 실제 자리에 점선 윤곽(`.read-live-ol`, 1px dashed `--mute`)과 실제 크기 「W × H」를 240ms 먼저 보이고, 내용이 320ms 에 걸쳐 떠오르며(opacity 0→1, translateY(6px)→0) 윤곽이 사라진다. 부품마다 40ms 씩 늦추되 300ms 까지다(`readLiveDraft`). 서피스 틀(`s:`)에는 연출이 없고, 제목·새 항목(steps 항목)은 떠오름만 쓴다. 연출 중인 부품 안의 노드는 부품과 함께 채워진다. 있던 노드의 교체에는 기존 아이콘 페이드(150ms)만 쓴다. `prefers-reduced-motion` 에서는 윤곽과 연출이 없다. 새 턴의 첫 서피스가 화면을 다시 그리는 경로로 처음 나타날 때도 짜임 연출을 붙인다(`readLiveFresh`). 작업 공간을 옮기거나 화면을 처음 그릴 때는 붙이지 않는다.
- R10. 갱신은 부분 교체다. 부품·항목 DOM 에 키를 달고, 항목별 직렬화 값이 바뀐 노드만 바꾼다. 목록 전체를 다시 그리지 않는다(스크롤이 튀지 않는다). 상태 아이콘만 150ms 로 나타나고, `prefers-reduced-motion` 이면 없다.
- R11. 글은 `textContent` 로만 넣고, 색은 `style.css` 의 `:root` 변수만 쓴다. 문구는 `i18n.js` 의 `read.live.*` 한·영.
- R13. 글에 `"hello"` 가 든 put·patch 는 경계가 아니다(op 종류가 hello 인 줄만). 부품이 하나도 들지 않고 title 도 없는 put 은 새 서피스를 만들지 않는다. 같은 id 의 부품 종류가 바뀌면 DOM 을 새로 만든다(키에 종류를 넣는다).
- R14. surf 파일은 상태 파일과 함께 지운다(`removeStateFile`: pty 를 다시 띄울 때·작업 공간을 닫을 때, `cleanOldStateFiles`: 오래된 것). 알려진 한계: 세션 값(`MARU_APP_SESSION`)이 pty 마다 새로 정해지므로 앱이나 pty 를 다시 띄우면 지난 턴의 서피스는 남지 않는다. 다시 띄운 뒤에도 남기려면 Stop 훅이 굳은 스냅숏을 대화 기록에 표지로 적는 일이 필요하다(다음 단계).
- R12. 서버는 화면 블록 지시문을 붙이는 세션(`surf_want=1`)에만 `--mcp-config` 로 붙는다. `MARU_NO_SURFACE_MCP=1` 이면 붙이지 않는다. 서버 설정에는 `"alwaysLoad": true` 를 넣어 도구를 지연 로드(도구 찾기 단계) 없이 늘 올린다(R28). 지시문 `prompts/read-surface.md` 는 건드리지 않는다(5000바이트 한도). 사용법은 도구 설명에 있다.

- R15. 새 부품의 patch 는 허용 필드만 얕게 바꾼다: stat `value`·`note`·`trend`·`label`, kv `value`·`label`, bar `value`·`max`·`label`, card `title`·`desc`·`tag`, warn `text`·`cond`. 목록 부품은 `부품id.항목id` 로 항목 필드를 바꾼다: check `state`·`label`·`why`, range `label`·`low`·`high`·`icon`, strip `head`·`value`·`small`·`icon`. 바꾼 뒤 그 부품(항목)을 put 과 같은 함수로 다시 정리하고, 틀리면 그 patch 항목만 버린다(`dropped`, 부품은 그대로). 허용 필드가 하나도 없거나 빈 값으로 필수 칸을 지우려는 것도 같다. 선택 칸(stat note·trend, card desc·tag, warn cond, check why, strip small·icon, range icon)은 빈 글로 지운다. table·chart 는 patch 하지 못한다(버린다). 같은 id 로 put 해서 통째 바꾼다.
- R16. 글자·개수 한도는 기존 블록의 `SURF_*` 상수를 그대로 쓴다(stat 이름 30·값 20·설명 40, kv 이름 30·값 200, bar 이름 30, card 40·160·24, warn 300·조건 120, check 항목 60·근거 120·40개, range·strip 항목 40개·이름/머리 30, strip 값 60(넘으면 `…`)·작은 글 120, table 8열·100행·칸 200, chart 점 60·이름 30·단위 12·제목 60). 수는 `surfNum` 규칙(맨 십진수, 절댓값 1e12 이하, 수 값도 받는다)이다. bar 는 `max>0` 이고 값은 0~max 로 맞춘다. 서피스당 chart 3개, table 12개(같은 id 교체는 세지 않는다). 부품 안 항목 id 가 겹치거나 틀린 항목은 버리고 `dropped` 를 센다. 항목이 하나도 안 남은 목록 부품, 필수 칸이 빈 부품은 버린다.
- R17. 그래프 값(chart `points[].value`)이 수가 아니거나 점이 2개 미만이면 부품은 글 값 그대로 저장하고, 그릴 때 기존처럼 같은 데이터의 표(이름·값)로 대신 그린다(`surface-block.md` R9). 그래프로 그릴 때의 눈금·이름표는 `surfAxis`·`surfLabelIdx` 이다.
- R18. 새 부품은 `surfLiveView`(`surf-view`)가 `surfaceParse` 가 내는 같은 부품 객체로 바꾸고, 렌더러가 `readSurfPart` 로 그린다(새 디자인 없음). 부품 하나가 묶음 하나다: stat 하나는 `stats` 묶음 하나, 연달은 같은 종류를 합치지 않는다. 대신 서피스 상자는 줄바꿈 가로 배치이고 stat 부품(`t-stat`)만 150~240px 폭으로 나란히 놓이며 다른 부품은 한 줄을 다 쓴다. check 는 기존 블록처럼 모아 끝으로 접지 않고 쓴 자리에 그대로 그린다. 접는 머리줄 「확인」 한 줄은 기존 모양이지만, 진행 상황이 보이게 처음 그릴 때 한 번 펼친다(`readLiveChkSeen`). 사용자가 접으면 그대로 두고, 열림 상태는 서피스·부품 id 로 기억한다. 부품 노드의 키는 `p:<종류>:<id>`, 서명은 정리된 부품의 직렬화다: 바뀐 부품만 `readSurfPart` 로 새로 만들어 바꾼다(항목 단위 교체는 하지 않는다). 상태 아이콘 150ms 나타남은 steps 만.
- R19. `surfFreeze` 는 steps 의 wait·run 만 unk 로 바꾼다. 새 부품은 그대로다(값을 신호 없이 바꾸지 않는다).
- R20. 서버는 새 부품도 앱과 같은 상한으로 형식을 확인해 틀리면 오류를 돌려주고 쓰지 않는다(글 칸이 상한을 넘으면 앱은 자르지만 서버는 거부한다). 원칙: 앱이 조용히 버릴 입력은 서버가 오류로 돌려줘 에이전트가 실패를 알 수 있게 한다. 서버가 확인하는 것: 글 칸은 글만(수를 받는 칸은 앱과 같다: stat·kv·bar·card·warn 의 칸, table 칸, strip value) / 글자 수는 UTF-16 단위, 공백을 줄인 뒤 센다 / 필수 칸은 공백만이면 거부 / chart title 60·unit 12·점 이름 30, table title 60 / 한 호출 안의 chart 3개·table 12개 이하 / table 머리 칸이 모두 비면 거부 / stat trend 는 up·down·flat·warn, range·strip icon 은 앱의 SURF_ICONS 목록 / 목록 부품 안 항목 id 중복 거부 / patch 는 필드 이름별 상한(앱의 그 이름 상한 중 가장 큰 값)을 넘으면 거부하고 알려진 필드가 하나도 없는 set 은 거부(부품 종류는 서버가 모르므로 이름으로 본다). 도구 설명(영어)은 두 개 합쳐 2.6KB 안쪽이다(템플릿 R22 로 2KB 에서 늘림).
- R21. 답변 짜임(reading-view.md R33 의 캔버스와 이어짐): 작업 중 캔버스(R33)를 그 질문의 턴 동안 모아서 1.5초 넘게 실제로 보았으면(시각 창이 아니라 턴으로 묶는다. 마지막으로 본 뒤 30초 안, 틱 사이 틈은 2초까지만 센다, `revealSeenStep`·`revealVerdict`) 그 턴의 답변이 오면 한 번에 놓지 않는다(레퍼런스: A2UI Playground). ① 답변 항목이 캔버스 높이에서 실제 높이까지 천천히 시작해 고르게 아래로 커진다(0.7~1.2초, 높이에 비례). 점 격자 바탕이 함께 깔린다(`.read-reveal-grid`, 내용 뒤). ② 커지는 아래 끝이 블록 머리에 닿을 때 그 블록 자리에 점선 윤곽(`.read-reveal-ol`)이 놓인다. 블록은 답변 본문의 자식이고, 220px 넘는 큰 블록(화면 블록 등)은 한 단계 안의 부품으로 나눈다(30개까지). ③ 다 커지면 위에서부터 블록이 90ms 씩(합계 1.2초까지) 차례로 떠오르며(440ms) 윤곽이 사라지고 격자가 걷힌다. 맨 아래를 보고 있었으면 커지는 끝을 따라 내려가되 답변 머리가 화면 위에 닿으면 멈춘다(긴 답은 처음부터 읽게). 사용자가 그동안 스크롤을 움직이면 따라가지 않는다. 짜이는 동안 같은 답변의 다시 그리기는 그 노드를 두고, 끝나면 건너뛴 갱신을 한 번 그린다(`readRevealing`). 작업 공간을 옮기거나 처음 그릴 때(옮기면 짜이던 것도 멈춘다), 지난 기록, 반응만 단 답변, 캔버스를 본 적이 없는 답변, 움직임을 줄인 설정에서는 짜지 않는다.
- R21b. 캔버스에서 답변으로 넘어가는 격자(캔버스가 보이는 동안 `readRevealSnap` 이 잰 값이 있을 때만. 없으면 R21 의 옛 격자 그대로). `readRender` 가 목록을 고치고 작업 중 상자를 숨기기 전에 캔버스의 화면 위치(top·left·width·height)와 물결 시점(::before·::after 애니메이션 currentTime 을 주기 2800·4100ms 로 나눈 나머지, `revealWavePhase`. 조용함(9초 주기)이거나 못 읽으면 0)을 잰다. 시작 위치: 답변 노드를 캔버스 높이에서 키우고, 답변 노드 위쪽이 캔버스가 있던 화면 위쪽에 놓이게 scrollTop 을 한 번 보정한다(`revealHandoffScroll`). 스크롤 끝에 막혀 남는 차이는 답변 노드에 translateY 로 주고 커지는 시간 G 동안 0 으로 보낸다. 캔버스와 가로 위치·폭이 1px 넘게 다르면 격자의 left·width 를 캔버스 값에서 시작해 G 동안 답변 값으로 맞춘다(`revealGridBox`). 규격: 캔버스와 같다(점 8px 간격 .9px `--line2`, 바탕 `--box`, 모서리 8px). 물결 두 겹은 캔버스와 같은 CSS 규칙을 쓰고(`.read-build::before` 와 `.read-reveal-grid.hand::before` 가 한 규칙), 잰 시점을 음수 animation-delay 로 줘서 이어받는다. 윤곽 조각(`.read-reveal-ol.dots`)은 안쪽에 같은 점 바탕을 깐다. G 에 바깥 격자는 흐려지고(`.out`, opacity .3, 300ms) 물결이 멈춘다(`animation-play-state:paused`). 이 순간 꽉 찬 네모가 블록 자리 모양으로 바뀐다. 블록이 다 채워지기 460ms 전에 격자는 걷힌다(`.gone`). 위치 보정은 사용자 스크롤이 아니므로 따라가기를 풀지 않는다. `prefers-reduced-motion` 에서는 짜지 않는다(R21). 따라가기: 넘김일 때는 커지는 끝이 화면 아래에 닿을 때만 내려가고 답변 머리가 화면 위에 닿으면 멈춘다(맞춘 자리를 첫 프레임에 되돌리지 않는다). 노드를 기다렸다 다시 찾는 답변은 잰 값을 쓰지 않는다(캔버스가 이미 숨어 자리·물결 시점이 낡았다).
- R21a. 답변 노드가 판정한 렌더에 없으면(반응만 먼저 온 답변 등) 4초까지 다음 렌더에서 다시 찾는다. 짤지의 판정(start·skip 까닭·cut 까닭·error)은 `data/logs/reveal.log` 에 한 줄씩 남긴다(`read:diag`, 정해진 낱말·숫자만, 1분 30줄, 50KB 넘으면 .1, 시험·가짜 모드는 쓰지 않음).
- R22. 템플릿(서버가 펼친다): `surface_put` 은 `parts` 대신(또는 함께) `template`·`data` 를 받는다. 서버가 템플릿을 표준 부품으로 펼쳐 보통 put op 로 쓴다. 파일과 앱에는 펼친 부품만 남고 템플릿 이름은 남지 않는다(앱은 바뀌지 않는다, 새 부품의 짜임 연출 R9 가 그대로 걸린다). 레퍼런스: A2UI Playground 의 「미리 만든 화면 고르기 + 데이터 채우기」(Express 를 서버가 JSON 으로 컴파일하는 자리와 같다). Express 같은 DSL 은 들이지 않는다. 템플릿은 셋이다(줄 배열 칸 순서 고정, 모자란 뒤 칸은 선택 칸이 빈 것):
  - `progress` `{steps:[[label,state?,note?]], bar?:[label,value,max], note?, warn?}` → steps 부품 `steps`(항목 id `s1`,`s2`…, state 없으면 wait), bar `bar`, note `note`, warn `warn`.
  - `compare` `{head:[글], rows:[[글]], pick?:[title,desc?,tag?], warn?}` → table `table`, card `pick`, warn `warn`.
  - `status` `{stats:[[label,value,note?,trend?]], bars?:[[label,value,max]], checks?:[[label,state,why?]], warn?}` → stat `st1`…, bar `b1`…, check `check`(항목 id `c1`…), warn `warn`.
  템플릿은 한 호출에 하나다. `parts` 와 섞으면 템플릿 부품을 먼저 두고 parts 를 뒤에 붙인다. 펼친 부품의 id 가 parts 의 id 와 겹치거나 합계가 40 을 넘으면 오류다. 펼친 결과는 R20 의 검사를 그대로 받는다. 모르는 템플릿·필수 칸 없음·줄 배열이 아님·칸이 넘침은 오류다. 같은 서피스에 같은 템플릿을 다시 넣으면 같은 id 로 바뀐다(put 의 upsert). 이번에 빠진 선택 부품(예: 지난번의 warn)은 남는다. 일정(schedule)·날씨 같은 템플릿, id 접두어, 사용자 정의 템플릿은 넣지 않는다(쓰임이 쌓이면 다시 본다).
- R23. 줄 배열 항목: 일반 `parts` 의 목록 부품 항목은 객체 대신 줄 배열도 받는다. 서버가 객체로 바꿔 쓴다. 칸 순서: steps `[id,label,state?,note?]`, check `[id,state,label,why?]`, range `[id,label,low,high,icon?]`, strip `[id,head,value,small?,icon?]`. 칸 수가 넘치면 오류다. 앱은 객체만 받는다(파일에는 객체만 쓰인다).
- R24. 바로 그리기: main 은 작업 공간의 surf 파일을 `fs.watch` 로 지켜본다. 바뀌면(80ms 묶음) 렌더러에 `surf:changed` 를 보내고, 렌더러는 그 작업 공간이 활성이고 읽기 화면이 켜져 있으면 1초 poll 을 기다리지 않고 `readTick` 을 한 번 부른다(받는 중이면 끝난 뒤 한 번). 감시는 작업 공간이 닫히거나 세션이 바뀌면 푼다. 감시를 못 걸면(폴더 없음 등) 그 세션 동안 다시 걸지 않고 1초 poll 만 쓴다. 감시는 받기를 앞당길 뿐이고 파일 확인(R4)은 그대로다.
- R25. 백그라운드 작업 항목: steps 항목은 `task`(작업 id, `[A-Za-z0-9_-]{1,80}`)를 가질 수 있다(put 에서는 형식이 맞을 때만, patch 의 `set.task` 는 빈 글이면 뗀다). 작업 id 가 달린 항목이 있는 서피스(백그라운드 서피스)는 ① 턴 창 뒤에 온 같은 s 의 patch 도 받는다(`surfLate`, 같은 s 의 put 이 뒤에 오면 거기서 멈춘다) ② 그 질문 시각 뒤에 대화에 온 Claude Code 끝남 알림(`<task-notification>` 의 task-id·status, `talkTaskStates`. 옛 실행이 남긴 같은 id 로 거짓 체크하지 않게 앞의 알림은 보지 않는다)으로 그 id 의 wait·run 항목이 completed 면 ok, failed·killed·stopped 면 fail 이 된다(`surfSettle`, 모델이 patch 하지 않아도 체크된다. 이미 ok·fail·skip 이면 그대로) ③ 턴이 끝났을 때 작업 id 가 달린 wait·run 은 굳히지 않는다(6시간 안, `surfFreeze(snap, surfTaskKeep(ctx))`). 예외는 `ws-` 로 시작하는 task 뿐이고 하위 세션 상태로 가린다: `ws-<작업 공간 id 16자 hex>` 는 이 작업 공간의 열린 하위 세션이면 살리고, 시작 멈춤(child R34)이면 fail(note 「첫 지시 안 들어감」)로 바꾸고, 없거나 완료한 세션이면 굳힌다. `ws-<짧은 이름>` 같은 지어낸 id 도 굳힌다(2026-12-17: 아무 일도 없는데 6시간 「진행 중」으로 보임). 질문 시각에서 6시간(`SURFP_BG_TTL_MS`)이 지나면 다른 항목처럼 unk 로 굳힌다(main 의 캐시 키에 10분 단위 시각이 들어 대화가 멈춰도 걸린다). 작업 id 가 없는 항목은 R8 그대로다. 알림이 없는 일(하위 세션)은 `maru ws list` 로 얻은 id 로 `ws-<id>` 를 달고(첫 지시가 들어간 것을 확인하기 전에는 wait) 보고가 오면 스스로 patch 한다.
- R26. 백그라운드로 돌리고 대화 이어 가기: 서버는 initialize 응답의 `instructions`(`INSTRUCTIONS`)로 모든 앱 세션(서버가 붙는 세션, R12)에 규칙을 준다. 아는 것이나 한두 번의 빠른 읽기로 답할 수 있는 것만 바로 답하고, 그보다 많은 일(여러 파일 찾기·읽기, 명령 실행, 웹 찾기, 빌드·시험·설치)은 백그라운드(서브에이전트 `run_in_background`, 셸 `run_in_background`, 총괄은 하위 세션)로 돌리고(2026-12-15 사용자 결정: 조사도 모두 백그라운드로, 토큰이 더 들어도 대화를 늘 열어 둔다), 한 문장으로 턴을 끝낸다. 진행은 도구 호출이 아니라 작업 단위 체크리스트로 보인다(2026-12-16 사용자 지적: 도구 호출 목록은 사용자에게 쓸모없다): 두 단계 이상인 일은 첫 도구를 쓰기 전에 계획한 단위를 모두 steps 항목으로 새 서피스 id 에 그린다. 항목 이름은 사용자 말로 그 단위가 이루는 일(예: 스크립트 만들기, A 실행(149개), 결과 보고)이고, 도구·명령·파일 경로를 이름으로 쓰거나 도구 호출마다 항목을 더하지 않는다. 시작한 단위는 run, 나머지는 wait, 끝나면 ok·fail 로 patch 한다. 백그라운드로 돌린 단위에는 task(도구 결과의 작업 id)를 단다. sleep·poll 로 기다리지 않는다. 끝남 알림이 오면 그 결과로 사용자의 질문에 답한다. 지시문 `prompts/read-surface.md`(R12)는 건드리지 않는다. 레퍼런스: Claude 프로젝트 스레드의 진행 목록(돌다가 끝나면 체크, 그 사이 대화가 이어짐).
- R27. 앱이 그리는 백그라운드 목록(모델이 서피스를 그리지 않아도): 훅(`talk-log.sh`)은 `tool_input.run_in_background` 가 true 인 Bash·Agent·Task(서브에이전트 안 호출 제외)의 pre·post 줄에 `"bg":true` 를, Bash post 에는 tool_response 의 백그라운드 작업 id 를 `"bt"` 로 덧붙이고, 새 질문에 활동 기록을 비울 때 6시간 안의 bg 줄(pre·post 짝)을 남긴다. main 은 턴마다 그 턴 창에서 시작한 bg 호출로 서피스 `app-bg`(`surfAppBg`, `app:true`, 제목 「백그라운드 작업」 `read.live.bg`)를 만든다. 줄마다 끝남 알림(`talkTaskNotes`)과 id(에이전트 `sa`·셸 `bt`)로 짝짓고, id 가 없는 줄만 설명(`sum` 이 알림의 명령·이름과 같음)으로 짝짓는다. 시작 1초 전 이후의 알림만 보고, 알림 하나는 턴을 넘어서도 한 줄에만 쓴다. completed 는 ok, 그 밖의 끝남은 fail, 짝이 없으면 run(시작에서 6시간이 지나면 unk). 서피스 파일이 없어도 그린다. 그 턴에 모델이 작업 id 목록(R25)을 그렸으면 앱 목록은 붙이지 않는다(겹치지 않게). 앱 목록은 굳히지 않는다(R8 대신 알림으로만 상태를 정한다). 캐시 key 에 활동 기록의 mtime·크기가 든다.
- R28. 계획이 오게 하는 두 장치(2026-12-16 사용자 지적: 도구를 여러 번 쓰는 턴에 계획 없이 물결만 남음). (1) `maru-claude.sh` 가 만드는 서버 설정에 `"alwaysLoad": true` 를 넣는다. 도구가 지연 로드되면 모델이 도구 찾기를 거치지 않고는 `surface_put` 을 못 부른다. 도구가 둘이라 비용이 작다. (2) 재촉: PostToolUse 훅(`talk-log.sh post`)이 이번 턴(마지막 user 줄 `at` 이후)의 2번째 실제 도구 호출에서, 이번 턴 서피스 기록(`<세션>.surf.jsonl` 의 put·patch, `at` 가 user `at` 1초 전 이후)이 없으면 표준출력에 `{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"…"}}` 한 줄을 낸다(영어, 계획 단위를 사용자 말로 steps 에 그리라는 문구). 턴마다 한 번만 낸다(`<세션>.nudge` 표지에 그 턴의 user `at` 를 적는다). 세지 않는 호출: `mcp__maru__surface_*`, ToolSearch, TodoWrite·Task*, AskUserQuestion, 서브에이전트 안(`agent_id`). `MARU_SURFACE` 가 없거나 `MARU_NO_SURFACE_MCP=1` 이면 내지 않는다. 실패하면 아무것도 내지 않고 0 으로 끝난다. 시험: `test-talk.sh`, `test-surface-mcp.sh`. 재촉은 maru-claude.sh 가 서버를 실제로 붙였을 때 넘기는 `MARU_SURFACE_MCP=1` 이 있을 때만 낸다. 지시문(R26)에는 「뒤에서 도는 일이 없으면 『정리하는 중』처럼 말하고 턴을 끝내지 않는다, 조용하다는 알림은 일찍 멈출 까닭이 아니다」를 둔다(2026-12-17 맥 기록: 백그라운드 일 없이 「목록으로 정리하는 중이에요」를 쓰고 턴이 끝남).
- R29. 점 없는 patch id(사용자 보고 2026-12-17: 총괄이 `find` 로 보낸 patch 가 조용히 버려져 끝난 항목이 「확인 안 됨」으로 굳었다): 앱(`surfpPatch`)은 id 가 부품 id 가 아니고 steps·목록 부품 중 그 id 의 항목이 정확히 하나면 `부품id.항목id` 로 본다. 둘 이상이거나 없으면 지금처럼 버린다. MCP 서버(`scripts/surface_mcp.py`)는 같은 프로세스가 받은 put 의 모양으로 patch id 를 맞춰, 항목 id 만 쓴 것은 고쳐 쓰고, 맞는 것이 없으면 그대로 보내며 결과 글에 경고(`ok, but no match …`)를 단다. 거부하지 않는다: 서버의 모양은 프로세스가 다시 뜨거나 앞 턴의 put 이 남아 앱의 턴별 서피스와 다를 수 있다. 서버가 항목을 세는 종류는 앱과 같다(steps·check·range·strip).
- R30. 계획 먼저(사용자 지적 2026-12-17: 체크리스트가 도구 활동과 조립 골격 뒤에야 떠서 두 단계로 보인다. R28 재촉은 2번째 도구 뒤에 와서 늦다): PreToolUse 훅(`talk-log.sh pre`)은 이번 턴(마지막 user 줄 `at` 이후)의 첫 실제 도구 호출에서 이번 턴 서피스 기록이 없으면 그 호출을 한 번 막는다. 표준출력에 `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"…"}}` 한 줄을 낸다(영어: surface_put 으로 계획을 그린 뒤 같은 호출을 다시 한다. 한 번에 끝나는 조회도 항목 하나로 그린다. 빠져나갈 길을 두지 않는다: 2026-12-17 압축 뒤 턴에서 모델이 「한 번에 끝나는 조회면 다시 불러라」 길로 계획 없이 도구 4번을 돌렸다). 서피스가 생길 때까지 막되, 턴마다 2번까지만 막는다(`<세션>.gate` 표지에 「그 턴의 user `at` 막은 수」. 서피스 서버가 고장 나도 턴이 멈추지 않게). 기록의 마지막 user·assistant 줄이 user 가 아니면(앞 턴의 답이 이미 적힌 뒤의 끝남 알림처럼 사용자 말이 없는 턴) 막지 않는다. 막은 호출은 활동 기록에 남기지 않는다. 세는 도구와 대상 세션은 R28 과 같다(서피스·ToolSearch·TodoWrite·AskUserQuestion·Task* 와 하위 에이전트 안 호출은 빼고, 서피스 서버가 붙은 세션만). 대가: 도구를 쓰는 턴마다 모델 왕복이 한 번 늘 수 있다. R28 재촉은 계획 없이 다시 부른 경우를 위해 남긴다. 서피스 기록은 앱 세션 id(`MARU_APP_SESSION`) 이름의 파일에서 찾는다. 이어 연 세션은 Claude 세션 id 와 달라, 그 이름으로 찾으면 계획을 그려도 턴마다 두 번 막혔다(2026-12-22). R28·R38 도 같다.
- R31. 한 턴에 계획 체크리스트 하나(사용자 보고 2026-12-21 두 번: 같은 체크리스트가 두 번씩 나옴. ① 모델이 같은 계획을 작업 id 를 붙이려 다른 id 로 다시 put, ② 1.10.0 에서 계획을 고쳐 쓰거나 작업 중에 끼워 넣은 요청 때문에 항목 이름이 바뀐 계획을 새 id 로 put). (1) 서버 지시문: 한 요청에 서피스 하나, 계획이 바뀌거나 작업 중 요청이 더해지면 같은 id 로 steps 를 통째로 다시 put, 작업 id 는 그 항목에 patch(set.task). (2) 앱(`surfDedupe(snap, ops)`, `surfOut` 이 턴 스냅숏을 만든 직후): steps 부품만 가진 모델 서피스(`app-bg` 제외)가 한 턴에 둘 이상이면 마지막으로 put 된 것만 남긴다. 단 앞 서피스에 task 가 달린 wait·run 항목이 있으면 그 서피스는 남긴다(백그라운드 진행을 잃지 않게). steps 밖의 부품이 있는 서피스는 건드리지 않는다.

- R32. 입력 부품(2단계, 2026-12-21 사용자 「계속해서 진행해」로 시안 권장안대로): 도구 `surface_ask{s?,title?,parts,wait?}` 는 사용자에게 묻고 답을 기다린다. 부품은 `select{id,label,options[2~6],rec?}`(하나 고르기, rec 는 「추천」 표시만이고 골라 두지 않는다)와 `field{id,label,hint?,max?(1~300, 기본 200),opt?}`(한 줄 칸) 두 가지, 1~4개. 모델이 쓴 `choice`·`next` 단추는 지금처럼 입력창을 채우기만 하고(`surface-block.md` R5) 바로 보내는 길은 이 카드뿐이다. 레퍼런스: MCP elicitation(form 모드: accept·decline·cancel, 보내기 전 검토, 비밀값 금지).
- R33. 서버와 앱은 요청을 같은 규칙으로 본다(`check_ask`·`saskParseRequest`): id 규칙 R5, 라벨 80·선택지 40·힌트 80·제목 60(UTF-16), 선택지 중복·rec 가 선택지 밖·줄바꿈 등 제어 문자·방향 전환 문자는 거부, wait 30~540초.
- R34. 카드를 낼 수 있는지: 앱은 질문 카드와 같은 조건(`askWantOn`: 읽기 화면 켜짐·창 보임·잠기지 않음·pty 있음)일 때만 `<세션>.saskon` 을 두고 10초마다 갱신한다. 서버는 saskon 이 30초 안에 갱신돼 있지 않거나 공개 모듈러스가 없으면 바로 오류(「답 글로 물어라」)를 돌려준다. 열린 요청이 있으면 거부한다. 앱은 요청의 pid 가 그 작업 공간 pty 의 후손일 때만(`askVerifyOf`) 카드를 그린다. 카드는 읽기 화면 질문 카드 자리 바로 위(`#read-sask`)에 주황 점·고리로 그리고, 남은 시간을 보이며, 다른 작업 공간에서 기다리면 목록에 확인 필요로 보인다. 상태 줄은 「답을 기다리는 중」.
- R35. 답: 사용자가 「보내기」 또는 「건너뛰기」를 누를 때만 main 이 값을 검증(`saskBuildAnswer`: 고르기는 선택지 중 하나, 칸은 앞뒤 공백을 떼고 필수·한도)하고 질문 카드의 RSA 키로 서명해(`maru-sask-v1`, id, action, 부품 순서대로 `<부품 id hex>:<값 hex>`) `<세션>.sask.ans.json` 을 임시 파일 + rename(모드 600)으로 쓴다. 3초보다 적게 남았거나 요청 파일이 바뀌었으면 쓰지 않는다. 서버는 서명(`sask_sig_ok`, 통째 비교)과 값이 맞을 때만 받고, 틀린 답 파일은 지우고 계속 기다린다. 공개 모듈러스는 질문 훅이 켜진 실행에서만 서버 env(`MARU_ASK_PUB`)로 넘긴다.
- R36. 결과: 도구 결과는 JSON `{action:"answer",values}` · `{action:"skip"}` · `{action:"timeout"}`(뒤 둘은 「지금 다시 묻지 말라」 안내). 서버는 끝날 때(신호로 끝나도) 자기가 만든 요청·답 파일만 지운다. 앱은 pty 를 다시 띄우거나 작업 공간을 닫을 때 요청·답·saskon 을 지운다(`askCleanFiles`).
- R37. 기록: 서버는 결과를 서피스 `s`(기본 `main`)에 표 부품 `ask-<id 앞 8자>` 로 put 한다(「보낸 답」 또는 「건너뜀」·「답 없이 넘어감」, 질문·답 두 열, 비운 칸은 「(비움)」). 끝난 턴에도 서피스와 함께 남는다. 문구 언어는 `data/profile.json` 의 lang.
- R38. 체크리스트 끝맺음(사용자 지적 2026-12-21: 총괄 세션의 체크리스트가 「확인 안 됨」으로 끝남. 총괄이 계획 먼저(R30) 때문에 항목 하나를 그리고 `maru tell` 로 넘긴 뒤 patch 없이 답만 쓰고 턴을 끝냈다). (1) 서버 지시문(R26): 마지막 답 전에 wait·run 항목을 ok·fail·skip 으로 patch 한다. 하위 세션에 넘기는 항목은 `maru open`·`maru tell` 이 성공하면 ok 다. task 로 추적하는 항목은 열어 둔다. (2) Stop 훅(`talk-log.sh assistant`): 서피스 서버가 붙은 세션(R28 과 같은 조건)에서 이번 턴(마지막 user 줄 `at` 1초 전 이후)의 put·patch 로 steps 항목을 다시 지어, 화면에 남을 서피스(R31 로 버려지는 앞 계획 제외)에 task 없는 wait·run 항목이 있으면 `{"decision":"block","reason":"Maru checklist check…"}` 한 줄을 낸다(영어: 열린 항목의 `s 부품.항목 "이름"` 8개까지, surface_patch 로 ok·fail·skip, 백그라운드면 task, 답은 이미 보이니 patch 뒤 글 없이 끝내라). 턴마다 한 번만(`<세션>.stopchk` 에 그 턴의 user `at`), `stop_hook_active` 인 Stop·서브에이전트·답이 이미 적힌 턴(사용자 말 없는 알림 턴)은 막지 않는다. 막아도 답 글은 그대로 기록한다(사용자는 바로 본다). 다시 불린 Stop 의 120자 이하 맺음말은 기록하지 않는다(답이 두 개로 보이지 않게). 앱의 `surfFreeze`(R8·R19)는 그대로다: 신호 없이 ok 로 바꾸지 않고, 그래도 남은 항목은 「확인 안 됨」으로 굳는다. 대가: 열린 항목이 남은 턴마다 모델 왕복이 한 번 는다.

## 흐름
1. `maru-claude.sh` 가 서버 "maru" 를 `--mcp-config` 로 붙이고 도구 둘을 `permissions.allow` 에 넣는다.
2. 에이전트가 3단계 이상의 일을 시작할 때 `surface_put` 으로 steps 를 내고, 단계 시작·끝마다 `surface_patch`(묶어서)로 고친다. 마지막 답변 전에 남은 단계를 ok/fail/skip 으로 정리한다.
3. 서버가 op 한 줄을 surf 파일에 덧붙인다.
4. 렌더러가 1초마다 `talk:get` 을 부르면 main(`readSurfOf`)이 파일을 읽는다(mtime·크기·대화 꼬리로 캐시). 대화가 그대로여도 `surf` 를 실어 보낸다.
5. main 은 턴마다 `surfBuild` → 끝난 턴은 `surfFreeze` 로 `surf:[{at,snap}]` 를 만든다.
6. 렌더러(`readLiveSet`)가 턴 목록이 같으면 상자 안만 맞추고(`readLiveFill`), 달라지면 `readRender` 로 자리를 다시 정한다.

## op 문법
| op | 필드 | 뜻 |
|---|---|---|
| hello | `pid`, `at` | 파일 첫 줄(서버 pid). 마지막 hello 이후만 쓴다 |
| put | `s`, `at`, `title?`, `parts` | 서피스를 만들거나 부품을 id 기준 upsert(새 id 는 끝에) |
| patch | `s`, `at`, `patches:[{id,set}]` | `id` 는 `부품id` 또는 `부품id.항목id`. `set` 은 R7 의 필드만 |

| 부품 | 모양 |
|---|---|
| steps | `{id,t:"steps",title?,items:[{id,label,state,note?}]}`, state: wait·run·ok·fail·skip(화면에서는 굳은 항목에 unk 가 더해진다) |
| note | `{id,t:"note",text}` |
| stat | `{id,t:"stat",label,value,note?,trend?}` trend: up·down·flat·warn |
| kv | `{id,t:"kv",label,value}` |
| bar | `{id,t:"bar",label,value,max}` 화면 글은 `값/max` |
| card | `{id,t:"card",title,desc?,tag?}` 태그가 상태 낱말이면 상태 아이콘(`surfTagKind`) |
| check | `{id,t:"check",items:[{id,state,label,why?}]}` state: ok·no·skip |
| warn | `{id,t:"warn",text,cond?}` |
| table | `{id,t:"table",title?,head:[글],rows:[[글]],align?:[left\|right\|center\|null]}` 머리 칸 수에 맞춘다. patch 안 됨 |
| chart | `{id,t:"chart",kind:"line"\|"bars",title?,unit?,points:[{label,value}]}` patch 안 됨 |
| range | `{id,t:"range",items:[{id,label,low,high,icon?}]}` low>high 면 맞바꾼다 |
| strip | `{id,t:"strip",items:[{id,head,value,small?,icon?}]}` 아이콘은 `SURF_ICONS` 의 20개만 |

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| surf-mcp-append | scripts/surface_mcp.py | `def append_op(op):` | op 한 줄을 안전하게 덧붙인다 |
| surf-mcp-wire | scripts/maru-claude.sh | `mpy=$(find_py)` | 서버와 도구 허용을 붙인다 |
| surfp-parse | app/lib/surface-proto.js | `function surfOpParse(line) {` | 한 줄을 검증된 op 로 |
| surfp-apply | app/lib/surface-proto.js | `function surfApply(store, op) {` | put·patch 적용, 실패 op 는 무변경 |
| surfp-build | app/lib/surface-proto.js | `function surfBuild(src, sinceMs, untilMs) {` | 시각 창의 스냅숏 |
| surfp-freeze | app/lib/surface-proto.js | `function surfFreeze(snap) {` | 끝난 턴을 unk 로 굳힌다 |
| surfp-view | app/lib/surface-proto.js | `function surfLiveView(p) {` | 새 부품을 기존 화면 블록의 부품 객체로 바꾼다(어댑터) |
| surf-mcp-template | scripts/surface_mcp.py | `def expand_template(tpl, data):` | R22 템플릿을 표준 부품으로 펼친다 |
| surf-mcp-rows | scripts/surface_mcp.py | `def rows_to_items(p):` | R23 줄 배열 항목을 객체로 바꾼다 |
| live-surf-watch | app/main/read-send.js | `function surfWatchEnsure(w, dir) {` | R24 폴더 감시, 80ms 묶음으로 surf:changed |
| surfp-dedupe | app/lib/surface-proto.js | `function surfDedupe(snap, ops) {` | R31 한 턴에 계획 체크리스트 하나 |
| surfp-late | app/lib/surface-proto.js | `function surfLate(snap, src, untilMs) {` | R25 턴 뒤의 patch 를 백그라운드 서피스에 |
| surfp-settle | app/lib/surface-proto.js | `function surfSettle(snap, tasks) {` | R25 끝남 알림으로 작업 항목 ok·fail |
| surfp-task-keep | app/lib/surface-proto.js | `function surfTaskKeep(ctx) {` | R25 턴이 끝났을 때 task 항목을 살릴지(실제 작업·열린 하위 세션) |
| surfp-app-bg | app/lib/surface-proto.js | `function surfAppBg(acts, notes, sinceMs, untilMs, now) {` | R27 활동 기록으로 앱이 만드는 백그라운드 목록 |
| surf-mcp-bg | scripts/surface_mcp.py | `INSTRUCTIONS = (` | R26 백그라운드 규칙(서버 지시문) |
| surf-stop-check | scripts/talk-log.sh | `def open_items():` | R38 끝난 턴에 열린 체크리스트 항목이 남으면 한 번 막는다 |
| surf-mcp-ask | scripts/surface_mcp.py | `def call_ask(a):` | R32~R37 질문 카드를 내고 서명한 답을 기다린다 |
| sask-saskon | app/main/ask.js | `function saskonKeep(w, nowMs) {` | R34 saskon 유지 |
| sask-read-req | app/main/ask.js | `function saskReadReq(w, nowSec) {` | R34 요청 파일 검증 |
| sask-write-ans | app/main/ask.js | `function saskWriteAns(w, text) {` | R35 답 파일 쓰기 |
| sask-poll | app/main/ask.js | `function saskPollWs(w, nowMs) {` | R34 작업 공간마다 요청 읽기·조상 확인 |
| sask-answer-ipc | app/main/open-past.js | `ipcMain.handle('read:sask-answer'` | R35 답을 검증·서명해 쓴다 |
| sask-card | app/renderer/renderer-core.js | `function readSaskBuild(a) {` | R34 카드를 짓는다 |
| live-surf-changed | app/renderer/renderer-read.js | `function readSurfChanged(id) {` | R24 알림을 받으면 readTick |
| live-surf-main | app/main/read-send.js | `async function readSurfOf(w, items) {` | 파일 읽기·pid 조상 확인·턴별 스냅숏 |
| live-surf-fill | app/renderer/renderer-read.js | `function readLiveFill(root, snap, fade) {` | 키별 부분 교체로 그린다 |

### 조심할 곳 (@MX:WARN)
| 자리 | 파일 | 붙일 자리 | 이유 |
|---|---|---|---|
| surf 파일 쓰기 | scripts/surface_mcp.py | `def append_op(op):` | 링크·남의 소유 파일에 쓰면 화면이 위장된다 |
| pid 확인 | app/main/read-send.js | `async function readSurfOf(w, items) {` | 확인 없이 믿으면 다른 프로세스의 파일이 에이전트 화면으로 보인다 |
| 서명 비교 | scripts/surface_mcp.py | `def sask_sig_ok(n, sig, msg):` | 느슨해지면 같은 계정의 다른 프로세스가 사용자 대신 답을 쓸 수 있다 |
| 답 보내기 | app/main/open-past.js | `ipcMain.handle('read:sask-answer'` | 앱이 답을 스스로 만들거나 모델 글에서 답을 만드는 길이 들어가면 R35 가 깨진다 |

## 파일과 데이터
- 파일: `data/state/app/<MARU_APP_SESSION>.surf.jsonl`. 환경 변수 `MARU_APP_SESSION`, `MARU_SURF_DIR`(상태 폴더, 래퍼가 넣는다), `MARU_NO_SURFACE_MCP=1`(끔).
- 허용 도구: `mcp__maru__surface_put`, `mcp__maru__surface_patch`, `mcp__maru__surface_ask`, `mcp__maru__connect`(connect-card)(`.claude/settings.json` 과 래퍼의 `--settings`).
- 입력 부품 파일(R34~R36): `<세션>.saskon`(앱), `<세션>.sask.json`(서버), `<세션>.sask.ans.json`(앱). IPC `read:sask-answer`, ws 상태의 `sask`. 개발 화면 `MARU_APP_UI=readsask`(readsurflive + 지어낸 요청).
- 개발 화면: `MARU_APP_UI=readsurflive`(끝난 턴 하나는 확인 안 됨으로 굳고, 진행 중인 턴은 시간에 따라 빌드·시험이 바뀌고 stat 값, check 항목이 바뀐다. table·chart 도 든다. 가상 데이터).
- IPC: `talk:get` 응답의 `surf`.

## 시험
- `app/tests/read-surface.js`: 검증 거부, upsert 순서, 항목 패치, 실패 op 무변경, 상한, 시각 창, freeze, 연결(원문 검사). 새 부품: 어댑터가 `surfaceParse` 와 같은 객체를 내는지, 종류별 정규화·한도, patch(단일·항목·거부), 그래프 3개와 표 대체, freeze 가 steps 만 바꿈.
- `scripts/test-surface-mcp.sh`: initialize → tools/list → tools/call, 거부, 링크 거부, 갈아엎기, 래퍼 배선, 템플릿 셋 펼침·섞기·id 겹침·모르는 템플릿·필수 칸·칸 넘침(R22), 줄 배열 항목 변환(R23), 도구 설명 2.6KB.
- `node app/tests/read-surface.js` 의 「R24 바로 그리기 연결」: surf:changed 배선 원문 검사(실제 fs.watch 동작은 시험하지 않음).
- R25·R26·R27: `app/tests/read-surface-bg.js`(R27: actParse 의 bg·bt, surfAppBg 짝짓기·unk, talkTaskNotes, 연결 원문 검사)(작업 id 정리·patch, 뒤 턴 patch, 뒤 put 에서 멈춤, 알림으로 ok·fail, 굳히기 예외와 6시간), `scripts/test-surface-mcp.sh`(instructions, task 형식 거부).
- R31: `app/tests/read-surface-bg.js`(같은 계획·바뀐 계획 모두 마지막 put 만, 도는 작업 항목·steps 밖 부품·app-bg 는 남김)
- R29: `app/tests/read-surface-bg.js`(점 없는 patch id), `scripts/test-surface-mcp.sh`(서버가 고쳐 쓰기·거부)
- R30: `scripts/test-surface-mcp.sh`(R30 계획 먼저)
- R38: `scripts/test-surface-mcp.sh`(R38 체크리스트 끝맺음: 열린 항목 막기·답 기록·한 번만·task·R31·알림 턴·앞 턴)
- R32~R37: `app/tests/read-sask.js`(요청 검증, 답 만들기, 서명 글이 서버와 같은지, 연결 원문 검사), `scripts/test-surface-mcp.sh`(saskon 없음·낡음, 서명한 답·건너뛰기, 위조 서명·선택지 밖 값 거부, 파일 정리, 표 기록, 형식 거부, 공개 모듈러스 배선. openssl 이 없으면 건너뜀).
- 시험이 못 보는 것: 실제 claude 와 맞물린 surface_ask(도구 호출 대기 시간 한도: Claude Code stdio 의 idle 한도 30분 안이라 540초는 통과할 것으로 봄, 맥에서 확인 전). 실제 모델이 도구를 제때 쓰는지·백그라운드로 돌리는지, 실제 끝남 알림이 기록에 들어오는지, 실제 화면의 부분 교체와 스크롤. 실제 앱에서 보지 못함.

## 이력
docs/plans 에 아직 절이 없다(1.6.0 기능, 1단계).
