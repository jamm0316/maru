# 도메인 명세와 @MX 태그

이 폴더는 마루 저장소를 고치는 사람과 에이전트가 읽는 문서다. 목적은 하나다. 큰 파일을 통째로 읽지 않고 필요한 곳만 읽게 한다.

## 읽는 순서

1. 아래 「도메인 표」에서 고칠 도메인을 찾는다.
2. 그 도메인의 명세 한 개를 읽는다.
3. 명세의 「코드 위치」에 적힌 앵커를 `grep -n` 으로 찾는다.
4. 찾은 줄 주변만 읽는다. `app/main.js`, `app/main/*.js`, `app/renderer/renderer*.js`, `app/tests/*.js` 는 통째로 읽지 않는다. `app/lib/` 의 파일도 필요한 줄만 읽는다.

`docs/plans/` 는 결정의 이력이다. 명세에 답이 없을 때만, 명세가 가리키는 절만 읽는다.

## 도메인 표

| 도메인 | 명세 | 주 코드 | 시험 |
|---|---|---|---|
| 읽기 화면(대화 기록, 보내기 규칙, 입력창) | [reading-view.md](reading-view.md) | `app/`, `scripts/talk-log.sh` | `app/tests/*.js`, `scripts/test-talk.sh` |
| 답변 화면 블록(maru-surface) | [surface-block.md](surface-block.md) | `app/lib/`, `app/renderer/`, `prompts/read-surface.md` | `app/tests/*.js` |
| 살아 있는 읽기 화면(단계 목록, maru-surf/1) | [live-surface.md](live-surface.md) | `scripts/surface_mcp.py`, `app/lib/surface-proto.js`, `app/renderer/` | `scripts/test-surface-mcp.sh`, `app/tests/*.js` |
| 세션 어댑터(Claude Code 터미널 화면 읽기) | [session-adapter.md](session-adapter.md) | `app/lib/cc-screen.js` | `app/tests/cc-screen.js` |
| 질문 카드와 질문 훅 | [ask-hook.md](ask-hook.md) | `scripts/ask-hook.sh`, `app/` | `scripts/test-ask.sh`, `app/tests/*.js` |
| 하위 세션과 설계 문서 | [child-sessions.md](child-sessions.md) | `scripts/child.py`, `scripts/designdoc.py`, `app/` | `scripts/test-child.sh`, `app/tests/*.js` |
| 앱 뼈대(작업 공간, pty, 창, 설정, 업데이트) | [app-shell.md](app-shell.md) | `app/main.js`, `app/main/*.js`, `app/preload.js`, `app/updater.js` | `app/tests/*.js` |
| 파일 보기 창 도구(폭 끌기, 크게 보기, 확대, 짚기) | [file-preview.md](file-preview.md) | `app/renderer/renderer-prev.js`, `app/renderer/pdf-frame.js`, `app/lib/read-display.js` | `app/tests/read-extras.js` |
| 연결 카드(권한·서비스를 대화 안에서 잇기) | [connect-card.md](connect-card.md) | `app/lib/connect.js`, `app/main/connect-card.js`, `app/renderer/renderer-conn.js`, `scripts/surface_mcp.py` | `app/tests/connect-card.js`, `scripts/test-surface-mcp.sh` |
| 칸(개인·회사 계정 나눠 쓰기) | [spaces.md](spaces.md) | `app/lib/workspace-data.js`, `app/main/spaces.js`, `app/renderer/renderer-spaces.js`, `scripts/spaces.py` | `app/tests/spaces.js`, `scripts/test-spaces.sh` |
| 처음부터 다시 시작(초기화) | [app-reset.md](app-reset.md) | `app/main/inbox-setup.js`, `app/lib/setup-children.js`, `scripts/lib.sh` | `app/tests/*.js`, `scripts/test-reset.sh` |
| 사용자 메뉴, 설정 창, MCP 연결 창, 스킬 「수정」 | [user-menu.md](user-menu.md) | `app/renderer/renderer.js`, `app/renderer/renderer-settings.js`, `app/renderer/renderer-side.js`, `app/main/system.js`, `app/main/inbox-setup.js`, `app/lib/setup-children.js` | `app/tests/*.js` |
| 화면 공통(배색, 글자, 다국어) | [ui-theme.md](ui-theme.md) | `app/renderer/style.css`, `app/i18n.js` | `app/tests/*.js` |
| 기억과 학습 루프(회고, 새벽 정리, 일지, 이력) | [memory-loop.md](memory-loop.md) | `scripts/reflect.sh`, `scripts/dream.sh`, `prompts/` | `scripts/test-journal.sh`, `scripts/test-diary.sh`, `scripts/test-quota.sh` |
| 스스로 익히기(스킬 쓰임·되풀이 세기, 절차 만들기·설치·되돌리기) | [skill-learn.md](skill-learn.md) | `scripts/skill-watch.py`, `scripts/skill-learn.py`, `app/main/notices.js` | `scripts/test-skill-watch.sh`, `scripts/test-skill-learn.sh` |
| 기억 의미 검색(하이브리드, 선택 설치) | [memory-search.md](memory-search.md) | `scripts/recall.py`, `scripts/embed.py`, `scripts/embedc.py` | `scripts/test-embed.sh` |
| 토큰 장부와 토큰 집계(뒤에서 도는 호출의 사용량 기록) | [token-ledger.md](token-ledger.md) | `scripts/tokenlog.py`, `scripts/token-report.py`, `app/lib/base.js`, `app/main/system.js` | `scripts/test-tokenlog.sh`, `app/tests/spaces.js` |
| 매 턴 가볍게 훑기(할 일·결정 바로 적기) | [turn-scan.md](turn-scan.md) | `scripts/turn-scan.sh`, `scripts/turnscan.py`, `prompts/turn-scan-prompt.md` | `scripts/test-turnscan.sh` |
| 스쿼드 | [squads.md](squads.md) | `scripts/squads.py`, `squads/` | `scripts/test-squads.sh`, `scripts/test-lang.sh` |
| 할 일과 일감(코드 이름은 프로젝트) | [todos.md](todos.md) | `scripts/todo_cli.py`, `app/` | `scripts/test-todos.sh` |
| 설치, 명령줄, 상태 표시, 원격 | [cli-install.md](cli-install.md) | `bin/maru`, `install.sh`, `scripts/launchd.sh` | `scripts/test-env.sh`, `scripts/test-install-web.sh`, `scripts/test-optional.sh`, `scripts/test-usage.sh`, `scripts/test-lang.sh` |
| 예약 실행(공고 수집) | [schedules.md](schedules.md) | `scripts/schedule_run.py`, `scripts/schedule_cli.py`, `app/lib/schedules.js`, `app/main/schedules.js` | `scripts/test-schedule.sh`, `app/tests/*.js` |
| 아침 요약(예약 종류 brief) | [brief.md](brief.md) | `scripts/brief_run.py`, `app/lib/schedules.js`, `app/main/schedules.js` | `scripts/test-brief.sh`, `app/tests/schedules.js` |
| 사용자 위젯(말로 만드는 위젯) | [widgets.md](widgets.md) | `scripts/widgets.py`, `app/lib/widgets.js`, `app/main/widgets.js`, `app/renderer/renderer-widgets.js`, `widgets/` | `scripts/test-widgets.sh`, `app/tests/widgets.js` |
| 기능 소개(시점별 사용법 안내) | [tips.md](tips.md) | `app/lib/tips.js`, `app/main/tips.js`, `app/renderer/renderer-tips.js` | `app/tests/tips.js` |
| 오늘의 재주(날짜로 넘어가는 능력 소개) | [tricks.md](tricks.md) | `app/lib/tips.js`, `app/main/tips.js`, `app/renderer/renderer-tips.js` | `app/tests/tips.js` |
| 프로젝트(대화·지침·폴더) | [projects.md](projects.md) | `app/lib/projects.js`, `app/main/projects.js`, `app/renderer/renderer-projects.js`, `scripts/project_rules.py` | `app/tests/projects.js`, `scripts/test-projects.sh` |
| 프로젝트만의 메모리(전체 메모리 사용) | [project-memory.md](project-memory.md) | `scripts/rooms.py`, `scripts/room.sh`, `scripts/mem-room.sh`, `app/main/projects.js` | `scripts/test-rooms.sh`, `app/tests/projects.js` |
| 마루 리캡(상반기·한 해 돌아보기) | [recap.md](recap.md) | `app/lib/recap.js`, `app/main/recap.js`, `app/renderer/renderer-recap.js`, `prompts/recap-*.md` | `app/tests/recap.js` |
| 백업과 되살리기 | [backup.md](backup.md) | `app/lib/backup.js`, `app/main/backup.js`, `app/renderer/renderer-settings.js` | `app/tests/backup.js` |
| 앱 오류 기록과 진단 파일 | [diag.md](diag.md) | `app/lib/diag.js`, `app/main/diag.js`, `app/renderer/renderer-settings.js` | `app/tests/diag.js` |
| 앱 안 알림(토스트, 종 단추 모아 보기, 누르면 그 자리로) | [notices.md](notices.md) | `app/lib/notices.js`, `app/main/notices.js`, `app/renderer/renderer-notices.js`, `scripts/lib.sh` | `app/tests/notices.js`, `scripts/test-notices.sh` |
| 말로 시키는 이름 바꾸기(하위 세션·일감·프로젝트) | [rename.md](rename.md) | `scripts/child.py`, `app/lib/rename.js`, `app/main/children.js`, `app/main/projects.js` | `app/tests/child-rename.js` |
| 화면 글 찾기(⌘F, 읽기 화면 대화) | [find.md](find.md) | `app/lib/find-text.js`, `app/renderer/renderer-find.js`, `app/main/workspaces.js` | `app/tests/find.js` |
| 모바일 화면(폰에서 맥 마루에 붙기, 짝짓기, 허용 목록) | [mobile.md](mobile.md) | `app/lib/mobile.js`, `app/main/mobile.js` | `app/tests/mobile.js` |
| 운영체제 차이(윈도우 지원) | [platform.md](platform.md) | `app/lib/platform.js`, `app/main/platform.js`, `app/tools/postinstall.js` | `app/tests/platform.js` |

## 명세 한 개의 모양

명세는 지금의 동작만 적는다. 이력, 버린 대안, 구현 일화는 적지 않는다. 길이는 150줄 이하로 둔다.

```markdown
# <도메인 이름>
한두 문장: 이 도메인이 하는 일.

## 약속
바꾸면 안 되는 규칙. 번호를 붙인다(R1, R2 …). 한 줄에 한 규칙.

## 흐름
데이터가 지나가는 순서. 5~10단계.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
(앵커는 코드의 `@MX:ANCHOR [이름]` 과 같은 이름이다. 붙일 자리는 그 파일에서 한 번만 나오는 문자열이다)

## 파일과 데이터
이 도메인이 쓰는 파일, 환경 변수, IPC 이름.

## 시험
어떤 명령이 무엇을 확인하는가. 시험이 못 보는 것.

## 이력
docs/plans 의 어느 절이 이 도메인을 다루는가(절 번호만).
```

## @MX 태그

코드 주석에 넣는 표지다. 종류는 다섯이다.

| 태그 | 뜻 | 규칙 |
|---|---|---|
| `@MX:NOTE` | 파일이나 구역의 역할 | 모든 소스 파일의 첫 15줄 안에 하나. 한 줄 |
| `@MX:SPEC` | 이 코드의 명세 | `@MX:NOTE` 나 `@MX:ANCHOR` 의 바로 다음 줄. 값은 저장소 기준 경로 |
| `@MX:ANCHOR` | 여러 곳이 기대는 약속의 시작점 | `[이름]` 을 붙인다. 이름은 저장소에서 하나뿐이다. 명세의 「코드 위치」에 같은 이름이 있다 |
| `@MX:WARN` | 고치면 사고가 나는 곳 | 바로 다음 줄에 `@MX:REASON` 으로 이유를 적는다 |
| `@MX:TODO` | 끝내지 않은 일 | 무엇이 남았는지 한 줄 |

예:

```js
// @MX:ANCHOR [read-can-send] 읽기 화면에서 글을 보내도 되는지 판정한다
// @MX:SPEC docs/specs/reading-view.md
// @MX:WARN 이 함수의 본문은 시험이 해시로 고정한다
// @MX:REASON 규칙이 느슨해지면 셸이나 다른 프로그램에 글이 들어간다
function readCanSend(c) { … }
```

쓰는 규칙:

- 태그는 함수나 구역의 위에 둔다. 함수 본문 안에 넣지 않는다(본문을 해시로 고정한 시험이 있다).
- 한 줄 끝의 `//` 주석 뒤에 코드를 붙이지 않는다.
- 앵커는 아낀다. 기준은 150줄에 하나쯤이다. 앵커가 많으면 지도가 아니라 소음이다.
- 코드를 옮기면 태그도 같이 옮긴다. 약속을 바꾸면 명세의 같은 규칙 번호를 같이 고친다.
- 태그에 사람 이름, 홈 절대 경로, 회사 이름을 넣지 않는다.

찾는 명령:

```bash
grep -n '@MX:ANCHOR' app/lib/*.js          # lib 조각들의 지도
grep -rn '@MX:ANCHOR \[read-' app scripts  # 한 도메인의 앵커
grep -rn '@MX:WARN' app scripts            # 조심할 곳
grep -rln '@MX:SPEC docs/specs/ask-hook.md' app scripts  # 한 명세에 딸린 파일
```

`scripts/test-mx.sh` 가 태그와 명세가 서로 맞는지 확인한다.

## 개발 하네스

규칙을 문서로만 두지 않고 훅과 CI 로 확인한다. 막지는 않고 알린다.

| 장치 | 언제 | 하는 일 |
|---|---|---|
| `scripts/dev-check.sh edit` | `.claude/settings.json` 의 PostToolUse(Write·Edit·MultiEdit) | `app/`·`scripts/`·`bin/` 의 소스를 고치면(저장소 밖 워크트리 포함, 그 트리 기준) `test-mx.sh` 를 돌려 실패 줄을 알리고, 고친 곳 위 40줄 안쪽의 `@MX:WARN` 을 그 `@MX:REASON` 과 함께 알린다 |
| `scripts/dev-check.sh stop` | Stop | 마지막 사용자 글 뒤로 소스를 고쳤는데 `npm test`·`scripts/test-*.sh` 같은 시험 명령이 없으면 경고 한 줄을 띄운다. 서브에이전트의 편집은 세지 않는다 |
| `scripts/lead-guard.sh` | PreToolUse(Read·Grep·Bash) | 총괄 세션이 다른 프로젝트의 소스 코드를 읽거나 검색하면 막고 작업 세션에 맡기라고 알린다. 이 장치만 막는다(child-sessions R25) |
| CI `harness` 잡 | push·PR | `test-mx.sh` 와 `test-devcheck.sh`. 실패하면 CI 가 실패한다 |
| CI `scripts` 잡 | push·PR | `scripts/test-*.sh` 전부. 지금은 참고용(continue-on-error)이다. main 에서 초록이 되면 필수로 바꾼다 |

두 훅은 `docs/specs/README.md` 와 `scripts/test-mx.sh` 가 있는 소스 저장소에서만 돈다. 앱이 관리하는 복사본과 회고 중(`AGENT_REFLECTING`)에는 아무것도 하지 않는다. 시험은 `scripts/test-devcheck.sh` 다.
