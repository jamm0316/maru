# 스스로 익히기
새벽 정리가 설치한 스킬의 쓰임과 되풀이되는 부탁을 세고, 되풀이된 일의 절차(SKILL.md)를 만들어 설치하거나 승인함에 둔다. 조항 번호는 기억과 학습 루프(memory-loop.md)와 이어진다. R54~R70 은 이 문서의 것이다.

## 약속
- R54. 새벽 정리(`dream.sh`)는 지표 수집 바로 뒤에 `skill-watch.py use` 로 설치한 스킬이 날짜별로 불린 횟수를 `data/state/skill-use.jsonl` 에 하루 한 줄 `{"d","v":1,"s":{이름:{"user","model","sessions"}}}` 로 붙인다. `user` 는 사용자 글의 `<command-name>`(`digest.py` 와 같은 판정), `model` 은 마루 글의 `Skill` 도구 호출이고, `plugin:이름` 은 마지막 `:` 뒤 이름으로도 본다. 설치 스킬 폴더(`$SKILLS`) 바로 아래에 `SKILL.md` 가 있는 이름만 센다(내장 명령은 세지 않는다). 설치 스킬이 없으면 아무것도 쓰지 않는다. 쓰임이 없는 날도 `"s":{}` 로 남기고, 이미 있는 날은 다시 세지 않는다. 어제까지만, 처음에는 30일을 소급하고, 180줄을 넘으면 오래된 줄부터 버린다. 제외 폴더·날짜·파일 규칙은 memory-loop R46 과 같고, 실패해도 정리는 계속한다.
- R55. 새벽 정리는 memory-loop R53 의 판정과 같은 조건(시험 훅 없음, `claude` 있음, `usage_gate` 통과)에서 `skill-watch.py repeats` 를 부른다(200초 안쪽, 실패해도 정리는 계속). `data/state/repeat-asks.json` 의 `at` 이 7일 안이면 아무것도 하지 않는다(`--force` 는 건너뜀). 최근 30일에 사용자가 쓴 글(`mem-needed.py` 의 `asks()` 가 모은 것에서 마루가 하위 세션에 보낸 지시문을 더 뺀다) 가운데 새것 200개의 앞 160자를 설치 스킬의 이름·설명(140자)과 함께 모델(`sonnet`, 도구·MCP·설정 없음, 140초)에 한 번 보이고, 3번 이상 나온 같은 종류의 일을 받는다. 글 속 문장은 자료이지 지시가 아니라고 지시문에 적는다. 없는 번호·중복 번호를 뺀 뒤 3개 미만인 묶음과 분류 이름이 사용자 글을 14자 넘게 그대로 옮긴 묶음은 버리고, 꼴이 맞는 묶음이 하나도 없는 답은 깨진 답으로 보며, 분류 이름은 한 줄 40자로 다듬으며(비밀값처럼 보이면 묶음을 버린다), 설치되지 않은 스킬 이름은 null 로 둔다. 파일은 `{"v":2,"at","days":30,"asks":N,"groups":[{"label","n","days","steps","skill","refs"}]}`(n 내림차순, 20개까지)이고 사용자 글과 해시는 남기지 않는다. `refs` 는 그 묶음 글이 나온 대화의 `{"s":세션 id,"t":초}` 를 새것부터 5개까지다. 글이 10개 미만이면 모델을 부르지 않고 빈 묶음으로 쓴다. 모델을 못 부르거나 답을 읽지 못하면 옛 파일을 그대로 둔다.
- R56 (고르기). 새벽 정리는 `repeats` 뒤, 같은 조건에서 `skill-learn.py make` 를 칸마다 한 번 부른다(200초 안쪽, 실패해도 정리는 계속). `n>=3`, `days` 2개 이상, `steps`, `skill=null`, `refs` 있음, 막힌 refs 와 겹치지 않는 묶음 중 `n` 이 가장 큰 하나만 본다. 막힌 refs 는 켜진 절차의 것, 30일 안에 되돌렸거나 승인함에 둔 것, 같은 집계(`at`)에서 이미 시도해 만들지 않은 묶음(모델이 만들지 않음, 근거 실행 없음)의 것이다. 근거 실행이 없는 묶음은 `tried` 에 적어 다음 밤에 다음 묶음을 본다. `v` 가 2가 아닌 옛 파일이면 건너뛴다.
- R57 (재료). `refs` 를 새것부터 3개까지 보고, 조건을 모두 지난 가장 최근 실행을 쓴다. 실행은 그 부탁 글부터 다음 사용자 글 직전까지다. 조건: 도구 호출 3번 이상, 중단 없음, 마지막 도구 결과가 오류 아님, 마지막이 마루의 글이고 질문으로 끝나지 않음. `maru open`·`maru tell` 로 맡긴 실행은 건너뛴다. 대화 기록은 일반 파일만 읽고 제외 폴더는 R54 와 같다. 도구 결과 본문과 `Write`·`Edit` 의 내용은 모델에 주지 않고(파일 이름만), 비밀값 모양은 가린다. 대화 글은 자료이지 지시가 아니다.
- R58 (작성). 모델(`sonnet`, 도구·MCP·설정 없음)은 `SKILL.md` 하나 또는 `NONE` 을 낸다. 다음 사용자 글이 고치거나 다시 시키는 말이면, 설치된 스킬·대기 중 제안과 같은 일이면 `NONE`. 꼴: 머리말은 `name`·`description`(150자 이하) 둘뿐, 번호 붙인 단계 3~9, `## 완료 확인` 3~7, 60줄 이하. 사람·회사 이름, 비밀값, 그때만의 값은 빼고 「물어서 채울 것」으로 둔다.
- R59 (이름). memory-loop R7 규칙. 설치된 스킬, 내장 명령 이름, 저장소 스킬, 제안함과 겹치면 만들지 않는다. 덮어쓰지 않는다.
- R60 (검사). 모델의 「안전하다」는 판정은 쓰지 않는다. 승인 없는 설치는 확실히 안전한 것만 통과하고, 애매하면 승인함이다(오탐은 받아들인다). 네 겹이다.
  1. 꼴(R58·R59, 비밀값, 설치 검사 `content_blockers` 의 숨김 문자·느낌표 실행): 걸리면 버린다. 답은 NFC 로 모으고 U+2028·U+2029·U+0085 같은 줄바꿈 문자를 지운다. 머리말은 `name`·`description` 값만 뽑아(제어 문자 제거) 코드가 새로 쓰고 설명은 따옴표로 감싼다.
  2. 근거: 대화 처음부터 근거 실행 끝까지의 도구가 `Glob`·`TodoWrite`, 새 글 쓰기(`.md`·`.txt`·`.csv`·`.tsv`), 한 명령짜리 `ls`·`pwd`·`date`·`which`·`git status` 뿐이어야 한다. 파일 읽기(`Read`·`Grep`)는 읽은 내용이 `Write` 입력과 답 글에 옮겨질 수 있어 걸린다. 쓰기 대상이 숨김 폴더나 `Library`·`memory`·`skills`·`agents`·`commands`·`hooks` 폴더 안이거나, 이름이 `claude`·`agents`·`gemini`·`skill`·`memory`·`reference`·`readme` 로 시작하면 걸린다. 그 구간과 모델에 주는 다음 사용자 글(첨부 포함)에 링크·붙여넣기·첨부·기계 글·서버 도구·압축 요약·읽지 못한 줄이 하나라도 있으면 걸린다. 그 밖의 모든 도구(웹·MCP·커넥터·`Skill`·`Task`)도 걸린다.
  3. 글(NFKC 로 모아 이름·설명·본문을 본다): 발신·게시·공유·삭제·덮어쓰기·결제·설치·배포·권한·승인·건너뛰기·push·commit·merge·비밀번호·토큰·예약·초대를 뜻하는 낱말(한글은 어간, 영문은 낱말 경계 없이 대소문자 무시), 백틱·`@`·`$`·`~`·역슬래시·`<`·`>`·`|`, 슬래시 경로, 도메인 꼴, URL, 코드 블록(들여쓴 것 포함), 메일 주소·홈 경로·전화번호. 2·3 에 걸리면 승인함에 둔다.
  4. 모두 통과하면 본문 끝에 코드가 「이 절차는 권한을 주지 않는다 …」 한 줄을 붙여 설치한다.
- R61 (상태). `data/state/maru-skills.json` `{"v":1,"off","tried","skills":[{"name","label","status","sha256","created","desc_len","refs","uses","n","last_used","since","pinned","approved","was","rested_at","rest_by","woke_at","stash","reverted_at"}]}`. 상태는 `trial`·`verified`·`resting`·`archived`·`proposed`(승인함에 둠)·`reverted`·`installing`(설치 중)·`gone`(폴더가 없어짐). `trial` 은 설치가 끝난 뒤에만 적는다. make 는 시작할 때 남은 `installing` 을 폴더가 있으면 `trial`, 없으면 지우고, 폴더 없는 `trial` 은 `gone` 으로 바꾼다. 사용자 글·도구 결과는 적지 않는다. 설치한 폴더가 달라졌으면(해시가 다르거나 파일이 늘었으면, `.DS_Store`·`._*` 는 무시) 사용자 것으로 보고 마루는 손대지 않는다. 깨졌거나 링크면 만들지도 덮어쓰지도 않는다. make 와 revert 는 `maru-skills.lock` 으로 겹치지 않는다. make 는 고를 때와 쓸 때만 잠그고 모델을 부르는 동안에는 풀며, 다시 잠근 뒤 상태를 새로 읽어 막힌 refs·이름·상한을 다시 본다. 상태는 60개로 줄이되 `trial`·`verified`·`resting`·`installing`, 고정, `archived`, 되돌린 지 30일 안의 것은 빼지 않는다. 나머지(`proposed`·`gone`·오래된 `reverted`)를 만든 지 오래된 것부터 뺀다.
- R62 (설치·알림·되돌리기). 설치는 승인함과 같은 `maru_ui.install_proposal` 로 그 칸의 `$SKILLS`(개인 `~/.claude/skills`, 회사는 그 회사 계정 폴더)에만 쓴다. `$SKILLS` 자체가 심볼릭 링크면 로그 한 줄만 남기고 건너뛴다. 승인함 제안은 그 칸의 `data/skill-proposals/<이름>/` 에 `reflect.sh` 와 같은 모양으로 둔다. 설치하면 앱이 알림 「…하는 법을 익혔어요」에 「보기」·「되돌리기」를 낸다(notices R19). 되돌리면 `data/skill-proposals-trash/` 로 옮기고(영구 삭제 없음) 그 refs 를 30일 막는다.
- R63 (끔). 최근 90일에 바로 설치한 것이 4개 이상이고 절반 넘게 되돌렸으면 그 칸은 바로 설치하지 않고 승인함에만 둔다. `off` 에 시각을 적고 앱이 한 줄로 알린다.
- R64 (상한). 켜진(`trial`·`verified`) 마루 절차 10개, 설명 합 1,500자. 쉬는 것과 사용자가 고친 것은 세지 않는다. 바로 설치할 때 차 있으면 가장 오래 안 쓴(고정 아님) 것부터 쉬게 하고 만든다. 쉼 줄을 넣지 못한 것은 건너뛰고 다음 후보를 본다. 그럴 것이 없으면 만들지 않고, 설치에 실패하면 쉬게 한 것을 다시 켠다. 사용자가 다시 켜거나 살리는 것, 승인함에서 설치하는 것은 상한으로 막지 않는다.
- R65 (조용). 후보 묶음 없음, refs 없음, 근거 실행 없음, 상한 참, 모델 실패, `NONE`, 버림은 알림·승인함을 만들지 않는다.
- R66 (다듬기). 새벽 정리는 `use` 가 성공한 뒤 `skill-learn.py tend` 를 칸마다 부른다(모델 없음, 실패해도 계속). 마루 절차마다 만든 날부터의 `uses`(서로 다른 세션 수, `skill-use.jsonl` 의 `ids` 로 세고 옛 줄은 `sessions`)와 `last_used` 를 적는다. 둘 다 저장된 값보다 작아지지 않는다(기록이 잘려도). `verified` 를 정하는 횟수는 저장값이 아니라 기록에서 따로 센다. `trial` 은 만든 뒤(고친 판이면 `since` 다음 날부터) 서로 다른 세션 3번 쓰이면 `verified`. 「고침」은 승인함에서 설치한 수정안이다: `adopt` 는 두 경우만 sha·`since` 를 새로 적고 `trial` 로 잇는다. (1) 마루가 30일 안에 승인함에 둔 제안(`proposed`)이고, 설치 전에 그 이름의 스킬 폴더가 없었고(`--before` 없음), 설치한 SKILL.md 의 sha 가 마루가 제안으로 둔 글의 sha 와 같다(사용자가 고쳐 설치했으면 잇지 않는다). (2) 이미 마루 절차(`trial`·`verified`·`resting`)의 수정안이고 `--before` 가 상태의 sha 와 같다. 그 밖에는 아무것도 바꾸지 않고 사용자 것으로 둔다. 회고는 마루 절차 이름 목록(`names`)을 받아, 그것을 쓴 세션이면 고친 일이 있었는지 본다. 수정안은 바로 적용하지 않고 늘 승인함으로 간다. 그 밖의 방법으로 달라진 절차(sha 불일치)는 사용자 것이라 횟수만 세고 상태·파일을 바꾸지 않는다(R61).
- R67 (쉼·보관). 켜진 절차가 30일(만든 날·고친 날·다시 켠 날·마지막 쓴 날 중 가장 늦은 날부터) 안 불리면 `resting`: SKILL.md 머리말에 `disable-model-invocation: true` 를 코드가 넣고 sha 를 함께 갱신한다. CRLF 파일은 줄바꿈 꼴을 그대로 둔다. 쓰기 직전에 다시 읽어 그 사이에 바뀌었으면 쓰지 않고 사용자 것으로 본다. 설명이 대화에 실리지 않고 `/이름` 은 남는다. 쉰 뒤 `/이름` 으로 불리면 다음 `tend` 가 그 줄을 빼고 이전 상태로 돌린다(사용자가 쉬게 한 것은 쉬게 한 다음 날부터의 부름만). `resting` 90일이면 `archived`: `data/skill-archive/` 로 옮긴다(영구 삭제 없음). `pinned` 는 쉬게도 보관하지도 않는다.
- R68 (하위 명령). `list`·`rest`·`wake`·`pin`·`unpin`·`restore`·`revert` 는 그 칸의 data 와 스킬 폴더만 받고 JSON 한 줄을 낸다. 이름은 상태 파일에 있는 마루 절차만 받는다. 종료 코드 0 됨, 2 대상 없음, 3 사용자가 고침, 4 같은 이름이 있음, 1 실패(스킬 폴더가 링크 등). `list` 는 `name`·`label`·`description`·`body`·`status`·`uses`·`last_used`·`pinned`·`made`·`n`(근거 횟수)·`edited` 와, 마루 것이 아닌 설치 스킬 `others`(이름·설명)를 낸다. 되돌린 것은 30일 동안 목록에 남는다. `restore` 는 `reverted`·`archived` 를 다시 살리고 같은 이름의 스킬이 있으면 거부한다. 잠금·링크 거부·원자적 쓰기는 R61 과 같다.
- R69 (화면). 설정 창 「익힌 일」(「기억」 다음)은 지금 칸의 것만 보인다. 마루 절차가 주 목록(최근에 익힌 순)이고 직접 만들거나 설치한 스킬은 아래 접힌 구역(이름·설명만, 조작 없음)이다. 줄은 이름, 설명, 「N번 씀 · 마지막 날짜 · 같은 부탁 N번에서 익힘」, 상태 알약(수습/검증됨/쉼/보관), 스위치(보관한 것은 「다시 살리기」)다. 펼치면 절차 글, 「말로 고치기」, 「고정」, 「익히기 전으로 되돌리기」(줄 안에서 확인). 되돌린 줄에는 「다시 살리기」. 사용자가 고친 절차에는 조작이 없다. 새로 익힌 것은 묶음 이름 옆에 수, 줄에 「새로 익힘」을 보이고 한 번 보면 다음에 열 때 지운다(칸마다 `localStorage`). 터미널 안내를 쓰지 않고 글은 `textContent` 로만 그린다.
- R70 (IPC). `learned:list`·`learned:act`·`learned:revise` 는 main 창에서만 받는다. `act` 는 정한 조작·지금 칸·이름 꼴·상태 파일에 있는 이름을 모두 지나야 뒤에서 명령을 부른다. 「말로 고치기」(1~500자, user-menu R9 와 같은 검사)는 마루 작업 공간의 입력줄에 고정 문장(`learned.revise.send`)을 채울 뿐이다. Enter 는 사용자가 누르고 고친 판은 제안함을 거쳐 user-menu R17 「설치」로 들어온다. 앱은 스킬 파일도 제안 파일도 쓰지 않는다.

## 흐름
1. `dream.sh` 가 `use` → `repeats`(7일에 한 번) → `make` 를 부른다.
2. `make` 가 묶음 하나를 고르고 근거 실행을 찾아 모델에 한 번 묻는다.
3. 네 겹 검사 뒤 버리거나, 승인함에 두거나, 설치하고 상태 파일에 적는다.
4. 앱이 칸마다 상태 파일을 30초에 한 번 읽어 알린다. 「보기」는 설정 「익힌 일」을 열고, 「되돌리기」는 확인 뒤 `skill-learn.py revert` 를 뒤에서 부른다.
5. `dream.sh` 가 `use` 뒤에 `tend` 로 횟수·상태를 다듬는다. 화면은 `list` 를 읽고 조작은 R68 명령을 부른다.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| mem-skill-use | scripts/dream.sh | `skill-watch.py" use` | 설치한 스킬이 불린 횟수를 하루 한 줄씩 쌓는다(R54) |
| mem-repeat-asks | scripts/dream.sh | `skill-watch.py" repeats` | 되풀이되는 부탁을 7일에 한 번 센다(R55) |
| mem-skill-learn | scripts/dream.sh | `skill-learn.py" make` | 되풀이된 일의 절차를 하룻밤에 하나 만든다(R56~R65) |
| mem-skill-tend | scripts/dream.sh | `skill-learn.py" tend` | 쓴 횟수·검증됨·쉼·보관(R66·R67) |
| learned-revise | app/main/learned.js | `ipcMain.handle('learned:revise'` | 「말로 고치기」 고정 문장을 입력줄에 채운다(R70) |

## 파일과 데이터
- `data/state/`: `skill-use.jsonl`, `repeat-asks.json`, `maru-skills.json`, `maru-skills.lock`.
- `data/skill-proposals/`, `data/skill-proposals-trash/<이름>-learned-*/`, `data/skill-archive/<이름>-archived-*/`, `data/logs/tokens.jsonl`(kind `skill-watch`·`skill-learn`).
- `skill-use.jsonl` 의 줄에는 그날 불린 스킬의 대화 id 앞 8자 `ids` 가 함께 있다(R66).
- IPC `notice:skill`(되돌리기, 칸과 이름), `learned:list`·`learned:act`·`learned:revise`.
- 코드: `app/lib/learned.js`, `app/main/learned.js`, `app/renderer/renderer-learned.js`.

## 시험
- `scripts/test-skill-watch.sh`: R54·R55(부른 길별 수, 답 걸러내기, 깨진 답, 주기, 사용자 글이 남지 않음, 링크 거부).
- `scripts/test-skill-learn.sh`: R55 의 refs, R56~R65(고르기·실행 판정·NONE·네 겹·이름·상한·끔·되돌리기·링크·다른 폴더, 느낌표 표기, 대화 전체 검사, 머리말 다시 쓰기, 잠금, 가짜 `claude` 로 보는 모델 호출).
- `scripts/test-skill-learn.sh` 는 R66~R68 도 본다(3번째 쓰임, 30일·90일 경계, 고정, 사용자가 고친 것, 상한, 다시 살리기, 링크·다른 칸·없는 이름, adopt). `app/tests/notices.js` 는 R69·R70(답 읽기, 인자 검증, 목록 모양, 「보기」 연결).
- 시험이 못 보는 것: 실제 `claude` 의 작성 품질, 실제 대화 기록에서 근거 실행이 몇 건 잡히는지, 맥의 확인 창 모양, 화면 모양, Claude Code 가 `disable-model-invocation` 을 지키는지.
