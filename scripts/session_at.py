#!/usr/bin/env python3
# @MX:NOTE 대화 기록의 마지막 대화 시각(회고가 일지 날짜와 할 일 순서를 정할 때 쓴다)
# @MX:SPEC docs/specs/memory-loop.md
"""대화 기록의 마지막 대화 시각을 epoch 초로 낸다: session_at.py <transcript.jsonl> [줄 수]. 못 구하면 아무것도 내지 않는다(memory-loop.md R6)."""
import datetime, itertools, json, sys


def last_at(path, limit=None):
    best = None
    with open(path, encoding="utf-8", errors="replace") as f:
        for ln in itertools.islice(f, limit):
            if '"timestamp"' not in ln: continue
            try: o = json.loads(ln)
            except ValueError: continue
            if not isinstance(o, dict) or o.get("type") not in ("user", "assistant") or o.get("isSidechain"): continue
            try: t = datetime.datetime.fromisoformat(str(o.get("timestamp")).replace("Z", "+00:00"))
            except ValueError: continue
            if t.tzinfo is None: continue
            t = int(t.timestamp())
            if best is None or t > best: best = t
    return best


if __name__ == "__main__":
    try:
        n = int(sys.argv[2]) if len(sys.argv) > 2 and sys.argv[2].isdigit() else None
        at = last_at(sys.argv[1], n)
    except (OSError, IndexError):
        at = None
    if at: print(at)
