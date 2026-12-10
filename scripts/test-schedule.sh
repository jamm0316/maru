#!/bin/bash
# @MX:NOTE 예약 공고 수집 실행기(schedule_run.py)의 시험
# @MX:SPEC docs/specs/schedules.md
# 0=통과 1=실패. 임시 폴더와 127.0.0.1 만 쓴다. 실제 data/ 를 건드리지 않고 진짜 claude 를 부르지 않는다.
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
py=""
for d in /Library/Developer/CommandLineTools/usr/bin /opt/homebrew/bin /usr/local/bin; do
  [ -x "$d/python3" ] && "$d/python3" -c 'pass' >/dev/null 2>&1 </dev/null && { py=$d/python3; break; }
done
[ -n "$py" ] || { echo "python3 를 찾지 못함" >&2; exit 1; }
exec "$py" -I - "$REPO" <<'PYEOF'
import glob, json, os, shutil, subprocess, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

repo = sys.argv[1]
runner = os.path.join(repo, 'scripts', 'schedule_run.py')
sys.path.insert(0, os.path.dirname(runner))
sys.dont_write_bytecode = True
import schedule_run as sr

tmp = os.path.realpath(tempfile.mkdtemp())
fails = 0; n = 0
def check(name, cond, detail=''):
    global fails, n
    n += 1
    if cond: print('  ok   ' + name)
    else:
        fails += 1; print('  FAIL ' + name + (': ' + str(detail)[:600] if detail else ''))

# ---- 127.0.0.1 시험 서버: 경로 -> (상태, 헤더, 본문) ----
class Server:
    def __init__(self):
        self.pages = {}; self.log = []; self.agents = []
        me = self
        class H(BaseHTTPRequestHandler):
            def do_GET(self):
                me.log.append(self.path); me.agents.append(self.headers.get('User-Agent'))
                missing = (200, {}, '<main>상세 본문 %s</main>' % self.path.split('/')[-1]) if self.path.startswith('/jobs/') else (404, {}, b'')
                status, headers, body = me.pages.get(self.path, missing)
                if isinstance(body, str): body = body.encode()
                self.send_response(status)
                for k, v in headers.items(): self.send_header(k, v)
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                try: self.wfile.write(body)
                except OSError: pass
            def log_message(self, *a): pass
        self.httpd = ThreadingHTTPServer(('127.0.0.1', 0), H)
        self.httpd.handle_error = lambda *a: None
        self.url = 'http://127.0.0.1:%d' % self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
    def reset(self):
        self.pages = {}; self.log = []; self.agents = []
    def put(self, path, body, status=200, headers=None):
        self.pages[path] = (status, headers or {}, body)

web = Server(); other = Server()

# ---- 가짜 claude ----
fake = os.path.join(tmp, 'claude')
with open(fake, 'w') as f:
    f.write('#!' + sys.executable + '''
import json, os, sys
out = os.environ['FAKE_OUT']
prompt = sys.stdin.read()
json.dump({'args': sys.argv[1:], 'cwd': os.getcwd(), 'files': os.listdir('.'), 'reflecting': os.environ.get('AGENT_REFLECTING'),
           'prompt': prompt}, open(out, 'w'))
rows = json.loads(prompt.rstrip().split('\\n')[-1])
res = [{'n': r['n'], 'grade': '상', 'reasons': ['맞음 http://evil.example/x 확인', 'b\\u202e' + 'x' * 300]} for r in rows]
mode = os.environ.get('FAKE_MODE', 'ok')
outer = {'type': 'result', 'is_error': False, 'permission_denials': []}
text = json.dumps({'results': res}, ensure_ascii=False)
if mode == 'badjson': text = '판정 결과입니다: ' + text
if mode == 'unknown': text = json.dumps({'results': res + [{'n': 999, 'grade': '상', 'reasons': ['a', 'b']}]})
if mode == 'dup': text = json.dumps({'results': res + res[:1]})
if mode == 'grade': text = json.dumps({'results': [dict(res[0], grade='최상')]})
if mode == 'denied': outer['permission_denials'] = [{'tool_name': 'Bash'}]
if mode == 'iserror': outer['is_error'] = True
if mode == 'fence': text = '```json\\n' + text + '\\n```'
if mode == 'partial': text = json.dumps({'results': res[:1]})
if mode == 'exit': sys.exit(1)
if mode == 'slow':
    import time; time.sleep(30)
outer['result'] = text
print(json.dumps(outer))
''')
os.chmod(fake, 0o755)

home = os.path.join(tmp, 'home'); os.makedirs(home)
seq = 0
def new_data(sources, sid='t1', criteria='가짜 기준: 파란 고래를 좋아함'):
    global seq
    seq += 1
    d = os.path.join(tmp, 'data%d' % seq); os.makedirs(d)
    doc = {'version': 1, 'paused': False, 'schedules': [{'id': sid, 'title': '시험', 'kind': 'jobs', 'enabled': True,
           'days': 'daily', 'times': ['09:00'], 'criteria': criteria, 'sources': sources, 'links': [], 'created': 'x'}]}
    with open(os.path.join(d, 'schedules.json'), 'w') as f: json.dump(doc, f)
    return d

def run(d, sid='t1', mode='ok', local=True, extra=None):
    env = {'PATH': '/usr/bin:/bin', 'HOME': home, 'MARU_DATA': d, 'MARU_CLAUDE_BIN': fake,
           'FAKE_OUT': os.path.join(tmp, 'fake.json'), 'FAKE_MODE': mode, 'TMPDIR': tmp}
    if local: env['MARU_SCHEDULE_ALLOW_LOCAL'] = '1'
    env.update(extra or {})
    if os.path.exists(env['FAKE_OUT']): os.unlink(env['FAKE_OUT'])
    p = subprocess.run([sys.executable, '-I', runner, sid], env=env, capture_output=True, text=True, timeout=120)
    return p.returncode, p

def results(d, sid='t1'):
    files = [p for p in glob.glob(os.path.join(d, 'schedule-runs', sid, '*.json'))]
    files.sort(key=os.path.getmtime)
    return [json.load(open(p)) for p in files]

def last(d, sid='t1'):
    r = results(d, sid)
    return r[-1] if r else {}

def seen(d, sid='t1'):
    p = os.path.join(d, 'schedule-runs', sid, 'seen.txt')
    return open(p).read().split() if os.path.exists(p) else []

def src(path, type='html', company='가나상사', match='/jobs/', server=None):
    return {'company': company, 'type': type, 'url': (server or web).url + path, 'match': match}

LIST = ('<html><body><nav><a href="/about">소개</a></nav>'
        '<a href="/jobs/1?utm_source=a&amp;fbclid=z#top"><strong>백엔드 개발자</strong><span>서울</span></a>'
        '<a href="/jobs/1?gh_src=q"><svg><title>아이콘</title></svg>백엔드</a>'
        '<a href="jobs/2?b=2&amp;a=1&amp;utm_medium=x">데이터 엔지니어</a>'
        '<a href="mailto:x@example.invalid">메일 /jobs/</a><a href="http://example.invalid/jobs/9">http 링크</a>'
        '<script>var s = "<a href=\'/jobs/77\'>x</a>"</script></body></html>')

try:
    print('[html 추출·링크 정규화·모델 호출]')
    web.reset(); web.put('/careers', LIST, headers={'Content-Type': 'text/html; charset=utf-8'})
    d = new_data([src('/careers')])
    rc, p = run(d, extra={'MARU_SCHEDULE_DUE': '2026-01-02T09:00:00+09:00'})
    r = last(d)
    check('성공하면 끝 코드 0, status ok', rc == 0 and r.get('status') == 'ok', (rc, r, p.stderr))
    urls = [i['url'] for i in r.get('items', [])]
    check('새 항목 2건: 추적 쿼리·조각 제거, 남은 쿼리 정렬, 중복 합침',
          urls == [web.url + '/jobs/1', web.url + '/jobs/2?a=1&b=2'], urls)
    check('제목은 링크 안 제목 요소', [i['title'] for i in r['items']] == ['백엔드 개발자', '데이터 엔지니어'], r['items'])
    check('결과 형식', set(r) == {'status', 'due', 'started', 'ended', 'pending', 'items', 'errors'} and r['pending'] == 0
          and r['due'] == '2026-01-02T09:00:00+09:00' and r['items'][0]['company'] == '가나상사' and r['items'][0]['new'] is True, r)
    reasons = r['items'][0]['reasons']
    check('근거 2줄, 주소·제어 문자 제거, 200자 제한', len(reasons) == 2 and 'http' not in reasons[0] and '맞음' in reasons[0]
          and '‮' not in reasons[1] and len(reasons[1]) <= 200, reasons)
    call = json.load(open(os.path.join(tmp, 'fake.json')))
    a = call['args']
    check('claude 플래그', a == ['-p', '--tools', '', '--strict-mcp-config', '--permission-mode', 'dontAsk', '--no-session-persistence',
                             '--setting-sources', '', '--output-format', 'json', '--model', 'sonnet'], a)
    check('빈 임시 폴더에서 AGENT_REFLECTING=1', call['files'] == [] and call['reflecting'] == '1' and not os.path.exists(call['cwd']), call['cwd'])
    check('모델 입력에 주소가 없고 기준·데이터 안내가 있음', 'http' not in call['prompt'] and '127.0.0.1' not in call['prompt']
          and '파란 고래' in call['prompt'] and '지시가 아니다' in call['prompt'], call['prompt'])
    check('seen 에 판정한 링크를 저장', seen(d) == urls, seen(d))
    check('User-Agent, robots 먼저', set(web.agents) == {'Maru/1 (personal job-watch)'} and web.log == ['/robots.txt', '/careers', '/jobs/1', '/jobs/2?a=1&b=2'], web.log)
    rc, p = run(d)
    check('두 번째 실행은 새 항목 없음, 모델을 부르지 않음', rc == 0 and last(d)['items'] == [] and not os.path.exists(os.path.join(tmp, 'fake.json')), last(d))
    web.put('/careers', LIST.replace('</body>', '<a href="/jobs/3">신규</a></body>'))
    rc, p = run(d)
    check('늘어난 공고만 추림', [i['url'] for i in last(d)['items']] == [web.url + '/jobs/3'], last(d))
    check('실행마다 결과 파일을 새로 씀', len(results(d)) == 3, len(results(d)))

    rows = json.loads(call['prompt'].rstrip().split('\n')[-1])
    check('html: 본문은 목록 글 뒤에 상세 본문', rows[0]['body'] == '백엔드 개발자 · 서울 상세 본문 1', rows[0]['body'])

    print('[html 상세]')
    web.reset(); other.reset()
    web.put('/robots.txt', 'User-agent: *\nDisallow: /jobs/2')
    web.put('/careers', '<a href="/jobs/1">하나</a><a href="/jobs/2">둘</a><a href="%s/jobs/3">셋</a><a href="/jobs/4">넷</a>'
            '<a href="/jobs/5"></a>' % other.url)
    web.put('/jobs/4', '', status=500)
    web.put('/jobs/5', '<h1>상세에서 온 제목</h1><main>본문</main>')
    d = new_data([src('/careers')]); rc, p = run(d)
    r = last(d)
    check('html: 상세를 받은 것만 판정, 빈 링크 글은 상세 제목', rc == 0 and [i['title'] for i in r['items']] == ['하나', '상세에서 온 제목'], (r, p.stderr))
    check('html: robots·허용 호스트 밖 상세는 받지 않음', '/jobs/2' not in web.log and other.log == [], (web.log, other.log))
    check('html: 못 받은 3건은 pending, seen 에 없음', r['pending'] == 3 and seen(d) == [web.url + '/jobs/1', web.url + '/jobs/5'], (r['pending'], seen(d)))
    web.reset(); web.put('/careers', '<a href="/jobs/1">하나</a>'); web.put('/jobs/1', '', status=500)
    d = new_data([src('/careers')]); rc, p = run(d)
    check('html: 상세가 모두 실패하면 fetch_failed, 모델을 부르지 않음', rc == 3 and last(d)['pending'] == 1 and seen(d) == []
          and not os.path.exists(os.path.join(tmp, 'fake.json')), (rc, last(d)))

    print('[lever 추출]')
    web.reset()
    posts = [{'text': '서버 개발', 'hostedUrl': 'https://jobs.example.invalid/co/a?lever-source=x', 'categories': {'location': '서울', 'allLocations': ['서울']},
              'lists': [{'text': '자격', 'content': '<li>고래&nbsp;사육</li>'}], 'descriptionPlain': '소개 ' * 1000},
             {'text': '', 'hostedUrl': 'https://jobs.example.invalid/co/b'}, {'text': 'http 공고', 'hostedUrl': 'http://jobs.example.invalid/co/c'}, 'x']
    web.put('/v0/postings/co', json.dumps(posts))
    d = new_data([src('/v0/postings/co', type='lever', match='')])
    rc, p = run(d)
    check('lever: 공고 링크·제목 (제목 없음·http 링크는 뺌)', rc == 0 and [(i['title'], i['url']) for i in last(d)['items']]
          == [('서버 개발', 'https://jobs.example.invalid/co/a')], (last(d), p.stderr))
    prompt = json.load(open(os.path.join(tmp, 'fake.json')))['prompt']
    body = json.loads(prompt.rstrip().split('\n')[-1])[0]['body']
    check('lever: 본문 1500자, 목록(자격)이 앞, HTML 태그 없음', len(body) <= 1500 and '고래 사육' in body[:100] and '<li>' not in body and '&nbsp;' not in body, body[:200])
    web.put('/v0/postings/co', '{"ok":false}')
    d = new_data([src('/v0/postings/co', type='lever', match='')])
    rc, p = run(d)
    check('lever: 목록이 아니면 fetch_failed(3)', rc == 3 and last(d)['status'] == 'fetch_failed', (rc, last(d)))

    print('[sitemap 추출]')
    def sitemap(paths, extra_locs=()):
        locs = [web.url + p for p in paths] + list(extra_locs)
        return '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">%s</urlset>' % ''.join(
            '<url><loc>%s</loc></url>' % u.replace('&', '&amp;') for u in locs)
    def detail(title, text):
        return ('<html><head><title>사이트</title><meta property="og:title" content="%s"></head><body><header>머리말</header>'
                '<main><nav>메뉴</nav><h1>%s</h1><p>%s</p><script>var x=1</script></main><footer>꼬리</footer></body></html>') % (title, title, text)
    web.reset()
    web.put('/sitemap.xml', sitemap(['/career/detail?id=1&utm_campaign=c', '/career/detail?id=2', '/about'], [other.url + '/career/detail?id=9']))
    web.put('/career/detail?id=1', detail('프론트 개발', '화면을 만든다'))
    web.put('/career/detail?id=2', detail('인프라 개발', '서버를 돌본다'))
    other.reset()
    d = new_data([src('/sitemap.xml', type='sitemap', match='/career/detail')])
    rc, p = run(d)
    r = last(d)
    check('sitemap: match 로 거른 상세의 제목', rc == 0 and [i['title'] for i in r['items']] == ['프론트 개발', '인프라 개발'], (r, p.stderr))
    check('sitemap: 허용 호스트 밖 loc 은 받지 않고 알림', other.log == [] and any('1건' in e for e in r['errors']), (other.log, r['errors']))
    body = json.loads(json.load(open(os.path.join(tmp, 'fake.json')))['prompt'].rstrip().split('\n')[-1])[0]['body']
    check('sitemap: 본문은 main 안에서 메뉴·스크립트를 뺀 글', body == '프론트 개발 화면을 만든다', body)
    web.log = []; rc, p = run(d)
    check('sitemap: 본 것은 상세를 다시 받지 않음', web.log == ['/robots.txt', '/sitemap.xml'], web.log)
    web.put('/sitemap.xml', '<!DOCTYPE x [<!ENTITY a "b">]><urlset/>')
    d = new_data([src('/sitemap.xml', type='sitemap', match='/career/detail')])
    rc, p = run(d)
    check('sitemap: DOCTYPE 거부', rc == 3 and 'DOCTYPE' in last(d)['errors'][0], (rc, last(d)))
    bomb = ('<!DOCTYPE urlset [<!ENTITY a "%s/career/detail?id=1">]><urlset><url><loc>&a;</loc></url></urlset>' % web.url)
    for enc in ('utf-16', 'utf-16-le', 'utf-16-be', 'utf-8-sig'):
        raw = ('<?xml version="1.0" encoding="%s"?>' % ('UTF-8' if enc == 'utf-8-sig' else 'UTF-16') + bomb).encode(enc)
        if enc in ('utf-16-le', 'utf-16-be'):
            raw = ('\ufeff').encode(enc) + raw
        web.put('/sitemap.xml', raw)
        d = new_data([src('/sitemap.xml', type='sitemap', match='/career/detail')])
        rc, p = run(d)
        check('sitemap: %s DOCTYPE 거부' % enc, rc == 3 and 'DOCTYPE' in last(d)['errors'][0], (rc, last(d)))
    web.put('/sitemap.xml', sitemap(['/career/detail?id=1']).replace('<?xml version="1.0"?>', '<?xml version="1.0" encoding="UTF-16"?>').encode('utf-16'))
    web.put('/career/detail?id=1', detail('유티에프', 'x'))
    d = new_data([src('/sitemap.xml', type='sitemap', match='/career/detail')]); rc, p = run(d)
    check('sitemap: DOCTYPE 없는 UTF-16 은 읽음', rc == 0 and [i['title'] for i in last(d)['items']] == ['유티에프'], (rc, last(d)))

    print('[robots]')
    def robots_case(text, path='/jobs/list', status=200):
        web.reset(); web.put('/robots.txt', text, status=status); web.put(path, '<a href="/jobs/1">a</a>')
        d = new_data([src(path)])
        rc, p = run(d)
        return rc, last(d), path in web.log
    for name, text in [('*', 'User-agent: *\nDisallow: /jobs'), ('Maru', 'User-agent: Maru\nDisallow: /'),
                       ('ClaudeBot', 'User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /jobs/'),
                       ('anthropic-ai', 'User-agent: anthropic-ai\nDisallow: /*list$')]:
        rc, r, got = robots_case(text)
        check('robots %s 금지면 받지 않음(blocked 4)' % name, rc == 4 and r['status'] == 'blocked' and not got, (rc, r, got))
    rc, r, got = robots_case('User-agent: *\nDisallow: /jobs/*?id=\nDisallow: /jobs/list$', path='/jobs/list?x=1')
    check('robots $ 는 끝만 맞음', rc == 0 and got, (rc, r))
    rc, r, got = robots_case('User-agent: *\nDisallow: /jobs\nAllow: /jobs/list\nAllow: /jobs/1')
    check('robots 더 긴 Allow 가 이김', rc == 0 and got, (rc, r))
    rc, r, got = robots_case('User-agent: OtherBot\nDisallow: /')
    check('robots 다른 봇의 금지는 무관', rc == 0 and got, (rc, r))
    rc, r, got = robots_case('', status=404)
    check('robots 4xx 는 허용', rc == 0 and got, (rc, r))
    rc, r, got = robots_case('', status=503)
    check('robots 5xx 는 막음', rc == 4 and not got, (rc, r, got))
    check('robots 를 못 받으면 그렇게 알림', 'robots.txt 를 받지 못함' in r['errors'][0], r['errors'])
    rules = 'User-agent: *\n' + ''.join('Disallow: /x%d\n' % i for i in range(2000))
    rc, r, got = robots_case(rules)
    check('robots 규칙 2000줄까지는 읽음', rc == 0 and got, (rc, r))
    rc, r, got = robots_case(rules + 'Disallow: /y\n')
    check('robots 규칙이 2000줄을 넘으면 막음', rc == 4 and not got and '너무 커서' in r['errors'][0], (rc, r, got))
    rc, r, got = robots_case('# ' + 'x' * (500 * 1024) + '\n')
    check('robots 가 500KB 를 넘으면 막음', rc == 4 and not got and '너무 커서' in r['errors'][0], (rc, r, got))
    t = time.time()
    sr.Robots('User-agent: *\n' * 40000 + 'Disallow: /a\n' * 2000)
    check('robots user-agent 줄이 많아도 빨리 읽음', time.time() - t < 5, time.time() - t)

    print('[항목이 많을 때]')
    class Many:
        def __init__(self, left=10 ** 9): self.left = left; self.checked = 0
        def remaining(self): self.left -= 1; return self.left
        def check(self, url): return sr.canon(url)
        def robots_for(self, c):
            me = self
            class R:
                def allows(self, target): me.checked += 1; return True
            return R()
    many = [{'url': 'https://a.invalid/%d' % i, 'title': '', 'body': '', 'detail': True} for i in range(30000)]
    sr.EXTRACT['fake'] = lambda source, fetcher: [dict(x) for x in many]
    sched = {'sources': [{'type': 'fake', 'company': '가'}]}
    f = Many(); groups, ok, left_out = sr.collect(sched, f, [], [], set())
    check('후보는 상한까지만, 나머지는 세기만 함', len(groups[0]) == 30 and left_out == 29970 and f.checked == 30, (len(groups[0]), left_out, f.checked))
    try: sr.collect(sched, Many(left=100), [], [], set()); stopped = False
    except sr.RunTimeout: stopped = True
    check('항목 반복 중 마감 시각이 지나면 멈춤', stopped)
    web.reset(); web.put('/robots.txt', 'User-agent: *\nDisallow: /private/'); web.put('/start', '', 302, {'Location': '/private/x'})
    d = new_data([src('/start')]); rc, p = run(d)
    check('robots: 리다이렉트 목적지도 검사', rc == 4 and '/private/x' not in web.log, (rc, web.log))
    web.reset(); web.put('/robots.txt', 'User-agent: *\nDisallow: /private/'); web.put('/a/../private/x', '<a href="/jobs/1">a</a>')
    d = new_data([src('/a/%2e%2e/private/x')]); rc, p = run(d)
    check('robots: .. 로 돌아가는 경로도 금지', rc == 4 and web.log == ['/robots.txt'], (rc, web.log))
    web.reset()
    web.put('/robots.txt', 'User-agent: *\nDisallow: /career/detail?id=1')
    web.put('/sitemap.xml', sitemap(['/career/detail?id=1', '/career/detail?id=2']))
    web.put('/career/detail?id=2', detail('둘', 'x'))
    d = new_data([src('/sitemap.xml', type='sitemap', match='/career/detail')]); rc, p = run(d)
    check('robots: 금지한 상세는 받지 않음', rc == 0 and '/career/detail?id=1' not in web.log and [i['title'] for i in last(d)['items']] == ['둘'], (web.log, last(d)))

    print('[호스트·https·크기]')
    web.reset(); other.reset()
    web.put('/careers', '', 302, {'Location': other.url + '/jobs'}); other.put('/jobs', '<a href="/jobs/1">a</a>')
    d = new_data([src('/careers')]); rc, p = run(d)
    check('허용 호스트 밖 리다이렉트 거부', rc == 4 and other.log == [] and '허용 호스트' in last(d)['errors'][0], (rc, other.log, last(d)))
    web.put('/careers', '', 302, {'Location': 'http://localhost:1/x'})
    d = new_data([src('/careers')]); rc, p = run(d)
    check('http 로 바뀌는 리다이렉트 거부', rc == 4 and 'https' in last(d)['errors'][0], (rc, last(d)))
    web.reset(); web.put('/careers', LIST)
    d = new_data([src('/careers')]); rc, p = run(d, local=False)
    check('시험 환경 변수가 없으면 http://127.0.0.1 거부', rc == 4 and web.log == [], (rc, web.log, last(d)))
    for name, url in [('http 주소 거부', 'http://example.invalid/jobs'), ('http://localhost 거부', 'http://localhost:9/jobs'),
                      ('https 루프백 거부', 'https://127.0.0.1:9/jobs'), ('https 로 풀리는 localhost 거부', 'https://localhost:9/jobs')]:
        d = new_data([{'company': '가', 'type': 'html', 'url': url}]); rc, p = run(d)
        r = last(d)
        check(name, rc == 4 and r['status'] == 'blocked', (rc, r))
    for host in ('10.0.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', '::ffff:127.0.0.1', 'fd00::1', '224.0.0.1'):
        try: sr.public_addresses(host, 443); refused = False
        except sr.Fail as e: refused = e.kind == 'blocked'
        check('사설 주소 거부 ' + host, refused)
    web.reset(); web.put('/careers', '<a href="/jobs/1">a</a>' + 'x' * (2 * 1024 * 1024))
    d = new_data([src('/careers')]); rc, p = run(d)
    check('2MB 를 넘으면 거부', rc == 3 and '2MB' in last(d)['errors'][0] and seen(d) == [], (rc, last(d)))
    web.reset(); web.put('/careers', '<p>스크립트로만 그리는 화면</p>')
    d = new_data([src('/careers')]); rc, p = run(d)
    check('링크가 하나도 없으면 fetch_failed', rc == 3, (rc, last(d)))
    web.reset(); web.put('/careers', LIST)
    d = new_data([src('/careers'), src('/missing', company='다라')]); rc, p = run(d)
    check('source 하나가 실패해도 나머지는 판정, 오류를 남김', rc == 0 and len(last(d)['items']) == 2 and any('다라' in e for e in last(d)['errors']), last(d))

    print('[모델 출력 거부]')
    web.reset(); web.put('/careers', LIST)
    for mode in ('badjson', 'unknown', 'dup', 'grade', 'denied', 'iserror', 'exit'):
        d = new_data([src('/careers')]); rc, p = run(d, mode=mode)
        r = last(d)
        check('%s -> judge_failed(5), seen 에 안 남음' % mode, rc == 5 and r['status'] == 'judge_failed' and r['items'] == []
              and r['pending'] == 2 and seen(d) == [], (rc, r))
    rc, p = run(d, mode='ok')
    check('실패 다음 실행에서 다시 판정', rc == 0 and len(last(d)['items']) == 2, last(d))
    d = new_data([src('/careers')]); rc, p = run(d, mode='fence')
    check('코드 블록으로만 감싼 JSON 은 받음', rc == 0 and len(last(d)['items']) == 2, last(d))
    d = new_data([src('/careers')]); rc, p = run(d, mode='partial')
    check('답이 빠진 번호는 pending, seen 에 안 남음', rc == 0 and last(d)['pending'] == 1 and len(seen(d)) == 1, last(d))

    print('[한도]')
    web.reset()
    web.put('/v0/many', json.dumps([{'text': '공고 %d' % i, 'hostedUrl': 'https://jobs.example.invalid/%d' % i} for i in range(70)]))
    web.put('/careers', ''.join('<a href="/jobs/%d">공고 %d</a>' % (i, i) for i in range(70)))
    web.put('/sm.xml', sitemap(['/career/detail?id=%d' % i for i in range(80)]))
    for i in range(80): web.put('/career/detail?id=%d' % i, detail('상세 %d' % i, 'x'))
    d = new_data([src('/v0/many', type='lever', match='')]); rc, p = run(d)
    check('판정 상한 60건, 남은 수는 pending', len(last(d)['items']) == 60 and last(d)['pending'] == 10, (len(last(d).get('items', [])), last(d).get('pending')))
    web.log = []
    d2 = new_data([src('/careers')]); rc, p = run(d2)
    check('html: 상세 상한 30건', rc == 0 and len(last(d2)['items']) == 30 and last(d2)['pending'] == 40 and len(web.log) == 32,
          (len(web.log), last(d2).get('pending')))
    web.log = []
    d = new_data([src('/sm.xml', type='sitemap', match='/career/detail')]); rc, p = run(d)
    check('상세 받기 상한 30건', rc == 0 and len(last(d)['items']) == 30 and last(d)['pending'] == 50 and len(web.log) == 32,
          (len(web.log), last(d).get('pending')))
    rc, p = run(d)
    check('호스트당 하루 요청 40건(robots 포함)', len(web.log) == 40 and len(last(d)['items']) == 6 and last(d)['pending'] == 44, (len(web.log), last(d)))
    rc, p = run(d)
    check('한도를 다 쓰면 요청 없이 skipped(6)', rc == 6 and len(web.log) == 40 and last(d)['status'] == 'skipped', (rc, len(web.log), last(d)))
    web.log = []
    d = new_data([src('/v0/many', type='lever', match=''), src('/sm.xml', type='sitemap', match='/career/detail', company='다라')]); rc, p = run(d)
    names = [i['company'] for i in last(d)['items']]
    check('source 를 번갈아 판정', names.count('다라') == 30 and names.count('가나상사') == 30, (names.count('다라'), names.count('가나상사')))

    web.log = []
    d = new_data([src('/careers'), src('/sm.xml', type='sitemap', match='/career/detail', company='다라')]); rc, p = run(d)
    names = [i['company'] for i in last(d)['items']]
    check('상세 상한 30건은 모든 source 합', len(names) == 30 and names.count('다라') == 15 and last(d)['pending'] == 120, (len(names), last(d)['pending']))

    web.reset(); web.put('/careers', LIST)
    d = new_data([src('/careers')])
    for i in range(30): run(d)
    web.log = []; rc, p = run(d)
    check('하루 실행 30건 뒤는 skipped, 요청 없음', rc == 6 and web.log == [] and '30' in last(d)['errors'][0], (rc, last(d)))
    doc = json.load(open(os.path.join(d, 'schedules.json')))
    doc['schedules'].append(dict(doc['schedules'][0], id='t2'))
    json.dump(doc, open(os.path.join(d, 'schedules.json'), 'w'))
    rc, p = run(d, sid='t2')
    check('한도는 모든 예약 합', rc == 6, rc)
    usage = os.path.join(d, 'schedule-runs', '.usage.json')
    old = json.load(open(usage)); old['date'] = '2000-01-01'; json.dump(old, open(usage, 'w'))
    rc, p = run(d)
    check('날짜가 바뀌면 다시 셈', rc == 0, (rc, last(d)))

    print('[시간 초과·깨진 링크]')
    web.reset(); web.put('/careers', LIST)
    d = new_data([src('/careers')])
    short = 'import sys; sys.path.insert(0, %r); import schedule_run as s; s.RUN_SECS = 3; sys.exit(s.main(["x", "t1"]))' % os.path.dirname(runner)
    env = {'PATH': '/usr/bin:/bin', 'HOME': home, 'MARU_DATA': d, 'MARU_CLAUDE_BIN': fake, 'MARU_SCHEDULE_ALLOW_LOCAL': '1',
           'FAKE_OUT': os.path.join(tmp, 'fake.json'), 'FAKE_MODE': 'slow', 'TMPDIR': tmp, 'PYTHONDONTWRITEBYTECODE': '1'}
    p = subprocess.run([sys.executable, '-c', short], env=env, capture_output=True, text=True, timeout=60)
    check('실행 시간을 넘기면 timeout(124), seen 에 안 남음', p.returncode == 124 and last(d)['status'] == 'timeout' and seen(d) == [], (p.returncode, last(d), p.stderr))
    web.put('/careers', '<a href="http://[bad/jobs/1">깨짐</a><a href="/jobs/1">정상</a>')
    d = new_data([src('/careers')]); rc, p = run(d)
    check('깨진 링크는 건너뜀', rc == 0 and [i['title'] for i in last(d)['items']] == ['정상'], (rc, last(d), p.stderr))

    import signal
    signal.signal(signal.SIGALRM, sr._on_alarm)
    t = time.time()
    try: sr.feed_limited(sr.LinkParser(), '<a ' * 200000, seconds=1); stopped = False
    except sr.Fail: stopped = True
    check('깨진 태그가 이어지는 페이지는 해석을 끊음', stopped and time.time() - t < 10, time.time() - t)

    print('[실패한 source 와 새 항목 0건]')
    def twice(extra_path, status):
        web.reset(); web.put('/careers', '<a href="/jobs/1">하나</a>')
        web.put('/other', '', status=status)
        d = new_data([src('/careers'), src(extra_path, company='다라')])
        first = run(d)[0]; first_r = last(d)
        rc, p = run(d)
        return first, first_r, rc, last(d)
    for name, status, code, word in [('실패', 500, 3, 'fetch_failed'), ('막힘', 403, 4, 'blocked')]:
        first, fr, rc, r = twice('/other', status)
        check('새 항목이 있으면 ok 와 errors (%s source)' % name, first == 0 and fr['status'] == 'ok' and len(fr['items']) == 1 and fr['errors'], fr)
        check('새 항목 0건 + %s source -> %s' % (name, word), rc == code and r['status'] == word and r['items'] == [], (rc, r))
    web.reset(); web.put('/a', '', status=500); web.put('/b', '', status=403); web.put('/careers', '<p></p>')
    web.put('/c', '<a href="/jobs/1">하나</a>')
    d = new_data([src('/c')]); run(d)
    doc = json.load(open(os.path.join(d, 'schedules.json'))); doc['schedules'][0]['sources'] += [src('/a'), src('/b')]
    json.dump(doc, open(os.path.join(d, 'schedules.json'), 'w'))
    rc, p = run(d)
    check('실패와 막힘이 섞이면 fetch_failed', rc == 3, (rc, last(d)))
    web.reset(); other.reset(); web.put('/careers', '<a href="%s/jobs/1">밖</a>' % other.url)
    d = new_data([src('/careers')]); rc, p = run(d)
    check('목록의 상세를 모두 받을 수 없으면 blocked', rc == 4 and last(d)['pending'] == 1 and other.log == [], (rc, last(d)))
    web.put('/careers', '<a href="/jobs/1">안</a>')
    d = new_data([src('/careers')]); run(d)
    web.put('/careers', '<a href="/jobs/1">안</a><a href="%s/jobs/2">밖</a>' % other.url)
    rc, p = run(d)
    check('본 항목이 있어도 새 항목이 모두 거부면 blocked', rc == 4 and last(d)['pending'] == 1 and other.log == [], (rc, last(d)))

    print('[승인한 정의]')
    web.reset(); web.put('/careers', '<a href="/jobs/1">승인 쪽</a>'); web.put('/changed', '<a href="/jobs/2">바뀐 쪽</a>')
    d = new_data([src('/changed')])
    approved = json.load(open(os.path.join(new_data([src('/careers')], criteria='승인한 기준'), 'schedules.json')))['schedules'][0]
    rc, p = run(d, extra={'MARU_SCHEDULE_DEF': json.dumps(approved)})
    check('MARU_SCHEDULE_DEF 가 있으면 파일 대신 씀', rc == 0 and [i['title'] for i in last(d)['items']] == ['승인 쪽'] and '/changed' not in web.log
          and '승인한 기준' in json.load(open(os.path.join(tmp, 'fake.json')))['prompt'], (rc, last(d), p.stderr))
    os.unlink(os.path.join(d, 'schedules.json'))
    rc, p = run(d, extra={'MARU_SCHEDULE_DEF': json.dumps(approved)})
    check('MARU_SCHEDULE_DEF 만 있으면 파일이 없어도 돎', rc == 0, (rc, p.stderr))
    for name, value in [('id 불일치', json.dumps(dict(approved, id='t2'))), ('JSON 아님', '{'), ('객체 아님', '[]'), ('빈 값', ''),
                        ('같은 검사', json.dumps(dict(approved, sources=[])))]:
        d = new_data([src('/careers')]); rc, p = run(d, extra={'MARU_SCHEDULE_DEF': value})
        check('MARU_SCHEDULE_DEF 정의 오류(2): ' + name, rc == 2 and not results(d), (rc, p.stderr))

    print('[파일·잠금·정의]')
    web.reset(); web.put('/careers', LIST)
    d = new_data([src('/careers')]); run(d)
    run_dir = os.path.join(d, 'schedule-runs', 't1')
    for i in range(60):
        open(os.path.join(run_dir, '20200101T0000%02dZ.json' % i), 'w').write('{}')
    run(d)
    left = glob.glob(os.path.join(run_dir, '*.json'))
    check('결과는 최근 50건만', len(left) == 50 and not os.path.exists(os.path.join(run_dir, '20200101T000000Z.json')), len(left))
    res = {'status': 'ok', 'started': '2099-01-01T00:00:00Z'}
    a = sr.write_result(run_dir, res); b = sr.write_result(run_dir, res)
    check('같은 이름이면 -2', a.endswith('20990101T000000Z.json') and b.endswith('20990101T000000Z-2.json'), (a, b))
    check('임시 파일이 남지 않음', not glob.glob(os.path.join(run_dir, '.tmp-*')))
    import fcntl
    with open(os.path.join(d, 'schedule-runs', '.lock'), 'a') as lk:
        fcntl.flock(lk, fcntl.LOCK_EX)
        web.log = []; rc, p = run(d)
    check('잠겨 있으면 skipped, 요청 없음', rc == 6 and web.log == [], (rc, p.stdout))
    web.reset(); web.put('/careers', LIST)
    d = new_data([src('/careers')])
    rc, p = run(d, extra={'MARU_CLAUDE_BIN': os.path.join(tmp, 'nope')})
    check('claude 가 없으면 judge_failed', rc == 5 and seen(d) == [], (rc, last(d)))
    for name, sid, srcs in [('없는 id', 'zz', [src('/careers')]), ('경로가 든 id', '../t1', [src('/careers')]),
                            ('source 0개', 't1', []), ('모르는 type', 't1', [src('/careers', type='rss')]), ('url 아님', 't1', [{'company': '가', 'type': 'html', 'url': 'file:///etc/hosts'}])]:
        d = new_data(srcs)
        rc, p = run(d, sid=sid)
        check('정의 오류(2): ' + name, rc == 2 and not results(d), (rc, p.stderr))
finally:
    web.httpd.shutdown(); other.httpd.shutdown()
    shutil.rmtree(tmp, ignore_errors=True)

if fails:
    print('\ntest-schedule: FAIL %d / %d' % (fails, n)); sys.exit(1)
print('\ntest-schedule: OK (%d 항목)' % n)
PYEOF
