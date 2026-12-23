#!/usr/bin/env python3
# @MX:NOTE 매 턴 가볍게 훑기: 한 턴에서 새 할 일·결정·기한 단서를 낱말 규칙으로 거르고, 작은 모델의 출력을 검증해 할 일·결정 후보 줄로 바꾼다
# @MX:SPEC docs/specs/turn-scan.md
"""turn-scan.sh 가 부른다. 표준 라이브러리만 쓰고 모델을 부르지 않는다.

  turnscan.py extract <transcript> <state_dir> <sid>      마지막 턴(사용자 글 + 그 뒤 답)을 읽어 단서가 있고 처음 보는 턴이면 JSON 한 줄을 낸다. 아니면 아무것도 내지 않는다
  turnscan.py prompt  <job.json> <prompt.md> <projects.txt> <today>   모델 지시문을 만든다(턴 글은 데이터로 표시)
  turnscan.py parse   <model_out> <stage_dir> <todos.txt> <projects.txt> <job.json>   (잠금 안에서) 모델 출력을 검증해 stage_dir/decisions.txt·todos.txt 를 쓰고 「T n D m」을 낸다
  turnscan.py bump    <count_file> <max>                 하루 호출 수를 잠금 안에서 1 올린다. 상한이면 3
"""
import fcntl, hashlib, json, os, re, stat, sys

HERE = os.path.dirname(os.path.realpath(__file__))
sys.path.insert(0, HERE)
from textclean import strip_bad, has_bad, looks_secret, valid_tag, valid_slug, read_projects, title_key   # noqa: E402
from todo_cli import load_rows   # noqa: E402

TAIL = 524288
USER_CAP, ASST_CAP = 3000, 1500
SEEN_KEEP = 300
MAX_T, MAX_D = 3, 3
TODO_NEW_MAX = 7       # apply_todos 의 새 항목 상한(MAX_NEW). 그 태그의 기존 줄과 합쳐 넘으면 할 일은 회고에 맡긴다(기존 할 일이 밀려나지 않게)
LEAD_TAGS = re.compile(r"^(?:\s*<([a-z][a-z-]{0,30})\b[^>]*>.*?</\1>\s*)+", re.S)


def locked(path):
    f = open(path + ".lock", "a"); fcntl.flock(f, fcntl.LOCK_EX); return f

# @MX:ANCHOR [turn-scan-cues] 모델을 부를지 정하는 낱말 규칙(사용자 글만 본다)
# @MX:SPEC docs/specs/turn-scan.md
DECIDE_RE = re.compile(r"하기로|(?:으?로|게) (?:하자|가자|정하|정했|갑시다|합시다)|그렇게 (?:하자|하라|해 ?줘|가자|진행)|결정|채택|안 하기로|하지 않기로|말고\s|대신에?\s|원칙|앞으로는?|let'?s go with|we(?:'ll| will) use|decided?|from now on", re.I)
TODO_RE = re.compile(r"까지|내일|모레|다음 ?주|이번 ?주|주말|[월화수목금토일]요일|오전|오후|\d{1,2} ?시|\d{1,2}/\d{1,2}|\d{1,2}월 ?\d{1,2}일|마감|기한|잊지 ?말|챙겨|나중에|해야 ?(?:해|돼|함|겠|할)|해 ?둬|해 ?놔|예약|리마인드|할 ?일|todo|deadline|tomorrow|next week|by (?:mon|tue|wed|thu|fri|sat|sun)", re.I)


def read_tail(path):
    st = os.lstat(path)
    if not stat.S_ISREG(st.st_mode): return ""
    with open(path, "rb") as f:
        f.seek(max(st.st_size - TAIL, 0))
        return f.read(TAIL + 1).decode("utf-8", "replace")


def text_of(c):
    if isinstance(c, str): return c
    if isinstance(c, list): return "\n".join(x.get("text", "") for x in c if isinstance(x, dict) and x.get("type") == "text")
    return ""


def last_turn(raw):
    """(사용자 글, 그 뒤 답 글). 도구 결과·메타·명령 줄은 사용자 글로 치지 않는다."""
    user, asst = "", []
    for l in raw.split("\n"):
        try: d = json.loads(l)
        except ValueError: continue
        if not isinstance(d, dict) or d.get("isSidechain"): continue
        m = d.get("message") if isinstance(d.get("message"), dict) else {}
        if d.get("type") == "user" and not d.get("isMeta"):
            c = m.get("content")
            if isinstance(c, list) and any(isinstance(x, dict) and x.get("type") == "tool_result" for x in c): continue
            t = LEAD_TAGS.sub("", text_of(c)).strip()   # 앞에 붙은 <reply-to>…</reply-to> 같은 블록은 떼고 그 뒤 요청을 본다
            if not t or t.startswith(("<", "[Request interrupted", "Caveat:")): continue
            user, asst = t, []
        elif d.get("type") == "assistant" and user:
            t = text_of(m.get("content")).strip()
            if t: asst.append(t)
    return strip_bad(user)[:USER_CAP], strip_bad("\n".join(asst))[-ASST_CAP:]


def cmd_extract(tp, state, sid):
    user, asst = last_turn(read_tail(tp))
    if len(user) < 4 or not (DECIDE_RE.search(user) or TODO_RE.search(user)): return 0
    h = hashlib.sha1((sid + "\0" + user).encode("utf-8", "replace")).hexdigest()[:16]
    seen_p = os.path.join(state, "turnscan.seen")
    lk = locked(seen_p)   # 여러 세션이 동시에 끝나도 「같은 턴 한 번만」이 깨지지 않게
    try:
        with open(seen_p, encoding="utf-8") as f: seen = f.read().split()
    except OSError:
        seen = []
    if h in seen: return 0
    tmp = seen_p + ".%d" % os.getpid()
    with open(tmp, "w", encoding="utf-8") as f: f.write("\n".join((seen + [h])[-SEEN_KEEP:]) + "\n")
    os.replace(tmp, seen_p)
    lk.close()
    print(json.dumps({"sid": sid, "user": user, "asst": asst}, ensure_ascii=False))
    return 0


def cmd_prompt(job, tmpl, projfile, today):
    j = json.load(open(job, encoding="utf-8"))
    t = open(tmpl, encoding="utf-8").read()
    projs = "\n".join("- %s/%s: %s" % (a, b, c) for a, b, c in read_projects(projfile)[:40]) or "-"
    def clean(s): return s.replace("{{", "").replace("}}", "")
    print(t.replace("{{TODAY}}", today).replace("{{PROJECTS}}", clean(projs)).replace("{{USER}}", clean(j.get("user", ""))).replace("{{ASSISTANT}}", clean(j.get("asst", ""))))
    return 0


def scope_ok(s, reg, need_slug):
    tag, _, slug = s.partition("/")
    if not valid_tag(tag): return False
    if slug: return valid_slug(slug) and (tag, slug) in reg
    return not need_slug


def cmd_bump(path, mx):
    lk = locked(path)
    try:
        try: n = int(open(path).read().strip() or 0)
        except (OSError, ValueError): n = 0
        if n >= int(mx): return 3
        with open(path, "w") as f: f.write(str(n + 1))
        return 0
    finally:
        lk.close()


def cmd_parse(out, stage, todos_path, projfile, job):
    reg = {(t, s) for t, s, _ in read_projects(projfile)}
    try: user = json.load(open(job, encoding="utf-8")).get("user", "")
    except (OSError, ValueError): user = ""
    user_decided = bool(DECIDE_RE.search(user or ""))
    try: raw = open(out, encoding="utf-8", errors="replace").read()[:20000]
    except OSError: raw = ""
    T, D = [], []
    for l in raw.split("\n"):
        l = l.strip().strip("`").strip()
        if not l or has_bad(l) or looks_secret(l): continue
        p = [x.strip() for x in l.split("|")]
        if p[0] == "T" and len(p) in (5, 6) and len(T) < MAX_T:
            sc, imp, title, prompt = p[1:5]
            kind = p[5].casefold() if len(p) == 6 else ""   # 누구 몫(todos.md R23). 모르는 낱말이면 사용자 몫으로 둔다
            if scope_ok(sc, reg, False) and imp.isdigit() and 1 <= int(imp) <= 10 and 2 <= len(title) <= 60 and len(prompt) <= 120:
                T.append((sc, int(imp), title, prompt, "|" + kind if kind in ("decide", "act", "maru") else ""))
        elif p[0] == "D" and len(p) == 5 and len(D) < MAX_D:
            keys, sent, ctx, mode = p[1:]
            ks = [k.strip() for k in keys.split(",") if k.strip()]
            if ks and all(scope_ok(k, reg, True) for k in ks) and 4 <= len(sent) <= 160 and len(ctx) <= 200 and mode in ("ask", "auto"):
                if not user_decided: continue   # 사용자 글에 결정 단서가 없으면(답 글에서 나온 결정일 수 있다) 적지도 묻지도 않는다. 세션 끝 회고가 대화 전체를 보고 다시 가린다
                D.append(",".join(ks) + "|" + sent + "|" + ctx + "|" + mode)
    if D:
        with open(os.path.join(stage, "decisions.txt"), "w", encoding="utf-8") as f: f.write("\n".join(D) + "\n")
    if T:
        # apply_todos merge 는 낸 줄의 태그 항목을 통째로 바꾼다. 한 턴은 더하기만 해야 하므로 그 태그의 기존 줄을 앞에 함께 낸다.
        tags = {sc.partition("/")[0] for sc, *_ in T}
        cur = []
        try:
            st = os.lstat(todos_path)
            if stat.S_ISREG(st.st_mode) and st.st_size <= 65536:
                cur = [l for l in open(todos_path, encoding="utf-8").read().split("\n") if l.count("|") == 3]
        except OSError:
            pass
        keep = [l for l in cur if l.split("|")[0].partition("/")[0] in tags]
        share = load_rows(os.path.join(os.path.dirname(todos_path), "todos-maru.txt"))   # 마루 몫에 이미 있는 일도 더하지 않는다
        have = {title_key(l.split("|")[2]) for l in cur} | {title_key(x[2]) for x in share}   # 다른 태그에 같은 제목이 있어도 더하지 않는다(apply_todos 가 그쪽을 지운다)
        new = ["%s|%d|%s|%s%s" % (sc, imp, title, prompt, kind) for sc, imp, title, prompt, kind in T if title_key(title) not in have]
        if len(keep) + len(new) > TODO_NEW_MAX: new = []   # 넘치면 기존 할 일이 밀려나므로 이번 턴은 적지 않는다(세션 끝 회고가 고른다)
        if new:
            with open(os.path.join(stage, "todos.txt"), "w", encoding="utf-8") as f: f.write("\n".join(keep + new) + "\n")
        T = new
    print("T %d D %d" % (len(T), len(D)))
    return 0


def main(a):
    try:
        if len(a) == 5 and a[1] == "extract": return cmd_extract(a[2], a[3], a[4])
        if len(a) == 6 and a[1] == "prompt": return cmd_prompt(*a[2:])
        if len(a) == 7 and a[1] == "parse": return cmd_parse(*a[2:])
        if len(a) == 4 and a[1] == "bump": return cmd_bump(a[2], a[3])
    except Exception as e:
        print("turnscan: " + type(e).__name__, file=sys.stderr)
        return 1
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
