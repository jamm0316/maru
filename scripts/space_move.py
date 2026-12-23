#!/usr/bin/env python3
# @MX:NOTE 칸 옮기기: 개인 data·기억에 남은 회사 소속 줄을 그 회사 원본으로 옮긴다(소속과 원본, docs/specs/spaces.md)
# @MX:SPEC docs/specs/spaces.md
"""개인 칸(MARU_SPACE 가 비었거나 me)에서만 돈다. 잠금(개인·회사 state/lock.d)은 호출 쪽(lib.sh space_move)이 쥔다.

  adopt <개인 data> <개인 기억> <회사 slug> <태그>...   그 태그들의 프로젝트 줄을 회사 projects.txt 로 옮겨 소속을 정한 뒤 sweep
  sweep <개인 data> <개인 기억>                         회사 레지스트리에만 있는 태그(spaces.owner)의 할 일·완료 표시·프로젝트 상태·설계 문서·수신함·일지 줄·기억 파일을 회사로 옮긴다
  sweep-mem <개인 data> <개인 기억>                     기억 파일만(회고가 끝날 때마다)

옮기기 전에 바뀌는 파일을 data/backups/space-move-<시각>.tgz 로 남긴다(개인·회사 각각). 같은 것을 두 번 돌려도 결과가 같다(멱등).
출력: `ok <요약>` 또는 `거부: <이유>`. 종료 코드 0 / 1.
"""
import datetime
import json
import os
import re
import stat
import sys
import tarfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import memindex  # noqa: E402
import recall  # noqa: E402
import spaces  # noqa: E402
from textclean import read_projects, title_key  # noqa: E402

TAG_RE = re.compile(r"^[0-9A-Za-z가-힣-]{1,12}$")
JLINE_RE = re.compile(r"^- \[[^\]]{1,8}\] \([0-9]{1,2}\) @([0-9A-Za-z가-힣-]{1,12})(?:/[0-9a-z가-힣-]{1,24})? ")
MEM_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,95}\.md$")
MAX = 1 << 20


def _read(path):
    try:
        st = os.lstat(path)
    except FileNotFoundError:
        return None
    if not stat.S_ISREG(st.st_mode) or st.st_size > MAX: raise ValueError("일반 파일 아님 또는 너무 큼: " + os.path.basename(path))
    with open(path, "rb") as f: return f.read(MAX).decode("utf-8", "replace")


def _write(path, text):
    os.makedirs(os.path.dirname(path), mode=0o700, exist_ok=True)
    if os.path.islink(path): raise ValueError("링크: " + os.path.basename(path))
    tmp = "%s.mv%d" % (path, os.getpid())
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text); f.flush(); os.fsync(f.fileno())
    os.chmod(tmp, 0o600)
    os.replace(tmp, path)


def _lines(text):
    return [l for l in (text or "").split("\n") if l.strip()]


def _top(cell):
    return cell.strip().partition("/")[0]


def _split_file(path, col, owned):
    """(남길 줄, 옮길 줄). col 번째 칸의 최상위 태그가 owned 에 있으면 옮긴다."""
    keep, move = [], []
    for l in _lines(_read(path)):
        c = l.split("|")
        (move if len(c) > col and _top(c[col]) in owned else keep).append(l)
    return keep, move


def _backup(base, files, label):
    have = [f for f in files if os.path.lexists(f)]
    if not have: return None
    bd = os.path.join(base, "backups")
    os.makedirs(bd, mode=0o700, exist_ok=True)
    out = os.path.join(bd, "space-move-%s-%s.tgz" % (label, time.strftime("%Y%m%d-%H%M%S")))
    with tarfile.open(out, "w:gz") as t:
        for f in have: t.add(f, arcname=os.path.relpath(f, base))
    os.chmod(out, 0o600)
    return out


def _journal_files(mem):
    out = []
    for d in (os.path.join(mem, "journal"), os.path.join(mem, "journal", "archive")):
        if os.path.islink(d) or not os.path.isdir(d): continue
        for n in sorted(os.listdir(d)):
            p = os.path.join(d, n)
            if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}\.md", n) and stat.S_ISREG(os.lstat(p).st_mode): out.append(p)
    return out


def owned_tags(own, r):
    mine = {t for t, _, _ in read_projects(os.path.join(own, "projects.txt"))}
    for o in spaces.reads():   # 두 회사에 있는 태그는 소속을 판정하지 않는다(spaces.companies_for 와 같은 규칙)
        if o["slug"] != r["slug"]: mine |= {t for t, _, _ in read_projects(os.path.join(o["data"], "projects.txt"))}
    return {t for t, _, _ in read_projects(os.path.join(r["data"], "projects.txt"))} - mine


def sweep_one(own, mem, r, owned):
    cd, cm = r["data"], r["mem"]
    n = {}
    jfiles = _journal_files(mem)
    pfiles = [os.path.join(own, x) for x in ("todos.txt", "todos-maru.txt", "suggestions.txt", "todo-done.txt", "todo-src.txt", "project-state.json", os.path.join("state", "inbox.txt"))]
    pdirs = [os.path.join(own, "projects", t) for t in sorted(owned)]
    _backup(own, pfiles + pdirs, "personal")
    # 일지는 기억 폴더 안에 backups 를 만들지 않고 개인 data/backups 에 따로 남긴다
    if jfiles:
        bd = os.path.join(own, "backups"); os.makedirs(bd, mode=0o700, exist_ok=True)
        jb = os.path.join(bd, "space-move-journal-%s.tgz" % time.strftime("%Y%m%d-%H%M%S"))
        with tarfile.open(jb, "w:gz") as t:
            for f in jfiles: t.add(f, arcname=os.path.relpath(f, mem))
        os.chmod(jb, 0o600)
    _backup(cd, [os.path.join(cd, x) for x in ("todos.txt", "todos-maru.txt", "suggestions.txt", "todo-done.txt", "project-state.json", os.path.join("state", "inbox.txt"))], "company")
    cj = os.path.join(cm, "journal")
    if jfiles and os.path.isdir(cj) and not os.path.islink(cj):   # 회사 일지도 고치기 전에 회사 data/backups 에
        os.makedirs(os.path.join(cd, "backups"), mode=0o700, exist_ok=True)
        cb = os.path.join(cd, "backups", "space-move-company-journal-%s.tgz" % time.strftime("%Y%m%d-%H%M%S"))
        with tarfile.open(cb, "w:gz") as t: t.add(cj, arcname="journal")
        os.chmod(cb, 0o600)

    # 할 일: 회사 목록에 덧붙이고(제목 키가 겹치면 회사 것 유지) 개인 목록에서 뺀다. 추천은 양쪽 모두 할 일의 프롬프트로 다시 만든다.
    keep, move = _split_file(os.path.join(own, "todos.txt"), 0, owned)
    if move:
        cur = _lines(_read(os.path.join(cd, "todos.txt")))
        have = {title_key(l.split("|")[2]) for l in cur if len(l.split("|")) == 4}
        add = [l for l in move if len(l.split("|")) == 4 and title_key(l.split("|")[2]) not in have]
        room = max(0, 12 - len(cur))   # 목록 상한 12줄: 회사 기존 줄은 자르지 않고, 넘치는 줄은 개인에 남긴다(다음 옮기기 때 다시)
        keep += add[room:]
        allc = cur + add[:room]
        _write(os.path.join(cd, "todos.txt"), "\n".join(allc) + "\n")
        _write(os.path.join(cd, "suggestions.txt"), "".join(l.split("|")[3] + "\n" for l in allc if len(l.split("|")) == 4 and l.split("|")[3].strip()))
        _write(os.path.join(own, "todos.txt"), "".join(l + "\n" for l in keep))
        _write(os.path.join(own, "suggestions.txt"), "".join(l.split("|")[3] + "\n" for l in keep if len(l.split("|")) == 4 and l.split("|")[3].strip()))
        n["할 일"] = min(len(add), room)
    # 마루 몫(todos.md R23): 같은 규칙으로 옮긴다. 회사의 두 목록 어느 쪽에든 이미 있는 일은 더하지 않는다
    keep, move = _split_file(os.path.join(own, "todos-maru.txt"), 0, owned)
    if move:
        cur = _lines(_read(os.path.join(cd, "todos-maru.txt")))
        have = {title_key(l.split("|")[2]) for l in cur + _lines(_read(os.path.join(cd, "todos.txt"))) if len(l.split("|")) == 4}
        add = [l for l in move if len(l.split("|")) == 4 and title_key(l.split("|")[2]) not in have]
        room = max(0, 12 - len(cur))
        _write(os.path.join(cd, "todos-maru.txt"), "".join(l + "\n" for l in cur + add[:room]))
        _write(os.path.join(own, "todos-maru.txt"), "".join(l + "\n" for l in keep + add[room:]))
        n["마루 몫"] = min(len(add), room)
    # 완료 표시(`epoch|done|태그|제목`): 회사 파일로
    keep, move = _split_file(os.path.join(own, "todo-done.txt"), 2, owned)
    if move:
        cur = _lines(_read(os.path.join(cd, "todo-done.txt")))
        _write(os.path.join(cd, "todo-done.txt"), "\n".join(cur + [l for l in move if l not in cur]) + "\n")
        _write(os.path.join(own, "todo-done.txt"), "".join(l + "\n" for l in keep))
        n["완료 표시"] = len(move)
    # 출처 세션(`epoch|uuid|cwd|태그|키`): 개인 세션이라 회사로 옮기지 않고 지운다
    keep, move = _split_file(os.path.join(own, "todo-src.txt"), 3, owned)
    if move:
        _write(os.path.join(own, "todo-src.txt"), "".join(l + "\n" for l in keep))
    # 프로젝트 상태: 키 `태그/슬러그`
    ps = _read(os.path.join(own, "project-state.json"))
    if ps:
        try: po = json.loads(ps)
        except ValueError: po = None
        if isinstance(po, dict):
            mv = {k: v for k, v in po.items() if isinstance(k, str) and _top(k) in owned}
            if mv:
                try: co = json.loads(_read(os.path.join(cd, "project-state.json")) or "{}")
                except ValueError: co = {}
                if not isinstance(co, dict): co = {}
                for k, v in mv.items(): co.setdefault(k, v)
                _write(os.path.join(cd, "project-state.json"), json.dumps(co, ensure_ascii=False, indent=2) + "\n")
                _write(os.path.join(own, "project-state.json"), json.dumps({k: v for k, v in po.items() if k not in mv}, ensure_ascii=False, indent=2) + "\n")
                n["프로젝트 상태"] = len(mv)
    # 설계 문서 폴더: data/projects/<태그>/<슬러그>
    moved = 0
    for t in sorted(owned):
        src = os.path.join(own, "projects", t)
        if os.path.islink(src) or not os.path.isdir(src): continue
        dst = os.path.join(cd, "projects", t)
        os.makedirs(dst, mode=0o700, exist_ok=True)
        for s in sorted(os.listdir(src)):
            a, b = os.path.join(src, s), os.path.join(dst, s)
            if os.path.lexists(b) or os.path.islink(a): continue
            os.rename(a, b); moved += 1
        try: os.rmdir(src)
        except OSError: pass
    if moved: n["설계 문서"] = moved
    # 수신함: `@태그[/슬러그] 문장`
    ib = os.path.join(own, "state", "inbox.txt")
    keep, move = [], []
    for l in _lines(_read(ib)):
        m = re.match(r"^@([0-9A-Za-z가-힣-]{1,12})[/ ]", l)
        (move if m and m.group(1) in owned else keep).append(l)
    if move:
        cur = _lines(_read(os.path.join(cd, "state", "inbox.txt")))
        _write(os.path.join(cd, "state", "inbox.txt"), "\n".join(cur + [l for l in move if l not in cur]) + "\n")
        _write(ib, "".join(l + "\n" for l in keep))
        n["수신함"] = len(move)
    # 일지: 날짜 파일의 `- [종류] (중요도) @태그…` 줄을 회사 일지의 같은 날짜 파일에 블록으로 붙인다
    jn = 0
    for p in jfiles:
        text = _read(p) or ""
        keep, move = [], []
        for l in text.split("\n"):
            m = JLINE_RE.match(l)
            (move if m and m.group(1) in owned else keep).append(l)
        if not move: continue
        rel = os.path.relpath(p, os.path.join(mem, "journal"))
        q = os.path.join(cm, "journal", rel)
        old = _read(q)
        if old is None: old = "# %s 일지\n" % os.path.basename(p)[:10]
        if not old.endswith("\n"): old += "\n"
        have = set(old.split("\n"))
        fresh = [l for l in move if l not in have]   # 앞선 실행이 회사에만 쓰고 멈췄어도 다시 붙이지 않는다
        if fresh: _write(q, old + "\n## 개인 칸에서 옮김\n" + "\n".join(fresh) + "\n")
        _write(p, "\n".join(keep))
        jn += len(move)
    if jn: n["일지"] = jn
    return n


# @MX:ANCHOR [space-move-mem] 회사 소속 기억 파일을 회사 기억 폴더(원본)로 옮기고 겹친 사본을 뺀다
# @MX:SPEC docs/specs/spaces.md
def _mem_raw(path):
    """일반 파일(링크·하드링크 아님)의 바이트. 아니면 None."""
    try: st = os.lstat(path)
    except OSError: return None
    if not stat.S_ISREG(st.st_mode) or st.st_nlink != 1 or st.st_size > MAX: return None
    with open(path, "rb") as f: return f.read(MAX)


def _mem_parse(raw):
    return recall.parse_front(raw.decode("utf-8", "replace"))


def _mem_names(mem):
    if os.path.islink(mem) or not os.path.isdir(mem): return []
    return sorted(n for n in os.listdir(mem) if MEM_RE.match(n) and n != "MEMORY.md" and not n.startswith("me--"))


def mem_owned(meta, owned):
    """기억의 소속: 적용 범위(tag:·project:)의 태그, 범위가 없거나 global 이면 대표(첫) 태그가 회사 것인가."""
    kind, _, v = meta["scope"].partition(":")
    top = _top(v) if kind in ("tag", "project") else (meta["tags"][0] if meta["tags"] else "")
    return top in owned


def _put_mem(path, raw, mtime):
    """새로 쓰고 수정 시각을 원본대로 둔다(화면의 수정일과 새것 판정에 쓴다)."""
    tmp = "%s.mv%d" % (path, os.getpid())
    with open(tmp, "wb") as f:
        f.write(raw); f.flush(); os.fsync(f.fileno())
    os.chmod(tmp, 0o600); os.utime(tmp, (mtime, mtime))
    os.replace(tmp, path)


def _rename_raw(raw, stem):
    """머리말의 name 을 새 파일 이름에 맞춘다."""
    return re.sub(rb"(?m)^name:.*$", b"name: " + stem.encode(), raw, count=1)


def _index_room(mem):
    """회사 색인에 더 넣을 수 있는 줄 수. 상한을 넘기면 그 칸의 회고가 멈추므로 넉넉히 남긴다(한 줄을 400바이트로 센다)."""
    try:
        with open(recall.index_path(mem), "rb") as f: b = f.read()
    except OSError:
        return memindex.INDEX_MAX_LINES
    return max(0, min(memindex.INDEX_MAX_LINES - 5 - b.count(b"\n"), (memindex.INDEX_MAX_BYTES - len(b)) // 400))


def _unlink_index(mem, names):
    """한 줄에 링크가 둘 이상이면 reconcile 이 첫 링크만 보므로, 뺀 파일을 가리키는 나머지 링크는 글자만 남긴다(남으면 회고의 사전 검사가 계속 실패한다)."""
    p = recall.index_path(mem)
    if os.path.islink(p) or not os.path.isfile(p): return
    out = []
    old = _read(p)
    for l in old.split("\n"):
        m = memindex.POINTER.match(l)
        head = m.end() if m else 0
        tail = re.sub(r"\[([^\]]*)\]\(([^()/]+\.md)\)", lambda x: x.group(1) if x.group(2) in names else x.group(0), l[head:])
        out.append(l[:head] + tail)
    new = "\n".join(out)
    if new != old: _write(p, new)


def _fix_index(mem):
    if os.path.isfile(os.path.join(mem, "INDEX.txt")):
        if memindex.reconcile(mem): memindex.short(mem)
        return
    p = os.path.join(mem, "MEMORY.md")   # 옛 형식 폴더: MEMORY.md 가 전체 목록이다
    if os.path.islink(p): return
    files = [n for n in os.listdir(mem) if n.endswith(".md") and n != "MEMORY.md" and not n.startswith(".")]
    keep = []
    for l in _lines(_read(p)):
        m = memindex.POINTER.match(l)
        if not m or m.group(1) in files: keep.append(l)
    text = "\n".join(keep)
    for n in sorted(files):
        if "(%s)" % n in text: continue
        meta, _ = _mem_parse(_mem_raw(os.path.join(mem, n)) or b"")
        keep.append("- [%s](%s) — %s" % ((meta["name"] or n[:-3]).replace("[", "(").replace("]", ")"), n, meta["description"][:90]))
    _write(p, "\n".join(keep) + "\n")


def sweep_mem(own, mem, r, owned):
    """기억 하나는 한 곳에만 둔다. 돌려주는 값은 {"기억": 옮긴 수, "겹친 기억": 뺀 사본 수}.
    - 회사 소속이고 회사에 없으면 옮긴다. 보조 태그가 개인 태그면 섞인 기억이라 개인에 둔다.
    - 회사에 같은 이름이 있으면: 회사 것이 더 새것이면 개인 사본을 뺀다. 개인 것이 더 새것이면 본문이 같을 때는 머리말까지 개인 것으로 바꾸고,
      다를 때는 `<이름>-2` 로 넘겨 회사 새벽 정리가 합친다(섞인 기억이면 넘기지 않고 둔다).
    - 개인 소속인데 회사에 본문이 같은 사본이 있고 회사의 `me--` 사본도 있으면, 회사 쪽 사본을 뺀다.
    빼는 파일은 먼저 그 칸 data/backups 에 남긴다. 회사에 쓴 뒤에 개인에서 지운다(중간에 멈춰도 잃지 않는다)."""
    cm, cd = r["mem"], r["data"]
    if not owned or not os.path.isdir(cm) or os.path.islink(cm) or os.path.realpath(cm) == os.path.realpath(mem): return {}
    mine = {t for t, _, _ in read_projects(os.path.join(own, "projects.txt"))}
    room = _index_room(cm)
    taken = set()
    put, over, gone, cgone = [], [], [], []   # 새로 쓸 것·회사 것을 바꿀 것 (이름, 내용, 수정 시각), 개인에서 뺄 이름, 회사에서 뺄 이름
    for n in _mem_names(mem):
        raw = _mem_raw(os.path.join(mem, n))
        if raw is None: continue
        meta, body = _mem_parse(raw)
        there = os.path.join(cm, n)
        craw = _mem_raw(there)
        if craw is None and os.path.lexists(there): continue
        mt = os.lstat(os.path.join(mem, n)).st_mtime
        if not mem_owned(meta, owned):
            if craw is not None and _mem_parse(craw)[1].strip() == body.strip() and _mem_raw(os.path.join(cm, "me--" + n)) is not None: cgone.append(n)
            continue
        mixed = any(t in mine for t in meta["tags"])
        if craw is not None:
            same = _mem_parse(craw)[1].strip() == body.strip()
            if os.lstat(there).st_mtime >= mt or raw == craw or (same and mixed): gone.append(n); continue
            if mixed: continue
            if same: over.append((n, raw, mt)); gone.append(n); continue
            stems = ["%s-%d" % (n[:-3], i) for i in range(2, 10)]
            if any(_mem_parse(_mem_raw(os.path.join(cm, x + ".md")) or b"")[1].strip() == body.strip() for x in stems): gone.append(n); continue   # 앞선 실행이 쓰고 멈췄다
            stem = next((x for x in stems if x + ".md" not in taken and not os.path.lexists(os.path.join(cm, x + ".md")) and not os.path.lexists(os.path.join(mem, x + ".md"))), None)
            if stem is None or room <= 0: continue
            taken.add(stem + ".md")
            put.append((stem + ".md", _rename_raw(raw, stem), mt)); gone.append(n); room -= 1
            continue
        if mixed or room <= 0 or n in taken: continue
        taken.add(n)
        put.append((n, raw, mt)); gone.append(n); room -= 1
    if not gone and not cgone: return {}
    if gone: _backup_mem(own, mem, gone)
    if cgone or over: _backup_mem(cd, cm, cgone + [x[0] for x in over])
    for n, raw, mt in put + over: _put_mem(os.path.join(cm, n), raw, mt)
    for n in gone: os.unlink(os.path.join(mem, n))
    for n in cgone: os.unlink(os.path.join(cm, n))
    if cgone: _unlink_index(cm, set(cgone))
    if put or cgone: _fix_index(cm)
    if gone: _unlink_index(mem, set(gone)); _fix_index(mem)
    out = {}
    if put: out["기억"] = len(put)
    dup = len(gone) - len(put) + len(cgone)
    if dup: out["겹친 기억"] = dup
    return out


def _backup_mem(data, mem, names):
    bd = os.path.join(data, "backups")
    os.makedirs(bd, mode=0o700, exist_ok=True)
    base = os.path.join(bd, "space-move-memory-%s" % time.strftime("%Y%m%d-%H%M%S"))
    out, i = base + ".tgz", 2
    while os.path.lexists(out): out, i = "%s-%d.tgz" % (base, i), i + 1
    with tarfile.open(out, "w:gz") as t:
        for n in names: t.add(os.path.join(mem, n), arcname="memory/" + n)
    os.chmod(out, 0o600)


def sweep(own, mem, only=None, mem_only=False):
    out = []
    for r in spaces.reads():
        if only and r["slug"] != only: continue
        owned = {t for t in owned_tags(own, r) if TAG_RE.match(t)}
        if not owned: continue
        n = {} if mem_only else sweep_one(own, mem, r, owned)
        n.update(sweep_mem(own, mem, r, owned))
        if n: out.append("%s: %s" % (r["slug"], ", ".join("%s %d" % kv for kv in n.items())))
    return out


def adopt(own, mem, slug, tags):
    r = next((x for x in spaces.reads() if x["slug"] == slug), None)
    if r is None: raise ValueError("active 회사가 아님: " + slug)
    tags = [t for t in tags if TAG_RE.match(t)]
    if not tags: raise ValueError("태그 없음")
    reg = os.path.join(own, "projects.txt")
    keep, move = _split_file(reg, 0, set(tags))
    _backup(own, [reg], "registry")
    creg = os.path.join(r["data"], "projects.txt")
    cur = _lines(_read(creg))
    ckeys = {tuple(l.split("|")[:2]) for l in cur}
    add = [l for l in move if tuple(l.split("|")[:2]) not in ckeys]
    for t in tags:   # 레지스트리에 줄이 하나도 없던 태그도 소속을 남긴다(`<태그>|misc|기타`)
        if not any(_top(l.split("|")[0]) == t for l in cur + add): add.append("%s|misc|기타" % t)
    if add: _write(creg, "\n".join(cur + add) + "\n")
    if move: _write(reg, "".join(l + "\n" for l in keep))
    return ["%s: 프로젝트 %d" % (slug, len(move))] + sweep(own, mem, slug)


def main(argv):
    if os.environ.get("MARU_SPACE", "") not in ("", "me"):
        print("거부: 개인 칸에서만 돈다"); return 1
    try:
        if len(argv) == 4 and argv[1] == "sweep":
            out = sweep(argv[2], argv[3])
        elif len(argv) == 4 and argv[1] == "sweep-mem":
            out = sweep(argv[2], argv[3], mem_only=True)
        elif len(argv) >= 6 and argv[1] == "adopt":
            out = adopt(argv[2], argv[3], argv[4], argv[5:])
        else:
            print("사용법: space_move.py sweep|sweep-mem <data> <mem> | adopt <data> <mem> <slug> <태그>..."); return 1
    except (OSError, ValueError) as e:
        print("거부: %s" % e); return 1
    print("ok " + ("; ".join(out) if out else "옮길 것 없음"))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
