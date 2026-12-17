#!/bin/bash
# @MX:NOTE AskUserQuestion 질문을 앱 읽기 화면에서 답하게 하는 PreToolUse 훅
# @MX:SPEC docs/specs/ask-hook.md
# Claude Code PreToolUse 훅(matcher AskUserQuestion): 마루 앱 읽기 화면에서 AskUserQuestion 질문에 답하게 한다. 설계: docs/plans/ask-hook.md (약속 v2)
#   앱이 받을 수 있는 세션이면 질문을 data/state/app/<session_id>.ask.json 에 쓰고, 앱이 쓰는 <session_id>.ask.ans.json 을 기다린다.
#   답이 검증(서명 포함)을 통과하면 permissionDecision "allow" 와 updatedInput(받은 tool_input 의 모든 필드 + answers)을 JSON 한 줄로 표준출력에 쓴다. Claude Code 는 터미널 선택 창을 건너뛰고 그 답으로 도구를 끝낸다.
#   그 밖의 모든 경우(앱이 없음·시간 초과·검증 실패·서명 틀림·오류·신호)에는 아무것도 쓰지 않고 0 으로 끝낸다. 그러면 Claude Code 가 평소처럼 터미널 선택 창을 띄운다.
#   파일 이름의 <session_id> 는 훅 입력 JSON 의 session_id 다(영문·숫자·- 만, 8~64자. talk-log.sh 와 같은 검사).
#   <session_id>.askon : 앱이 두는 빈 일반 파일(읽기 화면이 켜져 있고 앱이 살아 있다는 표시). 앱이 10초마다 mtime 을 갱신한다. 훅은 일반 파일이고 mtime 이 30초 안일 때만 "앱이 받는다"고 본다.
#   <session_id>.ask.json : 훅이 쓴다(모드 600, 임시 파일에 쓴 뒤 hard link 로 놓는다: 이미 있으면 덮어쓰지 않고 물러난다).
#     {"v":2,"id":"<tool_use_id>","pid":<이 훅 프로세스의 pid>,"at":<epoch 초>,"until":<epoch 초: 이때까지 기다린다>,"questions":[…tool_input.questions 그대로…]}
#   <session_id>.ask.ans.json : 앱이 쓴다. {"v":2,"id":"<같은 id>","action":"answer"|"terminal","answers":{"<question 글>":"<값>"},"sig":"<16진수 소문자>"}
#   서명: 앱이 시작할 때 만든 RSA-2048 키의 공개 모듈러스 n 이 환경변수 MARU_ASK_PUB(16진수 소문자 512자)로 온다(e=65537). 서명은 RSASSA-PKCS1-v1_5 + SHA-256.
#     서명하는 글 M = "maru-ask-v2", id, action, 그리고 요청의 질문 순서대로 "<question UTF-8 hex>:<답 UTF-8 hex>" 한 줄씩을 \n 으로 이은 것(끝 줄바꿈 없음; terminal 이면 세 줄).
#     훅은 pow(sig, 65537, n) 을 기대 바이트열과 통째로 비교한다(파싱하지 않는다). MARU_ASK_PUB 가 없거나 틀리면 요청을 쓰기 전에 끝낸다. 서명 없는 답은 받지 않는다.
#   환경변수: MARU_ASK=1 일 때만 동작한다(maru-claude.sh 가 앱 세션에만 넘긴다). MARU_NO_ASK=1 이거나 AGENT_REFLECTING 이 있으면 끝낸다.
#   MARU_ASK_WAIT: 기다리는 한도(초). 1~570 의 정수일 때만 쓰고, 아니면 540. 시험에서 짧게 쓴다.
#   같은 세션에서 다른 훅이 살아 있는 요청(until 이 안 지났고 pid 가 살아 있음)이 있으면 자기는 즉시 끝낸다(한 세션에 질문 하나).
#   어떤 길로 끝나든(신호 포함) 자기가 쓴 요청 파일(쓴 직후의 inode·device 가 같을 때만)과 자기 답 파일(읽어 본 그 파일이거나 자기 id 의 답일 때만)을 지운다. 종료 코드는 늘 0, 표준출력은 "답을 넘길 때의 JSON 한 줄" 말고는 비어 있다. 표준오류에는 쓰지 않는다.
#   사용자의 답 없이 스스로 답을 만들지 않는다(기본값·추측 없음). AskUserQuestion 이 아닌 도구에는 관여하지 않는다.
#   PreModelSwitch 훅으로도 붙는다(docs/specs/reading-view.md R46): 캐시가 따뜻해 Claude Code 가 모델 바꾸기를 확인받는 경우(prompt_cache_warm 이 true)에만
#     「모델을 바꿀까요?」 질문 하나(선택지 바꾸기·취소, id 는 model-<16진수>)를 같은 요청 파일로 쓰고 같은 서명 답을 기다린다. 바꾸기 → permissionDecision "allow",
#     취소·더 대화하기 → "deny". 그 밖(앱 없음·시간 초과·터미널로)에는 아무것도 쓰지 않아 Claude Code 가 평소처럼 터미널에서 확인받는다. 질문 글은 data/profile.json 의 lang(en 이면 영어, 아니면 한국어).
exec 2>/dev/null
[ "${MARU_ASK:-}" = 1 ] || exit 0
[ "${MARU_NO_ASK:-}" = 1 ] && exit 0
[ -n "${AGENT_REFLECTING:-}" ] && exit 0
[ ! -t 0 ] || exit 0

_self=${BASH_SOURCE[0]}
case "$_self" in */*) _sd=${_self%/*} ;; *) _sd=. ;; esac
here=$(cd "$_sd" 2>/dev/null && pwd -P) || exit 0
APPDATA_DIR=$here/../data; [ -f "$here/app-data.sh" ] && . "$here/app-data.sh" "$here/../data" 2>/dev/null
dir=$APPDATA_DIR/state/app
[ -d "$dir" ] && [ ! -L "$dir" ] || exit 0

# 파이썬 찾기: talk-log.sh 와 같다. /usr/bin/python3 는 CLT 가 없는 맥에서 설치 창을 띄우는 셔임이라 후보에서 뺀다
py=""
IFS=: read -r -a _dirs <<< "${MARU_TOOL_DIRS-/Library/Developer/CommandLineTools/usr/bin:/opt/homebrew/bin:/usr/local/bin}"
for _d in ${_dirs[@]+"${_dirs[@]}"}; do
  [ -n "$_d" ] && [ "$_d" != /usr/bin ] && [ -x "$_d/python3" ] && { py=$_d/python3; break; }
done
if [ -z "$py" ]; then py=$(command -v python3 2>/dev/null); [ "$py" != /usr/bin/python3 ] || py=""; fi
[ -n "$py" ] || exit 0

# 아래 heredoc(EOF_ASK)은 파이썬 본문이다. 앵커 자리 `def main():`, `def valid_questions(qs):`, `def sig_ok(n, sig, msg):` 가 모두 그 안에 있어 heredoc 바로 위에 모은다.
# @MX:ANCHOR [ask-hook-main] 훅의 판정 순서와 기다림 반복(heredoc 안 def main)
# @MX:SPEC docs/specs/ask-hook.md
# @MX:ANCHOR [ask-hook-valid] 질문 검증 규칙(heredoc 안 def valid_questions, 앱과 같다)
# @MX:SPEC docs/specs/ask-hook.md
# @MX:ANCHOR [ask-hook-sig] 서명을 기대값과 통째로 비교한다(heredoc 안 def sig_ok)
# @MX:SPEC docs/specs/ask-hook.md
# @MX:WARN 서명을 파싱하지 않고 기대값과 통째로 비교하는 방식(heredoc 안 def sig_ok)을 지킨다
# @MX:REASON 느슨해지면 다른 프로세스가 사용자 대신 답을 쓸 수 있다
ASK=""
read -r -d '' ASK <<'EOF_ASK'
import hashlib, hmac, json, os, re, signal, stat, sys, time, unicodedata
dirpath = sys.argv[1]
SID_RE = re.compile(r"[A-Za-z0-9-]{8,64}")
ID_RE = re.compile(r"[A-Za-z0-9_-]{1,80}")
PUB_RE = re.compile(r"[89a-f][0-9a-f]{511}")
SIG_RE = re.compile(r"[0-9a-f]{1,512}")
BIDI = set("؜‎‏‪‫‬‭‮⁦⁧⁨⁩")
DIGEST_INFO = bytes.fromhex("3031300d060960864801650304020105000420")
MAXIN, MAXANS, MAXREQ, FRESH, STEP = 1048576, 65536, 65536, 30, 0.3
# 지울 것: 요청 파일 (이름, (dev, ino)), 임시 파일 이름, 답 파일 이름, 읽어 본 답 파일의 (dev, ino), 내 요청 id
mine = {"req": None, "tmp": None, "ans": None, "ans_ident": None, "rid": None}
dfd = None

def on_signal(signum, frame):
    raise SystemExit(0)

def wait_limit():
    v = os.environ.get("MARU_ASK_WAIT", "")
    if re.fullmatch(r"[0-9]{1,3}", v) and 1 <= int(v) <= 570:
        return int(v)
    return 540

def load_pub():
    p = os.environ.get("MARU_ASK_PUB", "")
    if not PUB_RE.fullmatch(p):
        return None
    n = int(p, 16)
    return n if n % 2 == 1 else None

def bad_chars(s, nl_tab=False, seps=False):
    # True 이면 거부할 문자가 있다
    for ch in s:
        c = unicodedata.category(ch)
        if c == "Cs" or ch in BIDI:
            return True
        if c == "Cc" and not (nl_tab and ch in "\n\t"):
            return True
        if seps and ch in "  ":
            return True
    return False

def valid_questions(qs):
    if not isinstance(qs, list) or not 1 <= len(qs) <= 4:
        return False
    seen = set()
    for q in qs:
        if not isinstance(q, dict):
            return False
        t = q.get("question")
        if not (isinstance(t, str) and 1 <= len(t) <= 2000) or t in seen:
            return False
        if not t.strip() or bad_chars(t, nl_tab=True, seps=True):
            return False
        seen.add(t)
        h = q.get("header")
        if h is not None:
            if not (isinstance(h, str) and len(h) <= 40) or bad_chars(h):
                return False
        if "multiSelect" in q and type(q["multiSelect"]) is not bool:
            return False
        ops = q.get("options")
        if not isinstance(ops, list) or not 2 <= len(ops) <= 4:
            return False
        labels = set()
        for o in ops:
            if not isinstance(o, dict):
                return False
            lb = o.get("label")
            if not (isinstance(lb, str) and 1 <= len(lb) <= 200) or lb in labels:
                return False
            if not lb.strip() or bad_chars(lb):
                return False
            labels.add(lb)
            d = o.get("description")
            if d is not None:
                if not (isinstance(d, str) and len(d) <= 500) or bad_chars(d, nl_tab=True):
                    return False
    return True

def fresh_askon(name):
    try:
        st = os.lstat(name, dir_fd=dfd)
    except OSError:
        return False
    return stat.S_ISREG(st.st_mode) and abs(time.time() - st.st_mtime) <= FRESH

def is_regular(name):
    # 0 = 없음, 1 = 일반 파일, 2 = 그 밖(링크·폴더 등)
    try:
        st = os.lstat(name, dir_fd=dfd)
    except FileNotFoundError:
        return 0
    return 1 if stat.S_ISREG(st.st_mode) else 2

def rm_same(name, ident, regular_only=True):
    # 이름의 파일이 기억해 둔 (dev, ino) 와 같을 때만 지운다
    try:
        st = os.lstat(name, dir_fd=dfd)
        if stat.S_ISDIR(st.st_mode) or (regular_only and not stat.S_ISREG(st.st_mode)):
            return
        if (st.st_dev, st.st_ino) == ident:
            os.unlink(name, dir_fd=dfd)
    except OSError:
        pass

def read_small(name, limit):
    # 일반 파일을 열어 limit 바이트까지 읽는다(링크는 열지 않는다). 읽을 수 없으면 예외, 일반 파일이 아니거나 limit 를 넘으면 None
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=dfd)
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_uid != os.getuid() or st.st_size > limit:
            return None
        raw = b""
        while len(raw) <= limit:
            part = os.read(fd, limit + 1 - len(raw))
            if not part:
                break
            raw += part
    finally:
        os.close(fd)
    return raw if len(raw) <= limit else None

def other_hook_alive(name):
    # 같은 세션의 요청 파일이 살아 있는 다른 훅의 것이면 True
    try:
        raw = read_small(name, 2 * MAXREQ)
        if raw is None:
            return False
        r = json.loads(raw.decode("utf-8"))
        if not isinstance(r, dict):
            return False
        pid, until = r.get("pid"), r.get("until")
        if type(pid) is not int or type(until) is not int or pid <= 1:
            return False
        if until <= time.time() or pid == os.getpid():
            return False
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            return False
        except PermissionError:
            pass
        return True
    except Exception:
        return False

def clean_value(v):
    if not (isinstance(v, str) and 1 <= len(v) <= 2000):
        return False
    return not bad_chars(v)

def make_message(rid, action, qtexts, answers):
    lines = ["maru-ask-v2", rid, action]
    if action == "answer":
        for k in qtexts:
            lines.append(k.encode("utf-8").hex() + ":" + answers[k].encode("utf-8").hex())
    return "\n".join(lines).encode("utf-8")

def sig_ok(n, sig, msg):
    if not (isinstance(sig, str) and SIG_RE.fullmatch(sig)):
        return False
    s = int(sig, 16)
    if not 0 < s < n:
        return False
    em = pow(s, 65537, n).to_bytes(256, "big")
    exp = b"\x00\x01" + b"\xff" * (256 - 3 - 51) + b"\x00" + DIGEST_INFO + hashlib.sha256(msg).digest()
    return hmac.compare_digest(em, exp)

CHAT = object()   # read_answer 가 돌려주는 표지: 사용자가 답하지 않고 더 대화하기를 골랐다
CHAT_REASON = "The user did not answer. The user wants to talk about this question first. Do not ask it again now. Stop and wait for the user's next message."

def read_answer(name, rid, qtexts, n):
    # 검증을 통과한 answers 딕셔너리를 돌려준다. 답 파일이 terminal 이거나 검증·서명에 실패하면 None.
    st0 = os.lstat(name, dir_fd=dfd)
    if not stat.S_ISDIR(st0.st_mode):
        mine["ans_ident"] = (st0.st_dev, st0.st_ino)   # 읽어 본 그 파일(링크면 링크 자체)은 끝날 때 지운다
    raw = read_small(name, MAXANS)
    if raw is None:
        return None
    a = json.loads(raw.decode("utf-8"))
    if not isinstance(a, dict) or type(a.get("v")) is not int or a["v"] != 2 or a.get("id") != rid:
        return None
    action = a.get("action")
    if action not in ("answer", "terminal", "chat"):
        return None
    ans = a.get("answers")
    if action == "terminal":
        return None   # 서명이 맞아도 틀려도 출력은 없다(터미널로)
    if action == "chat":
        # 답하지 않고 더 대화하기: 서명이 맞을 때만 CHAT. 틀리면 출력 없이 터미널로
        return CHAT if sig_ok(n, a.get("sig"), make_message(rid, action, qtexts, {})) else None
    if not isinstance(ans, dict) or set(ans) != set(qtexts):
        return None
    for k in qtexts:
        if not clean_value(ans[k]):
            return None
    if not sig_ok(n, a.get("sig"), make_message(rid, action, qtexts, ans)):
        return None
    return {k: ans[k] for k in qtexts}

def cleanup():
    if dfd is None:
        return
    if mine["tmp"]:
        try:
            os.unlink(mine["tmp"], dir_fd=dfd)
        except OSError:
            pass
    if mine["req"]:
        rm_same(mine["req"][0], mine["req"][1])
    if mine["ans"]:
        ident = mine["ans_ident"]
        if ident is None:
            # 읽어 보지 못한 답: 자기 요청의 id 와 같은 답일 때만 지운다
            try:
                st = os.lstat(mine["ans"], dir_fd=dfd)
                if stat.S_ISREG(st.st_mode):
                    raw = read_small(mine["ans"], MAXANS)
                    if raw is not None and json.loads(raw.decode("utf-8")).get("id") == mine["rid"]:
                        ident = (st.st_dev, st.st_ino)
            except Exception:
                ident = None
        if ident is not None:
            rm_same(mine["ans"], ident, regular_only=False)

MODEL_RE = re.compile(r"[A-Za-z0-9._:\[\]-]{1,64}")

def ui_lang():
    # data/profile.json 의 lang 이 en 이면 en, 아니면 ko(앱의 언어와 같다)
    try:
        with open(os.path.join(dirpath, "..", "..", "profile.json"), "rb") as fh:
            v = json.loads(fh.read(65536).decode("utf-8")).get("lang")
        return "en" if v == "en" else "ko"
    except Exception:
        return "ko"

def model_question(o):
    # PreModelSwitch 입력 -> (질문 목록, 바꾸기 선택지 글) | None. 캐시가 따뜻할 때만(그때만 Claude Code 가 확인받는다)
    if o.get("prompt_cache_warm") is not True:
        return None
    to, frm = o.get("to_model"), o.get("from_model")
    if not (isinstance(to, str) and MODEL_RE.fullmatch(to) and isinstance(frm, str) and MODEL_RE.fullmatch(frm)):
        return None
    tok, usd = o.get("context_tokens"), o.get("estimated_cache_write_usd")
    tok = tok if type(tok) is int and 1000 <= tok < 10 ** 9 else None   # 1k 아래는 「약 0k」로 보이므로 쓰지 않는다
    usd = usd if type(usd) in (int, float) and 0.01 <= usd < 10 ** 6 else None   # 1센트 아래는 「$0.00」으로 보이므로 쓰지 않는다
    en = ui_lang() == "en"
    if en:
        q = "Switch the model from %s to %s?" % (frm, to)
        if tok is not None:
            q += " The next request re-sends about %dk tokens of this conversation to the new model and writes a new cache" % round(tok / 1000)
            q += (" (about $%.2f)." % usd) if usd is not None else "."
        yes, no, head = "Switch", "Cancel", "Switch model"
        d_yes, d_no = "Use the new model from the next request.", "Keep the current model."
    else:
        q = "모델을 %s 에서 %s 로 바꿀까요?" % (frm, to)
        if tok is not None:
            q += " 다음 요청에서 이 대화 약 %dk 토큰을 새 모델에 다시 보내 캐시를 새로 씁니다" % round(tok / 1000)
            q += ("(약 $%.2f)." % usd) if usd is not None else "."
        yes, no, head = "바꾸기", "취소", "모델 바꾸기"
        d_yes, d_no = "다음 요청부터 새 모델을 씁니다.", "지금 모델을 그대로 씁니다."
    return [{"question": q, "header": head, "multiSelect": False, "options": [{"label": yes, "description": d_yes}, {"label": no, "description": d_no}]}], yes

def main():
    global dfd
    n = load_pub()
    if n is None:
        return
    raw = sys.stdin.buffer.read(MAXIN + 1)
    if len(raw) > MAXIN:
        return
    o = json.loads(raw)
    if not isinstance(o, dict):
        return
    event, yes = "PreToolUse", None
    if o.get("hook_event_name") == "PreModelSwitch":
        mq = model_question(o)
        if mq is None:
            return
        event, ti = "PreModelSwitch", None
        qs, yes = mq
        rid = "model-" + os.urandom(8).hex()
    elif o.get("tool_name") == "AskUserQuestion":
        rid = o.get("tool_use_id")
        ti = o.get("tool_input")
        qs = ti.get("questions") if isinstance(ti, dict) else None
    else:
        return
    sid = o.get("session_id")
    if not (isinstance(sid, str) and SID_RE.fullmatch(sid) and isinstance(rid, str) and ID_RE.fullmatch(rid)):
        return
    if not valid_questions(qs):
        return
    now = time.time()
    until = int(now) + wait_limit()
    body = json.dumps({"v": 2, "id": rid, "pid": os.getpid(), "at": int(now), "until": until, "questions": qs}, ensure_ascii=False, separators=(",", ":")).encode("utf-8") + b"\n"
    if len(body) > MAXREQ:
        return
    dfd = os.open(dirpath, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    on_name, req, ans = sid + ".askon", sid + ".ask.json", sid + ".ask.ans.json"
    if not fresh_askon(on_name):
        return
    # 같은 세션의 낡은 파일을 지운다(일반 파일일 때만). 일반 파일이 아닌 것이 그 자리에 있으면 건드리지 않고 끝낸다.
    # 살아 있는 다른 훅의 요청이 있으면 자기가 물러난다(한 세션에 질문 하나).
    kr, ka = is_regular(req), is_regular(ans)
    if kr == 2 or ka == 2:
        return
    if kr == 1:
        if other_hook_alive(req):
            return
        st = os.lstat(req, dir_fd=dfd)
        rm_same(req, (st.st_dev, st.st_ino))
    if ka == 1 or is_regular(ans) == 1:
        st = os.lstat(ans, dir_fd=dfd)
        rm_same(ans, (st.st_dev, st.st_ino))
    tmp = "%s.tmp.%d" % (req, os.getpid())
    mine["tmp"] = tmp
    mine["rid"] = rid
    mine["ans"] = ans   # 이 시점부터 자기 id 의 답 파일은 이 훅의 것이다(끝날 때 지운다)
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=dfd)
    try:
        os.fchmod(fd, 0o600)
        wst = os.fstat(fd)
        mv = memoryview(body)
        while len(mv):
            mv = mv[os.write(fd, mv):]
    finally:
        os.close(fd)
    os.link(tmp, req, src_dir_fd=dfd, dst_dir_fd=dfd)   # 이미 있으면 실패한다(덮어쓰지 않는다)
    mine["req"] = (req, (wst.st_dev, wst.st_ino))
    os.unlink(tmp, dir_fd=dfd)
    mine["tmp"] = None
    qtexts = [q["question"] for q in qs]
    while True:
        if is_regular(ans) != 0:
            try:
                got = read_answer(ans, rid, qtexts, n)
            except Exception:
                got = None
            if event == "PreModelSwitch":
                if got is CHAT or got is not None:
                    ok = got is not CHAT and got.get(qtexts[0]) == yes
                    hso = {"hookEventName": "PreModelSwitch", "permissionDecision": "allow" if ok else "deny"}
                    if not ok:
                        hso["permissionDecisionReason"] = ("The user did not answer the model switch question and wants to talk first. The model was not switched." if got is CHAT
                                                           else "The user cancelled the model switch in the Maru app.")
                    sys.stdout.buffer.write(json.dumps({"hookSpecificOutput": hso}, ensure_ascii=False, separators=(",", ":")).encode("utf-8") + b"\n")
                    sys.stdout.buffer.flush()
            elif got is CHAT:
                out = json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny",
                                                         "permissionDecisionReason": CHAT_REASON}},
                                 ensure_ascii=False, separators=(",", ":")).encode("utf-8") + b"\n"
                sys.stdout.buffer.write(out)
                sys.stdout.buffer.flush()
            elif got is not None:
                out = json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "allow",
                                                         "updatedInput": {**ti, "answers": got}}},
                                 ensure_ascii=False, separators=(",", ":")).encode("utf-8") + b"\n"
                sys.stdout.buffer.write(out)
                sys.stdout.buffer.flush()
            return
        if time.time() >= until or not fresh_askon(on_name):
            return
        time.sleep(STEP)

signal.signal(signal.SIGPIPE, signal.SIG_IGN)
for s in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
    signal.signal(s, on_signal)
try:
    main()
except BaseException:
    pass
finally:
    try:
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        cleanup()
    except BaseException:
        pass
sys.exit(0)
EOF_ASK
shopt -s execfail
exec "$py" -I -S -c "$ASK" "$dir"
exit 0
