# @MX:NOTE 본 세션이 자동으로 싣는 MEMORY.md 를 60줄 안쪽으로 만든다. 전체 목록은 INDEX.txt
# @MX:SPEC docs/specs/memory-loop.md
"""기억 폴더의 색인 두 파일을 다룬다. 표준 라이브러리만 쓴다.

  INDEX.txt  전체 목록. 옛 MEMORY.md 의 역할(파일마다 한 줄 포인터)이며 회고·새벽 정리의 모델이 고친다. *.md 가 아니라서 앱 기억 화면과 파일 수 세기에 잡히지 않는다.
  MEMORY.md  코드가 만든다. 상시 핵심(load: always)과 maru 범위 줄만 담는다. Claude Code 가 본 세션 시작에 자동으로 싣는다.

명령:
  memindex.py prepare <기억 폴더>  INDEX.txt 가 없으면 지금의 MEMORY.md 를 복사해 만든다(모델 호출 앞)
  memindex.py reconcile <기억 폴더>  세션이 직접 만들거나 지운 기억 파일을 INDEX.txt 에 맞춘다(사전 검사 앞, 모델 없음)
  memindex.py short   <기억 폴더>  MEMORY.md 를 다시 만든다(모델 호출 뒤, 검사 앞). 머리말에 load 가 하나도 없는 옛 폴더면 건드리지 않는다
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from textclean import neutralize_body, defang_angle  # noqa: E402
import recall  # noqa: E402
import startmem  # noqa: E402

MAIN_TAG = "maru"
MAX_LINES = 58
MAX_CHARS = 3200
ALWAYS_DESC = 70
SCOPE_DESC = 45
TITLE_CHARS = 24
HEAD = "# 마루 기억 — 자동 생성. 직접 고치지 않는다(전체 목록은 INDEX.txt, 찾기는 `maru recall <말>`)"


def generated(path):
    """코드가 만든 MEMORY.md 인가(첫 줄 표지)."""
    try:
        with open(path, encoding="utf-8") as f: return f.readline().startswith(HEAD[:12])
    except OSError:
        return False


def prepare(mem):
    """모델 호출 앞. 머리말에 load 가 있는 폴더만 다룬다(옛 형식 폴더는 MEMORY.md 가 전체 목록 그대로).
    INDEX.txt 가 없으면 지금의 MEMORY.md 로 만들고, 곧바로 MEMORY.md 를 줄여 표지를 붙인다."""
    idx, old = os.path.join(mem, "INDEX.txt"), os.path.join(mem, "MEMORY.md")
    if os.path.lexists(idx) or not os.path.isfile(old) or os.path.islink(old) or render_short(mem) is None: return False
    with open(old, "rb") as f: data = f.read()
    tmp = idx + ".tmp"
    with open(tmp, "wb") as f: f.write(data)
    os.replace(tmp, idx)
    short(mem)
    return True


def render_short(mem):
    ents = startmem.load_entries(mem, "0000-00-00")
    if ents is None: return None
    always = sorted((e for e in ents if e["load"] == "always"), key=lambda e: -e["mtime"])
    main = []
    for e in ents:
        if e["load"] == "always": continue
        k, _, v = e["scope"].partition(":")
        if (k == "tag" and v == MAIN_TAG) or (k == "project" and v.partition("/")[0] == MAIN_TAG):
            if e["type"] == "feedback" or e["load"] == "scope": main.append(e)
    main.sort(key=lambda e: (0 if e["type"] == "feedback" else 1, -e["mtime"]))
    lines = [HEAD]
    used = len(HEAD) + 1

    def add(sec, group, dlen):
        nonlocal used
        rows = []
        for e in group:
            ti = defang_angle(neutralize_body(e["title_ko"]))[:TITLE_CHARS].replace("]", ")").replace("[", "(")
            rows.append("- [%s](%s) — %s" % (ti, e["file"], defang_angle(e["desc"])[:dlen]))
        if not rows: return
        head = "## " + sec
        out = [head]
        for r in rows:
            if len(lines) + len(out) + 1 > MAX_LINES or used + sum(len(x) + 1 for x in out) + len(r) + 1 > MAX_CHARS: break
            out.append(r)
        if len(out) > 1:
            lines.extend(out); used += sum(len(x) + 1 for x in out)

    add("상시 핵심", always[:15], ALWAYS_DESC)
    add(MAIN_TAG, main, SCOPE_DESC)
    return "\n".join(lines) + "\n"


def md_files(mem):
    return sorted(n for n in os.listdir(mem) if n.endswith(".md") and n != "MEMORY.md" and not n.startswith("."))


def rebuild_index(mem, idx):
    """INDEX.txt 를 기억 파일들로 다시 만든다. 이미 INDEX.txt 에 있던 줄은 그대로 두고, 빠진 파일은 머리말에서 한 줄을 만들어 더한다."""
    try:
        with open(idx, encoding="utf-8") as f: old = f.read().split("\n")
    except OSError:
        old = []
    ents = {e["file"]: e for e in (startmem.load_entries(mem, "0000-00-00") or [])}
    while old and old[-1] == "": old.pop()
    files = md_files(mem)
    fset, seen, out = set(files), set(), []
    # 있던 줄은 순서와 제목(## 태그) 줄까지 그대로 두고, 없는 파일을 가리키는 줄과 같은 파일의 두 번째 줄만 뺀다
    for l in old:
        ref = re.search(r"\(([^()/]+\.md)\)", l)
        if ref is None:
            out.append(l)
            continue
        n = ref.group(1)
        if n in fset and n not in seen: out.append(l); seen.add(n)
    for n in files:
        if n in seen: continue
        e = ents.get(n)
        ti = defang_angle(e["title_ko"])[:TITLE_CHARS].replace("]", ")").replace("[", "(") if e else n[:-3]
        out.append("- [%s](%s) — %s" % (ti, n, defang_angle(e["desc"])[:SCOPE_DESC * 2] if e else n[:-3]))
    tmp = idx + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f: f.write("\n".join(out) + "\n")
    os.replace(tmp, idx)


def short(mem):
    """MEMORY.md 를 줄여 쓴다. 표지 없는 MEMORY.md 가 있으면(모델이 옛 방식으로 전체 목록을 거기에 썼다) 그것을 INDEX.txt 로 삼는다."""
    text = render_short(mem)
    if text is None: return False
    p = os.path.join(mem, "MEMORY.md")
    if os.path.islink(p): return False
    idx = os.path.join(mem, "INDEX.txt")
    if os.path.isfile(p) and not generated(p) and os.path.isfile(idx) and not os.path.islink(idx):
        with open(p, "rb") as f: data = f.read()
        # 표지 없는 MEMORY.md 가 기억 파일을 모두 가리키는 전체 목록일 때만 INDEX.txt 로 삼는다. 짧은 목록(세션이나 자동 기억이 다시 쓴 것)이면
        # INDEX.txt 를 덮어쓰지 않고 기억 파일들로 다시 만든다.
        text_old = data.decode("utf-8", "replace")
        if all("(%s)" % n in text_old for n in md_files(mem)):
            with open(idx + ".tmp", "wb") as f: f.write(data)
            os.replace(idx + ".tmp", idx)
    if os.path.isfile(idx) and not os.path.islink(idx):
        rebuild_index(mem, idx)   # 모델이 새 기억 파일을 INDEX.txt 에 적지 않았어도 회고 검사가 실패하지 않게 늘 채운다
    try:
        with open(p, encoding="utf-8") as f:
            if f.read() == text: return True
    except OSError:
        pass
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f: f.write(text)
    os.replace(tmp, p)
    return True


INDEX_MAX_LINES, INDEX_MAX_BYTES = 200, 25600   # lib.sh mem_validate 의 상한과 같다
POINTER = re.compile(r"^\s*- \[[^\]]*\]\(([^()/]+\.md)\)")


def reconcile(mem):
    """세션이 기억 파일을 직접 만들거나 지워 전체 목록(INDEX.txt)과 어긋났으면 맞춘다(모델 호출 없음, 회고·고치기의 사전 검사 앞).
    가장 작게 고친다: 다른 줄(제목·산문·같은 파일의 둘째 줄)은 손대지 않고, 빠진 파일은 끝에 한 줄씩 더하고,
    `- [제목](없는.md)` 꼴 포인터 줄만 뺀다. 더하면 상한(줄 수·바이트)을 넘는 파일은 더하지 않는다(사전 검사가 까닭을 낸다).
    INDEX.txt 가 없거나 링크면 아무것도 하지 않는다(옛 형식 폴더). 바뀐 것을 'add|drop|skip-cap <파일>' 줄로 낸다."""
    idx = os.path.join(mem, "INDEX.txt")
    if not os.path.isfile(idx) or os.path.islink(idx): return []
    with open(idx, encoding="utf-8") as f: lines = f.read().split("\n")
    while lines and lines[-1] == "": lines.pop()
    files = md_files(mem); fset = set(files)
    changes, out = [], []
    for l in lines:
        m = POINTER.match(l)
        if m and m.group(1) not in fset: changes.append("drop " + m.group(1)); continue
        out.append(l)
    text = "\n".join(out)
    ents = None
    for n in files:
        if "(%s)" % n in text: continue
        if ents is None: ents = {e["file"]: e for e in (startmem.load_entries(mem, "0000-00-00") or [])}
        e = ents.get(n)
        ti = defang_angle(e["title_ko"])[:TITLE_CHARS].replace("]", ")").replace("[", "(") if e else n[:-3]
        line = "- [%s](%s) — %s" % (ti, n, defang_angle(e["desc"])[:SCOPE_DESC * 2] if e else n[:-3])
        if len(out) + 1 > INDEX_MAX_LINES or len(("\n".join(out + [line]) + "\n").encode("utf-8")) > INDEX_MAX_BYTES:
            changes.append("skip-cap " + n); continue
        out.append(line); text += "\n" + line; changes.append("add " + n)
    if any(not c.startswith("skip-cap ") for c in changes):
        tmp = idx + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f: f.write("\n".join(out) + "\n")
        os.replace(tmp, idx)
    return changes


def main(argv):
    try:
        if len(argv) == 3 and argv[1] == "prepare": prepare(argv[2]); return 0
        if len(argv) == 3 and argv[1] == "short": short(argv[2]); return 0
        if len(argv) == 3 and argv[1] == "reconcile":
            for c in reconcile(argv[2]): print(c)
            return 0
    except Exception as e:
        print("memindex: " + type(e).__name__ + ": " + str(e)[:100], file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
