#!/bin/bash
# @MX:NOTE 하위 세션에 넘긴 전달(relayhand)의 회귀 시험: 넘김 기록·지시에 붙이기·총괄 판정 건너뛰기·하위 세션 답으로 판정·지표
# @MX:SPEC docs/specs/memory-loop.md
# 실제 data/ 는 건드리지 않는다: 모든 경로를 mktemp 폴더로 둔다. 0=통과 1=실패.
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
T=$(mktemp -d 2>/dev/null) || { echo "mktemp 실패" >&2; exit 1; }
T=$(cd "$T" && pwd -P)
case "$T" in ""|/|"${HOME:-/}"|"$REPO"|"$REPO"/*) echo "임시 경로가 아님: $T — 종료" >&2; exit 1;; esac
trap 'case "$T" in /*/*) rm -rf "$T";; esac' EXIT
PY=$(command -v python3)
DATA=$T/data; mkdir -p "$DATA/state/app"
"$PY" -I - "$REPO/scripts" "$DATA" "$T" <<'E'
import json, os, sys, time
sys.path.insert(0, sys.argv[1]); data, tmp = sys.argv[2], sys.argv[3]
import relayhand, ctxdelta, metrics
N = [0, 0]
def check(name, ok):
    N[0] += 1
    if not ok: N[1] += 1
    print(("  ok   " if ok else "  FAIL ") + name)
sid, ws, kid = "sid-lead-0001", "wsLead01", "wsKid001"
talk = os.path.join(data, "state", "app", sid + ".talk.jsonl")
def put(o):
    with open(talk, "a") as f: f.write(json.dumps(o, ensure_ascii=False) + "\n")
open(talk, "w").close()
os.environ.update(MARU_WS=ws); os.environ.pop("MARU_PARENT_WS", None)
now = int(time.time())
put({"v": 1, "at": now - 5, "role": "user", "text": "Gitea 토큰 문제 확인해 줘"})
items = [{"k": "search", "t": "Gitea 토큰은 tea login 으로 갱신", "r": "r1", "id": "a" * 12, "w": ["gitea", "토큰"]},
         {"k": "search", "t": "Teams 조회는 Graph API", "r": "r2", "id": "b" * 12, "w": ["teams"]}]
put({"v": 1, "at": now, "role": "mark", "kind": "relay", "items": items})
relayhand.note(data, sid, now, items)
check("총괄 세션의 전달이 남음", os.path.isfile(os.path.join(data, "state", "app", "relay-hand", ws + ".json")))
os.environ["MARU_PARENT_WS"] = "wsOther1"
relayhand.note(data, sid, now + 1, items)
check("하위 세션이면 남기지 않음", [r["at"] for r in relayhand._read(os.path.join(data, "state", "app", "relay-hand", ws + ".json"))] == [now])
os.environ.pop("MARU_PARENT_WS")
check("넘기기 전에는 handed 가 거짓", not relayhand.handed(data, sid, now))
p = relayhand.attach(data, "토큰 문제를 조사해 줘", 4000)
check("넘기는 지시 끝에 [h1]·[h2] 와 쓰임 표시 약속이 붙음", "[h1] Gitea 토큰" in p and "[h2] Teams" in p and "maru-used: h1" in p and p.startswith("토큰 문제를 조사해 줘"))
check("길이를 넘으면 붙이지 않음", relayhand.attach(data, "x" * 10, 20) == "x" * 10)
check("넘긴 턴은 handed", relayhand.handed(data, sid, now))
check("총괄 talk.jsonl 에 넘김 표지", '"kind":"relay-hand"' in open(talk).read() and '"st":"sent"' in open(talk).read())
put({"v": 1, "at": now + 2, "role": "assistant", "text": "넘겼어요.\n<!-- maru-used: -->"})
fb = os.path.join(data, "state", "recall-feedback.jsonl")
ctxdelta.relay_feedback(data, sid, now)
check("넘긴 턴은 총괄 답으로 감점하지 않음", not os.path.exists(fb))
tr = os.path.join(tmp, "kid.jsonl")
with open(tr, "w") as f: f.write(json.dumps({"type": "user", "message": {"content": p}}, ensure_ascii=False) + "\n")
os.environ.update(MARU_WS=kid, MARU_PARENT_WS=ws)
relayhand.judge(data, ws, tr, "원인은 토큰 만료예요.\n<!-- maru-used: h1 -->")
t = open(talk).read()
check("하위 세션 답으로 판정해 총괄 talk.jsonl 에 표지", '"st":"judged"' in t and '"used":["r1"]' in t)
rows = [json.loads(l) for l in open(fb)] if os.path.exists(fb) else []
check("검색 항목은 하위 세션 판정으로 used/unused", sorted((r["k"][:1], r["v"]) for r in rows) == [("a", "used"), ("b", "unused")])
relayhand.judge(data, ws, tr, "다시\n<!-- maru-used: h2 -->")
check("같은 넘김은 한 번만 판정", open(talk).read().count('"st":"judged"') == 1)
os.environ.update(MARU_WS=ws); os.environ.pop("MARU_PARENT_WS")
relayhand.note(data, sid, now + 10, items[:1]); relayhand.note(data, sid, now + 12, [dict(items[1], r="r2")], now + 10)
p2 = relayhand.attach(data, "이어서", 4000)
check("같은 턴에 도구를 쓸 때 더 넣은 기억은 앞 전달과 한 묶음으로 넘김", "[h1] Gitea" in p2 and "[h2] Teams" in p2 and relayhand.handed(data, sid, now + 10) and relayhand.handed(data, sid, now + 12))
check("넘김 표지는 두 전달에 모두 남음", all('"ref":%d,' % (now + k) in open(talk).read() for k in (10, 12)))
os.environ.update(MARU_WS=kid, MARU_PARENT_WS=ws)
tr2 = os.path.join(tmp, "other.jsonl"); open(tr2, "w").write("{}\n")
check("표식이 없는 하위 세션은 판정하지 않음", relayhand.judge(data, ws, tr2, "x\n<!-- maru-used: h1 -->") is None and open(talk).read().count('"st":"judged"') == 1)
check("쓰임 표시의 h 번호를 읽음(r 은 따로)", relayhand.used_h("a\n<!-- maru-used: r1,h2 -->") == {"h2"} and ctxdelta.used_of("a\n<!-- maru-used: r1,h2 -->") == {"r1"})
os.environ.update(MARU_WS=ws); os.environ.pop("MARU_PARENT_WS")
relayhand.note(data, sid, now + 100, items); relayhand.note(data, sid, now + 200, [])
check("전달이 없는 턴에 넘기면 지난 턴의 전달을 붙이지 않음", relayhand.attach(data, "다음 일", 4000) == "다음 일")
relayhand.note(data, sid, now + 300, items)
p2 = relayhand.attach(data, "A", 4000); p3 = relayhand.attach(data, "B", 4000)
os.environ.update(MARU_WS=kid, MARU_PARENT_WS=ws)
tr3 = os.path.join(tmp, "k3.jsonl")
with open(tr3, "w") as f:
    f.write(json.dumps({"type": "user", "message": {"content": [{"type": "tool_result", "content": p3}]}}, ensure_ascii=False) + "\n")
relayhand.judge(data, ws, tr3, "x\n<!-- maru-used: h1 -->")
check("도구 결과에 옮겨 적힌 표식으로는 판정하지 않음", open(talk).read().count('"st":"judged"') == 1)
for pp, name in ((p2, "k4"), (p3, "k5")):
    with open(os.path.join(tmp, name), "w") as f: f.write(json.dumps({"type": "user", "message": {"content": pp}}, ensure_ascii=False) + "\n")
n0 = sum(1 for _ in open(fb))
relayhand.judge(data, ws, os.path.join(tmp, "k4"), "x\n<!-- maru-used: h2 -->"); relayhand.judge(data, ws, os.path.join(tmp, "k5"), "x\n<!-- maru-used: h1 -->")
check("한 턴을 두 곳에 넘기면 처음 마친 쪽만 판정", open(talk).read().count('"st":"judged"') == 2 and sum(1 for _ in open(fb)) == n0 + 2)
d = time.strftime("%Y-%m-%d", time.localtime(now))
out = metrics.count_relay(data, os.path.join(tmp, "noproj"), [d])[d]
check("지표: 넘긴 항목은 하위 세션 판정을 씀(judged 2, used 1, handed 2)", (out["judged"], out["used"], out["handed"]) == (2, 1, 2))  # 표지가 있는 전달은 처음 것 하나
print("통과 %d / %d" % (N[0] - N[1], N[0]))
sys.exit(1 if N[1] else 0)
E
