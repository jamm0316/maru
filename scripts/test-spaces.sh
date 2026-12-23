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
print(mempick.pick_prompt("뱅쿠", recall.pick_cands()))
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
no  "개인 일지: 회사 태그 줄은 개인에 없음(회사 일지가 원본)" "$PJ" "회사 태그 일을 함"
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
no  "remember: 회사 태그 줄은 개인 수신함에 없음(회사가 원본)" "$(cat "$PD/state/inbox.txt" 2>/dev/null)" "@acme 회사 일은"
yes "remember: 회사 태그 줄은 회사 수신함에도" "$(cat "$CD/state/inbox.txt" 2>/dev/null)" "@acme 회사 일은"
no  "remember: 개인 태그 줄은 회사 수신함에 없음" "$(cat "$CD/state/inbox.txt" 2>/dev/null)" "개인 일은"
printf '회사 일은 이렇게 한다\n' | ME "$PY" -I "$S/inbox.py" drop "$PD" acme >/dev/null 2>&1
no  "remember --undo: 회사 수신함에서도 뺌" "$(cat "$CD/state/inbox.txt" 2>/dev/null)" "@acme 회사 일은"

echo "== 소속과 원본: 할 일·프로젝트는 주인 칸 data 에, 개인 칸은 둘 다 읽는다"
printf 'acme|7|회사 새 할 일|회사 일 이어서\nmine|6|개인 새 할 일|개인 일 이어서\nacme/web|5|회사 프로젝트 할 일|\n' > "$T/todos.stage"
ME bash -c '. "$1/lib.sh" >/dev/null 2>&1; log() { :; }; apply_todos "$2" merge' _ "$S" "$T/todos.stage" >/dev/null 2>&1
yes "할 일: 회사 태그 줄은 회사 목록에" "$(cat "$CD/todos.txt")" "acme|7|회사 새 할 일"
yes "할 일: 회사 프로젝트 슬러그 유지(회사 레지스트리로 확인)" "$(cat "$CD/todos.txt")" "acme/web|5|회사 프로젝트 할 일"
no  "할 일: 개인 목록에 회사 줄 없음" "$(cat "$PD/todos.txt")" "회사 새 할 일"
yes "할 일: 개인 태그 줄은 개인 목록에" "$(cat "$PD/todos.txt")" "개인 새 할 일"
yes "할 일: 회사 추천도 회사 목록으로" "$(cat "$CD/suggestions.txt" 2>/dev/null)" "회사 일 이어서"
no  "할 일: 개인 추천에 회사 프롬프트 없음" "$(cat "$PD/suggestions.txt" 2>/dev/null)" "회사 일 이어서"
[ ! -e "$CD/todo-src.txt" ] || ! grep -q "회사" "$CD/todo-src.txt" && ok "할 일: 회사 몫에 개인 세션 출처를 적지 않음" || bad "회사 todo-src 에 개인 세션"
[ ! -d "$CD/state/lock.d" ] && ok "할 일: 회사 잠금을 풀고 끝남" || bad "회사 잠금이 남음"
OUT=$(ME "$PY" -I "$S/todo_cli.py")
yes "maru todo(개인 칸): 회사 할 일도 보임" "$OUT" "회사 새 할 일"
OUT=$(CO "$PY" -I "$S/todo_cli.py")
yes "maru todo(회사 칸): 회사 할 일" "$OUT" "회사 새 할 일"
no  "maru todo(회사 칸): 개인 할 일 없음" "$OUT" "개인 새 할 일"
# 프로젝트 등록: 회사 레지스트리에 있는 태그의 새 슬러그는 회사로, 처음 보는 태그는 개인 + 소속 질문
OUT=$(ME bash -c '. "$1/lib.sh" >/dev/null 2>&1; log() { :; }; project_add acme api "회사 API"' _ "$S" 2>&1)
yes "project add: 회사 태그는 회사 레지스트리에" "$(cat "$CD/projects.txt")" "acme|api|회사 API"
no  "project add: 개인 레지스트리에 회사 줄 없음" "$(cat "$PD/projects.txt")" "acme|api"
yes "project add: 결과 문장에 그 줄 제목" "$OUT" "회사 API"
ME bash -c '. "$1/lib.sh" >/dev/null 2>&1; log() { :; }; project_add newtag p "새 태그 일"' _ "$S" >/dev/null 2>&1
yes "project add: 처음 보는 태그는 개인에" "$(cat "$PD/projects.txt")" "newtag|p|"
yes "project add: 처음 보는 태그는 소속 질문에" "$(cat "$PD/state/space-ask.txt" 2>/dev/null)" "|newtag"
ME bash -c '. "$1/lib.sh" >/dev/null 2>&1; log() { :; }; project_add mine p2 "개인 둘째"' _ "$S" >/dev/null 2>&1
no  "project add: 이미 개인인 태그는 묻지 않음" "$(cat "$PD/state/space-ask.txt" 2>/dev/null)" "|mine"
OUT=$(ME bash -c '. "$1/lib.sh" >/dev/null 2>&1; open_projects_text' _ "$S")
yes "열린 프로젝트(개인 칸): 회사 프로젝트도" "$OUT" "acme/web"
OUT=$(CO bash -c '. "$1/lib.sh" >/dev/null 2>&1; open_projects_text' _ "$S")
no  "열린 프로젝트(회사 칸): 개인 프로젝트 없음" "$OUT" "mine/p1"
# 결정(designdoc): 회사 프로젝트 문서는 회사 data 에
printf '회사 결정 한 줄\n' | ME env MARU_LANG=ko bash -c '. "$1/lib.sh" >/dev/null 2>&1; _design_py decide acme/web' _ "$S" >/dev/null 2>&1
yes "decide: 회사 프로젝트 문서는 회사 data" "$(cat "$CD/projects/acme/web/design.md" 2>/dev/null)" "회사 결정 한 줄"
[ ! -e "$PD/projects/acme" ] && ok "decide: 개인 data 에 회사 문서 없음" || bad "개인 data 에 회사 문서가 생김"
printf '섞인 결정\n' | ME bash -c '. "$1/lib.sh" >/dev/null 2>&1; _design_py decide acme/web,mine/p1' _ "$S" >/dev/null 2>&1
[ $? -ne 0 ] && ok "decide: 개인·회사 섞인 키는 거부" || bad "섞인 키를 적음"
# 칸 변수 없는 개인 실행(launchd 새벽 정리): spaces.json 으로 같은 목록을 만든다
printf '{"v":1,"companies":[{"slug":"x","name":"Acme","state":"active"}]}' > "$PD/spaces.json"
NOENV() { env -i PATH="$PATH" HOME="$HOME" MARU_HOME="$PH" MARU_DATA="$PD" MARU_COMPANY_ROOT="$CROOT" MEM="$PM" "$@"; }
OUT=$(NOENV "$PY" -I "$S/spaces.py" data-dirs)
yes "칸 변수 없는 개인 실행: 회사 data 를 안다" "$OUT" "$CD"
OUT=$(env -i PATH="$PATH" HOME="$HOME" MARU_HOME="$PH" MARU_DATA="$CD" MARU_COMPANY_ROOT="$CROOT" CLAUDE_CONFIG_DIR="$CC" "$PY" -I "$S/spaces.py" data-dirs)
[ -z "$OUT" ] && ok "회사 계정 폴더로 도는 실행은 목록 없음" || bad "회사 실행이 회사 목록을 만듦: $OUT"
OUT=$(env -i PATH="$PATH" HOME="$HOME" MARU_HOME="$PH" MARU_COMPANY_ROOT="$CROOT" "$PY" -I "$S/spaces.py" data-dirs)
yes "MARU_DATA 를 export 하지 않은 셸(앱 밖 maru space): 기본 data 로 회사를 안다" "$OUT" "$CD"
grep -ln 'type log' "$S"/*.sh "$S/../bin/maru" 2>/dev/null | grep -qv /test- && bad "type log 는 맥 /usr/bin/log 도 참이 된다(declare -F log)" || ok "log 확인은 함수만 본다"
# 옮기기: 개인에 남은 회사 소속 줄(adopt 로 소속을 정한 태그)을 회사 원본으로
printf 'mine|p1|개인 프로젝트\nold|a|옛 회사 일\nmine|p2|개인 둘째\n' > "$PD/projects.txt"
printf 'old/a|8|옛 회사 할 일|옛 일 이어서\nmine|5|남을 개인 일|\n' > "$PD/todos.txt"
printf 'old/a|6|옛 회사 확인|\nmine|5|남을 개인 확인|\n' > "$PD/todos-maru.txt"
printf '%s|done|old/a|옛 끝낸 일\n%s|done|mine|개인 끝낸 일\n' "$(date +%s)" "$(date +%s)" > "$PD/todo-done.txt"
printf '{"old/a":{"status":"open"},"mine/p1":{"status":"open"}}' > "$PD/project-state.json"
mkdir -p "$PD/projects/old/a"; printf '# 옛 문서\n' > "$PD/projects/old/a/design.md"
printf '@old/a 옛 회사 규칙\n@mine 개인 규칙\n' > "$PD/state/inbox.txt"
printf '\n## 10:00 w (cccccccc)\n- [한 일] (5) @old/a 옛 회사 일지 줄\n- [한 일] (5) @mine 개인 일지 줄\n' >> "$PM/journal/$TODAY.md"
OUT=$(NOENV bash -c '. "$1/lib.sh" >/dev/null 2>&1; MARU_SPACE_MOVE_TRIES=1 space_move adopt x old' _ "$S" 2>&1)
yes "adopt: 결과 ok" "$OUT" "ok "
yes "adopt: 프로젝트 줄이 회사 레지스트리로" "$(cat "$CD/projects.txt")" "old|a|옛 회사 일"
no  "adopt: 개인 레지스트리에서 빠짐" "$(cat "$PD/projects.txt")" "old|a"
yes "adopt: 할 일이 회사로" "$(cat "$CD/todos.txt")" "옛 회사 할 일"
[ "$(cat "$PD/todos-maru.txt")" = "mine|5|남을 개인 확인|" ] && grep -q "옛 회사 확인" "$CD/todos-maru.txt" && ok "adopt: 마루 몫도 회사로" || bad "adopt: 마루 몫이 안 옮겨짐"
no  "adopt: 개인 할 일에서 빠짐" "$(cat "$PD/todos.txt")" "옛 회사 할 일"
yes "adopt: 개인 할 일 남음" "$(cat "$PD/todos.txt")" "남을 개인 일"
yes "adopt: 완료 표시가 회사로" "$(cat "$CD/todo-done.txt")" "옛 끝낸 일"
no  "adopt: 개인 완료 표시에서 빠짐" "$(cat "$PD/todo-done.txt")" "옛 끝낸 일"
yes "adopt: 프로젝트 상태가 회사로" "$(cat "$CD/project-state.json")" "old/a"
no  "adopt: 개인 프로젝트 상태에서 빠짐" "$(cat "$PD/project-state.json")" "old/a"
[ -f "$CD/projects/old/a/design.md" ] && [ ! -e "$PD/projects/old/a" ] && ok "adopt: 설계 문서 폴더가 회사로" || bad "설계 문서가 안 옮겨짐"
yes "adopt: 수신함 줄이 회사로" "$(cat "$CD/state/inbox.txt")" "옛 회사 규칙"
no  "adopt: 개인 수신함에서 빠짐" "$(cat "$PD/state/inbox.txt")" "옛 회사 규칙"
yes "adopt: 일지 줄이 회사 일지로" "$(cat "$CM/journal/$TODAY.md")" "옛 회사 일지 줄"
no  "adopt: 개인 일지에서 빠짐" "$(cat "$PM/journal/$TODAY.md")" "옛 회사 일지 줄"
yes "adopt: 개인 일지 줄은 남음" "$(cat "$PM/journal/$TODAY.md")" "개인 일지 줄"
ls "$PD/backups"/space-move-personal-*.tgz >/dev/null 2>&1 && ok "adopt: 개인 백업을 남김" || bad "개인 백업 없음"
[ ! -d "$PD/state/lock.d" ] && [ ! -d "$CD/state/lock.d" ] && ok "adopt: 잠금을 모두 풂" || bad "잠금이 남음"
B1=$(cat "$CD/todos.txt" "$PD/todos.txt" "$CM/journal/$TODAY.md")
NOENV bash -c '. "$1/lib.sh" >/dev/null 2>&1; MARU_SPACE_MOVE_TRIES=1 space_move sweep' _ "$S" >/dev/null 2>&1
[ "$(cat "$CD/todos.txt" "$PD/todos.txt" "$CM/journal/$TODAY.md")" = "$B1" ] && ok "sweep: 두 번 돌려도 같음(멱등)" || bad "sweep 이 다시 바꿈"
# 기억 파일: 회사 소속은 회사 폴더에만(원본 하나)
mm() { printf -- '---\nname: %s\ndescription: %s 설명\nmetadata:\n  type: project\n  load: cue\n  scope: %s\n  tags: [%s]\n---\n%s\n' "$2" "$2" "$3" "$4" "$5" > "$1/$2.md"; }
mm "$PM" m-new project:old/a old '새 회사 기억'
mm "$PM" m-mixed tag:old 'old, mine' '섞인 기억'
mm "$PM" m-mine tag:mine mine '개인 기억'
mm "$PM" m-same tag:old old '같은 본문';  mm "$CM" m-same tag:old old '같은 본문'
mm "$PM" m-stale tag:old old '옛 개인 글'; mm "$CM" m-stale tag:old old '새 회사 글'; touch -t 202601010000 "$PM/m-stale.md"
mm "$PM" m-newer tag:old old '새 개인 글'; mm "$CM" m-newer tag:old old '옛 회사 글'; touch -t 202601010000 "$CM/m-newer.md"
mm "$PM" m-rule global eng '공통 규칙'; mm "$CM" m-rule global eng '공통 규칙'; mm "$CM" me--m-rule global eng '공통 규칙'
mm "$PM" m-both global eng '사본 없는 규칙'; mm "$CM" m-both global eng '사본 없는 규칙'
ln -s "$PM/m-mine.md" "$PM/m-link.md"
touch -t 202602020000 "$PM/m-new.md"
for d in "$PM" "$CM"; do : > "$d/INDEX.txt"; "$PY" -I "$S/memindex.py" reconcile "$d" >/dev/null; done
MV() { NOENV bash -c '. "$1/lib.sh" >/dev/null 2>&1; MARU_SPACE_MOVE_TRIES=1 '"$1" _ "$S" 2>&1; }
OUT=$(MV 'space_move sweep')
yes "기억 옮기기: 결과에 수" "$OUT" "기억 2, 겹친 기억 3"
[ ! -e "$PM/m-new.md" ] && grep -q '새 회사 기억' "$CM/m-new.md" && ok "기억: 회사 소속은 회사로 옮김" || bad "회사 소속 기억이 안 옮겨짐"
[ -n "$(find "$CM/m-new.md" ! -newermt 2026-02-03)" ] && ok "기억: 수정 시각 유지" || bad "수정 시각이 바뀜"
[ -f "$PM/m-mixed.md" ] && [ ! -e "$CM/m-mixed.md" ] && ok "기억: 개인 태그가 섞이면 개인에 둠" || bad "섞인 기억을 옮김"
[ -f "$PM/m-mine.md" ] && [ ! -e "$CM/m-mine.md" ] && [ ! -e "$CM/m-link.md" ] && ok "기억: 개인 기억·링크는 안 옮김" || bad "개인 기억이 새어 나감"
[ ! -e "$PM/m-same.md" ] && [ -f "$CM/m-same.md" ] && ok "기억: 같은 본문이면 회사 것만" || bad "같은 기억이 두 벌"
[ ! -e "$PM/m-stale.md" ] && grep -q '새 회사 글' "$CM/m-stale.md" && ok "기억: 회사 것이 새것이면 회사 것만" || bad "낡은 개인 사본 처리 틀림"
[ ! -e "$PM/m-newer.md" ] && grep -q '옛 회사 글' "$CM/m-newer.md" && grep -q '새 개인 글' "$CM/m-newer-2.md" && grep -q '^name: m-newer-2$' "$CM/m-newer-2.md" && ok "기억: 개인 것이 새것이면 -2 로 넘김" || bad "새 개인 글을 잃음"
[ -f "$PM/m-rule.md" ] && [ ! -e "$CM/m-rule.md" ] && [ -f "$CM/me--m-rule.md" ] && ok "기억: 개인 규칙의 회사 사본은 me-- 하나" || bad "개인 규칙 사본이 두 벌"
[ -f "$PM/m-both.md" ] && [ -f "$CM/m-both.md" ] && ok "기억: me-- 사본이 없으면 건드리지 않음" || bad "me-- 없는 규칙을 뺌"
yes "기억: 회사 색인에 더함" "$(cat "$CM/INDEX.txt")" "(m-new.md)"
no  "기억: 회사 색인에서 뺀 파일 줄 없음" "$(cat "$CM/INDEX.txt")" "(m-rule.md)"
no  "기억: 개인 색인에서 뺌" "$(cat "$PM/INDEX.txt")" "(m-same.md)"
yes "기억: 개인 백업에 뺀 파일" "$(for f in "$PD/backups"/space-move-memory-*.tgz; do tar tzf "$f"; done)" "memory/m-stale.md"
yes "기억: 회사 백업에 뺀 파일" "$(for f in "$CD/backups"/space-move-memory-*.tgz; do tar tzf "$f"; done)" "memory/m-rule.md"
yes "기억: 두 번째는 옮길 것 없음(멱등)" "$(MV 'space_move sweep')" "옮길 것 없음"
# 회고 끝의 길: 개인 잠금을 쥔 채 기억만 옮긴다. 회사 잠금이 잡혀 있으면 두고 넘어간다
mm "$PM" m-late tag:old old '늦은 회사 기억'
mkdir -p "$CD/state/lock.d"; echo $$ > "$CD/state/lock.d/pid"
MV 'space_move_mem' >/dev/null
[ -f "$PM/m-late.md" ] && [ ! -e "$CM/m-late.md" ] && [ -d "$CD/state/lock.d" ] && ok "회고 끝: 회사 잠금이 잡혀 있으면 그대로 둠" || bad "잠금을 어기고 옮김"
rm -rf "$CD/state/lock.d"; mkdir -p "$PD/state/lock.d"; echo $$ > "$PD/state/lock.d/pid"
MV 'space_move_mem' >/dev/null
[ ! -e "$PM/m-late.md" ] && [ -f "$CM/m-late.md" ] && [ -d "$PD/state/lock.d" ] && [ ! -d "$CD/state/lock.d" ] && ok "회고 끝: 회사로 옮기고 개인 잠금은 그대로" || bad "회고 끝 옮기기 틀림"
rm -rf "$PD/state/lock.d"
# 이름이 부딪히는 경우·섞인 기억·머리말만 새것·한 줄에 링크 둘
mm "$PM" c-a tag:old old '새 개인 글 A'; mm "$CM" c-a tag:old old '옛 회사 글 A'; mm "$PM" c-a-2 tag:old old '따로 있던 기억'
mm "$PM" c-mix tag:old 'old, mine' '섞인 새 글'; mm "$CM" c-mix tag:old old '회사 글'
mm "$PM" c-head tag:old old '같은 글'; mm "$CM" c-head tag:old old '같은 글'; perl -pi -e 's/^  load: cue/  load: cue\n  status: deprecated/' "$PM/c-head.md"
mm "$PM" c-half tag:old old '반쯤 옮긴 글'; mm "$CM" c-half tag:old old '옛 글'; mm "$CM" c-half-2 tag:old old '반쯤 옮긴 글'
mm "$PM" c-keep tag:mine mine '남는 기억'
touch -t 202601010000 "$CM"/c-*.md
printf -- '- [k](c-keep.md) — [[old]], [둘째](c-a.md)\n' >> "$PM/INDEX.txt"
MV 'space_move sweep' >/dev/null
grep -q '새 개인 글 A' "$CM/c-a-3.md" 2>/dev/null && grep -q '따로 있던 기억' "$CM/c-a-2.md" && ok "기억: 넘길 이름이 같은 실행의 다른 기억과 부딪히지 않음" || bad "기억을 덮어씀"
[ -f "$PM/c-mix.md" ] && ! grep -rq '섞인 새 글' "$CM" && ok "기억: 섞인 기억의 새 글은 회사로 안 감" || bad "섞인 글이 샘"
[ ! -e "$PM/c-head.md" ] && grep -q 'status: deprecated' "$CM/c-head.md" && ok "기억: 본문이 같으면 새 머리말을 남김" || bad "폐기 표시를 잃음"
[ ! -e "$PM/c-half.md" ] && [ ! -e "$CM/c-half-3.md" ] && ok "기억: 멈췄다 다시 돌아도 사본이 늘지 않음" || bad "사본이 늘어남"
no "기억: 한 줄의 둘째 링크도 정리" "$(cat "$PM/INDEX.txt")" "(c-a.md)"
yes "기억: 그 줄의 첫 링크는 남음" "$(cat "$PM/INDEX.txt")" "(c-keep.md)"
rm -f "$PM"/c-*.md "$CM"/c-*.md
# 회사 색인이 상한에 가까우면 옮기지 않는다(상한을 넘기면 회사 회고가 멈춘다)
mm "$PM" m-full tag:old old '넘칠 기억'
cp "$CM/INDEX.txt" "$T/idx.keep"; for i in $(seq 200); do echo "글 $i"; done >> "$CM/INDEX.txt"
MV 'space_move sweep' >/dev/null
[ -f "$PM/m-full.md" ] && [ ! -e "$CM/m-full.md" ] && ok "기억: 회사 색인에 자리가 없으면 개인에 둠" || bad "색인 상한을 넘겨 옮김"
cp "$T/idx.keep" "$CM/INDEX.txt"; rm -f "$PM"/m-*.md "$CM"/m-*.md "$CM/me--m-rule.md" "$PM/INDEX.txt" "$CM/INDEX.txt"

# 소속 질문의 답: 칸 이름 태그·답한 태그는 다시 묻지 않고, 「지우기」는 그 태그의 것을 빼고 다시 적지 않는다
STG() { printf "$1" > "$T/ask.stage"; ME bash -c '. "$1/lib.sh" >/dev/null 2>&1; log() { :; }; apply_todos "$2" merge' _ "$S" "$T/ask.stage" >/dev/null 2>&1; }
printf '5|kept|me\n' >> "$PD/state/space-answered.txt"
STG '개인|5|칸 이름 할 일|\nkept|5|개인이라 답한 할 일|\njuju|6|지울 할 일|지울 프롬프트\n'
ASKS=$(cat "$PD/state/space-ask.txt" 2>/dev/null)
no  "소속 질문: 칸 이름 태그는 묻지 않음" "$ASKS" "|개인"
no  "소속 질문: 개인이라 답한 태그는 다시 묻지 않음" "$ASKS" "|kept"
yes "소속 질문: 새 태그는 물음" "$ASKS" "|juju"
printf 'juju|p|지울 프로젝트\n' >> "$PD/projects.txt"; mkdir -p "$PD/projects/juju/p"; echo '문서' > "$PD/projects/juju/p/design.md"
printf -- '- [한 일] (5) @juju/p 지울 일지 줄\n- [한 일] (5) @mine 남길 일지 줄\n' >> "$PM/journal/$TODAY.md"
for d in "$PM" "$CM"; do : > "$d/INDEX.txt"; done; mm "$CM" f-co tag:old old '회사 기억'
mm "$PM" f-gone project:juju/p juju '지울 기억'; mm "$PM" f-mix tag:juju 'juju, mine' '섞인 기억'
"$PY" -I "$S/memindex.py" reconcile "$PM" >/dev/null
yes "지우기: 결과 첫 줄 ok" "$(MV 'space_move forget juju')" "ok 지움 juju"
no  "지우기: 할 일·추천·프로젝트에서 뺌" "$(cat "$PD/todos.txt" "$PD/suggestions.txt" "$PD/projects.txt")" "지울"
yes "지우기: 다른 할 일은 남음" "$(cat "$PD/todos.txt")" "개인이라 답한 할 일"
no  "지우기: 일지 줄을 뺌" "$(cat "$PM/journal/$TODAY.md")" "지울 일지 줄"
yes "지우기: 다른 일지 줄은 남음" "$(cat "$PM/journal/$TODAY.md")" "남길 일지 줄"
[ ! -e "$PM/f-gone.md" ] && [ -f "$PM/f-mix.md" ] && [ ! -e "$PD/projects/juju" ] && ok "지우기: 기억·설계 문서를 빼고 섞인 기억은 남김" || bad "지우기의 기억 처리 틀림"
no  "지우기: 색인에서 뺌" "$(cat "$PM/INDEX.txt")" "(f-gone.md)"
yes "지우기: 기억 백업" "$(for f in "$PD/backups"/space-move-memory-*.tgz; do tar tzf "$f"; done)" "memory/f-gone.md"
yes "지우기: 할 일 백업" "$(for f in "$PD/backups"/space-move-forget-*.tgz; do tar xzOf "$f" todos.txt; done)" "지울 할 일"
B2=$(cat "$PD/todos.txt"); rm -f "$PD/state/space-ask.txt"; STG 'juju|9|지울 할 일 또|\n'
[ "$(cat "$PD/todos.txt")" = "$B2" ] && ok "지우기: 그 뒤 온 줄만 있으면 목록이 그대로" || bad "지운 태그의 줄이 목록을 바꿈"
no  "지우기: 다시 묻지 않음" "$(cat "$PD/state/space-ask.txt" 2>/dev/null)" "juju"
mm "$PM" f-late tag:juju juju '늦게 온 기억'; MV 'space_move_mem' >/dev/null
[ ! -e "$PM/f-late.md" ] && ok "지우기: 회고 끝에 새 기억도 뺌" || bad "지운 태그의 새 기억이 남음"
truncate -s 1100000 "$PM/journal/2026-01-01.md"
yes "지우기: 못 읽는 일지가 있으면 거부" "$(MV 'space_move forget kept')" "거부"
no  "지우기: 실패하면 답을 남기지 않음" "$(cat "$PD/state/space-answered.txt")" "kept|forget"
yes "지우기: 실패하면 할 일은 그대로" "$(cat "$PD/todos.txt")" "개인이라 답한 할 일"
rm -f "$PM/journal/2026-01-01.md"
yes "지우기: 회사 소속 태그는 거부" "$(MV 'space_move forget old')" "거부"
[ -f "$CM/f-co.md" ] && ok "지우기: 회사 기억은 그대로" || bad "회사 기억을 지움"
ME bash -c '. "$1/lib.sh" >/dev/null 2>&1; log() { :; }; project_add juju "BAD SLUG" "틀린 등록"; mkdir -p "$STATE/lock.d"; echo $$ > "$STATE/lock.d/pid"; grep -q "juju|forget" "$STATE/space-answered.txt" && echo KEPT > "$MARU_DATA/kept.flag"; project_add juju q "다시 시작"; rm -rf "$STATE/lock.d"; merge_pending_projects' _ "$S" >/dev/null 2>&1
[ -f "$PD/kept.flag" ] && ok "지우기: 틀린 등록은 답을 거두지 않음" || bad "틀린 등록이 답을 거둠"
yes "지우기: 직접 다시 등록하면 받는다" "$(cat "$PD/projects.txt")" "juju|q|다시 시작"
OUT=$(CO bash -c '. "$1/lib.sh" >/dev/null 2>&1; space_move sweep' _ "$S" 2>&1)
yes "회사 칸에서는 옮기기 거부" "$OUT" "거부"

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
no "회사 마루 블록 안에는 개인 CLAUDE.md 내용이 없다(개인 글은 따로 표식 된 블록)" "$(printf '%s' "$MD" | awk '/maru:begin/{f=1} f')" PERSONALMDCANARY
yes "개인 CLAUDE.md 글은 maru:personal 블록으로 회사에 따라온다" "$(printf '%s' "$MD" | awk '/maru:personal:begin/{f=1} /maru:personal:end/{f=0} f')" PERSONALMDCANARY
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

# 개인 칸(--personal, cli-install R22): 앱이 켜질 때 개인 CLAUDE.md 에 이미 있는 마루 블록만 지금 문구로 바꾼다
PA() { env -i PATH="$PATH" HOME="$HOME" MARU_HOME="$REPO" MARU_DATA="$PD" MARU_LANG=ko bash "$S/claude-assets.sh" --personal >/dev/null 2>&1; }
mkdir -p "$HOME/.claude"; printf '내 개인 글\n' > "$HOME/.claude/CLAUDE.md"; PA; rc=$?
[ $rc -eq 0 ] && [ "$(cat "$HOME/.claude/CLAUDE.md")" = "내 개인 글" ] && ok "개인: 블록이 없으면 쓰지 않음(설치 전·제거 뒤)" || bad "개인: 블록 없는데 바뀜 rc=$rc"
printf '내 개인 글\n\n<!-- maru:begin -->\nOLDPERSONALBLOCK\n<!-- maru:end -->\n\n뒤 글\n' > "$HOME/.claude/CLAUDE.md"; PA; rc=$?
MD=$(cat "$HOME/.claude/CLAUDE.md")
[ $rc -eq 0 ] && ok "개인 --personal 성공" || bad "개인 --personal rc=$rc"
no "개인: 낡은 블록 교체" "$MD" OLDPERSONALBLOCK; yes "개인: 새 블록에 사실 판정 규칙(R21)" "$MD" "빈 출력"; yes "개인: 블록 밖 글 보존" "$MD" "내 개인 글"; yes "개인: 블록 뒤 글 보존" "$MD" "뒤 글"
no "개인 블록에 회사 기억 경로가 없다" "$MD" "$CM"
H1=$(cksum < "$HOME/.claude/CLAUDE.md"); PA; H2=$(cksum < "$HOME/.claude/CLAUDE.md")
[ "$H1" = "$H2" ] && [ "$(grep -c 'maru:begin' "$HOME/.claude/CLAUDE.md")" = 1 ] && ok "개인: 다시 돌려도 같다" || bad "개인: 멱등 아님"
[ ! -e "$HOME/.claude/skills" ] && ok "개인: 스킬은 건드리지 않음" || bad "개인: 스킬 폴더를 만듦"
rm -f "$HOME/.claude/CLAUDE.md"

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

# 개인 -> 회사 한 방향 사본(scripts/space_mirror.py): CLAUDE.md 개인 글·스킬·에이전트·명령·답 규칙 기억
echo "== 개인 -> 회사 사본"
PC=$HOME/.claude
rm -rf "$CC" "$PC/skills" "$PC/agents" "$PC/commands"; mkdir -p "$CC" "$PC/skills/zz-one" "$PC/skills/zz-skip" "$PC/skills/synced" "$PC/skills/recall" "$PC/agents" "$PC/commands"
printf '개인 앞 글 MIRRORTXT\n<!-- maru:begin -->\n개인 블록 PBLOCKCANARY\n<!-- maru:end -->\n개인 뒤 글\n' > "$PC/CLAUDE.md"
printf 'ONE\n' > "$PC/skills/zz-one/SKILL.md"; printf 'SKIP\n' > "$PC/skills/zz-skip/SKILL.md"; printf 'SYN\n' > "$PC/skills/synced/SKILL.md"; printf 'PERSONALRECALL\n' > "$PC/skills/recall/SKILL.md"
printf 'AG1\n' > "$PC/agents/ag-one.md"; printf 'AG2\n' > "$PC/agents/ag-skip.md"; printf 'CM1\n' > "$PC/commands/cm-one.md"
printf '{"skip":["zz-skip","ag-skip","zz-skipplug","../bad"]}\n' > "$PD/space-share.json"
mkdir -p "$CC/skills/zz-own" "$CC/agents"; printf 'COMPANYOWN\n' > "$CC/skills/zz-own/SKILL.md"; printf 'COMPANYAG\n' > "$CC/agents/ag-one.md"
mkdir -p "$PC/skills/zz-own"; printf 'PERSONALOWN\n' > "$PC/skills/zz-own/SKILL.md"
# 동기화 스킬: 개인 계정의 것(voice)은 회사로, 기본 스킬(pdf)·회사 계정에도 있는 것(both)·제외 목록(zz-skip)은 안 옮김
SB="$PC/skills/synced/b1"; mkdir -p "$SB/zz-voice" "$SB/zz-pdf" "$SB/zz-both"
printf '{"skills":[{"name":"zz-voice","source":"user"},{"name":"zz-pdf","source":"anthropic"},{"name":"zz-both","source":"user"},{"name":"zz-gone","source":"user"}]}' > "$SB/manifest.json"
printf 'VOICE\n' > "$SB/zz-voice/SKILL.md"; printf 'PDF\n' > "$SB/zz-pdf/SKILL.md"; printf 'BOTH\n' > "$SB/zz-both/SKILL.md"
# 계정에 올린 스킬(계정 플러그인): account_uploads 만 회사 skills/<스킬> 으로, 카탈로그 플러그인·skip(플러그인 이름)은 안 옮김
PB="$PC/plugins/synced/b1"; mkdir -p "$PB/zz-up/skills/zz-up" "$PB/zz-cat/skills/zz-cat" "$PB/zz-skipplug/skills/zz-inner"
printf '{"plugins":[{"name":"zz-up","marketplaceKind":"account_uploads"},{"name":"zz-cat","marketplaceKind":"anthropic_catalog"},{"name":"zz-skipplug","marketplaceKind":"account_uploads"}]}' > "$PB/manifest.json"
printf 'UP\n' > "$PB/zz-up/skills/zz-up/SKILL.md"; printf 'CAT\n' > "$PB/zz-cat/skills/zz-cat/SKILL.md"; printf 'IN\n' > "$PB/zz-skipplug/skills/zz-inner/SKILL.md"
mkdir -p "$CC/skills/synced/c1/zz-both"; printf '{"skills":[{"name":"zz-both","source":"anthropic"}]}' > "$CC/skills/synced/c1/manifest.json"; printf 'CBOTH\n' > "$CC/skills/synced/c1/zz-both/SKILL.md"
printf '회사 사용자 글 CTXT\n' > "$CC/CLAUDE.md"
# 기억: 대상 1(scope global + feedback), 비대상(project 형, scope 없음, deprecated)
mkgm() { printf -- '---\nname: %s\ndescription: %s 설명\nmetadata:\n  type: %s\n  scope: %s\n  status: %s\n---\n%s 본문\n' "$1" "$1" "$2" "$3" "$4" "$1" > "$PM/$1.md"; }
mkgm rule-one feedback global stable; mkgm rule-proj project global stable; mkgm rule-loc feedback tag:me stable; mkgm rule-dep feedback global deprecated
mkdir -p "$CM"; printf '#idx\n' > "$CM/MEMORY.md"; printf 'KEEPME\n' > "$CM/me--user-made.md"
ASSET ko; rc=$?
[ $rc -eq 0 ] && ok "사본: 성공(rc=0)" || bad "사본: rc=$rc"
MD=$(cat "$CC/CLAUDE.md")
yes "사본: 개인 글이 회사 CLAUDE.md 에" "$MD" "개인 앞 글 MIRRORTXT"
yes "사본: 개인 글 표식" "$MD" "<!-- maru:personal:begin -->"
no  "사본: 개인 마루 블록은 옮기지 않음" "$MD" PBLOCKCANARY
yes "사본: 회사 사용자 글 보존" "$MD" "회사 사용자 글 CTXT"
yes "사본: 회사 마루 블록 유지" "$MD" "<!-- maru:begin -->"
[ "$(printf '%s' "$MD" | head -1)" = "<!-- maru:personal:begin -->" ] && ok "사본: 개인 블록이 맨 앞" || bad "사본: 개인 블록 위치"
[ -f "$CC/skills/zz-one/.maru-mirror" ] && [ "$(cat "$CC/skills/zz-one/SKILL.md")" = ONE ] && ok "사본: 스킬 복사+표식" || bad "사본: 스킬"
[ ! -e "$CC/skills/zz-skip" ] && [ ! -e "$CC/skills/synced/SKILL.md" ] && [ ! -e "$CC/skills/synced/b1" ] && ok "사본: 제외 목록·synced 폴더 자체는 복사 안 함" || bad "사본: 제외 스킬이 복사됨"
[ -f "$CC/skills/zz-voice/.maru-mirror" ] && [ "$(cat "$CC/skills/zz-voice/SKILL.md")" = VOICE ] && ok "사본: 개인 계정 동기화 스킬은 회사 skills/<이름> 으로" || bad "사본: 동기화 스킬이 안 옮겨짐"
[ -f "$CC/skills/zz-up/.maru-mirror" ] && [ "$(cat "$CC/skills/zz-up/SKILL.md")" = UP ] && ok "사본: 개인 계정에 올린 스킬(플러그인)은 회사 skills/<스킬> 으로" || bad "사본: 계정 플러그인 스킬이 안 옮겨짐"
[ ! -e "$CC/skills/zz-cat" ] && [ ! -e "$CC/skills/zz-inner" ] && ok "사본: 카탈로그 플러그인·skip 한 플러그인의 스킬은 안 옮김" || bad "사본: 계정 플러그인 거르기"
[ ! -e "$CC/skills/zz-pdf" ] && [ ! -e "$CC/skills/zz-both" ] && [ ! -e "$CC/skills/zz-gone" ] && ok "사본: 기본 스킬·회사에도 있는 동기화 스킬·폴더 없는 것은 안 옮김" || bad "사본: 동기화 스킬 거르기"
[ ! -e "$CC/skills/recall/.maru-mirror" ] && [ "$(cat "$CC/skills/recall/SKILL.md")" != PERSONALRECALL ] && ok "사본: recall 은 마루 원본 그대로(개인 것으로 덮지 않음)" || bad "사본: recall 이 개인 것으로 덮임"
[ "$(cat "$CC/skills/zz-own/SKILL.md")" = COMPANYOWN ] && ok "사본: 표식 없는 회사 스킬 보존" || bad "사본: 회사 스킬을 덮음"
[ "$(cat "$CC/agents/ag-one.md")" = COMPANYAG ] && ok "사본: 표식 없는(목록에 없는) 회사 에이전트 보존" || bad "사본: 회사 에이전트를 덮음"
[ ! -e "$CC/agents/ag-skip.md" ] && [ "$(cat "$CC/commands/cm-one.md")" = CM1 ] && ok "사본: 명령 복사·제외 에이전트 없음" || bad "사본: 에이전트·명령"
has "$(cat "$CC/.maru-mirror.json")" '"cm-one"' && ok "사본: 사본 목록 파일" || bad "사본: 목록 파일"
[ "$(cat "$CM/me--rule-one.md")" != "" ] && has "$(cat "$CM/me--rule-one.md")" "  mirror: me" && has "$(cat "$CM/me--rule-one.md")" "name: me--rule-one" && ok "사본: 답 규칙 기억 복사+mirror 표식" || bad "사본: 기억 복사"
[ ! -e "$CM/me--rule-proj.md" ] && [ ! -e "$CM/me--rule-loc.md" ] && [ ! -e "$CM/me--rule-dep.md" ] && ok "사본: project 형·scope 아님·deprecated 기억은 복사 안 함" || bad "사본: 비대상 기억이 복사됨"
[ "$(cat "$CM/me--user-made.md")" = KEEPME ] && ok "사본: 표식 없는 me-- 파일 보존" || bad "사본: 사용자 me-- 파일을 덮음"
has "$(cat "$CM/MEMORY.md")" "(me--rule-one.md)" && ok "사본: 색인 줄 추가" || bad "사본: 색인"
no  "사본: 회사 기억에 개인 비대상 카나리 없음" "$(cat "$CM"/me--*.md)" "rule-proj 본문"
# 회사 기억에서 개인 기억이 recall 로 찾힌다
# 멱등 + 원본이 바뀌면 따라감
MT() { "$PY" -I -c 'import os,sys;print([os.stat(p).st_mtime_ns for p in sys.argv[1:]])' "$CC/skills/zz-one/SKILL.md" "$CM/me--rule-one.md" "$CC/agents/ag-one.md" "$CC/commands/cm-one.md" "$CC/.maru-mirror.json"; }
M1=$(MT)
sleep 0.05
ASSET ko
M2=$(MT)
[ "$M1" = "$M2" ] && ok "사본: 두 번째 sync 는 아무것도 다시 쓰지 않음(멱등)" || bad "사본: 멱등 아님"
printf 'ONE2\n' > "$PC/skills/zz-one/SKILL.md"; printf '바뀐 개인 글\n' > "$PC/CLAUDE.md"; mkgm rule-one feedback global stable; printf 'AGX\n' > "$PC/agents/ag-new.md"
ASSET ko
[ "$(cat "$CC/skills/zz-one/SKILL.md")" = ONE2 ] && ok "사본: 원본 변경이 스킬에 반영" || bad "사본: 스킬 갱신"
has "$(cat "$CC/CLAUDE.md")" "바뀐 개인 글" && no "사본: 이전 개인 글은 사라짐" "$(cat "$CC/CLAUDE.md")" MIRRORTXT || bad "사본: CLAUDE.md 갱신"
[ "$(cat "$CC/agents/ag-new.md")" = AGX ] && ok "사본: 새 에이전트 복사" || bad "사본: 새 에이전트"
# 사라진 원본·새 제외·조건이 깨진 기억의 사본 삭제
rm -rf "$PC/skills/zz-one" "$PC/agents/ag-new.md"; mkgm rule-one feedback tag:me stable
printf '{"skip":["cm-one"]}\n' > "$PD/space-share.json"
ASSET ko
[ ! -e "$CC/skills/zz-one" ] && [ ! -e "$CC/agents/ag-new.md" ] && ok "사본: 원본이 사라진 스킬·에이전트 사본 삭제" || bad "사본: 사라진 사본이 남음"
[ ! -e "$CC/commands/cm-one.md" ] && ok "사본: 새로 제외된 명령 사본 삭제" || bad "사본: 제외된 명령이 남음"
[ ! -e "$CM/me--rule-one.md" ] && ok "사본: 조건이 깨진 기억 사본 삭제" || bad "사본: 기억 사본이 남음"
no "사본: 삭제된 기억 사본의 색인 줄도 빠짐" "$(cat "$CM/MEMORY.md")" "(me--rule-one.md)"
[ "$(cat "$CC/skills/zz-own/SKILL.md")" = COMPANYOWN ] && [ "$(cat "$CC/agents/ag-one.md")" = COMPANYAG ] && ok "사본: 삭제 때도 표식 없는 회사 항목 보존" || bad "사본: 회사 항목이 지워짐"
# 개인 글이 없으면 블록을 지운다
printf '<!-- maru:begin -->\nonly block\n<!-- maru:end -->\n' > "$PC/CLAUDE.md"
ASSET ko
no "사본: 개인 글이 없으면 개인 블록 삭제" "$(cat "$CC/CLAUDE.md")" "maru:personal"
yes "사본: 회사 사용자 글은 여전히 보존" "$(cat "$CC/CLAUDE.md")" "회사 사용자 글 CTXT"
# 링크 안전: 회사 쪽 링크 대상은 따라가지 않고, 개인 쪽 링크 원본은 읽지 않는다
LT2=$T/linktrap2; mkdir -p "$LT2/target"; printf 'T\n' > "$LT2/target/SKILL.md"; printf 'EXT\n' > "$LT2/ext.md"
mkdir -p "$PC/skills/zz-link" "$PC/skills/zz-two"; printf 'L\n' > "$PC/skills/zz-link/SKILL.md"; printf 'TWO\n' > "$PC/skills/zz-two/SKILL.md"; ln -s "$LT2/ext.md" "$PC/skills/zz-two/leak.md"
ln -s "$LT2/target" "$PC/skills/zz-psym"; ln -s "$LT2/ext.md" "$PC/agents/ag-psym.md"
ln -s "$LT2/target" "$CC/skills/zz-link"; printf '개인 글 N\n' > "$PC/CLAUDE.md"
ASSET ko
[ "$(cat "$LT2/target/SKILL.md")" = T ] && [ ! -e "$LT2/target/.maru-mirror" ] && ok "링크: 회사 쪽 링크 폴더에 쓰지 않음" || bad "링크: 회사 링크를 따라가 씀"
[ ! -e "$CC/skills/zz-psym" ] && [ ! -e "$CC/agents/ag-psym.md" ] && [ ! -e "$CC/skills/zz-two/leak.md" ] && [ -f "$CC/skills/zz-two/SKILL.md" ] && ok "링크: 개인 쪽 링크 원본은 복사하지 않음" || bad "링크: 개인 링크를 따라감"
rm -f "$CC/CLAUDE.md"; ln -s "$LT2/ext.md" "$CC/CLAUDE.md"
ASSET ko
[ "$(cat "$LT2/ext.md")" = EXT ] && ok "링크: 회사 CLAUDE.md 가 링크면 건너뜀" || bad "링크: CLAUDE.md 링크를 따라가 씀"
# 크기 상한: 5MB 넘는 스킬은 건너뜀
mkdir -p "$PC/skills/zz-big"; head -c 5300000 /dev/zero > "$PC/skills/zz-big/blob.bin"
ASSET ko
[ ! -e "$CC/skills/zz-big" ] && ok "상한: 5MB 넘는 스킬은 복사 안 함" || bad "상한: 큰 스킬이 복사됨"
rm -rf "$CC" "$PC/skills" "$PC/agents" "$PC/commands" "$PC/CLAUDE.md" "$PD/space-share.json" "$CM"/me--*.md

echo
if [ $FAIL -eq 0 ]; then echo "test-spaces: $N 통과"; exit 0; else echo "test-spaces: $FAIL/$N 실패"; exit 1; fi
