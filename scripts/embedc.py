#!/usr/bin/env python3
# @MX:NOTE 임베딩 도우미 클라이언트(표준 라이브러리만): 상주 도우미에 의미 유사도를 묻고, 없으면 None 으로 BM25 만 쓰게 한다
# @MX:SPEC docs/specs/memory-search.md
"""검색기(recall.py)가 턴마다 부른다. 모델을 직접 읽지 않는다.

도우미(embed.py serve)가 `data/embed/embed.sock` 에서 기다리면 질의와 후보 글을 보내 코사인 유사도를 받는다.
도우미가 없고 모델이 설치돼 있으면 뒤에서 띄우고 이번 턴은 None(BM25 만)을 돌려준다. 어떤 오류도 None 이다.
"""
import json, os, socket, subprocess, sys, time

TIMEOUT = 0.6          # 한 턴에 기다리는 최대 초. 넘으면 이번 턴은 BM25 만
SPAWN_GAP = 60         # 도우미 띄우기를 이 초보다 자주 하지 않는다
MAX_REQ = 4 << 20      # 요청 상한(후보 글 합계)


def home(data):
    return os.path.join(data, "embed") if data else ""


def off(data):
    """설정의 「의미로 찾기」를 끈 표지(앱이 data/state/embed-off 로 둔다)."""
    return bool(data) and os.path.exists(os.path.join(data, "state", "embed-off"))


def installed(data):
    if off(data): return False
    h = home(data)
    return bool(h) and os.path.isfile(os.path.join(h, "model", "manifest.json")) and os.path.isfile(os.path.join(h, "venv", "bin", "python"))


def manifest(data):
    try:
        with open(os.path.join(home(data), "model", "manifest.json"), encoding="utf-8") as f: d = json.load(f)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def _spawn(data):
    h = home(data)
    mark = os.path.join(h, "spawn.at")
    try:
        if time.time() - os.lstat(mark).st_mtime < SPAWN_GAP: return
    except OSError:
        pass
    old = os.umask(0o077)
    try:
        with open(mark, "w") as f: f.write(str(int(time.time())))
        py = os.path.join(h, "venv", "bin", "python")
        here = os.path.dirname(os.path.abspath(__file__))
        with open(os.devnull, "rb") as dn_in, open(os.path.join(h, "serve.log"), "ab") as log:
            subprocess.Popen([py, "-I", os.path.join(here, "embed.py"), "serve", "--data", data], stdin=dn_in, stdout=log, stderr=log,
                             start_new_session=True, close_fds=True, cwd=h)
    except OSError:
        pass
    finally:
        os.umask(old)


def ask(data, req, timeout=TIMEOUT, spawn=True):
    """한 요청을 보내고 응답(dict)을 받는다. 실패하면 None."""
    if os.environ.get("MARU_EMBED") == "0" or not installed(data): return None
    sock = os.path.join(home(data), "embed.sock")
    raw = (json.dumps(req, ensure_ascii=False) + "\n").encode("utf-8")
    if len(raw) > MAX_REQ: return None
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    end = time.time() + timeout   # 연결·보내기·받기를 합쳐 timeout 안쪽
    s.settimeout(timeout)
    try:
        s.connect(sock)
        s.settimeout(max(end - time.time(), 0.01))
        s.sendall(raw)
        buf = b""
        while not buf.endswith(b"\n"):
            s.settimeout(max(end - time.time(), 0.01))
            c = s.recv(1 << 16)
            if not c: break
            buf += c
            if len(buf) > MAX_REQ: return None
        d = json.loads(buf.decode("utf-8"))
        return d if isinstance(d, dict) and d.get("ok") else None
    except (OSError, ValueError, UnicodeDecodeError):
        if spawn: _spawn(data)
        return None
    finally:
        s.close()


def sims(data, query, docs, extra=(), timeout=TIMEOUT):
    """질의와 후보 [(키, 글)] 의 코사인 {키: 값}. extra 는 질의 말고 따로 견줄 글 [(키, 글)](쓰임 표시의 그때 질문 등)이며 {키: 질의와의 코사인} 에 함께 담긴다."""
    if not query or not docs: return None
    d = ask(data, {"op": "sim", "q": query[:2000], "docs": [[k, t[:800]] for k, t in list(docs) + list(extra)]}, timeout)
    s = d.get("s") if d else None
    return s if isinstance(s, dict) else None


if __name__ == "__main__":
    # 사람이 확인하는 길: embedc.py ping <data>
    if len(sys.argv) >= 3 and sys.argv[1] == "ping":
        d = ask(sys.argv[2], {"op": "ping"}, 2.0)
        print(json.dumps(d or {"ok": 0, "installed": installed(sys.argv[2])}, ensure_ascii=False))
