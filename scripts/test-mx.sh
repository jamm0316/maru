#!/bin/bash
# @MX:NOTE 코드의 @MX 태그와 docs/specs 의 명세가 서로 맞는지 확인하는 시험
# @MX:SPEC docs/specs/README.md
# 읽기만 한다(저장소를 고치지 않고 data/ 를 읽지 않는다). 네트워크 접속 없음. 0=통과 1=실패.
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
py=""
for d in /Library/Developer/CommandLineTools/usr/bin /opt/homebrew/bin /usr/local/bin; do
  [ -x "$d/python3" ] && "$d/python3" -c 'pass' >/dev/null 2>&1 </dev/null && { py=$d/python3; break; }
done
[ -n "$py" ] || { echo "python3 를 찾지 못함" >&2; exit 1; }
exec "$py" -I - "$REPO" <<'PYEOF'
import os, re, sys
repo = sys.argv[1]
MX = '@' + 'MX:'
fails = 0; n = 0
def check(name, cond, detail=''):
    global fails, n
    n += 1
    if cond: print('  ok   ' + name)
    else:
        fails += 1; print('  FAIL ' + name + (': ' + detail if detail else ''))

def rel(p): return os.path.relpath(p, repo)
def lines_of(p):
    try:
        with open(p, encoding='utf-8', errors='replace') as f: return f.read().split('\n')
    except OSError: return []

# 대상 소스 파일
src = []
def add_dir(d, pred):
    full = os.path.join(repo, d)
    if not os.path.isdir(full): return
    for name in sorted(os.listdir(full)):
        p = os.path.join(full, name)
        if os.path.isfile(p) and not os.path.islink(p) and pred(name): src.append(p)
is_script = lambda nm: nm.endswith(('.sh', '.py')) or ('.' not in nm and nm not in ('CLAUDE',))
add_dir('scripts', is_script)
add_dir('bin', lambda nm: True)
add_dir('app', lambda nm: nm.endswith('.js'))
add_dir('app/lib', lambda nm: nm.endswith('.js'))
add_dir('app/main', lambda nm: nm.endswith('.js'))
add_dir('app/renderer', lambda nm: nm.endswith(('.js', '.css', '.html')))
add_dir('app/tools', lambda nm: nm.endswith('.js'))
for nm in ('install.sh', 'uninstall.sh'):
    p = os.path.join(repo, nm)
    if os.path.isfile(p): src.append(p)
check('대상 소스 파일을 찾음', len(src) >= 30, str(len(src)))

spec_dir = os.path.join(repo, 'docs', 'specs')
specs = sorted(f for f in os.listdir(spec_dir) if f.endswith('.md') and f != 'README.md') if os.path.isdir(spec_dir) else []
check('명세가 있음', len(specs) >= 8, str(len(specs)))

# 1. 파일 머리
no_note = []; bad_spec = []
for p in src:
    L = lines_of(p)[:15]
    idx = next((i for i, l in enumerate(L) if MX + 'NOTE' in l), -1)
    if idx < 0: no_note.append(rel(p)); continue
    nxt = lines_of(p)[idx + 1] if idx + 1 < len(lines_of(p)) else ''
    m = re.search(re.escape(MX) + r'SPEC (\S+)', nxt)
    if not m or not os.path.isfile(os.path.join(repo, m.group(1))): bad_spec.append(rel(p))
check('모든 소스 파일의 첫 15줄에 NOTE 가 있음', not no_note, ', '.join(no_note[:8]))
check('NOTE 다음 줄의 SPEC 이 있는 명세를 가리킴', not bad_spec, ', '.join(bad_spec[:8]))

# 2. 태그 전체
anchors = {}  # name -> (file, spec)
dup = []; anchor_no_spec = []; warn_no_reason = []; spec_missing = []; personal = []
for p in src:
    L = lines_of(p)
    for i, l in enumerate(L):
        if MX not in l: continue
        if '/Users/' in l: personal.append('%s:%d' % (rel(p), i + 1))
        nxt = L[i + 1] if i + 1 < len(L) else ''
        for m in re.finditer(re.escape(MX) + r'SPEC (\S+)', l):
            if not os.path.isfile(os.path.join(repo, m.group(1))): spec_missing.append('%s:%d' % (rel(p), i + 1))
        m = re.search(re.escape(MX) + r'ANCHOR \[([a-z0-9-]+)\]', l)
        if m:
            name = m.group(1)
            if name in anchors: dup.append(name)
            s = re.search(re.escape(MX) + r'SPEC (\S+)', nxt)
            if not s: anchor_no_spec.append('%s:%d' % (rel(p), i + 1))
            anchors[name] = (rel(p), s.group(1) if s else '')
        elif MX + 'ANCHOR' in l: anchor_no_spec.append('%s:%d(이름 없음)' % (rel(p), i + 1))
        if MX + 'WARN' in l and MX + 'REASON' not in nxt: warn_no_reason.append('%s:%d' % (rel(p), i + 1))
check('앵커 이름이 저장소에서 하나뿐임', not dup, ', '.join(dup[:8]))
check('앵커 다음 줄에 SPEC 이 있음', not anchor_no_spec, ', '.join(anchor_no_spec[:8]))
check('WARN 다음 줄에 REASON 이 있음', not warn_no_reason, ', '.join(warn_no_reason[:8]))
check('SPEC 이 가리키는 파일이 모두 있음', not spec_missing, ', '.join(spec_missing[:8]))
check('태그에 홈 절대 경로가 없음', not personal, ', '.join(personal[:8]))
check('앵커가 있음', len(anchors) >= 60, str(len(anchors)))

# 3. 명세의 「코드 위치」 표와 코드의 앵커
row = re.compile(r'^\| ([a-z][a-z0-9-]+) \| `?([A-Za-z0-9_./-]+)`? \|')
table = {}  # name -> (file, spec)
long_specs = []
for f in specs:
    L = lines_of(os.path.join(spec_dir, f))
    if len(L) > 151: long_specs.append('%s(%d줄)' % (f, len(L)))
    for l in L:
        m = row.match(l)
        if m: table[m.group(1)] = (m.group(2), 'docs/specs/' + f)
check('명세가 150줄 이하', not long_specs, ', '.join(long_specs))
missing_in_code = sorted(k for k in table if k not in anchors)
missing_in_spec = sorted(k for k in anchors if k not in table)
wrong_file = sorted(k for k in table if k in anchors and anchors[k][0] != table[k][0])
wrong_spec = sorted(k for k in table if k in anchors and anchors[k][1] != table[k][1])
check('명세의 앵커가 모두 코드에 있음', not missing_in_code, ', '.join(missing_in_code[:10]))
check('코드의 앵커가 모두 명세에 있음', not missing_in_spec, ', '.join(missing_in_spec[:10]))
check('앵커의 파일이 명세와 같음', not wrong_file, ', '.join(wrong_file[:10]))
check('앵커의 SPEC 이 그 앵커를 적은 명세임', not wrong_spec, ', '.join(wrong_spec[:10]))

# 4. 도메인 표
readme = lines_of(os.path.join(spec_dir, 'README.md'))
linked = set(re.findall(r'\]\(([a-z-]+\.md)\)', '\n'.join(readme)))
check('도메인 표의 명세 파일이 모두 있음', all(os.path.isfile(os.path.join(spec_dir, x)) for x in linked) and len(linked) >= 8)
check('모든 명세가 도메인 표에 있음', set(specs) <= linked, ', '.join(sorted(set(specs) - linked)))

if fails:
    print('\ntest-mx: FAIL %d / %d' % (fails, n)); sys.exit(1)
print('\ntest-mx: OK (%d 항목)' % n)
PYEOF
