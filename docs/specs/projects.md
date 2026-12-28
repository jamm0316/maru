# 프로젝트(대화·지침·폴더를 한곳에)
사용자가 직접 만드는 「프로젝트」. 이어질 일 하나의 대화, 지침, 폴더를 모아 둔다. 일지와 할 일을 가르는 태그/슬러그 분류는 화면에서 「일감」이라고 부른다(사용자 결정 2026-12-26). 코드와 파일의 이름(`projects.txt`, `maru project`, `scope: project:`)은 바꾸지 않았다.

## 약속
- R1. 기록은 칸마다 둘이다. 설정 `<data>/project-config.json` 과 대화 `<data>/project-sessions.json`. 앱만 쓴다. 파일이 깨졌거나 새 판이거나 틀린 항목이 하나라도 있으면 그 위에 저장하지 않는다(옳은 항목은 보인다). 되살리기나 초기화 뒤에는 앱이 다시 켜질 때까지 적지 않는다.
- R2. 만들기: 이름은 꼭, 설명·폴더는 골라서. 같은 이름의 살아 있는 프로젝트가 있으면 막는다. 열쇠는 어느 칸에서도 쓰지 않은 새 태그로 만들어 기억과 일지가 다른 일감과 섞이지 않게 하고, `maru project add` 로 등록한다. 등록 대기(종료 코드 5)는 성공으로 본다. 등록에 실패하면 설정을 남기지 않는다.
- R3. 고치기: 이름, 설명(80자), 지침(4,000자), 폴더, 고정, 보관만 고친다. 넘치는 글은 자르지 않고 거절한다. 보관은 목록에서만 치운다. 대화와 기억은 그대로이고 다시 꺼낼 수 있다. 삭제는 아직 없다.
- R4. 폴더: 경로는 렌더러에 주지 않고 한 번 쓰는 표(token, 10분)와 줄인 이름만 준다. 마루 폴더와 그 안팎, 홈, 디스크 뿌리는 고를 수 없다. 쓸 때마다 다시 검사한다.
- R5. 지침: 그 프로젝트의 모든 대화에 넣는다. 첫 글에서 한 번, 고친 뒤 다음 글에서 한 번, 압축 뒤에 다시 낸다. 지침이 비었거나 대화를 프로젝트에서 빼면 「이제 따르지 않는다」고 한 번 알린다. 전체 지침과 다르면 프로젝트의 지침이 앞서지만, 안전 규칙과 사용자의 지금 말은 바꾸지 못한다. 시작 훅의 상한(`HOOK_CAP`)에서 지침의 길이를 먼저 뺀다.
- R6. 대화: 프로젝트에서 연 대화의 소속은 처음 볼 때 정하고, 사용자가 뺀 대화를 되살리지 않는다(`key` 가 빈 줄. 뺀 대화에서 `/clear` 로 새로 시작한 대화도 밖에 둔다). 마루 총괄과 하위 세션은 넣을 수 없다. 넣고 빼도 파일과 폴더는 옮기지 않고, 다음 글부터 지침만 바뀐다. 사용자가 직접 연 대화라서 마루에게 보고하지 않는다.
- R7. 새 대화는 고른 폴더에서, 없으면 `<data>/project-files/<태그>/<슬러그>` 에서 열고 첫 글을 바로 보낸다. 첫 글이 너무 길면(16,384바이트) 자르지 않고 알린다. 폴더가 없는 프로젝트는 마루 폴더 안에서 돌므로 래퍼가 총괄의 CLAUDE.md 를 빼고(`claudeMdExcludes`), 뺄 수 없으면 띄우지 않는다. 만들 때 믿는다고 정한 폴더라 처음 여는 신뢰 질문에는 앱이 90초 동안만 「예」를 고른다. 지난 대화를 이어 열 때는 그 폴더가 지금 프로젝트의 폴더와 같을 때만 그렇게 한다(사용자 결정 2026-12-26, child-sessions R34b 와 같은 검사).
- R8. 지난 대화: 열려 있으면 그 작업 공간으로 가고, 아니면 원래 폴더에서 이어 연다. 대화 기록이 없는 줄은 목록에 보이지 않는다.
- R9. 띠: 작업 공간 목록과 「완료」 묶음 아래에 둔다. 「프로젝트」 머리와 「+」, 고정한 것 5개까지, 「모두 보기」. 하나도 없으면 「새 프로젝트」 한 줄. 답을 기다리는 대화가 있으면 주황 점. 접힌 띠에서는 폴더 단추 하나가 같은 목록의 메뉴를 연다. 새 프로젝트는 띠에 자리가 있으면 고정한다.
- R10. 프로젝트 화면은 무대 전체를 덮는 전용 화면이다(사용자 선택 2026-12-26, 배치 A). 위젯과 위젯 칩은 보이지 않고 「돌아가기」와 Esc 가 앞 화면으로 돌린다. 이름, 설명, 새 대화 입력칸, 최근 대화(「내 답 대기」, 「작업 중」, 시각), 오른쪽 단의 지침과 폴더 한 줄씩. 폭이 960px 보다 좁으면 오른쪽 단 대신 입력칸 아래 단추로 보인다. 다시 그릴 때 입력칸은 건드리지 않고(한글 조합이 끊기지 않게), 다른 화면에 갔다 와도 쓰던 첫 글이 남는다.
- R11. 입력칸은 Enter 로 보내고 Shift+Enter 로 줄을 바꾼다. 한글을 조합하는 중의 Enter 는 보내지 않는다. 실패하면 글을 지우지 않고 까닭을 알린다.
- R12. 지침 창은 고친 내용이 있으면 닫기 전에 한 번 더 묻는다(「고친 내용 버리기」). 물은 뒤에 더 고치면 다시 묻는다. 보관은 6초 동안 되돌릴 수 있다.
- R13. 머리줄은 지금 대화가 프로젝트의 대화면 그 이름을 앞에 보이고, 누르면 그 프로젝트로 간다.
- R14. 메모리 창: 오른쪽 단의 「메모리」가 이 프로젝트의 기억을 이름, 한 줄, 고친 날로 보인다(최근 것 먼저). 이 프로젝트의 기억은 `scope` 가 `project:<키>`·`tag:<태그>` 이거나 그 태그를 가진 것이다. 줄을 누르면 한 줄 요약과 본문을 고치거나 지운다. 새로 더하는 칸은 없고 대화에서 「기억해」로 더한다(사용자 결정 2026-12-26). 저장은 모델 없이 `mem-edit.sh set|drop` 이 회고와 같은 잠금·스냅샷·검사로 한다. 연 뒤에 파일이 바뀌었으면 덮지 않고(코드 4), 키처럼 보이는 글은 거절한다(코드 6). 고치면 `verified: user@<날짜>` 를 적고 `stale_after` 를 뺀다. 지우기는 `status: deprecated` 이고 파일은 남는다. 둘 다 직전 한 번을 6초 안에 글자 그대로 되돌릴 수 있다. 고친 내용이 있으면 나가기 전에 한 번 더 묻는다.
- R14b. 목록 아래에 스위치 하나 「전체 메모리 사용」과 「전체 메모리 보기」를 둔다. 끄고 켜는 동작은 [project-memory.md](project-memory.md).
- R15. 회고는 프로젝트의 대화를 읽을 때 그 키를 함께 받아, 이 프로젝트의 일에 관한 기억·일지·할 일을 그 키로 적는다.
- R16. 마루에게 말로 시킨 이름 바꾸기(`maru project rename <태그/슬러그> <새 이름>`, 요청은 rename.md). 일감 이름은 주인 칸의 `project-state.json` 에, 직접 만든 프로젝트면 `project-config.json` 의 이름에도 함께 적는다. 칸은 지금 화면이 아니라 요청한 마루의 칸으로 정한다(개인 칸 마루는 회사 일감도, 회사 칸 마루는 그 회사 것만). 태그·슬러그와 기억·일지는 그대로다. 못 읽은 파일 위에는 쓰지 않고, 둘 중 하나를 못 쓰면 둘 다 바꾸지 않는다.

## 흐름
1. `pj:pick` 으로 폴더를 고르고 `pj:create` 로 만든다. 화면은 `pj:changed` 를 받아 다시 읽는다.
2. `pj:start` 가 작업 공간을 열고 첫 글을 전달 파일로 넘긴다(하위 세션과 같은 길, 머리말 없음).
3. 글을 보낼 때마다 `context-delta.sh` 가 `project_rules.py` 를 부른다. 설정 파일이 없으면 부르지 않는다.
4. 작업 공간 목록을 저장할 때 `noteSessions` 가 대화의 소속·이름·때를 적는다.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| pj-config-read | app/lib/projects.js | `function pjRead(` | 설정 읽기와 검사 |
| pj-key | app/lib/projects.js | `function pjKeyFor(` | 새 태그/슬러그 |
| pj-sessions | app/main/projects.js | `function noteSessions(` | 대화 기록 |
| pj-create | app/main/projects.js | `async function create(` | 만들기 |
| pj-rename-key | app/main/projects.js | `function renameKey(` | 말로 시킨 이름 바꾸기 |
| pj-start | app/main/projects.js | `function start(` | 새 대화 |
| pj-rules | scripts/project_rules.py | `def output(` | 지침 내기 |
| pj-owner | scripts/project_rules.py | `def owner(` | 회고에 프로젝트 알리기 |
| pj-mem-of | app/lib/projects.js | `function pjMemOf(` | 이 프로젝트의 기억인지 |
| pj-mem-write | app/main/projects.js | `async function memWrite(` | 메모리 고치기·지우기 |
| pjx-mem | app/renderer/renderer-projects.js | `async function pjxMem(` | 메모리 창 |
| pjx-rail | app/renderer/renderer-projects.js | `function pjxRail(` | 띠 목록 |
| pjx-open | app/renderer/renderer-projects.js | `function openPjx(` | 화면 열기 |
| pjx-draw | app/renderer/renderer-projects.js | `function pjxDraw(` | 화면 그리기 |

### 조심할 곳
- `app/main/ask.js` 의 `trustYesBlock`: 앱이 대신 「예」를 고르는 것은 하위 세션과 `pjTrust` 가 켜진 작업 공간뿐이다.
- `scripts/maru-claude.sh` 의 `pf_arg`: 폴더 없는 프로젝트에 총괄의 규칙이 실리지 않게 하는 유일한 자리다(R7).
- 가운데 상세를 여는 함수는 모두 `pjxHide()` 를 부른다. 새 상세를 더하면 같이 부른다.

## 파일과 데이터
- `project-config.json`: `{ v: 1, items: { <태그/슬러그>: { name, made, desc, rules, dir, pin, archived, room, usedAt } } }`, 200개까지.
- `project-sessions.json`: `{ v: 1, rows: [{ sid, key, cwd, title, at }] }`.
- `<data>/state/project-rules/<대화 id>`: 마지막으로 낸 지침의 표지(90일).
- 두 기록은 백업에 들어간다([backup.md](backup.md) R5). `project-files/` 는 들어가지 않는다.
- IPC: `pj:list`, `detail`, `pick`, `create`, `patch`, `start`, `open`, `chat`, `mems`, `mem`, `mem-write`, `mem-share`, 이벤트 `pj:changed`.

## 시험
- `app/tests/projects.js`, `scripts/test-projects.sh`, `scripts/test-memedit.sh`(R14).
