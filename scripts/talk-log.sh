#!/bin/bash
# @MX:NOTE 읽기 화면용 훅: 질문·최종 답변·활동을 세션별 기록 파일에 덧붙이고 화면 블록 지시문을 낸다
# @MX:SPEC docs/specs/reading-view.md
# Claude Code 훅에서 호출: 마루 앱이 띄운 세션의 질문과 최종 답변을 data/state/app/<session_id>.talk.jsonl 에 한 줄씩 덧붙인다(앱 읽기 화면용).
#   파일 이름은 훅 입력 JSON 의 session_id(Claude 세션 id)다. 영문·숫자·- 만, 8~64자일 때만 쓴다(없거나 형식이 틀리면 아무것도 쓰지 않는다).
#   그래서 앱을 다시 켜거나 터미널을 다시 시작해 같은 Claude 세션을 이어 열어도 같은 파일에 이어 쓴다.
#   입력이 상한에서 잘려 JSON 해석에 실패하면 원문에서 정규식 "session_id"\s*:\s*"([A-Za-z0-9-]{8,64})" 로 값을 찾고, 못 찾으면 쓰지 않는다.
#   talk-log.sh user      : UserPromptSubmit 훅. 훅 JSON 의 prompt 를 쓴다.
#   talk-log.sh assistant : Stop 훅. 훅 JSON 의 last_assistant_message 를 쓴다.
#     서피스 서버가 붙은 세션에서 이번 턴 체크리스트에 열린 항목이 남으면 기록한 뒤 표준출력에 decision block JSON 한 줄을 낸다(live-surface.md R38, 턴마다 한 번).
#   talk-log.sh pre | post : PreToolUse·PostToolUse 훅. 활동 기록 data/state/app/<session_id>.act.jsonl 에 한 줄을 덧붙인다(docs/plans/surface-panel.md 14.3).
#     {"v":1,"at":<초, 소수 3자리>,"k":"pre","id":"<tool_use_id>","tool":"<tool_name>","sum":"<요약 160자까지>"}
#     {"v":1,"at":…,"k":"post","id":…,"tool":…[,"ms":<duration_ms 정수 0~86400000>][,"err":true]}   (err: tool_response 의 is_error 또는 interrupted 가 true)
#     서브에이전트 안의 호출이면 훅 입력의 agent_id([A-Za-z0-9_-]{1,80})를 "ag" 로 덧붙인다(pre·post). Agent·Task 의 pre 에는 subagent_type 을 "st"([A-Za-z0-9_.:-]{1,80}),
#     post 에는 tool_response 의 agentId(또는 agent_id)를 "sa"([A-Za-z0-9_-]{1,80})로 덧붙인다. 형식이 틀리면 그 칸만 쓰지 않는다(읽기 화면 R44).
#     id 는 [A-Za-z0-9_-]{1,80}, tool 은 [A-Za-z0-9_.:-]{1,80} 만 받는다(아니면 쓰지 않는다). 요약은 도구별로 정한 칸만 쓴다(명령 전체·파일 내용·도구 결과는 쓰지 않는다):
#     Bash=description(없으면 shlex 로 나눠 앞의 NAME=값 을 건너뛴 첫 낱말의 마지막 경로 마디. [A-Za-z0-9_.+-]{1,32} 에 전부 맞을 때만, 아니면 빈 글),
#     Read·Edit·Write·NotebookEdit=경로 마지막 두 마디, Grep·Glob=pattern(80자까지), WebFetch=호스트 이름, WebSearch=query(80자까지),
#     Agent·Task=description, Skill=skill, mcp__*=title·query·name·description·url(호스트+경로)·path(마지막 두 마디)·id 중 처음 있는 값 40자, 그 밖=빈 글. 제어 문자·줄바꿈은 공백, 방향 제어·보이지 않는 글자는 지운다.
#     비밀값처럼 보이는 글(공백 없는 영숫자·_·- 24자 이상 덩어리에 숫자와 글자가 모두 있음)은 Bash(description·첫 낱말)·Grep·Glob·WebSearch·Agent·Task 에서 빈 글로 한다.
#     입력은 python 이 직접 1048577바이트까지 읽는다. 1MB 이상이라 JSON 해석이 실패하면 앞쪽에서 session_id·tool_use_id·tool_name 을 정규식으로 찾아,
#     셋 다 찾으면 sum 이 빈 pre 줄 또는 ms 없는 post 줄을 쓰고 못 찾으면 쓰지 않는다. 1MB 미만의 깨진 JSON 은 쓰지 않는다.
#     평소에는 파일을 읽지 않고 O_APPEND 로 한 줄만 덧붙인다. 크기가 16KB(이 스크립트의 가장 짧은 줄 59바이트 x 300줄 보다 작은 값)를 넘을 때만 잠금을 잡고 읽어
#     300줄 또는 256KB 를 넘으면 앞에서부터 버려 250줄·200KB 이하로 줄인다. 잠금은 <세션 id>.act.lock(모드 600, 링크 거부, flock LOCK_EX|LOCK_NB 를 0.5초까지 재시도).
#     못 잡으면 줄이기를 건너뛰고 덧붙이기만 한다. user 동작은 같은 잠금을 잡고(못 잡아도 진행) 그 세션의 .act.jsonl 을 비운다(없으면 만들지 않음. 30분 안의 끝난 Agent·Task 호출 줄과 6시간 안의 백그라운드(bg) 줄은 32줄까지 남긴다). 잠금 파일은 지우지 않는다.
#     비우기 전에 그 턴의 메인 세션 줄(ag 없는 pre·post)을 <세션 id>.act-past.jsonl 에 덧붙인다(모드 600, 링크 거부, 일반 파일만). 지난 턴의 접힌 「도구 N번」 줄용(reading-view.md R33b).
#     이미 옮긴 마지막 줄의 시각보다 뒤의 줄만 옮긴다(남겨 둔 에이전트·bg 줄을 되풀이하지 않게). 512KB 를 넘으면 앞에서부터 줄 단위로 버려 384KB 이하로 줄여 임시 파일로 바꿔 끼운다. 실패해도 비우기는 그대로 한다.
#     tool_input.run_in_background 가 true 인 Bash·Agent·Task(서브에이전트 안 호출 제외)는 pre·post 에 "bg":true 를, Bash post 에는 tool_response 의 백그라운드 작업 id 를 "bt" 로 덧붙인다(live-surface.md R27).
#     쓰는 조건·모드 600·링크 거부·조용한 종료는 talk 와 같다.
#     post 에서 Write·Edit·MultiEdit·NotebookEdit 가 성공하고(잘린 입력·is_error·interrupted 아님) tool_input 의 file_path(NotebookEdit 는 notebook_path 도)가 1024자 이하의 제어·방향 제어 글자 없는 절대 경로면
#     <session_id>.files.jsonl 에 {"v":1,"at":<초>,"tool":"Write","p":"/전체/경로"} 한 줄을 덧붙인다(서브에이전트 호출 포함). 64KB 를 넘으면 <session_id>.files.lock 을 잡고 같은 경로는 마지막 줄만, 최근 200개만 남긴다. user 동작은 비우지 않는다.
#     post 에서 도구가 AskUserQuestion 이면 기록 파일 <session_id>.talk.jsonl 에 표지 한 줄도 덧붙인다(기록 파일이 있을 때만):
#     {"v":1,"at":<초>,"role":"mark","kind":"ask","qa":[{"q":"<질문 300자까지>","a":"<고른 답 500자까지>"}]}   (질문 4개까지. 선택지 목록·설명은 쓰지 않는다)
# 한 줄: {"v":1,"at":<epoch 초>,"role":"user"|"assistant","text":"<글>"[,"cut":true]}   (파일 모드 600)
#   text 는 200000자까지(파이썬 문자열의 코드포인트 단위로 자르므로 짝 없는 서로게이트가 남지 않는다. 넘으면 자르고 cut 을 더한다).
#   문자열이 아니거나 공백뿐인 글은 아무것도 쓰지 않는다.
#   입력은 4194304바이트까지 읽는다. 그 상한에 닿아 JSON 파싱에 실패하면(입력이 잘림) 글을 알 수 없으므로
#   {"v":1,"at":…,"role":…,"text":"","lost":true} 한 줄을 쓴다(앱이 "너무 길어 기록하지 못함"으로 보여 주는 표지).
#   상한에 닿지 않았는데 JSON 이 깨졌으면 아무것도 쓰지 않는다. 바로 앞 줄이 같은 role 의 lost 줄이면 lost 줄을 다시 쓰지 않는다.
#   파일의 마지막 줄과 role·text 가 같으면 다시 쓰지 않는다(Stop 이 같은 답변으로 두 번 불릴 수 있다).
#   평소에는 O_APPEND 로 한 번의 write 로 덧붙인다. 덧붙인 뒤 줄 수가 240 을 넘거나 크기가 8MB 를 넘으면 정리한다:
#   새 줄부터 거꾸로 모아 200줄 이하·합계 6MB 이하만 남기고(가장 최근 줄 하나는 크기와 무관하게 남긴다) 순서는 그대로 두며,
#   임시 파일에 써서 os.replace 로 바꾼다(쓰다 실패하면 임시 파일을 지운다).
#   파일이 64MB 를 넘는 비정상 상태면 읽지 않고 새 줄 하나만 든 파일로 바꾼다. 그래서 "이 세션은 다시 기록하지 않는다"는 상태가 생기지 않는다.
#   기록 파일이 심볼릭 링크이거나 일반 파일이 아니면 쓰지 않는다. role·text·at·v·cut·lost 외에는 저장하지 않는다(세션 값·폴더·경로 없음).
# MARU_APP_SESSION 은 "앱이 띄운 세션인가"를 가리는 문이다: 없거나 형식이 틀리면 아무것도 하지 않는다(앱 밖 세션 영향 없음). 파일 이름에는 쓰지 않는다. MARU_NO_TALK_LOG=1 이면 끈다.
# 중첩 실행 방지: 앱 세션 안에서 Bash 로 돌린 화면 없는 실행(claude -p)은 MARU_APP_SESSION 을 물려받아 그 질문·답이 부모 세션 기록에 섞인다.
#   그 실행의 훅 환경에는 CLAUDE_CODE_ENTRYPOINT=sdk-cli 가 있으므로, 정확히 이 값이면 아무것도 하지 않는다(다른 값이나 없음은 기록한다. 허용 목록이 아니라 이 한 값만 거른다).
# 재귀 방지: 회고·정리의 헤드리스 claude -p 는 AGENT_REFLECTING=1 로 돈다. 그 안에서는 아무것도 하지 않는다.
# 표준출력·표준오류에는 아무것도 쓰지 않는다(UserPromptSubmit 훅의 표준출력은 세션 컨텍스트에 들어간다). 예외 넷: start 의 화면 블록 지시문, post 의 계획 재촉 JSON 한 줄(live-surface.md R28), pre 의 계획 먼저 JSON 한 줄(R30), assistant 의 체크리스트 끝맺음 JSON 한 줄(R38). 항상 exit 0.
# JSON 처리에는 python3 를 쓴다(/usr/bin 의 고장난 셔임을 피해 폴백 디렉터리를 먼저 본다). 없으면 조용히 끝난다.
role=${1:-}
id=${MARU_APP_SESSION:-}
exec 2>/dev/null
[ -n "$id" ] || exit 0
[ -n "${AGENT_REFLECTING:-}" ] && exit 0
[ "${MARU_NO_TALK_LOG:-}" = 1 ] && exit 0
[ "${CLAUDE_CODE_ENTRYPOINT:-}" = sdk-cli ] && exit 0
case "$role" in user|assistant|pre|post|start|compact) ;; *) exit 0 ;; esac
case "$id" in *[!A-Za-z0-9-]*) exit 0 ;; esac
[ "${#id}" -ge 8 ] && [ "${#id}" -le 64 ] || exit 0
[ ! -t 0 ] || exit 0
# 스크립트 폴더(외부 명령 dirname 을 쓰지 않는다: pre·post 는 도구 호출마다 돈다)
_self=${BASH_SOURCE[0]}
case "$_self" in */*) _sd=${_self%/*} ;; *) _sd=. ;; esac
here=$(cd "$_sd" 2>/dev/null && pwd -P) || exit 0
APPDATA_DIR=$here/../data; [ -f "$here/app-data.sh" ] && . "$here/app-data.sh" "$here/../data" 2>/dev/null
dir=$APPDATA_DIR/state/app
[ -L "$dir" ] && exit 0
[ -d "$dir" ] || mkdir -p "$dir" 2>/dev/null || exit 0
[ -L "$dir" ] && exit 0

# python3 찾기: 폴백 후보 디렉터리 먼저, 없으면 PATH. 못 찾으면 조용히 끝난다.
py=""
IFS=: read -r -a _dirs <<< "${MARU_TOOL_DIRS-/Library/Developer/CommandLineTools/usr/bin:/opt/homebrew/bin:/usr/local/bin}"
for _d in ${_dirs[@]+"${_dirs[@]}"}; do
  # /usr/bin/python3 는 CLT 가 없는 맥에서 설치 창을 띄우는 셔임이라 후보에서 뺀다
  [ -n "$_d" ] && [ "$_d" != /usr/bin ] && [ -x "$_d/python3" ] && { py=$_d/python3; break; }
done
if [ -z "$py" ]; then py=$(command -v python3 2>/dev/null); [ "$py" != /usr/bin/python3 ] || py=""; fi
[ -n "$py" ] || exit 0

if [ "$role" = start ] || [ "$role" = compact ]; then
  # 세션 시작 표지(start·compact): data/state/app/<MARU_APP_SESSION 값>.sess 를 한 줄로 통째로 바꿔 쓴다(docs/plans/surface-panel.md 16.2).
  #   {"v":1,"at":<초, 소수 3자리>,"sid":"<session_id>","source":"startup"|"resume"|"clear"|"compact"|"precompact"}
  #   start 는 SessionStart 훅(source 가 위 네 값일 때만 쓴다), compact 는 PreCompact 훅(source 는 precompact). 아무것도 지우지 않는다.
  #   임시 파일에 써서 rename 으로 바꾼다(모드 600). 대상이 심볼릭 링크이거나 일반 파일이 아니면 쓰지 않는다.
  #   compact 는 표지에 더해 기록 파일 <session_id>.talk.jsonl 에 {"v":1,"at":<초>,"role":"mark","kind":"compact","trigger":"manual"|"auto"} 한 줄을 덧붙인다.
  #   trigger 는 훅 입력의 trigger 가 manual 이면 manual, 아니면 auto. 기록 파일이 없거나 링크·일반 파일이 아니면 쓰지 않는다. 줄 한도(240줄·8MB)와 줄이기는 user·assistant 와 같다.
  #   SessionStart 훅의 표준출력은 세션 컨텍스트에 들어간다. 그래서 아래 한 경우 말고는 표준출력에도 표준오류에도 아무것도 쓰지 않는다. 종료 코드는 늘 0 이다.
  #   화면 블록 지시문: 세션을 이어 열면(--resume) --append-system-prompt 로 붙인 지시문이 모델에 전달되지 않는다(2026-11-27 실측).
  #   maru-claude.sh 가 지시문을 실제로 붙였을 때만 환경변수 MARU_SURFACE 를 넘긴다(이어 열기 인자가 있으면 resume, 없으면 1).
  #   start 이고 MARU_SURFACE 가 있을 때 prompts/read-surface.md 를 표준출력에 그대로 쓴다. 값 1 은 source 가 resume 일 때만, 값 resume 은 resume·clear·compact 일 때 쓴다.
  #   다른 값이거나 source 가 startup 이면 쓰지 않는다. MARU_NO_SURFACE=1 이면 쓰지 않는다.
  #   prompts 폴더와 파일을 O_NOFOLLOW 로 열고(폴더 안의 상대 이름), 보통 파일이며 1~6144바이트이고 UTF-8 일 때만 쓴다.
  #   순서: 표지 쓰기를 먼저 하고 지시문을 쓴다. 한쪽이 실패하거나 건너뛰어도 다른 쪽은 한다.
  # 아래 heredoc(EOF_SESS)은 파이썬 본문이다. 앵커 자리 `def write_surface():` 가 그 안에 있어 heredoc 바로 위에 둔다.
  # @MX:ANCHOR [surf-prompt-hook] 이어 열기 때 지시문을 표준출력으로 낸다(heredoc 안 def write_surface)
  # @MX:SPEC docs/specs/surface-block.md
  SESS=""
  read -r -d '' SESS <<'EOF_SESS'
import json, os, re, stat, sys, time
kind, dirpath, appid, pdir = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
raw = sys.stdin.buffer.read(1048577)
if len(raw) > 1048576:
    sys.exit(0)
try:
    o = json.loads(raw)
except Exception:
    sys.exit(0)
if not isinstance(o, dict):
    sys.exit(0)
sid = o.get("session_id")
if not (isinstance(sid, str) and re.fullmatch(r"[A-Za-z0-9-]{8,64}", sid)):
    sys.exit(0)
if kind == "compact":
    source = "precompact"
else:
    source = o.get("source")
    if source not in ("startup", "resume", "clear", "compact"):
        sys.exit(0)
def write_mark():
    path = os.path.join(dirpath, appid + ".sess")
    try:
        st = os.lstat(path)
        if not stat.S_ISREG(st.st_mode):
            return
    except FileNotFoundError:
        pass
    data = ('{"v":1,"at":%.3f,"sid":%s,"source":%s}\n' % (time.time(), json.dumps(sid), json.dumps(source))).encode("utf-8")
    tmp = "%s.tmp.%d" % (path, os.getpid())
    try:
        os.unlink(tmp)
    except OSError:
        pass
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    try:
        try:
            mv = memoryview(data)
            while len(mv):
                mv = mv[os.write(fd, mv):]
        finally:
            os.close(fd)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise
def write_talk_mark():
    if kind != "compact":
        return
    path = os.path.join(dirpath, sid + ".talk.jsonl")
    try:
        st = os.lstat(path)
    except FileNotFoundError:
        return
    if not stat.S_ISREG(st.st_mode) or st.st_size > 64 * 1024 * 1024:
        return
    trig = "manual" if o.get("trigger") == "manual" else "auto"
    data = ('{"v":1,"at":%d,"role":"mark","kind":"compact","trigger":"%s"}\n' % (int(time.time()), trig)).encode("utf-8")
    rfd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        if not stat.S_ISREG(os.fstat(rfd).st_mode):
            return
        chunks = []
        while True:
            b = os.read(rfd, 1048576)
            if not b:
                break
            chunks.append(b)
        old = b"".join(chunks)
    finally:
        os.close(rfd)
    lines = [x for x in old.split(b"\n") if x]
    if len(lines) + 1 > 240 or len(old) + len(data) > 8 * 1024 * 1024:
        kept, total = [data], len(data)
        for ln in reversed(lines):
            if len(kept) >= 200 or total + len(ln) + 1 > 6 * 1024 * 1024:
                break
            kept.append(ln + b"\n")
            total += len(ln) + 1
        kept.reverse()
        tmp = "%s.tmp.%d" % (path, os.getpid())
        try:
            os.unlink(tmp)
        except OSError:
            pass
        tfd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        try:
            try:
                mv = memoryview(b"".join(kept))
                while len(mv):
                    mv = mv[os.write(tfd, mv):]
            finally:
                os.close(tfd)
            os.replace(tmp, path)
        except BaseException:
            try:
                os.unlink(tmp)
            except OSError:
                pass
            raise
        return
    if old and not old.endswith(b"\n"):
        data = b"\n" + data
    fd = os.open(path, os.O_WRONLY | os.O_APPEND | os.O_NOFOLLOW)
    try:
        os.fchmod(fd, 0o600)
        os.write(fd, data)
    finally:
        os.close(fd)
def want_surface():
    if kind != "start" or not pdir or os.environ.get("MARU_NO_SURFACE") == "1":
        return False
    sv = os.environ.get("MARU_SURFACE")
    if sv == "1":
        return source == "resume"
    if sv == "resume":
        return source in ("resume", "clear", "compact")
    return False
def write_surface():
    dfd = os.open(pdir, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        fd = os.open("read-surface.md", os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=dfd)
    finally:
        os.close(dfd)
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or not 1 <= st.st_size <= 6144:
            return
        body = b""
        while len(body) < st.st_size:
            part = os.read(fd, st.st_size - len(body))
            if not part:
                break
            body += part
    finally:
        os.close(fd)
    if not body:
        return
    body.decode("utf-8")
    sys.stdout.buffer.write(body)
    sys.stdout.buffer.flush()
try:
    write_mark()
except BaseException:
    pass
try:
    write_talk_mark()
except BaseException:
    pass
try:
    if want_surface():
        write_surface()
except BaseException:
    pass
EOF_SESS
  "$py" -I -S -c "$SESS" "$role" "$dir" "$id" "${here%/*}/prompts" 2>/dev/null
  exit 0
fi

if [ "$role" = pre ] || [ "$role" = post ]; then
  # 활동 기록(pre·post): 아래 파이썬이 data/state/app/<session_id>.act.jsonl 에 한 줄을 덧붙인다
  # 표준 라이브러리만 쓰므로 python 은 -I -S 로 띄운다(site 를 읽지 않아 시작이 빠르다). 입력은 python 이 직접 1048577바이트까지 읽는다.
  # 아래 heredoc(EOF_ACT)은 파이썬 본문이다. 경고 자리 `def shrink():` 가 그 안에 있어 heredoc 바로 위에 둔다.
  # @MX:WARN 활동 기록 줄이기(heredoc 안 def shrink)는 잠금을 잡고 읽어 오래된 줄을 버린다. 잠금 규칙을 지킨다
  # @MX:REASON 잠금 규칙을 어기면 동시에 쓰는 훅끼리 줄이 깨진다
  ACT=""
  read -r -d '' ACT <<'EOF_ACT'
import json, os, re, stat, sys, time, unicodedata, fcntl
kind, dirpath = sys.argv[1], sys.argv[2]
SID_RE = re.compile(r"[A-Za-z0-9-]{8,64}")
ID_RE = re.compile(r"[A-Za-z0-9_-]{1,80}")
TOOL_RE = re.compile(r"[A-Za-z0-9_.:-]{1,80}")
SID_FIND = re.compile(r'"session_id"\s*:\s*"([A-Za-z0-9-]{8,64})"')
TID_FIND = re.compile(r'"tool_use_id"\s*:\s*"([A-Za-z0-9_-]{1,80})"')
TOOL_FIND = re.compile(r'"tool_name"\s*:\s*"([A-Za-z0-9_.:-]{1,80})"')
ASSIGN_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*=")
WORD_RE = re.compile(r"[A-Za-z0-9_.+-]{1,32}")
SECRET_RE = re.compile(r"[A-Za-z0-9_-]{24,}")
MAXIN, MAXREAD, HIGH, KEEP, BIG, KEEPBYTES = 1048576, 64 * 1024 * 1024, 300, 250, 256 * 1024, 200 * 1024
# 이 크기 이하면 파일을 읽지 않고 덧붙이기만 한다. 이 스크립트가 쓰는 한 줄은 가장 짧아도 59바이트(post)라
# 300줄이면 17700바이트를 넘는다. 그래서 16KB 를 넘을 때만 읽어도 300줄 제한이 늦게 걸리지 않는다.
SMALL = 16 * 1024
raw = sys.stdin.buffer.read(MAXIN + 1)
hit = len(raw) >= MAXIN
if hit:
    try:
        while sys.stdin.buffer.read(65536):
            pass   # 나머지는 버린다(쓰는 쪽이 끊기지 않게)
    except Exception:
        pass
trunc = False
try:
    o = json.loads(raw)
except Exception:
    if not hit:
        sys.exit(0)   # 상한에 닿지 않았는데 깨진 JSON: 아무것도 쓰지 않는다
    trunc = True
if trunc:
    # 잘린 입력: 앞쪽에서 세 값을 정규식으로 찾는다. 하나라도 못 찾으면 쓰지 않는다.
    txt = raw.decode("utf-8", "replace")
    ms_, mt_, mo_ = SID_FIND.search(txt), TID_FIND.search(txt), TOOL_FIND.search(txt)
    if not (ms_ and mt_ and mo_):
        sys.exit(0)
    sid, tid, tool = ms_.group(1), mt_.group(1), mo_.group(1)
    o = {}
else:
    if not isinstance(o, dict):
        sys.exit(0)
    sid, tid, tool = o.get("session_id"), o.get("tool_use_id"), o.get("tool_name")
    if not (isinstance(sid, str) and SID_RE.fullmatch(sid)):
        sys.exit(0)
    if not (isinstance(tid, str) and ID_RE.fullmatch(tid)):
        sys.exit(0)
    if not (isinstance(tool, str) and TOOL_RE.fullmatch(tool)):
        sys.exit(0)
path = os.path.join(dirpath, sid + ".act.jsonl")

def clean(s):
    out = []
    for c in s:
        cat = unicodedata.category(c)
        if cat == "Cf":
            continue   # 방향 제어·보이지 않는 글자는 지운다
        out.append(" " if cat in ("Cc", "Zl", "Zp") else c)   # 제어 문자·줄바꿈은 공백
    return "".join(out).strip()

def last2(p):
    parts = [x for x in p.split("/") if x]
    return "/".join(parts[-2:])

def secretish(t):
    # 비밀값처럼 보이는 글: 공백 없는 영숫자·_·- 가 24자 이상 이어진 덩어리에 숫자와 글자가 모두 있다.
    for m in SECRET_RE.finditer(t):
        g = m.group(0)
        if any(c.isdigit() for c in g) and any(c.isalpha() for c in g):
            return True
    return False

def safe(text, limit):
    # 제어 문자를 정리한 글이 비밀값처럼 보이면 빈 글, 아니면 limit 자까지. (정리 비용을 막으려고 앞 1000자만 본다)
    t = clean(text[:1000])
    return "" if secretish(t) else t[:limit]

def bash_word(c):
    # 명령의 첫 낱말: shlex 로 나눠 앞의 NAME=값 낱말을 건너뛴 첫 낱말의 마지막 경로 마디.
    # [A-Za-z0-9_.+-]{1,32} 에 전부 맞지 않거나 비밀값처럼 보이면 빈 글. (긴 명령은 앞 4096자만 나눈다)
    import shlex
    try:
        words = shlex.split(c[:4096], posix=True)
    except Exception:
        return ""
    for w in words:
        if ASSIGN_RE.match(w):
            continue   # 앞에 붙은 NAME=값 은 비밀값일 수 있어 건너뛴다
        base = w.rstrip("/").rsplit("/", 1)[-1]
        if not WORD_RE.fullmatch(base) or secretish(base):
            return ""
        return base
    return ""

def summary(inp):
    # 14.3 표의 칸만 쓴다. 명령 전체·파일 내용·도구 결과는 쓰지 않는다.
    if not isinstance(inp, dict):
        return ""
    def s(k):
        v = inp.get(k)
        return v if isinstance(v, str) else None
    if tool == "Bash":
        d = s("description")
        if d is not None and clean(d[:1000]):
            return safe(d, 160)
        c = s("command")
        return bash_word(c) if c is not None else ""
    if tool in ("Read", "Edit", "Write", "NotebookEdit"):
        p = s("file_path")
        if p is None:
            p = s("notebook_path")
        return last2(p) if p else ""
    if tool in ("Grep", "Glob"):
        return safe(s("pattern") or "", 80)
    if tool == "WebFetch":
        u = s("url")
        if not u:
            return ""
        try:
            from urllib.parse import urlparse
            return urlparse(u).hostname or ""
        except Exception:
            return ""
    if tool == "WebSearch":
        return safe(s("query") or "", 80)
    if tool in ("Agent", "Task"):
        return safe(s("description") or "", 160)
    if tool == "Skill":
        return s("skill") or ""
    if tool.startswith("mcp__"):
        # MCP 도구(R44): 정한 키의 값 하나만 40자까지. 본문(content·body·text)·비밀 키(token·key·secret·password·authorization·cookie)는 읽지 않는다
        for k in ("title", "query", "name", "description", "url", "path", "id"):
            v = s(k)
            if not v or not clean(v[:1000]):
                continue
            if k == "url":
                try:
                    from urllib.parse import urlparse
                    pu = urlparse(v)
                    v = (pu.hostname or "") + (pu.path or "")
                except Exception:
                    continue
            elif k == "path":
                v = last2(v)
            return safe(v, 40)
        return ""
    return ""

at = "%.3f" % time.time()
parts = ['"v":1', '"at":' + at, '"k":' + json.dumps(kind), '"id":' + json.dumps(tid), '"tool":' + json.dumps(tool)]
ag = o.get("agent_id")   # 서브에이전트 안에서 부른 도구면 Claude Code 가 agent_id 를 넣는다(읽기 화면이 에이전트마다 지금 하는 일을 보인다, R44)
if isinstance(ag, str) and ID_RE.fullmatch(ag):
    parts.append('"ag":' + json.dumps(ag))
if kind == "pre":
    sm = clean(summary(o.get("tool_input")).encode("utf-8", "replace").decode("utf-8"))[:160].strip()
    parts.append('"sum":' + json.dumps(sm, ensure_ascii=False))
    ti = o.get("tool_input")
    st = ti.get("subagent_type") if tool in ("Agent", "Task") and isinstance(ti, dict) else None
    if isinstance(st, str) and TOOL_RE.fullmatch(st):
        parts.append('"st":' + json.dumps(st))
else:
    ms = o.get("duration_ms")
    if type(ms) is int and 0 <= ms <= 86400000:
        parts.append('"ms":%d' % ms)
    r = o.get("tool_response")
    if isinstance(r, dict) and (r.get("is_error") is True or r.get("interrupted") is True):
        parts.append('"err":true')
    sa = (r.get("agentId") or r.get("agent_id")) if tool in ("Agent", "Task") and isinstance(r, dict) else None
    if isinstance(sa, str) and ID_RE.fullmatch(sa):
        parts.append('"sa":' + json.dumps(sa))   # 띄운 서브에이전트의 id(있을 때만): 설명과 에이전트를 짝짓는다
ti0 = o.get("tool_input")
if tool in ("Bash", "Agent", "Task") and not o.get("agent_id") and isinstance(ti0, dict) and ti0.get("run_in_background") is True:
    parts.append('"bg":true')   # 백그라운드로 띄운 셸·에이전트(live-surface.md R27): 앱이 끝남 알림까지 진행 목록에 보인다
    if kind == "post" and tool == "Bash":
        r0 = o.get("tool_response")
        bt = None
        if isinstance(r0, dict):
            for key in ("backgroundTaskId", "background_task_id", "taskId", "task_id", "shellId", "bash_id"):
                v = r0.get(key)
                if isinstance(v, str) and ID_RE.fullmatch(v):
                    bt = v
                    break
        if bt:
            parts.append('"bt":' + json.dumps(bt))   # 끝남 알림의 task-id 와 짝짓는다(없으면 설명으로 짝짓는다)
data = ("{" + ",".join(parts) + "}\n").encode("utf-8")

def ask_mark():
    # AskUserQuestion 에 답한 뒤: 질문과 고른 답을 기록 파일 <session_id>.talk.jsonl 에 표지 한 줄로 덧붙인다(읽기 화면이 그 자리에 그린다).
    # 기록 파일이 이미 있을 때만 쓴다. 질문 4개까지, 질문 300자·답 500자까지. 선택지 목록과 설명은 쓰지 않는다.
    if kind != "post" or tool != "AskUserQuestion" or trunc:
        return
    ti, r = o.get("tool_input"), o.get("tool_response")
    if not isinstance(ti, dict):
        return
    if isinstance(r, dict) and (r.get("is_error") is True or r.get("interrupted") is True):
        return
    ans = r.get("answers") if isinstance(r, dict) else None
    if not isinstance(ans, dict):
        ans = ti.get("answers")
    qs = ti.get("questions")
    if not isinstance(ans, dict) or not isinstance(qs, list):
        return
    def fix(s, n):
        return clean(s.encode("utf-8", "replace").decode("utf-8"))[:n].strip()
    qa = []
    for q in qs[:4]:
        qt = q.get("question") if isinstance(q, dict) else None
        if not isinstance(qt, str):
            continue
        a = ans.get(qt)
        if isinstance(a, list):
            a = ", ".join(x for x in a if isinstance(x, str))
        if not isinstance(a, str):
            continue
        qt, a = fix(qt, 300), fix(a, 500)
        if qt and a:
            qa.append({"q": qt, "a": a})
    if not qa:
        return
    tpath = os.path.join(dirpath, sid + ".talk.jsonl")
    try:
        st = os.lstat(tpath)
    except FileNotFoundError:
        return
    if not stat.S_ISREG(st.st_mode) or st.st_size > 8 * 1024 * 1024:
        return
    line = (json.dumps({"v": 1, "at": int(time.time()), "role": "mark", "kind": "ask", "qa": qa}, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
    tfd = os.open(tpath, os.O_RDWR | os.O_APPEND | os.O_NOFOLLOW)
    try:
        tst = os.fstat(tfd)
        if stat.S_ISREG(tst.st_mode):
            os.fchmod(tfd, 0o600)
            if tst.st_size > 0 and os.pread(tfd, 1, tst.st_size - 1) != b"\n":
                line = b"\n" + line   # 끊긴 마지막 줄 뒤에서 줄을 바꾼다
            os.write(tfd, line)
    finally:
        os.close(tfd)

try:
    ask_mark()
except Exception:
    pass   # 표지를 못 써도 활동 기록은 그대로 쓴다

def files_mark():
    # 만든·고친 파일: Write·Edit·MultiEdit·NotebookEdit 가 성공한 post 면 전체 경로를 <session_id>.files.jsonl 에 한 줄 덧붙인다(읽기 화면의 만든 파일 목록).
    # 크기가 64KB 를 넘으면 <session_id>.files.lock 을 잡고(0.5초, 못 잡으면 건너뜀) 같은 경로는 마지막 줄만, 가장 최근 200개만 남긴다. user 동작은 이 파일을 비우지 않는다.
    if kind != "post" or trunc or tool not in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
        return
    r, ti = o.get("tool_response"), o.get("tool_input")
    if isinstance(r, dict) and (r.get("is_error") is True or r.get("interrupted") is True):
        return
    if not isinstance(ti, dict):
        return
    p = ti.get("file_path")
    if not isinstance(p, str) and tool == "NotebookEdit":
        p = ti.get("notebook_path")
    if not isinstance(p, str) or not p.startswith("/") or len(p) > 1024:
        return
    for c in p:
        if unicodedata.category(c) in ("Cc", "Cf", "Zl", "Zp"):
            return
    fpath = os.path.join(dirpath, sid + ".files.jsonl")
    line = (json.dumps({"v": 1, "at": int(time.time()), "tool": tool, "p": p}, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8", "replace")
    fd = os.open(fpath, os.O_RDWR | os.O_APPEND | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    try:
        fst = os.fstat(fd)
        if not stat.S_ISREG(fst.st_mode):
            return
        os.fchmod(fd, 0o600)
        if fst.st_size > 0 and os.pread(fd, 1, fst.st_size - 1) != b"\n":
            line = b"\n" + line
        os.write(fd, line)
        size = fst.st_size + len(line)
    finally:
        os.close(fd)
    if size <= 64 * 1024:
        return
    try:
        lfd = os.open(os.path.join(dirpath, sid + ".files.lock"), os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    except OSError:
        return
    try:
        if not stat.S_ISREG(os.fstat(lfd).st_mode):
            return
        os.fchmod(lfd, 0o600)
        end = time.time() + 0.5
        while True:
            try:
                fcntl.flock(lfd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError:
                if time.time() >= end:
                    return
                time.sleep(0.01)
        if not stat.S_ISREG(os.lstat(fpath).st_mode):
            return
        rfd = os.open(fpath, os.O_RDONLY | os.O_NOFOLLOW)
        try:
            chunks = []
            while True:
                b = os.read(rfd, 1048576)
                if not b:
                    break
                chunks.append(b)
        finally:
            os.close(rfd)
        last = {}
        for ln in b"".join(chunks).split(b"\n"):
            if not ln:
                continue
            try:
                e = json.loads(ln)
                last[e["p"]] = ln
            except Exception:
                continue
            last[e["p"]] = last.pop(e["p"])   # 같은 경로는 가장 뒤 위치로
        keep = list(last.values())[-200:]
        tmp = "%s.tmp.%d" % (fpath, os.getpid())
        tfd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, 0o600)
        try:
            try:
                write_all(tfd, b"\n".join(keep) + b"\n")
            finally:
                os.close(tfd)
            os.replace(tmp, fpath)
        except BaseException:
            try:
                os.unlink(tmp)
            except OSError:
                pass
            raise
    finally:
        os.close(lfd)

def write_all(fd, b):
    mv = memoryview(b)
    while len(mv):
        n = os.write(fd, mv)
        mv = mv[n:]

try:
    files_mark()
except Exception:
    pass   # 파일 목록을 못 써도 활동 기록은 그대로 쓴다

def replace_with(content):
    tmp = "%s.tmp.%d" % (path, os.getpid())
    try:
        os.unlink(tmp)
    except OSError:
        pass
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    try:
        try:
            write_all(fd, content)
        finally:
            os.close(fd)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise

def lock_act():
    # <세션 id>.act.lock 에 배타 잠금을 건다(LOCK_NB 로 0.5초까지 다시 시도). 못 잡으면 None. 잠금 파일은 모드 600, 링크는 거부한다.
    try:
        fd = os.open(os.path.join(dirpath, sid + ".act.lock"), os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    except OSError:
        return None
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise OSError("not regular")
        os.fchmod(fd, 0o600)
        end = time.time() + 0.5
        while True:
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                return fd
            except OSError:
                if time.time() >= end:
                    raise
                time.sleep(0.01)
    except Exception:
        os.close(fd)
        return None

def shrink():
    # 잠금을 쥔 채로 부른다. 줄이면 True(새 줄까지 담김), 줄일 필요가 없거나 못 줄이면 False(호출한 쪽이 덧붙인다).
    for attempt in range(3):
        try:
            st = os.lstat(path)
        except FileNotFoundError:
            return False
        if not stat.S_ISREG(st.st_mode):
            sys.exit(0)
        if st.st_size > MAXREAD:
            try:
                replace_with(data)   # 비정상으로 큰 파일: 읽지 않고 새 줄 하나만 든 파일로 바꾼다
            except Exception:
                pass
            return True
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
        try:
            chunks = []
            while True:
                b = os.read(fd, 1048576)
                if not b:
                    break
                chunks.append(b)
            old = b"".join(chunks)
        finally:
            os.close(fd)
        lines = [x for x in old.split(b"\n") if x]
        if len(lines) + 1 <= HIGH and len(old) + len(data) <= BIG:
            return False
        # 새 줄부터 거꾸로 모은다: 250줄 이하, 합계 200KB 이하(가장 최근 줄 하나는 크기와 무관하게 남김)
        kept, total = [data], len(data)
        for ln in reversed(lines):
            if len(kept) >= KEEP or total + len(ln) + 1 > KEEPBYTES:
                break
            kept.append(ln + b"\n")
            total += len(ln) + 1
        kept.reverse()
        try:
            now = os.lstat(path).st_size
        except OSError:
            now = -1
        if now != len(old) and attempt < 2:
            continue   # 읽는 사이에 다른 훅이 덧붙였다: 다시 읽는다
        try:
            replace_with(b"".join(kept))
            return True
        except Exception:
            return False
    return False

NUDGE_SKIP = ("ToolSearch", "TodoWrite", "AskUserQuestion")
NUDGE_TEXT = ("no work-unit checklist yet for this turn; before your next tool call, surface_put a steps part listing the work units you plan "
              "(user-language names, not tools or paths), current one run, rest wait, and patch each to ok/fail as it ends; skip this only if you are about to answer now")

def tail_lines(p, n=524288):
    # 파일 꼬리 n 바이트의 줄들(일반 파일만, 없으면 빈 목록)
    try:
        fd = os.open(p, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except OSError:
        return []
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            return []
        sz = os.fstat(fd).st_size
        os.lseek(fd, max(0, sz - n), 0)
        return os.read(fd, n).split(b"\n")
    finally:
        os.close(fd)

def turn_user_at():
    # 이번 턴의 user 줄 at(초). 없으면 None
    for ln in reversed(tail_lines(os.path.join(dirpath, sid + ".talk.jsonl"))):
        try:
            e = json.loads(ln)
        except Exception:
            continue
        if isinstance(e, dict) and e.get("role") == "user" and isinstance(e.get("at"), (int, float)):
            return float(e["at"])
    return None

def last_talk_role():
    # 기록의 마지막 줄 role(mark 는 건너뛴다)
    for ln in reversed(tail_lines(os.path.join(dirpath, sid + ".talk.jsonl"))):
        try:
            e = json.loads(ln)
        except Exception:
            continue
        if isinstance(e, dict) and e.get("role") in ("user", "assistant"):
            return e["role"]
    return None

def surf_path():
    # 서피스 기록의 이름은 앱 세션 id(MARU_APP_SESSION)다. 이어 연 세션은 Claude 세션 id 와 다르므로 sid 로 찾지 않는다(live-surface.md R30)
    return os.path.join(dirpath, (os.environ.get("MARU_APP_SESSION") or sid) + ".surf.jsonl")

def turn_has_surface(ua):
    for ln in tail_lines(surf_path()):
        try:
            e = json.loads(ln)
        except Exception:
            continue
        if isinstance(e, dict) and e.get("op") in ("put", "patch") and isinstance(e.get("at"), (int, float)) and e["at"] >= ua * 1000 - 1000:
            return True
    return False

def surface_session():
    # 서피스 서버가 실제로 붙은 세션(MARU_SURFACE 있음, maru-claude.sh 가 준 MARU_SURFACE_MCP=1, MARU_NO_SURFACE_MCP 아님)
    return bool(os.environ.get("MARU_SURFACE")) and os.environ.get("MARU_SURFACE_MCP") == "1" and os.environ.get("MARU_NO_SURFACE_MCP") != "1"

def real_tool(t):
    # 작업으로 세는 도구: 서피스·ToolSearch·TodoWrite·AskUserQuestion·Task* 는 뺀다
    return isinstance(t, str) and not t.startswith("mcp__maru__surface_") and t not in NUDGE_SKIP and not t.startswith("Task")

GATE_TEXT = ("Maru plan-first check: the user must see your plan before any tool work. "
             "Call surface_put now with a steps part listing the work units in the user's language (one item is fine for a single lookup; the first one run, the rest wait), "
             "then make this same call again. Tool calls stay held until the plan is on screen. Do not mention this check to the user.")
GATE_MAX = 2   # 한 턴에 막는 횟수 상한: 서피스 서버가 고장 나도 턴이 멈추지 않게

def gate():
    # 계획 먼저(live-surface.md R30): 이번 턴에 서피스가 없는데 실제 도구를 부르면 막고 계획부터 그리게 한다. 턴마다 GATE_MAX 번까지(<세션>.gate 표지: "<user at> <막은 수>").
    # 「한 번에 끝나는 조회면 다시 불러라」 같은 빠져나갈 길은 두지 않는다(2026-12-17: 모델이 그 길로 계획 없이 도구 4번을 돌렸다).
    if kind != "pre" or trunc or o.get("agent_id") or not surface_session() or not real_tool(tool):
        return ""
    ua = turn_user_at()
    if ua is None or last_talk_role() != "user":
        return ""   # user 줄이 마지막이 아니면(앞 턴의 답이 이미 적혔다: 끝남 알림 같은 사용자 말 없는 턴) 막지 않는다
    mk = os.path.join(dirpath, sid + ".gate")
    key = repr(ua)
    held = 0
    try:
        mv = open(mk, "r").read(64).split()
        if len(mv) == 2 and mv[0] == key and mv[1].isdigit():
            held = int(mv[1])
    except OSError:
        pass
    if held >= GATE_MAX:
        return ""   # 이 턴에는 상한만큼 막았다
    for ln in tail_lines(path):
        try:
            e = json.loads(ln)
        except Exception:
            continue
        if isinstance(e, dict) and e.get("k") == "pre" and not e.get("ag") and isinstance(e.get("at"), (int, float)) and e["at"] >= ua and real_tool(e.get("tool")):
            return ""   # 이미 통과한 호출이 있다(상한을 넘겨 통과했다)
    if turn_has_surface(ua):
        return ""
    mfd = os.open(mk, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, 0o600)
    try:
        os.write(mfd, ("%s %d" % (key, held + 1)).encode())
    finally:
        os.close(mfd)
    return json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": GATE_TEXT}}, separators=(",", ":"))

def nudge():
    # 계획 재촉(live-surface.md R28): 이번 턴의 2번째 실제 도구 호출(post)인데 이번 턴 서피스 put·patch 가 없으면, 턴마다 한 번만 additionalContext 를 낸다.
    # 서피스 서버가 실제로 붙은 세션(MARU_SURFACE 있음, maru-claude.sh 가 준 MARU_SURFACE_MCP=1, MARU_NO_SURFACE_MCP 아님)만. 하위 에이전트 안 호출·서피스·ToolSearch·TodoWrite·Task*·AskUserQuestion 은 세지 않는다.
    if kind != "post" or trunc or o.get("agent_id"):
        return ""
    if not surface_session():
        return ""
    if tool.startswith("mcp__maru__surface_") or tool in NUDGE_SKIP or tool.startswith("TaskCreate") or tool in ("TaskUpdate", "TaskList", "TaskGet", "TaskOutput", "TaskStop"):
        return ""
    ua = turn_user_at()
    if ua is None:
        return ""
    mk = os.path.join(dirpath, sid + ".nudge")
    key = repr(ua)
    try:
        if open(mk, "r").read(64).strip() == key:
            return ""   # 이 턴에는 이미 냈다
    except OSError:
        pass
    n = 1   # 지금 호출
    for ln in tail_lines(path):
        try:
            e = json.loads(ln)
        except Exception:
            continue
        if (isinstance(e, dict) and e.get("k") == "post" and not e.get("ag") and isinstance(e.get("at"), (int, float)) and e["at"] >= ua
                and isinstance(e.get("tool"), str) and not e["tool"].startswith("mcp__maru__surface_") and e["tool"] not in NUDGE_SKIP
                and not e["tool"].startswith("Task") and e.get("id") != tid):
            n += 1
    if n < 2:
        return ""
    if turn_has_surface(ua):
        return ""   # 이번 턴 서피스가 있다
    mfd = os.open(mk, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, 0o600)
    try:
        os.write(mfd, key.encode())
    finally:
        os.close(mfd)
    return json.dumps({"hookSpecificOutput": {"hookEventName": "PostToolUse", "additionalContext": NUDGE_TEXT}}, separators=(",", ":"))

try:
    gate_out = gate()
except Exception:
    gate_out = ""
if gate_out:
    sys.stdout.write(gate_out + "\n")   # 막은 호출은 활동 기록에 남기지 않는다(뒤따르는 post 가 없다)
    sys.stdout.flush()
    sys.exit(0)
def late():
    # 작은 모델이 옆에서 찾은 기억(memory-search.md S17): 찾는 중이거나 찾아 둔 것이 있을 때만 ctxdelta 를 읽는다. 하위 에이전트의 호출에는 넣지 않는다
    if kind != "pre" or trunc or o.get("agent_id"):
        return None
    data = os.path.dirname(os.path.dirname(dirpath))
    p = os.path.join(data, "state", "pick", "late", sid + ".json")
    if not os.path.lexists(p):
        try:   # 방금 다른 호출에 내줬으면(2초 안) 같은 메시지의 고치는 호출인지 late_hook 이 본다
            if time.time() - os.lstat(p + ".told").st_mtime > 2:
                return None
        except OSError:
            return None
    sys.path.insert(0, sys.argv[3])
    import ctxdelta
    return ctxdelta.late_hook(data, sid, tool, o.get("tool_input"))

try:
    late_out = late()
except Exception:
    late_out = None
if late_out:
    sys.stdout.write(json.dumps(late_out, ensure_ascii=False, separators=(",", ":")) + "\n")
    sys.stdout.flush()
    if "permissionDecision" in late_out["hookSpecificOutput"]:
        sys.exit(0)   # 멈춘 호출은 활동 기록에 남기지 않는다(gate 와 같다)
try:
    nudge_out = nudge()
except Exception:
    nudge_out = ""
if nudge_out:
    sys.stdout.write(nudge_out + "\n")
    sys.stdout.flush()

try:
    st = os.lstat(path)
except FileNotFoundError:
    st = None
if st is not None:
    if not stat.S_ISREG(st.st_mode):
        sys.exit(0)
    if st.st_size > SMALL:
        # 줄이기는 잠금 안에서만 한다. 못 잡으면(0.5초) 줄이기를 건너뛰고 덧붙이기만 한다.
        lfd = lock_act()
        if lfd is not None:
            try:
                if shrink():
                    sys.exit(0)
            finally:
                os.close(lfd)   # 닫으면 잠금도 풀린다
# 평소: 파일을 읽지 않고 O_APPEND 로 한 줄만 덧붙인다
fd = os.open(path, os.O_RDWR | os.O_APPEND | os.O_CREAT | os.O_NOFOLLOW, 0o600)
try:
    os.fchmod(fd, 0o600)
    size = os.fstat(fd).st_size
    if size > 0 and os.pread(fd, 1, size - 1) != b"\n":
        data = b"\n" + data   # 끊긴 마지막 줄 뒤에서 줄을 바꾼다
    os.write(fd, data)
finally:
    os.close(fd)
EOF_ACT
  # 표준출력은 계획 재촉 JSON 한 줄(post, R28)과 계획 먼저 JSON 한 줄(pre, R30), 옆에서 찾은 기억 한 줄(pre, memory-search S17)만 그대로 낸다. 그 밖의 출력은 버린다.
  nout=$("$py" -I -S -c "$ACT" "$role" "$dir" "$here" 2>/dev/null)
  case "$role:$nout" in
    'post:{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"'*'"}}') printf '%s\n' "$nout" ;;
    'pre:{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"'*'"}}') printf '%s\n' "$nout" ;;
    'pre:{"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"'*'"}}') printf '%s\n' "$nout" ;;   # 옆에서 찾은 기억(memory-search.md S17)
  esac
  exit 0
fi

# user·assistant: 입력을 4194304바이트까지 읽는다(끝에 x 를 붙여 마지막 줄바꿈이 깎이지 않게 하고, 바이트 수로 상한에 닿았는지 본다)
input=""; hitlimit=0
{ input=$(head -c 4194304 2>/dev/null; printf x); cat >/dev/null 2>&1; } 2>/dev/null
input=${input%x}
[ "$(printf '%s' "$input" | LC_ALL=C wc -c | tr -d ' ')" -ge 4194304 ] 2>/dev/null && hitlimit=1
[ -n "$input" ] || exit 0
# 체크리스트 끝맺음(live-surface.md R38, 2026-12-21 사용자 지적: 총괄의 체크리스트가 「확인 안 됨」으로 끝남): Stop 에서 이번 턴 서피스에
# 작업 id 없는 wait·run 항목이 남았으면 턴마다 한 번 끝내기를 막고(decision block) 그 항목을 ok·fail·skip 으로 patch 하게 한다.
# 답 글은 아래에서 그대로 기록하므로 사용자는 바로 본다. 다시 불린 Stop(stop_hook_active)은 막지 않는다(되풀이 없음).
# 아래 heredoc(EOF_STOP)은 파이썬 본문이다. 앵커 자리 `def open_items():` 가 그 안에 있어 heredoc 바로 위에 둔다.
# @MX:ANCHOR [surf-stop-check] 끝난 턴에 열린 체크리스트 항목이 남으면 한 번 막고 정리하게 한다(heredoc 안 def open_items)
# @MX:SPEC docs/specs/live-surface.md
stopout=""
if [ "$role" = assistant ] && [ -n "${MARU_SURFACE:-}" ] && [ "${MARU_SURFACE_MCP:-}" = 1 ] && [ "${MARU_NO_SURFACE_MCP:-}" != 1 ]; then
  STOPPY=""
  read -r -d '' STOPPY <<'EOF_STOP'
import json, os, re, stat, sys
dirpath = sys.argv[1]
SID_RE = re.compile(r"[A-Za-z0-9-]{8,64}")
o = json.loads(sys.stdin.buffer.read())
if not isinstance(o, dict) or o.get("stop_hook_active") is True or o.get("agent_id"):
    sys.exit(0)
sid = o.get("session_id")
if not (isinstance(sid, str) and SID_RE.fullmatch(sid)):
    sys.exit(0)

def tail_lines(p, n=524288):
    try:
        fd = os.open(p, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except OSError:
        return []
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            return []
        sz = os.fstat(fd).st_size
        os.lseek(fd, max(0, sz - n), 0)
        return os.read(fd, n).split(b"\n")
    finally:
        os.close(fd)

def jl(lines):
    for ln in lines:
        try:
            e = json.loads(ln)
        except Exception:
            continue
        if isinstance(e, dict):
            yield e

ua = None
last = None
for e in jl(tail_lines(os.path.join(dirpath, sid + ".talk.jsonl"))):
    if e.get("role") in ("user", "assistant"):
        last = e["role"]
        if e["role"] == "user" and isinstance(e.get("at"), (int, float)):
            ua = float(e["at"])
if ua is None or last != "user":
    sys.exit(0)   # 이번 턴의 답이 이미 적혔거나(사용자 말 없는 알림 턴) 질문이 없다

def open_items():
    # 이번 턴(user at 1초 전 이후)의 put·patch 로 steps 항목 상태를 다시 짓고, 화면에 남을 서피스의 작업 id 없는 wait·run 항목을 돌려준다
    sf = {}      # s -> {"parts": {pid: [items]}, "other": bool, "seq": put 순번}
    seq = 0
    for e in jl(tail_lines(os.path.join(dirpath, (os.environ.get("MARU_APP_SESSION") or sid) + ".surf.jsonl"))):
        if e.get("op") == "hello":
            continue
        if not isinstance(e.get("at"), (int, float)) or e["at"] < ua * 1000 - 1000 or not isinstance(e.get("s"), str):
            continue
        s = sf.setdefault(e["s"], {"parts": {}, "other": False, "seq": 0})
        if e.get("op") == "put":
            seq += 1
            s["seq"] = seq
            for p in e.get("parts") or []:
                if not isinstance(p, dict) or not isinstance(p.get("id"), str):
                    continue
                if p.get("t") == "steps":
                    s["parts"][p["id"]] = [dict(i) for i in p.get("items") or [] if isinstance(i, dict) and isinstance(i.get("id"), str)]
                else:
                    s["other"] = True
        elif e.get("op") == "patch":
            for pt in e.get("patches") or []:
                if not isinstance(pt, dict) or not isinstance(pt.get("id"), str) or not isinstance(pt.get("set"), dict):
                    continue
                pid, _, iid = pt["id"].partition(".")
                if not iid:
                    hits = [(k, v) for k, v in s["parts"].items() for i in v if i["id"] == pid]
                    if len(hits) != 1:
                        continue
                    pid, iid = hits[0][0], pt["id"]
                for i in s["parts"].get(pid, []):
                    if i["id"] == iid:
                        st = pt["set"].get("state")
                        if st in ("wait", "run", "ok", "fail", "skip"):
                            i["state"] = st
                        if "task" in pt["set"]:
                            i["task"] = pt["set"]["task"] or None
    # R31: steps 만 가진 서피스가 둘 이상이면 앱은 마지막 put 만 남긴다
    only = [k for k, v in sf.items() if v["parts"] and not v["other"]]
    keep = max(only, key=lambda k: sf[k]["seq"]) if only else None
    out = []
    for k, v in sf.items():
        if not v["other"] and k != keep:
            continue
        for pid, items in v["parts"].items():
            for i in items:
                if i.get("state", "wait") in ("wait", "run") and not i.get("task"):
                    lab = i.get("label") if isinstance(i.get("label"), str) else ""
                    out.append('%s %s.%s "%s"' % (k, pid, i["id"], lab[:40].replace('"', "'")))
    return out

items = open_items()
if not items:
    sys.exit(0)
mk = os.path.join(dirpath, sid + ".stopchk")
key = repr(ua)
try:
    if open(mk, "r").read(64).strip() == key:
        sys.exit(0)   # 이 턴에는 이미 한 번 막았다
except OSError:
    pass
mfd = os.open(mk, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, 0o600)
try:
    os.write(mfd, key.encode())
finally:
    os.close(mfd)
reason = ("Maru checklist check: these checklist items are still open and the user will see them as 'unconfirmed': " + "; ".join(items[:8]) + ". "
          "Call surface_patch once now and set each one: ok if it is done (handing work to a child session counts as done once maru open or maru tell succeeded), "
          "fail if it failed, skip if you dropped it; if it really keeps running in the background, set its task instead. "
          "Your answer is already on screen: after the patch, end the turn without writing any more text. Do not mention this check.")
print(json.dumps({"decision": "block", "reason": reason}, ensure_ascii=False, separators=(",", ":")))
EOF_STOP
  stopout=$(printf '%s' "$input" | "$py" -I -S -c "$STOPPY" "$dir" 2>/dev/null)
  case "$stopout" in '{"decision":"block","reason":"Maru checklist check'*'"}') ;; *) stopout="" ;; esac
fi
# 아래 `python -c '...'` 작은따옴표 문자열은 파이썬 본문이다. 앵커 자리 `MAXTEXT, MAXREAD, HIGH, KEEP = ` 가 그 안에 있어 문자열 바로 위에 둔다.
# @MX:ANCHOR [read-talk-hook] 기록 줄 한도(글 200000자, 줄 240, 남길 200줄)를 정한다(아래 python 문자열 안 MAXTEXT 줄)
# @MX:SPEC docs/specs/reading-view.md
printf '%s' "$input" | "$py" -I -c '
import json, os, re, stat, sys, time, fcntl
role, dirpath, hit = sys.argv[1], sys.argv[2], sys.argv[3] == "1"
SID_RE = re.compile(r"[A-Za-z0-9-]{8,64}")
SID_FIND = re.compile(r"\"session_id\"\s*:\s*\"([A-Za-z0-9-]{8,64})\"")
MAXTEXT, MAXREAD, HIGH, KEEP = 200000, 64 * 1024 * 1024, 240, 200
BIG, KEEPBYTES = 8 * 1024 * 1024, 6 * 1024 * 1024
lost = False
raw = sys.stdin.buffer.read()
try:
    o = json.loads(raw)
except Exception:
    if not hit:
        sys.exit(0)
    lost = True   # 입력이 상한에서 잘려 글을 알 수 없다: 표지 줄만 쓴다
sid = None
if lost:
    m = SID_FIND.search(raw.decode("utf-8", "replace"))   # 잘린 입력: 원문에서 session_id 값을 찾는다
    sid = m.group(1) if m else None
elif isinstance(o, dict):
    v = o.get("session_id")
    sid = v if isinstance(v, str) and SID_RE.fullmatch(v) else None
if sid is None:
    sys.exit(0)   # 세션 id 가 없거나 형식이 틀리면 쓰지 않는다
path = os.path.join(dirpath, sid + ".talk.jsonl")

REACT_LINE = re.compile(r"^<!--\s*maru-react:\s*(\S+)\s*-->$")
def react_ok(e):
    # 앱의 readReactValid 보다 좁게: 그림 문자 영역(U+1F000~1FAFF)·기호(U+2600~27BF)·ZWJ·변형 선택자·키캡만, 32자까지
    if not e or len(e) > 32:
        return False
    for ch in e:
        c = ord(ch)
        if not (0x1F000 <= c <= 0x1FAFF or 0x2600 <= c <= 0x27BF or c in (0x200D, 0xFE0F, 0x20E3)):
            return False
    return any(0x1F000 <= ord(ch) <= 0x1FAFF or ord(ch) == 0xFE0F for ch in e)
def react_of(text):
    # 글의 첫·마지막 내용 줄이 반응 표지 줄이면 그 이모지, 아니면 ""
    ls = [x.strip() for x in text.split("\n") if x.strip()]
    for x in (ls[:1] + ls[-1:]) if ls else []:
        m = REACT_LINE.match(x)
        if m and react_ok(m.group(1)):
            return m.group(1)
    return ""
def react_fill(o, t):
    # 최종 답변에 반응 표지가 없으면 대화 기록(transcript_path) 꼬리에서 마지막 사용자 질문 뒤의 답변 글 조각을 보고 첫 표지를 찾아 앞에 붙인다
    try:
        if react_of(t):
            return t
        tp = o.get("transcript_path")
        if not isinstance(tp, str) or not os.path.isabs(tp) or not tp.endswith(".jsonl") or len(tp) > 1024:
            return t
        fd = os.open(tp, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        try:
            st = os.fstat(fd)
            if not stat.S_ISREG(st.st_mode):
                return t
            n = min(st.st_size, 512 * 1024)
            os.lseek(fd, st.st_size - n, 0)
            buf = b""
            while len(buf) < n:
                b = os.read(fd, n - len(buf))
                if not b:
                    break
                buf += b
        finally:
            os.close(fd)
        rows = buf.decode("utf-8", "replace").split("\n")
        if n < st.st_size:
            rows = rows[1:]
        found = ""
        for r in reversed(rows):
            if not r or len(r) > (1 << 20):
                continue
            try:
                x = json.loads(r)
            except Exception:
                continue
            msg = x.get("message") if isinstance(x, dict) else None
            if not isinstance(msg, dict) or x.get("isSidechain") is True:
                continue
            c = msg.get("content")
            if x.get("type") == "user":
                if x.get("isMeta") is True:
                    continue
                if isinstance(c, list) and any(isinstance(b, dict) and b.get("type") == "tool_result" for b in c):
                    continue
                break
            if x.get("type") != "assistant" or not isinstance(c, list):
                continue
            for b in c:
                if isinstance(b, dict) and b.get("type") == "text" and isinstance(b.get("text"), str):
                    e = react_of(b["text"])
                    if e:
                        found = e
                        break
        return ("<!-- maru-react: " + found + " -->\n" + t) if found else t
    except Exception:
        return t

rec = {"v": 1, "at": int(time.time()), "role": role}
if lost:
    t = ""
    rec["text"] = ""
    rec["lost"] = True
else:
    if not isinstance(o, dict):
        sys.exit(0)
    t = o.get("prompt" if role == "user" else "last_assistant_message")
    if not isinstance(t, str) or not t.strip():
        sys.exit(0)
    t = t.encode("utf-8", "replace").decode("utf-8")   # JSON 의 \ud800 같은 짝 없는 서로게이트는 ? 로 바꾼다(UTF-8 로 쓸 수 있게)
    if role == "assistant":
        t = react_fill(o, t)   # 도구를 쓰기 전에 먼저 낸 반응 표지 줄(R42)을 최종 답변 첫 줄로 옮긴다
    cut = len(t) > MAXTEXT
    if cut:
        t = t[:MAXTEXT]   # 코드포인트 단위라 서로게이트 쌍이 갈라지지 않는다
    rec["text"] = t
    if cut:
        rec["cut"] = True
data = (json.dumps(rec, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")

if role == "user":
    # 새 질문이 오면 그 세션의 활동 기록(.act.jsonl)을 비운다(한 턴의 활동만 담는다). 단 30분 안의 끝난 Agent·Task 호출 줄은 남긴다(작업 중인 에이전트의 설명, R44). 없으면 만들지 않고, 링크·일반 파일이 아니면 건드리지 않는다.
    # 줄이기(pre·post)와 겹치지 않게 <세션 id>.act.lock 에 잠금을 건다(0.5초까지 다시 시도, 못 잡아도 비운다). 잠금 파일은 지우지 않고 둔다(크기 0).
    apath = os.path.join(dirpath, sid + ".act.jsonl")
    lfd = None
    try:
        if stat.S_ISREG(os.lstat(apath).st_mode):
            try:
                lfd = os.open(os.path.join(dirpath, sid + ".act.lock"), os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
                if not stat.S_ISREG(os.fstat(lfd).st_mode):
                    raise OSError("not regular")
                os.fchmod(lfd, 0o600)
                end = time.time() + 0.5
                while True:
                    try:
                        fcntl.flock(lfd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                        break
                    except OSError:
                        if time.time() >= end:
                            break
                        time.sleep(0.01)
            except Exception:
                pass
            keep = b""
            rows = []
            try:
                # 앞 턴에 띄운 에이전트의 설명(R44): 30분 안의 끝난(pre·post 짝) Agent·Task 호출 줄만 남긴다(최대 32줄). 서브에이전트 안 호출(ag)은 남기지 않는다
                if os.lstat(apath).st_size <= 4 * 1024 * 1024:
                    rfd = os.open(apath, os.O_RDONLY | os.O_NOFOLLOW)
                    try:
                        with os.fdopen(rfd, "rb") as rf:
                            rows = rf.read().split(b"\n")
                    except Exception:
                        rows = []
                    lim = time.time() - 1800
                    blim = time.time() - 6 * 3600   # 백그라운드 작업 줄(bg)은 6시간 남긴다(live-surface.md R27)
                    cand = []
                    for ln in rows:
                        try:
                            j = json.loads(ln)
                        except Exception:
                            continue
                        if (isinstance(j, dict) and "ag" not in j
                                and j.get("k") in ("pre", "post") and isinstance(j.get("at"), (int, float)) and isinstance(j.get("id"), str)
                                and ((j.get("tool") in ("Agent", "Task") and j["at"] >= lim) or (j.get("bg") is True and j["at"] >= blim))):
                            cand.append((j["id"], j["k"], ln))
                    pre_ids = {i for i, k, _ in cand if k == "pre"}
                    post_ids = {i for i, k, _ in cand if k == "post"}
                    both = pre_ids & post_ids
                    kept = [ln for i, k, ln in cand if i in both][-32:]
                    if kept:
                        keep = b"\n".join(kept) + b"\n"
            except Exception:
                keep = b""
            try:
                # 지난 턴 활동(R33b): 메인 세션의 pre·post 줄만 <세션 id>.act-past.jsonl 에 덧붙인다. 512KB 를 넘으면 앞에서부터 버려 384KB 이하로
                # 앞서 옮긴 마지막 줄의 시각보다 뒤의 줄만 옮긴다(활동 파일에 남겨 둔 에이전트·bg 줄을 턴마다 다시 쌓지 않게)
                ppath = os.path.join(dirpath, sid + ".act-past.jsonl")
                last_at = 0
                pfd = os.open(ppath, os.O_RDWR | os.O_CREAT | os.O_APPEND | os.O_NOFOLLOW, 0o600)
                try:
                    if not stat.S_ISREG(os.fstat(pfd).st_mode):
                        raise OSError("not regular")
                    os.fchmod(pfd, 0o600)
                    psize = os.fstat(pfd).st_size
                    if psize:
                        os.lseek(pfd, max(0, psize - 8192), os.SEEK_SET)
                        for pl in os.read(pfd, 8192).split(b"\n"):
                            try:
                                pj = json.loads(pl)
                                if isinstance(pj, dict) and isinstance(pj.get("at"), (int, float)):
                                    last_at = max(last_at, pj["at"])
                            except Exception:
                                pass
                    past = []
                    for ln in rows:
                        try:
                            j = json.loads(ln)
                        except Exception:
                            continue
                        if (isinstance(j, dict) and "ag" not in j and j.get("v") == 1 and j.get("k") in ("pre", "post")
                                and isinstance(j.get("at"), (int, float)) and j["at"] > last_at):
                            past.append(ln.strip())
                    if past:
                        os.write(pfd, b"\n".join(past) + b"\n")
                    big = os.fstat(pfd).st_size > 512 * 1024
                    if big:
                        # 줄이기는 임시 파일에 쓰고 바꿔 끼운다(읽는 쪽이 빈 파일을 보지 않게)
                        os.lseek(pfd, 0, os.SEEK_SET)
                        buf = b""
                        while True:
                            chunk = os.read(pfd, 1 << 20)
                            if not chunk:
                                break
                            buf += chunk
                        tail = buf[-384 * 1024:]
                        nl = tail.find(b"\n")
                        tail = tail[nl + 1:] if (nl >= 0 and len(buf) > len(tail)) else tail
                        ptmp = "%s.tmp.%d" % (ppath, os.getpid())
                        tfd = os.open(ptmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
                        try:
                            os.write(tfd, tail)
                        finally:
                            os.close(tfd)
                        try:
                            os.rename(ptmp, ppath)
                        except Exception:
                            try:
                                os.unlink(ptmp)
                            except Exception:
                                pass
                finally:
                    os.close(pfd)
            except Exception:
                pass
            wfd = os.open(apath, os.O_WRONLY | os.O_TRUNC | os.O_NOFOLLOW)
            try:
                if keep:
                    os.write(wfd, keep)
            finally:
                os.close(wfd)
    except Exception:
        pass
    finally:
        if lfd is not None:
            try:
                os.close(lfd)
            except Exception:
                pass

def write_all(fd, b):
    mv = memoryview(b)
    while len(mv):
        n = os.write(fd, mv)
        mv = mv[n:]

def replace_with(content):
    tmp = "%s.tmp.%d" % (path, os.getpid())
    try:
        os.unlink(tmp)
    except OSError:
        pass
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    try:
        try:
            write_all(fd, content)
        finally:
            os.close(fd)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)   # 쓰다 실패하면 임시 파일을 지운다
        except OSError:
            pass
        raise

old = b""
try:
    st = os.lstat(path)
except FileNotFoundError:
    st = None
if st is not None:
    if not stat.S_ISREG(st.st_mode):
        sys.exit(0)
    if st.st_size > MAXREAD:
        # 비정상으로 큰 파일: 읽지 않고 새 줄 하나만 든 파일로 바꾼다
        try:
            replace_with(data)
        except Exception:
            pass
        sys.exit(0)
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        old = os.read(fd, 1048576)
        while len(old) <= MAXREAD:
            more = os.read(fd, 1048576)
            if not more:
                break
            old += more
    finally:
        os.close(fd)
    if len(old) > MAXREAD:
        try:
            replace_with(data)
        except Exception:
            pass
        sys.exit(0)
    lines = old.split(b"\n")
    if lines and lines[-1] == b"":
        lines.pop()
    if lines:
        try:
            last = json.loads(lines[-1])
        except Exception:
            last = None
        if isinstance(last, dict) and last.get("role") == role:
            if lost:
                if last.get("lost") is True:
                    sys.exit(0)   # lost 줄 거듭 쓰기 방지
            elif last.get("text") == t:
                sys.exit(0)   # 같은 내용 거듭 쓰기 방지
            elif role == "assistant" and isinstance(o, dict) and o.get("stop_hook_active") is True and len(t.strip()) <= 120:
                sys.exit(0)   # 체크리스트 끝맺음(R38)으로 다시 불린 Stop 의 짧은 맺음말: 답은 이미 적혔다
    if len(lines) + 1 > HIGH or len(old) + len(data) > BIG:
        # 새 줄부터 거꾸로 모은다: 200줄 이하, 합계 6MB 이하(가장 최근 줄 하나는 크기와 무관하게 남김)
        kept = [data]
        total = len(data)
        for ln in reversed(lines):
            if not ln:
                continue
            if len(kept) >= KEEP or total + len(ln) + 1 > KEEPBYTES:
                break
            kept.append(ln + b"\n")
            total += len(ln) + 1
        kept.reverse()
        try:
            replace_with(b"".join(kept))
            sys.exit(0)
        except Exception:
            pass   # 정리에 실패해도 기록은 멈추지 않는다: 아래에서 덧붙인다
    if old and not old.endswith(b"\n"):
        data = b"\n" + data   # 끊긴 마지막 줄 뒤에서 줄을 바꾼다
fd = os.open(path, os.O_WRONLY | os.O_APPEND | os.O_CREAT | os.O_NOFOLLOW, 0o600)
try:
    os.fchmod(fd, 0o600)
    os.write(fd, data)
finally:
    os.close(fd)
' "$role" "$dir" "$hitlimit" >/dev/null 2>&1
[ -n "$stopout" ] && printf '%s\n' "$stopout"   # 기록을 마친 뒤 끝내기를 막는다(R38)
exit 0
