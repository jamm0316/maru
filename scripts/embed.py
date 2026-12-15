#!/usr/bin/env python3
# @MX:NOTE 임베딩 도우미: 작은 로컬 모델(ONNX)을 받아 두고, 상주하며 질의·기억 글의 의미 유사도를 계산한다(선택 설치)
# @MX:SPEC docs/specs/memory-search.md
"""선택 설치하는 의미 검색 도우미. 기억 글은 맥 밖으로 나가지 않는다.

  embed.py install --data DIR [--model e5-small|bge-m3]   전용 venv(data/embed/venv)에 onnxruntime·tokenizers·numpy 를 넣고 모델을 내려받는다
  embed.py serve   --data DIR                             (venv 의 python 으로) data/embed/embed.sock 에서 기다린다. 15분 동안 요청이 없으면 끝난다
  embed.py status  --data DIR                             설치 상태 한 줄(JSON)
  embed.py remove  --data DIR                             data/embed 를 휴지통 대신 data/embed.removed-<시각> 으로 옮긴다

요청은 한 줄 JSON: {"op":"ping"} | {"op":"sim","q":"…","docs":[[키, 글], …]} → {"ok":1,"s":{키: 코사인}}.
글 벡터는 글 해시로 캐시한다(data/embed/cache.npz). 모델·venv·캐시는 모두 data/ 아래라 저장소에 섞이지 않는다.
"""
import argparse, hashlib, json, os, shutil, signal, socket, subprocess, sys, time, urllib.request

IDLE_EXIT = 900
MAX_TOKENS = 256
BATCH = 16
CACHE_MAX = 20000
SAVE_GAP = 30

# @MX:ANCHOR [mem-embed-models] 고를 수 있는 임베딩 모델과 쓰는 법(접두어·풀링)
# @MX:SPEC docs/specs/memory-search.md
MODELS = {
    "e5-small": {"repo": "Xenova/multilingual-e5-small", "file": "onnx/model_quantized.onnx", "pool": "mean", "qp": "query: ", "dp": "passage: ", "dim": 384,
                 # 실제 기록 154문항 격자 1위(유사도 p50 0.847·p99 0.885): 벡터만으로 통과는 p99 근처에서만
                 "hyb": {"w_bm": 1.0, "w_vec": 0.5, "vmin": 0.874, "vpass": 0.88, "vdrop": 0.0, "fbsim": 0.88}},
    "bge-m3": {"repo": "Xenova/bge-m3", "file": "onnx/model_quantized.onnx", "pool": "cls", "qp": "", "dp": "", "dim": 1024,
               # 유사도 띠가 낮다(p50 0.431·p99 0.566). vmin 은 격자 1위, vpass·fbsim 은 p99 근처로 올림(격자 1위 0.547 은 잡음 46/46)
               "hyb": {"w_bm": 1.0, "w_vec": 0.5, "vmin": 0.547, "vpass": 0.57, "vdrop": 0.0, "fbsim": 0.6}},
}
PIP_PKGS = ["onnxruntime", "tokenizers", "numpy"]


def home(data): return os.path.join(data, "embed")


# ---- 설치
def _get(url, dest):
    tmp = dest + ".part"
    req = urllib.request.Request(url, headers={"User-Agent": "maru-embed"})
    with urllib.request.urlopen(req, timeout=60) as r, open(tmp, "wb") as f:
        shutil.copyfileobj(r, f, 1 << 20)
    os.replace(tmp, dest)


def cmd_install(a):
    m = MODELS.get(a.model)
    if not m: print("모르는 모델: " + a.model, file=sys.stderr); return 2
    h = home(a.data); os.makedirs(h, mode=0o700, exist_ok=True)
    venv = os.path.join(h, "venv")
    py = os.path.join(venv, "bin", "python")
    if not os.path.isfile(py):
        print("venv 만드는 중…", flush=True)
        subprocess.check_call([sys.executable, "-m", "venv", venv])
    print("패키지 설치 중…", flush=True)
    subprocess.check_call([py, "-m", "pip", "install", "-q", "--upgrade", "pip"])
    subprocess.check_call([py, "-m", "pip", "install", "-q"] + PIP_PKGS)
    md = os.path.join(h, "model.new"); shutil.rmtree(md, ignore_errors=True); os.makedirs(md)
    base = "https://huggingface.co/%s/resolve/main/" % m["repo"]
    for f, out in ((m["file"], "model.onnx"), ("tokenizer.json", "tokenizer.json")):
        print("내려받는 중: " + f, flush=True)
        _get(base + f, os.path.join(md, out))
    if os.path.getsize(os.path.join(md, "model.onnx")) < (1 << 20): print("모델 파일이 너무 작다", file=sys.stderr); return 1
    man = dict(m, name=a.model, at=int(time.time()))
    with open(os.path.join(md, "manifest.json"), "w", encoding="utf-8") as f: json.dump(man, f, ensure_ascii=False)
    old = os.path.join(h, "model")
    if os.path.isdir(old): shutil.rmtree(old)
    os.replace(md, old)
    for p in ("cache.npz",):   # 모델이 바뀌면 옛 벡터는 쓸 수 없다
        try: os.remove(os.path.join(h, p))
        except OSError: pass
    _stop(a.data)
    print("완료: " + a.model)
    return 0


def _stop(data):
    try:
        s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM); s.settimeout(1.0)
        s.connect(os.path.join(home(data), "embed.sock")); s.sendall(b'{"op":"quit"}\n'); s.recv(100); s.close()
    except OSError:
        pass


def _ping(data):
    try:
        s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM); s.settimeout(1.0)
        s.connect(os.path.join(home(data), "embed.sock")); s.sendall(b'{"op":"ping"}\n')
        ok = b'"ok": 1' in s.recv(4096); s.close(); return ok
    except OSError:
        return False


def cmd_status(a):
    h = home(a.data)
    man = {}
    try: man = json.load(open(os.path.join(h, "model", "manifest.json"), encoding="utf-8"))
    except (OSError, ValueError): pass
    print(json.dumps({"installed": bool(man) and os.path.isfile(os.path.join(h, "venv", "bin", "python")), "model": man.get("name"),
                      "running": _ping(a.data)}, ensure_ascii=False))
    return 0


def cmd_remove(a):
    h = home(a.data)
    if not os.path.isdir(h): return 0
    _stop(a.data)
    os.replace(h, h + ".removed-%d" % int(time.time()))
    print("옮김: data/embed → data/embed.removed-…(지워도 된다)")
    return 0


# ---- 모델
class Model:
    def __init__(self, md):
        import numpy as np, onnxruntime as ort
        from tokenizers import Tokenizer
        self.np = np
        self.man = json.load(open(os.path.join(md, "manifest.json"), encoding="utf-8"))
        so = ort.SessionOptions(); so.intra_op_num_threads = 2; so.log_severity_level = 3
        self.sess = ort.InferenceSession(os.path.join(md, "model.onnx"), so, providers=["CPUExecutionProvider"])
        self.inputs = {i.name for i in self.sess.get_inputs()}
        self.tok = Tokenizer.from_file(os.path.join(md, "tokenizer.json"))
        self.tok.enable_truncation(MAX_TOKENS)
        self.tok.enable_padding()

    def embed(self, texts):
        np = self.np
        out = []
        order = sorted(range(len(texts)), key=lambda i: len(texts[i]))
        vecs = [None] * len(texts)
        for b in range(0, len(order), BATCH):
            idx = order[b:b + BATCH]
            enc = self.tok.encode_batch([texts[i] for i in idx])
            ids = np.array([e.ids for e in enc], dtype=np.int64)
            mask = np.array([e.attention_mask for e in enc], dtype=np.int64)
            feed = {"input_ids": ids, "attention_mask": mask}
            if "token_type_ids" in self.inputs: feed["token_type_ids"] = np.zeros_like(ids)
            h = self.sess.run(None, {k: v for k, v in feed.items() if k in self.inputs})[0]
            if self.man.get("pool") == "cls": v = h[:, 0]
            else: v = (h * mask[..., None]).sum(1) / np.maximum(mask.sum(1, keepdims=True), 1)
            v = v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9)
            for j, i in enumerate(idx): vecs[i] = v[j].astype(np.float32)
        return vecs


class FakeModel:
    """시험용(MARU_EMBED_FAKE=1): 글자 2-gram 해시 벡터. 모델 파일·onnxruntime 없이 상주·캐시·결합 경로를 시험한다."""
    def __init__(self, md):
        import numpy as np
        self.np = np
        self.man = json.load(open(os.path.join(md, "manifest.json"), encoding="utf-8"))

    def embed(self, texts):
        np = self.np
        out = []
        for t in texts:
            v = np.zeros(256, np.float32)
            t = t.lower()
            for i in range(len(t) - 1): v[int(hashlib.md5(t[i:i + 2].encode()).hexdigest()[:6], 16) % 256] += 1
            out.append(v / max(float(np.linalg.norm(v)), 1e-9))
        return out


# ---- 상주
class Server:
    def __init__(self, data):
        self.h = home(data)
        self.m = (FakeModel if os.environ.get("MARU_EMBED_FAKE") == "1" else Model)(os.path.join(self.h, "model"))
        self.np = self.m.np
        self.cache, self.dirty, self.saved = {}, False, time.time()
        self.cpath = os.path.join(self.h, "cache.npz")
        try:
            z = self.np.load(self.cpath)
            if str(z["model"]) == self.m.man.get("name"):
                for k, v in zip(z["keys"], z["vecs"]): self.cache[str(k)] = v
        except Exception:
            pass

    def save(self, force=False):
        if not self.dirty or (not force and time.time() - self.saved < SAVE_GAP): return
        np = self.np
        keys = list(self.cache)[-CACHE_MAX:]
        tmp = self.cpath + ".tmp.npz"
        try:
            np.savez(tmp, model=np.array(self.m.man.get("name")), keys=np.array(keys), vecs=np.stack([self.cache[k] for k in keys]) if keys else np.zeros((0, 1), np.float32))
            os.replace(tmp, self.cpath); self.dirty = False; self.saved = time.time()
        except Exception:
            pass

    def vecs(self, texts, prefix):
        keys = [hashlib.sha1((prefix + t).encode("utf-8", "replace")).hexdigest()[:20] for t in texts]
        miss = [i for i, k in enumerate(keys) if k not in self.cache]
        if miss:
            got = self.m.embed([prefix + texts[i] for i in miss])
            for i, v in zip(miss, got): self.cache[keys[i]] = v
            self.dirty = True
            if len(self.cache) > CACHE_MAX * 1.2:
                for k in list(self.cache)[:len(self.cache) - CACHE_MAX]: del self.cache[k]
        return [self.cache[k] for k in keys]

    def handle(self, req):
        op = req.get("op")
        if op == "ping": return {"ok": 1, "model": self.m.man.get("name"), "cached": len(self.cache)}
        if op == "sim":
            q, docs = req.get("q"), req.get("docs")
            if not isinstance(q, str) or not isinstance(docs, list): return {"ok": 0}
            docs = [d for d in docs if isinstance(d, list) and len(d) == 2 and isinstance(d[0], str) and isinstance(d[1], str)]
            qv = self.m.embed([self.m.man.get("qp", "") + q])[0]
            dv = self.vecs([d[1] for d in docs], self.m.man.get("dp", ""))
            s = {d[0]: round(float(qv @ v), 4) for d, v in zip(docs, dv)}
            self.save()
            return {"ok": 1, "s": s}
        return {"ok": 0}


def cmd_serve(a):
    os.umask(0o077)   # 소켓·캐시·로그는 사용자만
    h = home(a.data)
    sp = os.path.join(h, "embed.sock")
    lock = os.path.join(h, "serve.lock")
    import fcntl
    lf = open(lock, "w")
    try: fcntl.flock(lf, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError: return 0   # 이미 떠 있다
    srv = Server(a.data)
    try: os.unlink(sp)
    except OSError: pass
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    old = os.umask(0o077); s.bind(sp); os.umask(old)
    s.listen(8); s.settimeout(30)
    last = time.time()
    stop = []
    signal.signal(signal.SIGTERM, lambda *_: stop.append(1))
    try:
        while not stop and time.time() - last < IDLE_EXIT:
            try: c, _ = s.accept()
            except socket.timeout: srv.save(True); continue
            last = time.time()
            try:
                c.settimeout(5)
                buf = b""
                while not buf.endswith(b"\n") and len(buf) < (4 << 20):
                    x = c.recv(1 << 16)
                    if not x: break
                    buf += x
                req = json.loads(buf.decode("utf-8"))
                if req.get("op") == "quit": c.sendall(b'{"ok":1}\n'); break
                res = srv.handle(req) if isinstance(req, dict) else {"ok": 0}
                try: c.sendall((json.dumps(res) + "\n").encode())
                except OSError: pass   # 클라이언트가 기다리다 떠났어도 계산한 벡터는 캐시에 남는다
            except Exception:
                try: c.sendall(b'{"ok":0}\n')
                except OSError: pass
            finally:
                c.close()
    finally:
        srv.save(True)
        try: os.unlink(sp)
        except OSError: pass
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["install", "serve", "status", "remove"])
    ap.add_argument("--data", required=True)
    ap.add_argument("--model", default="e5-small")
    a = ap.parse_args()
    a.data = os.path.abspath(a.data)
    return {"install": cmd_install, "serve": cmd_serve, "status": cmd_status, "remove": cmd_remove}[a.cmd](a)


if __name__ == "__main__":
    sys.exit(main())
