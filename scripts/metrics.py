#!/usr/bin/env python3
# @MX:NOTE 기억 개선 지표를 날짜마다 한 줄씩 쌓는 수집기(대화 기록·설계 문서 이력·회고 로그·반응 기록에서 숫자만 센다)
# @MX:SPEC docs/specs/memory-loop.md
"""기억 개선 지표를 날짜마다 한 줄씩 쌓는다(R46). 숫자만 남기고 대화 문장은 남기지 않는다.

쓰기:  metrics.py collect --data <MARU_DATA> --projects <대화 기록 폴더> [--since YYYY-MM-DD] [--today YYYY-MM-DD]
보기:  metrics.py show --data <MARU_DATA>
주간:  metrics.py relay --data <MARU_DATA> --from YYYY-MM-DD --to YYYY-MM-DD (전달 지표 합계 JSON)

- 결과 파일: <data>/state/metrics.jsonl. 한 줄에 하루: {"d","v","sessions",...}.
- 어제까지의 날 가운데 아직 없는 날만 계산해 붙인다(이미 있는 날은 다시 쓰지 않는다).
- 처음 실행하면 --since(없으면 대화 기록의 가장 이른 날)부터 소급한다.
- <data>/state/metrics-until 에 YYYY-MM-DD 가 있으면 그 날 뒤로는 재지 않는다.
- 새벽 정리(dream.sh)가 부른다. 실패해도 새벽 정리에는 영향이 없다.
"""
import datetime
import signal
import glob
import json
import os
import re
import stat
import statistics
import subprocess
import sys
import tempfile

VERSION = 1
MAX_LINE = 4 << 20  # 대화 기록 한 줄 상한(넘는 줄은 건너뛴다)
# 사용자가 「기억했어야 한다」고 지적하는 말. 경향을 보는 지표라 넓게 잡지 않는다.
CORRECTION_RE = re.compile(
    r"기억해\s*(?:달라|두라|놓으라|주라)고|기억하라고|기억\s*(?:못\s*하|못했|안\s*나|안\s*했)|"
    r"(?:전에|이미|아까|지난번에?)\s*(?:말했|얘기했|정했|알려줬)|말했잖|했잖아|알려줬잖|까먹|또\s*같은\s*(?:실수|문제)"
)
BLOCK_RE = re.compile(r"<(system-reminder|maru-[a-z-]+|coordinator-relay|reply-to|local-command-[a-z]+|command-[a-z]+)\b.*?</\1>", re.S)
MEM_READ_RE = re.compile(r"/memory/|maru recall|recall\.py|MEMORY\.md|INDEX\.txt")
POSITIVE = {"👍", "❤️", "🎉", "🙏"}
SKIP_DIR_RE = re.compile(r"-private-|maru-work|maru-test|askq-test")
CAND_RE = re.compile(r"^(\d{4}-\d{2}-\d{2}) \d{2}:\d{2}:\d{2} (?:\[\w+\] )?결정 후보(?:: ok 새 (\d+)줄| 없음)")
TIME_LIMIT = 600  # 초. 넘으면 아무것도 쓰지 않고 끝낸다(새벽 정리를 오래 붙잡지 않게)


def local_day(ts):
    """ISO 시각(UTC) 또는 epoch(초·밀리초)를 이 맥의 날짜 문자열로."""
    try:
        if isinstance(ts, (int, float)):
            sec = ts / 1000 if ts > 1e11 else ts
            return datetime.datetime.fromtimestamp(sec).date().isoformat()
        t = datetime.datetime.fromisoformat(str(ts).replace("Z", "+00:00"))
        return t.astimezone().date().isoformat()
    except (ValueError, OverflowError, OSError):
        return None


def user_text(o):
    """사용자가 직접 쓴 글만(도구 결과·훅 블록·코디네이터 전달 제외)."""
    if o.get("type") != "user" or o.get("isSidechain") or o.get("isMeta"):
        return ""
    c = (o.get("message") or {}).get("content")
    if isinstance(c, list):
        c = "\n".join(b.get("text", "") for b in c if isinstance(b, dict) and b.get("type") == "text")
    if not isinstance(c, str) or not c.strip():
        return ""
    if c.lstrip().startswith("A message from this project"):
        return ""
    return BLOCK_RE.sub("", c).strip()


def skip_dir(name, extra):
    return bool(SKIP_DIR_RE.search(name)) or any(name == e or name.startswith(e + "-") for e in extra)


def proj_name(path):
    """Claude Code 가 대화 기록 폴더 이름을 만드는 방식(/ 와 . 을 - 로)."""
    return re.sub(r"[/.]", "-", os.path.abspath(path))


def scan_transcripts(projects, want, extra=()):
    """날짜 -> {sessions, no_mem, inject[], corrections}. want 는 셀 날짜 집합."""
    out = {d: {"sessions": 0, "no_mem": 0, "inject": [], "corrections": 0, "asks": 0, "files": set()} for d in want}
    for f in glob.glob(os.path.join(projects, "*", "*.jsonl")):
        if skip_dir(os.path.basename(os.path.dirname(f)), extra):
            continue
        try:
            st = os.lstat(f)
            if not stat.S_ISREG(st.st_mode):
                continue
            if datetime.datetime.fromtimestamp(st.st_mtime).date().isoformat() < min(want):
                continue
            fh = open(f, "rb")
        except OSError:
            continue
        active, memread, inj = set(), set(), {}
        with fh:
            for raw in fh:
                if len(raw) > MAX_LINE:
                    continue
                try:
                    o = json.loads(raw)
                except ValueError:
                    continue
                if not isinstance(o, dict):
                    continue
                d = local_day(o.get("timestamp"))
                if d not in out:
                    continue
                t = o.get("type")
                if t == "user":
                    txt = user_text(o)
                    if txt:
                        active.add(d)
                        if not o.get("isSidechain"):
                            out[d]["asks"] += 1
                        out[d]["corrections"] += len(CORRECTION_RE.findall(txt))
                elif t == "assistant" and not o.get("isSidechain"):
                    for b in (o.get("message") or {}).get("content") or []:
                        if isinstance(b, dict) and b.get("type") == "tool_use":
                            if b.get("name") in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
                                i = b.get("input") if isinstance(b.get("input"), dict) else {}
                                fp = i.get("file_path") or i.get("notebook_path")
                                if isinstance(fp, str) and fp:
                                    out[d]["files"].add(fp)
                            s = json.dumps(b.get("input"), ensure_ascii=False)
                            if MEM_READ_RE.search(s) or (b.get("name") == "Skill" and "recall" in s):
                                memread.add(d)
                elif t == "attachment":
                    a = o.get("attachment") or {}
                    hn = str(a.get("hookName") or "")
                    if a.get("hookEvent") == "SessionStart" and hn.split(":")[-1] in ("startup", "clear"):
                        k = (d, a.get("toolUseID"))
                        inj[k] = inj.get(k, 0) + len(a.get("content") or "")
        for d in active:
            out[d]["sessions"] += 1
            if d not in memread:
                out[d]["no_mem"] += 1
        for (d, _), n in inj.items():
            if n > 0:
                out[d]["inject"].append(n)
    return out


def count_decides(data, want):
    """설계 문서 이력의 `design: decide` 커밋 수(같은 턴에 적힌 결정)."""
    out = {d: 0 for d in want}
    git_dir = os.path.join(data, "design-history.git")
    if not os.path.isdir(git_dir):
        return _before_null(out, None)
    try:
        r = subprocess.run(["git", "--git-dir", git_dir, "log", "--all", "--format=%ad %s", "--date=short"],
                           capture_output=True, text=True, timeout=60)
    except (OSError, subprocess.SubprocessError):
        return _before_null(out, None)
    days = [l.partition(" ")[0] for l in r.stdout.splitlines() if l.partition(" ")[2].startswith("design: decide")]
    for d in days:
        if d in out:
            out[d] += 1
    return _before_null(out, min(days) if days else None)


def _before_null(out, first):
    """원자료가 시작되기 전 날(또는 원자료가 없으면 모든 날)은 0 대신 null(잴 수 없음)."""
    return {d: (None if first is None or d < first else v) for d, v in out.items()}


TURN_RE = re.compile(r"^(\d{4}-\d{2}-\d{2}) \S+ \[turn\] \S+ 적음: T (\d+) D (\d+)")


def count_turnscan(data, want):
    """매 턴 훑기(turn-scan.sh)가 바로 적은 할 일·결정 후보 수. reflect.log(돌린 .1 포함)의 `[turn] … 적음: T n D m` 줄을 센다."""
    out = {d: [0, 0] for d in want}
    for p in (os.path.join(data, "logs", "reflect.log"), os.path.join(data, "logs", "reflect.log.1")):
        try:
            fh = open(p, encoding="utf-8", errors="replace")
        except OSError:
            continue
        with fh:
            for line in fh:
                m = TURN_RE.match(line)
                if m and m.group(1) in out:
                    out[m.group(1)][0] += int(m.group(2)); out[m.group(1)][1] += int(m.group(3))
    return out


def count_candidates(data, want):
    """회고·새벽 정리가 뒤늦게 찾은 결정 후보 수(놓친 결정). 로그는 돌려 쓴 .1 까지 읽는다."""
    out, first = {d: 0 for d in want}, None
    for name in ("reflect.log", "dream.log"):
        for p in (os.path.join(data, "logs", name), os.path.join(data, "logs", name + ".1")):
            try:
                fh = open(p, encoding="utf-8", errors="replace")
            except OSError:
                continue
            with fh:
                for line in fh:
                    m = CAND_RE.match(line)
                    if not m:
                        continue
                    first = m.group(1) if first is None or m.group(1) < first else first
                    if m.group(1) in out and m.group(2):
                        out[m.group(1)] += int(m.group(2))
    return _before_null(out, first)


def count_thumbs(data, want):
    """반응 기록(feedback.jsonl, .1)에서 (세션, 답) 마다 마지막 상태가 긍정 반응인 것의 수."""
    last = {}
    for p in (os.path.join(data, "state", "feedback.jsonl.1"), os.path.join(data, "state", "feedback.jsonl")):
        try:
            fh = open(p, encoding="utf-8", errors="replace")
        except OSError:
            continue
        with fh:
            for line in fh:
                try:
                    o = json.loads(line)
                    last[(o["sid"], o["at"])] = (o.get("e") or "", o.get("t"))
                except (ValueError, KeyError, TypeError):
                    continue
    out = {d: 0 for d in want}
    days = [d for d in (local_day(t) for _, t in last.values()) if d]
    for e, t in last.values():
        d = local_day(t)
        if e in POSITIVE and d in out:
            out[d] += 1
    return _before_null(out, min(days) if days else None)


def read_rows(path, today=None):
    """날짜로 읽히지 않는 줄과 오늘 이후의 줄은 버린다(다음 수집이 다시 센다)."""
    rows = []
    try:
        with open(path, encoding="utf-8") as fh:
            for line in fh:
                try:
                    o = json.loads(line)
                    if not isinstance(o, dict) or not isinstance(o.get("d"), str):
                        continue
                    dd = datetime.date.fromisoformat(o["d"])
                    if today is None or dd < today:
                        rows.append(o)
                except ValueError:
                    continue
    except OSError:
        pass
    return rows


def write_rows(path, rows):
    d = os.path.dirname(path)
    fd, tmp = tempfile.mkstemp(dir=d, prefix=".metrics.")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            for r in sorted(rows, key=lambda r: r["d"]):
                fh.write(json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n")
        os.chmod(tmp, 0o600)
        os.replace(tmp, path)
    except OSError:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def earliest_day(projects, extra=()):
    """대화 기록 파일마다 처음 나오는 시각 가운데 가장 이른 날."""
    best = None
    for f in glob.glob(os.path.join(projects, "*", "*.jsonl")):
        if skip_dir(os.path.basename(os.path.dirname(f)), extra):
            continue
        try:
            if not stat.S_ISREG(os.lstat(f).st_mode):
                continue
            with open(f, "rb") as fh:
                for n, raw in enumerate(fh):
                    if n > 50 or len(raw) > MAX_LINE:
                        break
                    try:
                        d = local_day(json.loads(raw).get("timestamp"))
                    except (ValueError, AttributeError):
                        continue
                    if d:
                        dd = datetime.date.fromisoformat(d)
                        best = dd if best is None or dd < best else best
                        break
        except OSError:
            continue
    return best


WORD_RE = re.compile(r"[가-힣]{2,}|[A-Za-z][A-Za-z0-9_.-]{2,}|\d{3,}")


def _item_words(it):
    """전달 항목이 쓰였는지 볼 낱말: 글에서 긴 낱말 3개. 검색 항목의 겹친 낱말(w)은 사용자 글에서 온 것이라 뺀다."""
    w = {x for x in (it.get("w") or []) if isinstance(x, str)}
    ws = sorted({x for x in WORD_RE.findall(str(it.get("t") or "")) if x not in w}, key=lambda x: (-len(x), x))
    return ws[:3]


def _later_text(projects, sid, after):
    """그 세션 대화 기록에서 after(초) 뒤, 다음 사용자 글 전까지(그 턴) 마루의 글과 도구 입력을 이어 붙인다."""
    parts = []
    for f in glob.glob(os.path.join(projects, "*", sid + ".jsonl")):
        try:
            if not stat.S_ISREG(os.lstat(f).st_mode):
                continue
            fh = open(f, "rb")
        except OSError:
            continue
        with fh:
            for raw in fh:
                if len(raw) > MAX_LINE:
                    continue
                try:
                    o = json.loads(raw)
                    ts = datetime.datetime.fromisoformat(str(o.get("timestamp")).replace("Z", "+00:00")).timestamp()
                except (ValueError, TypeError, AttributeError):
                    continue
                if ts < after or o.get("isSidechain"):
                    continue
                if o.get("type") == "user" and user_text(o) and ts > after + 2:
                    break  # 다음 턴
                if o.get("type") != "assistant":
                    continue
                for b in (o.get("message") or {}).get("content") or []:
                    if isinstance(b, dict):
                        parts.append(b.get("text") or json.dumps(b.get("input") or "", ensure_ascii=False))
    return "\n".join(parts)


USED_RE = re.compile(r"^<!--\s*maru-used:([rh0-9,\s]{0,80})-->$")  # 겹치는 반복 없이(역추적이 선형)
TASKS_TAIL_RE = re.compile(r"^[ \t]*<!--[ \t]*maru-tasks:.*-->[ \t]*$")  # 하위 세션의 일 목록 표지(child R30): 쓰임 표시 뒤에 붙을 수 있다


def _used_of(text):
    """답 글의 마지막 비지 않은 줄이 쓰임 표시면 번호 집합, 아니면 None(ctxdelta.used_of 와 같은 규칙)."""
    if not isinstance(text, str):
        return None
    ls = [l.strip() for l in text.rstrip().split("\n") if l.strip()]
    if len(ls) > 1 and TASKS_TAIL_RE.match(ls[-1]): ls.pop()  # 일 목록 표지가 맨 끝이면 그 앞 줄을 본다
    m = USED_RE.match(ls[-1]) if ls else None
    return set(re.findall(r"r\d{1,2}", m.group(1))) if m else None


def count_relay(data, projects, want):
    """「마루가 전한 내용」 표지(talk.jsonl 의 kind:relay)에서 날짜마다 전달 수·종류·같은 세션 반복·쓰인 듯한 항목·「도움 안 됨」을 센다.
    쓰임: 그 턴 답의 마지막 줄 쓰임 표시(<!-- maru-used: r1 -->, R42)가 있으면 그것을 따르고(judged 로 센다),
    없으면 대리 지표로 본다: 항목 글의 긴 낱말 3개 중 2개(하나뿐이면 1개)가 그 턴의 마루 글·도구 입력에 나오면 쓰인 것."""
    out = {d: {"turns": 0, "items": 0, "kind": {}, "repeat": 0, "used": 0, "judged": 0, "unhelpful": 0, "s_judged": 0, "s_used": 0, "handed": 0} for d in want}
    for f in glob.glob(os.path.join(data, "state", "app", "*.talk.jsonl")):
        sid = os.path.basename(f)[:-len(".talk.jsonl")]
        try:
            if not stat.S_ISREG(os.lstat(f).st_mode):
                continue
            fh = open(f, "rb")
        except OSError:
            continue
        seen, later, rows = set(), None, []
        with fh:
            for raw in fh:
                if len(raw) > MAX_LINE or not (b'"relay"' in raw or b'"relay-hand"' in raw or b'"role":"user"' in raw or b'"role":"assistant"' in raw):
                    continue
                try:
                    o = json.loads(raw)
                except ValueError:
                    continue
                if isinstance(o, dict):
                    rows.append(o)
        hand = {}  # 하위 세션에 넘긴 전달(relayhand): 표지 시각 -> None(넘김만) | 하위 세션이 판정한 번호 집합
        for o in rows:
            if o.get("role") == "mark" and o.get("kind") == "relay-hand" and isinstance(o.get("ref"), int):
                if o.get("st") == "judged" and isinstance(o.get("used"), list):
                    hand[o["ref"]] = {str(u) for u in o["used"]}
                else:
                    hand.setdefault(o["ref"], None)
        for i, o in enumerate(rows):
                if o.get("role") != "mark" or o.get("kind") != "relay":
                    continue
                marked = None  # 그 턴(다음 사용자 글 전까지) 마지막 답의 쓰임 표시
                for q in rows[i + 1:]:
                    if q.get("role") == "user" and (not isinstance(q.get("at"), (int, float)) or q["at"] > (o.get("at") or 0) + 1):
                        break
                    if q.get("role") == "assistant":
                        marked = _used_of(q.get("text"))  # 그 턴의 마지막 답만 본다(ctxdelta.relay_feedback·화면과 같다)
                handed = o.get("at") in hand
                if handed:
                    marked = hand[o.get("at")]   # 넘긴 턴은 총괄 답이 아니라 하위 세션의 판정을 쓴다(없으면 판정·대리 지표 모두 하지 않음)
                at = o.get("at")
                try:
                    d = datetime.datetime.fromtimestamp(float(at)).date().isoformat()
                except (TypeError, ValueError, OverflowError, OSError):
                    continue
                items = [x for x in (o.get("items") or []) if isinstance(x, dict)]
                if d not in out or not items:
                    for x in items:
                        seen.add(str(x.get("t")))
                    continue
                r = out[d]
                r["turns"] += 1
                if later is None:
                    later = {}
                txt = later.get(at)
                if txt is None:
                    txt = later[at] = _later_text(projects, sid, float(at))
                for x in items:
                    k = str(x.get("k") or "?")[:12]
                    t = str(x.get("t"))
                    r["items"] += 1
                    r["kind"][k] = r["kind"].get(k, 0) + 1
                    if t in seen:
                        r["repeat"] += 1
                    seen.add(t)
                    if handed and x.get("r"):
                        r["handed"] += 1
                    if marked is not None and x.get("r"):
                        u = 1 if x.get("r") in marked else 0
                        r["judged"] += 1
                        r["used"] += u
                        if k == "search":   # 검색 적중: 검색으로 넣은 줄 중 답한 세션이 썼다고 표시한 비율(하이브리드 전후 비교)
                            r["s_judged"] += 1; r["s_used"] += u
                        continue
                    if handed and x.get("r"):
                        continue
                    ws = _item_words(x)
                    if ws and sum(1 for w in ws if w in txt) >= min(2, len(ws)):
                        r["used"] += 1
    fb = os.path.join(data, "state", "recall-feedback.jsonl")
    try:
        st = os.lstat(fb)
        if not stat.S_ISREG(st.st_mode) or st.st_size > (1 << 20):
            raise OSError
        with open(fb, encoding="utf-8", errors="replace") as fh:
            for line in fh:
                try:
                    o = json.loads(line)
                    d = datetime.datetime.fromtimestamp(float(o["t"])).date().isoformat()
                except (ValueError, KeyError, TypeError, OverflowError, OSError):
                    continue
                if o.get("v") == "no" and d in out:
                    out[d]["unhelpful"] += 1
    except OSError:
        pass
    return out


def cmd_collect(args):
    opt = {"--data": None, "--projects": None, "--since": None, "--today": None, "--exclude": None}
    i = 0
    while i < len(args):
        if args[i] not in opt or i + 1 >= len(args):
            sys.stderr.write(__doc__); return 2
        opt[args[i]] = args[i + 1]; i += 2
    data, projects = opt["--data"], opt["--projects"]
    if not data or not projects:
        sys.stderr.write(__doc__); return 2
    try:
        today = datetime.date.fromisoformat(opt["--today"]) if opt["--today"] else datetime.date.today()
        since = datetime.date.fromisoformat(opt["--since"]) if opt["--since"] else None
    except ValueError:
        sys.stderr.write("날짜는 YYYY-MM-DD\n"); return 2
    state = os.path.join(data, "state")
    if not os.path.isdir(state) or os.path.islink(state):
        sys.stderr.write("state 폴더가 없음\n"); return 1
    path = os.path.join(state, "metrics.jsonl")
    if os.path.lexists(path) and not stat.S_ISREG(os.lstat(path).st_mode):
        sys.stderr.write("metrics.jsonl 이 일반 파일이 아님\n"); return 1
    until = None
    try:
        with open(os.path.join(state, "metrics-until"), encoding="utf-8") as fh:
            until = datetime.date.fromisoformat(fh.read().strip())
    except (OSError, ValueError):
        pass
    extra = (proj_name(opt["--exclude"]),) if opt["--exclude"] else ()
    rows = read_rows(path, today)
    have = {r["d"] for r in rows}
    end = today - datetime.timedelta(days=1)
    if until and until < end:
        end = until
    if since is None:
        since = (max(datetime.date.fromisoformat(d) for d in have) + datetime.timedelta(days=1)) if have else earliest_day(projects, extra)
    if since is None or since > end:
        print("metrics: 새로 셀 날 없음"); return 0
    want, d = set(), since
    while d <= end:
        if d.isoformat() not in have:
            want.add(d.isoformat())
        d += datetime.timedelta(days=1)
    if not want:
        print("metrics: 새로 셀 날 없음"); return 0
    signal.signal(signal.SIGALRM, lambda *_: (_ for _ in ()).throw(TimeoutError()))
    signal.alarm(TIME_LIMIT)
    try:
        tr = scan_transcripts(projects, want, extra)
    except TimeoutError:
        sys.stderr.write("metrics: %d초 초과, 기록하지 않음\n" % TIME_LIMIT); return 1
    signal.alarm(0)
    dec, cand, thumbs = count_decides(data, want), count_candidates(data, want), count_thumbs(data, want)
    tscan = count_turnscan(data, want)
    try:
        signal.alarm(TIME_LIMIT)
        relay = count_relay(data, projects, want)
    except TimeoutError:
        relay = {}
    signal.alarm(0)
    for d in sorted(want):
        t = tr[d]
        rows.append({
            "d": d, "v": VERSION,
            "sessions": t["sessions"],
            "no_mem_read": t["no_mem"],
            "no_mem_read_pct": round(100 * t["no_mem"] / t["sessions"]) if t["sessions"] else None,
            "start_inject_chars_median": int(statistics.median(t["inject"])) if t["inject"] else None,
            "corrections": t["corrections"],
            "asks": t["asks"], "files": len(t["files"]),
            "decide_same_turn": dec[d],
            "missed_decisions": cand[d],
            "thumbs_up": thumbs[d],
        })
        if any(tscan[d]): rows[-1].update({"turnscan_todos": tscan[d][0], "turnscan_decisions": tscan[d][1]})
        rl = relay.get(d)
        if rl and (rl["turns"] or rl["unhelpful"]):
            rows[-1].update({"relay_turns": rl["turns"], "relay_items": rl["items"], "relay_kind": rl["kind"],
                             "relay_repeat": rl["repeat"], "relay_used": rl["used"], "relay_judged": rl["judged"], "relay_unhelpful": rl["unhelpful"],
                             "relay_search_judged": rl["s_judged"], "relay_search_used": rl["s_used"], "relay_handed": rl["handed"]})
    write_rows(path, rows)
    print("metrics: %d일 기록 (%s ~ %s)" % (len(want), min(want), max(want)))
    return 0


def cmd_relay(args):
    """--data D --from YYYY-MM-DD --to YYYY-MM-DD: 그 기간의 전달 지표를 합쳐 JSON 한 줄로 낸다(주간 보고용)."""
    opt = {"--data": None, "--from": None, "--to": None}
    i = 0
    while i < len(args):
        if args[i] not in opt or i + 1 >= len(args):
            sys.stderr.write(__doc__); return 2
        opt[args[i]] = args[i + 1]; i += 2
    if not all(opt.values()):
        sys.stderr.write(__doc__); return 2
    tot = {"days": 0, "relay_turns": 0, "relay_items": 0, "relay_repeat": 0, "relay_used": 0, "relay_judged": 0, "relay_unhelpful": 0,
           "relay_search_judged": 0, "relay_search_used": 0, "relay_handed": 0, "turnscan_todos": 0, "turnscan_decisions": 0, "kind": {}}
    for r in read_rows(os.path.join(opt["--data"], "state", "metrics.jsonl")):
        if not (opt["--from"] <= r["d"] <= opt["--to"]):
            continue
        tot["days"] += 1
        num = lambda v: v if isinstance(v, int) and not isinstance(v, bool) and v >= 0 else 0
        for k in ("relay_turns", "relay_items", "relay_repeat", "relay_used", "relay_judged", "relay_unhelpful", "relay_search_judged", "relay_search_used", "relay_handed", "turnscan_todos", "turnscan_decisions"):
            tot[k] += num(r.get(k))
        kd = r.get("relay_kind")
        for k, n in (kd.items() if isinstance(kd, dict) else ()):
            tot["kind"][str(k)[:12]] = tot["kind"].get(str(k)[:12], 0) + num(n)
    n = tot["relay_items"]
    pct = lambda x: round(100 * x / n, 1) if n else None
    tot["used_pct"] = pct(tot["relay_used"])
    tot["judged_pct"] = pct(tot["relay_judged"])  # 답한 세션이 직접 쓰임을 표시한 항목의 비율(나머지는 대리 지표)
    tot["repeat_pct"] = pct(tot["relay_repeat"])
    tot["candidate_pct"] = pct(tot["kind"].get("candidate", 0))
    sj = tot["relay_search_judged"]
    tot["search_used_pct"] = round(100 * tot["relay_search_used"] / sj, 1) if sj else None   # 검색 적중(답한 세션 표시 기준)
    print(json.dumps(dict(tot, **{"from": opt["--from"], "to": opt["--to"]}), ensure_ascii=False, sort_keys=True))
    return 0


def cmd_show(args):
    if len(args) != 2 or args[0] != "--data":
        sys.stderr.write(__doc__); return 2
    print("날짜\t세션\t기억 안 연 %\t시작 주입(중앙값)\t지적\t같은 턴 결정\t놓친 결정\t👍")
    for r in read_rows(os.path.join(args[1], "state", "metrics.jsonl")):
        f = lambda k: "-" if r.get(k) is None else str(r.get(k))
        print("\t".join([r["d"], f("sessions"), f("no_mem_read_pct"), f("start_inject_chars_median"),
                         f("corrections"), f("decide_same_turn"), f("missed_decisions"), f("thumbs_up")]))
    return 0


def main(argv):
    if not argv:
        sys.stderr.write(__doc__); return 2
    if argv[0] == "collect":
        return cmd_collect(argv[1:])
    if argv[0] == "relay":
        return cmd_relay(argv[1:])
    if argv[0] == "show":
        return cmd_show(argv[1:])
    sys.stderr.write(__doc__); return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
