#!/bin/bash
# @MX:NOTE 프로젝트 메모리 창의 「전체 메모리 사용」 스위치: 이미 쌓인 기억과 일지를 그 프로젝트만의 폴더로 옮기거나 되돌려 합친다. 모델 호출 없음
# @MX:SPEC docs/specs/project-memory.md
# 사용(앱이 부른다): mem-room.sh off|on <태그/슬러그>
#   앱이 설정(room)을 먼저 바꾼 뒤 부르고, 0 이 아니면 설정을 되돌린다. 앞서 시작한 회고는 옛 자리에 마저 적고, 이 스크립트는 그 잠금이 풀린 뒤에 옮긴다
# 종료 코드: 0 끝남(이미 그 상태여도) / 2 잘못 부름 / 5 받을 색인이 꽉 참 / 11 옮기지 못해 되돌림 / 12 회고가 기억을 고치는 중 / 69 환경 오류
SCRIPTS=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
. "$SCRIPTS/lib.sh"
LOG=$LOGS/mem-edit.log
mkdir -p "$LOGS" "$STATE" 2>/dev/null
log() { echo "$(date '+%F %T') [room] $*" >> "$LOG"; }
mode=${1:-}; key=${2:-}
case $mode in off|on) ;; *) echo "usage: mem-room.sh off|on <tag/slug>" >&2; exit 2;; esac
[ -z "${MARU_ROOM:-}" ] && [ -d "$MEM" ] || exit 69
LOCK=$STATE/lock.d
acquire_lock "$LOCK" "${MEMEDIT_LOCK_TRIES:-6}" || exit 12
room=$(python3 -I -c 'import sys; sys.path.insert(0, sys.argv[1]); import rooms; print(rooms.mem_of(sys.argv[2], sys.argv[3]))' "$SCRIPTS" "$MARU_DATA" "$key") || { rm -rf "$LOCK"; exit 69; }
T1=$STATE/txn.mem-room; T2=${room%/memory}/txn.mem-room; PENDING=""
back() { txn_after "$MEM" "$T1"; txn_restore "$MEM" "$T1"; [ -d "$T2" ] && { txn_after "$room" "$T2"; txn_restore "$room" "$T2"; }; PENDING=""; }
trap '[ -n "$PENDING" ] && { back; log "$key $mode: 중단되어 되돌림"; }; txn_end "$T1"; txn_end "$T2"; rm -rf "$LOCK"' EXIT
trap 'exit 143' TERM INT HUP
txn_recover "$MEM"
[ -d "$room" ] && TXN_HOME=${room%/memory} txn_recover "$room"
mem_index_prepare "$MEM"
hist_commit "pre: 메모리 나누기 전 상태" "$MEM"
txn_begin "$MEM" "$T1" || exit 69
if [ -d "$room" ]; then txn_begin "$room" "$T2" || exit 69; fi
PENDING=1
out=$(python3 -I "$SCRIPTS/rooms.py" "$mode" "$MARU_DATA" "$MEM" "$key" 2>>"$LOG"); rc=$?
if [ $rc -ne 0 ]; then back; log "$key $mode 실패 rc=$rc — 되돌림"; [ $rc -eq 5 ] && exit 5; exit 11; fi
PENDING=""; txn_ok "$T1"
log "$key $mode: 기억·일지 줄 $out 옮김"
# 이력: 전체 기억 쪽 커밋에는 옮겨 간 글이 이미 남아 있다(이력은 앱이 화면에 보이지 않는다). 따로 두는 쪽은 자기 이력에 남긴다
hist_commit "room: $mode" "$MEM"
if [ -d "$room" ]; then ( MARU_ROOM=$key MEM=$room; hist_commit "room: $mode" "$room" ); fi
exit 0
