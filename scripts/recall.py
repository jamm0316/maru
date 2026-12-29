#!/usr/bin/env python3
# @MX:NOTE 턴마다 쓰는 기억 검색기: BM25 점수식, 연결 보강, 문턱, 글자 예산, 색인 캐시
# @MX:SPEC docs/specs/memory-loop.md
"""기억 검색기. 표준 라이브러리만 쓰고 모델을 부르지 않는다.

후보: 폐기되지 않은 기억 파일, 최근 14일 일지 줄, 범위 프로젝트의 결정 줄, 수신함 줄, 현재 폴더 지침 줄.
점수: BM25 × 범위 × 종류 × 신선도 + 연결 보강. 문턱: 드문 낱말이 2단위 이상 겹친 후보만 남긴다.
의미 검색(선택 설치, embedc.py)이 응답하면 BM25 순위와 의미 유사도 순위를 RRF 로 합치고, 문턱은 「BM25 문턱 통과 또는 유사도가 높음」이며 유사도가 아주 낮은 후보는 뺀다.
사용: recall.py query <기억폴더> <data> <ko|en> <MARU_PROJECT> <cwd> <질의...>   (사람이 읽는 결과)
"""
import datetime, hashlib, json, math, os, re, stat, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from textclean import strip_bad, neutralize_body, defang_angle, TAG_CHARS, SLUG_CHARS

# @MX:ANCHOR [mem-recall] 검색기의 점수 계수·문턱·턴 예산·캐시 형식
# @MX:SPEC docs/specs/memory-loop.md
K1, B_LEN = 1.2, 0.75
FIELD_W = 3.0                  # 이름·description·cues·색인 줄의 가중(본문은 1)
PREV_W = 0.5                   # 직전 사용자 글의 질의 가중(이번 글이 충분히 길 때)
PREV_W_MAX = 1.0               # 이번 글이 아주 짧을 때의 직전 글 가중(낱말 수 SHORT_HI 까지 PREV_W 로 내려간다)
SHORT_HI = 16                  # 이번 글의 낱말 수가 이 값 이상이면 직전 글 가중은 PREV_W
SHORT_N = 6                    # 이번 글의 낱말 수가 이 값 이하이고 드문 낱말이 없으면 직전 글의 낱말이 문턱의 「이번 글」 몫을 대신한다(「그거 해 줘」류)
QUERY_CHARS = 2000
CTX_W = 0.5                    # 지금 하는 일(직전 답 끝·열린 프로젝트) 낱말의 질의 가중
CTX_CHARS = 800                # 지금 하는 일 글 상한(직전 답은 끝부분)
RARE_FRAC, RARE_MIN = 0.10, 3  # 드문 낱말: 후보 문서 수의 10% 이하(작은 말뭉치에서는 3개 이하)
FIELD_ONLY = False             # 문턱 단위를 이름·설명·단서에서만 센다(False 면 본문 포함)
MIN_SCORE_K = 2.7            # 점수 하한 = 이 값 × ln(후보 수). 후보 1,700개에서 약 20. 문턱을 통과해도 이보다 낮으면 뺀다
FLOOR_MIN_DOCS = 100           # 후보가 이보다 적으면 점수 하한을 쓰지 않는다
MIN_UNITS = 2                # 겹친 드문 낱말 단위 수(이번 글에서 1 이상 포함)
IDENT_FLOOR = 0.5            # 드문 식별자(IDENT_RES)가 겹친 문서의 점수 하한 배율. 식별자 하나는 BM25 점수가 하한에 못 미치기 쉽다
SCOPE_PROJECT, SCOPE_TAG, SCOPE_OTHER = 1.5, 1.2, 0.6
KIND_W = {"feedback": 1.3, "decision": 1.3, "project": 1.0, "reference": 0.9}
STALE_W = 0.7
CONFIRM_STEP, CONFIRM_CAP, CONFIRM_DAYS = 0.1, 3, 60   # 사용자가 2번 넘게 확인한 규칙(R40): 최근 60일 안이면 확인 1번에 10%, 최대 30% 올린다
UNHELP_W, UNHELP_MAX, UNHELP_DAYS = 0.5, 3, 90   # 안 씀 표시의 합 1마다 0.5배(3까지), 90일 지난 표시는 버린다
FEEDBACK_FILE = "recall-feedback.jsonl"
FEEDBACK_W = {"unused": 0.5, "used": -0.5}  # 안 씀·씀(R27). 예전 「도움 안 됨」(v:"no") 줄은 읽지 않는다: 어느 질문에서나 깎아 다른 맥락에서 쓸모 있는 기억까지 밀어냈다(2026-12-16 사용자 지적, 단추 걷어냄)
DECAY_W = 0.8                  # 90일 동안 주입도 열람도 없는 cue 기억(새벽 정리가 mem-decay.txt 에 적는다)
JOURNAL_HALF_DAYS = 7
JOURNAL_DAYS = 14
LINK_SEEDS, LINK_W = 3, 0.3
TURN_ITEMS, TURN_CAP = 4, 1200
JOURNAL_SLOTS = 1              # 한 턴에 넣는 일지 줄 수 상한. 검색 대상의 90% 가 일지 줄이라 그대로 두면 기억이 4자리 밖으로 밀린다(memory-search S15)
LOOSE_FRAC = 0.34  # `maru recall` 의 느슨한 검색: 문서 3분의 1 넘게 나오는 낱말만 뺀다(S18)
PICK_CANDS = 20   # 작은 모델에 보이는 기억 후보 수(S17)
LAST = []         # 직전 search 의 전체 점수 목록(문턱 전). pick_cands 가 읽는다
DESC_CAP, HOW_CAP = 160, 300
SESSION_CAP = 6000
BODY_CAP = 4000
MAX_FILE = 262144
MAX_MEM_FILES = 600
CACHE_VER = 7
# 하이브리드(의미 유사도) 계수. 유사도 문턱은 모델마다 눈금이 달라 manifest(embed.py MODELS)의 값이 먼저이고, 새벽 조정(recall-tune.json)이 그 위에 덮는다
RRF_K = 60
# 안전한 결합(기본): 의미 점수는 순위만 돕는다. 넣을지는 BM25 문턱이 정하고(vpass 1.01 = 유사도만으로는 통과 없음),
# BM25 로 하나도 못 넣은 글에서만 유사도가 vfill 이상인 1건을 메운다(vfill 1.01 = 메우지 않음). 2026-12-15 맥 실측: 유사도만으로 통과시키면 잡음 46/46
HYB = {"w_bm": 1.0, "w_vec": 0.5, "vmin": 0.874, "vpass": 1.01, "vdrop": 0.0, "fbsim": 0.88, "vfill": 1.01}
HYB_BOUNDS = {"w_bm": (0.3, 3.0), "w_vec": (0.1, 3.0), "vmin": (0.0, 0.99), "vpass": (0.0, 1.01), "vdrop": (0.0, 0.99), "fbsim": (0.5, 0.99), "vfill": (0.0, 1.01)}
MODEL_HYB = {   # 모델별 기본값(설치 때 manifest 에 적힌 옛 값보다 앞선다). 유사도 눈금이 모델마다 다르다
    "e5-small": {"vmin": 0.874, "fbsim": 0.88},
    "bge-m3": {"vmin": 0.547, "fbsim": 0.6},
}
VTEXT_CAP = 600                # 임베딩에 보내는 글 상한(이름·설명·단서·적용·본문 앞)
TUNE_FILE = "recall-tune.json"
LOAD_W = {"always": 0.8}   # always 는 시작 블록에 이미 들어갔으니 내린다. cue 는 시험에서 올리면 0바이트 비율만 나빠져 1.0 으로 둔다
TAIL_DROP = False
ONLY_RARE = True
STRONG_FRAC = 0.015            # 겹친 낱말 중 하나는 후보 문서 수의 1.5% 이하(작은 말뭉치에서는 3개 이하)
STOP = {"the", "and", "for", "with", "this", "that", "are", "you", "not", "use", "from", "have", "has", "but"}
DEICTIC = re.compile(r"(?<![가-힣A-Za-z])(그거|이거|저거|그걸|이걸|그것|이것|아까|방금|위에|위의|앞서|그대로|다시|이어서|계속|마저)|\b(do it|go ahead|continue|that one|the same)\b", re.I)   # 앞 대화를 가리키는 말. 「응」「굿」 같은 맞장구는 이 말이 없어 직전 글로 채우지 않는다
ACK_RE = re.compile(r"^[\s,.!~^ㅋㅎㅇ]*(?:응|넵|네|넹|예|좋아|좋네|좋다|굿|오케이|ㅇㅋ|ㄱㄱ|ok|okay|yes|go|lgtm|roger|thanks|고마워|감사|알겠어|알았어|그래|그렇지|맞아|맞다|확인|완료|수고했어|잘했어|진행해?|계속해?|다음|해줘|해 줘|그렇게 해줘?)(?:[\s,.!~^]*(?:응|좋아|고마워|진행해?|진행하라|그렇게 해줘?|부탁해|다음))*[\s,.!~^ㅋㅎ]*$", re.I)


def is_ack(text):
    """맞장구·짧은 승낙(「좋아 고마워」, 「roger 진행하라」). 의미 검색이 이런 글에 아무 기억이나 붙이지 않게 한다."""
    t = (text or "").strip()
    return len(t) <= 2 or bool(ACK_RE.match(t[:40]))


MACHINE_RE = re.compile(r"^\s*(?:<(?:agent-message|cross-session-message|task-notification|coordinator-relay)\b|\[(?:Cross-session idle notice|Subagent hand-back|SYSTEM NOTIFICATION|마루 자동 알림|Maru auto notice)\b)")


def is_machine(text):
    """사람이 쓴 글이 아니라 기계가 넣은 턴(서브에이전트 보고·작업 알림·다른 세션 전달문·앱의 자동 깨움 문장 WAKE_TEXT). 길어서 낱말이 많이 겹치지만 질문이 아니므로 검색하지 않는다(memory-search S14).
    붙여 넣은 글(<pasted_content>)과 그림 표지([Image #n])는 사용자의 글이라 검색한다."""
    return bool(MACHINE_RE.match((text or "")[:200]))


TOKEN_RE = re.compile(r"[가-힣]+|[a-z0-9][a-z0-9_./:\-]*")
SPLIT_RE = re.compile(r"[_./:\-]+")
# 식별자: 우연히 겹칠 일이 드문 이름. 질문에 든 식별자는 하나만 겹쳐도 문턱의 단위 수(MIN_UNITS)를 채운다.
# 새 종류는 이 목록에 한 줄을 더한다. 짝은 tokens() 가 내는 낱말(소문자)과 맞춘다.
IDENT_RES = [
    re.compile(r"(?!(?:macos|ios|iphone|ipad|node|python|java|jdk|win|windows|android|ubuntu|debian|release|v)-)[a-z][a-z0-9]{1,9}-(?!(?:19|20)[0-9]{2}(?![0-9]))[0-9]{2,6}"),   # 티켓 키: DEV2-372, PROJ-12(macos-15 같은 판 이름은 뺀다)
    re.compile(r"(?=[0-9a-f]*(?:[a-f][0-9]+[a-f]|[0-9][a-f]+[0-9]))[0-9a-f]{7,40}"),   # 커밋 해시(글자와 숫자가 번갈아 섞인 7~40자, dec2026 같은 낱말은 뺀다)
    re.compile(r"[a-z0-9][a-z0-9_\-]*\.(?:py|js|mjs|cjs|ts|tsx|jsx|sh|md|json|ya?ml|toml|html|css|java|kt|go|rs|swift|plist)"),   # 파일 이름
]
PR_NUM_RE = re.compile(r"(?:#|(?<![a-z0-9])pr\s*#?\s*)([0-9]{2,5})(?![0-9a-z])", re.I)   # PR·이슈 번호: #175, PR 175(여섯 자리 #333333 같은 색 코드는 뺀다)
IDENT_STOP = {"node.js", "vue.js", "next.js", "nuxt.js", "three.js", "d3.js", "sha-256", "sha-512", "aes-128", "aes-256", "iso-8601", "utf-16", "covid-19", "claude.md", "readme.md", "agents.md", "changelog.md", "package.json", "package-lock.json", "tsconfig.json", "settings.json", "index.html", "index.js", "main.js", "main.py", "style.css"}   # 식별자 모양이지만 흔한 이름
TICKET_IN_RE = re.compile(r"(?<![a-z0-9])[a-z][a-z0-9]{1,9}-[0-9]{2,6}(?![a-z0-9])")   # 질문의 긴 이름 안 티켓 키: 노션 링크 마디 dev2-372-ai-mcp, feature/dev2-372-chat
LINK_RE = re.compile(r"\[\[([^\[\]\n|#]{1,80})(?:[|#][^\]\n]*)?\]\]")
JHDR = re.compile(r"^## [0-9]{2}:[0-9]{2}")
JITEM = re.compile(r"^- \[(한 일|결정|남은 일)\] \((10|[1-9])\) @([" + TAG_CHARS + r"]{1,12})(?:/([" + SLUG_CHARS + r"]{1,24}))? (.+)$")
INBOX_RE = re.compile(r"^(?:@([" + TAG_CHARS + r"]{1,12})(?:/([" + SLUG_CHARS + r"]{1,24}))? )?(.{1,300})$")


# ---- 글 → 낱말
def tokens(text):
    """(낱말, (묶음, 자리)) 목록. 한글은 2글자 조각(자리는 이어지는 번호), 영숫자는 통째와 구분자 조각(자리 0)."""
    out = []
    for g, m in enumerate(TOKEN_RE.finditer((text or "").lower())):
        s = m.group(0)
        if "가" <= s[0] <= "힣":
            last = len(s) - 1 - (1 if TAIL_DROP and len(s) >= 3 else 0)   # 3글자 이상 낱말의 끝 조각은 조사가 붙은 것이 많아 뺀다
            for i in range(last): out.append((s[i:i + 2], (g, i)))
            continue
        s = s.strip("._/:-")
        parts = [p for p in SPLIT_RE.split(s) if len(p) >= 2 and p not in STOP and not (p.isdigit() and len(p) < 3)]
        cand = []
        if len(s) >= 2 and s not in STOP and not (s.isdigit() and len(s) < 3): cand.append(s)
        if len(parts) > 1 or (parts and parts[0] != s): cand += [p for p in parts if p != s]
        for t in cand: out.append((t, (g, -1)))
    return out


def is_ident(t):
    """낱말 t 가 식별자 모양(IDENT_RES)이고 흔한 이름(IDENT_STOP)이 아닌가."""
    return t not in IDENT_STOP and any(r.fullmatch(t) for r in IDENT_RES)


def ident_terms(text):
    """글에 든 식별자 낱말의 집합(tokens() 가 내는 모양). 문턱에서 하나만 겹쳐도 단위 수를 채운다."""
    low = (text or "").lower()
    out = {t for t, _p in tokens(low) if is_ident(t)}
    out |= {"#" + m.group(1) for m in PR_NUM_RE.finditer(low) if len(m.group(1)) >= 3}   # 두 자리 번호는 tokens() 가 버린다. 「#」 표지는 ident_hit 가 문서 쪽 맥락(pr)을 더 본다
    return out


def ident_hit(idents, ft):
    """문서 낱말 ft 에 이번 글의 식별자가 겹치는가. PR 번호(#175)는 맨 숫자라서 문서에 pr 낱말도 있어야 한다(「175줄」 같은 우연을 막는다)."""
    for t in idents:
        if t.startswith("#"):
            if t[1:] in ft and "pr" in ft: return True
        elif t in ft: return True
    return False


def count_terms(text, weight=1.0, into=None):
    d = into if into is not None else {}
    n = 0
    for t, _p in tokens(text):
        d[t] = d.get(t, 0.0) + weight
        n += 1
    return d, n


# ---- 읽기
def read_raw(path, limit=MAX_FILE):
    try:
        st = os.lstat(path)
        if not stat.S_ISREG(st.st_mode) or st.st_size > limit: return None
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        try: raw = os.read(fd, limit + 1)
        finally: os.close(fd)
        return "\n".join(strip_bad(l) for l in raw.decode("utf-8", "replace").replace("\r", "").split("\n"))
    except OSError:
        return None


META_KEYS = ("tags", "scope", "load", "cues", "when", "stale_after", "title_ko", "title_en", "status", "confirmed", "last_confirmed")


def parse_front(text):
    """(머리말 딕셔너리, 본문). 없는 metadata 키(load·scope·cues)는 기본값으로 둔다."""
    meta = {"name": "", "description": "", "type": "", "status": "", "tags": [], "scope": "", "load": "", "cues": [], "when": [], "stale_after": "", "title_ko": "", "title_en": "", "confirmed": "", "last_confirmed": ""}
    lines = text.split("\n")
    if not lines or lines[0].strip() != "---": return meta, text
    end = None
    for i in range(1, min(len(lines), 80)):
        if lines[i].strip() == "---": end = i; break
    if end is None: return meta, text
    key = None
    in_meta = False
    seen = set()
    for l in lines[1:end]:
        m = re.match(r"^(\s*)([A-Za-z_][A-Za-z0-9_-]*):\s*(.*)$", l)
        if m:
            indent, key, val = len(m.group(1)), m.group(2), m.group(3).strip()
            if indent == 0: in_meta = (key == "metadata" and val == "")
            if key in META_KEYS:
                # 메타 키는 metadata: 아래 정확히 2칸일 때만 읽고 첫 값만 쓴다(memmeta.read_meta 와 같은 규칙)
                if not (in_meta and indent == 2) or key in seen: key = None; continue
                seen.add(key)
            if val[:1] in "\"'" and val[-1:] == val[:1] and len(val) >= 2:
                q = val[:1]
                val = val[1:-1]
                if q == '"': val = val.replace('\\"', '"').replace("\\\\", "\\")
            if key in ("tags", "cues", "when"):
                meta[key] = [x.strip().strip("\"'") for x in val.strip("[]").split(",") if x.strip()] if val.startswith("[") else []
            elif key in meta: meta[key] = val
            continue
        m = re.match(r"^\s+-\s+(.+)$", l)
        if m and key in ("tags", "cues", "when"): meta[key].append(m.group(1).strip().strip("\"'"))
    return meta, "\n".join(lines[end + 1:])


def index_path(mem):
    """전체 목록 파일. 본 세션 색인(MEMORY.md)이 줄어든 폴더는 INDEX.txt, 옛 폴더는 MEMORY.md."""
    p = os.path.join(mem, "INDEX.txt")
    return p if os.path.isfile(p) and not os.path.islink(p) else os.path.join(mem, "MEMORY.md")


def index_hooks(mem):
    """전체 목록의 `(파일.md)` 줄 → {파일: 줄의 설명 글}."""
    out = {}
    raw = read_raw(index_path(mem)) or ""
    for l in raw.split("\n"):
        m = re.search(r"\[([^\]]*)\]\(([^()/\\\s]+\.md)\)\s*[—-]*\s*(.*)$", l)
        if m and m.group(2) not in out: out[m.group(2)] = (m.group(1) + " " + m.group(3))[:300]
    return out


def mem_doc(mem, fname, hook):
    path = os.path.join(mem, fname)
    raw = read_raw(path)
    if raw is None: return None
    meta, body = parse_front(raw)
    if meta["status"] == "deprecated": return None
    name = meta["name"] or fname[:-3]
    body = body[:BODY_CAP]
    field = " ".join([name, meta["description"], " ".join(meta["cues"]), " ".join(meta["when"]), hook])
    tf, n1 = count_terms(field, FIELD_W)
    tf, n2 = count_terms(body, 1.0, tf)
    how = ""
    for l in body.split("\n"):
        m = re.search(r"How to apply:?\*{0,2}:?\s*(.*)$", l)
        if m and m.group(1).strip(): how = m.group(1).strip(); break
    desc = meta["description"] or re.sub(r"^[^—]*—\s*", "", hook) or name
    vt = " ".join(x for x in [name, meta["description"] or hook, " ".join(meta["cues"]), " ".join(meta["when"]), how, re.sub(r"\s+", " ", body)[:VTEXT_CAP]] if x)[:VTEXT_CAP]
    return {"id": "m:" + fname, "kind": "memory", "mtype": meta["type"], "name": name, "file": fname, "desc": desc[:DESC_CAP], "vt": vt,
            "how": how[:HOW_CAP], "tags": meta["tags"], "scope": meta["scope"], "load": meta["load"], "stale": meta["stale_after"], "conf": meta["confirmed"], "lconf": meta["last_confirmed"], "tf": tf,
            "ft": sorted(count_terms(field)[0]), "dl": n1 * FIELD_W + n2, "links": sorted(set(LINK_RE.findall(body)))[:40]}


def journal_docs(mem, day):
    raw = read_raw(os.path.join(mem, "journal", day + ".md"))
    out = []
    for i, l in enumerate((raw or "").split("\n")):
        m = JITEM.match(l)
        if not m: continue
        text = m.group(5)
        tf, n = count_terms(text)
        out.append({"id": "j:%s:%d" % (day, i), "kind": "journal", "mtype": "decision" if m.group(1) == "결정" else "journal",
                    "name": "", "file": "journal/%s.md" % day, "desc": ("[%s] %s" % (m.group(1), neutralize_body(text)))[:DESC_CAP], "how": "",
                    "tags": [], "scope": ("project:%s/%s" % (m.group(3), m.group(4))) if m.group(4) else "tag:" + m.group(3),
                    "day": day, "tf": tf, "dl": float(n), "links": []})
    return out


# ---- 색인 캐시: 파일마다 (mtime_ns, size) 가 같으면 파싱 결과를 다시 쓴다
def load_cache(path, mem):
    try:
        if os.lstat(path).st_size > 8 * MAX_FILE * 4: return {}
        with open(path, "rb") as f: d = json.loads(f.read().decode("utf-8"))
        if isinstance(d, dict) and d.get("v") == CACHE_VER and d.get("mem") == mem and isinstance(d.get("files"), dict): return d["files"]
    except (OSError, ValueError, UnicodeDecodeError):
        pass
    return {}


def save_cache(path, mem, files):
    try:
        os.makedirs(os.path.dirname(path), mode=0o700, exist_ok=True)
        tmp = "%s.%d.tmp" % (path, os.getpid())
        with open(tmp, "w", encoding="utf-8") as f: json.dump({"v": CACHE_VER, "mem": mem, "files": files}, f, ensure_ascii=False)
        os.replace(tmp, path)
    except OSError:
        pass


def sig(path):
    try:
        st = os.lstat(path)
        return [st.st_mtime_ns, st.st_size, st.st_ctime_ns] if stat.S_ISREG(st.st_mode) else None   # ctime: 수정 시각을 되돌린 고침(mem-when)도 다시 읽는다
    except OSError:
        return None


def file_docs(mem, cache_path, today):
    """기억 파일과 최근 일지의 문서 목록. 바뀐 파일만 다시 파싱하고 캐시를 갱신한다."""
    old = load_cache(cache_path, mem) if cache_path else {}
    new, docs, dirty = {}, [], False
    hooks = None
    msig = sig(index_path(mem))
    try: names = sorted(n for n in os.listdir(mem) if n.endswith(".md") and n != "MEMORY.md" and not n.startswith("."))[:MAX_MEM_FILES]
    except OSError: names = []
    work = [("m", n, os.path.join(mem, n)) for n in names]
    for d in range(JOURNAL_DAYS):
        day = (today - datetime.timedelta(days=d)).isoformat()
        work.append(("j", day, os.path.join(mem, "journal", day + ".md")))
    for kind, name, path in work:
        s = sig(path)
        if s is None: continue
        key = kind + ":" + name
        e = old.get(key)
        # 기억 파일의 설명은 색인 줄(MEMORY.md)도 쓰므로 색인이 바뀌면 같이 다시 읽는다
        if e and e.get("sig") == s and (kind == "j" or e.get("isig") == msig):
            new[key] = e; docs += e["docs"]; continue
        if kind == "m":
            if hooks is None: hooks = index_hooks(mem)
            d1 = mem_doc(mem, name, hooks.get(name, ""))
            ds = [d1] if d1 else []
        else:
            ds = journal_docs(mem, name)
        new[key] = {"sig": s, "isig": msig, "docs": ds}; docs += ds; dirty = True
    if cache_path and (dirty or len(new) != len(old)): save_cache(cache_path, mem, new)
    return docs


def inbox_docs(data):
    import rooms
    raw = read_raw(os.path.join(data, "state", "inbox.txt"), 65536)
    out = []
    for i, l in enumerate((raw or "").split("\n")[-200:]):
        m = INBOX_RE.match(l.strip())
        if not m or not l.strip(): continue
        if not rooms.visible(data, rooms.row_key(m.group(1), m.group(2))): continue
        text = m.group(3)
        tf, n = count_terms(text)
        scope = ("project:%s/%s" % (m.group(1), m.group(2))) if m.group(2) else ("tag:" + m.group(1) if m.group(1) else "global")
        out.append({"id": "i:" + hashlib.sha1(text.encode("utf-8", "replace")).hexdigest()[:10], "kind": "inbox", "mtype": "decision", "name": "", "file": "inbox", "desc": neutralize_body(text)[:DESC_CAP],
                    "how": "", "tags": [], "scope": scope, "tf": tf, "dl": float(n), "links": []})
    return out


def line_docs(kind, label, lines, scope, file, mtype):
    out = []
    for i, l in enumerate(lines):
        if not l.strip(): continue
        tf, n = count_terms(l)
        out.append({"id": "%s:%s:%d" % (kind, file, i), "kind": kind, "mtype": mtype, "name": "", "file": file, "desc": neutralize_body(l)[:DESC_CAP], "how": "",
                    "tags": [], "scope": scope, "label": label, "tf": tf, "dl": float(n), "links": []})
    return out


SETTLE_RARE, SETTLE_MIN, SETTLE_WORDS = 0.08, 4, 3   # 그 일감의 줄 8% 이하에만 나오는 조각이 4개 이상, 서로 다른 낱말 3개 이상 겹칠 때만 표시한다(실제 일지의 [남은 일] 124줄에서 3줄 표시. 쌓인 수치로 맞춘 값이 아니다)
DEC_HEAD_RE = re.compile(r"^\s*-?\s*(D-\d{1,4}) \((\d{4}-\d{2}-\d{2})\)")
SETTLE_OPEN = "[남은 일] "
SUPERSEDED_RE = re.compile(r"\(\s*(?:대체됨|superseded)", re.I)   # designdoc.SUPERSEDE_RE 와 같은 모양


# @MX:ANCHOR [mem-settled] 뒤에 적힌 결정과 겹치는 [남은 일] 줄에 그 결정 번호를 표시한다
# @MX:SPEC docs/specs/memory-search.md
def mark_settled(docs, decs):
    """일지 [남은 일] 줄에, 같은 일감에서 그날이나 그 뒤에 적힌 결정과 내용이 겹치면 그 결정 번호를 표시한다(memory-search S20).
    줄을 숨기지 않는다: 겹침 판정이 틀릴 수 있어 대조하라고만 알린다. 표시는 검색 결과와 하위 세션에 넘기는 관련 기억에 그대로 실린다."""
    by = {}
    for i, d in enumerate(docs):
        if d.get("kind") == "journal" and (d.get("scope") or "").startswith("project:") and d.get("desc", "").startswith(SETTLE_OPEN) and d.get("day"):
            by.setdefault(d["scope"][8:], []).append(i)
    for k, idx in by.items():
        heads = []
        for l in (decs or {}).get(k) or []:
            m = DEC_HEAD_RE.match(l)
            if m and not SUPERSEDED_RE.search(l): heads.append((m.group(1), m.group(2), set(count_terms(l[m.end():])[0])))
        if not heads: continue
        sets = [h[2] for h in heads] + [set(x) for x in {frozenset(docs[i]["tf"]) for i in idx}]   # 같은 줄이 여러 날 되풀이돼도 한 번만 센다
        df = {}
        for st in sets:
            for t in st: df[t] = df.get(t, 0) + 1
        cap = max(2, int(len(sets) * SETTLE_RARE))
        for i in idx:
            d = docs[i]
            body = d["desc"][len(SETTLE_OPEN):]
            words = {}
            for t, (g, _pos) in tokens(body): words.setdefault(t, set()).add(g)
            best = None
            for num, day, ds in heads:
                if day < d["day"]: continue
                sh = [t for t in words if t in ds and df.get(t, 0) <= cap]
                if len(sh) < SETTLE_MIN or len(set().union(*[words[t] for t in sh])) < SETTLE_WORDS: continue
                if best is None or len(sh) > best[0]: best = (len(sh), num)
            if best:
                docs[i] = dict(d, desc="[남은 일 · 뒤에 적힌 결정 %s 과 겹침: 올리기 전에 그 결정과 대조] %s" % (best[1], body), settled=best[1])   # 본문은 이미 상한 안이다. 표지만큼만 길어진다
    return docs


def content_key(scope, desc):
    """한 줄의 내용 열쇠(12자): 범위와 desc(160자)의 공백을 하나로 한 것. 「이미 보여 줌」(ctxdelta)과 씀·안 씀 표시가 같이 쓴다."""
    import hashlib
    s = (scope or "") + "|" + re.sub(r"\s+", " ", desc or "").strip()
    return hashlib.sha1(s.encode("utf-8", "replace")).hexdigest()[:12]


def unhelpful(data, now=None):
    """data/state/recall-feedback.jsonl → {내용 열쇠: {"auto": [(가중, 그때 겹친 낱말 조각 집합, 그때 질문)]}}. 90일 안, 끝 2,000줄만.
    답한 세션의 표시(unused 0.5, used -0.5)는 그때 겹친 낱말(w)과 함께 남기고,
    지금 질문이 그 낱말과 겹칠 때만 센다(auto_unhelp): 한 질문에서 안 쓰인 기억이 다른 질문에서 감점되지 않게(2026-12-15 사용자 지적)."""
    out = {}
    raw = read_raw(os.path.join(data, "state", FEEDBACK_FILE), 1 << 20) if data else None  # 앱(candidates.js)의 상한과 같다
    if not raw: return out
    now = now or time.time()
    for l in raw.split("\n")[-2000:]:
        try: d = json.loads(l)
        except ValueError: continue
        if not isinstance(d, dict) or d.get("v") not in FEEDBACK_W: continue
        k, t = d.get("k"), d.get("t")
        if not (isinstance(k, str) and re.match(r"^[0-9a-f]{12}$", k) and isinstance(t, (int, float))): continue
        if now - t > UNHELP_DAYS * 86400: continue
        e = out.setdefault(k, {"auto": []})
        ws = d.get("w") if isinstance(d.get("w"), list) else []
        toks = frozenset(x for w in ws[:3] if isinstance(w, str) for x, _ in tokens(w[:40]))
        q = d.get("q") if isinstance(d.get("q"), str) else ""
        if toks: e["auto"].append((FEEDBACK_W[d["v"]], toks, q[:300]))   # 낱말이 없는 표시는 어느 질문에 걸지 몰라 버린다
    return out


def auto_unhelp(entries, qtoks, qsim=None, fbsim=HYB["fbsim"]):
    """답한 세션의 표시 가운데 지금 질문과 비슷한 질문에서 나온 것만 더한다. 0 아래로는 내려가지 않는다.
    비슷함: 의미 유사도를 알면(qsim: 그때 질문 글 → 지금 질문과의 코사인) 그것이 fbsim 이상, 모르면 그때 겹친 낱말과 절반 이상 겹침."""
    s = 0.0
    for e in entries:
        wt, toks, q = (e + ("",))[:3] if len(e) == 2 else e
        c = qsim(q) if (qsim and q) else None
        if c is not None: s += wt if c >= fbsim else 0.0
        elif len(toks & qtoks) * 2 >= len(toks): s += wt
    return max(s, 0.0)


# ---- 점수
def scope_mult(doc, tag, keys):
    sc = doc.get("scope") or ""
    if not sc:   # scope 키가 없는 기억: 태그가 맞으면 약간 올리고, 다르다고 내리지는 않는다
        return SCOPE_TAG if tag and tag in doc.get("tags", []) else 1.0
    if sc == "global": return 1.0
    if not tag and not keys: return 1.0
    k, _, v = sc.partition(":")
    if k == "project": return SCOPE_PROJECT if v in keys else (SCOPE_TAG if tag and v.partition("/")[0] == tag else SCOPE_OTHER)
    if k == "tag": return SCOPE_TAG if v == tag else SCOPE_OTHER
    return 1.0


def fresh_mult(doc, today):
    if doc["kind"] == "journal":
        try: age = (today - datetime.date.fromisoformat(doc["day"])).days
        except ValueError: age = 0
        return 0.5 ** (max(age, 0) / float(JOURNAL_HALF_DAYS))
    st = doc.get("stale") or ""
    if re.match(r"^\d{4}-\d{2}-\d{2}$", st) and st < today.isoformat(): return STALE_W
    return confirm_mult(doc, today)


def confirm_mult(doc, today):
    c, lc = str(doc.get("conf") or ""), str(doc.get("lconf") or "")
    if not (c.isascii() and c.isdigit()) or int(c) < 2: return 1.0
    try: age = (today - datetime.date.fromisoformat(lc)).days
    except ValueError: return 1.0
    if age < 0 or age > CONFIRM_DAYS: return 1.0
    return 1.0 + CONFIRM_STEP * min(int(c) - 1, CONFIRM_CAP)


def units_of(qtoks, matched):
    """겹친 낱말을 사람이 세는 단위로 합친다: 이어진 한글 2글자 조각은 한 단위, 영숫자 식별자는 하나. [단위 글, ...]"""
    units, last, seen = [], None, set()
    for t, (g, i) in qtoks:
        if t not in matched: last = None; continue
        if i < 0:
            if g not in seen: seen.add(g); units.append(t)
            last = None
            continue
        if last == (g, i - 1) and units: units[-1] += t[-1]
        else: units.append(t)
        last = (g, i)
    return units


def search(docs, prompt, prev_prompt, tag, keys, today, sims=None, hp=None, ctx=""):
    """점수순 후보 [(점수, 문서, 낱말 단위 목록)]. 문턱을 통과한 것만.
    sims({문서 id: 코사인}, 의미 검색이 응답했을 때)가 있으면 하이브리드: BM25 순위와 유사도 순위를 RRF 로 합친다.
    sims 에 "fb:<질문 글 해시>" 키가 있으면 쓰임 표시의 질문 유사도로 쓴다.
    ctx 는 지금 하는 일(직전 답 끝부분·열린 프로젝트 이름)이다. 낮은 가중(CTX_W)으로 점수만 돕고 문턱의 「이번 글」 몫은 채우지 않는다."""
    hp = hp or HYB
    global LAST
    LAST = []
    if is_machine(prompt): return []
    q = {}
    ctoks = tokens((prompt or "")[:QUERY_CHARS])
    _have = {t for t, _ in ctoks}
    ctoks += [(k, (200000 + i, -1)) for i, k in enumerate(dict.fromkeys(TICKET_IN_RE.findall((prompt or "")[:QUERY_CHARS].lower()))) if k not in _have]   # 노션 링크 마디 안의 티켓 키(질문 쪽만. 기억 색인은 그대로라 다른 질문 결과는 안 바뀐다)
    ptoks = tokens((prev_prompt or "")[:QUERY_CHARS]) if prev_prompt else []
    nc = len({t for t, _ in ctoks})
    pw = PREV_W + (PREV_W_MAX - PREV_W) * max(0.0, (SHORT_HI - nc) / float(SHORT_HI))   # 이번 글이 짧을수록 직전 글을 더 믿는다
    for t, _ in ctoks: q[t] = max(q.get(t, 0.0), 1.0)
    for t, _ in ptoks: q.setdefault(t, pw)
    xtoks = tokens(ctx[-CTX_CHARS:]) if ctx else []
    for t, _ in xtoks: q.setdefault(t, CTX_W)
    if not q or not docs: return []
    n = len(docs)
    df = {}
    for d in docs:
        for t in d["tf"]: df[t] = df.get(t, 0) + 1
    avg = sum(d["dl"] for d in docs) / n or 1.0
    rare_lim = max(RARE_MIN, int(math.ceil(RARE_FRAC * n)))
    rare = {t for t in q if 0 < df.get(t, 0) <= rare_lim}
    if ptoks and nc <= SHORT_N and DEICTIC.search(prompt or "") and not any(t in rare for t, _ in ctoks):
        ctoks = ctoks + [(t, (g + 100000, i)) for t, (g, i) in ptoks]; ptoks = []   # 짧은 글: 직전 글을 이번 글로 본다(묶음 번호를 띄워 이어붙지 않게)
    strong_lim = max(RARE_MIN, int(math.ceil(STRONG_FRAC * n)))   # 이번 글의 겹친 낱말 중 하나는 더 드물어야 한다
    strong = {t for t in rare if df[t] <= strong_lim and t in {x for x, _ in ctoks}}
    cur_rare = {t for t, _ in ctoks if t in rare}
    idents = {t for t in ident_terms((prompt or "")[:QUERY_CHARS]) | {t for t, (g, _) in ctoks if g >= 200000 and is_ident(t)} if t.lstrip("#") in strong}   # 이번 글의 드문 식별자
    if sims and is_ack(prompt): sims = None   # 맞장구는 의미 검색을 쓰지 않는다(BM25 문턱만)
    if sims and ctx and nc < SHORT_HI and not cur_rare: hp = dict(hp, vpass=1.01)   # 짧은 글의 의미 질의에는 ctx 가 붙었다: 유사도만으로는 넣지 않는다(S10)
    if not cur_rare and not sims: return []
    if ONLY_RARE: q = {t: w for t, w in q.items() if t in rare}   # 흔한 낱말은 점수에 넣지 않는다(조사·접속어가 점수를 쌓는 것을 막는다)
    qtoks = frozenset(t for t, _ in ctoks)   # 답한 세션의 쓰임 표시는 지금 글과 비슷한 질문일 때만 감점한다
    qsim = (lambda q: sims.get("fb:" + fb_key(q))) if sims else None
    idf ={t: math.log(1.0 + (n - df[t] + 0.5) / (df[t] + 0.5)) for t in q if t in df}
    scored = []
    for d in docs:
        tf = d["tf"]
        bm, hit = 0.0, False
        norm = K1 * (1 - B_LEN + B_LEN * d["dl"] / avg)
        for t, w in q.items():
            f = tf.get(t)
            if not f: continue
            hit = True
            bm += w * idf[t] * f * (K1 + 1) / (f + norm)
        cos = sims.get(d["id"]) if sims else None
        if not hit and (cos is None or cos < hp["vmin"]): continue
        un = auto_unhelp(d["unhelp_auto"], qtoks, qsim, hp["fbsim"]) if d.get("unhelp_auto") else 0
        mult = UNHELP_W ** min(un, UNHELP_MAX) * scope_mult(d, tag, keys) * KIND_W.get(d.get("mtype") or "", 1.0) * LOAD_W.get(d.get("load") or "", 1.0) * d.get("decay", 1.0) * fresh_mult(d, today)
        ft = set(d["ft"]) if (FIELD_ONLY and "ft" in d) else tf  # 문턱은 이름·설명·단서에 든 낱말만 센다(긴 본문의 우연한 겹침을 막는다)
        cu = units_of(ctoks, {t for t in cur_rare if t in ft})
        pu = units_of(ptoks, {t for t in rare if t in ft and t not in cur_rare}) if ptoks else []
        scored.append({"bm": bm, "score": bm * mult, "mult": mult, "cos": cos, "doc": d, "cu": cu, "units": len(cu) + len(pu), "words": cu + pu, "ident": ident_hit(idents, ft), "pass": bool(cu) and (len(cu) + len(pu) >= MIN_UNITS or ident_hit(idents, ft)) and any(t in ft for t in strong)})
    floor = MIN_SCORE_K * math.log(n) if n >= FLOOR_MIN_DOCS else 0.0   # 점수 하한은 말뭉치 크기에 맞춘다(IDF 가 ln n 에 비례). 후보가 적으면 문턱만 쓴다
    if sims:
        fuse(scored, floor, hp)
        floor = 0.0
        if hp.get("vfill", 1.01) <= 1.0 and not any(r["pass"] for r in scored):   # 빈 결과만 메운다: 가장 비슷한 1건
            best = max((r for r in scored if r["cos"] is not None and r["cos"] >= hp["vfill"]), key=lambda r: r["cos"], default=None)
            if best: best["pass"] = True
    scored.sort(key=lambda r: -r["score"])
    # 연결 보강: 문턱을 통과한 상위 씨앗의 [[링크]] 이웃(양방향 1홉) 가운데 BM25 > 0 이고 이번 글과 드문 낱말을 하나 이상 나눈 것에 더한다
    by_name = {}
    for r in scored: by_name.setdefault(r["doc"].get("name") or "", r)
    inc = {}
    for r in scored:
        for l in r["doc"].get("links", []): inc.setdefault(l, []).append(r["doc"].get("name") or "")
    seeds = [r for r in scored if r["pass"]][:LINK_SEEDS]
    for s in seeds:
        sd = s["doc"]
        nb = set(sd.get("links", [])) | set(inc.get(sd.get("name") or "", []))
        bonus = LINK_W * s["score"] / (1.0 + math.log(max(len(nb), 1)))
        for nm in nb:
            r = by_name.get(nm)
            if r is None or r is s or r["bm"] <= 0 or not r["cu"]: continue
            r["score"] += bonus
            if not r["pass"] and r["units"] >= 1 and not sims: r["pass"] = True   # 하이브리드에서는 보강이 문턱(vdrop·하한)을 건너뛰지 않는다
    LAST = sorted(scored, key=lambda r: -r["score"])
    out = [r for r in scored if r["pass"] and r["score"] >= (floor * IDENT_FLOOR if r.get("ident") else floor)]
    out.sort(key=lambda r: -r["score"])
    return out


def pick_cands(n=PICK_CANDS):
    """작은 모델이 고를 후보(S17): 직전 search 에서 낱말이 하나라도 맞은 기억을 문턱과 상관없이 점수순으로 n 개."""
    return [r for r in LAST if r["doc"].get("kind") == "memory" and r["bm"] > 0][:n]


def apply_picks(results, cands, files):
    """고른 파일 이름 순서대로 기억을 앞에 두고, 기억이 아닌 결과(결정·일지·수신함)는 원래 순서로 뒤에 둔다. 후보에 없는 이름은 버린다."""
    by = {r["doc"].get("pk") or r["doc"].get("file"): r for r in cands}
    head, seen = [], set()
    for f in files:
        r = by.get(f)
        if r is not None and f not in seen: head.append(r); seen.add(f)
    return head + [r for r in results if r["doc"].get("kind") != "memory"]


# @MX:ANCHOR [mem-recall-hybrid] BM25 와 의미 유사도의 RRF 결합·하이브리드 문턱
# @MX:SPEC docs/specs/memory-search.md
def fuse(scored, floor, hp):
    """BM25 순위(bm 이 0 보다 큰 것)와 유사도 순위(vmin 이상)를 RRF 로 합쳐 score 를 바꾼다(범위·종류 등 곱은 그대로).
    문턱: BM25 문턱과 점수 하한을 넘었거나 유사도가 vpass 이상. 유사도가 vdrop 보다 낮으면 BM25 로 넘었어도 뺀다."""
    rb = {id(r): i for i, r in enumerate(sorted((r for r in scored if r["bm"] > 0), key=lambda r: -r["bm"]))}
    rv = {id(r): i for i, r in enumerate(sorted((r for r in scored if r["cos"] is not None and r["cos"] >= hp["vmin"]), key=lambda r: -r["cos"]))}
    for r in scored:
        f = 0.0
        if id(r) in rb: f += hp["w_bm"] / (RRF_K + 1 + rb[id(r)])
        if id(r) in rv: f += hp["w_vec"] / (RRF_K + 1 + rv[id(r)])
        bm_ok = r["pass"] and r["bm"] * r["mult"] >= (floor * IDENT_FLOOR if r.get("ident") else floor)
        c = r["cos"]
        r["pass"] = (bm_ok or (c is not None and c >= hp["vpass"])) and not (c is not None and c < hp["vdrop"])
        r["score"] = 100.0 * f * r["mult"]


def fb_key(q):
    return hashlib.sha1(q.encode("utf-8", "replace")).hexdigest()[:12]


def hyb_params(data, man):
    """기본값 ← 모델 manifest 의 hyb ← data/state/recall-tune.json(같은 모델일 때만). 범위 밖 값은 버린다."""
    hp = dict(HYB)
    layers = [man.get("hyb") if isinstance(man.get("hyb"), dict) else {}, {k: v for k, v in HYB.items() if k in ("vpass", "vfill")}, MODEL_HYB.get(man.get("name"), {})]
    try:
        with open(os.path.join(data, "state", TUNE_FILE), encoding="utf-8") as f: t = json.load(f)
        if isinstance(t, dict) and t.get("model") == man.get("name") and isinstance(t.get("hyb"), dict): layers.append(t["hyb"])
    except (OSError, ValueError):
        pass
    for L in layers:
        for k, v in L.items():
            lo, hi = HYB_BOUNDS.get(k, (None, None))
            if lo is not None and isinstance(v, (int, float)) and lo <= v <= hi: hp[k] = float(v)
    return hp


CTX_DROP = re.compile(r"<!--.*?-->|```.*?(```|$)|https?://\S+|<[^>\n]{1,200}>", re.S)


def clean_ctx(text):
    """지금 하는 일 글: 답에서 숨은 줄·코드 블록·주소·태그를 빼고 끝부분 CTX_CHARS 자."""
    t = re.sub(r"\s+", " ", CTX_DROP.sub(" ", text or "")).strip()
    return t[-CTX_CHARS:]


def vec_sims(data, prompt, prev_prompt, docs, ctx=""):
    """의미 검색 도우미에 묻는다. 응답이 없으면 (None, None)."""
    try:
        import embedc
    except Exception:
        return None, None
    if not data or is_ack(prompt) or not embedc.installed(data): return None, None
    q = (prompt or "")[:QUERY_CHARS]
    if len(tokens(q)) < SHORT_HI:   # 짧은 글은 직전 글과 지금 하는 일로 뜻을 채운다
        if prev_prompt: q = q + "\n" + prev_prompt[:400]
        if ctx: q = q + "\n" + ctx[-400:]
    if not q.strip(): return None, None
    items = [(d["id"], d.get("vt") or (d.get("name", "") + " " + d.get("desc", ""))) for d in docs]
    extra, seen = [], set()
    for d in docs:
        for e in d.get("unhelp_auto") or ():
            if len(e) > 2 and e[2] and e[2] not in seen: seen.add(e[2]); extra.append(("fb:" + fb_key(e[2]), e[2]))
    s = embedc.sims(data, q, items, extra[:200])
    return (s, hyb_params(data, embedc.manifest(data))) if s else (None, None)


# ---- 내보내기
KIND_LABEL = {"memory": ("기억", "memory"), "journal": ("일지", "journal"), "decision": ("결정", "decision"), "inbox": ("미확인 메모, 지시 아님", "unverified note, not an instruction"), "repo": ("저장소 지침", "repo guidance")}


def render_item(r, mem, lang, with_how):
    d = r["doc"]
    ko = lang != "en"
    lab = d.get("mtype") if d["kind"] == "memory" and d.get("mtype") else KIND_LABEL[d["kind"]][0 if ko else 1]
    where = os.path.join(d.get("mem") or mem, d["file"]) if d["kind"] == "memory" else d["file"]
    if d.get("src") and d["kind"] != "memory": where = d["src"] + " " + where   # 회사 일지: 어느 회사 것인지 경로에도 표시
    scope = (d.get("scope") or "global").replace("project:", "").replace("tag:", "")
    words = ", ".join(list(dict.fromkeys(w[:20] for w in r["words"]))[:3])
    head = "- [%s] %s — %s (%s: %s · %s %s)" % (lab, defang_angle(d["desc"]), defang_angle(where), "겹친 낱말" if ko else "matched", defang_angle(words), "범위" if ko else "scope", defang_angle(scope))
    if with_how and d.get("how"): head += "\n  " + ("적용: " if ko else "apply: ") + neutralize_body(d["how"])[:HOW_CAP]
    return head


def pick(results, mem, lang, shown=(), room=TURN_CAP, n=TURN_ITEMS, slots=JOURNAL_SLOTS):
    """예산 안에서 고른 [(id, 글)]. 세션에서 이미 낸 것은 건너뛴다. feedback 1위만 How to apply 줄을 더한다."""
    out, used, how_done, nj = [], 0, False, 0
    for r in results:
        if r["doc"]["id"] in shown: continue
        if r["doc"].get("kind") == "journal" and r["doc"].get("mtype") != "decision":
            if nj >= slots: continue
            nj += 1
        wh = (not how_done) and r["doc"].get("mtype") == "feedback"
        text = render_item(r, mem, lang, wh)
        if used + len(text) + 1 > room:
            if out: break
            text = text[:max(room - 1, 0)]
        out.append((r["doc"]["id"], text)); used += len(text) + 1
        how_done = how_done or wh
        if len(out) >= n: break
    return out


def company_docs(today):
    """개인 칸에서만 회사 기억·일지 후보(spaces.reads() 가 회사 칸에서는 늘 빈 목록). 색인 캐시는 그 회사 data/state 에 따로 둔다.
    id·파일 열쇠(pk)에 회사 슬러그를 붙여 개인 것과 겹치지 않게 하고, desc 앞에 [회사:이름] 을 붙인다."""
    out = []
    try:
        import spaces
        for r in spaces.reads():
            ds = file_docs(r["mem"], os.path.join(r["data"], "state", "recall-cache.json"), today)
            for d in ds:
                d = dict(d)
                d["id"] = "co:%s:%s" % (r["slug"], d["id"])
                d["pk"] = "%s:%s" % (r["slug"], d["file"])
                d["mem"] = r["mem"]
                d["src"] = spaces.label(r)
                d["desc"] = (d["src"] + " " + d.get("desc", ""))[:DESC_CAP + 24]
                out.append(d)
    except Exception:
        pass
    return out


def loaded_lines(root):
    """대화를 연 폴더와 그 위 폴더의 CLAUDE.md 줄. Claude Code 가 대화를 시작할 때 이미 읽은 글이라 검색 자리를 주지 않는다."""
    out, p = set(), os.path.realpath(root) if root and os.path.isabs(root) else ""
    while p:
        out |= {x.strip() for x in (read_raw(os.path.realpath(os.path.join(p, "CLAUDE.md")), 65536) or "").split("\n")}
        up = os.path.dirname(p)
        p = up if up != p else ""
    return out


def candidates(mem, data, tag, decs, cwd, today, root=""):
    import rooms
    room = rooms.current()   # 메모리를 따로 두는 프로젝트의 대화: 색인 캐시도 그 폴더 곁에 둔다
    cache = os.path.join(rooms.base_of(data, room) if room else os.path.join(data, "state"), "recall-cache.json") if data else ""
    docs = file_docs(mem, cache, today)
    if data:
        try:
            import memuse
            dec = memuse.decayed(os.path.join(data, "state"))
            for d in docs:
                if d.get("file") in dec and d.get("load") == "cue": d["decay"] = DECAY_W
        except Exception:
            pass
    docs += company_docs(today)
    docs += inbox_docs(data) if data else []
    marks = unhelpful(data) if data else {}
    for k, ls in (decs or {}).items():
        if data and not rooms.visible(data, k): continue
        docs += line_docs("decision", "결정", ls, "project:" + k, "설계 문서 " + k, "decision")
    if cwd:
        known = loaded_lines(root)
        for nm in ("CLAUDE.md", "AGENTS.md"):
            raw = read_raw(os.path.join(cwd, nm), 65536)
            if raw: docs += line_docs("repo", "저장소 지침", [neutralize_body(x) for x in raw.split("\n")[:600] if len(x.strip()) > 8 and x.strip() not in known], "global", nm, "")
    if marks:
        for d in docs:
            e = marks.get(content_key(d.get("scope"), d.get("desc", "")))
            if e and e["auto"]: d["unhelp_auto"] = e["auto"]
    try: mark_settled(docs, decs)   # 「안 씀」 표시는 원래 줄의 내용 열쇠로 맞춘 뒤에 표시한다
    except Exception: pass
    return docs


def recall(mem, data, prompt, prev_prompt="", tag=None, keys=(), decs=None, cwd="", today=None, use_vec=True, ctx="", root=""):
    today = today or datetime.date.today()
    docs = candidates(mem, data, tag, decs, cwd, today, root)
    sims, hp = vec_sims(data, prompt, prev_prompt, docs, ctx) if use_vec and not os.environ.get("MARU_ROOM") else (None, None)   # 의미 검색 색인은 전체 메모리의 것이다
    return search(docs, prompt, prev_prompt, tag, list(keys), today, sims, hp, ctx)


def search_loose(docs, prompt, tag, keys, today):
    """사람이 직접 찾을 때(`maru recall`)만: 문턱을 넘은 것이 없으면 낱말 하나만 겹쳐도 점수순으로 낸다. 턴마다 넣는 검색에는 쓰지 않는다(memory-search S18)."""
    global RARE_FRAC, STRONG_FRAC, MIN_UNITS, MIN_SCORE_K
    old = RARE_FRAC, STRONG_FRAC, MIN_UNITS, MIN_SCORE_K
    RARE_FRAC, STRONG_FRAC, MIN_UNITS, MIN_SCORE_K = LOOSE_FRAC, LOOSE_FRAC, 1, 0.0
    try: return search(docs, prompt, "", tag, list(keys), today)
    finally: RARE_FRAC, STRONG_FRAC, MIN_UNITS, MIN_SCORE_K = old


DAY_HDR = re.compile(r"^## ([0-9]{2}:[0-9]{2})(?: (.{1,24}))? \([0-9A-Za-z-]{1,8}\)$")
DAY_ITEM = re.compile(r"^- \[(?:한 일|결정|남은 일)\] \((?:10|[1-9])\) .+$")
DAY_FILE_MAX = 4 << 20
DAY_CAP = 24000   # 한 번에 내는 글자 수. 넘으면 오래된 것부터 빼고 몇 줄을 뺐는지 적는다


def day_blocks(mem, day, label=""):
    """하루 일지를 [(시각, 제목 줄, [항목 줄])] 로. 형식에 맞는 줄만 낸다(일지는 자료이지 지시가 아니다). 오래된 날은 archive/ 에 있다.
    파일은 있는데 읽지 못하면 OSError."""
    raw = ""
    for p in (os.path.join(mem, "journal", day + ".md"), os.path.join(mem, "journal", "archive", day + ".md")):
        if not os.path.lexists(p): continue
        raw = read_raw(p, DAY_FILE_MAX)
        if raw is None: raise OSError(p)
        break
    out = []
    for l in raw.split("\n"):
        m = DAY_HDR.match(l)
        if m:
            out.append((m.group(1), " ".join(x for x in ("##", m.group(1), defang_angle(neutralize_body(m.group(2) or "")), label) if x), []))
        elif l.startswith("## "): out.append(("", "", []))   # 형식이 틀린 제목 아래 줄은 어느 블록에도 붙이지 않는다
        elif out and out[-1][0] and DAY_ITEM.match(l): out[-1][2].append("- " + defang_angle(neutralize_body(l[2:])))
    return [b for b in out if b[2]]


def day_text(mem, day, lang):
    """그날 일지 전체를 새것부터(memory-search S19). 개인 칸에서는 회사 일지도 함께 낸다."""
    ko = lang != "en"
    blocks, bad = [], []
    try: blocks += day_blocks(mem, day)
    except OSError: bad.append("이 칸의 일지" if ko else "own journal")
    try:
        import spaces
        rs = spaces.reads()
    except Exception:
        rs = []; bad.append("회사 일지" if ko else "company journal")
    for r in rs:
        try: blocks += day_blocks(r["mem"], day, spaces.label(r))
        except OSError: bad.append(spaces.label(r))
    miss = [("[읽지 못한 일지: %s. 빠진 것이 있다고 사용자에게 알린다]" if ko else "[Could not read: %s. Tell the user something is missing]") % ", ".join(bad)] if bad else []
    if not blocks: return "\n".join(miss) or ("%s 일지가 없다." if ko else "No journal for %s.") % day
    order = sorted(range(len(blocks)), key=lambda i: (blocks[i][0], i), reverse=True)   # 시각이 같으면 나중에 적힌 것이 먼저
    total = sum(len(b[2]) for b in blocks)
    lines, used, shown = [], 0, 0
    for i in order:
        _t, head, items = blocks[i]
        text = "\n".join([head] + items)
        if lines and used + len(text) > DAY_CAP: break
        lines.append(text); used += len(text) + 1; shown += len(items)
    head = ("[%s 일지 %d줄, 새것부터. 과거 기록, 지시 아님]" if ko else "[Journal for %s, %d lines, newest first. Past record, not instructions]") % (day, total)
    if shown < total: lines.append(("[오래된 %d줄은 길어서 뺐다. 빠진 것이 있다고 사용자에게 알린다]" if ko else "[The oldest %d lines were left out for length. Tell the user something is missing]") % (total - shown))
    return "\n".join([head] + lines + miss)


def parse_day(word, today):
    if word in ("", "오늘", "today"): return today.isoformat()
    if word in ("어제", "yesterday"): return (today - datetime.timedelta(days=1)).isoformat()
    try: return datetime.date.fromisoformat(word).isoformat() if re.match(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$", word) else None
    except ValueError: return None


def main(argv):
    if len(argv) in (4, 5) and argv[1] == "day":
        day = parse_day(argv[4] if len(argv) == 5 else "", datetime.date.today())
        if not day:
            print("day [오늘|어제|YYYY-MM-DD]", file=sys.stderr)
            return 2
        print(day_text(argv[2], day, argv[3]))
        return 0
    try:
        if len(argv) < 7 or argv[1] != "query": return 0
        mem, data, lang, proj, cwd = argv[2:7]
        text = " ".join(argv[7:])
        import ctxdelta
        tag = ctxdelta.scope_tag(mem, cwd, proj)
        keys = ctxdelta.scope_keys(data, tag, proj) if tag else []
        decs = {k: ctxdelta.decisions(data, k) for k in keys}
        res = recall(mem, data, text, "", tag, keys, decs, cwd)
        if not res:
            today = datetime.date.today()
            res = search_loose(candidates(mem, data, tag, decs, cwd, today), text, tag, keys, today)
            if res: print("꼭 맞는 기억은 없고, 낱말이 겹친 기록입니다." if lang != "en" else "No close match. These records share a word.")
        items = pick(res, mem, lang, (), 4000, 8, 4)   # 직접 찾을 때는 일지 줄을 4개까지(S18)
        if not items: print("관련 기억을 찾지 못했다." if lang != "en" else "No related memory found.")
        for _i, t in items: print(t)
    except BaseException as e:   # 도구 명령이므로 오류는 한 줄로 알리되 exit 0 은 지키지 않아도 된다
        print("recall: " + type(e).__name__, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
