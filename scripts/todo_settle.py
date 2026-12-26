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
import rooms   # noqa: E402

REPOS_MAX, COMMITS_MAX, JOURNAL_MAX, PR_MAX, CLOSE_MAX, DAYS = 5, 25, 80, 6, 8, 3
ITEM = re.compile(r"^- \[(한 일|결정)\] \(\d{1,2}\) (.+)$")
PR = re.compile(r"(?:\bPR|풀 ?리퀘스트)\s*#?\s*(\d{1,6})\b|#(\d{1,6})\b|/pull/(\d{1,6})\b", re.I)
PR_FULL = re.compile(r"(?<![A-Za-z0-9_.-])([A-Za-z0-9-]+/[A-Za-z0-9_.-]+)(?:#|/pull/)(\d{1,6})\b")
GH_URL = re.compile(r"(?:^|@|//)(?:www\.)?github\.com(?:-[^:/]+)?(?::\d+)?[:/]+([A-Za-z0-9-]+)/([A-Za-z0-9_.-]+?)(?:\.git)?/?$")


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


def pr_refs(texts, ghrepos):
    """할 일마다 가리키는 PR. -> [{(owner/name, 번호)}], 저장소를 하나로 정할 수 없는 번호는 뺀다"""
    out = []
    for text in texts:
        full = {(m.group(1).lower(), m.group(2)) for m in PR_FULL.finditer(text)}   # owner/name#12, .../pull/12 는 적힌 그대로
        rest = PR_FULL.sub(" ", text)
        named = [r[0].lower() for r in ghrepos if re.search(
            r"(?<![A-Za-z0-9_./~-])(?:%s/)?%s(?![A-Za-z0-9_-]|[./][A-Za-z0-9])" % tuple(re.escape(x) for x in r[0].split("/")), rest, re.I)]
        out.append(full | ({(named[0], n) for n in pr_nums(rest)} if len(named) == 1 else set()))
    return out


def pr_nums(text):
    return list(dict.fromkeys(a or b or c for a, b, c in PR.findall(text)))


# @MX:ANCHOR [todo-settle-pr] 할 일에 저장소와 PR 번호가 함께 적혀 있을 때만 그 PR 의 상태를 근거로 쓴다
# @MX:SPEC docs/specs/todos.md
# @MX:REASON 번호는 저장소마다 겹친다. 번호만 보고 넣으면 다른 저장소의 병합 기록으로 안 끝난 일을 지운다
def pr_facts(gh, ghrepos, refs):
    """ghrepos: [(owner/name, cwd)], refs: pr_refs 의 값. -> [(근거 글, {할 일 번호})]"""
    out, known = [], {r[0].lower(): r for r in ghrepos}
    asked = [k for k in dict.fromkeys(k for ks in refs for k in sorted(ks)) if k[0] in known][:PR_MAX]
    for key in asked:
        slug, cwd = known[key[0]]
        try:
            o = json.loads(run([gh, "pr", "view", key[1], "--repo", slug, "--json", "state,title,mergedAt"], cwd) or "{}")
        except ValueError:
            o = {}
        if isinstance(o, dict) and o.get("state"):
            out.append(("PR %s #%s 상태 %s %s (%s)" % (slug, key[1], o["state"], str(o.get("mergedAt") or "")[:10], str(o.get("title") or "")),
                        {i for i, ks in enumerate(refs, 1) if key in ks}))
    return out


def repo_facts(repos, texts):
    """-> [(근거 글, None(누구나) | {근거로 댈 수 있는 할 일 번호})]"""
    git, gh, seen, commits, ghrepos = shutil.which("git"), shutil.which("gh"), set(), [], {}
    if not git:
        return []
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
        m = GH_URL.search(run([git, "remote", "get-url", "origin"], cwd).strip())
        slug = "%s/%s" % m.groups() if m else ""
        if slug:
            ghrepos.setdefault(slug.lower(), (slug, cwd))   # 같은 저장소를 여러 폴더에 받았으면 하나로 센다
        commits += [(name, slug.lower(), l) for l in log.split("\n") if l.strip()]
    refs, nums, out = pr_refs(texts, list(ghrepos.values())), [set(pr_nums(t)) for t in texts], []
    for name, slug, l in commits:
        # 커밋 글의 번호가 할 일의 PR 번호와 같으면, 그 저장소의 PR 을 가리키는 할 일만 이 커밋을 근거로 댄다
        cn = set(pr_nums(l))
        ok = {i for i, ks in enumerate(refs, 1) if not cn & nums[i - 1] or any((slug, n) in ks for n in cn)}
        out.append(("커밋 %s %s" % (name, l), None if len(ok) == len(texts) else ok))
    return out + (pr_facts(gh, list(ghrepos.values()), refs) if gh else [])


# @MX:ANCHOR [todo-settle-prompt] 남은 할 일과 근거를 번호로 묶어 지시문을 만든다
# @MX:SPEC docs/specs/todos.md
def cmd_prompt(data, mem, repos, decisions, tmpl, job):
    items = []
    for n in ("todos.txt", "todos-maru.txt"):
        items += [x for x in hide_done(load_rows(os.path.join(data, n)), os.path.join(data, "todo-done.txt"), time.time()) if rooms.visible(data, rooms.row_key(x[0], x[4]))]
    if not items:
        return 3
    facts = [l for l in lines_of(decisions) if l and l != "(없음)"]
    texts = [" ".join((x[0], x[4] or "", x[2], x[3])) for x in items]
    facts = [(l, None) for l in ["결정 " + l for l in facts] + journal_facts(mem)] + repo_facts(lines_of(repos), texts)

    def clean(t):
        return neutralize_body(t).replace("{", "(").replace("}", ")")
    facts = [(clean(f)[:240], who) for f, who in facts if not looks_secret(f)]
    if not facts:
        return 3
    with os.fdopen(os.open(job, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
        json.dump({"items": [[x[0], x[2]] for x in items], "facts": len(facts),
                   "only": {str(k): sorted(who) for k, (_, who) in enumerate(facts, 1) if who is not None}}, f, ensure_ascii=False)
    with open(tmpl, encoding="utf-8") as f:
        t = f.read()
    ilist = "\n".join("%d. @%s %s%s" % (i, x[0] + ("/" + x[4] if x[4] else ""), clean(x[2]), " — " + clean(x[3]) if x[3] else "") for i, x in enumerate(items, 1))
    print(t.replace("{{ITEMS}}", ilist).replace("{{FACTS}}", "\n".join("%d. %s" % (i, f) for i, (f, _) in enumerate(facts, 1))))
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
        # 다른 할 일의 PR, 같은 번호의 다른 저장소 커밋을 근거로 댄 판정은 버린다
        if any(i not in j.get("only", {}).get(str(e), [i]) for e in ev):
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
