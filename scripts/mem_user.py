#!/usr/bin/env python3
# @MX:NOTE 프로젝트의 메모리 창에서 사용자가 직접 고치거나 지운 기억 하나를 파일에 쓴다. 모델 호출 없음
# @MX:SPEC docs/specs/projects.md
"""사용: mem_user.py set|drop <기억 폴더> <파일.md> <색인 이름> <YYYY-MM-DD>   (stdin = {"hash","desc","body"} JSON)
mem-edit.sh 가 잠금·스냅샷 안에서 부른다. 종료 코드: 0 고침 / 3 입력 거부 / 4 그새 파일이 바뀜 / 5 머리말을 고칠 수 없음 / 6 비밀값처럼 보임
"""
import hashlib, json, os, re, sys

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import memmeta

BODY_MAX, DESC_MAX, HOOK_MAX = 20000, 240, 30
BAD = re.compile("[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]")
# 흔한 키 모양만 본다: textclean.looks_secret 은 긴 주소와 경로도 잡아서 사용자가 쓴 글에는 맞지 않는다
SECRET = re.compile(r"(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|xox[abeprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY")
PLAIN = re.compile(r"[^\s\-?:,\[\]{}#&*!|>'\"%@`]")   # 따옴표 없이 시작해도 되는 첫 글자


def scalar(s):
    """머리말 한 줄 값. 그대로 쓰면 다르게 읽히는 글만 따옴표로 감싼다."""
    if PLAIN.match(s) and ": " not in s and " #" not in s and not s.endswith(":"): return s
    return "'" + s.replace("'", "''") + "'" if '"' in s or "\\" in s else '"' + s + '"'


def set_key(lines, key, val):
    """metadata 의 `  키: 값` 을 바꾸거나 더한다. metadata 가 없으면 만든다. 값이 None 이면 그 줄을 뺀다."""
    close = memmeta._frontmatter_span(lines)
    span = memmeta._meta_span(lines, close)
    if span is None:
        if val is not None: lines[close:close] = ["metadata:", "  %s: %s" % (key, val)]
        return
    at = [k for k in range(span[0], span[1]) if memmeta._key_of(lines[k])[0] == key]
    for k in reversed(at): del lines[k]
    if val is not None: lines.insert(at[0] if at else span[1] - len(at), "  %s: %s" % (key, val))


def main(argv):
    if len(argv) != 6 or argv[1] not in ("set", "drop"): return 3
    mode, mem, name, idx, today = argv[1:6]
    try: o = json.loads(sys.stdin.buffer.read(1 << 20).decode("utf-8"))
    except (ValueError, UnicodeDecodeError): return 3
    if not isinstance(o, dict): return 3
    path = os.path.join(mem, name)
    with open(path, "rb") as f: raw = f.read()
    if hashlib.sha256(raw).hexdigest() != o.get("hash"): return 4
    try: text = raw.decode("utf-8")
    except UnicodeDecodeError: return 5
    lines = text.replace("\r\n", "\n").split("\n")
    close = memmeta._frontmatter_span(lines)
    if close is None: return 5
    hook = None
    if mode == "drop":
        set_key(lines, "status", "deprecated")
    else:
        body, desc = o.get("body"), o.get("desc")
        if not isinstance(body, str) or not (desc is None or isinstance(desc, str)): return 3
        body = BAD.sub("", body.replace("\r\n", "\n").replace("\r", "\n")).strip("\n").rstrip()
        if not body.strip() or len(body) > BODY_MAX: return 3
        if desc is not None:
            desc = " ".join(BAD.sub(" ", desc).split())
            if not desc or len(desc) > DESC_MAX: return 3
        if SECRET.search(body) or SECRET.search(desc or ""): return 6
        gap = close + 1 < len(lines) and lines[close + 1] == ""   # 머리말 뒤 빈 줄은 있던 대로 둔다
        lines[close + 1:] = ([""] if gap else []) + body.split("\n") + [""]
        if desc is not None:
            at = [k for k in range(1, close) if re.match(r"description:", lines[k])]
            keep = [k for k in range(1, close) if not re.match(r"(description:|  description_(ko|en):)", lines[k])]
            if at:   # 여러 줄로 접힌 설명이면 이어지는 줄까지 바꾼다
                k = at[0] + 1
                while k < close and lines[k][:1] in (" ", "\t"): keep = [x for x in keep if x != k]; k += 1
            head = [lines[k] for k in keep]
            pos = next((i for i, l in enumerate(head) if l.startswith("name:")), -1) + 1
            lines[1:close] = head[:pos] + ["description: " + scalar(desc)] + head[pos:]
            hook = desc if len(desc) <= HOOK_MAX else desc[:HOOK_MAX - 1].rstrip() + "…"
        set_key(lines, "verified", "user@" + today)
        set_key(lines, "stale_after", None)   # 사용자가 지금 확인했다: 옛 기한은 뜻이 없다
    out = "\n".join(lines)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="") as f: f.write(out)
    os.replace(tmp, path)
    if hook is not None:
        ip = os.path.join(mem, idx)
        with open(ip, encoding="utf-8", newline="") as f: rows = f.read().split("\n")
        key = "(" + name + ")"
        rows = [l[:l.index(key) + len(key)] + " — " + hook if key in l else l for l in rows]
        with open(ip + ".tmp", "w", encoding="utf-8", newline="") as f: f.write("\n".join(rows))
        os.replace(ip + ".tmp", ip)
    return 0


if __name__ == "__main__":
    try: sys.exit(main(sys.argv))
    except OSError as e:
        print("mem_user 오류: %s" % e, file=sys.stderr); sys.exit(2)
