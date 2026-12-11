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
PY=${PYTHON3:-python3}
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

put='{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"surface_put","arguments":{"s":"main","title":"작업","parts":[{"id":"plan","t":"steps","items":[{"id":"build","label":"빌드","state":"run"},{"id":"test","label":"시험","state":"wait"}]}]}}}'
patch='{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"surface_patch","arguments":{"s":"main","patches":[{"id":"plan.build","set":{"state":"ok"}},{"id":"plan.test","set":{"state":"run"}}]}}}'
out=$(printf '%s\n%s\n' "$put" "$patch" | run)
case "$out" in *'"text":"ok"'*'"text":"ok"'*) ok "put·patch 결과는 ok" ;; *) bad "put·patch 결과: $out" ;; esac
chk "줄 수(hello + put + patch)" "$(wc -l < "$F" | tr -d ' ')" 3
chk "첫 줄은 hello" "$(head -1 "$F" | cut -c1-24)" '{"v":1,"op":"hello","pid'
chk "둘째 줄은 put" "$(sed -n 2p "$F" | "$PY" -I -c 'import json,sys;o=json.loads(sys.stdin.read());print(o["op"],o["s"],o["at"]>0)')" "put main True"
chk "셋째 줄은 patch" "$(sed -n 3p "$F" | "$PY" -I -c 'import json,sys;o=json.loads(sys.stdin.read());print(o["op"],len(o["patches"]))')" "patch 2"
perm=$(stat -c %a "$F" 2>/dev/null || stat -f %Lp "$F"); chk "모드 600" "$perm" 600

before=$(wc -c < "$F")
badcall() { printf '%s\n' "{\"jsonrpc\":\"2.0\",\"id\":9,\"method\":\"tools/call\",\"params\":{\"name\":\"$1\",\"arguments\":$2}}" | run; }
for a in '{"s":"Main","parts":[]}' '{"s":"main","parts":[{"id":"BAD","t":"note","text":"x"}]}' '{"s":"main","parts":[{"id":"a","t":"chart"}]}' '{"s":"main"}'; do
  case "$(badcall surface_put "$a")" in *'"isError":true'*) ok "put 거부: $a" ;; *) bad "put 거부: $a" ;; esac
done
case "$(badcall surface_patch '{"s":"main","patches":[{"id":"a.b.c","set":{}}]}')" in *'"isError":true'*) ok "patch 거부: 나쁜 id" ;; *) bad "patch 나쁜 id" ;; esac
chk "거부된 호출은 아무것도 쓰지 않는다" "$(wc -c < "$F")" "$before"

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
assert c["args"][0]=="-I" and c["args"][1].endswith("scripts/surface_mcp.py") and c["env"]["MARU_APP_SESSION"]==sys.argv[3], c
if mode=="settings":
    al=json.loads(a[a.index("--settings")+1])["permissions"]["allow"]
    assert al==["mcp__maru__surface_put","mcp__maru__surface_patch"], al
if mode=="root":
    assert "hooks" not in json.loads(a[a.index("--settings")+1])
' "$T/argv.out" "$1" "${2:-}"; }
wrap "$T/work" MARU_APP_SESSION=wiretest-1234
if wrapcheck settings wiretest-1234 2>/dev/null; then ok "저장소 밖 세션: --mcp-config 와 permissions.allow"; else bad "배선(밖)"; fi
wrap "$T/work" MARU_APP_SESSION=wiretest-1234 MARU_NO_SURFACE_MCP=1
if wrapcheck none 2>/dev/null; then ok "MARU_NO_SURFACE_MCP=1: 붙이지 않음"; else bad "배선(끔)"; fi
wrap "$T/work" MARU_APP_SESSION=wiretest-1234 MARU_NO_SURFACE=1
if wrapcheck settings wiretest-1234 2>/dev/null; then ok "MARU_NO_SURFACE=1 은 지시문만 끈다(MCP 는 계속 붙는다)"; else bad "MARU_NO_SURFACE=1 배선"; fi
wrap "$T/work"
if wrapcheck none 2>/dev/null; then ok "앱 세션 아님: 붙이지 않음"; else bad "배선(앱 아님)"; fi
wrap "$R" MARU_APP_SESSION=roottest-1234
if wrapcheck root roottest-1234 2>/dev/null; then ok "저장소 루트 세션: --mcp-config 만(허용은 .claude/settings.json)"; else bad "배선(루트)"; fi

echo "$N 개 중 $([ $FAIL = 0 ] && echo 모두 통과 || echo 실패 있음)"
exit $FAIL
