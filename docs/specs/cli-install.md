# 설치와 명령줄
`bin/maru` 런처, `install.sh`·`uninstall.sh`, launchd 등록, 선택 기능, 상태 표시 스크립트, 다국어 문구(`T`), 도구 찾기 규칙을 다룬다. 설치는 여러 번 실행해도 안전하고, 설치한 것만 되돌린다.

## 약속
- R1. 런처(`bin/maru`)는 아무것도 설치·수정하지 않는다. PATH 도 건드리지 않는다.
- R2. `install.sh` 는 멱등이다. `--dry-run` 이면 설정 파일과 launchd 를 건드리지 않고 할 일만 출력한다.
- R3. 요구사항(`python3`, `git`, `jq`, `perl`, `claude`)은 존재가 아니라 실제 실행으로 판정한다. 하나라도 실패하면 아무것도 바꾸기 전에 중단한다. macOS 가 아니어도 중단한다.
- R4. launchd 교체 순서는 렌더, 검증(`plutil -lint`, 자리표시자 남음 검사), 통과한 뒤 기존 작업 `bootout`, plist 교체, `bootstrap`(최대 5회)이다. 끝내 실패하면 이전 plist 로 되돌려 다시 올린다.
- R5. 훅 4개를 `~/.claude/settings.json` 에 넣는다: SessionEnd(`reflect.sh`), SessionStart(`session-context.sh`, 매처 `startup|clear|compact`), Stop·PreCompact(`journal-tick.sh`). 수정 전에 `data/backups/` 에 백업한다.
- R6. `~/.claude/CLAUDE.md` 의 maru 블록은 `<!-- maru:begin -->` 와 `<!-- maru:end -->` 사이만 쓰고 지운다. 블록 밖은 건드리지 않는다.
- R7. `uninstall.sh` 는 훅, `com.maru.dream`, 옛 버전이 등록한 로그인 작업(있을 때만, 오류 무시), CLAUDE.md 블록, `.maru` 표식이 있는 전역 `recall`·`korean-plain-writing`, 저장소용 홈 접근 설정, 빈 작업 폴더만 지운다. `data/` 와 기억 폴더는 남긴다.
- R8. `--with-cli` 는 `bin/maru` 를 `$MARU_BIN_DIR`(기본 `~/.local/bin`)에 심볼릭 링크한다. 시스템 폴더, `..` 포함 경로, 이미 있는 다른 `maru` 는 건드리지 않고 건너뛴다. sudo 와 셸 설정 수정은 없다.
- R9. (설치 옵션 `--with-cmux` 는 없앴다.) `uninstall.sh --with-cmux` 는 예전에 설치된 `dock.json` 이 maru 가 만든 것일 때만 백업한 뒤 지운다. 심볼릭 링크이거나 사용자가 만든 파일이면 건드리지 않는다. 백업이 실패하면 중단한다.
- R10~R12. (없는 기능이 되어 비웠다. 번호는 다른 곳의 참조 때문에 남긴다.) `install.sh` 는 옛 버전이 등록한 로그인 작업이 있으면 내리고 plist 를 지운다(있을 때만, 오류 무시).
- R13. `maru-status.sh` 는 읽기 전용이다. 파일을 쓰거나 지우지 않고 네트워크 요청 코드가 없다. 모르는 항목은 텍스트에서 빼고 JSON 에서 `null` 로 낸다.
- R14. `usage-status.sh` 는 항상 exit 0 이다. `rate_limits` 가 없거나 틀리면 `usage.json` 을 덮어쓰지 않는다. 사용자의 `statusLine` 은 그대로 통과시키고, 자기 자신을 가리키면 건너뛴다(재귀 방지). `~/.claude` 아래에는 쓰지 않는다.
- R15. `agent-state.sh` 는 `MARU_APP_SESSION` 이 없거나 형식이 틀리면 아무것도 하지 않는다. 항상 exit 0 이다. 상태 파일은 임시 파일과 `mv` 로 원자적으로 쓴다.
- R16. `T <한국어> <영어>` 는 `MARU_LANG=en` 일 때만 영어를 낸다. `MARU_LANG` 은 환경 변수(`ko|en` 정확히) > `data/profile.json` 의 `lang` > `ko` 순이고 로캘은 보지 않는다.
- R17. 훅과 상태 스크립트(`agent-state.sh`, `ask-hook.sh`, `talk-log.sh`, `usage-status.sh`, `maru-claude.sh` 의 `find_py`)는 `python3` 후보에서 `/usr/bin` 을 뺀다. 코드 주석의 이유는 "개발 도구(CLT)가 없는 맥에서 `/usr/bin/python3` 가 설치 창을 띄우는 셔임이기 때문"이다.
- R19. 앱이 `MARU_CLAUDE_THEME`(dark·light)를 주면 `install.sh` 가 `maru_config.py theme-default` 로 `~/.claude/settings.json` 의 `theme` 를 비어 있을 때만 적는다(백업 먼저, `--dry-run` 존중). 값이 있으면 건드리지 않고 다른 키는 쓰지 않는다.
- R18. `lib.sh` 는 `python3` 와 `git` 를 실제로 실행해 본다. 실패하면 `MARU_TOOL_DIRS`(기본 CLT `usr/bin`, `/opt/homebrew/bin`, `/usr/local/bin`)에서 동작하는 것을 PATH 앞에 둔다. 없으면 exit 69(soft 모드는 return 1)다.
- R21. CLAUDE.md 마루 블록(한국어·영어 모두, `claude-assets.sh` 의 `maru_claude_block`)에 사실 판정 규칙 여섯 줄과 터미널 금지 한 줄을 싣는다. 결론 줄·화면 제목에는 이번 턴에 확인한 것만, 빈 출력·0건은 같음의 증거가 아님(양성 대조나 개수), 셸이 zsh 이면 따옴표 없는 변수가 나뉘지 않음, 브랜치 반영은 커밋이 아니라 내용으로, 까닭·의도 추측은 「추측」 표시, 되물음에 바로 동의·번복하지 않음, 사용자에게 터미널 명령을 시키지 않고 샌드박스에 막힌 빌드는 `&&` 로 잇지 않고 단독으로 한 번 더(`cd` 는 앞선 호출에서 따로). 까닭(2026-12-21 회사 칸 맥): 한 세션이 zsh 에서 `$files` 가 안 나뉜 빈 diff 를 「19개 파일 main 과 같음」으로, `git cherry` 의 24건을 「SK 가 일부러 넣지 않음」으로 단정했고, `cd … && ./gradlew` 가 샌드박스 제외 패턴에 안 맞아 막히자 사용자에게 터미널 명령을 시켰다. 사용자의 답 양식(첫 줄 결론·Roger)은 본문으로 늘 실리지만 「추정 대신 확인」 기억은 단서가 맞을 때만 실려, 양식이 단정을 앞당겼다. 회사 칸은 sync 때마다, 개인은 `install.sh` 때와 앱이 켜질 때(R22) 갱신된다.
- R22. 앱이 켜질 때(`spaces.js` `restoreCurSpace` → `syncPersonalAssets`) 숨긴 자식 프로세스로 `claude-assets.sh --personal` 을 돌려, 개인 `CLAUDE.md`(`CLAUDE_CONFIG_DIR` 또는 `~/.claude`)에 이미 있는 마루 블록만 지금 저장소 문구로 다시 쓴다. 경로는 `install.sh` 와 같은 `lib.sh` 로 풀고(앱의 `MARU_HOME`·`MARU_DATA` 기준, 언어는 앱이 `install.sh` 를 돌릴 때와 같은 `curLang`), 블록이 없으면(설치 전·`uninstall.sh` 뒤) 쓰지 않으며, 링크 파일은 건너뛰고, 블록 밖 글과 스킬은 건드리지 않는다. 내용이 같으면 쓰지 않고, 바뀌면 `data/backups` 에 백업한다. 실패해도 앱은 막지 않는다. 까닭(2026-12-22 맥): 1.10.2 로 앱만 바꾼 뒤 회사 칸 블록에는 R21 이 들어갔지만 개인 블록은 12-10 설치 때 그대로라 개인 칸 세션에는 사실 판정 규칙이 없었다.
- R20. `session-context.sh` 는 `MARU_LANG=en` 이면 늘 `[Maru language: English]` 한 줄을 맨 앞에 낸다. `ko` 이면 세션 폴더가 마루 폴더 밖일 때(하위 세션 등)만 `[마루 언어: 한국어]` 한 줄을 낸다. 마루 폴더 안에서는 한국어 CLAUDE.md 가 로드되므로 내지 않는다. 하위 세션의 맡긴 일 첫 줄(한국어)도 「답과 보고는 한국어로 쓰세요」로 끝난다. 앱이 띄운 세션(`MARU_APP_SESSION`)에 `--settings` 를 붙일 때는 Claude Code 의 답하는 언어 `language` 도 넣는다(`ko`→`korean`, `en`→`english`; `MARU_LANG` → `profile.json` 의 `lang` → `ko`). 이어 연 세션(--resume)도 같은 언어로 답하게 하기 위해서다. 현재 폴더의 `.claude/settings.local.json`·`settings.json`·사용자 설정 중 하나에 `language` 가 있으면 넣지 않는다. 이어 지시(`maru tell`)의 한국어 머리말도 「답과 보고는 한국어로」로 끝난다.
- R23. `maru cal [일수] [--from YYYY-MM-DD]`(`scripts/cal_cli.py`)는 앱의 도우미 `maru-cal` 로 일정과 마감 있는 미리 알림을 한 번에 읽는다. 저장·캐시하지 않는다. 도우미의 `status` 가 `authorized` 일 때만 읽어 권한 창을 띄우지 않는다. 일정이 0건이고 캘린더가 하나 이하이며 앞뒤 달도 비었으면 「일정 없음」이 아니라 실패(3)로 끝낸다(권한이 모자라면 오류 없이 자리 표시 캘린더 하나만 보인다). 회사 칸은 `data/state/lists.json` 의 목록만 읽고, 개인 칸은 전부 읽되 회사 목록에 회사 이름표를 붙인다. 총괄은 일정 질문에 이 명령을 먼저 쓴다(CLAUDE.md 「맥 통제」).
- R25. `maru cal` 은 기간과 앞뒤 달에 사용자가 적은 일정이 하나도 없으면(공휴일·생일·Siri 제안·미리 알림 캘린더는 세지 않는다) 「맥 캘린더가 비어 있음」 줄을 덧붙인다. 총괄은 그 줄을 보면 「일정 없음」으로 답하지 않고 캘린더 커넥터로 읽거나 맥에 연결하는 방법을 안내한다. 앞뒤 달에 일정이 있으면 이 줄을 내지 않는다.
- R24. 앱이 띄우는 세션은 `--with-cli` 링크가 없어도 `maru` 명령을 쓸 수 있다: `maru-claude.sh` 가 `$MARU_HOME/bin` 을 PATH 맨 뒤에 붙인다. 사용자가 이미 둔 `maru` 가 앞선다.
- R25. 배포본에는 마루 개발용 지침과 이 저장소 전용 에이전트를 싣지 않는다. CLAUDE.md·CLAUDE.en.md 의 `maru:dev:begin`~`maru:dev:end` 구역은 `app/tools/strip-dev.js` 가 서명 전에 빼고(구역이 없거나 짝이 안 맞으면 빌드 실패), 에이전트는 `app/package.json` 의 filter 가 뺀다. 남는 에이전트는 `expert`·`scout`·`worker` 셋이다. `verify-bundle.js` 가 다시 본다.
- R26. CLAUDE.md 마루 블록에 「답하고 일하는 기본 방식」(결론부터, 원인부터, 이유와 대가, 고르기 전에는 고치지 않기)을 싣는다. 사용자가 정한 선호가 먼저다. 누구에게나 맞는 것만 넣고 호칭·말투·보고서 양식 같은 취향은 기억에 둔다.
- R27. `.claude/settings.json` 은 읽기만 하는 `maru` 명령과 자기 기록(`remember`(같은 문장을 빼는 `--undo` 포함)·`decide`·`project add`·되돌리기 쉬운 이름 바꾸기 `ws rename`·`project rename`)을 `maru …` 꼴로도 허용한다. `open`·`tell`·`ws done`·`schedule add`·설치·삭제는 넣지 않는다.
- R28. 가게 찾기와 예약은 `.claude/skills/place-booking` 스킬이 맡는다(CLAUDE.md·CLAUDE.en.md 「맥 통제」 한 줄이 부른다). 지도 하나에 없다고 끝내지 않고 구글에서 찾는다. 도구가 막은 사이트(네이버 등)는 다른 브라우저·화면 조작·다른 에이전트로 돌아서 열지 않는다. 링크는 예약 화면 > 가게 화면 > 지도 검색 순으로 하나를 주고, 가게 번호는 그 지점의 것임이 확인될 때만 쓴다. 예약 확정은 사용자에게 묻기 전에 누르지 않는다. 예약한 뒤에는 같은 일정이 없는지 보고 캘린더에 넣는다. 읽기 화면에서는 링크 대신 가게 카드(`place`·`booked`, surface-block.md R17~R19)로 답한다.

## 흐름
`maru <명령>` 분기:
| 명령 | 처리 |
|---|---|
| (없음) | 저장소로 이동해 `maru-claude.sh` 를 exec(스쿼드는 squads.md) |
| `squad`, `project`, `open`, `ui`, `suggest`, `todo` | `need_env`(= `lib.sh` 검증) 뒤 `squads.py`, `lib.sh` 의 함수, `child.py`, `maru_ui.py`, `todo_cli.py` 로 넘긴다. `open` 은 `MARU_APP_SESSION` 이 있을 때만 |
| `cal` | `need_env` 뒤 `cal_cli.py`(R23) |
| `app` | 설치된 앱은 `open -a`, 없으면 `app/` 에서 `npm start`(호스트 세션 표지는 지움) |
| `status` | `maru-status.sh` 에 인자를 넘긴다 |
| `log [reflect\|dream]` | 로그 끝 50줄 |
| `hist` | `scripts/hist` (읽기 전용) |
| `doctor` | 읽기 전용 점검: 도구·기억 폴더·마지막 결과·훅·launchd·plist·로그 |

설치(`install.sh`) 순서:
1. 요구사항 확인과 plist 템플릿 사전 검증(여기까지는 아무것도 바꾸지 않는다).
2. `data/` 하위 폴더와 기억 폴더 생성, 이력 저장소(`hist_git`) 준비.
3. 훅 4개 등록(일지 훅 구역에 변경분 훅 2개가 더해진다: UserPromptSubmit, SessionStart `resume`), `com.maru.dream`(매일 03:30) 등록.
4. 전역 `recall` 스킬 복사(`.maru` 표식). 설치 언어가 한국어일 때만(`MARU_LANG` 이 `en` 이 아닐 때) `korean-plain-writing` 도 같은 규칙으로 복사한다(표식 없는 기존 폴더는 건너뜀). 저장소용 `settings.local.json`, CLAUDE.md 블록 갱신. 한국어 블록 끝에는 `korean-plain-writing` 스킬을 가리키는 글쓰기 규칙 여덟 줄이 붙고, 영어 블록에는 없다. 두 언어 블록 모두 그 앞에 사실 판정 규칙(R21)이 붙는다.
5. `--with-cli` 처리.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| cli-dispatch | bin/maru | `case "$cmd" in` | 하위 명령 분기 |
| cli-doctor | bin/maru | `doctor() {` | 읽기 전용 점검 출력 |
| cli-install-main | install.sh | `say "$(T "요구사항 확인" "Checking requirements")"` | 설치 본류의 시작: 요구사항 판정 |
| cli-hooks-register | install.sh | `register_hooks only` | 훅 7개(회고 SessionEnd, 일지 SessionStart·Stop·PreCompact, 변경분 UserPromptSubmit·SessionStart resume, 행동 단서 PreToolUse Bash)를 전역 등록. 정의의 단일 원본은 `scripts/maru-hooks.json`(`maru_config.py hook-list` 로 읽고, 앱의 회사 칸 `maruHooks` 도 같은 파일을 읽는다. 어긋남은 `app/tests/spaces.js` 가 막는다). 앱 업데이트는 `install.sh` 를 자동으로 다시 돌리지 않으므로 `maru doctor` 가 빠진 등록을 알린다. 해제는 `uninstall.sh`(자체 목록이 있다) |
| cli-cal | scripts/cal_cli.py | `def main():` | 기간의 일정·미리 알림을 한 번에 읽어 날짜순으로 낸다 |
| cli-uninstall-hooks | uninstall.sh | `hook-remove --settings` | 훅 항목 제거 |
| cli-launchd-install | scripts/launchd.sh | `install_launchd() {` | 렌더·검증·교체·복원 순서의 plist 설치 |
| cli-optional-cli | scripts/optional.sh | `install_cli() {` | `--with-cli` 링크 생성 규칙 |
| cli-uninstall-cmux | scripts/optional.sh | `uninstall_cmux() {` | 예전 `--with-cmux` 로 설치된 `dock.json` 정리 규칙 |
| cli-status-lastrun | scripts/maru-status.sh | `last_run() {` | 로그에서 마지막 회고·정리 결과를 읽는다 |
| cli-usage-status | scripts/usage-status.sh | `# 1행: 쓸 본문(없으면 빈 줄), 2행: 통과시킬 사용자 명령(없으면 빈 줄)` | `usage.json` 병합과 `statusLine` 통과 |
| cli-agent-state | scripts/agent-state.sh | `sub-stop) ;; *) exit 0 ;; esac` | 앱 세션 상태 파일 쓰기의 입구 |
| cli-env-resolve | scripts/lib.sh | `_maru_resolve_tool() {` | 도구 실행 확인과 폴백 디렉터리 선택 |
| cli-lang-t | scripts/lib.sh | `maru_resolve_lang() {` | `MARU_LANG` 해석(`T` 는 같은 파일 끝부분) |

### 조심할 곳 (@MX:WARN)
| 파일 | 붙일 자리 | 이유 |
|---|---|---|
| scripts/launchd.sh | `install_launchd() {` | 검증 전에 기존 plist 와 로드된 작업을 건드리면 새벽 정리가 조용히 멈춘다 |
| scripts/optional.sh | `_opt_system_dir() {` | 시스템 폴더 거부 규칙을 느슨하게 하면 `--with-cli` 가 시스템 폴더에 링크를 만든다 |
| scripts/usage-status.sh | `# 1행: 쓸 본문(없으면 빈 줄), 2행: 통과시킬 사용자 명령(없으면 빈 줄)` | 통과 명령 선택을 잘못 고치면 사용자의 `statusLine` 이 사라지거나 자기 자신을 무한 호출한다 |
| scripts/agent-state.sh | `sub-stop) ;; *) exit 0 ;; esac` | 이 검사 앞에서 `exit 0` 이 아닌 길을 열면 훅 실패가 Claude Code 세션에 번진다 |

## 파일과 데이터
- 설치가 쓰는 곳: `~/.claude/settings.json`, `~/.claude/CLAUDE.md`, `~/.claude/skills/recall/`, `~/.claude/skills/korean-plain-writing/`(한국어 설치만), `~/Library/LaunchAgents/com.maru.dream.plist`, 저장소의 `.claude/settings.local.json`, `data/backups/`.
- 템플릿: `launchd/com.maru.dream.plist.template`. 자리표시자 `{{MARU_HOME}}`, `{{MARU_DATA}}`, `{{HOME}}`, `{{CLAUDE_CONFIG_ENV}}`, `{{CLAUDE_BIN_DIR}}`. `claude` 폴더가 표준 폴더 밖이면 PATH 맨 뒤에 덧붙인다.
- `scripts/maru_config.py`: `hook-add`, `hook-remove`, `claude-md`, `claude-md-remove`, `local-settings`, `local-settings-remove`, `dock-check`(정리용).
- 웹 한 줄 설치 `site/install.sh` 는 릴리스 dmg 를 SHA-256 으로 확인해 앱을 복사한다.
- 상태 파일(회사 칸 세션은 그 회사 data 아래, `docs/specs/spaces.md`): `data/usage.json`, `data/state/app/<id>.json`, `<id>.subs/`, `<id>.ctx`, `<id>.hooked`.
- 환경 변수: `MARU_HOME`, `MARU_DATA`, `MARU_LANG`, `MARU_BIN_DIR`, `MARU_TOOL_DIRS`, `MARU_PATH_PREFIX`, `MARU_APP_BUNDLE`, `MARU_NO_USAGE_STATUS`, `MARU_USAGE_PASS`. 시험용: `MARU_LAUNCHCTL`, `MARU_PLUTIL`, `MARU_PLIST_RENDER`.

## 시험
- `scripts/test-env.sh`: 도구 폴백, 기억 폴더 검증, plist 렌더 실패 시 보존, `agent-state.sh`, plist PATH.
- `scripts/test-optional.sh`: `--with-cli`, 정리용 `uninstall --with-cmux`, `dock-check`. `scripts/test-install-web.sh`: `site/install.sh`.
- `scripts/test-lang.sh`: `MARU_LANG` 해석, `install.sh --dry-run` 의 영어 블록. `scripts/test-usage.sh`: `usage-status.sh` 와 `--settings` 배선.
- `scripts/test-cal.sh`: 가짜 도우미로 `maru cal` 의 날짜순·여러 날 일정·칸 거르기·권한 없음·빈 캘린더·맥 캘린더를 안 쓰는 경우.
- 시험이 못 보는 것: 실제 `launchctl`, 실제 캘린더 읽기, `maru status` 의 `claude auth status` 호출.

## 이력
`docs/plans/` 에 이 도메인을 다루는 문서가 없다(`ask-hook.md`, `palette.md`, `surface-panel.md` 만 있음).
