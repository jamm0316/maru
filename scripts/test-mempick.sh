#!/bin/bash
# @MX:NOTE 작은 모델 고르기(mempick.py) 회귀 시험
# @MX:SPEC docs/specs/memory-search.md
# 시험: 가짜 모델로 미리 띄우기·고르기·시간 제한·끄기를 본다. 모든 파일은 mktemp 에 둔다.
SCRIPTS=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
T=$(mktemp -d) || exit 1
trap 'pkill -f "mempick.py warm $T" 2>/dev/null; rm -rf "$T"' EXIT
pass=0; fail=0
ok() { if [ "$1" = "$2" ]; then pass=$((pass+1)); else fail=$((fail+1)); echo "FAIL $3: got [$1] want [$2]"; fi; }
SID=abcdef12-0000
cat > "$T/fake.sh" <<'F'
#!/bin/bash
# 가짜 모델: stdin 한 줄(stream-json)을 받고 FAKE_SLEEP 초 뒤 result 한 줄을 낸다
IFS= read -r line
sleep "${FAKE_SLEEP:-0}"
printf '%s\n' '{"type":"system"}'
printf '%s\n' "{\"type\":\"result\",\"result\":${FAKE_OUT:-\"[]\"}}"
F
chmod +x "$T/fake.sh"
ask() {  # $1 기다릴 초
  python3 -I - "$SCRIPTS" "$T" "$SID" "$1" <<'P'
import sys, json
sys.path.insert(0, sys.argv[1])
import mempick
c = [{"doc": {"file": "feedback-a.md", "mtype": "feedback", "name": "a", "desc": "규칙 a"}}, {"doc": {"file": "project-b.md", "mtype": "project", "name": "b", "desc": "사실 b"}}]
print(json.dumps(mempick.ask(sys.argv[2], sys.argv[3], "질문", "", "", c, float(sys.argv[4]))))
P
}
warm() { MARU_PICK_FAKE="$T/fake.sh" MARU_PICK_IDLE=${IDLE:-20} nohup python3 -I "$SCRIPTS/mempick.py" warm "$T" </dev/null >/dev/null 2>&1 & }
wait_fifo() { for _ in $(seq 50); do [ -p "$T/pick/shared-pool.fifo" ] && return 0; sleep 0.1; done; return 1; }

ok "$(ask 0.3)" "null" "띄워 둔 것이 없으면 None"
FAKE_OUT='"[\"feedback-a.md\"]"' warm; wait_fifo; sleep 0.3
FAKE_OUT='"[\"feedback-a.md\"]"' warm; sleep 0.5
ok "$(pgrep -f "mempick.py warm $T" | wc -l | tr -d ' ')" "1" "지킴이는 하나"
printf 'garbage\n{"id":"0000000000000000","at":1,"prompt":"old"}\n' > "$T/pick/shared-pool.fifo"; sleep 0.3
ok "$(ask 3)" '["feedback-a.md"]' "잘못된 줄·오래된 요청은 버리고 계속 기다림"
wait_fifo; sleep 0.3
ok "$(SID=other-session-9 ask 3)" '["feedback-a.md"]' "다른 세션도 같은 지킴이를 쓴다"
pkill -f "mempick.py warm $T"; sleep 0.5
FAKE_OUT='"[\"project-b.md\", \"없는-파일.md\", \"feedback-a.md\"]"' warm; wait_fifo; sleep 0.3
ok "$(ask 3)" '["project-b.md", "feedback-a.md"]' "고른 순서대로, 후보에 없는 이름은 버림"
ok "$(ls "$T/pick" | grep -c '\.out$')" "0" "읽은 답 파일은 지움"
wait_fifo; sleep 0.3
ok "$(ask 3)" '["project-b.md", "feedback-a.md"]' "답한 뒤 다음 글용으로 다시 띄움"
ok "$(cat "$T/pick/count.$(date +%Y%m%d)")" "4" "부른 횟수 집계"
wait_fifo; sleep 0.3
ok "$(MARU_PICK_DAY_MAX=4 ask 3)" "null" "하루 상한을 넘으면 None"
ok "$(MARU_PICK=0 ask 3)" "null" "MARU_PICK=0 이면 None"
ok "$(AGENT_REFLECTING=1 ask 3)" "null" "회고 세션에서는 None"
pkill -f "mempick.py warm $T"; sleep 0.5
ok "$(ls "$T/pick" | grep -c 'fifo$')" "0" "끝나면 FIFO 를 지움"
ok "$(pgrep -f "$T/fake.sh" | wc -l | tr -d ' ')" "0" "끝나면 모델 프로그램도 끝남"
FAKE_SLEEP=2 FAKE_OUT='"[\"feedback-a.md\"]"' warm; wait_fifo; sleep 0.3
ok "$(ask 0.5)" "null" "제한 시간 안에 답이 없으면 None"
ok "$(grep -c '^late ' "$T/pick/stat.$(date +%Y%m%d)")" "1" "늦은 호출 기록"
pkill -f "mempick.py warm $T"; sleep 0.5
FAKE_OUT='"설명만 있고 배열 없음"' warm; wait_fifo; sleep 0.3
ok "$(ask 3)" "null" "배열이 없는 답은 None"
pkill -f "mempick.py warm $T"; sleep 0.5
IDLE=1 warm; wait_fifo; sleep 8
ok "$(ls "$T/pick" | grep -c 'fifo$')" "0" "글이 없으면 스스로 끝남"
ok "$(python3 -I -c 'import sys; sys.path.insert(0, sys.argv[1]); import mempick; print(mempick.parse("[\"a\",\"a\",\"b\",1]", {"a","b"}))' "$SCRIPTS")" "['a', 'b']" "parse 중복·비문자 제거"
# apply_picks: 고른 기억이 앞, 기억이 아닌 결과는 유지, 고르지 않은 기억은 빠짐
ok "$(python3 -I -c '
import sys; sys.path.insert(0, sys.argv[1]); import recall
m=lambda f:{"doc":{"kind":"memory","file":f,"id":"m:"+f}}
j={"doc":{"kind":"journal","file":"j","id":"j:1"}}
res=[m("x.md"),j]; c=[m("x.md"),m("y.md")]
print([r["doc"]["id"] for r in recall.apply_picks(res,c,["y.md","z.md"])], [r["doc"]["id"] for r in recall.apply_picks(res,c,[])])' "$SCRIPTS")" "['m:y.md', 'j:1'] ['j:1']" "apply_picks"
# mem-pick.sh: 훅은 바로 돌아오고(떼어 냄) 지킴이가 뜬다
D=$(mktemp -d); mkdir -p "$D/state"
t0=$(date +%s); echo '{"session_id":"abcdef12-0000"}' | MARU_DATA="$D" MARU_PICK_FAKE="$T/fake.sh" MARU_PICK_IDLE=3 bash "$SCRIPTS/mem-pick.sh"; rc=$?; t1=$(date +%s)
ok "$rc" "0" "mem-pick.sh exit 0"
ok "$([ $((t1 - t0)) -le 2 ] && echo fast)" "fast" "mem-pick.sh 는 기다리지 않고 돌아온다"
for _ in $(seq 30); do [ -p "$D/state/pick/shared-pool.fifo" ] && break; sleep 0.1; done
ok "$([ -p "$D/state/pick/shared-pool.fifo" ] && echo up)" "up" "mem-pick.sh 가 지킴이를 띄운다"
pkill -f "mempick.py warm $D"; sleep 0.3; rm -rf "$D"
echo "test-mempick: $pass 통과, $fail 실패"
[ "$fail" = 0 ]
