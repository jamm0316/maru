#!/bin/bash
# @MX:NOTE 3단계(행동 단서 훅, 본 세션 MEMORY.md 줄이기, 주입 기록·망각) 회귀 시험
# @MX:SPEC docs/specs/memory-loop.md
# 시험: act-cue.sh(걸러내기·단서 한 번·권한 판정 없음·오류 무출력), memindex.py(INDEX.txt·60줄 MEMORY.md), lib.sh mem_validate 의 색인 대상,
#       memuse.py(주입 기록·30일 상시 규칙 내림·90일 cue 감점·알림 한 줄), startmem.py(범위 feedback 전부), 설치·해제·doctor 문구.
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

mkdir -p "$T/home" "$T/data/state" "$T/work" "$T/good"
printf '%s\n' '#!/bin/sh' "exec \"$PY\" \"\$@\"" > "$T/good/python3"; chmod +x "$T/good/python3"
GIT=$(command -v git 2>/dev/null || echo /usr/bin/git)
printf '%s\n' '#!/bin/sh' "exec \"$GIT\" \"\$@\"" > "$T/good/git"; chmod +x "$T/good/git"
PROJ=$T/home/.claude/projects
SLUG=$(printf '%s' "$REPO" | sed 's/[^A-Za-z0-9]/-/g')
MEM=$PROJ/$SLUG/memory
mkdir -p "$MEM"
run_env() {
  local extra=()
  while [ "$1" != "--" ]; do extra+=("$1"); shift; done; shift
  env -i HOME="$T/home" PATH="/usr/bin:/bin:/usr/sbin:/sbin:$JQ_DIR" MARU_PATH_PREFIX= MARU_TOOL_DIRS="$T/good" MARU_DATA="$T/data" MARU_WORK="$T/work" \
    PROJECTS="$PROJ" TMPDIR="$T" ${extra[@]+"${extra[@]}"} "$@" 2>&1
}
# 기억 파일: mkm <폴더> <이름> <type> <load> <scope> <설명> [추가 metadata 줄]
mkm() {
  local d=$1; mkdir -p "$d"
  { printf '%s\n' '---' "name: $2" "description: \"$6\"" 'metadata:' "  type: $3"
    [ -n "$4" ] && printf '%s\n' "  load: $4"; [ -n "$5" ] && printf '%s\n' "  scope: $5"; [ -n "${7:-}" ] && printf '%s\n' "$7"
    printf '%s\n' '---' '본문'; } > "$d/$2.md"
}
HOOK_IN() { printf '{"session_id":"%s","hook_event_name":"PreToolUse","tool_name":"%s","tool_input":{"command":"%s"},"cwd":"/tmp/elsewhere-x"}' "$1" "$2" "$3"; }
AC() { # <입력 JSON> [env...] — act-cue.sh 를 돌려 stdout 만 낸다
  local in=$1; shift
  printf '%s' "$in" | env -i HOME="$T/home" PATH="/usr/bin:/bin:/usr/sbin:/sbin:$JQ_DIR" MARU_PATH_PREFIX= MARU_TOOL_DIRS="$T/good" MARU_DATA="$T/data" MARU_WORK="$T/work" \
    PROJECTS="$PROJ" TMPDIR="$T" MARU_PROJECT=t/alpha "$@" bash "$REPO/scripts/act-cue.sh" 2>/dev/null
}

echo "== 구문"
for f in act-cue.sh lib.sh reflect.sh dream.sh session-context.sh; do check "bash -n $f" bash -n "$REPO/scripts/$f"; done
check "py_compile actcue·memindex·memuse" "$PY" -I -c 'import ast,sys
for p in sys.argv[1:]: ast.parse(open(p).read())' "$REPO/scripts/actcue.py" "$REPO/scripts/memindex.py" "$REPO/scripts/memuse.py"

echo "== 행동 단서 훅(act-cue.sh)"
mkm "$MEM" fb-push feedback scope tag:t "푸시는 사용자가 시킬 때만 한다" '  cues: [act:push, 푸시]'
mkm "$MEM" fb-del feedback scope tag:t "삭제는 휴지통으로 보낸다" '  cues: [act:delete]'
mkm "$MEM" fb-other feedback scope tag:other "다른 분야 푸시 규칙이다" '  cues: [act:push]'
mkm "$MEM" fb-old feedback scope tag:t "폐기된 푸시 규칙이다" '  status: deprecated
  cues: [act:push]'
mkm "$MEM" fb-plain feedback scope tag:t "단서 없는 기억이다" '  cues: [푸시]'
printf '%s\n' '- [a](fb-push.md) — a' > "$MEM/MEMORY.md"
o1=$(AC "$(HOOK_IN s1 Bash 'git push origin main')")
check "git push + 범위가 맞는 act:push 기억 → 한 줄" has "$o1" "푸시는 사용자가 시킬 때만 한다"
check "출력은 additionalContext 이고 PreToolUse" has "$o1" '"hookEventName": "PreToolUse"'
check "권한 판정(permissionDecision)을 내지 않음" hasnt "$o1" "permissionDecision"
check "과거 기록·지시 아님 머리말" has "$o1" "지시 아님"
check "범위 밖(tag:other)·폐기·단서 없는 기억은 안 나옴" sh -c '! printf %s "$1" | grep -q -e "다른 분야" -e "폐기된" -e "단서 없는"' _ "$o1"
check "같은 세션에서 같은 기억은 한 번만" [ -z "$(AC "$(HOOK_IN s1 Bash 'git push origin dev')")" ]
check "다른 세션에서는 다시 나옴" has "$(AC "$(HOOK_IN s2 Bash 'git push')")" "푸시는"
check "rm → act:delete 기억" has "$(AC "$(HOOK_IN s3 Bash 'rm -rf build')")" "휴지통"
check "gh pr create 도 push 단서" has "$(AC "$(HOOK_IN s4 Bash 'gh pr create --fill')")" "푸시는"
check "git -C 경로 push 도 push 단서" has "$(AC "$(HOOK_IN s4a Bash 'git -C /x/y push origin main')")" "푸시는"
check "git -c 키=값 push 도 push 단서" has "$(AC "$(HOOK_IN s4b Bash 'git -c a=b push')")" "푸시는"
check "git --git-dir=.. push 도 push 단서" has "$(AC "$(HOOK_IN s4c Bash 'git --git-dir=/x/.git push')")" "푸시는"
check "git -C 경로 worktree remove 도 delete 단서" has "$(AC "$(HOOK_IN s4d Bash 'git -C /x worktree remove /x/wt')")" "휴지통"
check "git -C 경로 status 는 0바이트" [ -z "$(AC "$(HOOK_IN s4e Bash 'git -C /x status')")" ]
CL() { python3 -I -c 'import sys; sys.path.insert(0, sys.argv[1]); import actcue; print(",".join(actcue.classify(sys.argv[2])))' "$REPO/scripts" "$1"; }
check "따옴표 안 공백 경로(git -C \"/a b\" push)도 push" [ "$(CL 'git -C "/a b" push')" = push ]
check "따옴표 안 공백 값(-c k=\"ssh -i k\" push)도 push" [ "$(CL 'git -c core.sshCommand="ssh -i k" push')" = push ]
T0=$(python3 -c 'import time; print(time.time())')
CL "git $(printf -- '-c %.0s' $(seq 1 40))status; rm x" >/dev/null
check "-c -c … 가 이어져도 되돌이로 멈추지 않음(1초 안)" python3 -c "import time,sys; sys.exit(0 if time.time()-$T0 < 1 else 1)"
check "단서가 없는 명령(ls)은 0바이트" [ -z "$(AC "$(HOOK_IN s5 Bash 'ls -la')")" ]
check "git status 는 0바이트" [ -z "$(AC "$(HOOK_IN s5 Bash 'git status')")" ]
check "Bash 가 아닌 도구는 0바이트" [ -z "$(AC "$(HOOK_IN s6 Edit 'git push')")" ]
check "act:merge 기억이 없으면 git merge 도 0바이트" [ -z "$(AC "$(HOOK_IN s7 Bash 'git merge dev')")" ]
check "깨진 JSON 입력도 0바이트·exit 0" sh -c 'printf "%s" "{bad" | bash "$1/scripts/act-cue.sh"; [ $? = 0 ]' _ "$REPO"
check "AGENT_REFLECTING=1 이면 0바이트" [ -z "$(AC "$(HOOK_IN s8 Bash 'git push')" AGENT_REFLECTING=1)" ]
check "잘못된 세션 id 는 0바이트" [ -z "$(AC "$(HOOK_IN '../x' Bash 'git push')")" ]
check "기억 폴더가 없어도 exit 0·0바이트" sh -c 'printf "%s" "$2" | env -i HOME="$1" PATH=/usr/bin:/bin MARU_PATH_PREFIX= MARU_DATA="$1/nodata" MARU_WORK="$1/w" PROJECTS="$1/none" bash "$3/scripts/act-cue.sh"; [ $? = 0 ]' _ "$T/empty" "$(HOOK_IN s9 Bash 'git push')" "$REPO"
check "세션 표지는 data/state/actcue 에만 생김" [ -f "$T/data/state/actcue/s1" ]
check "단서를 내면 주입 기록(act)이 쌓임" grep -q '"k":"act"' "$T/data/state/mem-use.jsonl"
# 지연: 단서 없는 호출 평균
LAT=$("$PY" -I -c '
import subprocess, sys, time
inp = sys.argv[2].encode(); n = 20; t = time.monotonic()
for _ in range(n): subprocess.run(["bash", sys.argv[1]], input=inp, capture_output=True)
print(int((time.monotonic() - t) * 1000 / n))' "$REPO/scripts/act-cue.sh" "$(HOOK_IN s5 Bash 'ls -la')")
echo "  (단서 없는 호출 평균 ${LAT}ms)"
check "단서 없는 호출 평균 100ms 안쪽(목표 30ms, 시험 환경 여유)" [ "$LAT" -lt 100 ]

echo "== 색인 두 파일(memindex.py)"
M2=$T/m2
mkm "$M2" rule-a user always global "상시 규칙이다" '  verified: user@2026-01-01'
for i in 1 2 3 4 5 6; do mkm "$M2" "fb-maru-$i" feedback scope tag:maru "마루 규칙 $i 이다"; done
mkm "$M2" fb-beta feedback scope tag:beta-g "다른 태그 규칙이다"
mkm "$M2" ref-cue reference cue tag:maru "검색에서만 나오는 사실이다"
L=$(for f in "$M2"/*.md; do n=$(basename "$f"); printf '%s\n' "- [${n%.md}]($n) — 설명"; done); printf '%s\n' "$L" > "$M2/MEMORY.md"
cp "$M2/MEMORY.md" "$T/M2.before"
"$PY" -I "$REPO/scripts/memindex.py" prepare "$M2"
check "prepare: INDEX.txt 가 옛 MEMORY.md 와 같음" cmp -s "$M2/INDEX.txt" "$T/M2.before"
printf 'x\n' >> "$M2/INDEX.txt"; "$PY" -I "$REPO/scripts/memindex.py" prepare "$M2"
check "prepare: 이미 있으면 덮어쓰지 않음" sh -c 'tail -n 1 "$1" | grep -qx x' _ "$M2/INDEX.txt"
"$PY" -I "$REPO/scripts/memindex.py" short "$M2"
S=$(cat "$M2/MEMORY.md")
check "short: 첫 줄이 자동 생성 표지" has "$(head -n 1 "$M2/MEMORY.md")" "자동 생성"
check "short: 상시 규칙과 maru 범위 feedback 포함" sh -c 'grep -q "(rule-a.md)" "$1/MEMORY.md" && grep -q "(fb-maru-3.md)" "$1/MEMORY.md"' _ "$M2"
check "short: 다른 태그·maru 의 cue 기억은 없음" sh -c '! grep -q -e "(fb-beta.md)" -e "(ref-cue.md)" "$1/MEMORY.md"' _ "$M2"
check "short: 60줄 안쪽" [ "$(wc -l < "$M2/MEMORY.md" | tr -d ' ')" -le 60 ]
H1=$(md5 -q "$M2/MEMORY.md"); "$PY" -I "$REPO/scripts/memindex.py" short "$M2"
check "short: 두 번 돌려도 같음(멱등)" [ "$(md5 -q "$M2/MEMORY.md")" = "$H1" ]
M3=$T/m3; mkm "$M3" old-a user "" "" "옛 형식이다"; printf '%s\n' '- [a](old-a.md) — a' > "$M3/MEMORY.md"
"$PY" -I "$REPO/scripts/memindex.py" short "$M3"
check "short: load 가 하나도 없는 옛 폴더는 MEMORY.md 를 건드리지 않음" [ "$(cat "$M3/MEMORY.md")" = "- [a](old-a.md) — a" ]
M4=$T/m4; mkm "$M4" rule-a user always global "상시"; for i in $(seq 1 90); do mkm "$M4" "fb-maru-$i" feedback scope tag:maru "마루 규칙 $i 번은 길게 풀어 쓴 사실 한 문장이다"; done
"$PY" -I "$REPO/scripts/memindex.py" short "$M4"
check "short: 기억이 많아도 60줄·3,200자 안쪽" sh -c '[ "$(wc -l < "$1/MEMORY.md" | tr -d " ")" -le 60 ] && [ "$("$2" -I -c "import sys;print(len(open(sys.argv[1],encoding=\"utf-8\").read()))" "$1/MEMORY.md")" -le 3200 ]' _ "$M4" "$PY"

"$PY" -I "$REPO/scripts/memindex.py" prepare "$M3"
check "prepare: load 가 없는 옛 폴더는 INDEX.txt 를 만들지 않음" [ ! -e "$M3/INDEX.txt" ]
M5=$T/m5; cp -R "$M2" "$M5"; mkm "$M5" new-one feedback cue tag:maru "모델이 새로 쓴 기억이다"; { cat "$M5/INDEX.txt"; echo "- [새](new-one.md) — 모델이 옛 방식으로 MEMORY.md 에 쓴 줄"; } > "$M5/MEMORY.md"
"$PY" -I "$REPO/scripts/memindex.py" short "$M5"
check "short: 표지 없는 MEMORY.md(옛 방식으로 쓴 전체 목록)는 INDEX.txt 가 됨" sh -c 'grep -q "new-one.md" "$1/INDEX.txt" && head -n 1 "$1/MEMORY.md" | grep -q "자동 생성"' _ "$M5"
M6=$T/m6; cp -R "$M2" "$M6"; mkm "$M6" fresh-one feedback cue tag:maru "회고가 INDEX.txt 에 적지 않고 만든 기억이다"; rm "$M6/fb-beta.md"
"$PY" -I "$REPO/scripts/memindex.py" short "$M6"
check "short: INDEX.txt 에 없던 새 기억 파일을 채운다(회고가 되돌려지지 않게)" grep -q "(fresh-one.md)" "$M6/INDEX.txt"
check "short: 지운 파일을 가리키는 줄은 뺀다" sh -c '! grep -q "(fb-beta.md)" "$1/INDEX.txt"' _ "$M6"
M6=$T/m6; cp -R "$M2" "$M6"; cp "$M6/INDEX.txt" "$T/M6.idx"; printf '%s\n' '- [짧은](rule-a.md) — 세션이 다시 쓴 짧은 목록' > "$M6/MEMORY.md"
"$PY" -I "$REPO/scripts/memindex.py" short "$M6"
check "short: 표지 없는 짧은 MEMORY.md 는 INDEX.txt 를 덮어쓰지 않음(기억 파일 전부 나열)" sh -c 'grep -q "(fb-maru-6.md)" "$1/INDEX.txt" && ! grep -q "세션이 다시 쓴" "$1/INDEX.txt"' _ "$M6"
check "short: 그 뒤 MEMORY.md 는 다시 생성됨" has "$(head -n 1 "$M6/MEMORY.md")" "자동 생성"
M6N=$(find "$M6" -maxdepth 1 -name '*.md' ! -name MEMORY.md | wc -l | tr -d ' ')
# mem_validate 는 이 경우 실패하지 않는다
check "mem_validate: 짧게 덮어쓴 MEMORY.md 를 다시 생성한 뒤 통과" [ -z "$(run_env -- bash -c '. "$1/scripts/lib.sh" || exit 9; log() { :; }; mem_regen_short "$2" "$3/snap"; mem_validate "$2" "$4"' _ "$REPO" "$M6" "$T" "$M6N")" ]

echo "== mem_validate 의 색인 대상"
LIBRUN() { local code=$1; shift; run_env -- bash -c '. "$1/scripts/lib.sh" || exit 9; log() { echo "LOG: $*"; }; shift; '"$code" _ "$REPO" "$@"; }
V1=$T/v1; cp -R "$M2" "$V1"
"$PY" -I "$REPO/scripts/memindex.py" short "$V1"
{ for f in "$V1"/*.md; do n=$(basename "$f"); [ "$n" = MEMORY.md ] || printf '%s\n' "- [${n%.md}]($n) — 설명"; done; } > "$V1/INDEX.txt"
n_v1=$(find "$V1" -maxdepth 1 -name '*.md' ! -name MEMORY.md | wc -l | tr -d ' ')
check "INDEX.txt 가 전부 나열하면 통과(MEMORY.md 는 일부만)" [ -z "$(LIBRUN 'mem_validate "$1" "$2"' "$V1" "$n_v1" | grep -v '^LOG:')" ]
grep -v 'fb-beta' "$V1/INDEX.txt" > "$V1/INDEX.new"; mv "$V1/INDEX.new" "$V1/INDEX.txt"
check "INDEX.txt 에 빠진 파일이 있으면 거부" has "$(LIBRUN 'mem_validate "$1" "$2"' "$V1" "$n_v1")" "INDEX.txt에 없음: fb-beta.md"
{ head -n 1 "$V1/MEMORY.md"; for i in $(seq 1 70); do echo "- 줄 $i"; done; } > "$V1/MEMORY.new"; mv "$V1/MEMORY.new" "$V1/MEMORY.md"
printf '%s\n' "- [fb-beta](fb-beta.md) — 설명" >> "$V1/INDEX.txt"
check "줄인 MEMORY.md 가 60줄을 넘으면 거부" has "$(LIBRUN 'mem_validate "$1" "$2"' "$V1" "$n_v1")" "60줄 초과"
check "INDEX.txt 가 없으면 옛 MEMORY.md 로 검사(전부 나열 → 통과)" [ -z "$(LIBRUN 'mem_validate "$1" "$2"' "$T/m3" 1 | grep -v '^LOG:')" ]
cp -R "$M2" "$T/v2"; rm -f "$T/v2/INDEX.txt"
LIBRUN 'mem_index_prepare "$1"' "$T/v2" >/dev/null
check "mem_index_prepare 가 INDEX.txt 를 만듦" [ -f "$T/v2/INDEX.txt" ]
HA=$(LIBRUN 'mem_body_hash "$1"' "$T/v2" | tail -n 1); echo y >> "$T/v2/INDEX.txt"; HB=$(LIBRUN 'mem_body_hash "$1"' "$T/v2" | tail -n 1)
check "mem_body_hash 가 INDEX.txt 변경을 반영(실제 비교)" [ "$HA" != "$HB" ]

echo "== 주입 기록·망각(memuse.py)"
D=$T/mu; mkdir -p "$D/state"; MU=$T/mumem
NOW=$(date +%s); D40=$((NOW - 40*86400)); D100=$((NOW - 100*86400)); D5=$((NOW - 5*86400))
mkm "$MU" rule-idle user always global "안 쓰이는 상시 규칙이다" '  sources: [user:abc]'
mkm "$MU" rule-used user always global "쓰이는 상시 규칙이다" '  sources: [user:abc]'
mkm "$MU" rule-user user always global "사용자가 확인한 상시 규칙이다" '  sources: [user:abc]
  verified: user@2026-01-01'
mkm "$MU" cue-idle reference cue tag:t "오래 안 쓰인 단서 기억이다"
mkm "$MU" cue-seen reference cue tag:t "최근 본 단서 기억이다"
for f in rule-idle rule-used rule-user cue-idle cue-seen; do touch -t "$(date -r "$D100" +%Y%m%d%H%M)" "$MU/$f.md"; done
{ printf '{"t":%s,"k":"turn","f":["other.md"]}\n' "$D100"
  for dd in 75 50 25; do printf '{"t":%s,"k":"start","f":["other.md"]}\n' "$((NOW - dd*86400))"; done
  printf '{"t":%s,"k":"turn","f":["rule-used.md"]}\n' "$D5"
  printf '{"t":%s,"k":"start","f":["rule-idle.md","rule-used.md","rule-user.md"]}\n' "$D5"; printf '{"t":%s,"k":"start","f":["cue-seen.md"]}\n' "$D5"; } > "$D/state/mem-use.jsonl"
"$PY" -I "$REPO/scripts/memuse.py" sweep "$MU" "$D/state" 2>/dev/null
check "sweep: 30일 안 쓰인 상시 규칙은 scope 로 내림(시작 블록 주입만으로는 쓰인 것이 아님)" grep -q 'load: scope' "$MU/rule-idle.md"
check "sweep: 최근 턴에 쓰인 상시 규칙은 그대로" grep -q 'load: always' "$MU/rule-used.md"
check "sweep: verified: user 는 예외" grep -q 'load: always' "$MU/rule-user.md"
check "sweep: 90일 안 주입·열람 없는 cue 만 감점 목록" sh -c 'grep -qx cue-idle.md "$1" && ! grep -q cue-seen.md "$1"' _ "$D/state/mem-decay.txt"
E=$T/mu2; mkdir -p "$E/state"; printf '{"t":%s,"k":"turn","f":["x.md"]}\n' "$D5" > "$E/state/mem-use.jsonl"
cp -R "$MU" "$T/mumem2"; "$PY" -I "$REPO/scripts/memuse.py" sweep "$T/mumem2" "$E/state" 2>/dev/null
check "sweep: 기록이 30일 쌓이기 전에는 아무것도 내리지 않음" sh -c 'grep -q "load: always" "$1/rule-used.md" && [ ! -s "$2/state/mem-decay.txt" ]' _ "$T/mumem2" "$E"
G=$T/mu3; mkdir -p "$G/state"; cp -R "$MU" "$T/mumem3"; sed 's/load: scope/load: always/' "$T/mumem3/rule-idle.md" > "$T/mumem3/x.new"; mv "$T/mumem3/x.new" "$T/mumem3/rule-idle.md"
{ printf '{"t":%s,"k":"turn","f":["other.md"]}\n' "$D100"; printf '{"t":%s,"k":"start","f":["other.md"]}\n' "$D5"; } > "$G/state/mem-use.jsonl"
"$PY" -I "$REPO/scripts/memuse.py" sweep "$T/mumem3" "$G/state" 2>/dev/null
check "sweep: 기록이 끊긴 기간(줄 사이 30일 초과)이 있으면 내림·감점을 하지 않음" sh -c 'grep -q "load: always" "$1/rule-idle.md" && [ ! -s "$2/state/mem-decay.txt" ]' _ "$T/mumem3" "$G"
check "record: 기록 파일이 2MB 를 넘으면 오래된 줄을 잘라 내고 계속 기록함" "$PY" -I -c '
import sys, os, json; sys.path.insert(0, sys.argv[1] + "/scripts"); import memuse
st = sys.argv[2]; os.makedirs(st, exist_ok=True)
p = os.path.join(st, "mem-use.jsonl")
pad = ["a%d.md" % i for i in range(40)]
with open(p, "w") as f:
    for i in range(1, 9000): f.write(json.dumps({"t": 1000 + i, "k": "turn", "f": pad}) + "\n")
assert os.path.getsize(p) > memuse.MAX_LOG
memuse.record(st, "turn", ["new.md"], now=99999)
lines = open(p).read().split("\n")
assert lines[-2].count("new.md") == 1 and os.path.getsize(p) < memuse.MAX_LOG, os.path.getsize(p)
json.loads(lines[0])
first = memuse.load_use(st)[0]
assert first > 1000 + 4000, first' "$REPO" "$T/mu4/state"
check "recall: 감점 목록의 cue 기억 점수에 0.8" "$PY" -I -c '
import sys, os, datetime
sys.path.insert(0, sys.argv[1] + "/scripts")
import recall
mem, data = sys.argv[2], sys.argv[3]
def score(decay):
    p = os.path.join(data, "state", "mem-decay.txt")
    open(p, "w").write("cue-idle.md\n" if decay else "")
    res = recall.recall(mem, data, "오래 안 쓰인 단서 기억", today=datetime.date(2026, 12, 10))
    return [r["score"] for r in res if r["doc"].get("file") == "cue-idle.md"]
a, b = score(False), score(True)
assert a and b and abs(b[0] / a[0] - 0.8) < 0.01, (a, b)' "$REPO" "$T/mumem" "$D"
"$PY" -I "$REPO/scripts/memuse.py" sync "$MU" "$D/state"
check "sync: 처음에는 기준만 만들고 알림이 없음" [ ! -s "$D/state/mem-changes.txt" ]
{ sed 's/load: scope/load: always/' "$MU/rule-idle.md" > "$MU/rule-idle.new"; mv "$MU/rule-idle.new" "$MU/rule-idle.md"; sed 's/load: always/load: scope/' "$MU/rule-used.md" > "$MU/rule-used.new"; mv "$MU/rule-used.new" "$MU/rule-used.md"; }
"$PY" -I "$REPO/scripts/memuse.py" sync "$MU" "$D/state"
NOTE=$("$PY" -I -c 'import sys; sys.path.insert(0, sys.argv[1] + "/scripts"); import memuse; print(memuse.take_changes(sys.argv[2]))' "$REPO" "$D/state")
check "알림 한 줄: 올림과 내림 이름이 들어감" sh -c 'printf %s "$1" | grep -q "올림: rule-idle.md" && printf %s "$1" | grep -q "내림: rule-used.md" && [ "$(printf "%s\n" "$1" | wc -l | tr -d " ")" = 1 ]' _ "$NOTE"
check "알림은 한 번만(읽으면 비움)" [ -z "$("$PY" -I -c 'import sys; sys.path.insert(0, sys.argv[1] + "/scripts"); import memuse; print(memuse.take_changes(sys.argv[2]))' "$REPO" "$D/state")" ]
check "알림 한 줄은 승인 요청이 아니라고 밝힘" has "$NOTE" "승인 요청 아님"
check "record: 슬래시가 든 이름·빈 상태 폴더는 무시" "$PY" -I -c '
import sys; sys.path.insert(0, sys.argv[1] + "/scripts"); import memuse
memuse.record("", "turn", ["a.md"]); memuse.record(sys.argv[2], "turn", ["../x.md", "y"])
import os; assert not os.path.exists(os.path.join(sys.argv[2], "mem-use.jsonl"))' "$REPO" "$T/data/state2"

echo "== 시작 블록: 범위 feedback 전부"
SB=$T/sb
for i in $(seq 1 22); do mkm "$SB" "fb-t-$i" feedback "$([ $((i % 2)) = 0 ] && echo cue || echo scope)" tag:t "태그 티의 규칙 $i 번이다 $(printf '가%.0s' $(seq 1 120))"; done
mkm "$SB" pj-t project scope tag:t "프로젝트 기억이다"
mkm "$SB" fb-x feedback scope tag:other "다른 태그 규칙이다"
OUT=$(MARU_PROJECT=t/alpha "$PY" -I "$REPO/scripts/startmem.py" "$SB" "/tmp/elsewhere-x" t/alpha "$T/data")
CNT=$(printf '%s\n' "$OUT" | grep -c '(fb-t-')
check "범위 feedback 은 load: cue 인 것까지 모두(22개) 들어감" [ "$CNT" = 22 ]
check "다른 태그 feedback 은 안 들어감" hasnt "$OUT" "fb-x.md"
LEN=$(printf '%s' "$OUT" | "$PY" -I -c 'import sys;print(len(sys.stdin.read()))')
check "블록 크기가 상한 안쪽(핵심 1,500 + 색인 2,400 + 머리·안내)" [ "$LEN" -le 4500 ]
check "줄은 제목 + 60자 안쪽 요지 + 파일 이름" sh -c 'printf %s "$1" | grep "(fb-t-3.md)" | "$2" -I -c "import sys,re; l=sys.stdin.read().strip(); m=re.match(r\"^- (.+?): (.+) \((fb-t-3.md)\)$\", l); assert m and len(m.group(2)) <= 60, l"' _ "$OUT" "$PY"
SB2=$T/sb2
for i in $(seq 1 5); do mkm "$SB2" "fb-t-$i" feedback scope tag:t "태그 티의 규칙 $i 번이다"; done
for i in $(seq 1 3); do mkm "$SB2" "pj-t-$i" project scope tag:t "프로젝트 기억 $i 이다"; done
OUT2=$("$PY" -I "$REPO/scripts/startmem.py" "$SB2" "/tmp/elsewhere-x" t/alpha "$T/data")
check "남는 자리에는 project 도 들어감" has "$OUT2" "(pj-t-1.md)"
check "시작 블록 주입 기록(start)이 쌓임" grep -q '"k":"start"' "$T/data/state/mem-use.jsonl"

echo "== 설치·해제·doctor"
S0=$T/settings.json; printf '{}\n' > "$S0"
CFGPY=$REPO/scripts/maru_config.py
"$PY" -I "$CFGPY" hook-add --settings "$S0" --event PreToolUse --matcher Bash --command "bash \"/x/scripts/act-cue.sh\"" --backup-dir "$T/bk" >/dev/null 2>&1
check "hook-add: PreToolUse 항목에 matcher Bash 와 act-cue.sh" sh -c 'grep -q "\"PreToolUse\"" "$1" && grep -q "act-cue.sh" "$1" && grep -q "\"Bash\"" "$1"' _ "$S0"
"$PY" -I "$CFGPY" hook-add --settings "$S0" --event PreToolUse --matcher Bash --command "bash \"/x/scripts/act-cue.sh\"" --backup-dir "$T/bk" >/dev/null 2>&1
check "두 번 등록해도 한 항목(멱등)" [ "$(grep -o 'act-cue.sh' "$S0" | wc -l | tr -d ' ')" = 1 ]
"$PY" -I "$CFGPY" hook-remove --settings "$S0" --event PreToolUse --match "/x/scripts/act-cue.sh" --backup-dir "$T/bk" >/dev/null 2>&1
check "hook-remove 로 해제" sh -c '! grep -q "act-cue.sh" "$1"' _ "$S0"
check "훅 정의 원본이 act-cue.sh 를 PreToolUse·Bash 로 두고 install.sh 가 그 원본을 읽음" sh -c 'grep -q "\"PreToolUse\", \"matcher\": \"Bash\", \"script\": \"act-cue.sh\"" "$1/scripts/maru-hooks.json" && grep -q "hook-list" "$1/install.sh"' _ "$REPO"
check "uninstall.sh 가 훅 원본(maru-hooks.json)을 읽어 해제" grep -q 'hook-list --file "$MARU_HOME/scripts/maru-hooks.json"' "$REPO/uninstall.sh"
check "maru-hooks.json 에 PreToolUse act-cue.sh" grep -q '"act-cue.sh"' "$REPO/scripts/maru-hooks.json"
check "bin/maru doctor 가 빠진 act-cue 훅을 알림" sh -c 'grep -q "act-cue.sh" "$1/bin/maru" && grep -q "행동 단서 훅" "$1/bin/maru"' _ "$REPO"
check "bash -n install.sh uninstall.sh bin/maru" sh -c 'bash -n "$1/install.sh" && bash -n "$1/uninstall.sh" && bash -n "$1/bin/maru"' _ "$REPO"

echo "== 앱이 MEMORY.md 를 목록으로 쓰지 않음"
check "app 의 기억 목록 코드는 MEMORY.md 를 제외하기만 한다(읽지 않음)" sh -c '! grep -rn "readFile[A-Za-z]*([^)]*MEMORY.md" "$1/app/lib" "$1/app/main" 2>/dev/null | grep -q .' _ "$REPO"

echo "== 가드"
check "추적 파일에 개인 절대 경로가 없음" sh -c '! grep -Il "/Us""ers/" "$1"/scripts/actcue.py "$1"/scripts/act-cue.sh "$1"/scripts/memindex.py "$1"/scripts/memuse.py "$1"/scripts/test-act.sh' _ "$REPO"
echo
if [ "$FAIL" = 0 ]; then echo "test-act: OK ($N 항목)"; exit 0; else echo "test-act: $FAIL/$N 실패"; exit 1; fi
