#!/usr/bin/env python3
# @MX:NOTE maru schedule add|list: 예약 등록 요청 파일을 쓰고 목록을 읽는다
# @MX:SPEC docs/specs/schedules.md
# add 는 schedules.json 을 쓰지 않는다. 요청 파일만 쓰고, 앱이 다시 검사해 확인 창에서 「등록」을 누른 것만 넣는다.
# 여기의 검사는 보낸 쪽에 이유를 바로 알려 주려는 것이다. 판정의 기준은 앱(app/lib/schedules.js 의 schedNormalize)이다.
import json
import os
import re
import secrets
import stat
import sys
import time
import unicodedata
from urllib.parse import urlsplit

LANG = os.environ.get("MARU_LANG", "ko")
REQ_MAX_BYTES = 32 * 1024
ID_RE = re.compile(r"[a-z0-9-]{1,32}")
TIME_RE = re.compile(r"([01][0-9]|2[0-3]):[0-5][0-9]")
KEYS = ("id", "title", "kind", "days", "times", "criteria", "sources", "links")
TYPES = ("lever", "html", "sitemap")
BRIEF_KEYS = ("id", "title", "kind", "days", "times", "inputs", "space")
SPACE_RE = re.compile(r"^(me|company/[a-z][a-z0-9-]{0,31})$")
BRIEF_INPUTS = ("todos", "journal", "reports", "inbox", "schedules", "decisions", "calendar")


def T(ko, en):
    return en if LANG == "en" else ko


def say_err(msg):
    sys.stderr.write(msg + "\n")


def clean(s):
    """화면에 찍기 전에 제어·서식 문자를 뺀다."""
    return "".join(c for c in str(s) if unicodedata.category(c)[0] != "C")


class Bad(Exception):
    pass


def line(v, limit, field):
    if not isinstance(v, str) or clean(v) != v or not v.strip() or len(v.strip()) > limit:
        raise Bad(field)
    return v.strip()


def url_ok(u, field):
    if not isinstance(u, str) or len(u) > 500 or re.search(r"\s", u) or clean(u) != u:
        raise Bad(field)
    try:
        p = urlsplit(u)
        _ = p.port
    except ValueError:
        raise Bad(field)
    if p.scheme != "https" or not p.hostname or "@" in p.netloc:
        raise Bad(field)


def items(v, low, high, keys, field):
    if not isinstance(v, list) or not low <= len(v) <= high:
        raise Bad(field)
    for x in v:
        if not isinstance(x, dict) or set(x) - set(keys):
            raise Bad(field)
    return v


def days_ok(v):
    """days: "daily" | "weekdays" | 고른 요일 정수 배열(0=일 … 6=토, 1~7개, 겹침 없음)."""
    if v in ("daily", "weekdays"):
        return True
    return (isinstance(v, list) and 1 <= len(v) <= 7 and len(set(v)) == len(v)
            and all(isinstance(x, int) and not isinstance(x, bool) and 0 <= x <= 6 for x in v))


def check_times(times):
    if (not isinstance(times, list) or not 1 <= len(times) <= 3 or not all(isinstance(t, str) and TIME_RE.fullmatch(t) for t in times)
            or len(set(times)) != len(times)):
        raise Bad("times")


def check_brief(d):
    """아침 요약(kind "brief"): days·times·inputs 는 빼도 된다(앱이 평일 08:30·읽을 범위 전부로 채운다)."""
    if set(d) - set(BRIEF_KEYS):
        raise Bad("shape")
    if not isinstance(d.get("id"), str) or not ID_RE.fullmatch(d["id"]):
        raise Bad("id")
    line(d.get("title"), 60, "title")
    if "days" in d and not days_ok(d["days"]):
        raise Bad("days")
    if "times" in d:
        check_times(d["times"])
    if "space" in d and not (isinstance(d["space"], str) and SPACE_RE.fullmatch(d["space"])):
        raise Bad("space")
    if "inputs" in d:
        v = d["inputs"]
        if (not isinstance(v, list) or not 1 <= len(v) <= len(BRIEF_INPUTS) or len(set(map(str, v))) != len(v)
                or not all(isinstance(x, str) and x in BRIEF_INPUTS for x in v)):
            raise Bad("inputs")


def check(d):
    if isinstance(d, dict) and d.get("kind") == "brief":
        return check_brief(d)
    # 익힌 절차 알림(routine)은 앱의 「맡기기」만 만든다(schedules R1)
    if isinstance(d, dict) and d.get("kind") == "routine":
        raise Bad("kind")
    if not isinstance(d, dict) or set(d) - set(KEYS):
        raise Bad("shape")
    if not isinstance(d.get("id"), str) or not ID_RE.fullmatch(d["id"]):
        raise Bad("id")
    line(d.get("title"), 60, "title")
    if d.get("kind", "jobs") != "jobs":
        raise Bad("kind")
    if not days_ok(d.get("days")):
        raise Bad("days")
    times = d.get("times")
    if (not isinstance(times, list) or not 1 <= len(times) <= 3 or not all(isinstance(t, str) and TIME_RE.fullmatch(t) for t in times)
            or len(set(times)) != len(times)):
        raise Bad("times")
    crit = d.get("criteria")
    if not isinstance(crit, str) or not crit.strip() or len(crit.strip()) > 2000:
        raise Bad("criteria")
    for s in items(d.get("sources"), 1, 8, ("company", "type", "url", "match"), "sources"):
        line(s.get("company"), 40, "sources")
        if s.get("type") not in TYPES:
            raise Bad("sources")
        url_ok(s.get("url"), "sources")
        if s.get("match") not in (None, ""):
            line(s["match"], 100, "sources")
    for s in items(d.get("links", []), 0, 8, ("company", "url"), "links"):
        line(s.get("company"), 40, "links")
        url_ok(s.get("url"), "links")


def request_dir(data):
    """<data>/state/app/schedule-requests 를 단계마다 링크를 거부하며 700 으로 만든다. 경로 또는 None."""
    p = data
    try:
        os.makedirs(p, mode=0o700, exist_ok=True)
        for name in ("state", "app", "schedule-requests"):
            p = os.path.join(p, name)
            try:
                os.mkdir(p, 0o700)
            except FileExistsError:
                pass
            st = os.lstat(p)
            if not stat.S_ISDIR(st.st_mode) or st.st_uid != os.getuid() or st.st_mode & 0o022:
                return None
    except OSError:
        return None
    return p


FORMAT_KO = """사용법: maru schedule add  (표준입력에 JSON 하나)  |  maru schedule list
{"id":"my-watch","title":"60자 이내","days":"daily|weekdays","times":["09:00"],
 "criteria":"판정 기준 글(2000자 이내)",
 "sources":[{"company":"회사","type":"lever|html|sitemap","url":"https://…","match":"선택: 이 글자가 든 링크만"}],
 "links":[{"company":"회사","url":"https://… (앱은 받지 않고 직접 확인 링크로만 보임)"}]}
days 는 요일 배열도 된다: [1,3,5] (0=일 … 6=토).
상한: times 1~3, sources 1~8, links 0~8. 같은 id 는 기존 예약을 바꾼다.
아침 요약(이 맥의 파일만 읽는다, 주소 없음):
{"id":"morning","title":"아침 요약","kind":"brief","days":"weekdays","times":["08:30"],
 "inputs":["todos","journal","reports","inbox","schedules","decisions","calendar"]}
days·times·inputs 는 빼도 된다(평일 08:30, 읽을 것 전부)."""
FORMAT_EN = """Usage: maru schedule add  (one JSON object on stdin)  |  maru schedule list
{"id":"my-watch","title":"up to 60 chars","days":"daily|weekdays","times":["09:00"],
 "criteria":"judging criteria (up to 2000 chars)",
 "sources":[{"company":"name","type":"lever|html|sitemap","url":"https://...","match":"optional: only links containing this"}],
 "links":[{"company":"name","url":"https://... (shown as a link to check by hand; the app does not fetch it)"}]}
days may also be a list of weekdays: [1,3,5] (0=Sun ... 6=Sat).
Limits: times 1-3, sources 1-8, links 0-8. The same id replaces the existing schedule.
Morning brief (reads only local files, no URLs):
{"id":"morning","title":"Morning brief","kind":"brief","days":"weekdays","times":["08:30"],
 "inputs":["todos","journal","reports","inbox","schedules","decisions","calendar"]}
days, times and inputs may be left out (weekdays 08:30, all inputs)."""


def cmd_add(data):
    if sys.stdin.isatty():
        say_err(T(FORMAT_KO, FORMAT_EN))
        return 2
    raw = sys.stdin.buffer.read(REQ_MAX_BYTES + 1)
    if len(raw) > REQ_MAX_BYTES:
        say_err(T("거부: 요청이 32KB 를 넘습니다.", "Rejected: the request exceeds 32 KB."))
        return 2
    try:
        d = json.loads(raw.decode("utf-8"))
        check(d)
    except (UnicodeDecodeError, ValueError, RecursionError):
        say_err(T("거부: JSON 이 아닙니다.", "Rejected: not valid JSON."))
        say_err(T(FORMAT_KO, FORMAT_EN))
        return 2
    except Bad as e:
        say_err(T("거부: 형식이 맞지 않는 칸: ", "Rejected: invalid field: ") + str(e))
        say_err(T(FORMAT_KO, FORMAT_EN))
        return 2
    rd = request_dir(data)
    if not rd:
        say_err(T("거부: 요청 폴더를 안전하게 만들 수 없습니다(심볼릭 링크이거나 권한 문제).", "Rejected: cannot safely create the requests folder (symlink or permissions)."))
        return 2
    name = "%d-%s.json" % (int(time.time() * 1000), secrets.token_hex(4))
    tmp = os.path.join(rd, ".tmp-" + secrets.token_hex(6))
    try:
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "wb") as f:
            f.write(json.dumps(d, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
        os.rename(tmp, os.path.join(rd, name))
    except (OSError, UnicodeEncodeError):
        try:
            os.unlink(tmp)
        except OSError:
            pass
        say_err(T("실패: 요청 파일을 쓰지 못했습니다.", "Failed: could not write the request file."))
        return 2
    print(T("예약 요청을 보냈습니다. 아직 등록되지 않았습니다. 마루 앱의 확인 창에서 「등록」을 눌러야 생깁니다: ",
            "Schedule request sent. Not registered yet: press Register in the Maru app confirmation window: ") + clean(d["id"]))
    return 0


def cmd_list(data):
    f = os.path.join(data, "schedules.json")
    if not os.path.exists(f):
        print(T("예약이 없습니다.", "No schedules."))
        return 0
    try:
        with open(f, "rb") as h:
            o = json.loads(h.read(256 * 1024).decode("utf-8"))
        rows = o["schedules"]
        assert isinstance(rows, list)
    except (OSError, ValueError, KeyError, TypeError, AssertionError, RecursionError):
        say_err(T("schedules.json 을 읽지 못했습니다.", "Could not read schedules.json."))
        return 1
    if not rows:
        print(T("예약이 없습니다.", "No schedules."))
        return 0
    if o.get("paused") is True:
        print(T("(예약 모두 멈춤)", "(all schedules paused)"))
    for r in rows:
        if not isinstance(r, dict):
            continue
        times = r.get("times") if isinstance(r.get("times"), list) else []
        sources = r.get("sources") if isinstance(r.get("sources"), list) else []
        inputs = r.get("inputs") if isinstance(r.get("inputs"), list) else []
        what = T("아침 요약(읽을 것 %d가지)", "morning brief (%d inputs)") % len(inputs) if r.get("kind") == "brief" else T("받는 주소 %d곳", "%d sources") % len(sources)
        if r.get("kind") == "routine":
            what = T("익힌 절차 알림", "learned procedure reminder")
        print("%s  %s  %s %s  %s  %s" % (
            clean(r.get("id", "?")), clean(r.get("title", "")), clean(r.get("days", "")), ",".join(clean(t) for t in times),
            what, T("켜짐", "on") if r.get("enabled") is True else T("꺼짐", "off")))
    return 0


def main(argv):
    # argv: <data 폴더> add|list
    if len(argv) == 2 and argv[1] == "add":
        return cmd_add(argv[0])
    if len(argv) == 2 and argv[1] == "list":
        return cmd_list(argv[0])
    say_err(T(FORMAT_KO, FORMAT_EN))
    return 0 if len(argv) == 2 and argv[1] in ("help", "-h", "--help") else 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
