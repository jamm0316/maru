# @MX:NOTE CLAUDE.md 네 절(스쿼드·하위 세션과 설계 문서·코드 작업·학습 루프)의 본문을 단서 낱말이 맞을 때 세션에 한 번 넣는다
# @MX:SPEC docs/specs/memory-loop.md
"""절 본문 주입. ctxdelta.py(UserPromptSubmit)와 actcue.py(PreToolUse Bash)가 부른다.

  절 파일: <마루 폴더>/prompts/sections/<slug>.md (영어는 <slug>.en.md, 없으면 한국어 파일)
    ---
    title: 절 제목
    cues: 낱말, 낱말, ...        (대소문자 무시 부분 문자열 일치)
    ---
    ## 절 제목 … (CLAUDE.md 에서 옮긴 본문 전체)
  규칙: 마루 폴더 안에서 도는 세션에만 넣는다. 한 세션에 한 절을 한 번만 넣는다(상태: <data>/state/sections/<세션>).
  한 번에 TURN_CAP 자까지만 넣고, 못 넣은 절은 보류했다가 다음 호출에 단서 없이도 넣는다. SessionStart(압축·재개·비우기)는 기록을 지운다.
표준 라이브러리만 쓴다. 어떤 오류에도 빈 글을 낸다.
"""
import os
import re
import stat
import time

# @MX:ANCHOR [mem-sections] 절 본문 주입의 상한·단서 일치·한 번만·보류
# @MX:SPEC docs/specs/memory-loop.md
SECTION_CAP = 9000    # 절 하나의 상한(글자). 넘으면 자른다
TURN_CAP = 8000        # 한 번의 주입 합계 상한(글자). 훅 출력 10,000자 한도 안에서 TURN_CAP 1,600 과 따로 둔다
MAX_FILE = 30000
MAX_TEXT = 4000        # 단서를 찾을 글(사용자 글·명령)의 앞부분
SID_RE = re.compile(r"^[0-9A-Za-z_-]{1,80}$")
SLUG_RE = re.compile(r"^[a-z0-9-]{1,40}$")


def inside_home(cwd, home):
    try:
        return bool(cwd) and os.path.commonpath([os.path.realpath(cwd), os.path.realpath(home)]) == os.path.realpath(home)
    except ValueError:
        return False


def _read(path):
    try:
        st = os.lstat(path)
        if not stat.S_ISREG(st.st_mode) or st.st_size > MAX_FILE: return None
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        try: raw = os.read(fd, MAX_FILE + 1)
        finally: os.close(fd)
        return raw.decode("utf-8", "replace")
    except OSError:
        return None


def parse(text):
    """(title, cues, body). 머리말이 없거나 cues 가 없으면 None."""
    lines = text.split("\n")
    if not lines or lines[0].strip() != "---": return None
    try: end = lines.index("---", 1)
    except ValueError: return None
    meta = {}
    for l in lines[1:end]:
        k, _, v = l.partition(":")
        meta[k.strip()] = v.strip()
    cues = [c.strip().lower() for c in meta.get("cues", "").split(",") if c.strip()]
    body = "\n".join(lines[end + 1:]).strip("\n")
    if not cues or not body: return None
    return meta.get("title", "")[:80], cues, body


def load(home, lang):
    """[{slug, title, cues, body}] — 영어면 <slug>.en.md 를 먼저 본다."""
    d = os.path.join(home, "prompts", "sections")
    try: names = sorted(os.listdir(d))
    except OSError: return []
    out = []
    for n in names:
        if not n.endswith(".md") or n.endswith(".en.md"): continue
        slug = n[:-3]
        if not SLUG_RE.match(slug): continue
        txt = _read(os.path.join(d, slug + ".en.md")) if lang == "en" else None
        if txt is None: txt = _read(os.path.join(d, n))
        p = parse(txt) if txt else None
        if p: out.append({"slug": slug, "title": p[0], "cues": p[1], "body": p[2]})
    return out


def hits(secs, text):
    t = (text or "")[:MAX_TEXT].lower()
    return [s for s in secs if any(c in t for c in s["cues"])]


def _state_file(data, sid):
    return os.path.join(data, "state", "sections", sid)


def _lines(path):
    try:
        with open(path, encoding="utf-8") as f: return [l.strip() for l in f.read(20000).split("\n") if l.strip()]
    except OSError:
        return []


def reset(data, sid):
    try: os.remove(_state_file(data, sid))
    except OSError: pass


def render(sec, lang):
    body = sec["body"][:SECTION_CAP]
    if lang == "en":
        head = "[Maru guidance — the detailed rules of the CLAUDE.md section \"%s\", attached because a cue word appeared. Safety rules and the user's direct instructions come first]" % sec["title"]
    else:
        head = "[마루 지침 — CLAUDE.md 「%s」 절의 자세한 규칙. 단서 낱말이 나와 붙인다. 안전 규칙과 사용자의 직접 지시가 앞선다]" % sec["title"]
    return "<maru-section name=\"%s\">\n%s\n%s\n</maru-section>\n" % (sec["slug"], head, body)


def take(data, sid, secs, hit, lang, cap=TURN_CAP):
    """이번에 넣을 절의 글. 이미 넣은 절은 빼고, 보류한 절을 앞에 둔다. 상태 파일을 갱신한다."""
    path = _state_file(data, sid)
    rows = _lines(path)
    shown = {r[2:] for r in rows if r.startswith("s:")}
    pend = [r[2:] for r in rows if r.startswith("p:")]
    by = {s["slug"]: s for s in secs}
    order = [by[p] for p in pend if p in by and p not in shown]
    for s in hit:
        if s["slug"] not in shown and s not in order: order.append(s)
    if not order: return ""
    out, used, left = [], 0, []
    for s in order:
        t = render(s, lang)
        if used + len(t) > cap and out:
            left.append(s["slug"]); continue
        out.append(t); used += len(t); shown.add(s["slug"])
    os.makedirs(os.path.dirname(path), mode=0o700, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write("".join("s:%s\n" % x for x in sorted(shown)) + "".join("p:%s\n" % x for x in left))
    try:
        cut = time.time() - 3 * 86400
        d = os.path.dirname(path)
        for old in os.listdir(d):
            q = os.path.join(d, old)
            if os.path.isfile(q) and os.path.getmtime(q) < cut: os.remove(q)
    except OSError:
        pass
    return "".join(out)


def for_text(data, home, lang, sid, cwd, text, event=""):
    """훅 입력 한 번에 대한 주입 글(없으면 ''). 마루 폴더 밖 세션이거나 오류면 ''."""
    try:
        if not data.startswith("/") or not SID_RE.match(sid or "") or not inside_home(cwd, home): return ""
        if inside_home(cwd, data): return ""   # 폴더 없이 만든 프로젝트의 대화(projects R7)는 <data>/project-files 에서 돈다: 총괄의 규칙을 싣지 않는다
        if event == "SessionStart":
            reset(data, sid); return ""
        secs = load(home, lang)
        if not secs: return ""
        return take(data, sid, secs, hits(secs, text), lang)
    except Exception:
        return ""
