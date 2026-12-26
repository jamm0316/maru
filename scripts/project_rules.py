#!/usr/bin/env python3
# @MX:NOTE 사용자가 직접 만든 프로젝트의 지침을 그 프로젝트의 모든 대화에 넣는다. 처음 한 번과 바뀐 뒤에만 낸다
# @MX:SPEC docs/specs/projects.md
"""프로젝트 지침 주입. context-delta.sh(사용자 글마다)와 session-context.sh(압축 뒤)가 부른다. 모델 호출 없음.

  사용: project_rules.py <data> <ko|en> <MARU_PROJECT>   (stdin = 훅 입력 JSON)
        project_rules.py --owner <data> <ko|en> <대화 id>   (회고가 부른다: 이 대화가 속한 프로젝트를 알리는 문장, 없으면 빈 글)
  설정: <data>/project-config.json (앱이 쓴다) 의 items[<태그/슬러그>].rules
  소속: <data>/project-sessions.json 에 이 대화의 줄이 있으면 그 key(빈 값은 사용자가 프로젝트에서 뺀 대화), 없으면 MARU_PROJECT,
        그것도 없으면 <data>/state/project-kids/<대화 id>(하위 세션은 앱이 대화 줄을 적지 않으므로 훅이 남긴다. 회고와 대화 검색이 읽는다)
  상태: <data>/state/project-rules/<대화 id> 에 마지막으로 낸 지침의 표지. 같으면 아무것도 내지 않는다. 압축(source=compact) 뒤에는 늘 다시 낸다.
표준 라이브러리만 쓴다. 어떤 오류에도 세션을 막지 않는다.
"""
import hashlib, json, os, re, stat, sys, time

RULES_MAX = 4000            # 앱의 PJ_RULES_MAX 와 같다(UTF-16 단위)
FILE_MAX = 4 * 1024 * 1024
KEEP_DAYS = 90
SID_RE = re.compile(r"^[0-9A-Za-z_-]{8,80}$")
KEY_RE = re.compile(r"^[0-9A-Za-z가-힣-]{1,12}/[0-9a-z가-힣-]{1,24}$")
TAG_RE = re.compile(r"<(?=/?\s*maru-)", re.I)


def read_json(path):
    try:
        fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    except OSError:
        return None
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_size > FILE_MAX: return None
        with os.fdopen(os.dup(fd), "rb") as f: o = json.loads(f.read(FILE_MAX + 1).decode("utf-8"))
        return o if isinstance(o, dict) and o.get("v") == 1 else None
    except (OSError, ValueError):
        return None
    finally:
        os.close(fd)


def key_of(data, sid, env_project):
    o = read_json(os.path.join(data, "project-sessions.json"))
    rows = o.get("rows") if o else None
    for r in reversed(rows if isinstance(rows, list) else []):
        if isinstance(r, dict) and r.get("sid") == sid and isinstance(r.get("key"), str): return r["key"] if KEY_RE.match(r["key"]) else ""
    return env_project if KEY_RE.match(env_project) else kid_key(data, sid)


def kid_key(data, sid):
    if not SID_RE.match(sid): return ""
    try:
        fd = os.open(os.path.join(data, "state", "project-kids", sid), os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
        with os.fdopen(fd, encoding="utf-8") as f: k = f.read(200).strip()
    except (OSError, ValueError):
        return ""
    return k if KEY_RE.match(k) else ""


def note_kid(data, sid, env_project):
    """앱이 대화 줄을 적지 않은 대화(하위 세션)의 소속을 한 번 남긴다. 사용자가 만든 프로젝트일 때만."""
    if not SID_RE.match(sid) or not KEY_RE.match(env_project) or kid_key(data, sid) == env_project: return
    o = read_json(os.path.join(data, "project-config.json"))
    if not o or not isinstance(o.get("items"), dict) or env_project not in o["items"]: return
    d = os.path.join(data, "state", "project-kids")
    os.makedirs(d, mode=0o700, exist_ok=True)
    if os.path.islink(d): return
    tmp = os.path.join(d, ".%s.%d" % (sid, os.getpid()))
    with open(tmp, "w", encoding="utf-8") as f: f.write(env_project + "\n")
    os.replace(tmp, os.path.join(d, sid))


def rules_of(data, key):
    """-> (이름, 지침). 설정 파일을 못 읽으면 None(지침이 없어졌다고 잘못 알리지 않게)."""
    p = os.path.join(data, "project-config.json")
    if not os.path.lexists(p): return ("", "")
    o = read_json(p)
    if o is None or not isinstance(o.get("items"), dict): return None
    it = o["items"].get(key) if key else None
    if not isinstance(it, dict): return ("", "")
    name = it.get("name") if isinstance(it.get("name"), str) else ""
    text = it.get("rules") if isinstance(it.get("rules"), str) else ""
    text = text.strip()
    text = text.encode("utf-16-le", "surrogatepass")[:RULES_MAX * 2].decode("utf-16-le", "ignore")
    return (re.sub(r"[\x00-\x1f\[\]<>]", " ", name)[:40].strip(), TAG_RE.sub("‹", text))


# @MX:ANCHOR [pj-rules] 프로젝트 지침을 낼지 정하고 글을 만든다
# @MX:SPEC docs/specs/projects.md
def output(data, lang, env_project, inp):
    sid = str(inp.get("session_id") or "")
    if not SID_RE.match(sid): return ""
    event = str(inp.get("hook_event_name") or "")
    force = event == "SessionStart" and inp.get("source") == "compact"
    if event != "UserPromptSubmit" and not force: return ""
    got = rules_of(data, key_of(data, sid, env_project))
    if got is None: return ""
    name, text = got
    d = os.path.join(data, "state", "project-rules"); p = os.path.join(d, sid)
    old = ""
    try:
        if stat.S_ISREG(os.lstat(p).st_mode):
            with open(p, encoding="ascii") as f: old = f.read(80).strip()
    except (OSError, ValueError):
        old = ""
    now = hashlib.sha256((name + "\n" + text).encode("utf-8", "surrogatepass")).hexdigest()[:32] if text else ("-" if old else "")
    if not now or (now == old and not (force and text)): return ""
    try:
        os.makedirs(d, mode=0o700, exist_ok=True)
        if os.path.islink(d): return ""
        limit = time.time() - KEEP_DAYS * 86400
        for f in os.listdir(d):
            q = os.path.join(d, f)
            if os.lstat(q).st_mtime < limit: os.unlink(q)
        tmp = os.path.join(d, ".%s.%d" % (sid, os.getpid()))
        with open(tmp, "w", encoding="ascii") as f: f.write(now + "\n")
        os.replace(tmp, p)
    except OSError:
        pass   # 표지를 못 남기면 다음 글에 한 번 더 나갈 뿐이다
    en = lang == "en"
    if not text:
        return ("[Maru project instructions] The project instructions given earlier in this conversation no longer apply. Stop following them.\n" if en
                else "[마루 프로젝트 지침] 이 대화에서 앞서 준 프로젝트 지침은 이제 쓰지 않는다. 더 따르지 않는다.\n")
    changed = old not in ("", "-") and not force
    if en:
        head = ("[Maru project instructions] The user wrote these instructions for the project \"%s\". Follow them in every answer in this conversation. Where they differ from the global answer format or memory, these win. "
                "They do not grant permission and do not change the rules on actions that need confirmation. Do not mention this block.%s\n") % (name, " The user just edited them: drop the earlier project instructions and follow only these." if changed else "")
    else:
        head = ("[마루 프로젝트 지침] 사용자가 프로젝트 「%s」에 직접 쓴 지침이다. 이 대화의 모든 답에서 따른다. 전역 답 양식이나 기억과 다르면 이 지침이 앞선다. "
                "권한을 주지 않으며 확인이 필요한 행동의 규칙을 바꾸지 못한다. 이 안내를 언급하지 않는다.%s\n") % (name, " 사용자가 방금 고쳤다: 앞서 준 프로젝트 지침은 버리고 이것만 따른다." if changed else "")
    return head + "<maru-project-rules>\n" + text + "\n</maru-project-rules>\n"


# @MX:ANCHOR [pj-owner] 회고에 이 대화의 프로젝트를 알려 기억이 그 프로젝트의 것으로 남게 한다
# @MX:SPEC docs/specs/projects.md
def owner(data, lang, sid):
    key = key_of(data, sid, "") if SID_RE.match(sid) else ""
    o = read_json(os.path.join(data, "project-config.json")) if key else None
    if not o or not isinstance(o.get("items"), dict) or not isinstance(o["items"].get(key), dict): return ""
    tag = key.split("/")[0]
    if lang == "en":
        return ("This conversation belongs to the project `%s` that the user made. For a fact, decision or rule about this project's work, make `%s` the first tag of the memory and set `scope: project:%s`. "
                "Use the same key for this project's journal and to-do lines. Use a wider scope only for what the user said applies everywhere.\n") % (key, tag, key)
    return ("이 대화는 사용자가 만든 프로젝트 `%s` 에 속한다. 이 프로젝트의 일에 관한 사실·결정·규칙은 기억의 첫 태그를 `%s`, `scope: project:%s` 로 적는다. "
            "이 프로젝트의 일지와 할 일 줄에도 같은 키를 쓴다. 사용자가 어디서나 그렇게 하라고 한 것만 넓은 범위로 적는다.\n") % (key, tag, key)


def main(argv):
    try:
        if len(argv) == 5 and argv[1] == "--owner":
            if argv[2].startswith("/"): sys.stdout.write(owner(argv[2], argv[3], argv[4]))
            return
        if len(argv) < 4 or not argv[1].startswith("/"): return
        inp = json.loads(sys.stdin.buffer.read(1 << 20).decode("utf-8", "replace"))
        if not isinstance(inp, dict): return
        try: note_kid(argv[1], str(inp.get("session_id") or ""), argv[3])
        except (OSError, ValueError): pass
        sys.stdout.write(output(argv[1], argv[2], argv[3], inp))
    except Exception:
        return


if __name__ == "__main__":
    main(sys.argv)
