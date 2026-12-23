#!/bin/bash
# @MX:NOTE 할 일 스스로 확인: 회고 뒤 두 시간에 한 번까지, 남은 할 일이 이미 끝났는지 일지·결정·커밋·PR 로 확인해 뺀다
# @MX:SPEC docs/specs/todos.md
# 사용: todo-settle.sh <회고한 세션의 cwd>   (reflect.sh 가 잠금을 놓은 뒤에도 돌게 떼어 부른다). 항상 exit 0, 표준출력 없음.
[ "${MARU_TODO_SETTLE:-1}" = 0 ] && exit 0
exec >/dev/null 2>&1
SCRIPTS=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P) || exit 0
. "$SCRIPTS/lib.sh" || exit 0
LOG=$LOGS/reflect.log
log() { echo "$(date '+%F %T') [todo] $*" >> "$LOG"; }
mkdir -p "$STATE" "$LOGS" "$MARU_WORK" || exit 0
MODEL=${TODO_SETTLE_MODEL:-sonnet} EVERY=${TODO_SETTLE_EVERY:-7200} LIMIT=${TODO_SETTLE_TIMEOUT:-150}
repos=$STATE/todo-repos.txt stamp=$STATE/todo-settle.at
[ -n "${1:-}" ] && python3 -I "$SCRIPTS/todo_settle.py" repo "$repos" "$1"
now=$(date +%s); last=$(cat "$stamp" 2>/dev/null); [[ "$last" =~ ^[0-9]{1,11}$ ]] || last=0
[ $((now - last)) -ge "$EVERY" ] || exit 0
[ -s "$MARU_DATA/todos.txt" ] || [ -s "$MARU_DATA/todos-maru.txt" ] || exit 0
usage_gate >/dev/null || exit 0
stg=$(mktemp -d "${TMPDIR:-/tmp}/maru-settle.XXXXXX") || exit 0
trap 'rm -rf "$stg"' EXIT
echo "$now" > "$stamp"   # 모델을 부르기 전에 적는다: 실패해도 두 시간 안에 다시 부르지 않는다
recent_decisions_text > "$stg/decisions.txt"
python3 -I "$SCRIPTS/todo_settle.py" prompt "$MARU_DATA" "$MEM" "$repos" "$stg/decisions.txt" "$(maru_localized "$MARU_HOME/prompts/todo-settle-prompt.md")" "$stg/job.json" > "$stg/prompt.txt" || exit 0
cd "$MARU_WORK" || exit 0
# 테스트 훅: 둘 다 있을 때만 claude 대신 실행(지시문은 표준입력). 시험 중인데 가짜 모델이 없으면 진짜 모델을 부르지 않는다
if [ "${REFLECT_ALLOW_FAKE:-}" = "yes-i-am-testing" ]; then
  [ -n "${TODO_SETTLE_FAKE_MODEL:-}" ] || exit 0
  out=$("$TODO_SETTLE_FAKE_MODEL" < "$stg/prompt.txt"); rc=$?
else
  # @MX:WARN 이 호출에 도구를 주지 않는다
  # @MX:REASON 일지·커밋 글은 바깥에서 온 글일 수 있어, 도구가 있으면 그 안의 지시로 파일을 읽거나 쓸 수 있다
  out=$(AGENT_REFLECTING=1 perl -e 'alarm shift; exec @ARGV' "$LIMIT" \
    claude -p --model "$MODEL" --output-format json --no-session-persistence --permission-mode dontAsk --tools "" \
    --strict-mcp-config --setting-sources "" < "$stg/prompt.txt" 2>&1); rc=$?
  tk_out=$(printf '%s' "$out" | python3 -I "$SCRIPTS/tokenlog.py" record todo-settle "$LOGS" --rc "$rc" --model "$MODEL" --var "$(wc -c < "$stg/prompt.txt" | tr -d ' ')" 2>/dev/null) && out=$tk_out
fi
[ $rc -eq 0 ] || { log "할 일 확인: 모델 rc=$rc — 건너뜀"; exit 0; }
printf '%s\n' "$out" > "$stg/out.txt"
n=$(python3 -I "$SCRIPTS/todo_settle.py" parse "$stg/out.txt" "$stg/job.json" "$stg/todos.txt") || { log "할 일 확인: 출력 해석 실패"; exit 0; }
[ -s "$stg/todos.txt" ] || { log "할 일 확인: 끝난 것 없음"; exit 0; }
acquire_lock "$STATE/lock.d" 60 || { log "할 일 확인: 잠금을 못 얻음 — 버림"; exit 0; }
trap 'rm -rf "$stg" "$STATE/lock.d"' EXIT
unset MARU_SESSION_AT
MARU_TODO_CLOSED=$stg/closed.txt apply_todos "$stg/todos.txt" merge
[ -s "$stg/closed.txt" ] && apply_journal "$stg/closed.txt" todo-chk ""   # 새벽 정리가 되살리지 않게 일지에 남긴다
log "할 일 확인: 끝난 것 ${n}개"
exit 0
