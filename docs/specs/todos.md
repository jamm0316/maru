# 할 일과 프로젝트
회고와 새벽 정리가 고른 할 일(`data/todos.txt`)을 명령줄(`maru todo`)과 앱 패널에 보인다. 앱은 프로젝트 목록과 달력도 같은 일지에서 만든다. 사용자의 완료·안 함 표시는 앱이 따로 적는다.

## 약속
- R1. 파일마다 쓰는 쪽이 하나다. `data/todos.txt`, `data/suggestions.txt`, `data/projects.txt`, `data/todo-src.txt`, `data/todos-maru.txt` 는 셸(`apply_todos`, `apply_projects`)이 쓴다. `data/todo-done.txt`, `data/project-state.json` 은 앱이 쓴다. 앱은 셸 파일을 쓰지 않고, 셸은 앱 파일을 읽기만 한다.
- R2. 셸 파일은 신뢰하지 않는 표시 데이터다. 앱과 CLI 는 일반 파일(링크 아님), 크기 상한, UTF-8, 줄 형식을 확인하고 틀린 줄은 버린다.
- R3. 할 일 한 줄은 `태그|중요도|제목|프롬프트`(`|` 정확히 3개)다. 태그는 `[0-9A-Za-z가-힣-]{1,12}` 이고 뒤에 `/슬러그`(`[0-9a-z가-힣-]{1,24}`)를 붙여 프로젝트를 가리킬 수 있다. 중요도는 1~10, 제목은 1~60자, 프롬프트는 0~120자다.
- R4. 프롬프트가 비면 사용자가 직접 할 일이다. 프롬프트가 숫자, `!`, `/` 로 시작하면 셸이 비운다. CLI 와 앱도 같은 검사로 다시 비운다.
- R5. 목록은 최대 12줄이다(회고 병합 결과 상한). 한 번에 새로 받는 것은 7줄이다. 화면, 번호, ⌘ 목록은 완료 표시를 거른 같은 목록을 쓴다.
- R6. 완료·안 함 표시는 최근 7일 안의 것 중 최상위 태그(`/` 앞)와 제목 키가 모두 같은 항목을 가린다. 제목만 같고 태그가 다르면 가리지 않는다. 셸, CLI, 앱이 같은 규칙을 쓴다.
- R7. `todo-done.txt` 는 한 줄 `<epoch초>|<done|skip>|<태그 또는 태그/슬러그>|<제목>`, 최대 200줄, 32768바이트 이하다. 14일 지난 줄은 쓸 때 지운다. 이 바이트 상한은 셸 `textclean.py` 의 상한과 같아야 한다.
- R8. 렌더러는 항목의 위치(index)와 본 문자열(shown)만 보낸다. main 이 자기 목록의 같은 위치 항목과 대조하고, 다르면 `stale` 로 거절한다. 기록하는 태그와 제목은 main 이 가진 값이다.
- R9. 할 일을 눌러도 앱은 Enter 를 보내지 않는다. 입력줄에 채우기만 한다. 출처 세션이 2일 넘었으면 사용자가 "새 세션"이나 "원래 세션"을 고른 곳에만 채운다. 10분 안에 쓴 세션은 확인을 묻는다. 포그라운드가 셸이면 채우지 않는다.
- R10. 프로젝트 완료 판정은 모델이 하지 않는다. 사용자가 앱에서 누른다. 열린 할 일이 남은 프로젝트를 완료로 바꾸면 확인 창을 먼저 띄운다.
- R11. 프로젝트를 다른 카테고리로 옮길 수 없다. 순서 바꾸기는 같은 묶음 안에서만 된다.
- R19. 칸 규칙: 같은 회사 몫(할 일·프로젝트·일지·하루 회고)은 어느 칸에서 보든 그 회사 칸 폴더의 같은 원본에서 같게 보인다. 개인 칸은 개인 + active 회사들, 회사 칸은 자기 회사만 읽는다. 완료 표시·프로젝트 상태는 항목·프로젝트의 주인 칸 파일에만 쓴다(`docs/specs/spaces.md`).
- R12. 달력과 하루 보기는 읽기 전용이다. 일정은 메모리에만 두고 디스크에 쓰지 않는다. 설정에서 캘린더 접근을 끄면 읽지 않는다. 아침 요약은 실행 때 오늘~내일 일정을 env 로만 넘겨 받는다(디스크에 쓰지 않음, brief.md R20).
- R18. 달력의 「오늘」 단추는 오늘이 있는 달을 보이고 오늘 칸에 포커스를 둔다. 하루 보기가 열려 있으면 그 보기와 선택도 오늘로 옮긴다(포커스는 단추에 남는다).
- R14. 「분류 안 된 작업」 묶음(태그만 있는 기록·할 일)은 상세에서 같은 카테고리의 열린 프로젝트로 분류하거나 목록에서 뺄 수 있다. 앱은 일지·할 일 파일을 고치지 않는다. `data/project-ui.json` 의 `unsorted` 에 규칙 `{ at, into? }` 하나를 더한다(태그당 20개, at 오름차순, 같은 날이면 바꾼다). 기록은 날짜가 at 이하인 첫 규칙을 따르고, 할 일은 마지막 규칙을 따른다. into 가 없으면 프로젝트 목록과 상세에서 뺀다(하루 보기에는 태그 묶음으로 남는다). 옮길 프로젝트가 등록에서 사라진 규칙은 없는 것으로 본다(다시 정리할 수 있게). 빼기는 main 이 네이티브 창으로 먼저 묻는다. 판정은 `makeOwnerOf` 하나로 요약·상세·남은 일·하루 보기가 같이 쓴다.
- R17. 열린 프로젝트 가운데 남은 일이 0 인 줄(「확인 필요」를 포함한다)은 목록에서 바로 완료로 옮길 수 있다. 완료 단추는 마우스를 올리거나 키보드 포커스가 있을 때 줄 오른쪽 표시 자리에 보인다. 한 번 누르면 확인 없이 완료로 바꾼다(R10 의 확인은 남은 일이 있을 때만 띄운다). 바꾼 뒤 6초 동안 「되돌리기」를 보이고, 누르면 열림으로 되돌린다. 남은 일이 있는 줄, 분류 안 된 작업 줄, 완료 줄에는 이 단추가 없다.
- R16. 「마루에게 분류 맡기기」(분류 안 된 작업 상세의 단추)는 한 번 누르면 끝까지 뒤에서 돈다(사용자 결정 2026-12-10). 마루 작업 공간의 입력줄·대화는 건드리지 않는다. 앱이 분류 안 된 기록·할 일(최근 것부터 100건씩, id 는 앱이 만든 FNV 해시)과 그 카테고리의 열린 프로젝트를 `data/state/sort/snapshot.json` 에 쓰고, 화면 없는 `claude -p`(sonnet, 도구·MCP 없음, `AGENT_REFLECTING=1`, 저장소 밖 `~/.maru-work` 에서, 10분 제한, 묶음마다 data/logs/sort.log 에 한 줄)에 `prompts/unsorted-sort.md` 와 목록을 표준입력으로 준다. 목록은 100건씩 묶어 남은 것이 없어질 때까지 이어서 돈다(한 번에 30묶음까지, 한 실행에서 넘긴 id 는 다시 넘기지 않는다). 출력의 `+|태그|슬러그|제목` 줄(묶음마다 12개까지, 목록에 있는 카테고리이고 그 키를 쓰는 항목 줄이 있을 때만)은 셸의 `maru project add` 로 등록하고(앱은 projects.txt 를 쓰지 않는다, R1), `<id>|<태그/슬러그>` 또는 `<id>|-` 줄은 `data/state/sort/answer.txt` 에 둔다. 앱은 갱신 때 답을 스냅샷·지금 목록과 대조해(같은 카테고리의 열린 프로젝트만) `project-ui.json` 의 `entrySort`(최대 5000)에 넣고 답 파일을 지운다. 묶음마다 진행을, 끝나면 한 번 결과 수(옮김·뺌·남김·새 프로젝트)를 알린다. 맞는 일감이 없는 실제 작업은 카테고리의 「기타」(`<태그>/misc`)로 모은다(prompts/unsorted-sort.md). 새벽 정리 뒤 하루 한 번(04:00 이후 첫 갱신, 그 시각에 앱이 꺼져 있었으면 다음에 열 때) 저절로 돈다. 그날 시도했음을 `data/state/sort/auto.json` 에 먼저 적어 같은 날 다시 돌지 않는다. 도는 동안 단추는 「분류하는 중…」으로 멈추고 다시 누를 수 없다. 기록별 고름은 태그 규칙(R14)보다 먼저 본다. 고른 프로젝트가 등록에서 빠지면 고르지 않은 것으로 본다.
- R15. 완료 목록은 카테고리별로 묶고(머리글은 접기 단추가 아니다) 묶음 안은 끝낸 날 최신순이다.
- R13. 앱의 「새 프로젝트」 단추(프로젝트 카드 머리의 +)는 프로젝트를 등록하지 않는다. 고정 문장(`proj.new.askLine`) 하나를 마루 작업 공간의 입력줄에 넘길 뿐이다. 읽기 화면이 켜져 있으면 입력창 위 띠로 남기고, 꺼져 있으면 터미널 입력줄에 붙여넣는다. Enter 는 보내지 않는다. 이름은 사용자가 이어 적고, 태그와 슬러그는 마루가 정해 `maru project add` 로 등록한다. 대상과 준비 조건은 「스쿼드 만들기」 요청과 같다(마루 작업 공간이 없거나 준비되지 않았으면 이유를 카드 아래에 보인다). 렌더러는 인자를 보내지 않는다. 채운 뒤의 안내(`proj.new.ok`, `proj.new.held`)는 8초 동안 보인다. 실패 안내는 4초다.
- R19. 목표 장부: 새벽 정리는 할 일 7줄을 쓰는 같은 모델 호출에서 `goals.txt` 도 쓴다(모델 호출을 늘리지 않는다. 지시문: 기억에 적힌 목표만, 지어내지 않는다, 기한은 기억에 적힌 날짜만). 셸 `apply_goals` 가 `$MARU_DATA/goals.txt`(기억 폴더 밖, `todos.txt` 옆, 회사 칸은 그 칸 data)에 매일 통째로 다시 쓴다. 한 줄 `목표|기한|관련 산출물|상태|출처 기억 이름`(정확히 5칸), 10줄까지, 목표 40자·기한은 빈칸이거나 실제 달력 날짜 `YYYY-MM-DD`·산출물 40자·상태 40자·출처 60자, 무해화·비밀값 줄 버림·목표 중복 버림. 틀린 줄은 버리고, 맞는 줄이 0개이거나 모델이 파일을 쓰지 않았으면 장부를 비운다(옛 장부가 낡지 않게). stage 파일이 링크·32KB 초과·UTF-8 아님이면 옛 장부를 그대로 둔다. 모드 600, 임시 파일로 원자적 교체. 기억(OKF) 파일 형식·머리말은 바꾸지 않고 기억 폴더 검사·되돌리기 대상이 아니다. 읽는 쪽은 아침 요약 실행기뿐이다(brief R22). 장부는 칸마다 그 칸 기억에서 쓰므로 회사 목표의 원본은 회사 칸이다. 개인 칸 실행은 active 회사 칸 장부도 `[회사:이름]` 을 붙여 개인 장부와 번갈아 합쳐 10줄까지 읽고, 회사 칸 실행은 자기 장부만 읽는다(R19 칸 규칙과 같다). 앱·CLI 는 읽지 않는다.
- R20. 밀린 회고가 새 할 일을 덮지 않는다. 회고한 세션의 마지막 대화가 1시간 넘게 지났으면(`MARU_SESSION_AT`), 낸 태그의 기존 항목 중 그보다 새 세션에서 왔거나 출처를 모르는 것이 하나라도 있는 태그는 새 줄도 비우기 표지도 넘긴다. 목록에 없던 태그는 더하되, 새 항목과 제목이 같은 줄은 버리고 12줄 상한의 빈자리만큼만 더한다. 개인 칸 회고가 회사 목록에 보낸 줄은 출처를 적지 않으므로 늘 새것으로 본다(밀린 세션끼리는 먼저 돈 쪽이 남는다). 옛 세션이 더한 항목의 출처 시각은 그 세션의 마지막 대화 시각이라, 같은 칸의 밀린 세션을 여러 개 돌려도 순서와 상관없이 가장 새 세션이 이긴다. 까닭(2026-12-22): 어제 세션을 다시 회고하자 오늘 아침의 할 일 2줄이 사라졌다.
- R21. 끝난 할 일은 회고가 바로 뺀다. 회고와 새벽 정리의 지시문에는 지금 할 일 목록(`current_todos_text`, 완료 표시한 것은 뺌)이 들어간다. 회고 병합은 항목 단위다: 새 줄은 더하고(제목이 같으면 바꾼다), `태그|0|기존 제목|까닭` 줄은 최상위 태그와 제목 키가 모두 맞는 그 항목 하나만 빼고(한 번에 8개까지, 일지 한 번 상한과 같다), 말하지 않은 항목은 같은 태그여도 남긴다. 같은 실행이 다시 낸 제목은 빼지 않는다. 같은 태그의 새 줄이 하나라도 버려졌으면(형식 오류·상한·R20) 그 태그에서는 빼지 않는다(고쳐 쓴 할 일이 통째로 사라지지 않게). 뺀 항목은 목록 교체에 성공한 뒤 셸이 일지에 `[결정] (4) @태그/슬러그 할 일에서 뺌: 제목 — 까닭` 으로 적어 새벽 정리가 되살리지 않게 한다. 밀린 회고는 R20 대로 더 새 항목을 빼지 못한다. 새벽 정리에는 자기 칸 설계 문서의 최근 7일 결정(`recent_decisions_text`, 40줄까지)도 넣어 「~ 정하기」 항목과 대조하게 한다. 까닭(2026-12-23): 회고가 목록을 볼 수 없는데 쓰면 그 태그 전체가 바뀌는 규칙이라, 다른 항목을 지울까 봐 할 일을 쓰지 않고 넘어갔다(회사 칸 12-22 회고 36번 가운데 갱신 11번).
- R22. 기존 `todos.txt` 를 못 읽어도 할 일을 버리지 않는다. 깨진 바이트가 있으면 그 줄만 버리고 나머지를 이어 쓴다. 깨졌거나 상한을 넘은 원본은 `todos.txt.bak`(600, 앞선 것은 `.bak2`)에 남긴다. 잠깐의 읽기 오류(권한·열린 파일 수)면 그 실행의 할 일 반영을 거부하고 기존 목록을 그대로 둔다. 기존 파일이 링크면 예전처럼 새 목록만 쓴다(링크 대상은 건드리지 않는다).
- R23. 할 일 목록에는 사용자가 판단하거나 직접 움직여야 하는 것만 보인다(사용자 결정 2026-12-23). 모델은 줄마다 다섯째 칸에 몫을 적는다: `decide`(사용자가 정해야 풀리고 되돌리기 어려운 선택), `act`(사용자만 할 수 있는 행동, 기한이 있는 개인 일), `maru`(그 밖의 확인·조사·고치기·작은 선택, 애매하면 이것). `todo_share.py` 가 나눠 앞의 둘은 `todos.txt`(4칸 그대로), `maru` 는 `todos-maru.txt`(같은 4칸, 12줄, 모드 600)에 쓴다. 다섯째 칸이 없거나 모르는 낱말이면 사용자 몫이다(조용히 사라지지 않게). 같은 항목은 한쪽에만 있다: `maru` 로 다시 내면 사용자 목록에서 옮기고(끝난 일로 일지에 적지 않는다), 사용자 목록에 있으면 마루 몫에서 뺀다. 빼기 줄과 완료 표시는 두 목록에 모두 듣는다. 밀린 회고(R20)는 마루 몫의 빈자리에 더하기만 한다. 상한은 옛 항목부터 자르고 방금 옮긴 것은 자르지 않는다. 마루 몫 파일을 읽을 수 없으면 모두 사용자 몫으로 두고, 깨진 줄은 그 줄만 버리며 원본을 `.bak` 에 남긴다. 칸 옮기기(`space_move.py`)도 두 목록을 같이 옮긴다. 정리가 맞는 `maru` 줄만 내면 사용자 목록과 추천을 비우고, 몫을 하나도 적지 않았거나 마루 줄이 모두 틀린 정리는 마루 몫을 건드리지 않는다. 사용자 몫은 회고 한 번에 3줄, 새벽 정리에 5줄까지라고 지시문이 정한다.
- R24. 마루 몫은 앱 패널·`maru todo`·아침 요약에 나오지 않고, 마루 세션의 시작 컨텍스트(`todo_share.context`, 12줄, 과거 자료 표시)에만 들어간다. 하위 세션과 다른 폴더의 세션에는 넣지 않는다. 개인 칸은 회사 몫도 출처를 붙여 함께 넣는다. 마루가 이 목록으로 하는 일의 범위는 `CLAUDE.md` 「위임 원칙」이 정한다.
- R25. 끝난 할 일은 마루가 스스로 확인해 뺀다. 회고가 끝날 때 `todo-settle.sh` 를 떼어 부른다(칸마다 두 시간에 한 번까지, 사용량 게이트를 따른다, `MARU_TODO_SETTLE=0` 이면 끔. 새벽 정리가 부른 밀린 회고에서는 부르지 않는다). 두 목록의 항목을 번호로, 근거(최근 3일 일지의 `[한 일]`·`[결정]`, 최근 7일 결정, 최근 작업 폴더 5곳의 3일치 커밋, 항목에 적힌 GitHub PR 의 상태)도 번호로 묶어 도구 없는 모델에 한 번 묻는다. 실제로 있는 근거 번호를 댄 판정만 받아 한 번에 8개까지 `apply_todos` 의 빼기 줄로 넘기고 일지에 남긴다(R21). 모델을 부르는 동안에는 잠금을 쥐지 않는다. git·gh 는 읽기 명령만 부르고, 실패하면 그 근거만 빠진다.
- R26. PR 번호는 저장소마다 겹치므로, 할 일에 저장소와 번호가 함께 적혀 있을 때만 PR 상태를 근거로 쓴다. `owner/name#12`·`…/pull/12` 는 적힌 저장소만 본다. 그 밖에는 할 일(태그·슬러그·제목·프롬프트)에 최근 작업 저장소의 GitHub 이름이 정확히 하나 있을 때만 그 저장소로 본다(없거나 둘 이상이면 쓰지 않는다. 일지·결정 근거로는 여전히 뺄 수 있다). PR 상태는 그 PR 을 가리키는 할 일만, 같은 번호가 적힌 커밋은 그 저장소의 PR 을 가리키는 할 일만 근거로 댈 수 있고, 어긴 판정은 버린다.

## 흐름
1. 세션이 끝나면 회고(`reflect.sh`)가 `todos.txt` 후보를 내고 `apply_todos ... merge` 가 검증해 병합한다. 새 줄은 더하고 끝난 항목만 빼며 나머지는 둔다(R21).
2. 새벽 정리(`dream.sh`)는 지금 목록·일지·최근 결정을 대조해 `apply_todos` 를 replace 모드로 불러 목록 전체를 바꾼다. 중요도 높은 7개만 남긴다.
3. `apply_todos` 는 성공하면 프롬프트가 있는 항목으로 `data/suggestions.txt` 도 다시 만들고, 출처 세션을 `data/todo-src.txt` 에 적는다.
4. 앱의 `refresh()`(30초마다)가 `todos.txt` 를 읽는다. 유효한 항목이 없으면 `suggestions.txt` 를 태그 `추천`, 중요도 5 의 항목으로 바꿔 쓴다.
5. `filterTodos` 가 `todo-done.txt` 의 최근 표시를 걸러 `cache.todos` 를 만든다. `panels()` 가 출처 힌트(폴더 이름과 시각만)를 붙여 렌더러에 준다.
6. 렌더러가 태그별 머리글, 별(중요도 7 이상), 제목, 프롬프트, 완료·안 함 단추를 그린다. 프롬프트가 있는 항목을 누르면 `todos:open` 이 출처 세션으로 이동해 입력줄에 채운다. 출처가 없으면 `quest:fill` 로 마루 세션에 채운다.
7. 단추를 누르면 `todos:mark` 가 `todo-done.txt` 에 쓰고 목록과 프로젝트 요약을 다시 만든다. 되돌리기(`todos:undo`)는 main 이 준 id 만 받는다.
8. `maru todo [번호]` 는 같은 파일을 읽어 태그별로 번호와 함께 보인다. 번호를 주면 프롬프트를 클립보드에 복사한다(전송하지 않는다).
9. 프로젝트 요약(`buildProjects`)은 `projects.txt`, 일지 항목, `project-state.json`, 열린 할 일 수를 합쳐 만든다. 달력(`buildMonthSummary`)은 일지와 하루 회고와 일정 수를 센다.

## 코드 위치
| 앵커 이름 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| todo-cli-load | scripts/todo_cli.py | `def load_todos(path)` | `todos.txt` 를 엄격히 읽는다(64KB, 12줄) |
| todo-cli-hide-done | scripts/todo_cli.py | `def hide_done(` | 최근 7일 완료 표시를 뺀다 |
| todo-cli-main | scripts/todo_cli.py | `def main(argv` | 목록 출력과 번호로 복사 |
| todo-apply | scripts/lib.sh | `apply_todos() {` | 모델 출력 검증, 병합·교체, 정렬, 완료 표시와 출처 처리 |
| todo-share-split | scripts/todo_share.py | `def split(` | 다섯째 칸으로 사용자 몫과 마루 몫을 나눈다(R23) |
| todo-share-apply | scripts/todo_share.py | `def apply(` | 마루 몫 `todos-maru.txt` 병합·교체(R23) |
| todo-settle-prompt | scripts/todo_settle.py | `def cmd_prompt(` | 남은 할 일과 근거를 번호로 묶는다(R25) |
| todo-settle-pr | scripts/todo_settle.py | `def pr_facts(` | 저장소와 번호가 함께 적힌 PR 만 근거로(R26) |
| todo-settle-parse | scripts/todo_settle.py | `def cmd_parse(` | 근거 번호가 있는 판정만 빼기 줄로(R25) |
| todo-current | scripts/lib.sh | `current_todos_text() {` | 회고·새벽 정리 지시문에 넣을 지금 할 일 목록(R21) |
| goals-apply | scripts/lib.sh | `apply_goals() {` | 목표 장부 검증과 통째 교체(R19) |
| todo-parse | app/lib/todos-input.js | `function parseTodos(` | 앱 쪽 엄격 파서(셸과 같은 규칙) |
| todo-resolve | app/lib/todos-input.js | `function resolveTodos(` | `todos.txt` 우선, 없으면 `suggestions.txt` |
| todo-done-parse | app/lib/todos-input.js | `function parseTodoDone(` | 완료 표시 파일 읽기 |
| todo-filter | app/lib/todos-input.js | `function filterTodos(` | 표시된 항목을 목록에서 뺀다 |
| todo-src-parse | app/lib/todos-input.js | `function parseTodoSrc(` | 출처 세션 파일의 줄 검증 |
| todo-open-decide | app/lib/todos-input.js | `function decideTodoOpen(` | 전환, 이어 열기, 새로 열기를 정한다 |
| todo-open-ipc | app/main/open-past.js | `ipcMain.handle('todos:open'` | 할 일 클릭을 받아 세션으로 이동 |
| todo-mark-ipc | app/main/open-past.js | `ipcMain.handle('todos:mark'` | 완료·안 함을 기록 |
| todo-panel-render | app/renderer/renderer-side.js | `if (!p.todos.length) q.append(el('div', 'empty', T('todo.empty')));` | 할 일 패널을 그린다 |
| todo-projects-build | app/lib/workspace-data.js | `function buildProjects(` | 프로젝트 요약(열림, 완료, 분류 안 됨) |
| todo-proj-done-row | app/renderer/renderer-side.js | `async function doneFromRow(` | R17 목록 줄의 완료 단추(`.proj-done`)와 되돌리기 안내 |
| todo-cal-render | app/renderer/renderer.js | `function renderCal()` | 달력 카드를 그린다 |
| (앵커 없음) | app/lib/workspace-data.js | `function makeOwnerOf(` | 기록·할 일이 속한 곳(프로젝트, 분류 안 됨, 뺌)을 정한다 |
| (앵커 없음) | app/main/inbox-setup.js | `ipcMain.handle('projects:sort-unsorted'` | 분류 안 된 작업을 분류하거나 목록에서 뺀다 |

### 조심할 곳
- `app/lib/todos-input.js` 의 `function titleKey(` 와 `scripts/textclean.py` 의 `def title_key(` — @MX:WARN 후보. 이유: 두 함수의 제목 정규형이 어긋나면 앱이 가린 항목을 셸이 되살린다. 완전히 같지는 않다(코드 주석이 "근사"라고 적음).
- `app/lib/todos-input.js` 의 `const TODO_DONE_MAX_BYTES = 32768` — 이유: 셸 상수와 다르면 셸이 파일 전체를 무시해 완료 표시가 모두 풀린다. 시험이 두 값을 대조한다.
- `app/main/open-past.js` 의 `ipcMain.handle('todos:open'` — 이유: 출처 세션의 폴더와 기록 경로를 main 이 다시 확인하지 않으면 렌더러가 임의 폴더로 세션을 열게 된다. Enter 를 보내면 안 된다(R9).
- `scripts/lib.sh` 의 `apply_todos() {` — 이유: 회고와 새벽 정리가 같은 잠금 안에서 부른다. 병합과 교체 모드가 섞이면 다른 태그의 할 일이 사라진다.

## 파일과 데이터
- `data/todos.txt`(셸 쓰기, 32KB 상한으로 씀, 읽는 쪽 64KB), `data/suggestions.txt`, `data/todo-done.txt`(앱), `data/todo-src.txt`(셸, 모드 600, 줄 `<epoch>|<세션 uuid>|<cwd>|<태그[/슬러그]>|<제목 키>`, 30일, 100줄, 64KB).
- `data/todos-maru.txt`(셸, `todo_share.py`, 마루 몫, R23). `data/state/todo-repos.txt`(최근 작업 폴더 5줄)·`todo-settle.at`(마지막 확인 시각, R25).
- `data/goals.txt`(셸, `apply_goals`, 새벽 정리가 매일 통째로 씀, 줄 `목표|기한|관련 산출물|상태|출처 기억 이름`, 10줄): 할 일이 아니라 아침 요약의 후속 작업 엮기 재료다(memory-loop R51, brief R22). 앱·CLI 는 읽지 않는다.
- `data/projects.txt`(셸, 줄 `태그|슬러그|제목`), `data/project-state.json`(앱, `{ "<태그/슬러그>": { status, doneAt?, title?, mergedInto? } }`).
- 일지 줄은 4칸 `kind|중요도|태그|문장`, 날짜 파일에는 `@태그/슬러그 문장` 으로 적힌다.
- 할 일 확인(R25)의 환경 변수: `MARU_TODO_SETTLE=0`(끄기), `TODO_SETTLE_MODEL`(기본 sonnet), `TODO_SETTLE_EVERY`(초, 기본 7200), `TODO_SETTLE_TIMEOUT`. 시험 훅 `TODO_SETTLE_FAKE_MODEL` 은 `REFLECT_ALLOW_FAKE=yes-i-am-testing` 이 함께 있을 때만 듣고, 그 값만 있으면 모델을 부르지 않는다.
- 환경 변수: `MARU_DATA`, `MARU_HOME`(CLI 가 data 폴더를 찾는다). 앱 시험용 `MARU_APP_UI=project|day`(지어낸 프로젝트·일지).
- 주요 IPC: `panels:get`, `quest:fill`, `todos:open|retry-fill|mark|undo`, `projects:detail|set-status|rename|merge|set-collapsed|reorder|continue|sort-unsorted|ask-maru-sort`, 알림 `proj:sorted`, `days:month|detail`.

## 시험
- `bash scripts/test-todos.sh` 는 임시 폴더에서만 돈다(실제 홈과 `data/` 를 건드리지 않고, 진짜 claude 를 부르지 않는다). 보는 것: `apply_todos` 검증·무해화·정렬·7개 상한·merge 규칙·12줄 상한, `maru todo`, 완료 표시 거르기, 출처 세션 파일, 태그 일지와 기억 색인, 일지 보관, `dream.sh` 의 순서와 변조 검사, 프로젝트 레지스트리(`apply_projects`, `maru project list|add`, 200개 상한), 셸과 앱 파서 교차 검증(node).
- 앱 쪽은 `cd app && npm test` 가 본다. 달력과 프로젝트 패널의 실제 화면은 시험이 못 본다. 확인하지 못함.

## 이력
- 이 도메인 전용 `docs/plans/` 문서는 확인하지 못함. 규칙의 원문은 `CLAUDE.md` 「학습 루프」, `docs/manual.ko.md` 「앱의 달력과 프로젝트 목록」, `scripts/lib.sh` 의 `apply_todos` 위 주석이다.
