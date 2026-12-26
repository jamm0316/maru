#!/usr/bin/env python3
# @MX:NOTE 지난 질문마다 필요했던 규칙을 새벽에 모델이 가려 mem-needed.jsonl 에 쌓는다. promote-always 가 이 수로 상시 규칙을 고른다
# @MX:SPEC docs/specs/memory-loop.md
"""지난번 뒤로 사용자가 보낸 글과 규칙·사용자 기억 목록을 모델에 보이고, 글마다 필요했던 기억을 적는다(R53).
사용:
  mem-needed.py <기억폴더> <data> --projects DIR [--exclude NAME ...] [--lang ko|en] [--model M] [--max N] [--dry-run] [--from-json FILE]
출력 파일: <data>/state/mem-needed.jsonl  {"t": 글 시각(초), "q": 글 해시 12자, "f": {기억 파일: 2|1}}  (글 자체는 남기지 않는다)
          <data>/state/mem-needed.at      마지막으로 판정한 글의 시각
모델은 `claude -p`(도구·MCP·설정 없이)로 부른다. --from-json 은 모델 대신 그 파일의 [{번호: {파일: 등급}}, ...](묶음 순서)를 쓴다(시험용).
모델을 부르지 못하면 그 묶음부터 멈추고(다음 밤에 이어서 한다), 답을 읽지 못한 묶음은 건너뛴다. 실패해도 0 으로 끝난다.
"""
import argparse, datetime, glob, hashlib, json, os, re, stat, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import memmeta, metrics, recall, rooms

BATCH = 30
MAX_ASKS = 120        # 한 밤에 판정하는 글 수. 넘으면 가장 새 것부터
MIN_CHARS = 4
ASK_CHARS = 400
DESC_CHARS = 140
TIMEOUT = 140         # 묶음 넷이 dream.sh 의 600초 안에 든다
MAX_LINE = 1 << 20
LINK_RE = re.compile(r"\[Image #\d+\]")


def rules(mem):
    """[(파일, 설명)] — 폐기 아닌 feedback·user 기억."""
    out = []
    for n in memmeta._memfiles(mem):
        p = os.path.join(mem, n)
        if os.path.islink(p) or not os.path.isfile(p): continue
        try: meta = memmeta.read_meta(p)
        except OSError: continue
        if not meta or meta.get("status") == "deprecated" or meta.get("type") not in ("feedback", "user"): continue
        out.append((n, memmeta._top_description(p)[:DESC_CHARS]))
    return out


def _epoch(ts):
    try: return datetime.datetime.fromisoformat(str(ts).replace("Z", "+00:00")).timestamp()
    except ValueError: return None


def asks(projects, since, now, extra=(), data=""):
    """since 뒤에 사용자가 직접 쓴 글 [(시각, 글, 같은 대화의 직전 글)] 시간순. 기계 글·맞장구·아주 짧은 글은 뺀다."""
    out, seen = [], set()
    shown = rooms.sid_shown(data) if data else lambda s: True   # 메모리를 따로 두는 프로젝트의 글은 보지 않는다
    for f in glob.glob(os.path.join(projects, "*", "*.jsonl")):
        if metrics.skip_dir(os.path.basename(os.path.dirname(f)), extra) or not shown(os.path.basename(f)[:-6]): continue
        try:
            st = os.lstat(f)
            if not stat.S_ISREG(st.st_mode) or st.st_mtime < since: continue
            fh = open(f, "rb")
        except OSError:
            continue
        prev = ""
        with fh:
            for raw in fh:
                if b'"user"' not in raw or len(raw) > MAX_LINE: continue
                try: o = json.loads(raw)
                except ValueError: continue
                if not isinstance(o, dict) or o.get("isCompactSummary"): continue
                try: txt = metrics.user_text(o)
                except (AttributeError, TypeError): continue   # 꼴이 어긋난 줄 하나가 판정을 막지 않게
                txt = LINK_RE.sub("", txt).strip().encode("utf-8", "replace").decode("utf-8")   # 짝 없는 서로게이트를 없앤다
                if len(txt) < MIN_CHARS or recall.is_machine(txt): continue
                t = _epoch(o.get("timestamp"))
                if t is not None and since < t <= now and not recall.is_ack(txt):
                    k = (int(t), txt)   # 이어 연 대화는 앞 대화의 줄을 다시 담을 수 있다
                    if k not in seen: seen.add(k); out.append((t, txt, prev))
                prev = txt
    out.sort(key=lambda x: x[0])
    return out


def ask_model(prompt, model, logs):
    """모델 답 JSON. 부르지 못했으면 None(오늘은 멈춤), 답을 읽을 수 없으면 {}(그 묶음만 건너뜀)."""
    try:
        r = subprocess.run(["claude", "-p", "--model", model, "--no-session-persistence", "--permission-mode", "dontAsk",
                            "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--output-format", "json"],
                           input=prompt, capture_output=True, text=True, timeout=TIMEOUT, env=dict(os.environ, AGENT_REFLECTING="1"))
    except (OSError, subprocess.TimeoutExpired):
        return None
    text = r.stdout or ""
    try:
        import tokenlog
        text, outer = tokenlog.split(text)
        tokenlog.record("mem-needed", logs, outer, rc=r.returncode, model=model, var=len(prompt.encode("utf-8")))
    except Exception:
        pass
    if r.returncode != 0: return None
    m = re.search(r"\{.*\}", text, re.S)
    try: return json.loads(m.group(0)) if m else {}
    except ValueError: return {}


def parse(got, n, names):
    """모델 답 → {번호: {파일: 등급}}. 목록에 없는 파일·등급은 버린다. 글 절반 이상에 답하지 않았으면 None(읽지 못한 답으로 본다)."""
    if not isinstance(got, dict): return None
    out = {}
    for i in range(1, n + 1):
        v = got.get(str(i))
        if not isinstance(v, dict): continue
        out[i] = {f: g for f, g in v.items() if f in names and type(g) is int and g in (1, 2)}
    return out if out and len(out) * 2 >= n else None


def load_rows(path, cut):
    rows = []
    for d in memmeta.need_rows(path):
        if d["t"] >= cut: rows.append(d)
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("mem"); ap.add_argument("data"); ap.add_argument("--projects", required=True); ap.add_argument("--exclude", action="append", default=[])
    ap.add_argument("--lang", default="ko"); ap.add_argument("--model", default="sonnet"); ap.add_argument("--max", type=int, default=MAX_ASKS)
    ap.add_argument("--dry-run", action="store_true"); ap.add_argument("--from-json")
    a = ap.parse_args()
    state = os.path.join(a.data, "state")
    if not os.path.isdir(a.mem) or not os.path.isdir(state): return 0
    now = time.time()
    keep = memmeta.PROMOTE_DAYS * 86400
    path, atp = os.path.join(state, memmeta.NEED_FILE), os.path.join(state, "mem-needed.at")
    try:
        with open(atp, encoding="utf-8") as f: since = float(f.read().strip())
    except (OSError, ValueError):
        since = 0
    if not now - keep <= since <= now: since = now - keep   # nan·미래 값도 여기서 걸린다
    rs = rules(a.mem)
    if not rs: return 0
    todo = asks(a.projects, since, now, tuple(metrics.proj_name(e) for e in a.exclude if e), a.data)[-max(a.max, 1):]
    if not todo: return 0
    if a.dry_run:
        print("필요했던 기억 판정: 대상 글 %d개, 규칙 %d개" % (len(todo), len(rs))); return 0
    given = None
    if a.from_json:
        with open(a.from_json, encoding="utf-8") as f: given = json.load(f)
    with open(os.path.join(HERE, "..", "prompts", "mem-needed-prompt%s.md" % (".en" if a.lang == "en" else "")), encoding="utf-8") as f: head = f.read().strip()
    names = {n for n, _ in rs}
    listing = "\n".join("- %s: %s" % (n, d) for n, d in rs)
    done = 0
    for b in range(0, len(todo), BATCH):
        part = todo[b:b + BATCH]
        body = "\n".join(json.dumps({"no": i, "text": x[1][:ASK_CHARS], "prev": x[2][:120]}, ensure_ascii=False) for i, x in enumerate(part, 1))
        prompt = "%s\n\n=== memories ===\n%s\n\n=== messages ===\n%s\n" % (head, listing, body)
        k = b // BATCH
        ans = (given[k] if k < len(given) else None) if given is not None else ask_model(prompt, a.model, os.path.join(a.data, "logs"))
        if ans is None:
            print("필요했던 기억 판정: 모델을 부르지 못해 멈춤(판정 %d/%d)" % (done, len(todo))); return 0
        got = parse(ans, len(part), names) or {}   # 읽지 못한 묶음은 건너뛴다: 같은 묶음에 밤마다 막히지 않게
        rows = load_rows(path, now - keep)
        rows += [{"t": int(part[i - 1][0]), "q": hashlib.sha1(part[i - 1][1].encode("utf-8")).hexdigest()[:12], "f": v} for i, v in sorted(got.items())]
        # 묶음마다 쓴다: 시간 제한으로 끊겨도 앞 묶음은 남고 다음 밤에 그 뒤부터 이어진다
        for p, txt in ((path, "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows)), (atp, "%r\n" % part[-1][0])):
            with open(p + ".tmp", "w", encoding="utf-8") as f: f.write(txt)
            os.replace(p + ".tmp", p)
        done += len(got)
    print("필요했던 기억 판정: 글 %d개" % done)
    return 0


if __name__ == "__main__":
    sys.exit(main())
