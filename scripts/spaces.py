#!/usr/bin/env python3
# @MX:NOTE 칸(개인·회사) 경계의 한 곳: 이 세션이 읽어도 되는 회사 저장소 목록과 회사 소속 판정
# @MX:SPEC docs/specs/memory-loop.md
"""개인 칸(MARU_SPACE=me)의 세션만 MARU_SPACE_READS 의 회사 저장소를 읽는다. 표준 라이브러리와 textclean 만 쓴다.

  reads()            [{"space","slug","name","mem","data"}] 개인 칸일 때만. 회사 칸·모르는 칸이면 늘 빈 목록(방어: 회사 칸 환경에 개인 경로가 들어와도 무시한다).
  label(r)           줄 앞에 붙는 출처 표시 `[회사:이름]`
  companies_for(own_data, scope)   `태그` 또는 `태그/슬러그` 가 어느 회사 data/projects.txt 에만 있으면 그 회사 목록. 개인에도 있거나 둘 이상이면 판정 못 한 것으로 빈 목록.
사용: spaces.py company-of <개인 data> <태그[/슬러그]>  → 회사 슬러그를 한 줄씩(없으면 아무것도 안 낸다)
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


def reads(env=None):
    env = os.environ if env is None else env
    if env.get("MARU_SPACE", "") != "me": return []
    if config_mismatch(env): return []
    raw = env.get("MARU_SPACE_READS", "")
    if not raw: return []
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
    """소속 판정. 회사 하나에만 그 태그(또는 태그/슬러그)가 있고 개인 레지스트리에는 없을 때만 그 회사. 그 밖에는 [] (개인에만 쓴다)."""
    rs = reads()
    if not rs or not scope or scope == "-": return []
    tag, _, slug = scope.partition("/")
    def has(data):
        return any(t == tag and (not slug or s == slug) for t, s in _project_keys(data))
    try:
        if own_data and has(own_data): return []
    except Exception:
        return []
    hit = [r for r in rs if has(r["data"])]
    return hit if len(hit) == 1 else []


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
        if len(sys.argv) == 4 and sys.argv[1] == "company-of":
            for r in companies_for(sys.argv[2], sys.argv[3]): print(r["slug"])
    except BaseException:
        pass
