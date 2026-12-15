#!/bin/bash
# @MX:NOTE 결정 후보 대기열(candidates.py)과 검색 「도움 안 됨」 감점의 회귀 시험
# @MX:SPEC docs/specs/memory-loop.md
# 시험: 목록, 이미 결정된 줄 빼기, 적기(maru decide)·버리기, 처리한 줄을 회고가 다시 못 올림, 잘못된 id, 「도움 안 됨」 감점. 0=통과 1=실패.
# 실제 data/ 는 건드리지 않는다: MARU_DATA 를 mktemp 폴더로 강제한다.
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
PY=$(command -v python3)

DATA=$T/data; mkdir -p "$DATA/state" "$DATA/projects/t/alpha" "$DATA/projects/t/beta"
printf 't|alpha|알파\nt|beta|베타\n' > "$DATA/projects.txt"
mkdoc() { local f=$1; shift; { printf '# 문서\n\n## 목표\n- 시험\n\n## 범위와 비범위\n- 시험\n\n## 결정\n'; printf '%s\n' "$@"; printf '\n## 미결\n- U-1: 없음\n\n## 현재 상태\n- 시험\n\n## 다음 할 일\n- 시험\n\n## 주의와 금지\n- 시험\n\n## 참고\n- 시험\n'; } > "$f"; }
mkdoc "$DATA/projects/t/alpha/design.md" '- D-1 (2026-12-01): 배포는 금요일에만 한다'
mkdoc "$DATA/projects/t/beta/design.md" '- D-1 (2026-12-01): 처음'
Q=$DATA/state/decision-candidates.txt
printf '%s\n' 't/alpha|배포는 금요일에만 한다' 't/beta|베타 알림은 하루 한 번만 보낸다' 't/alpha,t/beta|두 프로젝트에 같이 적는 결정이다' '형식이 틀린 줄' > "$Q"
cand() { MARU_DATA=$DATA MARU_LANG=ko "$PY" -I "$REPO/scripts/candidates.py" "$@"; }

echo "== 목록"
out=$(cand list); rc=$?
check "list 는 exit 0, JSON 배열" "$PY" -I -c 'import json,sys;sys.exit(0 if isinstance(json.loads(sys.argv[1]),list) else 1)' "$out"
check "이미 결정에 있는 줄은 목록에서 빠짐" sh -c '! printf %s "$1" | grep -q "금요일"' _ "$out"
check "이미 결정에 있는 줄은 대기열 파일에서도 빠짐" sh -c '! grep -q "금요일" "$1"' _ "$Q"
check "형식이 틀린 줄은 목록에 없음" sh -c '! printf %s "$1" | grep -q "형식이 틀린"' _ "$out"
check "두 줄이 남음" "$PY" -I -c 'import json,sys;sys.exit(0 if len(json.loads(sys.argv[1]))==2 else 1)' "$out"
id_of() { "$PY" -I -c 'import json,sys;print([x["id"] for x in json.loads(sys.argv[1]) if sys.argv[2] in x["text"]][0])' "$out" "$1"; }

echo "== 적기·버리기"
ida=$(id_of "하루 한 번"); idb=$(id_of "두 프로젝트")
cand accept "$ida" 2>"$T/err"; rc=$?
check "accept 는 exit 0" [ "$rc" = 0 ]
check "설계 문서 결정에 적힘" grep -q "베타 알림은 하루 한 번만 보낸다" "$DATA/projects/t/beta/design.md"
check "대기열에서 빠짐" sh -c '! grep -q "하루 한 번" "$1"' _ "$Q"
cand reject "$idb"; check "reject 는 exit 0" [ $? = 0 ]
check "버린 줄은 설계 문서에 안 적힘" sh -c '! grep -q "두 프로젝트에 같이" "$1"' _ "$DATA/projects/t/alpha/design.md"
check "처리 기록이 남음" sh -c 'grep -q "^reject	" "$1" && grep -q "^accept	" "$1"' _ "$DATA/state/decision-candidates-done.txt"
cand accept 000000000000; check "없는 id 는 exit 3" [ $? = 3 ]
cand frob; check "잘못된 명령은 exit 2" [ $? = 2 ]

echo "== 처리한 줄은 회고가 다시 못 올림"
STG=$T/decisions.txt; printf '%s\n' 't/alpha,t/beta|두 프로젝트에 같이 적는 결정이다' 't/alpha|새 후보 하나' > "$STG"
( export MARU_DATA=$DATA STATE=$DATA/state; MARU_LIB_SOFT=1 . "$REPO/scripts/lib.sh" >/dev/null 2>&1; log() { :; }; apply_decision_candidates "$STG" )
check "버린 줄은 다시 안 쌓임" sh -c '! grep -q "두 프로젝트에 같이" "$1"' _ "$Q"
check "새 줄은 쌓임" grep -q "새 후보 하나" "$Q"

echo "== 검색 「도움 안 됨」 감점"
MEM=$T/mem; mkdir -p "$MEM/journal"
for i in $(seq 1 6); do printf -- '---\nname: f%s\ndescription: 일반 기억 %s\nmetadata:\n  type: project\n---\n본문\n' "$i" "$i" > "$MEM/f$i.md"; done
printf -- '---\nname: k\ndescription: 큐피알 배포 창구는 주디 서버다\nmetadata:\n  type: feedback\n---\n본문\n' > "$MEM/k.md"
"$PY" -I - "$REPO/scripts" "$MEM" "$DATA" <<'E' > "$T/fb.txt"
import sys, json, time
sys.path.insert(0, sys.argv[1]); import recall
mem, data = sys.argv[2], sys.argv[3]
q = "큐피알 배포 창구 주디 서버 어디야"
r1 = [r for r in recall.recall(mem, data, q) if r["doc"]["file"] == "k.md"]
k = recall.content_key(r1[0]["doc"].get("scope"), r1[0]["doc"]["desc"]) if r1 else ""
open(data + "/state/recall-feedback.jsonl", "w").write(json.dumps({"t": time.time(), "k": k, "v": "no"}) + "\n" + json.dumps({"t": time.time() - 100 * 86400, "k": k, "v": "no"}) + "\n")
r2 = [r for r in recall.recall(mem, data, q) if r["doc"]["file"] == "k.md"]
print(json.dumps({"s1": r1[0]["score"] if r1 else 0, "s2": r2[0]["score"] if r2 else 0}))
E
fb=$(cat "$T/fb.txt")
check "표시한 줄의 점수가 절반(90일 지난 표시는 무시)" "$PY" -I -c 'import json,sys;o=json.loads(sys.argv[1]);sys.exit(0 if o["s1"]>0 and abs(o["s2"]-o["s1"]*0.5)<1e-6 else 1)' "$fb"
w=$("$PY" -I - "$REPO/scripts" "$MEM" "$DATA" <<'E'
import sys, json, time
sys.path.insert(0, sys.argv[1]); import recall
mem, data = sys.argv[2], sys.argv[3]; now = time.time()
qa, qb = "큐피알 배포 창구 주디 서버 어디야", "주디 서버 창구는 어디로 가야 해"
def sc(q):
    r = [x for x in recall.recall(mem, data, q) if x["doc"]["file"] == "k.md"]
    return r[0]["score"] if r else 0
open(data + "/state/recall-feedback.jsonl", "w").write("")
a0, b0 = sc(qa), sc(qb)
r1 = [x for x in recall.recall(mem, data, qa) if x["doc"]["file"] == "k.md"][0]
k = recall.content_key(r1["doc"].get("scope"), r1["doc"]["desc"])
rows = [{"t": now, "k": k, "v": "unused", "w": ["큐피알", "배포"]}] * 2 + [{"t": now, "k": k, "v": "used", "w": []}]
open(data + "/state/recall-feedback.jsonl", "w").write("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows))
print(json.dumps({"a0": a0, "a1": sc(qa), "b0": b0, "b1": sc(qb)}))
E
)
check "자동 표시: 그때 겹친 낱말이 든 질문에서만 감점(안 씀 2번 = 절반), 다른 질문에서는 그대로" "$PY" -I -c 'import json,sys;o=json.loads(sys.argv[1]);sys.exit(0 if o["a0"]>0 and abs(o["a1"]-o["a0"]*0.5)<1e-6 and o["b0"]>0 and abs(o["b1"]-o["b0"])<1e-9 else 1)' "$w"

echo
echo "통과 $((N-FAIL)) / $N"
[ "$FAIL" = 0 ]
