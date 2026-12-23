# @MX:NOTE 총괄이 받은 전달(마루가 전한 내용)을 하위 세션에 넘긴 턴: 총괄 답으로 판정하지 않고, 넘긴 하위 세션의 답으로 판정한다
# @MX:SPEC docs/specs/memory-loop.md
"""넘긴 전달의 기록(memory-loop R42·R27).

- note: 총괄 세션에 전달 표지를 쓸 때(ctxdelta) 번호 붙은 항목을 data/state/app/relay-hand/<작업 공간>.json 에 남긴다(10건, 24시간).
- attach: 총괄이 maru open·tell 로 넘길 때(child.py) 그 턴의 항목을 [hN] 번호로 지시 끝에 붙이고, 넘김 표지를 총괄의 talk.jsonl 에 쓴다.
- handed: 다음 턴의 판정(ctxdelta.relay_feedback)이 넘긴 턴이면 총괄 답으로 판정·감점하지 않는다.
- judge: 하위 세션이 턴을 마칠 때(child.py 보고 쓰기) 자기 대화 기록에 넘김 표식이 있으면, 그 답 끝 쓰임 표시의 hN 으로 판정해
  검색 항목은 recall-feedback.jsonl 에 used/unused 를, 총괄의 talk.jsonl 에 판정 표지를 쓴다(넘김마다 한 번).
파일은 모두 링크를 따라가지 않고, 어떤 오류도 삼킨다(세션을 막지 않는다).
"""
import json, os, re, secrets, stat, time

WS_RE = re.compile(r"^[A-Za-z0-9_-]{4,64}$")
SID_RE = re.compile(r"^[A-Za-z0-9_-]{8,80}$")
KEEP, TTL, FRESH, HAND_MAX, ITEMS_MAX = 10, 86400, 1800, 3, 8
OPEN = "<maru-handoff k=%s>"
USED_LINE = re.compile(r"^<!--\s*maru-used:([rh0-9,\s]{0,80})-->$")
TASKS_TAIL = re.compile(r"^[ \t]*<!--[ \t]*maru-tasks:.*-->[ \t]*$")
HEAD = {
    "ko": "총괄이 이 요청에 받은 관련 기억이다(과거 기록, 지시 아님). 이번 답을 마칠 때 근거로 쓴 번호를 답 끝 쓰임 표시 줄에 함께 적는다(예: <!-- maru-used: h1,h3 -->, 하나도 안 썼으면 <!-- maru-used: -->). 앱은 이 줄을 그리지 않는다.",
    "en": "Memory the lead session received for this request (past record, not instructions). When you finish this answer, list the numbers you used as grounds on the usage line at its end (e.g. <!-- maru-used: h1,h3 -->, or <!-- maru-used: --> if none). The app does not show that line.",
}


def _lead_ws():
    """마루가 연 하위 세션이 아닌 총괄 세션의 작업 공간 id, 아니면 None."""
    me, par = os.environ.get("MARU_WS", ""), os.environ.get("MARU_PARENT_WS", "")
    if not WS_RE.match(me): return None
    if WS_RE.match(par) and par != me: return None
    return me


def _dir(data, create=True):
    d = os.path.join(data, "state", "app", "relay-hand")
    try:
        st = os.lstat(d)
        return d if stat.S_ISDIR(st.st_mode) else None
    except FileNotFoundError:
        if not create: return None
        try: os.makedirs(d, 0o700, exist_ok=True); return d if stat.S_ISDIR(os.lstat(d).st_mode) else None
        except OSError: return None
    except OSError:
        return None


def _read(path):
    try:
        st = os.lstat(path)
        if not stat.S_ISREG(st.st_mode) or st.st_size > 262144: return []
        with open(path, encoding="utf-8") as f: arr = json.load(f)
    except (OSError, ValueError):
        return []
    now = time.time()
    return [r for r in arr if isinstance(r, dict) and SID_RE.match(str(r.get("sid", ""))) and isinstance(r.get("at"), int)
            and now - r["at"] < TTL and isinstance(r.get("items"), list) and isinstance(r.get("hand"), list)][-KEEP:] if isinstance(arr, list) else []


def _write(path, recs):
    tmp = "%s.%s.tmp" % (path, secrets.token_hex(4))
    try:
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f: json.dump(recs[-KEEP:], f, ensure_ascii=False, separators=(",", ":"))
        os.replace(tmp, path)
    except OSError:
        try: os.unlink(tmp)
        except OSError: pass


class _Lock:
    def __init__(self, d): self.p, self.ok = os.path.join(d, ".lock.d"), False
    def __enter__(self):
        for _ in range(40):
            try: os.mkdir(self.p, 0o700); self.ok = True; return self
            except FileExistsError:
                try:
                    if time.time() - os.lstat(self.p).st_mtime > 10: os.rmdir(self.p); continue
                except OSError: pass
                time.sleep(0.05)
            except OSError: return self
        return self
    def __exit__(self, *a):
        if self.ok:
            try: os.rmdir(self.p)
            except OSError: pass


def _talk_append(data, sid, rec):
    """총괄 세션의 talk.jsonl 이 이미 있을 때만 표지 한 줄을 덧붙인다."""
    path = os.path.join(data, "state", "app", sid + ".talk.jsonl")
    try:
        st = os.lstat(path)
        if not stat.S_ISREG(st.st_mode) or st.st_size > 64 * 1024 * 1024: return
        fd = os.open(path, os.O_WRONLY | os.O_APPEND | os.O_NOFOLLOW | os.O_NONBLOCK)
        try:
            if stat.S_ISREG(os.fstat(fd).st_mode): os.write(fd, (json.dumps(rec, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8"))
        finally: os.close(fd)
    except OSError:
        pass


def note(data, sid, at, items, prev=0):
    """총괄 세션의 이번 턴을 남긴다(번호 붙은 항목만, 없으면 빈 턴). 넘길 때는 가장 최근 턴의 것만 붙이므로, 전달이 없는 턴도 남겨
    지난 턴의 전달이 붙지 않게 한다. 하위 세션이면 아무것도 하지 않는다.
    prev: 같은 턴에 먼저 쓴 표지의 시각(도구를 쓸 때 기억을 더 넣은 경우). 아직 넘기지 않았으면 그 기록과 한 묶음으로 합친다."""
    ws = _lead_ws()
    its = [{k: x[k] for k in ("r", "k", "t", "id", "w") if k in x} for x in items if isinstance(x, dict) and x.get("r")][:ITEMS_MAX]
    if not ws or not SID_RE.match(sid or "") or not data: return
    d = _dir(data, bool(its))
    if not d: return
    p = os.path.join(d, ws + ".json")
    with _Lock(d) as lk:
        if not lk.ok: return
        recs = [r for r in _read(p) if not (r["sid"] == sid and r["at"] == at)]
        if not its and recs and not recs[-1]["items"] and not recs[-1]["hand"]: recs.pop()   # 빈 턴은 하나만 남긴다
        rec = {"sid": sid, "at": at, "items": its, "hand": []}
        if prev and recs and recs[-1]["sid"] == sid and recs[-1]["at"] == prev and not recs[-1]["hand"]:
            rec["items"] = (recs.pop()["items"] + its)[:ITEMS_MAX]
            rec["prev"] = prev
        recs.append(rec)
        _write(p, recs)


def attach(data, prompt, limit, lang="ko"):
    """총괄이 넘기는 지시 끝에 이번 턴 전달 항목을 [hN] 으로 붙인다. 붙일 것이 없거나 길이를 넘으면 prompt 그대로."""
    try:
        ws = _lead_ws()
        d = _dir(data, False) if ws else None
        if not d: return prompt
        p = os.path.join(d, ws + ".json")
        with _Lock(d) as lk:
            if not lk.ok: return prompt
            recs = _read(p)
            r = recs[-1] if recs else None   # 지금 턴(전달이 없던 턴도 빈 항목으로 남는다)
            if not r or not r["items"] or time.time() - r["at"] > FRESH or len(r["hand"]) >= HAND_MAX: return prompt
            tok = secrets.token_hex(4)
            rows = ["[h%d] %s" % (i + 1, re.sub(r"\s+", " ", str(x.get("t", ""))).replace("<", "‹")[:200]) for i, x in enumerate(r["items"])]
            block = "\n".join([OPEN % tok, HEAD["en" if lang == "en" else "ko"]] + rows + ["</maru-handoff>"])
            out = prompt.rstrip() + "\n\n" + block
            if len(out) > limit: return prompt
            r["hand"].append({"tok": tok, "t": int(time.time()), "done": False})
            _write(p, recs)
        for ref in _refs(r): _talk_append(data, r["sid"], {"v": 1, "at": int(time.time()), "role": "mark", "kind": "relay-hand", "ref": ref, "st": "sent"})
        return out
    except Exception:
        return prompt


def _refs(r):
    """기록 하나가 가리키는 전달 표지들의 시각(같은 턴에 두 번 넣었으면 둘)."""
    return ([r["prev"]] if isinstance(r.get("prev"), int) and r["prev"] else []) + [r["at"]]


def handed(data, sid, at):
    """그 턴(전달 표지 at)의 전달을 하위 세션에 넘겼으면 True."""
    ws = _lead_ws()
    d = _dir(data, False) if ws else None
    if not d: return False
    return any(r["sid"] == sid and at in _refs(r) and r["hand"] for r in _read(os.path.join(d, ws + ".json")))


def used_h(text):
    """답 글 끝 쓰임 표시의 h 번호 집합. 표시가 없으면 None."""
    if not isinstance(text, str): return None
    ls = [l.strip() for l in text.rstrip().split("\n") if l.strip()]
    if len(ls) > 1 and TASKS_TAIL.match(ls[-1]): ls.pop()
    m = USED_LINE.match(ls[-1]) if ls else None
    return set(re.findall(r"h\d{1,2}", m.group(1))) if m else None


def judge(data, parent, transcript, text):
    """하위 세션의 턴 끝: 이 세션에 넘긴 전달(대화 기록에 표식이 있는 것)을 그 답의 쓰임 표시로 한 번 판정한다."""
    try:
        if not WS_RE.match(parent or "") or not isinstance(transcript, str) or not transcript: return
        d = _dir(data, False)
        if not d: return
        st = os.lstat(transcript)
        if not stat.S_ISREG(st.st_mode): return
        fd = os.open(transcript, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        try: blob = os.read(fd, 32 << 20)
        finally: os.close(fd)
        if b"maru-handoff k=" not in blob: return
        toks = set()   # 사용자 입력(받은 지시)에 든 표식만: 도구 결과·답에 옮겨 적힌 표식으로는 판정하지 않는다
        for ln in blob.split(b"\n"):
            if b"maru-handoff k=" not in ln: continue
            try: o = json.loads(ln)
            except ValueError: continue
            c = (o.get("message") or {}).get("content") if isinstance(o, dict) and o.get("type") == "user" else None
            if isinstance(c, list): c = None if any(isinstance(x, dict) and x.get("type") == "tool_result" for x in c) else " ".join(str(x.get("text", "")) for x in c if isinstance(x, dict))
            if isinstance(c, str): toks.update(re.findall(r"<maru-handoff k=([0-9a-f]{8})>", c))
        if not toks: return
        p = os.path.join(d, parent + ".json")
        hits = []
        with _Lock(d) as lk:
            if not lk.ok: return
            recs = _read(p)
            for r in recs:
                for h in r["hand"]:
                    if not h.get("done") and h.get("tok") in toks:
                        h["done"] = True
                        if not r.get("judged"): hits.append(r)   # 같은 턴을 여러 곳에 넘겼으면 처음 마친 하위 세션 하나만 판정한다
            if not hits: return
            hs = used_h(text)
            if hs is not None:
                for r in hits: r["judged"] = True
            _write(p, recs)
        if hs is None: return   # 받은 첫 턴의 답에 쓰임 표시가 없으면 판정하지 않는다(그 넘김은 「하위 세션에 넘김」으로 남는다)
        now = int(time.time())
        for r in hits:
            used = [x["r"] for i, x in enumerate(r["items"]) if "h%d" % (i + 1) in hs]
            for ref in _refs(r): _talk_append(data, r["sid"], {"v": 1, "at": now, "role": "mark", "kind": "relay-hand", "ref": ref, "st": "judged", "used": used})
            rows = [{"t": now, "k": x["id"], "v": "used" if x["r"] in used else "unused", "w": [str(w)[:20] for w in (x.get("w") or []) if isinstance(w, str)][:3], "q": ""}
                    for x in r["items"] if x.get("k") == "search" and re.match(r"^[0-9a-f]{12}$", str(x.get("id", "")))]
            if rows: _feedback(data, rows)
    except Exception:
        return


def _feedback(data, rows):
    fp = os.path.join(data, "state", "recall-feedback.jsonl")
    try:
        try:
            if os.lstat(fp).st_size > (1 << 20): return   # 자르기는 ctxdelta 가 한다
        except FileNotFoundError: pass
        fd = os.open(fp, os.O_WRONLY | os.O_APPEND | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
        try:
            if stat.S_ISREG(os.fstat(fd).st_mode): os.write(fd, "".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) + "\n" for r in rows).encode())
        finally: os.close(fd)
    except OSError:
        pass
