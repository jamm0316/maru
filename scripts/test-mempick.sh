#!/bin/bash
# @MX:NOTE 작은 모델 고르기(mempick.py) 회귀 시험
# @MX:SPEC docs/specs/memory-search.md
# 시험: 가짜 모델로 자리 찜·판단과 고르기·끄기, 도구 훅에서 넣기·고치기 직전 멈춤·다음 글에 넣기를 본다. 모든 파일은 mktemp 에 둔다.
SCRIPTS=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
T=$(mktemp -d) || exit 1
trap 'pkill -f "mempick.py (warm|boot) $T" 2>/dev/null; rm -rf "$T"' EXIT
pass=0; fail=0
ok() { if [ "$1" = "$2" ]; then pass=$((pass+1)); else fail=$((fail+1)); echo "FAIL $3: got [$1] want [$2]"; fi; }
SID=abcdef12-0000
mkdir -p "$T/bin"; ln -s "$(command -v python3)" "$T/bin/python3"; export PATH="$T/bin:/usr/bin:/bin"   # 진짜 claude 를 띄우지 않는다
export MARU_PICK_READY=0.3 MARU_PICK_SLOTS=1   # 자리 수를 정해 두지 않으면 빈 번호의 자리를 새로 띄운다(찬 시작). 그 시험만 자리 수를 따로 준다
cat > "$T/fake.py" <<'F'
#!/usr/bin/env python3
# 가짜 모델: 한 줄에 한 번 답한다. 첫 물음에는 FAKE_NEED, 후보가 온 물음에는 FAKE_OUT. 답마다 FAKE_SLEEP 초 걸린다
import json, os, sys, time
for line in sys.stdin:
    t = json.loads(line)["message"]["content"][0]["text"]
    open(os.environ["FAKE_LOG"], "a").write(("pick " if t.startswith("찾은 기억 후보") else "need ") + str(os.getpid()) + "\n")
    time.sleep(float(os.environ.get("FAKE_SLEEP", "0")))
    print(json.dumps({"type": "system"}), flush=True)
    print(json.dumps({"type": "result", "result": os.environ.get("FAKE_OUT", "{}") if t.startswith("찾은 기억 후보") else os.environ.get("FAKE_NEED", '{"need": 2, "kw": ["워크트리", "배포"]}')}), flush=True)
F
chmod +x "$T/fake.py"
export FAKE_LOG="$T/fake.log"; : > "$FAKE_LOG"
MEM="$T/mem"; mkdir -p "$MEM" "$T/state/app" "$T/state/ctx"
mk() { printf '%s\n' '---' "name: ${1%.md}" "description: $3" 'metadata:' "  type: $2" '---' "$3" > "$MEM/$1"; }
mk feedback-worktree.md feedback "코드 수정은 새 워크트리에서 한다"
mk project-deploy.md project "배포는 금요일에 하지 않기로 했다"
mk reference-lunch.md reference "점심 식당 목록은 노션에 있다"
ST="$T/state"
start() {  # 맡기기. 인자: 세션 id(기본 SID)
  python3 -I - "$SCRIPTS" "$T" "${1:-$SID}" "$MEM" <<'P'
import os, sys
sys.path.insert(0, sys.argv[1])
import mempick
print(mempick.start(sys.argv[2] + "/state", sys.argv[3], "이거 고쳐 줘", "", "", {"mem": sys.argv[4], "data": sys.argv[2], "lang": "ko", "tag": None, "keys": [], "cwd": "/", "seen": [], "shown": os.environ.get("SHOWN", "").split(), "room": 1000}))
P
}
take() { python3 -I -c 'import sys; sys.path.insert(0, sys.argv[1]); import mempick; print(" ".join(x["i"] for x in mempick.take(sys.argv[2], sys.argv[3], float(sys.argv[4]))))' "$SCRIPTS" "$ST" "${2:-$SID}" "$1"; }
warm() { MARU_PICK_FAKE="$T/fake.py" MARU_PICK_IDLE=${IDLE:-20} nohup python3 -I "$SCRIPTS/mempick.py" warm "$ST" "${1:-0}" </dev/null >/dev/null 2>&1 & }
ready() { for _ in $(seq 50); do [ -f "$ST/pick/pool-${1:-0}.at" ] && break; sleep 0.1; done; sleep 0.5; }
stopall() { pkill -f "mempick.py warm $T"; sleep 0.5; }
today=$(date +%Y%m%d); STAT="$ST/pick/stat.$today"; LATE="$ST/pick/late"

ok "$(start)" "False" "띄워 둔 것이 없고 모델 프로그램도 없으면 맡기지 못함"
export FAKE_OUT='{"feedback-worktree.md": 2, "없는-파일.md": 3, "project-deploy.md": 3, "reference-lunch.md": 1}'
warm; ready; warm; sleep 0.5
ok "$(pgrep -f "mempick.py warm $T" | wc -l | tr -d ' ')" "1" "자리마다 지킴이는 하나"
ok "$(python3 -I "$SCRIPTS/mempick.py" warm "$ST" 9; pgrep -f "mempick.py warm $T" | wc -l | tr -d ' ')" "1" "자리 수 밖의 번호는 띄우지 않음"
mv "$ST/pick/pool-0.at" "$ST/pick/pool-0.at.claim"
printf 'garbage\n{"id":"0000000000000000","at":1,"sid":"abcdef12-0000","q":"old","job":{}}\n' > "$ST/pick/pool-0.fifo"; sleep 6
ok "$([ -f "$ST/pick/pool-0.at" ] && echo back)" "back" "찜만 하고 맡기지 않은 자리는 다시 내놓음"
ok "$(start) $(take 3)" "True m:project-deploy.md m:feedback-worktree.md" "키워드로 찾아 점수순으로, 후보에 없는 이름과 낮은 점수는 버림"
ok "$(awk '{print $1}' "$FAKE_LOG" | tr '\n' ' ')$(awk '{print $2}' "$FAKE_LOG" | sort -u | wc -l | tr -d ' ')" "need pick 1" "판단과 고르기를 같은 프로그램에 이어 묻는다"
ok "$(take 0)" "" "한 번 가져간 기억은 다시 내지 않음"
ok "$(start)" "False" "방금 다시 띄운 자리는 아직 준비 전이라 맡기지 못함"
ok "$(grep -c '^busy ' "$STAT")" "1" "빈 자리 없음 기록"
ready
ok "$(start other-session-9) $(take 3 other-session-9)" "True m:project-deploy.md m:feedback-worktree.md" "다른 세션도 같은 자리를 쓴다"
ready
ok "$(SHOWN=m:project-deploy.md start) $(take 3)" "True m:feedback-worktree.md" "이미 보여 준 기억은 후보에서 뺌"
n=$(cat "$ST/pick/count.$today"); ready
ok "$(MARU_PICK_DAY_MAX=$n start)$(ls "$LATE" | grep -c 'json$' | tr -d ' ')" "False0" "하루 상한을 넘으면 맡기지 않고 기다리는 표지도 남기지 않음"
ok "$(MARU_PICK=0 start)$(AGENT_REFLECTING=1 start)" "FalseFalse" "끄기(MARU_PICK=0)와 회고 세션"
stopall
ok "$(ls "$ST/pick" | grep -c 'fifo$\|\.at')" "0" "끝나면 FIFO·자리 표지를 지움"
ok "$(pgrep -f "$T/fake.py" | wc -l | tr -d ' ')" "0" "끝나면 모델 프로그램도 끝남"
: > "$FAKE_LOG"; FAKE_NEED='{"need": 0}' warm; ready
ok "$(start) $(take 3)$(ls "$LATE" | grep -c 'json$' | tr -d ' ')$(grep -c pick "$FAKE_LOG")" "True 00" "기억이 필요 없는 글이면 고르기를 묻지 않고 아무것도 남기지 않음"
ok "$(grep -c '^none ' "$STAT")" "1" "필요 없음 기록"
stopall
FAKE_NEED='설명만 있음' warm; ready
ok "$(start) $(take 3)$(grep -c '^bad ' "$STAT")" "True 1" "읽지 못한 답은 아무것도 넣지 않음"
stopall
# 두 자리: 두 세션이 함께 맡기면 서로 다른 자리에서 둘 다 답을 받는다
export MARU_PICK_SLOTS=2 FAKE_SLEEP=1; warm 0; warm 1; ready 0; ready 1
ok "$(start) $(start other-session-9) $(start third-session-1)" "True True False" "자리 둘에 셋이 오면 하나는 맡기지 못함"
ok "$(take 0)|$(take 3.5)|$(take 3 other-session-9)" "|m:project-deploy.md m:feedback-worktree.md|m:project-deploy.md m:feedback-worktree.md" "아직이면 바로 빈 목록, 기다리면 받음, 둘은 따로 답함"
ready 0; ready 1
ok "$(MARU_PARENT_WS=lead MARU_WS=child1 start child-aaaa-1) $(MARU_PARENT_WS=lead MARU_WS=child2 start child-aaaa-2) $(start)" "True False True" "하위 세션 둘이 몰려도 사용자 세션은 전용 자리를 얻는다"
sleep 3; ready 0
ok "$(start)" "True" "새 글"
python3 -I -c 'import sys; sys.path.insert(0, sys.argv[1]); import mempick; mempick.drop(sys.argv[2], sys.argv[3])' "$SCRIPTS" "$ST" "$SID"; sleep 3
ok "$([ -e "$LATE/$SID.json" ] && echo left)" "" "그사이 새 글이 왔으면 앞 글의 결과를 버림"
unset FAKE_SLEEP; stopall
IDLE=1 warm; ready; sleep 7
ok "$(ls "$ST/pick" | grep -c 'fifo$')" "0" "글이 없으면 스스로 끝남"

# 도구 훅: 찾은 기억을 도구 호출 앞에서 넣는다
put() { mkdir -p "$LATE"; python3 -I - "$SCRIPTS" "$MEM" "$LATE/$SID.json" "$1" "$2" "${3:-0}" <<'P'
import sys, json, time, os
sys.path.insert(0, sys.argv[1])
import recall, ctxdelta, datetime
docs = [d for d in recall.file_docs(sys.argv[2], "", datetime.date.today()) if d["kind"] == "memory" and d.get("file") in sys.argv[5].split()]
res = [{"doc": d, "words": ["낱말"]} for d in docs]
json.dump({"id": "0" * 16, "at": time.time() - float(sys.argv[6]), "st": sys.argv[4], "items": ctxdelta.pack(recall.pick(res, sys.argv[2], "ko"), res)}, open(sys.argv[3], "w"))
P
}
reset() { rm -rf "$ST/ctx" "$LATE"; mkdir -p "$ST/ctx"; printf '%s\n' '{"v":1,"dec":[],"mem":{},"shown":[],"cand":[],"keys":[],"rs":[],"rc":0,"sh":[],"lr":0,"rn":2}' > "$ST/ctx/$SID.json"
  printf '{"v":1,"at":%s,"role":"user","text":"고쳐 줘"}\n' "$(date +%s)" > "$ST/app/$SID.talk.jsonl"; rm -f "$ST/app/$SID.act.jsonl"; }
mkdir -p "$T/repo/scripts"; for f in "$SCRIPTS"/*.py "$SCRIPTS"/talk-log.sh; do ln -s "$f" "$T/repo/scripts/"; done; rm "$T/repo/scripts/talk-log.sh"; cp "$SCRIPTS/talk-log.sh" "$T/repo/scripts/"; ln -s "$T" "$T/repo/data"
pre() { printf '{"session_id":"%s","hook_event_name":"PreToolUse","tool_use_id":"t%s","tool_name":"%s","tool_input":%s%s}' "$SID" "$RANDOM" "$1" "$2" "${3:-}" | env -u MARU_SURFACE MARU_APP_SESSION=app-session-1 bash "$T/repo/scripts/talk-log.sh" pre; }
has() { case "$1" in *"$2"*) echo y ;; *) echo n ;; esac; }
reset; put done "feedback-worktree.md project-deploy.md"
out=$(pre Read '{"file_path":"/a/b"}')
ok "$(has "$out" '"additionalContext"')$(has "$out" 'permissionDecision')$(has "$out" '새 워크트리')" "yny" "읽는 도구 앞에서는 멈추지 않고 기억을 덧붙임"
ok "$(has "$out" '[r3] ')$(has "$out" 'maru-used')" "yy" "번호는 글과 함께 넣은 것 다음부터, 쓰임 표시 약속도 붙음"
ok "$(grep -c '"kind":"relay"' "$ST/app/$SID.talk.jsonl")$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(len(d["rs"]), d["lr2"] > 0)' "$ST/ctx/$SID.json")" "12 True" "읽기 화면 표지와 이미 보여 준 기록을 남김"
ok "$(pre Read '{"file_path":"/a/b"}')" "" "다음 도구에는 다시 내지 않음"
reset; put done "feedback-worktree.md"
out=$(pre Edit '{"file_path":"/a/b"}')
ok "$(has "$out" '"permissionDecision":"deny"')$(has "$out" '새 워크트리')" "yy" "파일을 고치기 직전이면 한 번 멈추고 규칙을 먼저 보임"
ok "$([ -e "$ST/app/$SID.act.jsonl" ] && echo act)" "" "멈춘 호출은 활동 기록에 남기지 않음"
sleep 1.6
ok "$(pre Edit '{"file_path":"/a/b"}')$([ -e "$ST/app/$SID.act.jsonl" ] && echo act)" "act" "같은 호출을 다시 하면 지나감"
reset; put done "feedback-worktree.md"
ok "$(has "$(pre Bash '{"command":"cd x && git commit -m a"}')" deny)" "y" "커밋도 멈춤"
reset; put done "feedback-worktree.md"
ok "$(has "$(pre Bash '{"command":"git status"}')" deny)" "n" "조회 명령은 멈추지 않음"
reset; put done "project-deploy.md"
out=$(pre Edit '{"file_path":"/a/b"}'); ok "$(has "$out" deny)$(has "$out" 금요일)" "ny" "규칙이 아닌 기억이면 고치기 앞에서도 멈추지 않음"
reset; put done "feedback-worktree.md"
ok "$(pre Read '{"file_path":"/a"}' ',"agent_id":"a1"')$([ -e "$LATE/$SID.json" ] && echo kept)" "kept" "하위 에이전트의 호출에는 넣지 않고 남겨 둠"
reset; put wait ""; t0=$(date +%s); pre Read '{"file_path":"/a"}' >/dev/null; t1=$(date +%s)
ok "$([ $((t1 - t0)) -le 1 ] && echo fast)" "fast" "아직 찾는 중이면 읽는 도구는 기다리지 않음"
(sleep 1; put done "feedback-worktree.md") &
ok "$(has "$(pre Edit '{"file_path":"/a/b"}')" deny)" "y" "고치기 직전에는 잠깐 기다려 받음"; wait $!
reset; put wait "" 60; t0=$(date +%s); pre Edit '{"file_path":"/a"}' >/dev/null; t1=$(date +%s)
ok "$([ $((t1 - t0)) -le 1 ] && echo fast)" "fast" "오래된 일이면 고치기 직전에도 기다리지 않음"
reset; put done "feedback-worktree.md" 700
ok "$(pre Read '{"file_path":"/a"}')" "" "10분이 지난 기억은 넣지 않음"
reset; put done "feedback-worktree.md"
ok "$(has "$(pre Read '{"file_path":"/a"}')" deny)$(has "$(pre Edit '{"file_path":"/a/b"}')" deny)" "ny" "같은 메시지의 읽기가 규칙을 가져갔으면 함께 부른 고치기도 멈춤"
sleep 1.6; ok "$(pre Edit '{"file_path":"/a/b"}')" "" "규칙을 본 뒤에 다시 부르면 지나감"
reset; put done "feedback-worktree.md"
ok "$(has "$(pre Bash '{"command":"git -C x -c a=b commit -m m"}')" deny)" "y" "전역 옵션이 여럿인 커밋도 멈춤"
# 답이 먼저 끝나면 다음 글에 넣는다
reset; put done "feedback-worktree.md"
nxt() { printf '{"session_id":"%s","hook_event_name":"UserPromptSubmit","cwd":"/","prompt":"%s"}' "$SID" "$1" | MARU_APP_SESSION=${APP-app-session-1} python3 -I "$SCRIPTS/ctxdelta.py" delta "$MEM" "$T" "$T" ko ""; }
ok "$(has "$(nxt '그럼 이어서 하자')" '새 워크트리')" "y" "답이 먼저 끝나 못 넣은 기억은 다음 글에 넣음"
reset; ok "$(has "$(nxt '워크트리 코드 수정 배포 금요일')" '새 워크트리')" "y" "맡길 자리가 없으면 낱말 검색 결과를 넣음"
FAKE_SLEEP=1 warm; ready; reset
ok "$(has "$(nxt '워크트리 코드 수정 배포 금요일')" '새 워크트리') $(take 4)" "n m:project-deploy.md m:feedback-worktree.md" "맡겼으면 글과 함께 넣지 않고 바로 돌아옴"
ready; reset
ok "$(has "$(APP= nxt '워크트리 코드 수정 배포 금요일')" '새 워크트리')" "y" "앱이 띄우지 않은 세션은 도구 훅이 없으니 낱말 검색 결과를 넣음"
ok "$(nxt '[마루 자동 알림] 하위 세션 보고')$(ls "$LATE" 2>/dev/null | grep -c 'json$' | tr -d ' ')" "0" "앱의 고정 문장은 맡기지 않음"
stopall
ok "$(python3 -I -c 'import sys; sys.path.insert(0, sys.argv[1]); import mempick; print(mempick.parse("{\"a\": 2, \"b\": 3, \"c\": 1, \"x\": 3, \"d\": 2, \"e\": 2}", set("abcde")))' "$SCRIPTS")" "['b', 'a', 'd']" "parse 점수순 3개, 1점과 모르는 이름은 뺌"
# apply_picks: 고른 기억이 앞, 기억이 아닌 결과는 유지, 고르지 않은 기억은 빠짐
ok "$(python3 -I -c '
import sys; sys.path.insert(0, sys.argv[1]); import recall
m=lambda f:{"doc":{"kind":"memory","file":f,"id":"m:"+f}}
j={"doc":{"kind":"journal","file":"j","id":"j:1"}}
res=[m("x.md"),j]; c=[m("x.md"),m("y.md")]
print([r["doc"]["id"] for r in recall.apply_picks(res,c,["y.md","z.md"])], [r["doc"]["id"] for r in recall.apply_picks(res,c,[])])' "$SCRIPTS")" "['m:y.md', 'j:1'] ['j:1']" "apply_picks"
# 찬 시작: 쉬는 동안 지킴이가 모두 끝난 뒤의 첫 글. 그 자리에서 띄워 그 글을 첫 일로 준다
stopall; export MARU_PICK_SLOTS=2 MARU_PICK_IDLE=20 FAKE_SLEEP=0.3; b0=$(grep -c '^busy ' "$STAT")
cold() { MARU_PICK_FAKE="$T/fake.py" start "$1"; }
ms() { python3 -I -c "import time; print(int(time.time() * 1000))"; }
t0=$(ms); r=$(MARU_ROOM=x cold cold-aaaa-1); t1=$(ms)
ok "$r $([ $((t1 - t0)) -lt 900 ] && echo fast)" "True fast" "띄워 둔 자리가 없으면 새로 띄워 맡기고 기다리지 않는다"
ok "$(take 5 cold-aaaa-1)" "m:project-deploy.md m:feedback-worktree.md" "새로 띄운 자리가 첫 글에 답한다"
ready 0
ok "$(cold cold-aaaa-2) $(cold cold-aaaa-3) $(take 5 cold-aaaa-2)|$(take 5 cold-aaaa-3)" "True True m:project-deploy.md m:feedback-worktree.md|m:project-deploy.md m:feedback-worktree.md" "뜬 자리는 그대로 쓰고, 모자라면 빈 자리를 하나 더 띄운다"
ok "$(pgrep -f "mempick.py boot $T" | wc -l | tr -d ' ') $(grep -c '^busy ' "$STAT")" "2 $b0" "지킴이는 자리 수를 넘지 않고 자리 없음도 늘지 않는다"
ready 0; ready 1; pkill -f "mempick.py boot $T"; sleep 0.5
( cold cold-aaaa-4 & cold cold-aaaa-5 & cold cold-aaaa-6 & wait ) >/dev/null; sleep 2.5
ok "$(pgrep -f "mempick.py boot $T" | wc -l | tr -d ' ') $(grep -l '"wait"' "$LATE"/cold-*.json 2>/dev/null | wc -l | tr -d ' ')" "2 0" "셋이 한꺼번에 띄워도 지킴이는 둘이고, 못 얻은 글은 기다리는 표지를 남기지 않는다"
pkill -f "mempick.py boot $T"; sleep 0.5; unset MARU_PICK_IDLE
ok "$(pgrep -f "$T/fake.py" | wc -l | tr -d ' ')" "0" "새로 띄운 지킴이도 끝나면 모델 프로그램을 치운다"
# 띄운 프로그램이 곧바로 끝나거나 실행되지 않으면 기다리는 표지를 지우고, 한동안 낱말 검색으로 돌아간다
printf '#!/bin/sh\nexit 1\n' > "$T/dead.sh"; chmod +x "$T/dead.sh"
for f in "$T/dead.sh" "$T/nope"; do
  rm -f "$ST/pick/cold.bad"
  r=$(MARU_PICK_FAKE="$f" start cold-bbbb-1); sleep 1; pkill -f "mempick.py boot $T"; sleep 0.3
  ok "$r $(ls "$LATE" | grep -c '^cold-bbbb-1.json$') $(MARU_PICK_FAKE="$f" start cold-bbbb-2)" "True 0 False" "프로그램이 답을 못 내면 표지를 지우고 다음 글은 낱말 검색 (${f##*/})"
done
rm -f "$ST/pick/cold.bad"
# mem-pick.sh: 훅은 바로 돌아오고(떼어 냄) 자리 수만큼 지킴이가 뜬다
D=$(mktemp -d); mkdir -p "$D/state"
t0=$(date +%s); echo '{"session_id":"abcdef12-0000"}' | MARU_DATA="$D" MARU_PICK_SLOTS=3 MARU_PICK_FAKE="$T/fake.py" MARU_PICK_IDLE=5 bash "$SCRIPTS/mem-pick.sh"; rc=$?; t1=$(date +%s)
ok "$rc" "0" "mem-pick.sh exit 0"
ok "$([ $((t1 - t0)) -le 2 ] && echo fast)" "fast" "mem-pick.sh 는 기다리지 않고 돌아온다"
for _ in $(seq 30); do [ -p "$D/state/pick/pool-2.fifo" ] && break; sleep 0.1; done
ok "$(ls "$D/state/pick" | grep -c 'fifo$')" "3" "mem-pick.sh 가 자리 셋을 띄운다"
pkill -f "mempick.py warm $D"; sleep 0.3; rm -rf "$D"
echo "test-mempick: $pass 통과, $fail 실패"
[ "$fail" = 0 ]
