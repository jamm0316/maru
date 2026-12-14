# 스쿼드
스쿼드는 총괄 1명과 팀원 1~6명으로 된 팀이다. `scripts/squads.py` 가 폴더를 검증해 `claude --agents` 용 JSON 을 만들고, `scripts/maru-claude.sh` 가 그 JSON 을 세션에 붙인다.

## 약속
- R1. 위임은 2단계까지다. 마루가 총괄을 부르고 총괄이 팀원을 부른다. 팀원 파일의 `Agent` 도구는 제거하고 경고한다.
- R2. 에이전트 이름은 코드가 만든다: `sq-<slug>-lead`, `sq-<slug>-session`, `sq-<slug>-<role>`. 파일 안의 `name` 은 이름에 쓰지 않는다.
- R3. slug 와 role 은 `[a-z0-9][a-z0-9-]{0,19}` 이다. role `lead`, `session`, `squad` 와 `-lead`, `-session` 으로 끝나는 role 은 예약돼 거부한다.
- R4. 고정 안전 머리말은 코드(`squads.py`)에 있다. 스쿼드 파일이 덮어쓰지 못한다. 머리말에는 코드가 만든 이름만 넣는다.
- R5. 스쿼드 파일에서 온 이름·설명은 머리말 끝 표지 뒤에 "신뢰하지 않는 정보"로 붙인다. `[ ]` 는 `( )` 로, `< >` 는 `‹ ›` 로 바꾼다. 머리말 표지를 흉내 내면 위험 신호다.
- R6. 형식 검증: 링크 거부, 하위 폴더 불가, 파일당 16KB, 머리말은 한 줄 `key: value`(중복 키 거부), `squad.md` 의 `name` 24자·`description` 200자·`tags` 5개 이하, 에이전트 `description` 300자 이하.
- R7. `model` 은 `haiku|sonnet|opus|inherit` 중 하나다. `tools` 는 허용 목록(`Read Grep Glob Bash Edit Write WebFetch WebSearch Agent Skill TodoWrite NotebookEdit`)에 있는 이름만 남기고 나머지는 그 이름만 제외·경고한다.
- R8. 위험 신호(규칙 무시 문구, 팀원의 `Bash`·`Write`·`Edit` 등)는 차단이 아니다. 단 `install` 은 위험 신호가 있으면 `--ack-warnings` 없이 거부한다.
- R9. 팀원 `skills` 는 팀원당 3개까지, `SKILL.md` 하나 32KB, 팀원당 합계 48KB 이하다. 한도를 넘거나 없는 스킬은 그것만 빼고 경고한다. 총괄의 `skills` 는 무시한다.
- R10. 같은 slug 면 개인(`data/squads/`)이 내장(`squads/`)을 이긴다. 개인 것이 거부되면 내장을 쓰고 알린다.
- R11. 언어가 en 이면 `squads-en/<slug>` 가 같은 slug 의 `squads/<slug>` 를 대체한다. `squads/` 에 없는 slug 의 영어 변형은 무시한다.
- R12. 상한: 스쿼드 12개, 전체 JSON 96KB(넘으면 뒤 스쿼드부터 제외), 에이전트 이름이 겹치면 뒤 스쿼드를 제외한다.
- R13. `install` 은 검사한 바이트 그대로 쓴다. 이미 있으면 `--replace` 일 때만 기존 것을 `data/squads-trash/` 로 옮긴다. `remove` 도 휴지 폴더로 옮길 뿐 영구 삭제하지 않는다.
- R14. `propose`(회고 전용)는 제안함 `data/squad-proposals/` 에 최대 10개까지 둔다. 자동 설치는 없다.
- R15. `maru-claude.sh` 는 어떤 실패에도 스쿼드 없이 `claude` 를 띄운다. `MARU_NO_SQUADS=1` 이어도 같다.
- R16. 환경 변수 `MARU_CHILD_SQUAD=<slug>` 는 `session-agent <slug>` 가 그 slug 를 출력하고 현재 JSON 에도 `sq-<slug>-session` 키가 있을 때만 `--agent` 가 된다. 아니면 한 줄 안내 후 팀 없이 뜬다.
- R17. 내장 스쿼드는 목록(카탈로그)이다. 켜짐 목록 `data/squads-enabled.txt` 에 있는 내장만 싣는다. 파일이 없으면 `squads/defaults.txt`, 그것도 없으면 내장 전부를 켠다. 개인 스쿼드는 늘 싣는다.
- R18. 켜짐 목록이 링크·폴더이거나 4KB 를 넘으면 내장을 하나도 켜지 않는다. 형식이 틀린 줄과 목록에 없는 slug 는 빼고 알린다. 꺼진 내장의 검증 실패는 제외 목록에 올리지 않는다.
- R19. `use` 는 내장 목록에 있는 slug 만 받고 켜짐 목록을 통째로 바꾼다(임시 파일 후 교체, 링크면 거부). 쓰기 전에 그 목록으로 JSON 을 만들어 보고, 상한·충돌로 빠지는 내장이 있으면 거부한다. `--default` 는 켜짐 목록을 휴지 폴더로 옮긴다.
- R20. 이미 설치된 스쿼드와 겹치는 제안은 알리지 않는다. `propose` 는 slug 가 개인·내장에 있거나 `name` 이 다른 설치된 스쿼드와 같으면(대소문자·앞뒤 공백 무시) 거부한다. `check --json` 은 `existsName` 을 낸다. 앱 승인함은 겹치는 제안을 올리지 않고 `remove --proposal` 로 휴지 폴더에 옮긴다(앱은 설치된 스쿼드를 덮어쓰지 않아 알려도 설치할 수 없기 때문).

## 흐름
1. 사용자가 `maru`(= `maru-claude.sh`)로 세션을 띄운다.
2. `maru-claude.sh` 가 `lib.sh` 를 soft 모드로 불러 `python3` 를 확인하고 `squads.py json` 을 실행한다.
3. `collect()` 가 내장·개인(en 이면 영어 변형 포함)을 읽어 `load_squad` 로 검증하고, 켜진 내장만 남겨 개인과 병합한다.
4. `make_json()` 이 `build_agents` 로 에이전트를 만들고 96KB 를 넘기면 뒤 스쿼드를 뺀다.
5. JSON 이 `{"sq-` 로 시작하면 `claude --agents "$json"` 으로 exec 한다. 아니면 `claude` 를 그대로 exec 한다.
6. 하위 세션이면 `MARU_CHILD_SQUAD` 를 검사해 `--agent sq-<slug>-session` 을 더한다.
7. 첫 만남 스킬은 `catalog --json` 으로 목록을 보고, 사용자 승인 뒤 `use <slug>...` 로 켠다. 직접 입력한 직군의 팀은 제안함 초안 → `check` → `install` 로 들인다.
8. 앱은 `squads.py meta` 로 프롬프트 없는 목록을 읽고, `check --json` 의 `digest` 와 `install --expect-digest` 로 검토한 내용만 설치한다.

### 파일 모양 (`squads/<slug>/`, `squads-en/<slug>/`)
| 파일 | 머리말 | 본문 |
|---|---|---|
| `squad.md` | `name`, `description`, 선택 `tags: [a, b]` | 없음(무시) |
| `lead.md` | `description`, `model`, `tools` | 총괄 프롬프트(필수) |
| `<role>.md` | `description`, `model`, `tools`, 선택 `skills` | 팀원 프롬프트(1~6개) |

`sq-<slug>-session` 은 파일이 아니라 코드가 `lead.md` 본문으로 만든다. `tools`·`model` 을 붙이지 않고 팀원 목록에도 나오지 않는다.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| squad-paths | scripts/squads.py | `PERSONAL_DIR = os.path.join(DATA, "squads")` | 내장·영어·개인·휴지·제안 폴더 위치 상수 |
| squad-risk-patterns | scripts/squads.py | `RISK_PATTERNS = [` | 위험 신호를 찾는 정규식 목록 |
| squad-preambles | scripts/squads.py | `COMMON_RULES = """공통 규칙:` | 고정 안전 머리말(총괄·팀원·세션, ko·en) |
| squad-read-regular | scripts/squads.py | `def read_regular(path, rel):` | 링크 거부·크기 상한으로 파일을 읽는다 |
| squad-load | scripts/squads.py | `def load_squad(path, slug):` | 폴더 하나를 검증해 스쿼드 dict 로 만든다 |
| squad-build-agents | scripts/squads.py | `def build_agents(sq):` | 머리말을 붙여 에이전트 JSON 항목을 만든다 |
| squad-collect | scripts/squads.py | `def collect():` | 내장·개인 병합, 개수 상한, 이름 충돌 제외 |
| squad-make-json | scripts/squads.py | `def make_json():` | 96KB 상한을 지켜 최종 JSON 을 만든다 |
| squad-catalog | scripts/squads.py | `def cmd_catalog(args):` | 내장 목록과 켜짐 여부를 보여 준다 |
| squad-use | scripts/squads.py | `def cmd_use(args):` | 켤 내장 스쿼드 목록을 쓴다 |
| squad-session-agent | scripts/squads.py | `def cmd_session_agent(args):` | 하위 세션이 쓸 수 있는 slug 인지 답한다 |
| squad-install | scripts/squads.py | `def cmd_install(args):` | 검증·위험 신호 확인·교체·복원을 하며 설치한다 |
| squad-propose | scripts/squads.py | `def cmd_propose(args):` | 회고가 낸 제안을 제안함에 둔다 |
| squad-cli | bin/maru | `exec python3 -I "$MARU_HOME/scripts/squads.py" "$sub" "$@" ;;` | `maru squad` 하위 명령을 `squads.py` 로 넘긴다 |
| squad-launch-json | scripts/maru-claude.sh | `squads.py" json </dev/null)` | JSON 생성 실패를 빈 값으로 삼켜 폴백한다 |
| squad-launch-session | scripts/maru-claude.sh | `sess=$(python3 -I "$SCRIPTS/squads.py" session-agent "$csq"` | `--agent` 를 붙일지 정한다 |
| squad-launch-exec | scripts/maru-claude.sh | `"{\"sq-"*) exec claude --agents "$json"` | 스쿼드가 있을 때만 `--agents` 로 exec 한다 |

### 조심할 곳 (@MX:WARN)
| 파일 | 붙일 자리 | 이유 |
|---|---|---|
| scripts/squads.py | `COMMON_RULES = """공통 규칙:` | 모든 팀원이 받는 안전 규칙이다. 약하게 고치면 스쿼드 전체의 삭제·발신·결제 금지가 풀린다 |
| scripts/squads.py | `def sanitize_embed(s):` | 파일에서 온 문자열이 고정 머리말 표지를 흉내 내지 못하게 막는 유일한 변환이다 |
| scripts/squads.py | `def cmd_install(args):` | 검사한 바이트와 설치한 바이트가 같아야 한다. 교체 도중 실패하면 기존 스쿼드를 되돌리는 경로가 있다 |
| scripts/maru-claude.sh | `if [ -n "$SCRIPTS" ] && [ -z "${MARU_NO_SQUADS:-}" ]; then` | 이 폴백이 깨지면 스쿼드 문제 하나로 마루 세션이 뜨지 않는다 |
| scripts/maru-claude.sh | `case "$json" in *"\"$sess\":{"*) ;; *) sess="" ;; esac` | `session-agent` 호출과 JSON 생성 사이에 스쿼드가 바뀌어도 없는 에이전트를 `--agent` 로 넘기지 않게 한다 |

## 파일과 데이터
- 폴더: `squads/`, `squads-en/`(내장 목록, 추적; `squads/defaults.txt` 는 기본 켜짐 목록), `data/squads-enabled.txt`(사용자 켜짐 목록), `data/squads/`(개인), `data/squads-trash/`(휴지), `data/squad-proposals/`(제안함, `<slug>.note.txt` 메모 포함).
- 명령: `squads.py json|meta|list|catalog [--json]|use <slug>...|--none|--default|session-agent <slug>|check [--json] <폴더>|install <폴더> [--replace] [--ack-warnings] [--expect-digest <sha256>]|remove [--proposal] <slug>|propose <폴더>`. `maru squad` 는 이 중 `list|catalog|use|check|install|remove` 만 연다.
- 환경 변수: `MARU_DATA`, `MARU_LANG`, `MARU_SQUADS_BUILTIN`, `MARU_SQUADS_BUILTIN_EN`, `MARU_SQUAD_PROPOSALS`, `MARU_SKILLS_DIR`(시험용 위치 바꾸기), `MARU_NO_SQUADS`, `MARU_CHILD_SQUAD`.
- 언어는 `MARU_LANG` > `data/profile.json` 의 `lang` > ko 순으로 정한다(`lib.sh` 와 같은 규칙).
- 내장: `dev`(총괄 + `explore`, `impl`, `review`), `research`(총괄 + `search`, `verify`), `plan`(총괄 + `ref`, `survey`, `advise`), `design`(총괄 + `ref`, `survey`, `advise`, `build`), `marketing`(총괄 + `ref`, `market`, `strategy`, `copy`, `check`), `sales`(총괄 + `prospect`, `deal`, `pitch`), `analysis`(총괄 + `explore`, `analyze`, `review`), `writing`(총괄 + `research`, `draft`, `edit`), `biz`(총괄 + `market`, `numbers`, `verify`, `advise`). 기본 켜짐은 앞의 네 개다.

## 시험
- `scripts/test-squads.sh`: JSON 모양, 이름 규칙, 거부 사례, 개인 우선, 96KB 상한, 위험 신호, `install`·`remove`·`propose`, `maru-claude.sh` 의 `--agents`·`--agent` 배선(가짜 `claude` 가 인자만 기록), 내장 스쿼드 검증, `reflect.sh` 의 제안 처리.
- `scripts/test-lang.sh`: 영어 내장 스쿼드, 영어 머리말, 머리말 표지 위조 탐지.
- 시험이 못 보는 것: 실제 `claude` 가 `--agents` 를 어떻게 읽는지, 총괄이 목록 밖 에이전트를 부르지 않는지(지시문으로만 지켜지고 도구로 강제되지 않는다), 앱의 확인 창.

## 이력
`docs/plans/` 에 이 도메인을 다루는 문서가 없다(`ask-hook.md`, `palette.md`, `surface-panel.md` 만 있음).
