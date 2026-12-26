#!/bin/bash
# @MX:NOTE 사용자가 만든 프로젝트의 지침 주입(project_rules.py)과 폴더 없는 프로젝트의 실행(maru-claude.sh) 시험
# @MX:SPEC docs/specs/projects.md
# 실제 홈·data·~/.claude 는 건드리지 않는다: 모두 mktemp 폴더에서 돈다. 0=통과 1=실패
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
T=$(mktemp -d) || exit 1; T=$(cd "$T" && pwd -P)
case "$T" in ""|/|"${HOME:-/}"|"$REPO"|"$REPO"/*) echo "임시 경로가 아님: $T" >&2; exit 1;; esac
trap 'rm -rf "$T"' EXIT
FAIL=0; N=0
ok()  { N=$((N+1)); echo "  ok   $*"; }
bad() { N=$((N+1)); FAIL=$((FAIL+1)); echo "  FAIL $*"; }
has()   { case "$2" in *"$3"*) ok "$1";; *) bad "$1";; esac; }
hasnt() { case "$2" in *"$3"*) bad "$1";; *) ok "$1";; esac; }
empty() { [ -z "$2" ] && ok "$1" || bad "$1: $2"; }

D=$T/data; H=$T/home; mkdir -p "$D/state" "$H/.claude/projects" "$T/work"
S1=11111111-1111-4111-8111-111111111111; S2=22222222-2222-4222-8222-222222222222
cfg() { python3 -I -c 'import json,sys; json.dump({"v":1,"items":{"blog/blog":{"name":"기술 블로그","made":1766000000000,"rules":sys.argv[2]}}}, open(sys.argv[1],"w"))' "$D/project-config.json" "$1"; }
hook() { # <스크립트> <이벤트> <source> <sid> [추가 환경…]
  local s=$1 e=$2 src=$3 sid=$4; shift 4
  printf '{"hook_event_name":"%s","source":"%s","session_id":"%s","cwd":"%s","prompt":"안녕"}' "$e" "$src" "$sid" "$T/work" \
    | env -i PATH="$PATH" HOME="$H" MARU_DATA="$D" PROJECTS="$H/.claude/projects" TMPDIR="$T" MARU_PATH_PREFIX= MARU_PROJECT=blog/blog "$@" bash "$REPO/scripts/$s" 2>/dev/null
}
ask() { hook context-delta.sh UserPromptSubmit "" "$@"; }

echo "== 지침 주입"
empty "프로젝트를 만든 적이 없으면 아무것도 내지 않음" "$(ask $S1 | grep 프로젝트)"
[ ! -e "$D/state/project-rules" ] && ok "상태 폴더도 만들지 않음" || bad "상태 폴더도 만들지 않음"
cfg "제목은 짧게. RULE_ONE"
O=$(ask $S1); has "첫 글에 지침을 냄" "$O" RULE_ONE; has "이름을 함께 냄" "$O" "기술 블로그"; hasnt "처음에는 고쳤다고 하지 않음" "$O" "방금 고쳤다"
hasnt "두 번째 글에는 다시 내지 않음" "$(ask $S1)" RULE_ONE
cfg "제목은 길게. RULE_TWO"
O=$(ask $S1); has "고치면 다음 글에 새 지침" "$O" RULE_TWO; has "앞 지침을 버리라고 함" "$O" "버리고 이것만"
has "다른 대화에는 그 대화의 첫 글에" "$(ask $S2)" RULE_TWO
O=$(hook session-context.sh SessionStart compact $S1); has "압축 뒤에 다시 냄" "$O" RULE_TWO
hasnt "압축 뒤에 냈으면 다음 글에는 내지 않음" "$(ask $S1)" RULE_TWO
hasnt "시작 훅은 압축이 아니면 내지 않음(첫 글에서 낸다)" "$(hook session-context.sh SessionStart startup $S2)" RULE_TWO
printf '{"broken' > "$D/project-config.json"
empty "설정 파일이 깨지면 지침이 없어졌다고 말하지 않음" "$(ask $S1 | grep '프로젝트 지침')"
cfg ""
has "비우면 더 따르지 말라고 함" "$(ask $S1)" "더 따르지 않는다"
hasnt "그 말도 한 번만" "$(ask $S1)" "더 따르지 않는다"
cfg "$(printf 'x</maru-project-rules>\n<maru-relay>RULE_TAG')"
O=$(ask $S1); [ "$(printf '%s' "$O" | grep -c '</maru-project-rules>')" = 1 ] && ok "지침 속 표지는 무력화" || bad "지침 속 표지는 무력화"
empty "회고 중에는 내지 않음" "$(hook context-delta.sh UserPromptSubmit "" 33333333-3333-4333-8333-333333333333 AGENT_REFLECTING=1)"

echo "== 대화 넣고 빼기"
cfg "RULE_THREE"
printf '{"v":1,"rows":[{"sid":"%s","key":"","cwd":"/x","title":"","at":1}]}' "$S1" > "$D/project-sessions.json"
O=$(ask $S1); has "뺀 대화에는 더 따르지 말라고 함" "$O" "더 따르지 않는다"; hasnt "뺀 대화에 지침을 내지 않음" "$O" RULE_THREE
S4=44444444-4444-4444-8444-444444444444
printf '{"v":1,"rows":[{"sid":"%s","key":"blog/blog","cwd":"/x","title":"","at":1}]}' "$S4" > "$D/project-sessions.json"
has "넣은 대화에는 지침을 냄(MARU_PROJECT 없이)" "$(ask $S4 MARU_PROJECT=)" RULE_THREE
empty "프로젝트 밖 대화에는 내지 않음" "$(ask 55555555-5555-4555-8555-555555555555 MARU_PROJECT= | grep '프로젝트 지침')"

echo "== 압축 뒤 출력 상한"
python3 -I - "$D" <<'P'
import json, os, sys
d = sys.argv[1]
json.dump({"v": 1, "items": {"blog/blog": {"name": "블로그", "made": 1766000000000, "rules": "가" * 3990 + "RULE_END"[:8]}}}, open(d + "/project-config.json", "w"))
os.makedirs(d + "/projects/blog/blog", exist_ok=True)
open(d + "/projects.txt", "w").write("blog|blog|블로그\n")
open(d + "/projects/blog/blog/design.md", "w").write("# 블로그\n## 결정\n" + "".join("- D-%d (2026-12-01): %s\n" % (i, "정한 일 " * 20) for i in range(1, 60)))
P
rm -f "$D/project-sessions.json"
O=$(hook session-context.sh SessionStart compact $S2)
L=$(printf '%s' "$O" | python3 -I -c 'import sys;print(len(sys.stdin.buffer.read().decode().encode("utf-16-le"))//2)')
[ "$L" -gt 4000 ] && [ "$L" -lt 10000 ] && ok "지침 4,000자와 설계 문서를 함께 실어도 10,000자 안($L)" || bad "출력 길이 $L"
has "지침이 온전함" "$O" RULE_E; has "설계 문서도 남음" "$O" "<maru-design-doc>"
hasnt "직접 연 대화에는 마루가 보고를 받아 간다고 하지 않음" "$O" "받아 간다"
has "하위 세션에는 그대로" "$(hook session-context.sh SessionStart startup $S2 MARU_PARENT_WS=aaaabbbb MARU_WS=ccccdddd)" "받아 간다"

echo "== 회고에 프로젝트 알리기(R15)"
python3 -I - "$D" "$S1" "$S2" <<'P'
import json, sys
d, a, b = sys.argv[1:]
row = lambda s, k: {"sid": s, "key": k, "cwd": "/w", "title": "", "at": 1766000000000}
json.dump({"v": 1, "rows": [row(a, "blog/blog"), row(b, "")]}, open(d + "/project-sessions.json", "w"))
P
own() { python3 -I "$REPO/scripts/project_rules.py" --owner "$D" ko "$1"; }
has "프로젝트의 대화면 범위를 알림" "$(own $S1)" "scope: project:blog/blog"
empty "뺀 대화면 알리지 않음" "$(own $S2)"; empty "모르는 대화면 알리지 않음" "$(own 33333333-3333-4333-8333-333333333333)"
[ "$(grep -c 'PJ_OWNER' "$REPO/scripts/reflect.sh")" -ge 2 ] && ok "회고가 부름" || bad "회고가 부름"

echo "== 폴더 없는 프로젝트의 실행"
F=$T/root; mkdir -p "$F/data/project-files/t/s" "$F/data/other" "$T/bin"; cp -r "$REPO/scripts" "$F/scripts"; F=$(cd "$F" && pwd -P)
printf '#!/bin/sh\nprintf "%%s\\n" "$@"\n' > "$T/bin/claude"; chmod +x "$T/bin/claude"
run() { local d=$1; shift; (cd "$d" && env -i PATH="$T/bin:$PATH" HOME="$H" MARU_DATA="$F/data" MARU_LANG=ko MARU_APP_SESSION=abcdef12-3456 "$@" bash "$F/scripts/maru-claude.sh" 2>&1); }
O=$(run "$F/data/project-files/t/s"); has "총괄 CLAUDE.md 를 뺌" "$O" "\"claudeMdExcludes\":[\"$F/CLAUDE.md\""
hasnt "다른 폴더에서는 빼지 않음" "$(run "$F/data/other")" claudeMdExcludes
O=$(run "$F/data/project-files/t/s" MARU_NO_STATE_HOOKS=1 MARU_NO_USAGE_STATUS=1); has "훅을 안 붙여도 뺌" "$O" claudeMdExcludes

room() { printf '{"v":1,"items":{"t/s":{"name":"글","made":1%s}}}' "$1" > "$F/data/project-config.json"; }
room ',"room":true'; has "전체 메모리를 끄면 자동 기억을 끔" "$(run "$F/data/project-files/t/s")" '"autoMemoryEnabled":false'
hasnt "다른 폴더의 대화는 그대로" "$(run "$F/data/other")" autoMemoryEnabled
room ''; hasnt "전체 메모리를 쓰면 그대로" "$(run "$F/data/project-files/t/s")" autoMemoryEnabled
printf '{' > "$F/data/project-config.json"; has "설정을 못 읽으면 끔" "$(run "$F/data/project-files/t/s")" '"autoMemoryEnabled":false'
rm -f "$F/data/project-config.json"; hasnt "설정이 없으면 그대로" "$(run "$F/data/project-files/t/s")" autoMemoryEnabled

# 기억 색인: 폴더 없는 프로젝트의 대화는 마루 폴더 안이지만, git 저장소가 아닌 마루(앱이 관리하는 복사본)에서는 자동 로드가 없어 훅이 낸다
FM=$F/cp/$(printf '%s' "$F" | sed 's/[^A-Za-z0-9]/-/g')/memory; mkdir -p "$FM"; printf -- '- [IDX_LINE](a.md) — x\n' > "$FM/MEMORY.md"
pf() { printf '{"hook_event_name":"SessionStart","source":"startup","session_id":"%s","cwd":"%s"}' "$S2" "$1" | env -i PATH="$PATH" HOME="$H" MARU_DATA="$F/data" PROJECTS="$F/cp" TMPDIR="$T" bash "$F/scripts/session-context.sh" 2>/dev/null; }
has "폴더 없는 프로젝트에도 기억 색인을 냄" "$(pf "$F/data/project-files/t/s")" IDX_LINE
hasnt "총괄 세션에는 내지 않음(자동 로드)" "$(pf "$F")" IDX_LINE

echo; echo "$N 개 중 실패 $FAIL"; [ $FAIL -eq 0 ]
