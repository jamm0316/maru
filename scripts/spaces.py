#!/usr/bin/env python3
# @MX:NOTE 칸(개인·회사) 경계의 한 곳: 이 세션이 읽어도 되는 회사 저장소 목록과 회사 소속 판정
# @MX:SPEC docs/specs/memory-loop.md
"""개인 칸(MARU_SPACE=me)의 세션만 MARU_SPACE_READS 의 회사 저장소를 읽는다. 표준 라이브러리와 textclean 만 쓴다.

  reads()            [{"space","slug","name","mem","data"}] 개인 칸일 때만. 회사 칸·모르는 칸이면 늘 빈 목록(방어: 회사 칸 환경에 개인 경로가 들어와도 무시한다).
  label(r)           줄 앞에 붙는 출처 표시 `[회사:이름]`
  companies_for(own_data, scope)   `태그` 또는 `태그/슬러그` 가 어느 회사 data/projects.txt 에만 있으면 그 회사 목록. 개인에도 있거나 둘 이상이면 판정 못 한 것으로 빈 목록.
  owner(own_data, scope)           companies_for 가 회사 하나를 고르면 그 회사, 아니면 None. 쓰는 쪽(할 일·프로젝트·일지·수신함·결정)이 이 한 곳으로 줄을 회사 원본에 보낸다.
  unknown_tag(own_data, tag)       개인 칸에 회사가 있는데 이 태그가 개인·회사 어느 레지스트리에도 없으면 True(소속 질문 대상)
환경에 MARU_SPACE_READS 가 없는 개인 실행(launchd 새벽 정리, 앱의 숨긴 실행)은 개인 data/spaces.json 의 active 회사로 같은 목록을 만든다.
사용: spaces.py company-of <개인 data> <태그[/슬러그]>  → 회사 슬러그를 한 줄씩(없으면 아무것도 안 낸다)
      spaces.py route <개인 data> <stage> <outdir> <태그 칸 번호>  → stage 줄을 주인별로 나눠 outdir 에 쓰고 `me|<slug>\t<data>\t<파일>` 을 낸다(회사가 없으면 아무것도 안 낸다)
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

SLUG_RE = re.compile(r"^[a-z][a-z0-9-]{0,31}$")
MAX_READS = 6


def space():
    return os.environ.get("MARU_SPACE", "")


def is_company():
    return space().startswith("company/")


def config_mismatch(env=None):
    """MARU_SPACE=company/<slug> 인데 CLAUDE_CONFIG_DIR 가 `…/<slug>/claude` 로 끝나지 않으면 True(셸 프로필이 계정 폴더를 덮었을 수 있다). 이때는 회사 칸으로 보고 모델·개인 읽기를 하지 않는다."""
    env = os.environ if env is None else env
    sp = env.get("MARU_SPACE", "")
    if not sp.startswith("company/"): return False
    cfg = (env.get("CLAUDE_CONFIG_DIR") or "").rstrip("/")
    return not cfg.endswith("/" + sp[8:] + "/claude")


def _abs(p):
    return isinstance(p, str) and p.startswith("/") and "\0" not in p and ".." not in p.split("/")


def _derived_reads(env):
    """MARU_SPACE_READS 를 받지 못한 개인 실행(MARU_SPACE 가 비었거나 me)에서 개인 data/spaces.json 의 active 회사로 같은 모양의 목록을 만든다.
    회사 data 에는 spaces.json 이 없어(앱 본체만 개인 data 에 쓴다) 회사 칸에서는 늘 빈 목록이다."""
    home = env.get("MARU_HOME") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    data = env.get("MARU_DATA") or os.path.join(home, "data")   # lib.sh 의 기본값과 같게(셸이 MARU_DATA 를 export 하지 않아도)
    if not _abs(data): return []
    cfg = (env.get("CLAUDE_CONFIG_DIR") or "").rstrip("/")
    root = env.get("MARU_COMPANY_ROOT") or os.path.join(os.path.expanduser("~"), "maru-company")
    if not _abs(root): return []
    if cfg and os.path.realpath(cfg).startswith(os.path.realpath(root).rstrip("/") + "/"): return []   # 회사 계정 폴더로 도는 실행
    try:
        with open(os.path.join(data, "spaces.json"), "r", encoding="utf-8") as f:
            o = json.loads(f.read(1 << 20))
    except (OSError, ValueError):
        return []
    hs = re.sub(r"[^A-Za-z0-9]", "-", os.path.realpath(home))
    arr = []
    for c in (o.get("companies") if isinstance(o, dict) else None) or []:
        if not isinstance(c, dict) or c.get("state") != "active": continue
        sl = c.get("slug")
        if not isinstance(sl, str) or not SLUG_RE.match(sl): continue
        nm = c.get("name") if isinstance(c.get("name"), str) else sl
        arr.append({"space": "company/" + sl, "name": nm, "mem": os.path.join(root, sl, "claude", "projects", hs, "memory"), "data": os.path.join(root, sl, "data")})
    return arr


def reads(env=None):
    env = os.environ if env is None else env
    sp = env.get("MARU_SPACE", "")
    if sp not in ("", "me") or env.get("MARU_ROOM"): return []   # 「전체 메모리 사용」을 끈 프로젝트의 대화는 회사 기억도 읽지 않는다
    if config_mismatch(env): return []
    raw = env.get("MARU_SPACE_READS", "")
    if not raw:
        try: arr = _derived_reads(env)
        except Exception: arr = []
        if not arr: return []
        raw = json.dumps(arr)
    elif sp != "me": return []
    try:
        arr = json.loads(raw)
    except ValueError:
        return []
    out, seen = [], set()
    for e in arr if isinstance(arr, list) else []:
        if not isinstance(e, dict): continue
        sp, name, mem, data = e.get("space"), e.get("name"), e.get("mem"), e.get("data")
        if not (isinstance(sp, str) and sp.startswith("company/") and SLUG_RE.match(sp[8:])): continue
        if not (isinstance(name, str) and _abs(mem) and _abs(data)) or sp in seen: continue
        try:
            from textclean import strip_bad, defang_angle
            nm = defang_angle(strip_bad(name)).replace("[", "(").replace("]", ")").strip()[:24] or sp[8:]
        except Exception:
            nm = sp[8:]
        seen.add(sp)
        out.append({"space": sp, "slug": sp[8:], "name": nm, "mem": mem, "data": data})
        if len(out) >= MAX_READS: break
    return out


def label(r):
    return "[회사:%s]" % r["name"]


def _project_keys(data):
    from textclean import read_projects
    try:
        return {(t, s) for t, s, _ in read_projects(os.path.join(data, "projects.txt"))}
    except Exception:
        return set()


def companies_for(own_data, scope):
    """소속 판정(최상위 태그 기준). 회사 하나의 data/projects.txt 에만 그 태그가 있고 개인 레지스트리에는 없을 때만 그 회사.
    그 밖에는 [] (개인에만 쓴다). 회사 레지스트리에 태그가 있으면 아직 등록 안 된 슬러그도 그 회사 것이다."""
    rs = reads()
    if not rs or not scope or scope == "-": return []
    tag = scope.partition("/")[0]
    def has(data):
        return any(t == tag for t, s in _project_keys(data))
    try:
        if own_data and has(own_data): return []
    except Exception:
        return []
    hit = [r for r in rs if has(r["data"])]
    return hit if len(hit) == 1 else []


def owner(own_data, scope):
    hit = companies_for(own_data, scope)
    return hit[0] if len(hit) == 1 else None


def unknown_tag(own_data, tag):
    """소속을 사용자에게 물을 태그: 개인 칸에 active 회사가 있는데 개인·회사 어느 레지스트리에도 없는 새 태그."""
    rs = reads()
    if not rs or not tag: return False
    tag = tag.partition("/")[0]
    if any(t == tag for t, _ in _project_keys(own_data)): return False
    return not any(any(t == tag for t, _ in _project_keys(r["data"])) for r in rs)


ASK_MAX = 20
ASK_SKIP = {"개인", "me", "personal"}   # 칸 이름을 태그로 쓴 줄: 이미 개인이라는 뜻이므로 묻지 않는다(앱 space-ask.js 와 같은 목록)


def answers(own_data):
    """소속 질문에 이미 답한 태그 {태그: 'me' | 'forget'}. <개인 data>/state/space-answered.txt 의 `<epoch>|<태그>|<답>`, 나중 줄이 이긴다. 못 읽으면 {}."""
    p = os.path.join(own_data, "state", "space-answered.txt")
    out = {}
    try:
        if os.path.islink(p): return {}
        with open(p, "r", encoding="utf-8", errors="replace") as f: text = f.read(1 << 18)
    except OSError:
        return {}
    for l in text.split("\n"):
        m = re.fullmatch(r"[0-9]{1,12}\|([0-9A-Za-z가-힣-]{1,12})\|(me|forget)", l.strip())
        if m: out[m.group(1)] = m.group(2)
    return out


def forgotten(own_data):
    """사용자가 「지우기」로 답한 태그. 새 줄이 와도 적지 않는다."""
    return {t for t, a in answers(own_data).items() if a == "forget" and t not in ASK_SKIP}


def ask_note(own_data, stage, col, askfile):
    """stage 의 태그 가운데 소속을 물을 새 태그를 askfile(`<epoch>|<태그>`, 최대 20줄, 같은 태그 한 번)에 덧붙인다. 앱이 알림과 승인함에 「개인/회사」로 묻는다."""
    import time
    if not reads(): return 0
    done = answers(own_data)
    with open(stage, "rb") as f: text = f.read(1 << 20).decode("utf-8", "replace")
    tags = []
    for line in text.split("\n"):
        cells = line.split("|")
        t = cells[col].strip().partition("/")[0] if len(cells) > col else ""
        if t and t not in tags and t not in ASK_SKIP and t not in done and re.fullmatch(r"[0-9A-Za-z가-힣-]{1,12}", t) and unknown_tag(own_data, t): tags.append(t)
    if not tags: return 0
    cur = []
    try:
        if not os.path.islink(askfile):
            with open(askfile, "r", encoding="utf-8") as f: cur = [l.rstrip("\n") for l in f.read(65536).split("\n") if l.strip()]
    except OSError:
        cur = []
    have = {l.partition("|")[2] for l in cur}
    add = ["%d|%s" % (int(time.time()), t) for t in tags if t not in have]
    if not add: return 0
    rows = (cur + add)[-ASK_MAX:]
    os.makedirs(os.path.dirname(askfile), exist_ok=True)
    tmp = askfile + ".tmp%d" % os.getpid()
    with open(tmp, "w", encoding="utf-8") as f: f.write("\n".join(rows) + "\n")
    os.chmod(tmp, 0o600); os.replace(tmp, askfile)
    return len(add)


def route(own_data, stage, outdir, col):
    """stage(줄마다 `|` 로 나뉜 칸, col 번째가 태그[/슬러그])를 주인별 파일로 나눈다. 회사가 없으면 [] (호출 쪽이 지금처럼 한 번에 처리).
    -> [(주인 'me'|slug, data, 파일)]. 태그가 없는 줄·판정 못 한 줄은 개인."""
    rs = reads()
    if not rs: return []
    with open(stage, "rb") as f: raw = f.read(1 << 20)
    text = raw.decode("utf-8", "replace")
    parts, order = {}, []
    drop = forgotten(own_data)
    for line in text.split("\n"):
        if not line.strip(): continue
        cells = line.split("|")
        scope = cells[col].strip() if len(cells) > col else ""
        r = owner(own_data, scope) if scope else None
        if r is None and scope.partition("/")[0] in drop: continue   # 「지우기」로 답한 태그는 다시 적지 않는다
        key = (r["slug"], r["data"]) if r else ("me", own_data)
        if key not in parts: parts[key] = []; order.append(key)
        parts[key].append(line)
    if not parts and drop: parts[("me", own_data)] = []; order.append(("me", own_data))   # 모두 지운 태그면 빈 개인 몫(빈 목록을 내면 호출 쪽이 나누지 않은 원본을 쓴다)
    out = []
    for who, data in order:
        p = os.path.join(outdir, who + ".txt")
        with open(p, "w", encoding="utf-8") as f: f.write("\n".join(parts[(who, data)]) + "\n")
        out.append((who, data, p))
    return out


def dream_list(own_data, root, home):
    """새벽 정리를 돌 회사: 개인 data/spaces.json 의 active 회사 중 기억 폴더(<root>/<slug>/claude/projects/<home 의 slug>/memory)가 이미 있는 것.
    줄마다 `slug<TAB>이름<TAB>claude 폴더<TAB>data 폴더`. 개인 자료는 이 목록(회사 slug·이름)만 읽는다."""
    if not (_abs(own_data) and _abs(root) and _abs(home)): return []
    with open(os.path.join(own_data, "spaces.json"), "r", encoding="utf-8") as f:
        o = json.loads(f.read(1 << 20))
    out = []
    hs = re.sub(r"[^A-Za-z0-9]", "-", os.path.realpath(home))
    for c in (o.get("companies") if isinstance(o, dict) else None) or []:
        if not isinstance(c, dict) or c.get("state") != "active": continue
        sl = c.get("slug")
        if not isinstance(sl, str) or not SLUG_RE.match(sl): continue
        cl = os.path.join(root, sl, "claude"); da = os.path.join(root, sl, "data")
        if not os.path.isdir(os.path.join(cl, "projects", hs, "memory")) or not os.path.isdir(da): continue
        nm = c.get("name") if isinstance(c.get("name"), str) else sl
        nm = re.sub(r"[\x00-\x1f\x7f]", " ", nm).strip()[:40] or sl
        out.append((sl, nm, cl, da))
    return out


if __name__ == "__main__":
    try:
        if len(sys.argv) == 5 and sys.argv[1] == "dream-list":
            for sl, nm, cl, da in dream_list(sys.argv[2], sys.argv[3], sys.argv[4]): print("\t".join((sl, nm, cl, da)))
        if len(sys.argv) == 6 and sys.argv[1] == "route":
            for who, da, p in route(sys.argv[2], sys.argv[3], sys.argv[4], int(sys.argv[5])): print("\t".join((who, da, p)))
        if len(sys.argv) == 2 and sys.argv[1] == "data-dirs":
            for r in reads(): print(r["data"])
        if len(sys.argv) == 6 and sys.argv[1] == "ask-note":
            ask_note(sys.argv[2], sys.argv[3], int(sys.argv[4]), sys.argv[5])
        if len(sys.argv) == 4 and sys.argv[1] == "unknown":
            if unknown_tag(sys.argv[2], sys.argv[3]): print("unknown")
        if len(sys.argv) == 4 and sys.argv[1] == "company-of":
            for r in companies_for(sys.argv[2], sys.argv[3]): print(r["slug"])
    except BaseException:
        pass
