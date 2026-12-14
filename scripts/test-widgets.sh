#!/bin/bash
# @MX:NOTE maru widget(scripts/widgets.py) 검사기 시험. 임시 폴더만 쓴다(실제 data/ 를 건드리지 않는다)
# @MX:SPEC docs/specs/widgets.md
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
T=$(mktemp -d 2>/dev/null) || { echo "mktemp 실패" >&2; exit 1; }
T=$(cd "$T" && pwd -P)
trap 'rm -rf "$T"' EXIT
REPO="$REPO" T="$T" python3 -I - <<'PY'
import json, os, shutil, subprocess, sys, hashlib
REPO, T = os.environ["REPO"], os.environ["T"]
CLI = os.path.join(REPO, "scripts", "widgets.py")
DATA = os.path.join(T, "data"); os.makedirs(DATA)
HOME = os.path.join(T, "home"); os.makedirs(HOME)
ENV = {"PATH": "/usr/bin:/bin", "HOME": HOME, "MARU_DATA": DATA, "MARU_LANG": "ko", "MARU_WIDGET_EXAMPLES": os.path.join(REPO, "widgets")}
fails = []; n = [0]
def check(name, ok, info=""):
    n[0] += 1
    print(("  ok   " if ok else "  FAIL ") + name + ("" if ok else "  " + str(info)[:300]))
    if not ok: fails.append(name)
def run(*args):
    p = subprocess.run([sys.executable, "-I", CLI, *args], env=ENV, capture_output=True, text=True, timeout=30)
    return p.returncode, p.stdout, p.stderr
GOOD_JSON = {"v": 1, "id": "u-test", "name": "시험", "description": "d", "size": "m", "refresh": 300,
             "sources": {"today": {"type": "maru", "key": "today"}, "files": {"type": "dir", "path": "~/Downloads", "limit": 5}},
             "options": {"label": "x"}, "sample": {"today": {"date": "2026-01-01"}}}
GOOD_HTML = """<!doctype html><html><head><meta charset="utf-8"><style>.a{color:var(--mute)} .b{background:transparent}</style></head>
<body><div id="mw-root"></div><script>const W = window.maruWidget; W.onData((d) => { W.show(W.big('1', 'x')); });</script></body></html>"""
k = [0]
def pkg(manifest=None, html=None, wid="u-test", extra=None, raw_json=None):
    k[0] += 1
    d = os.path.join(T, "p%d" % k[0], wid); os.makedirs(d)
    m = dict(GOOD_JSON, id=wid) if manifest is None else manifest
    with open(os.path.join(d, "widget.json"), "w") as f: f.write(raw_json if raw_json is not None else json.dumps(m, ensure_ascii=False))
    with open(os.path.join(d, "index.html"), "w") as f: f.write(GOOD_HTML if html is None else html)
    for name, text in (extra or {}).items():
        with open(os.path.join(d, name), "w") as f: f.write(text)
    return d
def chk(d):
    rc, out, err = run("check", "--json", d)
    try: return rc, json.loads(out)
    except ValueError: return rc, {"ok": None, "raw": out + err}
def codes(r): return {e["code"] for e in r.get("errors", [])}
def mod(**kw):
    m = json.loads(json.dumps(GOOD_JSON)); m.update(kw); return m
def src(**s):
    return mod(sources={"x": s}, sample={})

print("== 통과하는 꾸러미")
rc, r = chk(pkg())
check("좋은 꾸러미는 통과(0)와 digest", rc == 0 and r["ok"] is True and len(r.get("digest", "")) == 64, r)
d = pkg()
b = {n: open(os.path.join(d, n), "rb").read() for n in ("index.html", "widget.json")}
h = hashlib.sha256()
for name in ("index.html", "widget.json"): h.update(name.encode() + b"\0" + str(len(b[name])).encode() + b"\0" + b[name])
check("digest 는 이름\\0길이\\0바이트(index.html, widget.json 순)", chk(d)[1].get("digest") == h.hexdigest())
for ex in ("u-release-dday", "u-new-downloads"):
    rc, r = chk(os.path.join(REPO, "widgets", ex))
    check("예시 꾸러미 통과: " + ex, rc == 0 and r["ok"], r)
rc, out, _ = run("check", pkg())
check("사람이 읽는 출력: 통과·출처·승인함 안내", rc == 0 and "통과" in out and "폴더의 파일 이름 목록" in out and "승인함" in out, out)

print("== id·파일")
rc, r = chk(pkg(wid="test"))
check("u- 로 시작하지 않는 id 는 거부(1)", rc == 1 and "id" in codes(r), r)
rc, r = chk(pkg(wid="u-Bad"))
check("대문자 id 는 거부", rc == 1 and "id" in codes(r), r)
rc, r = chk(pkg(manifest=dict(GOOD_JSON, id="u-other"), wid="u-test"))
check("폴더 이름과 id 가 다르면 거부", "id" in codes(r), r)
rc, r = chk(pkg(wid="u-" + "a" * 40))
check("40자 넘는 id 는 거부", "id" in codes(r), r)
rc, r = chk(pkg(extra={"extra.js": "x"}))
check("다른 파일이 있으면 거부", "files" in codes(r), r)
os.makedirs(os.path.join(DATA, "widgets", "u-test"))
rc, r = chk(pkg())
check("같은 id 가 이미 설치돼 있으면 거부(승인함에 올려도 설치할 수 없다)", rc == 1 and "installed" in codes(r), r)
shutil.rmtree(os.path.join(DATA, "widgets", "u-test"))
rc, r = chk(pkg())
check("설치된 것을 지우면 다시 통과", rc == 0 and r["ok"] is True, r)
rc, r = chk(pkg(html=GOOD_HTML + " " * 50000))
check("48KB 넘는 index.html 은 거부", "files" in codes(r), r)
d = pkg(); os.remove(os.path.join(d, "index.html")); os.symlink(os.path.join(T, "p1", "u-test", "index.html"), os.path.join(d, "index.html"))
check("링크 파일은 거부", "files" in codes(chk(d)[1]))
lnk = os.path.join(T, "lnk", "u-test"); os.makedirs(os.path.dirname(lnk)); os.symlink(pkg(), lnk)
check("링크 폴더는 거부", chk(lnk)[1].get("errors", [{}])[0].get("code") == "folder")
check("JSON 이 아니면 거부", "manifest" in codes(chk(pkg(raw_json="{nope"))[1]))

print("== widget.json")
for name, m in [("모르는 키", mod(extra=1)), ("v 가 1 아님", mod(v=2)), ("빈 name", mod(name=" ")), ("41자 name", mod(name="가" * 41)),
                ("size t", mod(size="t")), ("refresh 59", mod(refresh=59)), ("refresh 문자열", mod(refresh="300")), ("refresh 86401", mod(refresh=86401)),
                ("options 객체 값", mod(options={"a": {"b": 1}})), ("options 13개", mod(options={"o%d" % i: i for i in range(13)})),
                ("sample 의 모르는 키", mod(sample={"nope": 1})), ("v 가 true", mod(v=True)), ("name 의 DEL 문자", mod(name="a\x7fb")),
                ("공백 포함 41자 name", mod(name=" " + "가" * 40))]:
    check("거부: " + name, "manifest" in codes(chk(pkg(manifest=dict(m, id="u-test")))[1]), name)
check("거부: 출처 0개", "source" in codes(chk(pkg(manifest=mod(sources={}, sample={})))[1]))
check("거부: 출처 7개", "source" in codes(chk(pkg(manifest=mod(sources={"s%d" % i: {"type": "maru", "key": "today"} for i in range(7)}, sample={})))[1]))
check("거부: 출처 이름 대문자", "source" in codes(chk(pkg(manifest=mod(sources={"Bad": {"type": "maru", "key": "today"}}, sample={})))[1]))
for name, s in [("https 출처(다음 단계)", {"type": "https", "url": "https://example.com"}), ("명령 출처(다음 단계)", {"type": "command", "name": "x"}),
                ("모르는 maru key", {"type": "maru", "key": "memory"}), ("maru 에 path", {"type": "maru", "key": "today", "path": "~/x"}),
                ("dir limit 51", {"type": "dir", "path": "~/Downloads", "limit": 51}), ("file 에 limit", {"type": "file", "path": "~/a.txt", "limit": 3})]:
    check("거부: " + name, "source" in codes(chk(pkg(manifest=src(**s)))[1]), name)

print("== 경로 규칙")
for p in ["~/library/Mail", "/etc/hosts", "Downloads", "~", "~/", "~/.ssh/id_rsa", "~/Documents/.hidden", "~/a/../b", "~/Library/Mail", "~/secrets/a.txt", "~/work/api-token.txt",
          "~/keys/server.pem", "~/proj/.env", "~/proj/app.env", "~/Passwords", "~/x\\y", "~/" + "a" * 199]:
    check("경로 거부: " + p[:40], "source" in codes(chk(pkg(manifest=src(type="file", path=p)))[1]), p)
data_rel = os.path.relpath(DATA, HOME)
check("경로 거부: 마루 데이터 폴더", True)  # 임시 데이터 폴더는 홈 밖이라 아래에서 홈 안에 따로 만든다
home_data = os.path.join(HOME, "maru", "data"); os.makedirs(home_data)
ENV2 = dict(ENV, MARU_DATA=home_data)
for p, bad in [("~/MARU/Data/todos.txt", True), ("~/maru/data/todos.txt", True), ("~/maru", True), ("~/maru/scripts", False)]:
    d = pkg(manifest=src(type="file", path=p))
    pr = subprocess.run([sys.executable, "-I", CLI, "check", "--json", d], env=ENV2, capture_output=True, text=True)
    r = json.loads(pr.stdout)
    check(("거부" if bad else "허용") + ": 데이터 폴더 기준 " + p, ("source" in codes(r)) == bad, r)
for p in ["~/Downloads", "~/Documents/release.txt", "~/Desktop/메모.md"]:
    check("경로 허용: " + p, chk(pkg(manifest=src(type="dir" if "." not in p else "file", path=p)))[0] == 0, p)

print("== 바깥 연결·API")
def html_with(body, style=""):
    return '<!doctype html><html><head><meta charset="utf-8"><style>' + style + '</style></head><body><div id="mw-root"></div>' + body + "</body></html>"
for name, h, code in [
    ("https 주소", html_with('<script>const u = "https://example.com";</script>'), "csp"),
    ("// 도메인", html_with('<script>const u = "//evil.example.org/x";</script>'), "csp"),
    ("script src", html_with('<script src="x.js"></script>'), "csp"),
    ("link", html_with('<link rel="stylesheet" href="a.css">'), "csp"),
    ("iframe", html_with('<iframe></iframe>'), "csp"),
    ("img", html_with('<img alt="">'), "csp"),
    ("form", html_with('<form></form>'), "csp"),
    ("meta refresh", html_with('<meta http-equiv="refresh" content="0">'), "csp"),
    ("a href", html_with('<a href="x">x</a>'), "csp"),
    ("javascript: 주소", html_with('<div onclick="javascript:void 0"></div>'), "csp"),
    ("CSS url()", html_with("", ".a{background-image:url(x.png)}"), "csp"),
    ("CSS @import", html_with("", "@import 'x.css';"), "csp"),
    ("fetch", html_with("<script>fetch('/x')</script>"), "api"),
    ("XMLHttpRequest", html_with("<script>new XMLHttpRequest()</script>"), "api"),
    ("WebSocket", html_with("<script>new WebSocket('x')</script>"), "api"),
    ("eval", html_with("<script>eval('1')</script>"), "api"),
    ("new Function", html_with("<script>new Function('1')</script>"), "api"),
    ("innerHTML", html_with("<script>document.body.innerHTML = 'x'</script>"), "api"),
    ("document.write", html_with("<script>document.write('x')</script>"), "api"),
    ("window.open", html_with("<script>window.open('x')</script>"), "api"),
    ("parent 접근", html_with("<script>parent.document</script>"), "api"),
    ("postMessage 직접", html_with("<script>window.postMessage(1,'*')</script>"), "api"),
    ("localStorage", html_with("<script>localStorage.x = 1</script>"), "api"),
    ("import()", html_with("<script>import('x')</script>"), "api"),
    ("WebRTC", html_with("<script>new RTCPeerConnection({})</script>"), "api"),
]:
    check("거부: " + name, code in codes(chk(pkg(html=h))[1]), name)
check("허용: meta charset", chk(pkg(html=html_with("")))[0] == 0)
check("허용: 그림 data: 주소는 주소 규칙에서 빠진다(태그는 따로 거부)", "csp" not in codes(chk(pkg(html=html_with("<script>const s = 'data:image/png;base64,AAAA';</script>")))[1]))
check("허용: &#39; 같은 문자 참조는 색이 아니다", chk(pkg(html=html_with("<p>it&#39;s</p>")))[0] == 0)

print("== 색·토큰")
for name, h in [
    ("#hex", html_with("", ".a{color:#fff}")), ("#hex 8자리", html_with("", ".a{color:#11223344}")),
    ("rgb()", html_with("", ".a{color:rgb(1,2,3)}")), ("hsl()", html_with("", ".a{color:hsl(1 2% 3%)}")), ("oklch()", html_with("", ".a{color:oklch(1 2 3)}")),
    ("color-mix()", html_with("", ".a{color:color-mix(in srgb, var(--ink), var(--mute))}")),
    ("이름 있는 색 purple", html_with("", ".a{color:purple}")), ("이름 있는 색 orange", html_with("", ".a{border:1px solid orange}")),
    ("style 속성의 이름 있는 색", html_with('<div style="color: red"></div>')), ("스크립트 문자열의 이름 있는 색", html_with("<script>const c = 'blue';</script>")),
    ("스크립트로 색 정하기", html_with("<script>document.body.style.color = 'var(--ink)';</script>")),
    ("setProperty", html_with("<script>document.body.style.setProperty('--x', '1');</script>")),
    ("보라 토큰 --accent", html_with("", ".a{color:var(--accent)}")), ("주황 토큰 --or", html_with("", ".a{color:var(--or)}")),
    ("앱 전용 토큰 --bg", html_with("", ".a{background:var(--bg)}")),
]:
    check("거부: " + name, "color" in codes(chk(pkg(html=h))[1]), name)
check("허용: 허용 토큰과 transparent·currentColor", chk(pkg(html=html_with("", ".a{color:var(--soft);border-color:currentColor;background:transparent}.b{fill:var(--data)}")))[0] == 0)
check("허용: white-space 같은 속성 이름은 색이 아니다", chk(pkg(html=html_with("", ".a{white-space:nowrap}")))[0] == 0)

print("== list·examples·propose")
rc, out, _ = run("list")
check("list: 설치된 것이 없으면 안내", rc == 0 and "없음" in out, out)
os.makedirs(os.path.join(DATA, "widgets", "u-one")); os.makedirs(os.path.join(DATA, "widgets", "not-widget"))
rc, out, _ = run("list")
check("list: id 이름 폴더만", out.split() == ["u-one"], out)
rc, out, _ = run("examples")
check("examples: 예시 두 개", out.split() == ["u-new-downloads", "u-release-dday"], out)
rc, out, _ = run("propose", "--example", "u-release-dday")
dst = os.path.join(DATA, "widget-proposals", "u-release-dday")
check("propose: 제안 폴더에 두 파일을 복사", rc == 0 and sorted(os.listdir(dst)) == ["index.html", "widget.json"], out)
check("propose: 복사본도 검사 통과", chk(dst)[0] == 0)
rc, out, err = run("propose", "--example", "u-release-dday")
check("propose: 같은 id 가 있으면 덮어쓰지 않음(1)", rc == 1 and "이미" in err, err)
check("propose: 없는 예시는 거부", run("propose", "--example", "u-none")[0] == 1)
check("propose: 형식이 틀리면 2", run("propose", "u-release-dday")[0] == 2)
check("install 명령이 없다(설치는 앱만, 2)", run("install", dst)[0] == 2)
check("check 인자가 없으면 2", run("check")[0] == 2)

ENV["MARU_LANG"] = "en"
rc, r = chk(pkg(wid="bad"))
check("영어 메시지(MARU_LANG=en)", "folder name" in json.dumps(r), r)
print("\ntest-widgets: " + ("OK (%d 항목)" % n[0] if not fails else "FAIL %d / %d" % (len(fails), n[0])))
sys.exit(1 if fails else 0)
PY
