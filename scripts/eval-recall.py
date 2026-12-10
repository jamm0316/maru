#!/usr/bin/env python3
# @MX:NOTE 기억 검색기 평가: 사건 재현, 재현율@4, 빈 글 0바이트, 지연, 정밀도 표본 추출
# @MX:SPEC docs/specs/memory-loop.md
"""검색기(recall.py)와 예전 고정 낱말 검색(KW_RE)을 같은 평가 세트로 잰다. 개인 자료를 읽기만 하고 평가 세트·결과는 --eval 폴더에 둔다(저장소 밖).

평가 세트(--eval 폴더):
  incidents.json  사건 목록 [{id, when(ISO, 기억 폴더 시점), prompt, prev, tag, gold:[낱말…], inbox?:"수신함 한 줄"}]
  pairs.json      약한 정답 [{prompt, prev, file}]  (build 가 만든다)
  prompts.json    정밀도·빈 글용 사용자 글 목록 [{prompt, prev}]  (build 가 만든다)
사용:
  eval-recall.py build  --eval DIR --mem DIR [--days 30]            대화 기록(읽기 전용)에서 pairs·prompts 를 만든다
  eval-recall.py run    --eval DIR --mem DIR --history GIT_DIR      사건 재현·재현율@4·빈 글 지표(전·후)
  eval-recall.py sample --eval DIR --mem DIR [--n 30] [--seed 7]   정밀도 판정용 표본을 출력한다
  eval-recall.py latency --eval DIR --mem DIR --old DIR [--n 60]    훅 한 번의 지연(전·후)
표준 라이브러리만 쓴다. 실제 data/·기억 폴더에는 쓰지 않는다(쓰기는 --eval 폴더 안뿐).
"""
import argparse, datetime, glob, json, os, random, re, subprocess, sys, tempfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import recall

LEGACY_KW = re.compile(r"배포|릴리스|release|브랜치|체리픽|머지|push|hotfix|태그|범위|몇 건|관례", re.I)
BLANKS = ["좋아", "roger", "응", "ㅇㅋ", "고마워", "네", "알겠어", "ok", "진행해", "그래", "좋아 그렇게 해", "오케이", "맞아", "ㅇㅇ", "확인", "go", "yes", "다음", "계속해", "됐어",
          "그럼 그렇게 하자", "응 부탁해", "좋아 고마워", "넵", "ㄱㄱ", "해줘", "ㅎㅎ", "좋네", "수고했어", "잘했어", "그렇게 해줘", "알았어", "굿", "thanks", "lgtm", "맞다", "그래 진행", "오 좋다",
          "음 알겠어", "그거 해줘", "계속", "아니", "다시", "한번 해봐", "좋아, 그럼 다음", "응 그거", "ㅇㅋ 진행", "roger 진행하라", "그렇지", "넹", "완료", "이어서 해줘"]


# ---- 대화 기록 읽기(읽기 전용)
def utext(d):
    c = d.get("message", {}).get("content")
    if isinstance(c, str): return c
    if isinstance(c, list): return " ".join(x.get("text", "") for x in c if isinstance(x, dict) and x.get("type") == "text")
    return ""


def scan(mem, days):
    """(사람 글 [(시각, 세션, 글)], 기억 열람 [(시각, 세션, 파일, 직전 글, 그 전 글)])."""
    root = os.path.expanduser("~/.claude/projects")
    memdir = os.path.basename(os.path.dirname(os.path.abspath(mem.rstrip("/"))))
    names = {n for n in os.listdir(mem) if n.endswith(".md")}
    now, turns, opens = time.time(), [], []
    for p in sorted(glob.glob(root + "/*/*.jsonl")):
        pr = os.path.basename(os.path.dirname(p))
        if any(x in pr for x in ("private-tmp", "scratchpad", "-T-tmp", "hookcheck", "-test", "worklog-claude", "tmp-")): continue
        if now - os.path.getmtime(p) > days * 86400: continue
        sid = os.path.basename(p)[:8]
        hist = []
        with open(p, errors="replace") as f:
            for l in f:
                if '"type":"user"' in l and '"tool_result"' not in l and '"isSidechain":true' not in l:
                    try: d = json.loads(l)
                    except ValueError: continue
                    if d.get("isMeta") or d.get("toolUseResult"): continue
                    t = utext(d).strip()
                    if t and not t.startswith(("<", "[Request interrupted", "This session is being continued")):
                        hist.append(t); turns.append((d.get("timestamp", ""), sid, t, hist[-2] if len(hist) > 1 else ""))
                elif '"tool_use"' in l and (memdir + "/memory/") in l and ".md" in l:
                    try: d = json.loads(l)
                    except ValueError: continue
                    c = d.get("message", {}).get("content")
                    for b in c if isinstance(c, list) else []:
                        if not isinstance(b, dict) or b.get("type") != "tool_use": continue
                        inp = b.get("input", {})
                        s = inp.get("file_path") or inp.get("command") or ""
                        for m in re.finditer(r"memory/([A-Za-z0-9._-]+\.md)", s):
                            fn = m.group(1)
                            if fn in names and fn != "MEMORY.md" and b.get("name") in ("Read", "Bash") and hist:
                                opens.append((d.get("timestamp", ""), sid, fn, hist[-1], hist[-2] if len(hist) > 1 else ""))
    return turns, opens


def cmd_build(a):
    turns, opens = scan(a.mem, a.days)
    pairs, seen = [], set()
    for ts, sid, fn, pr, pv in opens:
        k = (pr[:80], fn)
        if k in seen: continue
        seen.add(k); pairs.append({"prompt": pr[:2000], "prev": pv[:2000], "file": fn, "session": sid})
    prompts = [{"prompt": t[:2000], "prev": pv[:2000], "session": sid} for _ts, sid, t, pv in turns]
    os.makedirs(a.eval, exist_ok=True)
    json.dump(pairs, open(os.path.join(a.eval, "pairs.json"), "w"), ensure_ascii=False)
    json.dump(prompts, open(os.path.join(a.eval, "prompts.json"), "w"), ensure_ascii=False)
    print("pairs %d prompts %d" % (len(pairs), len(prompts)))


# ---- 두 방식
def after(mem, data, prompt, prev, tag, decs=None, keys=(), cwd=""):
    res = recall.recall(mem, data, prompt, prev, tag, keys, decs, cwd)
    return "\n".join(t for _i, t in recall.pick(res, mem, "ko")), res


def before(mem, prompt, tag):
    """덧댐 이후 main 의 낱말 검색 블록(기억 색인 줄만): 사용자 글에 고정 낱말이 있을 때 범위 태그 절의 같은 낱말 줄 3개."""
    import ctxdelta
    words = {w.lower() for w in LEGACY_KW.findall(prompt[:2000])}
    if not words or not tag: return ""
    keep = ctxdelta.parse_index(mem)
    out = []
    for l in ctxdelta.tag_index_lines(keep, tag):
        if any(w in l.lower() for w in words):
            out.append(l[:160])
            if len(out) >= 3: break
    return "\n".join(out)


def git_snapshot(history, when, dest):
    c = subprocess.run(["git", "--git-dir", history, "rev-list", "-1", "--before=" + when, "HEAD"], capture_output=True, text=True).stdout.strip()
    tree = subprocess.run(["git", "--git-dir", history, "ls-tree", "--name-only", c, "projects/"], capture_output=True, text=True).stdout.split()
    top = None
    for t in subprocess.run(["git", "--git-dir", history, "ls-tree", "--name-only", c + ":projects"], capture_output=True, text=True).stdout.split():
        if t.endswith("-maru"): top = t
    ar = subprocess.Popen(["git", "--git-dir", history, "archive", c, "projects/%s/memory" % top], stdout=subprocess.PIPE)
    subprocess.run(["tar", "-x", "-C", dest], stdin=ar.stdout, check=True)
    ar.wait()
    return os.path.join(dest, "projects", top, "memory")


def migrate_copy(mem, out, data=""):
    """기억 폴더를 이전 스크립트(미리보기)로 고친 복사본 경로. 실패하면 원래 폴더."""
    cmd = [sys.executable, "-I", os.path.join(HERE, "mem-migrate-scope.py"), mem, "--out", out] + (["--data", data] if data else [])
    r = subprocess.run(cmd, capture_output=True, text=True)
    return out if r.returncode == 0 else mem


def pct(x, n): return "%d/%d (%.2f)" % (x, n, x / float(n or 1))


def cmd_run(a):
    data = os.path.join(a.eval, "data"); os.makedirs(os.path.join(data, "state"), exist_ok=True)
    inc = json.load(open(os.path.join(a.eval, "incidents.json")))
    rows, hb, ha = [], 0, 0
    for it in inc:
        tmp = tempfile.mkdtemp(prefix="inc", dir=a.eval)
        m = git_snapshot(a.history, it["when"], tmp)
        if a.migrate: m = migrate_copy(m, os.path.join(tmp, "migrated"), a.data)   # 2단계: 그 시점의 기억에 저장 구조를 입힌 뒤 잰다
        d2 = os.path.join(tmp, "data"); os.makedirs(os.path.join(d2, "state"))
        if it.get("inbox"): open(os.path.join(d2, "state", "inbox.txt"), "w").write(it["inbox"] + "\n")
        ob = before(m, it["prompt"], it["tag"])
        oa, res = after(m, d2, it["prompt"], it.get("prev", ""), it["tag"])
        gb = any(g in ob for g in it["gold"]); ga = any(g in oa for g in it["gold"])
        rank = next((i + 1 for i, r in enumerate(res) if any(g in (r["doc"]["file"] + " " + r["doc"]["desc"]) for g in it["gold"])), None)
        hb += gb; ha += ga
        rows.append((it["id"], gb, ga, rank, len(oa)))
    print("사건 재현  전 %s  후 %s" % (pct(hb, len(inc)), pct(ha, len(inc))))
    for r in rows: print("  사건%s 전=%s 후=%s 후순위=%s 글자=%d" % r)
    pairs = json.load(open(os.path.join(a.eval, "pairs.json")))
    # 3개 이상의 세션에서 열린 기억은 상시 규칙 후보다(시작 블록이 맡을 몫). 검색 지표에서는 따로 센다.
    sess = {}
    for p in pairs: sess.setdefault(p["file"], set()).add(p["session"])
    always = {f for f, s in sess.items() if len(s) >= 3}
    for label, sub in (("전체", pairs), ("상시 후보 제외", [p for p in pairs if p["file"] not in always])):
        hits = {"전": 0, "후": 0, "후(문턱 없이)": 0}
        for p in sub:
            tags = recall.parse_front(recall.read_raw(os.path.join(a.mem, p["file"])) or "")[0]["tags"]
            ob = before(a.mem, p["prompt"], tags[0] if tags else None)   # 전: 정답 기억의 첫 태그를 범위 태그로 줘서 후하게 잰다
            oa, res = after(a.mem, data, p["prompt"], p["prev"], None)
            hits["전"] += p["file"] in ob
            hits["후"] += p["file"] in oa
            hits["후(문턱 없이)"] += any(r["doc"]["file"] == p["file"] for r in res[:4])
        print("재현율@4 %s (약한 정답 %d쌍, 범위 태그 없이; 상시 후보 기억 %d개)" % (label, len(sub), len(always)))
        for k, v in hits.items(): print("  %s %s" % (k, pct(v, len(sub))))
    prompts = json.load(open(os.path.join(a.eval, "prompts.json")))
    short = [x["prompt"] for x in prompts if len(x["prompt"]) <= 10]
    random.Random(3).shuffle(short)
    blanks = (BLANKS + short)[:50]
    eb = sum(1 for b in blanks if not before(a.mem, b, "maru"))
    ea = sum(1 for b in blanks if not after(a.mem, data, b, "", None)[0])
    print("빈 글 %d개 0바이트  전 %s  후 %s" % (len(blanks), pct(eb, len(blanks)), pct(ea, len(blanks))))
    long = [x for x in prompts if len(x["prompt"]) > 10]
    random.Random(5).shuffle(long)
    n_empty = sum(1 for x in long[:300] if not after(a.mem, data, x["prompt"], x["prev"], None)[0])
    print("실제 글 300개 중 0바이트 턴 %s" % pct(n_empty, 300))


def parse_ids(s):
    return [int(x) for x in re.split(r"[,\s]+", s.strip()) if x.strip().isdigit()]


def cmd_audit(a):
    """gold-audit 의 판정으로 쌍을 나눠 재현율@4 를 낸다. --audit-a: 필요(A)로 판정된 쌍 번호, --audit-b: 앞 대화로만 알 수 있는(B) 쌍 번호(pairs.json 위치).
    앞 글이 없는 쌍은 섞기 전과 같다(prev 가 빈 글이면 recall 이 섞지 않는다)."""
    data = os.path.join(a.eval, "data"); os.makedirs(os.path.join(data, "state"), exist_ok=True)
    pairs = json.load(open(os.path.join(a.eval, "pairs.json")))
    for label, ids in (("A(필요)", parse_ids(a.audit_a)), ("B(앞 대화)", parse_ids(a.audit_b)), ("전체 107쌍", list(range(len(pairs))))):
        hit = [i for i in ids if i < len(pairs) and pairs[i]["file"] in after(a.mem, data, pairs[i]["prompt"], pairs[i]["prev"], None)[0]]
        withprev = [i for i in ids if i < len(pairs) and pairs[i]["prev"]]
        print("재현율@4 %s %s (앞 글 있는 쌍 %d개) 맞힌 쌍 %s" % (label, pct(len(hit), len(ids)), len(withprev), ",".join(map(str, hit)) if len(hit) < 40 else "…"))


def cmd_sample(a):
    data = os.path.join(a.eval, "data"); os.makedirs(os.path.join(data, "state"), exist_ok=True)
    prompts = [x for x in json.load(open(os.path.join(a.eval, "prompts.json"))) if len(x["prompt"]) > 10]
    rnd = random.Random(a.seed); rnd.shuffle(prompts)
    items, inj = [], 0
    for x in prompts[:100]:
        _o, res = after(a.mem, data, x["prompt"], x["prev"], None)
        got = recall.pick(res, a.mem, "ko")
        inj += bool(got)
        ids = {i for i, _t in got}
        for r in res:
            if r["doc"]["id"] in ids: items.append((x["prompt"], r))
    print("100개 글 중 주입 있음 %d, 주입 건 %d" % (inj, len(items)))
    rnd.shuffle(items)
    for k, (pr, r) in enumerate(items[:a.n]):
        d = r["doc"]
        print("#%d 글: %s\n    건: [%s] %s | %s" % (k + 1, pr[:90].replace("\n", " "), d.get("mtype") or d["kind"], d["desc"][:80], ",".join(dict.fromkeys(r["words"]))[:30]))


def cmd_latency(a):
    prompts = [x for x in json.load(open(os.path.join(a.eval, "prompts.json"))) if len(x["prompt"]) > 3]
    random.Random(11).shuffle(prompts)
    res = {}
    for label, scripts in (("전", a.old), ("후", HERE)):
        data = os.path.join(a.eval, "lat-" + ("old" if label == "전" else "new")); os.makedirs(os.path.join(data, "state"), exist_ok=True)
        ts = []
        for i, x in enumerate(prompts[:a.n]):
            sid = "lat%s%04d" % (label == "전" and "o" or "n", i)
            tp = os.path.join(a.eval, "lat-transcript.jsonl")   # 직전 사용자 글을 대화 기록에서 읽는 경로까지 잰다
            with open(tp, "w") as f: f.write(json.dumps({"type": "user", "message": {"role": "user", "content": x.get("prev") or "이전 글"}}) + "\n")
            for ev, pr, timed in (("SessionStart", "", False), ("UserPromptSubmit", x["prompt"], True)):
                inp = json.dumps({"session_id": sid, "hook_event_name": ev, "cwd": a.eval, "prompt": pr, "transcript_path": tp})
                t = time.time()
                subprocess.run([sys.executable, "-I", os.path.join(scripts, "ctxdelta.py"), "delta", a.mem, a.eval, data, "ko", ""], input=inp.encode(), capture_output=True)
                if timed: ts.append((time.time() - t) * 1000)
        ts.sort()
        res[label] = ts
        print("지연(ms) %s n=%d p50=%.0f p95=%.0f max=%.0f" % (label, len(ts), ts[len(ts) // 2], ts[int(len(ts) * 0.95) - 1], ts[-1]))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["build", "run", "sample", "latency", "audit"])
    ap.add_argument("--mix", choices=["new", "old"], default="new", help="직전 글 섞기: new=짧을수록 가중을 올리고 짧은 글은 직전 글로 문턱을 채운다, old=가중 0.5 고정(섞기 전)")
    ap.add_argument("--audit-a", default="", help="audit: A(필요) 쌍 번호 목록(쉼표)"); ap.add_argument("--audit-b", default="", help="audit: B(앞 대화) 쌍 번호 목록(쉼표)")
    ap.add_argument("--eval", required=True); ap.add_argument("--mem", required=True)
    ap.add_argument("--days", type=int, default=30); ap.add_argument("--history", default="")
    ap.add_argument("--migrate", action="store_true", help="run: 사건 시점의 기억 폴더에 이전 스크립트(미리보기)를 적용한 복사본으로 잰다")
    ap.add_argument("--data", default="", help="--migrate 가 쓸 data 폴더(등록된 프로젝트를 읽기만 한다)")
    ap.add_argument("--n", type=int, default=30); ap.add_argument("--seed", type=int, default=7); ap.add_argument("--old", default="")
    a = ap.parse_args()
    if a.mix == "old": recall.PREV_W_MAX, recall.SHORT_N = recall.PREV_W, -1
    {"build": cmd_build, "run": cmd_run, "sample": cmd_sample, "latency": cmd_latency, "audit": cmd_audit}[a.cmd](a)


if __name__ == "__main__":
    main()
