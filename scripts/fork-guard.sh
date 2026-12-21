#!/bin/bash
# @MX:NOTE 갈래 세션(child R38)이 줄기 작업 폴더의 파일을 고치지 못하게 막는 PreToolUse 훅(Edit·Write·MultiEdit·NotebookEdit)
# @MX:SPEC docs/specs/child-sessions.md
# 붙이는 곳: scripts/maru-claude.sh 가 MARU_FORK_ROOT 가 있는 세션에만 --settings 로 붙인다(붙이지 못하면 갈래를 띄우지 않는다).
# 막는 것: 대상 경로(실제 경로)가 MARU_FORK_ROOT 안이고 그 아래 .claude/worktrees/ 안이 아닐 때. 그 밖의 경로는 통과한다.
# 실패는 막는 쪽으로 닫는다: python3 가 없거나 입력이 깨졌거나 경로를 못 읽으면 deny. Bash 로 쓰는 것은 보지 않는다(명세의 알려진 한계).
set -u
ROOT=${MARU_FORK_ROOT:-}
[ -n "$ROOT" ] || exit 0
[ -n "${AGENT_REFLECTING:-}" ] && exit 0
deny() {
  printf '%s\n' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"This is a fork session: files in the trunk working folder cannot be edited. Create a new worktree and branch under .claude/worktrees/ and edit there. (갈래 세션은 작업 폴더 파일을 고칠 수 없습니다. .claude/worktrees/ 아래 새 워크트리에서 고치세요.)"}}'
  exit 0
}
py=""
IFS=: read -r -a _dirs <<< "${MARU_TOOL_DIRS-/Library/Developer/CommandLineTools/usr/bin:/opt/homebrew/bin:/usr/local/bin}"
for _d in ${_dirs[@]+"${_dirs[@]}"}; do
  [ -n "$_d" ] && [ "$_d" != /usr/bin ] && [ -x "$_d/python3" ] && { py=$_d/python3; break; }
done
if [ -z "$py" ]; then py=$(command -v python3 2>/dev/null); [ "$py" != /usr/bin/python3 ] || py=""; fi
[ -n "$py" ] || deny
IFS= read -r -d '' code <<'PYEOF' || true
import json, os, sys
root = os.path.realpath(sys.argv[1])
allow = os.path.join(root, '.claude', 'worktrees')
try:
    d = json.loads(sys.stdin.read() or '{}')
except Exception:
    print('deny'); sys.exit(0)
if not isinstance(d, dict):
    print('deny'); sys.exit(0)
ti = d.get('tool_input') if isinstance(d.get('tool_input'), dict) else {}
p = ti.get('file_path') or ti.get('notebook_path') or ti.get('path')
if not isinstance(p, str) or not p:
    print('deny'); sys.exit(0)
cwd = d.get('cwd') if isinstance(d.get('cwd'), str) and d.get('cwd') else os.getcwd()
p = os.path.expanduser(p)
if not os.path.isabs(p):
    p = os.path.join(cwd, p)
# 아직 없는 파일: 있는 가장 깊은 부모의 실제 경로에 나머지를 붙인다(링크로 빠져나가는 것을 막는다)
head, rest = os.path.normpath(p), []
while head and not os.path.exists(head) and head != os.path.dirname(head):
    head, tail = os.path.dirname(head), os.path.basename(head)
    rest.insert(0, tail)
real = os.path.join(os.path.realpath(head), *rest) if rest else os.path.realpath(head)
import unicodedata
def key(x):   # 맥 APFS 는 대소문자·한글 정규화(NFC/NFD)를 가리지 않는다: 같은 폴더를 다른 표기로 쓰는 우회를 막는다(엄격한 쪽)
    return unicodedata.normalize('NFC', x).casefold()
def inside(a, b):
    a, b = key(a), key(b)
    return a == b or a.startswith(b.rstrip(os.sep) + os.sep)
if inside(real, root) and not (key(real) != key(allow) and inside(real, allow)):
    print('deny')
else:
    print('ok')
PYEOF
r=$("$py" -I -c "$code" "$ROOT" 2>/dev/null) || r=deny
[ "$r" = ok ] && exit 0
deny
