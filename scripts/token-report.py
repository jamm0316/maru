#!/usr/bin/env python3
# @MX:NOTE 토큰 집계: 대화 기록(.jsonl)의 usage 와 토큰 장부(logs/tokens.jsonl)를 읽어 기간별 요약을 JSON 으로 낸다. 읽기만 한다
# @MX:SPEC docs/specs/token-ledger.md
"""토큰 집계(읽기 전용).

  token-report.py sessions [--days 14] [--projects <~/.claude/projects>] [--home <마루 폴더>]
      대화 세션: Claude Code 가 대화 기록의 답마다 남긴 usage 를 모은다. 과거 기록도 소급해 잰다.
      묶음: lead(마루 폴더에서 연 세션) / other(그 밖의 폴더: 하위 세션 포함).
  token-report.py ledger <logs 폴더> [--days 7]
      뒤에서 도는 호출: tokenlog.py 가 남긴 장부를 종류별로 모은다.

출력은 JSON 한 덩어리다. 숫자와 묶음·종류 이름만 담는다(글, 경로, 세션 id 는 담지 않는다).
input 은 한 번의 모델 호출에 실린 입력 전체(input + cache 쓰기 + cache 읽기)다.
"""
import argparse
import json
import os
import re
import sys
import time
from datetime import datetime, timezone

# @MX:ANCHOR [token-report] 읽기 상한·기간 기본값
# @MX:SPEC docs/specs/token-ledger.md
MAX_FILE = 256 * 1024 * 1024   # 대화 기록 한 파일의 읽기 상한
MAX_FILES = 5000
MAX_LINE = 8 * 1024 * 1024
KIND_RE = re.compile(r"^[a-z][a-z0-9-]{0,31}$")   # tokenlog.py 의 종류 이름 형식


def _int(v):
    return v if isinstance(v, int) and not isinstance(v, bool) and 0 <= v < 10 ** 12 else 0


def _ts(s):
    """ISO 시각 -> epoch 초. 못 읽으면 None."""
    if not isinstance(s, str) or len(s) > 40:
        return None
    try:
        d = datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        try:
            d = datetime.strptime(s, "%Y-%m-%dT%H:%M:%S%z")
        except ValueError:
            return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=timezone.utc)
    return d.timestamp()


def _day(ep):
    return time.strftime("%Y-%m-%d", time.localtime(ep))


def pct(vals, p):
    """정렬해서 p(0~1) 자리의 값. 빈 목록이면 0."""
    if not vals:
        return 0
    s = sorted(vals)
    return s[min(len(s) - 1, max(0, int(round(p * (len(s) - 1)))))]


def ratio(a, b):
    return round(a / b, 4) if b else 0


def _is_human(o):
    """사람이 쓴 턴인가(도구 결과·메타·압축 요약은 뺀다)."""
    if o.get("type") != "user" or o.get("isMeta") or o.get("isSidechain") or o.get("isCompactSummary") or "toolUseResult" in o:
        return False
    c = (o.get("message") or {}).get("content") if isinstance(o.get("message"), dict) else None
    if isinstance(c, str):
        return bool(c.strip())
    if isinstance(c, list):
        kinds = [b.get("type") for b in c if isinstance(b, dict)]
        return "text" in kinds and "tool_result" not in kinds
    return False


def read_session(path, since, done=None, all_side=False):
    """한 대화 기록 -> {cwd, calls:[(ep, in, cw, cr, out)], turns, compacts, side}. since 뒤의 것만 센다.
    done: 다른 파일에서 이미 센 message.id 모음(이어 연 세션은 앞 기록을 새 파일에 다시 담는다). all_side: 서브에이전트 기록 파일."""
    calls, seen, turns, compacts, side, cwd = {}, 0, 0, 0, 0, ""
    done = done if done is not None else set()
    try:
        if os.path.islink(path) or os.path.getsize(path) > MAX_FILE:
            return None
        with open(path, "rb") as f:
            for raw in f:
                if len(raw) > MAX_LINE:
                    continue
                try:
                    o = json.loads(raw.decode("utf-8", "replace"))
                except (ValueError, RecursionError):
                    continue
                if not isinstance(o, dict):
                    continue
                if not cwd and isinstance(o.get("cwd"), str):
                    cwd = o["cwd"]
                ep = _ts(o.get("timestamp"))
                if ep is None or ep < since:
                    continue
                if o.get("type") == "system" and o.get("subtype") == "compact_boundary":
                    compacts += 1
                    continue
                if _is_human(o):
                    turns += 1
                    continue
                m = o.get("message")
                if o.get("type") != "assistant" or not isinstance(m, dict) or not isinstance(m.get("usage"), dict):
                    continue
                u = m["usage"]
                row = (ep, _int(u.get("input_tokens")), _int(u.get("cache_creation_input_tokens")),
                       _int(u.get("cache_read_input_tokens")), _int(u.get("output_tokens")), bool(o.get("isSidechain")))
                if not (row[1] or row[2] or row[3] or row[4]):
                    continue
                seen += 1
                # 한 답이 블록마다 여러 줄로 적힌다(같은 message.id, 같은 usage). 한 번만 센다
                key = m.get("id") if isinstance(m.get("id"), str) else None
                if key is None:
                    key = "n%d" % seen
                elif key in done:
                    continue
                calls[key] = row[:5] + (row[5] or all_side,)
    except OSError:
        return None
    done.update(k for k in calls if not k.startswith("n"))
    if all_side:
        turns = compacts = 0
    main = [c[:5] for c in calls.values() if not c[5]]
    side = [c[:5] for c in calls.values() if c[5]]
    main.sort()
    return {"cwd": cwd, "calls": main, "side": side, "turns": turns, "compacts": compacts}


def _mtime(p):
    try:
        return os.path.getmtime(p)
    except OSError:
        return 0


def _group_sum(rows):
    """세션 목록 -> 묶음 요약."""
    calls = [c for r in rows for c in r["calls"]]
    inp = [c[1] + c[2] + c[3] for c in calls]
    first = [r["calls"][0][1] + r["calls"][0][2] + r["calls"][0][3] for r in rows if r["calls"]]
    tin, tcw, tcr, tout = (sum(c[i] for c in calls) for i in (1, 2, 3, 4))
    side = [c for r in rows for c in r["side"]]
    turns = sum(r["turns"] for r in rows)
    return {
        "sessions": sum(1 for r in rows if r["calls"]), "turns": turns, "calls": len(calls),
        "input": tin, "cache_write": tcw, "cache_read": tcr, "output": tout,
        "total": tin + tcw + tcr + tout,
        "cache_hit": ratio(tcr, tin + tcw + tcr),
        "call_input_median": pct(inp, 0.5), "call_input_p90": pct(inp, 0.9),
        "first_call_input_median": pct(first, 0.5),
        "input_per_turn": int(sum(inp) / turns) if turns else 0,
        "compacts": sum(r["compacts"] for r in rows),
        "compacts_per_session": ratio(sum(r["compacts"] for r in rows), sum(1 for r in rows if r["calls"])),
        "subagent_calls": len(side), "subagent_total": sum(c[1] + c[2] + c[3] + c[4] for c in side),
    }


def sessions(projects, home, days, now=None):
    now = now or time.time()
    since = now - days * 86400
    files = []
    try:
        for d in sorted(os.listdir(projects)):
            pd = os.path.join(projects, d)
            if os.path.islink(pd) or not os.path.isdir(pd):
                continue
            for n in sorted(os.listdir(pd)):
                p = os.path.join(pd, n)
                try:
                    if n.endswith(".jsonl") and os.path.isfile(p) and os.path.getmtime(p) >= since:
                        files.append((p, False))
                    sd = os.path.join(p, "subagents")   # <세션 id>/subagents/*.jsonl: 서브에이전트 기록
                    if os.path.isdir(sd) and not os.path.islink(p) and not os.path.islink(sd):
                        for m in sorted(os.listdir(sd)):
                            q = os.path.join(sd, m)
                            if m.endswith(".jsonl") and os.path.isfile(q) and os.path.getmtime(q) >= since:
                                files.append((q, True))
                except OSError:
                    continue
                if len(files) >= MAX_FILES:
                    break
    except OSError:
        pass
    home = os.path.realpath(home) if home else ""
    groups, by_day = {"lead": [], "other": []}, {}
    done = set()
    for p, is_side in sorted(files, key=lambda x: (x[1], _mtime(x[0]))):   # 오래된 파일부터: 이어 연 세션의 겹친 줄은 처음 나온 파일에만 센다
        r = read_session(p, since, done, is_side)
        if not r or not (r["calls"] or r["side"]):
            continue
        g = "lead" if home and r["cwd"] and os.path.realpath(r["cwd"]) == home else "other"
        groups[g].append(r)
        for c in r["calls"] + r["side"]:
            d = by_day.setdefault(_day(c[0]), {"lead": 0, "other": 0})
            d[g] += c[1] + c[2] + c[3] + c[4]
    out = {"kind": "sessions", "days": days, "files": len(files),
           "groups": {g: _group_sum(rows) for g, rows in groups.items()},
           "by_day": {d: by_day[d] for d in sorted(by_day)}}
    tot = sum(v["total"] + v["subagent_total"] for v in out["groups"].values())
    out["total_per_day"] = int(tot / days) if days else 0   # 기간(--days)으로 나눈 값. 기록이 있는 날 수는 active_days
    out["active_days"] = len(by_day)
    return out


def ledger(logs, days, now=None):
    now = now or time.time()
    since = now - days * 86400
    kinds, by_day, bad = {}, {}, 0
    for name in ("tokens.jsonl.1", "tokens.jsonl"):
        p = os.path.join(logs, name)
        try:
            if os.path.islink(p) or not os.path.isfile(p) or os.path.getsize(p) > MAX_FILE:
                continue
            with open(p, "rb") as f:
                for raw in f:
                    try:
                        o = json.loads(raw.decode("utf-8", "replace"))
                    except (ValueError, RecursionError):
                        bad += 1
                        continue
                    ep = _ts(o.get("t")) if isinstance(o, dict) else None
                    if ep is None or ep < since or not isinstance(o.get("kind"), str) or not KIND_RE.match(o["kind"]):
                        continue
                    kinds.setdefault(o["kind"][:32], []).append(o)
                    tot = sum(_int(o.get(k)) for k in ("in", "cw", "cr", "out"))
                    d = by_day.setdefault(_day(ep), {})
                    d[o["kind"][:32]] = d.get(o["kind"][:32], 0) + tot
        except OSError:
            continue
    res = {}
    for k, rows in sorted(kinds.items()):
        okr = [r for r in rows if r.get("ok") and not r.get("nojson")]
        inp = [_int(r.get("in")) + _int(r.get("cw")) + _int(r.get("cr")) for r in okr]
        tin, tcw, tcr, tout = (sum(_int(r.get(x)) for r in rows) for x in ("in", "cw", "cr", "out"))
        one = {"calls": len(rows), "ok": len(okr), "input": tin, "cache_write": tcw, "cache_read": tcr, "output": tout,
               "total": tin + tcw + tcr + tout, "per_day": int((tin + tcw + tcr + tout) / days) if days else 0,
               "cache_hit": ratio(tcr, tin + tcw + tcr),
               "call_input_median": pct(inp, 0.5), "call_input_p90": pct(inp, 0.9),
               "turns_median": pct([_int(r.get("turns")) for r in okr], 0.5)}
        fx = [(_int(r.get("fixed")), _int(r.get("var"))) for r in okr if _int(r.get("fixed"))]
        if fx:
            one["fixed_share_bytes"] = ratio(sum(a for a, _ in fx), sum(a + b for a, b in fx))
        mem = [(_int(r.get("in")) + _int(r.get("cw")) + _int(r.get("cr"))) / _int(r.get("mem")) for r in okr if _int(r.get("mem"))]
        if mem:
            one["input_per_memory_median"] = int(pct(mem, 0.5))
        res[k] = one
    return {"kind": "ledger", "days": days, "bad_lines": bad, "kinds": res,
            "by_day": {d: by_day[d] for d in sorted(by_day)},
            "active_days": len(by_day),
            "total_per_day": int(sum(v["total"] for v in res.values()) / days) if days else 0}


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="mode", required=True)
    s = sub.add_parser("sessions")
    s.add_argument("--days", type=int, default=14)
    s.add_argument("--projects", default=os.path.join(os.environ.get("CLAUDE_CONFIG_DIR") or os.path.join(os.path.expanduser("~"), ".claude"), "projects"))
    s.add_argument("--home", default=os.environ.get("MARU_HOME") or os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    g = sub.add_parser("ledger")
    g.add_argument("logs")
    g.add_argument("--days", type=int, default=7)
    a = ap.parse_args()
    days = max(1, min(366, a.days))
    out = sessions(a.projects, a.home, days) if a.mode == "sessions" else ledger(a.logs, days)
    json.dump(out, sys.stdout, ensure_ascii=False, indent=1)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
