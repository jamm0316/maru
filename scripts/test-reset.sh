#!/bin/bash
# @MX:NOTE 「처음부터 다시 시작」 이전 대화를 회고하지 않는 규칙(reset_blocks)의 시험
# @MX:SPEC docs/specs/app-reset.md
# lib.sh reset_blocks 판정과 reflect.sh --run·dream.sh 가 그 판정을 부르는지 본다. 0=통과 1=실패.
# 실제 홈·기억 폴더·data/·~/.claude 는 건드리지 않는다: HOME/MARU_*/CLAUDE_CONFIG_DIR 를 mktemp 폴더로 강제하고 임시 경로가 아니면 종료한다.
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
REAL_HOME=${HOME:-}
T=$(mktemp -d 2>/dev/null) || { echo "mktemp 실패" >&2; exit 1; }
T=$(cd "$T" && pwd -P)
case "$T" in ""|/|"$REAL_HOME"|"$REAL_HOME"/*|"$REPO"|"$REPO"/*) echo "임시 경로가 아님: $T — 종료" >&2; exit 1;; esac
trap 'case "$T" in /*/*) rm -rf "$T";; esac' EXIT

FAIL=0; N=0
ok()  { N=$((N+1)); echo "  ok   $*"; }
bad() { N=$((N+1)); FAIL=$((FAIL+1)); echo "  FAIL $*"; }
not() { ! "$@"; }
check() { local name=$1; shift; if "$@"; then ok "$name"; else bad "$name"; fi; }

export HOME="$T/home" MARU_HOME="$T/maru" MARU_DATA="$T/maru/data" CLAUDE_CONFIG_DIR="$T/claude"
mkdir -p "$HOME" "$MARU_DATA/state" "$CLAUDE_CONFIG_DIR/projects/p"
MARU_LIB_SOFT=1 . "$REPO/scripts/lib.sh" >/dev/null 2>&1
type reset_blocks >/dev/null 2>&1 || { echo "reset_blocks 가 정의되지 않음" >&2; exit 1; }
STATE="$MARU_DATA/state"

TR="$CLAUDE_CONFIG_DIR/projects/p/11111111-1111-1111-1111-111111111111.jsonl"
printf '%s\n' '{"type":"user"}' > "$TR"
NOW=$(date +%s)

check "시각 파일이 없으면 막지 않는다" not reset_blocks "$TR"
rm -f "$STATE/reset-at"
echo $((NOW + 100)) > "$STATE/reset-at"
check "기록이 초기화 시각보다 먼저 만들어졌으면 막는다" reset_blocks "$TR"
echo $((NOW - 100)) > "$STATE/reset-at"
check "기록이 초기화 시각보다 나중에 만들어졌으면 막지 않는다" not reset_blocks "$TR"
echo "abc" > "$STATE/reset-at"
check "시각 파일이 숫자가 아니면 막지 않는다" not reset_blocks "$TR"
echo $((NOW + 100)) > "$STATE/reset-at"
check "기록 파일이 없으면 막지 않는다" not reset_blocks "$T/none.jsonl"
rm -f "$STATE/reset-at"; ln -s "$T/x" "$STATE/reset-at"
check "시각 파일이 링크면 읽지 않는다" not reset_blocks "$TR"
rm -f "$STATE/reset-at"

check "reflect.sh 훅·실행 모드가 reset_blocks 를 부른다" bash -c '[ "$(grep -c "reset_blocks" "$1")" -ge 2 ]' _ "$REPO/scripts/reflect.sh"
check "dream.sh 의 놓친 세션 훑기가 reset_blocks 를 부른다" grep -q 'reset_blocks "\$f"' "$REPO/scripts/dream.sh"
check "reflect.sh: 잠금을 쥔 뒤에 reset_blocks 를 한 번 더 본다" bash -c 'awk "/acquire_lock \"\\\$LOCK\"/{a=NR} /reset_blocks/{if(a&&NR>a)b=1} END{exit !b}" "$1/scripts/reflect.sh"' _ "$REPO"
check "bash -n lib.sh reflect.sh dream.sh" bash -c 'bash -n "$1/scripts/lib.sh" && bash -n "$1/scripts/reflect.sh" && bash -n "$1/scripts/dream.sh"' _ "$REPO"

# reflect.sh --run: 초기화 시각 이전 기록은 모델을 부르지 않고 10 으로 끝난다(claude 는 PATH 에 없어도 된다)
echo $((NOW + 100)) > "$STATE/reset-at"
mkdir -p "$MARU_DATA/logs" "${MEM:-$T/nomem}"
out=$(bash "$REPO/scripts/reflect.sh" --run "$TR" 11111111-1111-1111-1111-111111111111 2>&1 </dev/null); rc=$?
if [ "$rc" -eq 11 ]; then
  echo "  skip reflect.sh --run 통합 확인: 이 환경에서 환경 오류로 끝남(${out:0:80})"
else
  check "reflect.sh --run: 이전 대화는 종료 코드 10" test "$rc" -eq 10
  check "reflect.sh --run: last.reflect 에 skip|reset" bash -c 'grep -Eq "^[0-9]+\|skip\|reset\|" "$1/last.reflect"' _ "$STATE"
fi

echo "test-reset: $((N-FAIL))/$N"
[ "$FAIL" -eq 0 ]
