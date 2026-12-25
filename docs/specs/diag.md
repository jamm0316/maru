# 앱 오류 기록과 진단 파일
앱에서 난 오류를 맥 안에 짧게 적어 두고, 사용자가 원할 때 읽어 본 뒤 파일 하나로 저장하게 한다. 대화와 기억은 어디에도 넣지 않는다.

## 약속
- R1. 기록은 맥에만 둔다. 앱은 기록과 진단 파일을 어디로도 보내지 않는다. 밖으로 나가는 길은 사용자가 저장한 파일을 직접 건네는 것뿐이다.
- R2. 적는 것: 앱 시작·끝(`start`·`end`), 지난번에 정상으로 끝나지 않음(`unclean`), 메인 프로세스 오류(`main`·`promise`), 화면 오류(`page`·`page-promise`), 화면이 꺼짐·멈춤(`page-gone`·`page-dead`·`page-hang`), 보조 프로세스가 꺼짐(`helper-gone`).
- R3. 오류 글은 `L.diagScrub` 을 거친 뒤에만 적는다. 엔진과 시스템이 만드는 아는 모양(`DIAG_SAFE`)에 맞는 앞부분만 남기고, 나머지와 모르는 글은 「…」로 바꾼다. JSON 해석 오류와 `Command failed` 는 고정 글로 바꾼다. 스택은 함수 이름과 앱 파일 이름·줄 번호 6개까지만 적는다(폴더와 오류 글 부분은 버린다).
- R4. 기록 파일은 512KB 를 넘으면 `.1` 로 한 번 민다. 같은 오류는 한 시간에 3번, 모두 합쳐 200번까지만 적는다. 쓰지 못해도 앱을 막지 않는다. 시험 실행(`MARU_APP_SMOKE`, 패키징 안 된 앱의 `MARU_APP_UI`·`TALK`·`FX`)에서는 적지 않는다.
- R5. 설정 「고급」의 「진단 파일」 줄에서 「내용 보기」를 누르면 저장될 글을 그대로 보인다. 저장하는 글은 본 글과 같다. 저장할 곳은 저장 창에서 사용자가 고르고, 저장한 뒤 Finder 에서 보여 준다.
- R6. 진단 파일에 넣는 것은 다섯 가지다: 앱과 맥의 판, 메모리와 CPU, 작업 공간 수, 설정 창의 상태(이름과 `ok`·`need`·`unknown`), 앱 기록 새것부터 500줄. 회사 이름, 작업 공간 이름, 폴더, `read-send.log` 처럼 대화가 섞일 수 있는 다른 기록은 넣지 않는다.
- R7. 화면이 1분에 3번 넘게 꺼지면 다시 불러오기를 멈추고 안내 창을 띄운다: 「화면 다시 열기」, 「진단 파일 저장…」, 「나중에」. 「나중에」를 고르면 창을 다시 열 때 또 묻는다. 세션은 그대로 돈다.
- R8. 기록은 다른 조각보다 먼저 켜진다. 켜지는 도중의 오류도 남기고, 오류 창을 띄우는 Electron 의 원래 동작은 바꾸지 않는다(`uncaughtExceptionMonitor`).

## 흐름
1. `app/main.js` 가 `main/diag.js` 를 맨 먼저 읽어 들인다. 이 조각은 `lib/diag.js` 하나에만 기댄다.
2. 오류가 나면 `diagEntry` 가 한 줄로 만들고 `diagGate` 가 되풀이를 거른다.
3. 화면 오류는 `renderer-core.js` 가 `diag:err` 로 보내고, 거르는 일은 메인이 한다.
4. 앱이 준비되면 지난 기록의 마지막 표지를 보고 `unclean` 을 적은 뒤 `start` 를 적는다. 끝날 때 `end` 를 적는다.
5. 설정에서 `diag:preview` 로 글과 번호를 받고, `diag:save` 는 그 번호의 글만 저장한다.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| diag-scrub | app/lib/diag.js | `function diagScrub(msg)` | 오류 글에서 아는 모양만 남긴다 |
| diag-text | app/lib/diag.js | `function diagText(d, tr)` | 진단 파일의 글을 짠다 |
| diag-note | app/main/diag.js | `function note(kind, err, extra)` | 기록 한 줄을 쓴다 |

## 파일과 데이터
- `<userData>/logs/app-errors.log`(0600, 폴더 0700), `app-errors.log.1`. 한 줄에 JSON 하나. 칸(개인·회사)과 상관없는 앱의 기록이라 `data/` 에 두지 않는다.
- IPC: `diag:err`, `diag:preview`, `diag:save`. 폰에서는 부를 수 없다(`mobile.md` 허용 목록에 없다).
- 시험 전용: `MARU_APP_UI=setdiag` 는 지어낸 기록으로 미리 보기를 편다.

## 시험
- `cd app && node test.js`: `tests/diag.js` 가 가리기, 스택, 되풀이 거르기, 비정상 종료 판정, 진단 글을 확인한다. `tests/diag-run.js` 는 electron 을 대역으로 바꾸고 실제로 파일에 적히는지, 켜지다 난 오류가 남는지 본다.
- 시험이 못 보는 것: 맥에서 실제로 화면이 꺼졌을 때의 안내 창, 저장 창과 Finder.
