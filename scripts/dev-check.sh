#!/bin/bash
# @MX:NOTE 개발 하네스 훅: 소스 편집 뒤 @MX 검사와 WARN 구역 알림(edit), 시험 없이 끝낸 턴 알림(stop)
# @MX:SPEC docs/specs/README.md
# 쓰기: dev-check.sh edit  (PostToolUse, Write|Edit|MultiEdit)
#       dev-check.sh stop  (Stop)
# 소스 저장소(docs/specs/README.md 와 scripts/test-mx.sh 가 있는 곳)에서만 동작한다. 앱이 관리하는 복사본에서는 아무것도 하지 않는다.
# 막지 않는다. 알릴 것이 있을 때만 JSON 한 줄을 내고 늘 0 으로 끝난다. 오류가 나도 조용히 0 으로 끝난다.
set -u
mode=${1:-}
REPO=${CLAUDE_PROJECT_DIR:-}
[ -n "$REPO" ] && [ -f "$REPO/docs/specs/README.md" ] && [ -f "$REPO/scripts/test-mx.sh" ] || exit 0
case "$mode" in edit|stop) ;; *) exit 0 ;; esac
[ -n "${AGENT_REFLECTING:-}" ] && exit 0
# python3 찾기: talk-log.sh 와 같은 순서. /usr/bin/python3 는 CLT 가 없는 맥에서 설치 창을 띄우므로 뺀다.
py=""
IFS=: read -r -a _dirs <<< "${MARU_TOOL_DIRS-/Library/Developer/CommandLineTools/usr/bin:/opt/homebrew/bin:/usr/local/bin}"
for _d in ${_dirs[@]+"${_dirs[@]}"}; do
  [ -n "$_d" ] && [ "$_d" != /usr/bin ] && [ -x "$_d/python3" ] && { py=$_d/python3; break; }
done
if [ -z "$py" ]; then py=$(command -v python3 2>/dev/null); [ "$py" != /usr/bin/python3 ] || py=""; fi
[ -n "$py" ] || exit 0
code=$(cat <<'PYEOF'
import json, os, re, subprocess, sys
mode, repo = sys.argv[1], os.path.realpath(sys.argv[2])
raw = sys.stdin.read()
MX = '@' + 'MX:'
SRC_DIRS = ('app/', 'scripts/', 'bin/')
SRC_EXT = ('.js', '.sh', '.py', '.css', '.html')

def is_tree(d):
    return os.path.isfile(os.path.join(d, 'docs/specs/README.md')) and os.path.isfile(os.path.join(d, 'scripts/test-mx.sh'))

def src_of(p):
    # 소스 파일이면 (그 파일이 속한 마루 소스 트리, 트리 기준 경로), 아니면 None.
    # 트리는 이 저장소이거나, 저장소 밖에 만든 워크트리(<저장소>-wt/...)처럼 명세 폴더와 test-mx.sh 를 가진 가장 가까운 상위 폴더다.
    if not isinstance(p, str) or not p: return None
    p = os.path.realpath(p if os.path.isabs(p) else os.path.join(repo, p))
    root = repo if p.startswith(repo + os.sep) else None
    if root is None:
        d = os.path.dirname(p)
        for _ in range(12):
            if is_tree(d): root = d; break
            if os.path.dirname(d) == d: break
            d = os.path.dirname(d)
    if root is None: return None
    r = os.path.relpath(p, root)
    if not r.startswith(SRC_DIRS) or '/node_modules/' in '/' + r: return None
    base = os.path.basename(r)
    if not (base.endswith(SRC_EXT) or (r.startswith('bin/') and '.' not in base)): return None
    return root, r

def src_rel(p):
    # 보여 줄 경로: 이 저장소면 저장소 기준, 워크트리면 그 폴더 이름을 앞에 붙인다.
    x = src_of(p)
    if x is None: return None
    root, r = x
    return r if root == repo else os.path.basename(root) + '/' + r

def lang():
    # lib.sh 의 T 와 같은 순서: 환경변수 MARU_LANG > $MARU_DATA/profile.json 의 lang > ko
    v = os.environ.get('MARU_LANG')
    if v in ('ko', 'en'): return v
    try:
        f = os.path.join(os.environ.get('MARU_DATA') or os.path.join(repo, 'data'), 'profile.json')
        if os.path.isfile(f) and not os.path.islink(f) and os.path.getsize(f) <= 4096:
            with open(f, encoding='utf-8') as fh: o = json.load(fh)
            if isinstance(o, dict) and o.get('lang') in ('ko', 'en'): return o['lang']
    except (OSError, ValueError):
        pass
    return 'ko'

def out(event, text):
    if event == 'Stop':
        sys.stdout.write(json.dumps({'systemMessage': text}, ensure_ascii=False))
    else:
        sys.stdout.write(json.dumps({'hookSpecificOutput': {'hookEventName': event, 'additionalContext': text}}, ensure_ascii=False))

try: data = json.loads(raw)
except ValueError: sys.exit(0)
if not isinstance(data, dict): sys.exit(0)

if mode == 'edit':
    ti = data.get('tool_input') or {}
    if not isinstance(ti, dict): sys.exit(0)
    x = src_of(ti.get('file_path'))
    if not x: sys.exit(0)
    root, r = x
    shown = src_rel(ti.get('file_path'))
    msgs = []
    # 1. 형식 검사(test-mx). 고친 파일이 속한 트리에서 돌리고 실패 줄만 전한다.
    try:
        p = subprocess.run(['bash', os.path.join(root, 'scripts', 'test-mx.sh')], capture_output=True, text=True, timeout=20)
        if p.returncode != 0:
            bad = [l.strip() for l in p.stdout.splitlines() if 'FAIL' in l][:8]
            msgs.append('scripts/test-mx.sh 실패(이 편집 뒤):\n' + '\n'.join(bad))
    except (OSError, subprocess.SubprocessError):
        pass
    # 2. 고친 범위 근처의 WARN 태그. 위치를 모르는 편집(지우기, 못 찾음)은 파일 전체로 본다.
    try:
        with open(os.path.join(root, r), encoding='utf-8', errors='replace') as f: L = f.read().split('\n')
    except OSError: L = []
    warns = [i for i, l in enumerate(L) if MX + 'WARN' in l]
    if warns:
        text = '\n'.join(L)
        whole = data.get('tool_name') == 'Write'
        spans = []
        if not whole:
            eds = ti.get('edits') if isinstance(ti.get('edits'), list) else [ti]
            for e in eds:
                s = e.get('new_string') if isinstance(e, dict) else None
                if not isinstance(s, str) or not s.strip(): whole = True; break
                k = text.find(s); found = False
                while k >= 0:
                    a = text.count('\n', 0, k); spans.append((a, a + s.count('\n'))); found = True
                    k = text.find(s, k + 1)
                if not found: whole = True; break
        hit = set(warns) if whole else {w for w in warns for a, b in spans if a - 40 <= w <= b}
        for w in sorted(hit)[:5]:
            nxt = L[w + 1].strip() if w + 1 < len(L) else ''
            reason = nxt if MX + 'REASON' in nxt else ''
            msgs.append('%s:%d 근처를 고쳤다. %s%s' % (shown, w + 1, L[w].strip(), (' / ' + reason) if reason else ''))
        if hit: msgs.append('WARN 구역이면 그 이유를 어기지 않았는지 확인하고, 약속을 바꿨다면 명세의 같은 R 번호도 고친다.')
    if msgs: out('PostToolUse', '[개발 하네스] ' + '\n'.join(msgs))
    sys.exit(0)

# stop: 마지막 사용자 글 뒤로 소스를 고쳤는데 시험 명령이 없으면 알린다.
if data.get('stop_hook_active'): sys.exit(0)
tp = data.get('transcript_path')
if not isinstance(tp, str) or not os.path.isfile(tp): sys.exit(0)
entries = []
try:
    with open(tp, encoding='utf-8', errors='replace') as f:
        for line in f:
            try: entries.append(json.loads(line))
            except ValueError: pass
except OSError: sys.exit(0)

def is_human(e):
    if e.get('type') != 'user' or e.get('isSidechain') or e.get('isMeta'): return False
    c = (e.get('message') or {}).get('content')
    if isinstance(c, str): return True
    return isinstance(c, list) and any(isinstance(x, dict) and x.get('type') == 'text' for x in c) \
        and not any(isinstance(x, dict) and x.get('type') == 'tool_result' for x in c)

start = 0
for i, e in enumerate(entries):
    if isinstance(e, dict) and is_human(e): start = i
TEST_HEADS = ('npm test', 'npm run test', 'npm t ')
def runs_test(cmd):
    # 실행한 명령만 센다(cat·grep 으로 시험 파일을 본 것은 세지 않는다).
    for seg in re.split(r'&&|\|\||[;|\n]', cmd):
        t = seg.strip().split()
        while t and (re.match(r'^[A-Za-z_][A-Za-z0-9_]*=', t[0]) or t[0] in ('timeout', 'env', 'time') or re.match(r'^\d+[smh]?$', t[0])): t = t[1:]
        if not t: continue
        if t[0] in ('bash', 'sh', 'zsh') and len(t) > 1: t = t[1:]
        h = ' '.join(t)
        if re.search(r'(^|/)scripts/test-[A-Za-z0-9-]+\.sh$', t[0]): return True
        if any((h + ' ').startswith(x) for x in TEST_HEADS): return True
        if t[0] == 'node' and len(t) > 1 and re.search(r'(^|/)tests?(/|\.js$)', t[1]): return True
    return False
edited = []; tested = False
for e in entries[start:]:
    if not isinstance(e, dict) or e.get('type') != 'assistant' or e.get('isSidechain'): continue
    for x in (e.get('message') or {}).get('content') or []:
        if not isinstance(x, dict) or x.get('type') != 'tool_use': continue
        inp = x.get('input') or {}
        if x.get('name') in ('Write', 'Edit', 'MultiEdit'):
            r = src_rel(inp.get('file_path'))
            if r and r not in edited: edited.append(r)
        elif x.get('name') == 'Bash' and runs_test(str(inp.get('command', ''))):
            tested = True
if edited and not tested:
    files = ', '.join(edited[:4]) + (' +%d' % (len(edited) - 4) if len(edited) > 4 else '')
    # 사용자에게 보이는 문구: lib.sh 의 T 와 같은 언어 해석
    if lang() == 'en':
        out('Stop', '[dev harness] Source files changed this turn (%s), but no test command was run. Report "passed" only from a run you made.' % files)
    else:
        out('Stop', '[개발 하네스] 이번 턴에 소스를 고쳤지만(%s) 시험 명령을 돌린 기록이 없어요. "통과"는 직접 돌린 결과로만 말해요.' % files)
PYEOF
)
head -c 16777216 | "$py" -I -c "$code" "$mode" "$REPO" 2>/dev/null
exit 0
