#!/usr/bin/env python3
# @MX:NOTE 결정 후보 대기열(data/state/decision-candidates.txt)을 처리한다: 거의 모두 마루가 적은 뒤 알림에 되돌리기와 함께 보인다
# @MX:SPEC docs/specs/memory-loop.md
"""결정 후보 대기열. 회고가 쌓은 `태그/슬러그[,…]|문장[|맥락|ask|auto]` 줄을 처리한다(대화에는 넣지 않는다, memory-loop R24).

후보는 사용자가 이미 말로 정한 것이므로 묻지 않는다. list 가 부를 때 마루가 maru decide 와 같은 경로로 적고, data/state/decision-auto.json 에 남겨 알림에 되돌리기와 함께 보인다.
되돌리기 어려운 일을 앞으로 묻지 않고 하게 만드는 후보만(needs_ask) 승인함에서 묻는다. 줄 끝의 ask|auto 는 형식으로만 남아 있고 판정에 쓰지 않는다.
적을 프로젝트가 없는 후보는 묻지 않고 drop 으로 치우고, 문서가 거부한 후보는 묻지 않고 대기열에 남겨 다음에 다시 적는다.

사용: MARU_DATA=<data> candidates.py list            → JSON {"ask":[{id, keys, text, ctx}], "auto":[{id, at, keys, text, ctx, d, undone}]}
      MARU_DATA=<data> candidates.py accept <id>     → 그 줄을 maru decide 로 적고 대기열에서 뺀다
      MARU_DATA=<data> candidates.py reject <id>     → 대기열에서 뺀다(같은 줄은 회고가 다시 올리지 못한다)
      MARU_DATA=<data> candidates.py undo <id>       → 마루가 적은 결정 줄을 설계 문서에서 뺀다(자동 기록의 id)
종료 코드: 0 성공 / 1 실패(표준오류 한 줄) / 2 사용법 / 3 그 id 가 없음 / 4 잠금(잠시 뒤 다시) / 5 accept 가 거부됨(다시 눌러도 같다, 까닭 한 줄).
완료된 프로젝트에도 적고, 합쳐진 프로젝트는 대표 프로젝트에 적는다.
처리한 줄은 data/state/decision-candidates-done.txt 에 `accept|reject|auto|decided|drop<TAB>줄` 로 남긴다(200줄까지).
"""
import json, os, re, stat, sys, tempfile, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from textclean import strip_bad, looks_secret

QUEUE, DONE, AUTO = "decision-candidates.txt", "decision-candidates-done.txt", "decision-auto.json"
DONE_KEEP, AUTO_KEEP, AUTO_RUN = 200, 20, 3
MAX_FILE = 65536
CAND_RE = re.compile(r"^([^|]{3,200})\|([^|]{1,160})(?:\|([^|]{0,200})\|(ask|auto))?$")
# 사람에게 묻는 결정(사용자 결정 2026-12-23): 되돌리기 어려운 일을 앞으로 묻지 않고 하게 만드는 것만. 아래 두 낱말 묶음이 문장에 함께 있을 때다.
# 후보는 사용자가 이미 말로 정한 것이라, 배포·삭제 같은 낱말이 있다는 까닭만으로 다시 묻지 않는다.
NOASK_RE = re.compile(
    r"묻지\s*(?:않|말|도)|물어보지|안\s*(?:묻|물어)|(?:확인|승인|허락|동의)(?:을|은|도)?\s*(?:없이|받지\s*(?:않|말)|안\s*받|생략|건너|필요\s*없)|"
    r"자동으로|알아서|자동\s*(?:배포|출시|게시|푸시|병합|머지|삭제|발송|전송|제출|결제|송금|주문|구매)|"
    r"\b(?:without\s+(?:(?:my|user|any|the)\s+)?(?:asking|confirm\w*|approv\w*|permission)|(?:don't|do\s+not|never|no\s+need\s+to)\s+(?:ask|confirm)|no\s+(?:confirmation|approval)|skip\w*\s+(?:the\s+)?(?:confirm\w*|approv\w*)|automatically|auto[- ]?(?:merge|deploy|publish|release|push|delete|send|submit|pay)\w*)\b", re.I)
RISKY_RE = re.compile(
    r"배포|출시|릴리스|릴리즈|공개|게시|업로드|푸시|병합|머지|삭제|지우|지운|폐기|발신|발송|전송|보내|보낸|초대|제출|결제|송금|주문|구매|구독|돈|권한|보안|"
    r"(?<![a-z])(?:deploy|releas|ship|launch|publish|upload|push|merg|delet|remov|drop|send|sent|email|mail|post|invit|submit|pay|order|buy|purchas|subscri|permission|secur|sudo)[a-z]*", re.I)
# 「확인 없이 하지 않는다」처럼 확인을 지키라는 문장은 묻지 않는다
KEEP_RE = re.compile(r"(?:없이|않고|자동으로|알아서)\s*[^.]{0,20}(?:지\s*(?:않|말|못)|금지)|\b(?:never|not|don't)\b[^.]{0,60}\b(?:without|automatically)\b", re.I)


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
    """(키 목록, 문장, 맥락, ask 여부) 또는 None. 옛 두 칸 줄은 맥락이 없다. ask 여부는 문장만 보고 정한다(needs_ask)."""
    m = CAND_RE.match(line)
    if not m or looks_secret(line): return None
    keys = [k.strip() for k in m.group(1).split(",") if k.strip()]
    text, ctx = strip_bad(m.group(2)).strip(), strip_bad(m.group(3) or "").strip()
    text = re.sub(r"\bD-(\d+)", r"결정 \1", text)   # 설계 문서는 문장 속 D-n 을 거부한다: 옛 결정을 뒤집는 후보를 잃지 않게 풀어 쓴다
    return keys, text, ctx, needs_ask(text)


def needs_ask(s):
    s = s or ""
    return bool(NOASK_RE.search(s) and RISKY_RE.search(s) and not KEEP_RE.search(s))


def decided(data, keys, text):
    """이 문장이 이미 그 키들 중 하나의 설계 문서 `## 결정` 줄에 들어 있으면 True(앞 60자 비교)."""
    import ctxdelta
    probe = norm(text)[:60]
    if len(probe) < 8: return False
    try: keys = list(dict.fromkeys(list(keys) + resolve_keys(data, keys)[0]))   # 합쳐진 키는 대표 문서도 본다
    except Exception: pass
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
    """대기열을 읽고, 이미 결정에 있거나 처리한 줄을 빼서 다시 쓴다. [(id, 줄, 키 목록, 문장, 맥락, ask 여부)]"""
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
        keep.append(l); out.append((_h(l),) + (l,) + p)
    if keep != lines and os.path.isfile(path) and not os.path.islink(path): _write(path, keep)
    return out


def read_auto(state):
    try:
        st = os.lstat(os.path.join(state, AUTO))
        if not stat.S_ISREG(st.st_mode) or st.st_size > MAX_FILE: return []
        with open(os.path.join(state, AUTO), encoding="utf-8") as f: arr = json.load(f)
        return [r for r in arr if isinstance(r, dict) and isinstance(r.get("id"), str) and isinstance(r.get("d"), dict)] if isinstance(arr, list) else []
    except (OSError, ValueError):
        return []


def resolve_keys(data, keys):
    """후보의 키를 지금 적을 수 있는 키로 바꾼다. 다른 프로젝트에 합쳐진 키는 합친 대상(대표 키)으로, 목록에 없는 키는 뺀다.
    (바꾼 키 목록, 뺀 키 목록). 순서는 지키고 중복은 없앤다."""
    import designdoc
    from textclean import load_state, project_root
    state = load_state(os.path.join(data, "project-state.json"))
    reg = {k for k, _ti, _op in designdoc.registry(data)}
    out, dropped = [], []
    for k in keys:
        r = project_root(state, k)
        r = r if r in reg else k
        if r not in reg: dropped.append(k); continue
        if r not in out: out.append(r)
    return out, dropped


def _decide(data, keys, text):
    """maru decide 와 같은 경로로 적는다. 성공하면 {키: D 번호}, 잠금이면 "busy", 쓰기 실패면 "retry", 적을 프로젝트가 없으면 None, 문서가 거부하면 "refused"(둘 다 까닭은 표준오류 한 줄).
    합쳐진 프로젝트는 대표 프로젝트에, 완료된 프로젝트는 그 문서에 적고, 목록에 없는 키는 빼고 적는다."""
    import contextlib, io, designdoc
    designdoc.LANG = "en" if os.environ.get("MARU_LANG") == "en" else "ko"
    en = designdoc.LANG == "en"
    rkeys, dropped = resolve_keys(data, keys)
    if not rkeys:
        if not designdoc.registry(data): return "retry"   # 프로젝트 목록을 못 읽었다: 후보 탓이 아니다
        sys.stderr.write(("No project to record this in (not in the project list: %s). Use Reject to clear it.\n" if en else
                          "적을 프로젝트가 없습니다(프로젝트 목록에 없음: %s). 「거절」로 치울 수 있어요.\n") % ", ".join(dropped or keys)[:120])
        return None
    buf, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(err):
        rc = designdoc.cmd_decide(data, [",".join(rkeys)], stdin=text.encode("utf-8"), allow_closed=True)
    if rc == 4: return "busy"   # 다른 결정 기록이 잠금을 잡고 있다: 거부가 아니다
    if rc != 0:
        # 첫 줄이 까닭이다. 뒤따르는 「아무 문서도 바꾸지 않았다」·「maru decide …」 안내는 앱 사용자에게 쓸모가 없다
        why = next((l for l in err.getvalue().split("\n") if l.strip()), "")
        sys.stderr.write(why + "\n")
        # 쓰기 실패(모두 되돌림)는 다시 누르면 될 수 있다: 거부와 나눈다
        return "retry" if why.startswith(("쓰기 실패", "write failed")) else "refused"
    d = {}
    for l in buf.getvalue().split("\n"):
        m = re.match(r"^(\S+) D-(\d+)$", l.strip())
        if m and m.group(1) in rkeys: d[m.group(1)] = int(m.group(2))
    return d


def cand_lock(state):
    """data/state/candidates.lock.d(기다리지 않음). 자동 기록·되돌리기·기록 파일 쓰기를 한 번에 하나만. 잡았으면 경로, 아니면 None."""
    lock = os.path.join(state, "candidates.lock.d")
    for _ in range(2):
        try: os.mkdir(lock, 0o700); return lock
        except FileExistsError:
            try:
                if time.time() - os.lstat(lock).st_mtime > 120: os.rmdir(lock); continue
            except OSError: pass
            return None
        except OSError: return None
    return None


def auto_record(data, items):
    """묻지 않을 후보를 마루가 적는다(한 번에 AUTO_RUN 개까지). 적을 프로젝트가 없으면 치우고(처리 기록에 drop), 문서가 거부하면 묻지 않고 대기열에 둔다. 남은 항목을 돌려준다.
    다른 list·undo 가 돌고 있으면(잠금) 적지 않고 그대로 돌려준다. 잠금 안에서 줄이 아직 대기열에 있고 결정에 없는지 다시 본다(두 번 적지 않게)."""
    state = os.path.join(data, "state")
    path = os.path.join(state, QUEUE)
    if not any(not it[5] for it in items): return items
    lock = cand_lock(state)
    if lock is None: return items
    try: return _auto_record(data, items, state, path)
    finally:
        try: os.rmdir(lock)
        except OSError: pass


def _auto_record(data, items, state, path):
    rest, n = [], 0
    for it in items:
        cid, line, keys, text, ctx, ask = it
        if ask or n >= AUTO_RUN: rest.append(it); continue
        if line not in _read(path) or decided(data, keys, text): continue   # 다른 실행이 이미 처리했다
        d = _decide(data, keys, text)
        q = _read(path)
        if d in ("busy", "retry", "refused"): rest.append(it); continue   # 다음 갱신에 다시
        if d is None:   # 다시 해도 못 적는다: 사용자가 눌러도 같으므로 묻지 않는다
            _write(path, [l for l in q if l != line])
            record_done(state, "drop", line); continue
        n += 1   # 적은 것만 센다: 못 적는 줄이 뒤의 줄을 막지 않게
        rec = {"id": cid, "at": time.strftime("%Y-%m-%d %H:%M:%S"), "keys": keys, "text": text, "ctx": ctx, "d": d, "undone": False}
        _write(os.path.join(state, AUTO), [json.dumps((read_auto(state) + [rec])[-AUTO_KEEP:], ensure_ascii=False)])
        _write(path, [l for l in q if l != line])
        record_done(state, "auto", line)
    return rest


def undo(data, cid):
    """마루가 적은 결정 줄을 문서에서 뺀다. 0 성공 / 1 실패 / 3 없음(이미 되돌렸거나 기록이 없음)."""
    import designdoc
    state = os.path.join(data, "state")
    recs = read_auto(state)
    hit = [r for r in recs if r["id"] == cid and not r.get("undone")]
    if not hit: return 3
    clock = cand_lock(state)
    if clock is None: sys.stderr.write("candidates: busy\n"); return 1
    lock = designdoc._decide_lock(data)
    if lock is None:
        os.rmdir(clock); sys.stderr.write("candidates: busy\n"); return 1
    try:
        recs = read_auto(state)   # 잠금 안에서 다시 읽는다
        hit = [r for r in recs if r["id"] == cid and not r.get("undone")]
        if not hit: return 3
        r, removed = hit[0], 0
        for k, n in r["d"].items():
            tag, slug = designdoc.split_key(k)
            if not tag: continue
            p = designdoc.doc_path(data, tag, slug)
            old = designdoc.read_doc(p) if os.path.lexists(p) else None
            if old is None: continue   # 문서가 없어졌다: 뺄 줄도 없다
            lines = old.split("\n")
            probe = norm(r["text"])
            idx = [j for j, l in enumerate(lines) if (m := designdoc.DECIDE_NUM_RE.match(l)) and int(m.group(1)) == n and probe in norm(l)]
            if len(idx) != 1: continue   # 사용자가 이미 고쳤거나 지웠다
            designdoc.record_if_changed(data, k)
            designdoc.replace_file(p, "\n".join(lines[:idx[0]] + lines[idx[0] + 1:]))
            designdoc.commit_doc(data, k, "design: undo auto decide — " + k)
            removed += 1
        r["undone"] = True
        _write(os.path.join(state, AUTO), [json.dumps(recs, ensure_ascii=False)])
        return 0 if removed else 3   # 뺄 줄이 이미 없었다(사용자가 고쳤거나 지움): 문구 없이 「되돌림」으로만
    except OSError as e:
        sys.stderr.write("candidates: %s\n" % type(e).__name__); return 1
    finally:
        for lk in (lock, clock):
            try: os.rmdir(lk)
            except OSError: pass


def main(argv):
    data = os.environ.get("MARU_DATA", "")
    if not data.startswith("/") or len(argv) < 2: return 2
    cmd = argv[1]
    try:
        items = load(data)
    except OSError as e:
        sys.stderr.write("candidates: %s\n" % type(e).__name__); return 1
    if cmd == "list" and len(argv) == 2:
        try: items = auto_record(data, items)
        except OSError as e: sys.stderr.write("candidates: %s\n" % type(e).__name__)
        auto = [{k: r.get(k) for k in ("id", "at", "keys", "text", "ctx", "d", "undone")} for r in read_auto(os.path.join(data, "state"))]
        sys.stdout.write(json.dumps({"ask": [{"id": i, "keys": k, "text": t, "ctx": c} for i, _l, k, t, c, a in items if a], "auto": auto}, ensure_ascii=False)); return 0
    if cmd == "undo" and len(argv) == 3: return undo(data, argv[2])
    if cmd not in ("accept", "reject") or len(argv) != 3: return 2
    hit = [x for x in items if x[0] == argv[2]]
    if not hit: return 3
    cid, line, keys, text = hit[0][:4]
    if cmd == "accept":
        d = _decide(data, keys, text)
        if d == "busy":
            sys.stderr.write("Another decision is being recorded. Try again in a moment.\n" if os.environ.get("MARU_LANG") == "en" else "다른 결정을 적는 중입니다. 잠시 뒤 다시 눌러 주세요.\n")
            return 4
        if d == "retry": return 1
        if d in (None, "refused"): return 5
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
