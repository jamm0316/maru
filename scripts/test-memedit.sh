#!/bin/bash
# @MX:NOTE 기억 보기 「말로 고치기」(scripts/mem-edit.sh)의 회귀 시험
# @MX:SPEC docs/specs/memory-loop.md
# 실제 홈·기억 폴더·data/·~/.claude 는 건드리지 않는다: HOME/MARU_*/PROJECTS 를 mktemp 폴더로 강제한다.
# 진짜 claude 는 부르지 않는다(MEMEDIT_FAKE_MODEL + MEMEDIT_ALLOW_FAKE 시험 훅). 0=통과 1=실패.
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
REAL_HOME=${HOME:-}
T=$(mktemp -d 2>/dev/null) || { echo "mktemp 실패" >&2; exit 1; }
T=$(cd "$T" && pwd -P)
case "$T" in ""|/|"$REAL_HOME"|"$REAL_HOME"/*|"$REPO"|"$REPO"/*) echo "임시 경로가 아님: $T — 종료" >&2; exit 1;; esac
trap 'case "$T" in /*/*) rm -rf "$T";; esac' EXIT

FAIL=0; N=0
ok()   { N=$((N+1)); echo "  ok   $*"; }
bad()  { N=$((N+1)); FAIL=$((FAIL+1)); echo "  FAIL $*"; }
check() { local name=$1; shift; if "$@"; then ok "$name"; else bad "$name"; fi; }
has() { case "$1" in *"$2"*) return 0;; *) return 1;; esac; }

find_real() {
  local t=$1 d
  for d in /Library/Developer/CommandLineTools/usr/bin /opt/homebrew/bin /usr/local/bin /usr/bin; do
    [ -x "$d/$t" ] || continue
    case $t in python3) "$d/$t" -c 'pass' >/dev/null 2>&1 </dev/null || continue ;; git) "$d/$t" --version >/dev/null 2>&1 </dev/null || continue ;; esac
    printf '%s' "$d/$t"; return 0
  done
  return 1
}
REAL_PY=$(find_real python3) || { echo "동작하는 python3 없음 — 시험 불가" >&2; exit 1; }
REAL_GIT=$(find_real git) || { echo "동작하는 git 없음 — 시험 불가" >&2; exit 1; }
JQ_DIR=$(dirname "$(command -v jq 2>/dev/null || echo /usr/bin/jq)")
mkdir -p "$T/good" "$T/home" "$T/work"
printf '%s\n' '#!/bin/sh' "exec \"$REAL_PY\" \"\$@\"" > "$T/good/python3"
printf '%s\n' '#!/bin/sh' "exec \"$REAL_GIT\" \"\$@\"" > "$T/good/git"
chmod +x "$T/good/python3" "$T/good/git"
EXTRA=$T/good
if ! command -v md5 >/dev/null 2>&1; then # 맥이 아닌 곳(리눅스)에서만: md5 -q / md5 -r 흉내
  mkdir -p "$T/md5"
  cat > "$T/md5/md5" <<'EOF'
#!/bin/sh
case "$1" in -q) shift; if [ $# -eq 0 ]; then md5sum | cut -d' ' -f1; else md5sum "$@" | cut -d' ' -f1; fi;; -r) shift; md5sum "$@" | sed 's/^\([0-9a-f]*\)  /\1 /';; *) md5sum "$@";; esac
EOF
  chmod +x "$T/md5/md5"; EXTRA=$T/md5
fi

FAKE_HOME=$T/home
PROJ=$FAKE_HOME/.claude/projects
SLUG=$(printf '%s' "$REPO" | sed 's/[^A-Za-z0-9]/-/g')
MEM=$PROJ/$SLUG/memory
DATA=$T/data
BASEPATH=$EXTRA:/usr/bin:/bin:/usr/sbin:/sbin:$JQ_DIR

# 가짜 모델: FAKE_ACT 에 따라 고른 파일·색인·다른 파일을 고친다. 받은 프롬프트는 $T/prompt.txt 에 남긴다.
cat > "$T/fakemodel.sh" <<'EOF'
#!/bin/bash
cat > "$FAKE_T/prompt.txt"
case "${FAKE_ACT:-}" in
  body) printf '%s\n' '더한 줄' >> "$FAKE_FILE"; echo "본문에 한 줄을 더했습니다";;
  desc) sed -i.bak 's/^description: .*/description: 새 설명/' "$FAKE_FILE"; sed -i.bak 's/(note.md) — .*/(note.md) — 새 설명/' "$FAKE_INDEX"; rm -f "$FAKE_FILE.bak" "$FAKE_INDEX.bak"; echo "설명을 바꿨습니다";;
  other) printf '%s\n' '몰래' >> "$(dirname "$FAKE_FILE")/other.md"; echo "다른 것도";;
  idxother) sed -i.bak 's/(other.md) — .*/(other.md) — 바뀜/' "$FAKE_INDEX"; rm -f "$FAKE_INDEX.bak"; printf '%s\n' x >> "$FAKE_FILE"; echo "색인 다른 줄";;
  newfile) printf '%s\n' '---' 'name: n' '---' > "$(dirname "$FAKE_FILE")/new.md"; echo "새 파일";;
  break) sed -i.bak '/^name:/d' "$FAKE_FILE"; rm -f "$FAKE_FILE.bak"; echo "머리말 깨짐";;
  verified) sed -i.bak 's/^metadata:$/metadata:\n  verified: user@2026-01-01/' "$FAKE_FILE"; rm -f "$FAKE_FILE.bak"; echo "verified 씀";;
  none) echo "뜻이 모호해 고치지 않았습니다";;
  answer) echo "답: 본문에 [[slug]] 링크가 없어서 가리키는 기억이 없습니다.";;
  slow) printf '%s\n' '느린 줄' >> "$FAKE_FILE"; sleep 30; echo "늦음";;
  fail) echo "boom"; exit 1;;
esac
exit 0
EOF
chmod +x "$T/fakemodel.sh"

reset_mem() {
  rm -rf "$MEM" "$DATA"; mkdir -p "$MEM" "$DATA/state" "$DATA/logs"
  printf '%s\n' '- [노트](note.md) — 시험용 기억' '- [다른](other.md) — 다른 기억' > "$MEM/MEMORY.md"
  printf '%s\n' '---' 'name: note' 'description: 시험' 'metadata:' '  type: user' '---' '본문' > "$MEM/note.md"
  printf '%s\n' '---' 'name: other' 'description: 다른' 'metadata:' '  type: user' '---' '다른 본문' > "$MEM/other.md"
}
run() { # run <mode> <file> <지시> [ENV=값...]
  local m=$1 f=$2 i=$3; shift 3
  printf '%s' "$i" | env -i HOME="$FAKE_HOME" PATH="$BASEPATH" MARU_PATH_PREFIX= MARU_TOOL_DIRS="$T/good" MARU_DATA="$DATA" MARU_WORK="$T/work" \
    PROJECTS="$PROJ" TMPDIR="$T" MARU_LANG=ko MEMEDIT_FAKE_MODEL="$T/fakemodel.sh" MEMEDIT_ALLOW_FAKE=yes-i-am-testing FAKE_T="$T" "$@" \
    bash "$REPO/scripts/mem-edit.sh" "$m" "$f" 2>&1
}
snap() { "$REAL_PY" -I -c 'import hashlib,os,sys
r=sys.argv[1]; h=hashlib.md5()
for d,_,fs in sorted(os.walk(r)):
    for f in sorted(fs):
        if f in ("INDEX.txt","MEMORY.md"): continue
        p=os.path.join(d,f); h.update(p.encode()); h.update(open(p,"rb").read())
print(h.hexdigest())' "$MEM"; }

echo "== 정적 검사"
check "bash -n mem-edit.sh" bash -n "$REPO/scripts/mem-edit.sh"

echo "== 입력 거부"
reset_mem
out=$(run edit ../x.md "지시"); rc=$?; check "경로가 든 이름 거부(rc=2)" [ $rc = 2 ]
out=$(run edit MEMORY.md "지시"); rc=$?; check "색인 이름 거부(rc=2)" [ $rc = 2 ]
out=$(run edit none.md "지시"); rc=$?; check "없는 파일 거부(rc=2)" [ $rc = 2 ]
out=$(run edit note.md "   "); rc=$?; check "빈 지시 거부(rc=2)" [ $rc = 2 ]
long=$(printf 'x%.0s' $(seq 1 2001)); out=$(run edit note.md "$long"); rc=$?; check "2000자 넘는 지시 거부(rc=2)" [ $rc = 2 ]
ln -s "$MEM/other.md" "$MEM/link.md"; out=$(run edit link.md "지시"); rc=$?; check "링크 파일 거부(rc=2)" [ $rc = 2 ]; rm -f "$MEM/link.md"

echo "== 고치기"
reset_mem
out=$(run edit note.md "끝에 한 줄 더해 줘" FAKE_ACT=body); rc=$?
check "본문 고침 rc=0" [ $rc = 0 ]
check "모델 한 줄 요약을 낸다" has "$out" "본문에 한 줄을 더했습니다"
check "파일에 줄이 더해짐" grep -q '^더한 줄$' "$MEM/note.md"
check "프롬프트에 사용자 지시가 들어감" grep -q '끝에 한 줄 더해 줘' "$T/prompt.txt"
check "프롬프트에 고칠 파일 경로" grep -q "$MEM/note.md" "$T/prompt.txt"
check "되돌리기 자료가 남음" [ -f "$DATA/state/mem-edit/prev/note.md" ]
check "이력 저장소에 커밋" sh -c 'GIT_DIR="$1/history.git" "$2" log --oneline 2>/dev/null | grep -q "mem-edit: note.md"' _ "$DATA" "$REAL_GIT"
check "잠금이 풀림" [ ! -d "$DATA/state/lock.d" ]

echo "== 되돌리기"
out=$(run undo note.md ""); rc=$?
check "되돌리기 rc=0" [ $rc = 0 ]
check "본문이 원래대로" sh -c '! grep -q "^더한 줄$" "$1"' _ "$MEM/note.md"
check "되돌리기 자료를 지움" [ ! -e "$DATA/state/mem-edit/last" ]
out=$(run undo note.md ""); rc=$?; check "두 번째 되돌리기는 거부(rc=2)" [ $rc = 2 ]
out=$(run edit note.md "더해" FAKE_ACT=body); printf '%s\n' '사용자가 또 고침' >> "$MEM/note.md"
out=$(run undo note.md ""); rc=$?; check "그 뒤에 또 바뀌었으면 되돌리지 않음(rc=2)" [ $rc = 2 ]
check "사용자의 뒤 변경은 그대로" grep -q '사용자가 또 고침' "$MEM/note.md"

echo "== 설명과 색인 줄"
reset_mem
out=$(run edit note.md "설명을 바꿔" FAKE_ACT=desc); rc=$?
check "설명 고침 rc=0" [ $rc = 0 ]
check "파일 설명이 바뀜" grep -q '^description: 새 설명$' "$MEM/note.md"
IDXF=$MEM/INDEX.txt; [ -f "$IDXF" ] || IDXF=$MEM/MEMORY.md
check "전체 색인의 그 줄이 바뀜" grep -q '(note.md) — 새 설명' "$IDXF"
out=$(run undo note.md ""); rc=$?
check "되돌리면 색인 줄도 원래대로" sh -c '[ $1 = 0 ] && grep -q "(note.md) — 시험용 기억" "$2"' _ $rc "$IDXF"

echo "== 되돌림(바뀐 곳이 허용 밖)"
for act in other idxother newfile break; do
  reset_mem; before=$(snap)
  out=$(run edit note.md "고쳐" FAKE_ACT=$act); rc=$?
  check "$act: rc=11" [ $rc = 11 ]
  check "$act: 기억 폴더가 원래대로" [ "$(snap)" = "$before" ]
  check "$act: 되돌리기 자료 없음" [ ! -e "$DATA/state/mem-edit/last" ]
done
check "새로 만든 파일도 지움" [ ! -e "$MEM/new.md" ]

echo "== 모델 실패·변경 없음·verified"
reset_mem; before=$(snap)
out=$(run edit note.md "고쳐" FAKE_ACT=fail); rc=$?; check "모델 실패 rc=11" [ $rc = 11 ]; check "모델 실패: 원래대로" [ "$(snap)" = "$before" ]
out=$(run edit note.md "고쳐" FAKE_ACT=none); rc=$?; check "변경 없음 rc=10" [ $rc = 10 ]; check "변경 없음: 모델의 까닭을 낸다" has "$out" "뜻이 모호해"
out=$(run edit note.md "고쳐" FAKE_ACT=verified); rc=$?
check "모델이 쓴 verified 는 지운다(R19)" sh -c '! grep -q "verified:" "$1"' _ "$MEM/note.md"

echo "== 세션이 직접 만든 기억(INDEX.txt 에 없음)은 맞춘 뒤 고친다(R45)"
reset_mem
printf '%s\n' '- [노트](note.md) — 시험용 기억' '- [다른](other.md) — 다른 기억' '- [지운](gone.md) — 세션이 지운 기억' > "$MEM/INDEX.txt"
printf '%s\n' '# 마루 기억 — 자동 생성. 직접 고치지 않는다(전체 목록은 INDEX.txt, 찾기는 `maru recall <말>`)' '- [노트](note.md) — 시험용 기억' > "$MEM/MEMORY.md"
printf '%s\n' '---' 'name: session-made' 'description: 세션이 직접 쓴 기억' 'metadata:' '  type: feedback' '---' '본문' > "$MEM/session-made.md"
out=$(run edit note.md "더해" FAKE_ACT=body); rc=$?
check "어긋난 색인이어도 고치기 rc=0" [ $rc = 0 ]
check "INDEX.txt 에 세션이 만든 기억 줄이 생김" grep -q '(session-made.md)' "$MEM/INDEX.txt"
check "INDEX.txt 에서 없는 파일 줄을 뺌" sh -c '! grep -q "(gone.md)" "$1"' _ "$MEM/INDEX.txt"
check "맞춘 것을 이력에 커밋" sh -c 'GIT_DIR="$1/history.git" "$2" log --oneline 2>/dev/null | grep -q "reconcile:"' _ "$DATA" "$REAL_GIT"
check "로그에 맞춘 파일" grep -q '색인 맞춤: add session-made.md' "$DATA/logs/mem-edit.log"
check "reflect.sh 는 사전 검사 앞에서 맞춘다" sh -c 'a=$(grep -n "^mem_reconcile" "$1/scripts/reflect.sh" | cut -d: -f1); b=$(grep -n "pre=\$(mem_validate" "$1/scripts/reflect.sh" | cut -d: -f1); [ -n "$a" ] && [ "$a" -lt "$b" ]' _ "$REPO"
check "dream.sh 는 스냅샷 앞에서 맞춘다" sh -c 'a=$(grep -n "^mem_reconcile" "$1/scripts/dream.sh" | cut -d: -f1); b=$(grep -n "^txn_begin" "$1/scripts/dream.sh" | cut -d: -f1); [ -n "$a" ] && [ "$a" -lt "$b" ]' _ "$REPO"

echo "== 맞추기는 다른 줄을 건드리지 않는다"
reset_mem
printf '%s\n' '## 상시' '- [노트](note.md) — 시험용 기억' '## 일' '- [노트 다시](note.md) — 둘째 줄' '메모: 형식은 (README.md) 참고' '- [다른](other.md) — 다른 기억' > "$MEM/INDEX.txt"
printf '%s\n' '---' 'name: s2' 'description: 새' 'metadata:' '  type: user' '---' 'x' > "$MEM/s2.md"
"$REAL_PY" -I "$REPO/scripts/memindex.py" reconcile "$MEM" >/dev/null
check "같은 파일의 둘째 줄을 둔다" grep -q '노트 다시' "$MEM/INDEX.txt"
check "산문 줄을 둔다" grep -q '(README.md) 참고' "$MEM/INDEX.txt"
check "제목 줄을 둔다" grep -q '^## 일$' "$MEM/INDEX.txt"
check "빠진 파일을 끝에 더한다" sh -c '[ "$(tail -n 1 "$1")" != "" ] && tail -n 1 "$1" | grep -q "(s2.md)"' _ "$MEM/INDEX.txt"
o2=$("$REAL_PY" -I "$REPO/scripts/memindex.py" reconcile "$MEM"); check "맞은 뒤 다시 돌리면 아무것도 안 함" [ -z "$o2" ]
"$REAL_PY" -c 'import sys
open(sys.argv[1],"a").write("".join("- [채움%d](note.md) — x\n" % i for i in range(200)))' "$MEM/INDEX.txt"
printf '%s\n' '---' 'name: s3' 'description: 새' '---' 'x' > "$MEM/s3.md"
o3=$("$REAL_PY" -I "$REPO/scripts/memindex.py" reconcile "$MEM"); check "상한을 넘기면 더하지 않음(skip-cap)" has "$o3" "skip-cap s3.md"

echo "== 되돌리기는 다른 색인 줄이 바뀌어도 된다"
reset_mem
printf '%s\n' '- [노트](note.md) — 시험용 기억' '- [다른](other.md) — 다른 기억' > "$MEM/INDEX.txt"
out=$(run edit note.md "설명" FAKE_ACT=desc)
printf '%s\n' '- [세션](sess.md) — 세션이 더한 줄' >> "$MEM/INDEX.txt"; printf '%s\n' '---' 'name: sess' '---' 'x' > "$MEM/sess.md"
out=$(run undo note.md ""); rc=$?
check "다른 줄이 더해져도 되돌리기 rc=0" [ $rc = 0 ]
check "그 기억의 색인 줄만 원래대로" grep -q '(note.md) — 시험용 기억' "$MEM/INDEX.txt"
check "세션이 더한 줄은 남는다" grep -q '(sess.md)' "$MEM/INDEX.txt"

echo "== 사전 검사 실패는 까닭을 낸다"
reset_mem; printf '%s\n' '- [유령](ghost.md) — x' >> "$MEM/MEMORY.md"
out=$(run edit note.md "더해" FAKE_ACT=body); rc=$?
check "검사 실패 rc=13" [ $rc = 13 ]
check "까닭(어느 파일, 무엇)을 보인다" has "$out" "ghost.md"
reset_mem; printf '%s\n' '머리말 없음' > "$MEM/bad.md"; printf '%s\n' '- [나쁨](bad.md) — x' >> "$MEM/MEMORY.md"
out=$(run edit note.md "더해" FAKE_ACT=body); rc=$?
check "다른 파일의 머리말이 틀려도 고치기는 된다(R51)" [ $rc = 0 ]

echo "== 질문에는 답만 한다"
reset_mem
out=$(run edit note.md "연결된 기억이 없는 건가?" FAKE_ACT=answer); rc=$?
check "질문 rc=10(바꾼 것 없음)" [ $rc = 10 ]
check "답을 그대로 낸다" has "$out" "답: 본문에 [[slug]] 링크가 없어서"
check "프롬프트에 질문이면 답만 하라는 규칙" grep -q '질문이면' "$T/prompt.txt"

echo "== 중단(앱의 시간 초과 TERM)"
reset_mem; before=$(snap)
( run edit note.md "고쳐" FAKE_ACT=slow > "$T/slow.out" ) & bp=$!
wait_n=0; while ! grep -q '^느린 줄$' "$MEM/note.md" 2>/dev/null && [ $wait_n -lt 50 ]; do sleep 0.2; wait_n=$((wait_n+1)); done
sp=$(pgrep -f "mem-edit.sh edit note.md" | head -1)
[ -n "$sp" ] && kill -TERM "$sp"; pkill -TERM -f "$T/fakemodel.sh" 2>/dev/null; pkill -TERM -f "sleep 30" 2>/dev/null
wait $bp 2>/dev/null
check "TERM 으로 끝나도 기억 폴더가 원래대로" [ "$(snap)" = "$before" ]
check "TERM 뒤 잠금이 풀림" [ ! -d "$DATA/state/lock.d" ]
check "TERM 뒤 되돌리기 자료 없음" [ ! -e "$DATA/state/mem-edit/last" ]

echo "== 사용자가 직접 고치기·지우기(모델 없음, projects R14)"
h() { "$REAL_PY" -I -c 'import hashlib,sys;print(hashlib.sha256(open(sys.argv[1],"rb").read()).hexdigest())' "$MEM/$1"; }
ix() { [ -f "$MEM/INDEX.txt" ] && echo "$MEM/INDEX.txt" || echo "$MEM/MEMORY.md"; }
js() { "$REAL_PY" -I -c 'import json,sys;print(json.dumps(dict(zip(sys.argv[1::2],sys.argv[2::2]))))' "$@"; }
reset_mem; before=$(cat "$MEM/note.md"); rm -f "$T/prompt.txt"
out=$(run set note.md "$(js hash "$(h note.md)" desc '새 한 줄: 값' body $'첫 줄 https://example.com/a/very/long/path/that/is/not/a/secret/0123456789\n둘째 줄')"); rc=$?
check "set rc=0" [ $rc = 0 ]
check "모델을 부르지 않는다" [ ! -e "$T/prompt.txt" ]
check "본문이 바뀐다" [ "$(tail -n 1 "$MEM/note.md")" = "둘째 줄" ]
check "설명은 따옴표로 감싼다" grep -qx 'description: "새 한 줄: 값"' "$MEM/note.md"
check "사용자가 확인한 날을 남긴다" grep -Eqx '  verified: user@[0-9-]{10}' "$MEM/note.md"
check "색인의 그 줄만 바뀐다" sh -c 'grep -qF "(note.md) — 새 한 줄: 값" "$1" && grep -qF "(other.md) — 다른 기억" "$1"' _ "$(ix)"
out=$(run undo note.md ""); rc=$?
check "set 되돌리기는 글자 그대로" [ $rc = 0 -a "$(cat "$MEM/note.md")" = "$before" ]
check "색인도 되돌아온다" grep -qF "(note.md) — 시험용 기억" "$(ix)"
out=$(run set note.md "$(js hash 0000 body 'x')"); rc=$?
check "연 뒤에 바뀐 기억은 덮지 않는다(rc=4)" [ $rc = 4 -a "$(cat "$MEM/note.md")" = "$before" ]
out=$(run set note.md "$(js hash "$(h note.md)" body '  ')"); rc=$?
check "빈 본문은 거부" [ $rc = 11 -a "$(cat "$MEM/note.md")" = "$before" ]
out=$(run set note.md "$(js hash "$(h note.md)" body "key sk-ant-api03-$(printf 'a1B2%.0s' $(seq 1 12))")"); rc=$?
check "비밀값처럼 보이는 글은 거부(rc=6)" [ $rc = 6 -a "$(cat "$MEM/note.md")" = "$before" ]
out=$(run drop note.md "$(js hash "$(h note.md)")"); rc=$?
check "지우기는 폐기 표시이고 파일은 남는다" sh -c '[ "$1" = 0 ] && grep -qx "  status: deprecated" "$2"' _ $rc "$MEM/note.md"
out=$(run undo note.md ""); rc=$?
check "지우기 되돌리기" [ $rc = 0 -a "$(cat "$MEM/note.md")" = "$before" ]
printf '%s\n' '---' 'name: note' '---' '본문' > "$MEM/note.md"
out=$(run drop note.md "$(js hash "$(h note.md)")"); rc=$?
check "metadata 가 없던 기억도 지운다" sh -c '[ "$1" = 0 ] && grep -qx "metadata:" "$2" && grep -qx "  status: deprecated" "$2"' _ $rc "$MEM/note.md"

echo "== 잠금"
reset_mem; mkdir -p "$DATA/state/lock.d"; sh -c 'sleep 60' & lp=$!; echo $lp > "$DATA/state/lock.d/pid"
out=$(run edit note.md "고쳐" FAKE_ACT=body MEMEDIT_LOCK_TRIES=1); rc=$?
kill $lp 2>/dev/null; wait $lp 2>/dev/null
check "회고가 잠금을 쥐면 rc=12" [ $rc = 12 ]
check "잠금 중에는 고치지 않음" sh -c '! grep -q "^더한 줄$" "$1"' _ "$MEM/note.md"

echo
echo "결과: $((N-FAIL))/$N 통과"
[ $FAIL -eq 0 ]
