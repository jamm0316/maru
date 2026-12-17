#!/usr/bin/env python3
# @MX:NOTE 기억의 「쓰는 상황」(metadata.when): 없는 기억은 채우고, 쓰임 기록이 쌓인 기억은 고친다(새벽 정리가 부른다)
# @MX:SPEC docs/specs/memory-search.md
"""기억마다 그 기억이 필요해지는 상황을 사용자가 쓸 말로 2~4개 적는다(검색 필드에 들어간다).
사용:
  mem-when.py fill   <기억폴더> [--max N] [--lang ko|en] [--model M] [--dry-run] [--from-json FILE]
  mem-when.py revise <기억폴더> <data> [--max N] [--lang ko|en] [--model M] [--dry-run] [--from-json FILE]
fill   : when 이 없는 기억(규칙·선호 먼저)에 채운다.
revise : 최근 90일 쓰임 표시(질문 글 있는 것)가 3개 이상인 기억의 when 을 「씀」·「안 씀」 질문으로 고친다.
모델은 `claude -p`(도구·MCP·설정 없이)로 부른다. --from-json 은 모델 대신 그 파일의 {파일: [구절]} 을 쓴다(시험·평가용).
파일 수정 시각은 그대로 둔다(검색 단서만 바뀐 것이라 「기억 바뀜」으로 알리지 않는다). 실패해도 0 으로 끝난다.
"""
import argparse, json, os, re, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import memmeta, recall

BATCH = 15
TYPE_ORDER = {"feedback": 0, "user": 1, "reference": 2, "project": 3}
FB_DAYS = 90
REVISE_MIN = 3
RETRY_DAYS = 30   # fill 이 빈 목록을 받은(상황 없는) 기억은 이 날수 동안 다시 묻지 않는다
TRIED = "mem-when-tried.json"


def prompt_text(lang, part):
    p = os.path.join(HERE, "..", "prompts", "mem-when-prompt%s.md" % (".en" if lang == "en" else ""))
    with open(p, encoding="utf-8") as f: txt = f.read()
    a, _, b = txt.partition("=== revise ===")
    return (b if part == "revise" else a).strip()


def clean(items):
    out = []
    for x in items if isinstance(items, list) else []:
        x = re.sub(r"[\[\],\"']", " ", str(x))
        x = re.sub(r"\s+", " ", x).strip()
        if memmeta.WHEN_RE.fullmatch(x) and x not in out: out.append(x)
    return out[:memmeta.WHEN_MAX]


LOGS_DIR = ""   # 토큰 장부(tokenlog.py)를 둘 곳. main 이 data 폴더를 받으면 채운다


def ask_model(prompt, model):
    try:
        r = subprocess.run(["claude", "-p", prompt, "--model", model, "--no-session-persistence", "--permission-mode", "dontAsk",
                            "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--output-format", "json"],
                           stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=240, env=dict(os.environ, AGENT_REFLECTING="1"))
    except (OSError, subprocess.TimeoutExpired):
        return {}
    text = r.stdout or ""
    try:
        # 토큰 장부: 사용량을 적고 결과 글만 남긴다. 결과 JSON 이 아니면 받은 글을 그대로 쓴다
        import tokenlog
        text, outer = tokenlog.split(text)
        tokenlog.record("mem-when", LOGS_DIR, outer, rc=r.returncode, model=model, var=len(prompt.encode("utf-8")))
    except Exception:
        pass
    m = re.search(r"\{.*\}", text, re.S)
    try: return json.loads(m.group(0)) if m else {}
    except ValueError: return {}


def entry(mem, n):
    raw = recall.read_raw(os.path.join(mem, n)) or ""
    meta, body = recall.parse_front(raw)
    how = ""
    for l in body.split("\n"):
        m = re.search(r"How to apply:?\*{0,2}:?\s*(.*)$", l)
        if m and m.group(1).strip(): how = m.group(1).strip(); break
    return meta, "### %s\n이름: %s\n설명: %s\n적용: %s\n" % (n, meta["name"], meta["description"][:200], how[:200])


def write_when(path, items):
    """metadata 블록에 `  when: [..]` 한 줄을 넣거나 바꾼다. 블록이 없으면 건드리지 않는다. 바꿨으면 True."""
    try: data = memmeta._read_bytes(path)
    except OSError: return False
    lines = memmeta._lines(data)
    plain = [l.decode("utf-8", "replace").rstrip("\r\n") for l in lines]
    close = memmeta._frontmatter_span(plain)
    span = memmeta._meta_span(plain, close) if close else None
    if not span: return False
    new = ("  when: [" + ", ".join(items) + "]\n").encode("utf-8")
    at = None
    for i in range(span[0], span[1]):
        k, _v = memmeta._key_of(plain[i])
        if k == "when":
            j = i + 1
            while j < span[1] and re.match(r"^\s{3,}-", plain[j]): j += 1   # 여러 줄 목록이던 옛 값은 함께 뺀다
            if lines[i] == new and j == i + 1: return False
            lines[i:j] = [new]; at = i; break
    if at is None:
        pos = span[1]
        for i in range(span[0], span[1]):
            if memmeta._key_of(plain[i])[0] == "cues": pos = i + 1
        lines.insert(pos, new)
    st = os.stat(path)
    memmeta._write_bytes(path, b"".join(lines))
    os.utime(path, ns=(st.st_atime_ns, st.st_mtime_ns))
    return True


def feedback(data, mem):
    """{파일: {"used": [질문], "unused": [질문]}} — 최근 FB_DAYS 일, 질문 글이 있는 표시만."""
    keymap = {}
    for n in memmeta._memfiles(mem):
        doc = recall.mem_doc(mem, n, "")
        if doc: keymap[recall.content_key(doc.get("scope"), doc.get("desc", ""))] = n
    out, cut = {}, time.time() - FB_DAYS * 86400
    try: f = open(os.path.join(data, "state", "recall-feedback.jsonl"), encoding="utf-8")
    except OSError: return out
    with f:
        for l in f:
            try: d = json.loads(l)
            except ValueError: continue
            if not isinstance(d, dict) or d.get("v") not in ("used", "unused") or not isinstance(d.get("q"), str) or not d["q"].strip(): continue
            if not isinstance(d.get("t"), (int, float)) or d["t"] < cut: continue
            n = keymap.get(d.get("k"))
            if n:
                lst = out.setdefault(n, {"used": [], "unused": []})[d["v"]]
                if d["q"] not in lst: lst.append(d["q"])
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["fill", "revise"]); ap.add_argument("mem"); ap.add_argument("data", nargs="?")
    ap.add_argument("--max", type=int, default=30); ap.add_argument("--lang", default="ko"); ap.add_argument("--model", default="haiku")
    ap.add_argument("--dry-run", action="store_true"); ap.add_argument("--from-json")
    a = ap.parse_args()
    if not os.path.isdir(a.mem): return 0
    global LOGS_DIR
    LOGS_DIR = os.path.join(a.data, "logs") if a.data else ""
    given = None
    if a.from_json:
        with open(a.from_json, encoding="utf-8") as f: given = json.load(f)
    jobs = []   # (파일, 프롬프트 조각)
    tried_path = os.path.join(a.data, "state", TRIED) if a.data else ""
    try:
        with open(tried_path, encoding="utf-8") as f: tried = json.load(f)
        if not isinstance(tried, dict): tried = {}
    except (OSError, ValueError):
        tried = {}
    now = int(time.time())
    if a.mode == "fill":
        cands = []
        for n in memmeta._memfiles(a.mem):
            p = os.path.join(a.mem, n)
            if os.path.islink(p) or not os.path.isfile(p) or n == "INDEX.txt": continue
            meta, txt = entry(a.mem, n)
            if meta["status"] == "deprecated" or meta["when"] or not meta["name"]: continue
            t = tried.get(n)
            if isinstance(t, (int, float)) and now - t < RETRY_DAYS * 86400: continue
            cands.append((TYPE_ORDER.get(meta["type"], 4), n, txt))
        cands.sort()
        jobs = [(n, txt) for _, n, txt in cands[:a.max]]
    else:
        if not a.data: return 0
        fb = feedback(a.data, a.mem)
        rows = sorted(((len(v["used"]) + len(v["unused"]), n, v) for n, v in fb.items() if len(v["used"]) + len(v["unused"]) >= REVISE_MIN), reverse=True)
        for _, n, v in rows[:a.max]:
            meta, txt = entry(a.mem, n)
            if meta["status"] == "deprecated": continue
            txt += "지금 상황: %s\n씀: %s\n안 씀: %s\n" % (" / ".join(meta["when"]) or "(없음)",
                                                    " / ".join(q[:120] for q in v["used"][:5]) or "(없음)", " / ".join(q[:120] for q in v["unused"][:5]) or "(없음)")
            jobs.append((n, txt))
    done = 0
    for i in range(0, len(jobs), BATCH):
        chunk = jobs[i:i + BATCH]
        res = given if given is not None else ask_model(prompt_text(a.lang, a.mode) + "\n\n" + "\n".join(t for _, t in chunk), a.model)
        for n, _ in chunk:
            items = clean(res.get(n)) if isinstance(res, dict) else []
            if not items:
                if a.mode == "fill" and isinstance(res, dict) and n in res: tried[n] = now   # 모델이 「상황 없음」이라 답한 기억은 한동안 건너뛴다
                continue
            if a.dry_run: print("%s\t%s" % (n, " | ".join(items))); continue
            if write_when(os.path.join(a.mem, n), items): done += 1
    if tried_path and not a.dry_run and os.path.isdir(os.path.dirname(tried_path)):
        tried = {k: v for k, v in tried.items() if isinstance(v, (int, float)) and now - v < RETRY_DAYS * 86400}
        tmp = tried_path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f: json.dump(tried, f)
        os.replace(tmp, tried_path)
    print("쓰는 상황(%s): %d개 기억 고침, 후보 %d" % (a.mode, done, len(jobs)))
    return 0


if __name__ == "__main__":
    try: sys.exit(main())
    except Exception as e:
        print("mem-when 실패: %s" % e, file=sys.stderr); sys.exit(0)
