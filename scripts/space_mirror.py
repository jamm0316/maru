# @MX:NOTE 개인 칸의 답·일하는 방식 설정을 회사 claude 폴더로 한 방향 사본으로 맞춘다(원본은 늘 개인, 앱이 sync 때마다 다시 맞춘다)
# @MX:SPEC docs/specs/spaces.md
"""사용법: space_mirror.py <개인claude> <개인data> <회사claude> <회사기억폴더>   (scripts/claude-assets.sh 가 부른다. 표준 라이브러리만 쓴다)

맞추는 것(모두 개인 -> 회사, 개인 쪽은 읽기만 한다):
  1. CLAUDE.md  개인 CLAUDE.md 의 마루 블록 밖 사용자 글 -> 회사 CLAUDE.md 맨 앞 `maru:personal` 블록. 글이 없으면 블록을 지운다.
  2. 스킬·에이전트·명령  개인 skills/<이름>/, agents/*.md, commands/*.md -> 회사 같은 자리. 표식이 있는 사본만 덮고 지운다.
       개인 claude.ai 계정에서 동기화된 스킬도 회사 skills/<이름>/ 으로 옮긴다: 계정에 올린 스킬(plugins/synced/<묶음>/<플러그인>/skills/<이름>/,
       manifest 의 marketplaceKind account_uploads 만)과 skills/synced/<묶음>/<이름>/(기본 스킬 빼고). skip 은 스킬 이름과 플러그인 이름 둘 다 본다.
       회사 세션은 회사 계정의 동기화만 받으므로, 이것이 없으면 voice-profile-evan 같은 개인 계정 스킬을 회사 칸에서 못 쓴다.
       표식: 스킬 폴더 안 `.maru-mirror`, 에이전트·명령은 <회사claude>/.maru-mirror.json 의 이름 목록. 표식 없는 회사 쪽 기존 항목은 건드리지 않는다.
       제외: 개인 data 의 space-share.json {"skip":[이름…]} 에 든 이름, 그리고 synced·recall·korean-plain-writing.
  3. 기억  개인 기억 중 scope: global + type: feedback + status 가 deprecated 아닌 것 -> 회사 기억 폴더 `me--<이름>.md`(머리말 metadata 에 `mirror: me`).
       조건이 깨졌거나 원본이 사라진 사본은 지운다. 색인(INDEX.txt 또는 옛 MEMORY.md)의 줄도 맞춘다.
회사 settings.json(권한·샌드박스·훅)은 여기서 다루지 않는다. 링크는 따라가지 않는다(회사 쪽 대상·부모가 링크면 건너뛴다, 개인 쪽 링크는 읽지 않는다).
"""
import hashlib
import json
import os
import re
import shutil
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

BEGIN, END = "<!-- maru:begin -->", "<!-- maru:end -->"
PBEGIN, PEND = "<!-- maru:personal:begin -->", "<!-- maru:personal:end -->"
NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")
RESERVED = {"synced", "recall", "korean-plain-writing"}
SKILL_MAX_BYTES = 5 * 1024 * 1024
SKILL_MAX_FILES = 400
TEXT_MAX = 256 * 1024
MD_MAX = 64 * 1024
LIST_MAX = 200
MIRROR_LIST = ".maru-mirror.json"
MARK = ".maru-mirror"

rc = 0


def warn(msg):
    global rc
    rc = 1
    print("space-mirror: " + msg, file=sys.stderr)


def nolink(base, path):
    """base 와 base 아래 path 의 각 구성 요소가 링크가 아니면 True(없는 구성 요소는 만들 것이라 통과)."""
    if os.path.islink(base): return False
    rel = os.path.relpath(path, base)
    if rel.startswith(".."): return False
    cur = base
    for part in rel.split(os.sep):
        if part in ("", "."): continue
        cur = os.path.join(cur, part)
        if os.path.islink(cur): return False
    return True


def read_text(path, cap):
    """링크가 아닌 일반 파일만 cap 바이트 안쪽에서 읽는다. 아니면 None."""
    try:
        if os.path.islink(path) or not os.path.isfile(path) or os.path.getsize(path) > cap: return None
        with open(path, encoding="utf-8") as f: return f.read()
    except (OSError, UnicodeDecodeError):
        return None


def write_text(path, text):
    tmp = path + ".maru-tmp"
    if os.path.islink(tmp): os.unlink(tmp)
    with open(tmp, "w", encoding="utf-8") as f: f.write(text)
    os.replace(tmp, path)


def valid_name(n):
    return isinstance(n, str) and NAME_RE.fullmatch(n) is not None


def read_skip(pdata):
    """space-share.json 의 skip 이름 집합. 앱 소유지만 믿지 않는다: 이름 형식이 맞는 것만, 200개까지."""
    raw = read_text(os.path.join(pdata, "space-share.json"), MD_MAX)
    if raw is None: return set()
    try: d = json.loads(raw)
    except ValueError: return set()
    items = d.get("skip") if isinstance(d, dict) else None
    if not isinstance(items, list): return set()
    return {x for x in items[:LIST_MAX] if valid_name(x)}


# ---- 1. CLAUDE.md
def personal_text(pclaude):
    raw = read_text(os.path.join(pclaude, "CLAUDE.md"), TEXT_MAX)
    if raw is None:
        if os.path.lexists(os.path.join(pclaude, "CLAUDE.md")): warn("개인 CLAUDE.md 를 읽지 못해(링크·크기·형식) 사본을 그대로 둠"); return False
        return ""
    t = re.sub(re.escape(BEGIN) + r".*?" + re.escape(END) + r"\n?", "", raw, flags=re.S)
    for m in (BEGIN, END, PBEGIN, PEND): t = t.replace(m, "")
    return re.sub(r"\n{3,}", "\n\n", t).strip("\n")


def sync_claude_md(pclaude, cclaude):
    text = personal_text(pclaude)
    if text is False: return
    path = os.path.join(cclaude, "CLAUDE.md")
    if not (nolink(cclaude, path) and nolink(cclaude, path + ".maru-tmp")): warn("링크라 건너뜀: " + path); return
    old = ""
    if os.path.lexists(path):
        old = read_text(path, TEXT_MAX)
        if old is None: warn("회사 CLAUDE.md 를 읽지 못해 건너뜀"); return
    rest = re.sub(re.escape(PBEGIN) + r".*?" + re.escape(PEND) + r"\n*", "", old, flags=re.S)
    rest = rest.lstrip("\n")
    new = (PBEGIN + "\n" + text + "\n" + PEND + "\n\n" if text else "") + rest
    if new == old: return
    write_text(path, new)


# ---- 2. 스킬·에이전트·명령
def tree_sig(src):
    """(해시, 파일 목록 [(상대경로, 절대경로)]). 링크·__pycache__·표식 파일은 뺀다. 상한을 넘으면 None."""
    files, total = [], 0
    for dp, dns, fns in os.walk(src, followlinks=False):
        dns[:] = sorted(d for d in dns if d != "__pycache__" and not os.path.islink(os.path.join(dp, d)))
        for fn in sorted(fns):
            p = os.path.join(dp, fn)
            if os.path.islink(p) or not os.path.isfile(p) or fn in (".maru", MARK): continue
            total += os.path.getsize(p)
            if total > SKILL_MAX_BYTES or len(files) >= SKILL_MAX_FILES: return None
            files.append((os.path.relpath(p, src), p))
    h = hashlib.sha256()
    for rel, p in files:
        h.update(rel.encode("utf-8", "surrogateescape") + b"\0")
        with open(p, "rb") as f: h.update(f.read())
        h.update(b"\0")
    return h.hexdigest(), files


SYNCED_BUILTIN = {"anthropic", "anthropic-example"}  # 모든 계정에 같이 오는 기본 스킬(docx·pdf 등)의 출처


def synced_skills(claude, builtin_too):
    """claude.ai 계정에서 동기화된 스킬: {이름: 폴더}. skills/synced/<묶음>/manifest.json 에 적힌 것만, 폴더에 SKILL.md 가 있는 것만.
    builtin_too 가 거짓이면 기본 스킬(출처 anthropic·anthropic-example)은 뺀다."""
    out = {}
    root = os.path.join(claude, "skills", "synced")
    if not os.path.isdir(root) or os.path.islink(root): return out
    try: names = sorted(os.listdir(root))[:8]
    except OSError: return out
    for b in names:
        bd = os.path.join(root, b)
        if b.startswith(".") or os.path.islink(bd) or not os.path.isdir(bd): continue
        raw = read_text(os.path.join(bd, "manifest.json"), TEXT_MAX)
        try: d = json.loads(raw) if raw is not None else None
        except ValueError: d = None
        items = d.get("skills") if isinstance(d, dict) else None
        if not isinstance(items, list): continue
        for x in items[:LIST_MAX]:
            if not isinstance(x, dict): continue
            n = x.get("name")
            if not valid_name(n) or n in out: continue
            if not builtin_too and x.get("source") in SYNCED_BUILTIN: continue
            src = os.path.join(bd, n)
            if os.path.islink(src) or not os.path.isdir(src) or not os.path.isfile(os.path.join(src, "SKILL.md")): continue
            out[n] = src
    return out


def upload_skills(claude):
    """claude.ai 계정에 올린 스킬(계정 플러그인, marketplaceKind account_uploads): {스킬이름: (플러그인이름, 폴더)}.
    plugins/synced/<묶음>/manifest.json 의 plugins[] 가운데 account_uploads 만, 폴더 <묶음>/<플러그인>/skills/<스킬>/SKILL.md 가 있는 것만.
    Claude Code 는 이 스킬을 `플러그인:스킬` 로 부른다(개인 칸 예: voice-profile-evan:voice-profile-evan)."""
    out = {}
    root = os.path.join(claude, "plugins", "synced")
    if not os.path.isdir(root) or os.path.islink(root): return out
    try: names = sorted(os.listdir(root))[:8]
    except OSError: return out
    for b in names:
        bd = os.path.join(root, b)
        if b.startswith(".") or os.path.islink(bd) or not os.path.isdir(bd): continue
        raw = read_text(os.path.join(bd, "manifest.json"), TEXT_MAX)
        try: d = json.loads(raw) if raw is not None else None
        except ValueError: d = None
        items = d.get("plugins") if isinstance(d, dict) else None
        if not isinstance(items, list): continue
        for x in items[:LIST_MAX]:
            if not isinstance(x, dict) or x.get("marketplaceKind") != "account_uploads": continue
            pn = x.get("name")
            if not valid_name(pn): continue
            sk = os.path.join(bd, pn, "skills")
            if not nolink(bd, sk) or not os.path.isdir(sk): continue
            try: subs = sorted(os.listdir(sk))[:LIST_MAX]
            except OSError: continue
            for n in subs:
                src = os.path.join(sk, n)
                if not valid_name(n) or n in out or os.path.islink(src) or not os.path.isdir(src): continue
                f = os.path.join(src, "SKILL.md")
                if os.path.islink(f) or not os.path.isfile(f): continue
                out[n] = (pn, src)
    return out


def sync_skills(pclaude, cclaude, skip):
    psk, csk = os.path.join(pclaude, "skills"), os.path.join(cclaude, "skills")
    wanted = set()
    srcs = {}  # 이름 -> 개인 쪽 폴더. 개인 skills/<이름>/ 이 먼저, 그다음 개인 계정의 동기화 스킬(회사 계정에 같은 이름이 동기화돼 있으면 뺀다)
    if os.path.isdir(psk) and not os.path.islink(psk):
        for n in sorted(os.listdir(psk)):
            src = os.path.join(psk, n)
            if not valid_name(n) or n in RESERVED or n in skip or os.path.islink(src) or not os.path.isdir(src): continue
            srcs[n] = src
    company_synced = synced_skills(cclaude, True)
    for n, src in synced_skills(pclaude, False).items():
        if n in srcs or n in RESERVED or n in skip or n in company_synced: continue
        srcs[n] = src
    company_uploads = upload_skills(cclaude)
    for n, (pn, src) in upload_skills(pclaude).items():  # 개인 계정에 올린 스킬 -> 회사 skills/<스킬> (회사에서는 `/스킬` 로 부른다)
        if n in srcs or n in RESERVED or n in skip or pn in skip or n in company_synced or n in company_uploads: continue
        srcs[n] = src
    for n, src in sorted(srcs.items()):
        wanted.add(n)
        dst = os.path.join(csk, n)
        if not nolink(cclaude, dst): warn("링크라 건너뜀: " + dst); continue
        marker = os.path.join(dst, MARK)
        if os.path.lexists(dst) and not (os.path.isdir(dst) and os.path.isfile(marker) and not os.path.islink(marker)): continue  # 표식 없는 기존 항목은 덮지 않는다
        got = tree_sig(src)
        if got is None: warn("스킬 크기 상한을 넘어 건너뜀: " + n); continue
        sig, files = got
        if os.path.isfile(marker) and (read_text(marker, 200) or "").strip() == sig: continue
        tmp = os.path.join(csk, "." + n + ".maru-mirror-tmp")
        try:
            if not nolink(cclaude, tmp): warn("링크라 건너뜀: " + tmp); continue
            if os.path.lexists(tmp): shutil.rmtree(tmp) if os.path.isdir(tmp) and not os.path.islink(tmp) else os.unlink(tmp)
            os.makedirs(tmp)
            for rel, p in files:
                d = os.path.join(tmp, rel)
                os.makedirs(os.path.dirname(d), exist_ok=True)
                shutil.copyfile(p, d)
                shutil.copymode(p, d)
            with open(os.path.join(tmp, MARK), "w", encoding="utf-8") as f: f.write(sig + "\n")
            if os.path.isdir(dst): shutil.rmtree(dst)
            os.rename(tmp, dst)
        except OSError as e:
            warn("스킬 복사 실패 %s: %s" % (n, e))
    # 원본에서 없어졌거나 제외된 사본(표식 있는 것만)을 지운다
    if os.path.isdir(csk) and nolink(cclaude, csk):
        for n in sorted(os.listdir(csk)):
            d = os.path.join(csk, n)
            m = os.path.join(d, MARK)
            if n in wanted or n.startswith(".") or os.path.islink(d) or not os.path.isdir(d) or os.path.islink(m) or not os.path.isfile(m): continue
            try: shutil.rmtree(d)
            except OSError as e: warn("사본 삭제 실패 %s: %s" % (n, e))


def load_owned(cclaude):
    path = os.path.join(cclaude, MIRROR_LIST)
    out = {"agents": set(), "commands": set()}
    if not os.path.lexists(path): return out
    raw = read_text(path, MD_MAX)
    try: d = json.loads(raw) if raw is not None else None
    except ValueError: d = None
    if not isinstance(d, dict): return out
    for k in out:
        v = d.get(k)
        if isinstance(v, list): out[k] = {x for x in v[:LIST_MAX] if valid_name(x)}
    return out


def sync_md_kind(pclaude, cclaude, kind, skip, owned):
    """에이전트·명령(<이름>.md). owned[kind] 를 새 목록으로 바꿔 돌려준다."""
    pdir, cdir = os.path.join(pclaude, kind), os.path.join(cclaude, kind)
    prev, mine = owned[kind], set()
    wanted = {}
    if os.path.isdir(pdir) and not os.path.islink(pdir):
        for fn in sorted(os.listdir(pdir))[:LIST_MAX]:
            if not fn.endswith(".md"): continue
            n = fn[:-3]
            raw = read_text(os.path.join(pdir, fn), TEXT_MAX)
            if valid_name(n) and n not in skip and raw is not None: wanted[n] = raw
    for n, raw in wanted.items():
        dst = os.path.join(cdir, n + ".md")
        if not (nolink(cclaude, dst) and nolink(cclaude, dst + ".maru-tmp")): warn("링크라 건너뜀: " + dst); continue
        if os.path.lexists(dst) and n not in prev: continue  # 표식 없는 기존 항목은 덮지 않는다
        try:
            if read_text(dst, TEXT_MAX) != raw:
                os.makedirs(cdir, exist_ok=True)
                write_text(dst, raw)
            mine.add(n)
        except OSError as e:
            warn("복사 실패 %s/%s: %s" % (kind, n, e))
    for n in sorted(prev - set(wanted)):
        dst = os.path.join(cdir, n + ".md")
        if os.path.lexists(dst) and nolink(cclaude, dst) and os.path.isfile(dst):
            try: os.unlink(dst)
            except OSError as e: warn("사본 삭제 실패 %s/%s: %s" % (kind, n, e))
    owned[kind] = mine


def sync_agents_commands(pclaude, cclaude, skip):
    listp = os.path.join(cclaude, MIRROR_LIST)
    if not (nolink(cclaude, listp) and nolink(cclaude, listp + ".maru-tmp")): warn("링크라 건너뜀: " + listp); return
    owned = load_owned(cclaude)
    before = json.dumps({k: sorted(v) for k, v in owned.items()}, sort_keys=True)
    for kind in ("agents", "commands"): sync_md_kind(pclaude, cclaude, kind, skip, owned)
    after = json.dumps({k: sorted(v) for k, v in owned.items()}, sort_keys=True)
    if after != before or (not os.path.lexists(listp) and any(owned.values())):
        write_text(listp, after + "\n")


# ---- 3. 기억
def eligible(raw):
    import recall
    meta, _ = recall.parse_front(raw)
    return meta["scope"] == "global" and meta["type"] == "feedback" and meta["status"] != "deprecated"


def mirror_text(raw, name):
    """머리말 metadata 첫 줄 아래에 `  mirror: me` 를 더하고 name 을 사본 파일 이름에 맞춘다. 머리말이 없으면 None."""
    lines = raw.split("\n")
    if not lines or lines[0].strip() != "---": return None
    end = next((i for i in range(1, min(len(lines), 80)) if lines[i].strip() == "---"), None)
    if end is None: return None
    head = [l for l in lines[1:end] if not re.match(r"^\s*mirror:", l)]
    if "metadata:" not in head: return None
    out, named = [], False
    for l in head:
        if not named and l.startswith("name:"): l, named = "name: " + name, True
        out.append(l)
        if l == "metadata:": out.append("  mirror: me")
    if not named: out.insert(0, "name: " + name)
    return "\n".join([lines[0]] + out + lines[end:])


def is_mirror(raw):
    return raw is not None and re.search(r"(?m)^  mirror: me\s*$", raw.split("\n---", 2)[0] if raw.startswith("---") else "") is not None


def sync_memory(pmem, cclaude, cmem):
    if not nolink(cclaude, cmem): warn("링크라 건너뜀: " + cmem); return
    want = {}
    if os.path.isdir(pmem) and not os.path.islink(pmem):
        for fn in sorted(os.listdir(pmem))[:2000]:
            if not fn.endswith(".md") or fn == "MEMORY.md" or fn.startswith("me--") or not valid_name(fn[:-3]): continue
            raw = read_text(os.path.join(pmem, fn), MD_MAX)
            if raw is None or not eligible(raw): continue
            body = mirror_text(raw, "me--" + fn[:-3])
            if body is not None: want["me--" + fn] = body
    changed = []
    for fn, body in want.items():
        dst = os.path.join(cmem, fn)
        if not (nolink(cclaude, dst) and nolink(cclaude, dst + ".maru-tmp")): warn("링크라 건너뜀: " + dst); continue
        if os.path.lexists(dst):
            cur = read_text(dst, MD_MAX)
            if not is_mirror(cur): continue  # 표식 없는 기존 파일은 덮지 않는다
            if cur == body: continue
        try:
            os.makedirs(cmem, exist_ok=True)
            write_text(dst, body)
            changed.append(fn)
        except OSError as e:
            warn("기억 복사 실패 %s: %s" % (fn, e))
    if os.path.isdir(cmem):
        for fn in sorted(os.listdir(cmem)):
            dst = os.path.join(cmem, fn)
            if not fn.startswith("me--") or not fn.endswith(".md") or fn in want or os.path.islink(dst) or not is_mirror(read_text(dst, MD_MAX)): continue
            try: os.unlink(dst); changed.append(fn)
            except OSError as e: warn("기억 사본 삭제 실패 %s: %s" % (fn, e))
    if changed: fix_index(cmem, want)


def fix_index(cmem, want):
    """색인 줄을 파일 목록에 맞춘다. INDEX.txt 가 있는 폴더는 memindex 가, 옛 MEMORY.md 폴더는 여기서 `me--` 줄만."""
    try:
        import memindex
        if os.path.isfile(os.path.join(cmem, "INDEX.txt")) and not os.path.islink(os.path.join(cmem, "INDEX.txt")):
            if memindex.reconcile(cmem): memindex.short(cmem)
            return
        idx = os.path.join(cmem, "MEMORY.md")
        raw = read_text(idx, TEXT_MAX)
        if raw is None or os.path.islink(idx): return
        keep = [l for l in raw.split("\n") if not re.search(r"\]\(me--[^()/\s]+\.md\)", l)]
        while keep and keep[-1] == "": keep.pop()
        import recall
        for fn, body in sorted(want.items()):
            meta, _ = recall.parse_front(body)
            title = (meta["name"] or fn[:-3]).replace("[", "(").replace("]", ")")
            desc = re.sub(r"\s+", " ", meta["description"]).strip()[:100]
            keep.append("- [%s](%s) — %s" % (title, fn, desc))
        new = "\n".join(keep) + "\n"
        if new != raw: write_text(idx, new)
    except Exception as e:  # 색인은 부가 정보다. 실패해도 사본은 남는다
        warn("색인 맞춤 실패: %s" % e)


def main(argv):
    if len(argv) != 5:
        print("usage: space_mirror.py <personal-claude> <personal-data> <company-claude> <company-memory>", file=sys.stderr); return 64
    pclaude, pdata, cclaude, cmem = argv[1:5]
    if not all(os.path.isabs(p) for p in (pclaude, pdata, cclaude, cmem)): return 64
    if not os.path.isdir(cclaude) or os.path.islink(cclaude): warn("회사 claude 폴더가 없거나 링크"); return 1
    if os.path.realpath(pclaude) == os.path.realpath(cclaude): return 0  # 같은 폴더면 아무것도 하지 않는다
    skip = read_skip(pdata)
    sync_claude_md(pclaude, cclaude)
    sync_skills(pclaude, cclaude, skip)
    sync_agents_commands(pclaude, cclaude, skip)
    pslug = os.path.basename(os.path.dirname(cmem.rstrip("/")))
    if re.fullmatch(r"[A-Za-z0-9._-]{1,200}", pslug) and pslug not in (".", ".."):
        sync_memory(os.path.join(pclaude, "projects", pslug, "memory"), cclaude, cmem)
    return rc


if __name__ == "__main__":
    sys.exit(main(sys.argv))
