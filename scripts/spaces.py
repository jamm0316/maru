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


if __name__ == "__main__":
    try:
        if len(sys.argv) == 4 and sys.argv[1] == "company-of":
            for r in companies_for(sys.argv[2], sys.argv[3]): print(r["slug"])
    except BaseException:
        pass
