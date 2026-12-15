#!/usr/bin/env python3
# @MX:NOTE 하이브리드 검색 평가: 판정된 정답 묶음으로 BM25 와 BM25+의미 유사도를 같은 지표로 잰다(계수 격자 포함)
# @MX:SPEC docs/specs/memory-search.md
"""평가 묶음(저장소 밖, 개인 자료):
  prompts.json  [{id, at(초), prompt, prev}]
  gold.json     {"<id>": {"<기억 파일>.md": 2|1, ...}}   (2 = 꼭 필요, 1 = 도움 됨. 빈 것은 기억이 필요 없는 글)
사용:
  eval-hybrid.py --eval DIR --mem DIR --data DIR [--talk DIR] [--grid] [--json OUT]
  --talk: 앱 대화 기록 폴더(<sid>.talk.jsonl). 주면 글마다 그 세션의 직전 답 끝부분을 「지금 하는 일」(ctx)로 넣어 한 번 더 잰다
지표(글마다 실제로 넣는 항목 = recall.pick 결과 기준):
  recall@4   정답 기억 중 넣은 비율          nDCG@4  등급 반영 순위 점수
  정밀도     넣은 기억 파일 중 정답 비율      빈칸    정답이 있는데 하나도 못 넣은 글 수
  잡음       정답이 없는 글에 무언가 넣은 수  글자    턴당 평균 주입 글자      지연   턴당 검색 시간(ms)
`load: always` 기억은 시작 블록에 이미 있으므로 정답에서 뺀다. 읽기만 하고 --data 의 state 는 바꾸지 않는다(색인 캐시는 --data 아래 임시 폴더에 쓴다).
"""
import argparse, datetime, itertools, json, math, os, sys, tempfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import recall, embedc


def load(a):
    P = json.load(open(os.path.join(a.eval, "prompts.json"), encoding="utf-8"))
    G = json.load(open(os.path.join(a.eval, "gold.json"), encoding="utf-8"))
    drop = set()
    for v in G.values():
        for f in v:
            raw = recall.read_raw(os.path.join(a.mem, f)) or ""
            if not raw or recall.parse_front(raw)[0].get("load") == "always": drop.add(f)
    G = {k: {f: x for f, x in v.items() if f not in drop} for k, v in G.items()}
    if getattr(a, "talk", None):
        for p in P: p["ctx"] = last_reply(a.talk, p)
    return P, G


def last_reply(talk, p):
    """그 세션 기록에서 이 글보다 앞선 마지막 답(마루) 글. 없으면 ''."""
    path = os.path.join(talk, "%s.talk.jsonl" % p.get("sid", ""))
    out = ""
    try:
        with open(path, encoding="utf-8") as f:
            for l in f:
                try: d = json.loads(l)
                except ValueError: continue
                if d.get("role") == "assistant" and int(d.get("at") or 0) < int(p.get("at") or 0): out = d.get("text") or ""
    except OSError:
        return ""
    return recall.clean_ctx(out)


K = 4   # 한 턴에 넣는 자리 수(--k). 글자 상한은 자리당 300자


def score(rows):
    R = dict(n=0, ng=0, gtot=0, hit=0, inj=0, injm=0, zero=0, noise=0, chars=0, ndcg=0.0, lat=0.0)
    for g, files, chars, lat in rows:
        R["n"] += 1; R["chars"] += chars; R["lat"] += lat
        mf = [f for f in files if f.endswith(".md") and "/" not in f]
        R["inj"] += len(files); R["injm"] += len(mf)
        if g:
            R["ng"] += 1; R["gtot"] += len(g)
            h = [f for f in mf if f in g]; R["hit"] += len(h)
            if not files: R["zero"] += 1
            dcg = sum(g.get(f, 0) / math.log2(i + 2) for i, f in enumerate(files[:K]))
            idcg = sum(v / math.log2(i + 2) for i, v in enumerate(sorted(g.values(), reverse=True)[:K]))
            R["ndcg"] += dcg / idcg if idcg else 0
        elif files:
            R["noise"] += 1
    return {"recall@%d" % K: round(R["hit"] / max(R["gtot"], 1), 3), "ndcg@%d" % K: round(R["ndcg"] / max(R["ng"], 1), 3),
            "precision": round(R["hit"] / max(R["injm"], 1), 3), "empty": "%d/%d" % (R["zero"], R["ng"]),
            "noise": "%d/%d" % (R["noise"], R["n"] - R["ng"]), "chars": int(R["chars"] / max(R["n"], 1)), "ms": int(1000 * R["lat"] / max(R["n"], 1))}


def run(a, P, G, docs_of, sims_of, hp, use_ctx=False):
    rows = []
    for p in P:
        day = datetime.date.fromtimestamp(p["at"]) if p.get("at") else datetime.date.today()
        docs = docs_of(day)
        t = time.time()
        cx = p.get("ctx", "") if use_ctx else ""
        s = sims_of(p, docs, cx) if hp is not None else None
        res = recall.search(docs, p["prompt"], p.get("prev", ""), a.tag, [], day, s, hp if s else None, cx)
        lat = time.time() - t
        items = recall.pick(res, a.mem, "ko", room=300 * K, n=K)
        ids = [i for i, _ in items]
        byid = {r["doc"]["id"]: r["doc"].get("file", "") for r in res}
        rows.append((G.get(str(p["id"]), {}), [byid[i] for i in ids], sum(len(x) for _, x in items), lat))
    return score(rows)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--eval", required=True); ap.add_argument("--mem", required=True); ap.add_argument("--data", required=True)
    ap.add_argument("--tag", default="maru"); ap.add_argument("--grid", action="store_true"); ap.add_argument("--json"); ap.add_argument("--talk")
    ap.add_argument("--k", type=int, default=4, help="한 턴에 넣는 자리 수(기본 4, 글자 상한 300×k)")
    a = ap.parse_args()
    global K
    K = max(1, min(a.k, 20))
    P, G = load(a)
    tmp = tempfile.mkdtemp(prefix="evh")
    cache = {}
    def docs_of(day):
        if day not in cache: cache[day] = recall.file_docs(a.mem, os.path.join(tmp, "cache.json"), day)
        return cache[day]
    out = {"n": len(P), "with_gold": sum(1 for v in G.values() if v)}
    out["bm25"] = run(a, P, G, docs_of, None, None)
    print("BM25        ", json.dumps(out["bm25"], ensure_ascii=False))
    C = bool(a.talk)
    if C:
        out["bm25_ctx"] = run(a, P, G, docs_of, None, None, True)
        print("BM25+맥락   ", json.dumps(out["bm25_ctx"], ensure_ascii=False))
    if not embedc.installed(a.data):
        print("의미 검색 도우미가 설치되지 않았다(embed.py install). BM25 만 쟀다."); return 0
    man = embedc.manifest(a.data)
    sc = {}
    def sims_of(p, docs, cx=""):
        k = (p["id"], bool(cx))
        if k not in sc:
            q = p["prompt"][:recall.QUERY_CHARS]
            if len(recall.tokens(q)) < recall.SHORT_HI:
                if p.get("prev"): q += "\n" + p["prev"][:400]
                if cx: q += "\n" + cx[-400:]
            t = time.time()
            sc[k] = (embedc.sims(a.data, q, [(d["id"], d.get("vt") or d.get("desc", "")) for d in docs], timeout=120), time.time() - t)
        return sc[k][0]
    embedc.ask(a.data, {"op": "ping"}, 2.0)   # 도우미를 띄운다
    for _ in range(60):
        if embedc.ask(a.data, {"op": "ping"}, 2.0, spawn=False): break
        time.sleep(2)
    hp0 = recall.hyb_params(a.data, man)
    out["model"] = man.get("name"); out["hyb_default"] = hp0
    out["hybrid"] = run(a, P, G, docs_of, sims_of, hp0)
    if C:
        out["hybrid_ctx"] = run(a, P, G, docs_of, sims_of, hp0, True)
        print("하이브리드+맥락", json.dumps(out["hybrid_ctx"], ensure_ascii=False))
    out["embed_ms"] = int(1000 * sum(v[1] for v in sc.values()) / max(len(sc), 1))
    print("하이브리드   ", json.dumps(out["hybrid"], ensure_ascii=False), "질의 임베딩 평균 %dms" % out["embed_ms"])
    cos = sorted(v for s, _ in sc.values() if s for k, v in s.items() if not k.startswith("fb:"))
    if cos: print("유사도 분포 p50 %.3f p90 %.3f p99 %.3f" % (cos[len(cos) // 2], cos[int(len(cos) * .9)], cos[int(len(cos) * .99)]))
    if a.grid:
        best = []
        qs = [cos[int(len(cos) * x)] for x in (.9, .95, .98, .99, .995)] if cos else [0.8]
        for vmin, vpass, vfill, wv in itertools.product(qs[:3], [1.01] + qs[2:], [1.01] + qs[2:], [0.25, 0.5, 1.0, 2.0]):
            if vpass < vmin or (vpass <= 1.0 and vfill <= 1.0): continue
            hp = dict(hp0, vmin=vmin, vpass=vpass, vfill=vfill, vdrop=0.0, w_vec=wv)
            r = run(a, P, G, docs_of, sims_of, hp, C)
            best.append((r["ndcg@%d" % K], r, hp))
        best.sort(key=lambda x: -x[0])
        out["grid_top"] = [{"m": r, "hyb": hp} for _, r, hp in best[:5]]
        for _, r, hp in best[:5]: print("격자", json.dumps(r, ensure_ascii=False), {k: round(v, 3) for k, v in hp.items()})
        # 안전 기준: 낱말 검색(맥락 있으면 맥락 포함)보다 잡음이 늘지 않는 조합 중 nDCG 상위
        base = out["bm25_ctx" if C else "bm25"]
        nz = lambda m: int(m["noise"].split("/")[0])
        safe = [x for x in best if nz(x[1]) <= nz(base)]
        out["grid_safe"] = [{"m": r, "hyb": hp} for _, r, hp in safe[:5]]
        for _, r, hp in safe[:5]: print("안전 격자", json.dumps(r, ensure_ascii=False), {k: round(v, 3) for k, v in hp.items()})
    if a.json:
        with open(a.json, "w", encoding="utf-8") as f: json.dump(out, f, ensure_ascii=False, indent=1)
    return 0


if __name__ == "__main__":
    sys.exit(main())
