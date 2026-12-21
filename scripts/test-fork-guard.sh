#!/bin/bash
# @MX:NOTE 갈래 세션 쓰기 막기 훅(fork-guard.sh)과 래퍼 연결(maru-claude.sh)의 회귀 시험
# @MX:SPEC docs/specs/child-sessions.md
# 시험: 줄기 폴더 안 쓰기는 막고 .claude/worktrees/ 아래·폴더 밖은 통과, 링크로 빠져나가기·상대 경로·아직 없는 파일,
# 깨진 입력은 막는 쪽, MARU_FORK_ROOT 없음·회고 중은 통과, 늘 종료 코드 0.
# 래퍼: MARU_FORK_ROOT 가 있으면 --settings 에 Edit|Write 훅이 붙고, 훅 파일이 없으면 claude 를 띄우지 않고 3 으로 끝난다.
# 진짜 claude 는 부르지 않는다(가짜 claude 가 argv 만 기록). 실제 홈·data/ 는 건드리지 않는다. 0=통과 1=실패.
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
import json, os, shutil, stat, subprocess, sys
repo, T, pydir = sys.argv[1], sys.argv[2], sys.argv[3]
HOOK = os.path.join(repo, 'scripts', 'fork-guard.sh')
fails = n = 0
def check(name, cond, detail=''):
    global fails, n
    n += 1
    if cond: print('  ok   ' + name)
    else: fails += 1; print('  FAIL ' + name + (' — ' + str(detail)[:300] if detail else ''))

H = os.path.join(T, 'home'); os.makedirs(H)
ROOT = os.path.join(T, 'proj'); os.makedirs(os.path.join(ROOT, 'src')); os.makedirs(os.path.join(ROOT, '.claude', 'worktrees', 'feat'))
OUT = os.path.join(T, 'elsewhere'); os.makedirs(OUT)
os.symlink(ROOT, os.path.join(OUT, 'link-to-proj'))
os.symlink(os.path.join(ROOT, 'src'), os.path.join(ROOT, '.claude', 'worktrees', 'sneak'))   # 워크트리 자리의 링크가 줄기로 돌아가면 막는다
BASE = {'HOME': H, 'PATH': '/usr/bin:/bin', 'MARU_TOOL_DIRS': pydir}

def run(inp, env_extra=None, cwd=ROOT):
    env = dict(BASE); env.update(env_extra if env_extra is not None else {'MARU_FORK_ROOT': ROOT})
    p = subprocess.run(['bash', HOOK], input=inp if isinstance(inp, bytes) else json.dumps(inp).encode(), env=env, cwd=cwd, capture_output=True, timeout=20)
    return p.returncode, p.stdout.decode('utf-8', 'replace')
def denied(out): return '"permissionDecision":"deny"' in out
def ev(tool, path, cwd=ROOT, key='file_path'):
    return {'hook_event_name': 'PreToolUse', 'tool_name': tool, 'cwd': cwd, 'tool_input': {key: path}}

print('== fork-guard.sh')
for name, inp, want_deny in [
    ('줄기 폴더 안 파일 Edit 는 막는다', ev('Edit', os.path.join(ROOT, 'src', 'a.js')), True),
    ('줄기 폴더 자체 경로도 막는다', ev('Write', ROOT), True),
    ('아직 없는 깊은 파일도 막는다', ev('Write', os.path.join(ROOT, 'new', 'deep', 'b.js')), True),
    ('상대 경로는 cwd 기준으로 본다', ev('Edit', 'src/a.js'), True),
    ('NotebookEdit 의 notebook_path 도 본다', ev('NotebookEdit', os.path.join(ROOT, 'n.ipynb'), key='notebook_path'), True),
    ('밖의 링크로 줄기에 들어오면 막는다', ev('Write', os.path.join(OUT, 'link-to-proj', 'x.js'), cwd=OUT), True),
    ('워크트리 자리의 링크가 줄기를 가리키면 막는다', ev('Edit', os.path.join(ROOT, '.claude', 'worktrees', 'sneak', 'a.js')), True),
    ('.claude/worktrees 폴더 자체는 막는다', ev('Write', os.path.join(ROOT, '.claude', 'worktrees')), True),
    ('.claude/worktrees 아래 워크트리 파일은 통과', ev('Edit', os.path.join(ROOT, '.claude', 'worktrees', 'feat', 'a.js')), False),
    ('대소문자만 바꾼 줄기 경로도 막는다(맥은 같은 폴더)', ev('Write', os.path.join(os.path.dirname(ROOT), 'PROJ', 'x.js')), True),
    ('줄기 폴더 밖 파일은 통과', ev('Write', os.path.join(OUT, 'note.md'), cwd=OUT), False),
    ('이름만 비슷한 옆 폴더는 통과', ev('Write', ROOT + '-other/x.js'), False),
    ('경로가 없으면 막는다', {'tool_name': 'Edit', 'tool_input': {}}, True),
    ('깨진 JSON 은 막는다', b'{not json', True),
    ('배열 입력은 막는다', b'[1,2]', True),
]:
    rc, out = run(inp)
    check(name, rc == 0 and denied(out) == want_deny, (rc, out))
rc, out = run(ev('Edit', os.path.join(ROOT, 'src', 'a.js')), {})
check('MARU_FORK_ROOT 가 없으면 아무것도 하지 않는다', rc == 0 and out == '', (rc, out))
rc, out = run(ev('Edit', os.path.join(ROOT, 'src', 'a.js')), {'MARU_FORK_ROOT': ROOT, 'AGENT_REFLECTING': '1'})
check('회고 중(AGENT_REFLECTING)은 통과', rc == 0 and out == '', (rc, out))
env = dict(BASE); env.update({'MARU_FORK_ROOT': ROOT, 'MARU_TOOL_DIRS': os.path.join(T, 'nopy'), 'PATH': os.path.join(T, 'nopy')})
p = subprocess.run(['/bin/bash', HOOK], input=json.dumps(ev('Write', os.path.join(OUT, 'x'))).encode(), env=env, cwd=ROOT, capture_output=True, timeout=20)
check('python3 가 없으면 막는 쪽으로 닫는다', p.returncode == 0 and denied(p.stdout.decode()), (p.returncode, p.stdout))
check('훅 파일은 실행 권한이 있다', os.access(HOOK, os.X_OK))

print('== maru-claude.sh 연결')
STUB = os.path.join(T, 'bin'); os.makedirs(STUB)
ARGV = os.path.join(T, 'argv.json')
with open(os.path.join(STUB, 'claude'), 'w') as f:
    f.write('#!%s\nimport json, sys\nopen(%r, "w").write(json.dumps(sys.argv[1:]))\n' % (os.path.join(pydir, 'python3'), ARGV))
os.chmod(os.path.join(STUB, 'claude'), 0o755)
def wrap(scripts_dir, extra):
    if os.path.exists(ARGV): os.remove(ARGV)
    env = {'HOME': H, 'PATH': STUB + ':/usr/bin:/bin', 'MARU_TOOL_DIRS': pydir, 'MARU_DATA': os.path.join(T, 'data'), 'MARU_NO_SQUADS': '1', 'MARU_NO_SURFACE_MCP': '1',
           'MARU_NO_USAGE_STATUS': '1', 'MARU_APP_SESSION': 'abcd1234-aaaa', 'MARU_LANG': 'ko'}
    env.update(extra)
    p = subprocess.run(['bash', os.path.join(scripts_dir, 'maru-claude.sh'), '--resume', '11111111-2222-4333-8444-555555555555', '--fork-session'], env=env, cwd=ROOT, capture_output=True, timeout=60)
    argv = json.load(open(ARGV)) if os.path.exists(ARGV) else None
    return p.returncode, argv, p.stderr.decode('utf-8', 'replace')
def guard_hooks(argv):
    if not argv or '--settings' not in argv: return []
    s = json.loads(argv[argv.index('--settings') + 1])
    return [h for h in s.get('hooks', {}).get('PreToolUse', []) if 'fork-guard.sh' in json.dumps(h)]
rc, argv, err = wrap(os.path.join(repo, 'scripts'), {'MARU_FORK_ROOT': ROOT})
g = guard_hooks(argv)
check('갈래: --settings 에 Edit|Write|MultiEdit|NotebookEdit 훅이 붙는다', rc == 0 and len(g) == 1 and g[0].get('matcher') == 'Edit|Write|MultiEdit|NotebookEdit', (rc, argv, err))
check('갈래: 받은 인자(--resume <id> --fork-session)는 그대로 넘긴다', bool(argv) and argv[-3:] == ['--resume', '11111111-2222-4333-8444-555555555555', '--fork-session'], argv)
rc, argv, err = wrap(os.path.join(repo, 'scripts'), {})
check('갈래가 아니면 훅을 붙이지 않는다', rc == 0 and argv is not None and guard_hooks(argv) == [], (rc, argv))
# 훅 파일이 없는 저장소 복사본: claude 를 띄우지 않고 3
S2 = os.path.join(T, 'repo2', 'scripts'); shutil.copytree(os.path.join(repo, 'scripts'), S2, symlinks=True)
os.remove(os.path.join(S2, 'fork-guard.sh'))
rc, argv, err = wrap(S2, {'MARU_FORK_ROOT': ROOT})
check('훅 파일이 없으면 갈래를 띄우지 않는다(종료 3, claude 안 부름)', rc == 3 and argv is None and '갈래' in err, (rc, argv, err))
print('%d/%d 통과' % (n - fails, n))
sys.exit(1 if fails else 0)
PYEOF
