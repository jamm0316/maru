#!/usr/bin/env python3
# @MX:NOTE install.sh·uninstall.sh 가 쓰는 사용자 설정 파일 편집기(훅, CLAUDE.md 블록, dock.json)
# @MX:SPEC docs/specs/cli-install.md
"""install.sh / uninstall.sh 가 쓰는 설정 편집기. 사용자 설정 파일을 최소한으로만 고친다.
사용: maru_config.py <명령> [옵션]   (모든 명령은 --dry-run 지원: 바꿀 내용만 출력)
  hook-add     --settings F --command CMD [--event E] [--matcher M] [--backup-dir D]   (E 기본 SessionEnd; SessionStart/Stop/PreCompact 등)
  theme-default --settings F --theme dark|light [--backup-dir D]   (settings.json 의 theme 키가 비어 있을 때만 적는다)
  hook-list    --file scripts/maru-hooks.json   (훅 정의 원본을 `이벤트:스크립트:matcher` 줄로 낸다)
  hook-remove  --settings F --match S [--event E] [--backup-dir D]
  claude-md    --file F --block-file B [--backup-dir D]       (maru 블록만 추가/교체. 블록 밖은 건드리지 않는다)
  claude-md-remove --file F [--backup-dir D]
  local-settings --file F --dir DIR
  local-settings-remove --file F --dir DIR   (우리가 넣은 항목만 제거, 비면 파일 삭제)
  dock-check   --file F --dir ROOT   예전에 설치한 cmux dock.json 이 maru 가 만든 것인지 판정(uninstall 정리용): missing / same / legacy / other
"""
import argparse, json, os, re, shutil, sys, time


def T(ko, en):
    """MARU_LANG=en 이면 영어 문구(install.sh/uninstall.sh 가 lib.sh 의 해석 결과를 내보낸다), 아니면 한국어."""
    return en if os.environ.get("MARU_LANG") == "en" else ko

BEGIN, END = "<!-- maru:begin -->", "<!-- maru:end -->"


def backup(path, bdir, dry):
    if not os.path.exists(path):
        return
    dest = os.path.join(bdir, f"{os.path.basename(path)}.bak-{time.strftime('%Y%m%d-%H%M%S')}")
    print(T(f"  백업: {dest}", f"  Backup: {dest}"))
    if not dry:
        os.makedirs(bdir, exist_ok=True)
        # 백업 파일도 새로 만든다: 미리 심어 둔 링크를 따라가 다른 곳에 쓰지 않는다
        try:
            os.unlink(dest)
        except FileNotFoundError:
            pass
        fd = os.open(dest,os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o600)
        with os.fdopen(fd, "wb") as out, open(path, "rb") as src:
            shutil.copyfileobj(src, out)
        shutil.copystat(path, dest)


def atomic_write(path, text):
    tmp = f"{path}.maru-tmp"
    mode = os.stat(path).st_mode & 0o777 if os.path.exists(path) else 0o600
    # 임시 파일은 늘 새로 만든다(O_EXCL|O_NOFOLLOW). 남은 것이 링크든 파일이든 링크 자체만 지우고 따라가지 않는다
    try:
        os.unlink(tmp)
    except FileNotFoundError:
        pass
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)
    os.chmod(tmp, mode)
    os.replace(tmp, path)


def load_json(path):
    raw = open(path, encoding="utf-8").read() if os.path.exists(path) else "{}"
    m = re.search(r'^( +|\t)"', raw, re.M)
    indent = m.group(1) if m else 2
    return json.loads(raw), indent, raw.endswith("\n")


def dump_json(d, indent, nl):
    return json.dumps(d, ensure_ascii=False, indent=indent) + ("\n" if nl else "")


def hook_cmds(group):
    return [h for h in group.get("hooks", []) if isinstance(h, dict)]


def strip_hooks(d, pred, event="SessionEnd"):
    """event 에서 pred(command)가 참인 훅만 제거. 제거 개수 반환."""
    groups = d.get("hooks", {}).get(event, [])
    removed, out = 0, []
    for g in groups:
        keep = [h for h in g.get("hooks", []) if not (isinstance(h, dict) and pred(h.get("command", "")))]
        removed += len(g.get("hooks", [])) - len(keep)
        if keep:
            g = dict(g); g["hooks"] = keep; out.append(g)
        elif not g.get("hooks"):
            out.append(g)  # 원래 비어 있던 그룹은 건드리지 않는다
    if removed:
        d["hooks"][event] = out
    return removed


def cmd_hook_add(a):
    d, ind, nl = load_json(a.settings)
    ev = a.event or "SessionEnd"
    # 멱등 기준 = 이벤트 + 명령. matcher 가 다르면 기존 항목을 새 matcher 로 교체한다(두 번째 항목을 만들지 않는다).
    same = [g for g in d.get("hooks", {}).get(ev, []) if isinstance(g, dict) and any(h.get("command") == a.command for h in hook_cmds(g))]
    if same and all(g.get("matcher") == a.matcher for g in same) and len(same) == 1 and len(hook_cmds(same[0])) == 1:
        print(T(f"  {ev} 훅: 이미 등록됨(변경 없음)", f"  {ev} hook: already registered (no change)")); return
    if same: strip_hooks(d, lambda c: c == a.command, ev)
    grp = {"hooks": [{"type": "command", "command": a.command}]}
    if a.matcher: grp = {"matcher": a.matcher, **grp}
    d.setdefault("hooks", {}).setdefault(ev, []).append(grp)
    print(T(f"  {ev} 훅 등록: {a.command}", f"  {ev} hook registered: {a.command}"))
    if a.dry_run: return
    backup(a.settings, a.backup_dir, False)
    atomic_write(a.settings, dump_json(d, ind, nl))


def cmd_hook_list(a):
    """훅 정의 원본(scripts/maru-hooks.json)을 한 줄에 하나씩 `이벤트:스크립트:matcher` 로 낸다. 모양이 틀리면 아무것도 내지 않고 1 로 끝난다."""
    import re
    try:
        with open(a.file, encoding="utf-8") as f:
            specs = json.load(f)["hooks"]
        rows = []
        for s in specs:
            ev, mt, sc = s["event"], s.get("matcher", ""), s["script"]
            if not (re.fullmatch(r"[A-Za-z]{1,40}", ev) and re.fullmatch(r"[A-Za-z0-9_|.*-]{0,60}", mt) and re.fullmatch(r"[a-z0-9-]{1,40}\.sh", sc)):
                raise ValueError(ev)
            rows.append(f"{ev}:{sc}:{mt}")
    except (OSError, ValueError, KeyError, TypeError):
        sys.exit(1)
    print("\n".join(rows))


def cmd_theme_default(a):
    """Claude Code 화면 테마(settings.json 의 theme 키)가 비어 있을 때만 기본값을 적는다. 이미 값이 있으면 건드리지 않는다.
    theme 만 문서(settings 참고 문서)에 근거가 있어 쓴다. 첫 실행 완료 같은 근거 없는 키는 쓰지 않는다."""
    if a.theme not in ("dark", "light"):
        print(T("  화면 테마: dark 나 light 만 쓸 수 있어요(변경 없음)", "  Screen theme: only dark or light is allowed (no change)")); return
    d, ind, nl = load_json(a.settings)
    if not isinstance(d, dict) or d.get("theme") not in (None, ""):
        print(T("  화면 테마(theme): 이미 정해져 있어요(변경 없음)", "  Screen theme (theme): already set (no change)")); return
    d["theme"] = a.theme
    print(T(f"  화면 테마(theme) 기본값: {a.theme}", f"  Screen theme (theme) default: {a.theme}"))
    if a.dry_run: return
    backup(a.settings, a.backup_dir, False)
    atomic_write(a.settings, dump_json(d, ind, nl))


def cmd_hook_remove(a):
    d, ind, nl = load_json(a.settings)
    ev = a.event or "SessionEnd"
    n = strip_hooks(d, lambda c: a.match in c, ev)
    if not n:
        print(T(f"  {ev} 훅: 해당 항목 없음", f"  {ev} hook: nothing to remove")); return
    print(T(f"  {ev} 훅 {n}개 제거", f"  {ev} hook: {n} removed"))
    if a.dry_run: return
    backup(a.settings, a.backup_dir, False)
    atomic_write(a.settings, dump_json(d, ind, nl))


def strip_block(text):
    pat = re.compile(re.escape(BEGIN) + r".*?" + re.escape(END) + r"\n?", re.S)
    return pat.sub("", text)


def cmd_claude_md(a):
    block = open(a.block_file, encoding="utf-8").read().strip("\n")
    old = open(a.file, encoding="utf-8").read() if os.path.exists(a.file) else ""
    text = strip_block(old)
    text = re.sub(r"\n{3,}", "\n\n", text).strip("\n")
    new = (text + "\n\n" if text else "") + block + "\n"
    if new == old:
        print(T("  ~/.claude/CLAUDE.md 블록: 이미 최신(변경 없음)", "  ~/.claude/CLAUDE.md block: already up to date (no change)")); return
    print(T("  ~/.claude/CLAUDE.md: maru 블록 추가/갱신", "  ~/.claude/CLAUDE.md: maru block added/updated"))
    if a.dry_run: return
    backup(a.file, a.backup_dir, False)
    os.makedirs(os.path.dirname(a.file), exist_ok=True)
    atomic_write(a.file, new)


def cmd_claude_md_remove(a):
    if not os.path.exists(a.file): print(T("  CLAUDE.md 없음", "  No CLAUDE.md")); return
    old = open(a.file, encoding="utf-8").read()
    if BEGIN not in old: print(T("  CLAUDE.md: maru 블록 없음", "  CLAUDE.md: no maru block")); return
    new = re.sub(r"\n{3,}", "\n\n", strip_block(old)).strip("\n")
    new = new + "\n" if new else ""
    print(T("  ~/.claude/CLAUDE.md: maru 블록 제거", "  ~/.claude/CLAUDE.md: maru block removed"))
    if a.dry_run: return
    backup(a.file, a.backup_dir, False)
    atomic_write(a.file, new)


def cmd_local_settings(a):
    d, ind, nl = load_json(a.file)
    dirs = d.setdefault("permissions", {}).setdefault("additionalDirectories", [])
    if a.dir in dirs:
        print(T("  .claude/settings.local.json: 이미 설정됨", "  .claude/settings.local.json: already set")); return
    dirs.append(a.dir)
    print(f"  .claude/settings.local.json: additionalDirectories += {a.dir}")
    if a.dry_run: return
    os.makedirs(os.path.dirname(a.file), exist_ok=True)
    atomic_write(a.file, dump_json(d, ind if os.path.exists(a.file) else 2, True))


def cmd_local_settings_remove(a):
    if not os.path.exists(a.file): print(T("  .claude/settings.local.json 없음", "  No .claude/settings.local.json")); return
    d, ind, nl = load_json(a.file)
    dirs = d.get("permissions", {}).get("additionalDirectories", [])
    if a.dir not in dirs: print(T("  .claude/settings.local.json: 우리가 넣은 항목 없음", "  .claude/settings.local.json: none of our entries")); return
    dirs.remove(a.dir)
    if not dirs: del d["permissions"]["additionalDirectories"]
    if not d["permissions"]: del d["permissions"]
    print(T(f"  .claude/settings.local.json: additionalDirectories 에서 {a.dir} 제거", f"  .claude/settings.local.json: removed {a.dir} from additionalDirectories") + (T("(파일이 비어 삭제)", " (file was empty, deleted)") if not d else ""))
    if a.dry_run: return
    if d: atomic_write(a.file, dump_json(d, ind, nl))
    else: os.remove(a.file)


DOCK_ID = "maru-ui"


def dock_obj(root):
    q = "'" + os.path.join(root, "bin", "maru").replace("'", "'\\''") + "'"   # 셸 단일따옴표 인용
    return {"controls": [{"id": DOCK_ID, "title": "maru", "command": q + " ui"}]}


def cmd_dock_check(a):
    # same: 지금 생성될 내용과 동일 / legacy: 수동 설치된 `"$HOME/maru/bin/maru" ui` 이고 그 경로가 이 저장소
    # (둘 다 "maru 가 만든 것") / other: 그 외(사용자 파일로 간주) / missing
    # 최종 파일이 심볼릭 링크(끊어진 것 포함)면 항상 other: 링크는 dotfiles 관리 대상이라 건드리지 않는다.
    # (설정 폴더 자체가 링크인 것은 허용)
    if os.path.islink(a.file):
        print("other"); return
    if not os.path.lexists(a.file):
        print("missing"); return
    try:
        with open(a.file, encoding="utf-8") as f: d = json.load(f)
    except Exception:
        print("other"); return
    if d == dock_obj(a.dir):
        print("same"); return
    try:
        c = d["controls"]
        legacy = (list(d) == ["controls"] and len(c) == 1 and c[0] == {"id": DOCK_ID, "title": "maru",
                  "command": '"$HOME/maru/bin/maru" ui'}
                  and os.path.realpath(os.path.join(os.environ["HOME"], "maru")) == os.path.realpath(a.dir))
    except Exception:
        legacy = False
    print("legacy" if legacy else "other")


p = argparse.ArgumentParser()
p.add_argument("cmd")
for o in ("settings", "command", "match", "file", "block-file", "dir", "backup-dir", "event", "matcher", "theme"):
    p.add_argument("--" + o)
p.add_argument("--dry-run", action="store_true")
a = p.parse_args()
{"hook-add": cmd_hook_add, "hook-list": cmd_hook_list, "theme-default": cmd_theme_default, "hook-remove": cmd_hook_remove, "claude-md": cmd_claude_md,
 "claude-md-remove": cmd_claude_md_remove, "local-settings": cmd_local_settings,
 "local-settings-remove": cmd_local_settings_remove,
 "dock-check": cmd_dock_check}[a.cmd](a)
