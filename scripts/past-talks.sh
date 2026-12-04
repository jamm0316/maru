#!/bin/bash
# @MX:NOTE 첫 만남 스킬이 부른다: 지난 대화 기록의 범위를 내거나(scope) 사용자가 쓴 글을 줄여 낸다(read)
# @MX:SPEC docs/specs/memory-loop.md
# 사용: past-talks.sh scope|read [--days N] [--max N]
# read 는 사용자가 동의한 뒤에만 부른다. 훅이 아니다. 사람이 시킨 세션이 직접 부른다.
set -u
here=$(cd "$(dirname "$0")" && pwd -P)

# python3 찾기: talk-log.sh 와 같은 순서. /usr/bin/python3 는 설치 창을 띄울 수 있어 뺀다.
py=""
IFS=: read -r -a _dirs <<< "${MARU_TOOL_DIRS-/Library/Developer/CommandLineTools/usr/bin:/opt/homebrew/bin:/usr/local/bin}"
for _d in ${_dirs[@]+"${_dirs[@]}"}; do
  [ -n "$_d" ] && [ "$_d" != /usr/bin ] && [ -x "$_d/python3" ] && { py=$_d/python3; break; }
done
if [ -z "$py" ]; then py=$(command -v python3 2>/dev/null); [ "$py" != /usr/bin/python3 ] || py=""; fi
[ -n "$py" ] || { echo "python3 를 찾지 못했습니다 / python3 not found" >&2; exit 1; }

exec "$py" -I "$here/past_talks.py" "$@"
