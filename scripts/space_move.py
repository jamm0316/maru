#!/usr/bin/env python3
# @MX:NOTE 칸 옮기기: 개인 data·기억에 남은 회사 소속 줄을 그 회사 원본으로 옮긴다(소속과 원본, docs/specs/spaces.md)
# @MX:SPEC docs/specs/spaces.md
"""개인 칸(MARU_SPACE 가 비었거나 me)에서만 돈다. 잠금(개인·회사 state/lock.d)은 호출 쪽(lib.sh space_move)이 쥔다.

  adopt <개인 data> <개인 기억> <회사 slug> <태그>...   그 태그들의 프로젝트 줄을 회사 projects.txt 로 옮겨 소속을 정한 뒤 sweep
  sweep <개인 data> <개인 기억>                         회사 레지스트리에만 있는 태그(spaces.owner)의 할 일·완료 표시·프로젝트 상태·설계 문서·수신함·일지 줄을 회사로 옮긴다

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
import spaces  # noqa: E402
from textclean import read_projects, title_key  # noqa: E402

TAG_RE = re.compile(r"^[0-9A-Za-z가-힣-]{1,12}$")
JLINE_RE = re.compile(r"^- \[[^\]]{1,8}\] \([0-9]{1,2}\) @([0-9A-Za-z가-힣-]{1,12})(?:/[0-9a-z가-힣-]{1,24})? ")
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
    return {t for t, _, _ in read_projects(os.path.join(r["data"], "projects.txt"))} - mine


def sweep_one(own, mem, r, owned):
    cd, cm = r["data"], r["mem"]
    n = {}
    jfiles = _journal_files(mem)
    pfiles = [os.path.join(own, x) for x in ("todos.txt", "suggestions.txt", "todo-done.txt", "todo-src.txt", "project-state.json", os.path.join("state", "inbox.txt"))]
    pdirs = [os.path.join(own, "projects", t) for t in sorted(owned)]
    _backup(own, pfiles + pdirs, "personal")
    # 일지는 기억 폴더 안에 backups 를 만들지 않고 개인 data/backups 에 따로 남긴다
    if jfiles:
        bd = os.path.join(own, "backups"); os.makedirs(bd, mode=0o700, exist_ok=True)
        jb = os.path.join(bd, "space-move-journal-%s.tgz" % time.strftime("%Y%m%d-%H%M%S"))
        with tarfile.open(jb, "w:gz") as t:
            for f in jfiles: t.add(f, arcname=os.path.relpath(f, mem))
        os.chmod(jb, 0o600)
    _backup(cd, [os.path.join(cd, x) for x in ("todos.txt", "suggestions.txt", "todo-done.txt", "project-state.json", os.path.join("state", "inbox.txt"))], "company")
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


def sweep(own, mem, only=None):
    out = []
    for r in spaces.reads():
        if only and r["slug"] != only: continue
        owned = {t for t in owned_tags(own, r) if TAG_RE.match(t)}
        if not owned: continue
        n = sweep_one(own, mem, r, owned)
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
        elif len(argv) >= 6 and argv[1] == "adopt":
            out = adopt(argv[2], argv[3], argv[4], argv[5:])
        else:
            print("사용법: space_move.py sweep <data> <mem> | adopt <data> <mem> <slug> <태그>..."); return 1
    except (OSError, ValueError) as e:
        print("거부: %s" % e); return 1
    print("ok " + ("; ".join(out) if out else "옮길 것 없음"))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
