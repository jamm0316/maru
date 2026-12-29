# 화면 공통
앱 화면 전체가 같이 쓰는 규칙이다. 배색(색 변수), 글자 크기, 터미널 색, 한국어·영어 문구 표, 바깥에서 온 글을 화면에 그리는 방법을 정한다.

## 약속
- R1. 색 값은 `app/renderer/style.css` 맨 앞의 두 블록에만 둔다: 블랙 모드 값은 `:root`, 화이트 모드 값은 `:root[data-theme="light"]`(같은 변수 이름, 값만 다르다). 새 변수 `--accent`, `--accent2`, `--on-accent`, `--accent-a`, `--shadow-1`, `--shadow-2` 도 여기에 둔다. 그 밖의 규칙에는 `var(--이름)` 만 쓴다. `#색`, `rgb(`, `hsl(`, 이름 색(white 등)을 직접 쓰지 않는다. `index.html`, `renderer*.js`, `memview.js` 에도 직접 쓴 색이 없다. 강아지 색 `--dog-*` 는 :root에 두고 index.html 얼굴 symbol, `.ws .dog[data-breed]` 바탕, 얼굴 윤곽 필터, 시작 화면 무대의 소품(꽃·공·그릇, `renderer-startdog.js`), dogsprites.js 색표(변수 이름만)에서만 쓴다. `--dog-run` 은 dogsprites.js 색표에서만 쓴다(리캡 카드·리캡 단추의 도트 강아지). 3D 마루의 털·눈 색은 테마와 상관없는 재질 값이라 `maru3d.js` 셰이더 안의 숫자로 둔다(폰의 `dog3d.js` 와 같다). 상태를 나타내는 데 쓰지 않는다.
- R2. 창 바탕색은 모드마다 `--bg` 와 같은 값이다: `WIN_BG`(블랙, `:root`)와 `WIN_BG_LIGHT`(화이트, `:root[data-theme="light"]`), 둘 다 `app/main/workspaces.js` 에 있다. 한쪽을 바꾸면 다른 쪽도 바꾼다. 창을 만들 때는 `nativeTheme` 으로 고르고, 모드가 바뀌면 렌더러가 `window.maru.setWinTheme('dark'|'light')` 로 알린다. main(`win:theme`)은 이 두 문자열만 받아 `setBackgroundColor` 를 부른다.
- R3. 깊이는 테두리가 아니라 바탕 밝기로 나타낸다. 바탕 사다리는 블랙에서 `--bg` < `--panel` < `--box` < `--box2` 로 밝아지고(화이트에서는 반대로 어두워진다), 항목 상태 사다리는 기본 < 호버 < 선택(`--sel`)이다. 선택·호버·펼침은 보라가 아니라 이 사다리로 나타낸다. 떠 있는 층(`.pop`, `.dialog`)의 그림자는 `--shadow-1`, `--shadow-2` 다. 화이트는 중성색을 보라 기운 없는 순회색으로 두고, 흰 바탕 위 밝기 차이가 작아 판(`.card`, `.read-wrap`)은 `--line` 1px 선으로 가르며, 위 막대 칩(`.wg-shelf .chip`)은 면 대신 `--line2` 선이고 눌린 칩은 `--sel` 이다. 화이트의 위젯(`.wg`)은 평소 그림자가 없고 끄는 동안(`.wg.drag`)과 떠 있는 층에만 그림자를 쓴다.
- R4. 보라(`--accent`, `--accent2`)는 브랜드·행동 자리에만, 주황(`--or`, `--or2`)은 「답을 기다림·안 읽음·승인 대기」 표지에만 쓴다(아래 「색을 쓰는 자리」). 긍정 `--pos`, 부정 `--neg`, 경고 `--warn`, 그래프 `--data` 는 뜻이 있을 때만 쓴다.
- R5. 본문 글자의 대비는 4.5:1 이상, 보조 글자는 3:1 이상이다. 기준 표는 `docs/plans/palette.md` §6 에 있다.
- R6. 터미널 색은 `:root` 변수를 `getComputedStyle` 로 읽어 만든다(`termTheme`). 색 값을 `renderer-core.js` 에 따로 두지 않는다.
- R7. 화면 문구는 `app/i18n.js` 의 `STR`(ko, en)에서만 가져온다. 두 언어의 키와 자리표시자(`{이름}`)는 같아야 한다. 영어에 키가 없으면 한국어 값을, 그것도 없으면 키 문자열을 보인다.
- R11. 화면 모드는 블랙·화이트 둘이고 사용자는 「시스템 / 블랙 / 화이트」를 고른다. 선택은 `localStorage` 의 `maru.theme.v1`(`'dark'|'light'|'system'`, 기본 `'system'` 이며 `prefers-color-scheme` 을 따른다)에 둔다. `renderer/theme-boot.js` 가 `<head>` 에서 첫 그림 전에 `<html data-theme="dark|light">` 를 정해 깜박이지 않게 한다. 고르는 곳은 사용자 칩 메뉴(`#user-menu`)의 「화면」 묶음(`menu.theme`, `theme.system|dark|light`). 모드가 바뀌면 `applyTheme` 이 `data-theme` 을 바꾸고, 터미널 테마(`termTheme`)를 다시 읽어 열린 터미널에 넣고, R2 의 창 바탕색 IPC 를 보낸다. 시스템 모드는 OS 설정이 바뀔 때도 따라간다. 개발 실행 전용 `MARU_APP_THEME=dark|light` 는 저장하지 않고 이번 실행의 모드만 정한다(패키징 앱에서는 듣지 않는다). mermaid 그림은 그릴 때 `:root` 색을 읽어 보내므로 새로 그리는 그림부터 모드를 따른다. 미리보기 iframe(사용자 파일의 HTML)과 PDF·mermaid 프레임의 `color-scheme:dark`·PDF 안내 글색은 모드를 따르지 않는다(알려진 한계).
- R12. 앱 전체 글자 크기는 화면 배율(`setZoomFactor`)로 정한다. 단계는 0.8·0.9·1·1.1·1.25·1.5(`UI_ZOOM_STEPS`)이고 기본은 1.1 이다(본문 14px 이 15.4px 로 보인다). 「보기」 메뉴의 「글자 크게」(⌘+)·「글자 작게」(⌘−)·「글자 원래 크기」(⌘0), 또는 설정 창 「일반」의 「글자 크기」 드롭다운(80%~150%, 기본값에 「(기본)」)으로 바꾼다. 고르면 바로 적용하고, 메뉴로 바꾸면 드롭다운 값도 따라온다(`ui:zoom`). 슬라이더는 쓰지 않는다: 끄는 동안 화면 전체가 커져 손잡이가 손 밑에서 옮겨진다. 80% 미만은 글자가 8px 아래로 가고 150% 초과는 1440x900 화면에서도 담는 크기가 900x560 보다 작아져 뺐다(더 작은 화면은 150% 에서도 작아질 수 있다). 값은 `userData/ui-zoom.json` 에 저장한다. 미리보기 칸에 포커스가 있으면 같은 키가 그 칸만 확대한다. 예외: HTML 미리보기의 글 안을 누른 뒤에는 키가 격리된 프레임에 갇혀 칸이 받지 못하므로 앱 전체 글자 크기가 바뀐다. 창 최소 크기는 900x560 에 배율을 곱한 값이고 화면 작업 영역을 넘지 않는다. 그 크기까지 창을 키울 때는 화면 밖으로 나가지 않게 당긴다(`uiZoomGrow`). 화면 좌표를 main 으로 보내는 코드(예: `recap:save-image`)는 main 에서 배율을 곱한다.
- R13. 답변 글의 여백(사용자 결정 2026-12-27): 소제목은 앞 문단보다 이어지는 글에 가깝다. 맥(`.read-a`)의 위/아래는 큰 제목 24/10, 중간 22/8, 작은 18/6px 이고, 폰(`.a`)은 h3 18/6, h4 16/6px 다. 답의 첫 소제목은 위 여백이 없고, 소제목이 잇따르면 앞 소제목의 아래 여백만 남는다. 목록 항목 사이는 4px 다. 답변 알림 본문(`.read-note-b`)과 폰의 「답이 필요해요」 말풍선에는 걸지 않는다. 문서(md) 미리보기는 답변과 같은 `.read-a` 라서 R13·R14 를 함께 따른다.
- R14. 답변 글의 줄(사용자 결정 2026-12-27): 맥 답변의 문단·목록·인용·소제목만 720px 에서 줄을 바꾼다. 표·코드·그림과 `.read-col` 의 1200px(app-shell R19)은 그대로다. 한글 화면에서는 낱말 단위로 줄을 바꾸고(`keep-all`, 긴 경로는 `overflow-wrap:anywhere` 로 끊긴다) 영문 화면에서는 `normal` 이다. 표에는 `keep-all` 을 걸지 않는다. 소제목은 `text-wrap:balance` 다. 답변 본문에 `text-wrap:pretty` 를 걸지 않는다(답이 써지는 동안 줄이 다시 나뉜다. 폰은 전부터 걸려 있다).
- R7a. 환영 단계의 색종이는 스크립트가 `:root` 변수(`--dog-bg-*` 다섯, `--or`, `--pos`, `--ink`)를 `getComputedStyle` 로 읽어 캔버스에 그린다. CSS 에 새 주황 선택자를 더하지 않고 새 색 변수도 만들지 않는다. 동작 줄이기에서는 색종이·튀어 오름·걷기를 끈다(소리는 낸다).
- R8. 고유명(Maru, scout, worker, expert, claude)은 번역하지 않는다.
- R9. 렌더러는 바깥에서 온 글(대화 기록, 보고, 일정, 할 일, 에이전트가 쓴 화면 블록, 파일 이름)을 `textContent`, `el()` 의 text 인자, `placeholder`, `aria-*`, `setAttribute` 로만 넣는다. `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write` 는 쓰지 않는다. 그래프와 아이콘은 `createElementNS` 로 만든다.
- R10. 언어는 `data/profile.json` 의 `lang` 이다. 프로필이 없으면 `defaultLang(app.getLocale())` 가 정한다. 로캘이 `ko` 로 시작하면 한국어, 아니면 영어다.

## 흐름
1. 시작할 때 main 이 프로필에서 언어를 읽는다. 렌더러는 `init.profile.lang` 을 받고, 없으면 `init.defaultLang`, 그것도 아니면 `ko` 를 쓴다.
2. 렌더러가 `applyStatic()` 으로 `data-i18n`, `data-i18n-aria`, `data-i18n-title` 속성이 붙은 요소의 글을 채운다. 동적 글은 `T(key, params)` 를 부른다.
3. 터미널을 만들 때(`createTerm`) `termTheme()` 이 `--panel`, `--ink`, `--accent`(커서), `--term-sel` 을 읽어 xterm 테마를 만든다.
4. 사용자가 언어를 바꾸면 `setLang` 이 `profile:set` 으로 저장하고 `relabel()` 이 화면 글을 다시 채운다. main 은 메뉴와 트레이를 다시 만든다.
5. main 의 대화 상자와 메뉴는 `tr(key, params)` 로 같은 표를 쓴다.
6. 목록 줄의 호버 동작 단추(`.proj-done`)는 --line2 실선 테두리에 6px 모서리, 상태 알약은 점선이다.

## 색을 쓰는 자리
허용 목록은 `docs/plans/palette.md` §3 이 정한다. 시험이 선택자 단위로 검사한다. 요약:
- 보라(`--accent` 짙은 채움 + 흰 글자 `--on-accent`, `--accent2` 글자·선: 포커스 고리, 커서, 링크, 달력 표지): 로고, LV 배지와 성장도 막대, 주 단추 채움(모달 확인, 읽기 입력창 「보내기」, 가게 카드의 네이버 단추, 글자는 `--on-accent`), 키보드 포커스 고리, 입력 커서와 터미널 커서, 대화 본문의 링크처럼 보이는 글(`--accent2` + 밑줄), 작업 중 표지(`.sb.busy` 등), 새 판 알림 단추, 달력의 오늘 테두리와 기록 점.
- 주황(`--or`, `--or2`): 답을 기다림(`.sb.waiting`, 대기 문구, 읽기 화면 터미널 단추의 대기), 안 읽음 고리(`.ws.unread .dog`), 승인 대기(`.read-menu.perm`)뿐.
- 아닌 것: 선택된 항목(`--sel` + `--line2`), 질문 카드에서 고른 선택지(`--box2` + `--soft` 테두리), 태그(`--box2`), 호버(`--box`), 플랜 사용량 막대(`--soft`, `--warn`, `--neg`).

## 글자 크기
아래 px 는 배율 1 의 값이다. 화면에는 R12 의 배율이 곱해져 보인다.
- 터미널: 14px, 줄 높이 1.25. 글꼴은 한글 범위만 명조(`MaruHangul`), 나머지는 `SF Mono, Menlo, monospace`.
- 화면 본문: `style.css` 에 쓰인 크기는 10, 11, 11.5, 12, 12.5, 13, 14, 15, 16, 17, 18, 20, 22px 다. 가장 많이 쓰이는 것은 12px(86곳), 13px(45곳), 11px(41곳), 14px(38곳)이다.
- 답변 화면 블록(`.read-surf*`)은 다섯 단계 12, 14, 15, 18, 20px 만 쓴다. 시험이 11, 13, 16, 22px 를 막는다.
- 답변 화면 블록의 강조는 4단계(L1 결론, L2 행동·판단, L3 근거, L4 보조)다. 규칙은 `docs/plans/surface-hierarchy.md` 와 `surface-block.md` R12~R14 에 있다.
- 앱 전체의 글자 크기 단계표를 적은 문서는 확인하지 못함. 위 숫자는 코드에서 센 값이다.

## 코드 위치
| 앵커 이름 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| ui-root-vars | app/renderer/style.css | `:root{--bg:#0A0A0D` | 색 변수 전체의 유일한 정의(블랙 :root + 화이트 `:root[data-theme="light"]`) |
| ui-win-bg | app/main/workspaces.js | `const WIN_BG = '#0A0A0D'` | 블랙 창 바탕색(`--bg` 와 같아야 한다). 화이트는 `WIN_BG_LIGHT` |
| ui-theme-apply | app/renderer/renderer-core.js | `const THEME_KEY = 'maru.theme.v1'` | 화면 모드를 적용·저장한다(`applyTheme`) |
| ui-term-font | app/renderer/renderer-core.js | `const TERM_FONT =` | 터미널 글꼴 목록 |
| ui-css-var | app/renderer/renderer-core.js | `const cssVar = (name)` | `:root` 변수를 읽는 도우미 |
| ui-term-theme | app/renderer/renderer-core.js | `function termTheme()` | xterm 색 테마를 만든다 |
| ui-zoom | app/main/workspaces.js | `const uiZoomFile` | 앱 전체 글자 크기를 읽고 적용하고 저장한다 |
| ui-term-create | app/renderer/renderer-core.js | `function createTerm(id)` | 글자 크기 14와 테마를 넣어 터미널을 만든다 |
| ui-i18n-table | app/i18n.js | `const STR = { ko, en };` | 두 언어 문구 표 |
| ui-i18n-t | app/i18n.js | `function t(lang, key, params)` | 키 찾기, 복수형 배열, 자리표시자 채우기 |
| ui-default-lang | app/lib/workspace-data.js | `function defaultLang(locale)` | 로캘로 기본 언어를 정한다 |
| ui-main-tr | app/main/workspaces.js | `const tr = (k, p) => I18N.t(curLang(), k, p);` | main 쪽 문구 함수 |
| ui-render-t | app/renderer/renderer-core.js | `const T = (key, params) => I18N.t(lang, key, params);` | 렌더러 쪽 문구 함수 |
| ui-apply-static | app/renderer/renderer-side.js | `function applyStatic()` | `data-i18n*` 요소의 글을 채운다 |
| ui-set-lang | app/renderer/renderer.js | `async function setLang(l)` | 언어를 바꾸고 화면을 다시 채운다 |
| ui-el-helper | app/renderer/renderer-core.js | `const el = (tag, cls, text)` | 글을 `textContent` 로 넣는 요소 생성기 |

### 조심할 곳
- `app/renderer/style.css` 의 `:root{--bg:#0A0A0D` 줄 — @MX:WARN 후보. 이유: `:root`(와 화이트 블록)가 파일 맨 앞이 아니거나 밖에 직접 쓴 색이 생기면 배색 시험이 깨지고 한 곳에서 못 바꾼다.
- `app/main/workspaces.js` 의 `const WIN_BG = '#0A0A0D'`, `WIN_BG_LIGHT` — 이유: `--bg` 와 어긋나면 창을 열 때 바탕이 번쩍인다. 시험이 비교한다.
- `app/renderer/renderer-core.js` 의 `const el = (tag, cls, text)` — 이유: 여기서 `innerHTML` 로 바꾸면 대화 기록과 에이전트 글이 HTML 로 해석된다(R9).
- `app/i18n.js` 의 `const STR = { ko, en };` — 이유: 한쪽에만 키를 더하면 시험이 실패하고, 자리표시자가 다르면 화면에 `{n}` 이 그대로 보인다.

## 파일과 데이터
- `app/renderer/style.css`, `app/renderer/index.html`(`data-i18n*` 속성), `app/i18n.js`, `data/profile.json` 의 `lang`.
- 색 변수: `--bg`, `--panel`, `--box`, `--box2`, `--line`, `--line2`, `--ink`, `--soft`, `--mute`, `--sel`, `--term-sel`, `--accent`, `--accent2`, `--on-accent`, `--accent-a`, `--or`, `--or2`, `--pos`, `--neg`, `--warn`, `--data`, `--shadow-1`, `--shadow-2`, `--shade`, `--on-shade`, 기억 종류 색 `--mt-*`.
- 환경 변수(개발 실행 전용): `MARU_APP_LANG`(첫 설정 화면의 기본 언어). 화면 모드 `MARU_APP_UI` 는 `app-shell.md` 에 있다.

## 칸 단추(띠)
- 띠 순서: `.rail-top` → `.space-sw` → `#workspaces`(app-shell 「칸」 절). 칸 단추의 선택은 선택·호버 사다리의 --sel 이며 새 색이 없다. `.space-*` 규칙에는 --or·--accent 를 쓰지 않는다(`app/tests/spaces.js`). 숨은 칸 표지만 기존 알림 표지(--or)를, 로그인 풀림 세모는 --warn 을 쓴다.

## 시험
- `cd app && npm test` 가 본다: 두 언어의 키와 자리표시자 일치, `:root` 위치, 직접 쓴 색 금지, 이름 색 금지, 주황·보라 허용 선택자, `--term-sel` 형식과 대비, 선택·호버 사다리, 두 모드의 글자 대비(본문 4.5:1, 보조 3:1), 화면 모드 연결(`theme-boot.js`, `applyTheme`, IPC), `innerHTML` 계열 금지, `WIN_BG`·`WIN_BG_LIGHT` 와 `--bg` 일치, 답변 화면 글자 크기 단계.
- 시험이 못 보는 것: 실제 화면에서의 보임새와 영어 문구의 자연스러움. 사람이 `MARU_APP_UI` 화면 모드로 확인해야 한다.

## 이력
- `docs/plans/palette.md` §1~§6 가 배색 규칙의 원문이다(상태: 구현 완료. 문서에 "설치된 앱에는 아직 반영하지 않았다"고 적혀 있음).
- `docs/plans/surface-panel.md` §27 이 답변 화면 형식을 다룬다. 글자 크기 다섯 단계가 그 절에 적혔는지는 확인하지 못함(시험 주석이 §27 을 가리킴).
