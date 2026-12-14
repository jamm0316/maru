# 사용자 위젯(말로 만드는 위젯) 1차
사용자가 「~ 보여 주는 위젯 만들어 줘」라고 하면 에이전트가 위젯 꾸러미를 제안 폴더에 쓴다. 사용자는 앱의 「알림과 승인함」에서 미리 보고 승인한다. 승인한 위젯은 칩 선반에 붙는다. 데이터는 앱(main)이 읽고, 갱신할 때 모델을 부르지 않는다.

## 약속
- R1. 꾸러미는 `<id>/widget.json` 과 `<id>/index.html` 두 파일뿐이다. id 는 `u-` 로 시작하는 소문자·숫자·하이픈이고 40자 안이다. 폴더 이름과 `widget.json` 의 id 가 같다. 크기 상한은 widget.json 8KB, index.html 48KB 다.
- R2. `widget.json` 키는 `v`(1)·`id`·`name`(1~40자)·`description`(200자 안)·`size`(s·m·l)·`refresh`(60~86400초)·`sources`(1~6개)·`options`(12개 안의 짧은 값)·`sample`(출처 이름만 키, 8KB 안)뿐이다.
- R3. 이번 판의 출처는 세 가지다.
  - `maru`: key 는 `today`·`todos`·`approvals`·`schedules`.
  - `dir`: 폴더 안 파일의 이름·크기·바뀐 시각·폴더 여부(새것부터 `limit` 개, 1~50). 내용은 읽지 않는다.
  - `file`: 파일 글의 앞 16KB.
- R4. 경로 규칙: `~/` 로 시작하고 200자 안이다. 빈 이름·`.`·`..`·숨은 이름(`.`로 시작)·`~/Library`(대소문자 무관)·홈 폴더 자체·마루 데이터 폴더와 그 위(대소문자 무관)·비밀이 있을 수 있는 이름(secret·credential·password·token·keychain·private·ssh·gnupg·gpg·wallet, `.pem`·`.key`·`.p12`·`.pfx`·`.kdbx`·`.env`·`.keychain`·`.asc`)을 거부한다. 앱은 읽을 때 링크를 푼 실제 경로로 같은 규칙을 다시 본다. `dir` 목록에서도 숨은 이름·비밀 같은 이름·링크는 뺀다.
- R5. `maru widget check` 는 화면 파일에서 다음을 거부한다.
  - 바깥 연결: 주소(`http:`·`https:`·`//도메인`·`file:`·`javascript:`·`blob:`·`maru-mm:`, 그림 밖의 `data:`), 자원을 부르는 태그(`<script src>`·`<link>`·`<iframe>`·`<img>`·`<form>`·`<base>`·charset 밖의 `<meta>` 등), CSS `url()`·`@import`.
  - API: fetch·XMLHttpRequest·WebSocket·EventSource·sendBeacon·import()·eval·Function·innerHTML 계열·document.write·window.open·parent/top/opener·postMessage·저장소 API·cookie·worker.
  - 색: `#hex`, `rgb()`·`hsl()` 같은 색 함수, CSS 와 스크립트 문자열 안의 이름 있는 색, 스크립트로 색·배경 정하기, 허용 밖 토큰. 허용 토큰은 `--ink --soft --mute --line --line2 --box --box2 --pos --neg --warn --data --sans --mono --serif` 다. 보라(`--accent*`)와 주황(`--or*`)은 틀과 신호에만 쓴다.
- R6. 앱은 위젯을 격리 프레임에 그린다: `sandbox="allow-scripts"`(같은 출처 없음), 주소 `maru-mm://wg/<id>/index.html`, 응답 머리 CSP 는 문서 안 스크립트·앱 런타임만 허용하고 연결·프레임·폼·글꼴·미디어·작업자를 막는다. 하위 프레임 이동은 mermaid·PDF·미리보기와 위젯 주소만 허용하고, 이미 위젯을 담은 프레임이 다른 위젯 주소로 옮겨 가는 것은 막는다. CSP 가 막지 않는 WebRTC 는 런타임이 위젯 코드보다 먼저 지우고, 앱 창은 `disable_non_proxied_udp` 정책을 쓴다. 검사기도 WebRTC 이름을 거부한다.
- R7. 앱과 프레임은 정해진 메시지만 주고받는다. 앱 → 프레임: `data`(출처 값·options·시각), `theme`(허용 토큰 값). 프레임 → 앱: `ready`, `resize`(높이 0~4000), `refresh`. 앱은 보낸 쪽이 그 프레임인지 보고, 그 밖의 메시지는 버린다. 위젯 글은 세션 입력·프롬프트·main 으로 가지 않는다.
- R8. 제안은 `data/widget-proposals/<id>/` 에 있다. 승인함 행은 검사 결과(통과·거부·확인 못 함)를 보인다. 상세는 읽을 것(출처)·갱신 주기·크기·거부 사유와 표본 데이터로 그린 미리보기를 보인다. 미리보기는 실제 출처를 읽지 않는다.
- R9. 「설치」는 이 순서로만 된다.
  1. 앱이 검사기를 새로 돌린다.
  2. 그 digest 가 사용자가 본 digest 와 같아야 한다.
  3. 앱이 확인 창에 읽을 것을 한 번 더 보인다. 사용자가 「설치」를 누른다.
  4. 앱이 같은 digest 의 바이트만 `data/widgets/<id>/` 에 쓴다(이미 있으면 쓰지 않는다).
  5. 앱이 승인 digest 를 앱 사용자 데이터 폴더의 `widget-approved.json` 에 쓰고, 제안을 휴지 폴더로 옮긴다.
- R10. 앱은 승인 기록이 있고 지금 바이트의 digest 가 같은 위젯만 칩 선반에 붙인다(12개까지). 승인 뒤 바뀐 꾸러미는 붙이지 않는다. 프레임 응답 때도 digest 를 다시 본다.
- R11. 칩 선반 맨 끝에 점선 「+ 위젯」 칩이 있다. 누르면 대화 입력창이 비었을 때만 요청 문장의 앞부분을 채운다. 보내지 않는다.
- R12. 데이터는 main 이 읽는다. `refresh` 안에서는 저장한 값을 준다. `refresh` 메시지는 10초 안에 다시 읽지 않는다. 화면은 펼친 위젯만 30초마다 묻는다. 갱신할 때 모델·네트워크를 쓰지 않는다.
- R13. 틀(머리줄·테두리·크기 손잡이·접기)은 다른 위젯과 같다. 몸통은 투명 바탕이다. 앱 런타임이 부품을 준다: 큰 숫자, 목록 줄, 작은 막대, 표, 비었음·불러오는 중·오류.
- R14. 위젯 빼기는 머리줄 오른쪽 클릭 메뉴의 「위젯 빼기」와 확인 창으로만 한다. 꾸러미를 `data/widgets-trash/` 로 옮기고 승인을 지운다. 거절은 제안을 `data/widget-proposals-trash/` 로 옮긴다. 영구 삭제는 하지 않는다.
- R15. 위젯은 한 벌(전역)이다. 자리·크기는 다른 위젯과 같은 배치 저장(`maru.layout.v4`)에 들어간다. 빠진 위젯의 자리는 배치에서 지운다.
- R16. 같은 id 가 `data/widgets/` 에 이미 있으면 `widget check` 가 거부하고(`installed`), 앱 승인함에도 올리지 않는다(앱은 덮어쓰지 않아 설치할 수 없다).

## 흐름
1. 사용자가 말로 부탁한다(「+ 위젯」 칩이 입력창에 앞부분을 채운다).
2. 에이전트가 `widget-create` 스킬로 꾸러미를 제안 폴더에 쓰고 `maru widget check` 를 돌린다.
3. 앱이 5초마다 제안 폴더를 훑어 검사기를 돌린다(파일이 바뀌지 않았으면 다시 돌리지 않는다). 승인함에 행이 생긴다.
4. 사용자가 「보기」로 미리 보고 「설치」를 누른다. 확인 창에서 읽을 것을 보고 다시 「설치」를 누른다.
5. 칩 선반에 칩이 붙는다. 칩을 누르면 위젯이 펼쳐지고, 프레임이 `ready` 를 보내면 앱이 theme 와 data 를 보낸다.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| widget-check | scripts/widgets.py | `def check(folder):` | 꾸러미 검사와 digest |
| widget-cli | bin/maru | `widget)` | `maru widget` 하위 명령 |
| widget-path | app/lib/widgets.js | `function widgetPathError(p, home, dataDir) {` | 출처 경로 규칙 |
| widget-manifest | app/lib/widgets.js | `function parseWidgetManifest(text, folderId, home, dataDir) {` | widget.json 엄격 읽기 |
| widget-digest | app/lib/widgets.js | `function widgetDigest(blobs) {` | 승인을 묶는 digest(검사기와 같은 규칙) |
| widget-install | app/lib/widgets.js | `function installWidgetPackage(srcDir, dstBase, id, expectDigest) {` | 승인한 digest 그대로 설치 |
| widget-frame-key | app/lib/widgets.js | `function widgetFrameKey(u) {` | 프레임 주소 판정 |
| widget-read-sources | app/lib/widgets.js | `function readWidgetSources(def, ctx) {` | 출처 읽기 |
| widget-approve | app/main/widgets.js | `ipcMain.handle('widgets:install', …` | 출처 허가 확인 창과 승인 기록 |
| uw-host | app/renderer/renderer-widgets.js | `const uwFrames = new Map();` | 프레임 만들기와 메시지 판정 |

## 파일과 데이터
- `data/widget-proposals/<id>/`: 제안. `data/widget-proposals-trash/<id>-<ms>/`: 거절했거나 설치한 제안.
- `data/widgets/<id>/`: 설치한 꾸러미. `data/widgets-trash/<id>-<ms>/`: 뺀 꾸러미.
- 앱 사용자 데이터 폴더의 `widget-approved.json`: `{version:1, widgets:{<id>:{digest, at}}}`. 저장소 밖이라 에이전트가 승인을 만들 수 없다.
- digest: `index.html`, `widget.json` 순으로 `이름\0길이\0바이트` 를 이어 sha256.
- 저장소 `widgets/<id>/`: 예시 꾸러미 두 개(`u-release-dday` 출시일 D-day, `u-new-downloads` 받은 파일 폴더의 새 파일).
- 명령: `maru widget check [--json] <폴더> | list | examples | propose --example <id>`. 끝 코드: 0 통과, 1 거부, 2 쓰임 오류.
- IPC: `widgets:list`, `widgets:data`, `widgets:detail`, `widgets:install`, `widgets:reject`, `widgets:remove`. main 이 보내는 알림은 `widgets:changed`.
- 앱 런타임: `app/renderer/widget-runtime.js`·`widget-runtime.css`(`maru-mm://wg/_rt/…`).
- 스킬: `.claude/skills/widget-create/SKILL.md`(마루 폴더에서 도는 세션).

## 시험
- `bash scripts/test-widgets.sh`: 검사기 규칙(id·파일·출처·경로·바깥 연결·API·색·토큰), digest, `propose`, 예시 두 개 통과.
- `cd app && node test.js`(`app/tests/widgets.js`): 경로 규칙, widget.json 읽기, 검사기와 같은 digest, 설치와 승인 digest, 프레임 주소·CSP, 메시지 판정, 출처 읽기(링크·숨은 이름), 배치의 사용자 위젯.
- 화면: `MARU_APP_UI=widgets` 는 예시 둘을 설치된 것처럼 펼친다. `widgetsappr` 는 제안 하나의 상세(미리보기)를 연다. 둘 다 승인 기록 없이 저장소의 예시와 표본 데이터를 쓴다.
- 시험이 못 보는 것: 실제 승인함의 확인 창 누르기, 맥 권한 창(받은 파일 폴더 접근), 실제 세션에서 스킬이 쓴 꾸러미의 품질, 격리 프레임 안에서 WebRTC·하위 창이 실제로 막히는지.

## 알려진 한계
- 검사기는 글자 규칙이라 문자열 이어 붙이기 같은 표기는 놓친다. 막는 기준은 sandbox·CSP·런타임이다. `window[0]` 같은 하위 창 번호 접근은 런타임이 막지 못한다.
- 출처를 읽을 때 실제 경로를 확인한 뒤 파일을 연다. 그 사이에 중간 폴더를 링크로 바꾸면 규칙 밖 파일을 읽을 수 있다(틈이 좁다).
- 예시 꾸러미는 패키징한 앱에 들어 있지 않다(`maru widget propose --example` 은 소스 저장소에서만 된다).

## 다음 단계(이번 판 밖)
- https GET 출처(고정 주소, 사설 IP 거부, 크기·시간 상한).
- 이름 있는 명령 목록 출처.
- GitHub PR·MCP 출처.
- 프로젝트별 위젯 세트, 위젯 공유·가져오기(가져온 꾸러미는 처음부터 다시 승인).
- 위젯 등록·구독 규약(주기 묻기를 이벤트로).
