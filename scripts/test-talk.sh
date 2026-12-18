#!/bin/bash
# @MX:NOTE 읽기 화면 기록 훅(talk-log.sh)의 시험
# @MX:SPEC docs/specs/reading-view.md
# 읽기 화면 기록 훅 시험: talk-log.sh(질문·최종 답변을 data/state/app/<session_id>.talk.jsonl 에 덧붙임; 이름은 훅 입력의 session_id)와 maru-claude.sh 의 --settings 배선, .claude/settings.json 의 훅 항목. 0=통과 1=실패.
# 저장소를 임시 폴더로 복사해 거기서만 돈다(실제 data/ 는 건드리지 않는다). HOME·CLAUDE_CONFIG_DIR 도 임시 폴더로 강제한다.
# 진짜 claude 는 부르지 않는다(가짜 claude 가 argv 만 기록). 네트워크 접속 없음.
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
# checkall "이름" [ 조건1 ] '&&' [ 조건2 ] …  : '&&' 로 이은 모든 조건을 각각 판정하고 하나라도 거짓이면 FAIL 로 센다.
# (check "이름" [ a ] && [ b ] 는 셸이 && 를 먼저 해석해 check 가 첫 조건만 보므로 뒤쪽 조건의 거짓을 놓친다.)
checkall() { local name=$1 a okk=1; shift; local cur=(); for a in "$@" "&&"; do if [ "$a" = "&&" ]; then if [ ${#cur[@]} -gt 0 ]; then "${cur[@]}" || okk=0; fi; cur=(); else cur+=("$a"); fi; done; if [ $okk = 1 ]; then ok "$name"; else bad "$name"; fi; }

# checkall 자체 시험: 일부러 거짓 조건을 넣어 FAIL 로 세어지는지 보고, 그 집계는 되돌린다(최종 집계를 오염시키지 않는다).
_n0=$N; _f0=$FAIL
checkall "일부러 거짓(뒤쪽)" [ 1 = 1 ] '&&' [ 1 = 2 ] >/dev/null
checkall "일부러 거짓(앞쪽)" [ 1 = 2 ] '&&' [ 1 = 1 ] >/dev/null
checkall "일부러 거짓(가운데)" [ 1 = 1 ] '&&' [ 1 = 2 ] '&&' [ 1 = 1 ] >/dev/null
checkall "모두 참" [ 1 = 1 ] '&&' [ 2 = 2 ] >/dev/null
_selfok=0; [ $((N-_n0)) = 4 ] && [ $((FAIL-_f0)) = 3 ] && _selfok=1
N=$_n0; FAIL=$_f0
if [ $_selfok = 1 ]; then ok "checkall 이 뒤쪽·가운데 조건의 거짓도 FAIL 로 셈(집계는 되돌림)"; else bad "checkall 이 거짓 조건을 FAIL 로 세지 못함"; fi

find_py() {
  local d
  for d in /Library/Developer/CommandLineTools/usr/bin /opt/homebrew/bin /usr/local/bin; do
    [ -x "$d/python3" ] && "$d/python3" -c 'pass' >/dev/null 2>&1 </dev/null && { printf '%s' "$d/python3"; return 0; }
  done
  return 1
}
REAL_PY=$(find_py) || { echo "동작하는 python3 없음 — 시험 불가" >&2; exit 1; }
PYDIR=$(dirname "$REAL_PY")
[ -d "$REPO/data" ] && touch "$T/stamp" && sleep 1 && touch "$T/stamp2"

R=$T/repo; mkdir -p "$R" "$T/home" "$T/cfg" "$T/stub" "$T/out side"
cp -R "$REPO/scripts" "$R/scripts"
TL=$R/scripts/talk-log.sh
[ -x "$TL" ] || { echo "talk-log.sh 없음/실행 불가" >&2; exit 1; }
APP=$R/data/state/app
SID=sess-12345678
F=$APP/$SID.talk.jsonl
BASEPATH=/usr/bin:/bin
# 스크립트 실행: 환경을 비우고 임시 HOME 만 준다. 표준출력·표준오류는 $T/so, $T/se 에 남기고 종료 코드를 돌려준다.
tl() { local role=$1 input=$2; shift 2; printf '%s' "$input" | env -i HOME="$T/home" PATH="$BASEPATH" MARU_TOOL_DIRS="$PYDIR" MARU_APP_SESSION="$SID" "$@" bash "$TL" "$role" >"$T/so" 2>"$T/se"; }
tlf() { local role=$1 file=$2; shift 2; env -i HOME="$T/home" PATH="$BASEPATH" MARU_TOOL_DIRS="$PYDIR" MARU_APP_SESSION="$SID" "$@" bash "$TL" "$role" <"$file" >"$T/so" 2>"$T/se"; }
pj() { "$REAL_PY" -I -c 'import json,sys;o=json.dumps(eval(sys.argv[1]),ensure_ascii=False);sys.stdout.write(o)' "$1"; }
mkin() { "$REAL_PY" -I -c 'import json,sys;import os;d={"transcript_path":"/x/y.jsonl","cwd":"/work/dir","hook_event_name":sys.argv[1],sys.argv[2]:(json.loads(sys.argv[3][1:]) if sys.argv[3][:1]=="\x01" else sys.argv[3])};sid=os.environ.get("TSID","sess-12345678")
if sid!="-":d={"session_id":sid,**d}
sys.stdout.write(json.dumps(d,ensure_ascii=False))' "$@"; }
UIN() { mkin UserPromptSubmit prompt "$1"; }
UINS() { TSID=$1 mkin UserPromptSubmit prompt "$2"; }   # UINS <session_id> <글>: 훅 입력의 session_id 를 지정("-" 는 필드 없음)
AIN() { mkin Stop last_assistant_message "$1"; }
# 기록 파일 질의: $1 = 파이썬 식(lines = 줄별 dict 목록)
q() { "$REAL_PY" -I -c 'import json,sys;lines=[json.loads(l) for l in open(sys.argv[1],encoding="utf-8")];print(eval(sys.argv[2]))' "$F" "$1"; }
nlines() { wc -l < "$F" | tr -d ' '; }
clean() { rm -rf "$APP"; }
mode_of() { stat -f %Lp "$1"; }

echo "== 쓰기와 형식"
clean
tl user "$(UIN '첫 질문입니다')"; rc=$?
checkall "user: exit 0, 표준출력·표준오류 비어 있음" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ]
check "파일이 <복사본>/data/state/app/<session_id>.talk.jsonl 에 생김" [ -f "$F" ]
tl assistant "$(AIN '첫 답변입니다')"; rc=$?
checkall "assistant: exit 0, 출력 없음" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ]
check "두 줄" [ "$(nlines)" = 2 ]
check "줄 형식: 키는 v, at, role, text 뿐(순서 포함)" [ "$(q '[list(l) for l in lines]')" = "[['v', 'at', 'role', 'text'], ['v', 'at', 'role', 'text']]" ]
check "1행: v=1 role=user text, 2행: role=assistant text" [ "$(q '[(l["v"],l["role"],l["text"]) for l in lines]')" = "[(1, 'user', '첫 질문입니다'), (1, 'assistant', '첫 답변입니다')]" ]
now=$(date +%s)
check "at 이 정수이고 지금 근처" [ "$(q 'all(type(l["at"]) is int and abs(l["at"]-'"$now"')<=10 for l in lines)')" = True ]
check "파일 모드 600" [ "$(mode_of "$F")" = 600 ]
check "저장하지 않는 값(session_id·cwd·경로)이 파일에 없음" sh -c '! grep -q -e "/work/dir" -e "/x/y.jsonl" -e "transcript" -e "session" -e "$2" "$1"' _ "$F" "$SID"
check "임시 파일이 남지 않음" [ "$(ls -A "$APP")" = "$SID.talk.jsonl" ]
check "각 줄이 한 줄 JSON(ensure_ascii=False: 한글이 그대로)" grep -q '첫 질문입니다' "$F"

echo "== 글 왕복(한글·따옴표·줄바꿈·역슬래시)"
clean
TXT=$'한글 "큰따옴표" \'작은\' \\ 역슬래시 \\n 글자\n둘째 줄\t탭\n\n넷째 줄 \U0001F600 {"a":1}'
tl user "$(UIN "$TXT")"
check "user 글이 그대로 돌아옴" [ "$("$REAL_PY" -I -c 'import json,sys;print(json.loads(open(sys.argv[1],encoding="utf-8").readline())["text"]==sys.argv[2])' "$F" "$TXT")" = True ]
check "여러 줄 글도 파일에서는 한 줄" [ "$(nlines)" = 1 ]
clean; tl assistant "$(AIN "$TXT")"
check "assistant 글이 그대로 돌아옴" [ "$("$REAL_PY" -I -c 'import json,sys;print(json.loads(open(sys.argv[1],encoding="utf-8").readline())["text"]==sys.argv[2])' "$F" "$TXT")" = True ]
clean; tl user '{"session_id":"sess-12345678","prompt":"\ud800 쌍 없음"}'; rc=$?
checkall "짝 없는 서로게이트가 든 JSON: exit 0, 유효한 UTF-8 한 줄이 남음" [ $rc = 0 ] '&&' [ "$(nlines)" = 1 ] '&&' [ "$(q 'lines[0]["text"]')" = "? 쌍 없음" ]

echo "== 아무것도 안 하는 경우"
clean
tl user "$(UIN 'x')" MARU_APP_SESSION=; rc=$?
checkall "MARU_APP_SESSION 비어 있음" [ $rc = 0 ] '&&' [ ! -e "$APP" ]
for bad_id in "short" "has_underscore1" 'a b c d e f g h' "../escape-12345" "$(printf 'x%.0s' $(seq 1 65))"; do
  tl user "$(UIN 'x')" MARU_APP_SESSION="$bad_id"; rc=$?
  checkall "형식이 틀린 세션 값($bad_id): 아무것도 안 씀" [ $rc = 0 ] '&&' [ -z "$(find "$R/data" "$R/scripts" -name '*.talk.jsonl' 2>/dev/null)" ] '&&' [ ! -e "$R/data/state/escape-12345.talk.jsonl" ]
done
env -i HOME="$T/home" PATH="$BASEPATH" MARU_TOOL_DIRS="$PYDIR" bash "$TL" user <<<"$(UIN x)" >"$T/so" 2>"$T/se"; rc=$?
checkall "MARU_APP_SESSION 환경변수 자체가 없음: exit 0, 파일 없음" [ $rc = 0 ] '&&' [ ! -e "$APP" ]
clean
tl bogus "$(UIN 'x')"; rc=$?; checkall "모르는 인자: 아무것도 안 함" [ $rc = 0 ] '&&' [ ! -e "$F" ]
tl "" "$(UIN 'x')"; rc=$?; checkall "인자 없음: 아무것도 안 함" [ $rc = 0 ] '&&' [ ! -e "$F" ]
tl user "$(UIN 'x')" MARU_NO_TALK_LOG=1; rc=$?; checkall "MARU_NO_TALK_LOG=1: 아무것도 안 함" [ $rc = 0 ] '&&' [ ! -e "$F" ]
tl user "$(UIN 'x')" MARU_NO_TALK_LOG=0; check "MARU_NO_TALK_LOG=0 은 끄지 않음" [ -f "$F" ]
clean
tl user "$(UIN 'x')" CLAUDE_CODE_ENTRYPOINT=sdk-cli; rc=$?; checkall "CLAUDE_CODE_ENTRYPOINT=sdk-cli(화면 없는 중첩 실행): 아무것도 안 함" [ $rc = 0 ] '&&' [ ! -e "$F" ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ]
tl assistant "$(AIN 'x')" CLAUDE_CODE_ENTRYPOINT=sdk-cli; check "sdk-cli: assistant 도 안 함" [ ! -e "$F" ]
tl user "$(UIN '진입점 cli')" CLAUDE_CODE_ENTRYPOINT=cli; check "CLAUDE_CODE_ENTRYPOINT=cli: 기록함" [ -f "$F" ]
clean; tl user "$(UIN '진입점 다른 값')" CLAUDE_CODE_ENTRYPOINT=sdk-cli2; check "sdk-cli2(정확히 sdk-cli 가 아님): 기록함" [ -f "$F" ]
clean; tl user "$(UIN '진입점 빈 값')" CLAUDE_CODE_ENTRYPOINT=; check "CLAUDE_CODE_ENTRYPOINT 가 빈 값: 기록함" [ -f "$F" ]
clean; tl user "$(UIN '진입점 없음')"; check "CLAUDE_CODE_ENTRYPOINT 없음: 기록함(위 모든 시험이 이미 환경을 비우고 돎)" [ -f "$F" ]
clean
tl user "$(UIN 'x')" AGENT_REFLECTING=1; rc=$?; checkall "AGENT_REFLECTING=1(회고 헤드리스): 아무것도 안 함" [ $rc = 0 ] '&&' [ ! -e "$F" ]
tl assistant "$(AIN 'x')" AGENT_REFLECTING=1; check "AGENT_REFLECTING: assistant 도 안 함" [ ! -e "$F" ]
tl user "$(UIN '   '$'\n\t ')"; rc=$?; checkall "공백뿐인 질문: 안 씀" [ $rc = 0 ] '&&' [ ! -e "$F" ]
tl assistant "$(AIN '')"; check "빈 답변: 안 씀" [ ! -e "$F" ]
for v in '123' 'null' '["a"]' '{"a":1}' 'true'; do
  tl user "$(UIN $'\x01'"$v")"; rc=$?; checkall "문자열이 아닌 prompt($v): 안 씀" [ $rc = 0 ] '&&' [ ! -e "$F" ]
done
tl assistant '{"hook_event_name":"Stop","prompt":"질문 필드"}'; check "assistant 에 last_assistant_message 가 없으면 안 씀(prompt 는 안 봄)" [ ! -e "$F" ]
tl user '{"hook_event_name":"UserPromptSubmit","last_assistant_message":"답변 필드"}'; check "user 에 prompt 가 없으면 안 씀" [ ! -e "$F" ]
tl user '[1,2]'; check "JSON 이 객체가 아니면 안 씀" [ ! -e "$F" ]
tl user '{"prompt": "끊긴'; rc=$?; checkall "깨진 JSON: exit 0, 안 씀, 출력 없음" [ $rc = 0 ] '&&' [ ! -e "$F" ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ]
tl user ''; rc=$?; checkall "빈 입력: exit 0, 안 씀" [ $rc = 0 ] '&&' [ ! -e "$F" ]
tl user 'garbage {{{'; check "쓰레기 입력: 안 씀" [ ! -e "$F" ]

echo "== 파일 이름은 훅 입력의 session_id"
clean
NOFILES() { [ -z "$(find "$T" -name '*.talk.jsonl' ! -path "$T/elsewhere/*" 2>/dev/null | head -1)" ] && [ -z "$(ls -A "$APP" 2>/dev/null)" ]; }
tl user "$(UINS - x)"; rc=$?
checkall "입력에 session_id 가 없음: exit 0, 아무것도 안 씀(출력 없음)" [ $rc = 0 ] '&&' NOFILES '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ]
for badsid in "short" "has_under12345" "a b c d e f g h" "../x" "a/b" "../../etc-12345678" "sess-1234567/../x" "$(printf 'x%.0s' $(seq 1 65))" $'sess-12345678\nx'; do
  tl user "$(UINS "$badsid" x)"; rc=$?
  checkall "형식이 틀린 session_id($badsid): 아무것도 안 씀" [ $rc = 0 ] '&&' NOFILES '&&' [ ! -e "$R/data/state/x.talk.jsonl" ] '&&' [ ! -e "$R/data/x.talk.jsonl" ] '&&' [ ! -e "$T/x.talk.jsonl" ]
done
for rawv in '123' 'null' '["sess-12345678"]' '{"a":1}' 'true' '""'; do
  tl user "{\"session_id\":$rawv,\"prompt\":\"x\"}"; rc=$?
  checkall "문자열이 아닌 session_id($rawv): 안 씀" [ $rc = 0 ] '&&' NOFILES
done
tl assistant "{\"session_id\":\"sess-12345678\",\"last_assistant_message\":\"\"}"; check "session_id 가 맞아도 글이 비면 안 씀" NOFILES
tl user "$(UINS sess-aaaaaaaa 'A 질문')"; tl user "$(UINS sess-bbbbbbbb 'B 질문')"
checkall "같은 MARU_APP_SESSION 에 session_id 가 다르면 파일이 따로 생김" [ "$(ls "$APP" | sort | tr '\n' ' ')" = "sess-aaaaaaaa.talk.jsonl sess-bbbbbbbb.talk.jsonl " ] '&&' [ "$(wc -l < "$APP/sess-aaaaaaaa.talk.jsonl" | tr -d ' ')" = 1 ] '&&' [ "$(wc -l < "$APP/sess-bbbbbbbb.talk.jsonl" | tr -d ' ')" = 1 ] '&&' grep -q 'A 질문' "$APP/sess-aaaaaaaa.talk.jsonl" '&&' grep -q 'B 질문' "$APP/sess-bbbbbbbb.talk.jsonl"
check "MARU_APP_SESSION 이름의 파일은 만들지 않음" [ ! -e "$APP/$SID.talk.jsonl" ]
clean
tl user "$(UIN '이어 쓰기 1')" MARU_APP_SESSION=app1-aaaaaaaa; tl assistant "$(AIN '이어 쓰기 2')" MARU_APP_SESSION=app2-bbbbbbbb; tl user "$(UIN '이어 쓰기 3')" MARU_APP_SESSION=app3-cccccccc
checkall "MARU_APP_SESSION 이 바뀌어도 session_id 가 같으면 같은 파일에 이어 씀(3줄, 파일 하나)" [ "$(ls "$APP")" = "$SID.talk.jsonl" ] '&&' [ "$(nlines)" = 3 ] '&&' [ "$(q '[l["text"] for l in lines]')" = "['이어 쓰기 1', '이어 쓰기 2', '이어 쓰기 3']" ]
clean
"$REAL_PY" -I -c 'import json,sys;sys.stdout.write(json.dumps({"session_id":"sess-trunc0001","hook_event_name":"UserPromptSubmit","prompt":"가"*1500000},ensure_ascii=False))' > "$T/t1.json"
tlf user "$T/t1.json"
checkall "잘린 입력에서 정규식으로 session_id 를 찾음: 그 이름의 파일에 lost 줄" [ "$(ls "$APP")" = "sess-trunc0001.talk.jsonl" ] '&&' [ "$(wc -l < "$APP/sess-trunc0001.talk.jsonl" | tr -d ' ')" = 1 ] '&&' grep -q '"lost":true' "$APP/sess-trunc0001.talk.jsonl"
clean
"$REAL_PY" -I -c 'import sys;sys.stdout.write("{\"hook_event_name\":\"UserPromptSubmit\",\"session_id\"  :\n \"sess-trunc0002\",\"prompt\":\""+"가"*1500000+"\"}")' > "$T/t1b.json"
tlf user "$T/t1b.json"
check "잘린 입력: 키·값 사이 공백·줄바꿈이 있어도 찾음" [ "$(ls "$APP")" = "sess-trunc0002.talk.jsonl" ]
clean
"$REAL_PY" -I -c 'import json,sys;sys.stdout.write(json.dumps({"hook_event_name":"UserPromptSubmit","prompt":"가"*1500000,"session_id":"sess-trunc0003"},ensure_ascii=False))' > "$T/t2.json"
tlf user "$T/t2.json"; rc=$?
checkall "잘린 입력에서 session_id 가 상한 밖에 있어 못 찾음: exit 0, 안 씀" [ $rc = 0 ] '&&' NOFILES
for badraw in '../x' 'short' 'a/b-12345678'; do
  "$REAL_PY" -I -c 'import sys,json;sys.stdout.write("{\"session_id\":"+json.dumps(sys.argv[1])+",\"prompt\":\""+"가"*1500000+"\"}")' "$badraw" > "$T/t3.json"
  tlf user "$T/t3.json"; rc=$?
  checkall "잘린 입력에서 형식이 틀린 session_id($badraw): 안 씀" [ $rc = 0 ] '&&' NOFILES
done
"$REAL_PY" -I -c 'import sys;sys.stdout.write("{\"prompt\":\""+"가"*1500000+"\"}")' > "$T/t4.json"
tlf user "$T/t4.json"; check "잘린 입력에 session_id 가 아예 없음: 안 씀" NOFILES
"$REAL_PY" -I -c 'import sys;sys.stdout.write("{\"session_id\":\"../../x-12345678\",\"note\":\"\\\"session_id\\\":\\\"sess-trick0001\\\"\",\"prompt\":\""+"가"*1500000+"\"}")' > "$T/t5.json"
tlf user "$T/t5.json"
check "잘린 입력: 틀린 값 뒤에 따옴표를 이스케이프한 가짜 session_id 문자열이 있어도 속지 않음" sh -c '[ ! -e "$1/sess-trick0001.talk.jsonl" ]' _ "$APP"
clean

echo "== 입력 상한(4194304바이트)"
clean
"$REAL_PY" -I -c 'import json,sys;sys.stdout.write(json.dumps({"session_id":"sess-12345678","hook_event_name":"UserPromptSubmit","prompt":"가"*300000,"x":"y"}, ensure_ascii=False))' > "$T/big.json"
checkall "시험 입력이 262144바이트를 넘고 4194304 안" [ "$(wc -c < "$T/big.json" | tr -d ' ')" -gt 262144 ] '&&' [ "$(wc -c < "$T/big.json" | tr -d ' ')" -lt 4194304 ]
tlf user "$T/big.json"; rc=$?; checkall "262144바이트 넘고 4194304 안: exit 0, 긴 글이 cut 으로 기록됨" [ $rc = 0 ] '&&' [ "$(q '(len(lines[0]["text"]),lines[0]["cut"],"lost" in lines[0])')" = "(200000, True, False)" ]
clean
"$REAL_PY" -I -c 'import json,sys;sys.stdout.write(json.dumps({"session_id":"sess-12345678","hook_event_name":"UserPromptSubmit","prompt":"끝","pad":"p"*300000}))' > "$T/big2.json"
tlf user "$T/big2.json"; checkall "뒤쪽 필드가 커도 4194304 안이면 정상 기록" [ "$(nlines)" = 1 ] '&&' [ "$(q 'lines[0]["text"]')" = "끝" ]
clean
"$REAL_PY" -I -c 'import json,sys;b=json.dumps({"session_id":"sess-12345678","prompt":"정확","pad":""});n=4194304-len(b.encode());sys.stdout.write(json.dumps({"session_id":"sess-12345678","prompt":"정확","pad":"p"*n}))' > "$T/exact_lim.json"
check "시험 입력이 정확히 4194304바이트" [ "$(wc -c < "$T/exact_lim.json" | tr -d ' ')" = 4194304 ]
tlf user "$T/exact_lim.json"; checkall "정확히 상한 크기인 온전한 JSON: 파싱되어 정상 기록(lost 아님)" [ "$(nlines)" = 1 ] '&&' [ "$(q '(lines[0]["text"],"lost" in lines[0])')" = "('정확', False)" ]
clean
"$REAL_PY" -I -c 'import json,sys;sys.stdout.write(json.dumps({"session_id":"sess-12345678","hook_event_name":"UserPromptSubmit","prompt":"가"*1500000,"x":"y"}, ensure_ascii=False))' > "$T/huge.json"
check "시험 입력이 4194304바이트를 넘음" [ "$(wc -c < "$T/huge.json" | tr -d ' ')" -gt 4194304 ]
tlf user "$T/huge.json"; rc=$?
checkall "4194304바이트 넘는 입력: exit 0, 출력 없음, lost 줄 하나" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ] '&&' [ "$(nlines)" = 1 ] '&&' [ "$(q '[(list(l),l["role"],l["text"],l["lost"]) for l in lines]')" = "[(['v', 'at', 'role', 'text', 'lost'], 'user', '', True)]" ]
tlf user "$T/huge.json"
check "lost 거듭 쓰기 방지: 같은 role 이면 안 씀" [ "$(nlines)" = 1 ]
"$REAL_PY" -I -c 'import json,sys;sys.stdout.write(json.dumps({"session_id":"sess-12345678","hook_event_name":"Stop","last_assistant_message":"나"*1500000,"x":"y"}, ensure_ascii=False))' > "$T/huge_a.json"
tlf assistant "$T/huge_a.json"
checkall "role 이 다르면 lost 줄을 씀" [ "$(nlines)" = 2 ] '&&' [ "$(q '[(l["role"],l.get("lost")) for l in lines]')" = "[('user', True), ('assistant', True)]" ]
tl user "$(UIN '정상 질문')"; tlf user "$T/huge.json"
checkall "정상 줄이 사이에 있으면 lost 줄을 다시 씀" [ "$(nlines)" = 4 ] '&&' [ "$(q 'lines[-1].get("lost")')" = True ]

echo "== 글 길이 상한(200000자)"
clean
"$REAL_PY" -I -c 'import json,sys;sys.stdout.write(json.dumps({"session_id":"sess-12345678","hook_event_name":"Stop","last_assistant_message":"가"*200000},ensure_ascii=False))' > "$T/exact.json"
tlf assistant "$T/exact.json"
check "정확히 200000자: 자르지 않음, cut 없음" [ "$(q '(len(lines[0]["text"]),"cut" in lines[0])')" = "(200000, False)" ]
clean
"$REAL_PY" -I -c 'import json,sys;sys.stdout.write(json.dumps({"session_id":"sess-12345678","hook_event_name":"Stop","last_assistant_message":"나"*199999+"\U0001F600\U0001F600abc"},ensure_ascii=False))' > "$T/long.json"
tlf assistant "$T/long.json"; rc=$?
checkall "200000자 넘음: exit 0, 200000자로 자르고 cut=true" [ $rc = 0 ] '&&' [ "$(q '(len(lines[0]["text"]),lines[0]["cut"],list(lines[0]))')" = "(200000, True, ['v', 'at', 'role', 'text', 'cut'])" ]
check "자른 끝이 온전한 코드포인트(이모지 앞쪽 하나까지, 짝 없는 서로게이트 없음, UTF-8 로 읽힘)" [ "$(q 'lines[0]["text"][-1]=="\U0001F600" and not any(0xd800<=ord(c)<=0xdfff for c in lines[0]["text"])')" = True ]
check "한 줄 크기가 합리적(1MB 이하)" [ "$(wc -c < "$F" | tr -d ' ')" -lt 1048576 ]

echo "== 같은 내용 거듭 쓰기"
clean
tl assistant "$(AIN '같은 답변')"; tl assistant "$(AIN '같은 답변')"
check "같은 assistant 두 번: 한 줄" [ "$(nlines)" = 1 ]
tl user "$(UIN '같은 답변')"
check "role 이 다르면 같은 글이어도 씀" [ "$(nlines)" = 2 ]
tl user "$(UIN '같은 답변')"
check "마지막 줄과 같으면 안 씀" [ "$(nlines)" = 2 ]
tl assistant "$(AIN '같은 답변')"
check "마지막 줄이 아닌 같은 줄은 막지 않음" [ "$(nlines)" = 3 ]
tl assistant "$(AIN '다른 답변')"
check "글이 다르면 씀" [ "$(nlines)" = 4 ]
clean; tlf assistant "$T/long.json"; tlf assistant "$T/long.json"
check "잘린 긴 글도 거듭 쓰지 않음" [ "$(nlines)" = 1 ]
clean; mkdir -p "$APP"; printf '{"v":1,"at":1,"role":"user","text":"끊긴 줄' > "$F"; chmod 600 "$F"
tl user "$(UIN '이어서')"; rc=$?
checkall "끝에 줄바꿈 없는 깨진 줄 뒤: 줄을 바꿔 덧붙임, 마지막 줄은 온전" [ $rc = 0 ] '&&' [ "$(tail -1 "$F")" != "" ] '&&' [ "$(wc -l < "$F" | tr -d ' ')" = 2 ] '&&' [ "$(tail -1 "$F" | "$REAL_PY" -I -c 'import json,sys;print(json.loads(sys.stdin.read())["text"])')" = "이어서" ]

echo "== 줄 수 상한(240 초과 → 최근 200줄)"
clean
for i in $(seq 1 240); do tl user "$(UIN "m$i")"; done
check "240줄까지는 그대로 쌓임" [ "$(nlines)" = 240 ]
check "240줄: 처음과 끝" [ "$(q '(lines[0]["text"],lines[-1]["text"])')" = "('m1', 'm240')" ]
tl user "$(UIN 'm241')"
check "241줄째: 200줄로 줄어듦" [ "$(nlines)" = 200 ]
check "최근 200줄 유지, 순서 보존(m42..m241)" [ "$(q '[l["text"] for l in lines]==["m%d"%i for i in range(42,242)]')" = True ]
check "줄인 뒤에도 모드 600" [ "$(mode_of "$F")" = 600 ]
check "임시 파일이 남지 않음" [ "$(ls -A "$APP")" = "$SID.talk.jsonl" ]
tl user "$(UIN 'm242')"
checkall "줄인 뒤에는 다시 덧붙임(201줄)" [ "$(nlines)" = 201 ] '&&' [ "$(q 'lines[-1]["text"]')" = m242 ]

echo "== 크기 상한(8MB 넘으면 정리, 6MB 이하만 남김)"
gen_big() { "$REAL_PY" -I -c 'import json,sys;sys.stdout.write(json.dumps({"session_id":"sess-12345678","hook_event_name":"Stop","last_assistant_message":"\U0001F600"*65500+sys.argv[1]},ensure_ascii=False))' "$1" > "$T/g.json"; }
clean
sz=0; cleaned_at=0; maxsz=0
for i in $(seq 1 45); do
  gen_big "n$i"; t0=$(date +%s); tlf assistant "$T/g.json"; t1=$(date +%s)
  sz=$(wc -c < "$F" | tr -d ' '); [ "$sz" -gt "$maxsz" ] && maxsz=$sz
  [ "$cleaned_at" = 0 ] && [ "$(nlines)" -lt "$i" ] && cleaned_at=$i && cleaned_secs=$((t1-t0))
done
checkall "긴 줄이 쌓이면(240줄 전에) 8MB 를 넘는 시점에 정리됨" [ "$cleaned_at" -ge 30 ] '&&' [ "$cleaned_at" -le 36 ]
check "정리하는 실행이 5초 안에 끝남" [ "${cleaned_secs:-99}" -le 4 ]
check "파일이 8MB 를 크게 넘은 적 없음(최대 크기 < 8MB + 한 줄)" [ "$maxsz" -lt $((8*1024*1024 + 300000)) ]
checkall "정리 뒤에도 계속 기록됨: 마지막 줄이 n45, 번호가 증가하는 순서 그대로" [ "$(q 'lines[-1]["text"][-3:]')" = n45 ] '&&' [ "$(q '(lambda ns: ns==sorted(ns) and len(set(ns))==len(ns))([int(l["text"].lstrip(chr(128512))[1:]) for l in lines])')" = True ]
checkall "남은 줄: 200줄 이하이고 크기가 8MB 이하(6MB 로 정리된 뒤 몇 줄 더해짐)" [ "$(nlines)" -le 200 ] '&&' [ "$(wc -c < "$F" | tr -d ' ')" -le $((8*1024*1024)) ]
# 한 줄이 6MB 보다 큰 경우는 만들 수 없으므로(글 200000자 상한), 가장 최근 줄은 항상 남는다는 것은 17MB 파일로 확인한다
rm -f "$F"; "$REAL_PY" -I -c 'f=open("'"$F"'","wb");f.truncate(17*1024*1024)'; chmod 600 "$F"
tl user "$(UIN '큰 파일 뒤')"; rc=$?
checkall "17MB 파일(줄 하나가 6MB 초과): exit 0, 새 줄이 남고 파일이 작아짐" [ $rc = 0 ] '&&' [ "$(wc -c < "$F" | tr -d ' ')" -lt 1000 ] '&&' [ "$(q 'lines[-1]["text"]')" = "큰 파일 뒤" ]
tl user "$(UIN '그 뒤')"
check "그 뒤에도 계속 기록됨" [ "$(q 'lines[-1]["text"]')" = "그 뒤" ]
rm -f "$F"; "$REAL_PY" -I -c 'f=open("'"$F"'","wb");f.truncate(65*1024*1024)'; chmod 600 "$F"
t0=$(date +%s); tl user "$(UIN '64MB 초과 뒤')"; rc=$?; t1=$(date +%s)
checkall "64MB 초과 파일: 읽지 않고 새 줄 하나만 든 파일로 바뀜(5초 안)" [ $rc = 0 ] '&&' [ "$(nlines)" = 1 ] '&&' [ "$(q 'lines[0]["text"]')" = "64MB 초과 뒤" ] '&&' [ $((t1-t0)) -le 4 ] '&&' [ "$(mode_of "$F")" = 600 ] '&&' [ "$(ls -A "$APP")" = "$SID.talk.jsonl" ]
tl user "$(UIN '64MB 뒤 다음')"
check "64MB 초과 처리 뒤에도 계속 기록됨" [ "$(nlines)" = 2 ]
# 정리용 임시 파일을 만들 수 없어도(폴더 쓰기 불가) 기록은 멈추지 않고 덧붙는다
clean
for i in $(seq 1 240); do tl user "$(UIN "m$i")"; done
chmod 500 "$APP"; tl user "$(UIN 'm241')"; rc=$?; chmod 700 "$APP"
checkall "정리에 실패해도: exit 0, 기록은 덧붙고(241줄), 임시 파일이 남지 않음" [ $rc = 0 ] '&&' [ "$(nlines)" = 241 ] '&&' [ "$(ls -A "$APP")" = "$SID.talk.jsonl" ]
tl user "$(UIN 'm242')"
check "폴더가 다시 쓰기 가능해지면 정리됨(200줄 이하)" [ "$(nlines)" -le 200 ]

echo "== 링크·비정상 파일"
clean; mkdir -p "$APP"; printf 'victim\n' > "$T/victim"; ln -s "$T/victim" "$F"
tl user "$(UIN 'x')"; rc=$?
checkall "기록 파일이 심볼릭 링크: 안 씀(대상 파일 그대로)" [ $rc = 0 ] '&&' [ "$(cat "$T/victim")" = victim ] '&&' [ -L "$F" ]
rm -f "$F"; mkdir "$F"
tl user "$(UIN 'x')"; rc=$?
checkall "기록 파일이 폴더: 안 씀, exit 0" [ $rc = 0 ] '&&' [ -d "$F" ] '&&' [ -z "$(ls -A "$F")" ]
rmdir "$F"; ln -s "$T/nonexistent" "$F"
tl user "$(UIN 'x')"
check "끊어진 심볼릭 링크: 대상을 만들지 않음" [ ! -e "$T/nonexistent" ]
rm -f "$F"
clean; mkdir -p "$R/data/state"; mkdir -p "$T/elsewhere"; ln -s "$T/elsewhere" "$APP"
tl user "$(UIN 'x')"; rc=$?
checkall "data/state/app 이 심볼릭 링크: 안 씀(대상 폴더 비어 있음)" [ $rc = 0 ] '&&' [ -L "$APP" ] '&&' [ -z "$(ls -A "$T/elsewhere")" ]
rm -f "$APP"
rm -rf "$T/elsewhere"

echo "== python3 를 못 찾을 때"
clean
tl user "$(UIN 'x')" MARU_TOOL_DIRS= PATH="$T/stub:/usr/bin:/bin"; rc=$?
checkall "python3 없음: exit 0, 출력 없음, 파일 없음" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ] '&&' [ ! -e "$F" ]
mkdir -p "$T/badpy"; printf '%s\n' '#!/bin/sh' 'exit 1' > "$T/badpy/python3"; chmod +x "$T/badpy/python3"
tl user "$(UIN 'x')" MARU_TOOL_DIRS="$T/badpy" PATH="$T/badpy:$BASEPATH"; rc=$?
checkall "고장난 python3: exit 0, 출력 없음, 파일 없음" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ] '&&' [ ! -e "$F" ]
mkdir -p "$T/pathpy"; printf '%s\n' '#!/bin/sh' "exec \"$REAL_PY\" \"\$@\"" > "$T/pathpy/python3"; chmod +x "$T/pathpy/python3"
tl user "$(UIN '경로의 python')" MARU_TOOL_DIRS= PATH="$T/pathpy:/usr/bin:/bin"
check "MARU_TOOL_DIRS 가 비어도 PATH 의 python3 를 찾음" [ -f "$F" ]

echo "== 표준출력·종료 코드(여러 경우)"
clean
allok=1; anyout=0
for args in "user|$(UIN 'a')" "assistant|$(AIN 'b')" "bogus|{}" "user|garbage" "user|" "assistant|$(UIN 'c')"; do
  tl "${args%%|*}" "${args#*|}"; [ $? = 0 ] || allok=0; { [ -s "$T/so" ] || [ -s "$T/se" ]; } && anyout=1
done
check "모든 경우 exit 0" [ $allok = 1 ]
check "모든 경우 표준출력·표준오류가 비어 있음" [ $anyout = 0 ]
chmod 500 "$APP" 2>/dev/null
tl user "$(UIN 'z')"; rc=$?; checkall "쓸 수 없는 폴더: exit 0, 출력 없음" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ]
chmod 700 "$APP"

echo "== 활동 기록(pre·post): data/state/app/<session_id>.act.jsonl"
AF=$APP/$SID.act.jsonl
set +B   # macOS 의 bash 3.2 는 "$(f "{'a':1,'b':2}")" 처럼 중첩된 따옴표 안의 {a,b} 를 중괄호 확장해 버린다
# mkact <pre|post> <tool> <tool_use_id> <tool_input 파이썬 식> [<추가 필드 파이썬 식 dict>]: 훅 입력 JSON 을 만든다
mkact() { "$REAL_PY" -I -c '
import json, sys, os
d = {"session_id": os.environ.get("TSID", "sess-12345678"), "hook_event_name": "PreToolUse" if sys.argv[1] == "pre" else "PostToolUse", "tool_name": sys.argv[2], "tool_use_id": sys.argv[3], "tool_input": eval(sys.argv[4])}
if len(sys.argv) > 5:
    d.update(eval(sys.argv[5]))
sys.stdout.write(json.dumps(d))' "$@"; }   # ensure_ascii 기본값: 짝 없는 서로게이트도 \ud800 글자 그대로 보낼 수 있다
tla() { local k=$1; shift; tl "$k" "$(mkact "$k" "$@")"; }   # tla <pre|post> <tool> <id> <input> [<extra>]
aq() { "$REAL_PY" -I -c 'import json,sys;lines=[json.loads(l) for l in open(sys.argv[1],encoding="utf-8")];print(eval(sys.argv[2]))' "$AF" "$1"; }
anl() { wc -l < "$AF" | tr -d ' '; }
sumof() { tla pre "$@"; aq 'lines[-1]["sum"]'; }   # sumof <tool> <id> <input>: 방금 쓴 pre 줄의 sum
clean
tla pre Bash toolu_01abc "{'command':'ls -la','description':'폴더 목록 보기'}"; rc=$?
checkall "pre: exit 0, 출력 없음, 파일이 생김" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ] '&&' [ -f "$AF" ] '&&' [ ! -e "$F" ]
check "pre 줄: 키가 v, at, k, id, tool, sum 순서이고 값이 맞음" [ "$(aq '[list(lines[0]), lines[0]["v"], lines[0]["k"], lines[0]["id"], lines[0]["tool"], lines[0]["sum"]]')" = "[['v', 'at', 'k', 'id', 'tool', 'sum'], 1, 'pre', 'toolu_01abc', 'Bash', '폴더 목록 보기']" ]
check "at 이 소수 셋째 자리까지 있는 초 단위 숫자이고 지금 근처" sh -c 'l=$(head -1 "$1"); case "$l" in *"\"at\":"[0-9]*"."[0-9][0-9][0-9]","*) exit 0;; *) exit 1;; esac' _ "$AF"
check "at 값이 지금 근처" [ "$(aq 'abs(lines[0]["at"]-'"$(date +%s)"')<=10')" = True ]
tla post Bash toolu_01abc "{'command':'ls'}" "{'duration_ms':123,'tool_response':{'stdout':'x','is_error':False}}"; rc=$?
checkall "post: exit 0, 출력 없음, 두 줄" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ] '&&' [ "$(anl)" = 2 ]
check "post 줄: 키가 v, at, k, id, tool, ms(sum·err 없음)" [ "$(aq '[list(lines[1]), lines[1]["k"], lines[1]["id"], lines[1]["tool"], lines[1]["ms"]]')" = "[['v', 'at', 'k', 'id', 'tool', 'ms'], 'post', 'toolu_01abc', 'Bash', 123]" ]
check "파일 모드 600" [ "$(mode_of "$AF")" = 600 ]
check "임시 파일이 남지 않음" [ "$(ls -A "$APP")" = "$SID.act.jsonl" ]

echo "== 활동 기록: 서브에이전트 칸(ag·st·sa, 읽기 화면 R44)"
clean
tla pre Read toolu_s1 "{'file_path':'/x/y/a.md'}" "{'agent_id':'a1b2c3','agent_type':'Explore'}"
tla post Read toolu_s1 "{'file_path':'/x/y/a.md'}" "{'agent_id':'a1b2c3','duration_ms':5}"
tla pre Agent toolu_ag "{'description':'둘째 찾기','subagent_type':'Explore','prompt':'p'}"
tla post Agent toolu_ag "{'description':'둘째 찾기'}" "{'tool_response':{'agentId':'a9z8'}}"
tla pre Read toolu_s2 "{'file_path':'/x/b.md'}" "{'agent_id':'bad id!'}"
tla pre Agent toolu_ag2 "{'description':'d','subagent_type':'bad type!'}"
check "서브에이전트 안의 pre·post 에 ag, Agent pre 에 st, Agent post 에 sa" [ "$(aq '[lines[0].get("ag"), lines[1].get("ag"), lines[2].get("st"), lines[3].get("sa"), list(lines[0])]')" = "['a1b2c3', 'a1b2c3', 'Explore', 'a9z8', ['v', 'at', 'k', 'id', 'tool', 'ag', 'sum']]" ]
check "형식이 틀린 agent_id·subagent_type 은 그 칸만 빼고 줄은 씀" [ "$(aq '[len(lines), "ag" in lines[4], "st" in lines[5], lines[5]["sum"]]')" = "[6, False, False, 'd']" ]
clean
tla pre mcp__claude_ai_Notion__notion-update-page toolu_m1 "{'page_id':'p','title':'주간 회의록','content':'본문 비밀'}"
tla pre mcp__x__fetch toolu_m2 "{'url':'https://docs.example.test/a/b?token=zzz','body':'x'}"
tla pre mcp__x__get toolu_m3 "{'id':'abcdef0123456789abcdef0123456789','content':'x'}"
tla pre mcp__x__send toolu_m4 "{'content':'본문만','api_key':'k'}"
check "MCP 요약: 정한 키 하나(40자), url 은 쿼리 없이, 비밀값처럼 보이면·본문만 있으면 빈 글" [ "$(aq '[l["sum"] for l in lines]')" = "['주간 회의록', 'docs.example.test/a/b', '', '']" ]

echo "== 활동 기록: 도구별 요약"
clean
check "Bash description 이 있으면 그것(명령은 안 씀)" [ "$(sumof Bash t1 "{'command':'rm -rf /tmp/zzz','description':'임시 폴더 지우기'}")" = "임시 폴더 지우기" ]
check "Bash description 이 없으면 명령의 첫 낱말만" [ "$(sumof Bash t2 "{'command':'git status --short'}")" = "git" ]
check "Bash 첫 낱말이 경로면 마지막 마디" [ "$(sumof Bash t3 "{'command':'/usr/local/bin/node --version'}")" = "node" ]
check "Bash 앞에 공백·줄바꿈이 있어도 첫 낱말" [ "$(sumof Bash t4 "{'command':'  \n\tmake all'}")" = "make" ]
check "Bash description 이 문자열이 아니면 명령의 첫 낱말" [ "$(sumof Bash t5 "{'command':'ls -la','description':5}")" = "ls" ]
checkall "Bash 첫 낱말은 32자까지(33자부터는 빈 글)" [ "$(sumof Bash t6 "{'command':'$(printf 'a%.0s' $(seq 1 100)) x'}")" = "" ] '&&' [ "$(sumof Bash t6b "{'command':'$(printf 'a%.0s' $(seq 1 33)) x'}")" = "" ] '&&' [ "$(sumof Bash t6c "{'command':'$(printf 'a%.0s' $(seq 1 32)) x'}")" = "$(printf 'a%.0s' $(seq 1 32))" ]
check "Bash command 도 description 도 없으면 빈 글" [ "$(sumof Bash t7 "{}")" = "" ]
clean
tla pre Bash t8 "{'command':'TOKEN=abc123SECRET curl -H \"Authorization: Bearer sk-live-999\" https://example.com/api?key=zzz'}"
checkall "Bash 명령의 비밀값 모양 글(TOKEN=…·Bearer·키)이 파일 어디에도 없음" [ "$(aq 'lines[0]["sum"]')" = "curl" ] '&&' sh -c '! grep -q -e abc123 -e SECRET -e Bearer -e sk-live -e zzz -e example.com "$1"' _ "$AF"
clean; tla pre Bash t9 "{'command':'API_KEY=hunter2 ./run.sh --token=abc'}"
checkall "Bash 첫 낱말에 =가 붙은 값: 앞의 NAME=값 을 건너뛰고 비밀값이 없음" [ "$(aq 'lines[0]["sum"]')" = "run.sh" ] '&&' sh -c '! grep -q -e hunter2 -e abc "$1"' _ "$AF"
clean; tla pre Bash t10 "{'command':'SECRET_ONLY=abc999'}"
checkall "Bash 명령이 NAME=값 뿐이면 빈 글이고 값이 없음" [ "$(aq 'lines[0]["sum"]')" = "" ] '&&' sh -c '! grep -q abc999 "$1"' _ "$AF"
clean
check "Read 는 경로의 마지막 두 마디" [ "$(sumof Read t11 "{'file_path':'/a/b/c/d.js'}")" = "c/d.js" ]
check "Edit 도 마지막 두 마디" [ "$(sumof Edit t12 "{'file_path':'/x/src/app.py','old_string':'비밀','new_string':'값'}")" = "src/app.py" ]
check "Write: 파일 내용(content)은 안 씀" [ "$(sumof Write t13 "{'file_path':'/tmp/out.txt','content':'TOP-SECRET-BODY'}")" = "tmp/out.txt" ]
check "경로가 한 마디면 그것만" [ "$(sumof Read t14 "{'file_path':'/f.txt'}")" = "f.txt" ]
check "NotebookEdit: notebook_path 의 마지막 두 마디" [ "$(sumof NotebookEdit t15 "{'notebook_path':'/n/dir/nb.ipynb','new_source':'x'}")" = "dir/nb.ipynb" ]
check "Grep 은 pattern" [ "$(sumof Grep t16 "{'pattern':'foo.*bar','path':'/x'}")" = "foo.*bar" ]
check "Glob 은 pattern" [ "$(sumof Glob t17 "{'pattern':'**/*.ts'}")" = "**/*.ts" ]
check "WebFetch 는 호스트 이름만(경로·쿼리·사용자 정보 없음)" [ "$(sumof WebFetch t18 "{'url':'https://user:pw@Docs.Example.org:8443/a/b?token=xyz#f','prompt':'요약'}")" = "docs.example.org" ]
check "WebFetch 주소가 아니면 빈 글" [ "$(sumof WebFetch t19 "{'url':'not a url'}")" = "" ]
check "WebSearch 는 query" [ "$(sumof WebSearch t20 "{'query':'마루 훅 시험'}")" = "마루 훅 시험" ]
check "Agent 는 description(prompt 는 안 씀)" [ "$(sumof Agent t21 "{'description':'조사하기','prompt':'긴 지시문 SECRETPROMPT','subagent_type':'x'}")" = "조사하기" ]
check "Task 도 description" [ "$(sumof Task t22 "{'description':'하위 작업'}")" = "하위 작업" ]
check "Skill 은 스킬 이름" [ "$(sumof Skill t23 "{'skill':'recall','args':'비밀'}")" = "recall" ]
check "모르는 도구는 sum 이 빈 문자열(키는 있음)" [ "$(sumof mcp__x__y t24 "{'command':'rm -rf /','secret':'s3cr3t'}")" = "" ]
check "모르는 도구의 입력 값이 파일에 없음" sh -c '! grep -q -e s3cr3t -e "rm -rf" "$1"' _ "$AF"
checkall "tool_input 이 객체가 아니어도 줄은 쓰고 sum 은 빈 글(마지막 줄의 id 도 맞음)" [ "$(sumof Bash t25 "'문자열'")" = "" ] '&&' [ "$(aq 'lines[-1]["id"]')" = t25 ]
tl pre "{\"session_id\":\"$SID\",\"tool_name\":\"Bash\",\"tool_use_id\":\"t26\"}"
checkall "tool_input 이 없어도 줄은 쓰고 sum 은 빈 글(마지막 줄의 id 도 맞음)" [ "$(aq 'lines[-1]["sum"]')" = "" ] '&&' [ "$(aq 'lines[-1]["id"]')" = t26 ]
clean

echo "== 활동 기록: Bash 첫 낱말 규칙과 비밀값 거르기"
mkbash() { "$REAL_PY" -I -c 'import json,sys;sys.stdout.write(json.dumps({"session_id":"sess-12345678","tool_name":"Bash","tool_use_id":"bc1","tool_input":{"command":sys.argv[1]}}))' "$1"; }
# bashcase "이름" "<명령>" "<기대 sum>" [파일에 없어야 할 글…]
bashcase() {
  local name=$1 cmd=$2 want=$3 g conds; shift 3; clean; tl pre "$(mkbash "$cmd")"
  conds=( [ "$(aq 'lines[0]["sum"]')" = "$want" ] )
  for g in "$@"; do conds+=( '&&' sh -c '! grep -qF -e "$2" "$1"' _ "$AF" "$g" ); done
  checkall "$name" "${conds[@]}"
}
bashcase "따옴표 안의 값 조각을 내지 않음(PASSWORD=\"my secret pass\" mysql)" 'PASSWORD="my secret pass" mysql -u root' mysql secret "my secret"
bashcase "작은따옴표 값(TOKEN='abc def' ./x)" "TOKEN='abc def' ./x" x "abc def" def
bashcase "A=\$'x y' z" "A=\$'x y' z" z "x y"
bashcase "앞머리가 (: 빈 글" '(TOKEN=abc curl x)' "" abc TOKEN
bashcase "앞머리가 \$( 와 따옴표: 빈 글" '"$(cat key)" x' "" "cat key" key
bashcase "키 모양 첫 낱말: 빈 글" 'sk-live-ABCDEF1234abcd5678efgh | pbcopy' "" sk-live ABCDEF
bashcase "ls -la /tmp 는 ls" 'ls -la /tmp' ls
bashcase "/usr/bin/env FOO=1 node x.js 는 규칙대로 env" '/usr/bin/env FOO=1 node x.js' env
bashcase "따옴표가 닫히지 않으면(shlex 예외) 빈 글" 'echo "unterminated secret' "" secret
bashcase "백틱·중괄호·\$ 앞머리: 빈 글" '`whoami` x' ""
bashcase "{ 앞머리: 빈 글" '{ rm -rf /tmp/zzz; }' "" zzz
bashcase "한글 첫 낱말: 빈 글" '가나 x' ""
clean
tla pre Bash bd1 "{'command':'curl x','description':'토큰 sk-ant-abc123DEF456ghi789JKL012mno 로 조회'}"
checkall "Bash description 에 키 모양 글: 요약이 빈 글(명령 첫 낱말로 되돌아가지 않음)" [ "$(aq 'lines[0]["sum"]')" = "" ] '&&' sh -c '! grep -q -e sk-ant -e curl "$1"' _ "$AF"
clean; tla pre Agent ag1 "{'description':'키 abcdefghij0123456789abcdefghij 점검'}"
checkall "Agent description 에 키 모양 글: 요약이 빈 글" [ "$(aq 'lines[0]["sum"]')" = "" ] '&&' sh -c '! grep -q abcdefghij0123456789 "$1"' _ "$AF"
clean; tla pre Grep gp1 "{'pattern':'sk-ant-abc123DEF456ghi789JKL012mno'}"
checkall "Grep pattern 에 24자 이상 키 모양 글: 요약이 빈 글" [ "$(aq 'lines[0]["sum"]')" = "" ] '&&' sh -c '! grep -q sk-ant "$1"' _ "$AF"
clean; tla pre Glob gl1 "{'pattern':'AbCdEf0123456789AbCdEf0123456789/**'}"
check "Glob pattern 에 키 모양 글: 요약이 빈 글" [ "$(aq 'lines[0]["sum"]')" = "" ]
clean; tla pre WebSearch ws1 "{'query':'token ghp_abcDEF123456ghiJKL789mnoPQR012 사용법'}"
checkall "WebSearch query 에 키 모양 글: 요약이 빈 글" [ "$(aq 'lines[0]["sum"]')" = "" ] '&&' sh -c '! grep -q ghp_ "$1"' _ "$AF"
clean
check "글자만 24자 이상인 pattern 은 그대로(숫자 없음)" [ "$(sumof Grep gp2 "{'pattern':'abcdefghijklmnopqrstuvwxyz'}")" = "abcdefghijklmnopqrstuvwxyz" ]
check "숫자만 24자 이상인 pattern 은 그대로(글자 없음)" [ "$(sumof Grep gp3 "{'pattern':'123456789012345678901234567'}")" = "123456789012345678901234567" ]
check "보통 pattern 은 그대로" [ "$(sumof Grep gp4 "{'pattern':'function \\\\w+\\\\(.*\\\\)'}")" = 'function \w+\(.*\)' ]
checkall "Grep pattern 은 80자까지" [ "$(sumof Grep gp5 "{'pattern':'$(printf 'q%.0s' $(seq 1 120))'}")" = "$(printf 'q%.0s' $(seq 1 80))" ] '&&' [ "$(sumof Glob gp6 "{'pattern':'$(printf 'q%.0s' $(seq 1 81))'}")" = "$(printf 'q%.0s' $(seq 1 80))" ]
check "WebSearch query 는 80자까지" [ "$(sumof WebSearch gp7 "{'query':'$(printf '가%.0s' $(seq 1 120))'}")" = "$(printf '가%.0s' $(seq 1 80))" ]
clean
L=$(printf '가%.0s' $(seq 1 300))
tla pre Agent t30 "{'description':'$L'}"
checkall "긴 요약은 160자에서 자름" [ "$(aq 'len(lines[0]["sum"])')" = 160 ] '&&' [ "$(aq 'lines[0]["sum"]=="가"*160')" = True ]
clean; tla pre Agent t31 "{'description':'줄1\n줄2\r\n탭\t끝\x00널\x1b[0m'}"
check "제어 문자·줄바꿈은 공백으로" [ "$(aq 'lines[0]["sum"]')" = "줄1 줄2  탭 끝 널 [0m" ]
check "파일은 여전히 한 줄" [ "$(anl)" = 1 ]
clean; tla pre Agent t32 "{'description':'가‮나​다⁦라﻿마 바'}"
check "방향 제어·보이지 않는 글자는 지우고 줄 구분 글자는 공백" [ "$(aq 'lines[0]["sum"]')" = "가나다라마 바" ]
clean; tla pre Agent t33 "{'description':'\ud800 쌍 없음'}"
checkall "짝 없는 서로게이트: 유효한 UTF-8 한 줄" [ "$(anl)" = 1 ] '&&' [ "$(aq 'lines[0]["sum"]')" = "? 쌍 없음" ]

echo "== 활동 기록: id·tool·ms·err 검사"
clean
bad_none() { [ ! -e "$AF" ]; }
for bid in "a b" 'a"b' "a/b" "../x" "" "$(printf 'x%.0s' $(seq 1 81))" "가나" "a.b" "a:b"; do
  tla pre Bash "$bid" "{'description':'x'}"; rc=$?
  checkall "잘못된 id($bid): 안 씀, exit 0" [ $rc = 0 ] '&&' bad_none
done
tla pre Bash "$(printf 'x%.0s' $(seq 1 80))" "{'description':'x'}"; check "80자 id 는 받음" [ -f "$AF" ]
clean
for bt in "a b" 'a"b' "a/b" "" "$(printf 'x%.0s' $(seq 1 81))" "가나" "a;b"; do
  tla pre "$bt" t1 "{'description':'x'}"; rc=$?
  checkall "잘못된 tool($bt): 안 씀, exit 0" [ $rc = 0 ] '&&' bad_none
done
tl pre "{\"session_id\":\"$SID\",\"tool_name\":5,\"tool_use_id\":\"t1\"}"; check "tool_name 이 문자열이 아님: 안 씀" bad_none
tl pre "{\"session_id\":\"$SID\",\"tool_name\":\"Bash\",\"tool_use_id\":7}"; check "tool_use_id 가 문자열이 아님: 안 씀" bad_none
tl pre "{\"session_id\":\"$SID\",\"tool_name\":\"Bash\"}"; check "tool_use_id 없음: 안 씀" bad_none
tla pre mcp__srv.a:b-c t1 "{}"; check "tool 에 _ . : - 허용" [ "$(aq 'lines[0]["tool"]')" = "mcp__srv.a:b-c" ]
clean
postkeys() { aq 'list(lines[-1])'; }
tla post Bash p1 "{}" "{'duration_ms':0}"; check "ms=0 은 씀" [ "$(aq 'lines[-1]["ms"]')" = 0 ]
tla post Bash p2 "{}" "{'duration_ms':86400000}"; check "ms=86400000 은 씀" [ "$(aq 'lines[-1]["ms"]')" = 86400000 ]
tla post Bash p3 "{}" "{'duration_ms':86400001}"; check "ms=86400001: ms 를 뺌(줄은 씀)" [ "$(postkeys)" = "['v', 'at', 'k', 'id', 'tool']" ]
tla post Bash p4 "{}" "{'duration_ms':-1}"; check "ms 가 음수: ms 를 뺌" [ "$(postkeys)" = "['v', 'at', 'k', 'id', 'tool']" ]
tla post Bash p5 "{}" "{'duration_ms':1.5}"; check "ms 가 소수: ms 를 뺌" [ "$(postkeys)" = "['v', 'at', 'k', 'id', 'tool']" ]
tla post Bash p6 "{}" "{'duration_ms':'12'}"; check "ms 가 문자열: ms 를 뺌" [ "$(postkeys)" = "['v', 'at', 'k', 'id', 'tool']" ]
tla post Bash p7 "{}" "{'duration_ms':True}"; check "ms 가 true: ms 를 뺌" [ "$(postkeys)" = "['v', 'at', 'k', 'id', 'tool']" ]
tla post Bash p8 "{}"; check "ms 없음: ms 를 뺌" [ "$(postkeys)" = "['v', 'at', 'k', 'id', 'tool']" ]
tla post Bash e1 "{}" "{'duration_ms':5,'tool_response':{'is_error':True}}"; check "is_error 참: err:true, 키 순서 …ms, err" [ "$(postkeys)" = "['v', 'at', 'k', 'id', 'tool', 'ms', 'err']" ]
check "err 값은 true" [ "$(aq 'lines[-1]["err"]')" = True ]
tla post Bash e2 "{}" "{'duration_ms':5,'tool_response':{'interrupted':True}}"; check "interrupted 참: err:true" [ "$(aq 'lines[-1].get("err")')" = True ]
tla post Bash e3 "{}" "{'duration_ms':5,'tool_response':{'is_error':False,'interrupted':False,'stdout':'ok'}}"; check "둘 다 거짓: err 없음" [ "$(aq '"err" in lines[-1]')" = False ]
tla post Bash e4 "{}" "{'duration_ms':5,'tool_response':'오류 문자열'}"; check "tool_response 가 문자열: err 없음" [ "$(aq '"err" in lines[-1]')" = False ]
tla post Bash e5 "{}" "{'duration_ms':5,'tool_response':[1]}"; check "tool_response 가 목록: err 없음" [ "$(aq '"err" in lines[-1]')" = False ]
tla post Bash e6 "{}" "{'tool_response':{'is_error':True,'stdout':'SECRETOUT'}}"; checkall "도구 결과 글은 어디에도 없음" sh -c '! grep -q SECRETOUT "$1"' _ "$AF" '&&' [ "$(aq 'lines[-1]["err"]')" = True ]
check "post 줄에는 sum 이 없음" [ "$(aq 'any("sum" in l for l in lines if l["k"]=="post")')" = False ]

echo "== 활동 기록: 쓰지 않는 조건"
clean
tla pre Bash t1 "{'description':'x'}" ; rm -rf "$APP"
tl pre "$(mkact pre Bash t1 "{'description':'x'}")" MARU_APP_SESSION=; rc=$?; checkall "pre: MARU_APP_SESSION 비어 있음" [ $rc = 0 ] '&&' [ ! -e "$APP" ]
tl post "$(mkact post Bash t1 "{}")" MARU_APP_SESSION=; checkall "post: MARU_APP_SESSION 비어 있음" [ ! -e "$APP" ]
tl pre "$(mkact pre Bash t1 "{}")" MARU_APP_SESSION=short; check "앱 세션 값 형식이 틀림: 안 씀" [ ! -e "$APP" ]
tl pre "$(mkact pre Bash t1 "{}")" MARU_NO_TALK_LOG=1; rc=$?; checkall "pre: MARU_NO_TALK_LOG=1" [ $rc = 0 ] '&&' [ ! -e "$AF" ]
tl post "$(mkact post Bash t1 "{}")" MARU_NO_TALK_LOG=1; check "post: MARU_NO_TALK_LOG=1" [ ! -e "$AF" ]
tl pre "$(mkact pre Bash t1 "{}")" MARU_NO_TALK_LOG=0; check "MARU_NO_TALK_LOG=0 은 끄지 않음" [ -f "$AF" ]
clean
tl pre "$(mkact pre Bash t1 "{}")" CLAUDE_CODE_ENTRYPOINT=sdk-cli; rc=$?; checkall "pre: sdk-cli 에서는 안 씀, 출력 없음" [ $rc = 0 ] '&&' [ ! -e "$AF" ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ]
tl post "$(mkact post Bash t1 "{}")" CLAUDE_CODE_ENTRYPOINT=sdk-cli; check "post: sdk-cli 에서는 안 씀" [ ! -e "$AF" ]
tl pre "$(mkact pre Bash t1 "{}")" AGENT_REFLECTING=1; check "AGENT_REFLECTING=1: 안 씀" [ ! -e "$AF" ]
tl pre "$(mkact pre Bash t1 "{}")" CLAUDE_CODE_ENTRYPOINT=cli; check "ENTRYPOINT=cli: 씀" [ -f "$AF" ]
clean
for bsid in "short" "../x" "a/b" "has_under12345"; do
  TSID=$bsid tl pre "$(TSID=$bsid mkact pre Bash t1 "{}")"; rc=$?
  checkall "형식이 틀린 session_id($bsid): 안 씀" [ $rc = 0 ] '&&' NOFILES
done
tl pre '{"tool_name":"Bash","tool_use_id":"t1"}'; check "session_id 없음: 안 씀" NOFILES
tl pre '{"session_id":"sess-12345678","tool_name":"Bash","tool_use_id":"t1","tool_input":{"description":"끊긴'; rc=$?
checkall "깨진 JSON: exit 0, 안 씀, 출력 없음" [ $rc = 0 ] '&&' [ ! -e "$AF" ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ]
tl post 'garbage {{{'; checkall "쓰레기 입력(post): 안 씀, 출력 없음" [ ! -e "$AF" ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ]
tl pre ''; check "빈 입력: 안 씀" [ ! -e "$AF" ]
tl pre '[1,2]'; check "객체가 아닌 JSON: 안 씀" [ ! -e "$AF" ]
# 1MB 를 넘는 입력은 잘려 JSON 해석이 실패한다. 앞쪽에서 session_id·tool_use_id·tool_name 을 정규식으로 찾아 sum 이 빈 pre 줄·ms 없는 post 줄을 쓴다(못 찾으면 안 씀).
"$REAL_PY" -I -c '
import json, sys
sys.stdout.write(json.dumps({"session_id": "sess-12345678", "tool_name": "Bash", "tool_use_id": "t1", "tool_input": {"description": "x", "pad": "a" * 1100000}}))' > "$T/bigact.json"
tlf pre "$T/bigact.json"; rc=$?
checkall "1.1MB 입력의 pre: exit 0, 출력 없음, sum 이 빈 pre 줄 하나" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ] '&&' [ "$(anl)" = 1 ] '&&' [ "$(aq '[list(lines[0]), lines[0]["k"], lines[0]["id"], lines[0]["tool"], lines[0]["sum"]]')" = "[['v', 'at', 'k', 'id', 'tool', 'sum'], 'pre', 't1', 'Bash', '']" ]
tlf post "$T/bigact.json"; rc=$?
checkall "1.1MB 입력의 post: exit 0, 출력 없음, ms 없는 post 줄" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ] '&&' [ "$(anl)" = 2 ] '&&' [ "$(aq '[list(lines[1]), lines[1]["k"], lines[1]["id"], lines[1]["tool"]]')" = "[['v', 'at', 'k', 'id', 'tool'], 'post', 't1', 'Bash']" ] '&&' [ "$(wc -c < "$AF" | tr -d ' ')" -lt 2000 ]
rm -f "$AF"
"$REAL_PY" -I -c '
import json, sys
sys.stdout.write(json.dumps({"pad": "a" * 1100000, "session_id": "sess-12345678", "tool_name": "Bash", "tool_use_id": "t1"}))' > "$T/bigact2.json"
tlf pre "$T/bigact2.json"; rc=$?
checkall "1.1MB 입력에서 세 값이 상한 밖에 있어 못 찾음: exit 0, 안 씀" [ $rc = 0 ] '&&' [ ! -e "$AF" ] '&&' [ ! -s "$T/so" ]
"$REAL_PY" -I -c '
import json, sys
sys.stdout.write(json.dumps({"session_id": "sess-12345678", "tool_name": "Bash", "tool_use_id": "bad id!", "tool_input": {"pad": "a" * 1100000}}))' > "$T/bigact3.json"
tlf pre "$T/bigact3.json"; check "1.1MB 입력에서 tool_use_id 형식이 틀리면 안 씀" [ ! -e "$AF" ]
rm -f "$T/bigact.json" "$T/bigact2.json" "$T/bigact3.json"
# 심볼릭 링크
clean; mkdir -p "$APP"; ln -s "$T/nonexistent-act" "$AF"
tla pre Bash t1 "{}"; rc=$?
checkall "활동 파일이 끊어진 심볼릭 링크: 대상을 만들지 않음" [ $rc = 0 ] '&&' [ ! -e "$T/nonexistent-act" ] '&&' [ -L "$AF" ]
rm -f "$AF"; : > "$T/real-act"; ln -s "$T/real-act" "$AF"
tla pre Bash t1 "{}"; checkall "활동 파일이 링크: 대상에 안 씀" [ ! -s "$T/real-act" ]
rm -f "$AF" "$T/real-act"
mkdir "$AF"; tla pre Bash t1 "{}"; rc=$?; checkall "활동 경로가 폴더(일반 파일 아님): 안 씀, exit 0" [ $rc = 0 ] '&&' [ -z "$(ls -A "$AF")" ]
rmdir "$AF"
clean; mkdir -p "$R/data/state"; mkdir -p "$T/elsewhere"; ln -s "$T/elsewhere" "$APP"
tla pre Bash t1 "{}"; checkall "data/state/app 이 심볼릭 링크: 안 씀" [ -z "$(ls -A "$T/elsewhere")" ]
rm -f "$APP"; rm -rf "$T/elsewhere"
clean
tl pre "$(mkact pre Bash t1 "{}")" MARU_TOOL_DIRS= PATH="$T/stub:/usr/bin:/bin"; rc=$?
checkall "python3 없음: exit 0, 출력 없음, 파일 없음" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ] '&&' [ ! -e "$AF" ]
tl bogus "$(mkact pre Bash t1 "{}")"; check "모르는 동작: 안 씀" [ ! -e "$AF" ]
chmod 500 "$APP" 2>/dev/null || { mkdir -p "$APP"; chmod 500 "$APP"; }
tla pre Bash t1 "{}"; rc=$?; checkall "쓸 수 없는 폴더: exit 0, 출력 없음" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ]
chmod 700 "$APP"
echo "== 활동 기록: 줄 수 제한"
clean
for i in $(seq 1 300); do tla pre Bash "n$i" "{'description':'d$i'}"; done
check "300줄까지는 줄이지 않음" [ "$(anl)" = 300 ]
tla pre Bash n301 "{'description':'d301'}"
checkall "301번째 줄: 250줄로 줄고 가장 새 줄이 마지막, 순서 유지, 앞쪽이 버려짐" [ "$(anl)" = 250 ] '&&' [ "$(aq 'lines[-1]["id"]')" = n301 ] '&&' [ "$(aq 'lines[0]["id"]')" = n52 ] '&&' [ "$(aq '[l["id"] for l in lines]==["n%d"%i for i in range(52,302)]')" = True ]
checkall "줄인 뒤에도 모드 600, 임시 파일 없음(남는 것은 활동 파일과 잠금 파일뿐)" [ "$(mode_of "$AF")" = 600 ] '&&' [ "$(ls -A "$APP" | tr '\n' ' ')" = "$SID.act.jsonl $SID.act.lock " ]
checkall "잠금 파일: 모드 600, 크기 0, 일반 파일" [ "$(mode_of "$APP/$SID.act.lock")" = 600 ] '&&' [ ! -s "$APP/$SID.act.lock" ] '&&' [ -f "$APP/$SID.act.lock" ] '&&' [ ! -L "$APP/$SID.act.lock" ]
clean
mkdir -p "$APP"
# 줄 수는 적지만 크기가 큰 파일(200줄 × 약 2KB = 약 400KB)을 미리 만들어 크기 제한을 본다
"$REAL_PY" -I -c '
import json, sys
with open(sys.argv[1], "w", encoding="utf-8") as f:
    for i in range(200):
        f.write(json.dumps({"v": 1, "at": 1.0, "k": "pre", "id": "s%d" % i, "tool": "Bash", "sum": "", "pad": "x" * 2000}) + "\n")' "$AF"
chmod 600 "$AF"
tla pre Bash znew "{'description':'새 줄'}"
checkall "크기가 256KB 를 넘기면 앞에서부터 버려 200KB 이하로 줄고 가장 새 줄이 마지막" [ "$(wc -c < "$AF" | tr -d ' ')" -le 204800 ] '&&' [ "$(anl)" -le 250 ] '&&' [ "$(aq 'lines[-1]["id"]')" = znew ] '&&' [ "$(aq 'lines[-2]["id"]')" = s199 ] '&&' [ "$(aq 'lines[0]["id"]')" != s0 ]
check "크기로 줄인 뒤에도 모드 600" [ "$(mode_of "$AF")" = 600 ]
# 잠금 파일이 링크면 줄이기를 건너뛰고 덧붙이기만 한다(대상은 만들지 않는다)
clean; mkdir -p "$APP"
"$REAL_PY" -I -c '
import json, sys
with open(sys.argv[1], "w", encoding="utf-8") as f:
    for i in range(200):
        f.write(json.dumps({"v": 1, "at": 1.0, "k": "pre", "id": "s%d" % i, "tool": "Bash", "sum": "", "pad": "x" * 2000}) + "\n")' "$AF"
chmod 600 "$AF"; ln -s "$T/lock-victim" "$APP/$SID.act.lock"
tla pre Bash znew "{'description':'새 줄'}"; rc=$?
checkall "잠금 파일이 링크: 줄이기는 건너뛰고 덧붙임(201줄), 링크 대상은 만들지 않음, exit 0" [ $rc = 0 ] '&&' [ "$(anl)" = 201 ] '&&' [ "$(aq 'lines[-1]["id"]')" = znew ] '&&' [ ! -e "$T/lock-victim" ] '&&' [ ! -s "$T/se" ]
# 다른 프로세스가 잠금을 쥐고 있으면 0.5초 다시 시도한 뒤 줄이기를 건너뛰고 덧붙이기만 한다. user 는 못 잡아도 비운다.
clean; mkdir -p "$APP"
"$REAL_PY" -I -c '
import json, sys
with open(sys.argv[1], "w", encoding="utf-8") as f:
    for i in range(200):
        f.write(json.dumps({"v": 1, "at": 1.0, "k": "pre", "id": "s%d" % i, "tool": "Bash", "sum": "", "pad": "x" * 2000}) + "\n")' "$AF"
chmod 600 "$AF"
heldrun() {   # heldrun <pre|user> <입력>: 잠금을 쥔 채 훅을 돌리고 걸린 초를 출력한다
  "$REAL_PY" -I -c '
import fcntl, os, subprocess, sys, time
lk, script, role, inp, pydir, sid = sys.argv[1:7]
fd = os.open(lk, os.O_RDWR | os.O_CREAT, 0o600)
fcntl.flock(fd, fcntl.LOCK_EX)
env = {"HOME": os.path.dirname(lk), "PATH": "/usr/bin:/bin", "MARU_TOOL_DIRS": pydir, "MARU_APP_SESSION": sid}
t = time.time()
r = subprocess.run(["bash", script, role], input=inp.encode(), env=env, capture_output=True)
print("%.2f %d %d" % (time.time() - t, r.returncode, len(r.stdout) + len(r.stderr)))' "$APP/$SID.act.lock" "$TL" "$1" "$2" "$PYDIR" "$SID"
}
held=$(heldrun pre "$(mkact pre Bash zheld "{'description':'x'}")")
checkall "잠금을 다른 프로세스가 쥐고 있으면: 약 0.5초 뒤 exit 0·출력 없음, 줄이기 없이 덧붙임(201줄)" [ "$(echo "$held" | awk '{print ($1>=0.4 && $1<3.0)?"ok":"bad"}')" = ok ] '&&' [ "$(echo "$held" | awk '{print $2" "$3}')" = "0 0" ] '&&' [ "$(anl)" = 201 ] '&&' [ "$(aq 'lines[-1]["id"]')" = zheld ]
held=$(heldrun user "$(UIN '질문')")
checkall "잠금을 쥐고 있어도 user 는 약 0.5초 뒤 활동 파일을 비움, exit 0" [ "$(echo "$held" | awk '{print ($1>=0.4 && $1<3.0)?"ok":"bad"}')" = ok ] '&&' [ "$(echo "$held" | awk '{print $2" "$3}')" = "0 0" ] '&&' [ ! -s "$AF" ] '&&' [ "$(nlines)" = 1 ]

echo "== 활동 기록: user 동작이 활동 파일을 비운다"
clean
tla pre Bash t1 "{'description':'일'}"; tla post Bash t1 "{}" "{'duration_ms':3}"
tl user "$(UIN '새 질문')"; rc=$?
checkall "user: exit 0, 활동 파일은 남지만 비어 있음, talk 파일에 한 줄" [ $rc = 0 ] '&&' [ -f "$AF" ] '&&' [ ! -s "$AF" ] '&&' [ "$(nlines)" = 1 ]
tl user "$(UIN '두 번째 질문')"; checkall "다시 user: talk 은 한 줄 더, 활동 파일은 비어 있음" [ "$(nlines)" = 2 ] '&&' [ ! -s "$AF" ]
PF=$APP/$SID.act-past.jsonl
checkall "user: 비우기 전 그 턴의 pre·post 줄을 지난 턴 활동 파일에 옮김(R33b, 모드 600, 빈 턴은 덧붙이지 않음)" [ "$(wc -l < "$PF" | tr -d ' ')" = 2 ] '&&' [ "$(mode_of "$PF")" = 600 ] '&&' [ "$(head -1 "$PF" | "$REAL_PY" -I -c 'import json,sys;print(json.load(sys.stdin)["id"])')" = t1 ]
checkall "user 가 비운 뒤에도 잠금 파일은 지우지 않고 둠(모드 600, 크기 0)" [ -f "$APP/$SID.act.lock" ] '&&' [ "$(mode_of "$APP/$SID.act.lock")" = 600 ] '&&' [ ! -s "$APP/$SID.act.lock" ]
tla pre Bash t2 "{'description':'다음 턴'}"; checkall "비운 뒤에 다시 쓰면 새 줄부터" [ "$(anl)" = 1 ] '&&' [ "$(aq 'lines[0]["id"]')" = t2 ]
tl assistant "$(AIN '답')"; check "assistant 는 활동 파일을 비우지 않음" [ "$(anl)" = 1 ]
check "활동 파일 모드 600 유지" [ "$(mode_of "$AF")" = 600 ]
clean
tl user "$(UIN '처음 질문')"
checkall "활동 파일이 없을 때 user: 활동 파일을 만들지 않음" [ ! -e "$AF" ] '&&' [ "$(nlines)" = 1 ]
tla pre Bash t1 "{}"; tl user "$(UIN '   ')"; check "공백뿐인 질문(talk 안 씀)에서는 활동 파일을 비우지 않음" [ "$(anl)" = 1 ]
tl user "$(UIN '처음 질문')"; checkall "같은 질문을 되풀이해도(talk 줄은 안 늘어도) 활동 파일은 비움" [ "$(nlines)" = 1 ] '&&' [ ! -s "$AF" ]
clean; mkdir -p "$APP"; ln -s "$T/real-act2" "$AF"; : > "$T/real-act2"; printf 'keep\n' > "$T/real-act2"
tl user "$(UIN '질문')"; checkall "활동 파일이 링크면 user 가 대상을 비우지 않음" [ "$(cat "$T/real-act2")" = keep ] '&&' [ "$(nlines)" = 1 ]
rm -f "$AF" "$T/real-act2"
clean; mkdir -p "$APP"; : > "$T/real-past"; ln -s "$T/real-past" "$APP/$SID.act-past.jsonl"
tla pre Bash t1 "{}"; tl user "$(UIN '질문')"; checkall "지난 턴 활동 파일이 링크면 따라가 쓰지 않고, 활동 파일은 그래도 비움" [ ! -s "$T/real-past" ] '&&' [ ! -s "$AF" ]
rm -f "$APP/$SID.act-past.jsonl" "$T/real-past"
clean; mkdir -p "$APP"; "$REAL_PY" -I -c 'import json,sys;f=open(sys.argv[1],"w");[f.write(json.dumps({"v":1,"at":1700000000+i,"k":"pre","id":"p%d"%i,"tool":"Read","sum":"x"*200})+"\n") for i in range(2400)]' "$APP/$SID.act-past.jsonl"
tla pre Bash t1 "{}"; tla pre Read s1 "{}" "{'agent_id':'ax1'}"; tl user "$(UIN '질문')"
checkall "지난 턴 활동 파일이 512KB 를 넘으면 앞에서 버려 384KB 이하(줄 단위), 새 줄은 끝에, 서브에이전트 줄은 옮기지 않음" [ "$(wc -c < "$APP/$SID.act-past.jsonl" | tr -d ' ')" -le 393216 ] '&&' [ "$(tail -1 "$APP/$SID.act-past.jsonl" | "$REAL_PY" -I -c 'import json,sys;print(json.load(sys.stdin)["id"])')" = t1 ] '&&' [ "$(head -1 "$APP/$SID.act-past.jsonl" | "$REAL_PY" -I -c 'import json,sys;print(json.load(sys.stdin)["k"])')" = pre ]
clean
TSID=other-sess-123 tl pre "$(TSID=other-sess-123 mkact pre Bash t1 "{}")"
tla pre Bash t2 "{}"
tl user "$(UIN '질문')"
check "다른 세션의 활동 파일은 비우지 않음" [ -s "$APP/other-sess-123.act.jsonl" ]
clean
tla pre Agent g1 "{'description':'앞 턴 에이전트','subagent_type':'Explore'}"; tla post Agent g1 "{}" "{'tool_response':{'agentId':'ax1'}}"
tla pre Agent g2 "{'description':'안 끝난 호출'}"
tla pre Read s1 "{'file_path':'/a/b.md'}" "{'agent_id':'ax1'}"
tla pre Bash t9 "{'description':'메인 일'}"; tla post Bash t9 "{}"
"$REAL_PY" -I -c 'import json,sys,time;p=sys.argv[1];o={"v":1,"at":time.time()-4000,"k":"pre","id":"old","tool":"Agent","sum":"오래된"};q=dict(o,k="post");open(p,"a").write(json.dumps(o)+"\n"+json.dumps(q)+"\n")' "$AF"
tl user "$(UIN '다음 질문')"
check "user: 30분 안의 끝난 Agent 호출 짝만 남김(안 끝난 호출·서브에이전트 호출·메인 호출·오래된 호출은 버림)" [ "$(aq '[(l["k"], l["id"]) for l in lines]')" = "[('pre', 'g1'), ('post', 'g1')]" ]
clean

echo "== 활동 기록: 병렬 실행"
# 입력을 미리 만들어 두고 pre 40개를 동시에 돌린다(한 줄이 PIPE_BUF 안이라 O_APPEND 한 번의 write 로 섞이지 않아야 한다)
mkdir -p "$T/par"; clean
for i in $(seq 1 40); do mkact pre Bash "par$i" "{'description':'병렬 $i'}" > "$T/par/in$i.json"; done
for i in $(seq 1 40); do env -i HOME="$T/home" PATH="$BASEPATH" MARU_TOOL_DIRS="$PYDIR" MARU_APP_SESSION="$SID" bash "$TL" pre < "$T/par/in$i.json" >"$T/par/so$i" 2>"$T/par/se$i" & done
wait
checkall "pre 40개 동시: 줄 수 40, 깨진 JSON 줄 없음, id 40개가 모두 다름, 출력 없음" [ "$(anl)" = 40 ] '&&' [ "$(aq 'len(set(l["id"] for l in lines))')" = 40 ] '&&' [ -z "$(cat "$T"/par/so* "$T"/par/se* 2>/dev/null)" ] '&&' [ "$(mode_of "$AF")" = 600 ]
# 줄이기와 겹치는 경우: 280줄(16KB 초과)을 미리 쓰고 40개를 동시에 돌린다(줄이기는 잠금 안에서 한 번에 하나만)
clean; mkdir -p "$APP"
"$REAL_PY" -I -c '
import json, sys
with open(sys.argv[1], "w", encoding="utf-8") as f:
    for i in range(280):
        f.write(json.dumps({"v": 1, "at": 1.0, "k": "pre", "id": "old%d" % i, "tool": "Bash", "sum": "이전 줄"}, ensure_ascii=False, separators=(",", ":")) + "\n")' "$AF"
chmod 600 "$AF"
for i in $(seq 1 40); do env -i HOME="$T/home" PATH="$BASEPATH" MARU_TOOL_DIRS="$PYDIR" MARU_APP_SESSION="$SID" bash "$TL" pre < "$T/par/in$i.json" >"$T/par/so$i" 2>"$T/par/se$i" & done
wait
checkall "줄이기와 겹친 동시 40개: 깨진 JSON 줄 없음, 300줄 이하, 줄 id 가 중복 없음, 임시 파일 없음, 출력 없음" [ "$(aq 'len(lines)<=300 and len(lines)>=200')" = True ] '&&' [ "$(aq 'len(set(l["id"] for l in lines))==len(lines)')" = True ] '&&' [ "$(ls -A "$APP" | grep -c 'tmp')" = 0 ] '&&' [ -z "$(cat "$T"/par/so* "$T"/par/se* 2>/dev/null)" ] '&&' [ "$(mode_of "$AF")" = 600 ]
rm -rf "$T/par"
clean

set -B

echo "== 세션 시작 표지(start·compact): data/state/app/<MARU_APP_SESSION 값>.sess"
SF=$APP/$SID.sess
HSID=hook-sid-00000001
SIN() { TSID=${2:-$HSID} mkin SessionStart source "$1"; }
CIN() { TSID=${1:-$HSID} mkin PreCompact trigger manual; }
sq() { "$REAL_PY" -I -c 'import json,sys;l=open(sys.argv[1],encoding="utf-8").read();assert l.endswith("\n") and l.count("\n")==1;o=json.loads(l);print(eval(sys.argv[2]))' "$SF" "$1"; }
quiet() { [ ! -s "$T/so" ] && [ ! -s "$T/se" ]; }
for src in startup resume clear compact; do
  clean; tl start "$(SIN $src)"; rc=$?
  checkall "start source=$src: exit 0, 출력 없음, 파일 내용 맞음" [ $rc = 0 ] '&&' quiet '&&' [ "$(sq '[list(o), o["v"], o["sid"], o["source"]]')" = "[['v', 'at', 'sid', 'source'], 1, '$HSID', '$src']" ]
done
check "at 형식(소수 3자리)과 지금 근처" sh -c 'l=$(head -1 "$1"); case "$l" in "{\"v\":1,\"at\":"[0-9]*"."[0-9][0-9][0-9]",\"sid\":"*) exit 0;; *) exit 1;; esac' _ "$SF"
check "at 이 지금 근처" [ "$(sq 'abs(o["at"]-'"$(date +%s)"')<=10')" = True ]
check "파일 이름은 앱 세션 값이고 훅의 세션 id 가 아님, 임시 파일 없음" [ "$(ls -A "$APP")" = "$SID.sess" ]
check "모드 600" [ "$(mode_of "$SF")" = 600 ]
clean; tl start "$(SIN bogus)"; rc=$?; checkall "모르는 source: 안 씀, exit 0, 출력 없음" [ $rc = 0 ] '&&' [ ! -e "$SF" ] '&&' quiet
tl start "$(SIN '')"; check "빈 source: 안 씀" [ ! -e "$SF" ]
tl start "$(SIN precompact)"; check "start 에 source=precompact: 안 씀" [ ! -e "$SF" ]
tl start '{"session_id":"hook-sid-00000001"}'; check "source 없음: 안 씀" [ ! -e "$SF" ]
tl start '{"session_id":"hook-sid-00000001","source":5}'; check "source 가 문자열이 아님: 안 씀" [ ! -e "$SF" ]
clean; tl compact "$(CIN)"; rc=$?
checkall "compact: exit 0, 출력 없음, source=precompact" [ $rc = 0 ] '&&' quiet '&&' [ "$(sq '[o["sid"], o["source"]]')" = "['$HSID', 'precompact']" ]
tl compact '{"session_id":"hook-sid-00000001","source":"clear"}'; check "compact 는 입력의 source 를 무시하고 precompact" [ "$(sq 'o["source"]')" = precompact ]
tl start "$(SIN startup)"; tl start "$(SIN clear hook-sid-00000002)"
checkall "다시 쓰면 통째로 바뀜(한 줄, 새 sid·source), 모드 600, 임시 파일 없음" [ "$(wc -l < "$SF" | tr -d ' ')" = 1 ] '&&' [ "$(sq '[o["sid"], o["source"]]')" = "['hook-sid-00000002', 'clear']" ] '&&' [ "$(mode_of "$SF")" = 600 ] '&&' [ "$(ls -A "$APP")" = "$SID.sess" ]
clean; mkdir -p "$APP"; printf 'x\n' > "$APP/$SID.talk.jsonl"; printf 'y\n' > "$APP/$SID.act.jsonl"; printf 'z\n' > "$APP/other-12345678.sess"
tl start "$(SIN clear)"
checkall "source=clear 는 아무것도 지우지 않음(기록 파일·다른 표지 그대로)" [ -s "$APP/$SID.talk.jsonl" ] '&&' [ -s "$APP/$SID.act.jsonl" ] '&&' [ "$(cat "$APP/other-12345678.sess")" = z ] '&&' [ -f "$SF" ]
# 링크 거부
clean; mkdir -p "$APP"; printf 'victim\n' > "$T/sess-victim"; ln -s "$T/sess-victim" "$SF"
tl start "$(SIN startup)"; rc=$?
checkall "표지 경로가 링크: 거부(대상 그대로, 링크 그대로, exit 0, 출력 없음)" [ $rc = 0 ] '&&' quiet '&&' [ "$(cat "$T/sess-victim")" = victim ] '&&' [ -L "$SF" ]
rm -f "$SF"; ln -s "$T/nonexistent-sess" "$SF"
tl compact "$(CIN)"; checkall "끊어진 링크: 대상을 만들지 않음" [ ! -e "$T/nonexistent-sess" ] '&&' [ -L "$SF" ]
rm -f "$SF"; mkdir "$SF"; tl start "$(SIN startup)"; rc=$?; checkall "표지 경로가 폴더: 안 씀, exit 0" [ $rc = 0 ] '&&' [ -z "$(ls -A "$SF")" ]
rmdir "$SF"
clean; mkdir -p "$R/data/state"; mkdir -p "$T/elsewhere"; ln -s "$T/elsewhere" "$APP"
tl start "$(SIN startup)"; checkall "data/state/app 이 링크: 안 씀" [ -z "$(ls -A "$T/elsewhere")" ]
rm -f "$APP"; rm -rf "$T/elsewhere"
# 조건
clean
tl start "$(SIN startup)" MARU_NO_TALK_LOG=1; check "MARU_NO_TALK_LOG=1: 안 씀" [ ! -e "$SF" ]
tl compact "$(CIN)" MARU_NO_TALK_LOG=1; check "MARU_NO_TALK_LOG=1(compact): 안 씀" [ ! -e "$SF" ]
tl start "$(SIN startup)" MARU_APP_SESSION=; rc=$?; checkall "앱 세션 아님(빈 값): 안 씀" [ $rc = 0 ] '&&' [ ! -e "$APP" ] '&&' quiet
env -i HOME="$T/home" PATH="$BASEPATH" MARU_TOOL_DIRS="$PYDIR" bash "$TL" start <<<"$(SIN startup)" >"$T/so" 2>"$T/se"; checkall "MARU_APP_SESSION 없음: 안 씀" [ ! -e "$APP" ] '&&' quiet
tl start "$(SIN startup)" MARU_APP_SESSION=short; check "앱 세션 값 형식 틀림: 안 씀" [ -z "$(find "$R/data" -name '*.sess' 2>/dev/null)" ]
tl start "$(SIN startup)" CLAUDE_CODE_ENTRYPOINT=sdk-cli; checkall "sdk-cli: 안 씀, 출력 없음" [ ! -e "$SF" ] '&&' quiet
tl compact "$(CIN)" CLAUDE_CODE_ENTRYPOINT=sdk-cli; check "sdk-cli(compact): 안 씀" [ ! -e "$SF" ]
tl start "$(SIN startup)" AGENT_REFLECTING=1; check "AGENT_REFLECTING=1: 안 씀" [ ! -e "$SF" ]
tl start "$(SIN startup hook-ab)"; check "session_id 가 짧음: 안 씀" [ ! -e "$SF" ]
tl start "$(SIN startup 'bad_id_with_underscore')"; check "session_id 에 허용 안 된 글자: 안 씀" [ ! -e "$SF" ]
tl start "$(SIN startup -)"; check "session_id 없음: 안 씀" [ ! -e "$SF" ]
tl compact "$(CIN bad_id_with_underscore)"; check "compact: session_id 형식 틀림: 안 씀" [ ! -e "$SF" ]
tl start '{"session_id":123,"source":"startup"}'; check "session_id 가 문자열이 아님: 안 씀" [ ! -e "$SF" ]
tl bogus "$(SIN startup)"; check "모르는 동작: 안 씀" [ ! -e "$SF" ]
tl start "$(SIN startup)" CLAUDE_CODE_ENTRYPOINT=cli; check "CLAUDE_CODE_ENTRYPOINT=cli: 씀" [ -f "$SF" ]
# compact: 기록 파일(<session_id>.talk.jsonl)에 mark 줄을 덧붙인다
HF=$APP/$HSID.talk.jsonl
hq() { "$REAL_PY" -I -c 'import json,sys;lines=[json.loads(l) for l in open(sys.argv[1],encoding="utf-8")];print(eval(sys.argv[2]))' "$HF" "$1"; }
clean; mkdir -p "$APP"; printf '{"v":1,"at":1,"role":"user","text":"q"}\n{"v":1,"at":2,"role":"assistant","text":"a"}\n' > "$HF"; chmod 600 "$HF"
tl compact "$(CIN)"; rc=$?
checkall "compact(manual): mark 줄을 덧붙임, exit 0, 출력 없음, 모드 600" [ $rc = 0 ] '&&' quiet '&&' [ "$(wc -l < "$HF" | tr -d ' ')" = 3 ] '&&' [ "$(hq 'lines[2]["role"]+lines[2]["kind"]+lines[2]["trigger"]+str(lines[2]["v"])')" = markcompactmanual1 ] '&&' [ "$(hq 'abs(lines[2]["at"]-'"$(date +%s)"')<=10 and type(lines[2]["at"]) is int')" = True ] '&&' [ "$(hq 'sorted(lines[2])')" = "['at', 'kind', 'role', 'trigger', 'v']" ] '&&' [ "$(mode_of "$HF")" = 600 ] '&&' [ -f "$SF" ]
tl compact "$(TSID=$HSID mkin PreCompact trigger auto)"; check "compact(auto): trigger=auto" [ "$(hq 'lines[3]["trigger"]')" = auto ]
tl compact "$(TSID=$HSID mkin PreCompact trigger bogus)"; check "compact(모르는 trigger): auto" [ "$(hq 'lines[4]["trigger"]')" = auto ]
tl compact '{"session_id":"hook-sid-00000001"}'; check "compact(trigger 없음): auto" [ "$(hq 'lines[5]["trigger"]')" = auto ]
clean
tl compact "$(CIN)"; checkall "compact: 기록 파일이 없으면 만들지 않음(표지는 씀)" [ ! -e "$HF" ] '&&' [ -f "$SF" ]
clean; mkdir -p "$APP"; printf 'victim\n' > "$T/talk-victim"; ln -s "$T/talk-victim" "$HF"
tl compact "$(CIN)"; rc=$?; checkall "compact: 기록 파일이 링크면 쓰지 않음(대상 그대로, 링크 그대로, exit 0, 출력 없음)" [ $rc = 0 ] '&&' quiet '&&' [ "$(cat "$T/talk-victim")" = victim ] '&&' [ -L "$HF" ]
rm -f "$HF"; ln -s "$T/nonexistent-talk" "$HF"
tl compact "$(CIN)"; checkall "compact: 끊어진 링크면 대상을 만들지 않음" [ ! -e "$T/nonexistent-talk" ] '&&' [ -L "$HF" ]
rm -f "$HF"; mkdir "$HF"; tl compact "$(CIN)"; rc=$?; checkall "compact: 기록 경로가 폴더면 쓰지 않음, exit 0" [ $rc = 0 ] '&&' [ -z "$(ls -A "$HF")" ]
rmdir "$HF"
clean; mkdir -p "$APP"; : > "$HF"; for i in $(seq 1 240); do printf '{"v":1,"at":%d,"role":"user","text":"m%d"}\n' "$i" "$i" >> "$HF"; done; chmod 600 "$HF"
tl compact "$(CIN)"; checkall "compact: 241줄째면 200줄 이하로 줄이고 mark 는 남음, 임시 파일 없음" [ "$(wc -l < "$HF" | tr -d ' ')" -le 200 ] '&&' [ "$(hq 'lines[-1]["role"]')" = mark ] '&&' [ "$(hq 'lines[-2]["text"]')" = m240 ] '&&' [ "$(ls -A "$APP" | grep -c tmp)" = 0 ] '&&' [ "$(mode_of "$HF")" = 600 ]
clean; mkdir -p "$APP"; printf '{"v":1,"at":1,"role":"user","text":"끊긴' > "$HF"; chmod 600 "$HF"
tl compact "$(CIN)"; checkall "compact: 끊긴 마지막 줄 뒤에서 줄을 바꿔 mark 를 씀" [ "$(grep -c '"role":"mark"' "$HF")" = 1 ] '&&' [ "$(wc -l < "$HF" | tr -d ' ')" = 2 ] '&&' [ "$(tail -1 "$HF" | cut -c1-8)" = '{"v":1,"' ]
clean; mkdir -p "$APP"; printf '{"v":1,"at":1,"role":"user","text":"q"}\n' > "$HF"; chmod 600 "$HF"
tl compact "$(CIN)" AGENT_REFLECTING=1; check "compact: AGENT_REFLECTING=1 이면 mark 안 씀" [ "$(wc -l < "$HF" | tr -d ' ')" = 1 ]
tl compact "$(CIN)" CLAUDE_CODE_ENTRYPOINT=sdk-cli; check "compact: sdk-cli 면 mark 안 씀" [ "$(wc -l < "$HF" | tr -d ' ')" = 1 ]
tl compact "$(CIN)" MARU_NO_TALK_LOG=1; check "compact: MARU_NO_TALK_LOG=1 이면 mark 안 씀" [ "$(wc -l < "$HF" | tr -d ' ')" = 1 ]
tl start "$(SIN compact)"; check "start(source=compact)는 mark 를 쓰지 않음" [ "$(wc -l < "$HF" | tr -d ' ')" = 1 ]
# 깨진 입력·출력
clean
allok=1; anyout=0
for inp in '{"session_id":"hook-sid-00000001","source":"star' '' 'garbage {{{' '[1]' 'null' "$(SIN startup)" "$(SIN bogus)"; do
  for act in start compact; do tl $act "$inp"; [ $? = 0 ] || allok=0; { [ -s "$T/so" ] || [ -s "$T/se" ]; } && anyout=1; done
done
checkall "깨진·빈·정상 입력 모두 exit 0, 표준출력·표준오류 항상 빈 것" [ $allok = 1 ] '&&' [ $anyout = 0 ]
clean; tl start '{"session_id":"hook-sid-00000001","source":"star'; rc=$?; checkall "깨진 JSON: 0, 출력 없음, 안 씀" [ $rc = 0 ] '&&' quiet '&&' [ ! -e "$SF" ]
tl start "$(SIN startup)" MARU_TOOL_DIRS= PATH="$T/stub:/usr/bin:/bin"; rc=$?; checkall "python3 없음: 0, 출력 없음, 안 씀" [ $rc = 0 ] '&&' quiet '&&' [ ! -e "$SF" ]
chmod 500 "$APP" 2>/dev/null || { mkdir -p "$APP"; chmod 500 "$APP"; }
tl start "$(SIN startup)"; rc=$?; checkall "쓸 수 없는 폴더: 0, 출력 없음" [ $rc = 0 ] '&&' quiet
chmod 700 "$APP"
clean

echo "== 세션 시작 훅이 내보내는 화면 블록 지시문(MARU_SURFACE 가 있을 때만)"
# maru-claude.sh 가 지시문을 붙였을 때만 MARU_SURFACE 를 넘긴다. 1 은 resume 에서만, resume 은 resume·clear·compact 에서 쓴다(startup 은 안 씀)
clean; mkdir -p "$R/prompts"; cp "$REPO/prompts/read-surface.md" "$R/prompts/read-surface.md"; cp "$REPO/prompts/read-surface.md" "$T/surf.ref"
same() { cmp -s "$T/so" "$1" && [ ! -s "$T/se" ]; }
for sv in none 1 resume yes; do
  for src in startup resume clear compact; do
    case "$sv:$src" in 1:resume|resume:resume|resume:clear|resume:compact) exp=yes ;; *) exp=no ;; esac
    if [ $sv = none ]; then tl start "$(SIN $src)"; else tl start "$(SIN $src)" MARU_SURFACE=$sv; fi
    if [ $exp = yes ]; then checkall "MARU_SURFACE=$sv + $src: 지시문을 그대로 출력, 표준오류 없음, 표지도 씀" same "$T/surf.ref" '&&' [ -f "$SF" ]
    else checkall "MARU_SURFACE=$sv + $src: 출력 없음, 표지는 씀" quiet '&&' [ -f "$SF" ]; fi
  done
done
tl compact "$(SIN resume)" MARU_SURFACE=resume; check "compact 동작(압축 전 훅): 출력 없음" quiet
tl start "$(SIN resume)" MARU_SURFACE=resume MARU_NO_SURFACE=1; check "MARU_NO_SURFACE=1: 출력 없음" quiet
tl start "$(SIN resume)" MARU_SURFACE=resume MARU_NO_TALK_LOG=1; check "MARU_NO_TALK_LOG=1: 출력 없음" quiet
tl start "$(SIN resume)" MARU_SURFACE=resume AGENT_REFLECTING=1; check "AGENT_REFLECTING=1: 출력 없음" quiet
tl start "$(SIN resume)" MARU_SURFACE=resume CLAUDE_CODE_ENTRYPOINT=sdk-cli; check "화면 없는 실행(sdk-cli): 출력 없음" quiet
tl start "$(SIN resume)" MARU_SURFACE=resume MARU_APP_SESSION=; check "MARU_APP_SESSION 없이 start: 출력 없음" quiet
tl start "$(SIN bogus)" MARU_SURFACE=resume; check "모르는 source: 출력 없음" quiet
# 표지 자리가 폴더(일반 파일 아님): 표지는 못 쓰지만 지시문은 쓰고, 표준오류는 없다
clean; mkdir -p "$R/prompts" "$SF"
tl start "$(SIN resume)" MARU_SURFACE=1; rc=$?; checkall "표지 자리가 폴더: exit 0, 표준출력은 지시문뿐, 표준오류 없음" [ $rc = 0 ] '&&' same "$T/surf.ref" '&&' [ -d "$SF" ]
clean
mv "$R/prompts/read-surface.md" "$R/prompts/keep.md"; ln -s keep.md "$R/prompts/read-surface.md"
tl start "$(SIN resume)" MARU_SURFACE=1; checkall "지시문 파일이 링크: 출력 없음, 표지는 씀" quiet '&&' [ -f "$SF" ]
rm "$R/prompts/read-surface.md"; printf '\377\376abc' > "$R/prompts/read-surface.md"
tl start "$(SIN resume)" MARU_SURFACE=1; checkall "지시문이 UTF-8 아님: 출력 없음, 표지는 씀" quiet '&&' [ -f "$SF" ]
"$REAL_PY" -I -c 'import sys;sys.stdout.write("a"*6144)' > "$R/prompts/read-surface.md"; "$REAL_PY" -I -c 'import sys;sys.stdout.write("a"*6144)' > "$T/surf6144"
tl start "$(SIN resume)" MARU_SURFACE=1; check "지시문 정확히 6144바이트: 출력함" same "$T/surf6144"
"$REAL_PY" -I -c 'import sys;sys.stdout.write("a"*6145)' > "$R/prompts/read-surface.md"
tl start "$(SIN resume)" MARU_SURFACE=1; check "지시문 6145바이트: 출력 없음" quiet
: > "$R/prompts/read-surface.md"; tl start "$(SIN resume)" MARU_SURFACE=1; check "지시문이 빈 파일: 출력 없음" quiet
rm "$R/prompts/read-surface.md" "$R/prompts/keep.md"; mkdir "$R/prompts/read-surface.md"
tl start "$(SIN resume)" MARU_SURFACE=1; check "지시문 경로가 폴더: 출력 없음" quiet
rmdir "$R/prompts/read-surface.md"; cp "$T/surf.ref" "$R/prompts/read-surface.md"
mv "$R/prompts" "$R/prompts.real"; ln -s prompts.real "$R/prompts"
tl start "$(SIN resume)" MARU_SURFACE=1; checkall "prompts 폴더가 링크: 출력 없음, 표지는 씀" quiet '&&' [ -f "$SF" ]
rm "$R/prompts"; mv "$R/prompts.real" "$R/prompts"
tl start "$(SIN resume)" MARU_SURFACE=1; check "prompts 폴더를 되돌리면 다시 출력" same "$T/surf.ref"
rm -rf "$R/prompts"; clean
tl start "$(SIN resume)" MARU_SURFACE=1; checkall "prompts 폴더 없음: 출력 없음, 표지는 씀" quiet '&&' [ -f "$SF" ]
clean
check "실제 prompts/read-surface.md 가 6144바이트 이하이고 비어 있지 않음" sh -c '[ -s "$1" ] && [ "$(wc -c < "$1")" -le 6144 ]' _ "$REPO/prompts/read-surface.md"

echo "== maru-claude.sh: --settings 의 훅"
cat > "$T/stub/claude" <<'EOS'
#!/bin/bash
: > "$STUB_OUT"; for a in "$@"; do printf '%s\0' "$a" >> "$STUB_OUT"; done
if [ "${MARU_SURFACE+set}" = set ]; then printf '%s' "$MARU_SURFACE" > "$STUB_OUT.sv"; else printf '%s' UNSET > "$STUB_OUT.sv"; fi
exit 0
EOS
chmod +x "$T/stub/claude"
WR=$R/scripts/maru-claude.sh; SO=$T/argv.out
wrap_in() { local d=$1; shift; rm -f "$SO" "$SO.sv"; ( cd "$d" && env -i HOME="$T/home" PATH="$T/stub:$BASEPATH" MARU_PATH_PREFIX= MARU_TOOL_DIRS="$PYDIR" MARU_DATA="$R/data" MARU_HOME="$R" MARU_NO_SQUADS=1 MARU_NO_SURFACE_MCP=1 STUB_OUT="$SO" "$@" bash "$WR" ) >/dev/null 2>&1; }
# $1 = talk 훅이 있어야 하는지(yes|no). UserPromptSubmit·Stop 에만 있고, 상태 훅은 그대로 첫 항목.
talk_check() { "$REAL_PY" -I -c '
import json, shlex, sys
a = [x.decode() for x in open(sys.argv[1], "rb").read().split(b"\0")[:-1]]
assert a[0] == "--settings", a
d = json.loads(a[1])
h = d["hooks"]
tl = sys.argv[2]
for ev, arg in (("UserPromptSubmit", "user"), ("Stop", "assistant"), ("PreToolUse", "pre"), ("PostToolUse", "post")):
    cmds = [x["command"] for e in h[ev] for x in e["hooks"]]
    t = [c for c in cmds if "talk-log.sh" in c]
    assert shlex.split(cmds[0])[0].endswith("agent-state.sh"), cmds
    assert shlex.split(cmds[0])[1] == {"user": "busy", "assistant": "idle", "pre": "busy", "post": "busy"}[arg], cmds
    if sys.argv[3] == "yes":
        assert len(t) == 1 and shlex.split(t[0]) == [tl, arg], cmds
        e = [e for e in h[ev] if any("talk-log.sh" in x["command"] for x in e["hooks"])][0]
        x = [x for x in e["hooks"] if "talk-log.sh" in x["command"]][0]
        assert x["type"] == "command" and x["timeout"] == 5, x
    else:
        assert not t, cmds
for ev, arg in (("SessionStart", "start"), ("PreCompact", "compact")):
    if sys.argv[3] == "yes":
        assert len(h[ev]) == 1 and len(h[ev][0]["hooks"]) == 1, h[ev]
        x = h[ev][0]["hooks"][0]
        assert shlex.split(x["command"]) == [tl, arg] and x["type"] == "command" and x["timeout"] == 5, x
    else:
        assert ev not in h, ev
for ev in h:
    if ev not in ("UserPromptSubmit", "Stop", "PreToolUse", "PostToolUse", "SessionStart", "PreCompact"):
        assert not any("talk-log.sh" in x["command"] for e in h[ev] for x in e["hooks"]), ev
' "$SO" "$R/scripts/talk-log.sh" "$1"; }
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345; check "저장소 밖(공백 폴더): UserPromptSubmit·Stop 에 talk-log.sh user/assistant(timeout 5), 상태 훅이 먼저" talk_check yes
check "나머지 상태 훅은 그대로 8종" "$REAL_PY" -I -c '
import json,sys
a=[x.decode() for x in open(sys.argv[1],"rb").read().split(b"\0")[:-1]]
d=json.loads(a[1]); assert sorted(d["hooks"])==sorted(["UserPromptSubmit","PreToolUse","PostToolUse","Stop","StopFailure","Notification","SubagentStart","SubagentStop","SessionStart","PreCompact","PreModelSwitch"])
assert all("talk-log" not in x["command"] for x in d["hooks"]["StopFailure"][0]["hooks"])' "$SO"
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_TALK_LOG=1; check "MARU_NO_TALK_LOG=1: talk-log 훅이 빠지고 상태 훅은 남음" talk_check no
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_TALK_LOG=0; check "MARU_NO_TALK_LOG=0: 붙음" talk_check yes
mkdir -p "$R/sub"; wrap_in "$R/sub" MARU_APP_SESSION=insub-12345; check "저장소 하위 폴더: 붙음" talk_check yes
wrap_in "$R" MARU_APP_SESSION=inroot-12345; check "저장소 루트: 프로젝트 설정의 훅이 돌므로 --settings 에 훅 없음" sh -c '! tr "\0" "\n" < "$1" | grep -q talk-log' _ "$SO"
wrap_in "$R"; check "MARU_APP_SESSION 없음: 인자 없음" [ ! -s "$SO" ]
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_STATE_HOOKS=1; check "MARU_NO_STATE_HOOKS=1: talk-log 훅도 붙지 않음" sh -c '! tr "\0" "\n" < "$1" | grep -q talk-log' _ "$SO"
rm -f "$R/data/state/app/"*.hooked

echo "== maru-claude.sh: 화면 블록 지시문(--append-system-prompt)"
mkdir -p "$R/prompts"; cp "$REPO/prompts/read-surface.md" "$R/prompts/read-surface.md"
SP=$R/prompts/read-surface.md
# 인자 개수(--append-system-prompt 가 몇 번 나오는지)와 그 값
sp_count() { tr '\0' '\n' < "$SO" | grep -c -x -e '--append-system-prompt'; }
sp_value() { "$REAL_PY" -I -c '
import sys
a = [x.decode() for x in open(sys.argv[1], "rb").read().split(b"\0")[:-1]]
i = a.index("--append-system-prompt"); sys.stdout.write(a[i + 1])' "$SO"; }
sp_none() { [ "$(sp_count)" = 0 ]; }
want=$(cat "$SP")
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345
checkall "앱 세션 + 훅 조건: --append-system-prompt 가 한 번 붙고 값이 prompts/read-surface.md 내용과 같음" [ "$(sp_count)" = 1 ] '&&' [ "$(sp_value)" = "$want" ] '&&' talk_check yes
check "원본 파일이 비어 있지 않고 6144바이트 이하이며 코드 펜스가 없음" sh -c '[ -s "$1" ] && [ "$(wc -c < "$1")" -le 6144 ] && ! grep -qF "$2" "$1"' _ "$REPO/prompts/read-surface.md" "$(printf '\140\140\140')"
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_SURFACE=1; checkall "MARU_NO_SURFACE=1: 안 붙음(훅은 그대로)" sp_none '&&' talk_check yes
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_SURFACE=0; check "MARU_NO_SURFACE=0: 붙음" [ "$(sp_count)" = 1 ]
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_TALK_LOG=1; check "MARU_NO_TALK_LOG=1: 안 붙음" sp_none
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_STATE_HOOKS=1; check "MARU_NO_STATE_HOOKS=1(훅 없음): 안 붙음" sp_none
wrap_in "$R" MARU_APP_SESSION=inroot-12345; checkall "저장소 루트: 기록 훅이 프로젝트 설정으로 돌므로 지시문이 한 번 붙음" [ "$(sp_count)" = 1 ] '&&' [ "$(sp_value)" = "$want" ]
wrap_in "$R" MARU_APP_SESSION=inroot-12345 MARU_NO_TALK_LOG=1; check "저장소 루트 + MARU_NO_TALK_LOG=1: 안 붙음" sp_none
wrap_in "$R" MARU_APP_SESSION=inroot-12345 MARU_NO_SURFACE=1; check "저장소 루트 + MARU_NO_SURFACE=1: 안 붙음" sp_none
wrap_in "$R" MARU_APP_SESSION=inroot-12345 MARU_NO_STATE_HOOKS=1; check "저장소 루트 + MARU_NO_STATE_HOOKS=1: 안 붙음" sp_none
wrap_in "$R"; check "저장소 루트 + MARU_APP_SESSION 없음: 안 붙음" sp_none
wrap_in "$T/out side"; check "앱 세션 아님(MARU_APP_SESSION 없음): 안 붙음" sp_none
mv "$SP" "$SP.bak"; ln -s "$SP.bak" "$SP"
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345; check "지시문 파일이 심볼릭 링크: 안 붙음" sp_none
rm -f "$SP"; wrap_in "$T/out side" MARU_APP_SESSION=outside-12345; checkall "지시문 파일 없음: 안 붙고 훅은 그대로" sp_none '&&' talk_check yes
: > "$SP"; wrap_in "$T/out side" MARU_APP_SESSION=outside-12345; check "지시문 파일이 비어 있음: 안 붙음" sp_none
"$REAL_PY" -I -c 'import sys;sys.stdout.write("a"*6145)' > "$SP"; wrap_in "$T/out side" MARU_APP_SESSION=outside-12345; check "지시문 파일 6145바이트: 안 붙음" sp_none
"$REAL_PY" -I -c 'import sys;sys.stdout.write("a"*6144)' > "$SP"; wrap_in "$T/out side" MARU_APP_SESSION=outside-12345; check "지시문 파일 6144바이트: 붙음" [ "$(sp_count)" = 1 ]
rm -f "$SP"; mkdir "$SP"; wrap_in "$T/out side" MARU_APP_SESSION=outside-12345; check "지시문 경로가 폴더: 안 붙음" sp_none
rmdir "$SP"; rm -f "$SP.bak"; cp "$REPO/prompts/read-surface.md" "$SP"
# 사용자가 넘긴 인자: wrap_in 은 "$@" 를 환경 앞부분에 쓰므로 여기서는 직접 실행한다
WA_ENV=
wrap_args() { local d=$1; shift; rm -f "$SO" "$SO.sv"; ( cd "$d" && env -i HOME="$T/home" PATH="$T/stub:$BASEPATH" MARU_PATH_PREFIX= MARU_TOOL_DIRS="$PYDIR" MARU_DATA="$R/data" MARU_HOME="$R" MARU_NO_SQUADS=1 MARU_NO_SURFACE_MCP=1 STUB_OUT="$SO" MARU_APP_SESSION=outside-12345 $WA_ENV bash "$WR" "$@" ) >/dev/null 2>&1; }
# claude 가 받은 MARU_SURFACE 값(없으면 UNSET)
sv_is() { [ "$(cat "$SO.sv" 2>/dev/null)" = "$1" ]; }
wrap_args "$T/out side" --append-system-prompt "내 지시"; checkall "사용자가 --append-system-prompt 를 줌: 한 번만(사용자 값) 나옴" [ "$(sp_count)" = 1 ] '&&' [ "$(sp_value)" = "내 지시" ]
wrap_args "$T/out side" --append-system-prompt=내지시; check "--append-system-prompt=값 형태: 안 붙음" sh -c '! tr "\0" "\n" < "$1" | grep -q -x -e "--append-system-prompt"' _ "$SO"
wrap_args "$T/out side" --system-prompt "전부 바꿈"; check "사용자가 --system-prompt 를 줌: 안 붙음" sp_none
wrap_args "$T/out side" --resume 11111111-2222-3333-4444-555555555555; checkall "--resume 과 함께: 붙고 --resume 인자도 그대로" [ "$(sp_count)" = 1 ] '&&' sh -c 'tr "\0" "\n" < "$1" | grep -q -x -e "--resume"' _ "$SO"
wrap_args "$T/out side" --system-prompt-file /x/sys.md; check "사용자가 --system-prompt-file 을 줌: 안 붙음" sp_none
wrap_args "$T/out side" --append-system-prompt-file /x/app.md; check "사용자가 --append-system-prompt-file 을 줌: 안 붙음(값은 그대로 전달)" sp_none
# MARU_SURFACE: 지시문을 붙인 실행에서만 claude 가 받는다(이어 열기 인자가 있으면 resume, 없으면 1)
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345; checkall "지시문을 붙인 실행: MARU_SURFACE=1" [ "$(sp_count)" = 1 ] '&&' sv_is 1
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_SURFACE=resume; check "밖에서 MARU_SURFACE=resume 을 넣고 붙인 실행: 1 로 다시 정해짐" sv_is 1
wrap_args "$T/out side" --resume 11111111-2222-3333-4444-555555555555; checkall "--resume <id>: 붙고 MARU_SURFACE=resume" [ "$(sp_count)" = 1 ] '&&' sv_is resume
wrap_args "$T/out side" --resume=11111111-2222-3333-4444-555555555555; check "--resume=<id>: MARU_SURFACE=resume" sv_is resume
wrap_args "$T/out side" -r 11111111-2222-3333-4444-555555555555; check "-r <id>: MARU_SURFACE=resume" sv_is resume
wrap_args "$T/out side" --continue; check "--continue: MARU_SURFACE=resume" sv_is resume
wrap_args "$T/out side" -c; check "-c: MARU_SURFACE=resume" sv_is resume
wrap_args "$T/out side" --session-id 11111111-2222-3333-4444-555555555555; check "--session-id(새 세션): MARU_SURFACE=1" sv_is 1
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_SURFACE=1; check "MARU_NO_SURFACE=1: MARU_SURFACE 없음" sv_is UNSET
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_STATE_HOOKS=1; check "MARU_NO_STATE_HOOKS=1: MARU_SURFACE 없음" sv_is UNSET
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_TALK_LOG=1; check "MARU_NO_TALK_LOG=1: MARU_SURFACE 없음" sv_is UNSET
wrap_args "$T/out side" --append-system-prompt "내 지시"; check "사용자 --append-system-prompt: MARU_SURFACE 없음" sv_is UNSET
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_SURFACE=1 MARU_SURFACE=1; check "밖에서 MARU_SURFACE=1 을 넣어도 붙이지 않은 실행(MARU_NO_SURFACE=1)에는 없음" sv_is UNSET
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_STATE_HOOKS=1 MARU_SURFACE=1; check "밖에서 MARU_SURFACE=1 을 넣어도 붙이지 않은 실행(MARU_NO_STATE_HOOKS=1)에는 없음" sv_is UNSET
WA_ENV="MARU_SURFACE=1"; wrap_args "$T/out side" --append-system-prompt "내 지시"; check "밖에서 MARU_SURFACE=1 을 넣어도 사용자 --append-system-prompt 실행에는 없음" sv_is UNSET
wrap_args "$T/out side" --system-prompt "전부"; check "밖에서 MARU_SURFACE=1 을 넣어도 사용자 --system-prompt 실행에는 없음" sv_is UNSET
WA_ENV=
wrap_in "$T/out side" MARU_SURFACE=1; check "앱 세션 아님 + 밖에서 MARU_SURFACE=1: 없음" sv_is UNSET
# python3 를 못 찾음: talk-log 훅이 --settings 에 못 들어가므로 지시문도 붙이지 않는다(회귀: 예전엔 tk_arg 만 보고 붙였다)
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_TOOL_DIRS= PATH="$T/stub:/bin"
checkall "python3 를 찾지 못함: 지시문 없음, --settings 없음" sp_none '&&' [ -f "$SO" ] '&&' [ ! -s "$SO" ]
# 환경에서 들어온 tk_arg·surf_want 는 앱 세션이 아닌 실행에서 쓰이지 않는다
wrap_in "$T/out side" tk_arg=x surf_want=1; check "앱 세션 아님 + 환경 tk_arg=x surf_want=1: 안 붙음" sp_none
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_TALK_LOG=1 tk_arg=x surf_want=1; check "앱 세션 + 훅 없음 + 환경 tk_arg=x surf_want=1: 안 붙음" sp_none
# prompts 폴더가 심볼릭 링크
mv "$R/prompts" "$R/prompts.real"; ln -s "$R/prompts.real" "$R/prompts"
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345; checkall "prompts 폴더가 심볼릭 링크: 안 붙고 훅은 그대로" sp_none '&&' talk_check yes
rm -f "$R/prompts"; mv "$R/prompts.real" "$R/prompts"
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345; check "prompts 폴더를 되돌리면 다시 붙음" [ "$(sp_count)" = 1 ]

echo "== .claude/settings.json"
check "올바른 JSON 이고 두 항목에 timeout 5, 상태 훅이 먼저, 다른 이벤트엔 없음" "$REAL_PY" -I -c '
import json, sys
d = json.load(open(sys.argv[1]))
h = d["hooks"]
for ev, arg in (("UserPromptSubmit", "user"), ("Stop", "assistant"), ("PreToolUse", "pre"), ("PostToolUse", "post")):
    hs = [x for e in h[ev] for x in e["hooks"]]
    cmds = [x["command"] for x in hs]
    want = "\"$CLAUDE_PROJECT_DIR\"/scripts/talk-log.sh " + arg
    assert cmds.count(want) == 1, cmds
    assert cmds[0].endswith("agent-state.sh " + ("idle" if arg == "assistant" else "busy")), cmds
    x = hs[cmds.index(want)]
    assert x["type"] == "command" and x["timeout"] == 5, x
for ev, arg in (("SessionStart", "start"), ("PreCompact", "compact")):
    cmds = [x for e in h[ev] for x in e["hooks"]]
    want = "\"$CLAUDE_PROJECT_DIR\"/scripts/talk-log.sh " + arg
    mine = [x for x in cmds if x["command"] == want]
    assert len(mine) == 1 and mine[0]["type"] == "command" and mine[0]["timeout"] == 5, cmds
for ev in h:
    if ev not in ("UserPromptSubmit", "Stop", "PreToolUse", "PostToolUse", "SessionStart", "PreCompact"):
        assert not any("talk-log" in x["command"] for e in h[ev] for x in e["hooks"]), ev
' "$REPO/.claude/settings.json"
check "UserPromptSubmit 은 agent-state → talk-log(또는 child-reports 포함) 순서가 유지됨" "$REAL_PY" -I -c '
import json, sys
h = json.load(open(sys.argv[1]))["hooks"]["UserPromptSubmit"][0]["hooks"]
c = [x["command"] for x in h]
assert c[0].endswith("agent-state.sh busy") and any(x.endswith("child-reports.sh") for x in c)
' "$REPO/.claude/settings.json"

echo "== 답한 질문 표지(post AskUserQuestion): 기록 파일에 질문과 고른 답 한 줄"
clean
ASKIN="{'questions':[{'question':'어느 쪽으로 할까요?','header':'방식','multiSelect':False,'options':[{'label':'첫째','description':'설명 글'},{'label':'둘째','description':'d'}]},{'question':'범위는요?','header':'범위','multiSelect':True,'options':[{'label':'가','description':'d'},{'label':'나','description':'d'}]}]}"
ASKRES="{'tool_response':{'questions':[],'answers':{'어느 쪽으로 할까요?':'첫째','범위는요?':'가, 나'}}}"
tla post AskUserQuestion ask0 "$ASKIN" "$ASKRES"; rc=$?
checkall "기록 파일이 없으면 표지를 쓰지 않음(활동 줄만)" [ $rc = 0 ] '&&' [ ! -e "$F" ] '&&' [ -f "$AF" ]
tl user "$(UIN '질문 전의 말')"
tla post AskUserQuestion ask1 "$ASKIN" "$ASKRES"; rc=$?
checkall "post: exit 0, 출력 없음" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ]
check "표지 한 줄: 키와 순서" [ "$(q 'list(lines[-1])')" = "['v', 'at', 'role', 'kind', 'qa']" ]
check "질문과 고른 답만 담김(선택지·설명 없음)" [ "$(q '(lines[-1]["role"],lines[-1]["kind"],lines[-1]["qa"])')" = "('mark', 'ask', [{'q': '어느 쪽으로 할까요?', 'a': '첫째'}, {'q': '범위는요?', 'a': '가, 나'}])" ]
check "기록 파일 모드 600" [ "$(mode_of "$F")" = 600 ]
n0=$(nlines)
tla post AskUserQuestion ask2 "$ASKIN" "{'tool_response':{'is_error':True,'answers':{'어느 쪽으로 할까요?':'첫째'}}}"
tla post AskUserQuestion ask3 "$ASKIN" "{'tool_response':'글로 온 결과'}"
tla post AskUserQuestion ask4 "{'questions':'x'}" "$ASKRES"
tla post Bash ask5 "$ASKIN" "$ASKRES"
tla pre AskUserQuestion ask6 "$ASKIN" "$ASKRES"
check "실패한 질문·답 없는 결과·틀린 꼴·다른 도구·pre 는 표지를 쓰지 않음" [ "$(nlines)" = "$n0" ]
tla post AskUserQuestion ask7 "{'questions':[{'question':'줄\\n바꿈 질문','options':[]}],'answers':{'줄\\n바꿈 질문':'입력 쪽 답'}}" "{'tool_response':{}}"
check "tool_response 에 답이 없으면 tool_input 의 answers 를 쓰고 줄바꿈은 공백" [ "$(q 'lines[-1]["qa"]')" = "[{'q': '줄 바꿈 질문', 'a': '입력 쪽 답'}]" ]

tla post AskUserQuestion ask8 "{'questions':[{'question':'여럿?','options':[]}]}" "{'tool_response':{'answers':{'여럿?':['가','나']},'interrupted':False}}"
check "목록 꼴 답은 쉼표로 잇는다" [ "$(q 'lines[-1]["qa"]')" = "[{'q': '여럿?', 'a': '가, 나'}]" ]
n0=$(nlines)
tla post AskUserQuestion ask9 "$ASKIN" "{'tool_response':{'interrupted':True,'answers':{'어느 쪽으로 할까요?':'첫째'}}}"
check "끊긴 질문은 표지를 쓰지 않음" [ "$(nlines)" = "$n0" ]
tla post AskUserQuestion ask10 "{'questions':[{'question':'q%d' % i,'options':[]} for i in range(7)]}" "{'tool_response':{'answers':dict(('q%d' % i, 'a'*900) for i in range(7))}}"
check "질문 4개까지, 답 500자까지" [ "$(q '(len(lines[-1]["qa"]), len(lines[-1]["qa"][0]["a"]))')" = "(4, 500)" ]
printf '%s' '{"v":1,"at":1,"role":"user","text":"끊긴' >> "$F"; chmod 644 "$F"
tla post AskUserQuestion ask11 "$ASKIN" "$ASKRES"
checkall "끊긴 마지막 줄 뒤에서 줄을 바꿔 쓰고 모드를 600 으로 맞춤" [ "$(tail -1 "$F" | "$REAL_PY" -I -c 'import json,sys;print(json.loads(sys.stdin.read())["kind"])')" = ask ] '&&' [ "$(mode_of "$F")" = 600 ]
clean; mkdir -p "$APP"; : > "$T/elsewhere-ask"; ln -s "$T/elsewhere-ask" "$F"
tla post AskUserQuestion ask12 "$ASKIN" "$ASKRES"
check "기록 파일이 심볼릭 링크이면 쓰지 않음" [ ! -s "$T/elsewhere-ask" ]
rm -f "$F"

echo "== 만든 파일(post Write·Edit·MultiEdit·NotebookEdit): <session_id>.files.jsonl"
clean
FF=$APP/$SID.files.jsonl
fq() { "$REAL_PY" -I -c 'import json,sys;lines=[json.loads(l) for l in open(sys.argv[1],encoding="utf-8")];print(eval(sys.argv[2]))' "$FF" "$1"; }
tla post Write fw0 "{'file_path':'/tmp/a/한글.md','content':'x'}" "{'tool_response':{'type':'create'}}"
check "Write 성공: 줄이 생기고 키 순서가 v, at, tool, p" [ "$(fq '[list(lines[0]), lines[0]["tool"], lines[0]["p"]]')" = "[['v', 'at', 'tool', 'p'], 'Write', '/tmp/a/한글.md']" ]
tla post Edit fw1 "{'file_path':'/tmp/a/b.md'}" "{'tool_response':{'is_error':True}}"
tla post Edit fw2 "{'file_path':'/tmp/a/b.md'}" "{'tool_response':{'interrupted':True}}"
tla pre Write fw3 "{'file_path':'/tmp/a/c.md'}"
tla post Write fw4 "{'file_path':'relative/c.md'}"
tla post Write fw5 "{'file_path':'/tmp/a/c\\nd.md'}"
tla post Write fw6 "{'file_path':'/tmp/a/c\\u202ed.md'}"
tla post Write fw7 "{'file_path':'/' + 'a'*1030}"
tla post Read fw8 "{'file_path':'/tmp/a/r.md'}"
check "실패·pre·상대 경로·제어 문자·너무 긴 경로·다른 도구는 쓰지 않음" [ "$(fq 'len(lines)')" = 1 ]
tla post NotebookEdit fw9 "{'notebook_path':'/tmp/a/n.ipynb'}"
check "NotebookEdit 는 notebook_path 를 씀" [ "$(fq '(len(lines), lines[-1]["tool"], lines[-1]["p"])')" = "(2, 'NotebookEdit', '/tmp/a/n.ipynb')" ]
tla post MultiEdit fw10 "{'file_path':'/tmp/a/m.md'}" "{'agent_id':'agent-abc123'}"
check "서브에이전트 안의 호출도 씀" [ "$(fq 'lines[-1]["p"]')" = "/tmp/a/m.md" ]
check "모드 600" [ "$(mode_of "$FF")" = 600 ]
tl user "$(UIN '새 질문')"
check "새 질문이 와도 비우지 않음" [ "$(fq 'len(lines)')" = 3 ]
LONGP=$(printf 'z%.0s' $(seq 1 900))
for i in $(seq 1 90); do tla post Write "fx$i" "{'file_path':'/tmp/a/$LONGP' + str($((i % 3)))}"; done
check "64KB 를 넘기면 같은 경로 줄을 합쳐 줄임(93줄 → 40줄 이하, 앞의 세 경로는 남음)" [ "$(fq '(len(lines) <= 40, len(set(l["p"] for l in lines)), sum(1 for l in lines if l["p"].endswith(("md", "ipynb"))))')" = "(True, 6, 3)" ]
check "줄인 뒤 크기가 64KB 이하" [ "$(wc -c < "$FF" | tr -d ' ')" -le 65536 ]
clean; mkdir -p "$APP"; : > "$T/elsewhere-files"; ln -s "$T/elsewhere-files" "$FF"
tla post Write fw11 "{'file_path':'/tmp/a/l.md'}"
check "링크 파일이면 쓰지 않음" [ ! -s "$T/elsewhere-files" ]
rm -f "$FF"

echo "== 반응 표지 옮기기(R42): 도구 전에 낸 표지를 최종 답변 첫 줄로"
clean; TR=$T/tr.jsonl
"$REAL_PY" -I -c '
import json, sys
u = lambda c, **k: dict(type="user", message=dict(role="user", content=c), **k)
a = lambda *b: dict(type="assistant", message=dict(role="assistant", content=list(b)))
tx = lambda s: dict(type="text", text=s)
rows = [u("옛 질문"), a(tx("<!-- maru-react: 🎉 -->\n옛 답")), u("새 질문"), a(tx("<!-- maru-react: 🫡 -->")), a(dict(type="tool_use", id="x", name="Bash", input={})),
        u([dict(type="tool_result", tool_use_id="x", content="ok")]), u("<cmd>", isMeta=True), a(tx("끝났어요"))]
open(sys.argv[1], "w", encoding="utf-8").write("\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n")' "$TR"
J=$(pj "{'session_id':'$SID','transcript_path':'$TR','last_assistant_message':'끝났어요'}"); tl assistant "$J"  # macOS bash 3.2 는 "$( … "{a,b}" … )" 안에서 중괄호를 펼친다
check "표지가 없는 최종 답변: 이번 턴의 첫 표지(🫡)를 첫 줄에 붙임" [ "$(q 'lines[-1]["text"]')" = "<!-- maru-react: 🫡 -->"$'\n''끝났어요' ]
J=$(pj "{'session_id':'$SID','transcript_path':'$TR','last_assistant_message':'<!-- maru-react: 👍 -->\nx'}"); tl assistant "$J"
check "최종 답변에 표지가 있으면 그대로" [ "$(q 'lines[-1]["text"]')" = "<!-- maru-react: 👍 -->"$'\n''x' ]
head -3 "$TR" > "$T/tr2.jsonl"
J=$(pj "{'session_id':'$SID','transcript_path':'$T/tr2.jsonl','last_assistant_message':'답'}"); tl assistant "$J"
check "새 질문 뒤에 표지가 없으면 지난 턴의 표지를 쓰지 않음" [ "$(q 'lines[-1]["text"]')" = "답" ]
J=$(pj "{'session_id':'$SID','transcript_path':'relative.jsonl','last_assistant_message':'상대'}"); tl assistant "$J"
check "대화 기록 경로가 절대 경로가 아니면 보지 않음" [ "$(q 'lines[-1]["text"]')" = "상대" ]
ln -s "$TR" "$T/trlink.jsonl"
J=$(pj "{'session_id':'$SID','transcript_path':'$T/trlink.jsonl','last_assistant_message':'링크'}"); tl assistant "$J"
check "대화 기록이 심볼릭 링크이면 보지 않음" [ "$(q 'lines[-1]["text"]')" = "링크" ]
clean

echo "== 계획 재촉(live-surface.md R28): 이번 턴 2번째 실제 도구 호출에서 한 번"
clean; mkdir -p "$APP"
NOW=$("$REAL_PY" -I -c 'import time;print(int(time.time())-5)')
mkuser() { printf '{"v":1,"at":%s,"role":"user","text":"질문"}\n' "$NOW" > "$APP/$SID.talk.jsonl"; }
tn() { local tool=$1 id=$2; shift 2; tl post "$(mkact post "$tool" "$id" "{}" "$@")" MARU_SURFACE=1 MARU_SURFACE_MCP=1; }
tnx() { local tool=$1 id=$2 extra=$3; shift 3; tl post "$(mkact post "$tool" "$id" "{}" "$extra")" "$@"; }
nudged() { grep -q '"additionalContext":"no work-unit checklist' "$T/so"; }
mkuser
tn Bash n1; check "1번째 도구: 안 냄" [ ! -s "$T/so" ]
tn Read n2; checkall "2번째 도구: additionalContext 한 줄을 냄" nudged '&&' [ "$(wc -l < "$T/so" | tr -d ' ')" = 1 ] '&&' [ ! -s "$T/se" ]
tn Grep n3; check "같은 턴 3번째: 다시 안 냄" [ ! -s "$T/so" ]
clean; mkdir -p "$APP"; mkuser
tn Bash m1; printf '{"v":1,"op":"put","s":"main","at":%s}\n' "$((NOW * 1000 + 100))" > "$APP/$SID.surf.jsonl"
tn Read m2; check "이번 턴 서피스가 있으면 안 냄" [ ! -s "$T/so" ]
clean; mkdir -p "$APP"; mkuser
tn Bash a1; tn mcp__maru__surface_put a2; tn ToolSearch a3; tn TodoWrite a4; tn AskUserQuestion a5
check "서피스·ToolSearch·TodoWrite·AskUserQuestion 은 세지 않음" [ ! -s "$T/so" ]
tnx Read a6 "{'agent_id':'ag1'}" MARU_SURFACE=1 MARU_SURFACE_MCP=1; tnx Read a7 "{'agent_id':'ag1'}" MARU_SURFACE=1 MARU_SURFACE_MCP=1
check "하위 에이전트 안 호출은 세지 않음" [ ! -s "$T/so" ]
clean; mkdir -p "$APP"; mkuser
tnx Bash b1 "{}"; tnx Read b2 "{}"; check "MARU_SURFACE 없으면 안 냄" [ ! -s "$T/so" ]
tnx Bash b3 "{}" MARU_SURFACE=1 MARU_SURFACE_MCP=1 MARU_NO_SURFACE_MCP=1; check "MARU_NO_SURFACE_MCP=1 이면 안 냄" [ ! -s "$T/so" ]
tnx Read b4 "{}" MARU_SURFACE=1; check "서버가 안 붙은 세션(MARU_SURFACE_MCP 없음)은 안 냄" [ ! -s "$T/so" ]
clean; mkdir -p "$APP"; mkuser
tn Bash c1; tn Read c2; rm -f "$APP/$SID.act.jsonl"; printf '{"v":1,"at":%s,"role":"user","text":"다음"}\n' "$((NOW + 5))" >> "$APP/$SID.talk.jsonl"
tn Bash c3; tn Read c4; check "새 턴에서는 다시 한 번 냄" nudged
clean

echo "== 실제 data/ 에 쓰지 않음"
if [ -f "$T/stamp" ]; then
  # 열려 있는 실제 세션이 훅으로 다른 이름의 기록 파일을 쓸 수 있으므로, 이 시험이 쓰는 세션 값(sess-12345678·outside-12345 등)의 파일만 본다
  check "실제 data/ 에 이 시험의 세션 값으로 만든 파일 없음" [ -z "$(find "$REPO/data" -type f \( -name "$SID*" -o -name 'outside-12345*' -o -name 'insub-12345*' -o -name 'inroot-12345*' -o -name 'sess-*' \) -newer "$T/stamp" 2>/dev/null | head -1)" ]
fi
check "복사본 밖(임시 폴더 아래 repo 외)에 기록 파일이 없음" [ -z "$(find "$T" \( -name '*.talk.jsonl' -o -name '*.act.jsonl' \) ! -path "$R/data/*" ! -path "$T/elsewhere/*" 2>/dev/null | head -1)" ]

echo; if [ $FAIL = 0 ]; then echo "test-talk: OK ($N 항목)"; exit 0; else echo "test-talk: 실패 $FAIL / $N"; exit 1; fi
