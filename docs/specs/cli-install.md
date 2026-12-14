# 설치와 명령줄
`bin/maru` 런처, `install.sh`·`uninstall.sh`, launchd 등록, 선택 기능, 상태 표시 스크립트, 텔레그램 원격 세션, 다국어 문구(`T`), 도구 찾기 규칙을 다룬다. 설치는 여러 번 실행해도 안전하고, 설치한 것만 되돌린다.

## 약속
- R1. 런처(`bin/maru`)는 아무것도 설치·수정하지 않는다. PATH 도 건드리지 않는다.
- R2. `install.sh` 는 멱등이다. `--dry-run` 이면 설정 파일과 launchd 를 건드리지 않고 할 일만 출력한다.
- R3. 요구사항(`python3`, `git`, `jq`, `perl`, `claude`)은 존재가 아니라 실제 실행으로 판정한다. 하나라도 실패하면 아무것도 바꾸기 전에 중단한다. macOS 가 아니어도 중단한다.
- R4. launchd 교체 순서는 렌더, 검증(`plutil -lint`, 자리표시자 남음 검사), 통과한 뒤 기존 작업 `bootout`, plist 교체, `bootstrap`(최대 5회)이다. 끝내 실패하면 이전 plist 로 되돌려 다시 올린다.
- R5. 훅 4개를 `~/.claude/settings.json` 에 넣는다: SessionEnd(`reflect.sh`), SessionStart(`session-context.sh`, 매처 `startup|clear|compact`), Stop·PreCompact(`journal-tick.sh`). 수정 전에 `data/backups/` 에 백업한다.
- R6. `~/.claude/CLAUDE.md` 의 maru 블록은 `<!-- maru:begin -->` 와 `<!-- maru:end -->` 사이만 쓰고 지운다. 블록 밖은 건드리지 않는다.
- R7. `uninstall.sh` 는 훅, `com.maru.dream`, `com.maru.telegram`(텔레그램 세션 중지 포함), CLAUDE.md 블록, `.maru` 표식이 있는 전역 `recall`·`korean-plain-writing`, 저장소용 홈 접근 설정, 빈 작업 폴더만 지운다. `data/` 와 기억 폴더는 남긴다.
- R8. `--with-cli` 는 `bin/maru` 를 `$MARU_BIN_DIR`(기본 `~/.local/bin`)에 심볼릭 링크한다. 시스템 폴더, `..` 포함 경로, 이미 있는 다른 `maru` 는 건드리지 않고 건너뛴다. sudo 와 셸 설정 수정은 없다.
- R9. (설치 옵션 `--with-cmux` 는 없앴다.) `uninstall.sh --with-cmux` 는 예전에 설치된 `dock.json` 이 maru 가 만든 것일 때만 백업한 뒤 지운다. 심볼릭 링크이거나 사용자가 만든 파일이면 건드리지 않는다. 백업이 실패하면 중단한다.
- R10. `--with-telegram` 은 `telegram.sh check-access` 를 통과해야 등록한다. 플러그인 설치와 페어링은 사용자가 한다.
- R11. `telegram.sh` 는 비밀값 파일(`.env`)을 읽지 않는다. `access.json` 에서는 `dmPolicy`, `allowFrom` 개수, `groups` 개수만 읽는다.
- R12. `telegram.sh start --unattended` 는 정책이 `allowlist`, 허용 발신자 1명 이상, 허용 그룹 0개일 때만 시작한다. 권한 모드는 `default|acceptEdits|plan|auto` 만 받는다. 1시간 안의 자동 재시작은 `MARU_TELEGRAM_MAX_RESTARTS`(기본 5)회까지다.
- R13. `maru-status.sh` 는 읽기 전용이다. 파일을 쓰거나 지우지 않고 네트워크 요청 코드가 없다. 모르는 항목은 텍스트에서 빼고 JSON 에서 `null` 로 낸다.
- R14. `usage-status.sh` 는 항상 exit 0 이다. `rate_limits` 가 없거나 틀리면 `usage.json` 을 덮어쓰지 않는다. 사용자의 `statusLine` 은 그대로 통과시키고, 자기 자신을 가리키면 건너뛴다(재귀 방지). `~/.claude` 아래에는 쓰지 않는다.
- R15. `agent-state.sh` 는 `MARU_APP_SESSION` 이 없거나 형식이 틀리면 아무것도 하지 않는다. 항상 exit 0 이다. 상태 파일은 임시 파일과 `mv` 로 원자적으로 쓴다.
- R16. `T <한국어> <영어>` 는 `MARU_LANG=en` 일 때만 영어를 낸다. `MARU_LANG` 은 환경 변수(`ko|en` 정확히) > `data/profile.json` 의 `lang` > `ko` 순이고 로캘은 보지 않는다.
- R17. 훅과 상태 스크립트(`agent-state.sh`, `ask-hook.sh`, `talk-log.sh`, `usage-status.sh`, `maru-claude.sh` 의 `find_py`)는 `python3` 후보에서 `/usr/bin` 을 뺀다. 코드 주석의 이유는 "개발 도구(CLT)가 없는 맥에서 `/usr/bin/python3` 가 설치 창을 띄우는 셔임이기 때문"이다.
- R19. 앱이 `MARU_CLAUDE_THEME`(dark·light)를 주면 `install.sh` 가 `maru_config.py theme-default` 로 `~/.claude/settings.json` 의 `theme` 를 비어 있을 때만 적는다(백업 먼저, `--dry-run` 존중). 값이 있으면 건드리지 않고 다른 키는 쓰지 않는다.
- R18. `lib.sh` 는 `python3` 와 `git` 를 실제로 실행해 본다. 실패하면 `MARU_TOOL_DIRS`(기본 CLT `usr/bin`, `/opt/homebrew/bin`, `/usr/local/bin`)에서 동작하는 것을 PATH 앞에 둔다. 없으면 exit 69(soft 모드는 return 1)다.
- R20. `session-context.sh` 는 `MARU_LANG=en` 이면 늘 `[Maru language: English]` 한 줄을 맨 앞에 낸다. `ko` 이면 세션 폴더가 마루 폴더 밖일 때(하위 세션 등)만 `[마루 언어: 한국어]` 한 줄을 낸다. 마루 폴더 안에서는 한국어 CLAUDE.md 가 로드되므로 내지 않는다. 하위 세션의 맡긴 일 첫 줄(한국어)도 「답과 보고는 한국어로 쓰세요」로 끝난다. 앱이 띄운 세션(`MARU_APP_SESSION`)에 `--settings` 를 붙일 때는 Claude Code 의 답하는 언어 `language` 도 넣는다(`ko`→`korean`, `en`→`english`; `MARU_LANG` → `profile.json` 의 `lang` → `ko`). 이어 연 세션(--resume)도 같은 언어로 답하게 하기 위해서다. 현재 폴더의 `.claude/settings.local.json`·`settings.json`·사용자 설정 중 하나에 `language` 가 있으면 넣지 않는다. 이어 지시(`maru tell`)의 한국어 머리말도 「답과 보고는 한국어로」로 끝난다.

## 흐름
`maru <명령>` 분기:
| 명령 | 처리 |
|---|---|
| (없음) | 저장소로 이동해 `maru-claude.sh` 를 exec(스쿼드는 squads.md) |
| `squad`, `project`, `open`, `ui`, `suggest`, `todo` | `need_env`(= `lib.sh` 검증) 뒤 `squads.py`, `lib.sh` 의 함수, `child.py`, `maru_ui.py`, `todo_cli.py` 로 넘긴다. `open` 은 `MARU_APP_SESSION` 이 있을 때만 |
| `app` | 설치된 앱은 `open -a`, 없으면 `app/` 에서 `npm start`(호스트 세션 표지는 지움) |
| `status` | `maru-status.sh` 에 인자를 넘긴다 |
| `log [reflect\|dream]` | 로그 끝 50줄 |
| `hist` | `scripts/hist` (읽기 전용) |
| `doctor` | 읽기 전용 점검: 도구·기억 폴더·마지막 결과·훅·launchd·plist·로그 |

설치(`install.sh`) 순서:
1. 요구사항 확인과 plist 템플릿 사전 검증(여기까지는 아무것도 바꾸지 않는다).
2. `data/` 하위 폴더와 기억 폴더 생성, 이력 저장소(`hist_git`) 준비.
3. 훅 4개 등록(일지 훅 구역에 변경분 훅 2개가 더해진다: UserPromptSubmit, SessionStart `resume`), `com.maru.dream`(매일 03:30) 등록.
4. `--with-telegram` 이면 `com.maru.telegram` 등록.
5. 전역 `recall` 스킬 복사(`.maru` 표식). 설치 언어가 한국어일 때만(`MARU_LANG` 이 `en` 이 아닐 때) `korean-plain-writing` 도 같은 규칙으로 복사한다(표식 없는 기존 폴더는 건너뜀). 저장소용 `settings.local.json`, CLAUDE.md 블록 갱신. 한국어 블록 끝에는 `korean-plain-writing` 스킬을 가리키는 글쓰기 규칙 여덟 줄이 붙고, 영어 블록에는 없다.
6. `--with-cli` 처리.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| cli-dispatch | bin/maru | `case "$cmd" in` | 하위 명령 분기 |
| cli-doctor | bin/maru | `doctor() {` | 읽기 전용 점검 출력 |
| cli-install-main | install.sh | `say "$(T "요구사항 확인" "Checking requirements")"` | 설치 본류의 시작: 요구사항 판정 |
| cli-hooks-delta | install.sh | `for spec in "UserPromptSubmit:" "SessionStart:resume"; do` | 변경분 훅 2개(`context-delta.sh`) 전역 등록. 앱 업데이트는 `install.sh` 를 자동으로 다시 돌리지 않으므로 `maru doctor` 가 빠진 등록을 알린다 |
| cli-hooks-actcue | install.sh | `"${CFG[@]}" hook-add --settings "$CLAUDE_DIR/settings.json" --event PreToolUse --matcher Bash` | 행동 단서 훅 1개(`act-cue.sh`, PreToolUse, matcher `Bash`) 전역 등록. 해제는 `uninstall.sh` 의 `PreToolUse:act-cue.sh`, 빠졌으면 `maru doctor` 가 알린다 |
| cli-hooks-register | install.sh | `for spec in "SessionStart:session-context.sh" "Stop:journal-tick.sh" "PreCompact:journal-tick.sh"; do` | 일지 훅 3개 등록 |
| cli-uninstall-hooks | uninstall.sh | `hook-remove --settings` | 훅 항목 제거 |
| cli-launchd-install | scripts/launchd.sh | `install_launchd() {` | 렌더·검증·교체·복원 순서의 plist 설치 |
| cli-optional-cli | scripts/optional.sh | `install_cli() {` | `--with-cli` 링크 생성 규칙 |
| cli-uninstall-cmux | scripts/optional.sh | `uninstall_cmux() {` | 예전 `--with-cmux` 로 설치된 `dock.json` 정리 규칙 |
| cli-status-lastrun | scripts/maru-status.sh | `last_run() {` | 로그에서 마지막 회고·정리 결과를 읽는다 |
| cli-usage-status | scripts/usage-status.sh | `# 1행: 쓸 본문(없으면 빈 줄), 2행: 통과시킬 사용자 명령(없으면 빈 줄)` | `usage.json` 병합과 `statusLine` 통과 |
| cli-agent-state | scripts/agent-state.sh | `sub-stop) ;; *) exit 0 ;; esac` | 앱 세션 상태 파일 쓰기의 입구 |
| cli-telegram-loop | scripts/telegram.sh | `loop() {` | 종료하면 백오프로 다시 시작하는 루프 |
| cli-telegram-access | scripts/telegram.sh | `access_ready() {` | 접근 목록(allowlist) 안전 판정 |
| cli-env-resolve | scripts/lib.sh | `_maru_resolve_tool() {` | 도구 실행 확인과 폴백 디렉터리 선택 |
| cli-lang-t | scripts/lib.sh | `maru_resolve_lang() {` | `MARU_LANG` 해석(`T` 는 같은 파일 끝부분) |

### 조심할 곳 (@MX:WARN)
| 파일 | 붙일 자리 | 이유 |
|---|---|---|
| scripts/launchd.sh | `install_launchd() {` | 검증 전에 기존 plist 와 로드된 작업을 건드리면 새벽 정리가 조용히 멈춘다 |
| scripts/optional.sh | `_opt_system_dir() {` | 시스템 폴더 거부 규칙을 느슨하게 하면 `--with-cli` 가 시스템 폴더에 링크를 만든다 |
| scripts/telegram.sh | `access_ready() {` | 이 판정이 느슨하면 허용하지 않은 사람의 메시지가 상시 세션에 들어간다 |
| scripts/usage-status.sh | `# 1행: 쓸 본문(없으면 빈 줄), 2행: 통과시킬 사용자 명령(없으면 빈 줄)` | 통과 명령 선택을 잘못 고치면 사용자의 `statusLine` 이 사라지거나 자기 자신을 무한 호출한다 |
| scripts/agent-state.sh | `sub-stop) ;; *) exit 0 ;; esac` | 이 검사 앞에서 `exit 0` 이 아닌 길을 열면 훅 실패가 Claude Code 세션에 번진다 |

## 파일과 데이터
- 설치가 쓰는 곳: `~/.claude/settings.json`, `~/.claude/CLAUDE.md`, `~/.claude/skills/recall/`, `~/.claude/skills/korean-plain-writing/`(한국어 설치만), `~/Library/LaunchAgents/com.maru.dream.plist`(`com.maru.telegram.plist`), 저장소의 `.claude/settings.local.json`, `data/backups/`.
- 템플릿: `launchd/com.maru.dream.plist.template`, `launchd/com.maru.telegram.plist.template`. 자리표시자 `{{MARU_HOME}}`, `{{MARU_DATA}}`, `{{HOME}}`, `{{CLAUDE_CONFIG_ENV}}`, `{{CLAUDE_BIN_DIR}}`. `claude` 폴더가 표준 폴더 밖이면 PATH 맨 뒤에 덧붙인다.
- `scripts/maru_config.py`: `hook-add`, `hook-remove`, `claude-md`, `claude-md-remove`, `local-settings`, `local-settings-remove`, `dock-check`(정리용).
- 웹 한 줄 설치 `site/install.sh` 는 릴리스 dmg 를 SHA-256 으로 확인해 앱을 복사한다.
- 상태 파일: `data/usage.json`, `data/state/app/<id>.json`, `<id>.subs/`, `<id>.ctx`, `<id>.hooked`, `data/state/telegram.restarts`, `telegram.stop`.
- 환경 변수: `MARU_HOME`, `MARU_DATA`, `MARU_LANG`, `MARU_BIN_DIR`, `MARU_TOOL_DIRS`, `MARU_PATH_PREFIX`, `MARU_APP_BUNDLE`, `MARU_NO_USAGE_STATUS`, `MARU_USAGE_PASS`, `MARU_TELEGRAM_SESSION`, `MARU_TELEGRAM_PERMISSION_MODE`, `MARU_TELEGRAM_MAX_RESTARTS`. 시험용: `MARU_LAUNCHCTL`, `MARU_PLUTIL`, `MARU_PLIST_RENDER`.
- `telegram.sh` 하위 명령: `start [--unattended]`, `stop`, `status`, `attach`, `logs [줄 수]`, `check-access`.

## 시험
- `scripts/test-env.sh`: 도구 폴백, 기억 폴더 검증, plist 렌더 실패 시 보존, `agent-state.sh`, plist PATH.
- `scripts/test-optional.sh`: `--with-cli`, 정리용 `uninstall --with-cmux`, `dock-check`. `scripts/test-install-web.sh`: `site/install.sh`.
- `scripts/test-lang.sh`: `MARU_LANG` 해석, `install.sh --dry-run` 의 영어 블록. `scripts/test-usage.sh`: `usage-status.sh` 와 `--settings` 배선.
- 시험이 못 보는 것: 실제 `launchctl`, `telegram.sh` 전체(전용 시험 없음), `maru status` 의 `claude auth status` 호출.

## 이력
`docs/plans/` 에 이 도메인을 다루는 문서가 없다(`ask-hook.md`, `palette.md`, `surface-panel.md` 만 있음).
