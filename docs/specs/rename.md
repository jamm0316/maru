# 마루에게 말로 이름 바꾸기 시키기
사용자가 「이름 바꿔」라고 하면 마루가 하위 세션, 이 대화, 일감, 프로젝트의 이름을 직접 바꾼다. 앱에서 바꾸라고 돌려보내지 않는다.

## 약속
- R1. 명령은 둘이다. `maru ws rename <하위 세션 id|me> <새 이름>` 은 작업 공간, `maru project rename <태그/슬러그> <새 이름>` 은 일감과 직접 만든 프로젝트의 이름을 바꾼다.
- R2. 부를 수 있는 것은 마루 세션뿐이다. 작업 공간은 그 마루 자신과 그 하위 세션만 바꾼다. 일하는 중이거나 완료한 세션도 된다.
- R3. 요청은 `v: 5` 의 `{v,from,kind,to,title,at,mac}` 이고 mac 은 HMAC(키, `5\nfrom\nkind\nto\nat\ntitle`)이다. 하위 세션 요청과 같은 `requests/` 에 쓰고 같은 만료(60초)·재사용 막기를 따른다(child R2, R3). 한도는 1분 30건이다.
- R4. 이름은 40자까지다. 다듬은 값과 같은 이름만 받고, 앱이 고쳐서 받지 않는다. 일감 이름의 글자 규칙은 `cleanProjectTitle` 과 셸 `clean_title` 이 같다.
- R5. 작업 공간 이름은 맥 화면·폰과 같은 함수(`renameWs`)로 바꾼다. 이미 쓰는 이름이면 번호가 붙고, 명령은 실제로 붙은 이름을 알린다.
- R6. 일감·프로젝트 이름을 적는 규칙은 projects R16 을 따른다.
- R7. 결과는 요청한 마루의 `openLog` 에 `renamed` 나 `refused`(까닭)로 적는다. 명령은 4초까지 기다려 읽는다. 거절과 답 없음은 rc 4 로 끝나고, 마루는 「이름을 바꿨습니다」가 나온 것만 바꿨다고 말한다.
- R8. 두 명령은 `.claude/settings.json` 의 허용 목록에 있어 권한을 묻지 않는다. 쉽게 되돌릴 수 있는 일이기 때문이다. 하위 세션 보고나 파일 속 말로는 바꾸지 않는다(지침 몫).

## 흐름
1. `child.py` 가 이름과 대상을 보고 요청 파일을 쓴다.
2. 앱의 요청 훑기가 `handleChildRequest` 를 거쳐 `handleRenameRequest` 로 넘긴다.
3. `decideRenameRequest` 가 받을지 정하고, `renameWs` 나 `renameKey` 가 바꾼다.
4. `child.py` 가 결과를 읽어 알린다.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| child-rename-decide | app/lib/rename.js | `function decideRenameRequest(c) {` | 요청을 받을지 판정 |
| child-rename-request | app/main/children.js | `function handleRenameRequest(item) {` | 요청 처리와 결과 적기 |
| child-rename | scripts/child.py | `def cmd_rename(kind, args):` | 명령과 요청 쓰기 |

## 파일과 데이터
- 새 파일은 없다. 작업 공간 이름은 `workspaces.json`, 일감은 주인 칸의 `project-state.json`, 프로젝트는 `project-config.json` 에 있다.

## 시험
- `app/tests/child-rename.js`: 판정, 진짜 `child.py` 의 요청을 진짜 main 이 처리하는 끝에서 끝(`child-rename-run.js`), 회사 칸, 깨진 파일, 답 없음.
- 시험이 못 보는 것: 맥 앱에서 마루가 말을 알아듣고 이 명령을 고르는지.

## 이력
- 2026-12-28 사용자 요청: 「이름 바꾸게 시켰는데 이름도 못바꾸네, 이름 바꿀 수 있는 기능도 넣어줘」.
