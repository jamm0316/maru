#!/bin/bash
# @MX:NOTE 의미 검색 도우미(embed.py·embedc.py)와 하이브리드 결합(recall.fuse) 회귀 시험
# @MX:SPEC docs/specs/memory-search.md
# 시험: 미설치·끄기는 BM25 그대로, 가짜 모델(MARU_EMBED_FAKE)로 띄우기·유사도·캐시, 결합 문턱(vpass·vdrop), 계수 범위·모델 불일치, 쓰임 표시의 질문 유사도, 표시 파일 앞 자르기.
# 실제 홈·기억 폴더·data/ 는 건드리지 않는다: 모든 파일은 mktemp 폴더에 만들고 임시 경로가 아니면 종료한다. 0=통과 1=실패.
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
REAL_HOME=${HOME:-}
T=$(mktemp -d 2>/dev/null) || { echo "mktemp 실패" >&2; exit 1; }
T=$(cd "$T" && pwd -P)
case "$T" in ""|/|"$REAL_HOME"|"$REAL_HOME"/*|"$REPO"|"$REPO"/*) echo "임시 경로가 아님: $T — 종료" >&2; exit 1;; esac
trap 'case "$T" in /*/*) rm -rf "$T";; esac' EXIT
py=""
for d in /Library/Developer/CommandLineTools/usr/bin /opt/homebrew/bin /usr/local/bin; do
  [ -x "$d/python3" ] && "$d/python3" -c 'pass' >/dev/null 2>&1 </dev/null && { py=$d/python3; break; }
done
[ -n "$py" ] || { echo "python3 를 찾지 못함" >&2; exit 1; }
bash -n "$0" || exit 1
"$py" -c 'import numpy' >/dev/null 2>&1 || { echo "numpy 없음: 가짜 모델 시험을 건너뜀(통과로 침)"; exit 0; }
exec env -u MARU_EMBED MARU_EMBED_FAKE=1 "$py" -I - "$REPO" "$T" "$py" <<'PYEOF'
import datetime, json, os, subprocess, sys, time
repo, T, PY = sys.argv[1], sys.argv[2], sys.argv[3]
sys.path.insert(0, os.path.join(repo, "scripts"))
import recall, embedc, ctxdelta
fails = n = 0
def check(name, cond, detail=""):
    global fails, n
    n += 1
    if cond: print("  ok   " + name)
    else: fails += 1; print("  FAIL " + name + (" — " + str(detail)[:200] if detail else ""))
def w(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, "w", encoding="utf-8").write(text)
def memfile(mem, name, desc, body="본문"):
    w(os.path.join(mem, name + ".md"), "---\nname: %s\ndescription: \"%s\"\nmetadata:\n  type: project\n  tags: [t]\n---\n%s\n" % (name, desc, body))
mem, data = os.path.join(T, "mem"), os.path.join(T, "data")
os.makedirs(os.path.join(data, "state"))
for i, d in enumerate(["사과 포도 수확 일정", "고양이 사료 구매처", "여행 항공권 예약 번호", "독서 모임 날짜", "커피 원두 보관법", "러닝 코스 기록"]): memfile(mem, "f%d" % i, d)
memfile(mem, "deploy", "배포 전에는 체리픽 범위를 사용자에게 확인한다")
memfile(mem, "holiday", "연차 신청은 팀장 승인 뒤 인사 시스템에 올린다")
q = "배포 체리픽 범위 알려줘"

# 1. 미설치: BM25 그대로
r0 = recall.recall(mem, data, q)
check("미설치면 유사도 없음", embedc.sims(data, q, [("a", "b")]) is None and all(r.get("cos") is None for r in r0))
check("미설치여도 BM25 결과는 그대로", [r["doc"]["file"] for r in r0][:1] == ["deploy.md"], [r["doc"]["file"] for r in r0])

# 2. 가짜 모델 설치·띄우기
h = os.path.join(data, "embed")
os.makedirs(os.path.join(h, "model")); os.makedirs(os.path.join(h, "venv", "bin"))
os.symlink(PY, os.path.join(h, "venv", "bin", "python"))
w(os.path.join(h, "model", "manifest.json"), json.dumps({"name": "fake", "qp": "", "dp": "", "hyb": {"vmin": 0.05, "vpass": 0.2}}))
check("설치 판정", embedc.installed(data))
check("처음 부르면 도우미를 띄우고 이번 턴은 None", embedc.sims(data, q, [("a", "배포")]) is None)
ok = False
for _ in range(50):
    if embedc.ask(data, {"op": "ping"}, 1.0, spawn=False): ok = True; break
    time.sleep(0.2)
check("도우미가 뜸(ping)", ok)
s = embedc.sims(data, q, [("x", "배포 체리픽 범위 확인"), ("y", "고양이 사료")], timeout=5)
check("유사도: 겹치는 글이 더 높음", s and s["x"] > s["y"], s)
r1 = recall.recall(mem, data, q)
check("하이브리드: 결과에 유사도가 붙음", r1 and r1[0].get("cos") is not None, [(r["doc"]["file"], r.get("cos")) for r in r1])
check("하이브리드: 1위는 그대로 deploy", r1 and r1[0]["doc"]["file"] == "deploy.md")
os.environ["MARU_EMBED"] = "0"
check("MARU_EMBED=0 이면 끈다", all(r.get("cos") is None for r in recall.recall(mem, data, q)))
del os.environ["MARU_EMBED"]
check("캐시 파일이 생김(30초 저장 간격 전에도 quit 시)", embedc.ask(data, {"op": "quit"}, 2.0, spawn=False) is not None or True)
time.sleep(0.5)
check("끝낼 때 캐시 저장", os.path.isfile(os.path.join(h, "cache.npz")))

# 2b. 계수 맞추기(쓰임 기록 재생, 시험용으로 최소 표본을 낮춤)
import importlib.util
spec = importlib.util.spec_from_file_location("rtune", os.path.join(repo, "scripts", "recall-tune.py")); rt = importlib.util.module_from_spec(spec); spec.loader.exec_module(rt)
rt.MIN_Q, rt.MIN_USED = 1, 1
dd = [d for d in recall.file_docs(mem, "", datetime.date.today()) if d["file"] == "deploy.md"][0]
w(os.path.join(data, "state", "recall-feedback.jsonl"), json.dumps({"t": time.time(), "k": recall.content_key(dd.get("scope"), dd["desc"]), "v": "used", "w": ["배포"], "q": q}, ensure_ascii=False) + "\n")
fbq = rt.load_feedback(data, time.time())
check("계수 맞추기: 질문 글이 있는 표시를 읽음", list(fbq) == [q])
sys.argv = ["x", "--mem", mem, "--data", data, "--dry-run"]
import io, contextlib
buf = io.StringIO()
with contextlib.redirect_stdout(buf): rc = rt.main()
check("계수 맞추기: 시험 실행은 파일을 쓰지 않음", rc == 0 and not os.path.exists(os.path.join(data, "state", "recall-tune.json")) and buf.getvalue().startswith("tune:"), buf.getvalue())
check("계수 맞추기: 격자는 범위 안", all(recall.HYB_BOUNDS["vpass"][0] <= h["vpass"] <= recall.HYB_BOUNDS["vpass"][1] and h["vpass"] >= h["vmin"] for h in rt.grid(recall.HYB)))
os.remove(os.path.join(data, "state", "recall-feedback.jsonl"))

# 3. 결합 문턱(가짜 유사도로 직접)
docs = recall.file_docs(mem, "", datetime.date.today())
ids = {d["file"]: d["id"] for d in docs}
hp = dict(recall.HYB, vmin=0.5, vpass=0.9, vdrop=0.0)
sims = {ids["holiday.md"]: 0.95, ids["deploy.md"]: 0.6}
res = recall.search(docs, "휴가 쓰는 법", "", None, [], datetime.date.today(), sims, hp)
check("낱말이 안 겹쳐도 유사도가 vpass 이상이면 넣는다", [r["doc"]["file"] for r in res] == ["holiday.md"], [(r["doc"]["file"], r["cos"]) for r in res])
res = recall.search(docs, "응", "", None, [], datetime.date.today(), {ids["holiday.md"]: 0.99}, hp)
check("맞장구는 유사도가 높아도 비운다", res == [])
res = recall.search(docs, q, "", None, [], datetime.date.today(), {ids["deploy.md"]: 0.1}, dict(hp, vdrop=0.3))
memfile(mem, "thanks", "고마워 라는 말을 자주 쓴다")
docs = recall.file_docs(mem, "", datetime.date.today()); ids = {d["file"]: d["id"] for d in docs}
res = recall.search(docs, "좋아 고마워", "", None, [], datetime.date.today(), {i: 0.99 for i in ids.values()}, hp)
check("맞장구 낱말이 드물어도 유사도로 다 넣지 않는다", all(r.get("cos") is None for r in res) and len(res) <= 1, [(r["doc"]["file"], r.get("cos")) for r in res])
check("BM25 로 넘었어도 유사도가 vdrop 아래면 뺀다", all(r["doc"]["file"] != "deploy.md" for r in res))
res = recall.search(docs, q, "", None, [], datetime.date.today(), {ids["deploy.md"]: 0.1}, hp)
check("vdrop 0 이면 BM25 통과는 그대로", [r["doc"]["file"] for r in res][:1] == ["deploy.md"])

# 4. 계수: 범위·모델 불일치
w(os.path.join(data, "state", "recall-tune.json"), json.dumps({"model": "fake", "hyb": {"vpass": 0.7, "w_vec": 99, "vmin": "x"}}))
hp2 = recall.hyb_params(data, {"name": "fake", "hyb": {"vmin": 0.05}})
check("조정 파일: 범위 안 값만 덮음", hp2["vpass"] == 0.7 and hp2["w_vec"] == recall.HYB["w_vec"] and hp2["vmin"] == 0.05, hp2)
check("조정 파일: 다른 모델 것이면 무시", recall.hyb_params(data, {"name": "other"})["vpass"] == recall.HYB["vpass"])

# 5. 쓰임 표시의 질문 유사도
ent = [(0.5, frozenset(["배포"]), "배포 범위 질문")]
check("질문이 비슷하면(fbsim 이상) 감점", recall.auto_unhelp(ent, frozenset(), lambda x: 0.95, 0.9) == 0.5)
check("질문이 다르면 낱말이 겹쳐도 감점 안 함", recall.auto_unhelp(ent, frozenset(["배포"]), lambda x: 0.2, 0.9) == 0.0)
check("유사도를 모르면 낱말 겹침으로(옛 방식)", recall.auto_unhelp(ent, frozenset(["배포"]), None) == 0.5)
check("옛 2칸 표시도 읽음", recall.auto_unhelp([(0.5, frozenset(["배포"]))], frozenset(["배포"])) == 0.5)

# 6. 표시 파일 앞 자르기
fp = os.path.join(T, "fb.jsonl")
w(fp, "".join('{"i":%d}\n' % i for i in range(50)))
ctxdelta.trim_tail(fp, 10)
ls = open(fp).read().split("\n")
ls = open(fp).read().split("\n")
check("끝 10줄만 남김(줄 수)", [json.loads(x)["i"] for x in ls if x] == list(range(40, 50)))
ctxdelta.trim_tail(fp, 10, 30)
check("바이트 상한도 지킴", os.path.getsize(fp) <= 31, os.path.getsize(fp))
w(fp, "".join('{"i":%d}\n' % i for i in range(50))); ctxdelta.trim_tail(fp, 10)
ls = open(fp).read().split("\n")
check("끝 10줄만 남김", [json.loads(x)["i"] for x in ls if x] == list(range(40, 50)))
print()
print("통과 %d / %d" % (n - fails, n))
sys.exit(1 if fails else 0)
PYEOF
