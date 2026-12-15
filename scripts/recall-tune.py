#!/usr/bin/env python3
# @MX:NOTE 쓰임 기록으로 하이브리드 계수 맞추기: 답한 세션의 「씀/안 씀」 표시를 다시 돌려 보고, 정해진 범위 안에서 더 나은 계수를 recall-tune.json 에 적는다
# @MX:SPEC docs/specs/memory-search.md
"""새벽 정리(dream.sh)가 부른다. 의미 검색 도우미가 설치돼 있을 때만 돈다.

  recall-tune.py --mem DIR --data DIR [--dry-run]

자료: data/state/recall-feedback.jsonl 의 used/unused 줄 가운데 질문 글(q)이 있는 것(최근 90일). 질문마다 그때 쓰인 줄·안 쓰인 줄(내용 열쇠)이 생긴다.
점수: 계수 후보마다 질문을 다시 검색해, 넣게 되는 줄 가운데 쓰인 줄 +1, 안 쓰인 줄 -0.5. 지금 계수보다 점수가 MIN_GAIN(쓰인 줄 수의 5%, 최소 2) 이상 높을 때만 바꾼다.
한계: 표시는 그때 실제로 넣은 줄에만 있으므로, 넣지 않았던 좋은 기억을 새로 찾아내는 쪽으로는 배우지 못한다. 그쪽은 평가 묶음(eval-hybrid.py)이 맡는다.
바꾼 기록은 data/state/recall-tune.log 에 한 줄씩 남긴다.
"""
import argparse, datetime, itertools, json, os, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import recall, embedc

MIN_Q, MIN_USED = 30, 20
DAYS = 90
TIME_LIMIT = 300
W_UNUSED = 0.5


def load_feedback(data, now):
    raw = recall.read_raw(os.path.join(data, "state", recall.FEEDBACK_FILE), 1 << 20) or ""
    by_q = {}
    for l in raw.split("\n")[-2000:]:
        try: d = json.loads(l)
        except ValueError: continue
        if not isinstance(d, dict) or d.get("v") not in ("used", "unused"): continue
        q, k, t = d.get("q"), d.get("k"), d.get("t")
        if not (isinstance(q, str) and q.strip() and isinstance(k, str) and isinstance(t, (int, float)) and now - t <= DAYS * 86400): continue
        by_q.setdefault(q, {})[k] = d["v"]
    return by_q


def grid(hp0):
    """지금 값 둘레의 작은 격자(범위 밖은 뺀다)."""
    out = []
    for dv, dp, wv in itertools.product((-0.02, 0.0, 0.02), (-0.02, 0.0, 0.02), (0.5, 1.0, 2.0)):
        hp = dict(hp0, vmin=round(hp0["vmin"] + dv, 4), vpass=round(hp0["vpass"] + dp, 4), w_vec=wv)
        if all(recall.HYB_BOUNDS[k][0] <= hp[k] <= recall.HYB_BOUNDS[k][1] for k in ("vmin", "vpass", "w_vec")) and hp["vpass"] >= hp["vmin"]: out.append(hp)
    return out


def score(cases, hp, mem):
    s = 0.0
    for docs, prompt, sims, labels in cases:
        res = recall.search(docs, prompt, "", None, [], datetime.date.today(), sims, hp)
        ids = {i for i, _ in recall.pick(res, mem, "ko")}
        for r in res:
            if r["doc"]["id"] not in ids: continue
            v = labels.get(recall.content_key(r["doc"].get("scope"), r["doc"].get("desc", "")))
            s += 1.0 if v == "used" else (-W_UNUSED if v == "unused" else 0.0)
    return s


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mem", required=True); ap.add_argument("--data", required=True); ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    t0 = time.time()
    if not embedc.installed(a.data): print("tune: 의미 검색 미설치 — 건너뜀"); return 0
    man = embedc.manifest(a.data)
    fb = load_feedback(a.data, time.time())
    used = sum(1 for v in fb.values() for x in v.values() if x == "used")
    if len(fb) < MIN_Q or used < MIN_USED: print("tune: 표시가 모자람(질문 %d, 쓰임 %d) — 건너뜀" % (len(fb), used)); return 0
    for _ in range(30):   # 도우미를 띄우고 기다린다
        if embedc.ask(a.data, {"op": "ping"}, 2.0): break
        time.sleep(2)
    docs = recall.candidates(a.mem, a.data, None, None, "", datetime.date.today())
    items = [(d["id"], d.get("vt") or d.get("desc", "")) for d in docs]
    cases = []
    for q, labels in fb.items():
        if time.time() - t0 > TIME_LIMIT / 2: break
        s = embedc.sims(a.data, q, items, timeout=30)
        if s: cases.append((docs, q, s, labels))
    if len(cases) < MIN_Q: print("tune: 유사도를 못 받음(%d) — 건너뜀" % len(cases)); return 0
    hp0 = recall.hyb_params(a.data, man)
    base = score(cases, hp0, a.mem)
    best, bhp = base, hp0
    for hp in grid(hp0):
        if time.time() - t0 > TIME_LIMIT: break
        sc = score(cases, hp, a.mem)
        if sc > best: best, bhp = sc, hp
    gain = best - base
    need = max(2.0, 0.05 * used)
    msg = "tune: 질문 %d, 점수 %.1f → %.1f" % (len(cases), base, best)
    if gain < need or bhp is hp0:
        print(msg + " — 그대로"); return 0
    rec = {"model": man.get("name"), "hyb": {k: bhp[k] for k in ("vmin", "vpass", "w_vec")}, "at": int(time.time()), "n": len(cases), "before": base, "after": best}
    if a.dry_run: print(msg + " — 바꿀 값(시험): " + json.dumps(rec["hyb"])); return 0
    p = os.path.join(a.data, "state", recall.TUNE_FILE)
    tmp = p + ".%d.tmp" % os.getpid()
    with open(tmp, "w", encoding="utf-8") as f: json.dump(rec, f)
    os.replace(tmp, p)
    with open(os.path.join(a.data, "state", "recall-tune.log"), "a", encoding="utf-8") as f: f.write(json.dumps(rec) + "\n")
    print(msg + " — 바꿈 " + json.dumps(rec["hyb"]))
    return 0


if __name__ == "__main__":
    try: sys.exit(main())
    except Exception as e:
        print("tune: 실패 " + type(e).__name__); sys.exit(0)
