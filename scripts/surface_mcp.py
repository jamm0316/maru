#!/usr/bin/env python3
# @MX:NOTE 마루 전용 MCP 서버(stdio JSON-RPC): 에이전트가 id 붙은 「단계」 부품을 내보내고 고치면 op 한 줄씩 <id>.surf.jsonl 에 덧붙인다(maru-surf/1)
# @MX:SPEC docs/specs/live-surface.md
# 표준 라이브러리만 쓴다. 환경: MARU_APP_SESSION(작업 공간 id), MARU_SURF_DIR(상태 폴더. 없으면 이 저장소의 data/state/app).
import hashlib
import hmac
import json
import os
import re
import signal
import stat
import sys
import time

ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,31}$")
SESS_RE = re.compile(r"^[A-Za-z0-9-]{8,64}$")
TASK_RE = re.compile(r"^[A-Za-z0-9_-]{1,80}$")  # steps 항목의 백그라운드 작업 id(live-surface.md R25)
LINE_MAX = 65536
FILE_MAX = 1048576
PARTS_MAX = 40
PATCHES_MAX = 40
KINDS = ("steps", "note", "stat", "kv", "bar", "card", "check", "warn", "table", "chart", "range", "strip")
STATES = ("wait", "run", "ok", "fail", "skip")
# 새 부품의 글 칸 상한(앱 app/lib/surface-talk.js 의 SURF_* 와 같은 값). (최대 글자, 필수 여부)
TEXT_LIM = {
    "stat": {"label": (30, True), "value": (20, True), "note": (40, False)},
    "kv": {"label": (30, True), "value": (200, True)},
    "bar": {"label": (30, True)},
    "card": {"title": (40, True), "desc": (160, False), "tag": (24, False)},
    "warn": {"text": (300, True), "cond": (120, False)},
}
LIST_ITEM = {  # 목록 부품: (항목 상한, 항목의 글 칸, 항목의 수 칸)
    "check": (40, {"label": (60, True), "why": (120, False)}, ()),
    "range": (40, {"label": (30, True)}, ("low", "high")),
    "strip": (40, {"head": (30, True), "value": (60, True), "small": (120, False)}, ()),
}
NUM_TEXT = {"strip": ("value",)}  # 목록 항목에서 수도 받는 글 칸(앱 surfpDots). 나머지는 글만
TRENDS = ("up", "down", "flat", "warn")
ICONS = ("sun", "cloud", "rain", "snow", "storm", "wind", "fog", "moon", "up", "down", "flat", "check", "warn",
         "clock", "calendar", "money", "home", "user", "file", "star")  # 앱 SURF_ICONS 와 같다
TABLE_COLS = 8
TABLE_ROWS = 100
CELL_MAX = 200
CHART_PTS = 60
TITLE_MAX = 60
UNIT_MAX = 12
POINT_LABEL_MAX = 30
CHARTS_MAX = 3
TABLES_MAX = 12
# patch 필드 이름별 글자 상한(앱에서 그 필드의 상한 중 가장 큰 값). 부품 종류를 서버가 모르므로 이름으로 본다
PATCH_LIMITS = {
    "state": 8, "value": 200, "note": 120, "trend": 8, "label": 80, "max": 30, "title": 60, "desc": 160, "tag": 24,
    "text": 300, "cond": 120, "why": 120, "low": 30, "high": 30, "icon": 8, "head": 30, "small": 120, "task": 80,
}
CHECK_STATES = ("ok", "no", "skip")
PATCH_FIELDS = {  # patch 가 바꾸는 필드(앱과 같다). table·chart 는 put 으로 통째 교체
    "stat": ("value", "note", "trend", "label"), "kv": ("value", "label"), "bar": ("value", "max", "label"),
    "card": ("title", "desc", "tag"), "warn": ("text", "cond"),
}
ITEMS_MAX = 40
KEEP_MAX = 524288   # 갈아엎을 때 남기는 최근 op 꼬리(바이트). 갈아엎은 뒤의 patch 가 앞의 put 을 잃지 않게
HELLO_DONE = False  # 이 서버 프로세스가 이 파일에 hello 를 썼는가(다시 띄운 서버는 첫 쓰기에 새 hello 를 쓴다)

PUT_DESC = (
    "Show or update a live panel in the Maru reading view. Use it when a task has 2 or more steps: "
    "call once at the start with a steps part (items with id, label, state wait|run|ok|fail|skip), "
    "then update with surface_patch at each step's start and end (batch changes into one call), "
    "and before the final answer settle every remaining step as ok, fail or skip. "
    "Parts are upserted by id (new ids go last). Kinds: "
    "steps{title?,items:[{id,label,state,note?,task?}]} (task: background task id, see the server instructions), note{text}, stat{label,value,note?,trend?:up|down|flat|warn}, kv{label,value}, "
    "bar{label,value,max}, card{title,desc?,tag?}, check{items:[{id,state:ok|no|skip,label,why?}]}, warn{text,cond?}, "
    "table{title?,head:[..],rows:[[..]],align?}, chart{kind:line|bars,title,unit?,points:[{label,value}]}, "
    "range{items:[{id,label,low,high,icon?}]}, strip{items:[{id,head,value,small?,icon?}]}; every part has id and t. "
    "Numbers or tables that change during work: put them first, then fix with surface_patch. "
    "Ids match [a-z0-9][a-z0-9_-]{0,31}. "
    "Templates: instead of (or before) parts, pass template + data and the server expands it into standard parts; "
    "one template per call, array fields are fixed-order rows, trailing ? fields may be left off. "
    "progress{steps:[[label,state?,note?]],bar?:[label,value,max],note?,warn?} -> parts steps,bar,note,warn; "
    "compare{head:[..],rows:[[..]],pick?:[title,desc?,tag?],warn?} -> table,pick(card),warn; "
    "status{stats:[[label,value,note?,trend?]],bars?:[[label,value,max]],checks?:[[label,state,why?]],warn?} "
    "-> st1..,b1..,check,warn. "
    "In plain parts, list items may also be rows: steps [id,label,state?,note?], check [id,state,label,why?], "
    "range [id,label,low,high,icon?], strip [id,head,value,small?,icon?]."
)
PATCH_DESC = (
    "Change parts made with surface_put, several at once; each patch is {id, set}. "
    "id is a part id or 'partid.itemid' (for example steps.find, not find). steps item: state/note/label/task; steps: title; note: text; "
    "stat: value/note/trend/label; kv: value/label; bar: value/max/label; card: title/desc/tag; warn: text/cond; "
    "check item: state/label/why; range item: label/low/high/icon; strip item: head/value/small/icon. "
    "table and chart cannot be patched: put the whole part again. One call per moment."
)
ASK_DESC = (
    "Ask the user and wait for the answer, inside the Maru reading view: a card with up to 4 inputs and Skip / Send buttons. "
    "Use it when you cannot go on without a choice or a short value from the user (a deploy target, a name, which option). "
    "parts: select{id,t:'select',label,options:[2-6 short texts],rec?} (rec: one option shown as suggested, never picked for the user) "
    "and field{id,t:'field',label,hint?,max?(1-300, default 200),opt?(true: may be left empty)}; ids match [a-z0-9][a-z0-9_-]{0,31}. "
    "s: the surface id of your checklist, so the answers are kept there as a table. "
    "The call blocks until the user sends, skips or the time runs out (wait seconds, 30-540, default 540). "
    "The result is JSON: action answer (values by part id), skip, or timeout. On skip or timeout do not ask again now. "
    "Never ask for passwords, keys or tokens. If the reading view cannot show the card, the call fails at once: then ask in your answer text instead."
)
CONN_DESC = (
    "Ask the user to connect something you are blocked on, inside the Maru app: a card in this chat with a button. The app writes the card's text and checks the real state first, "
    "so call this when a task the user asked for needs access you do not have (Calendar or Reminders not allowed, a macOS permission error such as -1743, "
    "a service whose MCP server needs authentication). Do not tell the user to open System Settings or a terminal instead. "
    "kind: calendar, reminders, automation (control one Mac app; name = its English app name, e.g. Notes), accessibility, screen (Screen Recording), "
    "connector (a service; name = its name in the MCP list without the 'claude.ai ' prefix, e.g. Gmail). "
    "asked: true only when the user's latest message itself asks for the thing that needs this connection. "
    "The call blocks until the user finishes, declines, or 9 minutes pass. The result is JSON with action and a note that says what to do next. "
    "One card at a time. Never call it for something the task does not need, and never ask for passwords or tokens."
)
CONN_KINDS = ("calendar", "reminders", "automation", "accessibility", "screen", "connector")
CONN_NAMED = ("automation", "connector")
CONN_NAME_MAX = 40
CONN_WAIT = 540
CONN_ACTIONS = ("connected", "already", "skip", "rest", "refused", "space", "unknown")
CONN_NOTES = {
    "connected": "It is connected now. Go on with the task.",
    "connector": "It is connected, but this conversation sees it only after it is reopened. The app shows a button for that. End your turn now with one short sentence that says so. Do not retry the service in this turn.",
    "already": "The app sees this permission as already on, so no card was shown. If the task still fails, the cause is something else; tell the user what failed. For a connector, the user may need to open a new chat.",
    "skip": "The user chose not to connect it now. Do not ask again. Go on without it, or say in one sentence what is missing.",
    "rest": "The user declined this in the last 7 days, so no card was shown. Do not push. Go on without it, or say in one sentence what is missing.",
    "refused": "macOS did not allow it. The card stays with a button to System Settings. Do not ask again now; say in one sentence what is missing.",
    "space": "This is a company space, so the personal calendar and reminders are not offered here. Go on without them.",
    "unknown": "The app could not find it or could not check it, so no connection was made. Tell the user in one sentence what is missing.",
    "timeout": "No answer yet. The card stays in the chat, and the user can press it later to go on. End your turn with one short sentence that says what is waiting.",
}
CONN_NOT_HERE = "the connection card can't be shown here (this session is not running in the Maru app). Say in your answer what is missing instead."
# 서버 지시문(initialize 의 instructions): Claude Code 가 시스템 프롬프트에 넣는다. 도구 설명과 달리 도구가 미뤄져도 보인다(live-surface.md R26)
# @MX:ANCHOR [surf-mcp-bg] 백그라운드로 돌리고 대화를 이어 가는 규칙(모든 앱 세션)
# @MX:SPEC docs/specs/live-surface.md
INSTRUCTIONS = (
    "Background work in the Maru app: the user must be able to keep talking while you work. Keep your own turns short.\n"
    "- Answer directly only when you can do it from what you already know or with one or two quick reads. "
    "Anything more (a search across files, reading several files, running commands, web lookups, a build, a test, an install) "
    "goes to a subagent with run_in_background (or a shell command with run_in_background). "
    "Give it the full task and what to report. A lead session hands project work to a child session (maru open / maru tell) as before. "
    "Do not wait for it with sleep or polling, and do not do the same work yourself.\n"
    "- Show progress as a checklist of work units, the way a person would plan the job, not as tool calls. "
    "Before your first tool call in a turn, surface_put a steps part with every unit you plan (one item is fine for a single lookup; tool calls are held until it is on screen), "
    "each named in a few words of the user's language for what it achieves (for example: write the script, run A on 149 items, compare and report). "
    "Never name a tool, a command or a file path as an item, and do not add an item per tool call. "
    "Put the unit you start in state run and the rest in wait; patch each item to ok or fail as it ends, and if the plan changes, surface_put the whole steps part again with the same surface id (patch cannot add an item). "
    "One request has one checklist: start it with a new surface id (for example bg-1, not main) and keep that id for the rest of the request. "
    "When the plan changes, or the user adds a request while your checklist is still open, surface_put the whole updated steps part with that same id; "
    "never start a second checklist in the same turn (the app shows only the last one).\n"
    "- For a unit you run in the background, set that item's task to the id the tool result gave (the agent id or the background shell id) "
    "with surface_patch on that item (set task), in the same surface. "
    "For a child session, run `maru ws list` after `maru open` and set task to ws-<id>, using the id from that list. Never invent a task name. "
    "Keep the item in wait, and do not say it is in progress, until `maru ws list` shows the state 'open' for that session ('starting' means keep waiting). "
    "If the state is 'start stuck', tell the user. The app turns the item to fail if the child session is stuck on its start screen. Patch the item yourself when the child's report comes.\n"
    "- Never end a turn by saying you are still working on something (organizing, checking, writing) unless a background job for it is running and shown in the checklist. "
    "If you are not running anything, finish the work in this turn and give the result; a reminder about being quiet is not a reason to stop early.\n"
    "- Before your final answer, patch every item still in wait or run to ok, fail or skip "
    "(handing work to a child session is ok once maru open or maru tell succeeded; an item you track with a task can stay open). "
    "The app shows an item left open at the end of the turn as 'unconfirmed', which the user reads as unfinished work.\n"
    "- Then end the turn with one short sentence in the user's language: what runs, and that they can keep talking.\n"
    "- When the completion notification arrives, the app turns the matching item to ok (completed) or fail (failed, killed, stopped) by itself. "
    "Read the result and answer the user's question with it, as you would have answered directly.\n"
    "- Answer new user messages while jobs run. Do not start a second copy of a job that is still running.\n"
    "- Blocked by a missing permission or connection (Calendar, Reminders, controlling a Mac app, Accessibility, Screen Recording, a service that needs sign-in): "
    "call the connect tool instead of telling the user to change settings."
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
                "template": {"type": "string", "enum": ["progress", "compare", "status"]},
                "data": {"type": "object"},
            },
            "required": ["s"],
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
    {
        "name": "surface_ask",
        "description": ASK_DESC,
        "inputSchema": {
            "type": "object",
            "properties": {
                "s": {"type": "string", "description": "surface id of your checklist"},
                "title": {"type": "string"},
                "parts": {"type": "array", "items": {"type": "object"}},
                "wait": {"type": "integer", "minimum": 30, "maximum": 540},
            },
            "required": ["parts"],
        },
    },
    {
        "name": "connect",
        "description": CONN_DESC,
        "inputSchema": {
            "type": "object",
            "properties": {
                "kind": {"type": "string", "enum": list(CONN_KINDS)},
                "name": {"type": "string", "description": "app or service name; only for automation and connector"},
                "asked": {"type": "boolean"},
            },
            "required": ["kind"],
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


def is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and abs(v) <= 1e12 and v == v


def ulen(s):
    return len(s.encode("utf-16-le", "surrogatepass")) // 2


def norm(v):
    """앱 surfpFit 처럼 공백을 하나로 줄이고 앞뒤를 지운 글."""
    return " ".join(str(v).split())


def finite(v):
    return not isinstance(v, float) or (v == v and abs(v) != float("inf"))


def text_ok(v):
    return isinstance(v, (str, int, float)) and not isinstance(v, bool) and finite(v)


def check_text(v, mx, req, what, num=False):
    """글 칸 하나. 글(num 이면 수도)만 받고, 공백을 지운 글이 비면(필수) 거부, mx(UTF-16 단위)를 넘으면 거부."""
    ok = isinstance(v, str) or (num and text_ok(v))
    if v is None or (isinstance(v, str) and not v.strip()):
        return "%s is required" % what if req else None
    if not ok:
        return "%s must be %s" % (what, "text or number" if num else "text")
    n = norm(v)
    if not n:
        return "%s is required" % what if req else None
    if ulen(n) > mx:
        return "%s must be at most %d chars" % (what, mx)
    return None


def check_fields(o, lim, where, numf=None):
    for f, (mx, req) in lim.items():
        err = check_text(o.get(f), mx, req, "%s %s" % (where, f), numf is None or f in numf)
        if err:
            return err
    return None


def check_enum(v, allowed, what):
    """trend·icon: 없으면 통과, 있으면 글이고 허용 목록 안(앱처럼 앞뒤 공백·대소문자 무시)."""
    if v is None or v == "":
        return None
    if not isinstance(v, str) or v.strip().lower() not in allowed:
        return "%s must be one of %s" % (what, "|".join(allowed))
    return None


def check_new_part(p):
    """steps·note 밖의 부품 형식을 가볍게 확인한다(앱이 다시 정리한다). 문제가 있으면 문자열."""
    t = p["t"]
    if t in TEXT_LIM:
        err = check_fields(p, TEXT_LIM[t], t)
        if err:
            return err
        if t == "stat":
            err = check_enum(p.get("trend"), TRENDS, "stat trend")
            if err:
                return err
        if t == "bar" and not (is_num(p.get("value")) and is_num(p.get("max")) and p["max"] > 0):
            return "bar needs numeric value and max > 0"
        return None
    if t in LIST_ITEM:
        mx, lim, nums = LIST_ITEM[t]
        items = p.get("items")
        if not isinstance(items, list) or not items or len(items) > mx:
            return "%s needs 1 to %d items" % (t, mx)
        seen = set()
        for it in items:
            if not isinstance(it, dict) or not isinstance(it.get("id"), str) or not ID_RE.match(it["id"]):
                return "bad item id"
            if it["id"] in seen:
                return "duplicate item id " + it["id"]
            seen.add(it["id"])
            err = check_fields(it, lim, t + " item", NUM_TEXT.get(t, ()))
            if err:
                return err
            if t in ("range", "strip"):
                err = check_enum(it.get("icon"), ICONS, t + " item icon")
                if err:
                    return err
            if t == "check" and it.get("state") not in CHECK_STATES:
                return "check state must be one of " + "|".join(CHECK_STATES)
            for f in nums:
                if not is_num(it.get(f)):
                    return "%s item %s must be a number" % (t, f)
        return None
    if t == "table":
        head, rows = p.get("head"), p.get("rows")
        if not isinstance(head, list) or not head or len(head) > TABLE_COLS:
            return "table head must be 1 to %d columns" % TABLE_COLS
        if not isinstance(rows, list) or len(rows) > TABLE_ROWS or not all(isinstance(r, list) for r in rows):
            return "table rows must be at most %d lists" % TABLE_ROWS
        for c in head + [c for r in rows for c in r]:
            if not text_ok(c) or ulen(norm(c)) > CELL_MAX:
                return "table cells must be text of at most %d chars" % CELL_MAX
        if not any(norm(c) for c in head):
            return "table head must have at least one non-empty column"
        return check_text(p.get("title"), TITLE_MAX, False, "table title")
    pts = p.get("points")  # chart
    if p.get("kind") not in ("line", "bars"):
        return "chart kind must be line or bars"
    if not isinstance(pts, list) or not pts or len(pts) > CHART_PTS:
        return "chart needs 1 to %d points" % CHART_PTS
    for q in pts:
        if not isinstance(q, dict):
            return "chart point must be an object"
        err = check_text(q.get("label"), POINT_LABEL_MAX, True, "chart point label")
        if err:
            return err
    err = check_text(p.get("title"), TITLE_MAX, False, "chart title")
    return err or check_text(p.get("unit"), UNIT_MAX, False, "chart unit")


ROW_FIELDS = {  # R23: 목록 부품 항목의 줄 배열 칸 순서(앞의 nreq 칸은 필수)
    "steps": (("id", "label", "state", "note"), 2),
    "check": (("id", "state", "label", "why"), 3),
    "range": (("id", "label", "low", "high", "icon"), 4),
    "strip": (("id", "head", "value", "small", "icon"), 3),
}
TEMPLATES = ("progress", "compare", "status")


def row_obj(row, names, nreq, what):
    """줄 배열 하나를 객체로. (객체, 오류). 칸이 넘치거나 필수 칸이 비면 오류, 빈(None) 칸은 뺀다."""
    if not isinstance(row, list):
        return None, "%s must be an array" % what
    if len(row) > len(names):
        return None, "%s has at most %d fields (%s)" % (what, len(names), ",".join(names))
    if len(row) < nreq or any(v is None for v in row[:nreq]):
        return None, "%s needs %s" % (what, ",".join(names[:nreq]))
    return {n: v for n, v in zip(names, row) if v is not None}, None


# @MX:ANCHOR [surf-mcp-rows] R23 일반 parts 의 목록 부품 항목(줄 배열)을 객체로 바꾼다. 파일에는 객체만 쓴다
# @MX:SPEC docs/specs/live-surface.md
def rows_to_items(p):
    """부품 하나의 items 안 줄 배열을 객체로 바꾼다(제자리). 오류 글 또는 None."""
    spec = ROW_FIELDS.get(p.get("t"))
    items = p.get("items")
    if not spec or not isinstance(items, list):
        return None
    out = []
    for it in items:
        if isinstance(it, list):
            it, err = row_obj(it, spec[0], spec[1], p["t"] + " item")
            if err:
                return err
        out.append(it)
    p["items"] = out
    return None


def tpl_rows(data, key, names, nreq, what, required=False):
    """템플릿 data 의 줄 배열 목록 하나를 객체 목록으로. (목록, 오류)."""
    v = data.get(key)
    if v is None:
        return ([], "%s is required" % what) if required else ([], None)
    if not isinstance(v, list) or (required and not v):
        return [], "%s must be a non-empty array of rows" % what
    out = []
    for r in v:
        o, err = row_obj(r, names, nreq, what + " row")
        if err:
            return [], err
        out.append(o)
    return out, None


def tpl_warn(data):
    """warn: 글, 또는 [text, cond?]. (부품 또는 None, 오류)."""
    w = data.get("warn")
    if w is None:
        return None, None
    if isinstance(w, str):
        w = [w]
    o, err = row_obj(w, ("text", "cond"), 1, "warn")
    return (dict(o, id="warn", t="warn"), None) if not err else (None, err)


# @MX:ANCHOR [surf-mcp-template] R22 템플릿(progress·compare·status)을 표준 부품 목록으로 펼친다. 파일에는 펼친 부품만 남는다
# @MX:SPEC docs/specs/live-surface.md
def expand_template(tpl, data):
    """(부품 목록, 오류). 펼친 부품의 칸 검사는 check_args 의 부품 검사가 한다."""
    if tpl not in TEMPLATES:
        return None, "unknown template (use " + ", ".join(TEMPLATES) + ")"
    if not isinstance(data, dict):
        return None, "template needs data (object)"
    parts = []
    if tpl == "progress":
        rows, err = tpl_rows(data, "steps", ("label", "state", "note"), 1, "steps", True)
        if err:
            return None, err
        items = []
        for i, r in enumerate(rows):
            r["id"] = "s%d" % (i + 1)
            r.setdefault("state", "wait")
            items.append(r)
        parts.append({"id": "steps", "t": "steps", "items": items})
        if data.get("bar") is not None:
            o, err = row_obj(data["bar"], ("label", "value", "max"), 3, "bar")
            if err:
                return None, err
            parts.append(dict(o, id="bar", t="bar"))
        if data.get("note") is not None:
            parts.append({"id": "note", "t": "note", "text": data["note"]})
    elif tpl == "compare":
        if not isinstance(data.get("head"), list) or not isinstance(data.get("rows"), list):
            return None, "compare needs head (array) and rows (array of arrays)"
        parts.append({"id": "table", "t": "table", "head": data["head"], "rows": data["rows"]})
        if data.get("pick") is not None:
            o, err = row_obj(data["pick"], ("title", "desc", "tag"), 1, "pick")
            if err:
                return None, err
            parts.append(dict(o, id="pick", t="card"))
    else:
        stats, err = tpl_rows(data, "stats", ("label", "value", "note", "trend"), 2, "stats", True)
        if err:
            return None, err
        for i, r in enumerate(stats):
            parts.append(dict(r, id="st%d" % (i + 1), t="stat"))
        bars, err = tpl_rows(data, "bars", ("label", "value", "max"), 3, "bars")
        if err:
            return None, err
        for i, r in enumerate(bars):
            parts.append(dict(r, id="b%d" % (i + 1), t="bar"))
        checks, err = tpl_rows(data, "checks", ("label", "state", "why"), 2, "checks")
        if err:
            return None, err
        if checks:
            items = []
            for i, r in enumerate(checks):
                it = {"id": "c%d" % (i + 1), "state": r["state"], "label": r["label"]}
                if "why" in r:
                    it["why"] = r["why"]
                items.append(it)
            parts.append({"id": "check", "t": "check", "items": items})
    w, err = tpl_warn(data)
    if err:
        return None, err
    if w:
        parts.append(w)
    return parts, None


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
        if "template" in a or "data" in a:
            if "template" not in a:
                return "data needs template"
            if parts is not None and not isinstance(parts, list):
                return "parts must be a list of at most %d" % PARTS_MAX
            tparts, err = expand_template(a.get("template"), a.get("data"))
            if err:
                return err
            tids = {p["id"] for p in tparts}
            if any(isinstance(p, dict) and isinstance(p.get("id"), str) and p["id"] in tids for p in (parts or [])):
                return "part id collides with a template part id"
            parts = tparts + (parts or [])
            a["parts"] = parts
            for k in ("template", "data"):
                a.pop(k, None)
        elif parts is None:
            return "parts or template is required"
        if not isinstance(parts, list) or len(parts) > PARTS_MAX:
            return "parts must be a list of at most %d" % PARTS_MAX
        kinds_seen = {"chart": set(), "table": set()}
        for p in parts:
            if not isinstance(p, dict) or not isinstance(p.get("id"), str) or not ID_RE.match(p["id"]):
                return "bad part id"
            err = rows_to_items(p)
            if err:
                return err
            if p.get("t") not in KINDS:
                return "unknown part kind (use " + ", ".join(KINDS) + ")"
            if p["t"] in kinds_seen:
                kinds_seen[p["t"]].add(p["id"])
                if len(kinds_seen["chart"]) > CHARTS_MAX:
                    return "a surface has at most %d charts" % CHARTS_MAX
                if len(kinds_seen["table"]) > TABLES_MAX:
                    return "a surface has at most %d tables" % TABLES_MAX
            if p["t"] not in ("steps", "note"):
                err = check_new_part(p)
                if err:
                    return err
            elif p["t"] == "steps":
                if not isinstance(p.get("items"), list):
                    return "steps needs items"
                for it in p["items"]:
                    if not isinstance(it, dict) or not isinstance(it.get("id"), str) or not ID_RE.match(it["id"]):
                        return "bad item id"
                if len(p["items"]) > ITEMS_MAX:
                    return "steps has at most %d items" % ITEMS_MAX
                if len({it["id"] for it in p["items"]}) != len(p["items"]):
                    return "steps item ids must be unique"
                for it in p["items"]:
                    err = check_text(it.get("label"), 80, True, "item label") or check_text(it.get("note"), 120, False, "item note")
                    if err:
                        return err
                    if it.get("state", "wait") not in STATES:
                        return "item state must be one of " + "|".join(STATES)
                    if "task" in it and not (isinstance(it["task"], str) and TASK_RE.match(it["task"])):
                        return "item task must match [A-Za-z0-9_-]{1,80}"
            else:
                err = check_text(p.get("text"), 300, True, "note text")
                if err:
                    return err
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
        if "state" in x["set"] and x["set"]["state"] not in STATES + CHECK_STATES:
            return "state must be one of " + "|".join(STATES) + " (check: ok|no|skip)"
        if "task" in x["set"] and not (isinstance(x["set"]["task"], str) and (x["set"]["task"] == "" or TASK_RE.match(x["set"]["task"]))):
            return "task must match [A-Za-z0-9_-]{1,80} (or be empty to remove it)"
        known = [f for f in x["set"] if f in PATCH_LIMITS]
        if not known:
            return "set has no known field (" + ", ".join(sorted(PATCH_LIMITS)) + ")"
        for f in known:
            v = x["set"][f]
            if isinstance(v, str) or (text_ok(v) and not isinstance(v, str)):
                if ulen(norm(v)) > PATCH_LIMITS[f]:
                    return "%s must be at most %d chars" % (f, PATCH_LIMITS[f])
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


# 이 프로세스가 받은 마지막 put 의 모양(서피스 id -> [(부품 id, 항목 id 목록)]). patch id 를 맞춰 보는 데만 쓴다(live-surface R29)
SHAPES = {}


def put_shape(parts):
    return [(p.get("id"), [i.get("id") for i in p.get("items") or [] if isinstance(i, dict)] if p.get("t") in ("steps", "check", "range", "strip") else []) for p in parts if isinstance(p, dict)]  # 앱의 surfpBareId 와 같은 종류만


def resolve_patch_ids(s, patches):
    """patch id 를 이 프로세스가 받은 put 과 맞춘다(live-surface R29). 부품 id 가 아니고 항목 하나와만 맞는 점 없는 id 는 '부품id.항목id' 로 고친다.
    거부하지 않는다: 서버의 모양은 앱이 턴마다 만드는 서피스와 다를 수 있다(다시 뜬 프로세스, 앞 턴의 put). 맞는 것이 없으면 그대로 보내고 경고 글을 돌려준다. -> (patches, 경고 글|None)"""
    shape = SHAPES.get(s)
    if shape is None:
        return patches, None
    pids = [p for p, _ in shape]
    out, miss = [], []
    for x in patches:
        ids = x["id"].split(".")
        if len(ids) == 2:
            if not any(p == ids[0] and ids[1] in items for p, items in shape):
                miss.append(x["id"])
        elif ids[0] not in pids:
            hits = [p for p, items in shape if ids[0] in items]
            if len(hits) == 1:
                x = dict(x, id=hits[0] + "." + ids[0])
            else:
                miss.append(x["id"])
        out.append(x)
    warn = ("ok, but no match for %s in surface %s; use a part id or 'partid.itemid' (part ids: %s)" % (", ".join(miss), s, ", ".join(pids))) if miss else None
    return out, warn


# ---- 입력 부품(live-surface.md R32~R37): surface_ask. 앱이 카드를 그리고, 사용자가 보낸 값만 서명해 돌려준다 ----
# 파일(상태 폴더): <세션>.saskon(앱이 10초마다 갱신), <세션>.sask.json(이 서버가 씀), <세션>.sask.ans.json(앱이 씀)
SASK_PARTS_MAX, SASK_OPTS = 4, (2, 6)
SASK_LABEL_MAX, SASK_OPT_MAX, SASK_HINT_MAX, SASK_TITLE_MAX, SASK_FIELD_MAX, SASK_FIELD_DEF = 80, 40, 80, 60, 300, 200
SASK_WAIT = (30, 540, 540)   # (최소, 최대, 기본) 초
SASK_FRESH = 30              # saskon 이 이 초 안에 갱신돼 있어야 카드를 낸다
SASK_STEP = 0.3
SASK_MAXANS = 65536
SASK_PUB_RE = re.compile(r"[89a-f][0-9a-f]{511}")
SASK_SIG_RE = re.compile(r"[0-9a-f]{1,512}")
SASK_DIGEST_INFO = bytes.fromhex("3031300d060960864801650304020105000420")
# 줄바꿈·탭을 포함한 제어 문자와 방향 전환 문자(앱 SASK_BAD 와 같다)
SASK_BAD = re.compile("[\u0000-\u001f\u007f-\u009f\u2028\u2029\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]")
# 앱(JS String.prototype.trim)과 같은 공백 집합. 파이썬 str.strip() 은 U+FEFF 를 지우지 않는다
SASK_WS = " \t\n\v\f\r\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
SASK_NOT_HERE = ("the Maru reading view cannot show a question card now (the user is not looking at it, or the app is closed). "
                 "Do not retry; ask the question in your answer text instead.")


def sask_text(v, mx, req, what):
    if not isinstance(v, str):
        return "%s must be text" % what
    if req and not v.strip(SASK_WS):
        return "%s is required" % what
    if ulen(v) > mx:
        return "%s must be at most %d chars" % (what, mx)
    if SASK_BAD.search(v):
        return "%s must be one line without control characters" % what
    return None


def check_ask(a):
    """surface_ask 인자를 앱 saskParseRequest 와 같은 규칙으로 본다. -> (오류 글|None, 요청에 넣을 부품 목록)"""
    if not isinstance(a, dict):
        return "arguments must be an object", None
    s = a.get("s", "main")
    if not isinstance(s, str) or not ID_RE.match(s):
        return "s must match [a-z0-9][a-z0-9_-]{0,31}", None
    if "title" in a:
        e = sask_text(a["title"], SASK_TITLE_MAX, True, "title")
        if e:
            return e, None
    w = a.get("wait", SASK_WAIT[2])
    if isinstance(w, bool) or not isinstance(w, int) or not SASK_WAIT[0] <= w <= SASK_WAIT[1]:
        return "wait must be an integer from %d to %d" % SASK_WAIT[:2], None
    ps = a.get("parts")
    if not isinstance(ps, list) or not 1 <= len(ps) <= SASK_PARTS_MAX:
        return "parts must be a list of 1 to %d inputs" % SASK_PARTS_MAX, None
    out, ids = [], set()
    for i, p in enumerate(ps):
        w0 = "parts[%d]" % i
        if not isinstance(p, dict):
            return w0 + " must be an object", None
        pid = p.get("id")
        if not isinstance(pid, str) or not ID_RE.match(pid) or pid in ids:
            return w0 + ".id must be unique and match [a-z0-9][a-z0-9_-]{0,31}", None
        ids.add(pid)
        e = sask_text(p.get("label"), SASK_LABEL_MAX, True, w0 + ".label")
        if e:
            return e, None
        t = p.get("t")
        if t == "select":
            opts = p.get("options")
            if not isinstance(opts, list) or not SASK_OPTS[0] <= len(opts) <= SASK_OPTS[1]:
                return w0 + ".options must be a list of %d to %d texts" % SASK_OPTS, None
            for o in opts:
                e = sask_text(o, SASK_OPT_MAX, True, w0 + ".options[]")
                if e:
                    return e, None
            if len(set(opts)) != len(opts):
                return w0 + ".options must not repeat", None
            q = {"id": pid, "t": "select", "label": p["label"], "options": list(opts)}
            if "rec" in p:
                if p["rec"] not in opts:
                    return w0 + ".rec must be one of the options", None
                q["rec"] = p["rec"]
        elif t == "field":
            q = {"id": pid, "t": "field", "label": p["label"]}
            if "hint" in p:
                e = sask_text(p["hint"], SASK_HINT_MAX, False, w0 + ".hint")
                if e:
                    return e, None
                if p["hint"]:
                    q["hint"] = p["hint"]
            mx = p.get("max", SASK_FIELD_DEF)
            if isinstance(mx, bool) or not isinstance(mx, int) or not 1 <= mx <= SASK_FIELD_MAX:
                return w0 + ".max must be an integer from 1 to %d" % SASK_FIELD_MAX, None
            q["max"] = mx
            opt = p.get("opt", False)
            if not isinstance(opt, bool):
                return w0 + ".opt must be true or false", None
            q["opt"] = opt
        else:
            return w0 + ".t must be select or field", None
        out.append(q)
    return None, out


def sask_hex(v):
    return v.encode("utf-8").hex()


def sask_sign_text(rid, action, parts, values):
    lines = ["maru-sask-v1", rid, action]
    if action == "answer":
        lines += [sask_hex(p["id"]) + ":" + sask_hex(values[p["id"]]) for p in parts]
    return "\n".join(lines).encode("utf-8")


# @MX:WARN 서명을 파싱하지 않고 기대값과 통째로 비교한다(ask-hook.sh 의 sig_ok 와 같은 방식)
# @MX:REASON 느슨해지면 같은 계정의 다른 프로세스가 사용자 대신 답을 쓸 수 있다
def sask_sig_ok(n, sig, msg):
    if not (isinstance(sig, str) and SASK_SIG_RE.fullmatch(sig)):
        return False
    v = int(sig, 16)
    if not 0 < v < n:
        return False
    em = pow(v, 65537, n).to_bytes(256, "big")
    exp = b"\x00\x01" + b"\xff" * (256 - 3 - 51) + b"\x00" + SASK_DIGEST_INFO + hashlib.sha256(msg).digest()
    return hmac.compare_digest(em, exp)


def sask_values_ok(parts, values):
    """앱이 보낸 값이 요청의 부품과 맞는가(서명이 맞아도 한 번 더 본다)."""
    if not isinstance(values, dict) or set(values) != {p["id"] for p in parts}:
        return False
    for p in parts:
        v = values[p["id"]]
        if not isinstance(v, str) or SASK_BAD.search(v):
            return False
        if p["t"] == "select" and v not in p["options"]:
            return False
        if p["t"] == "field" and (ulen(v) > p["max"] or v != v.strip(SASK_WS) or (not v and not p["opt"])):
            return False
    return True


def sask_regular(d, name, me):
    """d 안의 name 이 내 소유의 일반 파일이면 os.lstat 결과, 아니면 None."""
    try:
        st = os.lstat(os.path.join(d, name))
    except OSError:
        return None
    return st if stat.S_ISREG(st.st_mode) and st.st_uid == me else None


def sask_unlink(d, name, ident=None):
    """일반 파일만 지운다. ident((dev, ino))를 주면 그 파일일 때만."""
    path = os.path.join(d, name)
    try:
        st = os.lstat(path)
        if stat.S_ISREG(st.st_mode) and (ident is None or (st.st_dev, st.st_ino) == ident):
            os.unlink(path)
    except OSError:
        pass


def sask_take(d, name, me):
    """답 파일을 한 번 읽고 지운다. -> dict | None. 일반 파일이 아닌 것은 따라가지 않는다"""
    st = sask_regular(d, name, me)
    if st is None:
        try:
            os.lstat(os.path.join(d, name))
            sask_unlink(d, name)   # 일반 파일이 아닌 것이 자리에 있다: 지울 수 있으면 지운다(링크는 따라가지 않는다)
        except OSError:
            pass
        return None
    try:
        fd = os.open(os.path.join(d, name), os.O_RDONLY | os.O_NOFOLLOW)
        try:
            raw = os.read(fd, SASK_MAXANS + 1)
        finally:
            os.close(fd)
        a = json.loads(raw.decode("utf-8")) if len(raw) <= SASK_MAXANS else None
    except (OSError, ValueError):
        a = None
    sask_unlink(d, name, (st.st_dev, st.st_ino))
    return a if isinstance(a, dict) else None


def sask_read_answer(d, name, me, rid, parts, n):
    """답 파일을 읽어 검증한다. -> ('answer', values) | ('skip', {}) | None(아직 없음·틀림: 틀린 파일은 지운다)"""
    a = sask_take(d, name, me)
    ok = a is not None and a.get("v") == 1 and a.get("id") == rid and a.get("action") in ("answer", "skip")
    if ok:
        act = a["action"]
        vals = a.get("values") if act == "answer" else {}
        ok = (act == "skip" or sask_values_ok(parts, vals)) and sask_sig_ok(n, a.get("sig"), sask_sign_text(rid, act, parts, vals))
    return (a["action"], a.get("values") if a["action"] == "answer" else {}) if ok else None


def sask_stale_req(d, name, me):
    """남은 요청 파일이 끝난 것(기한이 지났거나 쓴 서버가 없다)이면 지우고 True. SIGKILL 로 죽은 서버의 파일이 다음 질문을 막지 않게"""
    st = sask_regular(d, name, me)
    if st is None:
        return False
    try:
        with open(os.path.join(d, name), "rb") as f:
            o = json.loads(f.read(SASK_MAXANS).decode("utf-8"))
        pid, until = int(o["pid"]), float(o["until"])
    except (OSError, ValueError, KeyError, TypeError):
        pid, until = 0, 0
    alive = False
    if pid > 1 and time.time() < until:
        try:
            os.kill(pid, 0)
            alive = True
        except PermissionError:
            alive = True
        except OSError:
            alive = False
    if alive:
        return False
    sask_unlink(d, name, (st.st_dev, st.st_ino))
    return True


def sask_term(*_):
    raise SystemExit(0)   # 기다리는 중에 끝나도 finally 가 요청·답 파일을 지운다


def sask_lang():
    try:
        with open(os.path.join(os.path.dirname(os.path.dirname(state_dir())), "profile.json"), encoding="utf-8") as f:
            return "en" if json.load(f).get("lang") == "en" else "ko"
    except (OSError, ValueError, AttributeError):
        return "ko"


def sask_record(s, rid, title, parts, action, values):
    """답(또는 건너뜀·시간 초과)을 서피스 s 에 표 부품 하나로 남긴다(끝난 턴에도 남는다). 실패해도 질문의 결과는 그대로 돌려준다."""
    ko = sask_lang() == "ko"
    if action == "answer":
        head = title or ("보낸 답" if ko else "Your answer")
        rows = [[p["label"], values[p["id"]] or ("(비움)" if ko else "(empty)")] for p in parts]
    else:
        head = {"skip": "건너뜀" if ko else "Skipped", "cancel": "취소됨" if ko else "Cancelled"}.get(action, "답 없이 넘어감" if ko else "No answer")
        if title:
            head = title + " · " + head
        rows = [[p["label"], "—"] for p in parts]
    tb = {"id": "ask-" + rid[:8], "t": "table", "title": head[:TITLE_MAX], "head": ["질문" if ko else "Question", "답" if ko else "Answer"],
          "rows": [[c[:CELL_MAX] for c in r] for r in rows]}
    append_op({"v": 1, "op": "put", "s": s, "at": now_ms(), "parts": [tb]})


# @MX:ANCHOR [surf-mcp-card] 요청 파일을 쓰고 앱의 서명한 답을 기다린다. 질문 카드(sask)와 연결 카드(conn)가 함께 쓴다
# @MX:SPEC docs/specs/connect-card.md
def card_wait(kind, rid, body, wait, read, rpc_id):
    """-> (오류 글 | None, (동작, 값))"""
    not_here = SASK_NOT_HERE if kind == "sask" else CONN_NOT_HERE
    sid = os.environ.get("MARU_APP_SESSION", "")
    pub = os.environ.get("MARU_ASK_PUB", "")
    if not SESS_RE.match(sid) or not SASK_PUB_RE.fullmatch(pub):
        return not_here, None
    n = int(pub, 16)
    d = state_dir()
    me = os.getuid()
    try:
        ds = os.lstat(d)
    except OSError:
        return not_here, None
    if stat.S_ISLNK(ds.st_mode) or not stat.S_ISDIR(ds.st_mode) or ds.st_uid != me:
        return not_here, None
    on = sask_regular(d, sid + "." + kind + "on", me)
    if on is None or time.time() - on.st_mtime > SASK_FRESH:
        return not_here, None
    req_name, ans_name = sid + "." + kind + ".json", sid + "." + kind + ".ans.json"
    if os.path.lexists(os.path.join(d, req_name)) and not sask_stale_req(d, req_name, me):
        return "another question card is already open; wait for it to finish", None
    sask_unlink(d, ans_name)   # 지난 답이 남아 있으면 지운다(id 가 달라 쓰이지는 않는다)
    now = time.time()
    req = {"v": 1, "id": rid, "pid": os.getpid(), "at": int(now), "until": int(now) + wait}
    req.update(body)
    data = json.dumps(req, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    tmp = os.path.join(d, ".%s.%s.tmp" % (kind, rid))
    ident = None
    try:
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        try:
            os.write(fd, data)
            st = os.fstat(fd)
            ident = (st.st_dev, st.st_ino)
        finally:
            os.close(fd)
        os.link(tmp, os.path.join(d, req_name))   # 자리에 무엇이 있으면 실패한다(덮어쓰지 않는다)
    except OSError:
        sask_unlink(d, os.path.basename(tmp))
        return "could not open the question card", None
    sask_unlink(d, os.path.basename(tmp))
    result = ("timeout", {})
    old = (signal.signal(signal.SIGTERM, sask_term), signal.signal(signal.SIGHUP, sask_term))
    global ASKING
    ASKING = {"rpc": rpc_id, "cancel": False}
    try:
        while time.time() < req["until"]:
            got = read(d, ans_name, me, n)
            if got:
                result = got
                break
            # 기다리는 동안에도 다른 요청(surface_put·patch·ping)에 답하고, 이 호출의 취소 알림을 받는다
            line = READER.readline(SASK_STEP)
            if line is not None:
                dispatch(line)
            if ASKING["cancel"]:
                result = ("cancel", {})
                break
    finally:
        ASKING = None
        sask_unlink(d, req_name, ident)
        sask_unlink(d, ans_name)
        signal.signal(signal.SIGTERM, old[0])
        signal.signal(signal.SIGHUP, old[1])
    return None, result


def check_conn(a):
    if not isinstance(a, dict) or set(a) - {"kind", "name", "asked"}:
        return "arguments must be an object with kind, name?, asked?"
    if a.get("kind") not in CONN_KINDS:
        return "kind must be one of " + ", ".join(CONN_KINDS)
    if "asked" in a and not isinstance(a["asked"], bool):
        return "asked must be true or false"
    named = a["kind"] in CONN_NAMED
    if named != ("name" in a):
        return "name is required for automation and connector, and not used for other kinds"
    v = a.get("name", "")
    # 앱의 connNameOk(app/lib/connect.js)와 같은 규칙. 어긋나면 앱이 요청을 버려 끝까지 기다리게 된다
    n = v.strip() if isinstance(v, str) else ""
    ok = n and ulen(n) <= CONN_NAME_MAX and n[0].isalnum() and (n[-1].isalnum() or n[-1] == "+") and all(c.isalnum() or c in " .&+_-" for c in n)
    if named and not ok:
        return "name must be a short app or service name (up to %d characters)" % CONN_NAME_MAX
    return None


# @MX:ANCHOR [surf-mcp-conn] 연결 카드를 띄우고 결과를 기다린다(connect-card R1·R2). 카드의 문구는 앱이 쓴다
# @MX:SPEC docs/specs/connect-card.md
def call_connect(a, rpc_id=None):
    err = check_conn(a)
    if err:
        return err, True
    rid = os.urandom(8).hex()

    def read(d, name, me, n):
        o = sask_take(d, name, me)
        ok = o is not None and o.get("v") == 1 and o.get("id") == rid and o.get("action") in CONN_ACTIONS
        ok = ok and sask_sig_ok(n, o.get("sig"), "\n".join(["maru-conn-v1", rid, o["action"]]).encode("utf-8"))
        return (o["action"], {}) if ok else None

    body = {"k": a["kind"], "asked": a.get("asked", False)}
    if "name" in a:
        body["name"] = a["name"].strip()
    err, result = card_wait("conn", rid, body, CONN_WAIT, read, rpc_id)
    if err:
        return err, True
    act = result[0]
    if act == "cancel":
        return None, False
    note = CONN_NOTES["connector" if act == "connected" and a["kind"] == "connector" else act]
    return json.dumps({"action": act, "note": note}), False


# @MX:ANCHOR [surf-mcp-ask] 질문 카드를 내고 서명한 답을 기다린다(live-surface R32~R37)
# @MX:SPEC docs/specs/live-surface.md
def call_ask(a, rpc_id=None):
    err, parts = check_ask(a)
    if err:
        return err, True
    rid = os.urandom(8).hex()
    wait = a.get("wait", SASK_WAIT[2])
    body = {"s": a.get("s", "main"), "parts": parts}
    if "title" in a:
        body["title"] = a["title"]
    err, result = card_wait("sask", rid, body, wait, lambda d, name, me, n: sask_read_answer(d, name, me, rid, parts, n), rpc_id)
    if err:
        return err, True
    s = body["s"]
    act, vals = result
    sask_record(s, rid, a.get("title", ""), parts, act, vals)
    if act == "cancel":
        return None, False   # 취소된 요청에는 답하지 않는다(MCP notifications/cancelled)
    if act == "answer":
        return json.dumps({"action": "answer", "values": vals}, ensure_ascii=False), False
    if act == "skip":
        return json.dumps({"action": "skip", "note": "The user skipped this question. Do not ask it again now. Go on without it, or stop and say what is missing."}), False
    return json.dumps({"action": "timeout", "note": "No answer within %d seconds. Do not ask it again now. Go on without it, or stop and say what is missing." % wait}), False


ASKING = None   # 기다리는 surface_ask: {"rpc": JSON-RPC id, "cancel": 취소 알림을 받았는가}


def call_tool(name, args, rpc_id=None):
    warn = None
    if name in ("surface_ask", "connect"):
        if ASKING is not None:
            return "another question card is already open; wait for it to finish", True
        return (call_ask if name == "surface_ask" else call_connect)(args, rpc_id)
    if name not in ("surface_put", "surface_patch"):
        return "unknown tool", True
    err = check_args(name, args)
    if err:
        return err, True
    if name == "surface_patch":
        fixed, warn = resolve_patch_ids(args["s"], args["patches"])
        args = dict(args, patches=fixed)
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
    if name == "surface_put":
        old = [(p, items) for p, items in SHAPES.get(args["s"], []) if p not in [q for q, _ in put_shape(args["parts"])]]
        SHAPES[args["s"]] = old + put_shape(args["parts"])  # 앱처럼 같은 id 의 부품만 바꾸고 나머지는 둔다
    return warn or "ok", False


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
    if method == "notifications/cancelled" and ASKING is not None:
        cp = msg.get("params") if isinstance(msg.get("params"), dict) else {}
        if cp.get("requestId") == ASKING["rpc"]:
            ASKING["cancel"] = True
        return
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
            "instructions": INSTRUCTIONS,
        })
    elif method == "ping":
        reply(rid, {})
    elif method == "tools/list":
        reply(rid, {"tools": TOOLS})
    elif method == "tools/call":
        text, is_err = call_tool(p.get("name"), p.get("arguments"), rid)
        if text is not None:
            reply(rid, {"content": [{"type": "text", "text": text}], "isError": is_err})
    else:
        reply(rid, error={"code": -32601, "message": "method not found"})


class Reader:
    """표준입력을 줄 단위로 읽는다. surface_ask 가 기다리는 동안에도 시간 한도를 두고 다음 줄을 볼 수 있게 직접 버퍼를 둔다."""

    def __init__(self, fd):
        self.fd, self.buf, self.eof = fd, b"", False

    def readline(self, timeout=None):
        import select
        end = None if timeout is None else time.time() + timeout
        while True:
            i = self.buf.find(b"\n")
            if i >= 0:
                line, self.buf = self.buf[:i], self.buf[i + 1:]
                return line.decode("utf-8", "replace")
            if self.eof:
                if self.buf:
                    line, self.buf = self.buf, b""
                    return line.decode("utf-8", "replace")
                if timeout is not None:
                    time.sleep(max(0.0, end - time.time()))
                return None
            left = None if end is None else max(0.0, end - time.time())
            r, _, _ = select.select([self.fd], [], [], left)
            if not r:
                return None
            chunk = os.read(self.fd, 65536)
            if not chunk:
                self.eof = True
            self.buf += chunk


READER = Reader(0)


def dispatch(raw):
    raw = raw.strip()
    if not raw:
        return
    try:
        msg = json.loads(raw)
    except ValueError:
        return
    try:
        handle(msg)
    except Exception:
        if isinstance(msg, dict) and msg.get("id") is not None:
            reply(msg["id"], error={"code": -32603, "message": "internal error"})


def main():
    while True:
        line = READER.readline()
        if line is None:
            break
        dispatch(line)


if __name__ == "__main__":
    main()
