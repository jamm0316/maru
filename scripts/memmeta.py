# @MX:NOTE 기억 머리말 metadata 의 새 키 5개와 저장 구조 키 4개 검사·상시 규칙 안전장치·verified 정리·폐기 기억 보관
# @MX:SPEC docs/specs/memory-loop.md
"""기억 파일 머리말의 `metadata:` 아래 새 키(sources, generated, verified, status, stale_after)를 다룬다.
표준 라이브러리만 쓴다. `import memmeta` 로도, 명령줄로도 쓴다.

  memmeta.py check <memdir>                         첫 문제를 `<파일>: <사유>` 한 줄로 내고 1 로 끝난다
  memmeta.py strip-verified <snapdir> <memdir> [--model]   바꾼 파일 이름을 줄마다 낸다(사유는 stderr)
  memmeta.py fold-sources <memdir>                  여러 줄로 쓴 sources 목록을 한 줄 [a, b] 로 바꾸고 바꾼 파일 이름을 낸다
  memmeta.py problems <memdir>                      머리말이 틀린 기억을 `이름<탭>사유` 로 모두 낸다(check 의 셋째 인자로 주면 그 문제는 봐준다)
  memmeta.py trim-cues <memdir>                     한 줄 cues 를 상한·형식에 맞추고 바꾼 파일 이름을 낸다
  memmeta.py drop-bad-hints <memdir> [문제 목록]    검사에 걸리는 cues·when 만 빼고 바꾼 파일 이름을 낸다
  memmeta.py enforce-always <memdir>                load: always 안전장치(근거 없음·15개·1,500자 초과는 scope 로 내리고 바꾼 파일 이름을 낸다)
  memmeta.py promote-always <memdir> <data> [--dry-run]   자주 필요했던(mem-needed)·자주 쓰인 feedback·user 기억을 load: always 로 올리고, 필요 판정으로 올렸던 것이 순위에서 밀리면 내린다(상한 안). 바꾼 파일 이름을 낸다
  memmeta.py archive <memdir> <today>              옮긴 파일 이름을 줄마다 낸다(건너뜀 사유는 stderr)
  memmeta.py scan <memdir> <today>                  파일마다 `slug|freshness|trust|stale_after`
  memmeta.py migrate <memdir> [--apply] [--today D] 옛 머리말을 새 키로 이전(기본은 미리보기; scripts/mem-migrate-okf.sh 가 부른다)
"""
import datetime
import hashlib
import json
import os
import re
import stat
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))   # python3 -I 는 스크립트 폴더를 경로에 넣지 않는다

READ_MAX = 65536
NEW_KEYS = ("sources", "generated", "verified", "status", "stale_after")
# 저장 구조 키 5개: 넣는 때(load), 적용 범위(scope), 검색 단서(cues), 쓰는 상황(when), 뒤집은 옛 기억(supersedes)
STRUCT_KEYS = ("load", "scope", "cues", "when", "supersedes")
# 사용자 신호 키 2개(R40): 회고가 같은 규칙이 다시 확인될 때 올린다. 확인 횟수(confirmed)와 마지막 확인 날(last_confirmed)
SIGNAL_KEYS = ("confirmed", "last_confirmed")
CONFIRMED_MAX = 999
LOAD_VALUES = ("always", "scope", "cue")
SCOPE_RE = re.compile(r"global|tag:[0-9a-z가-힣-]{1,12}|project:[0-9a-z가-힣-]{1,12}/[0-9a-z가-힣-]{1,24}")
CUE_RE = re.compile(r"[0-9A-Za-z가-힣._:-]{1,24}")
NAME_RE = re.compile(r"[0-9a-z가-힣][0-9a-z가-힣._-]{0,79}")
CUES_MAX = 8
WHEN_RE = re.compile(r"[0-9A-Za-z가-힣 ._:/-]{2,30}")   # 쓰는 상황: 사용자가 그때 쓸 말로 적은 짧은 구절
WHEN_MAX = 4
SUPERSEDES_MAX = 5
ALWAYS_MAX = 15
ALWAYS_CHARS = 1500
CORE_DESC_CHARS = 100   # 시작 블록(startmem.py)이 상시 규칙 한 줄에 싣는 설명 길이. 상한은 이 길이로 센다
SRC_RE = re.compile(r"(git|pr|notion|jira|journal|session|file|url|user|inbox|react):[^\s,\[\]]{1,160}", re.ASCII)
GEN_RE = re.compile(r"(reflect|dream|session)@([0-9]{4}-[0-9]{2}-[0-9]{2})", re.ASCII)
VER_RE = re.compile(r"(user|check)@([0-9]{4}-[0-9]{2}-[0-9]{2})", re.ASCII)
DATE_RE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", re.ASCII)
GIT_HASH_RE = re.compile(r"git:[0-9a-f]{7,40}", re.ASCII)
ARCHIVE_AFTER_DAYS = 14
ARCHIVE_MAX = 5
KST = datetime.timezone(datetime.timedelta(hours=9))   # 한국은 서머타임이 없어 고정 +9 로 충분하다


def _unquote(v):
    v = v.strip()
    if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
        return v[1:-1]
    return v


def _valid_date(s):
    if not DATE_RE.fullmatch(s): return False
    try: datetime.date.fromisoformat(s)
    except ValueError: return False
    return True


def _head_lines(path):
    """파일 앞 64KB 를 줄 목록(줄 끝 제외)으로. 심볼릭 링크·일반 파일이 아니면 OSError."""
    if os.path.islink(path): raise OSError("심볼릭 링크")
    if not stat.S_ISREG(os.lstat(path).st_mode): raise OSError("일반 파일이 아님")
    with open(path, "rb") as f:
        raw = f.read(READ_MAX)
    return raw.decode("utf-8", errors="replace").split("\n")


def _frontmatter_span(lines):
    """(닫는 --- 줄 번호) 또는 None. lines[0] 이 --- 가 아니면 None."""
    if not lines or lines[0].rstrip("\r \t") != "---": return None
    for i in range(1, len(lines)):
        if lines[i].rstrip("\r \t") == "---": return i
    return None


def _meta_span(lines, close):
    """metadata: 아래 블록의 (시작, 끝) 줄 번호(끝 제외). 없으면 None."""
    for i in range(1, close):
        if lines[i].rstrip("\r \t") == "metadata:":
            j = i + 1
            while j < close and (lines[j].strip() == "" or lines[j][:1] in " \t"): j += 1
            return i + 1, j
    return None


_KEY_RE = re.compile(r"^  ([A-Za-z_][A-Za-z0-9_-]*):(.*)$")
_STRAY_RE = re.compile(r"^\s*(load|scope|cues|when|supersedes|verified|sources):")


def _key_of(line):
    m = _KEY_RE.match(line.rstrip("\r\n"))
    return (m.group(1), m.group(2)) if m else (None, None)


def read_meta(path):
    """머리말 metadata 아래 2칸 들여쓴 `키: 값` 을 dict 로. 머리말·metadata 가 없으면 None.
    중복 키·여러 줄 목록은 `__dups__`(키 목록), `__multi__`(키 목록) 로 남겨 check 가 잡게 한다."""
    lines = _head_lines(path)
    close = _frontmatter_span(lines)
    if close is None: return None
    span = _meta_span(lines, close)
    if span is None: return None
    meta, dups, multi, last = {}, [], [], None
    for k in range(span[0], span[1]):
        key, val = _key_of(lines[k])
        if key is not None:
            if key in meta: dups.append(key)
            else: meta[key] = _unquote(val)
            last = key if val.strip() == "" else None
        elif last is not None and re.match(r"^\s*-(\s|$)", lines[k]):
            multi.append(last)
    meta["__dups__"] = dups
    meta["__multi__"] = multi
    meta["__stray__"] = sorted({m.group(1) for i in range(1, close) if not (span[0] <= i < span[1] and _key_of(lines[i])[0])
                                for m in [_STRAY_RE.match(lines[i])] if m})
    meta["__blocks__"] = sum(1 for i in range(1, close) if lines[i].rstrip("\r \t") == "metadata:")
    return meta


def body_hash(path):
    """닫는 --- 다음 줄부터 끝까지의 sha256. 줄 끝 공백과 맨 끝 빈 줄은 무시한다. 머리말이 없으면 파일 전체."""
    if os.path.islink(path): raise OSError("심볼릭 링크")
    with open(path, "rb") as f:
        text = f.read().decode("utf-8", errors="replace")
    lines = text.split("\n")
    close = _frontmatter_span(lines)
    body = lines[close + 1:] if close is not None else lines
    body = [ln.rstrip() for ln in body]
    while body and body[-1] == "": body.pop()
    return hashlib.sha256("\n".join(body).encode("utf-8")).hexdigest()


def _looks_secret(s):
    try:
        from textclean import looks_secret
    except ImportError:
        return False
    return looks_secret(s)


# 형식이 정해진 출처는 그 형식에 맞으면 비밀값 검사를 건너뛴다(32자 16진수 notion id 등이 비밀값으로 오인되지 않게)
_FIXED_SRC_RE = re.compile(
    r"git:[0-9a-f]{7,40}|notion:[0-9a-fA-F]{32}|journal:[0-9]{4}-[0-9]{2}-[0-9]{2}|user:[0-9]{4}-[0-9]{2}-[0-9]{2}"
    r"|session:[0-9a-f]{8}|pr:[A-Za-z0-9._-]{1,60}#[0-9]{1,7}|jira:[A-Z][A-Z0-9]{1,9}-[0-9]{1,7}", re.ASCII)
_URL_SECRET_Q_RE = re.compile(r"[?&;#](?:[A-Za-z0-9_.-]*(?:token|key|secret|passw|pwd|auth|sig|credential)[A-Za-z0-9_.-]*)=", re.I | re.ASCII)
_URL_USERINFO_RE = re.compile(r"^[A-Za-z][A-Za-z0-9+.-]*://[^/?#]*@")


_NOTION_HOST_RE = re.compile(r"https://(?:[a-z0-9-]+\.)*notion\.(?:so|com|site)/", re.ASCII)
_NOTION_ID_RE = re.compile(r"(?:^|-)[0-9a-f]{32}$", re.ASCII)


def _source_secret(it):
    """sources 항목 하나가 비밀값처럼 보이면 True. file:/url: 은 `/` 조각마다 검사한다."""
    if _FIXED_SRC_RE.fullmatch(it): return False
    kind, _, rest = it.partition(":")
    if kind in ("file", "url"):
        if kind == "url":
            if _URL_USERINFO_RE.match(rest) or _URL_SECRET_Q_RE.search(rest): return True
        notion = kind == "url" and _NOTION_HOST_RE.match(rest)
        if notion:   # 노션 주소의 페이지 id(경로 마디 끝의 32자 16진수)는 비밀값이 아니다. 쿼리·조각은 그대로 본다
            path, tail = re.match(r"([^?#;]*)(.*)", rest, re.S).groups()
            rest = "/".join(_NOTION_ID_RE.sub("", x) for x in path.split("/")) + tail
        for piece in re.split(r"[/?&=#;]", rest):
            if piece and _looks_secret(piece): return True
        return False
    return _looks_secret(it)


def _list_items(v):
    """한 줄 `[a, b]` 를 항목 목록으로. 형식이 틀리면 None."""
    if not (v.startswith("[") and v.endswith("]")): return None
    inner = v[1:-1].strip()
    return [_unquote(x) for x in inner.split(",")] if inner else []


def _check_struct(meta, bad_multi):
    """저장 구조 키 5개(load, scope, cues, when, supersedes)를 검사해 틀린 키마다 사유 한 줄."""
    out = []
    if "load" in meta and "load" not in bad_multi and meta["load"] not in LOAD_VALUES:
        out.append("load 는 always/scope/cue 만 허용: %s" % meta["load"][:40])
    if "scope" in meta and "scope" not in bad_multi and not SCOPE_RE.fullmatch(meta["scope"]):
        out.append("scope 는 global, tag:<태그>, project:<태그/슬러그> 만 허용: %s" % meta["scope"][:40])
    if "cues" in meta and "cues" not in bad_multi:
        items = _list_items(meta["cues"])
        if items is None: out.append("cues 는 한 줄 목록 [a, b] 여야 함")
        elif len(items) > CUES_MAX: out.append("cues 는 %d개까지(%d개)" % (CUES_MAX, len(items)))
        elif any(not CUE_RE.fullmatch(x) for x in items): out.append("cues 항목 형식 오류")
    if "when" in meta and "when" not in bad_multi:
        items = _list_items(meta["when"])
        if items is None: out.append("when 은 한 줄 목록 [a, b] 여야 함")
        elif len(items) > WHEN_MAX: out.append("when 은 %d개까지(%d개)" % (WHEN_MAX, len(items)))
        elif any(not WHEN_RE.fullmatch(x.strip()) for x in items): out.append("when 항목 형식 오류(2~30자 구절)")
    if "supersedes" in meta and "supersedes" not in bad_multi:
        items = _list_items(meta["supersedes"])
        if items is None: out.append("supersedes 는 한 줄 목록 [a, b] 여야 함")
        elif not 1 <= len(items) <= SUPERSEDES_MAX: out.append("supersedes 는 1~%d개여야 함(%d개)" % (SUPERSEDES_MAX, len(items)))
        elif any(not NAME_RE.fullmatch(x) for x in items): out.append("supersedes 항목은 기억 이름(slug)이어야 함")
    return out


# @MX:ANCHOR [mem-meta] 새 키 5개와 저장 구조 키 4개의 형식 검사(mem_validate 가 부른다)
# @MX:SPEC docs/specs/memory-loop.md
def check(meta):
    """새 키 5개를 검사해 틀린 키마다 사유 한 줄. 새 키가 없으면(또는 meta 가 None) 빈 목록."""
    if not meta: return []
    out = []
    if meta.get("__blocks__", 1) > 1: out.append("metadata: 블록이 두 번 나옴")
    for k in meta.get("__stray__", []):
        out.append("%s 가 metadata: 아래 2칸 자리가 아님(읽지 않고 무시한다)" % k)
    for k in NEW_KEYS + STRUCT_KEYS + SIGNAL_KEYS:
        if k in meta.get("__dups__", []): out.append("%s 가 두 번 나옴" % k)
    for k in NEW_KEYS + STRUCT_KEYS + SIGNAL_KEYS:
        if k in meta.get("__multi__", []): out.append("%s 가 여러 줄 목록(한 줄 [a, b] 만 허용)" % k)
    out += _check_struct(meta, set(meta.get("__multi__", [])))
    bad_multi = set(meta.get("__multi__", []))
    if "sources" in meta and "sources" not in bad_multi:
        v = meta["sources"]
        if not (v.startswith("[") and v.endswith("]")):
            out.append("sources 는 한 줄 목록 [a, b] 여야 함")
        else:
            items = [_unquote(x) for x in v[1:-1].split(",")] if v[1:-1].strip() else []
            if not 1 <= len(items) <= 5:
                out.append("sources 는 1~5개여야 함(%d개)" % len(items))
            for it in items:
                if not SRC_RE.fullmatch(it):
                    out.append("sources 항목 형식 오류: %s" % it[:40]); break
                if _source_secret(it):
                    out.append("sources 항목이 비밀값처럼 보임"); break
    if "generated" in meta and "generated" not in bad_multi:
        m = GEN_RE.fullmatch(meta["generated"])
        if not m or not _valid_date(m.group(2)): out.append("generated 형식 오류: %s" % meta["generated"][:40])
    if "verified" in meta and "verified" not in bad_multi:
        m = VER_RE.fullmatch(meta["verified"])
        if not m or not _valid_date(m.group(2)): out.append("verified 형식 오류: %s" % meta["verified"][:40])
    if "status" in meta and "status" not in bad_multi:
        if meta["status"] not in ("stable", "deprecated"): out.append("status 는 stable/deprecated 만 허용: %s" % meta["status"][:40])
    if "stale_after" in meta and "stale_after" not in bad_multi:
        if not _valid_date(meta["stale_after"]): out.append("stale_after 형식 오류: %s" % meta["stale_after"][:40])
    if "confirmed" in meta and "confirmed" not in bad_multi:
        v = meta["confirmed"]
        if not (v.isascii() and v.isdigit() and 1 <= int(v) <= CONFIRMED_MAX): out.append("confirmed 는 1~%d 정수: %s" % (CONFIRMED_MAX, v[:40]))
    if "last_confirmed" in meta and "last_confirmed" not in bad_multi:
        if not _valid_date(meta["last_confirmed"]): out.append("last_confirmed 형식 오류: %s" % meta["last_confirmed"][:40])
    for it in _list_items(meta.get("sources", "")) or []:
        if it.startswith("react:") and not _valid_date(it[6:]): out.append("react: 출처는 react:YYYY-MM-DD: %s" % it[:40]); break
    return out


def _today(today):
    if isinstance(today, datetime.date): return today.isoformat()
    return today


def freshness(meta, today):
    """deprecated > stale(오늘 >= stale_after) > ok."""
    meta = meta or {}
    if meta.get("status") == "deprecated": return "deprecated"
    sa = meta.get("stale_after")
    if sa and _valid_date(sa) and _today(today) >= sa: return "stale"
    return "ok"


def trust(meta):
    v = (meta or {}).get("verified", "")
    if v.startswith("user@"): return "user"
    if v.startswith("check@"): return "check"
    return "none"


# ---- 명령줄 ----
def _memfiles(memdir):
    out = []
    for n in sorted(os.listdir(memdir)):
        if not n.endswith(".md") or n == "MEMORY.md": continue
        out.append(n)
    return out


def _read_bytes(path):
    if os.path.islink(path): raise OSError("심볼릭 링크")
    with open(path, "rb") as f:
        return f.read()


def _write_bytes(path, data):
    st = os.stat(path)
    tmp = path + ".memmeta.tmp"
    with open(tmp, "wb") as f:
        f.write(data)
    os.chmod(tmp, st.st_mode & 0o7777)
    os.replace(tmp, path)


def _verified_lines(lines):
    """바이트 줄 목록에서 metadata 블록의 verified 줄 번호 목록과 (metadata 블록 끝) 줄 번호."""
    txt = [ln.decode("utf-8", errors="replace").rstrip("\r\n") for ln in lines]
    close = _frontmatter_span(txt)
    if close is None: return [], None
    span = _meta_span(txt, close)
    if span is None: return [], None
    end = span[1]
    while end > span[0] and txt[end - 1].strip() == "": end -= 1   # 끝의 빈 줄은 블록에 넣지 않는다
    return [k for k in range(span[0], span[1]) if _key_of(txt[k])[0] == "verified"], end


def _verified_value(lines):
    idx, _ = _verified_lines(lines)
    if not idx: return None
    return _unquote(_key_of(lines[idx[0]].decode("utf-8", errors="replace").rstrip("\r\n"))[1])


def _lines(data):
    """\n 기준 줄 목록(줄 끝 \n 을 각 줄에 붙여 둔다). \r\n 은 그대로 유지된다."""
    parts = data.split(b"\n")
    out = [p + b"\n" for p in parts[:-1]]
    if parts[-1] != b"": out.append(parts[-1])
    return out


def cmd_strip_verified(snapdir, memdir, model):
    changed = []
    for n in _memfiles(memdir):
        cur_p = os.path.join(memdir, n)
        if os.path.islink(cur_p) or not os.path.isfile(cur_p): continue
        snap_p = os.path.join(snapdir, n)
        in_snap = os.path.isfile(snap_p) and not os.path.islink(snap_p)
        cur = _lines(_read_bytes(cur_p))
        reasons = []
        if not in_snap:
            if model and _verified_lines(cur)[0]:
                cur = _drop(cur)
                reasons.append("모델이 쓴 새 기억")
        else:
            snap = _lines(_read_bytes(snap_p))
            sv, cv = _verified_value(snap), _verified_value(cur)
            if model and cv != sv:
                cur = _restore(cur, snap)
                cv = _verified_value(cur)
                if sv is None: reasons.append("모델이 verified 를 바꿈 — 지움")
                elif cv == sv: reasons.append("모델이 verified 를 바꿈 — 이전 값으로 복원")
                else: reasons.append("모델이 verified 를 바꿈 — metadata 블록이 없어 이전 값을 되살리지 못함")
            if cv is not None and cv == sv and body_hash(cur_p) != body_hash(snap_p):
                cur = _drop(cur)
                reasons.append("본문이 바뀜")
        if reasons:
            _write_bytes(cur_p, b"".join(cur))
            changed.append(n)
            print("verified 정리: %s (%s)" % (n, ", ".join(reasons)), file=sys.stderr)
            print(n)
    return 0


def _top_description(path):
    """머리말 맨 위 `description:` 값(read_meta 는 metadata 아래만 읽는다). 없으면 빈 글."""
    try:
        lines = _head_lines(path)
        close = _frontmatter_span(lines)
        if close is None: return ""
        for i in range(1, close):
            m = re.match(r"^description:(.*)$", lines[i].rstrip("\r"))
            if m: return _unquote(m.group(1))
    except OSError:
        pass
    return ""


FEEDBACK_READ_MAX = 2 * 1024 * 1024
POSITIVE_REACTS = ("👍", "❤️", "🎉", "🙏")


def react_days(path):
    """앱이 남긴 반응 기록(data/state/feedback.jsonl 과 돌린 옛 파일 .1, R39)에서 지금도 달려 있는 긍정 반응의 날짜(UTC·한국 날짜) 집합.
    답마다(세션 id·답 시각) 마지막 줄만 본다(나중에 뗀 반응은 세지 않는다).
    모델이 적은 `react:<날짜>` 출처는 이 집합에 있을 때만 사용자 근거로 친다. 이 파일은 앱이 쓰지만 같은 사용자 권한의 세션도 쓸 수 있으므로
    `user:` 출처보다 강한 근거는 아니다. 사용자가 그날 실제로 반응을 단 적이 없으면 통과하지 못하게 할 뿐이다."""
    days = set()
    if not path: return days
    data = b""
    for fp in (path + ".1", path):
        try:
            with open(fp, "rb") as f: data += f.read(FEEDBACK_READ_MAX) + b"\n"
        except OSError:
            pass
    last = {}
    for raw in data.decode("utf-8", "replace").split("\n"):
        try: o = json.loads(raw)
        except Exception: continue
        if not isinstance(o, dict): continue
        last[(str(o.get("sid")), str(o.get("at")))] = o
    for o in last.values():
        if o.get("on") is not True or o.get("e") not in POSITIVE_REACTS: continue
        t = o.get("t")
        if not isinstance(t, str): continue
        try: d = datetime.datetime.fromisoformat(t.replace("Z", "+00:00"))
        except ValueError: continue
        if d.tzinfo is None: continue
        days.add(d.astimezone(datetime.timezone.utc).date().isoformat())
        days.add(d.astimezone(datetime.timezone(datetime.timedelta(hours=9))).date().isoformat())
    return days


def _has_user_evidence(meta, rdays=frozenset()):
    """상시 규칙의 근거: sources 에 사용자 본인 발화(`user:` 항목)가 있거나, 사용자가 확인했다(verified: user@),
    또는 반응 기록에 실제로 있는 날의 `react:<날짜>` 출처(R40).
    sources 에 `inbox:`(maru remember 수신함, 모델이 부를 수 있음)가 있으면 다른 근거가 함께 있어도 인정하지 않는다."""
    items = _list_items(meta.get("sources", "")) or []
    if any(it.startswith("inbox:") for it in items): return False
    if (meta.get("verified") or "").startswith("user@"): return True
    if any(it.startswith("react:") and it[6:] in rdays for it in items): return True
    return any(it.startswith("user:") for it in items)


def _set_load_scope(lines):
    """metadata 의 `  load: always` 줄을 `  load: scope` 로 바꾼 새 줄 목록. 못 찾으면 None."""
    txt = [ln.decode("utf-8", errors="replace").rstrip("\r\n") for ln in lines]
    close = _frontmatter_span(txt)
    if close is None: return None
    span = _meta_span(txt, close)
    if span is None: return None
    for k in range(span[0], span[1]):
        if _key_of(txt[k])[0] == "load":
            eol = b"\r\n" if lines[k].endswith(b"\r\n") else (b"\n" if lines[k].endswith(b"\n") else b"")
            out = list(lines)
            out[k] = b"  load: scope" + eol
            return out
    return None


# @MX:ANCHOR [mem-enforce-always] 상시 규칙(load: always) 안전장치: 사용자 발화 근거 없으면 scope 로 내리고 15개·1,500자 상한을 지킨다
# @MX:SPEC docs/specs/memory-loop.md
def cmd_enforce_always(memdir):
    """`load: always` 기억 가운데 근거가 없거나 상한을 넘는 것을 `load: scope` 로 내린다. 바꾼 파일 이름을 줄마다 낸다(사유는 stderr)."""
    cands = []
    demote = {}
    rdays = react_days(os.environ.get("MARU_FEEDBACK", ""))
    for n in _memfiles(memdir):
        p = os.path.join(memdir, n)
        if os.path.islink(p) or not os.path.isfile(p): continue
        try: meta = read_meta(p)
        except OSError: continue
        if not meta or meta.get("load") != "always": continue
        if meta.get("status") == "deprecated": demote[n] = "폐기된 기억"
        elif not _has_user_evidence(meta, rdays): demote[n] = "사용자 발화·반응 근거 없음"
        else:
            user_ok = 0 if trust(meta) == "user" else 1
            cands.append((user_ok, -os.stat(p).st_mtime, n, min(len(_top_description(p)), CORE_DESC_CHARS)))
    cands.sort()
    count = chars = 0
    for _u, _m, n, dl in cands:
        if count >= ALWAYS_MAX: demote[n] = "상시 규칙 %d개 상한" % ALWAYS_MAX
        elif chars + dl > ALWAYS_CHARS: demote[n] = "상시 규칙 %d자 상한" % ALWAYS_CHARS
        else: count += 1; chars += dl
    for n in sorted(demote):
        p = os.path.join(memdir, n)
        new = _set_load_scope(_lines(_read_bytes(p)))
        if new is None: continue
        _write_bytes(p, b"".join(new))
        print("상시 규칙 내림: %s (%s)" % (n, demote[n]), file=sys.stderr)
        print(n)
    return 0


PROMOTE_DAYS = 30
PROMOTE_MIN_Q = 3
PROMOTE_MIN_DAYS = 2
PROMOTE_PER_RUN = 3


def _set_load_always(lines):
    """metadata 의 `  load:` 줄을 `  load: always` 로 바꾸거나(없으면 metadata 끝에 더한) 새 줄 목록. 못 찾으면 None."""
    txt = [ln.decode("utf-8", errors="replace").rstrip("\r\n") for ln in lines]
    close = _frontmatter_span(txt)
    if close is None: return None
    span = _meta_span(txt, close)
    if span is None: return None
    for k in range(span[0], span[1]):
        if _key_of(txt[k])[0] == "load":
            eol = b"\r\n" if lines[k].endswith(b"\r\n") else (b"\n" if lines[k].endswith(b"\n") else b"")
            out = list(lines); out[k] = b"  load: always" + eol
            return out
    eol = b"\r\n" if lines[span[1] - 1].endswith(b"\r\n") else b"\n"
    out = list(lines); out.insert(span[1], b"  load: always" + eol)
    return out


NEED_FILE = "mem-needed.jsonl"      # mem-needed.py 가 쌓는 「이 글에 필요했던 기억」 판정
NEED_AUTO = "always-auto.txt"       # 그 판정으로 올린 상시 규칙. 순위에서 밀리면 이 목록에 있는 것만 도로 내린다
NEED_MIN_ASKS = 30                  # 판정한 글이 이보다 적으면 쓰지 않는다
NEED_TOP = 10                       # 가장 자주 필요했던 기억을 이 수까지 상시로 둔다
NEED_KEEP = 15                      # 올린 것이 이 순위 밖으로 밀리면 내린다(NEED_TOP 과 사이를 두어 날마다 오르내리지 않게)


def need_rows(path):
    """판정 줄 [{"t", "q", "f"}]. 꼴이 어긋난 줄은 건너뛴다. 파일이 없으면 빈 목록."""
    out = []
    try: f = open(path, encoding="utf-8", errors="replace")
    except OSError: return out
    with f:
        for l in f:
            try: d = json.loads(l)
            except ValueError: continue
            if isinstance(d, dict) and type(d.get("t")) in (int, float) and isinstance(d.get("q"), str) and isinstance(d.get("f"), dict): out.append(d)
    return out


def _auto_lists(state):
    """(판정으로 올린 파일 이름, 그 뒤 다른 손이 내려 다시 올리지 않을 파일 이름). 파일에서 뒤의 것은 `-이름` 줄이다."""
    try:
        with open(os.path.join(state, NEED_AUTO), encoding="utf-8", errors="replace") as f: ls = {l.strip() for l in f if l.strip()}
    except OSError:
        ls = set()
    return {l for l in ls if l[0] != "-"}, {l[1:] for l in ls if l[0] == "-"}


def auto_always(state):
    """판정으로 올린 상시 규칙 파일 이름 집합."""
    return _auto_lists(state)[0]


def _need_rank(state, now):
    """(최근 PROMOTE_DAYS 일에 판정한 글 수, [(점수, 파일, 글 수)] 점수 내림차순). 점수 = 등급 합(꼭 필요 2·도움 1). 글 PROMOTE_MIN_Q 개·PROMOTE_MIN_DAYS 일 이상만."""
    asks, rows = set(), {}
    for d in need_rows(os.path.join(state, NEED_FILE)):
        if not 0 <= now - d["t"] <= PROMOTE_DAYS * 86400 or d["q"] in asks: continue   # 같은 글을 되풀이해도 한 번만 센다
        asks.add(d["q"])
        day = datetime.datetime.fromtimestamp(d["t"], KST).date().isoformat()
        for n, g in d["f"].items():
            if g not in (1, 2): continue
            e = rows.setdefault(n, [0, 0, set()])
            e[0] += g; e[1] += 1; e[2].add(day)
    rank = [(v[0], n, v[1]) for n, v in rows.items() if v[1] >= PROMOTE_MIN_Q and len(v[2]) >= PROMOTE_MIN_DAYS]
    return len(asks), sorted(rank, key=lambda x: (-x[0], x[1]))


def _set_load(memdir, n, fn):
    """기억 파일의 load 를 fn(_set_load_always·_set_load_scope)으로 바꾼다. 바꿨으면 True."""
    p = os.path.join(memdir, n)
    new = fn(_lines(_read_bytes(p)))
    if new is None: return False
    _write_bytes(p, b"".join(new))   # 수정 시각은 지금으로 둔다: 같은 밤의 망각 정리(memuse sweep, 30일 안 고친 상시 규칙을 내림)가 방금 올린 것을 도로 내리지 않게
    return True


# @MX:NOTE 자주 필요했던(mem-needed.jsonl)·자주 쓰인(recall-feedback.jsonl) 규칙·사용자 기억을 load: always 로 올린다. 15개·1,500자 상한
# @MX:SPEC docs/specs/memory-loop.md
def cmd_promote_always(memdir, data, dry_run=False):
    """먼저 필요 판정(R53): 최근 30일 글에서 가장 자주 필요했던 feedback·user 기억 NEED_TOP 개를 상시로 올리고, 전에 이렇게 올렸으나 순위 NEED_KEEP 밖으로 밀린 것은 내린다.
    다음 쓰임 표시(R47): 「씀」이 서로 다른 질문 3개·서로 다른 날 2일 이상이고 안 씀보다 적지 않은 것을 하루 3개까지 올린다.
    올리거나 내린(--dry-run 이면 바꿀) 파일 이름을 줄마다 낸다(사유는 stderr). 자료가 없으면 조용히 0."""
    import recall
    state = os.path.join(data, "state")
    raw = recall.read_raw(os.path.join(state, recall.FEEDBACK_FILE), 1 << 20) or ""
    now = time.time()
    asks, rank = _need_rank(state, now)
    if asks < NEED_MIN_ASKS: rank = None
    if not raw and rank is None: return 0
    keymap, cur, rows = {}, {}, {}
    rdays = react_days(os.environ.get("MARU_FEEDBACK", ""))
    count = chars = 0
    always, pinned, scoped = {}, set(), set()
    for n in _memfiles(memdir):
        p = os.path.join(memdir, n)
        if os.path.islink(p) or not os.path.isfile(p): continue
        try: meta = read_meta(p)
        except OSError: continue
        if not meta or meta.get("status") == "deprecated": continue
        doc = recall.mem_doc(memdir, n, "")
        if doc: keymap[recall.content_key(doc.get("scope"), doc.get("desc", ""))] = n
        dl = min(len(_top_description(p)), CORE_DESC_CHARS)
        if meta.get("load") == "always":
            if _has_user_evidence(meta, rdays): count += 1; chars += dl; always[n] = dl
            if (meta.get("verified") or "").startswith("user@"): pinned.add(n)
        elif meta.get("type") in ("feedback", "user") and _has_user_evidence(meta, rdays):
            cur[n] = dl
            if meta.get("scope", "global") != "global": scoped.add(n)
    say = lambda what, n, why: print("상시 규칙 %s%s: %s (%s)" % (what, " 후보" if dry_run else "", n, why), file=sys.stderr)
    if rank is not None:
        auto, off = _auto_lists(state)
        off = {n for n in off | (auto - set(always)) if n in cur}   # 올린 뒤 다른 손(사용자·회고)이 내린 것은 다시 올리지 않는다. 누가 도로 상시로 바꾸면 풀린다
        auto &= set(always)
        prev = "".join(l + "\n" for l in sorted(auto) + sorted("-" + n for n in off))
        # 상시 규칙은 모든 세션에 실리므로 특정 태그·프로젝트의 기억은 후보에서 뺀다
        rank = [r for r in rank if r[1] in always or (r[1] in cur and r[1] not in scoped and r[1] not in off)]
        keep = {n for _s, n, _c in rank[:NEED_KEEP]}
        for n in sorted(auto - keep - pinned):
            if not dry_run and not _set_load(memdir, n, _set_load_scope): continue
            auto.discard(n); count -= 1; chars -= always.pop(n)
            say("내림", n, "필요 순위 %d위 밖" % NEED_KEEP); print(n)
        for score, n, c in rank[:NEED_TOP]:
            if n not in cur or count >= ALWAYS_MAX or chars + cur[n] > ALWAYS_CHARS: continue
            if not dry_run and not _set_load(memdir, n, _set_load_always): continue
            auto.add(n); count += 1; chars += cur.pop(n)
            say("올림", n, "글 %d개 가운데 %d개에 필요" % (asks, c)); print(n)
        if not dry_run:
            # .prev 는 dream.sh 가 기억 폴더를 되돌릴 때 목록도 함께 되돌리는 데 쓴다
            for name, txt in ((NEED_AUTO + ".prev", prev), (NEED_AUTO, "".join(l + "\n" for l in sorted(auto) + sorted("-" + n for n in off)))):
                tmp = os.path.join(state, name + ".tmp")
                with open(tmp, "w", encoding="utf-8") as f: f.write(txt)
                os.replace(tmp, os.path.join(state, name))
    for l in raw.split("\n")[-2000:]:
        try: d = json.loads(l)
        except ValueError: continue
        if not isinstance(d, dict) or d.get("v") not in ("used", "unused"): continue
        q, t, n = d.get("q"), d.get("t"), keymap.get(d.get("k"))
        if not (n and isinstance(q, str) and q.strip() and isinstance(t, (int, float)) and 0 <= now - t <= PROMOTE_DAYS * 86400): continue
        e = rows.setdefault(n, {"used": set(), "unused": set(), "days": set()})
        e[d["v"]].add(q)
        if d["v"] == "used": e["days"].add(datetime.datetime.fromtimestamp(t, KST).date().isoformat())
    ranked = []
    for n, dl in cur.items():
        e = rows.get(n)
        if not e or len(e["used"]) < PROMOTE_MIN_Q or len(e["days"]) < PROMOTE_MIN_DAYS or len(e["used"]) < len(e["unused"]): continue
        ranked.append((-len(e["used"]), n, dl))
    ranked.sort()
    done = 0
    for neg, n, dl in ranked:
        if done >= PROMOTE_PER_RUN or count >= ALWAYS_MAX: break
        if chars + dl > ALWAYS_CHARS: continue
        e = rows[n]
        if not dry_run and not _set_load(memdir, n, _set_load_always): continue
        count += 1; chars += dl; done += 1
        say("올림", n, "씀 %d·안 씀 %d" % (len(e["used"]), len(e["unused"])))
        print(n)
    return 0


_ITEM_RE = re.compile(r"^\s{2,}-(?:\s+(.*))?$")


# @MX:ANCHOR [mem-fold-sources] 모델이 여러 줄 목록으로 쓴 sources 를 한 줄 [a, b] 로 바꾼다(검사 앞)
# @MX:SPEC docs/specs/memory-loop.md
FOLD_KEYS = ("sources", "cues", "when", "supersedes")
HINT_KEYS = ("cues", "when")   # 검색 단서일 뿐이라 틀리면 그 키만 버려도 기억의 사실은 그대로다


def fold_sources(lines):
    """sources·cues·when·supersedes 를 차례로 접는다. 하나라도 바꿨으면 새 줄 목록, 아니면 None."""
    changed = False
    for key in FOLD_KEYS:
        new = _fold_key(lines, key)
        if new is not None: lines, changed = new, True
    return lines if changed else None


def _fold_key(lines, want):
    """바이트 줄 목록에서 metadata 의 `  <want>:` 아래 `    - 항목` 줄을 한 줄 목록으로 접는다.
    바꿨으면 새 줄 목록, 아니면 None. 항목이 비었거나 `,` `[` `]` 를 품으면 접지 않는다(check 가 거부한다).
    cues 는 낱말 안 공백을 `-` 로 바꾸고, 그래도 단서 형식(CUE_RE)이 아닌 항목은 뺀다(모델이 「문제 정의」처럼 쓴 경우)."""
    txt = [ln.decode("utf-8", errors="replace").rstrip("\r\n") for ln in lines]
    close = _frontmatter_span(txt)
    if close is None: return None
    span = _meta_span(txt, close)
    if span is None: return None
    for k in range(span[0], span[1]):
        key, val = _key_of(txt[k])
        if key != want or val.strip() != "": continue
        items, j = [], k + 1
        while j < span[1]:
            m = _ITEM_RE.match(txt[j])
            if not m: break
            items.append(_unquote(m.group(1) or "")); j += 1
        if j < span[1] and _key_of(txt[j])[0] is None: return None   # 빈 줄·주석 등으로 목록이 끊기면 접지 않는다(뒤 항목을 잃지 않게)
        if want == "cues":
            items = [c for c in (re.sub(r"\s+", "-", it.strip()) for it in items) if CUE_RE.fullmatch(c)][:CUES_MAX]
        if want == "when":   # 구절 안 쉼표·대괄호는 빈칸으로. 그래도 형식에 안 맞는 구절은 뺀다
            items = [w for w in (re.sub(r"[\s,\[\]]+", " ", it).strip() for it in items) if WHEN_RE.fullmatch(w)][:WHEN_MAX]
        if not items or any(not it or any(c in it for c in ",[]") for it in items): return None
        eol = b"\r\n" if lines[k].endswith(b"\r\n") else b"\n"
        return lines[:k] + [("  %s: [%s]" % (want, ", ".join(items))).encode("utf-8") + eol] + lines[j:]
    return None


def cmd_fold_sources(memdir):
    for n in _memfiles(memdir):
        p = os.path.join(memdir, n)
        if os.path.islink(p) or not os.path.isfile(p): continue
        new = fold_sources(_lines(_read_bytes(p)))
        if new is None: continue
        _write_bytes(p, b"".join(new))
        print(n)
    return 0


def _drop(lines):
    idx, _ = _verified_lines(lines)
    return [ln for k, ln in enumerate(lines) if k not in set(idx)]


def _restore(cur, snap):
    """cur 의 verified 줄을 snap 의 첫 verified 줄로 바꾼다(snap 에 없으면 지운다, cur 에 없으면 metadata 블록 끝에 넣는다)."""
    sidx, _ = _verified_lines(snap)
    cidx, end = _verified_lines(cur)
    if not sidx: return _drop(cur)
    line = snap[sidx[0]]
    if not line.endswith(b"\n"): line += b"\n"
    if cidx:
        out = list(cur)
        out[cidx[0]] = line
        return [ln for k, ln in enumerate(out) if k not in set(cidx[1:])]
    if end is None: return cur
    out = list(cur)
    if end > 0 and not out[end - 1].endswith(b"\n"): out[end - 1] += b"\n"
    out.insert(end, line)
    return out


def _known_bad(path):
    """실행 전부터 있던 문제 목록 파일(`이름<탭>사유` 줄)을 집합으로. 없으면 빈 집합."""
    try:
        with open(path, encoding="utf-8", errors="replace") as f: return {l.rstrip("\n") for l in f if l.strip()}
    except OSError:
        return set()


def _file_problems(memdir, n):
    try: return problems(read_meta(os.path.join(memdir, n)))
    except OSError as e: return ["읽을 수 없음(%s)" % e.strerror]


def problems(meta):
    # sources 의 사유는 첫 오류만 말하므로 값의 해시를 붙인다. 이미 틀린 파일의 sources 에 비밀값을 더해도 「전부터 있던 문제」로 넘어가지 않게
    tag = "\t" + hashlib.sha256((meta or {}).get("sources", "").encode("utf-8")).hexdigest()[:12]
    return [re.sub(r"[\t\r\n]", " ", x) + (tag if x.startswith("sources") else "") for x in check(meta)]


def cmd_check(memdir, known=None):
    """known: 실행 전부터 있던 문제 목록 파일. 거기 있는 (이름, 사유)만 봐주고 새 문제는 그대로 거부한다(R51)."""
    skip = _known_bad(known) if known else set()
    for n in _memfiles(memdir):
        for prob in _file_problems(memdir, n):
            if "%s\t%s" % (n, prob) in skip: continue
            print("%s: %s" % (n, prob.split("\t")[0])); return 1
    return 0


def cmd_problems(memdir):
    """머리말이 틀린 기억을 모두 `이름<탭>사유` 로 낸다(R51). 문제가 있어도 0."""
    for n in _memfiles(memdir):
        for prob in _file_problems(memdir, n): print("%s\t%s" % (n, prob))
    return 0


# @MX:ANCHOR [mem-trim-cues] 한 줄로 쓴 cues 가 상한을 넘거나 형식이 틀린 항목을 품으면 앞에서부터 쓸 수 있는 것만 남긴다(모델 호출 앞)
# @MX:SPEC docs/specs/memory-loop.md
def trim_cues(lines):
    """바꿨으면 새 줄 목록, 아니면 None. 남는 항목이 없거나 한 줄 목록이 아니면 건드리지 않는다."""
    txt = [ln.decode("utf-8", errors="replace").rstrip("\r\n") for ln in lines]
    close = _frontmatter_span(txt)
    span = _meta_span(txt, close) if close is not None else None
    if span is None: return None
    hits = [k for k in range(span[0], span[1]) if _key_of(txt[k])[0] == "cues"]
    if len(hits) != 1: return None
    k = hits[0]
    items = _list_items(_key_of(txt[k])[1].strip())
    if not items: return None
    keep = [c for c in (re.sub(r"\s+", "-", it.strip()) for it in items) if CUE_RE.fullmatch(c)][:CUES_MAX]
    if not keep or keep == items: return None
    eol = b"\r\n" if lines[k].endswith(b"\r\n") else b"\n"
    return lines[:k] + [("  cues: [%s]" % ", ".join(keep)).encode("utf-8") + eol] + lines[k + 1:]


def drop_bad_hints(lines, meta, known=()):
    """검색 단서 키(cues·when) 중 검사에 걸리는 것만(known 에 있는 사유는 빼고) 줄째 뺀다. 바꿨으면 새 줄 목록, 아니면 None."""
    bad = [k for k in HINT_KEYS if any(p.startswith(k + " ") and p not in known for p in check(meta))]
    if not bad: return None
    txt = [ln.decode("utf-8", errors="replace").rstrip("\r\n") for ln in lines]
    close = _frontmatter_span(txt)
    span = _meta_span(txt, close) if close is not None else None
    if span is None: return None
    drop, k = set(), span[0]
    while k < span[1]:
        if _key_of(txt[k])[0] in bad:
            drop.add(k); k += 1
            while k < span[1] and _key_of(txt[k])[0] is None: drop.add(k); k += 1   # 그 키에 딸린 줄(항목·빈 줄)까지
            continue
        k += 1
    return [ln for i, ln in enumerate(lines) if i not in drop] if drop else None


def drop_secret_sources(lines, meta, known=()):
    """sources 에서 비밀값처럼 보이는 항목만 뺀다(남는 항목이 없으면 줄째). 바꿨으면 새 줄 목록, 아니면 None."""
    if not any(p.startswith("sources 항목이 비밀값처럼 보임") and p not in known for p in problems(meta)): return None
    txt = [ln.decode("utf-8", errors="replace").rstrip("\r\n") for ln in lines]
    close = _frontmatter_span(txt)
    span = _meta_span(txt, close) if close is not None else None
    if span is None: return None
    hits = [k for k in range(span[0], span[1]) if _key_of(txt[k])[0] == "sources"]
    if len(hits) != 1: return None
    k = hits[0]
    items = _list_items(_key_of(txt[k])[1].strip()) or []
    keep = [x for x in items if not _source_secret(x)]
    if len(keep) == len(items): return None
    eol = b"\r\n" if lines[k].endswith(b"\r\n") else b"\n"
    return lines[:k] + ([("  sources: [%s]" % ", ".join(keep)).encode("utf-8") + eol] if keep else []) + lines[k + 1:]


def cmd_drop_bad_hints(memdir, known=None):
    """모델 호출 뒤: 단서 키 하나가 틀렸다고 실행 전체를 되돌리지 않게 그 키만 뺀다. 실행 전부터 있던 문제는 건드리지 않는다(R51)."""
    skip = _known_bad(known) if known else set()
    for n in _memfiles(memdir):
        p = os.path.join(memdir, n)
        if os.path.islink(p) or not os.path.isfile(p): continue
        mine = {l.partition("\t")[2] for l in skip if l.startswith(n + "\t")}
        done = False
        for fix in (drop_bad_hints, drop_secret_sources):
            new = fix(_lines(_read_bytes(p)), read_meta(p), mine)
            if new is None: continue
            _write_bytes(p, b"".join(new)); done = True
        if done: print(n)
    return 0


def cmd_trim_cues(memdir):
    for n in _memfiles(memdir):
        p = os.path.join(memdir, n)
        if os.path.islink(p) or not os.path.isfile(p): continue
        new = trim_cues(_lines(_read_bytes(p)))
        if new is None: continue
        _write_bytes(p, b"".join(new))
        print(n)
    return 0


def cmd_scan(memdir, today):
    for n in _memfiles(memdir):
        try: meta = read_meta(os.path.join(memdir, n))
        except OSError: continue
        print("%s|%s|%s|%s" % (n[:-3], freshness(meta, today), trust(meta), (meta or {}).get("stale_after", "")))
    return 0


def _kst_date(ts):
    return datetime.datetime.fromtimestamp(ts, KST).date()


def cmd_archive(memdir, today):
    td = datetime.date.fromisoformat(today)
    cands = []
    for n in _memfiles(memdir):
        p = os.path.join(memdir, n)
        if os.path.islink(p) or not os.path.isfile(p): continue
        try: meta = read_meta(p)
        except OSError: continue
        if not meta or check(meta) or meta.get("status") != "deprecated": continue
        mt = os.stat(p).st_mtime
        if (td - _kst_date(mt)).days > ARCHIVE_AFTER_DAYS: cands.append((mt, n))
    cands.sort()
    ad = os.path.join(memdir, "archive")
    if cands and (os.path.islink(ad) or (os.path.lexists(ad) and not os.path.isdir(ad))):
        print("거부: archive 가 심볼릭 링크이거나 폴더가 아님", file=sys.stderr); return 1
    mem_p = os.path.join(memdir, "MEMORY.md")
    moved = 0
    for mt, n in cands:
        if moved >= ARCHIVE_MAX: break
        slug = n[:-3]
        link = "[[%s]]" % slug
        linked = False
        for o in _memfiles(memdir):
            if o == n: continue
            try: txt = _read_bytes(os.path.join(memdir, o)).decode("utf-8", errors="replace")
            except OSError: continue
            if link in txt: linked = True; break
        if linked:
            print("보관 건너뜀(다른 기억이 가리킴): %s" % n, file=sys.stderr); continue
        os.makedirs(ad, mode=0o700, exist_ok=True)
        dst, k = os.path.join(ad, n), 1
        while os.path.lexists(dst):
            k += 1; dst = os.path.join(ad, "%s.%d.md" % (slug, k - 1))
        os.rename(os.path.join(memdir, n), dst)
        _drop_index_line(mem_p, n)
        _drop_index_line(os.path.join(memdir, "INDEX.txt"), n)
        moved += 1
        print(n)
    return 0


def _drop_index_line(mem_p, name):
    if not os.path.isfile(mem_p) or os.path.islink(mem_p): return
    lines = _lines(_read_bytes(mem_p))
    needle = ("(%s)" % name).encode()
    for i, ln in enumerate(lines):
        if needle in ln:
            del lines[i]
            # 바로 위 제목 줄 아래가 비었으면 제목 줄도 지운다
            h = i - 1
            while h >= 0 and lines[h].strip() == b"": h -= 1
            if h >= 0 and lines[h].startswith(b"## "):
                nx = i
                while nx < len(lines) and lines[nx].strip() == b"": nx += 1
                if nx >= len(lines) or lines[nx].startswith(b"#"):
                    del lines[h:i]
                    if h > 0 and h < len(lines) and lines[h - 1].strip() == b"" and lines[h].strip() == b"":
                        del lines[h]
            break
    _write_bytes(mem_p, b"".join(lines))


# ---- 기존 기억의 머리말 이전(OKF 3단계). scripts/mem-migrate-okf.sh 가 잠금·트랜잭션·검증을 맡는다 ----
# 지어내지 않는다: 옛 `source: journal …` 줄, originSessionId, 본문의 `(날짜 기준 만료 의심)` 에서 읽은 것만 옮긴다.
# generated·verified·status 는 붙이지 않고, project 기억의 기한도 붙이지 않는다(U-1 미결).
MIGRATE_MAX_SOURCES = 5
_OLD_SRC_RE = re.compile(r"journal\s+([0-9]{4}-[0-9]{2}-[0-9]{2}(?:[\s,]+[0-9]{4}-[0-9]{2}-[0-9]{2})*)", re.ASCII)
_ORIGIN_RE = re.compile(r"^[ \t]*originSessionId:[ \t]*[\"']?([0-9a-fA-F]{8})[0-9a-fA-F-]*[\"']?[ \t]*\r?$")
# `(YYYY-MM-DD 기준 만료 의심)` 와 사유가 붙은 `(YYYY-MM-DD 기준 만료 의심: 사유)` 를 잡는다. 사유는 ` (사유)` 로 남긴다.
# 사유 안의 괄호는 한 겹까지 허용한다. 앞 공백(그룹 1)은 사유를 남길 때 그대로 되살린다.
_STALE_RE = re.compile(r"([ \t]?)\([ \t]*([0-9]{4}-[0-9]{2}-[0-9]{2})[ \t]*기준 만료 의심[ \t]*(?:[:：][ \t]*((?:[^()\n]|\([^()\n]*\))*?))?[ \t]*\)")


def _stale_ok(m, ln):
    """날짜가 실제 있고, 인라인 코드(`…`) 안이 아닌 매치만 변환한다."""
    return _valid_date(m.group(2)) and ln[:m.start()].count("`") % 2 == 0


def _migrate_one(text):
    """파일 전체 텍스트(surrogateescape 로 푼 것)를 이전한다. (새 텍스트 | None, 정보 dict).
    None 이면 바꿀 것이 없거나 건너뜀이고 info['skip'] 에 이유(`nohead`·`newkeys`·`inline`)가 있을 수 있다."""
    lines = text.split("\n")
    close = _frontmatter_span(lines)
    if close is None: return None, {"skip": "nohead"}
    if any(re.match(r"^metadata:[ \t]*\S", lines[i]) for i in range(1, close)): return None, {"skip": "inline"}
    span = _meta_span(lines, close)
    if span is not None:
        prev = None  # 바로 위 2칸 키. 그 아래 더 깊게 들여쓴 줄(예: tags 의 `    - a` 블록 목록)은 그 키의 이어지는 줄로 본다.
        for k in range(span[0], span[1]):
            if not lines[k].strip(): continue
            if re.match(r"^  \S", lines[k]): prev = _key_of(lines[k])[0]; continue
            if re.match(r"^   +\S", lines[k]) and prev and prev not in NEW_KEYS: continue
            return None, {"skip": "indent"}
    # sources 말고 다른 새 키가 있으면 건너뛴다. sources 만 있으면(앞선 이전이 붙인 것) 출처 변환은 건너뛰고 만료 의심 글만 기한으로 바꾼다.
    have = {_key_of(lines[k])[0] for k in range(*span)} & set(NEW_KEYS) if span is not None else set()
    if have - {"sources"}: return None, {"skip": "newkeys"}
    eol = "\r" if lines[0].endswith("\r") else ""
    journals, drop = [], []
    if span is not None and "sources" not in have:
        for k in range(span[0], span[1]):
            key, val = _key_of(lines[k])
            if key != "source": continue
            m = _OLD_SRC_RE.fullmatch(_unquote(val.rstrip("\r")))
            dates = re.findall(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", m.group(1)) if m else []
            if dates and all(_valid_date(d) for d in dates):
                journals.extend(dates); drop.append(k)
    session = None
    for i in range(1, close):
        if "sources" in have: break
        m = _ORIGIN_RE.match(lines[i])
        if m: session = m.group(1).lower(); break
    journals = sorted(set(journals))[-MIGRATE_MAX_SOURCES:]
    srcs = ["journal:" + d for d in journals]
    if session and len(srcs) < MIGRATE_MAX_SOURCES: srcs.append("session:" + session)
    else: session = None
    stale, body = [], lines[close + 1:]
    new_body = []
    fence = None
    for ln in body:
        fm = re.match(r"^ {0,3}(`{3,}|~{3,})", ln)
        if fence is not None:
            if fm and fm.group(1)[0] == fence[0] and len(fm.group(1)) >= len(fence): fence = None
            new_body.append(ln); continue
        if fm:
            fence = fm.group(1)
            new_body.append(ln); continue
        found = [m.group(2) for m in _STALE_RE.finditer(ln) if _stale_ok(m, ln)] if "stale_after" not in have else []
        if found:
            stale.extend(found)
            new = _STALE_RE.sub(lambda m: m.group(0) if not _stale_ok(m, ln) else ("%s(%s)" % (m.group(1), m.group(3).strip()) if m.group(3) and m.group(3).strip() else ""), ln)
            if new.strip() == "" and ln.strip() != "": continue
            ln = new
        new_body.append(ln)
    stale_after = min(stale) if stale else None
    if not srcs and stale_after is None: return None, {}
    add = []
    if srcs: add.append("  sources: [%s]%s" % (", ".join(srcs), eol))
    if stale_after: add.append("  stale_after: %s%s" % (stale_after, eol))
    head = [ln for k, ln in enumerate(lines[:close]) if k not in set(drop)]
    close_new = len(head)
    span2 = _meta_span(head, close_new)
    if span2 is None:
        head = head + ["metadata:" + eol] + add
    else:
        end = span2[1]
        while end > span2[0] and head[end - 1].strip() == "": end -= 1
        head = head[:end] + add + head[end:]
    out = "\n".join(head + [lines[close]] + new_body)
    info = {"sources": srcs, "journal": bool(journals), "session": bool(session), "stale_after": stale_after,
            "source_line": bool(drop), "stale_text": bool(stale)}
    return out, info


def _type_of(text):
    lines = text.split("\n")
    close = _frontmatter_span(lines)
    if close is None: return None
    span = _meta_span(lines, close)
    if span is None: return None
    for k in range(span[0], span[1]):
        key, val = _key_of(lines[k])
        if key == "type": return _unquote(val.rstrip("\r"))
    return None


def _check_text(text):
    """새 텍스트가 memmeta check 를 통과하는지: 사유 목록. 임시 폴더에 써서 read_meta 를 그대로 쓴다."""
    import shutil
    import tempfile
    d = tempfile.mkdtemp(prefix="memmeta-mig-")
    try:
        p = os.path.join(d, "a.md")
        with open(p, "wb") as f: f.write(text.encode("utf-8", errors="surrogateescape"))
        return check(read_meta(p))
    finally:
        shutil.rmtree(d, ignore_errors=True)


def cmd_migrate(memdir, apply, today):
    files = _memfiles(memdir)
    todo, notes = [], {"journal": 0, "session": 0, "stale": 0, "newkeys": 0, "nohead": 0, "inline": 0, "indent": 0, "bad": []}
    proj = proj_over = 0
    td = datetime.date.fromisoformat(today)
    for n in files:
        p = os.path.join(memdir, n)
        if os.path.islink(p) or not os.path.isfile(p): continue
        raw = _read_bytes(p)
        text = raw.decode("utf-8", errors="surrogateescape")
        st = os.stat(p)
        if _type_of(text) == "project":
            proj += 1
            if (td - _kst_date(st.st_mtime)).days >= 30: proj_over += 1
        new, info = _migrate_one(text)
        if new is None:
            if info.get("skip") in notes: notes[info["skip"]] += 1
            continue
        probs = _check_text(new)
        if probs:
            notes["bad"].append("%s: %s" % (n, probs[0])); continue
        todo.append((n, p, new, info, st))
    for n, p, new, info, st in todo:
        notes["journal"] += 1 if info["journal"] else 0
        notes["session"] += 1 if info["session"] else 0
        notes["stale"] += 1 if info["stale_after"] else 0
    cur = "통과"
    for n in files:
        try: probs = check(read_meta(os.path.join(memdir, n)))
        except OSError as e: probs = ["읽을 수 없음(%s)" % e]
        if probs: cur = "실패 — %s: %s" % (n, probs[0]); break
    print("%s: 바꿀 파일 %d / 전체 %d" % ("적용" if apply else "미리보기", len(todo), len(files)))
    print("  sources 추가 %d (journal %d, session %d)" % (sum(1 for t in todo if t[3]["sources"]), notes["journal"], notes["session"]))
    print("  stale_after 추가 %d (만료 의심 글에서)" % notes["stale"])
    print("  건너뜀(이미 새 키 있음) %d" % notes["newkeys"])
    if notes["nohead"] or notes["inline"]:
        print("  건너뜀(머리말 없음 %d, metadata 를 한 줄로 쓴 파일 %d)" % (notes["nohead"], notes["inline"]))
    if notes["indent"]: print("  건너뜀(들여쓰기) %d" % notes["indent"])
    for b in notes["bad"]: print("검사 실패 예상: %s" % b)
    print("U-1 참고: project %d개에 수정일+30일을 붙이면 기한 지남 %d개(이번에는 붙이지 않음)" % (proj, proj_over))
    print("--- 파일별 (앞 20개)")
    for n, p, new, info, st in todo[:20]:
        parts = []
        if info["sources"]: parts.append("sources=[%s]" % ", ".join(info["sources"]))
        if info["source_line"]: parts.append("source 줄 삭제")
        if info["stale_after"]: parts.append("stale_after=%s" % info["stale_after"])
        if info["stale_text"]: parts.append("본문 만료 의심 글 삭제")
        print("%s: %s" % (n, "; ".join(parts)))
    if apply:
        for n, p, new, info, st in todo:
            _write_bytes(p, new.encode("utf-8", errors="surrogateescape"))
            os.utime(p, ns=(st.st_atime_ns, st.st_mtime_ns))
    print("지금 기억 폴더 memmeta check: %s" % cur)
    return 0


def main(argv):
    try:
        if len(argv) >= 3 and argv[1] == "migrate":
            rest = argv[3:]
            today = None
            if "--today" in rest and rest.index("--today") + 1 < len(rest): today = rest[rest.index("--today") + 1]
            return cmd_migrate(argv[2], "--apply" in rest, today or datetime.datetime.now(KST).date().isoformat())
        if len(argv) in (3, 4) and argv[1] == "check": return cmd_check(argv[2], argv[3] if len(argv) == 4 else None)
        if len(argv) == 3 and argv[1] == "problems": return cmd_problems(argv[2])
        if len(argv) == 3 and argv[1] == "trim-cues": return cmd_trim_cues(argv[2])
        if len(argv) in (3, 4) and argv[1] == "drop-bad-hints": return cmd_drop_bad_hints(argv[2], argv[3] if len(argv) == 4 else None)
        if len(argv) >= 4 and argv[1] == "strip-verified":
            return cmd_strip_verified(argv[2], argv[3], "--model" in argv[4:])
        if len(argv) == 3 and argv[1] == "fold-sources": return cmd_fold_sources(argv[2])
        if len(argv) == 3 and argv[1] == "enforce-always": return cmd_enforce_always(argv[2])
        if len(argv) in (4, 5) and argv[1] == "promote-always" and (len(argv) == 4 or argv[4] == "--dry-run"):
            return cmd_promote_always(argv[2], argv[3], len(argv) == 5)
        if len(argv) == 4 and argv[1] == "archive": return cmd_archive(argv[2], argv[3])
        if len(argv) == 4 and argv[1] == "scan": return cmd_scan(argv[2], argv[3])
    except (OSError, ValueError) as e:
        print("memmeta 오류: %s" % e, file=sys.stderr); return 2
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
