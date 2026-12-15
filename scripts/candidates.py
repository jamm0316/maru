#!/usr/bin/env python3
# @MX:NOTE 결정 후보 대기열(data/state/decision-candidates.txt)을 앱의 알림과 승인함에서 처리한다: 보기·결정으로 적기·버리기
# @MX:SPEC docs/specs/memory-loop.md
"""결정 후보 대기열. 회고가 쌓은 `태그/슬러그[,…]|문장` 줄을 사용자가 승인함에서 처리한다(대화에는 넣지 않는다).

사용: MARU_DATA=<data> candidates.py list            → JSON [{id, keys, text}] (이미 설계 문서 결정에 있는 줄은 대기열에서 뺀다)
      MARU_DATA=<data> candidates.py accept <id>     → 그 줄을 maru decide 로 적고 대기열에서 뺀다
      MARU_DATA=<data> candidates.py reject <id>     → 대기열에서 뺀다(같은 줄은 회고가 다시 올리지 못한다)
종료 코드: 0 성공 / 1 실패(결정 기록 거부 등, 표준오류 한 줄) / 2 사용법 / 3 그 id 가 없음.
처리한 줄은 data/state/decision-candidates-done.txt 에 `accept|reject<TAB>줄` 로 남긴다(200줄까지).
"""
import json, os, re, stat, sys, tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from textclean import strip_bad, looks_secret

QUEUE, DONE = "decision-candidates.txt", "decision-candidates-done.txt"
DONE_KEEP = 200
MAX_FILE = 65536
CAND_RE = re.compile(r"^([^|]{3,200})\|(.{1,160})$")


def _h(s):
    import hashlib
    return hashlib.sha1(s.encode("utf-8", "replace")).hexdigest()[:12]


def _read(path):
    try:
        st = os.lstat(path)
        if not stat.S_ISREG(st.st_mode) or st.st_size > MAX_FILE: return []
        with open(path, "rb") as f: return [l.rstrip("\r") for l in f.read().decode("utf-8", "replace").split("\n") if l.strip()]
    except OSError:
        return []


def _write(path, lines):
    fd, tmp = tempfile.mkstemp(prefix=".cand-", dir=os.path.dirname(path))  # 0600, 이름 예측 불가, 링크를 따라가지 않음
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f: f.write("".join(l + "\n" for l in lines))
        os.replace(tmp, path)
    except OSError:
        try: os.unlink(tmp)
        except OSError: pass
        raise


def norm(s):
    return re.sub(r"\s+", " ", s or "").strip().rstrip(".。").strip()


def parse(line):
    m = CAND_RE.match(line)
    if not m or looks_secret(line): return None
    keys = [k.strip() for k in m.group(1).split(",") if k.strip()]
    return keys, strip_bad(m.group(2)).strip()


def decided(data, keys, text):
    """이 문장이 이미 그 키들 중 하나의 설계 문서 `## 결정` 줄에 들어 있으면 True(앞 60자 비교)."""
    import ctxdelta
    probe = norm(text)[:60]
    if len(probe) < 8: return False
    for k in keys:
        try: lines = ctxdelta.decisions(data, k)
        except Exception: continue
        if any(probe in norm(l) for l in lines): return True
    return False


def done_lines(state):
    return {l.split("\t", 1)[1] for l in _read(os.path.join(state, DONE)) if "\t" in l}


def record_done(state, how, line):
    p = os.path.join(state, DONE)
    _write(p, (_read(p) + ["%s\t%s" % (how, line)])[-DONE_KEEP:])


def load(data):
    """대기열을 읽고, 이미 결정에 있거나 처리한 줄을 빼서 다시 쓴다. [(id, 줄, 키 목록, 문장)]"""
    state = os.path.join(data, "state")
    path = os.path.join(state, QUEUE)
    lines = _read(path)
    gone = done_lines(state)
    keep, out = [], []
    for l in lines:
        p = parse(l)
        if p is None or l in gone: continue
        if decided(data, p[0], p[1]):
            record_done(state, "decided", l); continue
        keep.append(l); out.append((_h(l), l, p[0], p[1]))
    if keep != lines and os.path.isfile(path) and not os.path.islink(path): _write(path, keep)
    return out


def main(argv):
    data = os.environ.get("MARU_DATA", "")
    if not data.startswith("/") or len(argv) < 2: return 2
    cmd = argv[1]
    try:
        items = load(data)
    except OSError as e:
        sys.stderr.write("candidates: %s\n" % type(e).__name__); return 1
    if cmd == "list" and len(argv) == 2:
        sys.stdout.write(json.dumps([{"id": i, "keys": k, "text": t} for i, _l, k, t in items], ensure_ascii=False)); return 0
    if cmd not in ("accept", "reject") or len(argv) != 3: return 2
    hit = [x for x in items if x[0] == argv[2]]
    if not hit: return 3
    cid, line, keys, text = hit[0]
    if cmd == "accept":
        import designdoc
        designdoc.LANG = "en" if os.environ.get("MARU_LANG") == "en" else "ko"
        rc = designdoc.cmd_decide(data, [",".join(keys)], stdin=text.encode("utf-8"))
        if rc != 0: return 1
    state = os.path.join(data, "state")
    path = os.path.join(state, QUEUE)
    try:
        _write(path, [l for l in _read(path) if l != line])
        record_done(state, cmd, line)
    except OSError as e:
        if cmd == "reject":
            sys.stderr.write("candidates: %s\n" % type(e).__name__); return 1
        # 결정은 이미 적혔다. 대기열에 남은 줄은 다음 list 가 「이미 결정됨」으로 뺀다
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
