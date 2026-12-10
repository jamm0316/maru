#!/bin/bash
# @MX:NOTE 4단계(CLAUDE.md 네 절을 단서 주입으로) 회귀 시험
# @MX:SPEC docs/specs/memory-loop.md
# 시험: prompts/sections 파일 형식·CLAUDE.md 요지, ctxdelta.py(UserPromptSubmit)와 actcue.py(PreToolUse)의 절 주입(단서별·한 번만·상한·보류·
#       SessionStart 초기화·마루 폴더 밖 무주입·영어·심볼릭 링크 거부), recall.py 의 직전 글 섞기(짧은 글, 맞장구 제외), 배포 경로.
# 실제 홈·기억 폴더·data/ 는 건드리지 않는다: 모든 파일은 mktemp 폴더에 만들고 임시 경로가 아니면 종료한다. 0=통과 1=실패.
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
REAL_HOME=${HOME:-}
T=$(mktemp -d 2>/dev/null) || { echo "mktemp 실패" >&2; exit 1; }
T=$(cd "$T" && pwd -P)
case "$T" in ""|/|"$REAL_HOME"|"$REAL_HOME"/*|"$REPO"|"$REPO"/*) echo "임시 경로가 아님: $T — 종료" >&2; exit 1;; esac
trap 'case "$T" in /*/*) rm -rf "$T";; esac' EXIT
FAIL=0; N=0
ok()  { N=$((N+1)); echo "  ok   $*"; }
bad() { N=$((N+1)); FAIL=$((FAIL+1)); echo "  FAIL $*"; }
check() { local name=$1; shift; if "$@"; then ok "$name"; else bad "$name"; fi; }
has() { case "$1" in *"$2"*) return 0;; *) return 1;; esac; }
hasnt() { case "$1" in *"$2"*) return 1;; *) return 0;; esac; }
PY=""
for d in /Library/Developer/CommandLineTools/usr/bin /opt/homebrew/bin /usr/local/bin; do
  [ -x "$d/python3" ] && "$d/python3" -c 'pass' >/dev/null 2>&1 </dev/null && { PY=$d/python3; break; }
done
[ -n "$PY" ] || { echo "python3 를 찾지 못함" >&2; exit 1; }
JQ_DIR=$(dirname "$(command -v jq 2>/dev/null || echo /usr/bin/jq)")
bash -n "$0" || exit 1

MH=$T/mhome            # 가짜 마루 폴더
DATA=$T/data
MEM=$T/mem
mkdir -p "$MH/prompts" "$DATA/state" "$MEM" "$T/elsewhere" "$T/good"
cp -R "$REPO/prompts/sections" "$MH/prompts/sections"
printf '%s\n' '#!/bin/sh' "exec \"$PY\" \"\$@\"" > "$T/good/python3"; chmod +x "$T/good/python3"
SEC=$REPO/prompts/sections

# 훅 입력: <세션> <이벤트> <글> <cwd>
UP() { "$PY" -I -c 'import json,sys; print(json.dumps({"session_id":sys.argv[1],"hook_event_name":sys.argv[2],"prompt":sys.argv[3],"cwd":sys.argv[4],"transcript_path":""}))' "$@"; }
CD() { # <입력 JSON> [언어] — ctxdelta.py 를 돌려 stdout 만 낸다
  printf '%s' "$1" | "$PY" -I "$REPO/scripts/ctxdelta.py" delta "$MEM" "$MH" "$DATA" "${2:-ko}" "" 2>/dev/null
}
PT() { "$PY" -I -c 'import json,sys; print(json.dumps({"session_id":sys.argv[1],"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":sys.argv[2]},"cwd":sys.argv[3]}))' "$@"; }
AC() { # <입력 JSON> — act-cue.sh 를 돌려 stdout 만 낸다
  printf '%s' "$1" | env -i HOME="$T/home" PATH="/usr/bin:/bin:/usr/sbin:/sbin:$JQ_DIR" MARU_PATH_PREFIX= MARU_TOOL_DIRS="$T/good" MARU_DATA="$DATA" MEM="$MEM" MARU_HOME="$MH" \
    TMPDIR="$T" bash "$REPO/scripts/act-cue.sh" 2>/dev/null
}
CH() { "$PY" -I -c 'import sys; print(len(sys.stdin.buffer.read().decode("utf-8", "replace")))'; }   # 글자 수(로캘과 상관없이)
tag_of() { printf '%s' "$1" | grep -o 'maru-section name="[a-z-]*"' | sed 's/.*name="//;s/"//' | tr '\n' ' '; }

echo "== 구문"
check "bash -n act-cue.sh" bash -n "$REPO/scripts/act-cue.sh"
check "py_compile sections·actcue·ctxdelta·recall" "$PY" -I -c 'import ast,sys
for p in sys.argv[1:]: ast.parse(open(p).read())' "$REPO/scripts/sections.py" "$REPO/scripts/actcue.py" "$REPO/scripts/ctxdelta.py" "$REPO/scripts/recall.py"

echo "== 절 파일과 CLAUDE.md"
for s in squads child-sessions code-work learning-loop; do
  for ext in md en.md; do
    f=$SEC/$s.$ext
    check "$s.$ext: 머리말(title·cues)과 ## 제목" sh -c 'head -1 "$1" | grep -qx -- "---" && grep -q "^title: ." "$1" && grep -q "^cues: ." "$1" && grep -q "^## " "$1"' _ "$f"
  done
done
check "CLAUDE.md 에 네 절의 제목이 남아 있다(다른 절이 이름으로 가리킨다)" sh -c 'for h in "## 스쿼드" "## 프로젝트 하위 세션과 설계 문서" "## 코드 작업" "## 학습 루프"; do grep -qx -- "$h" "$1/CLAUDE.md" || exit 1; done' _ "$REPO"
check "CLAUDE.en.md 에 네 절의 제목이 남아 있다" sh -c 'for h in "## Squads" "## Child sessions and design docs" "## Code work" "## Learning loop"; do grep -qx -- "$h" "$1/CLAUDE.en.md" || exit 1; done' _ "$REPO"
check "CLAUDE.md 의 네 절은 요지와 안내만(본문 문구가 파일로 옮겨짐)" sh -c '! grep -q "워크트리 경로를 따로 주지 않아도" "$1/CLAUDE.md" && grep -q "워크트리 경로를 따로 주지 않아도" "$1/prompts/sections/squads.md" && ! grep -q "병렬로 나누는 조건" "$1/CLAUDE.md" && grep -q "병렬로 나누는 조건" "$1/prompts/sections/code-work.md"' _ "$REPO"
check "CLAUDE.en.md 도 같다" sh -c '! grep -q "Conditions for splitting in parallel" "$1/CLAUDE.en.md" && grep -q "Conditions for splitting in parallel" "$1/prompts/sections/code-work.en.md"' _ "$REPO"
check "절마다 CLAUDE.md 에 파일 경로 안내가 있다" sh -c 'for s in squads child-sessions code-work learning-loop; do grep -q "prompts/sections/$s.md" "$1/CLAUDE.md" && grep -q "prompts/sections/$s.en.md" "$1/CLAUDE.en.md" || exit 1; done' _ "$REPO"
check "안전 규칙이 CLAUDE.md 에 상시로 남는다(확인이 필요한 행동·기억 사용·위임 원칙·정체성)" sh -c 'for h in "## 확인이 필요한 행동" "## 맥을 다루는 수단의 우선순위" "## 정체성" "## 기억 사용" "## 위임 원칙"; do grep -qx -- "$h" "$1/CLAUDE.md" || exit 1; done' _ "$REPO"
check "요지에 승인·미검증 데이터·push 금지의 핵심이 남는다" sh -c 'grep -q "명시적으로 승인한 뒤에만" "$1/CLAUDE.md" && grep -q "미검증 데이터" "$1/CLAUDE.md" && grep -q "병합, push, PR 생성, 워크트리 삭제는 하지 않고" "$1/CLAUDE.md"' _ "$REPO"
check "추적 파일에 개인 절대 경로가 없다" sh -c '! grep -rIl "/Us""ers/" "$1/prompts/sections" "$1/scripts/sections.py" "$1/scripts/test-sections.sh" | grep -q .' _ "$REPO"
check "절 파일 하나가 절 상한(9,000자) 안이다" sh -c 'for f in "$1"/prompts/sections/*.md; do [ "$("$3" -I -c "import sys; print(len(open(sys.argv[1], encoding=\"utf-8\").read()))" "$f")" -le "$2" ] || exit 1; done' _ "$REPO" 9000 "$PY"

echo "== UserPromptSubmit: 단서별 절 주입"
S1=sec-a1
o=$(CD "$(UP $S1 SessionStart "" "$MH")")                   # 기준선
check "SessionStart 는 절을 내지 않는다" [ -z "$o" ]
o=$(CD "$(UP $S1 UserPromptSubmit "이 프로젝트 하위 세션으로 열어 줘" "$MH")")
check "「하위 세션」→ child-sessions 절 전체" sh -c 'printf %s "$1" | grep -q "maru-section name=\"child-sessions\"" && printf %s "$1" | grep -q "maru decide" && printf %s "$1" | grep -q "아직 골격"' _ "$o"
check "머리에 CLAUDE.md 절의 자세한 규칙이라는 표지" has "$o" "CLAUDE.md 「프로젝트 하위 세션과 설계 문서」 절의 자세한 규칙"
check "다른 절은 같이 나오지 않는다" hasnt "$(tag_of "$o")" "code-work"
o=$(CD "$(UP $S1 UserPromptSubmit "하위 세션 하나 더 열자" "$MH")")
check "같은 세션에서 같은 절은 한 번만" [ -z "$o" ]
o=$(CD "$(UP $S1 UserPromptSubmit "워크트리 만들어서 구현해 줘" "$MH")")
check "「워크트리」→ code-work 절" sh -c 'printf %s "$1" | grep -q "maru-section name=\"code-work\"" && printf %s "$1" | grep -q "git -C <저장소> worktree add"' _ "$o"
o=$(CD "$(UP $S1 UserPromptSubmit "스쿼드를 하나 만들어 줘" "$MH")")
check "「스쿼드」→ squads 절" has "$(tag_of "$o")" "squads"
o=$(CD "$(UP $S1 UserPromptSubmit "회고가 어떻게 도는지 알려줘" "$MH")")
check "「회고」→ learning-loop 절" has "$(tag_of "$o")" "learning-loop"
o=$(CD "$(UP sec-b2 UserPromptSubmit "점심 뭐 먹지" "$MH")")
check "단서가 없으면 0바이트" [ -z "$o" ]
o=$(CD "$(UP sec-b3 UserPromptSubmit "하위 세션 열어 줘" "$T/elsewhere")")
check "마루 폴더 밖 세션에는 넣지 않는다" [ -z "$o" ]
o=$(CD "$(UP sec-b4 UserPromptSubmit "MAru OPEN 으로 maru Open 하자 Worktree" "$MH")")
check "대소문자를 가리지 않는다" sh -c 'printf %s "$1" | grep -q "child-sessions" && printf %s "$1" | grep -q "code-work"' _ "$o"
o=$(CD "$(UP "bad id!" UserPromptSubmit "하위 세션" "$MH")")
check "세션 번호가 이상하면 아무것도 내지 않는다" [ -z "$o" ]

echo "== 상한·보류·초기화"
o=$(CD "$(UP sec-c1 UserPromptSubmit "하위 세션과 스쿼드와 워크트리와 회고" "$MH")")
LEN=$(printf %s "$o" | CH)
check "한국어 네 절이 모두 단서면 한 번에 8,000자 안에서 나눠 나온다(길이 $LEN)" [ "$LEN" -le 8300 ] && [ "$LEN" -gt 1000 ]
o2=$(CD "$(UP sec-c1 UserPromptSubmit "점심 뭐 먹지" "$MH")")
rest=$(tag_of "$o2")
first=$(tag_of "$o")
check "못 넣은 절은 보류했다가 다음 호출에 단서 없이 나온다 (첫 번 [$first] 다음 [$rest])" sh -c 'n=0; for s in squads child-sessions code-work learning-loop; do case "$1 $2" in *"$s"*) n=$((n+1));; esac; done; [ "$n" = 4 ]' _ "$first" "$rest"
o3=$(CD "$(UP sec-c1 UserPromptSubmit "점심 뭐 먹지" "$MH")")
check "다 나온 뒤에는 0바이트" [ -z "$o3" ]
o=$(CD "$(UP sec-c1 SessionStart "" "$MH")")
o=$(CD "$(UP sec-c1 UserPromptSubmit "스쿼드" "$MH")")
check "SessionStart(압축·재개)가 기록을 지워 같은 절이 다시 나온다" has "$o" 'name="squads"'
o=$(CD "$(UP sec-c2 UserPromptSubmit "child session and worktree" "$MH" )" en)
check "영어: .en.md 절이 나온다" sh -c 'printf %s "$1" | grep -q "Child sessions and design docs" && ! printf %s "$1" | grep -q "프로젝트 하위 세션과 설계 문서"' _ "$o"
EN_LEN=$(printf %s "$o" | CH)
check "영어 두 절이 겹쳐도 한 번에 8,000자 안팎(길이 $EN_LEN)" [ "$EN_LEN" -le 8300 ]
o=$(CD "$(UP sec-c2 UserPromptSubmit "다음 말" "$MH")" en)
check "영어도 보류한 절이 다음 호출에 나온다" has "$o" "maru-section"

echo "== 보안"
mkdir -p "$T/mh2/prompts/sections" "$T/outside"
printf -- '---\ntitle: x\ncues: 비밀단서\n---\n## 바깥\n바깥 파일 내용\n' > "$T/outside/leak.md"
ln -s "$T/outside/leak.md" "$T/mh2/prompts/sections/leak.md"
printf -- '---\ntitle: 정상\ncues: 정상단서\n---\n## 정상\n정상 본문\n' > "$T/mh2/prompts/sections/ok.md"
o=$(printf '%s' "$(UP sec-d1 UserPromptSubmit "비밀단서 정상단서" "$T/mh2")" | "$PY" -I "$REPO/scripts/ctxdelta.py" delta "$MEM" "$T/mh2" "$DATA" ko "" 2>/dev/null)
check "심볼릭 링크 절 파일은 읽지 않고 정상 파일만 나온다" sh -c 'printf %s "$1" | grep -q "정상 본문" && ! printf %s "$1" | grep -q "바깥 파일 내용"' _ "$o"
printf -- '---\ntitle: 머리없음\n---\n## 단서 없음\n본문\n' > "$T/mh2/prompts/sections/nocue.md"
printf '이상한 파일\n' > "$T/mh2/prompts/sections/junk.md"
o=$(printf '%s' "$(UP sec-d2 UserPromptSubmit "정상단서" "$T/mh2")" | "$PY" -I "$REPO/scripts/ctxdelta.py" delta "$MEM" "$T/mh2" "$DATA" ko "" 2>/dev/null)
check "단서가 없거나 형식이 틀린 파일은 건너뛴다" sh -c 'printf %s "$1" | grep -q "정상 본문" && ! printf %s "$1" | grep -q "단서 없음"' _ "$o"
check "상태 파일은 data/state/sections 아래에만 생긴다" sh -c 'ls "$1/state/sections" | grep -q "^sec-a1$"' _ "$DATA"

echo "== PreToolUse(act-cue.sh): 명령의 단서"
o=$(AC "$(PT pt-1 "ls -la" "$MH")")
check "단서 없는 명령은 0바이트" [ -z "$o" ]
o=$(AC "$(PT pt-2 "maru open /tmp/x --project a/b <<'EOF'" "$MH")")
check "maru open → additionalContext 에 하위 세션 절" sh -c 'printf %s "$1" | grep -q "\"hookEventName\": \"PreToolUse\"" && printf %s "$1" | grep -q "프로젝트 하위 세션과 설계 문서" && ! printf %s "$1" | grep -q permissionDecision' _ "$o"
o=$(AC "$(PT pt-2 "maru open /tmp/y" "$MH")")
check "같은 세션에서 같은 절은 한 번만" [ -z "$o" ]
o=$(AC "$(PT pt-3 "git worktree add --no-track -b maru/x ../x main" "$MH")")
check "git worktree add → 코드 작업 절" has "$o" "코드 작업"
o=$(AC "$(PT pt-4 "maru squad list" "$MH")")
check "maru squad → 스쿼드 절" has "$o" "스쿼드는 총괄 1"
o=$(AC "$(PT pt-5 "maru open /tmp/x --squad dev" "$MH")")
check "maru open --squad → 하위 세션 절과 스쿼드 절 모두" sh -c 'printf %s "$1" | grep -q "프로젝트 하위 세션과 설계 문서" && printf %s "$1" | grep -q "스쿼드는 총괄 1"' _ "$o"
o=$(AC "$(PT pt-6 "maru open /tmp/x" "$T/elsewhere")")
check "마루 폴더 밖 cwd 에서는 0바이트" [ -z "$o" ]
o=$(AC "$(PT pt-7 "git push origin x" "$MH")")
check "act: 기억이 없는 push 는 0바이트(권한 판정을 내지 않음)" [ -z "$o" ]
mkdir -p "$MEM"; printf '%s\n' '---' 'name: fb-push' 'description: "push 전에 사용자에게 묻는다"' 'metadata:' '  type: feedback' '  scope: global' '  cues: [act:push]' '---' '본문' > "$MEM/fb-push.md"
o=$(AC "$(PT pt-8 "git push origin x" "$MH")")
check "act: 기억은 그대로 나온다(절 변경이 기존 행동 단서를 깨지 않음)" sh -c 'printf %s "$1" | grep -q "push 전에 사용자에게 묻는다" && ! printf %s "$1" | grep -q permissionDecision' _ "$o"
o=$(AC "$(PT pt-9 "git push origin x && maru open /tmp/x" "$MH")")
check "기억 한 줄과 절이 한 번에 나온다" sh -c 'printf %s "$1" | grep -q "push 전에" && printf %s "$1" | grep -q "프로젝트 하위 세션과 설계 문서"' _ "$o"
TOTAL=$(printf '%s' "$o" | CH)
check "PreToolUse 출력이 훅 한도(10,000자) 안이다($TOTAL 자)" [ "$TOTAL" -lt 10000 ]

echo "== 직전 글 섞기(recall.py)"
mkdir -p "$T/rmem" "$T/rdata/state"
mk() { printf '%s\n' '---' "name: $1" "description: \"$2\"" 'metadata:' '  type: feedback' '  scope: global' '---' "$3" > "$T/rmem/$1.md"; }
mk fb-aurora "오로라 배포 파이프라인 롤백 절차는 먼저 체크포인트를 만든다" "롤백 절차 본문"
for i in 1 2 3 4 5 6 7 8; do mk "fb-other$i" "다른 주제 번호 $i 설명 문장" "무관한 본문 $i"; done
RQ() { # <글> <직전 글> — 검색 결과에 fb-aurora 가 있으면 yes
  "$PY" -I -c '
import sys; sys.path.insert(0, sys.argv[1])
import recall
res = recall.recall(sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5], None, [], None, "")
print("yes" if any(r["doc"]["file"] == "fb-aurora.md" for r in res) else "no")' "$REPO/scripts" "$T/rmem" "$T/rdata" "$1" "$2"
}
check "짧은 지시(「그거 해 줘」)는 직전 글의 드문 낱말로 문턱을 채운다" [ "$(RQ "그거 해 줘" "오로라 배포 파이프라인 롤백 절차가 궁금해")" = yes ]
check "직전 글이 없으면 같은 짧은 글에서 아무것도 안 나온다" [ "$(RQ "그거 해 줘" "")" = no ]
check "맞장구(「응」「좋아」)는 직전 글이 있어도 아무것도 안 나온다" sh -c '[ "$1" = no ] && [ "$2" = no ]' _ "$(RQ "응" "오로라 배포 파이프라인 롤백 절차가 궁금해")" "$(RQ "좋아" "오로라 배포 파이프라인 롤백 절차가 궁금해")"
check "앞 대화를 가리키지 않는 짧은 글도 직전 글로 채우지 않는다" [ "$(RQ "점심 메뉴 정하자" "오로라 배포 파이프라인 롤백 절차가 궁금해")" = no ]

echo "== 배포 경로"
check "앱 번들이 prompts 폴더를 하위 폴더째 싣는다(app/package.json: prompts/**/*)" sh -c 'grep -A5 "\"from\": \"../prompts\"" "$1/app/package.json" | grep -q "\*\*/\*"' _ "$REPO"
check "install.sh 는 CLAUDE.md 를 복사하지 않고 ~/.claude/CLAUDE.md 에 블록만 넣는다(절 파일은 마루 폴더의 prompts/sections 에서 읽는다)" sh -c 'grep -q "claude-md --file" "$1/install.sh" && ! grep -q "cp .*CLAUDE.md" "$1/install.sh"' _ "$REPO"
check "마루 폴더 동기화(scanPayload)는 CLAUDE.md 만 건너뛰고 prompts 하위를 훑는다" sh -c 'grep -q "skipTop = new Set(\[.CLAUDE.md., .CLAUDE.en.md.\])" "$1/app/lib/setup-children.js"' _ "$REPO"

echo
if [ "$FAIL" = 0 ]; then echo "test-sections: OK ($N 항목)"; exit 0; else echo "test-sections: $FAIL/$N 실패"; exit 1; fi
