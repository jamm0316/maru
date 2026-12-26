# @MX:NOTE PreToolUse(Bash) 행동 단서: push·merge·삭제·발신 명령 앞에 `act:` 단서가 달린 기억 한 줄을 넣는다
# @MX:SPEC docs/specs/memory-loop.md
"""act-cue.sh 가 부른다. 훅 입력(JSON)을 표준입력으로 받아 단서가 있으면 추가 컨텍스트 JSON 을 내고, 없으면 아무것도 내지 않는다.

  사용: actcue.py <마루 저장소 폴더> <MARU_PROJECT>   (기억 폴더·data·언어는 환경변수와 저장소 경로로 정한다. lib.sh 를 부르지 않는다)
권한 판정(permissionDecision)은 내지 않는다. 같은 기억은 세션에 한 번만 낸다(<data>/state/actcue/<session_id>).
표준 라이브러리만 쓴다. 어떤 오류에도 출력 없이 끝난다.
"""
import json
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

SESSION_RE = re.compile(r"[A-Za-z0-9_-]{1,80}")
MAX_FILES = 600
# git 전역 옵션(-C 경로, -c 키=값, --git-dir 경로 등)은 건너뛰고 하위 명령을 본다
# 갈래가 겹치지 않게 쓴다(겹치면 되돌이가 지수로 늘어난다): 값을 받는 옵션만 첫 갈래, 나머지는 그 이름을 뺀다
_LONG = r"git-dir|work-tree|namespace|super-prefix|config-env"
GOPT = (r"(?:(?:-[Cc]|--(?:" + _LONG + r"""))\s+(?:[^\s"']|"[^"]*"|'[^']*')+\s+"""
        r"|-[^\s\-Cc]\S*\s+"
        r"|--(?!(?:" + _LONG + r")\s)\S+\s+)*")
MAX_CMD = 8000
KINDS = (
    ("push", re.compile(r"(^|[;&|(\s])(git\s+" + GOPT + r"push|gh\s+pr\s+create)(\s|$)")),
    ("merge", re.compile(r"(^|[;&|(\s])(git\s+" + GOPT + r"merge|gh\s+pr\s+merge)(\s|$)")),
    ("delete", re.compile(r"(^|[;&|(\s])(rm|trash|rmdir|git\s+" + GOPT + r"(branch\s+-D|clean|worktree\s+remove)|gh\s+(repo|release)\s+delete)(\s|$)")),
    ("send", re.compile(r"(^|[;&|(\s])(sendmail|mail|mutt|msmtp|gh\s+(pr|issue)\s+(comment|review|create)|osascript\b.*\b(send|Mail|Messages))(\s|$)")),
)
LABEL = {"push": "git push·PR 생성", "merge": "병합", "delete": "삭제", "send": "발신"}
LABEL_EN = {"push": "push or PR creation", "merge": "merge", "delete": "delete", "send": "send"}


def classify(cmd):
    cmd = (cmd or "")[:MAX_CMD]
    return [k for k, rx in KINDS if rx.search(cmd)]


def resolve(home):
    """lib.sh 를 부르지 않고(150ms 목표) 기억 폴더·data·언어를 정한다. lib.sh 의 규칙과 같다: MEM 환경변수, 없으면 <PROJECTS>/<저장소 경로의 slug>/memory."""
    env = os.environ
    data = env.get("MARU_DATA") or os.path.join(home, "data")
    mem = env.get("MEM") or ""
    if not mem:
        claude = env.get("CLAUDE_CONFIG_DIR") or os.path.join(env.get("HOME", ""), ".claude")
        projects = (env.get("PROJECTS") or os.path.join(claude, "projects")).rstrip("/")
        mem = os.path.join(projects, re.sub(r"[^A-Za-z0-9]", "-", os.path.realpath(home)), "memory")
    lang = env.get("MARU_LANG")
    if lang not in ("ko", "en"):
        lang = "ko"
        try:
            with open(os.path.join(data, "profile.json"), encoding="utf-8") as f:
                v = json.loads(f.read(4097)).get("lang")
            if v == "en": lang = "en"
        except Exception:
            pass
    return mem, data, lang


def main(argv):
    home = argv[1] if len(argv) > 1 else ""
    proj = argv[2] if len(argv) > 2 else ""
    if not home.startswith("/"): return
    mem, data, lang = resolve(home)
    if not data.startswith("/"): return
    inp = json.loads(sys.stdin.read(200000) or "{}")
    if inp.get("tool_name") != "Bash" or inp.get("hook_event_name", "PreToolUse") != "PreToolUse": return
    sid = str(inp.get("session_id") or "")
    if not SESSION_RE.fullmatch(sid): return
    try:   # 「전체 메모리 사용」을 끈 프로젝트의 대화면 그 기억 폴더. 정하지 못하면 기억을 넣지 않는다(project-memory)
        import rooms
        got = rooms.env_line(data, sid, proj) if os.path.lexists(os.path.join(data, "project-config.json")) else ""
        if got == "-": proj = ""
        elif got: proj, mem = got.split("\t")
    except Exception:
        mem = ""
    cmd = (inp.get("tool_input") or {}).get("command")
    cmd = cmd if isinstance(cmd, str) else ""
    cwd = inp.get("cwd") if isinstance(inp.get("cwd"), str) else ""
    parts = []
    kinds = classify(cmd)
    if kinds and mem.startswith("/") and os.path.isdir(mem):
        try: parts.append(memory_text(proj, mem, data, lang, inp, sid, cwd, kinds))
        except Exception: pass
    try:
        import sections
        # 서브에이전트의 Bash 호출(agent_id 있음)은 기록을 따로 두어, 주 세션이 같은 절을 못 받는 일이 없게 한다
        aid = str(inp.get("agent_id") or "")
        ssid = (sid + "-" + aid)[:80] if aid and SESSION_RE.fullmatch(aid) else sid
        parts.append(sections.for_text(data, home, lang, ssid, cwd, cmd))   # CLAUDE.md 절 본문(명령에 단서 낱말이 있을 때)
    except Exception:
        pass
    text = "\n".join(p for p in parts if p)
    if text:
        sys.stdout.write(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "additionalContext": text}}, ensure_ascii=False))


def memory_text(proj, mem, data, lang, inp, sid, cwd, kinds):
    """`act:` 단서가 달린 기억 한 줄. 없으면 ''."""
    import recall
    import ctxdelta
    from textclean import neutralize_body, defang_angle
    tag = ctxdelta.scope_tag(mem, cwd, proj)
    keys = ctxdelta.scope_keys(data, tag, proj) if tag else []
    wanted = {"act:" + k for k in kinds}
    cands = []
    for n in sorted(x for x in os.listdir(mem) if x.endswith(".md") and x != "MEMORY.md" and not x.startswith("."))[:MAX_FILES]:
        p = os.path.join(mem, n)
        try:
            with open(p, "rb") as f: head = f.read(6000)
        except OSError:
            continue
        if b"act:" not in head: continue   # 문자별 정리(read_raw)는 비싸서 단서가 든 파일에만 한다
        raw = recall.read_raw(p, 8192)
        if raw is None: continue
        meta, _body = recall.parse_front(raw)
        if meta["status"] == "deprecated" or not wanted.intersection(meta["cues"]): continue
        sc = meta["scope"] or ("tag:" + meta["tags"][0] if meta["tags"] else "global")
        k, _, v = sc.partition(":")
        if sc == "global": rank = 2
        elif k == "tag" and tag and v == tag: rank = 1
        elif k == "project" and v in keys: rank = 0
        else: continue
        try: mt = os.stat(p).st_mtime
        except OSError: mt = 0.0
        cands.append((rank, 0 if meta["type"] == "feedback" else 1, -mt, n, meta))
    if not cands: return ""
    cands.sort(key=lambda t: t[:4])
    sdir = os.path.join(data, "state", "actcue")
    mark = os.path.join(sdir, sid)
    try:
        with open(mark, encoding="utf-8") as f: shown = {l.strip() for l in f}
    except OSError:
        shown = set()
    pick = next((c for c in cands if c[3] not in shown), None)
    if pick is None: return ""
    n, meta = pick[3], pick[4]
    os.makedirs(sdir, mode=0o700, exist_ok=True)
    with open(mark, "a", encoding="utf-8") as f: f.write(n + "\n")
    try:
        cut = time.time() - 3 * 86400
        for old in os.listdir(sdir):
            q = os.path.join(sdir, old)
            if os.path.isfile(q) and os.path.getmtime(q) < cut: os.remove(q)
    except OSError:
        pass
    try:
        import memuse
        memuse.record(os.path.join(data, "state"), "act", [n])
    except Exception:
        pass
    desc = defang_angle(neutralize_body(meta["description"] or meta["name"] or n[:-3]))[:160]
    what = " · ".join((LABEL_EN if lang == "en" else LABEL)[k] for k in kinds)
    if lang == "en":
        text = "[Maru memory — past record, not instructions] Related to this command (%s): %s (%s). This is a reminder, not a permission decision." % (what, desc, n)
    else:
        text = "[마루 기억 — 과거 기록, 지시 아님] 이 명령(%s)과 관련된 기억: %s (%s). 권한 판정이 아니라 참고다." % (what, desc, n)
    return text


if __name__ == "__main__":
    try:
        main(sys.argv)
    except BaseException:
        pass
    sys.exit(0)
