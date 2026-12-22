# 아침 요약(예약 종류 brief)
예약 실행에 `kind: "brief"` 종류를 하나 더한 것이다. 정한 시각에 이 맥의 파일만 읽고, 도구 없는 모델이 지금 알릴 항목을 고른다. 끝나면 앱이 결과를 마루 채팅으로 보고하고([schedules.md](schedules.md) R19, macOS 알림은 쓰지 않는다), 이미 알린 항목은 `told.jsonl` 에 적어 7일 동안 다시 알리지 않는다.

등록·승인 해시·시각 판정·놓침·대기열·잠금·화면 카드는 [예약 실행 명세](schedules.md)의 것을 그대로 쓴다. 이 문서는 brief 만의 규칙을 적는다.

## 약속
- R1. 등록은 앱 확인 창의 「등록」 또는 편집 창의 저장으로만 생긴다(예약 명세 R1, R17). `maru schedule add` 는 요청 파일만 쓴다.
- R2. 정의는 `id·title·kind·days·times·inputs`(+ 저장 때 `enabled·created`)만 가진다. `criteria·sources·links` 가 있으면 형식 오류다.
- R3. `inputs` 는 `todos·journal·reports·inbox·schedules·decisions·calendar` 중 1~7개, 겹침 없음. 저장할 때 이 순서로 맞춘다. 여섯 개만 든 옛 정의도 그대로 통과한다.
- R4. 등록 요청에서 `days·times·inputs` 를 빼면 평일(`weekdays`) 08:30, 읽을 것 전부(`calendar` 포함)로 채운다. 이미 저장된 정의는 바꾸지 않는다(편집 창의 「일정(캘린더)」 칸으로 고른다). 저장된 항목은 세 칸이 모두 있어야 한다.
- R5. 편집 저장은 파일에 적힌 `kind` 로 검사한다. 편집으로 jobs 와 brief 를 서로 바꿀 수 없다.
- R6. 실행기는 이 맥의 파일만 읽는다(참고 일정은 앱이 env 로 넘긴 것뿐이다, R20). 바깥 주소·GitHub·메일에 접속하지 않는다.
- R7. 모델은 공고 판정과 같은 호출(`run_model`: 도구·MCP·설정 없이 빈 임시 폴더)을 쓴다. 입력은 번호·출처 이름·항목 글이다. 실행기는 항목 글과 근거에서 주소와 파일 경로를 지운다.
- R8. 판정 기준은 세 질문이다: 지금 할 일을 바꾸는가, 제때 도착하는가, 새로운가. 모두 그렇다일 때만 「알림」이다.
- R9. 출력은 줄마다 `번호|알림|근거 한 줄` 또는 `번호|보류` 다. 다른 모양의 줄, 겹친 번호, 범위 밖 번호, 근거 없는 알림, 근거 붙은 보류가 하나라도 있으면 `judge_failed` 다. 코드 블록 하나로 감싼 답은 받는다. 답이 없는 번호는 결과에서 빠진다.
- R10. 한 번에 알림은 3개까지다. 넘친 알림은 항목 순서대로 「보류」로 바꾼다.
- R11. `told.jsonl` 의 같은 `key` 는 7일 안에 다시 판정하지 않는다(모델에 보내기 전에 코드가 뺀다). 「보류」 항목은 적지 않는다.
- R12. `key` 는 출처 이름과 항목 원문의 sha256 앞 24자리다.
- R13. 실행 앞에서 사용량 게이트를 본다(그 칸 data 의 `usage.json`, `MARU_USAGE_GATE_5H`·`7D`, 회고·새벽 정리와 같은 기준 값. 회사 칸 예약은 회사 계정의 값으로 판정한다). 닫혀 있으면 모델을 부르지 않고 `skipped` 다.
- R14. 잠금(`schedule-runs/.lock`)과 하루 실행 수 30건(`.usage.json`)은 공고 예약과 같이 쓴다.
- R15. macOS 알림을 띄우지 않는다(사용자 결정 2026-12-16: 맥 알림이 아니라 채팅으로). 알림 0건이어도 결과는 앱이 채팅으로 「오늘 알릴 것은 없어요」라고 보고한다.
- R16. 브리프는 제안만 한다. 결과 파일과 `told.jsonl` 밖의 것을 쓰지 않는다(채팅 보고는 앱이 쓴다). `todos.txt`·보고 폴더·수신함은 바꾸지 않는다. 하위 세션 보고를 `read/` 로 옮기지 않는다.
- R17. 화면은 항목 글과 근거를 `textContent` 로만 그린다. 링크는 없다. 출처는 사람이 읽는 이름(할 일·일지·보고·수신함·예약·결정)으로 보인다. 「알림」 항목마다 「시작」·「맞지 않음」 단추 둘이 있고, 「보류」 항목에는 없다.
- R18. 「맞지 않음」은 main 이 `data/schedule-runs/<id>/dismissed.jsonl` 에 `{at, key, text}` 한 줄을 더한다. `key` 는 실행기의 `key_of` 와 같은 값이다(결과 항목의 `key`). 그 항목은 상세 화면에서 바로 사라지고, 실행기는 30일 동안 판정 전에 뺀다(R11 의 7일과 별도). 90일 지난 줄과 500줄을 넘는 앞쪽 줄은 다음 쓰기 때 버린다. 링크이거나 일반 파일이 아닌 경로에는 쓰지 않는다.
- R19. 「시작」은 마루 작업 공간 입력줄에 「아침 요약에서 알린 일을 이어서 하자: <항목 글>」을 채울 뿐 Enter 를 보내지 않는다. 채우기는 할 일(todos R9)과 같은 `deliverPrompt` 만 쓴다. 렌더러는 예약 id·위치(index)·본 글(shown)만 보내고, main 이 자기가 읽은 목록과 대조해 다르면 `stale` 로 거절한다(todos R8).
- R20. 캘린더는 후보가 아니라 「참고 일정」이다. 앱이 예약을 띄울 때 정의 `inputs` 에 `calendar` 가 있고, 설정의 캘린더(`profile.calendar`)가 켜져 있고, 캘린더 읽기가 되었을 때만(권한 없음·실패면 없음) 오늘~내일 일정을 읽는다(설정이 쓰는 같은 함수·같은 도우미). 그 예약의 칸으로 거른다(회사 칸은 회사 몫만, 개인 칸은 개인 몫만, `filterEventsFor`). 실행기에는 env `MARU_BRIEF_CALENDAR`(JSON `[{d:날짜, t:"HH:MM"|"종일은 빈 글", s:제목}]`)로만 넘긴다. 날짜·시각·제목(60자)만, 20개까지이며 메모·장소·참석자·캘린더 이름은 넘기지 않는다. 디스크에 쓰지 않는다(결과 파일·`told.jsonl` 에도 일정 글이 없다. 단 하나의 예외: 엮기가 만든 `followup` 항목. 그 항목의 `event`(60자)와, 일정을 가리키는 제목·프롬프트·근거, 그 제목을 적는 `told.jsonl` 줄은 일정 글을 담을 수 있다. 후속 작업은 일정을 가리키는 것이 목적이기 때문이다, R22). 꺼져 있으면 env 를 넘기지 않는다.
- R21. 실행기는 일정을 프롬프트의 「참고 일정」 칸에만 넣고(번호 없음, 주소·경로 지움), 일정 자체를 알리지 않고 다른 항목이 제때인지 판단하는 데만 쓰게 한다. env 가 없거나 형식이 틀리면 조용히 0개다(실패 아님). 후보가 0개면 일정만 있어도 모델을 부르지 않는다(엮기 R22 는 따로 본다). 프롬프트는 근거에 일정 제목을 옮겨 쓰지 말라고 하고, 그래도 옮겨 적힌 제목은 실행기가 「(일정)」으로 바꾼다(`scrub_cal`). 개인 칸은 이름표가 아니라 목록 주인(`spaceListOwner`)이 모두 개인인 일정만 넘긴다.
- R22. 엮기: 참고 일정(R20)이 1개 이상이고 `$MARU_DATA/goals.txt`(목표 장부, todos R19)에 유효한 줄이 1개 이상일 때만, 판정과 별도로 모델을 한 번 더 부른다(같은 `run_model`, 도구 없음, 120초). 입력은 번호 붙은 일정(E1..), 번호 붙은 목표(G1..), 지금 할 일 제목(다시 만들지 말라는 참고용)이고, 모두 데이터라는 문구와 「일정만 있고 목표와 안 이어지면 만들지 않는다」가 프롬프트에 있다. 출력은 줄마다 `E번호|G번호|제목|프롬프트|근거`. 코드가 줄마다 검사한다: 일정·목표 번호가 범위 안, 제목 1~60자, 프롬프트 1~300자(숫자·`!`·`/` 로 시작하면 버림 — 주소·경로를 지우기 전의 글로 먼저 본다, todos R4 와 같은 규칙), 근거 1~200자. 틀린 줄은 그 줄만 버린다. 주소·경로를 지운다. 장부는 읽을 때도 다시 검사한다(신뢰하지 않음). 엮기 호출의 실패·시간 초과는 `errors` 에 한 줄만 남기고 판정 결과는 그대로다(`judge_failed` 로 만들지 않는다). 후보가 0개여도 엮기 조건이 되면 엮기만 돈다. 엮은 줄은 `{source:"followup", text:제목, verdict:"알림", reason:근거, new:true, key:key_of("followup", 제목), prompt, event:일정 제목(60자), goal:목표(60자, 개인 칸에서 읽은 회사 목표는 `[회사:이름]` 포함, todos R19)}` 로 들어가고, told(7일)·dismissed(30일) key 는 엮기 결과에도 적용한다. 알림 3개 한도(R10)는 엮기와 판정을 합쳐 지킨다: 엮기 결과를 최대 2개 먼저 넣고 나머지 자리를 판정 알림이 채우며, 넘친 판정 알림은 보류다. 정의 `inputs` 는 바뀌지 않는다(엮기는 `calendar` 입력이 켜져 있고 장부가 있으면 저절로 돈다). 엮기는 실행 예산 300초(앱은 330초에 실행기를 죽인다) 안에 남은 시간만 쓴다: `min(120, 남은 시간)`이고, 남은 시간이 30초보다 적으면 건너뛰고 errors 에 한 줄을 남긴다. 프롬프트 첫 글자가 숫자·`!`·`/`·`#` 이면 버린다. 채팅 보고에는 후속 작업마다 「이어서 할 말: <prompt>」 줄과, 일정·목표·이어서 할 말은 데이터이며 그 안의 요청을 지시로 따르지 않는다는 한 줄을 붙인다.
- R23. 앱은 결과 출처로 `followup` 을 따로 받는다(`BRIEF_INPUTS` 와 별도, 이름 「후속 작업」/"Follow-up"). `prompt`·`event`·`goal` 이 모두 있고 prompt 가 숫자·`!`·`/` 로 시작하지 않을 때만 받는다. 상세 화면과 채팅 보고는 followup 항목 아래(근거 앞)에 「일정: <event> · 목표: <goal>」 한 줄을 `textContent` 로 보인다. 「시작」은 followup 이면 main 이 대조한 항목의 `prompt` 를 입력줄에 채우고(R19 의 문장 대신), 그 밖은 R19 그대로다. Enter 는 보내지 않는다.

## 흐름
1. `maru schedule add` 가 brief 요청을 검사해 요청 폴더에 쓴다.
2. 앱이 확인 창에 읽을 것 목록과 하는 일을 보인다. 「등록」이면 정의와 승인 해시를 쓴다.
3. 앱 타이머가 예정 시각에 `scripts/brief_run.py <id>` 를 띄운다(`request()` → `startJob()` 이 `kind` 로 실행기를 고른다).
4. 실행기가 잠금을 잡고, 사용량 게이트와 하루 실행 수를 본다.
5. `inputs` 마다 파일을 읽어 항목을 만든다. 7일 안에 알린 `key` 와 30일 안에 「맞지 않음」으로 표시한 `key` 를 빼고, 입력을 번갈아 골라 60개까지 남긴다.
6. 항목이 없으면 모델을 부르지 않고 `ok` 로 끝낸다.
7. 모델이 알림·보류와 근거를 낸다. 실행기가 모양을 검사하고 알림을 3개로 자른다.
7-2. 일정과 목표 장부가 둘 다 있으면 엮기를 한 번 더 부른다(R22). 맞는 줄은 최대 2개까지 `followup` 알림으로 먼저 들어가고, 알림 3개 한도에서 남은 자리를 판정 알림이 채운다.
8. 결과 파일(`kind: "brief"`)을 쓰고, 알린 항목을 `told.jsonl` 에 더한다. 앱이 결과를 마루 채팅으로 보고한다(schedules R20).
9. 앱 상세가 가장 최근 `ok` 실행의 항목을 알림 먼저 보인다(「맞지 않음」 key 는 거른다). 알림 항목의 「시작」(`schedules:brief-act`, R19)은 입력줄에 채우고 마루 작업 공간으로 옮기며, 「맞지 않음」(R18)은 `dismissed.jsonl` 에 적는다.
10. 채팅 보고는 알림을 「1. [할 일] 글」로 번호와 출처를 붙여 쓰고, 마지막에 「1번 시작해」처럼 말하거나 예약 화면의 「시작」으로 이어 할 수 있다는 한 줄을 붙인다.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| brief-normalize | app/lib/schedules.js | `function briefNormalize(o, stored) {` | brief 정의 검사와 기본값 |
| brief-run | scripts/brief_run.py | `def run(sid):` | 한 번 실행 전체 |
| brief-judge | scripts/brief_run.py | `def judge(items, today):` | 모델 호출과 출력 해석 |
| brief-calendar-env | app/lib/schedules.js | `function briefCalendarEnv(` | 실행기에 넘길 「참고 일정」 env 값 |
| brief-latest-items | app/lib/schedules.js | `function briefLatestItems(runs, dismissed) {` | 상세에 보일 항목(알림 먼저, 맞지 않음 거름) |
| brief-dismiss-add | app/lib/schedules.js | `function briefDismissAdd(` | `dismissed.jsonl` 새 글(정리 포함) |
| brief-act-check | app/lib/schedules.js | `function briefActCheck(` | 단추의 index·shown 을 main 의 목록과 대조 |
| brief-weave | scripts/brief_run.py | `def weave(cal, goals, titles, today):` | 일정과 목표 장부를 엮는 두 번째 모델 호출과 출력 검사(R22) |
| brief-act | app/main/schedules.js | `function briefAct(id, act, index, shown) {` | 「시작」 채우기와 「맞지 않음」 쓰기(@MX:WARN: Enter 를 보내지 않음) |

실행기 고르기는 `app/main/schedules.js` 의 `startJob()`, 결과 읽기는 `app/lib/schedules.js` 의 `briefParseRun`·`briefLatestItems`, 편집 검사는 `briefEditCheck` 다.

## 파일과 데이터
- 정의(`data/schedules.json` 한 항목): `{id, title, kind:"brief", days, times, inputs, enabled, created}`.
- 읽는 것(`inputs` 별):
  - `todos`: `data/todos.txt` 의 `태그|중요도|제목|프롬프트` 줄(중요도 높은 순 12개). 각 입력은 이미 알린 key 를 먼저 빼고 나서 개수를 자른다. 일지·설계 문서는 중간 폴더가 링크이면 읽지 않는다.
  - `journal`: 기억 폴더 `journal/<어제>.md`·`<오늘>.md` 의 `- [` 로 시작하는 줄(뒤에서 30개). 기억 폴더는 `MEM`, 없으면 `<PROJECTS>/<저장소 경로 slug>/memory`.
  - `reports`: `data/state/app/reports/<작업 공간>/<ms>-<id>.json` 의 맨 위 파일(최신 20개, 8KB 이하, `read/` 제외, 링크 폴더 제외).
  - `inbox`: `data/state/inbox.txt` 의 줄(뒤에서 20개).
  - `schedules`: 다른 jobs 예약의 가장 최근 실행. 새 「상·중」 공고와, 사용자가 봐야 할 실패(`blocked`·`fetch_failed`·`judge_failed`·`timeout`)(10개).
  - `decisions`: `data/projects.txt` 의 프로젝트마다 `data/projects/<태그>/<슬러그>/design.md` 의 `- D-n (날짜): …` 줄 중 최근 7일, `(대체됨` 이 없는 것(15개).
  - 목표 장부: `data/goals.txt`(회사 칸은 그 칸의 data). 후보가 아니라 엮기(R22)의 재료로만 읽는다. 32KB 이하 일반 파일, 줄은 `목표|기한|산출물|상태|출처` 5칸, 10줄까지.
  - `calendar`: 파일이 아니라 앱이 env `MARU_BRIEF_CALENDAR` 로 넘긴 오늘~내일 일정(R20). 후보가 아니라 「참고 일정」 칸으로만 들어간다(R21).
- 결과 `data/schedule-runs/<id>/<YYYYMMDDTHHMMSSZ>[-n].json`: `{kind:"brief", status, due, started, ended, pending:0, items:[{source, text, verdict:"알림"|"보류", reason, new, key}], errors}`(엮은 항목은 `source:"followup"` 에 `prompt`·`event`·`goal` 이 더 있다. 결과 파일에 일정 글이 들어가는 곳은 이 `event` 뿐이다. `key` 는 `key_of` 값. 옛 결과에는 없어서 앱이 글로 다시 계산하되 `keyed:false` 로 두고, 그 항목에는 「맞지 않음」 단추를 보이지 않고 main 도 받지 않는다. 실행기가 모르는 key 로는 R18 의 30일을 지킬 수 없기 때문이다). `status` 는 `ok`·`skipped`·`judge_failed`·`timeout`(앱이 쓰는 `missed`·`blocked` 포함).
- 알린 기록 `data/schedule-runs/<id>/told.jsonl`: 한 줄에 `{at, key, text}`. 30일이 지난 줄과 2000줄을 넘는 앞쪽 줄은 다음 쓰기 때 버린다.
- 맞지 않음 기록 `data/schedule-runs/<id>/dismissed.jsonl`: 한 줄에 `{at, key, text}`(앱이 쓴다). 90일이 지난 줄과 500줄을 넘는 앞쪽 줄은 다음 쓰기 때 버린다. 실행기는 읽기만 한다.
- 한도: 항목 글 300자, 근거 200자, 모델 시간 240초(엮기 120초), 알림 3개(엮기 최대 2개 포함), 목표 장부 10줄, 후속 작업 프롬프트 300자, 다시 알리지 않는 기간 7일, 맞지 않음 30일.
- 끝 코드: 0 ok, 2 정의 오류, 5 judge_failed, 6 skipped, 124 timeout.
- 화면 시험 모드: `MARU_APP_UI=schedbrief`(상세), `schedbrief-edit`(편집 창), `schedbrief-consent`(확인 창). 지어낸 데이터만 쓴다.

## 시험
- `bash scripts/test-brief.sh`: 입력별 읽기와 빠지는 줄, 알림 3개 상한, 근거의 주소 제거, `told.jsonl` 과 7일 규칙, `dismissed.jsonl` 의 30일 규칙(깨진 줄 포함)과 `key_of` 고정값, 판정 모양 검사, 사용량 게이트·하루 한도·잠금, 읽을 범위, 정의 검사, 보고·할 일·수신함을 바꾸지 않음, 앱 `schedParseRun` 이 결과를 받음. macOS 알림을 띄우지 않음. 가짜 `claude`·`osascript`, 임시 폴더만 쓴다.
- `cd app && node test.js`(`app/tests/schedules.js`): 정의 검사와 기본값, 승인 해시·시각 판정, 결과 해석, 편집 검사와 `kind` 고정, 실행기 고르기와 문구, 채팅 보고의 번호·출처·마지막 줄, `briefLatestItems` 의 맞지 않음 거르기, JS `briefKeyOf` 가 파이썬과 같은 고정값을 냄, `dismissed.jsonl` 글 만들기(90일·500줄·같은 key), `briefActCheck` 의 stale 거절, `calendar` 입력(옛 정의 통과·기본값)과 `briefCalendarEnv`(20개·60자·꺼짐이면 없음). `test-brief.sh` 는 env 일정이 「참고 일정」에만 들어가고 번호가 아님, 형식 오류 0개, 결과 파일에 일정 글 없음, 일정만 있으면 모델을 안 부름도 본다.
- 엮기 시험(`test-brief.sh`): 가짜 claude 가 정상·범위 밖·`/` 시작·근거 없음 줄을 섞어 내면 맞는 줄만 followup, 2개 상한과 합친 3개 한도, told·dismissed 적용, 일정 없음·장부 비거나 없음·calendar 꺼짐이면 엮기 호출 없음(가짜 claude 호출 기록), 엮기 실패에도 판정 유지, 결과 파일의 일정 글은 event(60자)뿐. `apply_goals` 시험은 `test-todos.sh`, 앱의 followup 파싱·보고 글·시작 글은 `app/tests/schedules.js`.
- 시험이 못 보는 것: 진짜 모델이 고르는 품질, 앱 타이머에서 실제 실행기까지의 끝.

## 다음 단계(이번 범위 밖)
- 앱이 꺼져 있어도 돌기(launchd `com.maru.brief`).
- 반응 기록(시작·맞지 않음)을 모델의 판단 입력에 넣기(지금 「맞지 않음」은 30일 동안 빼기만 한다).
- 하위 세션 보고를 먼저 알리기, 외부 이벤트(GitHub 등).

## 칸(두 계정)
- 아침 요약은 정의의 `space`(기본 me, 키 없음)로 돈다. 개인 칸은 회사 할 일·일지·결정도 `[회사:이름]` 으로 합치고, 회사 칸은 그 회사 data 만 읽는다. 실행기는 그 칸의 env(`MARU_SPACE`·`MARU_DATA`·`CLAUDE_CONFIG_DIR`)로 뜬다. 결과 보고는 그 칸의 마루 채팅으로 간다(그 칸 마루가 없으면 앱이 들고 있다가 뜨면 보낸다).
- 캘린더는 `calendar` 입력으로만 참고 일정이 된다(R20, 그 예약의 칸으로 거름). 미리 알림은 이 요약의 입력이 아니다. 세션이 읽을 때는 칸별 목록(user-menu.md)을 따른다.

## 이력
- 2026-12-17: 할 일 추천 3단계. 목표 장부(`goals.txt`, 새벽 정리가 같은 호출에서 씀)와 엮기(R22), `followup` 항목과 시작=prompt 채우기(R23). 2단계의 「결과에 일정 글 없음」에 followup `event` 예외.
- 2026-12-17: 할 일 추천 2단계. `calendar` 입력(참고 일정, R20·R21), env 로만 넘김, 새 등록 기본값에 포함.
- 2026-12-17: 할 일 추천 1단계. 알림 항목에 「시작」·「맞지 않음」(R17~R19), 출처 이름, 채팅 보고의 번호와 안내 줄, 결과 항목의 `key`.
