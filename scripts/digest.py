#!/usr/bin/env python3
# @MX:NOTE 세션 transcript(JSONL)를 회고용 읽기 쉬운 텍스트로 압축한다
# @MX:SPEC docs/specs/memory-loop.md
"""세션 transcript(JSONL)를 읽기 쉬운 텍스트로 압축한다.
사용: digest.py <transcript> <out> [--from-line N] [--feedback <feedback.jsonl>]
N번째 줄 이후(앞의 N줄은 이미 처리됨)만 다룬다. stdout: "<사용자 턴 수> <전체 줄 수>"
--feedback: 앱이 남긴 사용자 반응 기록(R39). 이 세션의 답에 단 긍정 반응을 그 턴 끝에 `[사용자 반응 👍]` 줄로 넣는다.
  이 줄은 코드만 넣는다(대화 글 안의 같은 모양은 clip 이 들여써 표지가 되지 못한다).
"""
import json, re, sys
from datetime import datetime

args = sys.argv[1:]
from_line = 0
if "--from-line" in args:
    i = args.index("--from-line")
    from_line = max(0, int(args[i + 1]))
    del args[i:i + 2]
fb_path = fb_seen = None
if "--feedback" in args:
    i = args.index("--feedback")
    fb_path = args[i + 1]
    del args[i:i + 2]
if "--fb-seen" in args:   # 이미 회고에 넘긴 이전 구간 반응(답 시각:이모지). 새 목록은 <파일>.new 에 쓰고, 회고가 성공하면 셸이 옮긴다
    i = args.index("--fb-seen")
    fb_seen = args[i + 1]
    del args[i:i + 2]
src, out = args[0], args[1]
POSITIVE = ("👍", "❤️", "🎉", "🙏")   # 😂·👀 는 좋다는 신호로 치지 않는다
MATCH_MS = 10 * 60 * 1000   # 반응의 답 시각과 대화 기록의 답 시각이 이 안에 있어야 맞춘다
FB_MAX = 2 * 1024 * 1024
CLIP = 2000
MARU_REACT = re.compile(r"^[ \t]*<!--\s*maru-(?:react|used|kid):[^>\n]{0,400}-->[ \t]*\n?", re.M)
MARU_TASKS = re.compile(r"^[ \t]*<!--[ \t]*maru-tasks:.*-->[ \t]*\n?", re.M)   # 하위 세션의 일 목록 표지(child R30)
CMD_NAME = re.compile(r"<command-name>([^<>\n]{1,80})</command-name>")
SKILL_NAME = re.compile(r"^/?[a-z0-9][a-z0-9:_-]{0,60}$")
lines, cwd, turns, total = [], "", 0, 0
sid = ""
answers = []   # (ts_ms, 다이제스트 줄 번호 또는 None(이전 구간), 턴 번호(이전 구간은 ("p", n)), 글)
pre_turn = 0
turn_no = 0
turn_last = {}   # 턴 번호 -> 그 턴의 마지막 어시스턴트 글 줄 번호


def ts_ms(v):
    try:
        return int(datetime.fromisoformat(str(v).replace("Z", "+00:00")).timestamp() * 1000)
    except Exception:
        return None


def load_feedback(path, want_sid):
    """이 세션의 반응을 답 시각(at)별 마지막 상태로 모은다. 켜진 긍정 반응만 돌려준다.
    앱이 돌린 옛 파일(<path>.1)을 먼저 읽는다. at 은 앱 읽기 화면의 답 시각(epoch 초)이고 밀리초로 바꿔 돌려준다."""
    net = {}
    data = b""
    for fp in (path + ".1", path):
        try:
            with open(fp, "rb") as f:
                data += f.read(FB_MAX) + b"\n"
        except OSError:
            pass
    for raw in data.decode("utf-8", "replace").split("\n"):
        try:
            o = json.loads(raw)
        except Exception:
            continue
        if not isinstance(o, dict) or o.get("sid") != want_sid: continue
        at, on, e = o.get("at"), o.get("on"), o.get("e")
        if not isinstance(at, int) or isinstance(at, bool) or at <= 0 or not isinstance(on, bool): continue
        net[at] = e if on and e in POSITIVE else None
    return {(at * 1000 if at < 10 ** 11 else at): e for at, e in net.items() if e}

def clip(s, n=CLIP):
    s = s.strip()
    s = s if len(s) <= n else s[:n] + f"...[{len(s)-n}자 생략]"
    # 둘째 줄부터 들여쓴다: 붙여넣은 글 안의 `[스킬 /…]`·`[사용자] …` 같은 줄이 다이제스트의 표지 줄로 보이지 않게(표지는 줄 맨 앞에서만 시작한다)
    return s.replace("\r", "").replace("\n", "\n  ")

with open(src, encoding="utf-8", errors="replace") as f:
    for idx, raw in enumerate(f):
        # 쓰는 중인 마지막 줄(개행 없음)은 세지 않는다: 살아 있는 세션을 중간에 회고해도 그 줄을 다음 회고가 처음부터 읽는다
        if not raw.endswith("\n"):
            break
        total = idx + 1
        try:
            o = json.loads(raw)
        except Exception:
            continue
        sid = sid or (o.get("sessionId") if isinstance(o, dict) and isinstance(o.get("sessionId"), str) else "")
        if idx < from_line:
            # 이전 구간은 다이제스트하지 않지만, 그 구간의 답에 나중에 단 반응을 맞추려고 답의 시각과 글만 기억한다
            if fb_path and isinstance(o, dict) and not o.get("isSidechain"):
                c0 = (o.get("message") or {}).get("content")
                if o.get("type") == "user" and (isinstance(c0, str) or (isinstance(c0, list) and any(isinstance(b, dict) and b.get("type") == "text" for b in c0))):
                    pre_turn += 1   # 도구 결과가 아닌 사용자 글이 턴을 나눈다
                elif o.get("type") == "assistant":
                    for b in (c0 if isinstance(c0, list) else []):
                        if isinstance(b, dict) and b.get("type") == "text" and b.get("text", "").strip():
                            t0 = ts_ms(o.get("timestamp"))
                            if t0: answers.append((t0, None, ("p", pre_turn), b["text"]))
            continue
        t = o.get("type")
        if t not in ("user", "assistant") or o.get("isSidechain"):
            continue
        if o.get("isMeta") or o.get("isCompactSummary"):
            continue
        cwd = cwd or o.get("cwd", "")
        c = (o.get("message") or {}).get("content")
        if isinstance(c, str):
            c = [{"type": "text", "text": c}]
        if not isinstance(c, list):
            continue
        for b in c:
            if not isinstance(b, dict):
                continue
            bt = b.get("type")
            if bt == "text" and b.get("text", "").strip():
                txt = b["text"]
                if t == "user":
                    if txt.lstrip().startswith(("<system-reminder", "<command-", "<local-command")):
                        # 슬래시 명령은 이름만 남긴다(인자·본문은 버린다). 스킬 호출과 내장 명령은 같은 형식이라 구분하지 않는다.
                        m = CMD_NAME.search(txt) if txt.lstrip().startswith("<command-") else None
                        if m and SKILL_NAME.match(m.group(1).strip()):
                            lines.append(f"[스킬 /{m.group(1).strip().lstrip('/')}]")
                        continue
                    turns += 1
                    turn_no += 1
                    lines.append(f"[사용자] {clip(txt)}")
                else:
                    # 마루가 사용자 말풍선에 다는 반응 표지(읽기 화면 R42)는 화면용이라 회고에 넘기지 않는다(사용자 반응과 섞이지 않게)
                    txt = MARU_TASKS.sub("", MARU_REACT.sub("", txt))
                    if not txt.strip(): continue
                    lines.append(f"[어시스턴트] {clip(txt)}")
                    turn_last[turn_no] = len(lines) - 1
                    t0 = ts_ms(o.get("timestamp"))
                    if t0: answers.append((t0, len(lines) - 1, turn_no, txt))
            elif bt == "tool_use":
                inp = json.dumps(b.get("input", {}), ensure_ascii=False)[:200]
                lines.append(f"[도구 {b.get('name')}: {inp}]")
            elif bt == "tool_result" and b.get("is_error"):
                rc = b.get("content")
                if isinstance(rc, list):
                    rc = " ".join(x.get("text", "") for x in rc if isinstance(x, dict))
                lines.append(f"[도구오류] {clip(str(rc), 300)}")

# 사용자 반응(R39): 반응마다 시각이 가장 가까운 답을 찾아, 이번 구간이면 그 턴 끝에, 이전 구간이면 맨 앞에 적는다
earlier = []
seen = set()
if fb_seen:
    try:
        with open(fb_seen, encoding="utf-8") as f: seen = {x.strip() for x in f if x.strip()}
    except OSError:
        seen = set()
if fb_path and sid:
    after = {}
    for at, e in sorted(load_feedback(fb_path, sid).items()):
        best = min(answers, key=lambda a: abs(a[0] - at), default=None)
        if best is None or abs(best[0] - at) > MATCH_MS: continue
        key = "%d:%s" % (at, e)
        if key in seen: continue
        seen.add(key)
        if best[1] is None:
            last = [a for a in answers if a[1] is None and a[2] == best[2]][-1]   # 그 턴의 마지막 답 글
            earlier.append(f"[사용자 반응 {e}] (이전 구간의 답) {clip(last[3], 300)}")
        else:
            after.setdefault(turn_last.get(best[2], best[1]), set()).add(e)
    for k in sorted(after, reverse=True):
        lines.insert(k + 1, "[사용자 반응 %s]" % " ".join(sorted(after[k])))
    lines = earlier + lines

body = "\n".join(lines)
if len(body) > 80_000:
    # 자른 자리가 줄 중간이면 그 줄 조각을 버린다(들여쓴 이어진 줄의 조각이 줄 맨 앞에 와 표지처럼 보이지 않게)
    head, tail = body[:20_000], body[-60_000:]
    head = head[:head.rfind("\n")] if "\n" in head else ""
    tail = tail[tail.find("\n") + 1:] if "\n" in tail else ""
    tail = re.sub(r"^(?:  .*\n)+", "", tail)   # 앞 줄을 잃은 이어진 줄도 버린다
    body = head + "\n...[중간 생략]...\n" + tail
if fb_seen:
    with open(fb_seen + ".new", "w", encoding="utf-8") as f: f.write("".join(k + "\n" for k in sorted(seen)[-500:]))
with open(out, "w", encoding="utf-8") as f:
    f.write(f"# 세션 다이제스트\ncwd: {cwd}\n원본: {src}\n구간: {from_line}줄 이후\n\n{body}\n")
print(turns, total)
