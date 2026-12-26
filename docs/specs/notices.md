# 앱 안 알림(토스트·모아 보기)
마루 앱이 알릴 일(작업의 답 끝남, 새 승인 대기, 새 기억, 예약 결과, 회고·정리의 실패·되돌림, 마루가 적은 결정)을 한 목록에 모은다. 앱이 앞에 있으면 창 오른쪽 위 토스트로, 뒤에 있으면 맥 알림으로 알리고, 지나간 알림은 머리줄 종 단추의 모아 보기에서 본다. 누르면 그 알림이 가리키는 곳으로 간다.

## 약속
- R1. 알림 목록은 하나다. 모아 보기는 승인함과 같은 `inboxView().notifications`(로그 알림 + 마루가 적은 결정 + 앱 알림)를 그린다. 앱 알림은 `<저장소>/data/notices.json` 에 최대 200개, 30일까지 남긴다.
- R2. 같은 일은 한 번만 알린다. 앱이 앞에 있으면(창이 보이고 포커스가 있고 화면이 잠기지 않음) 앱 안 토스트만, 아니면 맥 알림(Electron `Notification`)만 보낸다. 맥 알림을 누르면 창을 띄우고 토스트와 같은 곳으로 간다.
- R3. 작업의 답 알림은 안 읽음이 켜지는 순간(`trackUnread`)에만 만든다. 보고 있는 작업 공간(활성 + 창 포커스)에서는 생기지 않는다. 글은 세션 이름 + 답의 화면 블록 제목 + 첫 문장이다. 화면 블록이 없으면 첫 문장만 두 줄까지. 비밀처럼 보이는 글은 쓰지 않는다.
- R4. 누르면 가는 곳: 답 알림은 그 작업 공간(다른 칸이면 칸도 바뀐다), 승인 알림은 승인함의 그 항목(결정 후보는 승인함 위젯), 새 기억은 기억 보기의 그 기억, 예약 결과는 예약 상세, 마루 리캡은 그 칸의 리캡 창(recap.md R17), 그 밖의 로그 알림은 모아 보기.
- R5. 회고·새벽 정리 스크립트는 앱이 켜져 있으면(`app_alive`: `data/state/app.pid` 가 3분 안에 고쳐졌고 그 pid 가 살아 있음) 실패·되돌림 맥 알림을 직접 띄우지 않는다. 앱이 같은 일을 로그(`연속 실패 N회`, `되돌림`, `이력 저장 실패`)에서 읽어 알린다. 앱이 꺼져 있으면 예전처럼 osascript 로 띄운다.
- R6. 승인함 위젯에는 승인 대기와 다가오는 알림만 남는다. 위젯 머리 배지는 승인 대기 수만 센다. 알림 목록은 모아 보기에만 있다.
- R7. 토스트는 오른쪽에서 밀려 들어와 6초(승인·답 기다림은 12초) 머문다. 마우스를 올리거나 포커스가 안에 있으면 멈춘다. 한 번에 3장까지, 넘치면 「N개 더」. 같은 작업 공간의 답 알림은 새것 하나로 합친다. 움직임 줄이기 설정에서는 움직이지 않는다.
- R8. 토스트·맥 알림으로 띄우는 것은 R13 의 「알림」 단계인 종류뿐이다(기본: 실패·되돌림은 띄우고, 마루가 적은 결정·새 기억은 목록만). 실패는 종류(로그인·도구/기억 폴더·그 밖)를 나눠 터미널 명령 없는 문구로 알린다. 회고 완료·변경 없음 같은 조용한 알림은 모아 보기에만 있고 종 단추의 점을 켜지 않는다. 새 기억은 앱이 앞이면 기억 토스트(`#mem-toast`, 기억 기능의 것이라 종류 설정과 상관없다)가 같은 묶음에서 띄우고, 뒤면 새 기억 종류가 「알림」일 때만 맥 알림을 보낸다.
- R12. 앱을 켜기 전에 생긴 로그와 켠 뒤 1분 안에 보이는 승인 대기는 알리지 않는다(기준만 잡는다). 같은 작업 공간의 답 알림이 90초 안에 다시 오면 앞의 것을 바꾸고 맥 알림을 다시 울리지 않는다.
- R9. 종 단추의 주황 점(`--or`)은 「알림」 종류(R13)의 새 알림이나 승인 대기(승인이 「알림」일 때)가 있을 때 켜진다. 승인을 「목록만」으로 낮추면 승인 대기는 「전체」 탭에만 보인다. 모아 보기를 열면 본 것으로 적는다(`inbox:mark-seen`, 기준 파일은 `data/inbox-seen.json`).
- R10. 「모두 지우기」는 그 시각 앞의 알림을 목록에서 뺀다(`cleared`). 승인 대기는 처리할 때까지 남는다.
- R13. 알림은 나와의 관계 순으로 일곱 종류다(`noticeClass`): 답 기다림(`wait`), 승인(`appr`), 실패(`fail`, 예약 실패·회고·정리 실패·되돌림), 내가 시킨 일 끝남(`mine`), 진행 소식(`prog`), 새 기억·마루가 적은 결정(`mem`), 뒤에서 한 일 끝남(`bg`, 예약 성공·회고 완료). 종류마다 알림(`on`: 토스트·맥 알림·종 점·「나에게 필요한 것」) / 목록만(`list`: 「전체」에만) / 끄기(`off`: 남기지 않고 목록에서도 뺀다)를 고른다. 기본은 앞의 넷 on, 뒤의 셋 list. 앞의 넷은 끌 수 없다(`noticePrefs` 가 list 로 낮춘다). 설정은 `notices.json` 의 `prefs` 에 둔다.
- R14. 답 알림의 종류(`noticeTurnClass`): 답 기다림이면 wait. 하위 세션은 사람이 앱에서 보낸 글(`w.userSentAt`)로 시작한 턴만 mine, 나머지는 prog(마루가 전할 때 알린다). 그 밖의 작업 공간은 이 턴에서 하위 세션을 열거나 이어 지시를 보냈으면(`openLog`·하위의 `tellLog`) prog(「~세션에 넘겼어요」), 하위 세션 보고·깨움·뒤 작업 알림으로 시작했고 아직 일하는 하위 세션이 있으면 prog, 아니면 mine. 종류가 없는 옛 알림은 답 기다림만 wait, 나머지 prog.
- R15. 모아 보기는 열 때마다 「나에게 필요한 것」(on 종류) 탭으로 연다. 「전체」에서 목록만 종류는 한 줄짜리 작은 줄로 그린다. 「나에게 필요한 것」 바닥에 조용한 알림 수와 「전체 보기」를 둔다. 톱니는 패널 안에서 종류별 설정 화면을 연다. 세션 줄 안 읽음 표시(`trackUnread`)는 종류와 상관없이 그대로다.
- R16. 세션별 알림 설정(작업 공간 메뉴 「알림」): 기본 설정 따르기 / 답 기다림만 알림(need) / 답이 끝날 때마다 알림(all) / 목록만(list) / 1시간 동안 끄기(mute, 지금부터 1시간 목록만). 그 세션의 답 알림을 만들 때 단계(`wsLv`: on|list)를 알림에 찍고(`noticeWsLevel`), 그 뒤로는 그 값을 따른다(나중에 설정을 바꿔도 지난 알림은 그대로). 설정은 `notices.json` 의 `wsPrefs`(세션 id → { m, until? }, 200개까지)에 두고, 끝난 mute 는 읽을 때 버린다. 설정이 있는 세션은 목록 이름 옆에 작은 표시(알림 줄임·모두 알림·알림 끔·1시간 끔)를 단다.
- R17. 모아 보기 거르기 칩: 칸·세션·종류(`noticeFilter`). 고를 것은 지금 목록에 있는 칸·세션(최근 30개)만이고(`noticeFilterOpts`), 패널을 열 때마다 모두로 돌아간다. 칸이 없는 알림(로그·결정)은 개인 칸으로 본다. 칸·세션으로 거르면 승인 대기는 보이지 않는다(종류를 승인으로 고르면 보인다). 설정 화면에서는 칩을 숨긴다.
- R18. 시험이 일부러 만든 실패는 맥 알림으로 새지 않는다. 자료 폴더나 상태 폴더가 임시 폴더(`/tmp`, `/var/folders`, `TMPDIR`)이면 스크립트는 진짜 `/usr/bin/osascript` 를 부르지 않는다(`notify_allowed`). 시험이 둔 가짜 osascript 는 부르고, 실제 자료 폴더의 알림은 그대로 띄운다. 시험마다 따로 끄지 않는다.
- R11. 알림 글은 모두 `textContent` 로 그린다. 파일·IPC 에서 온 알림은 `validNotice` 를 지나야 쓴다. 대상은 `noticeTarget` 으로 다시 검사한다.

- R19. 익힌 절차(skill-learn R62·R63): 앱은 칸마다 `state/maru-skills.json` 을 30초에 한 번 읽어, 7일 안에 설치한 절차와 바로 설치를 끈 일을 한 번씩 알린다(사용자가 승인함에서 설치한 `approved` 항목은 알리지 않는다)(종류 `mine`, id 는 칸·이름·만든 시각의 해시). 「보기」(알림을 누른 것 포함)는 그 칸으로 옮겨 설정 「익힌 일」을 그 절차를 편 채로 연다(skill-learn R69). 「되돌리기」는 확인 창 뒤 main 이 `skill-learn.py revert` 를 뒤에서 부른다. 되돌린 알림에는 단추가 없다. 렌더러는 칸과 이름만 주고 main 이 상태 파일과 대조한다.
- R20. 「때 맞춰 꺼내 주기」를 켠 칸만, 하루 1건 「…일은 월요일마다 하시던데, 월요일 아침에 꺼내 둘까요?」를 올린다(skill-learn R73, `kind:'skill'`, `ask`·`dow`). 단추는 「보기」뿐이고 답하거나 끄면 목록에서 뺀다.

## 흐름
1. 사건: `workspaces.js trackUnread` → `notices.turnEnded`, `inbox-setup.js memWatch` → `notices.memAdded`, `notices.schedTick`(10초)이 예약의 마지막 실행 시각을 비교한다.
2. `push` 가 `notices.json` 에 적고, 토스트로 띄울 것은 `deliver` 로 보낸다.
3. `notices.tick`(2초)이 승인 대기 목록과 로그 알림을 이전과 비교해 새것을 `deliver` 한다(처음 한 번은 기준만).
4. `deliver` 는 `noticeRoute` 로 `notice:toast`(렌더러) 또는 맥 알림을 고른다.
5. 렌더러 `ntToast` 가 카드를 쌓고, `ntGo` 가 누른 곳으로 간다. 맥 알림의 클릭은 `notice:go` 로 같은 `ntGo` 를 부른다.
6. 1초 폴링의 `ntSync` 가 종 단추의 점과 열려 있는 모아 보기를 고친다.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| notice-valid | app/lib/notices.js | `function validNotice(` | 앱 알림 한 건의 모양 검사 |
| notice-text | app/lib/notices.js | `function noticeText(` | 머리·두 줄·단추 글과 갈 곳 |
| notice-turn | app/main/notices.js | `function turnEnded(` | 답 알림 만들기 |
| notice-class | app/lib/notices.js | `function noticeClass(` | 알림 종류(R13) |
| notice-go | app/renderer/renderer-notices.js | `async function ntGo(` | 누르면 갈 곳 |
| notice-app-alive | scripts/lib.sh | `app_alive() {` | 스크립트가 앱이 켜져 있는지 보기 |
| notice-test-mute | scripts/lib.sh | `notify_allowed() {` | 시험의 가짜 실패가 맥 알림으로 새지 않게 하기(R18) |

## 파일과 데이터
- `<저장소>/data/notices.json`: `{ version:1, cleared, items:[{ id, at, kind:'turn'|'mem'|'sched'|'recap'|'skill', off?, undone?, space, name, l1, l2, target, ws?, wait?, cls?, breed?, n?, ok?, ask? }], prefs:{ wait, appr, fail, mine, prog, mem, bg }, wsPrefs:{ <세션 id>: { m:'need'|'all'|'list'|'mute', until? } } }`.
- `<저장소>/data/state/app.pid`: 앱 pid(1분마다 다시 쓴다, 끝날 때 지운다).
- IPC: `notice:toast`(main→렌더러), `notice:go`(main→렌더러), `notice:clear`(렌더러→main), `notice:prefs`(렌더러→main, 종류·단계 또는 'reset'), `notice:ws-prefs`(렌더러→main, 세션 id·default|need|all|list|mute), `notice:skill`(렌더러→main, revert·칸·이름, R19). 본 것 표시는 `inbox:mark-seen` 을 같이 쓴다.
- 로그 코드: `연속 실패 N회(<누구> <종류>)` 줄 → `reflect.fail`·`failAuth`·`failEnv`, `dream.*` 같은 셋.

## 시험
- `app/tests/notices.js`: 모양 검사·정리·두 줄 뽑기·새것 비교·경로 고르기·글 만들기·묶기, 연결(IPC·script 태그·승인함 배지) 확인.
- `scripts/test-notices.sh`: `app_alive` 가 낡은 표지·죽은 pid 를 꺼진 것으로 본다. 임시 자료 폴더에서는 진짜 osascript 를 부르지 않고 실제 자리에서는 부른다(R18).
- 시험이 못 보는 것: 실제 맥 알림 표시와 클릭(맥에서 확인), 토스트 움직임.

## 이력
- 2026-12-17 기획·디자인 판정(시안 `/mnt/project-files/in-app-notify/`), 12-21 사용자 「추천안대로 구현」.
- 2026-12-21 사용자: 하위 세션 중간 보고까지 다 쌓인다, 필요한 것만 받게. 기획·디자인 판정(시안 `/mnt/project-files/notify-filter/`) 뒤 「A안 1단계」 선택 → R13~R15.
- 2026-12-21 사용자 「2단계로 이어서」 → R16(세션별 알림·1시간 끄기)·R17(칸·세션·종류 거르기).
- 2026-12-24 사용자가 「회고를 건너뜁니다」·「되돌려졌습니다」 알림을 실제 오류로 오해했다. `test-memmeta.sh` 의 가짜 실패가 샌 것이었다 → R18.
