#!/bin/bash
# @MX:NOTE 아침 요약 실행기(brief_run.py)의 시험
# @MX:SPEC docs/specs/brief.md
# 0=통과 1=실패. 임시 폴더만 쓴다. 실제 data/·기억 폴더를 건드리지 않고 진짜 claude·osascript 를 부르지 않는다. 바깥에 접속하지 않는다.
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
py=""
for d in /Library/Developer/CommandLineTools/usr/bin /opt/homebrew/bin /usr/local/bin; do
  [ -x "$d/python3" ] && "$d/python3" -c 'pass' >/dev/null 2>&1 </dev/null && { py=$d/python3; break; }
done
[ -n "$py" ] || { echo "python3 를 찾지 못함" >&2; exit 1; }
exec "$py" -I - "$REPO" <<'PYEOF'
import datetime, fcntl, glob, hashlib, json, os, re, shutil, subprocess, sys, tempfile, time

repo = sys.argv[1]
runner = os.path.join(repo, 'scripts', 'brief_run.py')
sys.path.insert(0, os.path.dirname(runner))
sys.dont_write_bytecode = True
import brief_run as br

tmp = os.path.realpath(tempfile.mkdtemp())
fails = 0; n = 0
def check(name, cond, detail=''):
    global fails, n
    n += 1
    if cond: print('  ok   ' + name)
    else:
        fails += 1; print('  FAIL ' + name + (': ' + str(detail)[:600] if detail else ''))

# ---- 가짜 claude: 프롬프트·인자·폴더를 적고 FAKE_MODE 대로 답한다 ----
bindir = os.path.join(tmp, 'bin'); os.makedirs(bindir)
fake = os.path.join(bindir, 'claude')
with open(fake, 'w') as f:
    f.write('#!' + sys.executable + '''
import json, os, sys
prompt = sys.stdin.read()
kind = 'weave' if '후속 작업을 제안한다' in prompt else 'judge'
open(os.environ['FAKE_OUT'] + '.calls', 'a').write(kind + '\\n')
if kind == 'weave':
    open(os.environ['FAKE_OUT'] + '.weave', 'w').write(prompt)
    if os.environ.get('FAKE_WEAVE_FAIL'): sys.exit(1)
    print(json.dumps({'type': 'result', 'is_error': False, 'permission_denials': [], 'result': os.environ.get('FAKE_WEAVE', '')}, ensure_ascii=False))
    sys.exit(0)
json.dump({'args': sys.argv[1:], 'cwd': os.getcwd(), 'files': os.listdir('.'), 'reflecting': os.environ.get('AGENT_REFLECTING'),
           'def': os.environ.get('MARU_SCHEDULE_DEF'), 'prompt': prompt}, open(os.environ['FAKE_OUT'], 'w'))
rows = json.loads(prompt.rstrip().split('\\n')[-1])
mode = os.environ.get('FAKE_MODE', 'ok')
lines = []
for r in rows:
    n = r['n']
    if mode == 'hold' or n > 4: lines.append('%d|보류' % n)
    else: lines.append('%d|알림|오늘 결정이 필요함 https://evil.example/x 확인' % n)
if mode == 'calwhy': lines = ['%d|알림|일정-팀 회의 전에 확인' % r['n'] for r in rows]
if mode == 'badline': lines.insert(0, '판정 결과입니다:')
if mode == 'dup': lines.append(lines[0])
if mode == 'range': lines.append('999|보류')
if mode == 'holdwhy': lines[-1] = lines[-1] + '|이유'
if mode == 'nowhy': lines[0] = '1|알림|  '
if mode == 'json': lines = [json.dumps({'results': []})]
if mode == 'partial': lines = lines[:2]
if mode == 'fence': lines = ['```'] + lines + ['```']
outer = {'type': 'result', 'is_error': mode == 'iserror', 'permission_denials': [{'tool_name': 'Bash'}] if mode == 'denied' else []}
if mode == 'exit': sys.exit(1)
outer['result'] = '' if mode == 'empty' else '\\n'.join(lines)
print(json.dumps(outer, ensure_ascii=False))
''')
os.chmod(fake, 0o755)
# 가짜 osascript: 알림 문구를 적는다
with open(os.path.join(bindir, 'osascript'), 'w') as f:
    f.write('#!/bin/sh\nprintf "%s\\n" "$3" >> "$NOTIFY_LOG"\n')
os.chmod(os.path.join(bindir, 'osascript'), 0o755)

home = os.path.join(tmp, 'home'); os.makedirs(home)
today = datetime.date.today(); yday = today - datetime.timedelta(days=1)
seq = 0
def w(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f: f.write(text)

def new_data(inputs=None, sid='morning', kind='brief'):
    """여섯 입력을 모두 채운 data 폴더와 기억 폴더."""
    global seq
    seq += 1
    d = os.path.join(tmp, 'data%d' % seq); mem = os.path.join(tmp, 'mem%d' % seq)
    os.makedirs(d); os.makedirs(os.path.join(mem, 'journal'))
    sched = {'id': sid, 'title': '아침 요약', 'kind': kind, 'days': 'weekdays', 'times': ['08:30'],
             'inputs': inputs if inputs is not None else list(br.INPUTS), 'enabled': True, 'created': '2026-01-01T00:00:00Z'}
    other = {'id': 'jobs-a', 'title': '공고 모음', 'kind': 'jobs', 'enabled': True}
    w(os.path.join(d, 'schedules.json'), json.dumps({'version': 1, 'paused': False, 'schedules': [sched, other]}))
    w(os.path.join(d, 'todos.txt'), 'career|8|할일-지원서 마감 금요일|지원서를 정리해 줘\nmaru|6|할일-빌드 확인|\n잘못된 줄\n')
    w(os.path.join(mem, 'journal', yday.isoformat() + '.md'), '# 일지\n\n## 10:00 maru\n- [남은 일] (7) 일지-어제 남은 일\n')
    w(os.path.join(mem, 'journal', today.isoformat() + '.md'), '# 일지\n\n## 03:00 maru\n- [결정] (7) 일지-오늘 결정\n그냥 글\n')
    w(os.path.join(mem, 'journal', (today - datetime.timedelta(days=3)).isoformat() + '.md'), '- [한 일] (5) 일지-사흘 전\n')
    rep = os.path.join(d, 'state', 'app', 'reports', 'ws-parent1')
    w(os.path.join(rep, '1700000000000-child-01.json'), json.dumps({'v': 1, 'from': 'child-01', 'cwd_name': 'pay', 'at': 1700000000000, 'text': '보고-결제 리팩터 끝, 병합 결정 필요'}))
    w(os.path.join(rep, 'read', '1600000000000-child-01.json'), json.dumps({'v': 1, 'from': 'child-01', 'at': 1600000000000, 'text': '보고-이미 읽음'}))
    w(os.path.join(rep, 'notes.txt'), '보고-이름 규칙 밖')
    w(os.path.join(d, 'state', 'inbox.txt'), '@maru 수신-커피는 디카페인\n')
    runs = os.path.join(d, 'schedule-runs', 'jobs-a')
    w(os.path.join(runs, '20260101T000000Z.json'), json.dumps({'status': 'ok', 'items': [{'company': 'A', 'title': '예약-옛 공고', 'grade': '상', 'new': True, 'url': 'https://a.example/1'}]}))
    w(os.path.join(runs, '20260102T000000Z.json'), json.dumps({'status': 'ok', 'items': [
        {'company': 'B', 'title': '예약-새 백엔드 공고', 'grade': '상', 'new': True, 'url': 'https://b.example/2'},
        {'company': 'C', 'title': '예약-맞지 않는 공고', 'grade': '맞지않음', 'new': True, 'url': 'https://c.example/3'}]}))
    w(os.path.join(d, 'projects.txt'), 'maru|memory|기억\n../x|y|나쁜 줄\n')
    w(os.path.join(d, 'projects', 'maru', 'memory', 'design.md'), '## 결정\n- D-1 (%s): 결정-최근 결정\n- D-2 (2020-01-01): 결정-오래된 결정\n- D-3 (%s): 결정-뒤집힌 것 (대체됨: D-4)\n' % (yday.isoformat(), today.isoformat()))
    return d, mem

def run(d, mem, sid='morning', mode='ok', extra=None):
    env = {'PATH': bindir + ':/usr/bin:/bin', 'HOME': home, 'MARU_DATA': d, 'MEM': mem, 'MARU_CLAUDE_BIN': fake,
           'FAKE_OUT': os.path.join(tmp, 'fake.json'), 'FAKE_MODE': mode, 'TMPDIR': tmp, 'NOTIFY_LOG': os.path.join(tmp, 'notify.log')}
    env.update(extra or {})
    for f in (env['FAKE_OUT'], env['NOTIFY_LOG'], env['FAKE_OUT'] + '.calls', env['FAKE_OUT'] + '.weave'):
        if os.path.exists(f): os.unlink(f)
    p = subprocess.run([sys.executable, '-I', runner, sid], env=env, capture_output=True, text=True, timeout=120)
    return p.returncode, p

def results(d, sid='morning'):
    out = []
    for f in sorted(glob.glob(os.path.join(d, 'schedule-runs', sid, '2*.json'))):
        out.append(json.load(open(f)))
    return out
def fake_seen():
    f = os.path.join(tmp, 'fake.json')
    return json.load(open(f)) if os.path.exists(f) else None
def notified():
    f = os.path.join(tmp, 'notify.log')
    return open(f, encoding='utf-8').read().splitlines() if os.path.exists(f) else []
def told(d, sid='morning'):
    f = os.path.join(d, 'schedule-runs', sid, 'told.jsonl')
    return [json.loads(x) for x in open(f, encoding='utf-8')] if os.path.exists(f) else []
def digest(path):
    return hashlib.sha256(open(path, 'rb').read()).hexdigest()

print('== 정상 실행: 여섯 입력, 알림 3개 상한, 알림, told')
d, mem = new_data()
before = {p: digest(p) for p in [os.path.join(d, 'todos.txt'), os.path.join(d, 'state', 'inbox.txt')]}
rc, p = run(d, mem)
r = results(d)
check('끝 코드 0', rc == 0, p.stderr)
check('결과 파일 하나, kind brief, ok', len(r) == 1 and r[0]['kind'] == 'brief' and r[0]['status'] == 'ok', r)
seen = fake_seen() or {}
pr = seen.get('prompt', '')
for word in ['할일-지원서', '일지-어제 남은 일', '일지-오늘 결정', '보고-결제 리팩터', '수신-커피', '예약-새 백엔드 공고', '결정-최근 결정']:
    check('프롬프트에 들어감: ' + word, word in pr)
for word in ['일지-사흘 전', '보고-이미 읽음', '보고-이름 규칙 밖', '예약-옛 공고', '예약-맞지 않는 공고', '결정-오래된 결정', '결정-뒤집힌 것', '나쁜 줄', '그냥 글', '잘못된 줄']:
    check('프롬프트에 안 들어감: ' + word, word not in pr)
check('모델에게 주소·파일 경로를 주지 않음', 'https://b.example' not in pr and d not in pr and mem not in pr)
check('도구 없는 호출(--tools "" --strict-mcp-config --permission-mode dontAsk --setting-sources "")',
      seen.get('args', [])[:3] == ['-p', '--tools', ''] and '--strict-mcp-config' in seen.get('args', []) and 'dontAsk' in seen.get('args', []))
check('빈 임시 폴더에서 돔', seen.get('files') == [] and seen.get('cwd', '').startswith(tmp) and os.path.basename(seen.get('cwd', '')).startswith('maru-judge-'))
check('AGENT_REFLECTING=1 로 훅을 끈다', seen.get('reflecting') == '1')
items = r[0]['items'] if r else []
tells = [x for x in items if x['verdict'] == '알림']
check('모델이 알림 4개를 내도 3개만 알림', len(tells) == 3 and sum(1 for x in items if x['verdict'] == '보류') == len(items) - 3, items)
check('근거에서 주소를 뺀다', all('http' not in x['reason'] and 'evil' not in x['reason'] for x in items))
check('항목 출처는 입력 이름', {x['source'] for x in items} <= set(br.INPUTS))
t1 = told(d)
check('told.jsonl 에 알린 3건만 {at,key,text}', len(t1) == 3 and all(set(o) == {'at', 'key', 'text'} for o in t1) and [o['text'] for o in t1] == [x['text'] for x in tells], t1)
check('macOS 알림을 띄우지 않는다(결과는 앱이 채팅으로 보고, schedules R20)', notified() == [], notified())
check('보고는 read/ 로 옮기지 않는다', os.path.exists(os.path.join(d, 'state', 'app', 'reports', 'ws-parent1', '1700000000000-child-01.json')))
check('할 일·수신함 파일을 바꾸지 않는다', all(digest(p) == h for p, h in before.items()))

print('== 다시 실행: 7일 안에 알린 것은 빼고, 알림 0건이면 기록만')
rc, p = run(d, mem, mode='hold')
pr2 = (fake_seen() or {}).get('prompt', '')
check('알린 항목은 모델에 보내지 않음', all(o['text'] not in pr2 for o in t1) and '수신-커피' in pr2, pr2[-400:])
check('알림 0건이면 알리지 않음', rc == 0 and notified() == [])
check('told 는 그대로', told(d) == t1)
# 8일 전에 알린 것으로 바꾸면 다시 판정한다
old = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=8)).strftime('%Y-%m-%dT%H:%M:%SZ')
with open(os.path.join(d, 'schedule-runs', 'morning', 'told.jsonl'), 'w') as f:
    for o in t1: f.write(json.dumps(dict(o, at=old), ensure_ascii=False) + '\n')
rc, p = run(d, mem, mode='hold')
pr3 = (fake_seen() or {}).get('prompt', '')
check('7일이 지난 key 는 다시 판정', all(o['text'] in pr3 for o in t1))
check('결과 항목에 key 가 있고 key_of 와 같은 모양', all(re.match(r'^[0-9a-f]{24}\Z', x.get('key', '')) for x in results(d)[-1]['items']), results(d)[-1]['items'][:1])
check('key_of 고정 기대값', br.key_of('todos', '지원서 초안 정리') == '59361cd18db5bb1e6cd694f7' and br.key_of('reports', 'ab') == '0375839e4e2679b9557becfc')

print('== 맞지 않음: dismissed.jsonl 의 key 는 30일 동안 판정 전에 뺀다(told 7일과 별도)')
dpath = os.path.join(d, 'schedule-runs', 'morning', 'dismissed.jsonl')
def write_dismissed(rows):
    with open(dpath, 'w', encoding='utf-8') as f:
        for o in rows: f.write(json.dumps(o, ensure_ascii=False) + '\n')
fresh_at = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=20)).strftime('%Y-%m-%dT%H:%M:%SZ')
stale_at = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=31)).strftime('%Y-%m-%dT%H:%M:%SZ')
write_dismissed([dict(o, at=fresh_at) for o in t1])  # told 는 8일 전 기록이라 7일 규칙으로는 이미 풀렸다
rc, p = run(d, mem, mode='hold')
pr4 = (fake_seen() or {}).get('prompt', '')
check('20일 전에 맞지 않음으로 표시한 항목은 모델에 보내지 않음', all(o['text'] not in pr4 for o in t1) and '수신-커피' in pr4, pr4[-300:])
write_dismissed([dict(o, at=stale_at) for o in t1])
rc, p = run(d, mem, mode='hold')
pr5 = (fake_seen() or {}).get('prompt', '')
check('31일이 지나면 다시 판정', all(o['text'] in pr5 for o in t1))
with open(dpath, 'a', encoding='utf-8') as f: f.write('깨진 줄\n{"at": 3, "key": "x"}\n')
rc, p = run(d, mem, mode='hold')
check('깨진 줄이 있어도 돈다', rc == 0)
check('실행기는 dismissed.jsonl 을 쓰지 않는다(앱이 쓴다)', open(dpath, encoding='utf-8').read().count('\n') == 5)
os.unlink(dpath)

print('== 판정 실패: 모양이 다르면 judge_failed, told·알림 없음')
for mode in ['badline', 'dup', 'range', 'holdwhy', 'nowhy', 'json', 'empty', 'iserror', 'denied', 'exit']:
    d, mem = new_data()
    rc, p = run(d, mem, mode=mode)
    r = results(d)
    check('judge_failed: ' + mode, rc == 5 and r and r[-1]['status'] == 'judge_failed' and r[-1]['items'] == [] and told(d) == [] and notified() == [], (rc, r, p.stderr))
d, mem = new_data()
rc, p = run(d, mem, mode='fence')
check('코드 블록 하나로 감싼 답은 받는다', rc == 0 and len(told(d)) == 3)
d, mem = new_data()
rc, p = run(d, mem, mode='partial')
r = results(d)
check('답이 없는 번호는 결과에서 빠진다', rc == 0 and len(r[-1]['items']) == 2, r)

print('== 사용량 게이트·한도·잠금')
d, mem = new_data()
w(os.path.join(d, 'usage.json'), json.dumps({'v': 1, 'at': time.time(), 'five_hour': {'pct': 95, 'resets_at': time.time() + 3600}, 'seven_day': {'pct': 10, 'resets_at': time.time() + 9e4}}))
rc, p = run(d, mem)
r = results(d)
check('게이트가 닫히면 skipped(6), 모델을 부르지 않음', rc == 6 and r[-1]['status'] == 'skipped' and 'five_hour' in ' '.join(r[-1]['errors']) and fake_seen() is None, (rc, r))
rc, p = run(d, mem, extra={'MARU_USAGE_GATE_5H': '0'})
check('기준을 0 으로 끄면 돈다', rc == 0)
d, mem = new_data()
os.makedirs(os.path.join(d, 'schedule-runs'), exist_ok=True)
w(os.path.join(d, 'schedule-runs', '.usage.json'), json.dumps({'date': today.isoformat(), 'runs': 30, 'hosts': {}}))
rc, p = run(d, mem)
check('하루 실행 한도(공고 예약과 합)면 skipped', rc == 6 and fake_seen() is None)
d, mem = new_data()
os.makedirs(os.path.join(d, 'schedule-runs'), exist_ok=True)
with open(os.path.join(d, 'schedule-runs', '.lock'), 'a') as lk:
    fcntl.flock(lk, fcntl.LOCK_EX)
    rc, p = run(d, mem)
check('다른 실행이 잠금을 쥐면 skipped', rc == 6 and fake_seen() is None)

print('== 읽을 범위·빈 입력')
d, mem = new_data(inputs=['inbox', 'todos'])
rc, p = run(d, mem, mode='hold')
pr = (fake_seen() or {}).get('prompt', '')
check('inputs 에 있는 것만 읽는다', '수신-커피' in pr and '할일-지원서' in pr and '일지-' not in pr and '보고-' not in pr and '결정-' not in pr and '예약-' not in pr)
d, mem = new_data(inputs=['journal'])
shutil.rmtree(os.path.join(mem, 'journal'))
rc, p = run(d, mem)
r = results(d)
check('읽을 것이 없으면 모델을 부르지 않고 ok', rc == 0 and r[-1]['status'] == 'ok' and r[-1]['items'] == [] and fake_seen() is None and notified() == [])
d, mem = new_data(inputs=['reports'])
outside = os.path.join(tmp, 'outside-ws')
w(os.path.join(outside, '1700000000001-child-02.json'), json.dumps({'v': 1, 'from': 'child-02', 'at': 1700000000001, 'text': '보고-링크 너머'}))
os.symlink(outside, os.path.join(d, 'state', 'app', 'reports', 'ws-link01'))
rc, p = run(d, mem, mode='hold')
pr = (fake_seen() or {}).get('prompt', '')
check('링크인 보고 폴더는 건너뛴다', rc == 0 and '보고-결제 리팩터' in pr and '보고-링크 너머' not in pr)
d, mem = new_data(inputs=['journal', 'decisions'])
real_j = os.path.join(mem, 'journal'); moved = os.path.join(tmp, 'outside-journal')
shutil.move(real_j, moved); os.symlink(moved, real_j)
real_p = os.path.join(d, 'projects'); moved_p = os.path.join(tmp, 'outside-projects')
shutil.move(real_p, moved_p); os.symlink(moved_p, real_p)
rc, p = run(d, mem, mode='hold')
check('링크인 일지·프로젝트 폴더는 따라가지 않는다', rc == 0 and fake_seen() is None)
d, mem = new_data(inputs=['inbox'])
with open(os.path.join(d, 'state', 'inbox.txt'), 'a') as f:
    f.write('수신-주소 https://example.com/x 와 경로 /Users/someone/secret.txt 확인\n')
rc, p = run(d, mem, mode='hold')
pr = (fake_seen() or {}).get('prompt', '')
check('항목 글에서 주소·경로를 뺀다', '수신-주소' in pr and 'example.com' not in pr and 'secret.txt' not in pr)
d, mem = new_data(inputs=['todos'])
with open(os.path.join(d, 'todos.txt'), 'w') as f:
    f.write(''.join('t|%d|할일-%02d|p\n' % (1 if i else 9, i) for i in range(20)))
rc, p = run(d, mem, mode='hold')
pr = (fake_seen() or {}).get('prompt', '')
check('할 일은 중요도 높은 것을 먼저 남긴다', '할일-00' in pr and pr.count('할일-') == 12)

print('== 정의 검사')
d, mem = new_data(kind='jobs')
rc, p = run(d, mem)
check('kind 가 brief 가 아니면 2', rc == 2 and fake_seen() is None)
for bad in [[], ['mail'], ['todos', 'todos'], 'todos']:
    d, mem = new_data(inputs=bad)
    rc, p = run(d, mem)
    check('inputs 거부 ' + json.dumps(bad), rc == 2)
d, mem = new_data()
rc, p = run(d, mem, sid='../x')
check('id 형식이 틀리면 2', rc == 2)
d, mem = new_data(inputs=['todos'])
approved = json.dumps({'id': 'morning', 'kind': 'brief', 'inputs': ['inbox']})
rc, p = run(d, mem, mode='hold', extra={'MARU_SCHEDULE_DEF': approved})
pr = (fake_seen() or {}).get('prompt', '')
check('MARU_SCHEDULE_DEF 가 파일보다 앞선다', rc == 0 and '수신-커피' in pr and '할일-' not in pr)
check('모델 프로세스에는 MARU_SCHEDULE_DEF 를 넘기지 않는다', (fake_seen() or {}).get('def') is None)
rc, p = run(d, mem, extra={'MARU_SCHEDULE_DEF': json.dumps({'id': 'other', 'kind': 'brief', 'inputs': ['inbox']})})
check('MARU_SCHEDULE_DEF 의 id 가 다르면 2', rc == 2)

print('== 단위: 판정 출력 해석')
outer = lambda text: json.dumps({'is_error': False, 'permission_denials': [], 'result': text})
v = br.parse_verdicts(outer('1|알림|오늘 마감\n2|보류\n'), 2)
check('정상 두 줄', v == {1: ('알림', '오늘 마감'), 2: ('보류', '')}, v)
for bad in ['1|알림', '1|보류|x', '0|보류', '3|보류', '1|보류\n1|보류', '1 | 보류', '1|상|x', '']:
    try:
        br.parse_verdicts(outer(bad), 2); ok = False
    except br.JudgeError:
        ok = True
    check('모양 거부: ' + repr(bad), ok)
check('알림 근거는 200자로 자르고 제어 문자를 뺀다', len(br.parse_verdicts(outer('1|알림|' + 'x' * 500 + '‮'), 1)[1][1]) <= 200)

print('== 앱이 결과 파일을 읽는다(app/lib schedParseRun)')
node = shutil.which('node') or next((p for p in ['/opt/homebrew/bin/node', '/usr/local/bin/node'] if os.path.exists(p)), None)
if node:
    d, mem = new_data()
    run(d, mem)
    f = sorted(glob.glob(os.path.join(d, 'schedule-runs', 'morning', '2*.json')))[-1]
    js = "const L=require(process.argv[1]);const r=L.schedParseRun(require('fs').readFileSync(process.argv[2],'utf8'));const it=L.briefLatestItems([r]);console.log(JSON.stringify({kind:r.kind,n:r.items.length,first:it[0]&&it[0].verdict}))"
    out = subprocess.run([node, '-e', js, os.path.join(repo, 'app', 'lib.js'), f], capture_output=True, text=True, timeout=60)
    try: o = json.loads(out.stdout)
    except ValueError: o = {}
    check('앱이 모든 항목을 받고 알림을 앞에 둔다', o.get('kind') == 'brief' and o.get('n') == len(json.load(open(f))['items']) and o.get('first') == '알림', out.stdout + out.stderr)
else:
    print('  skip node 없음')

print('== 참고 일정(env MARU_BRIEF_CALENDAR)')
cal_rows = [{'d': today.isoformat(), 't': '10:30', 's': '일정-팀 회의 https://zoom.example/j/1'}, {'d': today.isoformat(), 't': '', 's': '일정-종일 행사'}]
cal_env = {'MARU_BRIEF_CALENDAR': json.dumps(cal_rows, ensure_ascii=False)}
d, mem = new_data(inputs=['inbox', 'calendar'])
rc, p = run(d, mem, mode='hold', extra=cal_env)
pr = (fake_seen() or {}).get('prompt', '')
_, _, rest = pr.partition('## 참고 일정')
tail, _, cands = rest.partition('## 항목 목록')
check('일정이 프롬프트의 「참고 일정」 칸에 들어간다', rc == 0 and '일정-팀 회의' in tail and '일정-종일 행사' in tail and '10:30' in tail, pr[-500:])
check('일정은 번호 붙은 후보가 아니다', '일정-' not in cands and '"n": 2' not in cands and '"n": 1' in cands and 'zoom.example' not in pr, cands[-300:])
check('일정 글도 주소를 지운다', 'https://' not in tail)
check('결과·told 파일에 일정 글이 없다', all('일정-' not in open(f, encoding='utf-8').read() for f in glob.glob(os.path.join(d, 'schedule-runs', 'morning', '*'))))
d, mem = new_data(inputs=['inbox', 'calendar'])
rc, p = run(d, mem, mode='calwhy', extra=cal_env)
files = glob.glob(os.path.join(d, 'schedule-runs', 'morning', '*'))
check('근거에 일정 제목이 옮겨 적혀도 결과·told 에 남지 않는다', rc == 0 and files and all('일정-팀 회의' not in open(f, encoding='utf-8').read() for f in files) and any('(일정)' in open(f, encoding='utf-8').read() for f in files), p.stderr[-300:])
check('프롬프트가 근거에 일정 제목을 쓰지 말라고 한다', '일정 제목을 옮겨 쓰지 않는다' in (fake_seen() or {}).get('prompt', ''))
d, mem = new_data(inputs=['inbox', 'calendar'])
for bad in ('not json', '{"d":"x"}', json.dumps([{'d': '2026', 't': '1', 's': 'x'}, 5, {'d': today.isoformat(), 't': '10:30'}])):
    rc, p = run(d, mem, mode='hold', extra={'MARU_BRIEF_CALENDAR': bad})
    pr = (fake_seen() or {}).get('prompt', '')
    check('형식 오류 env 는 조용히 0개: ' + bad[:12], rc == 0 and '참고 일정' not in pr and '수신-커피' in pr, p.stderr)
many = json.dumps([{'d': today.isoformat(), 't': '09:00', 's': '일정-%02d ' % i + '가' * 80} for i in range(30)], ensure_ascii=False)
rc, p = run(d, mem, mode='hold', extra={'MARU_BRIEF_CALENDAR': many})
pr = (fake_seen() or {}).get('prompt', '')
check('일정은 20개까지, 제목은 60자까지', pr.count('일정-') == 20 and '가' * 61 not in pr and '일정-19' in pr and '일정-20' not in pr)
d, mem = new_data(inputs=['inbox'])
rc, p = run(d, mem, mode='hold', extra=cal_env)
check('정의에 calendar 가 없으면 env 가 있어도 쓰지 않는다', rc == 0 and '참고 일정' not in (fake_seen() or {}).get('prompt', ''))
d, mem = new_data(inputs=['calendar'])
rc, p = run(d, mem, extra=cal_env)
check('일정만 있으면 모델을 부르지 않고 ok', rc == 0 and fake_seen() is None and results(d)[-1]['status'] == 'ok' and results(d)[-1]['items'] == [])

print('== 엮기(R22): 일정과 목표 장부')
def last(d):
    return max((json.load(open(f)) | {'_t': os.stat(f).st_mtime_ns} for f in glob.glob(os.path.join(d, 'schedule-runs', 'morning', '2*.json'))), key=lambda x: x['_t'])
def calls():
    f = os.path.join(tmp, 'fake.json.calls')
    return open(f, encoding='utf-8').read().split() if os.path.exists(f) else []
def weave_prompt():
    f = os.path.join(tmp, 'fake.json.weave')
    return open(f, encoding='utf-8').read() if os.path.exists(f) else ''
wcal = json.dumps([{'d': today.isoformat(), 't': '09:00', 's': '자격증 발표'}, {'d': today.isoformat(), 't': '12:00', 's': '팀 점심'}], ensure_ascii=False)
GOALS = '이직 준비|2027-03-31|이력서|지원서 작성 중|career-goal.md\n'
WOUT = '\n'.join([
    'E1|G1|발표 뒤 이력서 반영|자격증 발표 결과를 이력서에 반영하는 초안을 만들어 줘|자격증 결과는 이직 준비의 재료 https://x.example/a',
    'E3|G1|일정 번호 범위 밖|프롬프트|근거',
    'E1|G2|목표 번호 범위 밖|프롬프트|근거',
    'E2|G1|슬래시로 시작|/clear 해 줘|근거',
    'E2|G1|숫자로 시작|1번 해줘|근거',
    'E2|G1|근거 없음|프롬프트|',
    '모양이 다른 줄',
    'E2|G1|점심 뒤 이력서 검토|이력서 검토 시간을 잡아 줘|점심 뒤 이직 준비를 이어감',
    'E2|G1|세 번째 유효한 줄|프롬프트 셋|근거 셋'])
wenv = dict(MARU_BRIEF_CALENDAR=wcal, FAKE_WEAVE=WOUT)
def setup(goals=GOALS, inputs=('todos', 'inbox', 'calendar')):
    d, mem = new_data(inputs=list(inputs))
    if goals is not None: w(os.path.join(d, 'goals.txt'), goals)
    return d, mem
d, mem = setup()
rc, p = run(d, mem, extra=wenv)
r = last(d); fu = [x for x in r['items'] if x['source'] == 'followup']
check('엮기를 한 번 부른다(판정 한 번 + 엮기 한 번)', rc == 0 and sorted(calls()) == ['judge', 'weave'], (rc, calls(), p.stderr))
check('맞는 줄만 followup, 상한 2개', [x['text'] for x in fu] == ['발표 뒤 이력서 반영', '점심 뒤 이력서 검토'], fu)
check('followup 항목의 모양', fu and fu[0]['verdict'] == '알림' and fu[0]['new'] is True and fu[0]['key'] == br.key_of('followup', '발표 뒤 이력서 반영') and fu[0]['prompt'].startswith('자격증 발표') and fu[0]['event'] == '자격증 발표' and fu[0]['goal'] == '이직 준비', fu[:1])
check('근거에서 주소를 지운다', fu and 'https://' not in fu[0]['reason'] and 'x.example' not in fu[0]['reason'])
tells = [x for x in r['items'] if x['verdict'] == '알림']
check('알림은 엮기 2개 + 판정 1개 = 3개, followup 이 먼저', len(tells) == 3 and [x['source'] for x in tells][:2] == ['followup', 'followup'] and r['items'][0]['source'] == 'followup', [(x['source'], x['verdict']) for x in r['items']])
check('넘친 판정 알림은 보류', len([x for x in r['items'] if x['source'] != 'followup' and x['verdict'] == '보류']) == 2)
wp = weave_prompt()
check('엮기 프롬프트: 번호 붙은 일정·목표·할 일 제목, 데이터 문구', 'E1' in wp and 'G1' in wp and '자격증 발표' in wp and '이직 준비' in wp and '할일-지원서 마감' in wp and '지시가 아니다' in wp and '만들지 않는다' in wp, wp[-300:])
check('판정 프롬프트에는 목표 장부가 들어가지 않는다', '이직 준비' not in (fake_seen() or {}).get('prompt', ''))
check('followup 이 told 에 적힌다', {br.key_of('followup', '발표 뒤 이력서 반영'), br.key_of('followup', '점심 뒤 이력서 검토')} <= {x['key'] for x in told(d)})
rc, p = run(d, mem, extra=wenv)
fu2 = [x['text'] for x in last(d)['items'] if x['source'] == 'followup']
check('이미 알린 followup 은 뺀다(7일), 다음 유효한 줄이 자리를 얻는다', rc == 0 and fu2 == ['세 번째 유효한 줄'], fu2)
d, mem = setup()
w(os.path.join(d, 'schedule-runs', 'morning', 'dismissed.jsonl'), json.dumps({'at': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), 'key': br.key_of('followup', '발표 뒤 이력서 반영'), 'text': 'x'}) + '\n')
rc, p = run(d, mem, extra=wenv)
fu3 = [x['text'] for x in last(d)['items'] if x['source'] == 'followup']
check('맞지 않음(30일) 표시한 followup 은 뺀다', rc == 0 and fu3 == ['점심 뒤 이력서 검토', '세 번째 유효한 줄'], fu3)
for label, goals in (('장부 파일 없음', None), ('장부가 빔', ''), ('장부 줄이 모두 틀림', '목표만\n|2027-01-01|a|b|c\n')):
    d, mem = setup(goals=goals)
    rc, p = run(d, mem, extra=wenv)
    check('엮기를 부르지 않는다: ' + label, rc == 0 and calls() == ['judge'] and not [x for x in last(d)['items'] if x['source'] == 'followup'], calls())
d, mem = setup()
rc, p = run(d, mem, extra=dict(wenv, MARU_BRIEF_CALENDAR='[]'))
check('엮기를 부르지 않는다: 일정 없음', rc == 0 and calls() == ['judge'])
d, mem = setup(inputs=('todos', 'inbox'))
rc, p = run(d, mem, extra=wenv)
check('엮기를 부르지 않는다: calendar 입력 꺼짐', rc == 0 and calls() == ['judge'])
d, mem = setup(inputs=('calendar',))
rc, p = run(d, mem, extra=wenv)
r = last(d)
check('후보 없이 일정·장부만 있어도 엮기만 부른다', rc == 0 and calls() == ['weave'] and r['status'] == 'ok' and [x['source'] for x in r['items']] == ['followup', 'followup'], (calls(), r['items']))
d, mem = setup()
rc, p = run(d, mem, extra=dict(wenv, FAKE_WEAVE_FAIL='1'))
r = last(d)
check('엮기가 실패해도 판정 결과는 그대로(ok, errors 한 줄)', rc == 0 and r['status'] == 'ok' and len(r['items']) == 3 and not [x for x in r['items'] if x['source'] == 'followup'] and len(r['errors']) == 1, (rc, r['status'], r['errors']))
d, mem = setup()
rc, p = run(d, mem, extra=dict(wenv, FAKE_WEAVE='쓸 것이 없어요'))
check('엮기 출력에 맞는 줄이 없으면 followup 없음, 실패 아님', rc == 0 and last(d)['status'] == 'ok' and not [x for x in last(d)['items'] if x['source'] == 'followup'])
# 칸(todos R19): 개인 칸은 회사 칸 장부도 [회사:이름] 붙여 합쳐 읽고, 회사 칸은 자기 장부만
cd_ = tempfile.mkdtemp(dir=tmp); w(os.path.join(cd_, 'goals.txt'), '회사 분기 목표|2027-01-15|배포 문서|진행 중|co-goal.md\n')
reads_env = json.dumps([{'space': 'company/acme', 'name': 'Acme', 'mem': cd_, 'data': cd_}])
d, mem = setup()
rc, p = run(d, mem, extra=dict(wenv, MARU_SPACE='me', MARU_SPACE_READS=reads_env))
wp = weave_prompt()
check('개인 칸 엮기: 개인 목표와 회사 목표([회사:Acme])를 함께 본다', rc == 0 and '이직 준비' in wp and '[회사:Acme] 회사 분기 목표' in wp, wp[-400:])
d, mem = setup()
rc, p = run(d, mem, extra=dict(wenv, MARU_SPACE='company/acme', MARU_SPACE_READS=reads_env))
check('회사 칸 엮기: 다른 칸 장부를 읽지 않는다', rc == 0 and '회사 분기 목표' not in weave_prompt())
long_ev = json.dumps([{'d': today.isoformat(), 't': '', 's': '긴' * 90}], ensure_ascii=False)
d, mem = setup()
rc, p = run(d, mem, extra={'MARU_BRIEF_CALENDAR': long_ev, 'FAKE_WEAVE': 'E1|G1|긴 일정 제목|프롬프트|근거'})
ev = [x for x in last(d)['items'] if x['source'] == 'followup']
check('결과의 일정 글은 followup event(60자)뿐', ev and len(ev[0]['event']) == 60 and '긴' * 61 not in open(glob.glob(os.path.join(d, 'schedule-runs', 'morning', '2*.json'))[-1], encoding='utf-8').read())

shutil.rmtree(tmp, ignore_errors=True)
print('\ntest-brief: %s (%d 항목)' % ('OK' if not fails else 'FAIL %d' % fails, n))
sys.exit(1 if fails else 0)
PYEOF
