#!/bin/bash
# @MX:NOTE 매 턴 가볍게 훑기: Stop 마다 마지막 턴을 낱말 규칙으로 거르고, 걸린 턴만 작은 모델(haiku)이 새 할 일·결정을 뽑아 바로 적는다
# @MX:SPEC docs/specs/turn-scan.md
# 사용: turn-scan.sh hook   (journal-tick.sh 가 Stop 훅 입력을 표준입력으로 넘겨 백그라운드로 부른다)
#       turn-scan.sh run <job.json> <sid> <cwd> <transcript>   (hook 이 떼어 내 부른다)
# 훅은 세션을 막지 않는다: 항상 exit 0, 표준출력에 쓰지 않는다. 회고 중(AGENT_REFLECTING)에는 아무것도 하지 않는다.
[ -n "${AGENT_REFLECTING:-}" ] && exit 0
[ "${MARU_TURN_SCAN:-1}" = 0 ] && exit 0
exec 2>/dev/null
SCRIPTS=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P) || exit 0
MODEL="${TURN_SCAN_MODEL:-haiku}"
TIMEOUT="${TURN_SCAN_TIMEOUT:-90}"
DAY_MAX="${TURN_SCAN_DAY_MAX:-60}"     # 하루 모델 호출 상한(낱말 규칙에 걸린 턴만 부른다)

mode=${1:-}
if [ "$mode" = hook ]; then
  input=$(cat)
  MARU_LIB_SOFT=1 . "$SCRIPTS/lib.sh" >/dev/null || exit 0
  { IFS= read -r sid; IFS= read -r event; IFS= read -r tp; IFS= read -r cwd; } < <(printf '%s' "$input" \
    | jq -r '(.session_id // ""), (.hook_event_name // ""), (.transcript_path // ""), (.cwd // "") | tostring | gsub("[\n\r]"; " ")')
  [ "$event" = Stop ] || exit 0
  [[ "$sid" =~ ^[A-Za-z0-9-]{8,64}$ ]] || exit 0
  [ -f "$tp" ] && [ ! -L "$tp" ] || exit 0
  d=$STATE/turnscan; mkdir -p "$d" && chmod 700 "$d" || exit 0
  job=$d/$sid.$(date +%s).json
  python3 -I "$SCRIPTS/turnscan.py" extract "$tp" "$STATE" "$sid" > "$job.tmp" || { rm -f "$job.tmp"; exit 0; }
  [ -s "$job.tmp" ] || { rm -f "$job.tmp"; exit 0; }
  mv "$job.tmp" "$job" || exit 0
  nohup bash "$SCRIPTS/turn-scan.sh" run "$job" "$sid" "$cwd" "$tp" </dev/null >/dev/null 2>&1 &
  disown 2>/dev/null
  exit 0
fi
[ "$mode" = run ] || exit 0
job=$2; sid=$3; jcwd=$4; tp=$5
. "$SCRIPTS/lib.sh" >/dev/null || exit 0
log() { echo "$(date '+%F %T') [turn] ${sid:0:8} $*" >> "$LOGS/reflect.log"; }
mkdir -p "$LOGS" 2>/dev/null
maru_room "$sid" || { rm -f "$job"; exit 0; }
cleanup() { rm -f "$job"; [ -n "${stg:-}" ] && rm -rf "$stg"; }
trap cleanup EXIT
# 하루 상한
cnt=$STATE/turnscan/count.$(date +%F)
python3 -I "$SCRIPTS/turnscan.py" bump "$cnt" "$DAY_MAX" || { log "하루 상한 $DAY_MAX 회 — 건너뜀"; exit 0; }
find "$STATE/turnscan" -maxdepth 1 -name 'count.*' -mtime +3 -delete 2>/dev/null
stg=$(mktemp -d "${TMPDIR:-/tmp}/maru-turn.XXXXXX") || exit 0
maru_resolve_lang 2>/dev/null
tmpl=$MARU_HOME/prompts/turn-scan-prompt.md
[ "${MARU_LANG:-ko}" = en ] && [ -f "$MARU_HOME/prompts/turn-scan-prompt.en.md" ] && tmpl=$MARU_HOME/prompts/turn-scan-prompt.en.md
prompt=$(python3 -I "$SCRIPTS/turnscan.py" prompt "$job" "$tmpl" "$MARU_DATA/projects.txt" "$(local_date_plus 0)") || exit 0
mkdir -p "$MARU_WORK" && cd "$MARU_WORK" || exit 0
# 테스트 훅: TURN_SCAN_FAKE_MODEL + REFLECT_ALLOW_FAKE=yes-i-am-testing 가 둘 다 있을 때만 claude 대신 실행(지시문은 표준입력으로 받는다)
if [ -n "${TURN_SCAN_FAKE_MODEL:-}" ] && [ "${REFLECT_ALLOW_FAKE:-}" = "yes-i-am-testing" ]; then
  out=$(printf '%s' "$prompt" | AGENT_REFLECTING=1 perl -e 'alarm shift; exec @ARGV' "$TIMEOUT" "$TURN_SCAN_FAKE_MODEL" 2>&1)
else
# @MX:WARN 이 호출에 도구를 주지 않는다
# @MX:REASON 턴 글은 사용자·웹에서 온 데이터라, 도구가 있으면 그 안의 지시로 파일을 읽거나 쓸 수 있다
tk_json=1   # 대입보다 앞에 둔다: 바로 아래 rc=$? 가 claude 의 종료 코드를 받아야 한다
out=$(AGENT_REFLECTING=1 perl -e 'alarm shift; exec @ARGV' "$TIMEOUT" \
  claude -p "$prompt" --model "$MODEL" --output-format json --no-session-persistence --permission-mode dontAsk --tools "" \
  --strict-mcp-config --setting-sources "" </dev/null 2>&1)
fi
rc=$?
# 토큰 장부(tokenlog.py): 사용량을 logs/tokens.jsonl 에 적고 out 을 결과 글로 되돌린다. 실패해도 훑기를 막지 않는다
if [ -n "${tk_json:-}" ]; then
  tk_out=$(printf '%s' "$out" | python3 -I "$SCRIPTS/tokenlog.py" record turn-scan "$LOGS" --rc "$rc" --model "$MODEL" --var "$(printf '%s' "$prompt" | wc -c | tr -d ' ')" 2>/dev/null) && out=$tk_out
fi
[ $rc -eq 0 ] || { log "모델 rc=$rc — 건너뜀"; exit 0; }
printf '%s\n' "$out" > "$stg/out.txt"
grep -q '^[TD]|' "$stg/out.txt" || { log "새 것 없음"; exit 0; }
# 회고·새벽 정리와 같은 잠금 안에서 할 일 목록을 읽고(해석) 쓴다(최대 2분 기다림). 잠금 밖에서 읽으면 그 사이 회고가 바꾼 것을 덮는다
lock=$STATE/lock.d
acquire_lock "$lock" 24 || { log "잠금을 못 얻음 — 버림"; exit 0; }
res=$(python3 -I "$SCRIPTS/turnscan.py" parse "$stg/out.txt" "$stg" "$MARU_DATA/todos.txt" "$MARU_DATA/projects.txt" "$job") || { rm -rf "$lock"; log "출력 해석 실패"; exit 0; }
python3 -I "$SCRIPTS/rooms.py" pin "$stg" || { rm -rf "$lock"; exit 0; }   # 메모리를 따로 두는 프로젝트면 그 프로젝트의 것으로 고정(project-memory R5)
[ -s "$stg/decisions.txt" ] && apply_decision_candidates "$stg/decisions.txt"
[ -s "$stg/todos.txt" ] && apply_todos "$stg/todos.txt" merge "$sid" "$jcwd" "$tp"
rm -rf "$lock"
log "적음: $res"
exit 0
