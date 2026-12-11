#!/bin/bash
# @MX:NOTE 질문 훅(ask-hook.sh)과 maru-claude.sh 배선의 시험
# @MX:SPEC docs/specs/ask-hook.md
# 질문 훅 시험: ask-hook.sh(AskUserQuestion 을 읽기 화면에서 답하게 하는 PreToolUse 훅. 설계: docs/plans/ask-hook.md, 약속 v2)와
# maru-claude.sh 의 --settings 배선, .claude/settings.json 의 항목. 0=통과 1=실패.
# 저장소를 임시 폴더로 복사해 거기서만 돈다(실제 data/ 는 건드리지 않는다). HOME 도 임시 폴더로 강제한다.
# 진짜 claude 는 부르지 않는다(가짜 claude 가 argv 와 MARU_ASK·MARU_ASK_PUB 만 기록). 네트워크 접속 없음.
# 서명 시험은 openssl 로 임시 RSA-2048 키를 만들어 쓴다(훅 안에서는 openssl 을 부르지 않는다). openssl 이 없으면 그 묶음을 건너뛰고 알린다.
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
REAL_HOME=${HOME:-}
T=$(mktemp -d 2>/dev/null) || { echo "mktemp 실패" >&2; exit 1; }
T=$(cd "$T" && pwd -P)
case "$T" in ""|/|"$REAL_HOME"|"$REAL_HOME"/*|"$REPO"|"$REPO"/*) echo "임시 경로가 아님: $T — 종료" >&2; exit 1;; esac
[ -d "$T" ] && [ -w "$T" ] || { echo "임시 폴더 이상 — 종료" >&2; exit 1; }
BGPID=""
trap '[ -n "$BGPID" ] && kill -9 "$BGPID" 2>/dev/null; case "$T" in /*/*) rm -rf "$T";; esac' EXIT

FAIL=0; N=0
ok()   { N=$((N+1)); echo "  ok   $*"; }
bad()  { N=$((N+1)); FAIL=$((FAIL+1)); echo "  FAIL $*"; }
check() { local name=$1; shift; if "$@"; then ok "$name"; else bad "$name"; fi; }
# checkall "이름" [ 조건1 ] '&&' [ 조건2 ] …  : '&&' 로 이은 모든 조건을 각각 판정하고 하나라도 거짓이면 FAIL 로 센다(test-talk.sh 와 같다).
checkall() { local name=$1 a okk=1; shift; local cur=(); for a in "$@" "&&"; do if [ "$a" = "&&" ]; then if [ ${#cur[@]} -gt 0 ]; then "${cur[@]}" || okk=0; fi; cur=(); else cur+=("$a"); fi; done; if [ $okk = 1 ]; then ok "$name"; else bad "$name"; fi; }

find_py() {
  local d
  for d in /Library/Developer/CommandLineTools/usr/bin /opt/homebrew/bin /usr/local/bin; do
    [ -x "$d/python3" ] && "$d/python3" -c 'pass' >/dev/null 2>&1 </dev/null && { printf '%s' "$d/python3"; return 0; }
  done
  return 1
}
REAL_PY=$(find_py) || { echo "동작하는 python3 없음 — 시험 불가" >&2; exit 1; }
command -v jq >/dev/null 2>&1 || { echo "jq 없음 — 시험 불가" >&2; exit 1; }
PYDIR=$(dirname "$REAL_PY")
[ -d "$REPO/data" ] && touch "$T/stamp" && sleep 1 && touch "$T/stamp2"

# 임시 RSA 키 두 개(서명 시험용; 실제 키가 아니다). 만들지 못하면 HAVE_SSL=0 으로 서명 묶음을 건너뛴다.
SSL=""; HAVE_SSL=0
if [ -x /usr/bin/openssl ]; then SSL=/usr/bin/openssl; else SSL=$(command -v openssl 2>/dev/null || true); fi
KEY1=$T/k1.pem; KEY2=$T/k2.pem
PUB="8$(printf '0%.0s' $(seq 1 510))1"   # openssl 이 없을 때 쓰는 모양만 맞는 n(512자, 맨 앞 8, 홀수)
# 8000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001
if [ -n "$SSL" ] && "$SSL" genrsa -out "$KEY1" 2048 >/dev/null 2>&1 && "$SSL" genrsa -out "$KEY2" 2048 >/dev/null 2>&1; then
  p=$("$SSL" rsa -in "$KEY1" -noout -modulus 2>/dev/null | head -1 | sed 's/^Modulus=//' | tr 'A-F' 'a-f')
  if [ "${#p}" = 512 ]; then PUB=$p; HAVE_SSL=1; fi
fi
export TKEY=$KEY1 TKEY2=$KEY2 TSSL=$SSL

R=$T/repo; mkdir -p "$R" "$T/home" "$T/cfg" "$T/stub" "$T/out side" "$T/elsewhere"
cp -R "$REPO/scripts" "$R/scripts"
AH=$R/scripts/ask-hook.sh
[ -x "$AH" ] || { echo "ask-hook.sh 없음/실행 불가" >&2; exit 1; }
APP=$R/data/state/app
SID=sess-12345678
ID=toolu_01ABC
BASEPATH=/usr/bin:/bin

# 훅 실행: 환경을 비우고 임시 HOME 과 MARU_ASK=1, MARU_ASK_PUB 만 준다(뒤에 오는 NAME=값 이 앞의 값을 덮는다).
hk_run() { local in=$1; shift; env -i HOME="$T/home" PATH="$BASEPATH" MARU_TOOL_DIRS="$PYDIR" MARU_ASK=1 MARU_ASK_PUB="$PUB" "$@" bash "$AH" <"$in" >"$T/so" 2>"$T/se"; }
hk_bg()  { local in=$1; shift; env -i HOME="$T/home" PATH="$BASEPATH" MARU_TOOL_DIRS="$PYDIR" MARU_ASK=1 MARU_ASK_PUB="$PUB" "$@" bash "$AH" <"$in" >"$T/so" 2>"$T/se" & BGPID=$!; }
# 훅 입력과 답 파일을 만드는 파이썬 앞부분(Q: 질문 i, A: 서명한 기본 답)
#   A(order=None, key=None, _post=None, **필드): 기본 {"v":2,"id","action":"answer","answers":{첫째·둘째 질문}} 에 필드를 덮어쓰고, 그 값으로 서명(TKEY, key 로 바꿀 수 있음)한 뒤
#   _post 의 값을 서명 뒤에 덮어쓴다(None 이면 필드를 지움, 함수면 기존 값에 적용). order 는 서명 줄의 질문 순서(기본: answers 의 키 순서).
PRE='
import json, os, sys, subprocess
ID = os.environ.get("TUID", "toolu_01ABC")
QT = ["첫째 질문입니까?", "둘째 질문입니까?", "셋째 \"질문\" 입니까?", "넷째 질문입니까?"]
def Q(i, n=2, multi=False):
    return {"question": QT[i], "header": "머리" + str(i), "multiSelect": multi, "options": [{"label": "옵션%d" % j, "description": "설명 %d" % j} for j in range(n)]}
def MSG(i, action, order, answers):
    lines = ["maru-ask-v2", str(i), str(action)]
    if action == "answer":
        for k in order:
            lines.append(k.encode("utf-8").hex() + ":" + answers[k].encode("utf-8").hex())
    return "\n".join(lines).encode("utf-8")
def SIGN(i, action, order, answers, key):
    try:
        m = MSG(i, action, order, answers)
    except Exception:
        return "1"
    return subprocess.run([os.environ["TSSL"], "dgst", "-sha256", "-sign", key], input=m, capture_output=True, check=True).stdout.hex()
def A(order=None, key=None, _post=None, **kw):
    d = {"v": 2, "id": ID, "action": "answer", "answers": {QT[0]: "옵션0", QT[1]: "옵션1"}}
    d.update(kw)
    if "sig" not in d:
        ans = d["answers"]
        o = order if order is not None else (list(ans) if isinstance(ans, dict) else [])
        d["sig"] = SIGN(d["id"], d["action"], o, ans, key or os.environ["TKEY"])
    for k, v in (_post or {}).items():
        if v is None:
            d.pop(k, None)
        elif callable(v):
            d[k] = v(d.get(k))
        else:
            d[k] = v
    return d
'
mkin() { "$REAL_PY" -I -c "$PRE"'
qs = eval(sys.argv[1])
ti = {"questions": qs}
ti.update(json.loads(os.environ.get("TEXTRA", "{}")))
d = {"session_id": os.environ.get("TSID", "sess-12345678"), "transcript_path": "/x/y.jsonl", "cwd": "/w", "hook_event_name": "PreToolUse", "tool_name": os.environ.get("TOOL", "AskUserQuestion"), "tool_use_id": ID, "tool_input": ti}
sys.stdout.write(json.dumps(d, ensure_ascii=False))' "$1"; }
# 답 파일을 임시 파일에 쓰고 rename 으로 놓는다(앱과 같은 방식). 내용은 $T/ans.src 에도 남는다.
mkans() { "$REAL_PY" -I -c "$PRE"'sys.stdout.write(json.dumps(eval(sys.argv[1]), ensure_ascii=False))' "$1" > "$T/ans.src" && put_ans; }
put_ans() { cp "$T/ans.src" "$APP/.tmp-ans" && chmod 600 "$APP/.tmp-ans" && mv "$APP/.tmp-ans" "$APP/$SID.ask.ans.json"; }
araw() { printf '%s' "$1" > "$T/ans.src"; put_ans; }
abig() { mkans 'A(pad="x"*70000)'; }
asym() { mkans 'A()'; cp "$T/ans.src" "$T/elsewhere/real.json"; rm -f "$APP/$SID.ask.ans.json"; ln -s "$T/elsewhere/real.json" "$APP/$SID.ask.ans.json"; }
abin() { printf '\377\376{"v":2}' > "$T/ans.src"; put_ans; }
wait_req() { local i; for i in $(seq 1 50); do [ -f "$APP/$SID.ask.json" ] && return 0; sleep 0.1; done; return 1; }
RC=99
wait_done() { local i; for i in $(seq 1 60); do kill -0 "$BGPID" 2>/dev/null || { wait "$BGPID"; RC=$?; BGPID=""; return 0; }; sleep 0.1; done; kill -9 "$BGPID" 2>/dev/null; wait "$BGPID" 2>/dev/null; BGPID=""; RC=99; return 1; }
reset() { rm -rf "$R/data"; mkdir -p "$APP"; : > "$APP/$SID.askon"; }
only_askon() { [ -z "$(ls -A "$APP" 2>/dev/null | grep -v -e '\.askon$')" ]; }
mode_of() { stat -f %Lp "$1"; }
IN() { mkin "$1" > "$T/in.json"; }
jqe() { jq -e "$@" >/dev/null; }

check "bash -n ask-hook.sh" bash -n "$AH"
check "ask-hook.sh 실행 권한" [ -x "$AH" ]
if [ $HAVE_SSL = 1 ]; then ok "임시 RSA 키 준비(openssl, n 의 길이 512 자리)"; else echo "  건너뜀: openssl 이 없거나 키를 못 만들어 서명 묶음(정상 답·서명 위조·질문 검증 통과·겹친 훅·updatedInput)을 시험하지 못한다"; fi

# noop <이름> <입력 파일> [환경 NAME=값…]: 아무것도 출력하지 않고 0 으로 끝나고, 요청 파일이 없고, 1초 안에 끝난다
noop() {
  local name=$1 in=$2 t0 t1 rc; shift 2
  t0=$(date +%s); hk_run "$in" "$@"; rc=$?; t1=$(date +%s)
  checkall "$name: exit 0, 출력 없음, 요청·답 파일 없음, 1초 안" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ] '&&' [ ! -e "$APP/$SID.ask.json" ] '&&' [ ! -e "$APP/$SID.ask.ans.json" ] '&&' only_askon '&&' [ $((t1-t0)) -le 1 ]
}

# 모델 바꾸기 확인(PreModelSwitch, reading-view.md R46): 훅 입력을 만든다. $1 이 1 이면 캐시가 따뜻하다
mkmin() { "$REAL_PY" -I -c 'import json, sys
d = {"session_id": "sess-12345678", "transcript_path": "/x/y.jsonl", "cwd": "/w", "hook_event_name": "PreModelSwitch", "from_model": "claude-opus-5-5", "to_model": "claude-sonnet-5-5", "requested_model": "sonnet", "source": "command", "context_tokens": 182340, "prompt_cache_warm": sys.argv[1] == "1", "cache_ttl": "5m", "estimated_cache_write_usd": 1.1396, "pricing": "catalog"}
sys.stdout.write(json.dumps(d))' "$1" > "$T/in.json"; }
echo "== 바로 끝나는 경우(아무것도 출력하지 않음)"
reset; mkmin 0
noop "PreModelSwitch: 캐시가 식었으면(확인 창 없음) 관여하지 않음" "$T/in.json"
reset; mkmin 1; "$REAL_PY" -I -c 'import json, sys; d = json.load(open(sys.argv[1])); d["prompt_cache_warm"] = "true"; json.dump(d, open(sys.argv[1], "w"))' "$T/in.json"
noop "PreModelSwitch: prompt_cache_warm 이 문자열이면 관여하지 않음" "$T/in.json"
reset; mkmin 1; "$REAL_PY" -I -c 'import json, sys; d = json.load(open(sys.argv[1])); d["to_model"] = "x\ny"; json.dump(d, open(sys.argv[1], "w"))' "$T/in.json"
noop "PreModelSwitch: 모델 id 에 줄바꿈이 있으면 관여하지 않음" "$T/in.json"
reset; IN '[Q(0)]'
noop "MARU_ASK=0" "$T/in.json" MARU_ASK=0
noop "MARU_ASK 가 빈 값" "$T/in.json" MARU_ASK=
t0=$(date +%s); env -i HOME="$T/home" PATH="$BASEPATH" MARU_TOOL_DIRS="$PYDIR" MARU_ASK_PUB="$PUB" bash "$AH" <"$T/in.json" >"$T/so" 2>"$T/se"; rc=$?
checkall "MARU_ASK 환경변수 없음: exit 0, 출력 없음, 요청 없음" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -e "$APP/$SID.ask.json" ]
noop "MARU_NO_ASK=1" "$T/in.json" MARU_NO_ASK=1
noop "AGENT_REFLECTING=1" "$T/in.json" AGENT_REFLECTING=1
reset; rm -f "$APP/$SID.askon"; noop "askon 없음" "$T/in.json"
reset; touch -t 200001010000 "$APP/$SID.askon"; noop "askon 낡음" "$T/in.json"
reset; touch -t 203001010000 "$APP/$SID.askon"; noop "askon mtime 이 먼 미래" "$T/in.json"
reset; rm -f "$APP/$SID.askon"; : > "$T/elsewhere/on"; ln -s "$T/elsewhere/on" "$APP/$SID.askon"; noop "askon 이 심볼릭 링크" "$T/in.json"
reset; rm -f "$APP/$SID.askon"; mkdir "$APP/$SID.askon"; noop "askon 이 폴더" "$T/in.json"
reset; rm -f "$APP/$SID.askon"; : > "$APP/other-12345678.askon"; noop "다른 세션의 askon 만 있음" "$T/in.json"
reset; TOOL=Bash IN '[Q(0)]'; noop "다른 도구 이름(Bash)" "$T/in.json"
reset; TOOL=askuserquestion IN '[Q(0)]'; noop "도구 이름 대소문자 다름" "$T/in.json"
for bs in short "../escape-12345" "has_underscore1" "a b c d e f g h" ""; do
  reset; TSID="$bs" IN '[Q(0)]'; noop "잘못된 session_id($bs)" "$T/in.json"
done
reset; TSID=$(printf 'x%.0s' $(seq 1 65)) IN '[Q(0)]'; noop "session_id 65자" "$T/in.json"
reset; TUID="a b" IN '[Q(0)]'; noop "잘못된 tool_use_id(공백)" "$T/in.json"
reset; TUID="../x" IN '[Q(0)]'; noop "잘못된 tool_use_id(경로)" "$T/in.json"
reset; TUID="" IN '[Q(0)]'; noop "빈 tool_use_id" "$T/in.json"
reset; TUID=$(printf 'x%.0s' $(seq 1 81)) IN '[Q(0)]'; noop "tool_use_id 81자" "$T/in.json"
reset
bq() { IN "$2"; noop "질문 형식 오류: $1" "$T/in.json"; }
bq "질문 0개" '[]'
bq "질문 5개" '[Q(0),Q(1),Q(2),Q(3),Q(0)]'
bq "배열이 아님" '"질문"'
bq "질문 항목이 딕셔너리가 아님" '["a"]'
bq "question 이 빈 글" '[dict(Q(0),question="")]'
bq "question 2001자" '[dict(Q(0),question="가"*2001)]'
bq "question 이 이모지 2001개" '[dict(Q(0),question="\U0001F600"*2001)]'
bq "question 이 문자열이 아님" '[dict(Q(0),question=5)]'
bq "question 없음" '[{"options":Q(0)["options"]}]'
bq "question 이 공백뿐" '[dict(Q(0),question=" \n\t ")]'
bq "question 에 캐리지 리턴" '[dict(Q(0),question="가\r나")]'
bq "question 에 U+202E" '[dict(Q(0),question="가‮나")]'
bq "question 에 U+2028" '[dict(Q(0),question="가 나")]'
bq "question 에 NUL" '[dict(Q(0),question="가\u0000나")]'
bq "question 에 짝 없는 서로게이트" '[dict(Q(0),question="가\ud800나")]'
bq "header 41자" '[dict(Q(0),header="가"*41)]'
bq "header 가 문자열이 아님" '[dict(Q(0),header=5)]'
bq "header 에 줄바꿈" '[dict(Q(0),header="가\n나")]'
bq "multiSelect 가 문자열" '[dict(Q(0),multiSelect="true")]'
bq "multiSelect 가 null" '[dict(Q(0),multiSelect=None)]'
bq "options 1개" '[Q(0,1)]'
bq "options 5개" '[Q(0,5)]'
bq "options 없음" '[{"question":"x?"}]'
bq "options 항목이 딕셔너리가 아님" '[dict(Q(0),options=["a","b"])]'
bq "label 이 빈 글" '[dict(Q(0),options=[{"label":""},{"label":"b"}])]'
bq "label 201자" '[dict(Q(0),options=[{"label":"가"*201},{"label":"b"}])]'
bq "label 이 문자열이 아님" '[dict(Q(0),options=[{"label":3},{"label":"b"}])]'
bq "label 에 줄바꿈" '[dict(Q(0),options=[{"label":"a\nb"},{"label":"b"}])]'
bq "label 에 탭" '[dict(Q(0),options=[{"label":"a\tb"},{"label":"b"}])]'
bq "label 이 공백뿐" '[dict(Q(0),options=[{"label":"  "},{"label":"b"}])]'
bq "label 에 RLO" '[dict(Q(0),options=[{"label":"a‮b"},{"label":"b"}])]'
bq "같은 label 이 둘" '[dict(Q(0),options=[{"label":"a"},{"label":"a"}])]'
bq "description 501자" '[dict(Q(0),options=[{"label":"a","description":"가"*501},{"label":"b"}])]'
bq "description 에 캐리지 리턴" '[dict(Q(0),options=[{"label":"a","description":"가\r나"},{"label":"b"}])]'
bq "description 이 문자열이 아님" '[dict(Q(0),options=[{"label":"a","description":5},{"label":"b"}])]'
bq "같은 question 글이 둘" '[Q(0),Q(0)]'
bq "요청 파일이 64KB 를 넘음" '[dict(Q(i), question="\U0001F600"*1990+"ab%d"%i, options=[{"label":"\U0001F600"*190+str(j),"description":"\U0001F600"*500} for j in range(4)]) for i in range(4)]'
printf '이것은 JSON 이 아니다' > "$T/in.json"; noop "JSON 아님" "$T/in.json"
: > "$T/in.json"; noop "빈 입력" "$T/in.json"
printf '[]' > "$T/in.json"; noop "JSON 이 객체가 아님" "$T/in.json"
printf '{"session_id":"sess-12345678","tool_name":"AskUserQuestion","tool_use_id":"toolu_01ABC","tool_input":"x"}' > "$T/in.json"; noop "tool_input 이 객체가 아님" "$T/in.json"
printf '{"session_id":"sess-12345678","tool_name":"AskUserQuestion","tool_use_id":"toolu_01ABC"}' > "$T/in.json"; noop "tool_input 없음" "$T/in.json"
"$REAL_PY" -I -c 'import sys;sys.stdout.write("{\"pad\":\""+"x"*1100000+"\"}")' > "$T/in.json"; noop "입력이 1MB 를 넘음" "$T/in.json"

echo "== MARU_ASK_PUB 가 없거나 틀리면 요청을 쓰기 전에 끝남"
reset; IN '[Q(0)]'
noop "MARU_ASK_PUB 없음(빈 값)" "$T/in.json" MARU_ASK_PUB=
t0=$(date +%s); env -i HOME="$T/home" PATH="$BASEPATH" MARU_TOOL_DIRS="$PYDIR" MARU_ASK=1 bash "$AH" <"$T/in.json" >"$T/so" 2>"$T/se"; rc=$?; t1=$(date +%s)
checkall "MARU_ASK_PUB 환경변수 자체가 없음: exit 0, 출력 없음, 요청 없음, 1초 안" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ] '&&' [ ! -e "$APP/$SID.ask.json" ] '&&' [ $((t1-t0)) -le 1 ]
noop "MARU_ASK_PUB 가 짧음(511자)" "$T/in.json" MARU_ASK_PUB="${PUB:1}"
noop "MARU_ASK_PUB 가 김(513자)" "$T/in.json" MARU_ASK_PUB="${PUB}0"
noop "MARU_ASK_PUB 가 16진수가 아님" "$T/in.json" MARU_ASK_PUB="${PUB:0:511}g"
noop "MARU_ASK_PUB 가 대문자" "$T/in.json" MARU_ASK_PUB="$(printf '%s' "$PUB" | tr 'a-f' 'A-F')A"
noop "MARU_ASK_PUB 의 맨 앞 니블이 8 미만(2047비트)" "$T/in.json" MARU_ASK_PUB="7${PUB:1}"
noop "MARU_ASK_PUB 가 짝수" "$T/in.json" MARU_ASK_PUB="${PUB:0:511}0"
noop "MARU_ASK_PUB 앞뒤에 공백" "$T/in.json" MARU_ASK_PUB=" ${PUB:1}"

# run_ok <이름> <질문 식> <답 식> <기다리는 한도 환경값>
run_ok() {
  local name=$1 qx=$2 ax=$3 w=${4:-20} rc
  reset; IN "$qx"; jq -c .tool_input.questions "$T/in.json" > "$T/qs.json"
  hk_bg "$T/in.json" MARU_ASK_WAIT="$w"
  if ! wait_req; then bad "$name: 요청 파일이 안 생김"; kill -9 "$BGPID" 2>/dev/null; BGPID=""; return; fi
  checkall "$name: 요청 파일 모드 600, 일반 파일, 임시 파일 없음" [ "$(mode_of "$APP/$SID.ask.json")" = 600 ] '&&' [ -f "$APP/$SID.ask.json" ] '&&' [ ! -L "$APP/$SID.ask.json" ] '&&' [ -z "$(ls -A "$APP" | grep -e 'tmp')" ]
  check "$name: 요청 내용(v 2, id, pid, at, until, questions 순서와 값)" "$REAL_PY" -I -c '
import json, sys, time
r = json.load(open(sys.argv[1], encoding="utf-8")); q = json.load(open(sys.argv[2], encoding="utf-8"))
assert list(r) == ["v", "id", "pid", "at", "until", "questions"], list(r)
assert r["v"] == 2 and r["id"] == "toolu_01ABC", r
assert type(r["pid"]) is int and r["pid"] == int(sys.argv[4]), (r["pid"], sys.argv[4])
assert type(r["at"]) is int and abs(r["at"] - time.time()) <= 10, r["at"]
assert type(r["until"]) is int and r["until"] - r["at"] == int(sys.argv[3]), (r["at"], r["until"])
assert r["questions"] == q
' "$APP/$SID.ask.json" "$T/qs.json" "$w" "$BGPID"
  check "$name: 요청의 pid 는 살아 있는 훅 프로세스" sh -c 'kill -0 "$1" && ps -p "$1" -o command= | grep -qi python' _ "$BGPID"
  [ "$(jq -c . "$APP/$SID.ask.json" | wc -l | tr -d ' ')" = 1 ] || bad "$name: 요청 파일이 한 줄이 아님"
  mkans "$ax"
  if ! wait_done; then bad "$name: 답을 쓴 뒤에도 훅이 안 끝남"; return; fi
  rc=$RC
  checkall "$name: exit 0, 표준오류 없음, 출력이 한 줄" [ $rc = 0 ] '&&' [ ! -s "$T/se" ] '&&' [ "$(wc -l < "$T/so" | tr -d ' ')" = 1 ]
  check "$name: 출력 JSON 형식(allow, 원본 questions 그대로, answers 가 준 값과 같음)" jqe --slurpfile q "$T/qs.json" --slurpfile a "$T/ans.src" '
    (keys == ["hookSpecificOutput"]) and
    (.hookSpecificOutput | keys) == ["hookEventName","permissionDecision","updatedInput"] and
    .hookSpecificOutput.hookEventName == "PreToolUse" and
    .hookSpecificOutput.permissionDecision == "allow" and
    (.hookSpecificOutput.updatedInput | keys) == ["answers","questions"] and
    .hookSpecificOutput.updatedInput.questions == $q[0] and
    .hookSpecificOutput.updatedInput.answers == $a[0].answers' "$T/so"
  checkall "$name: 요청·답 파일이 지워짐(askon 은 그대로)" [ ! -e "$APP/$SID.ask.json" ] '&&' [ ! -e "$APP/$SID.ask.ans.json" ] '&&' only_askon '&&' [ -f "$APP/$SID.askon" ]
}

# run_bad <이름> <답 쓰는 함수> [인자…]
quiet_done() { checkall "$1: exit 0, 출력 없음, 요청·답 파일 없음" [ $RC = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ] '&&' [ ! -e "$APP/$SID.ask.json" ] '&&' [ ! -e "$APP/$SID.ask.ans.json" ] '&&' only_askon; }
run_bad() {
  local name=$1 fn=$2; shift 2
  reset; IN '[Q(0),Q(1,3)]'; hk_bg "$T/in.json" MARU_ASK_WAIT=20
  if ! wait_req; then bad "$name: 요청 파일이 안 생김"; kill -9 "$BGPID" 2>/dev/null; BGPID=""; return; fi
  "$fn" "$@"
  if ! wait_done; then bad "$name: 훅이 안 끝남(무효 답에 곧바로 물러나야 함)"; return; fi
  quiet_done "$name"
}

# model_run <이름> <고를 선택지 글 | chat> <기대 결정 allow|deny>
model_run() {
  local name=$1 pick=$2 want=$3 rid qt
  reset; mkmin 1; hk_bg "$T/in.json" MARU_ASK_WAIT=20
  if ! wait_req; then bad "$name: 요청 파일이 안 생김"; kill -9 "$BGPID" 2>/dev/null; BGPID=""; return; fi
  rid=$(jq -r .id "$APP/$SID.ask.json"); qt=$(jq -r '.questions[0].question' "$APP/$SID.ask.json")
  check "$name: 요청(id model-16진수, 질문 하나, 선택지 바꾸기·취소, 질문에 두 모델과 토큰·비용)" jqe '(.id | test("^model-[0-9a-f]{16}$")) and (.questions | length) == 1 and ([.questions[0].options[].label] == ["바꾸기","취소"]) and (.questions[0].question | test("claude-opus-5-5") and test("claude-sonnet-5-5") and test("182k") and test("1\\.14"))' "$APP/$SID.ask.json"
  if [ "$pick" = chat ]; then TUID=$rid mkans 'A(action="chat", answers={})'
  else TUID=$rid TQ=$qt TL=$pick mkans 'A(answers={os.environ["TQ"]: os.environ["TL"]})'; fi
  if ! wait_done; then bad "$name: 답을 쓴 뒤에도 훅이 안 끝남"; return; fi
  check "$name: 결정 $want(hookEventName PreModelSwitch)" jqe --arg w "$want" '.hookSpecificOutput.hookEventName == "PreModelSwitch" and .hookSpecificOutput.permissionDecision == $w and ((.hookSpecificOutput | has("updatedInput")) | not)' "$T/so"
  checkall "$name: 요청·답 파일이 지워짐" [ ! -e "$APP/$SID.ask.json" ] '&&' [ ! -e "$APP/$SID.ask.ans.json" ] '&&' only_askon
}
signed_tests() {
echo "== 모델 바꾸기 확인을 앱 카드로 받음(PreModelSwitch)"
model_run "바꾸기" "바꾸기" allow
model_run "취소" "취소" deny
model_run "더 대화하기" chat deny
reset; printf '{"name":"t","lang":"en","calendar":false,"createdAt":"2026-12-01T00:00:00Z"}' > "$R/data/profile.json"; mkmin 1; hk_bg "$T/in.json" MARU_ASK_WAIT=3
if wait_req; then check "영어 프로필: 질문·선택지가 영어" jqe '([.questions[0].options[].label] == ["Switch","Cancel"]) and .questions[0].header == "Switch model" and (.questions[0].question | startswith("Switch the model from claude-opus-5-5 to claude-sonnet-5-5?"))' "$APP/$SID.ask.json"; else bad "영어 프로필: 요청 파일이 안 생김"; fi
wait_done; check "답 없이 시간이 지나면 출력 없음" [ ! -s "$T/so" ]
rm -f "$R/data/profile.json"

echo "== 정상: 서명한 답을 넘김"
run_ok "한 개 고르기" '[Q(0)]' 'A(answers={QT[0]:"옵션1"})'
run_ok "여러 개 고르기(', ' 로 이은 값)" '[Q(0,4,True)]' 'A(answers={QT[0]:"옵션0, 옵션2"})'
run_ok "직접 입력(한글·공백·따옴표·역슬래시·이모지·중괄호)" '[Q(0)]' 'A(answers={QT[0]:"저는 \"그냥\" 이렇게  할래요 \\ 역슬래시 {x:1} \U0001F600 \x27작은\x27"})'
run_ok "질문 4개" '[Q(0),Q(1,3,True),Q(2,4),Q(3)]' 'A(answers={QT[0]:"옵션0",QT[1]:"옵션0, 옵션1",QT[2]:"직접 쓴 답",QT[3]:"옵션1"})'
run_ok "값 2000자(경계)" '[Q(0)]' 'A(answers={QT[0]:"가"*2000})'
run_ok "값 1자(경계)" '[Q(0)]' 'A(answers={QT[0]:"a"})'
run_ok "질문 글에 따옴표가 든 질문(셋째)" '[Q(2)]' 'A(answers={QT[2]:"옵션0"})'
run_ok "표준 위치에 없는 option 라벨 값도 통과(직접 입력)" '[Q(0)]' 'A(answers={QT[0]:"목록에 없는 값"})'
run_ok "답 파일에 모르는 필드가 있어도 통과(answers 는 정확)" '[Q(0)]' 'A(note="x", answers={QT[0]:"옵션0"})'

echo "== 질문 검증을 통과하는 모양(요청 파일에 그대로 있음)"
run_ok "question 에 줄바꿈·탭" '[dict(Q(0),question="줄\n바꿈\t탭")]' 'A(answers={"줄\n바꿈\t탭":"옵션0"})'
run_ok "description 에 줄바꿈·탭" '[dict(Q(0),options=[{"label":"a","description":"설명\n둘째 줄\t탭"},{"label":"b"}])]' 'A(answers={QT[0]:"a"})'
run_ok "multiSelect 없음" '[{"question":QT[0],"header":"머리","options":Q(0)["options"]}]' 'A(answers={QT[0]:"옵션0"})'
run_ok "description 이 null" '[dict(Q(0),options=[{"label":"a","description":None},{"label":"b"}])]' 'A(answers={QT[0]:"a"})'
run_ok "header 가 null·없음" '[dict(Q(0),header=None),{"question":QT[1],"options":Q(1)["options"]}]' 'A(answers={QT[0]:"옵션0",QT[1]:"옵션1"})'
run_ok "header 40자·description 500자·label 200자(경계)" '[dict(Q(0),header="가"*40,options=[{"label":"가"*200,"description":"나"*500},{"label":"b"}])]' 'A(answers={QT[0]:"b"})'
run_ok "이모지 2000개 질문(코드 포인트 기준)" '[dict(Q(0),question="\U0001F600"*2000)]' 'A(answers={"\U0001F600"*2000:"옵션0"})'

echo "== updatedInput 은 받은 tool_input 의 다른 필드를 보존"
reset; TEXTRA='{"metadata":{"source":"x"},"note":[1,{"k":"가"}]}' IN '[Q(0)]'; jq -c .tool_input.questions "$T/in.json" > "$T/qs.json"
hk_bg "$T/in.json" MARU_ASK_WAIT=20; wait_req; mkans 'A(answers={QT[0]:"옵션1"})'; wait_done
check "metadata·note 필드가 그대로 있고 answers 가 더해짐" jqe --slurpfile q "$T/qs.json" '
  (.hookSpecificOutput.updatedInput | keys) == ["answers","metadata","note","questions"] and
  .hookSpecificOutput.updatedInput.metadata == {"source":"x"} and
  .hookSpecificOutput.updatedInput.note == [1,{"k":"가"}] and
  .hookSpecificOutput.updatedInput.questions == $q[0] and
  .hookSpecificOutput.updatedInput.answers == {"첫째 질문입니까?":"옵션1"}' "$T/so"

echo "== 돌려주는 JSON 의 questions 는 훅이 받은 원본"
# 답 파일에는 questions 가 있어도 쓰지 않는다. 원본에 없는 필드(description, 추가 키)도 그대로 돌아온다.
reset; IN '[dict(Q(0),extra={"k":[1,2,{"z":"가"}]})]'; jq -c .tool_input.questions "$T/in.json" > "$T/qs.json"
hk_bg "$T/in.json" MARU_ASK_WAIT=20; wait_req
mkans 'A(questions=[{"question":"바꿔치기","options":[]}], answers={QT[0]:"옵션0"})'; wait_done
check "답 파일의 questions 는 무시하고 원본(추가 필드 포함)을 돌려줌" jqe --slurpfile q "$T/qs.json" '.hookSpecificOutput.updatedInput.questions == $q[0]' "$T/so"

echo "== 답이 chat(더 대화하기)이면 서명이 맞을 때만 deny"
reset; IN '[Q(0),Q(1)]'; hk_bg "$T/in.json" MARU_ASK_WAIT=20; wait_req; mkans 'A(action="chat", answers={})'
wait_done || bad "chat: 훅이 안 끝남"
check "chat: deny 와 이유 한 줄, updatedInput 없음" jqe '.hookSpecificOutput.hookEventName == "PreToolUse" and .hookSpecificOutput.permissionDecision == "deny" and (.hookSpecificOutput.permissionDecisionReason | test("did not answer")) and (.hookSpecificOutput | has("updatedInput") | not)' "$T/so"
checkall "chat: exit 0, 요청·답 파일 없음" [ $RC = 0 ] '&&' [ ! -e "$APP/$SID.ask.json" ] '&&' [ ! -e "$APP/$SID.ask.ans.json" ] '&&' only_askon
run_bad "chat: 서명 없음" mkans 'A(action="chat", answers={}, _post={"sig":None})'
run_bad "chat: 다른 키로 서명" mkans 'A(action="chat", answers={}, key=os.environ["TKEY2"])'
run_bad "chat: terminal 로 서명하고 chat 으로 제출" mkans 'A(action="terminal", answers={}, _post={"action":"chat"})'
run_bad "chat: answer 로 서명하고 chat 으로 제출" mkans 'A(_post={"action":"chat"})'
run_bad "chat 으로 서명하고 answer 로 제출" mkans 'A(action="chat", answers={}, _post={"action":"answer","answers":{QT[0]:"옵션0",QT[1]:"옵션1"}})'
run_bad "chat: 다른 id 로 서명" mkans 'A(action="chat", answers={}, id="toolu_other", _post={"id":ID})'

echo "== 답이 terminal 이면 출력 없음"
reset; IN '[Q(0),Q(1)]'; hk_bg "$T/in.json" MARU_ASK_WAIT=20; wait_req; mkans 'A(action="terminal")'
wait_done || bad "terminal: 훅이 안 끝남"; quiet_done "action terminal"
reset; IN '[Q(0),Q(1)]'; hk_bg "$T/in.json" MARU_ASK_WAIT=20; wait_req; mkans 'A(action="terminal", answers={})'
wait_done || bad "terminal2: 훅이 안 끝남"; quiet_done "action terminal(answers 비어 있음)"

echo "== 서명 검증: 올바르지 않은 서명은 출력 없음(터미널로)"
run_bad "서명 없음" mkans 'A(_post={"sig":None})'
run_bad "다른 키로 서명" mkans 'A(key=os.environ["TKEY2"])'
run_bad "값 한 글자 바꿈" mkans 'A(_post={"answers":{QT[0]:"옵션0",QT[1]:"옵션2"}})'
run_bad "질문 순서를 바꿔 서명" mkans 'A(order=[QT[1],QT[0]])'
run_bad "action 을 바꿈(terminal 로 서명, answer 로 제출)" mkans 'A(action="terminal", _post={"action":"answer","answers":{QT[0]:"옵션0",QT[1]:"옵션1"}})'
run_bad "id 를 바꿈(다른 id 로 서명, 요청 id 로 제출)" mkans 'A(id="toolu_OTHER2", _post={"id":ID})'
run_bad "sig 가 n 보다 큼(ff…)" mkans 'A(sig="f"*512)'
run_bad "sig 가 0" mkans 'A(sig="0")'
run_bad "sig 가 16진수가 아님" mkans 'A(sig="xyz"+"0"*20)'
run_bad "sig 가 대문자" mkans 'A(_post={"sig":lambda s:s.upper()})'
run_bad "sig 가 숫자" mkans 'A(sig=5)'
run_bad "sig 가 빈 글" mkans 'A(sig="")'
run_bad "sig 뒤에 글자를 덧붙임" mkans 'A(_post={"sig":lambda s:s+"00"})'

echo "== 답 검증 실패: 출력 없음"
run_bad "id 다름" mkans 'A(id="toolu_OTHER")'
run_bad "id 가 숫자" mkans 'A(id=5)'
run_bad "id 없음" mkans '{k: v for k, v in A().items() if k != "id"}'
run_bad "질문 하나 빠짐" mkans 'A(answers={QT[0]:"옵션0"})'
run_bad "answers 가 빈 객체" mkans 'A(answers={})'
run_bad "남는 키" mkans 'A(answers={QT[0]:"a",QT[1]:"b",QT[2]:"c"})'
run_bad "질문 글과 다른 키" mkans 'A(answers={QT[0]:"a","엉뚱한 질문":"b"})'
run_bad "answers 가 배열" mkans 'A(answers=["a","b"])'
run_bad "answers 없음" mkans '{k: v for k, v in A().items() if k != "answers"}'
run_bad "빈 값" mkans 'A(answers={QT[0]:"a",QT[1]:""})'
run_bad "값 2001자" mkans 'A(answers={QT[0]:"a",QT[1]:"가"*2001})'
run_bad "값에 줄바꿈" mkans 'A(answers={QT[0]:"a\nb",QT[1]:"b"})'
run_bad "값에 탭" mkans 'A(answers={QT[0]:"a\tb",QT[1]:"b"})'
run_bad "값에 캐리지 리턴" mkans 'A(answers={QT[0]:"a\rb",QT[1]:"b"})'
run_bad "값에 NUL" mkans 'A(answers={QT[0]:"a\u0000b",QT[1]:"b"})'
run_bad "값에 ESC" mkans 'A(answers={QT[0]:"a\u001bb",QT[1]:"b"})'
run_bad "값에 DEL" mkans 'A(answers={QT[0]:"a\u007fb",QT[1]:"b"})'
run_bad "값에 C1 제어 문자" mkans 'A(answers={QT[0]:"a\u0085b",QT[1]:"b"})'
run_bad "값에 방향 전환 문자(RLO)" mkans 'A(answers={QT[0]:"a‮b",QT[1]:"b"})'
run_bad "값에 방향 격리 문자(RLI)" mkans 'A(answers={QT[0]:"a⁧b",QT[1]:"b"})'
run_bad "값에 LRM" mkans 'A(answers={QT[0]:"a‎b",QT[1]:"b"})'
run_bad "값이 숫자" mkans 'A(answers={QT[0]:5,QT[1]:"b"})'
run_bad "값이 배열" mkans 'A(answers={QT[0]:["a"],QT[1]:"b"})'
run_bad "값이 null" mkans 'A(answers={QT[0]:None,QT[1]:"b"})'
run_bad "v 가 1(옛 약속)" mkans 'A(v=1)'
run_bad "v 가 true" mkans 'A(v=True)'
run_bad "v 가 문자열" mkans 'A(v="2")'
run_bad "v 없음" mkans '{k: v for k, v in A().items() if k != "v"}'
run_bad "action 이 모르는 값" mkans 'A(action="skip")'
run_bad "action 없음" mkans '{k: v for k, v in A().items() if k != "action"}'
run_bad "JSON 아님" araw 'JSON 이 아닙니다'
run_bad "빈 파일" araw ''
run_bad "JSON 이 배열" araw '[]'
run_bad "UTF-8 이 아님" abin
run_bad "64KB 초과" abig
run_bad "심볼릭 링크(대상은 올바른 답)" asym
check "심볼릭 링크 대상 파일은 그대로 남음" [ -f "$T/elsewhere/real.json" ]
check "심볼릭 링크 자리는 훅이 정리함(링크가 남지 않음)" [ ! -e "$APP/$SID.ask.ans.json" ]
reset; IN '[Q(0),Q(1,3)]'; hk_bg "$T/in.json" MARU_ASK_WAIT=20; wait_req
mkdir "$APP/$SID.ask.ans.json"; wait_done || bad "답 자리가 폴더: 훅이 안 끝남"
checkall "답 파일 자리가 폴더: 출력 없음, 끝남(폴더는 건드리지 않음)" [ $RC = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ -d "$APP/$SID.ask.ans.json" ]

echo "== 64KB 경계"
# 64KB 이하의 큰 답 파일은 통과한다(공백 채우기). 정확히 65536 바이트는 통과, 65537 은 거부.
big_ok() {
  local pad=$1 name=$2
  reset; IN '[Q(0)]'; hk_bg "$T/in.json" MARU_ASK_WAIT=20; wait_req
  "$REAL_PY" -I -c "$PRE"'
base = json.dumps(A(answers={QT[0]: "옵션0"}), ensure_ascii=False).encode("utf-8")
n = int(sys.argv[1]) - len(base)
sys.stdout.buffer.write(base + b" " * n)' "$pad" > "$T/ans.src"; put_ans
  wait_done || { bad "$name: 훅이 안 끝남"; return; }
  if [ "$3" = pass ]; then check "$name: 통과" jqe '.hookSpecificOutput.permissionDecision == "allow"' "$T/so"; else check "$name: 거부(출력 없음)" [ ! -s "$T/so" ]; fi
}
big_ok 65536 "답 파일 65536바이트" pass
big_ok 65537 "답 파일 65537바이트" fail

echo "== 낡은 파일 정리"
reset; IN '[Q(0)]'
printf '{"v":1,"id":"old"}' > "$APP/$SID.ask.json"
"$REAL_PY" -I -c "$PRE"'sys.stdout.write(json.dumps(A(answers={QT[0]: "낡은 답"})))' > "$APP/$SID.ask.ans.json"
hk_bg "$T/in.json" MARU_ASK_WAIT=20
for i in $(seq 1 50); do [ "$(jq -r .id "$APP/$SID.ask.json" 2>/dev/null)" = "$ID" ] && break; sleep 0.1; done
sleep 1
check "낡은 답 파일(같은 id 라도)은 지워지고 훅은 계속 기다림" kill -0 "$BGPID"
check "낡은 요청이 새 요청으로 바뀜(id)" [ "$(jq -r .id "$APP/$SID.ask.json")" = "$ID" ]
mkans 'A(answers={QT[0]:"새 답"})'; wait_done
check "새 답이 나옴(낡은 답이 아님)" [ "$(jq -r '.hookSpecificOutput.updatedInput.answers[]' "$T/so")" = "새 답" ]
reset; IN '[Q(0)]'
printf '{"v":2,"id":"old","pid":999999,"at":1,"until":%d,"questions":[]}' $(( $(date +%s) + 300 )) > "$APP/$SID.ask.json"
hk_bg "$T/in.json" MARU_ASK_WAIT=20
for i in $(seq 1 50); do [ "$(jq -r .id "$APP/$SID.ask.json" 2>/dev/null)" = "$ID" ] && break; sleep 0.1; done
check "죽은 pid 의 요청(until 은 안 지남)은 낡은 것: 지우고 새 요청을 씀" [ "$(jq -r .id "$APP/$SID.ask.json")" = "$ID" ]
mkans 'A(action="terminal")'; wait_done
reset; IN '[Q(0)]'
printf '{"v":2,"id":"old","pid":%d,"at":1,"until":%d,"questions":[]}' $$ $(( $(date +%s) - 5 )) > "$APP/$SID.ask.json"
hk_bg "$T/in.json" MARU_ASK_WAIT=20
for i in $(seq 1 50); do [ "$(jq -r .id "$APP/$SID.ask.json" 2>/dev/null)" = "$ID" ] && break; sleep 0.1; done
check "pid 는 살아 있어도 until 이 지난 요청은 낡은 것" [ "$(jq -r .id "$APP/$SID.ask.json")" = "$ID" ]
mkans 'A(action="terminal")'; wait_done
reset; : > "$APP/other-12345678.ask.json"; : > "$APP/other-12345678.ask.ans.json"; : > "$APP/other-12345678.talk.jsonl"; IN '[Q(0)]'
hk_bg "$T/in.json" MARU_ASK_WAIT=20; wait_req; mkans 'A(action="terminal")'; wait_done
check "다른 세션의 파일은 건드리지 않음" [ -e "$APP/other-12345678.ask.json" ] && [ -e "$APP/other-12345678.ask.ans.json" ] && [ -e "$APP/other-12345678.talk.jsonl" ]

echo "== 같은 세션 id 로 훅이 겹침"
reset; IN '[Q(0)]'; hk_bg "$T/in.json" MARU_ASK_WAIT=30; wait_req
ino1=$(stat -f %i "$APP/$SID.ask.json"); cp "$APP/$SID.ask.json" "$T/req1.json"
TUID=toolu_SECOND IN '[Q(1)]'
t0=$(date +%s); env -i HOME="$T/home" PATH="$BASEPATH" MARU_TOOL_DIRS="$PYDIR" MARU_ASK=1 MARU_ASK_PUB="$PUB" MARU_ASK_WAIT=30 bash "$AH" <"$T/in.json" >"$T/so2" 2>"$T/se2"; rc2=$?; t1=$(date +%s)
checkall "둘째 훅: 즉시(1초 안) 0 으로 끝남, 출력 없음" [ $rc2 = 0 ] '&&' [ ! -s "$T/so2" ] '&&' [ ! -s "$T/se2" ] '&&' [ $((t1-t0)) -le 1 ]
checkall "첫째의 요청 파일이 그대로 남음(같은 inode·같은 내용), 첫째는 계속 기다림" [ -f "$APP/$SID.ask.json" ] '&&' [ "$(stat -f %i "$APP/$SID.ask.json")" = "$ino1" ] '&&' cmp -s "$T/req1.json" "$APP/$SID.ask.json" '&&' kill -0 "$BGPID"
mkans 'A(answers={QT[0]:"옵션1"})'; wait_done
checkall "첫째에 답하면 정상 처리(allow, 요청·답 파일 지워짐)" jqe '.hookSpecificOutput.permissionDecision == "allow" and .hookSpecificOutput.updatedInput.answers["첫째 질문입니까?"] == "옵션1"' "$T/so" '&&' [ ! -e "$APP/$SID.ask.json" ] '&&' [ ! -e "$APP/$SID.ask.ans.json" ]

echo "== 남의 파일은 이름만으로 지우지 않음"
reset; IN '[Q(0)]'; hk_bg "$T/in.json" MARU_ASK_WAIT=20; wait_req
rm -f "$APP/$SID.ask.json"; printf '{"v":2,"id":"other","pid":1,"at":1,"until":1,"questions":[]}' > "$APP/$SID.ask.json"
mkans 'A(action="terminal")'; wait_done
checkall "내 요청 파일이 다른 파일로 바뀌었으면 지우지 않음" [ $RC = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ "$(jq -r .id "$APP/$SID.ask.json")" = other ]
reset; IN '[Q(0)]'; hk_bg "$T/in.json" MARU_ASK_WAIT=1; wait_req
mkans 'A(id="toolu_ELSE", action="terminal")'; wait_done
checkall "다른 id 의 답도 읽어 본 파일이므로 지움(요청도 지움)" [ $RC = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -e "$APP/$SID.ask.json" ] '&&' [ ! -e "$APP/$SID.ask.ans.json" ]

echo "== 기다리는 한도"
reset; IN '[Q(0)]'; t0=$(date +%s); hk_bg "$T/in.json" MARU_ASK_WAIT=1; wait_done; t1=$(date +%s)
checkall "MARU_ASK_WAIT=1 초과: exit 0, 출력 없음, 3초 안에 끝남, 요청 파일 지워짐" [ $RC = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ] '&&' [ $((t1-t0)) -le 3 ] '&&' [ ! -e "$APP/$SID.ask.json" ] '&&' only_askon
# 한도 값 검사: 안 주면 540, 범위 밖·숫자 아님이면 540, 범위 안이면 그 값
lim() {
  local name=$1 want=$2; shift 2
  reset; IN '[Q(0)]'; hk_bg "$T/in.json" "$@"
  if wait_req; then check "$name: until - at = $want" [ "$(jq -r '.until - .at' "$APP/$SID.ask.json")" = "$want" ]; else bad "$name: 요청 파일이 안 생김"; fi
  mkans 'A(action="terminal")'; wait_done
}
lim "MARU_ASK_WAIT 없음" 540
lim "MARU_ASK_WAIT=0" 540 MARU_ASK_WAIT=0
lim "MARU_ASK_WAIT=571" 540 MARU_ASK_WAIT=571
lim "MARU_ASK_WAIT=abc" 540 MARU_ASK_WAIT=abc
lim "MARU_ASK_WAIT=-5" 540 MARU_ASK_WAIT=-5
lim "MARU_ASK_WAIT=1.5" 540 MARU_ASK_WAIT=1.5
lim "MARU_ASK_WAIT=570" 570 MARU_ASK_WAIT=570
lim "MARU_ASK_WAIT=1" 1 MARU_ASK_WAIT=1

echo "== 기다리는 중 askon 이 사라지거나 낡음"
reset; IN '[Q(0)]'; hk_bg "$T/in.json" MARU_ASK_WAIT=60; wait_req; t0=$(date +%s); rm -f "$APP/$SID.askon"
wait_done || bad "askon 삭제: 훅이 안 끝남"; t1=$(date +%s)
checkall "askon 삭제: 곧(3초 안) 끝남, 출력 없음, 요청 파일 지워짐" [ $RC = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ $((t1-t0)) -le 3 ] '&&' [ ! -e "$APP/$SID.ask.json" ] '&&' only_askon
reset; IN '[Q(0)]'; hk_bg "$T/in.json" MARU_ASK_WAIT=60; wait_req; t0=$(date +%s); touch -t 200001010000 "$APP/$SID.askon"
wait_done || bad "askon 낡음: 훅이 안 끝남"; t1=$(date +%s)
checkall "askon 이 낡아짐(30초 넘게 갱신 안 됨): 곧 끝남, 출력 없음, 요청 파일 지워짐" [ $RC = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ $((t1-t0)) -le 3 ] '&&' [ ! -e "$APP/$SID.ask.json" ]
reset; IN '[Q(0)]'; hk_bg "$T/in.json" MARU_ASK_WAIT=60; wait_req
for i in 1 2 3 4; do sleep 0.5; touch "$APP/$SID.askon"; done
check "askon 을 갱신하는 동안은 계속 기다림" kill -0 "$BGPID"
mkans 'A(answers={QT[0]:"옵션1"})'; wait_done
check "갱신 중에 답이 오면 넘김" jqe '.hookSpecificOutput.permissionDecision == "allow"' "$T/so"

echo "== 신호"
for sig in TERM INT HUP; do
  reset; IN '[Q(0)]'; hk_bg "$T/in.json" MARU_ASK_WAIT=60; wait_req
  [ -e "$APP/$SID.ask.json" ] || bad "SIG$sig: 요청 파일이 먼저 있어야 함"
  kill -$sig "$BGPID"; wait_done || bad "SIG$sig: 훅이 안 끝남"
  checkall "SIG$sig: 훅이 끝나고 요청 파일이 지워지며 출력 없음, exit 0" [ $RC = 0 ] '&&' [ ! -e "$APP/$SID.ask.json" ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ] '&&' only_askon
done

echo "== 요청 파일 자리가 이상할 때·폴더가 없을 때"
reset; IN '[Q(0)]'; printf 'keep' > "$T/elsewhere/target"; ln -s "$T/elsewhere/target" "$APP/$SID.ask.json"
t0=$(date +%s); hk_run "$T/in.json" MARU_ASK_WAIT=1; rc=$?; t1=$(date +%s)
checkall "요청 파일 자리가 심볼릭 링크: 조용히 끝남, 대상 불변, 링크 그대로" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ] '&&' [ "$(cat "$T/elsewhere/target")" = keep ] '&&' [ -L "$APP/$SID.ask.json" ] '&&' [ $((t1-t0)) -le 1 ]
reset; mkdir "$APP/$SID.ask.json"; : > "$APP/$SID.ask.json/inner"
hk_run "$T/in.json" MARU_ASK_WAIT=1; rc=$?
checkall "요청 파일 자리가 폴더: 조용히 끝남, 폴더와 안의 파일 그대로" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ -d "$APP/$SID.ask.json" ] '&&' [ -e "$APP/$SID.ask.json/inner" ]
reset; ln -s "$T/elsewhere/target" "$APP/$SID.ask.ans.json"
hk_run "$T/in.json" MARU_ASK_WAIT=1; rc=$?
checkall "답 파일 자리가 낡은 심볼릭 링크: 조용히 끝남, 대상 불변, 요청 파일 안 남김" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ "$(cat "$T/elsewhere/target")" = keep ] '&&' [ ! -e "$APP/$SID.ask.json" ]
reset; ln -s "$T/elsewhere/dangling" "$APP/$SID.ask.json"
hk_run "$T/in.json" MARU_ASK_WAIT=1; rc=$?
checkall "요청 파일 자리가 끊어진 링크: 조용히 끝남, 링크 대상이 생기지 않음" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -e "$T/elsewhere/dangling" ]
rm -rf "$R/data"
hk_run "$T/in.json" MARU_ASK_WAIT=1; rc=$?
checkall "상태 폴더가 없음: 조용히 끝남, 폴더를 만들지 않음" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ] '&&' [ ! -e "$R/data" ]
rm -rf "$R/data"; mkdir -p "$R/data/state"; mkdir -p "$T/elsewhere/appdir"; : > "$T/elsewhere/appdir/$SID.askon"; ln -s "$T/elsewhere/appdir" "$R/data/state/app"
hk_run "$T/in.json" MARU_ASK_WAIT=1; rc=$?
checkall "상태 폴더가 심볼릭 링크: 조용히 끝남, 링크 대상에 아무것도 안 씀" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ "$(ls -A "$T/elsewhere/appdir")" = "$SID.askon" ]
reset
env -i HOME="$T/home" PATH="$BASEPATH" MARU_TOOL_DIRS="$T/no-python" MARU_ASK=1 MARU_ASK_PUB="$PUB" bash "$AH" <"$T/in.json" >"$T/so" 2>"$T/se"; rc=$?
checkall "python3 를 못 찾음(/usr/bin 은 후보에서 뺌): 조용히 끝남, 요청 없음" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ] '&&' [ ! -e "$APP/$SID.ask.json" ]

echo "== 어떤 오류에서도 stderr 가 비어 있고 exit 0"
reset; IN '[Q(0)]'; chmod 500 "$APP"
hk_run "$T/in.json" MARU_ASK_WAIT=1; rc=$?; chmod 700 "$APP"
checkall "상태 폴더에 쓸 수 없음: exit 0, 출력·표준오류 없음" [ $rc = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ] '&&' [ ! -e "$APP/$SID.ask.json" ]
reset; IN '[Q(0)]'; hk_bg "$T/in.json" MARU_ASK_WAIT=20; wait_req; rm -f "$APP/$SID.ask.json"; mkans 'A(action="terminal")'; wait_done
checkall "기다리는 중에 요청 파일이 사라져도: 끝나고 출력 없음, exit 0" [ $RC = 0 ] '&&' [ ! -s "$T/so" ] '&&' [ ! -s "$T/se" ]
}

if [ $HAVE_SSL = 1 ]; then signed_tests; fi

echo "== maru-claude.sh: --settings 의 질문 훅과 MARU_ASK·MARU_ASK_PUB"
cat > "$T/stub/claude" <<'EOS'
#!/bin/bash
: > "$STUB_OUT"; for a in "$@"; do printf '%s\0' "$a" >> "$STUB_OUT"; done
if [ "${MARU_ASK+set}" = set ]; then printf '%s' "$MARU_ASK" > "$STUB_OUT.ask"; else printf '%s' UNSET > "$STUB_OUT.ask"; fi
if [ "${MARU_ASK_PUB+set}" = set ]; then printf '%s' "$MARU_ASK_PUB" > "$STUB_OUT.pub"; else printf '%s' UNSET > "$STUB_OUT.pub"; fi
exit 0
EOS
chmod +x "$T/stub/claude"
WR=$R/scripts/maru-claude.sh; SO=$T/argv.out
wrap_in() { local d=$1; shift; rm -f "$SO" "$SO.ask" "$SO.pub"; ( cd "$d" && env -i HOME="$T/home" PATH="$T/stub:$BASEPATH" MARU_PATH_PREFIX= MARU_TOOL_DIRS="$PYDIR" MARU_DATA="$R/data" MARU_HOME="$R" MARU_NO_SQUADS=1 MARU_NO_SURFACE_MCP=1 STUB_OUT="$SO" "$@" bash "$WR" ) >/dev/null 2>&1; }
ask_env() { [ "$(cat "$SO.ask" 2>/dev/null)" = "$1" ]; }
pub_env() { [ "$(cat "$SO.pub" 2>/dev/null)" = "$1" ]; }
no_ask_hook() { ! tr '\0' '\n' < "$SO" | grep -q ask-hook; }
ask_check() { "$REAL_PY" -I -c '
import json, shlex, sys
a = [x.decode() for x in open(sys.argv[1], "rb").read().split(b"\0")[:-1]]
assert a[0] == "--settings", a
h = json.loads(a[1])["hooks"]
asks = [e for e in h["PreToolUse"] if e.get("matcher") == "AskUserQuestion"]
assert len(asks) == 1 and sorted(asks[0]) == ["hooks", "matcher"] and len(asks[0]["hooks"]) == 1, h["PreToolUse"]
x = asks[0]["hooks"][0]
assert x["type"] == "command" and x["timeout"] == 600 and shlex.split(x["command"]) == [sys.argv[2]], x
# 이 훅은 PreToolUse 의 matcher AskUserQuestion 항목과 PreModelSwitch 항목에만 있고, 다른 항목·다른 이벤트에는 없다
n = sum("ask-hook" in y["command"] for ev in h for e in h[ev] for y in e["hooks"])
assert n == 2, n
pm = h["PreModelSwitch"]
assert len(pm) == 1 and sorted(pm[0]) == ["hooks"] and len(pm[0]["hooks"]) == 1, pm
y = pm[0]["hooks"][0]
assert y["type"] == "command" and y["timeout"] == 600 and shlex.split(y["command"]) == [sys.argv[2]], y
assert all("ask-hook" not in y["command"] for e in h["PreToolUse"] if e.get("matcher") != "AskUserQuestion" for y in e["hooks"])
# 기존 항목(상태 훅이 먼저)은 그대로 첫 항목이다
first = [e for e in h["PreToolUse"] if "matcher" not in e]
assert len(first) == 1 and first[0]["hooks"][0]["command"].endswith("agent-state.sh busy"), first
' "$SO" "$R/scripts/ask-hook.sh"; }
rm -rf "$R/data"; mkdir -p "$R/data"
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345; checkall "저장소 밖(공백 폴더) 앱 세션: 질문 훅 한 번(matcher AskUserQuestion, timeout 600), MARU_ASK=1" ask_check '&&' ask_env 1
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_ASK=9; checkall "상속된 MARU_ASK=9 는 지우고 1 로 정함" ask_check '&&' ask_env 1
mkdir -p "$R/sub"; wrap_in "$R/sub" MARU_APP_SESSION=insub-12345; checkall "저장소 하위 폴더: 붙음, MARU_ASK=1" ask_check '&&' ask_env 1
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_ASK=1; checkall "MARU_NO_ASK=1: 질문 훅 없음, MARU_ASK 전달 안 함, talk-log 훅은 그대로" no_ask_hook '&&' ask_env UNSET '&&' sh -c 'tr "\0" "\n" < "$1" | grep -q talk-log' _ "$SO"
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_ASK=1 MARU_ASK=1; checkall "MARU_NO_ASK=1 + 상속된 MARU_ASK=1: 지워짐" no_ask_hook '&&' ask_env UNSET
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_ASK=0; checkall "MARU_NO_ASK=0 은 끄지 않음" ask_check '&&' ask_env 1
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_TALK_LOG=1; checkall "MARU_NO_TALK_LOG=1: 질문 훅 없음, MARU_ASK 전달 안 함" no_ask_hook '&&' ask_env UNSET
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_TALK_LOG=1 MARU_ASK=1; checkall "MARU_NO_TALK_LOG=1 + 상속된 MARU_ASK=1: 지워짐" no_ask_hook '&&' ask_env UNSET
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_STATE_HOOKS=1 MARU_ASK=1; checkall "MARU_NO_STATE_HOOKS=1: 질문 훅 없음, MARU_ASK 지워짐" no_ask_hook '&&' ask_env UNSET
wrap_in "$T/out side" MARU_ASK=1; checkall "앱 세션이 아님(MARU_APP_SESSION 없음): 인자 없음, 상속된 MARU_ASK 지워짐" [ ! -s "$SO" ] '&&' ask_env UNSET
chmod -x "$R/scripts/ask-hook.sh"; wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_ASK=1; checkall "ask-hook.sh 실행 권한 없음: 훅 안 붙임, MARU_ASK 지워짐, talk-log 훅은 남음" no_ask_hook '&&' ask_env UNSET '&&' sh -c 'tr "\0" "\n" < "$1" | grep -q talk-log' _ "$SO"
chmod +x "$R/scripts/ask-hook.sh"
mv "$R/scripts/ask-hook.sh" "$T/ask-hook.moved"; ln -s "$T/ask-hook.moved" "$R/scripts/ask-hook.sh"; wrap_in "$T/out side" MARU_APP_SESSION=outside-12345; checkall "ask-hook.sh 가 심볼릭 링크: 훅 안 붙임, MARU_ASK 없음" no_ask_hook '&&' ask_env UNSET
rm -f "$R/scripts/ask-hook.sh"; mv "$T/ask-hook.moved" "$R/scripts/ask-hook.sh"
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345; check "되돌리면 다시 붙음" ask_check
wrap_in "$R" MARU_APP_SESSION=inroot-12345; checkall "저장소 루트: --settings 에 질문 훅 없음(프로젝트 설정에서 옴), MARU_ASK=1" no_ask_hook '&&' ask_env 1
wrap_in "$R" MARU_APP_SESSION=inroot-12345 MARU_NO_ASK=1 MARU_ASK=1; checkall "저장소 루트 + MARU_NO_ASK=1: MARU_ASK 지워짐" ask_env UNSET
wrap_in "$R" MARU_APP_SESSION=inroot-12345 MARU_NO_TALK_LOG=1 MARU_ASK=1; checkall "저장소 루트 + MARU_NO_TALK_LOG=1: MARU_ASK 지워짐" ask_env UNSET
wrap_in "$R" MARU_APP_SESSION=inroot-12345 MARU_NO_STATE_HOOKS=1 MARU_ASK=1; checkall "저장소 루트 + MARU_NO_STATE_HOOKS=1: MARU_ASK 지워짐" ask_env UNSET
wrap_in "$R" MARU_ASK=1; checkall "앱 세션이 아닌 저장소 루트: MARU_ASK 지워짐" ask_env UNSET
# MARU_ASK_PUB: 앱이 pty 환경에 넣은 값을 건드리지 않고 넘긴다. MARU_ASK 를 내보내지 않는 실행에서는 지운다.
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_ASK_PUB="$PUB"; checkall "MARU_ASK_PUB: 훅이 붙는 앱 세션에서는 그대로 넘김" ask_env 1 '&&' pub_env "$PUB"
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_ASK_PUB=abc; checkall "MARU_ASK_PUB: 값을 검증하거나 바꾸지 않음(abc 그대로)" ask_env 1 '&&' pub_env abc
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345; checkall "MARU_ASK_PUB 가 없으면 만들지 않음" ask_env 1 '&&' pub_env UNSET
wrap_in "$R" MARU_APP_SESSION=inroot-12345 MARU_ASK_PUB="$PUB"; checkall "MARU_ASK_PUB: 저장소 루트 세션에서도 그대로 넘김" ask_env 1 '&&' pub_env "$PUB"
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_ASK=1 MARU_ASK_PUB="$PUB"; checkall "MARU_NO_ASK=1: MARU_ASK_PUB 지워짐" ask_env UNSET '&&' pub_env UNSET
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_TALK_LOG=1 MARU_ASK_PUB="$PUB"; checkall "MARU_NO_TALK_LOG=1: MARU_ASK_PUB 지워짐" ask_env UNSET '&&' pub_env UNSET
wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_NO_STATE_HOOKS=1 MARU_ASK_PUB="$PUB"; checkall "MARU_NO_STATE_HOOKS=1: MARU_ASK_PUB 지워짐" ask_env UNSET '&&' pub_env UNSET
wrap_in "$T/out side" MARU_ASK_PUB="$PUB"; checkall "앱 세션이 아님: MARU_ASK_PUB 지워짐" ask_env UNSET '&&' pub_env UNSET
wrap_in "$R" MARU_ASK_PUB="$PUB"; checkall "앱 세션이 아닌 저장소 루트: MARU_ASK_PUB 지워짐" ask_env UNSET '&&' pub_env UNSET
chmod -x "$R/scripts/ask-hook.sh"; wrap_in "$T/out side" MARU_APP_SESSION=outside-12345 MARU_ASK_PUB="$PUB"; checkall "ask-hook.sh 실행 권한 없음: MARU_ASK_PUB 지워짐" ask_env UNSET '&&' pub_env UNSET
chmod +x "$R/scripts/ask-hook.sh"
rm -f "$R/data/state/app/"*.hooked

echo "== .claude/settings.json"
check "PreToolUse 에 matcher AskUserQuestion 항목이 하나, PreModelSwitch 항목이 하나(ask-hook.sh, timeout 600)이고 다른 곳에는 없음" "$REAL_PY" -I -c '
import json, sys
h = json.load(open(sys.argv[1]))["hooks"]
asks = [e for e in h["PreToolUse"] if e.get("matcher") == "AskUserQuestion"]
assert len(asks) == 1 and len(asks[0]["hooks"]) == 1, h["PreToolUse"]
x = asks[0]["hooks"][0]
assert x == {"type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/scripts/ask-hook.sh", "timeout": 600}, x
assert sum("ask-hook" in y["command"] for ev in h for e in h[ev] for y in e["hooks"]) == 2
assert h["PreModelSwitch"] == [{"hooks": [x]}], h["PreModelSwitch"]
assert all("ask-hook" not in y["command"] for e in h["PreToolUse"] if e is not asks[0] for y in e["hooks"])
first = h["PreToolUse"][0]
assert "matcher" not in first and first["hooks"][0]["command"].endswith("agent-state.sh busy"), first
' "$REPO/.claude/settings.json"

echo "== 훅은 AskUserQuestion 에만"
check "ask-hook.sh 는 AskUserQuestion 과 PreModelSwitch 에만 결정을 낸다(결정 값 "allow" 와 "deny" 가 두 곳씩, ask 없음)" sh -c 'c=$(grep -v "^[[:space:]]*#" "$1"); [ "$(printf "%s\n" "$c" | grep -c "\"allow\"")" = 2 ] && [ "$(printf "%s\n" "$c" | grep -c "\"deny\"")" = 2 ] && ! printf "%s\n" "$c" | grep -q "\"ask\""' _ "$AH"
check "훅 안에서 외부 프로그램(openssl·subprocess)을 부르지 않음" sh -c '! grep -v "^[[:space:]]*#" "$1" | grep -q "openssl\|subprocess\|os.system\|import ssl"' _ "$AH"

echo "== 실제 data/ 에 쓰지 않음"
if [ -f "$T/stamp" ]; then
  check "실제 data/ 에 이 시험의 세션 값으로 만든 파일 없음" [ -z "$(find "$REPO/data" -type f \( -name "$SID*" -o -name 'outside-12345*' -o -name 'insub-12345*' -o -name 'inroot-12345*' -o -name 'other-12345678*' \) -newer "$T/stamp" 2>/dev/null | head -1)" ]
fi

echo; if [ $FAIL = 0 ]; then echo "test-ask: OK ($N 항목)"; exit 0; else echo "test-ask: 실패 $FAIL / $N"; exit 1; fi
