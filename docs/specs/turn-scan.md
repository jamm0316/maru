# 매 턴 가볍게 훑기
세션 끝 회고(memory-loop)를 기다리지 않고, 답이 끝날 때마다 그 한 턴에서 새 할 일과 사용자가 정한 결정을 바로 적는다. 기억 저장 세 겹 중 가운데 겹이다: (1) 지시문과 도구(`maru remember`·`maru decide`), (2) 이 훑기, (3) 세션 끝 회고가 놓친 것을 줍고 겹친 것을 합친다.

## 약속
- T1. `journal-tick.sh`(Stop·PreCompact 훅)는 30분 간격 검사 앞에서 `turn-scan.sh hook` 을 떼어 내 부른다. 훅은 세션을 막지 않는다: 항상 exit 0, 표준출력 없음. `AGENT_REFLECTING` 이 있거나 `MARU_TURN_SCAN=0` 이면 아무것도 하지 않는다. Stop 만 다룬다.
- T2. `turnscan.py extract` 는 대화 기록 끝 512KB 에서 마지막 사용자 글(도구 결과·메타 제외, 앞에 붙은 `<reply-to>…</reply-to>` 같은 블록은 떼고 남은 글이 `<`로 시작하면 제외, 3,000자)과 그 뒤 답 글(끝 1,500자)을 읽는다. 사용자 글이 결정 단서(`DECIDE_RE`: 하기로, ~로 하자, 결정, 앞으로는 …)나 할 일·기한 단서(`TODO_RE`: 까지, 내일, 요일, 날짜, 마감, 해야 …)에 걸릴 때만, 그리고 같은 세션의 같은 글을 처음 볼 때만(`state/turnscan.seen`, 300개, 파일 잠금) 작업 파일(`state/turnscan/<sid>.<초>.json`)을 만든다.
- T3. `turn-scan.sh run` 은 하루 `TURN_SCAN_DAY_MAX`(60)번까지(파일 잠금으로 센다) `claude -p --model haiku --tools "" --strict-mcp-config --setting-sources ""`(도구·MCP·사용자 설정 없음, `MARU_WORK` 에서, 90초)를 부른다. 지시문(`prompts/turn-scan-prompt.md`, en 판 있음)은 오늘 날짜·등록된 프로젝트 목록·턴 글을 「데이터」로 표시해 넣는다(`{{`·`}}` 제거).
- T4. 모델 출력은 `T|범위|중요도|제목|프롬프트|몫`(할 일, 몫은 todos.md R23. 없으면 사용자 몫)와 `D|태그/슬러그[,…]|문장|맥락|ask|auto`(결정 후보) 줄만 받는다. 각 3줄까지. 범위는 유효한 태그, 슬러그가 있으면 등록된 프로젝트여야 한다. 결정 키는 등록된 태그/슬러그만. 사용자 글에 결정 단서가 없으면 결정 후보를 버린다(답 글에서 나온 결정을 마루가 혼자 적지 않게. 세션 끝 회고가 대화 전체로 다시 가린다). 제어 문자·비밀값 모양 줄은 버린다.
- T5. 할 일은 더하기만 한다. `apply_todos … merge` 가 낸 줄의 태그 항목을 통째로 바꾸므로, 그 태그의 기존 줄을 앞에 함께 내고 다른 태그까지 포함해 제목이 같은 것(`title_key`)은 뺀다. 그 태그의 기존 줄과 새 줄이 7개(`apply_todos` 의 새 항목 상한)를 넘으면 기존 할 일이 밀려나므로 이번 턴은 할 일을 적지 않는다. 결정 후보는 `apply_decision_candidates` 로 넣어 memory-loop R24 의 「묻지 않고 마루가 적은 뒤 되돌리기」 원칙을 그대로 따른다. 할 일 목록 읽기(해석)와 두 적용은 회고와 같은 잠금(`state/lock.d`, 2분까지 기다림)을 쥔 채 하며, 못 얻으면 버리고 로그에 남긴다(세션 끝 회고가 다시 줍는다).
- T6. 로그는 `logs/reflect.log` 에 `[turn]` 으로 한 줄씩 남긴다(건너뜀 까닭·적은 수). 사용자 글은 남기지 않는다.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| turn-scan-cues | scripts/turnscan.py | `DECIDE_RE = ` | 모델을 부를지 정하는 낱말 규칙(T2) |

## 파일과 데이터
- `data/state/turnscan/`(작업 파일, 날짜별 호출 수), `data/state/turnscan.seen`.
- 환경 변수: `MARU_TURN_SCAN=0`(끄기), `TURN_SCAN_MODEL`, `TURN_SCAN_TIMEOUT`, `TURN_SCAN_DAY_MAX`. 시험 훅: `TURN_SCAN_FAKE_MODEL` 은 `REFLECT_ALLOW_FAKE=yes-i-am-testing` 이 함께 있을 때만 `claude` 를 대신한다(지시문은 표준입력).

## 시험
- `scripts/test-turnscan.sh`: 낱말 거르기, 한 번만, 도구 결과 줄 무시, 출력 검증, 더하기만, 결정 후보 줄, 가짜 모델로 run 전체, 하루 상한, 회고 중·표준출력 없음.
