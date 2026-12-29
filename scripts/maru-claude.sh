#!/bin/bash
# @MX:NOTE 마루 세션 실행기: 스쿼드·훅·화면 블록 지시문을 붙여 claude 를 exec 한다
# @MX:SPEC docs/specs/app-shell.md
# 마루 세션 실행기: 스쿼드(scripts/squads.py json)가 있으면 `claude --agents <JSON>` 으로, 아니면 그냥 `claude` 로 exec 한다.
# 스쿼드 문제(python3 없음·검증 실패·JSON 이상)로 마루가 못 뜨는 일은 없어야 한다: 어떤 실패든 스쿼드 없이 실행한다.
# 받은 인자는 그대로 claude 에 넘긴다(앱이 할 일의 원래 세션을 이어 열 때 `--resume <uuid>` 가 여기로 온다). 스쿼드 유무와 무관하다.
# 시험용: MARU_NO_SQUADS=1 이면 스쿼드를 붙이지 않는다.
# 하위 세션(앱이 마루의 요청으로 연 작업 공간): MARU_CHILD_PROMPT_FILE(앱이 $MARU_DATA/state/app/prompts/ 에 둔 초기 프롬프트 파일)이 검증을 통과하면
# 내용을 읽고 파일을 지운 뒤 `claude … -- <프롬프트>` 로 넘긴다(프롬프트는 셸 명령줄이 아니라 argv 한 개로만 간다).
# 잘못된 파일이면 stderr 한 줄을 남기고, 빈 세션으로 조용히 뜨지 않게 고정 안내문을 첫 입력으로 넣는다. 이 환경변수는 claude 와 그 자식에게 넘기지 않는다.
# 하위 세션의 팀(MARU_CHILD_SQUAD=<slug>, 처음 보는 폴더는 앱이 사용자 확인을 거쳐, 연 적 있는 폴더는 요청대로 정한다): slug 형식이 맞고 `squads.py session-agent <slug>` 가 sq-<slug>-session 을 내줄 때만(그 스쿼드가 JSON 에 실제로 담길 때) `--agent sq-<slug>-session` 을 붙여
# 세션의 메인 스레드가 그 스쿼드 총괄로 돌게 한다(사용자와 직접 대화하는 메인 세션용 에이전트). 아니면 무시하고 stderr 한 줄만 남긴다(세션은 그대로 뜬다). 이 환경변수도 claude 와 그 자식에게 넘기지 않는다.
# (MARU_CHILD_ADD_DIR 는 더 이상 쓰지 않는다: 하위 세션은 설계 문서를 세션 시작 컨텍스트로만 받는다. 값이 있어도 무시한다.)
SCRIPTS=$(cd "${BASH_SOURCE[0]%/*}" 2>/dev/null && pwd -P) || SCRIPTS=""
# @MX:ANCHOR [child-wrapper] 프롬프트 파일과 팀 환경변수를 받아 claude 인자로 바꾼다
# @MX:SPEC docs/specs/child-sessions.md
pfile=${MARU_CHILD_PROMPT_FILE:-}
unset MARU_CHILD_PROMPT_FILE
csq=${MARU_CHILD_SQUAD:-}
unset MARU_CHILD_SQUAD
json=""; lib_ok=""
# @MX:WARN 스쿼드 준비가 실패해도 마루 세션이 뜨는 폴백을 지킨다
# @MX:REASON 이 폴백이 깨지면 스쿼드 문제 하나로 마루 세션이 뜨지 않는다
if [ -n "$SCRIPTS" ] && [ -z "${MARU_NO_SQUADS:-}" ]; then
  # lib.sh 가 python3 를 실제로 실행해 보고(필요하면 폴백 경로를 PATH 앞에 둠) 판정한다. 실패하면 스쿼드 없이 간다.
  # 변경분 훅의 빠른 길 열쇠(R24a)에 넣을, lib.sh 가 읽기 전의 값(lib.sh 는 MEM·PROJECTS 를 내보내지 않으므로 훅은 이 원래 값을 본다)
  _hk_pre="${MEM:-}|${PROJECTS:-}|${HOME:-}"
  if MARU_LIB_SOFT=1 . "$SCRIPTS/lib.sh" 2>/dev/null; then
    lib_ok=1
    export MARU_HOME MARU_DATA
    # 앱으로 설치한 맥에는 ~/.local/bin/maru 링크(install.sh --with-cli)가 없다. 세션이 maru 명령을 찾게 이 저장소의 bin 을 PATH 맨 뒤에 붙인다(cli-install R24)
    case ":$PATH:" in *":$MARU_HOME/bin:"*) ;; *) PATH="$PATH:$MARU_HOME/bin"; export PATH ;; esac
    # 매 턴 도는 변경분 훅(context-delta.sh)이 lib.sh 를 다시 읽지 않게(맥에서 턴마다 약 0.2초) 여기서 푼 값을 넘긴다(memory-loop R24a).
    # 언어는 lib.sh 가 MARU_LANG 으로 내보내므로 따로 넘기지 않는다. 열쇠가 훅 환경과 다르면(다른 칸·data·기억 폴더로 물려받음) 훅은 lib.sh 를 읽는다.
    MARU_HOOK_MEM=$MEM MARU_HOOK_PY=$(command -v python3 2>/dev/null) || MARU_HOOK_PY=""
    MARU_HOOK_KEY="$MARU_HOME|$MARU_DATA|${CLAUDE_CONFIG_DIR:-}|${MARU_SPACE:-}|$_hk_pre"
    export MARU_HOOK_MEM MARU_HOOK_PY MARU_HOOK_KEY
    # @MX:ANCHOR [squad-launch-json] JSON 생성 실패를 빈 값으로 삼켜 폴백한다
    # @MX:SPEC docs/specs/squads.md
    json=$(python3 -I "$SCRIPTS/squads.py" json </dev/null) || json=""
  fi
fi
# 초기 프롬프트는 기억 폴더 검증(lib.sh)과 무관하게 처리한다: 쓸 python3 는 agent-state.sh 와 같은 방식으로 따로 찾는다(/usr/bin 셔임은 쓰지 않음).
find_py() {
  local d dirs
  IFS=: read -r -a dirs <<< "${MARU_TOOL_DIRS-/Library/Developer/CommandLineTools/usr/bin:/opt/homebrew/bin:/usr/local/bin}"
  for d in ${dirs[@]+"${dirs[@]}"}; do
    [ -n "$d" ] && [ "$d" != /usr/bin ] && [ -x "$d/python3" ] && { printf '%s' "$d/python3"; return 0; }
  done
  d=$(command -v python3 2>/dev/null); [ -n "$d" ] && [ "$d" != /usr/bin/python3 ] && printf '%s' "$d"
}
post=()
if [ -n "$pfile" ]; then
  py=""; [ -n "$SCRIPTS" ] && py=$(find_py)
  dd=${MARU_DATA:-$(dirname "$SCRIPTS")/data}
  if [ -n "$pfile" ]; then
    # 끝에 x 를 붙여 받아 $(...) 가 끝 개행을 지우지 못하게 한다(프롬프트는 바이트 그대로)
    if [ -n "$py" ] && p=$(MARU_DATA="$dd" "$py" -I "$SCRIPTS/child.py" take-prompt "$pfile" && printf x); then post=(-- "${p%x}")
    else
      # 쓸 수 없으면 빈 세션으로 조용히 뜨지 않게, 고정된 안내를 첫 입력으로 넣는다(파일은 앱이 정리하도록 그대로 둔다).
      [ -n "$py" ] || echo "마루: 초기 프롬프트 파일을 무시합니다(python3 없음). / Maru: ignoring the initial prompt file (no python3)." >&2
      # 안내문 언어: MARU_LANG 이 ko|en 이면 그대로, 아니면 lib.sh 와 같은 순서(profile.json 의 lang → ko)로 child.py 가 정한다(lib.sh 를 부르지 않는다).
      nl=${MARU_LANG:-}
      case "$nl" in ko|en) ;; *) nl=""; [ -n "$py" ] && nl=$(MARU_DATA="$dd" "$py" -I "$SCRIPTS/child.py" lang 2>/dev/null) ;; esac
      if [ "$nl" = en ]; then post=(-- "Maru could not read the instructions it handed over. Please tell the user.")
      else post=(-- "마루가 맡긴 지시를 읽지 못했습니다. 사용자에게 알려 주세요."); fi
    fi
  fi
fi
agent=()
if [ -n "$csq" ]; then
  # slug 검사: 문자 범위(a-z)는 로캘에 따라 달라질 수 있어 허용 문자를 그대로 적는다. 1~20자, 첫 글자는 하이픈이 아님
  case "$csq" in
    ''|-*|*[!abcdefghijklmnopqrstuvwxyz0123456789-]*) csq_ok="" ;;
    *) csq_ok=1; [ ${#csq} -le 20 ] || csq_ok="" ;;
  esac
  sess=""
  # 어떤 에이전트를 쓸지는 squads.py 가 정한다: 그 slug 가 JSON 에 실제로 담기는 스쿼드일 때만 sq-<slug>-session(메인 스레드용)을 출력한다(아니면 출력 없이 실패).
  # 래퍼가 JSON 키를 접두로 짐작하지 않는다(다른 스쿼드의 팀원 이름과 겹칠 수 있다). 값은 argv 배열로만 넘긴다.
  if [ -n "$csq_ok" ] && [ -n "$json" ] && [ -n "$lib_ok" ]; then
    # @MX:ANCHOR [squad-launch-session] --agent 를 붙일지 정한다
    # @MX:SPEC docs/specs/squads.md
    sess=$(python3 -I "$SCRIPTS/squads.py" session-agent "$csq" </dev/null 2>/dev/null) || sess=""
    [ "$sess" = "sq-$csq-session" ] || sess=""
    # @MX:WARN session-agent 호출 뒤 지금 쓰는 JSON 에 그 에이전트 키가 있는지 다시 확인한다
    # @MX:REASON 두 번 읽는 사이에 스쿼드가 바뀌어도 없는 에이전트를 --agent 로 넘기지 않게 한다
    case "$json" in *"\"$sess\":{"*) ;; *) sess="" ;; esac   # 두 번 읽는 사이에 바뀌었을 때를 대비해 지금 쓰는 JSON 에도 그 키가 있는지 확인
  fi
  if [ -n "$sess" ]; then agent=(--agent "$sess")
  else echo "마루: 요청된 팀을 쓸 수 없어 팀 없이 시작합니다. / Maru: the requested team is not available; starting without a team." >&2; fi
fi
# 앱 세션용 `--settings <JSON>`(전역 설정은 건드리지 않는다. 그 폴더의 자체 설정·훅과는 합쳐진다). 두 부분이 있고 둘 다 python3 가 없거나 JSON 을 못 만들면 붙이지 않고 그대로 실행한다.
#  1) 상태 훅(마루 폴더 밖 세션): 앱이 띄운 세션(MARU_APP_SESSION)이 마루 저장소 밖 폴더에서 돌면 저장소의 프로젝트 설정(.claude/settings.json)이 실리지 않아
#     앱이 상태를 알 수 없다. 그 세션에 agent-state.sh 훅을 붙인다(PreToolUse·PostToolUse·UserPromptSubmit 은 busy: 권한 확인 창은 도구 호출 때 뜨므로, Claude 가 스스로 시작한 턴에서도 창이 뜨기 전에 busy 가 된다). 저장소 루트 폴더에서는 프로젝트 설정의 훅이 이미 돌므로 붙이지 않는다. 그 밖의 모든 폴더(저장소의 하위 폴더 포함:
#     Claude Code 는 시작한 폴더의 .claude/settings.json 만 읽는다)에 붙인다. 붙였으면 data/state/app/<id>.hooked 표지를 남겨 앱이 훅이 붙은 세션임을 알게 한다(표지가 없으면 앱은 예전처럼 상태 알 수 없음으로 본다).
#     같은 조건에서 UserPromptSubmit·Stop 에 talk-log.sh 훅(timeout 5)도 붙여 질문·최종 답변을 data/state/app/<id>.talk.jsonl 에 남긴다(앱 읽기 화면용). MARU_NO_TALK_LOG=1 이면 붙이지 않는다.
#     PreToolUse·PostToolUse 에도 같은 조건으로 talk-log.sh pre/post(timeout 5)를 상태 훅 뒤에 붙여 도구 활동을 data/state/app/<id>.act.jsonl 에 남긴다.
#     SessionStart·PreCompact 에도 같은 조건으로 talk-log.sh start/compact(timeout 5)를 붙여 세션 시작 표지 data/state/app/<id>.sess 를 남긴다.
#     화면 블록 지시문: talk-log 훅이 실제로 `--settings` 에 들어갔을 때만(surf_want=1) prompts/read-surface.md 를 `--append-system-prompt` 로 더한다. MARU_NO_SURFACE=1 이거나, prompts 폴더나 파일이 링크이거나·파일이 보통 파일이 아니거나·비었거나·6144바이트 초과이거나,
#     사용자 인자에 이미 --append-system-prompt/--system-prompt(-file 포함)가 있으면 붙이지 않고 지금과 똑같이 실행한다.
#     지시문을 실제로 붙였을 때만 환경변수 MARU_SURFACE 를 claude 에 넘긴다. 사용자 인자에 --resume(--resume=…, -r) 또는 --continue(-c)가 있으면 값은 resume, 없으면 1 이다.
#     talk-log.sh start 훅이 이 값을 읽는다: resume 이면 resume·clear·compact 에서, 1 이면 resume 에서만 지시문을 표준출력에 쓴다(이어 연 세션에는 --append-system-prompt 가 전달되지 않기 때문이다).
#     시작할 때 밖에서 들어온 MARU_SURFACE 는 먼저 지운다. 붙이지 않은 실행에는 MARU_SURFACE 가 없다.
#  2) 플랜 사용량(어느 폴더든): statusLine 으로 usage-status.sh 를 붙인다(앱 하단 띠용 data/usage.json; 사용자의 기존 statusLine 은 그 스크립트가 통과시킨다). MARU_NO_USAGE_STATUS=1 이면 붙이지 않는다.
sset=()
sysp=()
unset MARU_SURFACE   # 밖에서 넣은 값이 쓰이지 않게 한다. 지시문을 붙였을 때만 아래에서 다시 정한다
surf_want=""; tk_arg=""   # 환경변수로 들어온 값이 쓰이지 않게 앱 세션 분기 밖에서 비워 둔다
#  3) 질문 훅(docs/plans/ask-hook.md): talk-log 훅과 같은 조건(앱 세션, MARU_NO_STATE_HOOKS·MARU_NO_TALK_LOG 아님)에서, MARU_NO_ASK=1 이 아닐 때만
#     PreToolUse 에 matcher AskUserQuestion 인 별도 항목과 PreModelSwitch 항목(ask-hook.sh, timeout 600)을 붙이고 환경변수 MARU_ASK=1 을 claude 에 넘긴다(이 훅은 MARU_ASK=1 일 때만 동작한다).
#     저장소 루트 세션은 같은 항목이 .claude/settings.json 에 있으므로 --settings 로 붙이지 않고 MARU_ASK=1 만 넘긴다. 붙이지 않은 실행에는 MARU_ASK 가 없다(밖에서 들어온 값은 먼저 지운다).
unset MARU_ASK
ask_arg=""; ask_root=""
if [ -n "${MARU_APP_SESSION:-}" ] && [ -n "$SCRIPTS" ]; then
  sroot=${SCRIPTS%/*}; shere=$(pwd -P 2>/dev/null) || shere=""
  sh_arg=""; su_arg=""; tk_arg=""
  if [ -f "$SCRIPTS/agent-state.sh" ] && [ ! -L "$SCRIPTS/agent-state.sh" ] && [ -x "$SCRIPTS/agent-state.sh" ] && [ -z "${MARU_NO_STATE_HOOKS:-}" ]; then
    case "$shere" in ""|"$sroot") ;; *) sh_arg="$SCRIPTS/agent-state.sh" ;; esac
    # 읽기 화면 기록 훅은 상태 훅과 같은 조건에서만 붙인다(MARU_NO_TALK_LOG=1 이면 붙이지 않는다)
    if [ -n "$sh_arg" ] && [ -f "$SCRIPTS/talk-log.sh" ] && [ ! -L "$SCRIPTS/talk-log.sh" ] && [ -x "$SCRIPTS/talk-log.sh" ] && [ "${MARU_NO_TALK_LOG:-}" != 1 ]; then tk_arg="$SCRIPTS/talk-log.sh"; fi
    # 마루 저장소 자체에서 뜬 세션: 기록 훅이 저장소의 .claude/settings.json 으로 돈다(여기서 --settings 로 붙이지 않는다). 읽기 화면이 그 기록을 그리므로 화면 블록 지시문도 붙인다
    if [ -n "$shere" ] && [ "$shere" = "$sroot" ] && [ -f "$SCRIPTS/talk-log.sh" ] && [ ! -L "$SCRIPTS/talk-log.sh" ] && [ -x "$SCRIPTS/talk-log.sh" ] && [ "${MARU_NO_TALK_LOG:-}" != 1 ]; then surf_want=1; ask_root=1; fi
    if [ -n "$tk_arg" ] || [ -n "$ask_root" ]; then
      if [ "${MARU_NO_ASK:-}" = 1 ] || [ ! -f "$SCRIPTS/ask-hook.sh" ] || [ -L "$SCRIPTS/ask-hook.sh" ] || [ ! -x "$SCRIPTS/ask-hook.sh" ]; then ask_root=""
      else [ -n "$tk_arg" ] && ask_arg="$SCRIPTS/ask-hook.sh"; fi
    fi
  fi
  # 폴더 없이 만든 프로젝트의 대화(projects R7): 마루 폴더 안의 <data>/project-files 에서 돌므로, 총괄의 CLAUDE.md 가 실리지 않게 뺀다. 못 빼면 아래에서 실행을 멈춘다
  pf_arg=""; pdata=$(cd "${MARU_DATA:-$sroot/data}" 2>/dev/null && pwd -P) || pdata=""
  [ -n "$pdata" ] && case "$shere/" in "$pdata/project-files/"?*) pf_arg=$sroot ;; esac
  fg_arg=""   # 갈래(child R38): MARU_FORK_ROOT 가 있으면 쓰기 막는 훅
  if [ -n "${MARU_FORK_ROOT:-}" ] && [ -f "$SCRIPTS/fork-guard.sh" ] && [ ! -L "$SCRIPTS/fork-guard.sh" ] && [ -x "$SCRIPTS/fork-guard.sh" ]; then fg_arg="$SCRIPTS/fork-guard.sh"; fi
  if [ -f "$SCRIPTS/usage-status.sh" ] && [ ! -L "$SCRIPTS/usage-status.sh" ] && [ -x "$SCRIPTS/usage-status.sh" ] && [ -z "${MARU_NO_USAGE_STATUS:-}" ]; then su_arg="$SCRIPTS/usage-status.sh"; fi
  if [ -n "$sh_arg$su_arg$fg_arg$pf_arg" ]; then
    spy=$(find_py)
    [ -n "$spy" ] && ! "$spy" -I -c pass >/dev/null 2>&1 </dev/null && spy=""   # 실제로 돌아가는 python3 만 쓴다(안 돌면 붙이지 않는다: 사용자의 statusLine 을 가리지 않게)
    sj=""
    # 답하는 언어(Claude Code 의 language 설정): 마루 언어(MARU_LANG → profile.json → ko)를 넣는다. 하위 세션은 영어 프로젝트 문서·명령 파일 속에서 돌고,
    # 이어 연 세션(--resume)은 앞 대화가 영어면 시작 문맥의 언어 줄만으로는 영어로 흐른다. 사용자가 설정 파일에 language 를 정해 두었으면 넣지 않는다(아래 python)
    slang=${MARU_LANG:-}
    case "$slang" in ko|en) ;; *) slang=""; [ -n "$spy" ] && slang=$(MARU_DATA="${MARU_DATA:-$sroot/data}" "$spy" -I "$SCRIPTS/child.py" lang 2>/dev/null </dev/null) ;; esac
    case "$slang" in ko|en) ;; *) slang=ko ;; esac
    [ -n "$spy" ] && sj=$("$spy" -I -c '
import json, shlex, sys
d = {}
if sys.argv[1]:
    p = shlex.quote(sys.argv[1])
    def h(a, m=None):
        e = {"hooks": [{"type": "command", "command": p + " " + a}]}
        if m:
            e["matcher"] = m
        return [e]
    d["hooks"] = {
        "UserPromptSubmit": h("busy"), "PreToolUse": h("busy"), "PostToolUse": h("busy"), "Stop": h("idle"), "StopFailure": h("idle"),
        "Notification": h("waiting", "permission_prompt|elicitation_dialog"),
        "SubagentStart": h("sub-start"), "SubagentStop": h("sub-stop")}
    if sys.argv[3]:   # 읽기 화면 기록 훅: 상태 훅 뒤에 같은 항목으로 붙인다(timeout 5초)
        q = shlex.quote(sys.argv[3])
        for ev, a in (("UserPromptSubmit", "user"), ("Stop", "assistant"), ("PreToolUse", "pre"), ("PostToolUse", "post")):
            d["hooks"][ev][0]["hooks"].append({"type": "command", "command": q + " " + a, "timeout": 5})
        # 질문 훅: AskUserQuestion 에만 거는 별도 PreToolUse 항목(다른 도구에는 걸리지 않는다)
        if sys.argv[4]:
            d["hooks"]["PreToolUse"].append({"matcher": "AskUserQuestion", "hooks": [{"type": "command", "command": shlex.quote(sys.argv[4]), "timeout": 600}]})
            d["hooks"]["PreModelSwitch"] = [{"hooks": [{"type": "command", "command": shlex.quote(sys.argv[4]), "timeout": 600}]}]   # 모델 바꾸기 확인도 같은 훅이 앱 카드로 받는다(R46)
        # 세션 시작 표지 훅(SessionStart·PreCompact): 상태 훅이 없는 이벤트라 이 훅만 든 항목을 새로 만든다
        for ev, a in (("SessionStart", "start"), ("PreCompact", "compact")):
            d["hooks"][ev] = [{"hooks": [{"type": "command", "command": q + " " + a, "timeout": 5}]}]
if sys.argv[6]:   # 갈래(child R38): 줄기 작업 폴더 쓰기를 막는 훅. 붙이지 못하면 아래에서 실행을 멈춘다
    import shlex
    d.setdefault("hooks", {}).setdefault("PreToolUse", []).append({"matcher": "Edit|Write|MultiEdit|NotebookEdit", "hooks": [{"type": "command", "command": shlex.quote(sys.argv[6]), "timeout": 10}]})
if sys.argv[2]:
    d["statusLine"] = {"type": "command", "command": shlex.quote(sys.argv[2])}
    # padding: usage-status.sh 가 통과시킬 사용자 statusLine 과 같은 파일(현재 폴더의 .claude/settings.local.json, settings.json, 사용자 설정 순)에서, 숫자(0~20 정수)일 때만 가져온다
    import os
    cd = os.environ.get("CLAUDE_CONFIG_DIR", "")
    cd = cd if cd.startswith("/") else os.path.join(os.path.expanduser("~"), ".claude")
    here = os.getcwd()
    for f in (os.path.join(here, ".claude", "settings.local.json"), os.path.join(here, ".claude", "settings.json"), os.path.join(cd, "settings.json")):
        try:
            with open(f, "rb") as fh:
                u = json.loads(fh.read(1048576)).get("statusLine")
        except Exception:
            continue
        if isinstance(u, dict) and u.get("type") == "command" and isinstance(u.get("command"), str):
            pd = u.get("padding")
            if isinstance(pd, int) and not isinstance(pd, bool) and 0 <= pd <= 20:
                d["statusLine"]["padding"] = pd
            break
if sys.argv[7]:   # 폴더 없는 프로젝트(projects R7)
    r = sys.argv[7]
    d["claudeMdExcludes"] = [r + "/" + x for x in ("CLAUDE.md", "CLAUDE.local.md", "AGENTS.md", ".claude/CLAUDE.md", ".claude/rules/**")]
    # 「전체 메모리 사용」을 끈 프로젝트(project-memory R4): 마루 폴더 안이라 전체 기억이 자동으로 실릴 수 있어 끈다. 이 프로젝트의 기억은 훅(session-context.sh)이 낸다. 끈 것인지 알 수 없으면 끈 것으로 본다
    import os
    p = sys.argv[8].split("/project-files/", 1)
    try:
        with open(os.path.join(p[0], "project-config.json"), "rb") as fh:
            shared = json.loads(fh.read(4194304))["items"].get("/".join(p[1].split("/")[:2]), {}).get("room") is not True
    except FileNotFoundError:
        shared = True
    except Exception:
        shared = False
    if not shared:
        d["autoMemoryEnabled"] = False
# language: 붙일 JSON 이 있을 때만(맨 뒤 키라 아래 case 의 앞머리 검사는 그대로). 사용자 설정(현재 폴더의 .claude/settings.local.json, settings.json, 사용자 설정)에 language 가 있으면 그것을 따른다
if d and sys.argv[5] in ("ko", "en"):
    import os
    cd = os.environ.get("CLAUDE_CONFIG_DIR", "")
    cd = cd if cd.startswith("/") else os.path.join(os.path.expanduser("~"), ".claude")
    here = os.getcwd(); own = False
    for f in (os.path.join(here, ".claude", "settings.local.json"), os.path.join(here, ".claude", "settings.json"), os.path.join(cd, "settings.json")):
        try:
            with open(f, "rb") as fh:
                v = json.loads(fh.read(1048576)).get("language")
        except Exception:
            continue
        if isinstance(v, str) and v.strip():
            own = True; break
    if not own:
        d["language"] = "korean" if sys.argv[5] == "ko" else "english"
print(json.dumps(d, separators=(",", ":")))
' "$sh_arg" "$su_arg" "$tk_arg" "$ask_arg" "$slang" "$fg_arg" "$pf_arg" "$shere" 2>/dev/null) || sj=""
    case "$sj" in
      '{"hooks":{'*|'{"statusLine":{'*|'{"claudeMdExcludes":'*)
        sset=(--settings "$sj")
        # talk-log 훅이 실제로 이 JSON 에 들어갔을 때만 화면 블록 지시문을 붙인다
        case "$sj" in '{"hooks":{'*) [ -n "$tk_arg" ] && surf_want=1; [ -n "$ask_arg" ] && export MARU_ASK=1 ;; esac
        # 표지(훅을 붙였을 때만): id 형식(agent-state.sh 와 같은 규칙)이 맞고 폴더가 링크가 아닐 때만. 실패해도 세션은 그대로 뜬다
        sid=$MARU_APP_SESSION; APPDATA_DIR=$sroot/data; [ -f "$SCRIPTS/app-data.sh" ] && . "$SCRIPTS/app-data.sh" "$sroot/data" 2>/dev/null; sdir=$APPDATA_DIR/state/app
        case "$sid" in *[!A-Za-z0-9-]*) sid="" ;; esac
        if [ -n "$sh_arg" ] && [ -n "$sid" ] && [ "${#sid}" -ge 8 ] && [ "${#sid}" -le 64 ] && [ ! -L "$sdir" ] && mkdir -p "$sdir" 2>/dev/null && [ ! -L "$sdir" ] && [ ! -L "$sdir/$sid.hooked" ]; then
          : > "$sdir/$sid.hooked" 2>/dev/null || :
        fi
        ;;
    esac
  fi
fi
# 폴더 없는 프로젝트(projects R7): 총괄의 CLAUDE.md 를 빼지 못했으면 뜨지 않는다
if [ -n "${pf_arg:-}" ]; then
  case "${sj:-}" in *claudeMdExcludes*) ;; *)
    echo "마루: 이 대화에서 마루 총괄 규칙을 빼지 못해 열지 않습니다. / Maru: could not exclude the lead rules from this conversation; not starting." >&2
    exit 3 ;;
  esac
fi
# 갈래(child R38): 쓰기 막는 훅을 붙이지 못했으면 뜨지 않는다(줄기 폴더를 지키는 쪽으로 실패)
if [ -n "${MARU_FORK_ROOT:-}" ]; then
  case "${sj:-}" in *fork-guard.sh*) ;; *)
    echo "마루: 갈래 세션의 쓰기 막기 훅을 붙이지 못해 열지 않습니다. / Maru: could not attach the fork write guard; not starting." >&2
    exit 3 ;;
  esac
fi
# 화면 블록 지시문: talk-log 훅이 실제로 --settings 에 들어갔을 때(surf_want=1)만, MARU_NO_SURFACE=1 이 아니고 사용자 인자에 시스템 프롬프트 옵션이 없을 때만
# prompts/read-surface.md(prompts 폴더와 파일이 링크가 아닌 보통 파일, 1~6144바이트)를 `--append-system-prompt` 로 붙인다. 하나라도 어긋나면 붙이지 않는다.
# @MX:ANCHOR [surf-prompt-launch] 지시문 파일(read-surface.md)을 검사해 시스템 프롬프트에 붙인다
# @MX:SPEC docs/specs/surface-block.md
# @MX:WARN 지시문 크기 한도 6144바이트를 talk-log.sh 의 한도와 같게 유지한다
# @MX:REASON 한쪽만 바꾸면 두 길 중 한 곳에서 지시문이 빠진다
if [ "$surf_want" = 1 ] && [ "${MARU_NO_SURFACE:-}" != 1 ]; then
  sdirp=${SCRIPTS%/*}/prompts; sfile=$sdirp/read-surface.md; surf_ok=1
  for a in "$@"; do
    case "$a" in --system-prompt|--system-prompt=*|--system-prompt-file|--system-prompt-file=*|--append-system-prompt|--append-system-prompt=*|--append-system-prompt-file|--append-system-prompt-file=*) surf_ok="" ;; esac
  done
  if [ -n "$surf_ok" ] && [ -d "$sdirp" ] && [ ! -L "$sdirp" ] && [ -f "$sfile" ] && [ ! -L "$sfile" ]; then
    # 한 번만 읽는다(끝 x 로 개행 보존). 6145바이트까지 읽어 읽은 바이트 수가 1~6144 인지 다시 확인한다
    stext=$(LC_ALL=C head -c 6145 "$sfile" 2>/dev/null; printf x); stext=${stext%x}
    ssz=$(export LC_ALL=C; printf '%s' "${#stext}")
    case "$ssz" in ''|*[!0-9]*) ;; *)
      if [ "$ssz" -ge 1 ] && [ "$ssz" -le 6144 ]; then
        stext=$(printf '%s' "$stext")
        if [ -n "$stext" ]; then
          sysp=(--append-system-prompt "$stext")
          MARU_SURFACE=1
          for a in "$@"; do
            case "$a" in --resume|--resume=*|-r|--continue|-c) MARU_SURFACE=resume ;; esac
          done
          export MARU_SURFACE
        fi
      fi ;;
    esac
  fi
fi
# 살아 있는 읽기 화면(maru-surf/1): 화면 블록 지시문과 같은 조건(surf_want=1)에서만 마루 전용 MCP 서버 "maru" 를 `--mcp-config` 로 붙인다.
# "alwaysLoad": true 로 도구를 지연 로드(도구 찾기 단계) 없이 늘 올린다(live-surface.md R28).
# 서버는 scripts/surface_mcp.py(python3 표준 라이브러리만). 도구 세 개는 `--settings` 의 permissions.allow 에 넣는다(저장소 루트 세션은 .claude/settings.json 에 이미 있다).
# MARU_NO_SURFACE_MCP=1 이거나 python3 를 못 찾거나 서버 파일이 보통 파일이 아니면 붙이지 않고 그대로 실행한다.
# @MX:ANCHOR [surf-mcp-wire] 앱 세션에 surface MCP 서버를 붙이고 도구 허용을 더한다
# @MX:SPEC docs/specs/live-surface.md
mcpa=()
if [ "$surf_want" = 1 ] && [ "${MARU_NO_SURFACE_MCP:-}" != 1 ] && [ -f "$SCRIPTS/surface_mcp.py" ] && [ ! -L "$SCRIPTS/surface_mcp.py" ]; then
  mpy=$(find_py)
  # 입력 부품(surface_ask, live-surface R35): 질문 훅이 켜진 실행에서만 답 서명 검증용 공개 모듈러스를 서버에 넘긴다. 없으면 서버는 질문 카드를 내지 않는다
  sask_pub=""; { [ "${MARU_ASK:-}" = 1 ] || [ -n "$ask_root" ]; } && [ "${MARU_NO_ASK:-}" != 1 ] && sask_pub="${MARU_ASK_PUB:-}"
  if [ -n "$mpy" ] && "$mpy" -I -c pass >/dev/null 2>&1 </dev/null; then
    mj=$("$mpy" -I -c '
import json, sys
env = {"MARU_APP_SESSION": sys.argv[3], "MARU_SURF_DIR": sys.argv[4]}
if sys.argv[5]:
    env["MARU_ASK_PUB"] = sys.argv[5]
print(json.dumps({"mcpServers": {"maru": {"command": sys.argv[1], "args": ["-I", sys.argv[2]], "alwaysLoad": True, "env": env}}}, separators=(",", ":")))
' "$mpy" "$SCRIPTS/surface_mcp.py" "$MARU_APP_SESSION" "${APPDATA_DIR:-${SCRIPTS%/*}/data}/state/app" "$sask_pub" 2>/dev/null) || mj=""
    case "$mj" in '{"mcpServers":{"maru":'*)
      mcpa=(--mcp-config "$mj")
      if [ "${#sset[@]}" -ge 2 ]; then
        case "${sset[1]}" in
          '{"hooks":{'*'}'|'{"statusLine":{'*'}') sset[1]="${sset[1]%\}},\"permissions\":{\"allow\":[\"mcp__maru__surface_put\",\"mcp__maru__surface_patch\",\"mcp__maru__surface_ask\",\"mcp__maru__connect\"]}}" ;;
          *) mcpa=() ;;
        esac
      fi ;;
    esac
  fi
fi
# --mcp-config 는 값을 여럿 받는 인자라 뒤에 플래그가 없으면 사용자 인자(프롬프트)를 설정으로 삼킨다. --settings·--append-system-prompt 가 뒤따를 때만 붙인다
[ "${#mcpa[@]}" -gt 0 ] && [ "${#sset[@]}" -eq 0 ] && [ "${#sysp[@]}" -eq 0 ] && mcpa=()
# 서피스 서버가 실제로 붙을 때만 MARU_SURFACE_MCP=1 을 넘긴다(talk-log.sh 의 계획 재촉 R28 이 이 값을 본다). 밖에서 들어온 값은 먼저 지운다
unset MARU_SURFACE_MCP
[ "${#mcpa[@]}" -gt 0 ] && export MARU_SURFACE_MCP=1
# 저장소 루트 세션: 질문 훅은 .claude/settings.json 에서 온다. 훅이 동작하도록 MARU_ASK=1 만 넘긴다
[ -n "$ask_root" ] && export MARU_ASK=1
# 앱이 pty 환경에 넣은 MARU_ASK_PUB(답 서명 검증용 공개 모듈러스)는 건드리지 않고 그대로 넘긴다. MARU_ASK 를 내보내지 않는 실행에서는 쓸 곳이 없으므로 지운다.
# @MX:ANCHOR [ask-hook-wire] 질문 훅을 붙이고 MARU_ASK·MARU_ASK_PUB 를 넘기거나 지운다(시작 부분의 unset MARU_ASK 도 같은 배선)
# @MX:SPEC docs/specs/ask-hook.md
# @MX:WARN MARU_ASK 가 1 이 아니면 MARU_ASK_PUB 를 지우는 아래 줄을 그대로 둔다
# @MX:REASON 밖에서 온 값이 남으면 질문 훅이 켜진 것으로 오해한다
[ "${MARU_ASK:-}" = 1 ] || unset MARU_ASK_PUB
# @MX:ANCHOR [squad-launch-exec] 스쿼드가 있을 때만 --agents 로 exec 한다
# @MX:SPEC docs/specs/squads.md
# @MX:ANCHOR [shell-wrapper-script] 스쿼드와 훅을 붙여 claude 를 exec 하는 끝줄
# @MX:SPEC docs/specs/app-shell.md
case "$json" in
  "{\"sq-"*) exec claude --agents "$json" ${agent[@]+"${agent[@]}"} ${mcpa[@]+"${mcpa[@]}"} ${sset[@]+"${sset[@]}"} ${sysp[@]+"${sysp[@]}"} "$@" ${post[@]+"${post[@]}"} ;;
esac
exec claude ${mcpa[@]+"${mcpa[@]}"} ${sset[@]+"${sset[@]}"} ${sysp[@]+"${sysp[@]}"} "$@" ${post[@]+"${post[@]}"}
