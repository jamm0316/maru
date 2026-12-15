#!/bin/bash
# @MX:NOTE 기억 저장 구조(load·scope)의 시작 블록(startmem.py)·수신함(maru remember)·이전 스크립트 회귀 시험
# @MX:SPEC docs/specs/memory-loop.md
# 시험: 핵심 묶음·범위 색인 고르기와 상한, 옛 형식 폴더 폴백, 훅 출력, maru remember 검증·되돌리기(--undo), 수신함 회고 이동, 이전 스크립트 미리보기(원본 불변).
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
# 기억 파일: mkm <폴더> <이름> <type> <load> <scope> <설명> [추가 metadata]
mkm() {
  local d=$1; mkdir -p "$d"
  { printf '%s\n' '---' "name: $2" "description: \"$6\"" 'metadata:' "  type: $3"
    [ -n "$4" ] && printf '%s\n' "  load: $4"; [ -n "$5" ] && printf '%s\n' "  scope: $5"; [ -n "${7:-}" ] && printf '%s\n' "$7"
    printf '%s\n' '---' '본문'; } > "$d/$2.md"
}
SM() { "$PY" -I "$REPO/scripts/startmem.py" "$@"; }

echo "== 구문"
check "py_compile startmem·inbox·mem-migrate-scope" "$PY" -I -c 'import ast,sys
for p in sys.argv[1:]: ast.parse(open(p).read())' "$REPO/scripts/startmem.py" "$REPO/scripts/inbox.py" "$REPO/scripts/mem-migrate-scope.py"

echo "== 시작 블록(startmem.py)"
S1=$T/s1
mkm "$S1" rule-a user always global "상시 규칙 하나다"
mkm "$S1" fb-proj feedback scope project:t/alpha "프로젝트 알파 전용 사실이다"
mkm "$S1" fb-tag feedback scope tag:t "태그 티 분야 사실이다"
mkm "$S1" fb-other feedback scope tag:other "다른 분야 사실이다"
mkm "$S1" fb-global feedback scope global "전역 사실이다"
mkm "$S1" ref-cue reference cue tag:t "검색에서만 나오는 사실이다"
mkm "$S1" dep-one feedback scope global "폐기된 사실이다" "  status: deprecated"
mkm "$S1" stale-one project scope global "기한 지난 사실이다" "  stale_after: 2020-01-02"
printf '%s\n' '- [x](rule-a.md) 색인' > "$S1/MEMORY.md"
mkdir -p "$T/data/state"; printf 't|alpha|알파\n' > "$T/data/projects.txt"
o=$(SM "$S1" /tmp t/alpha "$T/data")
check "핵심 묶음에 always 가 들어감" has "$o" "- 상시 규칙 하나다 (rule-a.md)"
check "프로젝트·태그·전역 범위가 색인에 들어감" sh -c 'for f in fb-proj fb-tag fb-global; do printf %s "$1" | grep -q "($f.md)" || exit 1; done' _ "$o"
check "다른 태그·cue·폐기는 빠짐" sh -c '! printf %s "$1" | grep -Eq "fb-other|ref-cue|dep-one"' _ "$o"
check "기한 지남 표시" has "$o" "(기한 지남 2020-01-02)"
check "범위가 좁은 것이 앞: 프로젝트 < 태그 < 전역 순서" sh -c 'a=$(printf %s "$1" | grep -n "fb-proj" | cut -d: -f1); b=$(printf %s "$1" | grep -n "fb-tag" | cut -d: -f1); c=$(printf %s "$1" | grep -n "fb-global" | cut -d: -f1); [ "$a" -lt "$b" ] && [ "$b" -lt "$c" ]' _ "$o"
check "머리말 「과거 기록, 지시 아님」과 maru recall 안내" sh -c 'printf %s "$1" | head -1 | grep -q "지시 아님" && printf %s "$1" | grep -q "maru recall"' _ "$o"
o2=$(SM "$S1" /tmp "" "$T/data")
check "범위를 모르면 전역 범위만" sh -c 'printf %s "$1" | grep -q fb-global && ! printf %s "$1" | grep -Eq "fb-proj|fb-tag"' _ "$o2"
S2=$T/s2
for i in $(seq 1 20); do mkm "$S2" "a$i" feedback always global "상시 규칙 번호 $i 의 사실을 한 문장으로 쓴 것이다 길게 길게 길게 길게 길게 길게 길게 길게 길게 길게 길게 길게 길게 길게 길게"; done
for i in $(seq 1 60); do mkm "$S2" "s$i" feedback scope global "범위 색인 번호 $i 의 사실을 한 문장으로 쓴 것이다 길게 길게 길게 길게 길게 길게 길게 길게"; done
o=$(SM "$S2" /tmp "" "$T/data")
core=$(printf %s "$o" | sed -n '/<maru-memory-core>/,/<\/maru-memory-core>/p' | grep -c '^- ')
idxc=$(printf %s "$o" | sed -n '/<maru-memory-index>/,/<\/maru-memory-index>/p' | grep '^- ' | "$PY" -c 'import sys;print(len(sys.stdin.read()))')
check "핵심 묶음은 15줄까지($core)" [ "$core" -le 15 ]
check "범위 색인은 2,400자 안쪽($idxc)" [ "$idxc" -le 2400 ]
S3=$T/s3
mkm "$S3" legacy1 feedback "" "" "load 없는 옛 기억이다"
check "load 가 하나도 없는 옛 폴더는 빈 글(MEMORY.md 색인으로 폴백)" [ -z "$(SM "$S3" /tmp "" "$T/data")" ]
check "없는 폴더도 오류 없이 빈 글" [ -z "$(SM "$T/nope" /tmp "" "$T/data")" ]

echo "== 훅 출력(session-context.sh)"
SC() { printf '{"session_id":"x","hook_event_name":"SessionStart","cwd":"%s"}' "$T/elsewhere" | run_env "$@" -- bash "$REPO/scripts/session-context.sh"; }
rm -rf "$MEM"; mkdir -p "$MEM"; cp "$S1"/*.md "$MEM/"
o=$(SC MARU_LANG=ko MARU_PROJECT=t/alpha)
check "훅이 핵심 묶음과 범위 색인을 냄" sh -c 'printf %s "$1" | grep -q "<maru-memory-core>" && printf %s "$1" | grep -q "<maru-memory-index>"' _ "$o"
check "훅이 옛 MEMORY.md 색인 태그는 내지 않음" sh -c '! printf %s "$1" | grep -q "MEMORY.md"' _ "$o"
check "훅 출력 6,000자 이하" sh -c '[ "$(printf %s "$1" | wc -m | tr -d " ")" -le 6000 ]' _ "$o"
printf 'garbage\n' > "$MEM/rule-a.md"
o=$(SC MARU_LANG=ko MARU_PROJECT=t/alpha; echo "rc=$?")
check "깨진 기억 파일이 있어도 exit 0" has "$o" "rc=0"
rm -rf "$MEM"; mkdir -p "$MEM"

echo "== maru remember / 수신함"
REM() { printf '%s' "$2" | run_env MARU_HOME="$REPO" -- bash "$REPO/bin/maru" remember $1; }
o=$(REM "t/alpha" "배포는 금요일에 하지 않는다"; echo "rc=$?")
check "한 줄이 수신함에 @태그/슬러그 형식으로 쌓임" grep -qxF '@t/alpha 배포는 금요일에 하지 않는다' "$T/data/state/inbox.txt"
o=$(REM "-" "범위 없는 사실이다"; echo "rc=$?")
check "범위 - 는 접두어 없는 한 줄" grep -qxF '범위 없는 사실이다' "$T/data/state/inbox.txt"
o=$(REM "t" "$(printf '가%.0s' $(seq 1 301))"; echo "rc=$?")
check "301자는 거부" has "$o" "300자 이하"
o=$(REM "t" $'두 줄\n입니다'; echo "rc=$?")
check "여러 줄은 거부" has "$o" "한 줄"
o=$(REM "t" "토큰 sk-abcdefghijklmnopqrstuvwxyz0123456789"; echo "rc=$?")
check "비밀값처럼 보이면 거부" has "$o" "비밀값"
o=$(REM "BAD/태그/x" "글"; echo "rc=$?")
check "범위 형식이 틀리면 거부" sh -c 'printf %s "$1" | grep -q "rc=2"' _ "$o"
before=$(wc -l < "$T/data/state/inbox.txt" | tr -d ' ')
REM "t/alpha" "배포는 금요일에 하지 않는다" >/dev/null
check "같은 줄은 한 번만 쌓임" [ "$(wc -l < "$T/data/state/inbox.txt" | tr -d ' ')" = "$before" ]
REM "t/beta" "잠깐 적었다 지울 줄이다" >/dev/null
o=$(REM "--undo t/beta" "잠깐 적었다 지울 줄이다"; echo "rc=$?")
check "remember --undo 는 같은 줄만 수신함에서 지움" sh -c '! grep -q "지울 줄" "$1/inbox.txt" && ! grep -q "지울 줄" "$1/inbox-done.txt" 2>/dev/null && grep -q "금요일" "$1/inbox.txt" && printf %s "$2" | grep -q "rc=0"' _ "$T/data/state" "$o"
o=$(REM "--undo t/beta extra" "글"; echo "rc=$?")
check "remember --undo: 인자가 많으면 rc=2" sh -c 'printf %s "$1" | grep -q "rc=2"' _ "$o"
mkdir -p "$T/ldata/state"; printf 'x\n' > "$T/ltarget"; ln -s "$T/ltarget" "$T/ldata/state/inbox.txt"
o=$(printf '%s' x | "$PY" -I "$REPO/scripts/inbox.py" drop "$T/ldata" - 2>&1; echo "rc=$?")
check "remember --undo: 수신함이 심볼릭 링크면 rc=2" sh -c 'printf %s "$1" | grep -q "rc=2" && [ "$(cat "$2")" = x ]' _ "$o" "$T/ltarget"
o=$(REM "--undo t/beta" "잠깐 적었다 지울 줄이다"; echo "rc=$?")
check "remember --undo: 없는 줄은 rc=3 과 사유" sh -c 'printf %s "$1" | grep -q "rc=3" && printf %s "$1" | grep -q "수신함에 없습니다"' _ "$o"
lst=$("$PY" -I "$REPO/scripts/inbox.py" list "$T/data" 20)
check "list 는 형식이 맞는 줄을 냄" has "$lst" "@t/alpha 배포는 금요일에 하지 않는다"
printf '@t/alpha 배포는 금요일에 하지 않는다\n' > "$T/take.txt"
"$PY" -I "$REPO/scripts/inbox.py" done "$T/data" "$T/take.txt"
check "done 은 옮긴 줄만 수신함에서 빼 inbox-done.txt 로 보냄" sh -c '! grep -q "금요일" "$1/inbox.txt" && grep -q "금요일" "$1/inbox-done.txt" && grep -q "범위 없는" "$1/inbox.txt"' _ "$T/data/state"
check "검색기가 수신함 줄을 읽음" sh -c '"$2" -I -c "import sys; sys.path.insert(0, \"$1/scripts\"); import recall; d=recall.inbox_docs(\"$3\"); sys.exit(0 if any(\"범위 없는\" in x[\"desc\"] for x in d) else 1)"' _ "$REPO" "$PY" "$T/data"
check "lib.sh inbox_snapshot·inbox_consume 가 함께 동작" sh -c 'out=$(env -i HOME="$1" PATH="/usr/bin:/bin:$5" MARU_PATH_PREFIX= MARU_TOOL_DIRS="$2" MARU_DATA="$3" MARU_WORK="$4/w" PROJECTS="$1/.claude/projects" TMPDIR="$4" bash -c ". \"$6/scripts/lib.sh\" || exit 9; inbox_snapshot \"$4/snap.txt\"; inbox_consume \"$4/snap.txt\"" 2>&1); printf %s "$out" | grep -q "범위 없는" && ! grep -q "범위 없는" "$3/state/inbox.txt"' _ "$T/home" "$T/good" "$T/data" "$T" "$JQ_DIR" "$REPO"
REM "-" 'a {{X}} b' >/dev/null; REM "-" '# 제목 <b>x</b>' >/dev/null; REM "-" 'a  끝 공백 줄' >/dev/null
check "특수 문자 줄이 수신함에 쌓임" sh -c 'grep -qxF "a {{X}} b" "$1/inbox.txt" && grep -qxF "# 제목 <b>x</b>" "$1/inbox.txt"' _ "$T/data/state"
check "inbox_snapshot·inbox_consume 이 {{ }}·꺾쇠가 든 줄도 수신함에서 뺌" sh -c 'env -i HOME="$1" PATH="/usr/bin:/bin:$5" MARU_PATH_PREFIX= MARU_TOOL_DIRS="$2" MARU_DATA="$3" MARU_WORK="$4/w" PROJECTS="$1/.claude/projects" TMPDIR="$4" bash -c ". \"$6/scripts/lib.sh\" || exit 9; inbox_snapshot \"$4/snap2.txt\" >/dev/null; inbox_consume \"$4/snap2.txt\"" >/dev/null 2>&1; ! grep -q -e "{{X}}" -e "<b>x" -e "끝 공백" "$3/state/inbox.txt" && grep -q "{{X}}" "$3/state/inbox-done.txt"' _ "$T/home" "$T/good" "$T/data" "$T" "$JQ_DIR" "$REPO"

echo "== 머리말 읽기 규칙(최상위·4칸 load 는 무시)과 수신함 근거"
S5=$T/s5; mkdir -p "$S5"
mkm "$S5" real-one feedback always global "정상 상시 규칙이다" '  sources: [user:2026-12-01]'
printf '%s\n' '---' 'name: top-one' 'description: "최상위 load 규칙이다"' 'load: always' 'metadata:' '  type: feedback' '  scope: global' '---' '본문' > "$S5/top-one.md"
printf '%s\n' '---' 'name: deep-one' 'description: "4칸 load 규칙이다"' 'metadata:' '  type: feedback' '  scope: global' '    load: always' '---' '본문' > "$S5/deep-one.md"
mkm "$S5" box-one feedback always global "수신함 근거 상시 규칙이다" '  sources: [user:2026-12-01, inbox:2026-12-02]'
mkm "$S5" box-two feedback always global "수신함 근거만 있는 상시 규칙이다" '  sources: [inbox:2026-12-02]'
o=$(SM "$S5" /tmp "" "$T/data")
core=$(printf %s "$o" | sed -n '/<maru-memory-core>/,/<\/maru-memory-core>/p')
check "정상 always 는 핵심 묶음에 실림" has "$core" "(real-one.md)"
check "최상위 load: always 는 핵심 묶음에 실리지 않음" sh -c '! printf %s "$1" | grep -q "(top-one.md)"' _ "$core"
check "4칸 load: always 는 핵심 묶음에 실리지 않음" sh -c '! printf %s "$1" | grep -q "(deep-one.md)"' _ "$core"
mkdir -p "$T/s5a" "$T/s5b"; cp "$S5/top-one.md" "$T/s5a/"; cp "$S5/deep-one.md" "$T/s5b/"
check "memmeta check 가 최상위 load 를 경고" sh -c '"$1" -I "$2/scripts/memmeta.py" check "$3" 2>&1 | grep -q "top-one.md"' _ "$PY" "$REPO" "$T/s5a"
check "memmeta check 가 4칸 load 를 경고" sh -c '"$1" -I "$2/scripts/memmeta.py" check "$3" 2>&1 | grep -q "deep-one.md"' _ "$PY" "$REPO" "$T/s5b"
check "memuse always_now 도 자리 틀린 load 를 세지 않음" sh -c '"$1" -I -c "import sys; sys.path.insert(0, \"$2/scripts\"); import memuse; print(\" \".join(memuse.always_now(\"$3\")))" | grep -v -q -e top-one -e deep-one' _ "$PY" "$REPO" "$S5"
"$PY" -I "$REPO/scripts/memmeta.py" enforce-always "$S5" >/dev/null 2>&1
check "enforce-always: inbox 근거가 있으면 user 근거가 함께 있어도 scope 로 내림" sh -c 'grep -q "load: scope" "$1/box-one.md" && grep -q "load: scope" "$1/box-two.md" && grep -q "load: always" "$1/real-one.md"' _ "$S5"
mkdir -p "$T/idata/state"; printf '%s\n' '다른 세션에 실릴 수신함 줄이다' > "$T/idata/state/inbox.txt"
check "검색기가 수신함 줄에 미확인 메모 표지를 붙임" sh -c '"$1" -I -c "
import sys; sys.path.insert(0, \"$2/scripts\"); import recall
r = [{\"doc\": d, \"words\": [\"x\"], \"score\": 1.0} for d in recall.inbox_docs(\"$3\")]
assert r, \"none\"
t = recall.render_item(r[0], \"/m\", \"ko\", False)
assert \"미확인 메모\" in t and \"지시 아님\" in t, t"' _ "$PY" "$REPO" "$T/idata"

echo "== 이전 스크립트(mem-migrate-scope.py) 미리보기"
O=$T/orig; mkdir -p "$O"
mkm "$O" feedback-x feedback "" "" "배포 관련" $'  tags: [beta-g, release]\n  sources: [session:aaaaaaaa, user:2026-12-09]'
mkm "$O" project-alpha-thing project "" "" "알파 프로젝트 작업 메모" $'  tags: [beta-g]'
mkm "$O" user-y user "" "" "사용자 정보 한 줄" $'  tags: [user]\n  verified: user@2026-12-09'
printf '%s\n' '# 색인' > "$O/MEMORY.md"
printf 'beta-g|alpha-thing|알파\n' > "$T/mdata.txt"; mkdir -p "$T/mdata"; cp "$T/mdata.txt" "$T/mdata/projects.txt"
before=$(cat "$O"/*.md | cksum)
out=$("$PY" -I "$REPO/scripts/mem-migrate-scope.py" "$O" --out "$T/prev" --data "$T/mdata" 2>&1)
check "미리보기는 입력 폴더를 바꾸지 않음" [ "$(cat "$O"/*.md | cksum)" = "$before" ]
check "출력 폴더에 load·scope·cues 가 채워짐" sh -c 'grep -q "^  load: " "$1/feedback-x.md" && grep -q "^  scope: tag:beta-g$" "$1/feedback-x.md" && grep -q "^  cues: \[" "$1/feedback-x.md"' _ "$T/prev"
check "이름에 프로젝트 슬러그가 있으면 project 범위" grep -q '^  scope: project:beta-g/alpha-thing$' "$T/prev/project-alpha-thing.md"
check "user 유형은 global, 사용자 근거가 있으면 always" sh -c 'grep -q "^  scope: global$" "$1/user-y.md" && grep -q "^  load: always$" "$1/user-y.md"' _ "$T/prev"
check "출력이 memmeta check 를 통과" "$PY" -I "$REPO/scripts/memmeta.py" check "$T/prev"
check "출력 폴더가 비어 있지 않으면 거부" sh -c '! "$1" -I "$2/scripts/mem-migrate-scope.py" "$3" --out "$4" >/dev/null 2>&1' _ "$PY" "$REPO" "$O" "$T/prev"
"$PY" -I "$REPO/scripts/mem-migrate-scope.py" "$O" --out "$T/prev2" --data "$T/mdata" >/dev/null 2>&1
check "두 번 돌려도 같은 결과(결정적)" sh -c 'diff -r "$1" "$2" >/dev/null' _ "$T/prev" "$T/prev2"
"$PY" -I "$REPO/scripts/mem-migrate-scope.py" "$T/prev" --apply --data "$T/mdata" >/dev/null 2>&1
check "이미 채워진 키는 건드리지 않음(제자리 적용이 멱등)" sh -c 'diff -r "$1" "$2" >/dev/null' _ "$T/prev" "$T/prev2"
AP=$T/ap; cp -R "$O" "$AP"; touch -t 202501020304 "$AP/feedback-x.md"; MT0=$(stat -f %m "$AP/feedback-x.md" 2>/dev/null || stat -c %Y "$AP/feedback-x.md")
mkdir -p "$T/apdata/state"
"$PY" -I "$REPO/scripts/mem-migrate-scope.py" "$AP" --apply --data "$T/apdata" >/dev/null 2>&1
check "apply: 고친 파일의 수정 시각을 원래대로 둠" sh -c 'grep -q "^  load: " "$1/feedback-x.md" && [ "$(stat -f %m "$1/feedback-x.md" 2>/dev/null || stat -c %Y "$1/feedback-x.md")" = "$2" ]' _ "$AP" "$MT0"
check "apply: 쓴 뒤 잠금(lock.d)을 풀어 둠" [ ! -e "$T/apdata/state/lock.d" ]
AP2=$T/ap2; cp -R "$O" "$AP2"; mkdir -p "$T/apdata/state/lock.d"; echo $$ > "$T/apdata/state/lock.d/pid"
MARU_MIGRATE_LOCK_TRIES=1 MARU_MIGRATE_LOCK_PAUSE=0 "$PY" -I "$REPO/scripts/mem-migrate-scope.py" "$AP2" --apply --data "$T/apdata" >/dev/null 2>&1; rc=$?
check "apply: 다른 쪽이 잠금을 쥐고 있으면 쓰지 않고 실패" sh -c '[ "$1" != 0 ] && ! grep -q "^  load: " "$2/feedback-x.md"' _ "$rc" "$AP2"
rm -rf "$T/apdata/state/lock.d"
AP3=$T/ap3; cp -R "$O" "$AP3"
check "apply: 모델 다듬기 중 파일이 바뀌면 그 파일만 건너뜀" "$PY" -I -c '
import importlib.util, sys, os
spec = importlib.util.spec_from_file_location("mms", sys.argv[1] + "/scripts/mem-migrate-scope.py"); m = importlib.util.module_from_spec(spec); sys.path.insert(0, sys.argv[1] + "/scripts"); spec.loader.exec_module(m)
d = sys.argv[2]
def fake(plans, raws):
    with open(os.path.join(d, "feedback-x.md"), "a") as f: f.write("\n동시에 바뀐 줄\n")
    return 0
m.haiku_refine = fake
rc = m.main(["x", d, "--apply", "--model", "haiku", "--data", sys.argv[3]])
assert rc == 0
assert "load:" not in open(os.path.join(d, "feedback-x.md")).read()
assert "  load: " in open(os.path.join(d, "user-y.md")).read()' "$REPO" "$AP3" "$T/apdata" 2>/dev/null
check "rewrite: description 의 큰따옴표가 이스케이프 없이 안전하게 쓰임" "$PY" -I -c '
import importlib.util, sys
spec = importlib.util.spec_from_file_location("mms", sys.argv[1] + "/scripts/mem-migrate-scope.py"); m = importlib.util.module_from_spec(spec); sys.path.insert(0, sys.argv[1] + "/scripts"); spec.loader.exec_module(m)
import recall
raw = "---\nname: a\ndescription: \"옛 설명\"\nmetadata:\n  type: feedback\n---\n본문\n"
pl = {"desc": "그는 \"배포\" 와 a\\b 를 말한다", "old_desc": "옛 설명", "has": {"load": 0, "scope": 0, "cues": 0}, "load": "scope", "scope": "global", "cues": []}
new = m.rewrite(raw, pl)
assert "\\" not in new.split("---")[1], new
assert recall.parse_front(new)[0]["description"] == "그는 \x27배포\x27 와 ab 를 말한다", recall.parse_front(new)[0]["description"]' "$REPO"

echo "== 가드"
check "추적 파일에 개인 절대 경로가 없음" sh -c '! grep -Il "/Us""ers/" "$1"/scripts/startmem.py "$1"/scripts/inbox.py "$1"/scripts/mem-migrate-scope.py "$1"/scripts/test-store.sh | grep -q .' _ "$REPO"
echo
if [ "$FAIL" = 0 ]; then echo "test-store: OK ($N 항목)"; exit 0; else echo "test-store: $FAIL/$N 실패"; exit 1; fi
