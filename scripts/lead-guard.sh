#!/bin/bash
# @MX:NOTE 총괄 세션이 다른 프로젝트의 소스 코드를 직접 읽거나 검색하지 못하게 막는 PreToolUse 훅(Read·Grep·Bash)
# @MX:SPEC docs/specs/child-sessions.md
# 쓰기: .claude/settings.json 의 PreToolUse(matcher Read|Grep|Bash). 마루 폴더에서 뜬 세션(총괄과 그 서브에이전트)에만 걸린다.
# 하위 세션(MARU_PARENT_WS 가 있음)·회고(AGENT_REFLECTING)·MARU_LEAD_GUARD=off 는 그대로 통과한다.
# 막을 때만 permissionDecision=deny JSON 한 줄을 낸다. python3 가 없거나 입력이 깨졌거나 오류가 나면 조용히 통과한다(늘 0 으로 끝난다).
set -u
[ -n "${MARU_PARENT_WS:-}" ] && exit 0
[ -n "${AGENT_REFLECTING:-}" ] && exit 0
[ "${MARU_LEAD_GUARD:-}" = off ] && exit 0
ROOT=${CLAUDE_PROJECT_DIR:-}
[ -n "$ROOT" ] && [ -d "$ROOT" ] || exit 0
# python3 찾기: dev-check.sh 와 같은 순서. /usr/bin/python3 는 CLT 가 없는 맥에서 설치 창을 띄우므로 뺀다.
py=""
IFS=: read -r -a _dirs <<< "${MARU_TOOL_DIRS-/Library/Developer/CommandLineTools/usr/bin:/opt/homebrew/bin:/usr/local/bin}"
for _d in ${_dirs[@]+"${_dirs[@]}"}; do
  [ -n "$_d" ] && [ "$_d" != /usr/bin ] && [ -x "$_d/python3" ] && { py=$_d/python3; break; }
done
if [ -z "$py" ]; then py=$(command -v python3 2>/dev/null); [ "$py" != /usr/bin/python3 ] || py=""; fi
[ -n "$py" ] || exit 0
# $(cat <<…) 안에 heredoc 을 두면 macOS 기본 bash 3.2 가 본문의 짝 없는 따옴표(project's 등)를 잘못 읽어 문법 오류가 난다. read 로 받는다.
IFS= read -r -d '' code <<'PYEOF' || true
import json, os, re, shlex, sys
root = os.path.realpath(sys.argv[1])
HOME = os.path.realpath(os.path.expanduser('~'))
try:
    d = json.loads(sys.stdin.read() or '{}')
except Exception:
    sys.exit(0)
if not isinstance(d, dict): sys.exit(0)
tool = d.get('tool_name'); inp = d.get('tool_input') if isinstance(d.get('tool_input'), dict) else {}
cwd0 = d.get('cwd') if isinstance(d.get('cwd'), str) and os.path.isabs(d.get('cwd')) else root

CODE_EXT = {'.c', '.cc', '.cpp', '.cs', '.dart', '.go', '.gradle', '.h', '.hpp', '.java', '.js', '.jsx', '.kt', '.kts',
            '.m', '.mjs', '.cjs', '.php', '.py', '.rb', '.rs', '.scala', '.sh', '.sql', '.swift', '.ts', '.tsx', '.vue', '.svelte'}

def gitdir_of(top):
    # top/.git 이 폴더면 그 폴더, 파일(워크트리)이면 가리키는 곳의 공통 .git 폴더
    g = os.path.join(top, '.git')
    if os.path.isdir(g): return os.path.realpath(g)
    try:
        with open(g, encoding='utf-8', errors='replace') as f: s = f.read(4096)
    except OSError: return None
    m = re.match(r'gitdir:\s*(.+)', s.strip())
    if not m: return None
    p = m.group(1).strip()
    p = os.path.realpath(p if os.path.isabs(p) else os.path.join(top, p))
    parts = p.split(os.sep)
    if 'worktrees' in parts:   # <공통>/.git/worktrees/<이름>
        i = len(parts) - 1 - parts[::-1].index('worktrees')
        return os.sep.join(parts[:i]) or None
    return p

def repo_top(p):
    # p 에서 위로 올라가며 .git 을 찾는다. 홈과 / 의 .git(dotfiles 저장소)은 세지 않는다.
    cur = p
    while True:
        if cur in (HOME, '/', ''): return None
        if os.path.exists(os.path.join(cur, '.git')): return cur
        nxt = os.path.dirname(cur)
        if nxt == cur: return None
        cur = nxt

ROOT_GIT = gitdir_of(repo_top(root) or root) if repo_top(root) else None
OWN = [root, os.path.join(HOME, '.claude')]
cc = os.environ.get('CLAUDE_CONFIG_DIR', '')
if cc and os.path.isabs(cc): OWN.append(os.path.realpath(cc))
mh =os.environ.get('MARU_HOME', '')
if mh and os.path.isabs(mh): OWN.append(os.path.realpath(mh))

def under(p, base): return p == base or p.startswith(base.rstrip(os.sep) + os.sep)

def project_code(p):
    # 마루 자신(저장소·워크트리·기억·설계 문서)이 아니고, git 저장소 안이거나 코드 확장자인 파일·폴더면 참
    if any(under(p, b) for b in OWN): return False
    top = repo_top(p)
    if top:
        if ROOT_GIT and gitdir_of(top) == ROOT_GIT: return False   # 마루 저장소의 다른 워크트리
        return True
    return os.path.splitext(p)[1].lower() in CODE_EXT

def resolve(tok, cwd):
    t = tok
    for h in ('${HOME}', '$HOME'):
        if t.startswith(h): t = HOME + t[len(h):]
    if t == '~' or t.startswith('~/'): t = HOME + t[1:]
    if not os.path.isabs(t): t = os.path.join(cwd, t)
    return os.path.realpath(t)

PATH_IN = re.compile(r'(?<![\w.~$}-])(?:~|\$HOME|\$\{HOME\})?/[^\s\'"`;|&<>()=,]+')

def path_tokens(tok, cwd, env):
    out = []
    if not tok or tok.startswith('-') and '=' not in tok: return out
    if '=' in tok and tok.startswith('-'): tok = tok.split('=', 1)[1]
    tok = re.sub(r'\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?', lambda m: env.get(m.group(1), m.group(0)), tok)   # D=…; cat $D/x
    if re.fullmatch(r'[\w.~/@+-]+', tok) and ('/' in tok or tok.startswith('~') or os.path.exists(os.path.join(cwd, tok))):
        out.append(resolve(tok, cwd))
    for m in PATH_IN.finditer(tok): out.append(resolve(m.group(0), cwd))   # bash -c "…", python -c "open('…')" 속의 경로
    return out

SAFE_CMDS = {'cd', 'ls', 'pwd', 'echo', 'printf', 'true', 'false', 'test', '[', 'open', 'maru', 'date', 'sleep'}
PATCH_FLAGS = ('-p', '-u', '-U', '--patch', '-L', '--full-diff', '--word-diff', '--cc', '-c', '--raw', '--unified', '--patch-with-stat', '--patch-with-raw')

def git_ok(words):
    # 허용: status, branch, rev-parse, worktree list, log(패치 없이), show(--stat 류만)
    i = 1
    while i < len(words) and words[i].startswith('-'):
        i += 2 if words[i] in ('-C', '-c', '--git-dir', '--work-tree') else 1
    if i >= len(words): return True
    sub, rest = words[i], words[i + 1:]
    if sub in ('status', 'branch', 'rev-parse'): return True
    if sub == 'worktree': return bool(rest) and rest[0] == 'list'
    patch = lambda r: any(r == f or r.startswith(f + '=') or (f in ('-L', '-U') and r.startswith(f)) for f in PATCH_FLAGS)
    if sub == 'log': return not any(patch(r) for r in rest)
    if sub == 'show':
        if any(patch(r) or (not r.startswith('-') and ':' in r) for r in rest): return False   # HEAD:파일 은 파일 내용
        return any(r in ('--stat', '--name-only', '--name-status', '--shortstat', '--numstat') for r in rest)
    return False

def seg_ok(words):
    w = list(words)
    while w and re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*=.*', w[0]): w.pop(0)   # FOO=bar 앞붙이기
    if not w: return True
    name = os.path.basename(w[0])
    if name in SAFE_CMDS: return True
    if name == 'git': return git_ok(w)
    return False

def strip_heredocs(cmd):
    # heredoc 본문(maru tell/open 의 브리핑 글)은 명령이 아니므로 뺀다. 본문을 받는 명령의 줄은 그대로 둔다.
    out, end = [], None
    for line in cmd.split('\n'):
        if end is not None:
            if line.strip() == end: end = None
            continue
        out.append(line)
        m = re.search(r'<<-?\s*[\'"]?([A-Za-z_][A-Za-z0-9_]*)[\'"]?', line)
        if m: end = m.group(1)
    return '\n'.join(out)

def bash_hit(cmd):
    # 다른 프로젝트 코드를 건드리는 첫 경로를 돌려준다(허용 명령이면 건너뛴다). 없으면 None.
    cmd = strip_heredocs(cmd).replace('$(', ' ; ').replace('`', ' ; ')   # 명령 치환 속 명령은 따로 본다
    try:
        lx = shlex.shlex(cmd.replace('\n', ' ; '), posix=True, punctuation_chars=';&|()<>')
        lx.whitespace_split = True
        toks = list(lx)
    except ValueError:
        toks = cmd.split()
    cwd = cwd0; env = {'HOME': HOME}
    segs, cur, piped, nxt_piped = [], [], False, False
    for t in toks + [';']:
        if t and set(t) <= set(';&|()'):
            if cur: segs.append((cur, piped))
            cur = []; piped = (t == '|')
            continue
        cur.append(t)
    for words, piped in segs:
        ws = [x for x in words if x not in ('<', '>', '>>', '<<', '<<<') and not re.fullmatch(r'\d+', x)]
        if not ws: continue
        lead = list(ws)
        while lead and re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*=.*', lead[0]):
            k, v = lead.pop(0).split('=', 1)
            if not lead: env[k] = v   # 이름=값 만 있는 마디는 다음 마디에 쓰인다
        if not lead:
            continue
        if lead and lead[0] == 'cd':
            if len(lead) > 1: cwd = resolve(re.sub(r'\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?', lambda m: env.get(m.group(1), m.group(0)), lead[1]), cwd)
            else: cwd = HOME
            continue
        targets = []
        for x in lead[1:]: targets += path_tokens(x, cwd, env)
        if not piped and project_code(cwd) and not seg_ok(ws): targets.append(cwd)
        hits = [p for p in targets if project_code(p)]
        if hits and not seg_ok(ws): return hits[0]
    return None

def here_ok(tp):
    # 마지막 사용자 글에 「여기서 바로 해」 류의 말이 있으면 참
    if not isinstance(tp, str) or not os.path.isfile(tp): return False
    try:
        with open(tp, 'rb') as f:
            f.seek(0, 2); size = f.tell(); f.seek(max(0, size - 4_000_000)); data = f.read()
    except OSError: return False
    for line in reversed(data.decode('utf-8', 'replace').splitlines()):
        try: e = json.loads(line)
        except Exception: continue
        if not isinstance(e, dict) or e.get('type') != 'user' or e.get('isMeta'): continue
        c = (e.get('message') or {}).get('content')
        if isinstance(c, list):
            if any(isinstance(x, dict) and x.get('type') == 'tool_result' for x in c): continue
            c = ' '.join(x.get('text', '') for x in c if isinstance(x, dict) and x.get('type') == 'text')
        if not isinstance(c, str): continue
        return bool(re.search(r'여기서\s*(?:바로\s*)?(?:직접\s*)?(?:해(?:\s*줘|도\s*돼|라)?|하자|읽어(?:\s*줘|\s*봐)?)(?![가-힣])|\b(?:do|read|check) it (?:right )?here\b', c, re.I))
    return False

hit = None
if tool == 'Read':
    p = inp.get('file_path')
    if isinstance(p, str) and p: hit = resolve(p, cwd0)
    if hit and not project_code(hit): hit = None
elif tool == 'Grep':
    p = inp.get('path') if isinstance(inp.get('path'), str) and inp.get('path') else cwd0
    hit = resolve(p, cwd0)
    if not project_code(hit): hit = None
elif tool == 'Bash':
    c = inp.get('command')
    if isinstance(c, str) and c: hit = bash_hit(c)
# 「여기서 바로 해」는 메인 세션에만 통한다(서브에이전트의 기록에서는 첫 사용자 글이 메인이 쓴 지시문이다).
if not hit or (not d.get('agent_id') and here_ok(d.get('transcript_path'))): sys.exit(0)

lang = os.environ.get('MARU_LANG', '')
if lang not in ('ko', 'en'):
    try:
        md = os.environ.get('MARU_DATA', '')
        with open(os.path.join(md if md and os.path.isabs(md) else os.path.join(root, 'data'), 'profile.json'), encoding='utf-8') as f: lang = json.load(f).get('lang', 'ko')
    except Exception: lang = 'ko'
if lang == 'en':
    msg = ("The lead session does not read or search another project's code (%s). Hand it to that work's session: "
           "find it with `maru ws list` and send it with `maru tell <id>`. If no session fits, open one in that project's folder "
           "with `maru open` right away, without asking. Allowed here: git status / git log / git show --stat / ls. "
           "If the user said \"do it right here\", only that task may be done directly. "
           "Tell the user you will check and get back to them, not that you can't say." % hit)
else:
    msg = ("총괄 세션은 다른 프로젝트의 코드를 직접 읽거나 검색하지 않아요(%s). 그 건의 작업 세션에 맡기세요: "
           "`maru ws list` 로 찾아 `maru tell <id>` 로 보냅니다. 맞는 세션이 없으면 묻지 않고 그 프로젝트 폴더로 "
           "바로 `maru open` 해서 확인을 맡깁니다. 여기서 해도 되는 조회는 git status·git log·git show --stat·ls 뿐이에요. "
           "사용자가 「여기서 바로 해」라고 했으면 그 일만 직접 할 수 있어요. "
           "사용자에게는 「말할 수 없어요」가 아니라 「확인해 보고 답할게요」라고 말하세요." % hit)
print(json.dumps({'hookSpecificOutput': {'hookEventName': 'PreToolUse', 'permissionDecision': 'deny',
                                         'permissionDecisionReason': msg}}, ensure_ascii=False))
PYEOF
# @MX:ANCHOR [lead-guard] 총괄 세션의 다른 프로젝트 코드 읽기를 막는 판정
# @MX:SPEC docs/specs/child-sessions.md
"$py" -I -c "$code" "$ROOT" 2>/dev/null || true
exit 0
