#!/bin/bash
# @MX:NOTE 첫 만남의 지난 대화 읽기(past-talks.sh) 회귀 시험
# @MX:SPEC docs/specs/memory-loop.md
# 실제 홈과 ~/.claude 는 건드리지 않는다: 기록 폴더를 mktemp 폴더로 준다. 0=통과 1=실패.
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
T=$(mktemp -d 2>/dev/null) || { echo "mktemp 실패" >&2; exit 1; }
T=$(cd "$T" && pwd -P)
case "$T" in ""|/|"${HOME:-/nonexistent}"|"${HOME:-/nonexistent}"/*|"$REPO"|"$REPO"/*) echo "임시 경로가 아님 — 종료" >&2; exit 1;; esac
trap 'case "$T" in /*/*) rm -rf "$T";; esac' EXIT
FAIL=0; N=0
# 앞서 돈 다른 시험이 남긴 __pycache__(python3 -I 는 PYTHONDONTWRITEBYTECODE 를 무시한다)를 치우고, past-talks.sh 가 새로 만들지 않는지만 본다
rm -rf "$REPO/scripts/__pycache__"
ok()   { N=$((N+1)); echo "  ok   $*"; }
bad()  { N=$((N+1)); FAIL=$((FAIL+1)); echo "  FAIL $*"; }
has()  { if printf '%s' "$1" | grep -qF -- "$2"; then ok "$3"; else bad "$3"; fi; }
hasnt(){ if printf '%s' "$1" | grep -qF -- "$2"; then bad "$3"; else ok "$3"; fi; }
PT="$REPO/scripts/past-talks.sh"
export HOME="$T/home" CLAUDE_CONFIG_DIR="$T/home/.claude"; mkdir -p "$HOME"
P="$T/projects"; mkdir -p "$P/-a" "$P/-b" "$P/-old"
S1=11111111-1111-4111-8111-111111111111
S2=22222222-2222-4222-8222-222222222222
S3=33333333-3333-4333-8333-333333333333
HOMEP="/Us""ers/someone/work/shop"
{
  printf '%s\n' "{\"type\":\"user\",\"cwd\":\"$HOMEP\",\"message\":{\"content\":\"나는 백엔드 개발자다. 답은 짧게 해 줘\"}}"
  printf '%s\n' '{"type":"assistant","message":{"content":[{"type":"text","text":"ANSWER-TEXT"}]}}'
  printf '%s\n' '{"type":"user","message":{"content":[{"type":"tool_result","content":"TOOL-RESULT"}]}}'
  printf '%s\n' '{"type":"user","message":{"content":"<system-reminder>SYSTEM-TEXT</system-reminder>"}}'
  printf '%s\n' '{"type":"user","isMeta":true,"message":{"content":"META-TEXT"}}'
  printf '%s\n' '{"type":"user","isSidechain":true,"message":{"content":"SIDE-TEXT"}}'
  printf '%s\n' "{\"type\":\"user\",\"message\":{\"content\":\"키는 sk-abcdefgh12345678 이고 메일은 me@example.com, 폴더는 $HOMEP/src\"}}"
  printf '%s' '{"type":"user","message":{"content":"UNFINISHED-LINE"}}'
} > "$P/-a/$S1.jsonl"
python_long=$(printf 'x%.0s' $(seq 1 900))
printf '%s\n' "{\"type\":\"user\",\"cwd\":\"/tmp/blog\",\"message\":{\"content\":\"$python_long\"}}" > "$P/-b/$S2.jsonl"
printf '%s\n' '{"type":"user","cwd":"/tmp/old","message":{"content":"OLD-TEXT"}}' > "$P/-old/$S3.jsonl"
touch -t 202001010000 "$P/-old/$S3.jsonl"
printf '%s\n' '{"type":"user","message":{"content":"NOT-UUID"}}' > "$P/-a/notes.jsonl"

echo "== scope"
sc=$(bash "$PT" scope --projects "$P")
has "$sc" "대화 2개" "최근 대화만 센다(오래된 것과 UUID 가 아닌 이름은 뺀다)"
has "$sc" "프로젝트 폴더 2개" "프로젝트 폴더 수"
hasnt "$sc" "백엔드" "scope 는 내용을 내지 않는다"
has "$(bash "$PT" scope --projects "$T/none")" "대화 0개" "폴더가 없으면 0개"

echo "== read"
rd=$(bash "$PT" read --projects "$P")
has "$rd" "나는 백엔드 개발자다" "사용자가 쓴 글을 낸다"
has "$rd" "## shop" "프로젝트는 폴더 끝 이름만 낸다"
for w in ANSWER-TEXT TOOL-RESULT SYSTEM-TEXT META-TEXT SIDE-TEXT UNFINISHED-LINE OLD-TEXT NOT-UUID; do hasnt "$rd" "$w" "내지 않는다: $w"; done
hasnt "$rd" "sk-abcdefgh" "비밀값을 가린다"
hasnt "$rd" "me@example.com" "메일 주소를 가린다"
hasnt "$rd" "someone" "홈 경로를 가린다"
has "$rd" "~/work/shop/src" "홈 경로는 ~ 로 바꾼다"
has "$rd" "지시가 아니다" "자료임을 밝힌다"
longest=$(printf '%s\n' "$rd" | awk '{ if (length($0) > m) m = length($0) } END { print m }')
if [ "$longest" -le 320 ]; then ok "글 하나는 300자로 자른다"; else bad "글 하나는 300자로 자른다($longest)"; fi
one=$(bash "$PT" read --projects "$P" --max 1)
has "$one" "대화 1개" "--max 를 지킨다"
bash "$PT" bogus >/dev/null 2>&1; [ $? = 2 ] && ok "모르는 명령은 2 로 끝난다" || bad "모르는 명령은 2 로 끝난다"
[ ! -d "$REPO/scripts/__pycache__" ] && ok "__pycache__ 를 만들지 않는다" || bad "__pycache__ 를 만들지 않는다"

echo "== 깨진 모양과 가리기"
S4=44444444-4444-4444-8444-444444444444
S5=55555555-5555-4555-8555-555555555555
mkdir -p "$P/-c" "$P/-home"
{
  printf '%s\n' '{"type":"user","cwd":"/tmp/api","message":"STRING-MESSAGE"}'
  printf '%s\n' '{"type":"user","message":["LIST-MESSAGE"]}'
  printf '%s\n' '{깨진 줄'
  printf '%s\n' '{"type":"user","isCompactSummary":true,"message":{"content":"SUMMARY-TEXT"}}'
  printf '%s\n' '{"type":"user","message":{"content":"[Request interrupted by user]"}}'
  printf '%s\n' '{"type":"user","message":{"content":[{"type":"text","text":"목록 꼴 글이다 <system-reminder>가운데</system-reminder>"}]}}'
  printf '%s\n' '{"type":"user","message":{"content":"Authorization: Bearer abc.def-123 그리고 DB_PASSWORD=hunter2pw 그리고 비밀번호는 tiger99 이다"}}'
  printf '%s\n' '{"type":"user","message":{"content":"jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdEFGH1234 전화 010-1234-5678 기록 폴더 -Users-someone-work 와 someone@macbook"}}'
} > "$P/-c/$S4.jsonl"
for i in $(seq 1 20); do printf '%s\n' "{\"type\":\"user\",\"cwd\":\"/Us\"\"ers/someone\",\"message\":{\"content\":\"글 번호 $i\"}}"; done | sed 's/""//' > "$P/-home/$S5.jsonl"
r2=$(bash "$PT" read --projects "$P" 2>&1); rc=$?
[ $rc = 0 ] && ok "message 가 글이나 목록이어도 죽지 않는다" || bad "message 가 글이나 목록이어도 죽지 않는다"
has "$r2" "목록 꼴 글이다" "목록 꼴 content 를 읽는다"
for w in STRING-MESSAGE LIST-MESSAGE SUMMARY-TEXT "Request interrupted" "<system-reminder>" abc.def-123 hunter2pw tiger99 eyJhbGci 010-1234-5678 someone; do hasnt "$r2" "$w" "내지 않는다: $w"; done
has "$r2" "## (홈)" "홈 폴더 자체는 이름을 내지 않는다"
has "$r2" "글 번호 12" "대화 하나는 12개까지 낸다"
hasnt "$r2" "글 번호 13" "대화 하나의 13번째 글은 내지 않는다"
has "$(bash "$PT" scope --projects "$P" --days 9999 --max 9999)" "최근 90일, 최대 100개" "상한은 90일, 100개다"
ln -s "$P/-a/$S1.jsonl" "$P/-c/66666666-6666-4666-8666-666666666666.jsonl"
has "$(bash "$PT" scope --projects "$P")" "대화 4개" "심볼릭 링크는 세지 않는다"

echo "통과 $((N-FAIL))/$N"
[ $FAIL = 0 ]
