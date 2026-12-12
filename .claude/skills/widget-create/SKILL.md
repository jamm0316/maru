---
name: widget-create
description: 사용자가 「~ 보여 주는 위젯 만들어 줘」처럼 앱 칩 선반에 붙일 위젯을 말로 부탁할 때 쓴다. 위젯 꾸러미(widget.json + index.html)를 제안 폴더에 쓰고 `maru widget check` 로 검사한 뒤, 앱의 「알림과 승인함」에서 미리 보고 승인하라고 안내한다. 설치는 하지 않는다.
---

# widget-create — 말로 위젯 만들기

사용자가 말한 위젯을 꾸러미로 만들어 **제안 폴더에만** 둔다. 설치와 출처 허가는 사용자가 앱에서 한다. 규칙의 원본은 `docs/specs/widgets.md` 이다(소스 저장소에만 있다).

## 순서
1. 무엇을 보일지 한두 문장으로 확인한다. 읽을 것이 아래 「출처」에 없으면 이번 판에서는 만들 수 없다고 말하고 멈춘다.
2. id 를 정한다: `u-` 로 시작하는 소문자·숫자·하이픈(40자 안). 예: `u-release-dday`.
3. `data/widget-proposals/<id>/` 에 파일 두 개만 쓴다: `widget.json`, `index.html`. 다른 파일을 두지 않는다.
4. `maru widget check data/widget-proposals/<id>` 를 돌린다. 거부되면 사유를 고쳐 다시 돌린다(두 번 안에 안 되면 사유를 사용자에게 보인다).
5. 통과하면 한 줄로 알린다: 「앱의 알림과 승인함에서 미리 보고 설치를 누르면 칩 선반에 붙는다」. `data/widgets/` 에 직접 쓰지 않는다.

예시가 필요하면 `maru widget examples` 로 목록을 보고 `maru widget propose --example <id>` 로 예시를 제안함에 복사할 수 있다. 예시 꾸러미는 저장소의 `widgets/<id>/` 에 있다.

## widget.json
```json
{
  "v": 1,
  "id": "u-…",
  "name": "칩·머리줄에 보일 이름(40자 안)",
  "description": "무엇을 보이는지 한 문장(200자 안)",
  "size": "s | m | l",
  "refresh": 300,
  "sources": { "<이름>": { … } },
  "options": { "<이름>": "짧은 값" },
  "sample": { "<출처 이름>": "미리보기에 쓸 표본 값" }
}
```
- `refresh`: 다시 읽는 간격(초, 60~86400). 갱신할 때 모델을 부르지 않는다.
- `options`: 위젯에 넘길 고정 값(12개 안, 문자열은 200자 안). 예: 출시일.
- `sample`: 승인 전 미리보기에 쓰는 값. 출처 이름만 키로 쓴다(8KB 안). 승인 전에는 실제 파일을 읽지 않는다.

## 출처(이번 판)
| type | 모양 | 위젯이 받는 값 |
| --- | --- | --- |
| `maru` | `{ "type": "maru", "key": "today" \| "todos" \| "approvals" \| "schedules" }` | today `{date, weekday}`, todos `{count, items:[{title, tag, importance}]}`, approvals `{count}`, schedules `{count, on}` |
| `dir` | `{ "type": "dir", "path": "~/…", "limit": 1~50 }` | `{total, items:[{name, mtime, size, dir}]}` 새것부터. 파일 내용은 읽지 않는다 |
| `file` | `{ "type": "file", "path": "~/…" }` | `{text, size, mtime, truncated}` 앞 16KB |

- 경로는 `~/` 로 시작한다. 숨은 이름(`.`로 시작), `~/Library`, 비밀이 있을 수 있는 이름(secret·token·password·ssh·key 파일 등), 마루 데이터 폴더는 거부된다.
- 읽지 못하면 값이 `{ "error": "missing" | "refused" }` 이다. 위젯은 오류 상태를 그린다.
- https 주소, 명령 실행, GitHub, MCP 출처는 아직 없다(다음 단계).

## index.html
- 앱이 런타임(`window.maruWidget`)과 기본 모양을 넣어 준다. 위젯 스크립트는 문서 안 `<script>` 하나에 쓴다.
- 받기: `maruWidget.onData((data, options, at) => { … })`. 다시 읽기 부탁: `maruWidget.refresh()`(10초에 한 번).
- 그리기: `maruWidget.show(부품…)`. 부품은 아래만 쓴다. 글은 모두 textContent 로 들어간다.
  - `big(값, 이름, 보조)` 큰 숫자
  - `row(제목, 보조, 오른쪽)` + `list([row…])` 목록 줄
  - `bar(0~1, 이름, 값글, 'pos'|'neg'|'warn')` 작은 막대
  - `table([머리…], [[칸…]…])` 표
  - `state('empty'|'loading'|'error', 글)` 비었음·불러오는 중·오류
  - `h(태그, 클래스, 글)` 그 밖의 작은 요소
- 몸통 바탕은 투명이다. 틀(머리줄·테두리)은 앱이 그린다. 제목을 몸통에 다시 쓰지 않는다.
- 색은 토큰만 쓴다: `var(--ink) --soft --mute --line --line2 --box --box2 --pos --neg --warn --data`. 보조 클래스 `mw-muted mw-soft mw-pos mw-neg`.

## 검사가 거부하는 것
- 파일이 두 개가 아니거나 크다(widget.json 8KB, index.html 48KB).
- 바깥 연결: `http:`·`https:`·`//도메인`, `<script src>`, `<link>`, `<iframe>`, `<img>`, `<form>`, `<meta>`(charset 제외), CSS `url()`·`@import`.
- API: fetch·XMLHttpRequest·WebSocket·eval·Function·innerHTML·document.write·window.open·parent/top·postMessage·localStorage 등.
- 색: `#hex`(아이디 이름도 hex 처럼 보이면 걸린다), `rgb()`·`hsl()` 등, 이름 있는 색(red·purple·orange…), 스크립트로 색·배경 정하기, 허용 밖 토큰(보라 `--accent*`, 주황 `--or*` 포함).

## 하지 않는 것
- `data/widgets/` 나 앱 승인 기록을 직접 만들지 않는다. 사용자가 앱에서 승인해야 붙는다.
- 위젯 화면 글을 다른 세션 프롬프트에 넣지 않는다.
