# 앱 안 알림(토스트·모아 보기)
마루 앱이 알릴 일(작업의 답 끝남, 새 승인 대기, 새 기억, 예약 결과, 회고·정리의 실패·되돌림, 마루가 적은 결정)을 한 목록에 모은다. 앱이 앞에 있으면 창 오른쪽 위 토스트로, 뒤에 있으면 맥 알림으로 알리고, 지나간 알림은 머리줄 종 단추의 모아 보기에서 본다. 누르면 그 알림이 가리키는 곳으로 간다.

## 약속
- R1. 알림 목록은 하나다. 모아 보기는 승인함과 같은 `inboxView().notifications`(로그 알림 + 마루가 적은 결정 + 앱 알림)를 그린다. 앱 알림은 `<저장소>/data/notices.json` 에 최대 200개, 30일까지 남긴다.
- R2. 같은 일은 한 번만 알린다. 앱이 앞에 있으면(창이 보이고 포커스가 있고 화면이 잠기지 않음) 앱 안 토스트만, 아니면 맥 알림(Electron `Notification`)만 보낸다. 맥 알림을 누르면 창을 띄우고 토스트와 같은 곳으로 간다.
- R3. 작업의 답 알림은 안 읽음이 켜지는 순간(`trackUnread`)에만 만든다. 보고 있는 작업 공간(활성 + 창 포커스)에서는 생기지 않는다. 글은 세션 이름 + 답의 화면 블록 제목 + 첫 문장이다. 화면 블록이 없으면 첫 문장만 두 줄까지. 비밀처럼 보이는 글은 쓰지 않는다.
- R4. 누르면 가는 곳: 답 알림은 그 작업 공간(다른 칸이면 칸도 바뀐다), 승인 알림은 승인함의 그 항목(결정 후보는 승인함 위젯), 새 기억은 기억 보기의 그 기억, 예약 결과는 예약 상세, 그 밖의 로그 알림은 모아 보기.
- R5. 회고·새벽 정리 스크립트는 앱이 켜져 있으면(`app_alive`: `data/state/app.pid` 가 3분 안에 고쳐졌고 그 pid 가 살아 있음) 실패·되돌림 맥 알림을 직접 띄우지 않는다. 앱이 같은 일을 로그(`연속 실패 N회`, `되돌림`)에서 읽어 알린다. 앱이 꺼져 있으면 예전처럼 osascript 로 띄운다.
- R6. 승인함 위젯에는 승인 대기와 다가오는 알림만 남는다. 위젯 머리 배지는 승인 대기 수만 센다. 알림 목록은 모아 보기에만 있다.
- R7. 토스트는 오른쪽에서 밀려 들어와 6초(승인·답 기다림은 12초) 머문다. 마우스를 올리거나 포커스가 안에 있으면 멈춘다. 한 번에 3장까지, 넘치면 「N개 더」. 같은 작업 공간의 답 알림은 새것 하나로 합친다. 움직임 줄이기 설정에서는 움직이지 않는다.
- R8. 토스트로 띄우는 로그 알림은 `NOTICE_TOAST_CODES`(실패·되돌림·마루가 적은 결정)뿐이다. 실패는 종류(로그인·도구/기억 폴더·그 밖)를 나눠 터미널 명령 없는 문구로 알린다. 회고 완료·변경 없음 같은 조용한 알림은 모아 보기에만 있고 종 단추의 점을 켜지 않는다. 새 기억은 앱이 앞이면 기억 토스트(`#mem-toast`)가 같은 묶음에서 띄우고, 뒤면 맥 알림을 보낸다.
- R12. 앱을 켜기 전에 생긴 로그와 켠 뒤 1분 안에 보이는 승인 대기는 알리지 않는다(기준만 잡는다). 같은 작업 공간의 답 알림이 90초 안에 다시 오면 앞의 것을 바꾸고 맥 알림을 다시 울리지 않는다.
- R9. 종 단추의 주황 점(`--or`)은 할 일이 있는 새 알림이나 승인 대기가 있을 때 켜진다. 모아 보기를 열면 본 것으로 적는다(`inbox:mark-seen`, 기준 파일은 `data/inbox-seen.json`).
- R10. 「모두 지우기」는 그 시각 앞의 알림을 목록에서 뺀다(`cleared`). 승인 대기는 처리할 때까지 남는다.
- R11. 알림 글은 모두 `textContent` 로 그린다. 파일·IPC 에서 온 알림은 `validNotice` 를 지나야 쓴다. 대상은 `noticeTarget` 으로 다시 검사한다.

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
| notice-go | app/renderer/renderer-notices.js | `async function ntGo(` | 누르면 갈 곳 |
| notice-app-alive | scripts/lib.sh | `app_alive() {` | 스크립트가 앱이 켜져 있는지 보기 |

## 파일과 데이터
- `<저장소>/data/notices.json`: `{ version:1, cleared, items:[{ id, at, kind:'turn'|'mem'|'sched', space, name, l1, l2, target, ws?, wait?, breed?, n?, ok? }] }`.
- `<저장소>/data/state/app.pid`: 앱 pid(1분마다 다시 쓴다, 끝날 때 지운다).
- IPC: `notice:toast`(main→렌더러), `notice:go`(main→렌더러), `notice:clear`(렌더러→main). 본 것 표시는 `inbox:mark-seen` 을 같이 쓴다.
- 로그 코드: `연속 실패 N회(<누구> <종류>)` 줄 → `reflect.fail`·`failAuth`·`failEnv`, `dream.*` 같은 셋.

## 시험
- `app/tests/notices.js`: 모양 검사·정리·두 줄 뽑기·새것 비교·경로 고르기·글 만들기·묶기, 연결(IPC·script 태그·승인함 배지) 확인.
- `scripts/test-notices.sh`: `app_alive` 가 낡은 표지·죽은 pid 를 꺼진 것으로 본다.
- 시험이 못 보는 것: 실제 맥 알림 표시와 클릭(맥에서 확인), 토스트 움직임.

## 이력
- 2026-12-17 기획·디자인 판정(시안 `/mnt/project-files/in-app-notify/`), 12-21 사용자 「추천안대로 구현」.
