# 토큰 장부와 토큰 집계
뒤에서 도는 모델 호출이 토큰을 얼마나 쓰는지 숫자로 남기고, 대화 세션의 사용량은 Claude Code 의 대화 기록에서 소급해 모은다. 줄이는 일의 전과 후를 같은 지표로 비교하려는 것이다. 동작을 바꾸지 않고 기록만 더한다.

## 약속
- K1. 장부는 `logs/tokens.jsonl`(모드 600) 한 줄에 호출 하나다. 키: `t`(시각), `kind`(종류), `model`, `in`·`cw`·`cr`·`out`(입력·캐시 쓰기·캐시 읽기·출력 토큰), `turns`, `ms`, `ok`, `rc`, `fixed`·`var`(고정 프롬프트·변하는 입력의 바이트 수), `mem`(기억 파일 수), `nojson`(결과 JSON 을 못 받음). 프롬프트, 답, 경로, 세션 id 는 적지 않는다.
- K2. 아래 호출은 `--output-format json` 으로 받고 결과의 `usage` 를 적는다. 호출 쪽은 결과 글(`result`)만 이어 쓴다.

  | 종류 | 부르는 곳 |
  |---|---|
  | `reflect-end`·`reflect-tick`·`reflect-compact`·`reflect-sweep` | `scripts/reflect.sh` |
  | `dream` | `scripts/dream.sh` |
  | `mem-edit` | `scripts/mem-edit.sh` |
  | `turn-scan` | `scripts/turn-scan.sh` |
  | `todo-settle` | `scripts/todo-settle.sh` |
  | `schedule`·`brief` | `scripts/schedule_run.py` 의 `run_model` |
  | `mem-when` | `scripts/mem-when.py` |
  | `mem-needed` | `scripts/mem-needed.py` |
  | `skill-watch` | `scripts/skill-watch.py` |
  | `skill-learn` | `scripts/skill-learn.py` |
  | `mempick` | `scripts/mempick.py`(stream-json 의 result 줄) |
  | `done-judge`·`widget`·`sort` | `app/main/children.js`·`widgets.js`·`inbox-setup.js`(`SYS.tokenNote`) |
- K3. 기록은 호출한 일을 막지 않는다. 결과 JSON 을 못 찾으면 받은 글을 그대로 돌려주고(`nojson` 한 줄), 장부를 못 써도 글은 돌려준다. `tokenlog.py` 는 늘 0 으로 끝난다. 시험용 가짜 모델로 돌 때는 적지 않는다.
- K4. 장부가 링크이거나 보통 파일이 아니면 쓰지 않는다. 4MB 를 넘으면 `.1` 로 밀어내고 새로 쓴다.
- K5. 셸·파이썬이 부른 호출은 그 실행의 `$MARU_DATA/logs`(칸마다 따로), 앱이 부른 호출은 `<저장소>/data/logs` 에 적는다.
- K6. `token-report.py sessions` 는 `~/.claude/projects/*/*.jsonl` 의 답마다 있는 `usage` 를 모은다. 같은 `message.id` 는 한 번만 세고, 사람이 쓴 턴만 턴으로 센다(도구 결과·메타·압축 요약 제외). 마루 폴더에서 연 세션은 `lead`, 그 밖은 `other` 로 묶는다. 서브에이전트 호출은 따로 센다.
- K7. `token-report.py ledger <logs>` 는 장부를 종류별로 모은다: 호출 수, 합계, 하루 평균, 캐시 적중률(`cr ÷ (in+cw+cr)`), 호출 입력의 중앙값·상위 10% 값, 고정 비중, 기억 수 대비 입력.
- K8. 두 집계는 읽기만 하고 JSON 으로 낸다. 출력에 글·경로·세션 id 를 담지 않는다.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| token-ledger | scripts/tokenlog.py | `LEDGER = ` | 장부 파일 이름·한 줄의 키·크기 상한(K1·K4) |
| token-ledger-app | app/lib/base.js | `function modelJsonSplit` | 앱 쪽 결과 가르기와 장부 한 줄(K1·K2) |
| token-report | scripts/token-report.py | `MAX_FILE = ` | 집계의 읽기 상한·기간 기본값(K6·K7) |

## 시험
- `scripts/test-tokenlog.sh`: 결과 가르기, 한 줄의 칸, 글·경로를 적지 않음, 링크·크기 상한, 명령줄 통과, 장부 집계, 대화 기록 집계.
- `app/tests/spaces.js`: `modelJsonSplit`, `tokenLedgerLine`.
