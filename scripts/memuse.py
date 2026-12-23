# @MX:NOTE 기억 주입 기록(mem-use.jsonl)과 망각·상시 규칙 승강 알림
# @MX:SPEC docs/specs/memory-loop.md
"""주입 기록을 남기고, 새벽 정리가 안 쓰인 기억을 정리하게 돕는다. 표준 라이브러리만 쓴다.

기록 파일: <data>/state/mem-use.jsonl, 한 줄이 {"t": 초, "k": "start"|"turn"|"act", "f": [파일.md, ...]}.
  start = 시작 블록에 실림, turn = 턴 검색이 고름, act = 행동 단서로 냄. 쓰인 흔적은 turn·act 만 센다(시작 블록은 늘 실리므로).
명령(새벽 정리가 부른다):
  memuse.py sweep <기억 폴더> <상태 폴더>   상시 규칙 30일 안 쓰이면 scope 로 내림, 90일 안 쓰인 cue 기억 목록(mem-decay.txt) 갱신, 옛 기록 정리
  memuse.py sync  <기억 폴더> <상태 폴더>   상시 규칙 목록의 전후 차이를 mem-changes.txt 에 더함(다음 마루 세션 시작 때 한 줄로 알림)
"""
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

LOG = "mem-use.jsonl"
DECAY = "mem-decay.txt"
ALWAYS_SET = "always-set.txt"
CHANGES = "mem-changes.txt"
ALWAYS_IDLE_DAYS = 30
CUE_IDLE_DAYS = 90
KEEP_DAYS = 120
GAP_DAYS = 30   # 기록 줄 사이가 이보다 벌어지면 그 앞은 믿지 않는다(기록이 끊겼을 수 있다)
DAY = 86400.0
MAX_LOG = 2 * 1024 * 1024


def rotate(p):
    """기록이 MAX_LOG 를 넘으면 오래된 줄을 잘라 내고 뒤쪽 절반만 남긴다(기록을 멈추지 않는다).
    남은 줄이 덮는 기간이 짧아지므로 load_use 의 `first` 도 늦어지고, 내림·감점 근거(30일·90일)도 그만큼 늦게 생긴다."""
    with open(p, "rb") as f: raw = f.read()
    cut = raw[len(raw) // 2:]
    nl = cut.find(b"\n")
    cut = cut[nl + 1:] if nl >= 0 else b""
    tmp = p + ".tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try: os.write(fd, cut)
    finally: os.close(fd)
    os.replace(tmp, p)


def record(state, kind, files, now=None):
    """주입 기록 한 줄을 덧붙인다. 어떤 오류에도 조용히 돌아온다."""
    try:
        files = [f for f in files if isinstance(f, str) and f.endswith(".md") and "/" not in f][:60]
        if not state or not files or not os.path.isdir(state): return
        p = os.path.join(state, LOG)
        if os.path.islink(p): return
        try:
            if os.path.getsize(p) > MAX_LOG: rotate(p)
        except OSError: pass
        line = json.dumps({"t": int(now or time.time()), "k": kind, "f": files}, ensure_ascii=False, separators=(",", ":")) + "\n"
        fd = os.open(p, os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o600)
        try: os.write(fd, line.encode("utf-8"))
        finally: os.close(fd)
    except Exception:
        pass


def load_use(state):
    """(첫 기록 시각 또는 None, {파일: 마지막 쓰인 시각(turn·act)}, {파일: 마지막 주입 시각(모든 종류)})."""
    times, used, seen = [], {}, {}
    p = os.path.join(state, LOG)
    try:
        with open(p, encoding="utf-8", errors="replace") as f:
            for ln in f:
                try: o = json.loads(ln)
                except ValueError: continue
                if not isinstance(o, dict): continue
                t, k, fs = o.get("t"), o.get("k"), o.get("f")
                if not isinstance(t, (int, float)) or not isinstance(fs, list): continue
                times.append(t)
                for n in fs:
                    if not isinstance(n, str): continue
                    seen[n] = max(seen.get(n, 0), t)
                    if k in ("turn", "act"): used[n] = max(used.get(n, 0), t)
    except OSError:
        pass
    # 기록이 끊긴 기간(줄 사이 간격이 GAP_DAYS 를 넘음)이 있으면 그 뒤부터만 믿을 수 있는 기록으로 본다
    first = None
    if times:
        times.sort()
        first = times[0]
        for a, b in zip(times, times[1:]):
            if b - a > GAP_DAYS * DAY: first = b
        # 마지막 기록부터 지금까지도 끊긴 기간으로 본다(오래 세션을 열지 않은 경우): 믿을 수 있는 기록이 없다
        if time.time() - times[-1] > GAP_DAYS * DAY: first = time.time()
    return first, used, seen


def decayed(state):
    """점수에 0.8 을 곱할 기억 파일 이름 집합(새벽 정리가 쓴 mem-decay.txt). 없으면 빈 집합."""
    try:
        with open(os.path.join(state, DECAY), encoding="utf-8") as f:
            return {l.strip() for l in f if l.strip().endswith(".md")}
    except OSError:
        return set()


def _add_change(state, text):
    with open(os.path.join(state, CHANGES), "a", encoding="utf-8") as f: f.write(text.replace("\n", " ")[:200] + "\n")


def sweep(mem, state, now=None):
    import memmeta
    now = now or time.time()
    first, used, seen = load_use(state)
    old_enough = first is not None and now - first >= ALWAYS_IDLE_DAYS * DAY   # 기록이 30일 쌓이기 전에는 근거가 없다
    cue_ok = first is not None and now - first >= CUE_IDLE_DAYS * DAY
    names = memmeta._memfiles(mem)
    auto = memmeta.auto_always(state)   # 필요 판정으로 올린 것은 promote-always 가 순위로 내린다
    demoted, decay = [], []
    for n in names:
        p = os.path.join(mem, n)
        if os.path.islink(p) or not os.path.isfile(p): continue
        try: meta = memmeta.read_meta(p); mt = os.stat(p).st_mtime
        except OSError: continue
        if not meta or meta.get("status") == "deprecated": continue
        if (meta.get("verified") or "").startswith("user@"): continue
        load = meta.get("load")
        if load == "always" and n not in auto and old_enough and now - mt >= ALWAYS_IDLE_DAYS * DAY and now - used.get(n, 0) >= ALWAYS_IDLE_DAYS * DAY:
            new = memmeta._set_load_scope(memmeta._lines(memmeta._read_bytes(p)))
            if new is not None:
                memmeta._write_bytes(p, b"".join(new)); demoted.append(n)
        elif load == "cue" and cue_ok and now - mt >= CUE_IDLE_DAYS * DAY and now - seen.get(n, 0) >= CUE_IDLE_DAYS * DAY:
            decay.append(n)
    tmp = os.path.join(state, DECAY + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f: f.write("".join(n + "\n" for n in sorted(decay)))
    os.replace(tmp, os.path.join(state, DECAY))
    # 옛 기록 정리
    p = os.path.join(state, LOG)
    try:
        keep = []
        with open(p, encoding="utf-8", errors="replace") as f:
            for ln in f:
                try: t = json.loads(ln).get("t")
                except ValueError: continue
                if isinstance(t, (int, float)) and now - t < KEEP_DAYS * DAY: keep.append(ln if ln.endswith("\n") else ln + "\n")
        if len(keep) != sum(1 for _ in open(p, encoding="utf-8", errors="replace")):
            with open(p + ".tmp", "w", encoding="utf-8") as f: f.write("".join(keep))
            os.replace(p + ".tmp", p)
    except OSError:
        pass
    for n in demoted:
        print("상시 규칙 내림: %s (%d일 안 쓰임)" % (n, ALWAYS_IDLE_DAYS), file=sys.stderr)
    return demoted, decay


def always_now(mem):
    import memmeta
    out = []
    for n in memmeta._memfiles(mem):
        p = os.path.join(mem, n)
        if os.path.islink(p) or not os.path.isfile(p): continue
        try: meta = memmeta.read_meta(p)
        except OSError: continue
        if meta and meta.get("load") == "always" and meta.get("status") != "deprecated": out.append(n)
    return sorted(out)


def sync(mem, state):
    """상시 규칙 목록이 지난번과 다르면 올린·내린 파일을 mem-changes.txt 에 더한다. 처음 부르면 기준만 만든다."""
    cur = always_now(mem)
    p = os.path.join(state, ALWAYS_SET)
    prev = None
    try:
        with open(p, encoding="utf-8") as f: prev = [l.strip() for l in f if l.strip()]
    except OSError:
        pass
    if prev is not None:
        up = [n for n in cur if n not in prev]
        down = [n for n in prev if n not in cur]
        if up: _add_change(state, "상시 규칙 올림: " + ", ".join(up[:5]))
        if down: _add_change(state, "상시 규칙 내림: " + ", ".join(down[:5]))
    with open(p + ".tmp", "w", encoding="utf-8") as f: f.write("".join(n + "\n" for n in cur))
    os.replace(p + ".tmp", p)


def take_changes(state, lang_en=False):
    """마루 세션 시작에 보일 한 줄(없으면 ''). 읽은 뒤 비운다."""
    p = os.path.join(state, CHANGES)
    try:
        if os.path.islink(p): return ""
        with open(p, encoding="utf-8", errors="replace") as f: lines = [l.strip() for l in f if l.strip()]
        if not lines: return ""
        os.remove(p)
    except OSError:
        return ""
    up = [x for l in lines for x in l.partition(": ")[2].split(", ") if l.startswith("상시 규칙 올림")]
    down = [x for l in lines for x in l.partition(": ")[2].split(", ") if l.startswith("상시 규칙 내림")]
    from textclean import defang_angle
    if lang_en:
        return "[Maru memory change — notice, not a request] always-rules raised: %s; lowered: %s" % (defang_angle(", ".join(up[:5]) or "none"), defang_angle(", ".join(down[:5]) or "none"))
    return "[마루 기억 변경 알림 — 승인 요청 아님] 상시 규칙 올림: %s / 내림: %s" % (defang_angle(", ".join(up[:5]) or "없음"), defang_angle(", ".join(down[:5]) or "없음"))


def main(argv):
    try:
        if len(argv) == 4 and argv[1] == "sweep": sweep(argv[2], argv[3]); return 0
        if len(argv) == 4 and argv[1] == "sync": sync(argv[2], argv[3]); return 0
    except Exception as e:
        print("memuse: " + type(e).__name__ + ": " + str(e)[:100], file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
