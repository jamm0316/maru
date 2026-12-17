#!/bin/bash
# @MX:NOTE 개인·회사 칸 분리의 카나리 시험: 회사 칸 출력에 개인 카나리가 없고, 개인 칸에는 회사 줄이 [회사:이름] 으로 나오고, 회사 태그 줄이 회사 일지로 복사되는지
# @MX:SPEC docs/specs/memory-loop.md
# 시험: session-context·recall·기억 고르기 후보·아침 요약 입력·일지/수신함 쓰기. 모델은 부르지 않는다.
# 실제 홈·기억 폴더·data/·~/.claude 는 건드리지 않는다: HOME/MARU_*/CLAUDE_CONFIG_DIR 를 mktemp 폴더로 강제한다.
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
S=$REPO/scripts
REAL_HOME=${HOME:-}
T=$(mktemp -d 2>/dev/null) || { echo "mktemp 실패" >&2; exit 1; }
T=$(cd "$T" && pwd -P)
case "$T" in ""|/|"$REAL_HOME"|"$REPO"|"$REPO"/*) echo "임시 경로가 아님: $T — 종료" >&2; exit 1;; esac
trap 'case "$T" in /*/*) rm -rf "$T";; esac' EXIT

FAIL=0; N=0
ok()  { N=$((N+1)); echo "  ok   $*"; }
bad() { N=$((N+1)); FAIL=$((FAIL+1)); echo "  FAIL $*"; }
has()   { case "$1" in *"$2"*) return 0;; *) return 1;; esac; }
yes()   { if has "$2" "$3"; then ok "$1"; else bad "$1 (없음: $3)"; fi; }
no()    { if has "$2" "$3"; then bad "$1 (나옴: $3)"; else ok "$1"; fi; }

PY=$(command -v python3) || { echo "python3 없음" >&2; exit 1; }
slug_of() { printf '%s' "$1" | sed 's/[^A-Za-z0-9]/-/g'; }

# ---- 임시 세계: 개인(MARU_HOME, 기억, data) + 회사 x(claude, data)
export HOME=$T/home
PH=$T/maru; PD=$PH/data
SL=$(slug_of "$PH")
PM=$T/home/.claude/projects/$SL/memory
CROOT=$T/co
CM=$CROOT/x/claude/projects/$SL/memory; CD=$CROOT/x/data; CC=$CROOT/x/claude
mkdir -p "$PH" "$PD/state" "$PM/journal" "$CM/journal" "$CD/state" "$CC" "$T/work"
TODAY=$(date +%F)
PCAN=PCANARYZQ1; CCAN=CCANARYKX9
# 기억 파일 + 색인(옛 형식 색인이라 MEMORY.md 경로로 나온다)
mkmem() { # <폴더> <카나리> <낱말>
  printf -- '---\nname: %s\ndescription: %s %s 기억\nmetadata:\n  type: feedback\n---\n%s %s 본문\n' "$2" "$3" "$2" "$2" "$3" > "$1/$2.md"
  printf -- '- [%s](%s.md) — %s %s 기억\n' "$2" "$2" "$3" "$2" > "$1/MEMORY.md"
}
mkmem "$PM" $PCAN 개인용뱅쿠
mkmem "$CM" $CCAN 회사용뱅쿠
printf '# %s 일지\n\n## 09:00 w (aaaaaaaa)\n- [한 일] (5) %s 개인 일지\n' "$TODAY" $PCAN > "$PM/journal/$TODAY.md"
printf '# %s 일지\n\n## 09:00 w (bbbbbbbb)\n- [한 일] (5) @acme %s 회사 일지\n' "$TODAY" $CCAN > "$CM/journal/$TODAY.md"
printf 'mine|p1|개인 프로젝트\n' > "$PD/projects.txt"
printf 'acme|web|회사 프로젝트\n' > "$CD/projects.txt"
printf 'mine|9|%s 개인 할 일|프롬프트\n' $PCAN > "$PD/todos.txt"
printf 'acme|8|%s 회사 할 일|프롬프트\n' $CCAN > "$CD/todos.txt"
READS=$(printf '[{"space":"company/x","name":"Acme","mem":"%s","data":"%s"}]' "$CM" "$CD")
BAD_READS=$(printf '[{"space":"company/y","name":"Evil","mem":"%s","data":"%s"}]' "$PM" "$PD")   # 방어 사례: 회사 칸에 개인 경로가 넘어옴

ME() { env -i PATH="$PATH" HOME="$HOME" MARU_HOME="$PH" MARU_DATA="$PD" CLAUDE_CONFIG_DIR="$HOME/.claude" MEM="$PM" PROJECTS="$HOME/.claude/projects" MARU_SPACE=me MARU_SPACE_READS="$READS" MARU_PICK=0 "$@"; }
CO() { env -i PATH="$PATH" HOME="$HOME" MARU_HOME="$PH" MARU_DATA="$CD" CLAUDE_CONFIG_DIR="$CC" MEM="$CM" PROJECTS="$CC/projects" MARU_SPACE=company/x MARU_SPACE_NAME=Acme MARU_SPACE_READS="$BAD_READS" MARU_PICK=0 "$@"; }
INP="{\"cwd\":\"$T/work\",\"session_id\":\"abcd1234-0001\"}"

echo "== session-context"
OME=$(printf '%s' "$INP" | ME bash "$S/session-context.sh")
OCO=$(printf '%s' "$INP" | CO bash "$S/session-context.sh")
yes "개인 칸: 개인 일지" "$OME" $PCAN
yes "개인 칸: 회사 일지에 [회사:Acme]" "$OME" "[회사:Acme] - [한 일]"
yes "개인 칸: 회사 기억 색인" "$OME" "[회사:Acme] - [$CCAN]"
no  "회사 칸: 개인 카나리 없음(방어 READS 무시)" "$OCO" $PCAN
yes "회사 칸: 자기 일지" "$OCO" $CCAN
no  "회사 칸: [회사: 표시 없음" "$OCO" "[회사:"
yes "회사 칸: 회사 칸 안내 줄" "$OCO" "[Maru space] 회사 칸(Acme)입니다. 개인 기억·자료는 이 칸에서 볼 수 없습니다."
yes "회사 칸: 개인 질문 고정 문장" "$OCO" "이 칸에서는 개인 내용을 볼 수 없어요. 개인 칸에서 물어봐 주세요."
yes "회사 칸: 정한 목록이 없으면 읽지 않는다" "$OCO" "회사 일정은 설정에서 목록을 정하면 읽어요."
no  "개인 칸: 회사 칸 안내 줄 없음" "$OME" "[Maru space]"
OCOEN=$(printf '%s' "$INP" | CO env MARU_LANG=en bash "$S/session-context.sh")
yes "회사 칸(en): 안내 줄" "$OCOEN" "[Maru space] This is the company space (Acme)."
yes "회사 칸(en): 고정 문장" "$OCOEN" "Personal content isn't available here. Ask in your personal space."
printf '{"v":1,"space":"company/x","calendar":["AcmeCal"],"reminders":[]}\n' > "$CD/state/lists.json"
OCO2=$(printf '%s' "$INP" | CO bash "$S/session-context.sh")
yes "회사 칸: 정한 목록만 안내" "$OCO2" "캘린더: AcmeCal"
no  "회사 칸: 목록이 있으면 읽지 말라는 문장 없음" "$OCO2" "목록이 없습니다"
rm -f "$CD/state/lists.json"
[ ${#OME} -le 7500 ] && ok "개인 칸 출력 길이 상한 안(${#OME})" || bad "개인 칸 출력이 너무 김(${#OME})"

echo "== recall"
RME=$(ME "$PY" -I "$S/recall.py" query "$PM" "$PD" ko "" "$T/work" 개인용뱅쿠 회사용뱅쿠 $PCAN $CCAN 기억 본문 2>&1)
RCO=$(CO "$PY" -I "$S/recall.py" query "$CM" "$CD" ko "" "$T/work" 개인용뱅쿠 회사용뱅쿠 $PCAN $CCAN 기억 본문 2>&1)
[ -z "${SPACES_DEBUG:-}" ] || { echo "$RME"; echo "$RCO"; }
yes "개인 칸 recall: 개인 기억" "$RME" $PCAN
yes "개인 칸 recall: 회사 기억 [회사:Acme]" "$RME" "[회사:Acme]"
no  "회사 칸 recall: 개인 카나리 없음" "$RCO" $PCAN
yes "회사 칸 recall: 자기 기억" "$RCO" $CCAN
[ -f "$CD/state/recall-cache.json" ] && ok "회사 색인 캐시는 회사 data 에" || bad "회사 캐시 없음"
case "$(cat "$PD/state/recall-cache.json" 2>/dev/null)" in *$CCAN*) bad "개인 캐시에 회사 문서";; *) ok "개인 캐시에 회사 문서 없음";; esac
case "$(cat "$CD/state/recall-cache.json" 2>/dev/null)" in *$PCAN*) bad "회사 캐시에 개인 문서";; *) ok "회사 캐시에 개인 문서 없음";; esac

echo "== 찾은 기억 줄의 회사 꼬리표(읽기 화면 표지)"
RLM=$(ME "$PY" -I -c '
import sys, os
sys.path.insert(0, sys.argv[1])
import ctxdelta, json
out, ids, keys, rel = ctxdelta.search_block(sys.argv[2], "", {}, "", [], sys.argv[3], "ko", sys.argv[4], sys.argv[5], [], 0)
print(json.dumps([{"c": x.get("c"), "t": x["t"]} for x in rel], ensure_ascii=False))
' "$S" "개인용뱅쿠 회사용뱅쿠 $PCAN $CCAN 기억 본문" "$T/work" "$PD" "$PM" 2>&1)
yes "개인 칸: 회사 기억 항목에 회사 이름(c)" "$RLM" '"c": "Acme"'
yes "개인 칸: 항목 글에 [회사:Acme]" "$RLM" "[회사:Acme]"
RLC=$(CO "$PY" -I -c '
import sys, os
sys.path.insert(0, sys.argv[1])
import ctxdelta, json
out, ids, keys, rel = ctxdelta.search_block(sys.argv[2], "", {}, "", [], sys.argv[3], "ko", sys.argv[4], sys.argv[5], [], 0)
print(json.dumps([{"c": x.get("c"), "t": x["t"]} for x in rel], ensure_ascii=False))
' "$S" "개인용뱅쿠 회사용뱅쿠 $PCAN $CCAN 기억 본문" "$T/work" "$CD" "$CM" 2>&1)
no  "회사 칸: 항목에 회사 꼬리표(c) 없음" "$RLC" '"c": "Acme"'
no  "회사 칸: 개인 카나리 없음" "$RLC" $PCAN

echo "== 스킬 recall(대화 검색)"
SK=$REPO/.claude/skills/recall/search.py
mkdir -p "$HOME/.claude/projects/p1" "$CC/projects/c1"
printf '{"type":"user","message":{"content":"%s 대화검색어"},"sessionId":"s1","cwd":"/a","timestamp":"2026-12-17T01:00:00Z"}\n' $PCAN > "$HOME/.claude/projects/p1/s1.jsonl"
printf '{"type":"user","message":{"content":"%s 대화검색어"},"sessionId":"s2","cwd":"/b","timestamp":"2026-12-17T01:00:00Z"}\n' $CCAN > "$CC/projects/c1/s2.jsonl"
SME=$(ME CLAUDE_CONFIG_DIR="$HOME/.claude" "$PY" -I "$SK" 대화검색어 --days 3650)
SCO=$(CO "$PY" -I "$SK" 대화검색어 --days 3650)
yes "개인 칸 대화 검색: 회사 것도 [회사:Acme]" "$SME" "[회사:Acme]"
no  "회사 칸 대화 검색: 개인 카나리 없음" "$SCO" $PCAN
yes "회사 칸 대화 검색: 자기 것" "$SCO" $CCAN

echo "== mempick 후보(모델 호출 없음)"
PICK='import os, sys, datetime
sys.path.insert(0, sys.argv[1]); import recall, mempick
res = recall.recall(os.environ["MEM"], os.environ["MARU_DATA"], "뱅쿠", use_vec=False, today=datetime.date.today())
print(mempick.build_prompt("뱅쿠", "", "", recall.pick_cands()))
print("ENABLED=%s" % mempick.enabled())'
KME=$(ME "$PY" -I -c "$PICK" "$S"); KCO=$(CO "$PY" -I -c "$PICK" "$S")
yes "개인 칸 후보: 회사 후보(슬러그:파일)" "$KME" "x:$CCAN.md"
no  "회사 칸 후보: 개인 카나리 없음" "$KCO" $PCAN
yes "회사 칸 후보: 자기 기억" "$KCO" "$CCAN.md"
KNOACC=$(env -i PATH="$PATH" HOME="$HOME" MARU_SPACE=company/x MARU_DATA="$CD" MEM="$CM" "$PY" -I -c "$PICK" "$S")
yes "회사 칸인데 계정 폴더를 모르면 고르기 꺼짐" "$KNOACC" "ENABLED=False"

echo "== 아침 요약 입력"
BR='import os, sys, datetime
sys.path.insert(0, sys.argv[1]); import brief_run as br
got, _e = br.gather(os.environ["MARU_DATA"], ("todos", "journal", "decisions"), datetime.date.today(), "sid", set())
print("\n".join(x["text"] for x in got))'
BME=$(ME "$PY" -I -c "$BR" "$S"); BCO=$(CO "$PY" -I -c "$BR" "$S")
yes "개인 칸 요약: 개인 할 일" "$BME" $PCAN
yes "개인 칸 요약: 회사 할 일 [회사:Acme]" "$BME" "[회사:Acme] [acme]"
yes "개인 칸 요약: 회사 일지 [회사:Acme]" "$BME" "[회사:Acme] [한 일]"
no  "회사 칸 요약: 개인 카나리 없음" "$BCO" $PCAN
yes "회사 칸 요약: 자기 할 일" "$BCO" $CCAN

echo "== 쓰기: 일지·수신함"
printf 'done|5|acme|회사 태그 일을 함\ndone|5|mine|개인 태그 일을 함\ndone|5||태그 없는 일을 함\ndecision|6|acme/web|회사 프로젝트 결정\n' > "$T/journal.txt"
ME bash -c '. "$1/lib.sh" >/dev/null 2>&1; apply_journal "$2" abcd1234 lbl' _ "$S" "$T/journal.txt" >/dev/null 2>&1
PJ=$(cat "$PM/journal/$TODAY.md"); CJ=$(cat "$CM/journal/$TODAY.md")
yes "개인 일지: 회사 태그 줄" "$PJ" "회사 태그 일을 함"
yes "개인 일지: 개인 태그 줄" "$PJ" "개인 태그 일을 함"
yes "회사 일지에도: 회사 태그 줄" "$CJ" "회사 태그 일을 함"
yes "회사 일지에도: 회사 프로젝트 슬러그 줄" "$CJ" "@acme/web 회사 프로젝트 결정"
no  "회사 일지에 개인 태그 줄 없음" "$CJ" "개인 태그 일을 함"
no  "회사 일지에 태그 없는 줄 없음(판정 못 하면 개인에만)" "$CJ" "태그 없는 일을 함"
# 회사 칸 회고는 자기 MEM 에만(방어 READS 가 있어도 개인 일지가 안 바뀐다)
BEFORE=$(cat "$PM/journal/$TODAY.md")
printf 'done|5|mine|회사칸이 쓴 줄\n' > "$T/j2.txt"
CO bash -c '. "$1/lib.sh" >/dev/null 2>&1; apply_journal "$2" cccc1234 lbl' _ "$S" "$T/j2.txt" >/dev/null 2>&1
[ "$(cat "$PM/journal/$TODAY.md")" = "$BEFORE" ] && ok "회사 칸 쓰기는 개인 일지를 안 건드림" || bad "회사 칸이 개인 일지를 바꿈"
# maru remember (inbox.py)
printf '회사 일은 이렇게 한다\n' | ME "$PY" -I "$S/inbox.py" add "$PD" acme >/dev/null 2>&1
printf '개인 일은 이렇게 한다\n' | ME "$PY" -I "$S/inbox.py" add "$PD" mine >/dev/null 2>&1
yes "remember: 개인 수신함" "$(cat "$PD/state/inbox.txt")" "@acme 회사 일은"
yes "remember: 회사 태그 줄은 회사 수신함에도" "$(cat "$CD/state/inbox.txt" 2>/dev/null)" "@acme 회사 일은"
no  "remember: 개인 태그 줄은 회사 수신함에 없음" "$(cat "$CD/state/inbox.txt" 2>/dev/null)" "개인 일은"
printf '회사 일은 이렇게 한다\n' | ME "$PY" -I "$S/inbox.py" drop "$PD" acme >/dev/null 2>&1
no  "remember --undo: 회사 수신함에서도 뺌" "$(cat "$CD/state/inbox.txt" 2>/dev/null)" "@acme 회사 일은"

# 셸 프로필이 CLAUDE_CONFIG_DIR 를 덮은 경우의 방어: MARU_SPACE=company/x 인데 계정 폴더가 .../x/claude 가 아니면 모델·개인 읽기를 하지 않는다
MM() { env -i PATH="$PATH" HOME="$HOME" MARU_SPACE="$1" CLAUDE_CONFIG_DIR="$2" "$PY" -I -c "import sys; sys.path.insert(0, '$S'); import spaces, mempick; print(spaces.config_mismatch(), mempick.enabled())"; }
yes "방어: 회사 칸 + 맞는 계정 폴더 = 정상" "$(MM company/x "$CC")" "False True"
yes "방어: 회사 칸 + 개인 계정 폴더 = 불일치, 모델 안 부름" "$(MM company/x "$HOME/.claude")" "True False"
yes "방어: 회사 칸 + 계정 폴더 없음 = 모델 안 부름" "$(MM company/x "")" "True False"
yes "방어: 개인 칸은 그대로" "$(MM me "$HOME/.claude")" "False True"
# 회사 칸의 maru open/tell 요청 채널은 자기 MARU_DATA(저장소 data 가 아니다). 개인 칸은 저장소 data
RB() { env -i PATH="$PATH" HOME="$HOME" MARU_SPACE="$1" MARU_DATA="$2" CLAUDE_CONFIG_DIR="$3" "$PY" -I -c "import sys; sys.path.insert(0, '$S'); import child; print(child.req_base())"; }
yes "요청 채널: 회사 칸은 회사 data" "$(RB company/x "$CD" "$CC")" "$CD"
yes "요청 채널: 개인 칸은 저장소 data" "$(RB me "$PD" "$HOME/.claude")" "$REPO/data"
yes "요청 채널: 계정 폴더가 어긋난 회사 칸은 회사 data 를 쓰지 않는다" "$(RB company/x "$CD" "$HOME/.claude")" "$REPO/data"

echo "== 회사 칸 하위 세션 길: 요청·작업 공간 목록·보고·훅 상태는 회사 data 아래에만"
# 스크립트를 임시 저장소($PH)로 복사해 돌린다: child.py·훅이 저장소 data 로 $PD 를 쓰게(진짜 저장소 data 는 건드리지 않는다)
cp -R "$S" "$PH/scripts"
HEXK=$(printf 'a%.0s' $(seq 1 64)); SESS=abcd1234-aaaa-bbbb
COX() { env -i PATH="$PATH" HOME="$HOME" MARU_HOME="$PH" MARU_DATA="$CD" CLAUDE_CONFIG_DIR="$CC" MARU_SPACE=company/x MARU_APP_SESSION="$SESS" MARU_REQ_KEY="$HEXK" MARU_WS=wsparent01 MARU_ASK=0 "$@"; }
printf '{"workspaces":[{"id":"aaaaaaaaaaaaaaa1","parentId":"wsparent01","title":"PERSONALCANARY","cwd":"%s"}]}\n' "$T/work" > "$PD/workspaces.json"
printf '{"workspaces":[{"id":"bbbbbbbbbbbbbbb1","parentId":"wsparent01","title":"COMPANYKID","cwd":"%s","space":"company/x"}]}\n' "$T/work" > "$CD/workspaces.json"
PBEFORE=$(cd "$PD" && find . -type f | sort | tr '\n' ' ')
printf '브리핑 본문\n' | COX "$PY" -I "$PH/scripts/child.py" open "$T/work" --title t1 >/dev/null 2>&1
yes "maru open: 요청 파일이 회사 data 에 생김" "$(ls "$CD/state/app/requests" 2>/dev/null)" ".json"
LST=$(COX "$PY" -I "$PH/scripts/child.py" ws-list 2>&1)
yes "ws list: 회사 칸 작업 공간 목록을 읽음" "$LST" COMPANYKID
no  "ws list: 개인 칸 작업 공간 이름이 안 나옴" "$LST" PERSONALCANARY
printf '{"hook_event_name":"Stop","last_assistant_message":"회사 보고 본문"}' | env -i PATH="$PATH" HOME="$HOME" MARU_HOME="$PH" MARU_DATA="$CD" CLAUDE_CONFIG_DIR="$CC" MARU_SPACE=company/x MARU_PARENT_WS=wsparent01 MARU_WS=bbbbbbbbbbbbbbb1 "$PY" -I "$PH/scripts/child.py" report-write "$T/projects" "$T/work" >/dev/null 2>&1
yes "보고: 회사 data 의 reports 에 씀" "$(ls "$CD/state/app/reports/wsparent01" 2>/dev/null)" "bbbbbbbbbbbbbbb1"
printf '{}' | COX bash "$PH/scripts/agent-state.sh" busy >/dev/null 2>&1
[ -f "$CD/state/app/$SESS.json" ] && ok "훅 상태: 회사 data 에 씀" || bad "훅 상태 파일이 회사 data 에 없음"
RD=$(COX bash "$PH/scripts/child-reports.sh" 2>&1)
yes "보고 읽기 훅: 회사 data 의 보고를 읽음" "$RD" "회사 보고 본문"
PAFTER=$(cd "$PD" && find . -type f | sort | tr '\n' ' ')
[ "$PBEFORE" = "$PAFTER" ] && ok "개인 data 에는 새 파일이 없음" || bad "개인 data 가 바뀜: $PAFTER"
# 칸 변수가 어긋나면(계정 폴더가 회사 것이 아니면) 회사 data 를 쓰지 않는다
SESS2=abcd1234-cccc-dddd
printf '{}' | env -i PATH="$PATH" HOME="$HOME" MARU_HOME="$PH" MARU_DATA="$CD" CLAUDE_CONFIG_DIR="$HOME/.claude" MARU_SPACE=company/x MARU_APP_SESSION="$SESS2" bash "$PH/scripts/agent-state.sh" busy >/dev/null 2>&1
[ ! -f "$CD/state/app/$SESS2.json" ] && ok "어긋난 칸 변수: 회사 data 에 안 씀" || bad "어긋난 칸 변수인데 회사 data 에 씀"

# 새벽 정리: 회사 목록(active 이고 기억 폴더가 있는 회사만), 회사 칸의 작업 폴더·사용량 게이트가 개인 경로를 쓰지 않는다
mkdir -p "$CROOT/y/claude" "$CROOT/y/data" "$CROOT/z/claude/projects/$SL/memory" "$CROOT/z/data"
printf '{"v":1,"companies":[{"slug":"x","name":"Acme\\tX","state":"active"},{"slug":"y","name":"NoMem","state":"active"},{"slug":"z","name":"Old","state":"archived"},{"slug":"Bad/..","name":"B","state":"active"}]}' > "$PD/spaces.json"
DL=$("$PY" -I "$S/spaces.py" dream-list "$PD" "$CROOT" "$PH")
[ "$DL" = "$(printf 'x\tAcme X\t%s\t%s' "$CC" "$CD")" ] && ok "dream-list: active 이고 기억 폴더가 있는 회사만" || bad "dream-list: $DL"
[ -z "$("$PY" -I "$S/spaces.py" dream-list "$PD/none" "$CROOT" "$PH" 2>/dev/null)" ] && ok "dream-list: spaces.json 이 없으면 빈 목록" || bad "dream-list 빈 목록 아님"
W1=$(env -i PATH="$PATH" HOME="$HOME" MARU_HOME="$PH" MARU_DATA="$CD" CLAUDE_CONFIG_DIR="$CC" MARU_SPACE=company/x bash -c ". '$S/lib.sh' >/dev/null 2>&1; printf %s \"\$MARU_WORK\"")
[ "$W1" = "$CD/work" ] && ok "회사 칸 작업 폴더는 그 회사 data 아래" || bad "회사 칸 작업 폴더: $W1"
W2=$(env -i PATH="$PATH" HOME="$HOME" MARU_HOME="$PH" MARU_DATA="$PD" bash -c ". '$S/lib.sh' >/dev/null 2>&1; printf %s \"\$MARU_WORK\"")
[ "$W2" = "$HOME/.maru-work" ] && ok "개인 칸 작업 폴더는 그대로" || bad "개인 칸 작업 폴더: $W2"
printf '{"v":1,"at":%s,"five_hour":{"pct":99,"resets_at":%s},"seven_day":{"pct":1,"resets_at":%s}}' "$(date +%s)" "$(( $(date +%s) + 3600 ))" "$(( $(date +%s) + 3600 ))" > "$PH/data/usage.json"
mkdir -p "$PH/scripts" && cp "$S/lib.sh" "$PH/scripts/lib.sh"
G1=$(env -i PATH="$PATH" HOME="$HOME" MARU_HOME="$PH" MARU_DATA="$CD" CLAUDE_CONFIG_DIR="$CC" MARU_SPACE=company/x bash -c ". '$PH/scripts/lib.sh' >/dev/null 2>&1; usage_gate; echo rc=\$?")
G2=$(env -i PATH="$PATH" HOME="$HOME" MARU_HOME="$PH" MARU_DATA="$PD" MARU_SPACE=me bash -c ". '$PH/scripts/lib.sh' >/dev/null 2>&1; usage_gate; echo rc=\$?")
has "$G1" "rc=0" && ok "회사 칸 사용량 게이트는 개인 usage.json 을 읽지 않고 열린다" || bad "회사 칸 게이트: $G1"
has "$G2" "rc=1" && ok "개인 칸 사용량 게이트는 그대로 닫힌다" || bad "개인 칸 게이트: $G2"
rm -f "$PH/data/usage.json"

# 회사 칸에도 마루 공통 정책(CLAUDE.md 마루 블록·전역 스킬)을 같은 원본으로 깐다(scripts/claude-assets.sh)
mkdir -p "$HOME/.claude/skills/recall"; printf 'PERSONALSKILLCANARY\n' > "$HOME/.claude/skills/recall/SKILL.md"; printf 'PERSONALMDCANARY\n' > "$HOME/.claude/CLAUDE.md"
ASSET() { env -i PATH="$PATH" HOME="$HOME" MARU_HOME="$REPO" MARU_DATA="$PD" MARU_LANG="${1:-ko}" bash "$S/claude-assets.sh" "$CC" "$CD" "$CM" >/dev/null 2>&1; }
printf '내 글 앞\n' > "$CC/CLAUDE.md"
ASSET ko; rc=$?
[ $rc -eq 0 ] && ok "회사 칸 claude-assets 성공" || bad "claude-assets rc=$rc"
MD=$(cat "$CC/CLAUDE.md")
yes "회사 CLAUDE.md 에 마루 블록" "$MD" "<!-- maru:begin -->"
yes "회사 CLAUDE.md 의 블록 밖 사용자 글 보존" "$MD" "내 글 앞"
yes "회사 블록의 기억 색인은 그 회사 기억 폴더" "$MD" "$CM/MEMORY.md"
yes "회사 블록의 스킬 폴더는 회사 claude 아래" "$MD" "$CC/skills/korean-plain-writing/"
no "회사 블록에 개인 CLAUDE.md 내용이 없다" "$MD" PERSONALMDCANARY
no "회사 블록에 개인 기억 경로가 없다" "$MD" "$PM"
[ -f "$CC/skills/recall/.maru" ] && [ -f "$CC/skills/korean-plain-writing/.maru" ] && ok "회사 칸에 recall·korean-plain-writing 복사(.maru 표식)" || bad "회사 칸 스킬 복사 안 됨"
no "회사 recall 스킬은 개인 복사본이 아니라 저장소 원본" "$(cat "$CC/skills/recall/SKILL.md")" PERSONALSKILLCANARY
H1=$(cksum < "$CC/CLAUDE.md"); ASSET ko; H2=$(cksum < "$CC/CLAUDE.md")
[ "$H1" = "$H2" ] && [ "$(grep -c 'maru:begin' "$CC/CLAUDE.md")" = 1 ] && ok "다시 돌려도 같다(멱등, 블록 하나)" || bad "멱등 아님"
printf '내 글 뒤\n' >> "$CC/CLAUDE.md"; sed -i.bak 's/기억 색인은/OLDWORDING/' "$CC/CLAUDE.md"; rm -f "$CC/CLAUDE.md.bak"; ASSET ko
MD=$(cat "$CC/CLAUDE.md")
yes "낡은 블록은 새 글로 교체" "$MD" "기억 색인은"; no "교체 뒤 옛 글 없음" "$MD" OLDWORDING; yes "블록 밖 뒷글 보존" "$MD" "내 글 뒤"
mkdir -p "$CC/skills/recall"; rm -f "$CC/skills/recall/.maru"; printf 'USERSKILL\n' > "$CC/skills/recall/SKILL.md"; ASSET ko
[ "$(cat "$CC/skills/recall/SKILL.md")" = USERSKILL ] && ok "표식 없는 같은 이름 스킬은 건드리지 않음" || bad "사용자 스킬을 덮어씀"
rm -rf "$CC/skills/recall"; mkdir -p "$CC/skills/recall"; printf 'old\n' > "$CC/skills/recall/x.txt"; echo m > "$CC/skills/recall/.maru"; ASSET ko
[ ! -e "$CC/skills/recall/x.txt" ] && [ -f "$CC/skills/recall/SKILL.md" ] && ok "표식 있는 스킬은 원본으로 덮어씀" || bad "표식 있는 스킬 갱신 안 됨"
rm -rf "$CC/skills" "$CC/CLAUDE.md"; ASSET en
yes "영어 설치는 영어 블록" "$(cat "$CC/CLAUDE.md")" "Reply to the user in English"
[ ! -e "$CC/skills/korean-plain-writing" ] && [ -f "$CC/skills/recall/.maru" ] && ok "영어 설치는 korean-plain-writing 을 깔지 않음" || bad "영어 설치 스킬 목록"
rm -rf "$CC/skills" "$CC/CLAUDE.md" "$HOME/.claude/skills" "$HOME/.claude/CLAUDE.md"

# 링크 함정: 회사 claude 폴더 안의 링크가 개인 파일을 가리켜도 읽어 백업하거나 덮지 않는다
LT=$T/linktrap; mkdir -p "$LT/personal-skill"; printf 'PERSONALTRAP\n' > "$LT/personal.md"; printf 'PSK\n' > "$LT/personal-skill/SKILL.md"
rm -rf "$CC/skills" "$CC/CLAUDE.md" "$CC/CLAUDE.md.maru-tmp" "$CD/backups"; mkdir -p "$CC" "$CD"
ln -s "$LT/personal.md" "$CC/CLAUDE.md"; ln -s "$LT/personal.md" "$CC/CLAUDE.md.maru-tmp"; mkdir -p "$CC/skills"; ln -s "$LT/personal-skill" "$CC/skills/recall"
ASSET ko
[ "$(cat "$LT/personal.md")" = PERSONALTRAP ] && ok "링크 함정: 개인 파일이 바뀌지 않음" || bad "링크 함정: 개인 파일이 바뀜"
[ "$(cat "$LT/personal-skill/SKILL.md")" = PSK ] && [ ! -e "$LT/personal-skill/.maru" ] && ok "링크 함정: 개인 스킬 폴더에 쓰지 않음" || bad "링크 함정: 개인 스킬 폴더에 씀"
no "링크 함정: 개인 내용이 회사 백업으로 복사되지 않음" "$(cat "$CD"/backups/* 2>/dev/null)" PERSONALTRAP
# 링크 tmp 만 있고 CLAUDE.md 는 실제 파일: tmp 링크는 지우고 새로 만들어 개인 파일은 그대로
rm -f "$CC/CLAUDE.md"; printf '내 글\n' > "$CC/CLAUDE.md"; rm -rf "$CC/skills"
"$PY" -I "$S/maru_config.py" claude-md --file "$CC/CLAUDE.md" --block-file "$S/../README.md" --backup-dir "$CD/backups" >/dev/null 2>&1
ln -s "$LT/personal.md" "$CC/CLAUDE.md.maru-tmp"
"$PY" -I "$S/maru_config.py" claude-md --file "$CC/CLAUDE.md" --block-file "$S/../README.md" --backup-dir "$CD/backups" >/dev/null 2>&1
[ "$(cat "$LT/personal.md")" = PERSONALTRAP ] && ok "링크 tmp: 따라가서 쓰지 않음" || bad "링크 tmp 를 따라가 개인 파일을 덮음"
rm -rf "$CC/skills" "$CC/CLAUDE.md" "$CC/CLAUDE.md.maru-tmp" "$CD/backups"

echo
if [ $FAIL -eq 0 ]; then echo "test-spaces: $N 통과"; exit 0; else echo "test-spaces: $FAIL/$N 실패"; exit 1; fi
