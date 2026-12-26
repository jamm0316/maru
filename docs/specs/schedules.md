# 예약 실행(공고 수집)
정한 시각에 앱이 실행기를 돌려 공개 채용 페이지를 받는다. 도구 없는 모델이 새 공고의 적합도를 판정하고, 앱 화면이 결과를 보인다.
예약의 다른 종류인 아침 요약(`kind: "brief"`)은 [brief.md](brief.md)에 따로 적는다. 아래 R2·R9~R18 과 흐름 2~5·9 는 두 종류에 같다.
세 번째 종류인 익힌 절차 알림(`kind: "routine"`)은 [skill-learn.md](skill-learn.md) R71~R80 에 적는다. 앱의 「맡기기」만 확인 창에 올리고(`maru schedule add` 는 거부), 실행기 없이 기록과 앱 알림만 한다.

## 약속
- R1. 예약은 확인 창의 「등록」 또는 사용자가 연 편집 창의 저장으로만 생기거나 바뀐다. `maru schedule add` 는 요청 파일만 쓴다.
- R2. 앱은 승인 해시가 같은 정의만 돌린다. 해시는 파일 항목 전체(`enabled` 제외)의 sha256 이다. 다르거나 id 가 겹치면 「확인 필요」다.
- R3. 실행기는 https 만 받는다. 허용 호스트와 포트는 그 예약의 `sources` 주소의 것이다. 리다이렉트마다 다시 검사한다.
- R4. 실행기는 사설·루프백으로 풀리는 호스트를 거부하고, 검사한 IP 로만 접속한다.
- R5. robots.txt 의 `*`·`Maru`·`ClaudeBot`·`anthropic-ai` 묶음 중 하나라도 막으면 받지 않는다. 4xx 는 허용, 5xx·연결 실패는 막음이다.
- R6. 한도: 요청당 15초·2MB, 하루 호스트당 40요청, 하루 실행 30건(모든 예약 합), 실행 5분, 판정 60건, 상세 30건, 본문 1500자.
- R7. 모델은 도구·MCP·설정 없이 빈 임시 폴더에서 돈다. 입력은 번호·회사·제목·본문·판정 기준이고 주소는 주지 않는다. 링크와 회사명은 실행기가 번호로 붙인다.
- R8. 판정을 저장한 링크만 `seen.txt` 에 넣는다.
- R9. 예정 시각에서 2분 안이면 실행하고, 지났으면 `missed` 만 기록한다(한 번에 최근 50건). 멈춤·꺼짐·확인 필요 동안은 기록하지 않는다.
- R10. 동시 실행은 1건이다. 같은 예약이 돌거나 기다리면 `skipped` 다.
- R11. 화면은 바깥 글을 `textContent` 로만 그린다. 링크는 main 이 그 예약의 링크·결과 주소인지 다시 확인하고 https 만 연다.
- R12. 렌더러의 id 는 `[a-z0-9-]{1,32}` 만 받는다.
- R13. 정의 상한: 예약 10, 시각 1~3, `sources` 1~8, `links` 0~8, 제목 60자, 회사 40자, `match` 100자, 기준 2000자, 주소 500자.
- R14. 확인 창은 하위 세션 확인과 한 칸을 같이 쓴다. 떠 있는 종류는 다른 종류가 밀어내지 않는다. 비면 하위 세션 확인이 먼저다.
- R15. 확인 창이 열리거나 내용이 바뀌면 1초 동안 승인 단추가 잠긴다.
- R16. 앱은 승인 해시를 확인한 항목을 `MARU_SCHEDULE_DEF` 로 실행기에 넘긴다.
- R17. 편집 창에서 사용자가 누른 「변경사항 저장」은 승인이다(「확인 필요」 예약도 같다). 확인 창 없이 정의와 승인 해시를 쓴다. 검사는 등록과 같은 정의 검사를 main 에서 다시 돌리고(렌더러 값은 믿지 않는다), 실패하면 쓰지 않고 칸 경로와 까닭을 돌려준다. id·`kind` 는 바뀌지 않고 `created` 는 유지한다. 돌고 있는 실행은 그대로 끝나고 다음 실행부터 새 정의를 쓴다. 저장 뒤 타이머 커서는 지금 시각이다.
- R18. 삭제는 앱 안 확인 한 번 뒤에만 한다. 빠진 정의는 `data/schedule-runs/.trash/<id>-<YYYYMMDDTHHMMSSZ>-<ms>.json` 에 남기고(영구 삭제 아님), 실행 기록 폴더는 지우지 않는다. 승인 해시에서 그 id 를 지우고 대기열에서 뺀다. 돌고 있는 실행은 끝나게 둔다. 편집 저장 때 같은 id 로 겹쳐 있던 뒤쪽 항목도 여기에 남긴다. 해시를 먼저 바꾸고 정의를 쓴다(정의 쓰기가 실패하면 「확인 필요」로 남아 돌지 않는다). 편집 창은 주소를 punycode 로 보이고, 승인 뒤 파일이 바뀐 정의를 열면 그 사실을 알린다.
- R19. `days` 는 `"daily"`·`"weekdays"`·고른 요일의 정수 배열(0=일 … 6=토, 1~7개, 겹침 없음) 중 하나다. 배열은 오름차순으로 맞추고, 일곱 요일 전부는 `"daily"`, 월~금은 `"weekdays"` 로 바꿔 저장한다. 편집 창은 「평일마다·매일」 단추와 월~일 요일 단추를 함께 보이고, 요일을 하나도 고르지 않으면 저장하지 않는다(`days:empty`). 아침 요약(brief)도 같다.
- R20. 모든 예약의 마지막은 채팅 보고다(사용자 결정 2026-12-16). 예외: routine 은 실행이 없으므로 앱 알림으로만 알린다(보고 폴더에 쓰지 않아 자동 깨움이 모델 턴을 열지 않는다, skill-learn R76). 실행기를 띄운 실행과 앱이 실패를 기록한 실행이 끝나면, 앱이 가장 새 기록을 보고 글(`schedReportText`)로 만들어 마루 작업 공간의 보고 폴더(`state/app/reports/<작업 공간 id>/<ms>-sched-<예약 id>.json`)에 쓴다. 보고에는 `sched: { title, mac }` 이 붙고, mac 은 그 마루 pty 의 `MARU_REQ_KEY` 로 `HMAC("S"·from·at·sha256(text))` 이다. 마루 pty 가 새 키로 다시 뜨면 앱이 아직 안 읽은 예약 보고를 새 키로 다시 서명한다. 마루의 보고 읽기(`child.py reports-read`)는 서명이 맞는 것만 「예약 결과 · 제목」으로 받고, 자동 깨움(child R26)이 마루의 턴을 열어 채팅으로 전하게 한다. 공고는 가장 최근 실행의 새 공고 중 맞지않음을 뺀 것을 등급순으로 링크와 함께(8건까지), 아침 요약은 알릴 것(8건까지)과 보류 수, 실패는 상태와 까닭을 적는다. 놓침은 한 번의 판정에서 예약마다 한 보고로 묶는다. 대기열에서 겹쳐 건너뛴 실행은 보고하지 않는다. 보낼 곳은 지금 보는 작업 공간(하위 세션이면 그 부모)이 키가 있는 마루면 그것, 아니면 사이드바 순서의 첫 마루다. 없으면 앱이 20건까지 들고 있다가 다음 타이머(1분)에 보낸다(앱을 끄면 사라지고, 결과는 예약 화면에 남는다). macOS 알림은 쓰지 않는다. 마루의 보고 읽기는 예약 결과가 사용자의 다른 메시지에 붙어 들어가도 답의 맨 앞에 먼저 전하게 안내한다. 예약 상세의 머리 줄에 채팅 보고 상태(`schedReportChat`)를 보인다: 「<작업 공간> 채팅에 전함 <시각>」(보고가 read/ 로 옮겨짐, 시각은 옮긴 때), 「<작업 공간> 채팅에 전달 대기」, 「채팅 보고 대기: 마루가 켜지면 보냄」(앱이 들고 있음). 가장 새 실행보다 1분 넘게 오래된 보고는 보이지 않는다. 「성공」은 실행 결과만 뜻한다.

## 흐름
1. `maru schedule add` 가 표준입력 JSON 을 검사해 요청 폴더에 쓴다.
2. 창이 보이는 앱이 요청을 하나씩 가져가 다시 검사하고 확인 창을 띄운다. 창은 10분 뒤 취소된다. 24시간이 넘은 요청은 버린다.
3. 「등록」이면 `schedules.json` 과 승인 해시를 쓴다. 같은 id 는 바꾼다.
4. 앱이 60초마다, 그리고 잠자기에서 깰 때 예정 시각을 판정해 대기열에 넣는다.
5. 앱이 `scripts/schedule_run.py <id>` 를 띄운다. 5분 30초를 넘기면 프로세스 그룹을 끝내고 `timeout` 을 쓴다.
6. 실행기가 `sources` 를 받는다. `lever` 는 공고 JSON, `html` 은 목록의 링크, `sitemap` 은 사이트맵의 주소다. `match` 가 든 링크만 남긴다.
7. 처음 보는 링크를 `sources` 사이에서 번갈아 고른다. `html`·`sitemap` 은 상세를 받는다.
8. 모델이 등급(상·중·하·맞지않음)과 근거 2줄을 낸다. 모양이 다르면 `judge_failed` 다.
9. 실행기가 결과 파일을 쓴다. 놓침·건너뜀·시간 초과, 그리고 기록 없이 실패한 실행은 앱이 같은 형식으로 쓴다.
10. 앱이 결과를 마루 채팅으로 보고한다(R20).
11. 화면이 결과를 주소로 합쳐 보인다. 「●」는 가장 최근 `ok` 실행의 새 항목이다. 상세를 열면 읽음이 된다.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| sched-approval-hash | app/lib/schedules.js | `function schedHash(raw) {` | 승인 해시 |
| sched-days | app/lib/schedules.js | `function schedDays(v) {` | 도는 요일 검사와 정규화(순수). 날짜별 판정은 `schedDayList` |
| sched-plan-tick | app/lib/schedules.js | `function schedPlanTick(list, cursors, nowMs) {` | 실행·놓침 판정(순수) |
| sched-enqueue | app/lib/schedules.js | `function schedEnqueue(q, job) {` | 겹침 건너뜀과 대기열 순서(순수) |
| sched-tick | app/main/schedules.js | `function tick() {` | 타이머 판정을 실행과 기록으로 옮긴다 |
| sched-report-text | app/lib/schedules.js | `function schedReportText(def, run, lang, missed) {` | 실행 결과를 채팅 보고 글로 만든다(R20) |
| sched-register | app/main/schedules.js | `function register(def) {` | 「등록」 때 정의와 해시를 쓴다 |
| sched-update | app/main/schedules.js | `function update(id, input) {` | 편집 창 저장(승인)과 삭제(`remove`)를 파일·해시에 쓴다 |
| sched-edit-check | app/lib/schedules.js | `function schedEditCheck(id, input, created) {` | 편집 값 검사와 칸 경로 오류(순수). 저장·삭제 계획은 `schedEditSave`·`schedDeletePlan` |
| sched-run | scripts/schedule_run.py | `def run(sid):` | 한 번 실행 전체 |
| sched-fetch | scripts/schedule_run.py | `def get(self, url):` | 검사하며 받기 |
| sched-robots | scripts/schedule_run.py | `def allows(self, target):` | robots.txt 판정 |
| sched-judge | scripts/schedule_run.py | `def judge(criteria, items, timeout):` | 모델 호출 |

## 파일과 데이터
- `data/schedules.json`: `{version:1, paused, schedules:[{id,title,kind:"jobs",enabled,days:"daily"|"weekdays"|[0..6],times,criteria,sources:[{company,type,url,match?}],links:[{company,url}],created}]}`. 깨졌으면 앱은 덮어쓰지 않는다. `links` 는 받지 않고 「직접 확인」 링크로만 보인다.
- `data/schedule-runs/<id>/<YYYYMMDDTHHMMSSZ>[-n].json`: `{status,due,started,ended,pending,items:[{company,title,url,grade,reasons,new}],errors}`. 최근 50건만 남긴다. `status` 는 `ok`·`timeout`·`missed`·`skipped`·`blocked`·`fetch_failed`·`judge_failed`.
- 같은 폴더의 `seen.txt`(실행기), `feedback.json`(앱, 「맞지 않음」).
- `data/schedule-runs/.lock`, `.usage.json`: 실행기 잠금과 하루 사용량.
- `data/state/app/schedule-requests/<ms>-<8hex>.json`: 등록 요청(32KB 이하, 서명 없음).
- 앱 사용자 데이터 폴더: `schedule-approved.json`(승인 해시), `schedule-state.json`(타이머 커서, 읽은 시각).
- 실행기 끝 코드: 0 ok, 2 정의 오류, 3 fetch_failed, 4 blocked, 5 judge_failed, 6 skipped, 124 timeout.
- 환경 변수: `MARU_SCHEDULE_DUE`, `MARU_SCHEDULE_DEF`(있으면 실행기가 파일 대신 이 정의를 쓴다), `MARU_CLAUDE_BIN`, `MARU_DATA`, `MARU_LANG`. 시험 전용 `MARU_SCHEDULE_ALLOW_LOCAL=1` 은 `http://127.0.0.1` 만 허용한다.
- 명령: `maru schedule add|list|help`.
- `data/schedule-runs/.trash/<id>-<YYYYMMDDTHHMMSSZ>-<ms>.json`: 삭제한 정의(같은 id 가 겹쳐 있었으면 배열).
- IPC: `schedules:get`, `schedules:detail`, `schedules:set-paused`, `schedules:set-enabled`, `schedules:not-fit`, `schedules:brief-act`(아침 요약 「시작」·「맞지 않음」, brief.md R18·R19), `schedules:open`, `schedules:answer`, `schedules:edit-get`, `schedules:update`, `schedules:delete`. main 이 보내는 알림은 `schedules:changed`, `schedules:note`.
- 화면: 왼쪽 열 「예약」 카드(예약이 없으면 숨김), 가운데 상세(「편집」 단추), 편집 창, 카드 머리의 「예약 실행」 스위치(끄면 모두 멈춘다. 저장값은 `paused`).

## 시험
- `bash scripts/test-schedule.sh`: 실행기의 받기·robots·한도·판정 검사·결과 파일. 임시 폴더, 127.0.0.1, 가짜 `claude` 만 쓴다.
- `cd app && node test.js`(`app/tests/schedules.js`): 정의 검사, 승인 해시, 시각·놓침 계산, 대기열, 실행 기록, 결과 합치기, CLI, 채팅 보고 글·서명·보낼 곳(R20). `bash scripts/test-child.sh`: 서명이 맞는 예약 보고만 「예약 결과」로 읽힘(R20).
- 화면: `MARU_APP_UI=schedcard|sched|schedconsent|schededit|schededit-err` 는 지어낸 예약을 그린다. `schededit` 은 상세 위에 편집 창을 열고, `schededit-err` 는 제목을 비우고 http 주소를 넣어 저장해 본 오류 표시를 그린다. 편집·삭제는 메모리 안에서만 흉내 난다.
- 시험이 못 보는 것: 앱 타이머에서 실제 실행기·실제 `claude` 까지의 끝, 실제 채용 페이지의 모양.

## 알려진 한계
- 앱이 켜져 있을 때만 돈다. 놓친 시각은 따라잡지 않는다.
- `sitemap` 은 색인 사이트맵을 읽지 않는다.

## 칸(space)
- 아침 요약 정의에만 선택 키 `space`(`me` | `company/<slug>`)가 있다. `me` 는 키를 두지 않아 옛 항목의 승인 해시가 그대로다. 공고 수집은 `space` 를 받지 않는다(me 고정). 편집으로 칸은 바뀌지 않는다.
- 실행: `envForSpace(space)` 의 env 로 실행기를 띄우고(회사를 못 찾으면 `blocked`, 개인 계정으로 돌리지 않는다), 실행 기록은 그 칸 data 의 `schedule-runs` 에 쌓여 앱이 거기서 읽는다. `schedules.json`·승인 해시는 개인 쪽 하나.
- 보고: `schedReportTarget(…, space)` 는 그 칸의 마루 작업 공간만 고른다.

## 이력
없음.
