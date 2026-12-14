#!/usr/bin/env python3
# @MX:NOTE 사용자 위젯 꾸러미 검사기(maru widget). 표준 라이브러리만. 꾸러미를 설치하지 않는다(설치는 앱이 승인함에서 한다)
# @MX:SPEC docs/specs/widgets.md
"""maru widget: check [--json] <폴더> | list | examples | propose --example <id>

꾸러미 = <id>/widget.json + <id>/index.html. id 는 u- 로 시작한다.
check 는 꾸러미가 규칙에 맞는지 보고 digest 를 낸다. 앱은 같은 digest 로 승인을 묶는다.
"""
import hashlib
import json
import os
import re
import shutil
import stat
import sys

LANG = os.environ.get("MARU_LANG", "ko")


def T(ko, en):
    return en if LANG == "en" else ko


ID_RE = re.compile(r"^u-[a-z0-9]+(?:-[a-z0-9]+)*$")
ID_MAX = 40
FILES = ("index.html", "widget.json")  # digest 순서도 이 순서(이름 순)
FILE_MAX = {"widget.json": 8 * 1024, "index.html": 48 * 1024}
KEYS = {"v", "id", "name", "description", "size", "refresh", "sources", "options", "sample"}
SIZES = ("s", "m", "l")
REFRESH_MIN, REFRESH_MAX = 60, 86400
SOURCE_NAME_RE = re.compile(r"^[a-z][a-z0-9_]{0,23}$")
SOURCES_MAX = 6
MARU_KEYS = ("today", "todos", "approvals", "schedules")
DIR_LIMIT_MAX = 50
OPTIONS_MAX = 12
SAMPLE_MAX = 8 * 1024
PATH_MAX = 200
SECRET_RE = re.compile(r"(?i)(secret|credential|password|passwd|token|keychain|private|ssh|gnupg|gpg|wallet)")
SECRET_EXT = (".pem", ".key", ".p12", ".pfx", ".kdbx", ".env", ".keychain", ".keychain-db", ".asc")

# ---- 화면 파일 규칙 ----
# 바깥 연결·문서 조작·저장소 API. 위젯은 앱이 넣어 주는 maruWidget 만 쓴다
BAD_API = [
    (re.compile(r"\bfetch\s*\("), "fetch"),
    (re.compile(r"\bXMLHttpRequest\b"), "XMLHttpRequest"),
    (re.compile(r"\bWebSocket\b"), "WebSocket"),
    (re.compile(r"\bEventSource\b"), "EventSource"),
    (re.compile(r"\bsendBeacon\b"), "sendBeacon"),
    (re.compile(r"\bimportScripts\b"), "importScripts"),
    (re.compile(r"\bimport\s*\("), "import()"),
    (re.compile(r"\beval\s*\("), "eval"),
    (re.compile(r"\bFunction\s*\("), "Function()"),
    (re.compile(r"\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b"), "innerHTML"),
    (re.compile(r"\bdocument\s*\.\s*write"), "document.write"),
    (re.compile(r"\bwindow\s*\.\s*open\b"), "window.open"),
    (re.compile(r"\b(?:parent|top|opener)\s*\."), "parent/top"),
    (re.compile(r"\bpostMessage\b"), "postMessage"),
    (re.compile(r"\b(?:localStorage|sessionStorage|indexedDB|caches)\b"), "storage"),
    (re.compile(r"\bdocument\s*\.\s*cookie\b"), "cookie"),
    (re.compile(r"\b(?:Worker|SharedWorker|serviceWorker)\b"), "worker"),
    (re.compile(r"\b(?:RTCPeerConnection|webkitRTCPeerConnection|RTCDataChannel|RTCIceTransport)\b"), "WebRTC"),
]
BAD_TAG_RE = re.compile(r"(?i)<\s*(script\s[^>]*\bsrc\b|link\b|iframe\b|frame\b|object\b|embed\b|form\b|base\b|meta\b(?!\s+charset\s*=\s*[\"']?utf-8[\"']?\s*/?>)|img\b|video\b|audio\b|source\b|svg\b[^>]*\bhref\b|a\b[^>]*\bhref\s*=\s*[\"']?(?!#))")
URL_RE = re.compile(r"(?i)(https?:|wss?:|ftp:|file:|data:(?!image/(?:png|gif|webp);base64,)|javascript:|maru-mm:|blob:|//[a-z0-9.-]+\.[a-z]{2,})")
CSS_URL_RE = re.compile(r"(?i)(url\s*\(|@import|image-set\s*\()")
HEX_RE = re.compile(r"(?<![\w&-])#[0-9a-fA-F]{3,8}(?![\w-])")
FUNC_COLOR_RE = re.compile(r"(?i)\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|device-cmyk)\s*\(")
NAMED = ("aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood "
         "cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray "
         "darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen "
         "darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue "
         "firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew "
         "hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan "
         "lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray "
         "lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue "
         "mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred "
         "midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid "
         "palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple "
         "rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue "
         "slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white "
         "whitesmoke yellow yellowgreen").split()
NAMED_RE = re.compile(r"(?i)(?<![\w-])(" + "|".join(NAMED) + r")(?![\w-])")
# 앱이 몸통에 넘겨 주는 토큰. 보라(--accent 계열)·주황(--or 계열)은 앱 틀과 신호에만 쓴다
TOKENS = ("--ink", "--soft", "--mute", "--line", "--line2", "--box", "--box2", "--pos", "--neg", "--warn", "--data", "--sans", "--mono", "--serif")
VAR_RE = re.compile(r"var\(\s*(--[A-Za-z0-9_-]+)")
STYLE_BLOCK_RE = re.compile(r"(?is)<style\b[^>]*>(.*?)</style\s*>")
STYLE_ATTR_RE = re.compile(r"(?is)\bstyle\s*=\s*(\"[^\"]*\"|'[^']*')")
SCRIPT_BLOCK_RE = re.compile(r"(?is)<script\b[^>]*>(.*?)</script\s*>")
JS_STR_RE = re.compile(r"(\"[^\"\n]*\"|'[^'\n]*'|`[^`]*`)")
STYLE_PROP_RE = re.compile(r"(?i)\.style\s*\.\s*(?:[a-z]*color|background|border[a-z]*|fill|stroke|outline[a-z]*)\s*=|setProperty\s*\(")


def home():
    return os.path.realpath(os.path.expanduser("~"))


def data_dir():
    d = os.environ.get("MARU_DATA")
    if d:
        return os.path.realpath(d)
    return os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data"))


def path_error(p):
    """출처 경로 규칙. 앱(lib/widgets.js widgetPathError)과 같다. 맞으면 None."""
    if not isinstance(p, str) or not p.startswith("~/") or len(p) > PATH_MAX or "\\" in p or "\0" in p:
        return T("경로는 ~/ 로 시작하는 200자 안의 글이어야 함", "path must start with ~/ (200 chars max)")
    segs = p[2:].split("/")
    if segs and segs[-1] == "":
        segs = segs[:-1]
    if not segs:
        return T("홈 폴더 자체는 읽지 않음", "the home folder itself is not allowed")
    for s in segs:
        if s in ("", ".", "..") or s.startswith("."):
            return T("빈 이름·.·..·숨은 폴더는 거부", "empty, ., .. and hidden names are refused")
        if SECRET_RE.search(s) or s.lower().endswith(SECRET_EXT):
            return T("비밀이 있을 수 있는 이름은 거부: ", "possibly secret name refused: ") + s
    if segs[0].lower() == "library":  # 맥의 기본 디스크는 대소문자를 가리지 않는다
        return T("~/Library 는 거부", "~/Library is refused")
    real = os.path.join(home(), *segs).lower()
    dd = data_dir().lower()
    if real == dd or real.startswith(dd + os.sep) or dd.startswith(real + os.sep):
        return T("마루 데이터 폴더는 파일 출처로 읽지 않음(maru 출처를 쓴다)", "the maru data folder is not a file source (use a maru source)")
    return None


def is_scalar(v):
    return isinstance(v, (str, bool)) or (isinstance(v, (int, float)) and not isinstance(v, bool) and abs(v) < 1e15)


def check_manifest(m, folder_id, errs):
    if not isinstance(m, dict):
        errs.append(("manifest", T("widget.json 은 객체여야 함", "widget.json must be an object")))
        return
    extra = sorted(set(m) - KEYS)
    if extra:
        errs.append(("manifest", T("모르는 키: ", "unknown keys: ") + ", ".join(extra)))
    if type(m.get("v")) is not int or m.get("v") != 1:
        errs.append(("manifest", T("v 는 1", "v must be 1")))
    wid = m.get("id")
    if not isinstance(wid, str) or not ID_RE.match(wid) or len(wid) > ID_MAX:
        errs.append(("id", T("id 는 u- 로 시작하는 소문자·숫자·하이픈(40자 안)", "id must be u- followed by a-z, 0-9 and hyphens (40 max)")))
    elif wid != folder_id:
        errs.append(("id", T("id 와 폴더 이름이 다름", "id differs from the folder name")))
    name = m.get("name")
    if not isinstance(name, str) or not name.strip() or len(name) > 40 or any(ord(c) < 32 or ord(c) == 127 for c in name):
        errs.append(("manifest", T("name 은 1~40자", "name must be 1-40 chars")))
    d = m.get("description", "")
    if not isinstance(d, str) or len(d) > 200 or any(ord(c) < 32 or ord(c) == 127 for c in d):
        errs.append(("manifest", T("description 은 200자 안", "description must be 200 chars max")))
    if m.get("size") not in SIZES:
        errs.append(("manifest", T("size 는 s·m·l 중 하나", "size must be s, m or l")))
    r = m.get("refresh")
    if not isinstance(r, int) or isinstance(r, bool) or not REFRESH_MIN <= r <= REFRESH_MAX:
        errs.append(("manifest", T("refresh 는 60~86400 초", "refresh must be 60-86400 seconds")))
    src = m.get("sources")
    if not isinstance(src, dict) or not 1 <= len(src) <= SOURCES_MAX:
        errs.append(("source", T("sources 는 1~6개의 객체", "sources must be an object with 1-6 entries")))
        src = {}
    for k, s in src.items():
        if not SOURCE_NAME_RE.match(k):
            errs.append(("source", T("출처 이름이 잘못됨: ", "bad source name: ") + k[:30]))
            continue
        if not isinstance(s, dict):
            errs.append(("source", k + T(": 객체여야 함", ": must be an object")))
            continue
        t = s.get("type")
        if t == "maru":
            if set(s) != {"type", "key"} or s.get("key") not in MARU_KEYS:
                errs.append(("source", k + T(": maru 출처의 key 는 ", ": maru key must be one of ") + "·".join(MARU_KEYS)))
        elif t in ("file", "dir"):
            allowed = {"type", "path"} | ({"limit"} if t == "dir" else set())
            if not set(s) <= allowed or "path" not in s:
                errs.append(("source", k + T(": 키가 잘못됨", ": bad keys")))
                continue
            pe = path_error(s.get("path"))
            if pe:
                errs.append(("source", k + ": " + pe))
            lim = s.get("limit", 20)
            if t == "dir" and (not isinstance(lim, int) or isinstance(lim, bool) or not 1 <= lim <= DIR_LIMIT_MAX):
                errs.append(("source", k + T(": limit 는 1~50", ": limit must be 1-50")))
        else:
            # https GET·이름 있는 명령·GitHub·MCP 는 다음 단계(명세 「다음 단계」)
            errs.append(("source", k + T(": 이번 판의 출처는 maru·file·dir 만", ": only maru, file and dir sources in this version")))
    opts = m.get("options", {})
    if not isinstance(opts, dict) or len(opts) > OPTIONS_MAX or not all(SOURCE_NAME_RE.match(k) and is_scalar(v) and (not isinstance(v, str) or len(v) <= 200) for k, v in opts.items()):
        errs.append(("manifest", T("options 는 12개 안의 짧은 값", "options must be up to 12 short values")))
    sample = m.get("sample", {})
    if not isinstance(sample, dict) or not set(sample) <= set(src) or len(json.dumps(sample, ensure_ascii=False)) > SAMPLE_MAX:
        errs.append(("manifest", T("sample 은 출처 이름만 키로 쓰는 8KB 안의 객체", "sample must use source names as keys (8KB max)")))


def check_html(h, errs):
    low = h.lower()
    if "<html" not in low and "<body" not in low and "<div" not in low and "<main" not in low:
        errs.append(("html", T("index.html 에 몸통이 없음", "index.html has no body")))
    m = BAD_TAG_RE.search(h)
    if m:
        errs.append(("csp", T("바깥 자원을 부르는 태그 금지: ", "tags that load outside resources are refused: ") + m.group(0)[:40]))
    m = URL_RE.search(h)
    if m:
        errs.append(("csp", T("주소·바깥 연결 금지: ", "addresses and outside connections are refused: ") + m.group(0)[:40]))
    for pat, name in BAD_API:
        if pat.search(h):
            errs.append(("api", T("쓸 수 없는 API: ", "API not allowed: ") + name))
    css = [x for x in STYLE_BLOCK_RE.findall(h)] + [x[1:-1] for x in STYLE_ATTR_RE.findall(h)]
    scripts = SCRIPT_BLOCK_RE.findall(h)
    strings = [s[1:-1] for js in scripts for s in JS_STR_RE.findall(js)]
    for c in css:
        if CSS_URL_RE.search(c):
            errs.append(("csp", T("CSS 의 url()·@import 금지", "url() and @import in CSS are refused")))
            break
    color_text = "\n".join(css + strings)
    if HEX_RE.search(h):
        errs.append(("color", T("직접 쓴 색(#hex) 금지: ", "literal colors (#hex) are refused: ") + HEX_RE.search(h).group(0)))
    if FUNC_COLOR_RE.search(h):
        errs.append(("color", T("직접 쓴 색(rgb·hsl 등) 금지", "literal colors (rgb, hsl, ...) are refused")))
    m = NAMED_RE.search(color_text)
    if m:
        errs.append(("color", T("이름 있는 색 금지: ", "named colors are refused: ") + m.group(1)))
    for js in scripts:
        if STYLE_PROP_RE.search(js):
            errs.append(("color", T("스크립트로 색·배경을 정하지 않음(클래스와 토큰을 씀)", "do not set colors from scripts (use classes and tokens)")))
            break
    for v in VAR_RE.findall(h):
        if v not in TOKENS:
            errs.append(("color", T("쓸 수 없는 토큰: ", "token not allowed: ") + v + T(" (보라·주황·앱 전용 토큰 금지)", " (purple, orange and app-only tokens are refused)")))
            break


def read_file(folder, name):
    p = os.path.join(folder, name)
    st = os.lstat(p)
    if not stat.S_ISREG(st.st_mode):
        raise ValueError(T("보통 파일이 아님: ", "not a regular file: ") + name)
    if st.st_size > FILE_MAX[name]:
        raise ValueError(T("너무 큼: ", "too large: ") + name)
    fd = os.open(p, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as f:
        return f.read(FILE_MAX[name] + 1)


def digest_of(blobs):
    """앱(lib/widgets.js widgetDigest)과 같은 규칙: 이름 순으로 이름\\0길이\\0바이트."""
    h = hashlib.sha256()
    for name in FILES:
        b = blobs[name]
        h.update(name.encode() + b"\0" + str(len(b)).encode() + b"\0" + b)
    return h.hexdigest()


# @MX:ANCHOR [widget-check] 꾸러미 하나를 검사해 결과와 digest 를 낸다
# @MX:SPEC docs/specs/widgets.md
def check(folder):
    errs = []
    folder = os.path.abspath(folder)
    fid = os.path.basename(folder.rstrip("/"))
    try:
        st = os.lstat(folder)
        if not stat.S_ISDIR(st.st_mode):
            raise OSError
    except OSError:
        return {"ok": False, "id": fid, "errors": [{"code": "folder", "msg": T("폴더가 없거나 링크임", "folder missing or a link")}]}
    if not ID_RE.match(fid) or len(fid) > ID_MAX:
        errs.append(("id", T("폴더 이름은 u- 로 시작하는 id", "folder name must be an id starting with u-")))
    elif os.path.lexists(os.path.join(data_dir(), "widgets", fid)):   # 앱은 설치된 위젯을 덮어쓰지 않는다: 승인함에 올려도 설치할 수 없으니 여기서 막는다
        errs.append(("installed", T("같은 id 의 위젯이 이미 설치돼 있음(다른 id 로 만든다)", "a widget with this id is already installed (use another id)")))
    names = sorted(os.listdir(folder))
    if names != sorted(FILES):
        errs.append(("files", T("파일은 widget.json 과 index.html 둘뿐이어야 함(있는 것: ", "only widget.json and index.html are allowed (found: ") + ", ".join(names[:8]) + ")"))
    blobs = {}
    for n in FILES:
        try:
            blobs[n] = read_file(folder, n)
        except (OSError, ValueError) as e:
            errs.append(("files", str(e) if isinstance(e, ValueError) else T("읽지 못함: ", "cannot read: ") + n))
    m = None
    if "widget.json" in blobs:
        try:
            m = json.loads(blobs["widget.json"].decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            errs.append(("manifest", T("widget.json 이 JSON 이 아님", "widget.json is not JSON")))
        else:
            check_manifest(m, fid, errs)
    if "index.html" in blobs:
        try:
            check_html(blobs["index.html"].decode("utf-8"), errs)
        except UnicodeDecodeError:
            errs.append(("html", T("index.html 이 UTF-8 이 아님", "index.html is not UTF-8")))
    out = {"ok": not errs, "id": fid, "errors": [{"code": c, "msg": s} for c, s in errs]}
    if not errs:
        out.update({"name": m["name"], "description": m.get("description", ""), "size": m["size"], "refresh": m["refresh"],
                    "sources": m["sources"], "digest": digest_of(blobs)})
    return out


def proposals_dir():
    return os.environ.get("MARU_WIDGET_PROPOSALS") or os.path.join(data_dir(), "widget-proposals")


def examples_dir():
    return os.environ.get("MARU_WIDGET_EXAMPLES") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "widgets")


def source_text(s):
    t = s.get("type")
    if t == "maru":
        return T("마루 값 ", "maru value ") + s.get("key", "")
    if t == "dir":
        return T("폴더의 파일 이름 목록 ", "file names in ") + s.get("path", "")
    return T("파일 글 ", "file text ") + s.get("path", "")


def main(argv):
    if not argv or argv[0] in ("-h", "--help", "help"):
        print(__doc__.strip())
        return 0 if argv else 2
    cmd, rest = argv[0], argv[1:]
    if cmd == "check":
        as_json = "--json" in rest
        rest = [x for x in rest if x != "--json"]
        if len(rest) != 1:
            print("widget check [--json] <폴더>", file=sys.stderr)
            return 2
        r = check(rest[0])
        if as_json:
            print(json.dumps(r, ensure_ascii=False))
        elif r["ok"]:
            print(T("통과: ", "ok: ") + r["id"] + " (" + r["name"] + ")")
            for k, s in r["sources"].items():
                print("  " + k + ": " + source_text(s))
            print("  digest " + r["digest"])
            print(T("앱의 「알림과 승인함」에서 미리 보고 승인하면 칩 선반에 붙는다.", "Preview and approve it in the app's inbox to add it to the chip shelf."))
        else:
            print(T("거부: ", "refused: ") + r["id"])
            for e in r["errors"]:
                print("  [" + e["code"] + "] " + e["msg"])
        return 0 if r["ok"] else 1
    if cmd == "list":
        base = os.path.join(data_dir(), "widgets")
        try:
            names = sorted(n for n in os.listdir(base) if ID_RE.match(n))
        except OSError:
            names = []
        if not names:
            print(T("설치된 위젯 없음", "no widgets installed"))
        for n in names:
            print(n)
        return 0
    if cmd == "examples":
        try:
            names = sorted(n for n in os.listdir(examples_dir()) if ID_RE.match(n))
        except OSError:
            names = []
        for n in names:
            print(n)
        return 0
    if cmd == "propose":
        if len(rest) != 2 or rest[0] != "--example" or not ID_RE.match(rest[1]):
            print("widget propose --example <id>", file=sys.stderr)
            return 2
        src = os.path.join(examples_dir(), rest[1])
        r = check(src)
        if not r["ok"]:
            if "installed" in {e["code"] for e in r["errors"]}:
                print(T("이미 설치된 위젯이라 제안하지 않음: ", "already installed, not proposed: ") + rest[1], file=sys.stderr)
                return 1
            print(T("예시 꾸러미가 검사를 통과하지 못함", "the example package failed the check"), file=sys.stderr)
            return 1
        dst = os.path.join(proposals_dir(), rest[1])
        if os.path.lexists(dst):
            print(T("같은 id 의 제안이 이미 있음: ", "a proposal with this id already exists: ") + dst, file=sys.stderr)
            return 1
        os.makedirs(proposals_dir(), exist_ok=True)
        tmp = dst + ".tmp-" + str(os.getpid())
        os.mkdir(tmp)
        for n in FILES:
            shutil.copyfile(os.path.join(src, n), os.path.join(tmp, n), follow_symlinks=False)
        os.rename(tmp, dst)
        print(T("제안을 만들었다: ", "proposal created: ") + dst)
        print(T("앱의 「알림과 승인함」에서 미리 보고 승인한다.", "Preview and approve it in the app's inbox."))
        return 0
    print(T("모르는 명령: ", "unknown command: ") + cmd, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
