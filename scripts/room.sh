#!/bin/bash
# @MX:NOTE 「전체 메모리 사용」을 끈 프로젝트의 대화면 기억 폴더(MEM)를 그 프로젝트의 것으로 바꾼다(source 전용)
# @MX:SPEC docs/specs/project-memory.md
# 부르기 전에 MEM·MARU_DATA 가 정해져 있어야 한다. 끈 프로젝트가 하나도 없으면(대부분) 파이썬을 띄우지 않는다.
# maru_room <대화 id> [파이썬]: 0 = 정함(바뀌었거나 바꿀 것 없음), 1 = 어느 쪽인지 알 수 없음. 1 이면 부른 쪽은 기억을 읽지도 쓰지도 않는다.
# 바꾸면 MEM·MARU_ROOM·MARU_PROJECT·MARU_BASE_MEM(전체 기억: 상시 규칙만 읽는다)·MEM_SETTINGS·TXN_HOME 을 정해 내보낸다.
# @MX:ANCHOR [room-env] 대화 id 로 어느 기억 폴더를 쓸지 정한다
# @MX:SPEC docs/specs/project-memory.md
maru_room() {
  local dir line key cf="${MARU_DATA:-}/project-config.json" py=${2:-python3}
  [ -n "${MARU_ROOM:-}" ] && [ -n "${MARU_BASE_MEM:-}" ] && return 0   # 부모가 이미 정했다
  unset MARU_ROOM MARU_BASE_MEM
  [ -e "$cf" ] || [ -L "$cf" ] || return 0
  grep -q '"room"' "$cf" 2>/dev/null; case $? in 0) ;; 1) return 0 ;; *) return 1 ;; esac
  dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P) || return 1
  line=$("$py" -I "$dir/rooms.py" env "$MARU_DATA" "$1" "${MARU_PROJECT:-}" 2>/dev/null) || return 1
  [ -n "$line" ] || return 0
  if [ "$line" = - ]; then MARU_PROJECT=""; export MARU_PROJECT; return 0; fi
  key=${line%%$'\t'*}
  MARU_BASE_MEM=$MEM; MEM=${line#*$'\t'}; MARU_ROOM=$key; MARU_PROJECT=$key; TXN_HOME=${MEM%/memory}
  export MARU_BASE_MEM MEM MARU_ROOM MARU_PROJECT TXN_HOME
  [ -d "$MEM" ] && [ ! -L "$MEM" ] || return 1
  [ -z "${MEM_SETTINGS:-}" ] || MEM_SETTINGS=$(jq -nc --arg m "$MEM" '{autoMemoryDirectory:$m}' 2>/dev/null) || return 1
  return 0
}
