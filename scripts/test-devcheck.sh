#!/bin/bash
# @MX:NOTE 개발 하네스 훅(dev-check.sh)의 회귀 시험
# @MX:SPEC docs/specs/README.md
# 시험: 소스 저장소에서만 동작, 편집 뒤 test-mx 실패 전달, WARN 근처 편집 알림, 시험 없이 끝낸 턴 알림, 깨진 입력, 늘 종료 코드 0.
# 실제 홈·data/ 는 건드리지 않는다: 가짜 저장소를 mktemp 폴더에 만들고 임시 경로가 아니면 종료한다. 0=통과 1=실패.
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
exec "$py" -I - "$REPO" "$T" <<'PYEOF'
import json, os, subprocess, sys
repo, T = sys.argv[1], sys.argv[2]
HOOK = os.path.join(repo, 'scripts', 'dev-check.sh')
MX = '@' + 'MX:'
fails = n = 0
def check(name, cond, detail=''):
    global fails, n
    n += 1
    if cond: print('  ok   ' + name)
    else: fails += 1; print('  FAIL ' + name + (' — ' + str(detail)[:300] if detail else ''))
def w(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f: f.write(text)

# 가짜 소스 저장소: test-mx.sh 는 표지 파일이 있으면 실패하는 대역이다.
R = os.path.join(T, 'repo')
w(os.path.join(R, 'docs/specs/README.md'), '# x\n')
w(os.path.join(R, 'scripts/test-mx.sh'), '#!/bin/bash\nif [ -f "$(dirname "$0")/../mxfail" ]; then echo "  FAIL 가짜 검사"; echo "  ok   다른 검사"; exit 1; fi\necho "test-mx: OK"\n')
body = ['// %sNOTE 대역' % MX, '// %sSPEC docs/specs/README.md' % MX] + ['// filler %d' % i for i in range(60)]
body += ['// %sWARN 이 함수는 해시로 고정' % MX, '// %sREASON 바꾸면 보내기 규칙이 느슨해진다' % MX, 'function guarded() {', '  return 1;', '}']
body += ['// tail %d' % i for i in range(80)] + ['function far() { return 2; }', '']
w(os.path.join(R, 'app/x.js'), '\n'.join(body))
w(os.path.join(R, 'app/README.md'), '# 문서\n')
w(os.path.join(R, 'data/memo.js'), 'x\n')
NOREPO = os.path.join(T, 'plain'); os.makedirs(NOREPO)

def run(mode, payload, proj=R, extra=None):
    env = {k: v for k, v in os.environ.items() if k not in ('AGENT_REFLECTING', 'MARU_LANG')}
    env['CLAUDE_PROJECT_DIR'] = proj
    env.update(extra or {})
    raw = payload if isinstance(payload, str) else json.dumps(payload, ensure_ascii=False)
    p = subprocess.run(['bash', HOOK, mode], input=raw, capture_output=True, text=True, env=env, timeout=60)
    return p.returncode, p.stdout, p.stderr

def ctx(out):
    try: return json.loads(out)['hookSpecificOutput']['additionalContext']
    except (ValueError, KeyError, TypeError): return None

def edit(path, new, tool='Edit'):
    ti = {'file_path': path}
    if tool == 'Edit': ti.update(old_string='x', new_string=new)
    elif tool == 'MultiEdit': ti['edits'] = [{'old_string': 'x', 'new_string': new}]
    else: ti['content'] = new
    return {'tool_name': tool, 'tool_input': ti}

X = os.path.join(R, 'app/x.js')
print('== edit')
rc, out, err = run('edit', edit(X, 'function far() { return 2; }'))
check('WARN 에서 먼 곳을 고치고 test-mx 통과 → 출력 없음, 종료 0', rc == 0 and out == '', (rc, out, err))
rc, out, _ = run('edit', edit(X, '  return 1;'))
c = ctx(out)
check('WARN 바로 아래를 고치면 그 줄 번호와 REASON 을 PostToolUse additionalContext 로 알림',
      rc == 0 and c is not None and 'app/x.js:63' in c and 'REASON' in c and json.loads(out)['hookSpecificOutput']['hookEventName'] == 'PostToolUse', out)
rc, out, _ = run('edit', edit(X, '  return 1;', 'MultiEdit'))
check('MultiEdit 의 edits 도 같은 방식으로 봄', ctx(out) is not None and 'app/x.js:63' in ctx(out), out)
rc, out, _ = run('edit', edit(X, 'whole file', 'Write'))
check('Write(파일 전체) → 그 파일의 WARN 을 모두 알림', ctx(out) is not None and 'app/x.js:63' in ctx(out), out)
rc, out, _ = run('edit', edit('app/x.js', '  return 1;'))
check('상대 경로도 저장소 기준으로 해석', ctx(out) is not None and 'app/x.js:63' in ctx(out), out)
open(os.path.join(R, 'mxfail'), 'w').close()
rc, out, _ = run('edit', edit(X, 'function far() { return 2; }'))
c = ctx(out)
check('test-mx 가 실패하면 FAIL 줄만 전달(ok 줄 없음)', rc == 0 and c is not None and '가짜 검사' in c and '다른 검사' not in c, out)
rc, out, _ = run('edit', edit(os.path.join(R, 'app/README.md'), 'x'))
check('소스가 아닌 파일(.md) → 출력 없음', rc == 0 and out == '', out)
rc, out, _ = run('edit', edit(os.path.join(R, 'data/memo.js'), 'x'))
check('app·scripts·bin 밖(data/) → 출력 없음', rc == 0 and out == '', out)
rc, out, _ = run('edit', edit(os.path.join(T, 'elsewhere.js'), 'x'))
check('저장소 밖 파일 → 출력 없음', rc == 0 and out == '', out)
rc, out, _ = run('edit', edit(X, '  return 1;'), proj=NOREPO)
check('명세 폴더가 없는 폴더(앱이 관리하는 복사본) → 아무것도 안 함', rc == 0 and out == '', out)
rc, out, _ = run('edit', edit(X, '  return 1;'), extra={'AGENT_REFLECTING': '1'})
check('회고 중(AGENT_REFLECTING) → 아무것도 안 함', rc == 0 and out == '', out)
os.remove(os.path.join(R, 'mxfail'))
# 지우기 편집(new_string 이 비어 있음)과 같은 글이 여러 곳에 있는 편집
rc, out, _ = run('edit', edit(X, ''))
check('지우기 편집은 위치를 모르므로 파일의 WARN 을 알림', ctx(out) is not None and 'app/x.js:63' in ctx(out), out)
rc, out, _ = run('edit', edit(X, 'missing text that is not in file'))
check('고친 글을 파일에서 못 찾으면 파일의 WARN 을 알림', ctx(out) is not None and 'app/x.js:63' in ctx(out), out)
Z = os.path.join(R, 'app/z.js')
w(Z, '\n'.join(['// %sNOTE z' % MX, '// %sSPEC docs/specs/README.md' % MX, 'dup();'] + ['// f'] * 100 + ['// %sWARN z' % MX, '// %sREASON z' % MX, 'dup();', '']))
rc, out, _ = run('edit', edit(Z, 'dup();'))
check('같은 글이 여러 곳에 있으면 모든 위치를 봄(첫 위치는 멀고 둘째가 WARN 아래)', ctx(out) is not None and 'app/z.js:104' in ctx(out), out)
# 저장소 밖 워크트리(<저장소>-wt/...)
WT = os.path.join(T, 'repo-wt', 'feat')
w(os.path.join(WT, 'docs/specs/README.md'), '# x\n')
w(os.path.join(WT, 'scripts/test-mx.sh'), '#!/bin/bash\necho "  FAIL 워크트리 검사"; exit 1\n')
w(os.path.join(WT, 'app/y.js'), '\n'.join(body))
rc, out, _ = run('edit', edit(os.path.join(WT, 'app/y.js'), '  return 1;'))
c = ctx(out)
check('워크트리의 소스를 고치면 그 워크트리의 test-mx 를 돌리고 WARN 을 알림',
      c is not None and '워크트리 검사' in c and 'feat/app/y.js:63' in c, out)
rc, out, _ = run('edit', edit(os.path.join(T, 'repo-wt', 'loose.js'), 'x'))
check('명세 폴더가 없는 바깥 폴더의 파일 → 출력 없음', rc == 0 and out == '', out)
for bad in ('', '{bad json', '[]', '{"tool_input": "x"}'):
    rc, out, err = run('edit', bad)
    check('깨진 입력 %r → 종료 0, 출력 없음' % bad[:12], rc == 0 and out == '', (rc, out, err))
rc, out, _ = run('nope', edit(X, '  return 1;'))
check('모르는 모드 → 종료 0, 출력 없음', rc == 0 and out == '', out)

print('== stop')
def tr(name, rows):
    p = os.path.join(T, name)
    with open(p, 'w', encoding='utf-8') as f:
        for r in rows: f.write(json.dumps(r, ensure_ascii=False) + '\n')
    return p
def user(text): return {'type': 'user', 'message': {'role': 'user', 'content': text}}
def result(): return {'type': 'user', 'message': {'role': 'user', 'content': [{'type': 'tool_result', 'tool_use_id': 'a', 'content': 'ok'}]}}
def tool(name, inp, side=False):
    e = {'type': 'assistant', 'message': {'role': 'assistant', 'content': [{'type': 'tool_use', 'id': 'a', 'name': name, 'input': inp}]}}
    if side: e['isSidechain'] = True
    return e
ed = tool('Edit', {'file_path': X, 'old_string': 'a', 'new_string': 'b'})
def stop(rows, **kw):
    d = {'transcript_path': tr('t.jsonl', rows)}; d.update(kw)
    return run('stop', d)

rc, out, _ = stop([user('고쳐 줘'), ed, result()])
try: sm = json.loads(out).get('systemMessage', '')
except ValueError: sm = ''
check('소스를 고치고 시험 없이 끝냄 → systemMessage 로 알림(막지 않음: decision 없음)',
      rc == 0 and 'app/x.js' in sm and 'decision' not in out, out)
rc, out, _ = stop([user('고쳐 줘'), ed, result(), tool('Bash', {'command': 'bash scripts/test-mx.sh'}), result()])
check('scripts/test-*.sh 를 돌렸으면 조용함', rc == 0 and out == '', out)
for cmd, quiet in (('cat scripts/test-mx.sh', False), ('grep -n x scripts/test-mx.sh', False), ('cd app && npm run lint', False),
                   ('cd app && timeout 300 node tests/run.js', True), ('MARU_LANG=en ./scripts/test-lang.sh | tail -3', True),
                   ('bash /abs/path/scripts/test-mx.sh', True)):
    rc, out, _ = stop([user('고쳐 줘'), ed, result(), tool('Bash', {'command': cmd}), result()])
    check('%r → %s' % (cmd, '시험으로 셈' if quiet else '시험으로 세지 않음(알림)'), (out == '') == quiet, out)
rc, out, _ = stop([user('고쳐 줘'), ed, result(), tool('Bash', {'command': 'cd app && npm test'}), result()])
check('npm test 를 돌렸으면 조용함', rc == 0 and out == '', out)
rc, out, _ = stop([user('고쳐 줘'), ed, result(), tool('Bash', {'command': 'bash scripts/test-mx.sh'}), user('하나 더'), ed, result()])
check('시험은 앞 턴에만 있고 이번 턴(마지막 사용자 글 뒤)엔 없음 → 알림', 'systemMessage' in out, out)
rc, out, _ = stop([user('고쳐 줘'), ed, result(), user('설명만 해 줘'), tool('Read', {'file_path': X}), result()])
check('이번 턴에 고친 것이 없으면 조용함', rc == 0 and out == '', out)
rc, out, _ = stop([user('고쳐 줘'), tool('Edit', {'file_path': os.path.join(R, 'app/README.md')}), result()])
check('문서만 고쳤으면 조용함', rc == 0 and out == '', out)
rc, out, _ = stop([user('고쳐 줘'), tool('Edit', {'file_path': X}, side=True), result()])
check('서브에이전트(사이드체인)의 편집은 세지 않음', rc == 0 and out == '', out)
rc, out, _ = stop([user('고쳐 줘'), ed, result()], stop_hook_active=True)
check('stop_hook_active 이면 조용함', rc == 0 and out == '', out)
rc, out, _ = run('stop', {'transcript_path': tr('t2.jsonl', [user('고쳐 줘'), ed, result()])}, extra={'MARU_LANG': 'en'})
check('MARU_LANG=en 이면 영어 문구', 'dev harness' in out and '개발' not in out, out)
D = os.path.join(T, 'mdata'); w(os.path.join(D, 'profile.json'), '{"lang": "en"}')
rc, out, _ = run('stop', {'transcript_path': tr('t4.jsonl', [user('고쳐 줘'), ed, result()])}, extra={'MARU_DATA': D})
check('환경변수가 없으면 MARU_DATA/profile.json 의 lang 을 따름', 'dev harness' in out, out)
rc, out, _ = run('stop', {'transcript_path': os.path.join(T, 'none.jsonl')})
check('기록 파일이 없으면 종료 0, 출력 없음', rc == 0 and out == '', out)
rc, out, _ = run('stop', {'transcript_path': tr('t3.jsonl', [user('x'), ed])}, proj=NOREPO)
check('소스 저장소가 아니면 stop 도 아무것도 안 함', rc == 0 and out == '', out)

print('== 저장소 배선')
h = json.load(open(os.path.join(repo, '.claude/settings.json')))['hooks']
cmds = [(ev, e.get('matcher'), y['command']) for ev in h for e in h[ev] for y in e['hooks']]
check('PostToolUse(Write|Edit|MultiEdit) 에 dev-check.sh edit 가 하나',
      [c for c in cmds if c[2].endswith('dev-check.sh edit')] == [('PostToolUse', 'Write|Edit|MultiEdit', '"$CLAUDE_PROJECT_DIR"/scripts/dev-check.sh edit')], cmds)
check('Stop 에 dev-check.sh stop 이 하나', [c for c in cmds if c[2].endswith('dev-check.sh stop')] == [('Stop', None, '"$CLAUDE_PROJECT_DIR"/scripts/dev-check.sh stop')], cmds)

print()
if fails: print('test-devcheck: 실패 %d / %d' % (fails, n)); sys.exit(1)
print('test-devcheck: OK (%d 항목)' % n)
PYEOF
