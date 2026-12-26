#!/bin/bash
# @MX:NOTE 프로젝트 메모리 창의 「전체 메모리 사용」 스위치: 이미 쌓인 기억과 일지를 그 프로젝트만의 폴더로 옮기거나 되돌려 합친다. 모델 호출 없음
# @MX:SPEC docs/specs/project-memory.md
# 사용(앱이 부른다): mem-room.sh off|on <태그/슬러그>
#   앱이 설정(room)을 먼저 바꾼 뒤 부르고, 0 이 아니면 설정을 되돌린다. 앞서 시작한 회고는 옛 자리에 마저 적고, 이 스크립트는 그 잠금이 풀린 뒤에 옮긴다
# mem-room.sh sync: 설정과 실제 자리가 어긋난 프로젝트를 설정에 맞춰 마저 옮긴다(앱이 켜질 때, 스위치가 실패한 뒤, 새벽 정리 앞). 옮기다 꺼졌거나 옛 백업을 되살린 때다
# 종료 코드: 0 끝남(이미 그 상태여도) / 2 잘못 부름 / 5 받을 색인이 꽉 참 / 11 옮기지 못해 되돌림 / 12 회고가 기억을 고치는 중 / 69 환경 오류
SCRIPTS=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
. "$SCRIPTS/lib.sh"
LOG=$LOGS/mem-edit.log
mkdir -p "$LOGS" "$STATE" 2>/dev/null
log() { echo "$(date '+%F %T') [room] $*" >> "$LOG"; }
mode=${1:-}; key=${2:-}
case $mode in off|on|sync) ;; *) echo "usage: mem-room.sh off|on <tag/slug> | sync" >&2; exit 2;; esac
[ -z "${MARU_ROOM:-}" ] || exit 69
if [ "$mode" = sync ]; then [ -d "$MARU_DATA/rooms" ] || grep -q '"room"' "$MARU_DATA/project-config.json" 2>/dev/null || exit 0; fi   # 써 본 적이 없으면(대부분) 바로 끝
[ -d "$MEM" ] || { mkdir -p "$MEM" && printf '# 기억\n' > "$MEM/MEMORY.md"; } || exit 69   # 처음부터 다시 시작한 직후
LOCK=$STATE/lock.d
acquire_lock "$LOCK" "${MEMEDIT_LOCK_TRIES:-6}" || exit 12
T1=$STATE/txn.mem-room; T2=""; room=""; PENDING=""
back() { txn_after "$MEM" "$T1"; txn_restore "$MEM" "$T1"; txn_after "$room" "$T2"; txn_restore "$room" "$T2"; PENDING=""; }
trap '[ -n "$PENDING" ] && { back; log "$key $mode: 중단되어 되돌림"; }; txn_end "$T1"; [ -n "$T2" ] && txn_end "$T2"; rm -rf "$LOCK"' EXIT
trap 'exit 143' TERM INT HUP
one() {   # one off|on <키>
  local out rc
  room=$(python3 -I "$SCRIPTS/rooms.py" ensure "$MARU_DATA" "$2" 2>>"$LOG") && [ -n "$room" ] || return 69
  T2=${room%/memory}/txn.mem-room
  TXN_HOME=${room%/memory} txn_recover "$room"
  txn_begin "$MEM" "$T1" && txn_begin "$room" "$T2" || return 69
  # 강제로 꺼졌을 때는 다음 실행이 되돌리지 않는다(.ok): 받는 쪽에 다 쓴 뒤에만 지우므로 잃는 것이 없고, sync 가 마저 옮긴다. 한쪽만 되돌리면 옮긴 줄이 양쪽에서 사라진다
  txn_ok "$T1"; txn_ok "$T2"
  PENDING=1
  out=$(python3 -I "$SCRIPTS/rooms.py" "$1" "$MARU_DATA" "$MEM" "$2" 2>>"$LOG"); rc=$?
  if [ $rc -ne 0 ]; then back; log "$2 $1 실패 rc=$rc — 되돌림"; [ $rc -eq 5 ] && return 5; return 11; fi
  trap '' TERM INT HUP   # 다 옮겼다: 앱의 시간 초과가 이 뒤에 와도 실패로 끝나지 않게
  PENDING=""; log "$2 $1: 기억·일지 줄 $out 옮김"
  # 이력: 전체 기억 쪽 커밋에는 옮겨 간 글이 이미 남아 있다(이력은 앱이 화면에 보이지 않는다). 따로 두는 쪽은 자기 이력에 남긴다
  hist_commit "room: $1" "$MEM"
  ( MARU_ROOM=$2 MEM=$room; hist_commit "room: $1" "$room" )
  return 0
}
txn_recover "$MEM"
mem_index_prepare "$MEM"
hist_commit "pre: 메모리 나누기 전 상태" "$MEM"
if [ "$mode" != sync ]; then one "$mode" "$key"; exit $?; fi
list=$(python3 -I "$SCRIPTS/rooms.py" drift "$MARU_DATA" "$MEM" 2>>"$LOG") || exit 69
worst=0
while read -r m k; do
  [ -n "$k" ] || continue
  trap 'exit 143' TERM INT HUP
  key=$k; one "$m" "$k" || worst=$?
  txn_end "$T1"; txn_end "$T2"
done <<< "$list"
exit $worst
