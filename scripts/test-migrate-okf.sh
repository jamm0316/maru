#!/bin/bash
# @MX:NOTE 기존 기억의 OKF 머리말 이전 도구(mem-migrate-okf.sh, memmeta.py migrate) 회귀 시험
# @MX:SPEC docs/specs/memory-loop.md
# 실제 홈·기억 폴더·data/·~/.claude 는 건드리지 않는다: HOME/MARU_*/PROJECTS 를 mktemp 폴더로 강제하고 임시 경로가 아니면 종료한다.
# 0=통과 1=실패
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
REAL_HOME=${HOME:-}
T=$(mktemp -d 2>/dev/null) || { echo "mktemp 실패" >&2; exit 1; }
T=$(cd "$T" && pwd -P)
case "$T" in ""|/|"$REAL_HOME"|"$REAL_HOME"/*|"$REPO"|"$REPO"/*) echo "임시 경로가 아님: $T — 종료" >&2; exit 1;; esac
[ -d "$T" ] && [ -w "$T" ] || { echo "임시 폴더 이상 — 종료" >&2; exit 1; }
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
    case $t in
      python3) "$d/$t" -c 'pass' >/dev/null 2>&1 </dev/null || continue ;;
      git)     "$d/$t" --version >/dev/null 2>&1 </dev/null || continue ;;
    esac
    printf '%s' "$d/$t"; return 0
  done
  return 1
}
REAL_PY=$(find_real python3) || { echo "동작하는 python3 없음 — 시험 불가" >&2; exit 1; }
REAL_GIT=$(find_real git) || { echo "동작하는 git 없음 — 시험 불가" >&2; exit 1; }
JQ_DIR=$(dirname "$(command -v jq 2>/dev/null || echo /usr/bin/jq)")
mkdir -p "$T/good" "$T/home" "$T/work" "$T/shim"
printf '%s\n' '#!/bin/sh' "exec \"$REAL_PY\" \"\$@\"" > "$T/good/python3"
printf '%s\n' '#!/bin/sh' "exec \"$REAL_GIT\" \"\$@\"" > "$T/good/git"
chmod +x "$T/good/python3" "$T/good/git"
# md5(맥 전용)가 없는 호스트(리눅스)에서는 md5sum 으로 같은 출력을 내는 대용품을 시험 안에서만 쓴다
if ! command -v md5 >/dev/null 2>&1; then
  cat > "$T/shim/md5" <<'EOS'
#!/bin/sh
if [ "$1" = -r ]; then shift; for f in "$@"; do md5sum "$f" | sed 's/  / /'; done
elif [ "$1" = -q ]; then md5sum | cut -d' ' -f1
else md5sum "$@"; fi
EOS
  chmod +x "$T/shim/md5"
fi
PY=$REAL_PY
MM="$REPO/scripts/memmeta.py"
SH="$REPO/scripts/mem-migrate-okf.sh"

FAKE_HOME=$T/home
PROJ=$FAKE_HOME/.claude/projects
SLUG=$(printf '%s' "$REPO" | sed 's/[^A-Za-z0-9]/-/g')
MEM=$PROJ/$SLUG/memory
DATA=$T/data
BASEPATH=$T/shim:/usr/bin:/bin:/usr/sbin:/sbin:$JQ_DIR
run_env() {
  local extra=()
  while [ "$1" != "--" ]; do extra+=("$1"); shift; done; shift
  env -i HOME="$FAKE_HOME" PATH="$BASEPATH" MARU_PATH_PREFIX= MARU_TOOL_DIRS="$T/good" MARU_DATA="$DATA" MARU_WORK="$T/work" \
    PROJECTS="$PROJ" TMPDIR="$T" ${extra[@]+"${extra[@]}"} "$@" 2>&1
}
age() { "$PY" -c 'import os,sys,time;t=time.time()-float(sys.argv[2])*86400;os.utime(sys.argv[1],(t,t))' "$1" "$2"; }
mt() { "$PY" -c 'import os,sys;print(os.stat(sys.argv[1]).st_mtime_ns)' "$1"; }
sums() { (cd "$MEM" && find . -type f | sort | while read -r f; do printf '%s ' "$f"; cksum < "$f"; done); }
reset() {
  rm -rf "$MEM" "$DATA/state" "$DATA/logs" "$DATA/history.git"; mkdir -p "$MEM" "$DATA/state" "$DATA/logs"
  printf '%s\n' '# 색인' '' '## 기본' '- [a](a.md) — 가' '- [b](b.md) — 나' '- [c](c.md) — 다' '- [d](d.md) — 라' '- [e](e.md) — 마' > "$MEM/MEMORY.md"
  # a: source 줄 + originSessionId + 만료 의심 글
  printf '%s\n' '---' 'name: a' 'description: 가' 'originSessionId: c0958fbb-1111-2222-3333-444455556666' 'metadata:' '  type: project' '  tags: [x]' '  source: journal 2026-11-30, 2026-12-01' '---' \
    '본문 한 줄. (2026-12-20 기준 만료 의심)' '확인 필요: 다른 기억과 충돌' '이후 (2026-12-05 기준 만료 의심) 글' > "$MEM/a.md"
  # b: metadata 블록 없음, originSessionId 만
  printf '%s\n' '---' 'name: b' 'description: 나' 'originSessionId: 0a1b2c3d-aaaa-bbbb-cccc-ddddeeeeffff' '---' '본문' > "$MEM/b.md"
  # c: 이미 새 키 있음
  printf '%s\n' '---' 'name: c' 'description: 다' 'metadata:' '  type: user' '  status: stable' '  source: journal 2026-11-01' '---' '본문' > "$MEM/c.md"
  # d: 바꿀 것 없음
  printf '%s\n' '---' 'name: d' 'description: 라' 'metadata:' '  type: user' '---' '본문' > "$MEM/d.md"
  # e: 날짜 7개
  printf '%s\n' '---' 'name: e' 'description: 마' 'metadata:' '  type: project' '  source: journal 2026-11-01, 2026-11-02, 2026-11-03, 2026-11-04, 2026-11-05, 2026-11-06, 2026-11-07' '---' '본문' > "$MEM/e.md"
  age "$MEM/a.md" 40; age "$MEM/b.md" 10; age "$MEM/e.md" 5
}
MIG() { run_env -- bash "$SH" "$@"; }

echo "== 구문"
check "bash -n mem-migrate-okf.sh/test-migrate-okf.sh" sh -c 'for f in mem-migrate-okf.sh test-migrate-okf.sh; do bash -n "$1/scripts/$f" || exit 1; done' _ "$REPO"
check "py_compile memmeta.py" "$PY" -I -c 'import ast,sys;ast.parse(open(sys.argv[1]).read())' "$MM"

echo "== 미리보기"
reset; before=$(sums); ma=$(mt "$MEM/a.md")
o=$(MIG); rc=$?
check "미리보기 종료 0" [ "$rc" = 0 ]
check "미리보기는 파일을 바꾸지 않음" [ "$before" = "$(sums)" ] && [ "$ma" = "$(mt "$MEM/a.md")" ]
check "집계: 바꿀 파일 3 / 전체 5" has "$o" "바꿀 파일 3 / 전체 5"
check "집계: sources 3(journal 2, session 2)" has "$o" "sources 추가 3 (journal 2, session 2)"
check "집계: stale_after 1" has "$o" "stale_after 추가 1"
check "집계: 이미 새 키 1" has "$o" "건너뜀(이미 새 키 있음) 1"
check "U-1: project 2개 중 기한 지남 1개(수정 40일 전만)" has "$o" "project 2개에 수정일+30일을 붙이면 기한 지남 1개"
check "파일별 줄에 sources 와 source 줄 삭제" has "$o" "a.md: sources=[journal:2026-11-30, journal:2026-12-01, session:c0958fbb]; source 줄 삭제; stale_after=2026-12-05"
check "맨 끝에 memmeta check 한 줄" has "$o" "지금 기억 폴더 memmeta check: 통과"
check "미리보기가 이력 저장소를 만들지 않음" [ ! -d "$DATA/history.git" ]

echo "== 적용"
reset; ma=$(mt "$MEM/a.md"); mb=$(mt "$MEM/b.md"); me=$(mt "$MEM/e.md"); cs=$(cksum < "$MEM/c.md"); ds=$(cksum < "$MEM/d.md")
o=$(MIG --apply); rc=$?
check "적용 종료 0" [ "$rc" = 0 ]
check "source 줄이 sources 로 바뀌고 옛 줄 삭제" grep -q '^  sources: \[journal:2026-11-30, journal:2026-12-01, session:c0958fbb\]$' "$MEM/a.md" && ! grep -q '^  source:' "$MEM/a.md"
check "originSessionId 원래 키는 그대로" grep -q '^originSessionId: c0958fbb-1111-2222-3333-444455556666$' "$MEM/a.md"
check "만료 의심 글이 stale_after(가장 이른 날짜)로 바뀌고 본문 글 삭제" grep -q '^  stale_after: 2026-12-05$' "$MEM/a.md" && ! grep -q '만료 의심' "$MEM/a.md"
check "본문의 확인 필요 줄은 그대로" grep -q '^확인 필요: 다른 기억과 충돌$' "$MEM/a.md"
check "본문 줄 끝 공백이 남지 않음" sh -c '! grep -q " $" "$1"' _ "$MEM/a.md"
check "metadata 블록 없는 파일은 닫는 --- 앞에 새로 만듦" sh -c 'sed -n 4,6p "$1" | tr "\n" "|" | grep -q "^originSessionId: 0a1b2c3d-aaaa-bbbb-cccc-ddddeeeeffff|metadata:|  sources: \[session:0a1b2c3d\]|$"' _ "$MEM/b.md"
check "날짜 7개는 최근 5개만(session 은 자리가 없어 빠짐)" grep -q '^  sources: \[journal:2026-11-03, journal:2026-11-04, journal:2026-11-05, journal:2026-11-06, journal:2026-11-07\]$' "$MEM/e.md"
check "이미 새 키 있는 파일·바꿀 것 없는 파일은 그대로" [ "$cs" = "$(cksum < "$MEM/c.md")" ] && [ "$ds" = "$(cksum < "$MEM/d.md")" ]
check "수정 시각 보존" [ "$ma" = "$(mt "$MEM/a.md")" ] && [ "$mb" = "$(mt "$MEM/b.md")" ] && [ "$me" = "$(mt "$MEM/e.md")" ]
check "generated/verified/status 를 붙이지 않음" sh -c '! grep -Eq "^  (generated|verified|status):" "$1/a.md" "$1/b.md" "$1/e.md"' _ "$MEM"
check "결과가 memmeta check 통과" "$PY" -I "$MM" check "$MEM"
check "이력 저장소에 'OKF 머리말 이전' 커밋" sh -c 'git --git-dir="$1/history.git" log --format=%s | grep -qx "OKF 머리말 이전"' _ "$DATA"
check "잠금(lock.d)을 놓음" [ ! -e "$DATA/state/lock.d" ]
echo "-- 두 번 돌려도 같음"
after1=$(sums); ma1=$(mt "$MEM/a.md")
o=$(MIG --apply); rc=$?
check "두 번째 적용 종료 0·바뀐 파일 0" [ "$rc" = 0 ] && has "$o" "바꿀 파일 0 / 전체 5"
check "두 번째 적용 뒤 내용·수정 시각 동일" [ "$after1" = "$(sums)" ] && [ "$ma1" = "$(mt "$MEM/a.md")" ]

echo "== 사유가 붙은 만료 의심 글, sources 만 있는 파일"
rm -rf "$T/rs"; mkdir -p "$T/rs"
printf '%s\n' '---' 'name: r' 'description: 사유' 'metadata:' '  type: project' '  sources: [session:aaaaaaaa]' '---' '- 항목 (2026-12-05 기준 만료 의심: 끝난 듯)' '본문 (2026-11-20 기준 만료 의심: 옛 버전)' > "$T/rs/r.md"
"$PY" -I "$MM" migrate "$T/rs" --apply >/dev/null
check "사유 붙은 글: 가장 이른 날짜로 stale_after, 사유는 괄호로 남김" grep -q '^  stale_after: 2026-11-20' "$T/rs/r.md" && grep -qF -- '- 항목 (끝난 듯)' "$T/rs/r.md" && grep -qF '본문 (옛 버전)' "$T/rs/r.md" && ! grep -q '만료 의심' "$T/rs/r.md"
check "sources 만 있던 파일: 출처는 그대로 하나" [ "$(grep -c '^  sources:' "$T/rs/r.md")" = 1 ] && grep -q '^  sources: \[session:aaaaaaaa\]$' "$T/rs/r.md"
cp "$T/rs/r.md" "$T/rs/r.1"; "$PY" -I "$MM" migrate "$T/rs" --apply >/dev/null
check "두 번째 실행은 그대로" cmp -s "$T/rs/r.md" "$T/rs/r.1"
check "결과가 check 통과" "$PY" -I "$MM" check "$T/rs"
printf '%s\n' '---' 'name: q' 'description: 괄호' 'metadata:' '  type: project' '---' '- a (2026-10-01 기준 만료 의심: 구버전 (v1))' '본문(2026-12-05 기준 만료 의심: x)' '`(2026-09-01 기준 만료 의심: 코드)`' > "$T/rs/q.md"
"$PY" -I "$MM" migrate "$T/rs" --apply >/dev/null
check "사유 안 괄호 한 겹 허용·앞 공백 없으면 그대로·인라인 코드는 그대로" grep -q '^  stale_after: 2026-10-01' "$T/rs/q.md" && grep -qxF -- '- a (구버전 (v1))' "$T/rs/q.md" && grep -qxF '본문(x)' "$T/rs/q.md" && grep -qxF '`(2026-09-01 기준 만료 의심: 코드)`' "$T/rs/q.md"

echo "== 실패 시 되돌림"
reset; before=$(sums)
# 이미 있는 잘못된 status 값은 mem_validate 가 걸러 이번 적용 전체를 되돌린다
printf '%s\n' '---' 'name: d' 'description: 라' 'metadata:' '  status: draft' '---' '본문' > "$MEM/d.md"
before=$(sums)
o=$(MIG)
check "미리보기가 현재 폴더의 검사 실패를 알림" has "$o" "지금 기억 폴더 memmeta check: 실패 — d.md: status"
o=$(MIG --apply); rc=$?
check "검증 실패로 종료 1·'되돌림' 출력" [ "$rc" = 1 ] && has "$o" "검증 실패 — 되돌림"
check "되돌림 뒤 모든 파일이 처음 그대로" [ "$before" = "$(sums)" ]
check "되돌림 뒤 잠금을 놓음" [ ! -e "$DATA/state/lock.d" ]
check "되돌림이면 이력 커밋 없음" sh -c '! git --git-dir="$1/history.git" log --format=%s 2>/dev/null | grep -qx "OKF 머리말 이전"' _ "$DATA"
# 변환 결과가 check 를 실패시킬 파일은 쓰지 않고 따로 센다
reset
printf '%s\n' '---' 'name: f' 'description: 에프' 'originSessionId: 11112222-3333' 'metadata:' '  type: user' 'metadata:' '  tags: [x]' '---' '본문' > "$MEM/f.md"; printf '%s\n' '- [f](f.md) — 에프' >> "$MEM/MEMORY.md"
o=$(MIG)
check "결과가 check 를 실패시킬 파일은 '검사 실패 예상' 으로 센다" has "$o" "검사 실패 예상: f.md: "

echo "== CRLF(셸의 mem_validate 와 무관하게 변환기만)"
rm -rf "$T/crlf"; mkdir -p "$T/crlf"
printf '%s\r\n' '---' 'name: g' 'description: 지' 'metadata:' '  type: user' '  source: journal 2026-11-30' '---' '본문 (2026-12-05 기준 만료 의심)' > "$T/crlf/g.md"
age "$T/crlf/g.md" 3; mg=$(mt "$T/crlf/g.md")
"$PY" -I "$MM" migrate "$T/crlf" --apply >/dev/null
check "CRLF: 줄 끝 유지(모든 줄이 CR 로 끝남)" sh -c '! grep -vq "$(printf "\r")\$" "$1"' _ "$T/crlf/g.md"
check "CRLF: 변환됨·수정 시각 보존" grep -q 'sources: \[journal:2026-11-30\]' "$T/crlf/g.md" && grep -q 'stale_after: 2026-12-05' "$T/crlf/g.md" && [ "$mg" = "$(mt "$T/crlf/g.md")" ]

echo "== 코드 블록·들여쓰기"
rm -rf "$T/cb"; mkdir -p "$T/cb"
printf '%s\n' '---' 'name: h' 'description: 하' 'metadata:' '  type: user' '  source: journal 2026-11-30' '---' '```' '예시 (2026-12-05 기준 만료 의심)' '```' '본문 (2026-12-06 기준 만료 의심)' > "$T/cb/h.md"
"$PY" -I "$MM" migrate "$T/cb" --apply >/dev/null
check "코드 블록 안의 만료 의심 글은 그대로, 밖의 것만 stale_after" grep -qF '예시 (2026-12-05 기준 만료 의심)' "$T/cb/h.md" && grep -q 'stale_after: 2026-12-06' "$T/cb/h.md" && ! grep -qF '본문 (2026' "$T/cb/h.md"
rm -rf "$T/ind"; mkdir -p "$T/ind"
printf '%s\n' '---' 'name: i' 'description: 아이' 'metadata:' '    type: user' '    source: journal 2026-11-30' '---' '본문' > "$T/ind/i.md"
cp "$T/ind/i.md" "$T/ind/i.orig"
o=$("$PY" -I "$MM" migrate "$T/ind" --apply)
check "들여쓰기가 2칸이 아니면 바꾸지 않고 '건너뜀(들여쓰기)' 로 센다" cmp -s "$T/ind/i.md" "$T/ind/i.orig" && has "$o" "건너뜀(들여쓰기) 1"
rm -rf "$T/tl"; mkdir -p "$T/tl"
printf '%s\n' '---' 'name: tl' 'description: 목록' 'metadata:' '  type: user' '  tags:' '    - a' '    - b' '  source: journal 2026-11-30' '---' '본문' > "$T/tl/tl.md"
o=$("$PY" -I "$MM" migrate "$T/tl" --apply)
check "tags 블록 목록(4칸 '- ' 줄)은 건너뛰지 않고 이전, 목록 줄은 그대로" grep -q '^  sources: \[journal:2026-11-30\]' "$T/tl/tl.md" && grep -q '^    - b$' "$T/tl/tl.md" && ! has "$o" "건너뜀(들여쓰기)" && "$PY" -I "$MM" check "$T/tl"
printf '%s\n' '---' 'name: sl' 'description: 출처 목록' 'metadata:' '  type: user' '  sources:' '    - journal:2026-11-30' '---' '본문' > "$T/tl/sl.md"
check "새 키(sources) 아래의 블록 목록은 여전히 check 실패" sh -c '! "$1" -I "$2" check "$3"' _ "$PY" "$MM" "$T/tl"

echo "== 잠금"
reset; before=$(sums); mkdir -p "$DATA/state/lock.d"; echo $$ > "$DATA/state/lock.d/pid"
o=$(MIG --apply); rc=$?
check "잠금을 못 쥐면 12 로 끝나고 '다른 회고가 도는 중' 을 냄" [ "$rc" = 12 ] && has "$o" "다른 회고가 도는 중"
check "잠금을 못 쥐면 아무것도 바꾸지 않음" [ "$before" = "$(sums)" ]
check "남이 쥔 잠금을 지우지 않음" [ -d "$DATA/state/lock.d" ]
o=$(MIG); rc=$?
check "미리보기도 잠금을 못 쥐면 끝냄" [ "$rc" = 12 ]

echo "== 가드"
check "시험이 쓰는 데이터 폴더는 모두 임시 폴더 안" sh -c 'case "$1" in "$2"/*) exit 0;; esac; exit 1' _ "$DATA" "$T"
check "추적 파일에 개인 절대 경로가 없음" sh -c '! grep -Il "/Us""ers/" "$1/scripts/memmeta.py" "$1/scripts/mem-migrate-okf.sh" "$1/scripts/test-migrate-okf.sh" | grep -q .' _ "$REPO"
echo
if [ "$FAIL" = 0 ]; then echo "test-migrate-okf: OK ($N 항목)"; exit 0; else echo "test-migrate-okf: $FAIL/$N 실패"; exit 1; fi
