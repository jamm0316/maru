#!/bin/bash
# @MX:NOTE 기억 머리말 새 키 검사·verified 정리·폐기 기억 보관의 회귀 시험
# @MX:SPEC docs/specs/memory-loop.md
# memmeta.py 시험: T1 형식 검사, T2 검토 기록(verified) 지우기, T3 폐기 기억 보관, dream 연동. 0=통과 1=실패.
# 실제 홈·기억 폴더·data/·~/.claude 는 건드리지 않는다: HOME/MARU_*/PROJECTS 를 mktemp 폴더로 강제하고 임시 경로가 아니면 종료한다.
# 진짜 claude 는 부르지 않는다(DREAM_FAKE_MODEL + DREAM_ALLOW_FAKE 시험 훅).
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
LIBRUN() { # <셸 코드> [인자...] — lib.sh 를 source 하고 log 를 stdout 으로 돌린다
  local code=$1; shift
  run_env -- bash -c '. "$1/scripts/lib.sh" || exit 9; log() { echo "LOG: $*"; }; shift; '"$code" _ "$REPO" "$@"
}
age() { "$PY" -c 'import os,sys,time;t=time.time()-float(sys.argv[2])*86400;os.utime(sys.argv[1],(t,t))' "$1" "$2"; }
# 기억 파일 만들기: mk <폴더> <이름> <머리말 metadata 줄들(줄바꿈 구분, 2칸 들여쓰기는 호출 쪽)> [본문]
mk() { local d=$1 n=$2 meta=$3 body=${4:-본문}; mkdir -p "$d"; { printf '%s\n' '---' "name: ${n%.md}" 'description: 시험' 'metadata:' '  type: user'; [ -n "$meta" ] && printf '%s\n' "$meta"; printf '%s\n' '---' "$body"; } > "$d/$n"; }
# 검사 한 건: chk <meta 줄> → 종료 코드
chk() { local d="$T/c$N$RANDOM"; mk "$d" a.md "$1"; "$PY" -I "$MM" check "$d" >"$T/chk.out" 2>&1; }
good() { check "통과: $1" chk "$2"; }
badf() { if chk "$2"; then bad "실패해야 함: $1"; else ok "실패: $1 ($(head -c 60 "$T/chk.out"))"; fi; }

echo "== 구문"
check "bash -n lib.sh/reflect.sh/dream.sh/test-memmeta.sh" sh -c 'for f in lib.sh reflect.sh dream.sh test-memmeta.sh; do bash -n "$1/scripts/$f" || exit 1; done' _ "$REPO"
check "py_compile memmeta.py" "$PY" -I -c 'import ast,sys;ast.parse(open(sys.argv[1]).read())' "$MM"

echo "== T1 형식 검사"
FULL=$'  sources: [pr:beta-g-gateway#61, journal:2026-12-03, session:c0958fbb]\n  generated: reflect@2026-12-03\n  verified: user@2026-12-09\n  status: stable\n  stale_after: 2027-01-02'
good "올바른 예시 전부" "$FULL"
good "새 키가 하나도 없는 옛 기억" ""
good "따옴표로 감싼 값" $'  status: "stable"\n  verified: \'user@2026-12-09\''
good "git 커밋 해시 출처" '  sources: [git:5b9d660a1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f]'
badf "접두어 없는 출처" '  sources: [beta-g-gateway#61]'
badf "출처 6개" '  sources: [pr:a, pr:b, pr:c, pr:d, pr:e, pr:f]'
badf "출처 0개" '  sources: []'
badf "여러 줄 목록" $'  sources:\n    - pr:a\n    - pr:b'
badf "verified: bot@…" '  verified: bot@2026-12-09'
badf "status: draft" '  status: draft'
badf "stale_after: 2026-02-30" '  stale_after: 2026-02-30'
badf "generated 형식 오류" '  generated: someone@2026-12-03'
badf "같은 키 두 번" $'  status: stable\n  status: deprecated'
badf "비밀값 모양 출처" '  sources: [url:sk-abcdefghijklmnopqrstuvwxyz0123456789]'
badf "비밀값 모양 출처(긴 영숫자)" '  sources: [file:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnop12]'
# 비밀값 검사: 형식이 정해진 접두어는 건너뛰고 file:/url: 은 조각마다 본다
good "notion 32자 16진수 id" '  sources: [notion:431cda6b86ff80e3a6afdfdfe904ef43]'
good "점 없는 긴 file 경로" '  sources: [file:/Us''ers/x/maru-wt/maru-split-big-files/app/lib/x]'
good "일반 url" '  sources: [url:https://example.com/docs/a-b/c?page=2]'
good "session 8자·pr·jira·journal·user 날짜" '  sources: [session:c0958fbb, pr:beta-g-gateway#61, jira:ABC-123, journal:2026-12-03, user:2026-12-09]'
badf "url 쿼리에 token=" '  sources: [url:https://example.com/a?token=abc123]'
badf "url 쿼리에 api_key=" '  sources: [url:https://example.com/a?x=1&api_key=abc]'
badf "url 에 user:pass@" '  sources: [url:https://user:pass@example.com/a]'
badf "file 경로 조각이 긴 영숫자" '  sources: [file:/a/b/ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnop12/c]'
badf "url 경로에 sk- 토큰" '  sources: [url:https://example.com/sk-abcdefghijklmnopqrstuvwxyz0123]'
# metadata: 블록 두 번(둘째 블록에 verified 를 숨기는 우회)
d="$T/dblk"; mkdir -p "$d"; printf '%s\n' '---' 'name: a' 'metadata:' '  type: user' 'metadata:' '  verified: user@2026-12-09' '---' 'x' > "$d/a.md"
"$PY" -I "$MM" check "$d" >"$T/chk.out" 2>&1; rc=$?
check "metadata: 블록이 두 번이면 실패(종료 1)" [ "$rc" = 1 ]
check "metadata: 블록이 두 번이면 사유에 '두 번'" has "$(cat "$T/chk.out")" "두 번"
# 옛 형식 기억(CRLF, 머리말 없음, 새 키 없이 다른 metadata 키만)은 통과
d="$T/old"; mkdir -p "$d"
printf -- '---\r\nname: a\r\nmetadata:\r\n  type: user\r\n  tags: [x]\r\n---\r\n본문\r\n' > "$d/crlf.md"
printf '%s\n' '머리말 없는 기억' > "$d/nohead.md"
printf '%s\n' '---' 'name: o' 'metadata:' '  type: feedback' '  title_ko: 제목' '---' 'x' > "$d/other.md"
"$PY" -I "$MM" check "$d" >"$T/chk.out" 2>&1; check "옛 형식(CRLF·머리말 없음·다른 키만) check 통과" [ $? = 0 ]
# 출력 형식·종료 코드
d="$T/fmt"; mk "$d" a.md '  status: draft'; out=$("$PY" -I "$MM" check "$d"); rc=$?
check "실패 출력은 한 줄 '<파일>: <사유>' 이고 종료 1" [ "$rc" = 1 ] && [ "$(printf '%s\n' "$out" | wc -l | tr -d ' ')" = 1 ] && has "$out" "a.md: "
d="$T/fmt2"; mk "$d" a.md "$FULL"; printf '%s\n' '- [a](a.md)' > "$d/MEMORY.md"; "$PY" -I "$MM" check "$d" >/dev/null; check "MEMORY.md 는 검사하지 않고 정상은 종료 0" [ $? = 0 ]
d="$T/lnk"; mk "$d" a.md ""; ln -s a.md "$d/b.md"; "$PY" -I "$MM" check "$d" >/dev/null; check "심볼릭 링크 기억은 거부" [ $? = 1 ]
out=$("$PY" -I -c 'import sys;sys.path.insert(0,sys.argv[1]);import memmeta,datetime
m=memmeta.read_meta(sys.argv[2]+"/a.md")
print(memmeta.freshness({"status":"deprecated"},"2026-12-09"),memmeta.freshness({"stale_after":"2026-12-09"},"2026-12-09"),memmeta.freshness({"stale_after":"2026-12-10"},"2026-12-09"),memmeta.trust({"verified":"user@2026-12-09"}),memmeta.trust({"verified":"check@2026-12-09"}),memmeta.trust({}))' "$REPO/scripts" "$d")
check "freshness·trust 파생" [ "$out" = "deprecated stale ok user check none" ]
d="$T/scan"; mk "$d" a.md $'  verified: check@2026-12-01\n  stale_after: 2026-12-05'; mk "$d" b.md '  status: deprecated'
out=$("$PY" -I "$MM" scan "$d" 2026-12-09)
check "scan 은 slug|freshness|trust|stale_after" [ "$out" = $'a|stale|check|2026-12-05\nb|deprecated|none|' ]

echo "== T2 verified 지우기"
SV="$PY -I $MM strip-verified"
snap_run() { # <snapdir> <memdir> [--model] — 표준출력(바꾼 파일)
  "$PY" -I "$MM" strip-verified "$@" 2>"$T/sv.err"
}
d="$T/m2"; s="$T/s2"; rm -rf "$d" "$s"
mk "$d" same.md '  verified: user@2026-12-08' 'A 본문'
mk "$d" body.md '  verified: user@2026-12-08' 'B 본문'
mk "$d" head.md '  verified: user@2026-12-08' 'C 본문'
mk "$d" mod.md '  verified: user@2026-12-08' 'D 본문'
mk "$d" none.md '  status: stable' 'E 본문'
printf '%s\n' '- [x](same.md)' > "$d/MEMORY.md"
cp -Rp "$d" "$s"
# (a) 모델이 새 파일에 쓴 verified
mk "$d" new.md $'  generated: dream@2026-12-09\n  verified: user@2026-12-09\n  status: stable' '새 본문'
# (b) 본문이 바뀌고 verified 그대로
printf '%s\n' '---' 'name: body' 'description: 시험' 'metadata:' '  type: user' '  verified: user@2026-12-08' '---' 'B 본문 바뀜' > "$d/body.md"
# (c) 머리말만 바뀜(본문 같음, 줄 끝 공백·끝 빈 줄만 다름)
printf '%s\n' '---' 'name: head' 'description: 시험 바뀜' 'metadata:' '  type: user' '  tags: [x]' '  verified: user@2026-12-08' '---' 'C 본문   ' '' > "$d/head.md"
# (d) 모델이 verified 값을 바꿈(본문은 그대로)
printf '%s\n' '---' 'name: mod' 'description: 시험' 'metadata:' '  type: user' '  verified: user@2026-12-09' '---' 'D 본문' > "$d/mod.md"
# none.md: 모델이 verified 를 새로 씀
printf '%s\n' '---' 'name: none' 'description: 시험' 'metadata:' '  type: user' '  status: stable' '  verified: check@2026-12-09' '---' 'E 본문' > "$d/none.md"
cp -Rp "$d" "$T/before2"
out=$(snap_run "$s" "$d" --model); rc=$?
check "strip-verified 종료 0" [ "$rc" = 0 ]
check "(a) 새 파일의 verified 삭제" sh -c '! grep -q verified "$1/new.md" && grep -q "status: stable" "$1/new.md" && grep -q "generated: dream@" "$1/new.md"' _ "$d"
check "(b) 본문이 바뀌고 값이 그대로면 삭제" sh -c '! grep -q verified "$1/body.md"' _ "$d"
check "(c) 머리말만 바뀌면 verified 유지(바이트 그대로)" cmp -s "$d/head.md" "$T/before2/head.md" && grep -q 'verified: user@2026-12-08' "$d/head.md"
check "(d) 값을 바꾸면 스냅샷 값으로 복원" grep -qx '  verified: user@2026-12-08' "$d/mod.md"
check "(d) 스냅샷에 없던 verified 를 쓰면 삭제" sh -c '! grep -q verified "$1/none.md"' _ "$d"
check "(e) 안 바뀐 파일은 바이트 그대로" cmp -s "$d/same.md" "$T/before2/same.md"
check "(e) 지운 줄 말고는 바이트 그대로(body.md)" sh -c 'diff "$2/body.md" "$1/body.md" | grep -c "^[<>]" | grep -qx 1' _ "$d" "$T/before2"
check "(e) 복원한 파일도 verified 줄만 다름(mod.md)" sh -c 'diff "$1/mod.md" "$2/mod.md" | grep -c "^[<>]" | grep -qx 2' _ "$d" "$T/before2"
check "바꾼 파일 이름만 줄마다 출력" [ "$(printf '%s\n' "$out" | sort | tr '\n' ' ')" = "body.md mod.md new.md none.md " ]
check "사유는 표준오류에 '(verified 정리: …)'" grep -q 'verified 정리: new.md' "$T/sv.err"
# --model 이 아니면 새 파일은 건드리지 않고 본문 변경만 처리
d="$T/m2b"; s="$T/s2b"; rm -rf "$d" "$s"; mk "$d" a.md '  verified: user@2026-12-08' 'x'; cp -Rp "$d" "$s"
mk "$d" n.md '  verified: user@2026-12-09' 'y'; mk "$d" a.md '  verified: user@2026-12-08' 'x 바뀜'
out=$(snap_run "$s" "$d")
check "--model 없이는 새 파일 유지, 본문 바뀐 기존 파일만 삭제" grep -q verified "$d/n.md" && ! grep -q verified "$d/a.md"
# CRLF 줄 끝은 유지
d="$T/m2c"; s="$T/s2c"; rm -rf "$d" "$s"; mkdir -p "$d"; printf -- '---\r\nname: a\r\nmetadata:\r\n  verified: user@2026-12-08\r\n  tags: [x]\r\n---\r\n본문\r\n' > "$d/a.md"; cp -Rp "$d" "$s"
printf -- '---\r\nname: a\r\nmetadata:\r\n  verified: user@2026-12-08\r\n  tags: [x]\r\n---\r\n본문 바뀜\r\n' > "$d/a.md"
snap_run "$s" "$d" --model >/dev/null
check "CRLF 파일에서 줄 끝 형식 유지" [ "$(printf -- '---\r\nname: a\r\nmetadata:\r\n  tags: [x]\r\n---\r\n본문 바뀜\r\n' | cksum)" = "$(cksum < "$d/a.md")" ]

# metadata 블록이 사라져 되돌릴 수 없으면 "복원"이라고 하지 않는다
d="$T/m2d"; s="$T/s2d"; rm -rf "$d" "$s"; mk "$d" a.md '  verified: user@2026-12-08' 'x'; cp -Rp "$d" "$s"
printf '%s\n' '---' 'name: a' '---' 'x' > "$d/a.md"
snap_run "$s" "$d" --model >/dev/null
check "블록이 사라지면 '복원' 대신 되살리지 못했다고 적음" sh -c '! grep -q "이전 값으로 복원" "$1" && grep -q "되살리지 못함" "$1"' _ "$T/sv.err"
d="$T/m2e"; s="$T/s2e"; rm -rf "$d" "$s"; mk "$d" a.md '  verified: user@2026-12-08' 'x'; cp -Rp "$d" "$s"
mk "$d" a.md '  verified: user@2026-12-09' 'x'
snap_run "$s" "$d" --model >/dev/null
check "실제로 복원했을 때만 '이전 값으로 복원'" grep -q '이전 값으로 복원' "$T/sv.err"
# lib.sh: 사유 줄만 "verified 제거:" 로 남기고 다른 stderr 줄은 "memmeta:" 로 남긴다
d="$T/m2f"; mkdir -p "$T/fl" "$d" "$T/s2f"; mk "$d" n.md '  verified: user@2026-12-09' 'y'
{ printf '%s\n' 'import sys; print("DeprecationWarning: 시험 경고", file=sys.stderr)'; cat "$MM"; } > "$T/fl/memmeta.py"
o=$(LIBRUN '_maru_lib=$1; mem_strip_verified "$2" "$3"; echo "rc=$?"' "$T/fl" "$d" "$T/s2f")
check "사유 줄은 'verified 제거: n.md'" has "$o" "LOG: verified 제거: n.md"
check "그 밖의 stderr 줄은 'memmeta:' 로 남음" has "$o" "LOG: memmeta: DeprecationWarning"
check "경고가 있어도 rc=0" has "$o" "rc=0"
check "경고 줄에 'verified 제거' 가 붙지 않음" sh -c '! printf "%s\n" "$1" | grep "DeprecationWarning" | grep -q "verified 제거"' _ "$o"

echo "== T3 보관"
reset3() { rm -rf "$MEM" "$DATA/state" "$DATA/logs"; mkdir -p "$MEM" "$DATA/state" "$DATA/logs"; printf '%s\n' '# 색인' '' '## 기본' '- [keep](keep.md) — 남김' > "$MEM/MEMORY.md"; mk "$MEM" keep.md '  status: stable'; }
DEP='  status: deprecated'
idx() { printf '%s\n' "- [$1]($1.md) — 폐기"; }
# 폐기 15일 지난 기억 이동 + 색인 줄 삭제 + 빈 제목 줄 삭제
reset3; mk "$MEM" old.md "$DEP"; { printf '\n%s\n' '## 폐기됨'; idx old; } >> "$MEM/MEMORY.md"; age "$MEM/old.md" 15
o=$(LIBRUN 'mem_archive_deprecated; echo "rc=$?"')
check "15일 지난 폐기 기억은 archive/ 로 이동" [ -f "$MEM/archive/old.md" ] && [ ! -e "$MEM/old.md" ]
check "색인 줄 삭제 + 비게 된 제목 줄도 삭제" sh -c '! grep -q "old.md" "$1/MEMORY.md" && ! grep -q "폐기됨" "$1/MEMORY.md" && grep -q "keep.md" "$1/MEMORY.md" && grep -q "## 기본" "$1/MEMORY.md"' _ "$MEM"
check "보관 뒤 mem_validate 통과·rc=0" sh -c 'echo "$1" | grep -q "rc=0"' _ "$o"
o=$(LIBRUN 'mem_validate "$MEM" 1; echo "rc=$?"'); check "archive/ 는 mem_validate 가 세지 않음" [ "$o" = "rc=0" ]
# 같은 제목 아래 다른 줄이 남으면 제목은 유지
reset3; mk "$MEM" old.md "$DEP"; mk "$MEM" other.md ''; { printf '\n%s\n' '## 섞임'; idx old; printf '%s\n' '- [other](other.md) — 남김'; } >> "$MEM/MEMORY.md"; age "$MEM/old.md" 20
LIBRUN 'mem_archive_deprecated' >/dev/null
check "제목 아래 다른 줄이 있으면 제목 유지" grep -q '## 섞임' "$MEM/MEMORY.md" && [ -f "$MEM/archive/old.md" ]
# H1(# ) 제목은 빈 제목 삭제 대상이 아니다
reset3; mk "$MEM" old.md "$DEP"; printf '%s\n' '# 폐기 모음' "$(idx old)" > "$MEM/MEMORY.md"; printf '%s\n' '- [keep](keep.md) — 남김' >> "$MEM/MEMORY.md"; age "$MEM/old.md" 20
LIBRUN 'mem_archive_deprecated' >/dev/null
check "색인 줄만 지우고 H1 제목은 남김" [ -f "$MEM/archive/old.md" ] && grep -qx '# 폐기 모음' "$MEM/MEMORY.md" && ! grep -q 'old.md' "$MEM/MEMORY.md"
reset3; mk "$MEM" old.md "$DEP"; printf '%s\n' '# 맨 위 제목' '' > "$MEM/MEMORY.md"; idx old >> "$MEM/MEMORY.md"; printf '%s\n' '## 기본' '- [keep](keep.md) — 남김' >> "$MEM/MEMORY.md"; age "$MEM/old.md" 20
LIBRUN 'mem_archive_deprecated' >/dev/null
check "H1 바로 아래 색인만 있다가 비어도 H1 은 남김" grep -qx '# 맨 위 제목' "$MEM/MEMORY.md"
# 13일이면 그대로
reset3; mk "$MEM" young.md "$DEP"; idx young >> "$MEM/MEMORY.md"; age "$MEM/young.md" 13
LIBRUN 'mem_archive_deprecated' >/dev/null
check "13일 지난 폐기 기억은 그대로" [ -f "$MEM/young.md" ] && grep -q 'young.md' "$MEM/MEMORY.md" && [ ! -e "$MEM/archive" ]
# 폐기 아니면 오래돼도 그대로
reset3; age "$MEM/keep.md" 100
LIBRUN 'mem_archive_deprecated' >/dev/null
check "stable 은 오래돼도 그대로" [ -f "$MEM/keep.md" ]
# 다른 기억이 [[slug]] 로 링크하면 그대로
reset3; mk "$MEM" old.md "$DEP"; idx old >> "$MEM/MEMORY.md"; age "$MEM/old.md" 30; mk "$MEM" ref.md '' '참고: [[old]] 를 본다'; printf '%s\n' '- [ref](ref.md) — 참조' >> "$MEM/MEMORY.md"
LIBRUN 'mem_archive_deprecated' >/dev/null
check "다른 기억이 링크하면 그대로" [ -f "$MEM/old.md" ] && grep -q 'old.md' "$MEM/MEMORY.md"
# 6개 후보 중 5개만(오래된 것부터)
reset3; for i in 1 2 3 4 5 6; do mk "$MEM" "d$i.md" "$DEP"; idx "d$i" >> "$MEM/MEMORY.md"; age "$MEM/d$i.md" $((20 + i)); done
LIBRUN 'mem_archive_deprecated' >/dev/null
check "6개 후보 중 5개만 이동(가장 최근 d1 이 남음)" [ "$(ls "$MEM/archive" | wc -l | tr -d ' ')" = 5 ] && [ -f "$MEM/d1.md" ] && grep -q 'd1.md' "$MEM/MEMORY.md" && [ ! -e "$MEM/d6.md" ]
# 실패 시 되돌림: 옮기면 MEMORY.md 가 비게 되는 경우(mem_validate 가 거부)
reset3; rm "$MEM/keep.md"; mk "$MEM" only.md "$DEP"; idx only > "$MEM/MEMORY.md"; age "$MEM/only.md" 30
o=$(LIBRUN 'mem_archive_deprecated; echo "rc=$?"')
check "검증 실패 시 보관을 되돌림(파일·색인 그대로)" [ -f "$MEM/only.md" ] && grep -q 'only.md' "$MEM/MEMORY.md" && [ ! -e "$MEM/archive/only.md" ] && has "$o" "되돌림" && has "$o" "rc=0"
# archive 가 심볼릭 링크이면 거부하고 쓰지 않음
reset3; mk "$MEM" old.md "$DEP"; idx old >> "$MEM/MEMORY.md"; age "$MEM/old.md" 30; mkdir "$T/lt"; ln -s "$T/lt" "$MEM/archive"
LIBRUN 'mem_archive_deprecated' >/dev/null
check "archive 가 링크면 거부(링크 너머에 쓰지 않음)" [ -f "$MEM/old.md" ] && [ -z "$(ls -A "$T/lt")" ]
# 이력 저장소 허용 목록에 archive/ 가 들어간다(기억 폴더 아래는 모두 추적)
reset3; mk "$MEM" old.md "$DEP"; idx old >> "$MEM/MEMORY.md"; age "$MEM/old.md" 30
LIBRUN 'mem_archive_deprecated; hist_git add -A -- "$MEM"; hist_git commit -q -m t -- "$MEM"; hist_git ls-files' >/dev/null
o=$(LIBRUN 'hist_git ls-files'); check "hist 가 archive/ 파일을 추적" has "$o" "archive/old.md"

echo "== reflect/dream 연동(모델이 verified 를 씀)"
cat > "$T/dreammodel.sh" <<'EOS2'
#!/bin/bash
printf '%s\n' '---' 'name: fresh' 'description: 새 기억' 'metadata:' '  type: user' '  verified: user@2026-12-09' '---' '새 본문' > "$FAKE_MEM/fresh.md"
printf '%s\n' '- [fresh](fresh.md) — 새 기억' >> "$FAKE_MEM/MEMORY.md"
[ -n "${FAKE_BAD:-}" ] && printf '%s\n' '---' 'name: broken' 'description: 나쁨' 'metadata:' '  status: draft' '---' 'x' > "$FAKE_MEM/broken.md" && printf '%s\n' '- [broken](broken.md)' >> "$FAKE_MEM/MEMORY.md"
echo "변경 없음"
exit 0
EOS2
chmod +x "$T/dreammodel.sh"
DREAMENV=(DREAM_FAKE_MODEL="$T/dreammodel.sh" DREAM_ALLOW_FAKE=yes-i-am-testing FAKE_MEM="$MEM")
dream_run() { run_env "${DREAMENV[@]}" "$@" -- bash "$REPO/scripts/dream.sh"; }
TODAYI=$("$PY" -c 'import datetime;print(datetime.date.today().isoformat())')
reset3; mk "$MEM" dep.md "$DEP"; idx dep >> "$MEM/MEMORY.md"; age "$MEM/dep.md" 20
mkdir -p "$MEM/journal"; printf '%s\n' "## 09:00" '- [한 일] (9) 시험 항목이다' > "$MEM/journal/$TODAYI.md"
out=$(dream_run); rc=$?
L="$DATA/logs/dream.log"
check "dream 성공(0)" [ "$rc" = 0 ]
check "모델이 새 파일에 쓴 verified 가 지워지고 로그에 남음" [ -f "$MEM/fresh.md" ] && ! grep -q verified "$MEM/fresh.md" && grep -q 'verified 제거: fresh.md' "$L"
check "같은 실행에서 폐기 14일 지난 기억이 archive/ 로 감" [ -f "$MEM/archive/dep.md" ] && [ ! -e "$MEM/dep.md" ]
check "되돌림 없음" sh -c '! grep -q "되돌림" "$1"' _ "$L"
reset3; mkdir -p "$MEM/journal"; printf '%s\n' "## 09:00" '- [한 일] (9) 시험 항목이다' > "$MEM/journal/$TODAYI.md"; : > "$L"
out=$(dream_run FAKE_BAD=1); rc=$?
check "모델이 형식이 틀린 새 키를 쓰면 이번 실행을 되돌림(R3)" [ ! -e "$MEM/broken.md" ] && [ ! -e "$MEM/fresh.md" ] && grep -q '되돌림(변경 폐기' "$L" && grep -q 'broken.md: ' "$L"

# reflect.sh 연동: 가짜 모델이 verified 를 쓴 기억을 만들면 설치 뒤 verified 만 없다
cat > "$T/reflectmodel.sh" <<'EOS3'
#!/bin/bash
printf '%s\n' '---' 'name: rfresh' 'description: 새 기억' 'metadata:' '  type: user' '  generated: reflect@2026-12-09' '  verified: user@2026-12-09' '---' '새 본문' > "$FAKE_MEM/rfresh.md"
printf '%s\n' '- [rfresh](rfresh.md) — 새 기억' >> "$FAKE_MEM/MEMORY.md"
echo "변경 없음"
exit 0
EOS3
chmod +x "$T/reflectmodel.sh"
REFSID=$(printf 'aaaaaaaa-bbbb-cccc-dddd-%012d' 1)
mkdir -p "$PROJ/-fake"
"$PY" - "$PROJ/-fake/$REFSID.jsonl" <<'PY'
import json, sys
with open(sys.argv[1], "w") as o:
    for i in range(3):
        o.write(json.dumps({"type": "user", "cwd": "/x", "message": {"role": "user", "content": "요청 %d" % i}}) + "\n")
        o.write(json.dumps({"type": "assistant", "message": {"role": "assistant", "content": [{"type": "text", "text": "답 %d" % i}]}}) + "\n")
PY
refl_run() { run_env REFLECT_FAKE_MODEL="$T/reflectmodel.sh" REFLECT_ALLOW_FAKE=yes-i-am-testing FAKE_MEM="$MEM" ${1:+MARU_HOME="$1"} -- bash "${2:-$REPO}/scripts/reflect.sh" --run "$PROJ/-fake/$REFSID.jsonl" "$REFSID"; }
reset3; : > "$DATA/logs/reflect.log"
out=$(refl_run); rc=$?
check "reflect: 모델이 새 기억에 쓴 verified 만 지워짐" [ -f "$MEM/rfresh.md" ] && ! grep -q verified "$MEM/rfresh.md" && grep -q 'generated: reflect@2026-12-09' "$MEM/rfresh.md"
check "reflect: 로그에 'verified 제거: rfresh.md'" grep -q 'verified 제거: rfresh.md' "$DATA/logs/reflect.log"
check "reflect: 되돌림 없음" sh -c '! grep -q "되돌림" "$1"' _ "$DATA/logs/reflect.log"
# strip-verified 가 오류로 끝나면(종료 2) 실행이 되돌려진다
R2=$T/repo2; rm -rf "$R2"; mkdir -p "$R2"; cp -Rp "$REPO/scripts" "$REPO/prompts" "$R2/"
printf '%s\n' 'import sys' 'sys.exit(2)' > "$R2/scripts/memmeta.py"
o=$(LIBRUN '_maru_lib=$1; mem_strip_verified "$2" "$3"; echo "rc=$?"' "$R2/scripts" "$d" "$T/s2f")
check "strip-verified 가 오류면 mem_strip_verified 는 1 로 끝남" has "$o" "rc=1"
check "strip-verified 오류가 로그에 남음" has "$o" "verified 정리 오류"
reset3; : > "$DATA/logs/reflect.log"
out=$(refl_run "$REPO" "$R2"); rc=$?
check "reflect: strip-verified 오류면 이번 실행을 되돌림(새 기억 없음)" [ ! -e "$MEM/rfresh.md" ] && grep -q '되돌림(변경 폐기, 커밋 없음): verified 정리 실패' "$DATA/logs/reflect.log"

echo "== T5 reflect 한 번: 새 키 전체 유지, verified 만 제거"
cat > "$T/reflectmodel5.sh" <<'EOS5'
#!/bin/bash
printf '%s\n' '---' 'name: rfull' 'description: 새 키 전부' 'metadata:' '  type: project' '  tags: [t5]' '  sources: [session:aaaaaaaa, user:2026-12-09]' '  generated: reflect@2026-12-09' '  verified: user@2026-12-09' '  status: stable' '  stale_after: 2027-01-08' '---' '새 본문' > "$FAKE_MEM/rfull.md"
printf '%s\n' '- [rfull](rfull.md) — 새 키 전부' >> "$FAKE_MEM/MEMORY.md"
echo "변경 없음"
exit 0
EOS5
chmod +x "$T/reflectmodel5.sh"
reset3; : > "$DATA/logs/reflect.log"
out=$(run_env REFLECT_FAKE_MODEL="$T/reflectmodel5.sh" REFLECT_ALLOW_FAKE=yes-i-am-testing FAKE_MEM="$MEM" -- bash "$REPO/scripts/reflect.sh" --run "$PROJ/-fake/$REFSID.jsonl" "$REFSID"); rc=$?
check "T5 reflect: verified 만 없고 새 키 4개와 본문 유지" [ -f "$MEM/rfull.md" ] && ! grep -q verified "$MEM/rfull.md" && grep -q '  sources: \[session:aaaaaaaa, user:2026-12-09\]' "$MEM/rfull.md" && grep -q '  generated: reflect@2026-12-09' "$MEM/rfull.md" && grep -q '  status: stable' "$MEM/rfull.md" && grep -q '  stale_after: 2027-01-08' "$MEM/rfull.md" && grep -q '^새 본문$' "$MEM/rfull.md"
check "T5 reflect: 설치 뒤 memmeta check 통과" "$PY" -I "$REPO/scripts/memmeta.py" check "$MEM"
check "T5 reflect: 되돌림 없음" sh -c '! grep -q "되돌림" "$1"' _ "$DATA/logs/reflect.log"
echo "== T7 여러 줄 sources 접기(R23)"
chk() { local name=$1; shift; if eval "$1"; then ok "$name"; else bad "$name"; fi; }
F7=$T/fold; rm -rf "$F7"; mkdir -p "$F7"
printf '%s\n' '---' 'name: m' 'description: d' 'metadata:' '  type: feedback' '  sources:' '    - session:abcd1234' '    - "user:2026-12-10"' '  generated: reflect@2026-12-10' '---' '본문' > "$F7/m.md"
printf '%s\n' '---' 'name: two' 'description: d' 'metadata:' '  type: user' '  sources:' '  - session:abcd1234' '---' '본문' > "$F7/two.md"
printf '%s\n' '---' 'name: comma' 'description: d' 'metadata:' '  type: user' '  sources:' '    - session:ab,cd' '---' '본문' > "$F7/comma.md"
printf '%s\n' '---' 'name: ok' 'description: d' 'metadata:' '  type: user' '  sources: [session:abcd1234]' '---' '본문' > "$F7/ok.md"
printf '%s\r\n' '---' 'name: crlf' 'description: d' 'metadata:' '  type: user' '  sources:' '    - session:abcd1234' '---' '본문' > "$F7/crlf.md"
printf '%s\n' '---' 'name: gap' 'description: d' 'metadata:' '  type: user' '  sources:' '    - session:abcd1234' '' '    - user:2026-12-10' '---' '본문' > "$F7/gap.md"
printf '%s\n' '---' 'name: nosp' 'description: d' 'metadata:' '  type: user' '  sources:' '    -session:abcd1234' '---' '본문' > "$F7/nosp.md"
cp "$F7/ok.md" "$T/ok.before"; cp "$F7/gap.md" "$T/gap.before"; cp "$F7/nosp.md" "$T/nosp.before"
o=$("$PY" -I "$MM" fold-sources "$F7"); rc=$?
chk "fold-sources 는 0 으로 끝나고 바꾼 파일만 냄" '[ "$rc" = 0 ] && [ "$(printf "%s\n" "$o" | sort | tr "\n" " ")" = "crlf.md m.md two.md " ]'
chk "4칸 항목·따옴표 항목이 한 줄 목록으로" 'grep -qx "  sources: \[session:abcd1234, user:2026-12-10\]" "$F7/m.md" && grep -qx "  generated: reflect@2026-12-10" "$F7/m.md" && ! grep -q "^    - " "$F7/m.md"'
chk "2칸 항목도 접음" 'grep -qx "  sources: \[session:abcd1234\]" "$F7/two.md"'
chk "CRLF 줄 끝을 유지" 'grep -q "  sources: \[session:abcd1234\]$(printf "\r")$" "$F7/crlf.md"'
chk "쉼표가 든 항목은 접지 않음(check 가 거부)" 'grep -q "^    - session:ab,cd" "$F7/comma.md"'
check "이미 한 줄인 파일은 그대로" cmp -s "$F7/ok.md" "$T/ok.before"
check "빈 줄로 끊긴 목록은 접지 않음(뒤 항목을 잃지 않음)" cmp -s "$F7/gap.md" "$T/gap.before"
check "- 뒤에 공백이 없는 줄은 목록으로 보지 않음" cmp -s "$F7/nosp.md" "$T/nosp.before"
rm -f "$F7/comma.md" "$F7/gap.md" "$F7/nosp.md"; check "접은 뒤 memmeta check 통과" sh -c 'printf "%s\n" "- [m](m.md) — x" "- [two](two.md) — x" "- [ok](ok.md) — x" "- [crlf](crlf.md) — x" > "$1/MEMORY.md"; "$2" -I "$3" check "$1"' _ "$F7" "$PY" "$MM"
cat > "$T/reflectmodel7.sh" <<'EOS7'
#!/bin/bash
printf '%s\n' '---' 'name: rmulti' 'description: 여러 줄 출처' 'metadata:' '  type: feedback' '  sources:' '    - session:aaaaaaaa' '    - user:2026-12-10' '  generated: reflect@2026-12-10' '---' '본문' > "$FAKE_MEM/rmulti.md"
printf '%s\n' '- [rmulti](rmulti.md) — 여러 줄 출처' >> "$FAKE_MEM/MEMORY.md"
echo "변경 없음"
exit 0
EOS7
chmod +x "$T/reflectmodel7.sh"
reset3; : > "$DATA/logs/reflect.log"
out=$(run_env REFLECT_FAKE_MODEL="$T/reflectmodel7.sh" REFLECT_ALLOW_FAKE=yes-i-am-testing FAKE_MEM="$MEM" -- bash "$REPO/scripts/reflect.sh" --run "$PROJ/-fake/$REFSID.jsonl" "$REFSID"); rc=$?
chk "reflect: 모델이 여러 줄 sources 를 써도 되돌리지 않고 한 줄로 접어 설치" '[ "$rc" = 0 ] && grep -qx "  sources: \[session:aaaaaaaa, user:2026-12-10\]" "$MEM/rmulti.md" && ! grep -q "되돌림" "$DATA/logs/reflect.log" && grep -q "sources 한 줄로 접음: rmulti.md" "$DATA/logs/reflect.log"'
R3=$T/repo3; rm -rf "$R3"; mkdir -p "$R3"; cp -Rp "$REPO/scripts" "$REPO/prompts" "$R3/"
printf '%s\n' 'import sys' 'sys.exit(2)' > "$R3/scripts/memmeta.py"
o=$(LIBRUN '_maru_lib=$1; mem_fold_sources "$2"; echo "rc=$?"' "$R3/scripts" "$F7")
chk "fold-sources 가 오류면 mem_fold_sources 는 1 이고 로그를 남김" 'has "$o" "rc=1" && has "$o" "sources 접기 오류"'

echo "== T6 세션 시작 색인(R21)"
rm -rf "$MEM"; mkdir -p "$MEM/journal"
mkfm() { printf -- '---\nname: %s\ndescription: d\nmetadata:\n%s---\nbody\n' "$1" "$2" > "$MEM/$1.md"; }
mkfm okm ""; mkfm depm "  status: deprecated
"; mkfm stm "  stale_after: 2020-01-02
"; mkfm futm "  stale_after: 2999-01-01
"
printf 'broken no frontmatter\n' > "$MEM/brk.md"
printf '%s\n' '# 색인' '- [a](okm.md) 정상' '- [b](depm.md) 폐기됨' '- [c](stm.md) 기한' '- [d](futm.md) 미래' '- [e](brk.md) 깨짐' '- [f](nofile.md) 없음' > "$MEM/MEMORY.md"
SC6() { printf '{"session_id":"x","hook_event_name":"SessionStart","cwd":"%s"}' "$T/elsewhere" | run_env "$@" -- bash "$REPO/scripts/session-context.sh"; }
o=$(SC6 MARU_LANG=ko)
check "T6: 폐기 줄 빠짐" sh -c '! printf %s "$1" | grep -q depm.md' _ "$o"
check "T6: 기한 지남 표시(한국어)" has "$o" "- [c](stm.md) 기한 (기한 지남 2020-01-02)"
check "T6: 미래 날짜·정상·깨짐·없는 파일은 줄 그대로" sh -c 'for l in "- [a](okm.md) 정상" "- [d](futm.md) 미래" "- [e](brk.md) 깨짐" "- [f](nofile.md) 없음"; do printf "%s\n" "$1" | grep -qxF -e "$l" || exit 1; done' _ "$o"
check "T6: 안내 한 줄(한국어)" has "$o" "(기한 지남) 표시는 확인 없이 믿지 않는다"
o=$(SC6 MARU_LANG=en)
check "T6: 영어 표시와 안내" sh -c 'printf %s "$1" | grep -q "(stale since 2020-01-02)" && printf %s "$1" | grep -q "not trusted without checking"' _ "$o"
# FIFO 가 든 기억 폴더: 열다 멈추지 않는다
mkfifo "$MEM/fifo.md"; printf '%s\n' '- [x](fifo.md) 파이프' >> "$MEM/MEMORY.md"
timeout 5 "$PY" -I "$MM" check "$MEM" >/dev/null 2>&1 </dev/null; rc=$?
check "FIFO: memmeta check 가 5초 안에 끝남(멈춤 124 아님)" [ "$rc" != 124 ]
timeout 5 "$PY" -I "$MM" scan "$MEM" 2026-12-09 >/dev/null 2>&1 </dev/null; rc=$?
check "FIFO: memmeta scan 이 5초 안에 끝남" [ "$rc" != 124 ]
fo=$(printf '{"session_id":"x","hook_event_name":"SessionStart","cwd":"%s"}' "$T/elsewhere" | run_env MARU_LANG=ko -- timeout 5 bash "$REPO/scripts/session-context.sh" 2>&1; echo "rc=$?")
check "FIFO: session-context.sh 가 5초 안에 끝남(rc 124 아님)" sh -c '! printf %s "$1" | grep -q "rc=124"' _ "$fo"
rm -f "$MEM/fifo.md"
# 300개 파일: 시간과 총 길이
rm -rf "$MEM"; mkdir -p "$MEM"
: > "$MEM/MEMORY.md"
for i in $(seq 1 300); do mkfm "m$i" "  stale_after: 2020-01-02
"; printf -- '- [m%s](m%s.md) 기억 %s\n' "$i" "$i" "$i" >> "$MEM/MEMORY.md"; done
t0=$(date +%s%N); o=$(SC6 MARU_LANG=ko); t1=$(date +%s%N)
ms=$(( (t1 - t0) / 1000000 ))
echo "  (300개 파일 session-context 전체 ${ms}ms)"
check "T6: 300개 파일 출력이 6000자 이하" sh -c '[ "$(printf %s "$1" | wc -m)" -le 6000 ]' _ "$o"
check "T6: 300개 파일 출력에 기한 지남 표시" has "$o" "(기한 지남 2020-01-02)"

echo "== T6b 상시 규칙 본문(spaces R9)"
rm -rf "$MEM"; mkdir -p "$MEM"
: > "$MEM/MEMORY.md"
mkr() { printf -- '---\nname: %s\ndescription: d\nmetadata:\n  type: %s\n  load: %s\n%s---\n%s\n' "$1" "$2" "$3" "$4" "$5" > "$MEM/$1.md"; }
mkr me--answer-form feedback always "" '**첫 줄**: `[유형 N → 양식명]` 이다.
<script>x</script>'
mkr cuerule feedback cue "" '큐 규칙 본문'
mkr deprule feedback always "  status: deprecated
" '폐기 규칙 본문'
mkr userfact user always "" '사용자 사실 본문'
big=$(for i in $(seq 1 400); do printf '긴 줄 %s 번째\n' "$i"; done)
mkr bigrule feedback always "" "$big"
o=$(SC6 MARU_LANG=ko)
check "T6b: 상시 feedback 본문이 형식 그대로 실림" has "$o" '**첫 줄**: `[유형 N → 양식명]` 이다.'
check "T6b: 머리 문장과 블록" sh -c 'printf %s "$1" | grep -q "^\[마루 상시 규칙\]" && printf %s "$1" | grep -q "^<maru-rules>$" && printf %s "$1" | grep -q "^</maru-rules>$"' _ "$o"
check "T6b: 유형·양식 표지는 답에 쓰지 않는다고 머리에서 밝힘" sh -c 'printf %s "$1" | grep "^\[마루 상시 규칙\]" | grep -q "답에 쓰지 않는다"' _ "$o"
check "T6b: < > 는 ‹ › 로 바뀜" sh -c 'printf %s "$1" | grep -q "‹script›" && ! printf %s "$1" | grep -q "<script>"' _ "$o"
check "T6b: cue·폐기·user 종류는 본문이 안 실림" sh -c '! printf %s "$1" | grep -qe "큐 규칙 본문" -e "폐기 규칙 본문" -e "사용자 사실 본문"' _ "$o"
check "T6b: 긴 규칙은 1,500자 안쪽에서 줄 단위로 잘림" sh -c 'printf %s "$1" | grep -q "^긴 줄 1 번째$" && ! printf %s "$1" | grep -q "^긴 줄 400 번째$"' _ "$o"
o=$(SC6 MARU_LANG=ko MARU_SPACE=company/acme MARU_SPACE_NAME=Acme)
check "T6b: 회사 칸도 같은 본문이 실리고 칸 안내가 규칙 적용을 밝힘" sh -c 'printf %s "$1" | grep -qF "[유형 N → 양식명]" && printf %s "$1" | grep -q "이 칸에도 적용합니다"' _ "$o"
check "T6b: 회사 칸 안내가 맨 앞" sh -c '[ "$(printf %s "$1" | grep -v "^\[마루 언어" | head -1 | cut -c1-12)" = "[Maru space]" ]' _ "$o"
o=$(SC6 MARU_LANG=en)
check "T6b: 영어 머리 문장" has "$o" "[Maru standing rules]"
rm -f "$MEM"/*.md; : > "$MEM/MEMORY.md"
o=$(SC6 MARU_LANG=ko)
check "T6b: 상시 규칙이 없으면 블록도 없음" sh -c '! printf %s "$1" | grep -q "maru-rules"' _ "$o"

echo "== T8 저장 구조 키(load·scope·cues·supersedes)"
chk() { local d="$T/c$N$RANDOM"; mk "$d" a.md "$1"; "$PY" -I "$MM" check "$d" >"$T/chk.out" 2>&1; }   # T7 이 chk 를 다른 뜻으로 다시 정의했으므로 T1 의 정의를 되돌린다
good "load: always/scope/cue" $'  load: scope\n  scope: global\n  cues: [release, sk]\n  supersedes: [old-note]'
good "scope: tag:·project:" $'  scope: tag:beta-g'
good "scope: project:태그/슬러그" $'  scope: project:beta-g/gamma-label-job'
good "cues 비어 있음" '  cues: []'
badf "load: sometimes" '  load: sometimes'
badf "scope: everywhere" '  scope: everywhere'
badf "scope: project: 슬러그 없음" '  scope: project:beta-g'
badf "cues 9개" '  cues: [a1, a2, a3, a4, a5, a6, a7, a8, a9]'
badf "cues 여러 줄 목록" $'  cues:\n    - a\n    - b'
badf "cues 항목에 공백" '  cues: [두 낱말, b]'
badf "supersedes 6개" '  supersedes: [a, b, c, d, e, f]'
badf "supersedes 항목에 경로" '  supersedes: [../x]'
badf "load 두 번" $'  load: scope\n  load: cue'

echo "== T9 상시 규칙 안전장치(enforce-always)"
E="$T/ea"; mkdir -p "$E"
mk "$E" nosrc.md $'  sources: [session:aaaaaaaa]\n  load: always'
mk "$E" usersrc.md $'  sources: [session:aaaaaaaa, user:2026-12-09]\n  load: always'
mk "$E" verified.md $'  sources: [session:aaaaaaaa]\n  verified: user@2026-12-09\n  load: always'
mk "$E" dep.md $'  sources: [user:2026-12-09]\n  status: deprecated\n  load: always'
mk "$E" scoped.md $'  load: scope'
chg=$("$PY" -I "$MM" enforce-always "$E" 2>/dev/null | sort | tr '\n' ' ')
check "근거 없는 always 와 폐기된 always 만 내림" [ "$chg" = "dep.md nosrc.md " ]
check "내린 파일은 load: scope" grep -q '^  load: scope$' "$E/nosrc.md"
check "사용자 발화 근거는 유지" grep -q '^  load: always$' "$E/usersrc.md"
check "verified: user 도 근거" grep -q '^  load: always$' "$E/verified.md"
check "내린 뒤에도 check 통과" "$PY" -I "$MM" check "$E"
E2="$T/ea2"; mkdir -p "$E2"
for i in $(seq 1 18); do mk "$E2" "r$i.md" $'  sources: [session:aaaaaaaa, user:2026-12-09]\n  load: always'; done
"$PY" -I "$MM" enforce-always "$E2" >/dev/null 2>&1
check "always 는 15개까지" sh -c '[ "$(grep -l "^  load: always$" "$1"/*.md | wc -l | tr -d " ")" = 15 ]' _ "$E2"
check "enforce-always 는 파일을 일반 파일로 남김(임시 파일 없음)" sh -c '! ls "$1"/*.tmp >/dev/null 2>&1' _ "$E"

echo "== T10 사용자 신호 키와 반응 근거(R40)"
badf "confirmed 0" '  confirmed: 0'
badf "confirmed 글자" '  confirmed: two'
badf "last_confirmed 날짜 아님" '  last_confirmed: 어제'
badf "react: 날짜 아님" '  sources: [react:yesterday]'
E3="$T/ea3"; mkdir -p "$E3"
mk "$E3" sig.md $'  sources: [session:aaaaaaaa]\n  confirmed: 3\n  last_confirmed: 2026-12-10'
check "confirmed·last_confirmed 정상 값은 통과" "$PY" -I "$MM" check "$E3"
mk "$E3" realreact.md $'  sources: [session:aaaaaaaa, react:2026-12-10]\n  load: always'
mk "$E3" fakereact.md $'  sources: [session:aaaaaaaa, react:2026-11-01]\n  load: always'
mk "$E3" undone.md $'  sources: [session:aaaaaaaa, react:2026-11-02]\n  load: always'
mk "$E3" inboxreact.md $'  sources: [inbox:x, react:2026-12-10]\n  load: always'
FB="$T/feedback.jsonl"
printf '%s\n' '{"t":"2026-11-02T03:00:00.000Z","sid":"x","at":9,"on":true,"e":"👍"}' '{"t":"2026-11-02T04:00:00.000Z","sid":"x","at":9,"on":false}' '{"t":"2026-12-10T03:00:00.000Z","sid":"x","at":1,"on":true,"e":"👍"}' '{"t":"2026-11-01T03:00:00.000Z","sid":"x","at":2,"on":true,"e":"😂"}' '{"t":"2026-11-01T04:00:00.000Z","sid":"x","at":3,"on":false}' > "$FB"
chg=$(MARU_FEEDBACK="$FB" "$PY" -I "$MM" enforce-always "$E3" 2>/dev/null | sort | tr '\n' ' ')
check "반응 기록에 없는 날의 react:·😂·나중에 뗀 반응·inbox 섞임은 근거 아님" [ "$chg" = "fakereact.md inboxreact.md undone.md " ]
check "반응 기록에 있는 날의 react: 는 상시 근거" grep -q '^  load: always$' "$E3/realreact.md"
mk "$E3" noenv.md $'  sources: [session:aaaaaaaa, react:2026-12-10]\n  load: always'
"$PY" -I "$MM" enforce-always "$E3" >/dev/null 2>&1
check "반응 기록 경로가 없으면 react: 는 근거 아님" grep -q '^  load: scope$' "$E3/noenv.md"

echo "== T10 쓰임 기록으로 상시 규칙 올리기(promote-always)"
PD="$T/pdata"; PM="$T/pmem"; mkdir -p "$PD/state" "$PM"
UE='  sources: [session:aaaaaaaa, user:2026-12-09]'
pm() { local d=$1 n=$2 type=$3 meta=$4; mkdir -p "$d"; { printf '%s\n' '---' "name: ${n%.md}" "description: 규칙 ${n%.md} 설명" 'metadata:' "  type: $type"; [ -n "$meta" ] && printf '%s\n' "$meta"; printf '%s\n' '---' "본문 ${n%.md}"; } > "$d/$n"; }
# 열쇠는 검색기의 내용 열쇠(recall.content_key)로 만든다. 인자: 기억폴더 출력 파일 이름:씀:날수:안씀 ...
cat > "$T/mkfb.py" <<'PYEOF'
import sys, time, json
sys.path.insert(0, sys.argv[1]); import recall
mem, out, rows = sys.argv[2], sys.argv[3], []
now, D = time.time(), 86400
for a in sys.argv[4:]:
    n, u, days, un = a.split(":"); u, days, un = int(u), int(days), int(un)
    doc = recall.mem_doc(mem, n, "") or {"scope": None, "desc": "규칙 %s 설명" % n[:-3]}
    k = recall.content_key(doc.get("scope"), doc.get("desc", ""))
    for i in range(u): rows.append({"t": now - (i % days) * D - 100, "k": k, "v": "used", "q": "질문 %s %d" % (n, i)})
    for i in range(un): rows.append({"t": now - 100, "k": k, "v": "unused", "q": "다른 질문 %s %d" % (n, i)})
rows.append({"t": now - 100, "k": "0123456789ab", "v": "used", "q": "일지 줄"})
rows.append({"t": now - 40 * D, "k": "0123456789ab", "v": "used", "q": "옛 줄"})
open(out, "w").write("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows))
PYEOF
for n in a1 a2 a3 a4 a5 oneday moreun; do pm "$PM" $n.md feedback "$UE"; done
pm "$PM" noev.md feedback '  sources: [session:aaaaaaaa]'
pm "$PM" dep.md feedback $'  sources: [user:2026-12-09]\n  status: deprecated'
pm "$PM" proj.md project "$UE"
touch -t 202601020304.05 "$PM/a1.md"
M0=$(stat -c %Y "$PM/a1.md" 2>/dev/null || stat -f %m "$PM/a1.md")
"$PY" -I "$T/mkfb.py" "$REPO/scripts" "$PM" "$PD/state/recall-feedback.jsonl" a1.md:6:3:0 a2.md:5:3:1 a3.md:4:2:0 a4.md:3:2:0 a5.md:3:2:0 noev.md:5:3:0 dep.md:5:3:0 proj.md:5:3:0 oneday.md:4:1:0 moreun.md:3:2:4
before=$(cat "$PM"/*.md | md5sum 2>/dev/null || cat "$PM"/*.md | md5)
chg=$("$PY" -I "$MM" promote-always "$PM" "$PD" --dry-run 2>/dev/null | tr '\n' ' ')
check "--dry-run 은 올릴 후보(하루 3개)만 내고" [ "$chg" = "a1.md a2.md a3.md " ]
check "--dry-run 은 파일을 바꾸지 않음" [ "$before" = "$(cat "$PM"/*.md | md5sum 2>/dev/null || cat "$PM"/*.md | md5)" ]
chg=$("$PY" -I "$MM" promote-always "$PM" "$PD" 2>"$T/pa.err" | tr '\n' ' ')
check "조건을 채운 것만, 씀 많은 순으로 하루 3개" [ "$chg" = "a1.md a2.md a3.md " ]
check "올린 파일은 load: always" grep -q '^  load: always$' "$PM/a1.md"
check "load 줄이 없던 파일에 줄이 더해지고 check 통과" "$PY" -I "$MM" check "$PM"
check "올린 기억의 수정 시각은 지금으로 바뀜(같은 밤 망각 정리가 도로 내리지 않게)" [ "$M0" != "$(stat -c %Y "$PM/a1.md" 2>/dev/null || stat -f %m "$PM/a1.md")" ]
check "사유(씀·안 씀)는 stderr" grep -q '씀 5·안 씀 1' "$T/pa.err"
for n in noev dep proj oneday moreun; do check "안 올림: $n" sh -c '! grep -q "^  load: always$" "$1/$2.md"' _ "$PM" $n; done
chg=$("$PY" -I "$MM" promote-always "$PM" "$PD" 2>/dev/null | tr '\n' ' ')
check "다음 실행은 남은 후보를 올림" [ "$chg" = "a4.md a5.md " ]
chg=$("$PY" -I "$MM" promote-always "$PM" "$PD" 2>/dev/null | tr '\n' ' ')
check "후보가 없으면 조용히 빈 출력" [ -z "$chg" ]
PM2="$T/pmem2"
for i in $(seq 1 14); do pm "$PM2" "k$i.md" feedback $'  sources: [user:2026-12-09]\n  load: always'; done
for n in c1 c2 c3; do pm "$PM2" $n.md feedback "$UE"; done
"$PY" -I "$T/mkfb.py" "$REPO/scripts" "$PM2" "$PD/state/recall-feedback.jsonl" c1.md:5:3:0 c2.md:4:3:0 c3.md:3:3:0
chg=$("$PY" -I "$MM" promote-always "$PM2" "$PD" 2>/dev/null | tr '\n' ' ')
check "상시 15개 상한에서 멈춤(14개 + 1개)" [ "$chg" = "c1.md " ]
check "이미 있는 always 는 내리지 않음" sh -c '[ "$(grep -l "^  load: always$" "$1"/*.md | wc -l | tr -d " ")" = 15 ]' _ "$PM2"
rm -f "$PD/state/recall-feedback.jsonl"
"$PY" -I "$MM" promote-always "$PM2" "$PD" >"$T/pa.out" 2>&1; rc=$?
check "자료 파일이 없으면 조용히 0" sh -c '[ "$1" = 0 ] && [ ! -s "$2" ]' _ "$rc" "$T/pa.out"

echo "== T11 필요했던 기억 판정(mem-needed)과 상시 규칙 고르기(R53)"
NM="$T/nmem"; ND="$T/ndata"; NP="$T/nproj"; mkdir -p "$NM" "$ND/state" "$NP/-Users-x-app" "$NP/-Users-x-maru-work"
for i in $(seq -w 1 12); do pm "$NM" "n$i.md" feedback "$UE"; done
pm "$NM" noev.md feedback '  sources: [session:aaaaaaaa]'; pm "$NM" proj.md project "$UE"; pm "$NM" old.md feedback $'  sources: [user:2026-12-09]\n  load: always'
cat > "$T/mktr.py" <<'PYEOF'
import sys, json, time, datetime
root, maru, given = sys.argv[1:4]
iso = lambda t: datetime.datetime.fromtimestamp(t, datetime.timezone.utc).isoformat().replace("+00:00", "Z")
now = time.time(); rows = []
def u(t, text, **k): rows.append(dict({"type": "user", "timestamp": iso(t), "message": {"content": text}}, **k))
for i in range(40): u(now - 5 * 86400 + i * 7200, "질문 %02d 코드를 고쳐 줘%s" % (i, "\ud83d" if i == 3 else ""))
u(now - 3000, "[마루 자동 알림] 하위 세션 보고가 도착했어요."); u(now - 2900, "좋아"); u(now - 2800, "사이드 질문이에요", isSidechain=True)
u(now - 2700, "요약 줄이에요", isCompactSummary=True); u(now - 40 * 86400, "아주 옛날 질문이에요")
rows += [{"type": "user", "message": "꼴이 어긋남"}, {"type": "user", "message": {"content": [{"type": "text", "text": None}]}}]
open(root + "/-Users-x-app/a.jsonl", "w").write("".join(json.dumps(r) + "\n" for r in rows))
open(root + "/-Users-x-maru-work/b.jsonl", "w").write(json.dumps({"type": "user", "timestamp": iso(now - 100), "message": {"content": "작업 폴더 글이에요"}}) + "\n")
# n01 이 가장 자주, n12 가 가장 드물게 필요했다. noev·proj 는 필요했어도 올릴 수 없다. 목록 밖 이름과 틀린 등급은 버린다
def ans(i): return dict([("n%02d.md" % k, 2) for k in range(1, 13) if i % (k + 2) == 0], **{"noev.md": 2, "proj.md": 2, "없는.md": 2, "old.md": 7})
json.dump([{str(j + 1): ans(b * 30 + j) for j in range(30 if b == 0 else 10)} for b in range(2)], open(given, "w"))
PYEOF
"$PY" -I "$T/mktr.py" "$NP" x "$T/given.json"
NEED() { "$PY" -I "$REPO/scripts/mem-needed.py" "$NM" "$ND" --projects "$NP" --exclude "/Us""ers/x/maru-work" "$@"; }
check "대상은 사용자가 쓴 글 40개뿐(자동 알림·맞장구·사이드·요약·옛 글·작업 폴더 제외)" [ "$(NEED --dry-run)" = "필요했던 기억 판정: 대상 글 40개, 규칙 14개" ]
check "--dry-run 은 아무것도 쓰지 않음" [ ! -e "$ND/state/mem-needed.jsonl" ]
echo '[{"1": {}}]' > "$T/bad.json"; NEED --from-json "$T/bad.json" >/dev/null
check "읽지 못한 답은 적지 않고 그 묶음만 건너뜀" [ "$(wc -c < "$ND/state/mem-needed.jsonl" | tr -d ' ')$(NEED --dry-run)" = "0필요했던 기억 판정: 대상 글 10개, 규칙 14개" ]
echo nan > "$ND/state/mem-needed.at"
check "어디까지 봤는지가 깨졌으면 처음부터" [ "$(NEED --dry-run)" = "필요했던 기억 판정: 대상 글 40개, 규칙 14개" ]
"$PY" -c 'import json,sys; json.dump(json.load(open(sys.argv[1]))[:1], open(sys.argv[2],"w"))' "$T/given.json" "$T/half.json"
NEED --from-json "$T/half.json" >/dev/null
check "둘째 묶음에서 모델을 못 불러도 첫 묶음 30개는 남음" [ "$(wc -l < "$ND/state/mem-needed.jsonl" | tr -d ' ')" = 30 ]
check "이어서 할 글은 남은 10개" [ "$(NEED --dry-run)" = "필요했던 기억 판정: 대상 글 10개, 규칙 14개" ]
"$PY" -c 'import json,sys; json.dump(json.load(open(sys.argv[1]))[1:], open(sys.argv[2],"w"))' "$T/given.json" "$T/rest.json"
NEED --from-json "$T/rest.json" >/dev/null
check "다 하면 40줄, 다시 부르면 할 일 없음" [ "$(wc -l < "$ND/state/mem-needed.jsonl" | tr -d ' ')$(NEED --dry-run)" = 40 ]
check "글 자체와 목록 밖 이름·틀린 등급은 남기지 않음" sh -c '! grep -q "질문\|없는.md\|old.md\|proj.md" "$1"' _ "$ND/state/mem-needed.jsonl"
chg=$("$PY" -I "$MM" promote-always "$NM" "$ND" --dry-run 2>/dev/null | wc -l | tr -d ' ')
check "--dry-run 은 자주 필요했던 10개를 내고 목록 파일을 만들지 않음" [ "$chg" = 10 -a ! -e "$ND/state/always-auto.txt" ]
"$PY" -I "$MM" promote-always "$NM" "$ND" >/dev/null 2>"$T/need.err"
check "자주 필요했던 10개를 올림(근거 없는 noev 와 드문 n11·n12 는 아님)" [ "$(grep -l '^  load: always$' "$NM"/n*.md | wc -l | tr -d ' ')$(grep -c 'load: always' "$NM/noev.md" "$NM/n11.md" "$NM/n12.md" | grep -c ':0$')" = 103 ]
check "사유는 필요한 글 수" grep -q '글 40개 가운데 14개에 필요' "$T/need.err"
check "올린 뒤에도 check 통과" "$PY" -I "$MM" check "$NM"
check "다시 불러도 바뀌지 않음" [ -z "$("$PY" -I "$MM" promote-always "$NM" "$ND" 2>/dev/null)" ]
# 순위에서 밀리면 이렇게 올린 것만 내린다. 사용자가 확인한 것과 전부터 있던 상시 규칙은 두고, 30일 안 쓰임 정리도 올린 것은 건너뛴다
"$PY" - "$ND/state/mem-needed.jsonl" <<'PYEOF'
import json, sys
R = [json.loads(l) for l in open(sys.argv[1])]
for r in R: r["f"].pop("n01.md", None); r["f"].pop("n02.md", None)
open(sys.argv[1], "w").write("".join(json.dumps(r) + "\n" for r in R))
PYEOF
sed -i.bak 's/^  load: always$/  load: always\n  verified: user@2026-12-20/' "$NM/n02.md"; rm -f "$NM/n02.md.bak"
chg=$("$PY" -I "$MM" promote-always "$NM" "$ND" 2>/dev/null | tr '\n' ' ')
check "밀린 n01 은 내리고 사용자가 확인한 n02·전부터 있던 old 는 둠" sh -c 'case " $1" in *" n01.md "*) ;; *) exit 1;; esac; grep -q "^  load: scope$" "$2/n01.md" && grep -q "^  load: always$" "$2/n02.md" && grep -q "^  load: always$" "$2/old.md"' _ "$chg" "$NM"
sed -i.bak 's/^  load: always$/  load: scope/' "$NM/n03.md"; rm -f "$NM/n03.md.bak"
sed -i.bak 's/^  load: scope$/  scope: tag:acme/' "$NM/n01.md"; rm -f "$NM/n01.md.bak"
"$PY" -I "$MM" promote-always "$NM" "$ND" >/dev/null 2>&1; "$PY" -I "$MM" promote-always "$NM" "$ND" >/dev/null 2>&1
check "사용자가 내린 n03 은 다시 올리지 않음" sh -c 'grep -q "^  load: scope$" "$1/n03.md" && grep -qx -- "-n03.md" "$2/state/always-auto.txt"' _ "$NM" "$ND"
"$PY" - "$ND/state/mem-needed.jsonl" <<'PYEOF'
import json, sys
R = [json.loads(l) for l in open(sys.argv[1])]
for r in R: r["f"]["n01.md"] = 2
open(sys.argv[1], "w").write("".join(json.dumps(r) + "\n" for r in R))
PYEOF
check "특정 태그의 기억은 가장 자주 필요했어도 올리지 않음" sh -c '! "$1" -I "$2" promote-always "$3" "$4" 2>/dev/null | grep -q n01' _ "$PY" "$MM" "$NM" "$ND"
head -20 "$ND/state/mem-needed.jsonl" > "$T/few"; mv "$T/few" "$ND/state/mem-needed.jsonl"
check "판정한 글이 30개보다 적으면 올리지도 내리지도 않음" [ -z "$("$PY" -I "$MM" promote-always "$NM" "$ND" 2>/dev/null)" ]
"$PY" -I - "$REPO/scripts" "$NM" "$ND/state" > "$T/sweep.out" 2>/dev/null <<'PYEOF'
import sys, os, time, json, glob
sys.path.insert(0, sys.argv[1]); import memuse
mem, state = sys.argv[2:4]; now = time.time()
open(os.path.join(state, "mem-use.jsonl"), "w").write("".join(json.dumps({"t": now - d * 86400, "k": "read", "f": ["x.md"]}) + "\n" for d in range(40, 0, -2)))
for p in glob.glob(mem + "/*.md"): os.utime(p, (now - 35 * 86400,) * 2)
print(" ".join(memuse.sweep(mem, state, now)[0]))
PYEOF
check "30일 안 쓰임 정리는 판정으로 올린 것을 건너뛰고 old 만 내림" [ "$(cat "$T/sweep.out")" = "old.md" ]

echo "== 비밀값처럼 보이는 출처는 그 항목만 뺀다(R51)"
S8="$T/m8"; mkdir -p "$S8"; HEX=0123456789abcdef0123456789abcdef
mk8() { printf '%s\n' '---' "name: $1" 'description: d' 'metadata:' '  type: user' "  sources: [$2]" '---' '본문' > "$S8/$1.md"; }
mk8 mix "session:abcd1234, url:https://example.com/$HEX"; mk8 only "url:https://example.com/$HEX"; mk8 notion "url:https://www.notion.so/Page-Title-$HEX"; mk8 fake "url:https://notion.so.example.com/$HEX"
mk8 query "url:https://www.notion.so/Page?x=$HEX"
"$PY" -I "$MM" drop-bad-hints "$S8" >/dev/null
check "노션 주소라도 쿼리의 긴 16진수는 빠짐" sh -c '! grep -q sources "$1"' _ "$S8/query.md"
check "섞인 목록은 비밀값 항목만 빠짐" grep -qx '  sources: \[session:abcd1234\]' "$S8/mix.md"
check "남는 항목이 없으면 sources 줄이 없음" sh -c '! grep -q sources "$1" && grep -q "type: user" "$1"' _ "$S8/only.md"
check "노션 페이지 주소는 그대로" grep -q "Page-Title-$HEX" "$S8/notion.md"
check "노션을 흉내 낸 주소는 빠짐" sh -c '! grep -q sources "$1"' _ "$S8/fake.md"
check "고친 뒤 검사 통과" "$PY" -I "$MM" check "$S8"

echo "== 가드"
check "시험이 쓰는 데이터 폴더는 모두 임시 폴더 안" sh -c 'case "$1" in "$2"/*) exit 0;; esac; exit 1' _ "$DATA" "$T"
check "추적 파일에 개인 절대 경로가 없음" sh -c '! grep -Il "/Us""ers/" "$1/scripts/memmeta.py" "$1/scripts/test-memmeta.sh" | grep -q .' _ "$REPO"
echo
if [ "$FAIL" = 0 ]; then echo "test-memmeta: OK ($N 항목)"; exit 0; else echo "test-memmeta: $FAIL/$N 실패"; exit 1; fi
