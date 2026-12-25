#!/bin/bash
# @MX:NOTE 토큰 장부(tokenlog.py)와 토큰 집계(token-report.py)의 시험
# @MX:SPEC docs/specs/token-ledger.md
# 임시 폴더에서만 돈다(실제 data/ 와 실제 ~/.claude 는 읽지도 쓰지도 않는다). 진짜 claude 는 부르지 않는다. 네트워크 접속 없음. 0=통과 1=실패.
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
REAL_HOME=${HOME:-}
T=$(mktemp -d 2>/dev/null) || { echo "mktemp 실패" >&2; exit 1; }
T=$(cd "$T" && pwd -P)
case "$T" in ""|/|"$REAL_HOME"|"$REAL_HOME"/*|"$REPO"|"$REPO"/*) echo "임시 경로가 아님: $T — 종료" >&2; exit 1;; esac
trap 'case "$T" in /*/*) rm -rf "$T";; esac' EXIT

find_py() {
  local d
  for d in /Library/Developer/CommandLineTools/usr/bin /opt/homebrew/bin /usr/local/bin; do
    [ -x "$d/python3" ] && "$d/python3" -c 'pass' >/dev/null 2>&1 </dev/null && { printf '%s' "$d/python3"; return 0; }
  done
  return 1
}
PY=$(find_py) || { echo "동작하는 python3 없음 — 시험 불가" >&2; exit 1; }

HOME="$T/home" "$PY" -I - "$REPO" "$T" <<'EOF'
import json, os, subprocess, sys, time
repo, T = sys.argv[1], sys.argv[2]
sys.path.insert(0, os.path.join(repo, "scripts"))
import tokenlog
import importlib.util
spec = importlib.util.spec_from_file_location("token_report", os.path.join(repo, "scripts", "token-report.py"))
tr = importlib.util.module_from_spec(spec); spec.loader.exec_module(tr)

fail = n = 0
def check(name, cond):
    global fail, n
    n += 1
    if cond: print("  ok   " + name)
    else:
        fail += 1; print("  FAIL " + name)

OUTER = {"type": "result", "is_error": False, "num_turns": 3, "duration_ms": 1234, "result": "첫 줄\n둘째 줄",
         "usage": {"input_tokens": 10, "cache_creation_input_tokens": 200, "cache_read_input_tokens": 3000, "output_tokens": 40},
         "modelUsage": {"claude-haiku-x": {}}, "session_id": "SECRET-SID", "cwd": "/Users/someone/secret"}
J = json.dumps(OUTER, ensure_ascii=False)

print("== split")
text, outer = tokenlog.split("Warning: this sign-in is old\n" + J + "\n")
check("경고 줄은 앞에 두고 결과 글을 잇는다", text == "Warning: this sign-in is old\n첫 줄\n둘째 줄" and outer["num_turns"] == 3)
check("JSON 이 아니면 받은 글 그대로", tokenlog.split("그냥 글\n{깨진") == ("그냥 글\n{깨진", None))
check("type=result 가 아닌 JSON 줄은 결과로 보지 않는다", tokenlog.split('{"a":1}')[1] is None)
check("usage 없는 result 는 결과로 보지 않는다", tokenlog.split('{"type":"result","result":"x"}')[1] is None)
check("글이 아닌 입력", tokenlog.split(None) == ("", None))
check("경고가 같은 줄 앞에 붙어도 결과를 찾는다", tokenlog.split("warn: x" + J) == ("warn: x\n첫 줄\n둘째 줄", outer))

print("== 셸 호출 쪽: 종료 코드와 결과 글")
import shutil
fb = os.path.join(T, "fakebin"); os.makedirs(fb)
with open(os.path.join(fb, "claude"), "w") as f:
    f.write("#!/bin/bash\ncat \"$FAKE_CLAUDE_OUT\"\nexit \"${FAKE_CLAUDE_RC:-0}\"\n")
os.chmod(os.path.join(fb, "claude"), 0o755)
with open(os.path.join(T, "cout.json"), "w") as f: f.write(J + "\n")
for name in ("reflect.sh", "dream.sh", "mem-edit.sh", "turn-scan.sh"):
    src = open(os.path.join(repo, "scripts", name), encoding="utf-8").read().split("\n")
    a = next(i for i, l in enumerate(src) if l.startswith("tk_json=1"))
    b = next(i for i, l in enumerate(src) if i > a and l.startswith("  tk_out=")) + 2
    # 실제 스크립트의 「모델 호출 ~ 장부 적기」 구간만 떼어 가짜 claude 로 돌린다
    body = "\n".join(["if false; then :", "else"] * (2 if name == "mem-edit.sh" else 1) + src[a:b])   # mem-edit 는 직접 고치기(set·drop)와 갈리는 겹이 하나 더 있다
    body = body.replace("perl -e 'alarm shift; exec @ARGV' \"$CLAUDE_TIMEOUT\"", "env").replace("perl -e 'alarm shift; exec @ARGV' \"$TIMEOUT\"", "env")
    pre = 'SCRIPTS=%s; LOGS=%s; MODEL=haiku; prompt=p; MEM=%s; STAGE=%s; dg=%s; SKILLS_VIEW=%s; MEM_SETTINGS={}; f=x; IDX=y; MARU_HOME=%s; maru_localized() { printf %%s "$1"; }\n' % (
        os.path.join(repo, "scripts"), os.path.join(T, "shlogs-" + name), T, T, T, T, repo)
    for rc in (0, 142):
        r = subprocess.run(["bash", "-c", pre + body + '\nprintf "%s|%s" "$rc" "$out"'], capture_output=True, text=True,
                           env=dict(os.environ, PATH=fb + ":" + os.path.dirname(sys.executable) + ":" + os.environ["PATH"], FAKE_CLAUDE_OUT=os.path.join(T, "cout.json"), FAKE_CLAUDE_RC=str(rc)))
        check("%s: rc=%d 가 그대로 남고 out 은 결과 글" % (name, rc), r.stdout == "%d|첫 줄\n둘째 줄" % rc)
    rows = [json.loads(x) for x in open(os.path.join(T, "shlogs-" + name, "tokens.jsonl"))]
    check("%s: 장부 두 줄, 실패는 ok=false" % name, [(x["rc"], x["ok"]) for x in rows] == [(0, True), (142, False)])

print("== record")
logs = os.path.join(T, "logs")
check("한 줄 적기", tokenlog.record("reflect-end", logs, OUTER, rc="0", model="haiku", fixed="100", var=50, mem=None))
row = json.loads(open(os.path.join(logs, "tokens.jsonl"), encoding="utf-8").read())
check("토큰·턴·시간 칸", [row[k] for k in ("in", "cw", "cr", "out", "turns", "ms")] == [10, 200, 3000, 40, 3, 1234])
check("종류·모델·성공·크기 칸", row["kind"] == "reflect-end" and row["model"] == "haiku" and row["ok"] is True and row["fixed"] == 100 and row["var"] == 50 and "mem" not in row)
raw = open(os.path.join(logs, "tokens.jsonl"), encoding="utf-8").read()
check("글·경로·세션 id 는 적지 않는다", "SECRET" not in raw and "secret" not in raw and "첫 줄" not in raw)
check("파일 권한 600", oct(os.stat(os.path.join(logs, "tokens.jsonl")).st_mode & 0o777) == "0o600")
check("종류 이름이 형식에 안 맞으면 적지 않는다", not tokenlog.record("Bad Kind!", logs, OUTER) and not tokenlog.record("../x", logs, OUTER))
check("모델 이름을 안 주면 modelUsage 의 하나뿐인 이름", tokenlog.line_of("dream", OUTER)["model"] == "claude-haiku-x")
check("rc 가 0 이 아니면 실패", tokenlog.line_of("dream", OUTER, rc=142)["ok"] is False)
check("is_error 면 실패", tokenlog.line_of("dream", dict(OUTER, is_error=True))["ok"] is False)
r = tokenlog.line_of("dream", None, rc=1)
check("JSON 을 못 받으면 토큰 칸 없이 nojson", r["ok"] is False and r["nojson"] is True and "in" not in r)
check("이상한 숫자는 0", tokenlog.line_of("dream", dict(OUTER, usage={"input_tokens": "많음", "output_tokens": -5}))["in"] == 0)
ln = os.path.join(T, "linklogs"); os.makedirs(ln); open(os.path.join(T, "victim"), "w").close()
os.symlink(os.path.join(T, "victim"), os.path.join(ln, "tokens.jsonl"))
check("장부가 링크면 쓰지 않는다", not tokenlog.record("dream", ln, OUTER) and os.path.getsize(os.path.join(T, "victim")) == 0)
big = os.path.join(T, "big"); os.makedirs(big)
with open(os.path.join(big, "tokens.jsonl"), "wb") as f: f.write(b"x" * (tokenlog.ROTATE_BYTES + 1))
check("크기 상한을 넘으면 .1 로 밀고 새로 쓴다", tokenlog.record("dream", big, OUTER) and os.path.getsize(os.path.join(big, "tokens.jsonl.1")) > tokenlog.ROTATE_BYTES and os.path.getsize(os.path.join(big, "tokens.jsonl")) < 400)

print("== 명령줄")
cli = [sys.executable, "-I", os.path.join(repo, "scripts", "tokenlog.py")]
l2 = os.path.join(T, "logs2")
r = subprocess.run(cli + ["record", "turn-scan", l2, "--rc", "0", "--model", "haiku", "--var", "77"], input=("경고\n" + J).encode(), capture_output=True)
check("결과 글을 표준출력으로", r.returncode == 0 and r.stdout.decode() == "경고\n첫 줄\n둘째 줄")
check("명령줄로 적은 줄", json.loads(open(os.path.join(l2, "tokens.jsonl")).read())["var"] == 77)
r = subprocess.run(cli + ["record", "turn-scan", l2, "--rc", "1"], input="T|일|글\n".encode(), capture_output=True)
check("JSON 이 아닌 입력은 그대로 돌려주고 0 으로 끝난다", r.returncode == 0 and r.stdout.decode() == "T|일|글\n")
r = subprocess.run(cli + ["record", "x", "/dev/null/없는곳"], input=J.encode(), capture_output=True)
check("장부를 못 써도 결과 글은 돌려준다", r.returncode == 0 and r.stdout.decode() == "첫 줄\n둘째 줄")
r = subprocess.run(cli, input="abc".encode(), capture_output=True)
check("인자가 모자라면 받은 글 그대로", r.returncode == 0 and r.stdout.decode() == "abc")

print("== 장부 집계")
now = time.time()
def iso(ep): return time.strftime("%Y-%m-%dT%H:%M:%S%z", time.localtime(ep))
l3 = os.path.join(T, "logs3"); os.makedirs(l3)
rows = [
    {"t": iso(now - 3600), "kind": "dream", "in": 100, "cw": 0, "cr": 900, "out": 10, "turns": 5, "ok": True, "mem": 10, "fixed": 30, "var": 70},
    {"t": iso(now - 7200), "kind": "dream", "in": 300, "cw": 0, "cr": 2700, "out": 10, "turns": 9, "ok": True, "mem": 10},
    {"t": iso(now - 7200), "kind": "mempick", "ok": False, "nojson": True},
    {"t": iso(now - 40 * 86400), "kind": "dream", "in": 9, "cw": 9, "cr": 9, "out": 9, "ok": True},
]
with open(os.path.join(l3, "tokens.jsonl"), "w") as f:
    f.write("\n".join(json.dumps(x) for x in rows) + "\n깨진 줄\n")
g = tr.ledger(l3, 7, now)
d = g["kinds"]["dream"]
check("기간 안의 줄만 센다", d["calls"] == 2 and d["total"] == 4020)
check("캐시 적중률·중앙값", d["cache_hit"] == 0.9 and d["call_input_median"] in (1000, 3000) and d["call_input_p90"] == 3000)
check("기억 수 대비 입력·고정 비중", d["input_per_memory_median"] in (100, 300) and d["fixed_share_bytes"] == 0.3)
check("실패한 호출은 세되 성공 수에서 뺀다", g["kinds"]["mempick"]["calls"] == 1 and g["kinds"]["mempick"]["ok"] == 0)
check("깨진 줄 수", g["bad_lines"] == 1)
with open(os.path.join(l3, "tokens.jsonl"), "a") as f: f.write(json.dumps({"t": iso(now), "kind": "사람 글 /Users/x", "in": 1, "ok": True}) + "\n")
check("형식에 안 맞는 종류 이름은 내지 않는다", list(tr.ledger(l3, 7, now)["kinds"]) == ["dream", "mempick"])

print("== 대화 기록 집계")
home = os.path.join(T, "maru"); os.makedirs(home)
proj = os.path.join(T, "projects"); os.makedirs(os.path.join(proj, "a")); os.makedirs(os.path.join(proj, "b"))
def Z(ep): return time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(ep))
def asst(mid, ep, i, cw, cr, o, side=False):
    return {"type": "assistant", "timestamp": Z(ep), "isSidechain": side, "cwd": home, "message": {"id": mid, "usage": {"input_tokens": i, "cache_creation_input_tokens": cw, "cache_read_input_tokens": cr, "output_tokens": o}}}
def user(ep, content, **kw):
    return dict({"type": "user", "timestamp": Z(ep), "cwd": home, "message": {"role": "user", "content": content}}, **kw)
lead = [
    user(now - 500, "안녕"),
    asst("m1", now - 499, 10, 1000, 0, 5), asst("m1", now - 499, 10, 1000, 0, 5),
    user(now - 498, [{"type": "tool_result", "content": "x"}], toolUseResult={}),
    asst("m2", now - 497, 10, 0, 1000, 5),
    {"type": "system", "subtype": "compact_boundary", "timestamp": Z(now - 496)},
    user(now - 495, "요약", isCompactSummary=True),
    user(now - 494, [{"type": "text", "text": "둘째 질문"}]),
    asst("m3", now - 493, 20, 0, 2000, 5),
    asst("s1", now - 492, 7, 0, 0, 3, side=True),
    asst("old", now - 30 * 86400, 999, 999, 999, 999),
]
with open(os.path.join(proj, "a", "s1.jsonl"), "w") as f:
    f.write("\n".join(json.dumps(x, ensure_ascii=False) for x in lead) + "\n깨진 줄\n")
other = [dict(user(now - 100, "다른 폴더"), cwd="/elsewhere"), dict(asst("o1", now - 99, 1, 2, 3, 4), cwd="/elsewhere")]
with open(os.path.join(proj, "b", "s2.jsonl"), "w") as f:
    f.write("\n".join(json.dumps(x, ensure_ascii=False) for x in other) + "\n")
s = tr.sessions(proj, home, 14, now)
L = s["groups"]["lead"]
check("같은 message.id 는 한 번만 센다", L["calls"] == 3)
check("사람이 쓴 턴만 센다(도구 결과·압축 요약 제외)", L["turns"] == 2)
check("합계·캐시 적중률", L["input"] == 40 and L["cache_write"] == 1000 and L["cache_read"] == 3000 and L["cache_hit"] == round(3000 / 4040, 4))
check("첫 호출 입력·호출 입력 중앙값", L["first_call_input_median"] == 1010 and L["call_input_median"] == 1010 and L["call_input_p90"] == 2020)
check("압축 횟수", L["compacts"] == 1)
check("서브에이전트 호출은 따로", L["subagent_calls"] == 1 and L["subagent_total"] == 10)
check("마루 폴더 밖 세션은 other", s["groups"]["other"]["sessions"] == 1 and s["groups"]["other"]["total"] == 10)
check("기간 밖 호출은 세지 않는다", L["total"] == 4055)
os.makedirs(os.path.join(proj, "a", "s9", "subagents"))
with open(os.path.join(proj, "a", "s9", "subagents", "agent-1.jsonl"), "w") as f:
    f.write(json.dumps(asst("sub1", now - 50, 100, 0, 0, 1)) + "\n")
with open(os.path.join(proj, "a", "s3.jsonl"), "w") as f:   # 이어 연 세션: 앞 기록(m1~m3)을 다시 담고 새 답 하나
    f.write("\n".join(json.dumps(x, ensure_ascii=False) for x in lead[:9] + [asst("m4", now - 10, 1, 0, 0, 1)]) + "\n")
os.utime(os.path.join(proj, "a", "s1.jsonl"), (now - 400, now - 400))
s2 = tr.sessions(proj, home, 14, now)
check("이어 연 세션이 다시 담은 답은 한 번만 센다", s2["groups"]["lead"]["calls"] == 4)
check("subagents 폴더의 기록은 서브에이전트로 센다", s2["groups"]["lead"]["subagent_calls"] == 2 and s2["groups"]["lead"]["subagent_total"] == 111)
txt = json.dumps(s, ensure_ascii=False)
check("출력에 경로·글이 없다", home not in txt and "안녕" not in txt and "elsewhere" not in txt)
r = subprocess.run([sys.executable, "-I", os.path.join(repo, "scripts", "token-report.py"), "sessions", "--projects", proj, "--home", home, "--days", "14"], capture_output=True, text=True)
check("명령줄 sessions 는 JSON 을 낸다", r.returncode == 0 and json.loads(r.stdout)["groups"]["lead"]["calls"] == 4)
r = subprocess.run([sys.executable, "-I", os.path.join(repo, "scripts", "token-report.py"), "ledger", l3], capture_output=True, text=True)
check("명령줄 ledger 는 JSON 을 낸다", r.returncode == 0 and json.loads(r.stdout)["kinds"]["dream"]["calls"] == 2)
r = subprocess.run([sys.executable, "-I", os.path.join(repo, "scripts", "token-report.py"), "sessions", "--projects", os.path.join(T, "없음"), "--home", home], capture_output=True, text=True)
check("폴더가 없어도 빈 결과", r.returncode == 0 and json.loads(r.stdout)["files"] == 0)

print()
if fail: print("test-tokenlog: 실패 %d / %d" % (fail, n)); sys.exit(1)
print("test-tokenlog: OK (%d 항목)" % n)
EOF
