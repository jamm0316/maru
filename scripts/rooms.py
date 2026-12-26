#!/usr/bin/env python3
# @MX:NOTE 「전체 메모리 사용」을 끈 프로젝트: 메모리를 따로 두는 폴더, 어느 대화가 거기 속하는지, 다른 대화에 숨길 것
# @MX:SPEC docs/specs/project-memory.md
"""끈 프로젝트의 기억·일지는 <data>/rooms/<열쇠 해시 12자>/memory 에만 있다. 그 대화는 그 폴더만, 다른 대화는 전체 기억만 읽고 쓴다.

  rooms.py env <data> <대화 id> <MARU_PROJECT>        이 대화가 쓸 `<키>\\t<기억 폴더>` 한 줄. 프로젝트에서 뺀 대화면 `-`. 바꿀 것이 없으면 빈 글
  rooms.py keep-todos <data> <파일>                   새벽 정리의 통째 교체 앞: 끈 프로젝트의 할 일을 파일에 적어 둔다(모델은 보지 못했다)
  rooms.py pin <stage 폴더>                           회고가 낸 할 일·결정 후보를 MARU_ROOM 의 것으로 고정한다
  rooms.py drift <data> <전체 기억 폴더>              설정과 실제 자리가 어긋난 프로젝트를 `off|on <키>` 로 한 줄씩 낸다
  rooms.py ensure <data> <키>                         빈 방을 만든다
  rooms.py off|on <data> <전체 기억 폴더> <키>   이미 쌓인 기억·일지 줄을 옮긴다(잠금은 mem-room.sh 가 쥔다). 두 번 해도 결과가 같다
설정: <data>/project-config.json 의 items[<키>].room == true. 파일이 있는데 읽지 못하면 RoomError(섞느니 멈춘다).
환경: 셸(room.sh)이 끈 프로젝트의 대화에 MARU_ROOM=<키> 를 둔다. 파이썬 쪽은 visible() 하나로 거른다.
"""
import hashlib, os, re, sys, time
sys.dont_write_bytecode = True

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import project_rules as PR  # noqa: E402


class RoomError(Exception):
    pass


def current():
    k = os.environ.get("MARU_ROOM", "")
    return k if PR.KEY_RE.match(k) else ""


def keys(data):
    """끈 프로젝트의 키 집합."""
    p = os.path.join(data, "project-config.json")
    if not os.path.lexists(p): return set()
    o = PR.read_json(p)
    if o is None or not isinstance(o.get("items"), dict): raise RoomError("project-config.json")
    return {k for k, v in o["items"].items() if PR.KEY_RE.match(k) and isinstance(v, dict) and v.get("room") is True}


def base_of(data, key):
    return os.path.join(data, "rooms", hashlib.sha256(key.encode("utf-8")).hexdigest()[:12])


def mem_of(data, key):
    return os.path.join(base_of(data, key), "memory")


# @MX:ANCHOR [room-visible] 이 세션이 그 프로젝트(태그/슬러그)의 줄을 봐도 되는가
# @MX:SPEC docs/specs/project-memory.md
def visible(data, key, _cache={}):
    """끈 프로젝트의 대화는 자기 것만, 다른 대화는 끈 프로젝트의 것만 빼고 본다. 설정을 읽지 못하면 아무것도 보이지 않는다.
    key 는 `태그/슬러그`, `태그`(프로젝트의 태그는 만들 때 겹치지 않게 고른다), 빈 글(어디에도 속하지 않음) 가운데 하나다."""
    me = current()
    if me: return _same(key, me)
    if data not in _cache:
        try: _cache[data] = keys(data)
        except RoomError: _cache[data] = None
    return _cache[data] is not None and not any(_same(key, k) for k in _cache[data])


def _same(key, k):
    return key == k or "/" not in key and key == k.partition("/")[0]


def row_key(tag, slug):
    return tag + "/" + slug if slug else tag or ""


def hidden_sids(data):
    """끈 프로젝트의 대화 id 집합(하위 세션 포함). 그 프로젝트의 대화에서는 쓰지 않는다(own_sids)."""
    ks = keys(data)
    return _sids(data, ks) if ks else set()


def own_sids(data, key):
    return _sids(data, {key})


def _sids(data, ks):
    o = PR.read_json(os.path.join(data, "project-sessions.json")) or {}
    rows = {r["sid"]: r.get("key") for r in o.get("rows") or [] if isinstance(r, dict) and isinstance(r.get("sid"), str)}
    out = {s for s, k in rows.items() if k in ks}
    d = os.path.join(data, "state", "project-kids")
    try: names = os.listdir(d)
    except OSError: names = []
    for n in names:
        if n not in rows and PR.kid_key(data, n) in ks: out.add(n)
    return out


def sid_shown(data):
    """대화 기록을 훑는 도구가 쓰는 함수: (대화 id) -> 봐도 되는가."""
    me = current()
    if me:
        mine = own_sids(data, me)
        return lambda s: s in mine
    try: hid = hidden_sids(data)
    except RoomError: return lambda s: False
    return lambda s: s not in hid


def env_line(data, sid, env_project):
    ks = keys(data)
    if not ks: return ""
    k = PR.key_of(data, sid, env_project)
    if k in ks: return "%s\t%s" % (k, mem_of(data, k))
    return "-" if not k and env_project in ks else ""


def enter(data, sid, env_project):
    """훅이 아닌 도구(대화 검색)가 부른다: 이 대화가 끈 프로젝트의 것이면 visible·sid_shown 이 그 프로젝트만 보이게 한다."""
    got = env_line(data, sid, env_project)
    if "\t" in got: os.environ["MARU_ROOM"] = got.split("\t")[0]


def keep_todos(data, out):
    """끈 프로젝트의 할 일 줄(지금 목록에서)을 out 에 적는다. 새벽 정리가 통째로 바꾼 뒤 셸이 더하기로 도로 넣는다. -> 줄 수"""
    ks = keys(data)
    if not ks: return 0
    from todo_cli import load_rows
    rows = []
    for name, tail in (("todos.txt", ""), ("todos-maru.txt", "|maru")):
        for tag, imp, title, prompt, slug in load_rows(os.path.join(data, name)):
            if any(_same(row_key(tag, slug), k) for k in ks): rows.append("%s|%d|%s|%s%s" % (row_key(tag, slug), imp, title, prompt, tail))
    if rows:
        with open(out, "w", encoding="utf-8") as f: f.write("\n".join(rows) + "\n")
    return len(rows)


def pin(stage):
    """끈 프로젝트의 회고·턴 훑기가 낸 할 일과 결정 후보를 그 프로젝트의 것으로 고정한다. 모델이 쓴 태그를 믿으면 다른 대화의 지시문으로 나간다.
    새 일감 등록과 (옛 방식) 추천은 모두가 보는 목록이라 버린다."""
    me = current()
    if not me: return
    for n in ("todos.txt", "decisions.txt"):
        p = os.path.join(stage, n)
        if os.path.islink(p) or not os.path.isfile(p): continue
        with open(p, encoding="utf-8", errors="replace") as f: ls = f.read().split("\n")
        with open(p, "w", encoding="utf-8") as f: f.write("\n".join(me + "|" + l.split("|", 1)[1] if "|" in l else l for l in ls))
    for n in ("projects.txt", "suggestions.txt"):
        p = os.path.join(stage, n)
        if os.path.lexists(p): os.unlink(p)


# ---- 옮기기 ----
JLINE = re.compile(r"^- \[[^\]]{1,8}\] \([0-9]{1,2}\) @([^ ]+) ")
MEM_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,95}\.md$")
HEAD = "# 기억\n"


def ensure(mem):
    """빈 기억 폴더를 회고가 받아들이는 꼴로 만든다."""
    for d in (os.path.dirname(os.path.dirname(mem)), os.path.dirname(mem), mem):
        if os.path.islink(d): raise OSError("link: " + d)
    os.makedirs(mem, mode=0o700, exist_ok=True)
    p = os.path.join(mem, "MEMORY.md")
    if not os.path.lexists(p) and not os.path.lexists(os.path.join(mem, "INDEX.txt")):
        with open(p, "w", encoding="utf-8") as f: f.write(HEAD)
        os.chmod(p, 0o600)


def ensure_room(data, key):
    """빈 방과, 해시만으로는 알 수 없는 열쇠를 적은 `key` 파일."""
    ensure(mem_of(data, key)); p = os.path.join(base_of(data, key), "key")
    if not os.path.lexists(p):
        with open(p, "w", encoding="utf-8") as f: f.write(key + "\n")
        os.chmod(p, 0o600)


def drift(data, mem):
    """설정은 바뀌었는데 자료가 아직 옛 자리에 있는 프로젝트: 옮기다 꺼졌거나, 옛 백업을 되살렸거나, 뒤늦게 다른 대화가 적었다. -> [("off"|"on", 키)]"""
    if not os.path.lexists(os.path.join(data, "project-config.json")): return []
    ks = keys(data); out = [("off", k) for k in sorted(ks) if _has(mem, *_mine(data, k))]
    root = os.path.join(data, "rooms")
    for n in sorted(os.listdir(root)) if os.path.isdir(root) and not os.path.islink(root) else []:
        try:
            with open(os.path.join(root, n, "key"), encoding="utf-8") as f: k = f.read(100).strip()
        except (OSError, UnicodeDecodeError): continue
        if PR.KEY_RE.match(k) and os.path.basename(base_of(data, k)) == n and k not in ks and (_has(mem_of(data, k), lambda me: True, lambda h, l: True) or _stale(mem_of(data, k))): out.append(("on", k))
    return out


def _has(mem, want_mem, want_line):
    import space_move as SM
    if os.path.islink(mem) or not os.path.isdir(mem): return False
    for n in os.listdir(mem):
        if MEM_NAME.match(n) and n != "MEMORY.md":
            raw = SM._mem_raw(os.path.join(mem, n))
            if raw is not None and want_mem(SM._mem_parse(raw)[0]): return True
    for rel in _jfiles(mem):
        head = ""
        for l in (SM._read(os.path.join(mem, "journal", rel)) or "").split("\n"):
            if l.startswith("## "): head = l
            elif l.startswith("- ") and want_line(head, l): return True
    return False


def _stale(mem):
    """색인에 없어진 기억의 줄이 남아 있는가."""
    import space_move as SM
    return any(not os.path.lexists(os.path.join(mem, n)) for f in ("MEMORY.md", "INDEX.txt") for n in re.findall(r"(?m)^- \[[^\]]*\]\(([^()/]+\.md)\)", SM._read(os.path.join(mem, f)) or ""))


def _mine(data, key):
    """이 프로젝트의 기억과 일지 줄을 고르는 함수 둘."""
    sids = {s[:8] for s in own_sids(data, key)}
    def line(head, l):
        m = JLINE.match(l)
        return _same(m.group(1), key) if m else head[-9:-1] in sids   # 태그가 없는 줄은 이 프로젝트의 대화가 적은 것만
    return (lambda me: _owned(me, key)), line


def _fits(src, dst, names):
    """dst 색인에 names 의 줄이 들어가는가. src 색인의 실제 줄 길이로 세고, 줄이 없으면 400바이트로 본다."""
    import memindex
    import recall
    def lines(mem):
        try:
            with open(recall.index_path(mem), "rb") as f: return f.read().split(b"\n")
        except OSError: return []
    size = {}
    for l in lines(src):
        m = re.search(rb"\]\(([^()/]+\.md)\)", l)
        if m: size.setdefault(m.group(1).decode("utf-8", "replace"), len(l) + 1)
    d = lines(dst)
    return len(d) + len(names) <= memindex.INDEX_MAX_LINES - 5 and sum(map(len, d)) + len(d) + sum(size.get(n, 400) for n in names) <= memindex.INDEX_MAX_BYTES


def _owned(meta, key):
    """이 프로젝트의 기억인가: 범위가 프로젝트나 그 태그이거나, 범위가 없고 태그만 있는 것. 어디서나 쓰는 것(global)과 다른 일감의 것은 두고 간다."""
    tag = key.partition("/")[0]
    return meta["scope"] in ("project:" + key, "tag:" + tag) or not meta["scope"] and tag in meta["tags"]


def _move_mem(src, dst, want):
    """want(meta) 인 기억을 dst 에 다 쓴 뒤 src 에서 지운다. 이름이 겹치고 내용이 다르면 `-2` 부터 붙인다. -> 옮긴 수"""
    import space_move as SM
    todo = []
    for n in sorted(os.listdir(src)):
        if not MEM_NAME.match(n) or n == "MEMORY.md": continue
        raw = SM._mem_raw(os.path.join(src, n))
        if raw is not None and want(SM._mem_parse(raw)[0]): todo.append((n, raw))
    if not todo:   # 앞선 실행이 기억을 옮기고 색인을 고치기 전에 멈췄을 수 있다
        SM._fix_index(src); _room_head(src); return 0
    if not _fits(src, dst, [n for n, _ in todo]): raise OSError("full")   # 받는 색인이 꽉 차면 그 회고가 멈춘다
    for n, raw in todo:
        to = n; i = 2
        while True:
            cur = SM._mem_raw(os.path.join(dst, to))
            if cur is None and not os.path.lexists(os.path.join(dst, to)): break
            if cur == raw or cur is not None and to != n and cur == SM._rename_raw(raw, to[:-3]): break   # 앞선 실행이 쓰고 멈췄다
            to = "%s-%d.md" % (n[:-3], i); i += 1
        SM._put_mem(os.path.join(dst, to), raw if to == n else SM._rename_raw(raw, to[:-3]), os.lstat(os.path.join(src, n)).st_mtime)
    SM._fix_index(dst)
    for n, _raw in todo: os.unlink(os.path.join(src, n))
    SM._unlink_index(src, {n for n, _ in todo})
    SM._fix_index(src)
    _room_head(src)
    return len(todo)


def _room_head(mem):
    """기억이 하나도 남지 않으면 색인이 빈 파일이 되어 회고의 검사에 걸린다."""
    for n in ("MEMORY.md", "INDEX.txt"):
        p = os.path.join(mem, n)
        if os.path.isfile(p) and not os.path.islink(p) and not open(p, encoding="utf-8", errors="replace").read().strip():
            with open(p, "w", encoding="utf-8") as f: f.write(HEAD)


def _jfiles(mem):
    jd = os.path.join(mem, "journal")
    for sub in ("", "archive"):
        d = os.path.join(jd, sub)
        if os.path.islink(d) or not os.path.isdir(d): continue
        for n in sorted(os.listdir(d)):
            if re.match(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}\.md$", n): yield os.path.join(sub, n)


def _move_journal(src, dst, want):
    """일지의 줄을 제목(시각·대화)과 함께 같은 날짜 파일로 옮긴다. want(제목 줄, 항목 줄). -> 옮긴 줄 수"""
    import space_move as SM
    n = 0
    for rel in _jfiles(src):
        p = os.path.join(src, "journal", rel); text = SM._read(p) or ""
        keep, move, head, put, left = [], [], "", False, []
        def close():   # 옮기고 나서 줄이 하나도 남지 않은 제목은 함께 뺀다
            if put and head and not left: del keep[keep.index(head, mark):]
        mark = 0
        for l in text.split("\n"):
            if l.startswith("## "):
                close(); mark = len(keep); head, put, left = l, False, []; keep.append(l); continue
            if l.startswith("- ") and want(head, l):
                if not put: move.append(head or "## 00:00 (moved---)"); put = True
                move.append(l); n += 1; continue
            if l.strip() and head: left.append(l)
            keep.append(l)
        close()
        if not move: continue
        q = os.path.join(dst, "journal", rel); old = SM._read(q)
        if old is None: old = "# %s 일지\n" % os.path.basename(rel)[:10]
        SM._write(q, _merge_blocks(old, move))
        SM._write(p, "\n".join(keep))
    return n


def _merge_blocks(old, move):
    """옮긴 블록을 시각 순서에 맞게 끼운다(읽는 쪽이 파일 순서를 새것 순서로 본다). 이미 있는 줄은 다시 쓰지 않는다."""
    def blocks(lines):
        out = [["", []]]
        for l in lines:
            if l.startswith("## "): out.append([l, []])
            else: out[-1][1].append(l)
        return out
    a = blocks(old.rstrip("\n").split("\n")); top = a.pop(0)
    for h, ls in blocks(move)[1:]:
        same = next((b for b in a if b[0] == h), None)
        if same: same[1] = [x for x in same[1] if x.strip()] + [x for x in ls if x not in same[1]]
        else: a.append([h, ls])
    a.sort(key=lambda b: b[0][3:8])
    return "\n".join(top[1] + sum([[h] + ls for h, ls in a], [])) + "\n"


# @MX:ANCHOR [room-move] 스위치를 끄거나 켤 때 이미 쌓인 기억과 일지를 옮긴다
# @MX:SPEC docs/specs/project-memory.md
def move(data, mem, key, to_room):
    """-> (기억 수, 일지 줄 수). 바뀌는 두 폴더를 먼저 data/backups 에 남긴다."""
    room = mem_of(data, key)
    if not to_room and not os.path.isdir(room): return (0, 0)
    ensure_room(data, key)
    if os.path.islink(mem) or not os.path.isdir(mem): raise OSError("memory")
    _backup(data, [("memory", mem), ("room", room)])
    if to_room:
        want, line = _mine(data, key)
        return (_move_mem(mem, room, want), _move_journal(mem, room, line))
    return (_move_mem(room, mem, lambda me: True), _move_journal(room, mem, lambda h, l: True))


def _backup(data, dirs):
    import tarfile
    bd = os.path.join(data, "backups"); os.makedirs(bd, mode=0o700, exist_ok=True)
    old = sorted(n for n in os.listdir(bd) if re.match(r"^mem-room-[0-9-]+\.tgz$", n))
    for n in old[:-9]: os.unlink(os.path.join(bd, n))
    out = os.path.join(bd, "mem-room-%s-%d.tgz" % (time.strftime("%Y%m%d-%H%M%S"), os.getpid()))
    with tarfile.open(out, "w:gz") as t:
        for name, d in dirs: t.add(d, arcname=name)
    os.chmod(out, 0o600)


def main(a):
    try:
        if len(a) == 5 and a[1] == "env" and a[2].startswith("/"):
            s = env_line(a[2], a[3], a[4])
            if "\t" in s: ensure_room(a[2], s.split("\t")[0])   # 초기화로 폴더가 없어졌어도 회고가 멈추지 않게
            if s: print(s)
            return 0
        if len(a) == 4 and a[1] == "keep-todos":
            keep_todos(a[2], a[3]); return 0
        if len(a) == 3 and a[1] == "pin":
            pin(a[2]); return 0
        if len(a) == 4 and a[1] == "drift":
            for m, k in drift(a[2], a[3]): print("%s %s" % (m, k))
            return 0
        if len(a) == 4 and a[1] == "ensure" and PR.KEY_RE.match(a[3]):
            ensure_room(a[2], a[3]); print(mem_of(a[2], a[3])); return 0
        if len(a) == 5 and a[1] in ("off", "on") and PR.KEY_RE.match(a[4]):
            print("%d %d" % move(a[2], a[3], a[4], a[1] == "off")); return 0
    except RoomError as e:
        print("rooms: 설정을 읽지 못함: %s" % e, file=sys.stderr); return 3
    except (OSError, ValueError) as e:
        print("rooms: %s" % e, file=sys.stderr); return 5 if str(e) == "full" else 4
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
