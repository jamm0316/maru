#!/bin/bash
# @MX:NOTE 기존 기억 머리말 이전 도구(미리보기 기본, --apply 일 때만 기억 폴더를 바꿈)
# @MX:SPEC docs/specs/memory-loop.md
# @MX:ANCHOR [mem-migrate-okf] 기존 기억의 머리말을 OKF 새 키로 이전한다(기본은 미리보기, --apply 일 때만 씀)
# @MX:SPEC docs/specs/memory-loop.md
# 사용: mem-migrate-okf.sh [--apply]
# 잠금(state/lock.d, R9)을 쥔 뒤 memmeta.py migrate 를 부른다. 미리보기는 파일을 바꾸지 않는다.
# --apply: txn_begin → migrate --apply → mem_validate → 실패 시 txn_restore, 성공 시 이력 저장소에 "OKF 머리말 이전" 커밋.
# 종료 코드: 0 성공(또는 미리보기) / 1 검증 실패로 되돌림·변환 오류 / 12 잠금을 못 쥠 / 69 환경 오류
SCRIPTS=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
APPLY=0
for a in "$@"; do
  case $a in
    --apply) APPLY=1 ;;
    *) echo "사용: mem-migrate-okf.sh [--apply]" >&2; exit 2 ;;
  esac
done
MARU_LIB_SOFT=1 . "$SCRIPTS/lib.sh"; lib_rc=$?
unset MARU_LIB_SOFT
[ "$lib_rc" -eq 0 ] && [ -d "${MEM:-}" ] || { echo "환경 오류: ${MARU_ENV_ERR:-기억 폴더를 찾지 못함}" >&2; exit 69; }
LOG=$LOGS/migrate-okf.log
mkdir -p "$LOGS" "$STATE" 2>/dev/null
log() { echo "$(date '+%F %T') $*" >> "$LOG"; }

LOCK=$STATE/lock.d
acquire_lock "$LOCK" 1 || { echo "다른 회고가 도는 중이라 끝냅니다. 잠시 뒤 다시 실행하세요."; log "잠금 실패 — 종료"; exit 12; }
TXN=$STATE/txn.migrate
trap 'rm -rf "$LOCK"; txn_end "$TXN"' EXIT

if [ "$APPLY" -ne 1 ]; then
  python3 -I "$SCRIPTS/memmeta.py" migrate "$MEM" || exit $?
  echo "(미리보기입니다. 파일은 바꾸지 않았습니다. 적용하려면 --apply)"
  exit 0
fi

n=$(find "$MEM" -maxdepth 1 -type f -name '*.md' ! -name MEMORY.md | wc -l | tr -d ' ')
txn_begin "$MEM" "$TXN" || { echo "스냅샷 실패 — 아무것도 바꾸지 않음"; log "스냅샷 실패"; exit 1; }
if ! python3 -I "$SCRIPTS/memmeta.py" migrate "$MEM" --apply; then
  txn_after "$MEM" "$TXN"; txn_restore "$MEM" "$TXN"
  echo "변환 오류 — 되돌림"; log "변환 오류 — 되돌림"; exit 1
fi
txn_after "$MEM" "$TXN"
if ! reason=$(mem_validate "$MEM" "$n"); then
  txn_restore "$MEM" "$TXN"
  echo "검증 실패 — 되돌림: $reason"; log "검증 실패 — 되돌림: $reason"; exit 1
fi
txn_ok "$TXN"   # 통과했다: 여기서 끊겨도 다음 실행이 되돌리지 않는다
# 해시 포함 줄로 비교해 내용이 바뀐 파일을 잡는다
changed=$(comm -3 <(sort "$TXN.A") <(sort "$TXN.B") | sed 's/^[[:space:]]*[0-9a-f]\{32\} //' | sort -u)
paths=()
while IFS= read -r f; do [ -n "$f" ] && paths+=("$MEM/${f#./}"); done <<< "$changed"
if [ ${#paths[@]} -gt 0 ]; then
  hist_git add -A -- "${paths[@]}" >> "$LOG" 2>&1
  if ! hist_git diff --cached --quiet -- "${paths[@]}" 2>/dev/null; then
    hist_git commit -q -m "OKF 머리말 이전" -- "${paths[@]}" >> "$LOG" 2>&1 && echo "이력 저장소에 커밋했습니다: OKF 머리말 이전 (${#paths[@]}개 파일)"
  fi
fi
log "적용 완료(${#paths[@]}개 파일)"
exit 0
