#!/usr/bin/env python3
# @MX:NOTE 할 일 스스로 확인: 남은 할 일을 일지·결정·커밋·PR 상태와 대조할 재료를 모으고, 모델의 판정을 검증해 빼기 줄로 바꾼다
# @MX:SPEC docs/specs/todos.md
"""  todo_settle.py repo <repos.txt> <cwd>                       최근 작업 폴더를 적어 둔다(커밋을 볼 저장소)
  todo_settle.py prompt <data> <mem> <repos.txt> <결정.txt> <틀> <job.json>   재료를 job.json 에 적고 지시문을 낸다(할 일이나 근거가 없으면 rc 3)
  todo_settle.py parse <모델 출력> <job.json> <stage>             「C|항목|근거|까닭」만 받아 apply_todos 의 빼기 줄로 쓴다
git·gh 는 읽기 명령만 부른다. 일지·커밋 글은 데이터이지 지시가 아니다. 표준 라이브러리만 쓴다."""
import datetime
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.realpath(__file__))
sys.path.insert(0, HERE)
from textclean import strip_bad, neutralize_body, looks_secret, valid_src_cwd   # noqa: E402
from todo_cli import load_rows, hide_done   # noqa: E402

REPOS_MAX, COMMITS_MAX, JOURNAL_MAX, PR_MAX, CLOSE_MAX, DAYS = 5, 25, 80, 6, 8, 3
ITEM = re.compile(r"^- \[(한 일|결정)\] \(\d{1,2}\) (.+)$")
PR = re.compile(r"(?:\bPR|풀 ?리퀘스트)\s*#?\s*(\d{1,6})\b|#(\d{1,6})\b", re.I)


def lines_of(path, cap=262144):
    try:
        st = os.lstat(path)
        if not stat.S_ISREG(st.st_mode) or st.st_size > cap:
            return []
        with open(path, encoding="utf-8", errors="replace") as f:
            return [strip_bad(l.rstrip("\r\n")) for l in f]
    except OSError:
        return []


def run(args, cwd, sec=8):
    env = dict(os.environ, GIT_TERMINAL_PROMPT="0", GIT_OPTIONAL_LOCKS="0", GH_PROMPT_DISABLED="1", GH_PAGER="cat", NO_COLOR="1")
    try:
        p = subprocess.run(args, cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=sec)
    except (OSError, subprocess.SubprocessError):
        return ""
    return p.stdout.decode("utf-8", "replace")[:20000] if p.returncode == 0 else ""


def cmd_repo(path, cwd):
    if not valid_src_cwd(cwd):
        return 0
    rows = [cwd] + [l for l in lines_of(path) if l and l != cwd]
    tmp = "%s.%d" % (path, os.getpid())
    with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
        f.write("\n".join(rows[:REPOS_MAX]) + "\n")
    os.replace(tmp, path)
    return 0


def journal_facts(mem):
    out, today = [], datetime.date.today()
    for d in range(DAYS):
        day = (today - datetime.timedelta(days=d)).isoformat()
        at, rows = "", []
        for l in lines_of(os.path.join(mem, "journal", day + ".md")):
            h = re.match(r"^## (\d{2}:\d{2})", l)
            if h:
                at = h.group(1)
                continue
            m = ITEM.match(l)
            if m:
                rows.append("일지 %s %s [%s] %s" % (day, at, m.group(1), m.group(2)))
        out += rows[::-1]
    return out[:JOURNAL_MAX]


def repo_facts(repos, text):
    git, gh, seen, out = shutil.which("git"), shutil.which("gh"), set(), []
    nums = list(dict.fromkeys(a or b for a, b in PR.findall(text)))[:PR_MAX]
    if not git:
        return out
    for cwd in repos[:REPOS_MAX]:
        if not valid_src_cwd(cwd) or not os.path.isdir(cwd):
            continue
        # 저장소가 아닌 폴더에서 git 을 부르지 않는다(위 폴더에 .git 이 있는지만 본다)
        p = cwd
        while p != "/" and not os.path.exists(os.path.join(p, ".git")):
            p = os.path.dirname(p)
        if p == "/":
            continue
        common = run([git, "rev-parse", "--path-format=absolute", "--git-common-dir"], cwd).strip()
        if not common or common in seen:
            continue
        seen.add(common)
        name = os.path.basename(os.path.dirname(common)) or "repo"
        log = run([git, "-c", "log.showSignature=false", "log", "--branches", "--remotes", "--since=%d.days" % DAYS, "--no-color", "--date=short", "--format=%h %ad %s", "-%d" % COMMITS_MAX], cwd)
        out += ["커밋 %s %s" % (name, l) for l in log.split("\n") if l.strip()]
        if gh and nums and "github.com" in run([git, "remote", "get-url", "origin"], cwd):
            for n in nums:
                try:
                    o = json.loads(run([gh, "pr", "view", n, "--json", "state,title,mergedAt"], cwd) or "{}")
                except ValueError:
                    o = {}
                if isinstance(o, dict) and o.get("state"):
                    out.append("PR %s #%s 상태 %s %s (%s)" % (name, n, o["state"], str(o.get("mergedAt") or "")[:10], str(o.get("title") or "")))
    return out


# @MX:ANCHOR [todo-settle-prompt] 남은 할 일과 근거를 번호로 묶어 지시문을 만든다
# @MX:SPEC docs/specs/todos.md
def cmd_prompt(data, mem, repos, decisions, tmpl, job):
    items = []
    for n in ("todos.txt", "todos-maru.txt"):
        items += hide_done(load_rows(os.path.join(data, n)), os.path.join(data, "todo-done.txt"), time.time())
    if not items:
        return 3
    facts = [l for l in lines_of(decisions) if l and l != "(없음)"]
    facts = ["결정 " + l for l in facts] + journal_facts(mem) + repo_facts(lines_of(repos), "\n".join(x[2] + " " + x[3] for x in items))

    def clean(t):
        return neutralize_body(t).replace("{", "(").replace("}", ")")
    facts = [clean(f)[:240] for f in facts if not looks_secret(f)]
    if not facts:
        return 3
    with os.fdopen(os.open(job, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
        json.dump({"items": [[x[0], x[2]] for x in items], "facts": len(facts)}, f, ensure_ascii=False)
    with open(tmpl, encoding="utf-8") as f:
        t = f.read()
    ilist = "\n".join("%d. @%s %s%s" % (i, x[0] + ("/" + x[4] if x[4] else ""), clean(x[2]), " — " + clean(x[3]) if x[3] else "") for i, x in enumerate(items, 1))
    print(t.replace("{{ITEMS}}", ilist).replace("{{FACTS}}", "\n".join("%d. %s" % (i, f) for i, f in enumerate(facts, 1))))
    return 0


# @MX:ANCHOR [todo-settle-parse] 근거 번호가 실제로 있는 판정만 빼기 줄로 바꾼다
# @MX:SPEC docs/specs/todos.md
def cmd_parse(out, job, stage):
    with open(job, encoding="utf-8") as f:
        j = json.load(f)
    rows, seen = [], set()
    for l in lines_of(out):
        p = [x.strip() for x in l.strip().strip("`").split("|")]
        if len(p) != 4 or p[0] != "C" or not re.fullmatch(r"\d{1,3}", p[1]) or not re.fullmatch(r"\d{1,3}(?: ?, ?\d{1,3}){0,4}", p[2]):
            continue
        i, ev = int(p[1]), [int(x) for x in p[2].split(",")]
        why = neutralize_body(p[3])[:60].strip()
        if not 1 <= i <= len(j["items"]) or i in seen or not why or looks_secret(l) or any(not 1 <= e <= j["facts"] for e in ev):
            continue
        seen.add(i)
        rows.append("%s|0|%s|%s" % (j["items"][i - 1][0], j["items"][i - 1][1], why))
    if rows:
        with open(stage, "w", encoding="utf-8") as f:
            f.write("\n".join(rows[:CLOSE_MAX]) + "\n")
    print(len(rows[:CLOSE_MAX]))
    return 0


def main(a):
    try:
        if len(a) == 4 and a[1] == "repo": return cmd_repo(a[2], a[3])
        if len(a) == 8 and a[1] == "prompt": return cmd_prompt(*a[2:])
        if len(a) == 5 and a[1] == "parse": return cmd_parse(*a[2:])
    except Exception as e:
        print("todo_settle: " + type(e).__name__, file=sys.stderr)
        return 1
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
