# 답변 화면 블록 (maru-surface)
모델이 최종 답변 끝에 쓰는 `maru-surface` 코드 블록을 앱이 정해진 부품(수치, 확인, 경고, 표, 그래프, 선택지 등)으로 바꿔 읽기 화면에 그린다.

## 약속
- R1. 블록은 한 줄에 항목 하나인 평문이다. 마크다운과 HTML을 해석하지 않는다. 한 줄에서 칸은 `|` 로 나누고, 글자 `|` 는 `\|` 로 쓴다.
- R2. 앱이 바꾸는 것은 답변의 마지막 `maru-surface` 블록 하나다. 닫는 펜스가 없는 블록, 부품이 없는 블록, 답변이 잘린 경우(`mdTruncated`), 블록 전체 한도를 넘은 블록(R7)은 바꾸지 않고 코드 블록으로 둔다.
- R3. 블록의 글은 모두 `textContent` 로 넣는다. `innerHTML`, `eval`, 외부 주소, 이미지를 쓰지 않는다. 아이콘은 허용 목록 20개뿐이고 경로 데이터는 앱 상수만 쓴다.
- R4. 블록 맨 위 왼쪽에 「에이전트가 만든 화면」 출처 표지를 한 번 그린다. 블록 맨 아래에 가는 선을 긋는다. 가게 카드만 있는 블록은 예외다(R19).
- R5. 선택지(`choice`)와 `next` 의 단추는 입력창에 글을 채우기만 한다. 보내기 IPC 를 부르지 않는다. 마지막 답변의 단추만 켜지고, 입력창이 글을 받을 수 있을 때만 누를 수 있다.
- R6. 단추는 입력창의 글을 단추의 글로 바꿔 넣는다(`lib.js` 의 `readFillPlan`). 입력창이 비었으면 채운다. 다른 글이 있으면 그 글을 지우고 바꿔 넣고, 안내 줄에 「되돌리기」를 둔다(Cmd+Z 로도 되돌아간다). 입력창의 글이 단추의 글과 같으면 포커스만 준다. 첨부는 건드리지 않는다. Enter 는 보내지 않는다. 채울 글은 `readCleanSend` 를 다시 거친다. 단추 글과 정리한 글이 다르면 채우지 않는다.
- R7. 블록의 내용을 버리지 않는다. 읽기 화면은 받은 내용을 모두 그린다(「일부만 그렸습니다」 안내를 두지 않는다).
  - 알 수 없는 줄은 글 한 줄로 그린다. 2000자를 넘는 줄은 자르지 않고 여러 글 부품으로 나눈다.
  - 부품 개수 한도를 넘은 줄(구역 40, check 40, card 60, stat 40, bar 40, kv 80, note 30, 그래프 12, 점 60, range·strip 묶음 12개와 묶음당 40줄, 표 12개·8열·100행, 둘째 title·sub·choice)은 그 줄의 원문을 글 부품으로 그 자리에 그린다.
  - 칸 글자 한도를 넘어 잘린 칸이 있으면 부품은 잘린 값으로 그리고, 바로 뒤에 그 줄의 원문을 글 부품으로 덧붙인다.
  - 부품이 쓰지 않는 뒤 칸에 글이 있으면(card 의 넷째 칸, kv 의 셋째 칸, 표에서 머리줄보다 많은 칸 등) 부품 뒤에 그 줄의 원문을 글 부품으로 덧붙인다. range·strip 의 넷째 칸이 영문 한 낱말이면 목록에 없는 아이콘 이름으로 보고 덧붙이지 않는다.
  - 보낼 수 있는 길이(16000자)를 넘거나 정리하면 비는 선택지가 있으면 choice 묶음을 통째로 원문 글로 그린다. 그런 next 줄도 글로 그린다. 단추로 만들지 않는다.
  - 블록 전체 한도(2000줄, 200000자)를 넘어 뒤를 읽지 못한 블록(`truncated`)은 바꾸지 않고 코드 블록으로 둔다. 코드 블록이 원문을 모두 보인다.
  - 지시문 `prompts/read-surface.md` 의 개수 안내(구역 6 등)는 보기 좋은 화면을 위한 권고다. 앱의 한도가 아니다.
- R8. 한 부품이 잘못돼도 그 부품만 건너뛴다. 블록 전체가 깨지지 않는다.
- R9. 그래프 값은 맨 숫자(`-?숫자(.숫자)?`, 절댓값 1e12 이하)만 받는다. 하나라도 틀리면 그래프 대신 같은 데이터의 표로 그린다.
- R10. 지시문 `prompts/read-surface.md` 는 1~6144바이트일 때만 붙는다. 현재 크기는 5767바이트이고 시험은 5800바이트 이하를 요구한다(마지막 줄은 이모지 반응 지시, reading-view.md R42). 흐름·구조·순서 그림은 `mermaid` 코드 블록으로 그리라고 지시문에 적는다(글자 그림 금지). title 은 확인한 결과만 쓰고, check no 항목이 결론을 좌우하면 그렇다고 쓴다(2026-12-21, 「확인 못 함」이 있는데 제목은 단정하던 화면).
- R11. 지시문이 `--system-prompt*` 나 `--append-system-prompt*` 인자와 겹치면 붙이지 않는다.
- R12. 강조는 4단계다(L1 결론, L2 행동·판단, L3 근거, L4 보조). 단계는 크기보다 글자색(`--ink`·`--soft`·`--mute`)과 바탕 유무로 가른다. 바탕(`--box`)은 자료 상자(stat·card·그래프·표)만 쓰고 note·warn 은 바탕이 없다.
- R13. 상태색은 아이콘·짧은 글자·2px 선에만 쓰고 면에는 쓰지 않는다. warn 은 왼쪽 2px `--warn` 선 + 아이콘 + `--ink` 본문이다. stat 증감은 `--soft` 와 화살표이고, stat 주의는 설명 줄에만 `--warn` 과 아이콘을 쓴다. check no 는 `--soft` 점선 원이다.
- R14. 지시문은 stat 4개 이하, warn 2줄 이하를 권한다. 파서 한도는 그대로 둔다(더 넓다).
- R15. `project` 줄은 입력창에 `/send-to-project [링크] 전할 말` 을 채우기만 한다(R5 와 같은 채우기, 보내기 IPC 없음). 링크는 `https://claude.ai/code/project/<영숫자·_·->` 만, 전할 말은 한 줄 1500자 이하이고 명령 모양(!, /, #)이나 비밀값 모양(`sendProjectSecret`)이면 단추 없이 이유만 그린다. 렌더러는 채우기 전에 `sendProjectCmd` 로 다시 만들어 같은지 본다. 링크 칸이 비면 `http` 로 시작하는 전할 말은 받지 않는다. 방금(3분 안) 온 마지막 답변이고 입력창이 비어 있으면 한 번만 저절로 채운다(실제로 채웠을 때만 한 번으로 센다). 작업 중에 Enter 를 눌러도 맡아 두지 않는다(`cmdHoldAdd` 의 `cmdprj`). Enter 와 Claude Code 확인 창의 「보내기」는 사용자가 누른다.
- R16. 선택지는 그 줄만 읽고 고를 수 있어야 한다(사용자 요청 2026-12-28). 형식은 `- 선택지 | 설명 | 출처` 이고 뒤 두 칸은 없어도 된다. 지시문은 번호만 쓰는 것(D-16, U-2, 티켓·PR 번호)을 금지하고, 내용을 풀어 쓴 뒤 괄호에 번호를 붙이게 하며, 번호를 쓴 선택지에는 출처(문서 이름, 번호, 날짜)를 요구한다. 앱은 설명과 출처를 선택지 아래에 작게 그린다(PC·폰·하위 세션 질문 카드). 입력창에 채우거나 하위 세션에 보내는 글은 첫 칸뿐이다. 파서는 `options`(글 배열)를 그대로 두고 설명·출처가 하나라도 있을 때만 `notes`(`{desc, src}` 배열)를 더한다. 첫 칸이 비면 묶음을 원문 글로 그린다. 앱은 출처가 맞는지 확인하지 않는다.
- R17. 가게 카드 `place`(사용자 요청 2026-12-30). 답 속 링크는 누를 수 없는 글로 그리므로(surface-panel.md D6), 가게를 찾은 답은 이 카드로 단추를 준다. 단추는 네이버 예약 화면(`booking.naver.com/booking/<번호>/bizes/<번호>`, `/items/<번호>`까지, `m.` 포함), 가게 화면(`map.naver.com/p/entry/place/<번호>`), 지도 검색(`map.naver.com/p/search/<말>`)만 연다. `placeLink` 가 맞는 조각으로 주소를 다시 만들어 쿼리와 조각을 버린다. 링크 칸이 비었거나 지도 검색 주소면 카드에 보이는 가게 이름으로 검색 주소를 만든다. 다른 주소면 단추 없이 까닭을 적는다. 열기는 사용자가 누를 때만 하고, 맥은 main 이 `placeLink` 로 다시 확인한 뒤 기본 브라우저로 연다(`files:place-open`). 폰은 같은 판정(`/place.js`)으로 새 창을 연다. 맥은 열지 못하면 카드에 알린다(폰은 새 창 결과를 알 수 없어 알리지 못한다). 단추 글은 열리는 화면대로다(「네이버 예약 열기」, 「네이버 가게 보기」, 「네이버 지도에서 찾기」). 앱은 번호가 그 가게의 것인지 검사하지 못한다(스킬 `place-booking` 이 확인한다).
- R18. 예약한 뒤의 카드 `booked`: 앞 칸에 날짜, 가운데에 가게·시각·주소, 끝에 체크와 「캘린더에 넣음」. 캘린더에 넣고 확인한 뒤에만 쓴다(스킬 규칙. 앱은 캘린더를 대조하지 않는다). 달력에 없는 날짜면 카드 대신 원문 글로 그린다(블록에 다른 부품이 없으면 R2 대로 코드 블록으로 둔다).
- R19. 업종 그림은 앱 상수 여섯(hair, food, cafe, clinic, stay, 그 밖은 shop)뿐이고 가게 로고와 네이버 로고는 쓰지 않는다. 블록에 `place`·`booked` 만 있으면 출처 표지와 끝 선(R4)을 그리지 않는다. 단추 색은 `--accent` 다(palette.md §3). 카드 폭이 420px 이하이거나 폰이면 단추와 「캘린더에 넣음」이 글 아래로 내려가고 단추 높이가 44px 이다.

## 흐름
1. 앱 세션을 띄울 때 `scripts/maru-claude.sh` 가 지시문 파일을 검사해 `--append-system-prompt` 로 붙인다. 붙였을 때만 `MARU_SURFACE=1` 을 넘긴다.
2. 이어 열기(resume, clear, compact)에서는 `scripts/talk-log.sh` 의 시작 훅이 같은 지시문을 표준출력으로 낸다(`want_surface`, `write_surface`).
3. 모델이 마지막 답변에 짧은 문장 하나와 `maru-surface` 블록을 쓴다.
4. 훅이 답변을 기록하고 main 이 렌더러에 넘긴다(`reading-view.md`).
5. `talkSurface` 가 마지막 `maru-surface` 블록을 찾아 `surfaceParse` 로 부품 목록을 만든다.
6. `readSurface` 가 부품 목록을 순서대로 그린다. 부품마다 `readSurfPart` 로 갈라진다.
7. 선택지·next 단추를 누르면 `readSurfFill` 이 입력창에 글을 채운다.

## 블록 문법
한도의 「자」는 UTF-16 단위다(`fit`, `mdCut`). 한글과 영문은 한 글자가 1 이고 이모지는 2 이상이다. strip 의 줄 목록 기준(`SURF_STRIP_LIST_VALUE`)만 코드 포인트로 센다.

| 열쇠 | 형식 | 한도 |
|---|---|---|
| title, sub | `title: 글` | title 60자, sub 120자(1개) |
| stat | `label \| value \| note \| up/down/warn` | 8개. 이름 30, 값 20, 설명 40자 |
| check | `ok/no/skip \| 항목 \| 근거` | 8줄. 항목 60, 근거 120자 |
| warn | `결과 \| 조건` | note 와 합쳐 4개. 조건 120자 |
| section | `제목 \| 설명 \| closed` | 6개. 제목 60, 설명 120자. closed 이면 접는다 |
| card | `제목 \| 설명 \| 태그` | 9개. 제목 40, 설명 160, 태그 24자 |
| bar | `label \| value / max` | 8개 |
| kv | `label \| value` | 12개. 이름 30, 값 200자 |
| note | `글` | 300자 |
| table | `table: 제목` 뒤에 마크다운 표 | 12개, 8열, 100행, 칸 200자 |
| line, bars | `제목 \| 단위` 뒤에 `- 이름 \| 숫자` | 2~24점 |
| range | `이름 \| low \| high \| 아이콘` | 연달은 12줄이 한 묶음, 묶음 2개 |
| strip | `머리 \| 값 \| 작은 글 \| 아이콘` | 연달은 12줄이 한 묶음, 묶음 2개. 머리 30, 값 60(넘으면 끝에 `…`), 작은 글 120자. 작은 글이 12자를 넘거나 값이 20자를 넘는 칸이 있으면 줄 목록으로 그린다(`surfStripsList`) |
| choice | `choice: 질문` 뒤에 `- 선택지` | 2~5개. `- 선택지 \| 설명 \| 출처`(R16). 선택지 120, 설명 300, 출처 200, 질문 300자 |
| next | `next: 글` | 3줄. 120자 |
| project | `project: 이름 \| 전할 말 \| 링크(선택)` | 블록에 1개. 이름 60자, 전할 말 1500자(R15) |
| place | `place: 가게 이름 \| 주소 \| 전화 \| 업종 \| 링크(선택)` | booked 와 합쳐 5개. 이름 60, 주소 100, 전화 30자(R17) |
| booked | `booked: 가게 이름 \| 2026-12-31 15:00 \| 주소` | place 와 합쳐 5개(R18) |

- 블록 전체: 2000줄, 200000자(`SURF_LINES_MAX`, `SURF_CHARS_MAX`). 답변을 일부만 그리지 않도록 크게 잡았다. 그래프는 3개까지.
- 연달은 `card`, `check`, `warn`, `range`, `strip` 줄은 한 묶음이다.
- 아이콘 허용 목록: sun, cloud, rain, snow, storm, wind, fog, moon, up, down, flat, check, warn, clock, calendar, money, home, user, file, star. 목록 밖은 아이콘 없이 그린다.
- 카드 태그 `ok`·`안전`, `warn`·`주의`, `fail`·`실패` 는 상태 아이콘을 붙인다(`surfTagKind`).
- 그리는 순서는 쓴 순서다. 지시문이 title, stat, warn, 근거, choice·next 순을 안내한다. 예외는 check 다. 앱이 블록의 모든 check 를 모아 근거 뒤, 끝의 choice 앞에 접힌 묶음 하나로 그린다(머리줄 「확인」 + 확인 못 함·안 함 개수, 기본 접힘).

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| surf-prompt-launch | scripts/maru-claude.sh | `sfile=$sdirp/read-surface.md` | 지시문 파일을 검사해 시스템 프롬프트에 붙인다 |
| surf-prompt-hook | scripts/talk-log.sh | `def write_surface():` | 이어 열기 때 지시문을 표준출력으로 낸다 |
| surf-limits | app/lib/surface-talk.js | `const SURF_LINES_MAX = 2000;` | 블록·부품 한도 상수가 모인 구역의 시작 |
| surf-icons | app/lib/surface-talk.js | `const SURF_ICONS = new Set(` | 아이콘 허용 목록 |
| surf-num | app/lib/surface-talk.js | `function surfNum(s) {` | 그래프 숫자의 엄격한 해석 |
| send-project-cmd | app/lib/surface-talk.js | `function sendProjectCmd(link, msg) {` | Project 로 보낼 명령 글을 만들고 검사한다(R15) |
| place-link | app/lib/place.js | `function placeLink(u) {` | 가게 카드 단추로 열 주소를 확인하고 다시 만든다(R17) |
| surf-place | app/renderer/renderer-fill.js | `function surfPlace(box, p) {` | 가게 카드를 그린다(폰은 `m.js` 의 `place`) |
| place-open | app/main/files.js | `ipcMain.handle('files:place-open', async (e, url) => {` | 주소를 다시 확인하고 연다 |
| surf-axis | app/lib/surface-talk.js | `function surfAxis(values, zeroBase) {` | 그래프 눈금을 정한다 |
| surf-parse | app/lib/surface-talk.js | `function surfaceParse(text) {` | 블록 글을 부품 목록으로 바꾸는 파서 |
| surf-talk-surface | app/lib/surface-talk.js | `function talkSurface(blocks, mdTruncated) {` | 답변의 마지막 블록을 화면 블록으로 바꾼다 |
| surf-render | app/renderer/renderer-read.js | `function readSurface(host, b, ctx) {` | 부품 목록을 DOM 으로 그리는 입구 |
| surf-fill-btn | app/renderer/renderer-fill.js | `function readSurfFill(btn, text) {` | 단추가 입력창에 글을 채운다. 보내지 않는다 |
| surf-chart | app/renderer/renderer-fill.js | `function surfChart(box, p) {` | line·bars 그래프를 SVG 로 그린다 |
| surf-icon-draw | app/renderer/renderer-read.js | `function surfIcon(name, cls) {` | 허용 목록의 아이콘만 SVG 로 만든다 |
| surf-fold | app/renderer/renderer-read.js | `function surfFold(box, sec, body, k, ctx) {` | closed 구역의 접는 머리줄과 몸통 |

### 조심할 곳 (@MX:WARN)
| 자리 | 파일 | 붙일 자리 | 이유 |
|---|---|---|---|
| 단추 채우기 | app/renderer/renderer-fill.js | `function readSurfFill(btn, text) {` | 여기서 보내기 IPC 를 부르면 모델이 쓴 글이 사용자 확인 없이 전송된다 |
| SVG 만들기 | app/renderer/renderer-read.js | `function svgEl(tag, attrs, text) {` | 블록의 글을 속성이나 `innerHTML` 로 넣으면 화면에 코드가 들어간다. 글은 `textContent` 로만 넣는다 |
| 마지막 블록 선택 | app/lib/surface-talk.js | `function talkSurface(blocks, mdTruncated) {` | 잘린 답변이나 닫히지 않은 블록을 바꾸면 반쪽 선택지가 단추가 된다 |
| 지시문 크기 | scripts/maru-claude.sh | `sfile=$sdirp/read-surface.md` | 한도 6144바이트가 `talk-log.sh` 와 같아야 한다. 한쪽만 바꾸면 두 길 중 한 곳에서 지시문이 빠진다 |

## 파일과 데이터
- 지시문: `prompts/read-surface.md`. 환경 변수 `MARU_SURFACE`(붙였을 때만), `MARU_NO_SURFACE=1`(끔).
- 문자열: `app/i18n.js` 의 `read.surf.*`(출처 표지, 「이어서 물어보기」 등).
- 개발 화면: `MARU_APP_UI=readsurf`, `readsurfwx`, `readsurfpx`, `readsurfste`, `readsurfsteopen`(가상 데이터).
- 파일 저장은 없다. 블록은 대화 기록의 답변 글에서 그때그때 해석한다.

## 시험
- `app/tests/*.js`: 파서(문법, 한도, 숫자, 아이콘 20개), 열 수·접기·목록 전환 같은 순수 함수, 지시문 크기와 문구.
- `scripts/test-talk.sh`: 훅이 지시문을 내는 조건과 크기 한도.
- 시험이 못 보는 것: 실제 모델이 이 문법을 얼마나 지키는지. 실제 세션에서 보지 못함.

## 문서와 코드의 차이
- 지시문은 "최대 50줄", 파서 상한은 2000줄이다. 지시문은 모델에게 주는 권장 길이이고, 파서 상한은 그보다 긴 블록도 그리기 위한 값이다.

## 이력
docs/plans/surface-panel.md §11, §17, §25~§27.
docs/plans/surface-hierarchy.md (강조 4단계, R12~R14).
