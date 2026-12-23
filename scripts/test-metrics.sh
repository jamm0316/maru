#!/bin/bash
# @MX:NOTE 기억 개선 지표 수집기(metrics.py)의 회귀 시험
# @MX:SPEC docs/specs/memory-loop.md
# 시험: 지표 값, 소급, 이미 있는 날은 다시 쓰지 않음, metrics-until, 문장이 남지 않음, 제외 폴더, 사용법
# 실제 홈·data/·~/.claude 는 건드리지 않는다: 모든 경로를 mktemp 폴더로 준다.
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
REAL_HOME=${HOME:-}
T=$(mktemp -d 2>/dev/null) || { echo "mktemp 실패" >&2; exit 1; }
T=$(cd "$T" && pwd -P)
case "$T" in ""|/|"$REAL_HOME"|"$REAL_HOME"/*|"$REPO"|"$REPO"/*) echo "임시 경로가 아님: $T — 종료" >&2; exit 1;; esac
trap 'case "$T" in /*/*) rm -rf "$T";; esac' EXIT

FAIL=0; N=0
ok()   { N=$((N+1)); echo "  ok   $*"; }
bad()  { N=$((N+1)); FAIL=$((FAIL+1)); echo "  FAIL $*"; }
check() { local name=$1; shift; if "$@"; then ok "$name"; else bad "$name"; fi; }

PY="python3 -I $REPO/scripts/metrics.py"
D=$T/data; P=$T/projects
mkdir -p "$D/state" "$D/logs" "$P/-proj-a" "$P/-private-tmp-x"

# 대화 기록: 낮 12시(로컬)는 어느 시간대에서도 같은 날이다
ts() { python3 -c 'import datetime,sys;print(datetime.datetime(*map(int,sys.argv[1].split("-")),12).astimezone(datetime.timezone.utc).isoformat().replace("+00:00","Z"))' "$1"; }
D1=2026-12-01; D2=2026-12-02; D3=2026-12-03
t1=$(ts $D1); t2=$(ts $D2)
python3 - "$P" "$t1" "$t2" <<'EOF'
import json,sys,os
P,t1,t2=sys.argv[1:]
def u(ts,text): return {"type":"user","timestamp":ts,"message":{"role":"user","content":text}}
def tool(ts,inp): return {"type":"assistant","timestamp":ts,"message":{"content":[{"type":"tool_use","name":"Bash","input":inp}]}}
def ss(ts,tid,n,kind="startup"): return {"type":"attachment","timestamp":ts,"attachment":{"type":"hook_success","hookEvent":"SessionStart","hookName":"SessionStart:"+kind,"toolUseID":tid,"content":"x"*n}}
w=lambda f,rows: open(f,"w").write("".join(json.dumps(r,ensure_ascii=False)+"\n" for r in rows))
# 세션 a: 첫날, 기억을 읽고, 지적 2번, 시작 주입 100+200
w(P+"/-proj-a/a.jsonl",[ss(t1,"s1",100),ss(t1,"s1",200),u(t1,"전에 말했잖아 비밀문장ZQX"),u(t1,"또 까먹었네"),tool(t1,{"command":"cat ~/.claude/projects/x/memory/a.md"})])
# 세션 b: 첫날, 기억을 안 읽음, 압축 뒤 주입은 세지 않음, 훅 블록 속 낱말은 세지 않음
w(P+"/-proj-a/b.jsonl",[ss(t1,"s2",400),ss(t1,"s3",9999,"compact"),u(t1,"<system-reminder>까먹 말했잖아</system-reminder>좋아"),tool(t1,{"command":"ls"})])
# 세션 c: 둘째 날, 도구 결과만 있는 user 줄은 사용자 글이 아님
# 회고 작업 폴더(--exclude 로 뺌)와 답글 인용 속 낱말
os.makedirs(P+"/-w-work",exist_ok=True); w(P+"/-w-work/r.jsonl",[u(t1,"까먹 까먹")])
w(P+"/-proj-a/d.jsonl",[u(t1,"<reply-to>말했잖아</reply-to>그래")])
def wr(ts,n,p): return {"type":"assistant","timestamp":ts,"message":{"content":[{"type":"tool_use","name":n,"input":{"file_path":p}}]}}
w(P+"/-proj-a/c.jsonl",[wr(t2,"Write","/x/a.txt"),wr(t2,"Edit","/x/a.txt"),wr(t2,"Edit","/x/b.txt"),wr(t2,"Read","/x/c.txt"),{"type":"user","timestamp":t2,"message":{"content":[{"type":"tool_result","content":"까먹"}]}},u(t2,"고마워")])
# 제외 폴더(헤드리스·시험 세션)
w(P+"/-private-tmp-x/z.jsonl",[u(t1,"까먹 까먹")])
EOF
# 설계 문서 이력: 첫날 decide 2번, 다른 커밋 1번
git init -q --bare -b trunk "$D/design-history.git"
W=$T/w; git init -q "$W"; (cd "$W" && for m in "design: decide — a/b" "design: decide — a/c" "design: record a/b"; do
  GIT_AUTHOR_DATE="${D1}T12:00:00" GIT_COMMITTER_DATE="${D1}T12:00:00" git -c user.name=t -c user.email=t@t commit -q --allow-empty -m "$m"; done
  git push -q "$D/design-history.git" HEAD:main 2>/dev/null)
# 회고 로그: 둘째 날 놓친 결정 3줄(본 로그 2 + 돌려 쓴 로그 1)
printf '%s 10:00:00 결정 후보: ok 새 2줄 → 전체 2줄(버린 줄 0)\n%s 11:00:00 결정 후보 없음: x\n' $D2 $D2 > "$D/logs/reflect.log"
printf '%s 09:00:00 [dream] 결정 후보: ok 새 1줄 → 전체 1줄(버린 줄 0)\n' $D2 > "$D/logs/dream.log.1"
# 반응: 둘째 날 👍 두 답, 그중 하나는 뒤에 지움 / 😂 는 세지 않음
ms=$(python3 -c 'import datetime,sys;print(int(datetime.datetime(*map(int,sys.argv[1].split("-")),12).timestamp()*1000))' $D2)
U=11111111-1111-4111-8111-111111111111
printf '{"t":%s,"sid":"%s","at":1,"on":1,"e":"👍"}\n{"t":%s,"sid":"%s","at":2,"on":1,"e":"👍"}\n{"t":%s,"sid":"%s","at":2,"on":0,"e":""}\n{"t":%s,"sid":"%s","at":3,"on":1,"e":"😂"}\n' \
  $ms $U $ms $U $ms $U $ms $U > "$D/state/feedback.jsonl"

# 전달 표지: 첫날 세션 a 에 두 턴(검색 1 + 후보 1, 같은 후보 다시 1). 검색 항목 낱말은 뒤 도구 입력에 나온다
sec=$(python3 -c 'import datetime,sys;print(int(datetime.datetime(*map(int,sys.argv[1].split("-")),12).timestamp()))' $D1)
mkdir -p "$D/state/app"
printf '{"v":1,"at":%s,"role":"mark","kind":"relay","items":[{"k":"search","t":"memory a.md 기억","w":["기억"]},{"k":"candidate","t":"후보 문장 하나"}]}\n{"role":"user","text":"x"}\n{"v":1,"at":%s,"role":"mark","kind":"relay","items":[{"k":"candidate","t":"후보 문장 하나"}]}\n' $sec $sec > "$D/state/app/a.talk.jsonl"
printf '{"t":%s,"k":"0123456789ab","v":"no"}\n' $sec > "$D/state/recall-feedback.jsonl"
# 둘째 날: 쓰임 표시가 있는 턴(r1 씀, r2 안 씀)과 표시가 없는 r3 항목
sec2=$(python3 -c 'import datetime,sys;print(int(datetime.datetime(*map(int,sys.argv[1].split("-")),12).timestamp()))' $D2)
printf '{"v":1,"at":%s,"role":"user","text":"q"}\n{"v":1,"at":%s,"role":"mark","kind":"relay","items":[{"k":"decision","t":"가","r":"r1"},{"k":"memory","t":"나","r":"r2"},{"k":"memory","t":"다"},{"k":"search","t":"라","r":"r3"}]}\n{"v":1,"at":%s,"role":"assistant","text":"답\\n<!-- maru-used: r1,r3 -->"}\n{"v":1,"at":%s,"role":"user","text":"q2"}\n' $sec2 $sec2 $((sec2+3)) $((sec2+9)) > "$D/state/app/b.talk.jsonl"

mkdir -p "$D/logs"; printf '%s 10:00:00 [turn] abcd1234 적음: T 2 D 1\n%s 11:00:00 [turn] abcd1234 새 것 없음\n' $D2 $D2 >> "$D/logs/reflect.log"
echo "== 수집"
out=$($PY collect --data "$D" --projects "$P" --since $D1 --today 2026-12-04 --exclude /w/work); rc=$?
check "rc=0, 3일 기록" [ $rc -eq 0 -a "$(wc -l < "$D/state/metrics.jsonl" | tr -d ' ')" = 3 ]
row() { grep "\"d\": \"$1\"" "$D/state/metrics.jsonl"; }
val() { row "$1" | python3 -c 'import json,sys;v=json.load(sys.stdin)[sys.argv[1]];print("null" if v is None else v)' "$2"; }
check "첫날 세션 3개(제외 폴더·작업 폴더 빼고)" [ "$(val $D1 sessions)" = 3 ]
check "첫날 기억 안 연 세션 2개, 67%" [ "$(val $D1 no_mem_read)" = 2 -a "$(val $D1 no_mem_read_pct)" = 67 ]
check "첫날 시작 주입 중앙값: startup 묶음(300, 400) → 350, 압축 주입은 제외" [ "$(val $D1 start_inject_chars_median)" = 350 ]
check "첫날 지적 2번(훅 블록·답글 인용·제외 폴더 제외)" [ "$(val $D1 corrections)" = 2 ]
check "첫날 같은 턴 결정 2번" [ "$(val $D1 decide_same_turn)" = 2 ]
check "둘째 날 세션 1개, 도구 결과 속 낱말은 지적 아님" [ "$(val $D2 sessions)" = 1 -a "$(val $D2 corrections)" = 0 ]
check "부탁한 횟수와 만들고 고친 파일 수(같은 파일은 하나, 경로는 남기지 않음)" [ "$(val $D1 asks)/$(val $D1 files)/$(val $D2 asks)/$(val $D2 files)" = 4/0/1/2 -a -z "$(grep /x/ "$D/state/metrics.jsonl")" ]
check "둘째 날 놓친 결정 3줄(.1 로그 포함)" [ "$(val $D2 missed_decisions)" = 3 ]
check "전달: 첫날 2턴·3항목·반복 1·쓰임 1·도움 안 됨 1" [ "$(val $D1 relay_turns)/$(val $D1 relay_items)/$(val $D1 relay_repeat)/$(val $D1 relay_used)/$(val $D1 relay_unhelpful)" = 2/3/1/1/1 ]
check "쓰임 표시를 따름: 둘째 날 4항목 중 판정 3·쓰임 2" [ "$(val $D2 relay_items)/$(val $D2 relay_judged)/$(val $D2 relay_used)" = 4/3/2 ]
check "검색 적중: 검색 항목 판정 1·쓰임 1" [ "$(val $D2 relay_search_judged)/$(val $D2 relay_search_used)" = 1/1 ]
check "매 턴 훑기: 로그의 적은 수" [ "$(val $D2 turnscan_todos)/$(val $D2 turnscan_decisions)" = 2/1 ]
check "전달이 없는 날은 relay 칸 없음" [ -z "$(row $D3 | grep relay_)" ]
wk=$($PY relay --data "$D" --from $D1 --to $D3)
check "주간 합계: 7항목, 쓰임 3, 판정 3, 후보 28.6%, 검색 적중 100%, 훑기 2·1" python3 -c 'import json,sys;o=json.loads(sys.argv[1]);sys.exit(not(o["relay_items"]==7 and o["relay_used"]==3 and o["relay_judged"]==3 and o["candidate_pct"]==28.6 and o["days"]==3 and o["search_used_pct"]==100.0 and o["turnscan_todos"]==2))' "$wk"
check "둘째 날 👍 1개(지운 반응·😂 제외)" [ "$(val $D2 thumbs_up)" = 1 ]
check "원자료가 시작되기 전 날은 null(첫날 놓친 결정·👍), 뒤 날은 0" [ "$(val $D1 missed_decisions)" = null -a "$(val $D1 thumbs_up)" = null -a "$(val $D3 thumbs_up)" = 0 -a "$(val $D3 decide_same_turn)" = 0 ]
check "셋째 날은 세션 없음, 비율은 null" [ "$(val $D3 sessions)" = 0 -a "$(val $D3 no_mem_read_pct)" = null ]
check "대화 문장이 남지 않음" sh -c '! grep -q "ZQX\|까먹\|말했" "$1"' _ "$D/state/metrics.jsonl"
check "파일 권한 600" [ "$(python3 -c 'import os,sys;print(oct(os.stat(sys.argv[1]).st_mode & 0o777)[2:])' "$D/state/metrics.jsonl")" = 600 ]

echo "== 이미 있는 날은 다시 쓰지 않음"
cp "$D/state/metrics.jsonl" "$T/before"
out=$($PY collect --data "$D" --projects "$P" --today 2026-12-04); rc=$?
check "다시 돌리면 새로 셀 날 없음, 파일 그대로" [ $rc -eq 0 -a "$out" = "metrics: 새로 셀 날 없음" ]
check "파일 내용 같음" cmp -s "$T/before" "$D/state/metrics.jsonl"
out=$($PY collect --data "$D" --projects "$P" --today 2026-12-06)
check "이틀 뒤에는 빠진 이틀만 붙임" [ "$(wc -l < "$D/state/metrics.jsonl" | tr -d ' ')" = 5 ]

echo "== metrics-until"
echo 2026-12-06 > "$D/state/metrics-until"
out=$($PY collect --data "$D" --projects "$P" --today 2026-12-20)
check "끝 날짜(12-06)까지만 잼" [ "$(wc -l < "$D/state/metrics.jsonl" | tr -d ' ')" = 6 ]
check "마지막 줄이 12-06" sh -c 'tail -1 "$1" | grep -q "\"d\": \"2026-12-06\""' _ "$D/state/metrics.jsonl"

echo "== 날짜가 깨진 줄·미래 날짜 줄"
D7=$T/d7; mkdir -p "$D7/state"; printf '{"d": "bad"}\n{"d": "2099-01-01"}\n' > "$D7/state/metrics.jsonl"
$PY collect --data "$D7" --projects "$P" --since $D1 --today 2026-12-02 >/dev/null 2>&1; rc=$?
check "깨진 날짜·미래 줄은 버리고 계속 잼" [ $rc -eq 0 -a "$(wc -l < "$D7/state/metrics.jsonl" | tr -d ' ')" = 1 ]
$PY collect --data "$D7" --projects "$P" --today 2026-12-04 >/dev/null 2>&1
check "다음 날에도 이어서 잼" [ "$(wc -l < "$D7/state/metrics.jsonl" | tr -d ' ')" = 3 ]
D6=$T/d6; mkdir -p "$D6/state"
$PY collect --data "$D6" --projects "$P" --today 2026-12-02 --exclude /w/work >/dev/null 2>&1
check "처음 실행은 대화 기록의 가장 이른 시각(파일 수정 시각 아님)부터" sh -c 'head -1 "$1" | grep -q "\"d\": \"2026-12-01\""' _ "$D6/state/metrics.jsonl"
check "원자료가 없으면 결정·반응 지표는 null" [ "$(grep -c '"decide_same_turn": null' "$D6/state/metrics.jsonl")" = 1 ]

echo "== 보기·사용법·이상한 파일"
check "show 가 머리줄과 6줄" [ "$($PY show --data "$D" | wc -l | tr -d ' ')" = 7 ]
$PY collect --data "$D" >/dev/null 2>&1; check "projects 없으면 rc=2" [ $? -eq 2 ]
$PY collect --data "$D" --projects "$P" --today 12/04 >/dev/null 2>&1; check "날짜 형식 틀리면 rc=2" [ $? -eq 2 ]
D9=$T/d9; mkdir -p "$D9/state"; ln -s /etc/hosts "$D9/state/metrics.jsonl"
$PY collect --data "$D9" --projects "$P" --since $D1 --today 2026-12-02 >/dev/null 2>&1; check "metrics.jsonl 이 링크면 거부(rc=1)" [ $? -eq 1 ]
D8=$T/d8; mkdir -p "$D8/state"; echo '{"d": "깨짐' > "$D8/state/metrics.jsonl"
$PY collect --data "$D8" --projects "$P" --since $D1 --today 2026-12-02 >/dev/null 2>&1
check "깨진 줄은 버리고 새로 셈" [ "$(wc -l < "$D8/state/metrics.jsonl" | tr -d ' ')" = 1 ]
check "dream.sh 가 수집기를 부르고 작업 폴더를 뺌" grep -q 'metrics.py" collect .*--exclude "$MARU_WORK"' "$REPO/scripts/dream.sh"

[ $FAIL -eq 0 ] && echo "test-metrics: OK ($N 항목)" || { echo "test-metrics: FAIL $FAIL / $N"; exit 1; }
