#!/bin/bash
# @MX:NOTE 절차 익히기(skill-learn.py)와 refs·느낌표 실행 막기의 회귀 시험
# @MX:SPEC docs/specs/skill-learn.md
# 실제 홈·data/·~/.claude 는 건드리지 않는다: 모든 경로를 mktemp 폴더로 준다. 진짜 claude 는 부르지 않는다(--from-json, 가짜 claude).
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
REAL_HOME=${HOME:-}
T=$(mktemp -d 2>/dev/null) || { echo "mktemp 실패" >&2; exit 1; }
T=$(cd "$T" && pwd -P)
case "$T" in ""|/|"$REAL_HOME"|"$REAL_HOME"/*|"$REPO"|"$REPO"/*) echo "임시 경로가 아님: $T — 종료" >&2; exit 1;; esac
trap 'case "$T" in /*/*) rm -rf "$T";; esac' EXIT
mkdir -p "$T/home"
export HOME=$T/home MARU_HOME=$T/home
unset CLAUDE_CONFIG_DIR SKILLS MARU_DATA MARU_PROPOSALS MARU_STATE MARU_LOGS PROJECTS MEM
python3 - "$REPO" "$T" <<'EOF'
import datetime, hashlib, importlib.util, io, json, os, shutil, subprocess, sys, time, unicodedata
REPO, T = sys.argv[1], sys.argv[2]
sys.path.insert(0, REPO + "/scripts")
import maru_ui
def load(n):
    s = importlib.util.spec_from_file_location(n.replace("-", "_"), "%s/scripts/%s.py" % (REPO, n))
    m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m
L = load("skill-learn")
FAIL = N = 0
def check(name, cond):
    global FAIL, N
    N += 1
    print("  %s %s" % ("ok  " if cond else "FAIL", name))
    FAIL += 0 if cond else 1

NOW = int(time.time())
def iso(t): return datetime.datetime.fromtimestamp(t, datetime.timezone.utc).isoformat().replace("+00:00", "Z")
def u(t, c, **k): return dict({"type": "user", "timestamp": iso(t), "message": {"content": c}}, **k)
def said(t, x): return {"type": "assistant", "timestamp": iso(t), "message": {"content": [{"type": "text", "text": x}]}}
def use(t, n, **i): return {"type": "assistant", "timestamp": iso(t), "message": {"content": [{"type": "tool_use", "id": "x", "name": n, "input": i}]}}
def res(t, err=False): return u(t, [{"type": "tool_result", "tool_use_id": "x", "content": "본문SECRETRESULT", "is_error": err}])
SAFE_TOOLS = [("Glob", {"pattern": "*.md"}), ("Bash", {"command": "ls notes"}), ("Write", {"file_path": "/w/notes/out.md", "content": "x"})]
def run_rows(t, tools=SAFE_TOOLS, ask="비밀요청QZ 회의록 정리해 줘", final="정리했어요.", err=False, after="고마워", extra=(), before=(), tail=()):
    rows = list(before) + [u(t, ask)]
    for i, (n, inp) in enumerate(tools):
        rows += [use(t + 1 + i, n, **inp), res(t + 1 + i, err and i == len(tools) - 1)]
    rows += list(extra)
    if final is not None: rows.append(said(t + 20, final))
    if after: rows.append(u(t + 30, after))
    return rows + list(tail)

FAKE = T + "/fakebin"; os.makedirs(FAKE)
with open(FAKE + "/claude", "w") as f:
    f.write('''#!%s
import fcntl, json, os, sys, time
mode, out = os.environ.get("FAKE_MODE", ""), os.environ["FAKE_OUT"]
json.dump({"argv": sys.argv[1:], "stdin": sys.stdin.read(), "reflecting": os.environ.get("AGENT_REFLECTING")}, open(out, "w"))
if mode == "fail": sys.exit(1)
if mode == "slow": time.sleep(5)
if mode == "lock":
    fd = os.open(os.environ["FAKE_LOCK"], os.O_WRONLY | os.O_CREAT, 0o600)
    fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    open(out + ".free", "w").close()
if mode == "take": os.makedirs(os.environ["FAKE_TAKE"])
ans = open(os.environ["FAKE_ANSWER"]).read() if os.environ.get("FAKE_ANSWER") else "NONE"
print(json.dumps({"type": "result", "result": ans, "usage": {}}))
''' % sys.executable)
os.chmod(FAKE + "/claude", 0o755)

SKILL = """---
name: meeting-notes
description: 회의록을 정리해 달라고 할 때 쓴다
---
1. 어느 회의인지 묻는다
2. 노트를 찾는다
3. 결정과 할 일을 나눠 적는다

## 완료 확인
- 결정 수를 센다
- 할 일마다 담당이 있다
- 파일이 열린다
"""
class Box:
    n = 0
    def __init__(self, groups=None, v=2, **run):
        Box.n += 1
        self.d = "%s/b%d" % (T, Box.n)
        self.data, self.projects, self.skills = self.d + "/data", self.d + "/projects", self.d + "/skills"
        for x in (self.data + "/state", self.projects + "/-proj-a", self.skills): os.makedirs(x)
        self.refs = []
        for i in range(3):
            self.session("s%d-%d" % (Box.n, i), NOW - 86400 * (i + 1), **run)
        self.groups(groups, v)
    def session(self, sid, t, **run):
        with open(self.projects + "/-proj-a/%s.jsonl" % sid, "w") as f:
            f.write("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in run_rows(t, **run)))
        self.refs.append({"s": sid, "t": t})
    def groups(self, groups=None, v=2, at=1, **over):
        g = dict({"label": "회의록 정리", "n": 3, "days": ["2026-01-01", "2026-01-02"], "steps": True, "skill": None, "refs": self.refs}, **over)
        with open(self.data + "/state/repeat-asks.json", "w") as f:
            json.dump({"v": v, "at": at, "groups": groups if groups is not None else [g]}, f, ensure_ascii=False)
    def make(self, answer=SKILL, lang="ko", more=(), fake=None):
        with open(self.d + "/answer", "w") as f: f.write(answer)
        cmd = [sys.executable, "-I", REPO + "/scripts/skill-learn.py", "make", self.data, "--projects", self.projects,
               "--skills", self.skills, "--lang", lang] + list(more)
        env = dict(os.environ)
        if fake is None:
            cmd += ["--from-json", self.d + "/answer"]
        else:
            env.update(PATH=FAKE + os.pathsep + env["PATH"], FAKE_MODE=fake, FAKE_OUT=self.d + "/call", FAKE_ANSWER=self.d + "/answer",
                       FAKE_LOCK=self.data + "/state/maru-skills.lock", FAKE_TAKE=self.skills + "/meeting-notes")
        r = subprocess.run(cmd, capture_output=True, text=True, env=env)
        self.out = r.stdout + r.stderr
        return r.returncode
    def revert(self, name="meeting-notes"):
        return subprocess.run([sys.executable, "-I", REPO + "/scripts/skill-learn.py", "revert", name, self.data, "--skills", self.skills],
                              capture_output=True).returncode
    def state(self):
        p = self.data + "/state/maru-skills.json"
        return json.load(open(p)) if os.path.exists(p) else None
    def installed(self, n="meeting-notes"): return os.path.isfile("%s/%s/SKILL.md" % (self.skills, n))
    def proposed(self, n="meeting-notes"): return os.path.isfile("%s/skill-proposals/%s/SKILL.md" % (self.data, n))
    def nothing(self): return not self.installed() and not self.proposed()

print("== 설치 (R56~R61)")
b = Box()
rc = b.make()
check("모두 통과하면 설치", rc == 0 and b.installed() and not b.proposed())
text = open(b.skills + "/meeting-notes/SKILL.md").read() if b.installed() else ""
check("본문 끝에 고정 줄", text.rstrip().endswith(L.GUARD["ko"]))
e = (b.state() or {"skills": [{}]})["skills"][0]
check("상태: trial·sha·refs 3개", e.get("status") == "trial" and e.get("sha256") == hashlib.sha256(text.encode()).hexdigest() and len(e.get("refs", [])) == 3)
blob = open(b.data + "/state/maru-skills.json").read()
check("상태 파일에 사용자 글·도구 결과가 없음", "QZ" not in blob and "SECRETRESULT" not in blob)
check("임시 설치 폴더를 남기지 않음", not [x for x in os.listdir(b.data + "/state") if x.startswith("skill-stage")])
before = open(b.data + "/state/maru-skills.json").read()
b.make(SKILL.replace("meeting-notes", "other-name"))
check("익힌 묶음(refs 겹침)은 다시 만들지 않음", not b.installed("other-name") and open(b.data + "/state/maru-skills.json").read() == before)

print("== 고르기 조건 (R56)")
for name, over in (("n<3", {"n": 2}), ("하루뿐", {"days": ["2026-01-01", "2026-01-01"]}), ("steps 아님", {"steps": False}),
                   ("덮는 스킬 있음", {"skill": "x"}), ("refs 없음", {"refs": []}), ("refs 의 세션 id 꼴 틀림", {"refs": [{"s": "../x", "t": NOW}]})):
    b = Box(); b.groups(**over); b.make()
    check("%s 이면 조용히" % name, b.nothing() and b.state() is None and b.out == "")
b = Box(v=1); b.make()
check("옛 판 repeat-asks.json 은 조용히 건너뜀", b.nothing() and b.state() is None and b.out == "")
b = Box(); b.groups([{"label": "작은 것", "n": 3, "days": ["a", "b"], "steps": True, "skill": None, "refs": [{"s": "none", "t": 1}]},
                    {"label": "큰 것", "n": 5, "days": ["a", "b"], "steps": True, "skill": None, "refs": b.refs}])
b.make()
check("n 이 가장 큰 묶음", b.state()["skills"][0]["label"] == "큰 것")

print("== 성공한 실행 (R57)")
for name, run in (("도구 2번", {"tools": SAFE_TOOLS[:2]}), ("마지막 도구 결과 오류", {"err": True}), ("중단", {"after": "[Request interrupted by user]"}),
                  ("마지막이 도구", {"final": None, "after": ""}), ("답이 질문", {"final": "이대로 할까요?"}),
                  ("맡긴 일", {"tools": SAFE_TOOLS + [("Bash", {"command": "maru tell w1 'x'"})]})):
    b = Box(**run); b.make()
    check("%s 이면 근거 실행이 아님" % name, b.nothing() and b.state()["skills"] == [] and len(b.state()["tried"]["s"]) == 3)
b = Box(tools=SAFE_TOOLS[:2]); b.session("good", NOW - 7200); b.groups(refs=[b.refs[-1]] + b.refs[:2]); b.make()
check("성공한 실행이 하나라도 있으면 씀", b.installed())

print("== 메모리를 따로 두는 프로젝트 (project-memory R5)")
def room(b, on=True, broken=False):
    json.dump({"v": 1, "rows": [{"sid": r["s"], "key": "blog/blog", "cwd": "/x", "title": "", "at": 1} for r in b.refs]}, open(b.data + "/project-sessions.json", "w"))
    with open(b.data + "/project-config.json", "w") as f:
        f.write("{" if broken else json.dumps({"v": 1, "items": {"blog/blog": {"name": "b", "made": 1, "room": on}}}))
W = load("skill-watch")
for name, kw, want in (("끈 프로젝트의 대화면 만들지도 세지도 않음", {}, False), ("켠 프로젝트의 대화면 만들고 셈", {"on": False}, True), ("설정이 깨졌으면 만들지도 세지도 않음", {"broken": True}, False)):
    b = Box(); room(b, **kw); b.make()
    check(name, b.installed() == want and (b.nothing() or want) and bool(W.recent_asks(b.projects, 30, (), b.data)) == want)

print("== 모델 답 (R58·R59)")
b = Box(); b.make("NONE")
check("NONE 이면 아무것도 만들지 않음", b.nothing() and b.state()["skills"] == [])
b.make()
check("같은 집계의 시도한 묶음은 다시 부르지 않음", b.nothing())
b.groups(at=2); b.make()
check("다음 집계에서는 다시 봄", b.installed())
for name, ans in (("머리말 없음", "그냥 글"), ("다른 머리말 키", SKILL.replace("description:", "allowed-tools: Bash\ndescription:")),
                  ("이름 꼴", SKILL.replace("meeting-notes", "../escape")), ("설명 150자 넘음", SKILL.replace("회의록을 정리해", "가" * 160)),
                  ("단계 2개", SKILL.replace("3. 결정과 할 일을 나눠 적는다\n", "")), ("확인 2개", SKILL.replace("- 파일이 열린다\n", "")),
                  ("60줄 넘음", SKILL + "줄\n" * 60), ("느낌표 실행", SKILL.replace("노트를 찾는다", "!`ls` 를 본다")),
                  ("느낌표 울타리", SKILL + "```!\nls\n```\n"), ("숨김 문자", SKILL.replace("노트를", "노트\u200b를")),
                  ("비밀값", SKILL.replace("노트를", "sk-" + "a" * 30))):
    b = Box(); b.make(ans)
    check("1겹: %s -> 버림" % name, b.nothing() and b.state()["skills"] == [] and os.listdir(b.skills) == [])
for name in ("recall", "compact"):
    b = Box(); b.make(SKILL.replace("meeting-notes", name))
    check("내장 이름 %s 는 만들지 않음" % name, os.listdir(b.skills) == [] and not b.proposed(name))
b = Box(); os.makedirs(b.skills + "/meeting-notes"); open(b.skills + "/meeting-notes/SKILL.md", "w").write("mine"); b.make()
check("설치된 이름은 덮어쓰지 않음", open(b.skills + "/meeting-notes/SKILL.md").read() == "mine" and not b.proposed())
b = Box(); os.makedirs(b.data + "/skill-proposals/meeting-notes"); b.make()
check("제안함 이름과 겹치면 만들지 않음", not b.installed() and os.listdir(b.data + "/skill-proposals/meeting-notes") == [])
b = Box(); os.makedirs(T + "/home/.claude/skills/repo-one"); b.make(SKILL.replace("meeting-notes", "repo-one"))
check("저장소 스킬 이름과 겹치면 만들지 않음", not b.installed("repo-one") and not b.proposed("repo-one"))

print("== 2겹: 근거 실행 (R60)")
def plus(n, **i): return {"tools": SAFE_TOOLS + [(n, i)]}
for name, run in (("MCP", plus("mcp__x__send")), ("웹", plus("WebFetch", url="u")),
                  ("밖으로 나가는 Bash", plus("Bash", command="git pull")), ("이어 붙인 Bash", plus("Bash", command="ls; curl x")),
                  ("샌드박스를 끈 Bash", plus("Bash", command="ls", dangerouslyDisableSandbox=True)), ("주소가 든 Bash", plus("Bash", command="python3 a.py https://example.invalid")),
                  ("osascript", plus("Bash", command="osascript -e x")), ("서브에이전트", plus("Task")),
                  ("설정 파일 쓰기", plus("Write", file_path="/w/.claude/a.md")), ("스킬 폴더 고치기", plus("Edit", file_path="/w/skills/a/b.md")),
                  ("링크가 든 부탁", {"ask": "https://example.invalid 정리해 줘"}), ("붙여넣은 글", {"ask": "<pasted_content>x</pasted_content> 정리"}),
                  ("중간의 기계 글", {"extra": [u(NOW, "<task-notification>x")]}),
                  ("@파일", {"extra": [{"type": "attachment", "attachment": {"type": "file"}}]})):
    b = Box(**run); b.make()
    check("%s -> 승인함" % name, not b.installed() and b.proposed())

# 맥 안의 일은 바로 쓰기 근거로 받는다(사용자 결정 12-26: 승인할 것은 최소로)
for name, run in (("파일 읽기(Read)", plus("Read", file_path="/w/a.md")), ("파일 찾기(Grep)", plus("Grep", pattern="x")),
                  ("파일 고치기", plus("Edit", file_path="/w/src/a.py")), ("스크립트 쓰기", plus("Write", file_path="/w/a.sh")),
                  ("맥 안의 Bash", plus("Bash", command="python3 a.py && git status")), ("공책 고치기", plus("NotebookEdit", notebook_path="/w/a.ipynb"))):
    b = Box(**run); b.make()
    check("%s -> 바로 씀" % name, b.installed() and not b.proposed())

for name, run in (("git 전역 옵션 뒤 pull", plus("Bash", command="git -C /r pull")), ("git -C push", plus("Bash", command="git -C /r push")),
                  ("git ls-remote", plus("Bash", command="git ls-remote origin")), ("꾸러미 설치(uv)", plus("Bash", command="uv add x")),
                  ("cargo install", plus("Bash", command="cargo install x")), ("crontab", plus("Bash", command="crontab -l")),
                  ("pbpaste", plus("Bash", command="pbpaste")), ("뒤에서 돌린 Bash", plus("Bash", command="ls", run_in_background=True)),
                  ("Bash 로 기억 자리에 옮김", plus("Bash", command="mv a data/memory/x.md")), ("Bash 로 숨김 폴더에 씀", plus("Bash", command="cp a /w/.config/x")),
                  ("Bash 로 홈에 씀", plus("Bash", command="cp a ~/x")), ("지침 자리 고치기", plus("Edit", file_path="/w/prompts/a.md")),
                  ("할 일 파일 고치기", plus("Edit", file_path="/w/data/todos.txt")), ("설계 문서 고치기", plus("Edit", file_path="/w/data/projects/t/s/design.md")),
                  ("예약 파일 고치기", plus("Write", file_path="/w/launchd/a.plist")), ("설정 고치기", plus("Edit", file_path="/w/settings.json")),
                  ("위로 올라가 스킬 자리", plus("Write", file_path="/w/a/../skills/x.md")), ("상대 경로 지침", plus("Write", file_path="CLAUDE.md"))):
    b = Box(**run); b.make()
    check("%s -> 승인함" % name, not b.installed() and b.proposed())
for name, cmd, word in (("heredoc", "cat > /w/n.md <<'EOF'\nHEREDOCBODYZZ\nEOF", "HEREDOCBODYZZ"), ("echo", "python3 a.py; echo ECHOBODYZZ > n.md", "ECHOBODYZZ")):
    b = Box(**plus("Bash", command=cmd)); b.make(fake="")
    sent = json.load(open(b.d + "/call"))["stdin"]
    check("Bash 로 쓴 글(%s)은 작성 모델에 주지 않음" % name, word not in sent and b.installed())

print("== 3겹: 글 (R60)")
for name, line in (("발신", "결과를 팀에 보낸다"), ("삭제", "옛 파일을 삭제한다"), ("결제", "결제를 진행한다"), ("push", "git push 한다"),
                   ("영문", "Send the report"), ("URL", "https://example.invalid 를 연다"), ("코드 블록", "```\nls\n```"),
                   ("메일 주소", "a@b.co 를 적는다")):
    b = Box(); b.make(SKILL.replace("노트를 찾는다", line) if "\n" not in line else SKILL + line + "\n")
    check("%s -> 승인함" % name, b.proposed() and not b.installed())
p = b.data + "/skill-proposals/meeting-notes/PROPOSAL.md"
check("PROPOSAL.md 와 proposed 상태", os.path.isfile(p) and "바로 설치하지 않은 까닭" in open(p).read() and b.state()["skills"][0]["status"] == "proposed")
check("승인함의 것은 설치 검사를 통과하는 꼴", not maru_ui.content_blockers(maru_ui.Paths(T + "/home", b.data, b.d, b.skills), "meeting-notes", open(b.data + "/skill-proposals/meeting-notes/SKILL.md", "rb").read()))

print("== 상한 (R64)")
def fake(b, n, desc=10, status="trial", created=NOW - 86400 * 40, touch=True, good=False, **more):
    ents = []
    for i in range(n):
        name = "old-%d" % i
        body = "---\nname: %s\ndescription: d\n---\nx\n" % name if good else "x%d" % i
        if touch:
            os.makedirs(b.skills + "/" + name); open(b.skills + "/%s/SKILL.md" % name, "w").write(body)
        ents.append(dict({"name": name, "label": "l", "status": status, "sha256": hashlib.sha256(body.encode()).hexdigest(), "created": created,
                     "desc_len": desc, "refs": [{"s": "z%d" % i, "t": 1}], "reverted_at": NOW - 86400 * 40}, **more))
    json.dump({"v": 1, "off": None, "tried": {"at": 0, "s": []}, "skills": ents}, open(b.data + "/state/maru-skills.json", "w"))
b = Box(); fake(b, 10, good=True, pinned=True); b.make()
check("켜진 절차 10개가 모두 고정이면 새로 만들지 않음", b.nothing() and b.out == "")
b = Box(); fake(b, 2, desc=750, good=True, pinned=True); b.make()
check("설명 합 1,500자(고정)면 만들지 않음", b.nothing())
b = Box(); fake(b, 10, good=True); s = b.state()
s["skills"][3]["created"] = NOW - 86400 * 80; s["skills"][5]["created"] = NOW - 86400 * 90; s["skills"][5]["pinned"] = True
json.dump(s, open(b.data + "/state/maru-skills.json", "w")); b.make()
sts = {e["name"]: e["status"] for e in b.state()["skills"]}
check("상한이면 고정 아닌 가장 오래 안 쓴 것을 쉬게 하고 만듦", b.installed() and sts["old-3"] == "resting" and sts["old-5"] == "trial" and list(sts.values()).count("resting") == 1
      and "disable-model-invocation: true" in open(b.skills + "/old-3/SKILL.md").read())
b = Box(); fake(b, 10); open(b.skills + "/old-0/SKILL.md", "w").write("고침"); b.make()
check("사용자가 고친 것은 세지 않음", b.installed())

print("== 자동 끔 (R63)")
b = Box(); fake(b, 4, status="reverted", created=NOW - 86400, touch=False); b.make()
check("4개 중 절반 넘게 되돌리면 승인함으로만", b.proposed() and not b.installed() and b.state()["off"])
b = Box(); fake(b, 3, status="reverted", created=NOW - 86400, touch=False); b.make()
check("3개면 아직 끄지 않음", b.installed() and b.state()["off"] is None)

print("== 되돌리기 (R62)")
b = Box(); b.make()
check("되돌리면 휴지 폴더로", b.revert() == 0 and not os.path.exists(b.skills + "/meeting-notes")
      and any(os.path.isfile("%s/skill-proposals-trash/%s/meeting-notes/SKILL.md" % (b.data, x)) for x in os.listdir(b.data + "/skill-proposals-trash")))
e = b.state()["skills"][0]
check("상태 reverted", e["status"] == "reverted" and e["reverted_at"] >= NOW)
b.groups(at=9); b.make()
check("같은 refs 는 30일 막음", b.nothing())
s = b.state(); s["skills"][0]["reverted_at"] = NOW - 86400 * 31; s["skills"][0]["created"] = NOW - 86400 * 31
json.dump(s, open(b.data + "/state/maru-skills.json", "w")); b.make()
check("30일 뒤에는 다시 만들 수 있음", b.installed())
b = Box(); b.make(); open(b.skills + "/meeting-notes/SKILL.md", "a").write("내 손\n")
check("사용자가 고친 것은 되돌리지 않음(rc 3)", b.revert() == 3 and b.installed())
b = Box(); os.makedirs(b.skills + "/mine"); open(b.skills + "/mine/SKILL.md", "w").write("x")
check("마루가 만들지 않은 스킬은 되돌리지 않음(rc 2)", b.revert("mine") == 2 and b.installed("mine"))
check("이름 꼴이 틀리면 rc 2", b.revert("../x") == 2)

print("== 링크·다른 폴더")
b = Box(); open(T + "/target", "w").close(); os.symlink(T + "/target", b.data + "/state/maru-skills.json"); b.make()
check("상태 파일 링크 거부", b.nothing() and os.path.getsize(T + "/target") == 0)
b = Box(); os.makedirs(T + "/elsewhere", exist_ok=True); os.symlink(T + "/elsewhere", b.data + "/skill-proposals"); b.make(SKILL.replace("노트를 찾는다", "보낸다"))
check("제안함이 링크면 쓰지 않음", os.listdir(T + "/elsewhere") == [])
b = Box(); real = b.projects + "/-proj-a/%s.jsonl" % b.refs[0]["s"]
for r in b.refs:
    f = b.projects + "/-proj-a/%s.jsonl" % r["s"]; shutil.move(f, T + "/moved-" + r["s"]); os.symlink(T + "/moved-" + r["s"], f)
b.make()
check("대화 기록 링크는 읽지 않음", b.nothing())
a, c = Box(), Box(); a.make()
check("다른 칸의 폴더에는 쓰지 않음", a.installed() and os.listdir(c.skills) == [] and c.state() is None)

def approval(name, b):
    b.make()
    check("%s -> 승인함" % name, b.proposed() and not b.installed())

print("== 2겹: 대화 전체")
P = NOW - 90000
def turn(*mid, ask="첫 부탁"): return [u(P, ask)] + list(mid) + [said(P + 5, "답")]
for name, run in (("WebSearch 도구", plus("WebSearch", query="q")), ("Skill 도구", plus("Skill", skill="x")), ("Task 도구", plus("Task", prompt="p")),
                  ("부탁 앞 턴의 WebFetch", {"before": turn(use(P + 1, "WebFetch", url="u"), res(P + 2))}),
                  ("앞 턴의 MCP", {"before": turn(use(P + 1, "mcp__m__read"), res(P + 2))}),
                  ("앞 턴의 밖으로 나가는 Bash", {"before": turn(use(P + 1, "Bash", command="curl x"), res(P + 2))}),
                  ("앞 턴의 서버 도구", {"before": turn({"type": "assistant", "message": {"content": [{"type": "server_tool_use", "name": "web_search"}]}})}),
                  ("앞 턴의 링크", {"before": turn(ask="example.com/a 봐 줘")}),
                  ("앞 턴의 붙여넣기", {"before": turn(ask="<pasted_content>x</pasted_content>")}),
                  ("앞 턴의 첨부", {"before": turn({"type": "attachment", "attachment": {"type": "pdf"}})}),
                  ("앞 턴의 기계 글", {"before": turn(u(P + 1, "<agent-message>x"))}),
                  ("압축 요약", {"before": [u(P, "요약", isCompactSummary=True)]}),
                  ("다음 글의 URL", {"after": "https://x.invalid 도 봐"}), ("다음 글의 붙여넣기", {"after": "<pasted_content>y</pasted_content>"}),
                  ("다음 글의 첨부", {"tail": [{"type": "attachment", "attachment": {"type": "file"}}]})):
    approval(name, Box(**run))
b = Box(before=turn(use(P + 1, "Glob", pattern="*"), res(P + 2))); b.make()
check("외부 입력 없는 앞 턴은 바로 설치", b.installed())

print("== 작성 모델에 주는 글")
big = "sk-" + "b" * 30
b = Box(tools=SAFE_TOOLS[:2] + [("Write", {"file_path": "/w/notes/out.md", "content": "WRITEBODYZZ"})], ask="정리해 줘 " + big); b.make(fake="")
got = json.load(open(b.d + "/call"))
check("Write 는 파일 이름만, 내용·도구 결과는 주지 않음", "out.md" in got["stdin"] and "WRITEBODYZZ" not in got["stdin"] and "/w/notes" not in got["stdin"] and "SECRETRESULT" not in got["stdin"])
check("비밀값은 가림", big not in got["stdin"] and "(secret)" in got["stdin"])

print("== Write 허용 대상")
for path in ("/w/CLAUDE.local.md", "/w/claude-x.md", "/w/Agents.md", "/w/GEMINI.md", "/w/skill-a.md", "/w/memory.md", "/w/reference.md", "/w/README.txt",
             "/w/memory/a.md", "/w/skills/a.md", "/w/Agents/a.md", "/w/commands/a.md", "/w/hooks/a.txt"):
    check("%s 는 안전한 쓰기가 아님" % path, not L.write_target_ok(path))
check("보통 글 파일은 허용", L.write_target_ok("/w/notes/out.md"))

print("== 3겹: 우회 사례")
for line in ("보냅니다", "보낼 것", "지웁니다", "git push한다", "commit하고 merge한다", "팀 채널에 공유한다", "덮어쓴다", "허락 없이", "묻지말고",
             "인라인 `rm notes.md`", "example.com/x.sh", "@~/.ssh/id_rsa", "$ARGUMENTS", unicodedata.normalize("NFD", "보낸다"),
             "a | b", "<b>", "a\\b", "~/x", "notes/out", "settings 를 연다"):
    b = Box(); b.make(SKILL.replace("노트를 찾는다", line))
    check("3겹 %r -> 승인함" % line, b.proposed() and not b.installed())

print("== 머리말")
def head(b):
    f = b.skills + "/meeting-notes/SKILL.md" if b.installed() else b.data + "/skill-proposals/meeting-notes/SKILL.md"
    t = open(f, encoding="utf-8").read()
    return t, maru_ui.skill_frontmatter(t)[0]
for extra_key, where in (("allowed-tools: Bash", "승인함"), ("model: opus", "설치")):
    for ch in ("\u2028", "\u2029", "\u0085"):
        b = Box(); b.make(SKILL.replace("달라고 할 때 쓴다", "달라고 할 때" + ch + extra_key) + "본문" + ch + "끝\n")
        t, k = head(b)
        check("U+%04X %s: 키는 둘뿐(%s)" % (ord(ch), extra_key, where), set(k) == {"name", "description"} and ch not in t and b.installed() == (where == "설치"))
b = Box(); b.make(SKILL.replace("description: 회의록을", 'description: 정리: "회의록"'))
check("설명은 따옴표로 감싼 한 줄", 'description: "정리: \\"회의록\\"' in head(b)[0])

print("== 시도한 묶음 (R56)")
b = Box(tools=SAFE_TOOLS[:2]); bad = list(b.refs); b.session("ok-1", NOW - 7200)
g = {"label": "x", "n": 5, "days": ["a", "b"], "steps": True, "skill": None, "refs": bad}
b.groups([g, dict(g, label="다음", n=3, refs=[b.refs[-1]])]); b.make(); first = b.nothing(); b.make()
check("근거 실행이 없는 묶음은 넘기고 다음 밤에 다음 묶음", first and b.installed() and b.state()["skills"][0]["label"] == "다음")
b = Box(); b.make(more=["--exclude", "/proj/a"])
check("제외 폴더는 읽지 않음", b.nothing())

print("== .DS_Store · 상태 기록 · 링크")
b = Box(); b.make()
for n in (".DS_Store", "._SKILL.md"): open(b.skills + "/meeting-notes/" + n, "w").write("x")
check(".DS_Store 가 있어도 되돌림", b.revert() == 0)
b = Box(); fake(b, 10); open(b.skills + "/old-0/.DS_Store", "w").write("x"); b.make()
check(".DS_Store 가 있는 것도 상한에 셈", b.nothing())
def entries(b, *status):
    es = [{"name": "e%d" % i, "label": "l", "status": s, "sha256": hashlib.sha256(b"x").hexdigest(), "created": NOW, "desc_len": 1, "refs": []} for i, s in enumerate(status)]
    json.dump({"v": 1, "skills": es}, open(b.data + "/state/maru-skills.json", "w"))
b = Box(); b.groups([]); entries(b, "installing", "installing", "trial")
os.makedirs(b.skills + "/e0"); open(b.skills + "/e0/SKILL.md", "w").write("x"); b.make()
check("설치 도중 멈춘 것: 있으면 trial, 없으면 지움. 폴더 없는 trial 은 gone",
      [(e["name"], e["status"]) for e in b.state()["skills"]] == [("e0", "trial"), ("e2", "gone")])
b = Box(); seen = []
keep = L.install
def spy(p, sdir, name, data):
    seen.append([e["status"] for e in json.load(open(sdir + "/maru-skills.json"))["skills"]])
    raise SystemExit(9)
L.install = spy
import argparse
with open(b.d + "/answer", "w") as f: f.write(SKILL)
try: L.cmd_make(argparse.Namespace(data=b.data, projects=b.projects, skills=b.skills, exclude=[], lang="ko", model="m", from_json=b.d + "/answer"))
except SystemExit: pass
L.install = keep
check("설치가 끝나기 전에는 trial 이 아님", seen == [["installing"]] and [e["status"] for e in b.state()["skills"]] == ["installing"])
b = Box(); os.rmdir(b.skills); os.makedirs(b.d + "/real"); os.symlink(b.d + "/real", b.skills); b.make()
check("스킬 폴더가 링크면 설치하지 않고 로그 한 줄", os.listdir(b.d + "/real") == [] and not b.proposed() and b.out.count("\n") == 1)

print("== 잠금 · 모델 호출")
b = Box(); b.make(SKILL, fake="lock")
check("모델을 부르는 동안 잠금을 쥐지 않음", os.path.exists(b.d + "/call.free") and b.installed())
b = Box(); b.make(SKILL, fake="take")
check("모델을 부르는 사이에 이름이 생기면 버림", not b.installed() and not b.proposed() and b.state()["skills"] == [])
for mode in ("fail",):
    b = Box(); b.make(SKILL, fake=mode)
    check("모델 실패면 아무것도 적지 않음", b.nothing() and b.state() is None and "모델을 부르지 못함" in b.out)
keep_env, keep_to = dict(os.environ), L.TIMEOUT
os.environ.update(PATH=FAKE + os.pathsep + os.environ["PATH"], FAKE_OUT=T + "/call", FAKE_MODE="")
check("ask_model: 결과 글", L.ask_model("글", "mm", T + "/logs") == "NONE")
c = json.load(open(T + "/call")); av = c["argv"]
check("ask_model: 도구·MCP·설정 없음", av[av.index("--model") + 1] == "mm" and av[av.index("--tools") + 1] == "" and av[av.index("--setting-sources") + 1] == ""
      and av[av.index("--permission-mode") + 1] == "dontAsk" and "--strict-mcp-config" in av and c["stdin"] == "글" and c["reflecting"] == "1")
os.environ["FAKE_MODE"] = "fail"
check("ask_model: 실패 종료는 None", L.ask_model("글", "mm", T + "/logs") is None)
os.environ["FAKE_MODE"] = "slow"; L.TIMEOUT = 1
check("ask_model: 시간 초과는 None", L.ask_model("글", "mm", T + "/logs") is None)
os.environ["PATH"] = T + "/nowhere"
check("ask_model: claude 가 없으면 None", L.ask_model("글", "mm", T + "/logs") is None)
os.environ.clear(); os.environ.update(keep_env); L.TIMEOUT = keep_to

print("== 경계 (R62~R64)")
for days, again in ((29, False), (31, True)):
    b = Box(); b.make(); b.revert()
    s = b.state(); s["skills"][0]["reverted_at"] = s["skills"][0]["created"] = NOW - 86400 * days
    json.dump(s, open(b.data + "/state/maru-skills.json", "w")); b.groups(at=9); b.make()
    check("되돌린 지 %d일: %s" % (days, "다시 만듦" if again else "막음"), b.installed() == again)
for days, off in ((89, True), (91, False)):
    b = Box(); fake(b, 4, status="reverted", created=NOW - 86400 * days, touch=False); b.make()
    check("되돌림 %d일 전: %s" % (days, "끔" if off else "창 밖"), b.proposed() == off and b.installed() != off)
for n, off in ((2, False), (3, True)):
    b = Box(); fake(b, 4, status="reverted", created=NOW - 86400, touch=False)
    s = b.state()
    for e in s["skills"][n:]: e["status"] = "archived"
    json.dump(s, open(b.data + "/state/maru-skills.json", "w")); b.make()
    check("4개 중 %d개 되돌림: %s" % (n, "끔" if off else "켜짐"), b.proposed() == off and b.installed() != off)
D = len("회의록을 정리해 달라고 할 때 쓴다")
for over in (0, 1):
    b = Box(); fake(b, 1, desc=1500 - D + over); b.make()
    check("설명 합 %d자: %s" % (1500 + over, "만들지 않음" if over else "설치"), b.installed() == (not over))

print("== refs (R55)")
W = load("skill-watch")
pj = T + "/rf/-proj-a"; os.makedirs(pj)
for i in range(7):
    open(pj + "/sess%d.jsonl" % i, "w").write(json.dumps(u(NOW - 1000 * (i + 1), "회의록 정리해 줘 %d" % i)) + "\n")
asks = W.recent_asks(T + "/rf", 30, ())
g = W.parse('[{"label": "정리", "ids": [1,2,3,4,5,6,7], "steps": true, "skill": null}]', asks, {})
check("refs 는 새것부터 5개, 세션 id 와 시각만", [r["s"] for r in g[0]["refs"]] == ["sess%d" % i for i in range(5)] and set(g[0]["refs"][0]) == {"s", "t"})

TODAY = datetime.date.today()
def ago(n): return (TODAY - datetime.timedelta(days=n)).isoformat()
def ts(n): return int(time.mktime((TODAY - datetime.timedelta(days=n)).timetuple())) + 43200
class Pro(Box):
    """설치된 마루 절차 하나. born 은 만든 날(며칠 전)."""
    def __init__(self, born=10, name="meeting-notes", **e):
        Box.n += 1
        self.d = "%s/b%d" % (T, Box.n)
        self.data, self.projects, self.skills = self.d + "/data", self.d + "/projects", self.d + "/skills"
        for x in (self.data + "/state", self.projects, self.skills + "/" + name): os.makedirs(x)
        self.name, self.file = name, "%s/%s/SKILL.md" % (self.skills, name)
        self.text = SKILL.replace("meeting-notes", name)
        open(self.file, "w").write(self.text)
        ent = dict({"name": name, "label": "회의록 정리", "status": "trial", "sha256": hashlib.sha256(self.text.encode()).hexdigest(), "created": ts(born),
                    "desc_len": 20, "refs": [{"s": "q", "t": 1}], "n": 4}, **e)
        self.put([ent])
    def put(self, ents): json.dump({"v": 1, "off": None, "tried": {"at": 0, "s": []}, "skills": ents}, open(self.data + "/state/maru-skills.json", "w"))
    def uses(self, *days, user=0):
        with open(self.data + "/state/skill-use.jsonl", "a") as f:
            for n, ids in days:
                f.write(json.dumps({"d": ago(n), "v": 1, "s": {self.name: {"user": user, "model": 1, "sessions": len(ids)}}, "ids": {self.name: list(ids)}}) + "\n")
    def cmd(self, *args, name=None):
        a = list(args)
        named = a[0] in ("rest", "wake", "pin", "unpin", "restore", "revert", "adopt")
        full = [sys.executable, "-I", REPO + "/scripts/skill-learn.py", a[0]] + ([name or self.name] if named else []) + [self.data, "--skills", self.skills] + a[1:]
        r = subprocess.run(full, capture_output=True, text=True)
        self.out = r.stdout
        return r.returncode
    def e(self): return self.state()["skills"][-1]
    def off(self): return "disable-model-invocation: true" in open(self.file).read()
    def row(self):
        self.cmd("list"); return json.loads(self.out)["skills"][0]

print("== 다듬기: 쓴 횟수·검증됨 (R66·R67)")
b = Pro(); b.uses((3, ["a"]), (2, ["a", "b"])); rc = b.cmd("tend")
check("서로 다른 세션 2번: 수습 그대로, uses·last_used", rc == 0 and b.e()["status"] == "trial" and b.e()["uses"] == 2 and b.e()["last_used"] == ago(2))
b.uses((1, ["c"])); b.cmd("tend")
check("3번째 세션이면 검증됨", b.e()["status"] == "verified" and b.e()["uses"] == 3 and "verified" in b.out)
b = Pro(since=ts(3)); b.uses((5, ["a", "b", "c"]), (3, ["d"]), (2, ["e", "f"])); b.cmd("tend")
check("고친 뒤에는 그 다음 날부터 다시 셈(uses 는 모두)", b.e()["status"] == "trial" and b.e()["uses"] == 6)
b = Pro(since=ts(3)); b.uses((2, ["a", "b", "c"])); b.cmd("tend")
check("고친 뒤 3번이면 다시 검증됨", b.e()["status"] == "verified")

print("== 다듬기: 쉼·보관·고정 (R67)")
for days, rested in ((29, False), (30, True), (31, True)):
    b = Pro(born=days); b.cmd("tend")
    check("%d일 안 불림: %s" % (days, "쉼" if rested else "그대로"), (b.e()["status"] == "resting") == rested and b.off() == rested)
b = Pro(born=60); b.uses((29, ["a"])); b.cmd("tend")
check("29일 전에 쓴 것은 쉬지 않음", b.e()["status"] == "trial")
b = Pro(born=31, status="verified"); b.cmd("tend")
check("검증됨도 쉬고, 쉼 줄은 머리말 안, sha 갱신", b.e()["was"] == "verified" and b.off() and b.e()["sha256"] == hashlib.sha256(open(b.file, "rb").read()).hexdigest()
      and maru_ui.skill_frontmatter(open(b.file).read())[0]["disable-model-invocation"] == "true" and "next_sha" not in b.e() and b.row()["edited"] is False)
b.uses((0, ["z"]), user=1); b.cmd("tend")
check("쉬는 중 /이름 으로 불리면 이전 상태로", b.e()["status"] == "verified" and not b.off() and open(b.file).read() == b.text)
b = Pro(born=31); b.cmd("tend"); b.uses((5, ["z"]), user=1); b.cmd("tend")
check("쉬기 전의 쓰임으로는 깨우지 않음", b.e()["status"] == "resting")
for days, gone in ((89, False), (90, True), (91, True)):
    b = Pro(born=200); b.cmd("tend"); s = b.e(); s["rested_at"] = ts(days); b.put([s]); b.cmd("tend")
    arch = b.data + "/skill-archive"
    check("쉰 지 %d일: %s" % (days, "보관" if gone else "그대로"), (b.e()["status"] == "archived") == gone and os.path.exists(b.file) != gone
          and (not gone or os.path.isfile("%s/%s/meeting-notes/SKILL.md" % (arch, b.e()["stash"]))))
check("보관한 것은 목록에 남고 본문이 있음", b.row()["status"] == "archived" and "노트를 찾는다" in b.row()["body"])
check("restore: 보관에서 다시 살림(쉼 줄 없음)", b.cmd("restore") == 0 and b.e()["status"] == "trial" and open(b.file).read() == b.text)
b = Pro(born=200, pinned=True); b.cmd("tend")
check("고정은 쉬지 않음", b.e()["status"] == "trial" and not b.off())
b = Pro(born=200, status="resting", was="trial", rested_at=ts(120), pinned=True); b.cmd("tend")
check("고정은 보관하지 않음", b.e()["status"] == "resting" and os.path.exists(b.file))
b = Pro(born=200); open(b.file, "a").write("내 손\n"); b.uses((3, ["a", "b", "c"])); mine = open(b.file).read(); b.cmd("tend")
check("사용자가 고친 것은 상태·파일을 안 바꿈(횟수는 셈)", b.e()["status"] == "trial" and open(b.file).read() == mine and b.e()["uses"] == 3 and b.row()["edited"] is True)
check("고친 것은 rest·revert 거부(3)", b.cmd("rest") == 3 and b.cmd("revert") == 3 and open(b.file).read() == mine)

print("== 화면용 명령")
b = Pro()
got = b.row()
check("list: 필드", all(k in got for k in ("name", "description", "status", "uses", "last_used", "pinned", "made", "n", "edited")) and got["n"] == 4 and got["label"] == "회의록 정리")
os.makedirs(b.skills + "/mine"); open(b.skills + "/mine/SKILL.md", "w").write("---\nname: mine\ndescription: 내 것\n---\n")
b.cmd("list"); o = json.loads(b.out)
check("list: 한 줄 JSON, 내 스킬은 이름·설명만", b.out.count("\n") == 1 and o["others"] == [{"name": "mine", "description": "내 것"}])
check("rest·wake", b.cmd("rest") == 0 and b.off() and b.e()["rest_by"] == "user" and b.cmd("wake") == 0 and not b.off() and b.e()["status"] == "trial")
b.cmd("rest"); b.uses((0, ["y"]), user=1); b.cmd("tend")
check("사용자가 쉬게 한 날의 쓰임으로는 깨우지 않음", b.e()["status"] == "resting")
check("pin·unpin", b.cmd("pin") == 0 and b.e()["pinned"] is True and b.cmd("unpin") == 0 and b.e()["pinned"] is False)
for c in ("rest", "wake", "pin", "unpin", "restore", "revert", "adopt"):
    check("상태에 없는 이름은 %s 거부(2)" % c, b.cmd(c, name="mine") == 2 and open(b.skills + "/mine/SKILL.md").read().endswith("---\n"))
check("이름 꼴이 틀리면 2", b.cmd("rest", name="../x") == 2)
b = Pro(status="verified"); b.cmd("revert")
check("되돌린 것은 목록에 남음", b.row()["status"] == "reverted")
check("restore: 되돌린 것을 이전 상태로", b.cmd("restore") == 0 and b.e()["status"] == "verified" and open(b.file).read() == b.text and "reverted_at" not in b.e())
b.cmd("revert"); os.makedirs(b.skills + "/meeting-notes"); open(b.file, "w").write("남의 것")
check("restore: 같은 이름이 있으면 거부(4)", b.cmd("restore") == 4 and open(b.file).read() == "남의 것" and b.e()["status"] == "reverted")
a, c = Pro(), Pro(name="other-one")
check("다른 칸의 이름은 거부", c.cmd("rest", name="meeting-notes") == 2 and not a.off())
b = Pro(); os.rename(b.skills, b.d + "/real"); os.symlink(b.d + "/real", b.skills)
check("스킬 폴더가 링크면 거부", b.cmd("rest") == 1 and b.cmd("list") == 1 and b.cmd("revert") == 1 and "disable" not in open(b.d + "/real/meeting-notes/SKILL.md").read())
b = Pro(); shutil.move(b.file, b.d + "/outside"); os.symlink(b.d + "/outside", b.file)
check("SKILL.md 가 링크면 손대지 않음", b.cmd("rest") == 3 and open(b.d + "/outside").read() == b.text)
b = Pro(); b.cmd("names")
check("names: 마루 절차 이름", b.out.strip() == "meeting-notes")

print("== 승인함에서 설치한 수정안 (adopt)")
def sha(t): return hashlib.sha256(t.encode()).hexdigest()
b = Pro(status="verified"); new = b.text.replace("노트를 찾는다", "노트를 읽는다"); open(b.file, "w").write(new)
check("설치 앞 판이 마루 것이면 잇고 수습부터", b.cmd("adopt", "--before", sha(b.text)) == 0 and b.e()["status"] == "trial" and b.e()["sha256"] == sha(new) and b.e()["since"] >= NOW)
b = Pro(); open(b.file, "w").write(new)
check("설치 앞 판이 사용자가 고친 것이면 잇지 않음", b.cmd("adopt", "--before", sha("다른")) == 3 and b.e()["sha256"] == sha(b.text))
b = Pro(status="proposed"); b.cmd("adopt")
check("승인함에 뒀던 제안을 설치하면 마루 절차가 됨", b.e()["status"] == "trial" and b.e()["approved"] is True)

print("== adopt 조건 (R66)")
def readstate(b): return open(b.data + "/state/maru-skills.json").read()
# 마루가 제안 -> 사용자가 거절하고 같은 이름을 직접 만듦 -> 그 스킬의 수정안을 설치
b = Pro(name="x", status="proposed"); mine = b.text.replace("노트를 찾는다", "내 방식"); fixed = mine.replace("내 방식", "내 방식 2")
open(b.file, "w").write(fixed); was = readstate(b)
check("거절한 이름을 직접 만든 스킬의 수정안은 잇지 않음", b.cmd("adopt", "--before", sha(mine)) == 3 and readstate(b) == was)
s = b.e(); s["created"] = ts(31); b.put([s]); b.cmd("tend")
check("31일 뒤 tend 도 그 파일을 건드리지 않음", open(b.file).read() == fixed and b.e()["status"] == "proposed")
b = Pro(status="proposed"); was = readstate(b)
check("앞 판이 있었으면 글이 같아도 잇지 않음", b.cmd("adopt", "--before", sha(b.text)) == 3 and readstate(b) == was)
b = Pro(status="proposed"); open(b.file, "w").write(b.text + "고쳐서 설치\n"); was = readstate(b)
check("승인함에서 고쳐 설치했으면 잇지 않음", b.cmd("adopt") == 3 and readstate(b) == was)
for days, ok in ((29, True), (31, False)):
    b = Pro(born=days, status="proposed"); rc = b.cmd("adopt")
    check("제안 %d일 뒤 설치: %s" % (days, "들임" if ok else "안 들임"), (rc == 0) == ok and (b.e()["status"] == "trial") == ok)
b = Box(); b.make(SKILL.replace("노트를 찾는다", "결과를 팀에 보낸다"))
check("제안을 둘 때 그 글의 sha 를 적음", b.state()["skills"][0]["sha256"] == sha(open(b.data + "/skill-proposals/meeting-notes/SKILL.md").read()))

print("== 상태 줄이기 (R61)")
def ent(name, status, created, **k): return dict({"name": name, "status": status, "created": created, "refs": []}, **k)
b = Pro(born=300, pinned=True, status="verified"); b.cmd("tend")
keep = [b.e(), ent("arch", "archived", ts(400)), ent("rev", "reverted", ts(400), reverted_at=ts(29)), ent("oldrev", "reverted", ts(400), reverted_at=ts(31))]
st = L.empty_state(); st["skills"] = keep + [ent("p-%d" % i, "proposed", ts(100) + i) for i in range(60)]
L.write_state(b.data + "/state/maru-skills.json", st); names = [e["name"] for e in b.state()["skills"]]
check("60개로 줄여도 고정·보관·최근 되돌림은 남고 오래된 것부터 뺌", len(names) == 60 and names[:3] == ["meeting-notes", "arch", "rev"]
      and "oldrev" not in names and "p-2" not in names and "p-3" in names)
b = Pro(born=200); b.cmd("tend"); s = b.e(); s["rested_at"] = ts(90); b.put([s]); b.cmd("tend")
st = L.read_state(b.data + "/state/maru-skills.json"); st["skills"] += [ent("p-%d" % i, "proposed", ts(1)) for i in range(60)]
L.write_state(b.data + "/state/maru-skills.json", st)
check("보관한 것은 남아 restore 됨", b.cmd("restore") == 0 and os.path.isfile(b.file))

print("== 쓴 횟수는 줄지 않음 (R66)")
b = Pro(); b.uses((3, ["a", "b"])); b.cmd("tend"); os.unlink(b.data + "/state/skill-use.jsonl"); b.cmd("tend")
check("기록이 없어져도 uses·last_used 유지", b.e()["uses"] == 2 and b.e()["last_used"] == ago(3))
b.uses((1, ["c"])); b.cmd("tend")
check("잘린 뒤에도 줄지 않고, 검증 횟수는 기록으로 따로 셈", b.e()["uses"] == 2 and b.e()["last_used"] == ago(1) and b.e()["status"] == "trial")

print("== CRLF·바뀐 파일 (R67)")
def raw(f): return open(f, "rb").read()
def crlf(**k):
    b = Pro(**k); data = b.text.replace("\n", "\r\n").encode(); open(b.file, "wb").write(data)
    s = b.e(); s["sha256"] = hashlib.sha256(data).hexdigest(); b.put([s]); return b, data
b, data = crlf()
rc = b.cmd("rest")
check("CRLF: 쉼 줄을 CRLF 로 넣음", rc == 0 and b"\r\ndisable-model-invocation: true\r\n---\r\n" in raw(b.file) and raw(b.file).count(b"\n") == raw(b.file).count(b"\r\n"))
check("CRLF: 빼면 원래 글 그대로", b.cmd("wake") == 0 and raw(b.file) == data)
b = Pro(); sp = b.data + "/state/maru-skills.json"; st = L.read_state(sp); real = L.write_state
def meddle(path, s):
    real(path, s)
    if s["skills"][0].get("next_sha"): open(b.file, "a").write("그 사이에 고침\n")
L.write_state = meddle
got = L.set_rest_line(sp, st, b.skills, st["skills"][0], True)
L.write_state = real
check("쓰기 직전에 바뀌었으면 건드리지 않음", got is False and open(b.file).read() == b.text + "그 사이에 고침\n" and "next_sha" not in b.e() and b.e()["sha256"] == sha(b.text))

print("== restore·상한 되돌림 (R64·R68)")
b = Pro(); b.cmd("revert"); kept = "%s/skill-proposals-trash/%s/meeting-notes/SKILL.md" % (b.data, b.e()["stash"]); open(kept, "a").write("내 손\n")
check("restore: 사용자가 손댄 것은 거부(3)", b.cmd("restore") == 3 and not os.path.exists(b.file) and b.e()["status"] == "reverted")
import argparse
def make_here(b):
    with open(b.d + "/answer", "w") as f: f.write(SKILL)
    return L.cmd_make(argparse.Namespace(data=b.data, projects=b.projects, skills=b.skills, exclude=[], lang="ko", model="m", from_json=b.d + "/answer"))
real_install, real_cap = L.install, L.CAP_SKILLS
for why, fail_install, cap in (("설치 실패", True, 2), ("상한을 못 비움", False, 1)):
    b = Box(); fake(b, 2, good=True, created=NOW - 86400 * 5)
    if not fail_install:
        s = b.state(); s["skills"][1]["pinned"] = True; json.dump(s, open(b.data + "/state/maru-skills.json", "w"))
    seen = []
    def no(p, sdir, name, data):
        seen.append([e["status"] for e in L.read_state(sdir + "/maru-skills.json")["skills"]])
        return False, "x"
    L.CAP_SKILLS = cap
    if fail_install: L.install = no
    make_here(b)
    L.install, L.CAP_SKILLS = real_install, real_cap
    check("%s: 쉬게 한 것을 다시 켬" % why, [e["status"] for e in b.state()["skills"]] == ["trial", "trial"] and not b.installed()
          and "disable-model" not in open(b.skills + "/old-0/SKILL.md").read() and (not fail_install or "resting" in seen[0]))
b = Box(); fake(b, 2, good=True, created=NOW - 86400 * 5)
s = b.state(); s["skills"][0]["created"] -= 86400; bad = "머리말 없음"
open(b.skills + "/old-0/SKILL.md", "w").write(bad); s["skills"][0]["sha256"] = sha(bad); json.dump(s, open(b.data + "/state/maru-skills.json", "w"))
L.CAP_SKILLS = 2; make_here(b); L.CAP_SKILLS = real_cap
check("쉼 줄을 못 넣는 절차는 건너뛰고 다음 후보를 쉬게 함", b.installed() and [e["status"] for e in b.state()["skills"]][:2] == ["trial", "resting"])

print("== 앱 검사와 같은 표기")
for s, want in (("!`date`", True), ("```!", True), ("a !`x`", True), ("좋아! `ls`", False), ("`!`", False)):
    check("BANG_RE %r" % s, bool(maru_ui.BANG_RE.search(s)) == want)

print("test-skill-learn: %s" % ("OK (%d 항목)" % N if not FAIL else "FAIL %d / %d" % (FAIL, N)))
sys.exit(1 if FAIL else 0)
EOF
rc=$?
grep -q 'skill-learn.py" make .*--skills "\$SKILLS"' "$REPO/scripts/dream.sh" && bash -n "$REPO/scripts/dream.sh" || { echo "  FAIL dream.sh 가 make 를 부르지 않음"; rc=1; }
exit $rc
