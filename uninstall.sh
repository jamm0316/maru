#!/bin/bash
# @MX:NOTE install.sh 가 한 일만 되돌린다(훅·launchd·CLAUDE.md 블록). data/ 와 기억은 지우지 않는다
# @MX:SPEC docs/specs/cli-install.md
# install.sh 가 한 일만 되돌린다: SessionEnd 훅, launchd 작업, ~/.claude/CLAUDE.md 블록, 전역 recall·korean-plain-writing 복사본(.maru 표식이 있는 것만).
# data/(개인 데이터·변경 이력)와 기억 폴더는 지우지 않는다. 사용: ./uninstall.sh [--dry-run] [--with-cli] [--with-cmux]
#   --with-cli: 이 저장소 bin/maru 를 가리키는 $MARU_BIN_DIR(기본 ~/.local/bin)/maru 링크만 제거
#   --with-cmux: maru 가 만든 cmux dock.json 과 동일할 때만 제거(data/backups 에 백업 후)
set -u
# T <한국어> <영어>: MARU_LANG 이 en 이면 영어, 아니면 한국어 문구(호출 시점에 읽는다)
T() { if [ "${MARU_LANG:-ko}" = en ]; then printf '%s' "$2"; else printf '%s' "$1"; fi; }
ORIG_PATH=$PATH
DRY=""; CLI=""; CMUX=""
for a in "$@"; do
  case "$a" in
    --dry-run) DRY="--dry-run";;
    --with-cli) CLI=1;;
    --with-cmux) CMUX=1;;
    *) echo "알 수 없는 옵션: $a (사용: ./uninstall.sh [--dry-run] [--with-cli] [--with-cmux])" >&2; exit 2;;
  esac
done
ROOT=$(cd "$(dirname "$0")" && pwd -P)
# python3/git 를 실제로 실행해 판정하고(폴백 포함) 기억 폴더를 검증한다. 실패하면 아무것도 건드리기 전에 중단한다.
MARU_LIB_SOFT=1
. "$ROOT/scripts/lib.sh" || { echo "필요한 도구/기억 폴더 확인에 실패해 아무것도 변경하지 않고 중단합니다." >&2; exit 1; }
unset MARU_LIB_SOFT
CFG=(python3 -I "$MARU_HOME/scripts/maru_config.py")
DRYARG=(); [ -n "$DRY" ] && DRYARG=(--dry-run)
LABEL=com.maru.dream
PLIST=$HOME/Library/LaunchAgents/$LABEL.plist
say() { printf '\n== %s\n' "$*"; }
die() { echo "$(T "  실패: $*" "  Failed: $*")" >&2; echo "$(T "  여기서 중단합니다(이후 단계는 실행하지 않음)." "  Stopping here (later steps are not run).")" >&2; exit 1; }

say "$(T "SessionEnd·SessionStart·Stop·PreCompact 훅 제거" "Removing the SessionEnd, SessionStart, Stop and PreCompact hooks")"
# @MX:ANCHOR [cli-uninstall-hooks] 훅 항목 제거
# @MX:SPEC docs/specs/cli-install.md
HOOK_ROWS=$("${CFG[@]}" hook-list --file "$MARU_HOME/scripts/maru-hooks.json") || die "$(T "훅 정의 파일을 읽지 못함: $MARU_HOME/scripts/maru-hooks.json" "Could not read the hook definitions: $MARU_HOME/scripts/maru-hooks.json")"   # install.sh 와 같은 단일 원본(이벤트:스크립트:matcher)
while IFS= read -r row; do
  [ -n "$row" ] || continue
  ev=${row%%:*}; rest=${row#*:}; sc=${rest%%:*}
  "${CFG[@]}" hook-remove --settings "$CLAUDE_DIR/settings.json" --event "$ev" --match "$MARU_HOME/scripts/$sc" --backup-dir "$MARU_DATA/backups" ${DRYARG[@]+"${DRYARG[@]}"} || die "$(T "$ev 훅 제거 실패" "$ev hook removal failed")"
done <<EOF
$HOOK_ROWS
EOF

say "$(T "launchd 작업 $LABEL 제거" "Removing launchd job $LABEL")"
if [ -n "$DRY" ]; then echo "$(T "  (dry-run) launchctl bootout, $PLIST 삭제" "  (dry-run) launchctl bootout, delete $PLIST")"
else
  launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1 && echo "$(T "  bootout 완료" "  bootout done")" || echo "$(T "  로드되어 있지 않음" "  Not loaded")"
  if [ -f "$PLIST" ]; then rm -f "$PLIST" && echo "$(T "  삭제: $PLIST" "  Deleted: $PLIST")" || die "$(T "$PLIST 삭제 실패" "deleting $PLIST failed")"; fi
fi

OLDTG=$HOME/Library/LaunchAgents/com.maru.telegram.plist
if [ -f "$OLDTG" ] && [ -z "$DRY" ]; then   # 옛 버전이 등록한 작업 정리(있을 때만, 오류 무시)
  launchctl bootout "gui/$(id -u)/com.maru.telegram" >/dev/null 2>&1; rm -f "$OLDTG"
fi

say "$(T "~/.claude/CLAUDE.md 의 maru 블록 제거" "Removing the maru block from ~/.claude/CLAUDE.md")"
"${CFG[@]}" claude-md-remove --file "$CLAUDE_DIR/CLAUDE.md" --backup-dir "$MARU_DATA/backups" ${DRYARG[@]+"${DRYARG[@]}"} || die "$(T "CLAUDE.md 블록 제거 실패" "CLAUDE.md block removal failed")"

remove_skill() {   # $1=스킬 이름. .maru 표식이 있을 때만 지운다
  if [ -f "$SKILLS/$1/.maru" ]; then
    if [ -n "$DRY" ]; then echo "  (dry-run) rm -rf $SKILLS/$1"; else rm -rf "$SKILLS/$1" && echo "$(T "  삭제: $SKILLS/$1" "  Deleted: $SKILLS/$1")" || die "$(T "$1 삭제 실패" "$1 removal failed")"; fi
  else echo "$(T "  .maru 표식이 없거나 $1 이 없음 — 건드리지 않음" "  No .maru marker or no $1 skill — left alone")"; fi
}
say "$(T "전역 recall 스킬 제거" "Removing the global recall skill")"
remove_skill recall
echo "$(T "전역 korean-plain-writing 스킬 제거" "Removing the global korean-plain-writing skill")"
remove_skill korean-plain-writing

say "$(T "회사 칸의 마루 블록·스킬 제거(있을 때만)" "Removing the maru block and skills in company spaces (only if present)")"
for cdir in "${MARU_COMPANY_ROOT:-$HOME/maru-company}"/*/claude; do   # 앱이 회사 칸에 깔았던 것(syncCompanySettings)
  [ -d "$cdir" ] || continue
  # 앱이 회사 settings.json 에 넣은 마루 훅만 뺀다(사용자 훅은 그대로). 링크는 따라가지 않는다
  if [ -f "$cdir/settings.json" ] && [ ! -L "$cdir/settings.json" ]; then
    while IFS= read -r row; do
      [ -n "$row" ] || continue
      ev=${row%%:*}; rest=${row#*:}; sc=${rest%%:*}
      "${CFG[@]}" hook-remove --settings "$cdir/settings.json" --event "$ev" --match "$MARU_HOME/scripts/$sc" --backup-dir "$MARU_DATA/backups" ${DRYARG[@]+"${DRYARG[@]}"} || die "$(T "$cdir/settings.json 의 $ev 훅 제거 실패" "$cdir/settings.json $ev hook removal failed")"
    done <<EOF
$HOOK_ROWS
EOF
  fi
  if [ -f "$cdir/CLAUDE.md" ]; then
    "${CFG[@]}" claude-md-remove --file "$cdir/CLAUDE.md" --backup-dir "$MARU_DATA/backups" ${DRYARG[@]+"${DRYARG[@]}"} || die "$(T "$cdir/CLAUDE.md 블록 제거 실패" "$cdir/CLAUDE.md block removal failed")"
  fi
  for s in recall korean-plain-writing; do
    [ -f "$cdir/skills/$s/.maru" ] || continue
    if [ -n "$DRY" ]; then echo "  (dry-run) rm -rf $cdir/skills/$s"; else rm -rf "$cdir/skills/$s" && echo "$(T "  삭제: $cdir/skills/$s" "  Deleted: $cdir/skills/$s")" || die "$(T "$cdir/skills/$s 삭제 실패" "$cdir/skills/$s removal failed")"; fi
  done
done

say "$(T "저장소용 홈 접근 허용(.claude/settings.local.json) 제거" "Removing the repository home-access setting (.claude/settings.local.json)")"
"${CFG[@]}" local-settings-remove --file "$MARU_HOME/.claude/settings.local.json" --dir "$HOME" ${DRYARG[@]+"${DRYARG[@]}"} || die "$(T "settings.local.json 정리 실패" "settings.local.json cleanup failed")"

say "$(T "헤드리스 작업 폴더 제거" "Removing the headless work folder")"
if [ -n "$DRY" ]; then echo "  (dry-run) rmdir $MARU_WORK"
elif [ -d "$MARU_WORK" ]; then rmdir "$MARU_WORK" 2>/dev/null && echo "$(T "  삭제: $MARU_WORK" "  Deleted: $MARU_WORK")" || echo "$(T "  비어 있지 않아 남김: $MARU_WORK" "  Not empty, kept: $MARU_WORK")"; fi

if [ -n "$CLI" ] || [ -n "$CMUX" ]; then
  . "$ROOT/scripts/optional.sh"; BACKUPS=$MARU_DATA/backups
  [ -z "$CLI" ] || { say "$(T "maru 명령 링크 제거 (--with-cli)" "Removing the maru command link (--with-cli)")"; uninstall_cli || die "$(T "maru 명령 링크 제거 실패" "maru command link removal failed")"; }
  [ -z "$CMUX" ] || { say "$(T "cmux Dock 설정 제거 (--with-cmux)" "Removing cmux Dock settings (--with-cmux)")"; uninstall_cmux || die "$(T "cmux Dock 설정 제거 실패" "cmux Dock settings removal failed")"; }
fi

say "$(T "남겨 둔 것" "Left in place")"
echo "$(T "  $MARU_DATA (개인 데이터·변경 이력·백업), 기억 폴더($MEM)" "  $MARU_DATA (personal data, change history, backups), memory folder ($MEM)")"
echo "$(T "  필요하면 직접 지우세요. 이 저장소 폴더 자체도 그대로입니다." "  Delete them yourself if you want. The maru folder itself is also left as it is.")"
