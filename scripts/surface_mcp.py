#!/usr/bin/env python3
# @MX:NOTE 마루 전용 MCP 서버(stdio JSON-RPC): 에이전트가 id 붙은 「단계」 부품을 내보내고 고치면 op 한 줄씩 <id>.surf.jsonl 에 덧붙인다(maru-surf/1)
# @MX:SPEC docs/specs/live-surface.md
# 표준 라이브러리만 쓴다. 환경: MARU_APP_SESSION(작업 공간 id), MARU_SURF_DIR(상태 폴더. 없으면 이 저장소의 data/state/app).
import json
import os
import re
import stat
import sys
import time

ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,31}$")
SESS_RE = re.compile(r"^[A-Za-z0-9-]{8,64}$")
LINE_MAX = 65536
FILE_MAX = 1048576
PARTS_MAX = 40
PATCHES_MAX = 40
KINDS = ("steps", "note")
STATES = ("wait", "run", "ok", "fail", "skip")
ITEMS_MAX = 40
KEEP_MAX = 524288   # 갈아엎을 때 남기는 최근 op 꼬리(바이트). 갈아엎은 뒤의 patch 가 앞의 put 을 잃지 않게
HELLO_DONE = False  # 이 서버 프로세스가 이 파일에 hello 를 썼는가(다시 띄운 서버는 첫 쓰기에 새 hello 를 쓴다)

PUT_DESC = (
    "Show or update a live progress panel in the Maru reading view. Use it when a task has 3 or more steps: "
    "call once at the start with a steps part (items with id, label, state wait|run|ok|fail|skip), "
    "then update with surface_patch at each step's start and end (batch changes into one call), "
    "and before the final answer settle every remaining step as ok, fail or skip. "
    "Parts are upserted by id (new ids go last). Part kinds: steps{id,t:'steps',title?,items:[{id,label,state,note?}]}, note{id,t:'note',text}. "
    "Ids match [a-z0-9][a-z0-9_-]{0,31}."
)
PATCH_DESC = (
    "Change parts of a surface made with surface_put, several at once. Each patch is {id, set}. "
    "id is a part id or 'partid.itemid'. For a step item set state/note/label; for a steps part set title; for a note part set text. "
    "Send all changes of one moment in a single call."
)
TOOLS = [
    {
        "name": "surface_put",
        "description": PUT_DESC,
        "inputSchema": {
            "type": "object",
            "properties": {
                "s": {"type": "string", "description": "surface id, e.g. main"},
                "title": {"type": "string"},
                "parts": {"type": "array", "items": {"type": "object"}},
            },
            "required": ["s", "parts"],
        },
    },
    {
        "name": "surface_patch",
        "description": PATCH_DESC,
        "inputSchema": {
            "type": "object",
            "properties": {
                "s": {"type": "string"},
                "patches": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {"id": {"type": "string"}, "set": {"type": "object"}},
                        "required": ["id", "set"],
                    },
                },
            },
            "required": ["s", "patches"],
        },
    },
]


def now_ms():
    return int(time.time() * 1000)


def state_dir():
    d = os.environ.get("MARU_SURF_DIR", "")
    if not d:
        d = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "state", "app")
    return d


def check_args(name, a):
    """형식만 가볍게 확인한다. 문제가 있으면 문자열(오류), 없으면 None."""
    if not isinstance(a, dict):
        return "arguments must be an object"
    s = a.get("s")
    if not isinstance(s, str) or not ID_RE.match(s):
        return "bad surface id s"
    if name == "surface_put":
        if "title" in a and not isinstance(a["title"], str):
            return "title must be a string"
        parts = a.get("parts")
        if not isinstance(parts, list) or len(parts) > PARTS_MAX:
            return "parts must be a list of at most %d" % PARTS_MAX
        for p in parts:
            if not isinstance(p, dict) or not isinstance(p.get("id"), str) or not ID_RE.match(p["id"]):
                return "bad part id"
            if p.get("t") not in KINDS:
                return "unknown part kind (use steps or note)"
            if p["t"] == "steps":
                if not isinstance(p.get("items"), list):
                    return "steps needs items"
                for it in p["items"]:
                    if not isinstance(it, dict) or not isinstance(it.get("id"), str) or not ID_RE.match(it["id"]):
                        return "bad item id"
                if len(p["items"]) > ITEMS_MAX:
                    return "steps has at most %d items" % ITEMS_MAX
                for it in p["items"]:
                    if not isinstance(it.get("label"), str) or len(it["label"]) > 80:
                        return "item label must be a string of at most 80 chars"
                    if it.get("state", "wait") not in STATES:
                        return "item state must be one of " + "|".join(STATES)
            elif not isinstance(p.get("text"), str):
                return "note needs text"
        return None
    pt = a.get("patches")
    if not isinstance(pt, list) or len(pt) > PATCHES_MAX:
        return "patches must be a list of at most %d" % PATCHES_MAX
    for x in pt:
        if not isinstance(x, dict) or not isinstance(x.get("id"), str) or not isinstance(x.get("set"), dict):
            return "each patch needs id and set"
        ids = x["id"].split(".")
        if len(ids) > 2 or not all(ID_RE.match(i) for i in ids):
            return "bad patch id"
        if "state" in x["set"] and x["set"]["state"] not in STATES:
            return "state must be one of " + "|".join(STATES)
    return None


# @MX:ANCHOR [surf-mcp-append] op 한 줄을 안전하게 덧붙인다(링크·남의 소유 거부, 모드 600, 1MB 넘으면 hello 로 갈아엎기)
# @MX:SPEC docs/specs/live-surface.md
# @MX:WARN 폴더·파일이 링크이거나 내 소유가 아니면 쓰지 않는다
# @MX:REASON 앱이 이 파일을 읽어 화면에 그리므로, 남이 끼워 넣을 수 있으면 에이전트가 만든 화면으로 위장된다
def append_op(op):
    """op 한 줄을 파일에 덧붙인다. 성공하면 None, 아니면 오류 글. 링크·남의 소유·보통 파일이 아니면 쓰지 않는다."""
    sid = os.environ.get("MARU_APP_SESSION", "")
    if not SESS_RE.match(sid):
        return "no Maru app session"
    d = state_dir()
    me = os.getuid()
    try:
        ds = os.lstat(d)
    except OSError:
        return "state folder missing"
    if stat.S_ISLNK(ds.st_mode) or not stat.S_ISDIR(ds.st_mode) or ds.st_uid != me:
        return "state folder not usable"
    path = os.path.join(d, sid + ".surf.jsonl")
    try:
        fs = os.lstat(path)
        if stat.S_ISLNK(fs.st_mode) or not stat.S_ISREG(fs.st_mode) or fs.st_uid != me:
            return "surface file not usable"
    except FileNotFoundError:
        pass
    except OSError:
        return "surface file not usable"
    line = json.dumps(op, ensure_ascii=False, separators=(",", ":")) + "\n"
    data = line.encode("utf-8")
    if len(data) > LINE_MAX:
        return "too large"
    try:
        fd = os.open(path, os.O_RDWR | os.O_APPEND | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    except OSError:
        return "cannot open surface file"
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_uid != me:
            return "surface file not usable"
        try:
            os.fchmod(fd, 0o600)
        except OSError:
            pass
        hello = (json.dumps({"v": 1, "op": "hello", "pid": os.getpid(), "at": now_ms()}, separators=(",", ":")) + "\n").encode()
        global HELLO_DONE
        if st.st_size + len(data) + len(hello) > FILE_MAX:
            # 앱은 1MB 를 넘는 파일을 읽지 않는다: 쓰기 전에 갈아엎되, 최근 op 꼬리(KEEP_MAX)는 남긴다(옛 hello 줄은 뺀다)
            n = min(st.st_size, KEEP_MAX)
            tail = os.pread(fd, n, st.st_size - n) if n else b""
            if n < st.st_size:   # 꼬리의 첫 줄은 잘렸을 수 있다: 첫 줄바꿈 뒤부터(없으면 남기지 않는다)
                nl = tail.find(b"\n")
                tail = tail[nl + 1:] if nl >= 0 else b""
            keep = b"".join(x + b"\n" for x in tail.split(b"\n") if x.startswith(b'{"v":1,"op":"p') and b'"op":"hello"' not in x)
            os.ftruncate(fd, 0)
            data = hello + keep + data
        elif st.st_size == 0 or not HELLO_DONE:
            data = hello + data
        os.write(fd, data)
        HELLO_DONE = True
    except OSError:
        return "write failed"
    finally:
        os.close(fd)
    return None


def call_tool(name, args):
    if name not in ("surface_put", "surface_patch"):
        return "unknown tool", True
    err = check_args(name, args)
    if err:
        return err, True
    op = {"v": 1, "op": "put" if name == "surface_put" else "patch", "s": args["s"], "at": now_ms()}
    if name == "surface_put":
        if "title" in args:
            op["title"] = args["title"]
        op["parts"] = args["parts"]
    else:
        op["patches"] = args["patches"]
    err = append_op(op)
    if err:
        return err, True
    return "ok", False


def reply(rid, result=None, error=None):
    m = {"jsonrpc": "2.0", "id": rid}
    if error is not None:
        m["error"] = error
    else:
        m["result"] = result
    sys.stdout.write(json.dumps(m, ensure_ascii=False, separators=(",", ":")) + "\n")
    sys.stdout.flush()


def handle(msg):
    if not isinstance(msg, dict):
        return
    method = msg.get("method")
    rid = msg.get("id")
    if method is None or rid is None:
        return  # 알림(notifications/initialized 등)이나 응답은 답하지 않는다
    p = msg.get("params")
    p = p if isinstance(p, dict) else {}
    if method == "initialize":
        ver = p.get("protocolVersion")
        reply(rid, {
            "protocolVersion": ver if isinstance(ver, str) else "2024-11-05",
            "capabilities": {"tools": {}},
            "serverInfo": {"name": "maru", "version": "1"},
        })
    elif method == "ping":
        reply(rid, {})
    elif method == "tools/list":
        reply(rid, {"tools": TOOLS})
    elif method == "tools/call":
        text, is_err = call_tool(p.get("name"), p.get("arguments"))
        reply(rid, {"content": [{"type": "text", "text": text}], "isError": is_err})
    else:
        reply(rid, error={"code": -32601, "message": "method not found"})


def main():
    for raw in sys.stdin:
        raw = raw.strip()
        if not raw:
            continue
        try:
            msg = json.loads(raw)
        except ValueError:
            continue
        try:
            handle(msg)
        except Exception:
            if isinstance(msg, dict) and msg.get("id") is not None:
                reply(msg["id"], error={"code": -32603, "message": "internal error"})


if __name__ == "__main__":
    main()
