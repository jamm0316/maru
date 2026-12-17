#!/bin/bash
# @MX:NOTE 마루 설치: 요구사항 확인, 훅·launchd·CLAUDE.md 블록 등록(여러 번 실행해도 안전)
# @MX:SPEC docs/specs/cli-install.md
# 마루 설치. 여러 번 실행해도 안전하다(멱등). 하는 일을 모두 화면에 출력한다.
# 사용: ./install.sh [--dry-run] [--with-cli]
#   --dry-run: 설정 파일·launchd 는 건드리지 않고 할 일만 출력
#   --with-cli: bin/maru 를 $MARU_BIN_DIR(기본 ~/.local/bin)에 심볼릭 링크(sudo·시스템 폴더 안 씀, 셸 설정 안 건드림)
set -u
# T <한국어> <영어>: MARU_LANG 이 en 이면 영어, 아니면 한국어 문구(호출 시점에 읽는다)
T() { if [ "${MARU_LANG:-ko}" = en ]; then printf '%s' "$2"; else printf '%s' "$1"; fi; }
ORIG_PATH=$PATH
DRY=""; CLI=""
for a in "$@"; do
  case "$a" in
    --dry-run) DRY="--dry-run";;
    --with-cli) CLI=1;;
    *) echo "알 수 없는 옵션: $a (사용: ./install.sh [--dry-run] [--with-cli])" >&2; exit 2;;
  esac
done
ROOT=$(cd "$(dirname "$0")" && pwd -P)
say() { printf '\n== %s\n' "$*"; }
die() { echo "$(T "  실패: $*" "  Failed: $*")" >&2; echo "$(T "  여기서 중단합니다(이후 단계는 실행하지 않음)." "  Stopping here (later steps are not run).")" >&2; exit 1; }
run() { if [ -n "$DRY" ]; then echo "  (dry-run) $*"; else "$@"; fi; }
DRYARG=(); [ -n "$DRY" ] && DRYARG=(--dry-run)

# 요구사항: 명령이 있는지가 아니라 실제로 실행해 판정한다. 하나라도 실패하면 아무것도 바꾸기 전에 중단한다.
# lib.sh: python3/git 를 실제로 실행해 보고 필요하면 폴백 경로를 PATH 앞에 둔다. 기억 폴더도 여기서 검증한다.
MARU_LIB_SOFT=1
. "$ROOT/scripts/lib.sh"; lib_rc=$?   # MARU_HOME, MARU_DATA, MEM, CLAUDE_DIR 등
unset MARU_LIB_SOFT
# @MX:ANCHOR [cli-install-main] 설치 본류의 시작: 요구사항 판정
# @MX:SPEC docs/specs/cli-install.md
say "$(T "요구사항 확인" "Checking requirements")"
miss=0
[ "$(uname)" = Darwin ] || { echo "$(T "  macOS 전용입니다(launchd·stat -f 사용)." "  macOS only (uses launchd and stat -f).")"; miss=1; }
tool_line() {   # tool_line <이름> <폴백 디렉터리> <원인>
  if [ -n "$2" ]; then echo "$(T "  ok   $1 (폴백 사용: $2 — 원인: $3)" "  ok   $1 (fallback used: $2 — cause: $3)")"; else echo "  ok   $1 ($(command -v "$1"))"; fi
}
if [ "$lib_rc" -eq 0 ]; then
  tool_line python3 "$MARU_PY_FALLBACK" "$MARU_PY_WHY"
  tool_line git "$MARU_GIT_FALLBACK" "$MARU_GIT_WHY"
else
  echo "$(T "  실패 python3/git/기억 폴더: $MARU_ENV_ERR" "  Failed python3/git/memory folder: $MARU_ENV_ERR")"; miss=1
fi
for c in jq perl; do
  case $c in jq) cargs=(--version);; perl) cargs=(-e 'exit 0');; esac
  if "$c" ${cargs[@]+"${cargs[@]}"} >/dev/null 2>&1; then echo "  ok   $c ($(command -v "$c"))"; else echo "$(T "  실행 불가 $c" "  Cannot run $c")"; miss=1; fi
done
if command -v claude >/dev/null 2>&1 && perl -e 'alarm 15; exec @ARGV' claude --version >/dev/null 2>&1 </dev/null; then echo "  ok   claude ($(command -v claude))"
else echo "$(T "  실행 불가 claude" "  Cannot run claude")"; miss=1; fi
[ "$miss" = 0 ] || { echo "$(T "필요한 도구를 먼저 고치거나 설치하세요. 아무것도 변경하지 않았습니다." "Fix or install the required tools first. Nothing was changed.")"; exit 1; }
CFG=(python3 -I "$MARU_HOME/scripts/maru_config.py")   # 배열: 경로에 공백이 있어도 안전
. "$ROOT/scripts/launchd.sh"
LABEL=com.maru.dream
PLIST=$HOME/Library/LaunchAgents/$LABEL.plist
# 설치 템플릿 사전 검증(임시 파일만 사용). 여기서 실패하면 아무것도 바꾸지 않은 채 중단한다.
if why=$(plist_preflight "$MARU_HOME/launchd/$LABEL.plist.template"); then echo "$(T "  ok   plist 템플릿 렌더·검증($LABEL)" "  ok   plist template rendered and validated ($LABEL)")"
else echo "$(T "  실패 plist 템플릿: $why" "  Failed plist template: $why")"; echo "$(T "아무것도 변경하지 않았습니다." "Nothing was changed.")"; exit 1; fi
echo "  MARU_HOME=$MARU_HOME"; echo "  MARU_DATA=$MARU_DATA"; echo "$(T "  기억 폴더=$MEM" "  Memory folder=$MEM")"
# 템플릿이 있고 비어 있지 않은지, 렌더가 되는지는 launchd 단계에서 임시 파일로 검증한다(기존 파일은 그 뒤에야 건드린다).

say "$(T "데이터·기억 폴더 생성" "Creating data and memory folders")"
run mkdir -p "$MARU_DATA"/{state,logs,digests,skill-proposals,squad-proposals,squads,backups} "$MEM" "$MARU_WORK" || die "$(T "폴더 생성 실패" "folder creation failed")"
echo "$(T "  data/ 와 기억 폴더 준비됨" "  data/ and the memory folder are ready")"

say "$(T "개인 변경 이력 저장소(hist) 준비" "Preparing the personal change-history repository (hist)")"
if [ -n "$DRY" ]; then echo "  (dry-run) $MARU_DATA/history.git"; else hist_git rev-parse --git-dir >/dev/null || die "$(T "hist 저장소 준비 실패" "hist repository setup failed")"; echo "  $MARU_DATA/history.git"; fi

say "$(T "SessionEnd 훅 등록 (~/.claude/settings.json)" "Registering the SessionEnd hook (~/.claude/settings.json)")"
"${CFG[@]}" hook-add --settings "$CLAUDE_DIR/settings.json" --command "bash \"$MARU_HOME/scripts/reflect.sh\"" \
  --backup-dir "$MARU_DATA/backups" ${DRYARG[@]+"${DRYARG[@]}"} || die "$(T "SessionEnd 훅 등록 실패" "SessionEnd hook registration failed")"

# 앱은 설치를 돌릴 때마다 MARU_CLAUDE_THEME 을 준다(첫 설정만이 아니다). 값이 있으면 이 단계가 돌지만, settings.json 의 theme 키가 비어 있을 때만 적는다. 이미 값이 있으면 건드리지 않는다. 적으면 Claude Code 첫 실행의 테마 고르기 화면을 건너뛴다
if [ -n "${MARU_CLAUDE_THEME:-}" ]; then
  say "$(T "Claude Code 화면 테마 기본값 (~/.claude/settings.json, 비어 있을 때만)" "Claude Code screen theme default (~/.claude/settings.json, only when empty)")"
  "${CFG[@]}" theme-default --settings "$CLAUDE_DIR/settings.json" --theme "$MARU_CLAUDE_THEME" \
    --backup-dir "$MARU_DATA/backups" ${DRYARG[@]+"${DRYARG[@]}"} || die "$(T "화면 테마 기본값 설정 실패" "Setting the screen theme default failed")"
fi

say "$(T "일지 훅 등록: SessionStart(최근 일지 로드) · Stop/PreCompact(세션 도중 일지)" "Registering journal hooks: SessionStart (load recent journal) · Stop/PreCompact (mid-session journal)")"
# @MX:ANCHOR [cli-hooks-register] 일지 훅 3개(SessionStart·Stop·PreCompact)를 등록한다
# @MX:SPEC docs/specs/cli-install.md
for spec in "SessionStart:session-context.sh" "Stop:journal-tick.sh" "PreCompact:journal-tick.sh"; do
  mt=""; [ "${spec%%:*}" = SessionStart ] && mt="startup|clear|compact"   # resume 은 이미 컨텍스트가 있으므로 제외
  "${CFG[@]}" hook-add --settings "$CLAUDE_DIR/settings.json" --event "${spec%%:*}" ${mt:+--matcher "$mt"} --command "bash \"$MARU_HOME/scripts/${spec#*:}\"" \
    --backup-dir "$MARU_DATA/backups" ${DRYARG[@]+"${DRYARG[@]}"} || die "$(T "${spec%%:*} 훅 등록 실패" "${spec%%:*} hook registration failed")"
done

# 변경분 훅 2개는 위 일지 훅 구역(== 제목)에 이어서 등록한다(구역 제목을 늘리지 않는다).
# @MX:ANCHOR [cli-hooks-delta] 변경분 훅 2개(UserPromptSubmit·SessionStart resume)를 전역으로 등록한다(하위 세션·다른 저장소 폴더에서도 돌아야 한다)
# @MX:SPEC docs/specs/cli-install.md
for spec in "UserPromptSubmit:" "SessionStart:resume"; do
  mt=${spec#*:}
  "${CFG[@]}" hook-add --settings "$CLAUDE_DIR/settings.json" --event "${spec%%:*}" ${mt:+--matcher "$mt"} --command "bash \"$MARU_HOME/scripts/context-delta.sh\"" \
    --backup-dir "$MARU_DATA/backups" ${DRYARG[@]+"${DRYARG[@]}"} || die "$(T "${spec%%:*} 변경분 훅 등록 실패" "${spec%%:*} context-delta hook registration failed")"
done

# 행동 단서 훅: Bash 도구 호출 앞(PreToolUse)에서 push·merge·삭제·발신 명령이면 관련 기억 한 줄을 붙인다. 권한 판정은 내지 않는다.
# @MX:ANCHOR [cli-hooks-actcue] 행동 단서 훅 1개(PreToolUse, matcher Bash)를 전역으로 등록한다
# @MX:SPEC docs/specs/cli-install.md
"${CFG[@]}" hook-add --settings "$CLAUDE_DIR/settings.json" --event PreToolUse --matcher Bash --command "bash \"$MARU_HOME/scripts/act-cue.sh\"" \
  --backup-dir "$MARU_DATA/backups" ${DRYARG[@]+"${DRYARG[@]}"} || die "$(T "PreToolUse 행동 단서 훅 등록 실패" "PreToolUse act-cue hook registration failed")"

say "$(T "launchd 작업 $LABEL (매일 03:30)" "launchd job $LABEL (daily 03:30)")"
claude_path_note
install_launchd "$LABEL" "$MARU_HOME/launchd/$LABEL.plist.template" "$PLIST" "${DRY:+1}" "$MARU_DATA/backups" || die "$(T "launchd 작업 $LABEL 설치 실패" "launchd job $LABEL install failed")"

OLDTG=$HOME/Library/LaunchAgents/com.maru.telegram.plist
if [ -f "$OLDTG" ] && [ -z "$DRY" ]; then   # 옛 버전이 등록한 작업 정리(있을 때만, 오류 무시)
  launchctl bootout "gui/$(id -u)/com.maru.telegram" >/dev/null 2>&1; rm -f "$OLDTG"
fi

. "$ROOT/scripts/claude-assets.sh"   # 블록 문구·스킬 복사는 회사 칸을 채우는 앱(syncCompanySettings)과 같은 코드를 쓴다
install_skill() {   # $1=스킬 이름. .maru 표식이 없는 기존 폴더는 건너뛴다
  local SRC=$MARU_HOME/.claude/skills/$1 DST=$SKILLS/$1
  if [ -e "$DST" ] && [ ! -f "$DST/.maru" ]; then
    echo "$(T "  $DST 가 이미 있고 maru 가 설치한 것이 아니라(.maru 표식 없음) 건너뜀" "  $DST already exists and was not installed by maru (no .maru marker); skipped")"
  elif [ -n "$DRY" ]; then echo "$(T "  (dry-run) $SRC → $DST (.maru 표식 포함)" "  (dry-run) $SRC → $DST (with .maru marker)")"
  else maru_skill_copy "$1" "$SKILLS" && echo "$(T "  복사: $DST" "  Copied: $DST")" || die "$(T "$1 스킬 복사 실패" "$1 skill copy failed")"; fi
}
say "$(T "recall 스킬을 전역으로 복사" "Copying the recall skill globally")"
install_skill recall
# 한국어 글쓰기 규칙 스킬은 설치 언어가 한국어일 때만 복사한다(영어 설치에는 넣지 않는다)
if [ "${MARU_LANG:-ko}" != en ]; then
  echo "$(T "korean-plain-writing 스킬을 전역으로 복사" "Copying the korean-plain-writing skill globally")"
  install_skill korean-plain-writing
fi

say "$(T "저장소용 설정 (.claude/settings.local.json) — 홈 전체 접근" "Repository settings (.claude/settings.local.json) — access to the whole home folder")"
"${CFG[@]}" local-settings --file "$MARU_HOME/.claude/settings.local.json" --dir "$HOME" ${DRYARG[@]+"${DRYARG[@]}"} || die "$(T "settings.local.json 설정 실패" "settings.local.json setup failed")"

say "$(T "~/.claude/CLAUDE.md 의 maru 블록" "The maru block in ~/.claude/CLAUDE.md")"
short() { printf '%s' "${1/#$HOME/~}"; }
# 블록 문구는 MARU_LANG(lib.sh 가 해석: env > profile.json > 로캘)에 따라 ko/en. 두 블록 모두 같은 표지(maru:begin/end)를 쓰므로 uninstall.sh 는 어느 쪽이든 지운다.
blk=$(mktemp) || die "$(T "임시 파일 생성 실패" "temporary file creation failed")"
maru_claude_block "$blk" "$CLAUDE_DIR" "$MARU_DATA" "$MEM" "$PROPOSALS" "$LOGS" || { rm -f "$blk"; die "$(T "블록 생성 실패" "block generation failed")"; }
[ -z "$DRY" ] || sed 's/^/    | /' "$blk"   # dry-run 에서는 쓰게 될 블록 내용을 보여 준다
"${CFG[@]}" claude-md --file "$CLAUDE_DIR/CLAUDE.md" --block-file "$blk" --backup-dir "$MARU_DATA/backups" ${DRYARG[@]+"${DRYARG[@]}"} || { rm -f "$blk"; die "$(T "~/.claude/CLAUDE.md 블록 갱신 실패" "~/.claude/CLAUDE.md block update failed")"; }
rm -f "$blk"

if [ -n "$CLI" ]; then
  . "$ROOT/scripts/optional.sh"; BACKUPS=$MARU_DATA/backups
  [ -z "$CLI" ] || { say "$(T "maru 명령 링크 (--with-cli)" "maru command link (--with-cli)")"; install_cli || die "$(T "maru 명령 링크 실패" "maru command link failed")"; }
fi

say "$(T "끝" "Done")"
echo "$(T "  제거하려면 ./uninstall.sh (data/ 와 기억은 남겨 둡니다)." "  To remove, run ./uninstall.sh (data/ and memory are kept).")"
echo "$(T "  주의: 구독 로그인이 만료되면 회고가 실패합니다. 'claude auth login' 으로 갱신하세요." "  Note: reflection fails when the subscription login expires. Renew it with 'claude auth login'.")"
