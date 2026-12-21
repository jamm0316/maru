#!/bin/bash
# @MX:NOTE 총괄 세션 코드 읽기 막기 훅(lead-guard.sh)의 회귀 시험
# @MX:SPEC docs/specs/child-sessions.md
# 시험: 다른 프로젝트 코드의 Read·Grep·Bash 읽기를 막는다, 허용 조회(git status·log·show --stat·ls, maru)는 통과,
# 예외 세 가지(「여기서 바로 해」, 마루 저장소 자신과 그 워크트리, 마루의 기억·설계 문서)는 통과, 하위 세션·회고·끔은 통과,
# 깨진 입력은 조용히 통과, 늘 종료 코드 0, settings.json 에 훅이 걸려 있음.
# 실제 홈·data/ 는 건드리지 않는다: 가짜 홈과 가짜 저장소를 mktemp 폴더에 만든다. 0=통과 1=실패.
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
REAL_HOME=${HOME:-}
T=$(mktemp -d 2>/dev/null) || { echo "mktemp 실패" >&2; exit 1; }
T=$(cd "$T" && pwd -P)
case "$T" in ""|/|"$REAL_HOME"|"$REAL_HOME"/*|"$REPO"|"$REPO"/*) echo "임시 경로가 아님: $T — 종료" >&2; exit 1;; esac
trap 'case "$T" in /*/*) rm -rf "$T";; esac' EXIT
py=""
for d in /Library/Developer/CommandLineTools/usr/bin /opt/homebrew/bin /usr/local/bin; do
  [ -x "$d/python3" ] && "$d/python3" -c 'pass' >/dev/null 2>&1 </dev/null && { py=$d/python3; break; }
done
[ -n "$py" ] || { echo "python3 를 찾지 못함" >&2; exit 1; }
bash -n "$0" || exit 1
exec "$py" -I - "$REPO" "$T" "$(dirname "$py")" <<'PYEOF'
import json, os, subprocess, sys
repo, T, pydir = sys.argv[1], sys.argv[2], sys.argv[3]
HOOK = os.path.join(repo, 'scripts', 'lead-guard.sh')
fails = n = 0
def check(name, cond, detail=''):
    global fails, n
    n += 1
    if cond: print('  ok   ' + name)
    else: fails += 1; print('  FAIL ' + name + (' — ' + str(detail)[:300] if detail else ''))
def w(path, text=''):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f: f.write(text)

H = os.path.join(T, 'home')
MARU = os.path.join(H, 'maru')                    # 총괄 세션의 폴더(가짜 마루 저장소)
PROJ = os.path.join(H, 'work', 'shop-api')         # 다른 프로젝트(git 저장소)
WT = os.path.join(H, 'maru-wt', 'feat')            # 마루 저장소의 워크트리
os.makedirs(os.path.join(MARU, '.git', 'worktrees', 'feat'))
w(os.path.join(MARU, 'scripts', 'child.py'), 'x')
w(os.path.join(MARU, 'data', 'projects', 'dev', 'shop', 'design.md'), '# d')
w(os.path.join(MARU, 'data', 'profile.json'), '{"lang":"ko"}')
os.makedirs(os.path.join(PROJ, '.git'))
w(os.path.join(PROJ, 'src', 'Send.java'), 'class Send {}')
w(os.path.join(PROJ, 'README.md'), '# r')
w(os.path.join(WT, '.git'), 'gitdir: %s\n' % os.path.join(MARU, '.git', 'worktrees', 'feat'))
w(os.path.join(WT, 'scripts', 'x.sh'), 'x')
MEM = os.path.join(H, '.claude', 'projects', '-maru', 'memory', 'feedback.md')
w(MEM, '---\nname: f\n---\n')
DOC = os.path.join(H, 'Documents', 'plan.txt'); w(DOC, 'plan')
LOOSE = os.path.join(H, 'Downloads', 'tool.py'); w(LOOSE, 'print(1)')
os.makedirs(os.path.join(H, '.git'))   # 홈 전체가 dotfiles 저장소여도 홈 밑 파일을 모두 프로젝트로 보지 않는다
TP = os.path.join(T, 'transcript.jsonl')

def transcript(text):
    with open(TP, 'w', encoding='utf-8') as f:
        f.write(json.dumps({'type': 'user', 'message': {'role': 'user', 'content': text}}, ensure_ascii=False) + '\n')
        f.write(json.dumps({'type': 'assistant', 'message': {'role': 'assistant', 'content': [{'type': 'text', 'text': '네'}]}}) + '\n')
        f.write(json.dumps({'type': 'user', 'message': {'role': 'user', 'content': [{'type': 'tool_result', 'content': '여기서 바로 해'}]}}, ensure_ascii=False) + '\n')
transcript('통합 발송은 어떻게 동작해?')

BASE = {'HOME': H, 'PATH': '/usr/bin:/bin', 'MARU_TOOL_DIRS': pydir, 'CLAUDE_PROJECT_DIR': MARU}
def run(tool, inp, env=None, raw=None, cwd=MARU):
    e = dict(BASE); e.update(env or {})
    body = raw if raw is not None else json.dumps({'tool_name': tool, 'tool_input': inp, 'cwd': cwd, 'transcript_path': TP})
    r = subprocess.run(['bash', HOOK], input=body, capture_output=True, text=True, env=e, timeout=20)
    return r
def denied(r):
    try: return json.loads(r.stdout)['hookSpecificOutput']['permissionDecision'] == 'deny'
    except Exception: return False
def blocks(name, tool, inp, **k):
    r = run(tool, inp, **k); check('막음: ' + name, denied(r) and r.returncode == 0, r.stdout + r.stderr)
    return r
def passes(name, tool, inp, **k):
    r = run(tool, inp, **k); check('통과: ' + name, r.returncode == 0 and r.stdout.strip() == '', r.stdout + r.stderr)

print('== 다른 프로젝트 코드는 막는다')
r = blocks('Read 프로젝트 소스', 'Read', {'file_path': os.path.join(PROJ, 'src', 'Send.java')})
msg = json.loads(r.stdout)['hookSpecificOutput']['permissionDecisionReason'] if denied(r) else ''
check('막는 까닭에 작업 세션에 맡기라는 안내', 'maru tell' in msg and '작업 세션' in msg and '여기서 바로 해' in msg, msg)
blocks('Read 프로젝트의 문서 파일도(저장소 안)', 'Read', {'file_path': os.path.join(PROJ, 'README.md')})
blocks('Grep 프로젝트 폴더', 'Grep', {'pattern': 'send', 'path': PROJ})
blocks('Grep 경로 없이 cwd 가 프로젝트', 'Grep', {'pattern': 'send'}, cwd=PROJ)
blocks('Bash cat', 'Bash', {'command': 'cat %s/src/Send.java' % PROJ})
blocks('Bash ~ 경로 grep', 'Bash', {'command': 'grep -rn send ~/work/shop-api/src'})
blocks('Bash cd 뒤 grep .', 'Bash', {'command': 'cd ~/work/shop-api && grep -rn send .'})
blocks('Bash cd 뒤 상대 경로 cat', 'Bash', {'command': 'cd %s; cat src/Send.java | head -20' % PROJ})
blocks('Bash git diff', 'Bash', {'command': 'git -C %s diff' % PROJ})
blocks('Bash git log -p', 'Bash', {'command': 'cd %s && git log -p -3' % PROJ})
blocks('Bash git show(패치)', 'Bash', {'command': 'git -C %s show HEAD' % PROJ})
blocks('Bash find', 'Bash', {'command': 'find %s -name "*.java"' % PROJ})
blocks('Bash 입력 돌리기', 'Bash', {'command': 'wc -l < %s/src/Send.java' % PROJ})
blocks('Bash bash -c 속 경로', 'Bash', {'command': 'bash -c "sed -n 1,40p %s/src/Send.java"' % PROJ})
blocks('Bash 허용 명령 속 backtick', 'Bash', {'command': 'ls `cat %s/src/Send.java`' % PROJ})
blocks('Bash 변수에 담은 경로', 'Bash', {'command': 'D=%s; cat $D/src/Send.java' % PROJ})
blocks('Bash python -c 속 경로', 'Bash', {'command': 'python3 -c "print(open(\'%s/src/Send.java\').read())"' % PROJ})
blocks('Bash git log --patch-with-stat', 'Bash', {'command': 'git -C %s log --patch-with-stat' % PROJ})
blocks('Bash git log -U3', 'Bash', {'command': 'git -C %s log -U3' % PROJ})
blocks('Bash git show --stat HEAD:파일(내용)', 'Bash', {'command': 'git -C %s show --stat HEAD:src/Send.java' % PROJ})
blocks('Read 저장소 밖 코드 파일', 'Read', {'file_path': LOOSE})
blocks('서브에이전트의 Read 도', 'Read', {'file_path': os.path.join(PROJ, 'src', 'Send.java')}, raw=json.dumps({'tool_name': 'Read', 'agent_id': 'a1', 'tool_input': {'file_path': os.path.join(PROJ, 'src', 'Send.java')}, 'cwd': MARU, 'transcript_path': TP}))

print('== 허용 조회는 통과')
passes('git status', 'Bash', {'command': 'git -C %s status --short' % PROJ})
passes('git log', 'Bash', {'command': 'cd %s && git log --oneline -5 | head -5' % PROJ})
passes('git show --stat', 'Bash', {'command': 'git -C %s show --stat HEAD' % PROJ})
passes('ls', 'Bash', {'command': 'ls -la %s/src' % PROJ})
passes('maru ws list / tell', 'Bash', {'command': '%s/bin/maru tell ws1 "%s/src/Send.java 의 발송 로직을 설명해 줘"' % (MARU, PROJ)})
passes('maru tell heredoc 브리핑 속 경로', 'Bash', {'command': "maru tell ws1 <<'EOF'\nPlease check %s/src/Send.java\nEOF" % PROJ})
passes('maru open heredoc 브리핑', 'Bash', {'command': "maru open %s <<'EOF'\nWork in %s\nEOF\necho done" % (PROJ, PROJ)})
blocks('heredoc 뒤 명령은 다시 본다', 'Bash', {'command': "maru tell ws1 <<'EOF'\nhi\nEOF\ncat %s/src/Send.java" % PROJ})
passes('프로젝트와 상관없는 명령', 'Bash', {'command': 'date && df -h'})

print('== 예외 세 가지는 통과')
transcript('통합 발송 로직, 여기서 바로 해 줘')
passes('「여기서 바로 해」 뒤 Read', 'Read', {'file_path': os.path.join(PROJ, 'src', 'Send.java')})
blocks('「여기서 바로 해」여도 서브에이전트는 막음', 'Read', {}, raw=json.dumps({'tool_name': 'Read', 'agent_id': 'a1', 'tool_input': {'file_path': os.path.join(PROJ, 'src', 'Send.java')}, 'cwd': MARU, 'transcript_path': TP}))
passes('「여기서 바로 해」 뒤 Bash', 'Bash', {'command': 'grep -rn send %s' % PROJ})
for t in ('여기서 해결해 줘', '여기서 봐도 돼?'):
    transcript(t); blocks('비슷한 말은 예외 아님: ' + t, 'Read', {'file_path': os.path.join(PROJ, 'src', 'Send.java')})
transcript([{'type': 'text', 'text': 'Do it right here please'}])
passes('영어 do it right here(목록 모양 글)', 'Read', {'file_path': os.path.join(PROJ, 'src', 'Send.java')})
transcript('통합 발송은 어떻게 동작해?')
blocks('다음 사용자 글에서는 다시 막음', 'Read', {'file_path': os.path.join(PROJ, 'src', 'Send.java')})
passes('마루 저장소 자신 Read', 'Read', {'file_path': os.path.join(MARU, 'scripts', 'child.py')})
passes('마루 저장소 Grep(경로 없음)', 'Grep', {'pattern': 'tell'})
passes('마루 저장소 Bash grep', 'Bash', {'command': 'grep -rn tell scripts/ | head'})
passes('마루 워크트리', 'Read', {'file_path': os.path.join(WT, 'scripts', 'x.sh')})
passes('마루 설계 문서', 'Read', {'file_path': os.path.join(MARU, 'data', 'projects', 'dev', 'shop', 'design.md')})
passes('마루 기억(~/.claude)', 'Read', {'file_path': MEM})
passes('기억 grep', 'Bash', {'command': 'grep -rl feedback ~/.claude/projects'})
passes('코드가 아닌 사용자 파일', 'Read', {'file_path': DOC})

print('== 하위 세션·회고·끔은 통과')
passes('하위 세션(MARU_PARENT_WS)', 'Read', {'file_path': os.path.join(PROJ, 'src', 'Send.java')}, env={'MARU_PARENT_WS': 'ws-parent_1'}, cwd=PROJ)
passes('하위 세션 Bash', 'Bash', {'command': 'grep -rn send .'}, env={'MARU_PARENT_WS': 'ws-parent_1'}, cwd=PROJ)
passes('회고 중', 'Read', {'file_path': os.path.join(PROJ, 'src', 'Send.java')}, env={'AGENT_REFLECTING': '1'})
passes('MARU_LEAD_GUARD=off', 'Read', {'file_path': os.path.join(PROJ, 'src', 'Send.java')}, env={'MARU_LEAD_GUARD': 'off'})

print('== 언어·깨진 입력')
r = run('Read', {'file_path': os.path.join(PROJ, 'src', 'Send.java')}, env={'MARU_LANG': 'en'})
check('MARU_LANG=en 이면 영어 안내', denied(r) and 'lead session' in r.stdout, r.stdout)
for name, raw in (('빈 입력', ''), ('JSON 아님', 'not json'), ('배열', '[]'), ('따옴표 깨진 명령', json.dumps({'tool_name': 'Bash', 'tool_input': {'command': 'echo "unterminated'}, 'cwd': MARU}))):
    r = run('', {}, raw=raw)
    check('조용히 통과: ' + name, r.returncode == 0 and r.stdout == '' and r.stderr == '', r.stdout + r.stderr)
r = run('Read', {'file_path': os.path.join(PROJ, 'src', 'Send.java')}, env={'CLAUDE_PROJECT_DIR': ''})
check('CLAUDE_PROJECT_DIR 이 없으면 통과', r.stdout == '' and r.returncode == 0)

print('== 설정')
s = json.load(open(os.path.join(repo, '.claude', 'settings.json'), encoding='utf-8'))
hooks = [(e.get('matcher'), h.get('command', '')) for e in s['hooks']['PreToolUse'] for h in e.get('hooks', [])]
check('settings.json PreToolUse 에 Read|Grep|Bash → lead-guard.sh', any(m == 'Read|Grep|Bash' and c.endswith('/scripts/lead-guard.sh') for m, c in hooks), hooks)
claude = open(os.path.join(repo, 'CLAUDE.md'), encoding='utf-8').read()
check('CLAUDE.md 위임 원칙(늘 불러옴)에 규칙이 있음', '다른 프로젝트의 소스 코드' in claude.split('## 위임 원칙', 1)[1].split('\n## ', 1)[0])
check('맞는 세션이 없으면 묻지 않고 바로 연다(2026-12-21)', '묻지 않고 그 프로젝트 폴더로 바로 `maru open`' in claude and '물은 뒤 연다' not in claude and '물은 뒤' not in msg)
en = open(os.path.join(repo, 'CLAUDE.en.md'), encoding='utf-8').read()
check('CLAUDE.en.md 에도 있음', "another project's source code" in en.split('## Delegation principles', 1)[1].split('\n## ', 1)[0])

print('%d/%d 통과' % (n - fails, n))
sys.exit(1 if fails else 0)
PYEOF
