# @MX:NOTE 기억 수신함(data/state/inbox.txt): maru remember 가 한 줄씩 쌓고, 회고가 기억 파일로 옮긴 뒤 비운다
# @MX:SPEC docs/specs/memory-loop.md
"""기억 수신함. 표준 라이브러리만 쓴다.

줄 형식(확정): `[@태그[/슬러그] ]문장`. 문장은 300자 이하 한 줄이다. 태그가 없으면 범위는 global 이다.
검색기(recall.py)가 이 형식을 읽는다. 회고가 수신함 줄을 기억 파일로 옮긴 뒤 옮긴 줄을 inbox-done.txt 로 보낸다.

  inbox.py add <data> <범위> <<< 문장   `태그`, `태그/슬러그` 또는 `-`(전역). 성공하면 저장한 줄을 낸다
  inbox.py list <data> [최대 줄 수]      아직 옮기지 않은 줄(앞에서부터)
  inbox.py ids <data> [최대 줄 수]       list 와 같은 줄의 원문 해시(sha1) 목록
  inbox.py done <data> <줄 목록 파일>    목록에 있는 줄(원문 또는 ids 의 해시)을 수신함에서 빼 inbox-done.txt 로 옮긴다
  inbox.py drop <data> <범위> <<< 문장  사용자가 「기억하지 마」라고 한 줄을 수신함에서 지운다(add 와 같은 꼴로 맞춘다).
                                        없으면 3 을 낸다(이미 회고가 기억 파일로 옮겼을 수 있다)
"""
import hashlib
import os
import re
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from textclean import has_bad, looks_secret, valid_tag, valid_slug, neutralize_body, strip_bad, TAG_CHARS, SLUG_CHARS  # noqa: E402

LINE_MAX = 300
BOX_MAX_LINES = 200
LINE_RE = re.compile(r"^(?:@([" + TAG_CHARS + r"]{1,12})(?:/([" + SLUG_CHARS + r"]{1,24}))? )?(.{1,300})$")


def _paths(data):
    st = os.path.join(data, "state")
    return os.path.join(st, "inbox.txt"), os.path.join(st, "inbox-done.txt")


def _read(path):
    try:
        if os.path.islink(path) or not os.path.isfile(path): return []
        with open(path, "rb") as f: raw = f.read(262144)
        return [l for l in raw.decode("utf-8", "replace").split("\n") if l.strip()]
    except OSError:
        return []


def format_line(scope, text):
    """검사를 통과하면 (줄, ''), 아니면 (None, 사유)."""
    text = (text or "").strip()
    if not text: return None, "문장이 비었습니다"
    if "\n" in text or "\r" in text: return None, "문장은 한 줄이어야 합니다"
    if has_bad(text): return None, "제어 문자가 있습니다"
    if len(text) > LINE_MAX: return None, "%d자 이하여야 합니다(%d자)" % (LINE_MAX, len(text))
    if looks_secret(text): return None, "비밀값처럼 보이는 글은 적지 않습니다"
    prefix = ""
    if scope and scope != "-":
        tag, _, slug = scope.partition("/")
        if not valid_tag(tag) or len(tag) > 12: return None, "태그 형식이 틀렸습니다"
        if slug and (not valid_slug(slug) or len(slug) > 24): return None, "슬러그 형식이 틀렸습니다"
        prefix = "@" + scope + " "
    if text.startswith("@") and not prefix: return None, "범위는 첫 인자로 줍니다(문장은 @ 로 시작하지 않습니다)"
    return prefix + text, ""


def cmd_add(data, scope, text):
    line, why = format_line(scope, text)
    if line is None:
        print("remember: " + why, file=sys.stderr); return 2
    box, done = _paths(data)
    os.makedirs(os.path.dirname(box), exist_ok=True)
    if os.path.islink(box): print("remember: 수신함이 심볼릭 링크입니다", file=sys.stderr); return 2
    cur = _read(box)
    if line in cur:
        print(line); return 0
    if len(cur) >= BOX_MAX_LINES:
        print("remember: 수신함이 가득 찼습니다(%d줄). 회고가 비운 뒤 다시 적습니다" % BOX_MAX_LINES, file=sys.stderr); return 3
    with open(box, "a", encoding="utf-8") as f: f.write(line + "\n")
    print(line)
    return 0


def shown(data, line):
    """메모리를 따로 두는 프로젝트의 줄은 그 프로젝트의 대화만, 그 밖의 줄은 다른 대화만 본다(project-memory)."""
    import rooms
    m = LINE_RE.match(line)
    return rooms.visible(data, rooms.row_key(m.group(1), m.group(2)))


def valid_lines(data, limit=20):
    """회고에 넘길 줄: 형식이 맞는 것만, 글은 무력화해서."""
    out = []
    for l in _read(_paths(data)[0]):
        l = strip_bad(l.strip())
        if LINE_RE.match(l) and shown(data, l): out.append(l)
        if len(out) >= limit: break
    return out


def cmd_list(data, limit):
    for l in valid_lines(data, limit):
        m = LINE_RE.match(l)
        head = l[: len(l) - len(m.group(3))]
        print((head + neutralize_body(m.group(3))).replace("{{", "{ {").replace("}}", "} }"))
    return 0


def _sha(l):
    return hashlib.sha1(l.encode("utf-8", "replace")).hexdigest()


def cmd_ids(data, limit):
    """회고에 넘긴 줄의 원문 해시(list 와 같은 줄, 같은 순서). done 이 이 해시로 지운다(다듬은 글과 비교하지 않는다)."""
    n = 0
    for l in _read(_paths(data)[0]):
        if LINE_RE.match(strip_bad(l.strip())) and shown(data, strip_bad(l.strip())):
            print(_sha(l)); n += 1
        if n >= limit: break
    return 0


def cmd_done(data, listfile):
    box, done = _paths(data)
    take = set(_read(listfile))
    if not take: return 0
    cur = _read(box)
    def hit(l): return l in take or _sha(l) in take
    keep = [l for l in cur if not hit(l)]
    moved = [l for l in cur if hit(l)]
    if not moved: return 0
    with open(done, "a", encoding="utf-8") as f: f.write("\n".join(moved) + "\n")
    tmp = box + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f: f.write("".join(l + "\n" for l in keep))
    os.replace(tmp, box)
    return 0


def cmd_drop(data, scope, text):
    """add 와 같은 규칙으로 줄을 만들어, 수신함에서 같은 줄을 지운다. 회고로 넘기지 않으므로 inbox-done.txt 로 옮기지 않는다."""
    line, why = format_line(scope, text)
    if line is None:
        print("remember --undo: " + why, file=sys.stderr); return 2
    box, _ = _paths(data)
    if os.path.islink(box): print("remember --undo: 수신함이 심볼릭 링크입니다", file=sys.stderr); return 2
    cur = _read(box)
    keep = [l for l in cur if l.strip() != line]
    if len(keep) == len(cur):
        print("remember --undo: 수신함에 없습니다(이미 기억 파일로 옮겨졌을 수 있습니다)", file=sys.stderr); return 3
    fd, tmp = tempfile.mkstemp(prefix=".inbox-", dir=os.path.dirname(box))  # 새 파일만 만든다(미리 놓인 링크를 따라가지 않는다)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f: f.write("".join(l + "\n" for l in keep))
        os.replace(tmp, box)
    except OSError:
        try: os.unlink(tmp)
        except OSError: pass
        raise
    print(line)
    return 0


def with_mirror(op, data, scope, text):
    """개인 칸에서 회사 소속 태그(spaces.owner)가 붙은 줄은 그 회사 수신함이 원본이라 그쪽에만 적는다(회사 회고가 그 회사 기억으로 옮긴다).
    소속을 판정 못 하면(개인에도 있는 태그, 둘 이상 회사, 태그 없음) 개인에만. 지우기(--undo)는 회사 쪽에서 먼저 찾고 없으면 개인에서(옛 사본)."""
    fn = cmd_add if op == "add" else cmd_drop
    r = None
    try:
        import spaces
        r = spaces.owner(data, scope)
    except Exception:
        r = None
    if r is None: return fn(data, scope, text)
    if op == "add":
        try: return fn(r["data"], scope, text)
        except OSError: return fn(data, scope, text)   # 회사 폴더에 못 쓰면 잃지 않게 개인에
    try:
        import contextlib, io
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()): rc = fn(r["data"], scope, text)
    except OSError:
        rc = 1
    if rc == 0:
        return 0
    return fn(data, scope, text)


def main(argv):
    try:
        if len(argv) == 4 and argv[1] in ("add", "drop") and os.environ.get("MARU_SPACE", "") in ("", "me"):
            return with_mirror(argv[1], argv[2], argv[3], sys.stdin.read(4096))
        if len(argv) == 4 and argv[1] == "add": return cmd_add(argv[2], argv[3], sys.stdin.read(4096))
        if len(argv) in (3, 4) and argv[1] == "list": return cmd_list(argv[2], int(argv[3]) if len(argv) == 4 else 20)
        if len(argv) in (3, 4) and argv[1] == "ids": return cmd_ids(argv[2], int(argv[3]) if len(argv) == 4 else 20)
        if len(argv) == 4 and argv[1] == "done": return cmd_done(argv[2], argv[3])
        if len(argv) == 4 and argv[1] == "drop": return cmd_drop(argv[2], argv[3], sys.stdin.read(4096))
    except (OSError, ValueError) as e:
        print("inbox 오류: %s" % e, file=sys.stderr); return 2
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
