#!/usr/bin/env python3
# @MX:NOTE surface_ask 실제 claude 손 시험: 앱 대신 서명한 답을 늦게 써 넣어 도구 호출이 끊기지 않고 답이 닿는지 본다(CI 아님)
# @MX:SPEC docs/specs/live-surface.md
"""surface_ask 실제 claude 확인(손으로 돌리는 시험, CI 아님). 앱 창을 띄우지 않는다.

실제 `claude -p` 가 maru MCP 서버(scripts/surface_mcp.py)의 surface_ask 를 부르면, 이 스크립트가 앱 대신
요청 파일을 읽고 WAIT 초 뒤 서명한 답(또는 건너뛰기)을 써 넣는다. 도구 호출이 끊기지 않고 답이 세션에 닿는지 본다.

    python3 scripts/e2e-surface-ask.py answer 5     # A: 답
    python3 scripts/e2e-surface-ask.py skip 5       # B: 건너뛰기
    python3 scripts/e2e-surface-ask.py answer 300   # C: 오래 기다림

환경: MARU_CLAUDE_BIN(기본 claude), E2E_MODEL(기본 haiku). openssl 이 있어야 한다.
모델 호출 1번이 든다. 회고 훅이 돌지 않게 AGENT_REFLECTING=1 로 부른다. 임시 폴더는 끝나면 지운다.
"""
import hashlib, json, os, re, shutil, subprocess, sys, tempfile, threading, time

HERE = os.path.dirname(os.path.abspath(__file__))
SRV = os.path.join(HERE, "surface_mcp.py")
SID = "e2e-sask-0001"
DI = bytes.fromhex("3031300d060960864801650304020105000420")
PARTS_PROMPT = ("surface_ask 도구를 한 번만 불러. 인자: s=main, parts=[{id:env,t:select,label:어디에?,options:[staging,production]},"
                "{id:note,t:field,label:메모,opt:true}]. 받은 결과 글(JSON)을 고치지 말고 그대로 한 줄로 출력해. 다른 도구는 쓰지 마.")


def keypair(tmp):
    pem = os.path.join(tmp, "k.pem")
    subprocess.run(["openssl", "genrsa", "-out", pem, "2048"], check=True, capture_output=True)
    kt = subprocess.run(["openssl", "rsa", "-in", pem, "-text", "-noout"], check=True, capture_output=True, text=True).stdout

    def num(name):
        m = re.search(name + r":\s*\n((?:\s+[0-9a-f:]+\n)+)", kt + "\n")
        return int(m.group(1).replace(":", "").replace(" ", "").replace("\n", ""), 16)
    n, d = num("modulus"), num("privateExponent")
    os.unlink(pem)
    return n, d


def sign(n, d, msg):
    em = b"\x00\x01" + b"\xff" * (256 - 3 - 51) + b"\x00" + DI + hashlib.sha256(msg).digest()
    return format(pow(int.from_bytes(em, "big"), d, n), "x")


def stext(rid, act, parts, vals):
    lines = ["maru-sask-v1", rid, act]
    if act == "answer":
        lines += [p["id"].encode().hex() + ":" + vals[p["id"]].encode().hex() for p in parts]
    return "\n".join(lines).encode()


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "answer"
    wait = int(sys.argv[2]) if len(sys.argv) > 2 else 5
    if mode not in ("answer", "skip"):
        sys.exit("mode: answer | skip")
    tmp = tempfile.mkdtemp(prefix="sask-e2e-")
    stop = threading.Event()
    log = {"mode": mode, "wait": wait}
    try:
        n, d = keypair(tmp)
        sd = os.path.join(tmp, "sask"); os.mkdir(sd, 0o700)
        on = os.path.join(sd, SID + ".saskon"); open(on, "w").close()

        def keep_on():   # 앱이 켜져 있다는 신호(30초 넘게 낡으면 서버가 실패)
            while not stop.wait(10):
                os.utime(on, None)

        def respond():
            rq, req = os.path.join(sd, SID + ".sask.json"), {}
            while not stop.is_set() and "id" not in req:
                time.sleep(0.2)
                try:
                    req = json.load(open(rq))
                except (OSError, ValueError):
                    req = {}
            if stop.is_set():
                return
            log["asked_at"] = time.time()
            if stop.wait(wait):
                return
            vals = {"env": "production", "note": "e2e 메모"} if mode == "answer" else {}
            a = {"v": 1, "id": req["id"], "action": mode, "sig": sign(n, d, stext(req["id"], mode, req["parts"], vals))}
            if mode == "answer":
                a["values"] = vals
            t = os.path.join(sd, ".a.tmp")
            with open(t, "w") as f:
                json.dump(a, f)
            os.replace(t, os.path.join(sd, SID + ".sask.ans.json"))
            log["answered_at"] = time.time()

        threading.Thread(target=keep_on, daemon=True).start()
        threading.Thread(target=respond, daemon=True).start()
        mcp = {"mcpServers": {"maru": {"command": sys.executable, "args": ["-I", SRV],
                                       "env": {"MARU_APP_SESSION": SID, "MARU_SURF_DIR": sd, "MARU_ASK_PUB": format(n, "x")}}}}
        env = dict(os.environ, AGENT_REFLECTING="1")
        cmd = [os.environ.get("MARU_CLAUDE_BIN", "claude"), "-p", "--model", os.environ.get("E2E_MODEL", "haiku"),
               "--mcp-config", json.dumps(mcp), "--strict-mcp-config", "--setting-sources", "", "--allowedTools", "mcp__maru__surface_ask", "--", PARTS_PROMPT]   # -- 없으면 프롬프트를 도구 목록 값으로 읽는다
        t0 = time.time()
        p = subprocess.run(cmd, cwd=tmp, env=env, capture_output=True, text=True, timeout=wait + 600)
        log["secs"] = round(time.time() - t0, 1)
        out = p.stdout.strip()
        left = sorted(os.listdir(sd))
        want = ("production" in out and "e2e" in out) if mode == "answer" else ("skip" in out.lower() or "건너" in out)
        ok = p.returncode == 0 and "asked_at" in log and "answered_at" in log and want and not [f for f in left if ".sask." in f or f.startswith(".a.")]
        for k in ("asked_at", "answered_at"):   # 띄운 뒤 몇 초에 물었고 답했는지(나머지는 답 뒤 마무리)
            if k in log: log[k[:-3] + "_s"] = round(log[k] - t0, 1)
        log.update(rc=p.returncode, asked="asked_at" in log, answered="answered_at" in log, got_answer=want, left=left)
        print(("PASS " if ok else "FAIL ") + json.dumps({k: v for k, v in log.items() if not k.endswith("_at")}, ensure_ascii=False))
        if not ok:
            print("\n".join((out + "\n" + p.stderr.strip()).splitlines()[-10:]))
        return 0 if ok else 1
    finally:
        stop.set()
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
