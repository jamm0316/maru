#!/bin/bash
# @MX:NOTE 살아 있는 읽기 화면용 MCP 서버(surface_mcp.py)의 시험
# @MX:SPEC docs/specs/live-surface.md
# 표준입력으로 JSON-RPC 를 넣고 임시 상태 폴더에 쓰인 op 줄을 확인한다. 실제 data/ 는 쓰지 않는다. 0=통과 1=실패.
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
T=$(mktemp -d 2>/dev/null) || { echo "mktemp 실패" >&2; exit 1; }
T=$(cd "$T" && pwd -P)
case "$T" in ""|/|"$REPO"|"$REPO"/*) echo "임시 경로가 아님 — 종료" >&2; exit 1;; esac
trap 'case "$T" in /*/*) rm -rf "$T";; esac' EXIT
# 래퍼·훅(find_py)은 /usr/bin/python3 를 쓰지 않는다(CLT 없는 맥의 설치 창 셔임). 시험도 같은 순서로 골라야 맥에서 배선·훅 시험이 돈다.
PY=${PYTHON3:-}
if [ -z "$PY" ]; then
  for d in /Library/Developer/CommandLineTools/usr/bin /opt/homebrew/bin /usr/local/bin; do [ -x "$d/python3" ] && { PY=$d/python3; break; }; done
  [ -n "$PY" ] || PY=$(command -v python3)
fi
SRV=$REPO/scripts/surface_mcp.py
SID=abcd1234-aaaa
FAIL=0; N=0
ok()   { N=$((N+1)); echo "  ok   $*"; }
bad()  { N=$((N+1)); FAIL=1; echo "  FAIL $*"; }
chk()  { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1 (기대 [$3], 실제 [$2])"; fi; }
D=$T/state; mkdir -p "$D"
run() { MARU_APP_SESSION=${SESS:-$SID} MARU_SURF_DIR=$D "$PY" -I "$SRV"; }
F=$D/$SID.surf.jsonl

init='{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":2,"method":"tools/list"}
{"jsonrpc":"2.0","id":3,"method":"ping"}'
out=$(printf '%s\n' "$init" | run)
chk "initialize 응답 수(알림은 답 없음)" "$(printf '%s\n' "$out" | wc -l | tr -d ' ')" 3
case "$out" in *'"name":"surface_put"'*'"name":"surface_patch"'*) ok "tools/list 에 두 도구" ;; *) bad "tools/list" ;; esac
case "$out" in *'"protocolVersion":"2025-06-18"'*) ok "initialize 가 버전을 돌려준다" ;; *) bad "initialize 버전" ;; esac
case "$out" in *'"instructions":"Background work in the Maru app'*run_in_background*'checklist of work units'*'Never name a tool'*"task to the id"*) ok "R26 initialize 가 백그라운드·작업 단위 체크리스트 규칙(instructions)을 준다" ;; *) bad "R26 instructions" ;; esac

put='{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"surface_put","arguments":{"s":"main","title":"작업","parts":[{"id":"plan","t":"steps","items":[{"id":"build","label":"빌드","state":"run"},{"id":"test","label":"시험","state":"wait"}]}]}}}'
patch='{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"surface_patch","arguments":{"s":"main","patches":[{"id":"plan.build","set":{"state":"ok"}},{"id":"plan.test","set":{"state":"run"}}]}}}'
out=$(printf '%s\n%s\n' "$put" "$patch" | run)
case "$out" in *'"text":"ok"'*'"text":"ok"'*) ok "put·patch 결과는 ok" ;; *) bad "put·patch 결과: $out" ;; esac
chk "줄 수(hello + put + patch)" "$(wc -l < "$F" | tr -d ' ')" 3
chk "첫 줄은 hello" "$(head -1 "$F" | cut -c1-24)" '{"v":1,"op":"hello","pid'
chk "둘째 줄은 put" "$(sed -n 2p "$F" | "$PY" -I -c 'import json,sys;o=json.loads(sys.stdin.read());print(o["op"],o["s"],o["at"]>0)')" "put main True"
chk "셋째 줄은 patch" "$(sed -n 3p "$F" | "$PY" -I -c 'import json,sys;o=json.loads(sys.stdin.read());print(o["op"],len(o["patches"]))')" "patch 2"
perm=$(stat -c %a "$F" 2>/dev/null || stat -f %Lp "$F"); chk "모드 600" "$perm" 600
# R29: 같은 프로세스가 받은 put 에 맞춰 patch id 를 본다. 항목 id 만 쓰면 '부품id.항목id' 로 고쳐 쓰고, 맞는 것이 없으면 거부한다
bare='{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"surface_patch","arguments":{"s":"main","patches":[{"id":"build","set":{"state":"ok"}}]}}}'
nope='{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"surface_patch","arguments":{"s":"main","patches":[{"id":"plan.nope","set":{"state":"ok"}}]}}}'
out=$(printf '%s\n%s\n%s\n' "$put" "$bare" "$nope" | run)
case "$out" in *'"id":6'*'"text":"ok"'*'"id":7'*'"text":"ok, but no match for plan.nope'*'"isError":false'*) ok "R29 항목 id 만 쓴 patch 는 고쳐 받고, 맞는 것이 없으면 그대로 보내며 경고" ;; *) bad "R29 patch id 맞추기: $out" ;; esac
chk "R29 고친 patch id" "$(tail -2 "$F" | head -1 | "$PY" -I -c 'import json,sys;o=json.loads(sys.stdin.read());print(o["op"],o["patches"][0]["id"])')" "patch plan.build"

before=$(wc -c < "$F")
badcall() { printf '%s\n' "{\"jsonrpc\":\"2.0\",\"id\":9,\"method\":\"tools/call\",\"params\":{\"name\":\"$1\",\"arguments\":$2}}" | run; }
for a in '{"s":"Main","parts":[]}' '{"s":"main","parts":[{"id":"BAD","t":"note","text":"x"}]}' '{"s":"main","parts":[{"id":"a","t":"chart"}]}' '{"s":"main"}'; do
  case "$(badcall surface_put "$a")" in *'"isError":true'*) ok "put 거부: $a" ;; *) bad "put 거부: $a" ;; esac
done
case "$(badcall surface_patch '{"s":"main","patches":[{"id":"a.b.c","set":{}}]}')" in *'"isError":true'*) ok "patch 거부: 나쁜 id" ;; *) bad "patch 나쁜 id" ;; esac
chk "거부된 호출은 아무것도 쓰지 않는다" "$(wc -c < "$F")" "$before"

# 새 부품 종류: 형식이 틀리면 거부(아무것도 쓰지 않음), 맞으면 ok
for a in \
  '{"s":"main","parts":[{"id":"a","t":"stat","label":"x"}]}' \
  '{"s":"main","parts":[{"id":"a","t":"stat","label":"x","value":"123456789012345678901"}]}' \
  '{"s":"main","parts":[{"id":"a","t":"bar","label":"x","value":1,"max":0}]}' \
  '{"s":"main","parts":[{"id":"a","t":"check","items":[{"id":"i","state":"maybe","label":"x"}]}]}' \
  '{"s":"main","parts":[{"id":"a","t":"range","items":[{"id":"i","label":"x","low":"a","high":2}]}]}' \
  '{"s":"main","parts":[{"id":"a","t":"table","head":[],"rows":[]}]}' \
  '{"s":"main","parts":[{"id":"a","t":"chart","kind":"pie","points":[{"label":"a","value":1}]}]}' \
  '{"s":"main","parts":[{"id":"a","t":"strip","items":[]}]}' \
  '{"s":"main","parts":[{"id":"a","t":"warn"}]}'; do
  case "$(badcall surface_put "$a")" in *'"isError":true'*) ok "새 종류 거부: ${a:0:70}" ;; *) bad "새 종류 거부: $a" ;; esac
done
chk "형식 틀린 새 종류는 아무것도 쓰지 않는다" "$(wc -c < "$F")" "$before"
# R20: 앱이 조용히 버릴 입력은 서버가 거부한다
X61=$(printf 'x%.0s' $(seq 1 61)); X201=$(printf 'x%.0s' $(seq 1 201)); EM16=$(printf '😀%.0s' $(seq 1 16))
ch() { printf '{"id":"c%s","t":"chart","kind":"line","points":[{"label":"a","value":1}]}' "$1"; }
for a in \
  '{"s":"main","parts":[{"id":"a","t":"check","items":[{"id":"i","state":"ok","label":5}]}]}' \
  '{"s":"main","parts":[{"id":"a","t":"check","items":[{"id":"i","state":"ok","label":"x","why":7}]}]}' \
  '{"s":"main","parts":[{"id":"a","t":"strip","items":[{"id":"i","head":3,"value":"v"}]}]}' \
  '{"s":"main","parts":[{"id":"a","t":"range","items":[{"id":"i","label":9,"low":1,"high":2}]}]}' \
  '{"s":"main","parts":[{"id":"a","t":"chart","kind":"line","title":5,"points":[{"label":"a","value":1}]}]}' \
  '{"s":"main","parts":[{"id":"a","t":"table","title":5,"head":["h"],"rows":[]}]}' \
  "{\"s\":\"main\",\"parts\":[{\"id\":\"a\",\"t\":\"chart\",\"kind\":\"line\",\"points\":[{\"label\":\"$EM16\",\"value\":1}]}]}" \
  '{"s":"main","parts":[{"id":"a","t":"check","items":[{"id":"i","state":"ok","label":"   "}]}]}' \
  '{"s":"main","parts":[{"id":"a","t":"kv","label":" ","value":"b"}]}' \
  "{\"s\":\"main\",\"parts\":[{\"id\":\"a\",\"t\":\"chart\",\"kind\":\"line\",\"title\":\"$X61\",\"points\":[{\"label\":\"a\",\"value\":1}]}]}" \
  '{"s":"main","parts":[{"id":"a","t":"chart","kind":"line","unit":"1234567890123","points":[{"label":"a","value":1}]}]}' \
  "{\"s\":\"main\",\"parts\":[$(ch 1),$(ch 2),$(ch 3),$(ch 4)]}" \
  '{"s":"main","parts":[{"id":"a","t":"table","head":[" ",""],"rows":[]}]}' \
  '{"s":"main","parts":[{"id":"a","t":"stat","label":"x","value":"1","trend":"sideways"}]}' \
  '{"s":"main","parts":[{"id":"a","t":"stat","label":"x","value":"1","trend":3}]}' \
  '{"s":"main","parts":[{"id":"a","t":"range","items":[{"id":"i","label":"x","low":1,"high":2,"icon":"rocket"}]}]}' \
  '{"s":"main","parts":[{"id":"a","t":"strip","items":[{"id":"i","head":"h","value":"v","icon":"rocket"}]}]}' \
  '{"s":"main","parts":[{"id":"a","t":"strip","items":[{"id":"i","head":"h","value":"v"},{"id":"i","head":"h2","value":"v2"}]}]}' \
  '{"s":"main","parts":[{"id":"a","t":"check","items":[{"id":"i","state":"ok","label":"x"},{"id":"i","state":"no","label":"y"}]}]}'; do
  case "$(badcall surface_put "$a")" in *'"isError":true'*) ok "R20 거부: ${a:0:70}" ;; *) bad "R20 거부: $a" ;; esac
done
case "$(badcall surface_put "{\"s\":\"main\",\"parts\":[{\"id\":\"a\",\"t\":\"table\",\"head\":[\"h\"],\"rows\":[[\"$X201\"]]}]}")" in *'"isError":true'*) ok "R20 거부: 표 칸 200자 넘음" ;; *) bad "R20 표 칸" ;; esac
for a in \
  "{\"s\":\"main\",\"patches\":[{\"id\":\"s1\",\"set\":{\"value\":\"$X201\"}}]}" \
  "{\"s\":\"main\",\"patches\":[{\"id\":\"s1\",\"set\":{\"note\":\"$EM16$EM16$EM16$EM16$EM16$EM16$EM16\"}}]}" \
  '{"s":"main","patches":[{"id":"s1","set":{"colour":"red"}}]}' \
  '{"s":"main","patches":[{"id":"s1","set":{}}]}'; do
  case "$(badcall surface_patch "$a")" in *'"isError":true'*) ok "R20 patch 거부: ${a:0:70}" ;; *) bad "R20 patch 거부: $a" ;; esac
done
chk "R20 거부된 호출은 아무것도 쓰지 않는다" "$(wc -c < "$F")" "$before"
okcall=$(badcall surface_put "{\"s\":\"main\",\"parts\":[{\"id\":\"a\",\"t\":\"stat\",\"label\":\"x\",\"value\":3,\"trend\":\"flat\"},{\"id\":\"b\",\"t\":\"strip\",\"items\":[{\"id\":\"i\",\"head\":\"h\",\"value\":5,\"icon\":\"sun\"}]},{\"id\":\"c\",\"t\":\"chart\",\"kind\":\"line\",\"title\":\"t\",\"unit\":\"u\",\"points\":[{\"label\":\"a\",\"value\":1}]}]}")
case "$okcall" in *'"text":"ok"'*) ok "R20 수 값 칸·flat·icon 은 받는다" ;; *) bad "R20 정상: $okcall" ;; esac
before=$(wc -c < "$F")
good='{"s":"main","parts":[{"id":"s1","t":"stat","label":"시험","value":"3","trend":"up"},{"id":"k1","t":"kv","label":"a","value":"b"},{"id":"b1","t":"bar","label":"x","value":3,"max":10},{"id":"c1","t":"card","title":"t","tag":"ok"},{"id":"ck","t":"check","items":[{"id":"i","state":"ok","label":"x"}]},{"id":"w1","t":"warn","text":"w"},{"id":"t1","t":"table","head":["a","b"],"rows":[["1","2"]]},{"id":"g1","t":"chart","kind":"line","title":"t","points":[{"label":"a","value":1},{"label":"b","value":2}]},{"id":"r1","t":"range","items":[{"id":"i","label":"x","low":1,"high":2}]},{"id":"p1","t":"strip","items":[{"id":"i","head":"h","value":"v"}]}]}'
case "$(badcall surface_put "$good")" in *'"text":"ok"'*) ok "새 종류 열 가지 put 은 ok" ;; *) bad "새 종류 put" ;; esac
case "$(badcall surface_patch '{"s":"main","patches":[{"id":"s1","set":{"value":"4"}},{"id":"ck.i","set":{"state":"no"}}]}')" in *'"text":"ok"'*) ok "새 종류 patch 는 ok" ;; *) bad "새 종류 patch" ;; esac
"$PY" -I -c 'import sys; sys.path.insert(0, sys.argv[1]); import surface_mcp as m; assert len(m.PUT_DESC) + len(m.PATCH_DESC) < 2600 and "put" in m.PUT_DESC and "chart" in m.PUT_DESC and "progress" in m.PUT_DESC' "$REPO/scripts" 2>/dev/null && ok "도구 설명 2.6KB 안쪽, 부품 목록·템플릿 포함" || bad "도구 설명 크기"
# R25 작업 id: 형식이 맞으면 ok, 틀리면 거부. patch 는 task 만으로도 되고 빈 글(떼기)도 받는다
case "$(badcall surface_put '{"s":"bg-a","parts":[{"id":"plan","t":"steps","items":[{"id":"b","label":"빌드","state":"run","task":"bash_1"}]}]}')" in *'"text":"ok"'*) ok "R25 task 가 달린 steps put 은 ok" ;; *) bad "R25 task put" ;; esac
case "$(badcall surface_put '{"s":"bg-a","parts":[{"id":"plan","t":"steps","items":[{"id":"b","label":"빌드","task":"a b"}]}]}')" in *'"isError":true'*) ok "R25 형식 틀린 task 는 거부" ;; *) bad "R25 task 거부" ;; esac
case "$(badcall surface_patch '{"s":"bg-a","patches":[{"id":"plan.b","set":{"task":"agent-1"}},{"id":"plan.b","set":{"task":""}}]}')" in *'"text":"ok"'*) ok "R25 task 만 고치는 patch·빈 글 patch 는 ok" ;; *) bad "R25 task patch" ;; esac
case "$(badcall surface_patch '{"s":"bg-a","patches":[{"id":"plan.b","set":{"task":7}}]}')" in *'"isError":true'*) ok "R25 글이 아닌 task patch 는 거부" ;; *) bad "R25 task patch 거부" ;; esac
before=$(wc -c < "$F")

# R22 템플릿·R23 줄 배열: 펼친 결과는 파일 줄의 부품 id:종류 (항목 id 포함)
SESS=tpltest-0001; TF=$D/$SESS.surf.jsonl
lastparts() { tail -1 "$TF" | "$PY" -I -c '
import json,sys
o=json.loads(sys.stdin.read()); assert "template" not in o and "data" not in o
print(" ".join(p["id"]+":"+p["t"]+(("("+",".join(i["id"] for i in p["items"])+")") if "items" in p else "") for p in o["parts"]))'; }
tcall() { badcall surface_put "$1"; }
tok() { case "$(tcall "$2")" in *'"text":"ok"'*) chk "$1" "$(lastparts)" "$3" ;; *) bad "$1: 거부됨" ;; esac; }
terr() { case "$(tcall "$2")" in *'"isError":true'*) ok "$1" ;; *) bad "$1: 받아들여짐" ;; esac; }
tok "progress 펼침" '{"s":"main","template":"progress","data":{"steps":[["a","run"],["b"],["c","ok","n"]],"bar":["x",1,4],"note":"hi","warn":"w"}}' "steps:steps(s1,s2,s3) bar:bar note:note warn:warn"
case "$(tail -1 "$TF")" in *'{"label":"b","id":"s2","state":"wait"}'*) ok "progress 의 state 빠진 줄은 wait" ;; *) bad "wait 기본값: $(tail -1 "$TF")" ;; esac
tok "compare 펼침" '{"s":"main","template":"compare","data":{"head":["a","b"],"rows":[["1","2"]],"pick":["t","d","g"],"warn":"w"}}' "table:table pick:card warn:warn"
tok "status 펼침" '{"s":"main","template":"status","data":{"stats":[["a","1"],["b","2","n","up"]],"bars":[["x",1,2]],"checks":[["k","ok","why"],["m","no"]],"warn":"w"}}' "st1:stat st2:stat b1:bar check:check(c1,c2) warn:warn"
tok "템플릿 + parts 섞기(템플릿 먼저)" '{"s":"main","template":"progress","data":{"steps":[["a"]]},"parts":[{"id":"k1","t":"kv","label":"a","value":"b"}]}' "steps:steps(s1) k1:kv"
terr "템플릿과 parts id 겹침 거부" '{"s":"main","template":"progress","data":{"steps":[["a"]]},"parts":[{"id":"steps","t":"note","text":"x"}]}'
terr "템플릿 + parts 합계 40 초과 거부" "$("$PY" -I -c 'import json; print(json.dumps({"s":"main","template":"status","data":{"stats":[["a","1"]]*20},"parts":[{"id":"k%d"%i,"t":"kv","label":"a","value":"b"} for i in range(21)]}))')"
terr "모르는 템플릿 거부" '{"s":"main","template":"weather","data":{}}'
terr "빈 단계 이름 거부(앱이 버릴 입력)" '{"s":"main","template":"progress","data":{"steps":[["  "]]}}'
terr "빈 note 거부" '{"s":"main","template":"progress","data":{"steps":[["a"]],"note":"  "}}'
terr "steps 항목 id 중복 거부" '{"s":"main","parts":[{"id":"k","t":"steps","items":[["a","x"],["a","y"]]}]}'
terr "해시 안 되는 parts id 도 오류 결과(내부 오류 아님)" '{"s":"main","template":"progress","data":{"steps":[["a"]]},"parts":[{"id":["x"],"t":"note","text":"y"}]}'
terr "필수 칸 없음 거부(steps)" '{"s":"main","template":"progress","data":{}}'
terr "필수 칸 없음 거부(줄의 label)" '{"s":"main","template":"progress","data":{"steps":[[]]}}'
terr "줄이 배열이 아니면 거부" '{"s":"main","template":"progress","data":{"steps":["a"]}}'
terr "줄 칸 넘침 거부" '{"s":"main","template":"progress","data":{"steps":[["a","ok","n","extra"]]}}'
terr "펼친 부품도 R20 검사(상태)" '{"s":"main","template":"progress","data":{"steps":[["a","bogus"]]}}'
terr "펼친 부품도 R20 검사(bar max)" '{"s":"main","template":"progress","data":{"steps":[["a"]],"bar":["x",1,0]}}'
terr "data 없는 template 거부" '{"s":"main","template":"progress"}'
terr "parts 도 template 도 없으면 거부" '{"s":"main","title":"x"}'
tok "줄 배열 항목 변환" '{"s":"main","parts":[{"id":"p","t":"steps","items":[["a","A","run","n"],{"id":"b","label":"B"}]},{"id":"c","t":"check","items":[["i","ok","L","w"]]},{"id":"r","t":"range","items":[["i","L",1,2,"sun"]]},{"id":"s","t":"strip","items":[["i","H","V","sm","sun"]]}]}' "p:steps(a,b) c:check(i) r:range(i) s:strip(i)"
case "$(tail -1 "$TF")" in *'"label":"L","why":"w"'*'"label":"L","low":1,"high":2,"icon":"sun"'*) ok "줄 배열 항목은 객체로 쓰인다" ;; *) bad "항목 객체 변환: $(tail -1 "$TF")" ;; esac
terr "줄 배열 항목 칸 넘침 거부" '{"s":"main","parts":[{"id":"c","t":"check","items":[["i","ok","L","w","x"]]}]}'
terr "줄 배열 항목 필수 칸 모자람 거부" '{"s":"main","parts":[{"id":"r","t":"range","items":[["i","L",1]]}]}'
unset SESS
before=$(wc -c < "$F")

# 환경이 없으면 오류
case "$(printf '%s\n' "$put" | MARU_SURF_DIR=$D env -u MARU_APP_SESSION "$PY" -I "$SRV")" in *'"isError":true'*) ok "세션 환경 없으면 오류" ;; *) bad "세션 환경 없음" ;; esac

# 링크 거부: 파일이 링크
SESS=linkfile-0001; echo keep > "$T/target"; ln -s "$T/target" "$D/$SESS.surf.jsonl"
case "$(printf '%s\n' "$put" | run)" in *'"isError":true'*) ok "파일 링크는 쓰지 않는다" ;; *) bad "파일 링크" ;; esac
chk "링크 대상은 그대로" "$(cat "$T/target")" keep
# 링크 거부: 폴더가 링크
mkdir "$T/real"; ln -s "$T/real" "$T/linkdir"
case "$(printf '%s\n' "$put" | MARU_APP_SESSION=$SID MARU_SURF_DIR=$T/linkdir "$PY" -I "$SRV")" in *'"isError":true'*) ok "폴더 링크는 쓰지 않는다" ;; *) bad "폴더 링크" ;; esac
chk "링크 폴더 안은 비어 있다" "$(ls "$T/real" | wc -l | tr -d ' ')" 0
# 세션 id 형식
SESS='../x' ; case "$(printf '%s\n' "$put" | run)" in *'"isError":true'*) ok "나쁜 세션 id 거부" ;; *) bad "나쁜 세션 id" ;; esac
unset SESS

# 1MB 넘으면 hello 를 새로 쓰며 갈아엎는다
head -c 1100000 /dev/zero | tr '\0' 'x' > "$D/$SID.surf.jsonl"
printf '%s\n' "$patch" | run >/dev/null
chk "갈아엎은 뒤 줄 수(hello + patch)" "$(wc -l < "$F" | tr -d ' ')" 2
chk "갈아엎은 뒤 첫 줄은 hello" "$(head -1 "$F" | cut -c1-23)" '{"v":1,"op":"hello","pi'
# 갈아엎을 때 최근 put·patch 꼬리는 남긴다(갈아엎은 뒤 patch 가 앞의 put 을 잃지 않게)
"$PY" -I -c 'import sys; l="{\"v\":1,\"op\":\"put\",\"s\":\"main\",\"at\":1,\"parts\":[],\"pad\":\"" + "y"*1000 + "\"}\n"; sys.stdout.write(l*1100)' > "$D/$SID.surf.jsonl"
printf '%s\n' "$patch" | run >/dev/null
chk "갈아엎은 뒤 1MB 안" "$([ "$(wc -c < "$F")" -le 1048576 ] && echo y)" y
chk "갈아엎은 뒤 첫 줄은 hello, 이어서 옛 put" "$(sed -n 2p "$F" | cut -c1-17)" '{"v":1,"op":"put"'

# maru-claude.sh 배선: 임시 저장소 복사 + 가짜 claude(argv 를 NUL 로 구분해 기록)
R=$T/repo; mkdir -p "$R/scripts" "$R/prompts" "$R/data" "$T/bin" "$T/work"
cp "$REPO"/scripts/*.sh "$REPO"/scripts/*.py "$R/scripts/" 2>/dev/null; cp "$REPO/prompts/read-surface.md" "$R/prompts/"
printf '#!/bin/bash\nprintf "%%s\\0" "$@" > "$ARGV_OUT"\n' > "$T/bin/claude"; chmod +x "$T/bin/claude"
wrap() { # 인자: 실행 폴더, 환경 NAME=VALUE…
  local dir=$1; shift; : > "$T/argv.out"
  ( cd "$dir" && env -i PATH="$T/bin:$(dirname "$(command -v "$PY")"):/usr/bin:/bin" HOME="$T/home" ARGV_OUT="$T/argv.out" MARU_NO_SQUADS=1 MARU_TOOL_DIRS= "$@" bash "$R/scripts/maru-claude.sh" ) >/dev/null 2>&1
}
wrapcheck() { "$PY" -I -c '
import json,sys
a=[x.decode() for x in open(sys.argv[1],"rb").read().split(b"\0")[:-1]]
mode=sys.argv[2]
if mode=="none":
    assert "--mcp-config" not in a, a
    sys.exit(0)
c=json.loads(a[a.index("--mcp-config")+1])["mcpServers"]["maru"]
assert c.get("alwaysLoad") is True, c
assert c["args"][0]=="-I" and c["args"][1].endswith("scripts/surface_mcp.py") and c["env"]["MARU_APP_SESSION"]==sys.argv[3], c
if mode=="settings":
    al=json.loads(a[a.index("--settings")+1])["permissions"]["allow"]
    assert al==["mcp__maru__surface_put","mcp__maru__surface_patch","mcp__maru__surface_ask","mcp__maru__connect"], al
if mode=="root":
    assert "hooks" not in json.loads(a[a.index("--settings")+1])
if mode=="pub":
    assert c["env"].get("MARU_ASK_PUB")=="8"+"a"*511, c
if mode=="nopub":
    assert "MARU_ASK_PUB" not in c["env"], c
' "$T/argv.out" "$1" "${2:-}"; }
wrap "$T/work" MARU_APP_SESSION=wiretest-1234
if wrapcheck settings wiretest-1234 2>/dev/null; then ok "저장소 밖 세션: --mcp-config 와 permissions.allow"; else bad "배선(밖)"; fi
wrap "$T/work" MARU_APP_SESSION=wiretest-1234 MARU_NO_SURFACE_MCP=1
if wrapcheck none 2>/dev/null; then ok "MARU_NO_SURFACE_MCP=1: 붙이지 않음"; else bad "배선(끔)"; fi
wrap "$T/work" MARU_APP_SESSION=wiretest-1234 MARU_NO_SURFACE=1
if wrapcheck settings wiretest-1234 2>/dev/null; then ok "MARU_NO_SURFACE=1 은 지시문만 끈다(MCP 는 계속 붙는다)"; else bad "MARU_NO_SURFACE=1 배선"; fi

# R35 입력 부품의 공개 모듈러스: 질문 훅이 켜진 실행에서만 서버 env 에 넘긴다
PUBX=8$(printf 'a%.0s' $(seq 511))
wrap "$T/work" MARU_APP_SESSION=wiretest-1234 MARU_ASK_PUB="$PUBX"
if wrapcheck pub wiretest-1234 2>/dev/null; then ok "R35 질문 훅이 켜진 실행: 서버 env 에 MARU_ASK_PUB"; else bad "R35 MARU_ASK_PUB 배선"; fi
wrap "$T/work" MARU_APP_SESSION=wiretest-1234 MARU_ASK_PUB="$PUBX" MARU_NO_ASK=1
if wrapcheck nopub wiretest-1234 2>/dev/null; then ok "R35 MARU_NO_ASK=1: 서버 env 에 공개 모듈러스 없음"; else bad "R35 MARU_NO_ASK=1 배선"; fi
wrap "$T/work"
if wrapcheck none 2>/dev/null; then ok "앱 세션 아님: 붙이지 않음"; else bad "배선(앱 아님)"; fi
wrap "$R" MARU_APP_SESSION=roottest-1234
if wrapcheck root roottest-1234 2>/dev/null; then ok "저장소 루트 세션: --mcp-config 만(허용은 .claude/settings.json)"; else bad "배선(루트)"; fi

echo "== R28 계획 재촉(PostToolUse 훅 talk-log.sh post)"
NR=$T/nr; mkdir -p "$NR/scripts" "$NR/data/state/app"; cp "$REPO/scripts/talk-log.sh" "$NR/scripts/"
NS=nudgetest-1234; NA=$NR/data/state/app; NOWS=$("$PY" -I -c 'import time;print(int(time.time())-5)')
printf '{"v":1,"at":%s,"role":"user","text":"q"}\n' "$NOWS" > "$NA/$NS.talk.jsonl"
npost() { local tool=$1 id=$2 extra=${3:-}; shift 2; [ $# -gt 0 ] && shift; printf '{"session_id":"%s","hook_event_name":"PostToolUse","tool_name":"%s","tool_use_id":"%s","tool_input":{}%s}' "$NS" "$tool" "$id" "$extra" | env -i PATH="$PATH" MARU_TOOL_DIRS="$(dirname "$(command -v "$PY")")" MARU_APP_SESSION=${NAPP:-$NS} ${NENV:-MARU_SURFACE=1 MARU_SURFACE_MCP=1} bash "$NR/scripts/talk-log.sh" post 2>/dev/null; }
chk "재촉: 1번째 도구에는 출력 없음" "$(npost Bash n1)" ""
nout=$(npost Read n2)
case "$nout" in '{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"no work-unit checklist'*) ok "재촉: 2번째 도구에서 additionalContext" ;; *) bad "재촉 2번째 [$nout]" ;; esac
chk "재촉: 같은 턴 3번째는 출력 없음" "$(npost Grep n3)" ""
rm -f "$NA/$NS".act.jsonl "$NA/$NS".nudge; printf '{"v":1,"op":"put","s":"main","at":%s}\n' "$((NOWS * 1000 + 50))" > "$NA/$NS.surf.jsonl"
npost Bash s1 >/dev/null; chk "재촉: 이번 턴 서피스가 있으면 출력 없음" "$(npost Read s2)" ""
rm -f "$NA/$NS".act.jsonl "$NA/$NS".nudge "$NA/$NS.surf.jsonl"
npost Bash g1 ',"agent_id":"sub1"' >/dev/null; chk "재촉: 하위 에이전트 안 호출은 세지 않음" "$(npost Read g2 ',"agent_id":"sub1"')" ""
NENV=X=1 npost Bash e1 >/dev/null; chk "재촉: MARU_SURFACE 없으면 출력 없음" "$(NENV=X=1 npost Read e2)" ""
rm -f "$NA/$NS".act.jsonl "$NA/$NS".nudge
NENV=MARU_SURFACE=1 npost Bash f1 >/dev/null; chk "재촉: 서버가 안 붙은 세션(MARU_SURFACE_MCP 없음)은 출력 없음" "$(NENV=MARU_SURFACE=1 npost Read f2)" ""

echo "== R30 계획 먼저(PreToolUse 훅 talk-log.sh pre)"
npre() { local tool=$1 id=$2 extra=${3:-}; printf '{"session_id":"%s","hook_event_name":"PreToolUse","tool_name":"%s","tool_use_id":"%s","tool_input":{}%s}' "$NS" "$tool" "$id" "$extra" | env -i PATH="$PATH" MARU_TOOL_DIRS="$(dirname "$(command -v "$PY")")" MARU_APP_SESSION=${NAPP:-$NS} ${NENV:-MARU_SURFACE=1 MARU_SURFACE_MCP=1} bash "$NR/scripts/talk-log.sh" pre 2>/dev/null; }
rm -f "$NA/$NS".act.jsonl "$NA/$NS".nudge "$NA/$NS".gate "$NA/$NS.surf.jsonl"
gout=$(npre Bash p1)
case "$gout" in '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"Maru plan-first check'*) ok "계획 먼저: 턴의 첫 실제 도구를 한 번 막는다" ;; *) bad "계획 먼저 첫 호출 [$gout]" ;; esac
if [ -e "$NA/$NS.act.jsonl" ]; then bad "막은 호출이 활동 기록에 남음"; else ok "계획 먼저: 막은 호출은 활동 기록에 남기지 않음"; fi
case "$(npre Bash p1)" in *'"permissionDecision":"deny"'*) ok "계획 먼저: 계획 없이 다시 부르면 또 막는다" ;; *) bad "계획 먼저 두 번째" ;; esac
chk "계획 먼저: 한 턴 상한(2번)을 넘기면 통과" "$(npre Bash p1)" ""
chk "계획 먼저: 통과한 뒤 다음 도구도 통과" "$(npre Read p2)" ""
rm -f "$NA/$NS".act.jsonl "$NA/$NS".gate; printf '{"v":1,"op":"put","s":"bg-1","at":%s}\n' "$((NOWS * 1000 + 50))" > "$NA/$NS.surf.jsonl"
chk "계획 먼저: 이번 턴 서피스가 있으면 막지 않음" "$(npre Bash q1)" ""
rm -f "$NA/$NS".act.jsonl "$NA/$NS".gate "$NA/$NS.surf.jsonl"
npre Bash r1 >/dev/null; printf '{"v":1,"op":"put","s":"bg-1","at":%s}\n' "$((NOWS * 1000 + 50))" > "$NA/$NS.surf.jsonl"
chk "계획 먼저: 막힌 뒤 계획을 그리면 다시 부른 호출은 통과" "$(npre Bash r1)" ""
rm -f "$NA/$NS".act.jsonl "$NA/$NS".gate "$NA/$NS.surf.jsonl"
printf '{"v":1,"op":"put","s":"main","at":%s}\n' "$((NOWS * 1000 + 50))" > "$NA/appsess-9999.surf.jsonl"
chk "계획 먼저: 이어 연 세션(앱 세션 id 가 다름)도 앱 세션 이름의 서피스를 본다" "$(NAPP=appsess-9999 npre Bash r2)" ""
NAPP=appsess-9999 npost Bash r3 >/dev/null; chk "재촉: 이어 연 세션도 앱 세션 이름의 서피스를 본다" "$(NAPP=appsess-9999 npost Read r4)" ""
rm -f "$NA/appsess-9999.surf.jsonl" "$NA/$NS".act.jsonl "$NA/$NS".gate
rm -f "$NA/$NS".act.jsonl "$NA/$NS".gate "$NA/$NS.surf.jsonl"
chk "계획 먼저: 서피스 도구는 막지 않음" "$(npre mcp__maru__surface_put q2)" ""
chk "계획 먼저: ToolSearch 는 막지 않음" "$(npre ToolSearch q3)" ""
chk "계획 먼저: 하위 에이전트 안 호출은 막지 않음" "$(npre Bash q4 ',"agent_id":"sub1"')" ""
chk "계획 먼저: 서버가 안 붙은 세션은 막지 않음" "$(NENV=MARU_SURFACE=1 npre Bash q5)" ""
printf '{"v":1,"at":%s,"role":"assistant","text":"a"}\n' "$NOWS" >> "$NA/$NS.talk.jsonl"; rm -f "$NA/$NS".act.jsonl "$NA/$NS".gate
chk "계획 먼저: 답이 이미 적힌 턴(사용자 말 없는 알림 턴)은 막지 않음" "$(npre Bash q6)" ""

echo "== R38 체크리스트 끝맺음(Stop 훅 talk-log.sh assistant)"
NS=stoptest-1234
nstop() { local text=$1 extra=${2:-}; printf '{"session_id":"%s","hook_event_name":"Stop","last_assistant_message":"%s"%s}' "$NS" "$text" "$extra" | env -i PATH="$PATH" MARU_TOOL_DIRS="$(dirname "$(command -v "$PY")")" MARU_APP_SESSION=${NAPP:-$NS} ${NENV:-MARU_SURFACE=1 MARU_SURFACE_MCP=1} bash "$NR/scripts/talk-log.sh" assistant 2>/dev/null; }
sreset() { rm -f "$NA/$NS".stopchk "$NA/$NS.surf.jsonl"; printf '{"v":1,"at":%s,"role":"user","text":"q"}\n' "$NOWS" > "$NA/$NS.talk.jsonl"; }
sput() { printf '{"v":1,"op":"put","s":"%s","at":%s,"parts":[{"id":"steps","t":"steps","items":%s}]}\n' "$1" "$((NOWS * 1000 + ${3:-50}))" "$2" >> "$NA/$NS.surf.jsonl"; }
spatch() { printf '{"v":1,"op":"patch","s":"%s","at":%s,"patches":%s}\n' "$1" "$((NOWS * 1000 + 900))" "$2" >> "$NA/$NS.surf.jsonl"; }
sreset; sput bg-1 '[{"id":"s1","label":"세션에 맡기기","state":"run"},{"id":"s2","label":"보고","state":"ok"}]'
sout=$(nstop "넘겼어요.")
case "$sout" in '{"decision":"block","reason":"Maru checklist check'*'bg-1 steps.s1 \"세션에 맡기기\"'*) ok "끝맺음: 열린 항목이 남으면 한 번 막고 그 항목을 알린다" ;; *) bad "끝맺음 막기 [$sout]" ;; esac
case "$sout" in *'steps.s2'*) bad "끝맺음: 끝난 항목까지 알림" ;; *) ok "끝맺음: ok 항목은 알리지 않음" ;; esac
if grep -q '"role":"assistant","text":"넘겼어요."' "$NA/$NS.talk.jsonl"; then ok "끝맺음: 막아도 답 글은 바로 기록"; else bad "끝맺음: 답 기록 없음"; fi
spatch bg-1 '[{"id":"steps.s1","set":{"state":"ok"}}]'
chk "끝맺음: 다시 불린 Stop(stop_hook_active)은 막지 않음" "$(nstop "정리했어요." ',"stop_hook_active":true')" ""
if grep -q '정리했어요' "$NA/$NS.talk.jsonl"; then bad "끝맺음: 다시 불린 Stop 의 짧은 맺음말이 기록됨"; else ok "끝맺음: 다시 불린 Stop 의 짧은 맺음말은 기록하지 않음"; fi
sreset; sput bg-1 '[{"id":"s1","label":"a","state":"run"}]'; spatch bg-1 '[{"id":"s1","set":{"state":"ok"}}]'
chk "끝맺음: 점 없는 patch 로 끝낸 항목은 막지 않음" "$(nstop "끝")" ""
sreset; sput bg-1 '[{"id":"s1","label":"a","state":"run","task":"abc123"}]'
chk "끝맺음: 작업 id 가 달린(백그라운드) 항목은 막지 않음" "$(nstop "돌려요")" ""
sreset; sput bg-1 '[{"id":"s1","label":"옛 계획","state":"run"}]' 50; sput bg-2 '[{"id":"s1","label":"새 계획","state":"ok"}]' 60
chk "끝맺음: 앱이 버리는 앞 계획(R31)은 세지 않음" "$(nstop "됐어요")" ""
sreset; sput bg-1 '[{"id":"s1","label":"a","state":"wait"}]'
nstop "하나" >/dev/null; printf '{"v":1,"at":%s,"role":"user","text":"q"}\n' "$NOWS" >> "$NA/$NS.talk.jsonl"
chk "끝맺음: 한 턴에 한 번만 막는다" "$(nstop "둘")" ""
sreset; sput bg-1 '[{"id":"s1","label":"a","state":"wait"}]'
chk "끝맺음: 서버가 안 붙은 세션은 막지 않음" "$(NENV=MARU_SURFACE=1 nstop "셋")" ""
sreset; sput bg-1 '[{"id":"s1","label":"a","state":"wait"}]'; printf '{"v":1,"at":%s,"role":"assistant","text":"앞 답"}\n' "$NOWS" >> "$NA/$NS.talk.jsonl"
chk "끝맺음: 답이 이미 적힌 턴(알림 턴)은 막지 않음" "$(nstop "넷")" ""
sreset; printf '{"v":1,"op":"put","s":"bg-1","at":%s,"parts":[{"id":"steps","t":"steps","items":[{"id":"s1","label":"a","state":"run"}]}]}\n' "$((NOWS * 1000 - 60000))" > "$NA/$NS.surf.jsonl"
chk "끝맺음: 앞 턴의 서피스는 세지 않음" "$(nstop "다섯")" ""

# R32~R37 입력 부품(surface_ask): 서버를 띄워 두고 요청 파일을 확인한 뒤 서명한 답을 써 넣는다. openssl 이 없으면 건너뛴다
if command -v openssl >/dev/null 2>&1; then
  openssl genrsa -out "$T/k.pem" 2048 >/dev/null 2>&1
  SD=$T/sask; mkdir -p "$SD"; chmod 700 "$SD"
  KT=$(openssl rsa -in "$T/k.pem" -text -noout 2>/dev/null)
  out=$("$PY" -I - "$SRV" "$SD" "$KT" <<'PYEOF'
import json, os, re, subprocess, sys, time, hashlib
srv, d, kt = sys.argv[1], sys.argv[2], sys.argv[3]
def num(name):
    m = re.search(name + r":\s*\n((?:\s+[0-9a-f:]+\n)+)", kt + "\n")
    return int(m.group(1).replace(":", "").replace(" ", "").replace("\n", ""), 16)
n, dd = num("modulus"), num("privateExponent")
pub = format(n, "x"); assert len(pub) == 512
DI = bytes.fromhex("3031300d060960864801650304020105000420")
def sign(msg):
    em = b"\x00\x01" + b"\xff" * (256 - 3 - 51) + b"\x00" + DI + hashlib.sha256(msg).digest()
    return format(pow(int.from_bytes(em, "big"), dd, n), "x")
def stext(rid, act, parts, vals):
    l = ["maru-sask-v1", rid, act] + ([p["id"].encode().hex() + ":" + vals[p["id"]].encode().hex() for p in parts] if act == "answer" else [])
    return "\n".join(l).encode()
SID = "sask1234-test"
env = dict(os.environ, MARU_APP_SESSION=SID, MARU_SURF_DIR=d, MARU_ASK_PUB=pub)
res = []
def call(args, answer=None, pre=None, tool="surface_ask", kind="sask"):
    p = subprocess.Popen([sys.executable, "-I", srv], stdin=subprocess.PIPE, stdout=subprocess.PIPE, env=env, text=True)
    p.stdin.write(json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": tool, "arguments": args}}) + "\n"); p.stdin.flush()
    if answer:
        rq = os.path.join(d, SID + "." + kind + ".json"); t0 = time.time()
        req = {}
        while "id" not in req and time.time() - t0 < 5:
            time.sleep(0.05)
            try: req = json.load(open(rq))
            except (OSError, ValueError): req = {}
        if "id" not in req: p.kill(); raise SystemExit("no request")
        res.append(("req", oct(os.stat(rq).st_mode & 0o777), req["pid"] == p.pid, req["until"] - req["at"]))
        for a in answer(req):
            tmp = os.path.join(d, ".a.tmp"); open(tmp, "w").write(json.dumps(a)); os.replace(tmp, os.path.join(d, SID + "." + kind + ".ans.json")); time.sleep(0.8)
    out, _ = p.communicate(timeout=20)
    r = json.loads(out)["result"]
    return r["isError"], r["content"][0]["text"]
parts = [{"id": "env", "t": "select", "label": "어디에?", "options": ["staging", "production"], "rec": "staging"}, {"id": "note", "t": "field", "label": "메모", "opt": True}]
e, t = call({"s": "main", "parts": parts}); print("noon", e, "cannot show" in t)
open(os.path.join(d, SID + ".saskon"), "w").close()
def good(req):
    v = {"env": "production", "note": "로그인 고침"}
    return [{"v": 1, "id": req["id"], "action": "answer", "values": v, "sig": sign(stext(req["id"], "answer", req["parts"], v))}]
e, t = call({"s": "main", "title": "배포", "parts": parts}, good); print("answer", e, json.loads(t))
print("clean", sorted(x for x in os.listdir(d) if not x.endswith(".surf.jsonl")))
lines = [json.loads(x) for x in open(os.path.join(d, SID + ".surf.jsonl"))]
tb = lines[-1]["parts"][0]; print("record", lines[-1]["op"], lines[-1]["s"], tb["t"], tb["title"], tb["rows"])
def forged(req):
    v = {"env": "staging", "note": ""}
    bad = {"v": 1, "id": req["id"], "action": "answer", "values": v, "sig": sign(b"other")}
    off = {"v": 1, "id": req["id"], "action": "answer", "values": {"env": "dev", "note": ""}, "sig": sign(stext(req["id"], "answer", req["parts"], {"env": "dev", "note": ""}))}
    sk = {"v": 1, "id": req["id"], "action": "skip", "values": {}, "sig": sign(stext(req["id"], "skip", [], {}))}
    return [bad, off, sk]
e, t = call({"s": "main", "parts": parts}, forged); print("forged", e, json.loads(t)["action"])
lines = [json.loads(x) for x in open(os.path.join(d, SID + ".surf.jsonl"))]; print("skiprec", lines[-1]["parts"][0]["title"])
for a in [{"parts": []}, {"parts": [{"id": "a", "t": "select", "label": "x", "options": ["one"]}]}, {"parts": [{"id": "a", "t": "field", "label": "x\ny"}]},
          {"parts": [{"id": "a", "t": "field", "label": "x"}], "wait": 10}, {"parts": [{"id": "a", "t": "select", "label": "x", "options": ["a", "b"], "rec": "c"}]}]:
    e, t = call(a); print("reject", e)
open(os.path.join(d, SID + ".sask.json"), "w").write(json.dumps({"pid": os.getpid(), "until": time.time() + 100}))
e, t = call({"parts": [{"id": "a", "t": "field", "label": "x"}]}); print("busy", e, "already open" in t)
open(os.path.join(d, SID + ".sask.json"), "w").write(json.dumps({"pid": os.getpid(), "until": time.time() - 1}))
def skip1(req): return [{"v": 1, "id": req["id"], "action": "skip", "values": {}, "sig": sign(stext(req["id"], "skip", [], {}))}]
e, t = call({"parts": [{"id": "a", "t": "field", "label": "x"}]}, skip1); print("leftover", e, json.loads(t)["action"])
e, t = call({"parts": [{"id": "a", "t": "field", "label": "\ufeff"}]}); print("bom", e)
# 연결 카드(connect-card R1·R2): 같은 길로 요청을 쓰고 서명한 동작만 받는다
def conn(args, answer=None): return call(args, answer, tool="connect", kind="conn")
def csign(rid, act): return sign(("maru-conn-v1\n%s\n%s" % (rid, act)).encode())
def cact(act, *before):
    def f(req):
        seen.append({k: req.get(k) for k in ("v", "k", "name", "asked")})
        return [b(req) for b in before] + [{"v": 1, "id": req["id"], "action": act, "sig": csign(req["id"], act)}]
    return f
seen = []
e, t = conn({"kind": "calendar"}); print("cnoon", e, "can't be shown" in t)
open(os.path.join(d, SID + ".connon"), "w").close()
e, t = conn({"kind": "calendar", "asked": True}, cact("connected")); print("cok", e, json.loads(t)["action"], "Go on" in t, seen[-1])
e, t = conn({"kind": "connector", "name": " Gmail "}, cact("connected")); print("cconn", e, "End your turn" in t, seen[-1])
bad = lambda req: {"v": 1, "id": req["id"], "action": "connected", "sig": csign(req["id"], "skip")}
other = lambda req: {"v": 1, "id": req["id"], "action": "allow", "sig": csign(req["id"], "allow")}
e, t = conn({"kind": "automation", "name": "Notes"}, cact("skip", bad, other)); print("cforged", e, json.loads(t)["action"])
for a in [{}, {"kind": "disk"}, {"kind": "calendar", "name": "x"}, {"kind": "automation"}, {"kind": "automation", "name": "a\nb"}, {"kind": "automation", "name": "Notes!"}, {"kind": "screen", "asked": "yes"}, {"kind": "screen", "why": "x"}, {"kind": "connector", "name": "a" * 41}]:
    e, t = conn(a); print("creject", e)
print("cclean", [x for x in os.listdir(d) if ".conn." in x])
os.utime(os.path.join(d, SID + ".connon"), (time.time() - 60, time.time() - 60))
e, t = conn({"kind": "calendar"}); print("cold", e)
# 기다리는 동안 다른 요청에 답하고, 취소 알림을 받으면 답 없이 끝낸다
p = subprocess.Popen([sys.executable, "-I", srv], stdin=subprocess.PIPE, stdout=subprocess.PIPE, env=env, text=True)
def send(o): p.stdin.write(json.dumps(o) + "\n"); p.stdin.flush()
send({"jsonrpc": "2.0", "id": 7, "method": "tools/call", "params": {"name": "surface_ask", "arguments": {"s": "main", "parts": [{"id": "a", "t": "field", "label": "x"}]}}})
rq = os.path.join(d, SID + ".sask.json"); t0 = time.time()
while not os.path.exists(rq) and time.time() - t0 < 5: time.sleep(0.05)
send({"jsonrpc": "2.0", "id": 8, "method": "ping"})
send({"jsonrpc": "2.0", "id": 9, "method": "tools/call", "params": {"name": "surface_patch", "arguments": {"s": "main", "patches": [{"id": "x.y", "set": {"state": "ok"}}]}}})
send({"jsonrpc": "2.0", "id": 10, "method": "tools/call", "params": {"name": "surface_ask", "arguments": {"parts": [{"id": "a", "t": "field", "label": "x"}]}}})
got = [json.loads(p.stdout.readline())["id"] for _ in range(3)]
send({"jsonrpc": "2.0", "method": "notifications/cancelled", "params": {"requestId": 7}})
time.sleep(1.2); gone = not os.path.exists(rq)
out, _ = p.communicate(timeout=10)
lines = [json.loads(x) for x in open(os.path.join(d, SID + ".surf.jsonl"))]
print("during", got, gone, out.strip() == "", lines[-1]["parts"][0]["title"])
os.utime(os.path.join(d, SID + ".saskon"), (time.time() - 60, time.time() - 60))
e, t = call({"parts": [{"id": "a", "t": "field", "label": "x"}]}); print("stale", e, "cannot show" in t)
for r in res: print(*r)
PYEOF
)
  chk "R34 saskon 이 없으면 바로 실패" "$(printf '%s\n' "$out" | grep '^noon')" "noon True True"
  chk "R35 서명한 답은 도구 결과로" "$(printf '%s\n' "$out" | grep '^answer')" "answer False {'action': 'answer', 'values': {'env': 'production', 'note': '로그인 고침'}}"
  chk "R36 끝나면 요청·답 파일을 지운다(saskon 은 앱 것)" "$(printf '%s\n' "$out" | grep '^clean')" "clean ['sask1234-test.saskon']"
  chk "R37 답은 서피스에 표로 남는다" "$(printf '%s\n' "$out" | grep '^record')" "record put main table 배포 [['어디에?', 'production'], ['메모', '로그인 고침']]"
  chk "R35 위조 서명·선택지 밖 값은 버리고, 서명한 건너뛰기만 받는다" "$(printf '%s\n' "$out" | grep '^forged')" "forged False skip"
  chk "R37 건너뜀 기록" "$(printf '%s\n' "$out" | grep '^skiprec')" "skiprec 건너뜀"
  chk "R33 형식이 틀린 질문은 거부(5가지)" "$(printf '%s\n' "$out" | grep -c '^reject True')" 5
  chk "R34 열린 질문이 있으면 거부" "$(printf '%s\n' "$out" | grep '^busy')" "busy True True"
  chk "R34 끝난 서버가 남긴 요청 파일은 치우고 묻는다" "$(printf '%s\n' "$out" | grep '^leftover')" "leftover False skip"
  g() { printf '%s\n' "$out" | grep "^$1 "; }
  chk "연결 카드 R1: 표지가 없거나 낡으면 카드를 내지 않는다" "$(g cnoon; g cold)" "cnoon True True
cold True"
  chk "연결 카드 R1: 요청은 종류·이름만 싣고 서명한 답을 돌려준다" "$(g cok)" "cok False connected True {'v': 1, 'k': 'calendar', 'name': None, 'asked': True}"
  chk "연결 카드 R7: 서비스는 턴을 끝내라고 답한다" "$(g cconn)" "cconn False True {'v': 1, 'k': 'connector', 'name': 'Gmail', 'asked': False}"
  chk "연결 카드 R2: 서명이 틀리거나 모르는 동작이면 버리고 기다린다" "$(g cforged)" "cforged False skip"
  chk "연결 카드 R1: 모르는 종류·군더더기 인자 거부" "$(g creject | sort | uniq -c | tr -s ' ')" " 9 creject True"
  chk "연결 카드: 끝나면 요청·답 파일을 지운다" "$(g cclean)" "cclean []"
  chk "R33 BOM 뿐인 라벨은 서버도 거부(앱 trim 과 같다)" "$(printf '%s\n' "$out" | grep '^bom')" "bom True"
  chk "R36 기다리는 동안 ping·patch 에 답하고 두 번째 질문은 거부, 취소 알림이면 답 없이 끝내고 기록" "$(printf '%s\n' "$out" | grep '^during')" "during [8, 9, 10] True True 취소됨"
  chk "R34 saskon 이 30초 넘게 낡으면 실패" "$(printf '%s\n' "$out" | grep '^stale')" "stale True True"
  chk "R34 요청 파일: 모드 600, pid 는 서버, 기본 540초" "$(printf '%s\n' "$out" | grep '^req' | head -1)" "req 0o600 True 540"
else ok "입력 부품 시험 건너뜀(openssl 없음)"; fi

echo "$N 개 중 $([ $FAIL = 0 ] && echo 모두 통과 || echo 실패 있음)"
exit $FAIL
