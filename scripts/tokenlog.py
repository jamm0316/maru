#!/usr/bin/env python3
# @MX:NOTE 토큰 장부: 뒤에서 도는 모델 호출(claude -p --output-format json)의 사용량을 logs/tokens.jsonl 에 한 줄씩 남긴다
# @MX:SPEC docs/specs/token-ledger.md
"""토큰 장부.

사용(셸): printf '%s' "$out" | python3 -I tokenlog.py record <종류> <logs 폴더> [--rc N] [--model M] [--fixed N] [--var N] [--mem N]
  표준입력: claude -p --output-format json 의 출력(2>&1 로 섞인 경고 줄이 있어도 된다).
  표준출력: 결과 글(경고 줄 + result). 결과 JSON 을 못 찾으면 받은 글을 그대로 낸다(옛 동작과 같다).
  어떤 오류에도 0 으로 끝나고 글을 돌려준다. 장부를 못 써도 호출 쪽 일을 막지 않는다.
사용(파이썬): tokenlog.record(kind, logs, outer, **meta), tokenlog.split(stdout) -> (글, outer 또는 None)

장부에는 숫자와 종류 이름만 적는다. 프롬프트·답·경로·세션 id 는 적지 않는다.
"""
import json
import os
import re
import sys
import time

# @MX:ANCHOR [token-ledger] 장부 파일 이름·한 줄의 키·크기 상한
# @MX:SPEC docs/specs/token-ledger.md
LEDGER = "tokens.jsonl"
ROTATE_BYTES = 4 * 1024 * 1024   # 넘으면 .1 로 밀어낸다(한 줄 약 200바이트, 약 2만 줄)
IN_MAX = 8 * 1024 * 1024         # 표준입력으로 받는 글의 상한
KIND_RE = re.compile(r"^[a-z][a-z0-9-]{0,31}$")
MODEL_RE = re.compile(r"^[A-Za-z0-9._\[\]-]{1,64}$")
NUM_KEYS = ("fixed", "var", "mem")   # 고정 프롬프트 바이트 수, 변하는 입력 바이트 수, 기억 파일 수


def _int(v, top=10 ** 12):
    try:
        n = int(v)
    except (TypeError, ValueError, OverflowError):
        return 0
    return n if 0 <= n <= top else 0


def split(stdout):
    """claude -p --output-format json 의 출력에서 (결과 글, 바깥 JSON) 을 가른다.
    바깥 JSON(type=result 한 줄)을 못 찾으면 (받은 글 그대로, None).
    2>&1 로 섞인 다른 줄은 순서를 지켜 결과 글 앞에 둔다."""
    if not isinstance(stdout, str):
        return "", None
    lines = stdout.split("\n")
    for i in range(len(lines) - 1, -1, -1):
        s = lines[i].strip()
        if not s.endswith("}"):
            continue
        at = s.find('{"')   # 줄바꿈 없이 끝난 경고가 같은 줄 앞에 붙어 있을 수 있다
        if at < 0:
            continue
        try:
            o = json.loads(s[at:])
        except (ValueError, RecursionError):
            continue
        if isinstance(o, dict) and o.get("type") == "result" and isinstance(o.get("usage"), dict):
            rest = [x for j, x in enumerate(lines) if j != i and x.strip()]
            if at > 0:
                rest.insert(sum(1 for j, x in enumerate(lines) if j < i and x.strip()), s[:at])
            res = o.get("result")
            if isinstance(res, str) and res:
                rest.append(res)
            return "\n".join(rest), o
    return stdout, None


def line_of(kind, outer, rc=None, model=None, **meta):
    """장부 한 줄(dict). outer 가 없으면(JSON 을 못 받음) 토큰 칸 없이 ok=False 로 남긴다."""
    row = {"t": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "kind": kind}
    if isinstance(model, str) and MODEL_RE.match(model):
        row["model"] = model
    if isinstance(outer, dict):
        u = outer.get("usage") if isinstance(outer.get("usage"), dict) else {}
        row.update({"in": _int(u.get("input_tokens")), "cw": _int(u.get("cache_creation_input_tokens")),
                    "cr": _int(u.get("cache_read_input_tokens")), "out": _int(u.get("output_tokens")),
                    "turns": _int(outer.get("num_turns"), 100000), "ms": _int(outer.get("duration_ms"))})
        mu = outer.get("modelUsage")
        if "model" not in row and isinstance(mu, dict) and len(mu) == 1:
            name = next(iter(mu))
            if isinstance(name, str) and MODEL_RE.match(name):
                row["model"] = name
        row["ok"] = not outer.get("is_error")
    else:
        row["ok"] = False
        row["nojson"] = True
    if rc is not None:
        row["rc"] = _int(rc, 255)
        if row["rc"] != 0:
            row["ok"] = False
    for k in NUM_KEYS:
        if meta.get(k) is not None:
            row[k] = _int(meta[k])
    return row


def record(kind, logs, outer, rc=None, model=None, **meta):
    """장부에 한 줄을 덧붙인다. 성공하면 True. 어떤 오류도 밖으로 내지 않는다."""
    try:
        if not (isinstance(kind, str) and KIND_RE.match(kind)) or not logs:
            return False
        row = line_of(kind, outer, rc=rc, model=model, **meta)
        os.makedirs(logs, mode=0o700, exist_ok=True)
        path = os.path.join(logs, LEDGER)
        try:
            st = os.lstat(path)
            if os.path.islink(path) or not os.path.isfile(path):
                return False
            if st.st_size > ROTATE_BYTES:
                os.replace(path, path + ".1")
        except FileNotFoundError:
            pass
        data = (json.dumps(row, ensure_ascii=True, separators=(",", ":")) + "\n").encode("ascii")
        fd = os.open(path, os.O_WRONLY | os.O_APPEND | os.O_CREAT | getattr(os, "O_NOFOLLOW", 0), 0o600)
        try:
            os.write(fd, data)
        finally:
            os.close(fd)
        return True
    except Exception:
        return False


def _opt(argv, name):
    if name in argv:
        i = argv.index(name)
        if i + 1 < len(argv):
            return argv[i + 1]
    return None


def main(argv):
    raw = ""
    try:
        raw = sys.stdin.buffer.read(IN_MAX + 1).decode("utf-8", "replace")
        if len(argv) < 4 or argv[1] != "record":
            sys.stdout.write(raw)
            return 0
        text, outer = split(raw)
        record(argv[2], argv[3], outer, rc=_opt(argv, "--rc"), model=_opt(argv, "--model"),
               **{k: _opt(argv, "--" + k) for k in NUM_KEYS})
        sys.stdout.write(text)
    except Exception:
        try:
            sys.stdout.write(raw)
        except Exception:
            pass
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
