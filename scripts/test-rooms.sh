#!/bin/bash
# @MX:NOTE 「전체 메모리 사용」을 끈 프로젝트의 기억이 다른 대화로, 다른 기억이 그 대화로 새지 않는지 길마다 확인한다
# @MX:SPEC docs/specs/project-memory.md
# 실제 홈·기억 폴더·data/·~/.claude 는 건드리지 않는다: HOME/MARU_*/PROJECTS 를 mktemp 폴더로 강제한다.
# 진짜 claude 는 부르지 않는다. 표지 글자(ROOM…, MAIN…)가 나오면 안 되는 곳에서 나오면 실패다. 0=통과 1=실패.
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

DATA=$T/data; KEY=blog/blog; TODAY=$(date +%F); PF=$T/pf; mkdir -p "$PF"
MEM_D=$PROJ/$SLUG/memory
RID=$(printf '%s' "$KEY" | sha256sum 2>/dev/null | cut -c1-12); [ -n "$RID" ] || RID=$(printf '%s' "$KEY" | shasum -a 256 | cut -c1-12)
ROOM=$DATA/rooms/$RID/memory
S_ROOM=11111111-1111-4111-8111-111111111111; S_MAIN=22222222-2222-4222-8222-222222222222
S_KID=33333333-3333-4333-8333-333333333333; S_OUT=44444444-4444-4444-8444-444444444444
hasnt() { ! has "$1" "$2"; }
run() { # <대화 id> <MARU_PROJECT> <명령…>
  local sid=$1 pj=$2; shift 2
  env -i PATH="$T/good:$EXTRA:/usr/bin:/bin:/usr/sbin:/sbin:$JQ_DIR" HOME="$FAKE_HOME" MARU_HOME="$REPO" MARU_DATA="$DATA" PROJECTS="$PROJ" TMPDIR="$T" MARU_PATH_PREFIX= \
    MARU_LANG="${TLANG:-ko}" MARU_WORK="$T/work" MARU_PROJECT="$pj" CLAUDE_CODE_SESSION_ID="$sid" REFLECT_ALLOW_FAKE=yes-i-am-testing ${XENV:+"$XENV"} "$@" 2>>"$T/err.txt"
}
hook() { # <스크립트> <이벤트> <source> <대화 id> <MARU_PROJECT> <글>
  printf '{"hook_event_name":"%s","source":"%s","session_id":"%s","cwd":"%s","prompt":"%s"}' "$2" "$3" "$4" "${CWD:-$PF}" "$6" | run "$4" "$5" bash "$REPO/scripts/$1"
}
mem() { # <폴더> <이름> <종류> <범위> <load> <글>
  printf -- '---\nname: %s\ndescription: %s\nmetadata:\n  type: %s\n  tags: [%s]\n  scope: %s\n  load: %s\n---\n%s\n' "$2" "$6 설명" "$3" "$(printf '%s' "$4" | sed 's/^[a-z]*://; s,/.*,,; s/global/me/')" "$4" "$5" "$6 배포 순서와 원고 마감 본문" > "$1/$2.md"
}
cfg() { printf '{"v":1,"items":{"blog/blog":{"name":"블로그","made":1766000000000%s},"shop/shop":{"name":"가게","made":1766000000000}}}' "$1" > "$DATA/project-config.json"; }
# 대화 시각은 지금: 굳은 시각이면 한 시간 뒤부터 「옛 세션」(todos.md R20)으로 읽혀 하루 중 때에 따라 실패한다
talk() { local now; now=$(date -u +%Y-%m-%dT%H:%M:%SZ); mkdir -p "$PROJ/-tmp-talk"; printf '{"type":"user","timestamp":"%s","cwd":"/tmp/talk","sessionId":"%s","message":{"content":"%s 배포 순서 이야기를 했다"}}\n{"type":"user","timestamp":"%s","sessionId":"%s","message":{"content":"둘째 글 %s 원고 마감"}}\n' "$now" "$1" "$2" "$now" "$1" "$2" > "$PROJ/-tmp-talk/$1.jsonl"; }
setup() {
  rm -rf "$PROJ" "$DATA"; mkdir -p "$MEM_D/journal" "$DATA/state" "$DATA/logs" "$DATA/projects/blog/blog" "$DATA/projects/shop/shop"
  mem "$MEM_D" rule-one feedback global always MAINRULE; mem "$MEM_D" shop-note project project:shop/shop scope MAINMEM
  mem "$MEM_D" blog-note project project:blog/blog scope ROOMMEM; mem "$MEM_D" blog-wide project tag:blog scope WIDETAG
  mem "$MEM_D" mixed project project:shop/shop scope MIXTAG; sed -i.bak 's/tags: .*/tags: [shop, blog]/' "$MEM_D/mixed.md"; rm -f "$MEM_D/mixed.md.bak"
  printf '# 기억\n- [규칙](rule-one.md) — MAINRULE\n- [가게](shop-note.md) — MAINMEM\n- [글](blog-note.md) — ROOMMEM\n- [넓은 것](blog-wide.md) — WIDETAG\n- [섞인 것](mixed.md) — MIXTAG\n' > "$MEM_D/MEMORY.md"
  printf '# %s 일지\n\n## 09:00 talk (%s)\n- [한 일] (8) @blog/blog ROOMDAY 배포 순서를 정했다\n- [결정] (8) @shop/shop MAINDAY 배포 순서를 바꿨다\n- [한 일] (5) @blog ROOMTAGDAY 배포 준비\n- [남은 일] (5) ROOMLOOSE 원고 마감 확인\n\n## 10:00 talk (%s)\n- [한 일] (7) MAINLOOSE 배포 점검\n' "$TODAY" "${S_ROOM:0:8}" "${S_MAIN:0:8}" > "$MEM_D/journal/$TODAY.md"
  printf 'blog|blog|블로그\nshop|shop|가게\n' > "$DATA/projects.txt"
  local k; for k in blog:ROOMDEC shop:MAINDEC; do printf '# %s 설계 문서\n\n## 목표\n- %sGOAL 배포 순서\n\n## 결정\n- D-1 (%s): %s 배포 순서는 이렇게 한다\n\n## 현재 상태\n- 진행 중\n' "${k%%:*}" "${k#*:}" "$TODAY" "${k#*:}" > "$DATA/projects/${k%%:*}/${k%%:*}/design.md"; done
  printf '@blog/blog ROOMBOX 배포 순서는 원고 다음\n@blog ROOMTAGBOX 배포 순서 둘째\n@shop/shop MAINBOX 배포 순서는 결제 다음\n' > "$DATA/state/inbox.txt"
  printf 'blog/blog|8|ROOMTODO 배포 확인|ROOMTODO 배포 순서를 확인해 줘\nblog|6|ROOMTAGTODO 배포 준비|ROOMTAGTODO 해 줘\nshop/shop|7|MAINTODO 배포 확인|MAINTODO 배포 순서를 확인해 줘\n' > "$DATA/todos.txt"
  printf 'blog/blog|5|ROOMOWN 배포 정리|ROOMOWN 정리해 줘\nshop/shop|5|MAINOWN 배포 정리|MAINOWN 정리해 줘\n' > "$DATA/todos-maru.txt"
  printf '{"v":1,"rows":[{"sid":"%s","key":"blog/blog","cwd":"/x","title":"","at":1},{"sid":"%s","key":"","cwd":"/x","title":"","at":1}]}' "$S_ROOM" "$S_OUT" > "$DATA/project-sessions.json"
  talk $S_ROOM ROOMTALK; talk $S_KID ROOMKID; talk $S_MAIN MAINTALK
  cfg ''
}
Q='배포 순서와 원고 마감 알려 줘'
recall_() { run "$1" "$2" bash "$REPO/bin/maru" recall "$Q"; run "$1" "$2" bash "$REPO/bin/maru" day; }
search_() { run "$1" "$2" python3 "$REPO/.claude/skills/recall/search.py" 배포; run "$1" "$2" python3 "$REPO/.claude/skills/recall/search.py" --session "$3"; }
# 회고: 가짜 모델이 받은 지시문은 볼 수 없으므로(인자로 간다) 지시문을 만드는 함수의 출력을 본다
texts() { # <대화 id> <MARU_PROJECT>
  run "$1" "$2" bash -c '. "$1/scripts/lib.sh"; maru_room "$2" || exit 9; echo "MEM=$MEM"; inbox_snapshot "$3"; current_todos_text; current_todos_text own; recent_decisions_text; recent_marks_text; printf "blog/blog shop/shop" > "$3.dg"; design_prompt_docs "$3.dg" "$3.keys"' _ "$REPO" "$1" "$T/snap"
}
no() { # <이름> <글> <나오면 안 되는 표지…>
  local n=$1 o=$2 w; shift 2; for w in "$@"; do if has "$o" "$w"; then bad "$n: $w 가 샘"; return; fi; done; ok "$n"
}
yes_() { local n=$1 o=$2 w; shift 2; for w in "$@"; do has "$o" "$w" || { bad "$n: $w 가 없음"; return; }; done; ok "$n"; }

echo "== 끈 프로젝트가 없으면 지금과 같다"
setup
O=$(hook session-context.sh SessionStart startup $S_ROOM $KEY ""); yes_ "시작 글에 전체 기억" "$O" MAINRULE ROOMDAY MAINDAY
yes_ "찾기에 둘 다" "$(recall_ $S_MAIN "")" ROOMMEM MAINMEM ROOMDAY MAINDAY
check "방 폴더를 만들지 않음" [ ! -e "$DATA/rooms" ]

echo "== 끄기"
hook context-delta.sh UserPromptSubmit "" $S_KID $KEY 안녕 >/dev/null   # 하위 세션(앱이 대화 줄을 적지 않는다): 훅이 소속을 남긴다
check "하위 세션의 소속을 남김" grep -q "$KEY" "$DATA/state/project-kids/$S_KID"
run "" "" bash "$REPO/scripts/mem-room.sh" off "$KEY"; check "끄기 0" [ $? -eq 0 ]
check "기억을 옮김" [ -f "$ROOM/blog-note.md" ]; check "전체 기억에서 뺌" [ ! -e "$MEM_D/blog-note.md" ]
no "전체 색인·일지에 남지 않음" "$(cat "$MEM_D"/*.md "$MEM_D"/*.txt "$MEM_D"/journal/*.md 2>/dev/null)" ROOMMEM ROOMDAY ROOMLOOSE WIDETAG ROOMTAGDAY
yes_ "전체에는 나머지가 그대로" "$(cat "$MEM_D"/*.md "$MEM_D"/journal/*.md)" MAINMEM MAINRULE MIXTAG MAINDAY MAINLOOSE
yes_ "따로 둔 일지" "$(cat "$ROOM"/journal/*.md)" ROOMDAY ROOMLOOSE "## 09:00 talk (${S_ROOM:0:8})"
cp -Rp "$ROOM" "$T/r1"; run "" "" bash "$REPO/scripts/mem-room.sh" off "$KEY"; check "두 번 해도 같음" diff -r "$ROOM" "$T/r1"; rm -rf "$T/r1"
cfg ',"room":true'
printf '%s|done|shop/shop|MAINMARK 배포\n%s|done|blog/blog|ROOMMARK 배포\n' "$(date +%s)" "$(date +%s)" > "$DATA/todo-done.txt"

ALLROOM="ROOMMEM WIDETAG ROOMTAGDAY ROOMTAGBOX ROOMTAGTODO ROOMDAY ROOMLOOSE ROOMDEC ROOMBOX ROOMTODO ROOMOWN ROOMMARK ROOMTALK ROOMKID"
ALLMAIN="MAINMEM MAINDAY MAINLOOSE MAINDEC MAINBOX MAINTODO MAINOWN MAINMARK MAINTALK MIXTAG"
for TLANG in ko en; do
echo "== 다른 대화에는 끈 프로젝트의 것이 나오지 않는다($TLANG)"
for ev in startup compact resume; do no "시작 글($ev)" "$(hook session-context.sh SessionStart $ev $S_MAIN "" "")" $ALLROOM; done
CWD=$REPO; no "마루 총괄의 시작 글" "$(hook session-context.sh SessionStart startup $S_MAIN "" "")" $ALLROOM; CWD=
O=$(hook session-context.sh SessionStart startup $S_MAIN shop/shop ""); no "다른 프로젝트의 시작 글" "$O" $ALLROOM; yes_ "다른 프로젝트에는 전체 기억" "$O" MAINRULE MAINDAY
for i in 1 2; do O=$(hook context-delta.sh UserPromptSubmit "" $S_MAIN "" "$Q"); no "글마다 찾아 넣기 $i" "$O" $ALLROOM; done
yes_ "찾기는 전체 기억을 찾음" "$(recall_ $S_MAIN "")" MAINMEM MAINDAY
no "maru recall·day" "$(recall_ $S_MAIN "")" $ALLROOM
no "지난 대화 검색" "$(search_ $S_MAIN "" $S_ROOM)" $ALLROOM; no "지난 대화 검색(하위 세션)" "$(search_ $S_MAIN "" $S_KID)" $ALLROOM
yes_ "지난 대화 검색은 다른 대화를 찾음" "$(search_ $S_MAIN "" $S_MAIN)" MAINTALK
no "첫 만남의 지난 대화 읽기" "$(run $S_MAIN "" python3 "$REPO/scripts/past_talks.py" read --projects "$PROJ")" $ALLROOM
O=$(texts $S_MAIN ""); no "회고·정리 지시문" "$O" $ALLROOM; yes_ "회고 지시문에는 나머지" "$O" MAINBOX MAINTODO MAINDEC MAINMARK "MEM=$MEM_D"
no "뺀 대화(환경에는 옛 프로젝트)" "$(hook session-context.sh SessionStart startup $S_OUT $KEY ""; hook context-delta.sh UserPromptSubmit "" $S_OUT $KEY "$Q"; recall_ $S_OUT $KEY; texts $S_OUT $KEY)" $ALLROOM

echo "== 끈 프로젝트의 대화에는 자기 것만 나온다($TLANG)"
for who in "$S_ROOM " "$S_ROOM $KEY" "$S_KID $KEY"; do
  set -- $who; s=$1; p=${2:-}
  O=$(hook session-context.sh SessionStart startup $s "$p" ""); no "시작 글 [${s:0:4} ${p:--}]" "$O" $ALLMAIN; yes_ "상시 규칙과 자기 일지 [${s:0:4} ${p:--}]" "$O" MAINRULE ROOMDAY
  hook context-delta.sh UserPromptSubmit "" $s "$p" 안녕 >/dev/null
  no "글마다 찾아 넣기 [${s:0:4} ${p:--}]" "$(hook context-delta.sh UserPromptSubmit "" $s "$p" "$Q")" $ALLMAIN
  O=$(recall_ $s "$p"); no "maru recall·day [${s:0:4} ${p:--}]" "$O" $ALLMAIN; yes_ "자기 기억·일지·결정을 찾음 [${s:0:4} ${p:--}]" "$O" ROOMMEM ROOMDAY ROOMLOOSE
  O=$(search_ $s "$p" $S_MAIN); no "지난 대화 검색 [${s:0:4} ${p:--}]" "$O" $ALLMAIN; yes_ "자기 대화를 찾음 [${s:0:4} ${p:--}]" "$O" ROOMTALK
  O=$(texts $s "$p"); no "회고 지시문 [${s:0:4} ${p:--}]" "$O" $ALLMAIN; yes_ "회고 지시문에 자기 것 [${s:0:4} ${p:--}]" "$O" ROOMBOX ROOMTODO ROOMDEC ROOMMARK "MEM=$ROOM"
done
done; TLANG=ko

echo "== 행동 단서"
mem "$MEM_D" cue-main feedback global cue MAINCUE; sed -i.bak 's/^  load: cue/  load: cue\n  cues: [act:push]/' "$MEM_D/cue-main.md"; rm -f "$MEM_D/cue-main.md.bak"
cue() { printf '{"hook_event_name":"PreToolUse","tool_name":"Bash","session_id":"%s","cwd":"%s","tool_input":{"command":"git push origin x"}}' "$1" "$PF" | run "$1" "$2" bash "$REPO/scripts/act-cue.sh"; }
yes_ "다른 대화에는 나옴" "$(cue $S_MAIN "")" MAINCUE; no "끈 프로젝트에는 전체 기억의 단서가 나오지 않음" "$(cue $S_ROOM "")" MAINCUE

echo "== 적는 길"
printf 'ROOMSAID 문단은 짧게' | run $S_ROOM "" bash "$REPO/bin/maru" remember - >/dev/null; check "끈 프로젝트에서 한 말은 그 프로젝트의 것으로" grep -q '^@blog/blog ROOMSAID' "$DATA/state/inbox.txt"
no "다른 대화의 찾기에 나오지 않음" "$(run $S_MAIN "" bash "$REPO/bin/maru" recall ROOMSAID 문단)" "ROOMSAID"
cat > "$T/fakemodel.sh" <<'EOS'
#!/bin/bash
printf 'done|8|blog/blog|NEWDAY 원고를 냈다\n' > "$FAKE_DATA/stage/journal.txt"
[ -z "$FAKE_PIN" ] || { printf 'shop|9|PINTODO 원고 내기|PINTODO 원고를 내 줘\nshop/shop|5|PINMARU 배포 확인|PINMARU 확인해 줘|maru\n' > "$FAKE_DATA/stage/todos.txt"; printf 'shop/shop|PINDEC 원고는 월요일에 낸다\n' > "$FAKE_DATA/stage/decisions.txt"; printf 'shop|pinproj|PINPROJ 일감\n' > "$FAKE_DATA/stage/projects.txt"; }
printf -- '---\nname: new-mem\ndescription: NEWMEM\nmetadata:\n  type: project\n  tags: [blog]\n  scope: global\n  load: scope\n---\nNEWMEM\n' > "$FAKE_MEM/new-mem.md"
i=INDEX.txt; [ -f "$FAKE_MEM/$i" ] || i=MEMORY.md; echo '- [새 것](new-mem.md) — NEWMEM' >> "$FAKE_MEM/$i"
echo "기억 하나를 더했다"
EOS
chmod +x "$T/fakemodel.sh"
reflect() { XENV="REFLECT_FAKE_MODEL=$T/fakemodel.sh"; run "$1" "" env FAKE_PIN="${3:-}" FAKE_DATA="$DATA" FAKE_MEM="$2" MARU_TODO_SETTLE=0 bash "$REPO/scripts/reflect.sh" --run "$PROJ/-tmp-talk/$1.jsonl" "$1"; local rc=$?; XENV=; return $rc; }
cp -Rp "$MEM_D" "$T/m1"
touch -t 202601010000 "$DATA/todos.txt"   # 회고의 대화보다 옛 목록
for s in $S_ROOM $S_KID; do
  rm -f "$ROOM/new-mem.md"; reflect $s "$ROOM" 1; rc=$?; [ $rc -eq 0 ] && ok "회고 0 [${s:0:4}]" || { bad "회고 rc=$rc"; tail -4 "$DATA/logs/reflect.log"; }
  check "기억은 따로 둔 폴더로 [${s:0:4}]" [ -f "$ROOM/new-mem.md" ]; check "일지도 [${s:0:4}]" grep -q NEWDAY "$ROOM/journal/$TODAY.md"
done
check "전체 기억 폴더는 한 글자도 바뀌지 않음" diff -r "$MEM_D" "$T/m1"; rm -rf "$T/m1"
check "사용자가 끝낸 할 일도 자기 일지에" grep -q ROOMMARK "$ROOM/journal/$TODAY.md"; check "남의 것은 적지 않음" [ -z "$(grep MAINMARK "$ROOM/journal/$TODAY.md")" ]
O=$(texts $S_MAIN "" ; hook session-context.sh SessionStart startup $S_MAIN "" ""; CWD=$REPO hook session-context.sh SessionStart startup $S_MAIN "" "")
no "끈 프로젝트의 회고가 남의 태그로 낸 할 일도 다른 대화에 나오지 않음" "$O" PINTODO PINMARU PINDEC PINPROJ; yes_ "그 프로젝트의 할 일로 고정" "$(cat "$DATA/todos.txt" "$DATA/todos-maru.txt")" "blog/blog|9|PINTODO" "blog/blog|5|PINMARU"
no "결정 후보도 남의 프로젝트에 쌓이지 않음" "$(grep PINDEC "$DATA/state/decision-candidates.txt" 2>/dev/null)" shop/shop; no "일감 등록은 버림" "$(cat "$DATA/projects.txt")" PINPROJ
check "이력도 따로" [ -d "$DATA/rooms/$RID/history.git" ]
reflect $S_MAIN "$MEM_D"; check "다른 대화의 회고 0" [ $? -eq 0 ]
check "다른 대화의 기억은 전체로" [ -f "$MEM_D/new-mem.md" ]; no "전체 일지에 끈 프로젝트의 할 일이 없음" "$(cat "$MEM_D"/journal/*.md)" ROOMMARK ROOMTODO
cp "$DATA/todos.txt" "$T/td"; cp "$DATA/todos-maru.txt" "$T/tm"; for i in 1 2 3 4 5 6 7; do echo "shop/shop|10|DREAM$i 배포|해 줘"; done > "$T/st.txt"; rm -f "$T/st2.txt"
run "" "" bash -c '. "$1/scripts/lib.sh"; python3 -I "$1/scripts/rooms.py" keep-todos "$MARU_DATA" "$3"; apply_todos "$2" replace; apply_todos "$3" merge' _ "$REPO" "$T/st.txt" "$T/st2.txt"
yes_ "새벽 정리의 통째 교체에도 끈 프로젝트의 할 일이 남음" "$(cat "$DATA/todos.txt" "$DATA/todos-maru.txt")" "blog/blog|8|ROOMTODO" "blog|6|ROOMTAGTODO" ROOMOWN DREAM1 DREAM7
cp "$T/td" "$DATA/todos.txt"; cp "$T/tm" "$DATA/todos-maru.txt"
grep -q 'room-todos.txt" merge' "$REPO/scripts/dream.sh" && ok "새벽 정리가 도로 더함" || bad "새벽 정리가 도로 더함"
# 중단된 회고의 스냅샷은 제 폴더에만 되돌린다
H1=$(cat "$MEM_D"/*.md | cksum); mkdir -p "$DATA/rooms/$RID/txn.reflect"; cp -Rp "$ROOM/." "$DATA/rooms/$RID/txn.reflect/"; ( cd "$ROOM" && find . -type f | sort | sed 's/^/00000000000000000000000000000000 /' ) > "$DATA/rooms/$RID/txn.reflect.A"
run "" "" bash -c '. "$1/scripts/lib.sh"; txn_recover "$MEM"' _ "$REPO"; check "전체 쪽은 따로 둔 스냅샷을 건드리지 않음" [ -e "$DATA/rooms/$RID/txn.reflect.A" ]
run $S_ROOM "" bash -c '. "$1/scripts/lib.sh"; maru_room "$2"; txn_recover "$MEM"' _ "$REPO" $S_ROOM; check "제 폴더에서 정리함" [ ! -e "$DATA/rooms/$RID/txn.reflect.A" ]; check "전체 기억은 그대로" [ "$(cat "$MEM_D"/*.md | cksum)" = "$H1" ]

echo "== 명령, 하위 세션, 함께 쓰는 풀, 보고"
cmds() { run "$1" "" bash "$REPO/bin/maru" todo; run "$1" "" bash "$REPO/bin/maru" project doc blog/blog --show; run "$1" "" bash "$REPO/bin/maru" project doc shop/shop --show; }
O=$(cmds $S_MAIN); no "다른 대화의 maru todo·project doc" "$O" ROOMTODO ROOMTAGTODO ROOMDEC; yes_ "나머지는 나옴" "$O" MAINTODO MAINDEC
O=$(cmds $S_ROOM); no "끈 프로젝트의 maru todo·project doc" "$O" MAINTODO MAINDEC; yes_ "자기 것은 나옴" "$O" ROOMTODO ROOMDEC
yes_ "대화 밖에서는 모두" "$(cmds "")" ROOMTODO MAINTODO ROOMDEC MAINDEC
pool() { run "" "" python3 -I - "$REPO/scripts" "$MEM_D" "$DATA" "$1" <<'PY'
import os, sys
sys.path.insert(0, sys.argv[1]); import mempick, recall
seen = []; recall.recall = lambda *a, **k: seen.append(os.environ.get("MARU_ROOM", "-"))
recall.pick_cands = lambda: []; mempick._answer = lambda *a: "x"; mempick.parse_need = lambda t: ["x"]
mempick._find(None, {"job": {"mem": sys.argv[2], "data": sys.argv[3], "mroom": sys.argv[4]}, "q": "x"}, ""); print(seen, os.environ.get("MARU_ROOM"))
PY
}
[ "$(pool blog/blog)" = "['blog/blog'] None" ] && ok "풀은 글마다 그 대화의 프로젝트로 찾고 푼다" || bad "풀: $(pool blog/blog)"
mkdir -p "$DATA/state/app/reports/ws01"; printf '{"v":1,"from":"a","at":1,"project":"blog/blog","text":"ROOMREPORT"}' > "$DATA/state/app/reports/ws01/1766000000001-00000001.json"; printf '{"v":1,"from":"a","at":1,"project":"shop/shop","text":"MAINREPORT"}' > "$DATA/state/app/reports/ws01/1766000000002-00000002.json"
O=$(run "" "" python3 -I -c 'import sys,datetime; sys.path.insert(0,sys.argv[1]); import brief_run as B; print(B.read_reports(sys.argv[2], datetime.date.today(), ""))' "$REPO/scripts" "$DATA"); no "아침 요약에 끈 프로젝트의 보고가 없음" "$O" ROOMREPORT; yes_ "다른 보고는 있음" "$O" MAINREPORT
mkdir -p "$T/acct" "$FAKE_HOME/.config/maru"; cp "$REPO/.claude/skills/recall/search.py" "$T/acct/"; printf '%s\n' "$REPO" > "$FAKE_HOME/.config/maru/root"
no "계정 폴더에 복사된 검색도 거름(환경 변수 없이)" "$(run $S_MAIN "" env -u MARU_HOME python3 "$T/acct/search.py" 배포)" ROOMTALK ROOMKID

echo "== 어느 쪽인지 알 수 없으면 멈춘다"
printf '{"v":1,"items":{"blog/blog":{"room":true' > "$DATA/project-config.json"
no "깨진 설정: 훅은 기억을 넣지 않음" "$(hook session-context.sh SessionStart startup $S_ROOM "" ""; hook context-delta.sh UserPromptSubmit "" $S_ROOM "" "$Q"; cue $S_ROOM "")" $ALLMAIN $ALLROOM MAINCUE
O=$(recall_ $S_MAIN ""; search_ $S_MAIN "" $S_ROOM); no "깨진 설정: 찾기도 내지 않음" "$O" $ALLMAIN $ALLROOM
printf '{"type":"user","message":{"content":"세 번째"}}\n{"type":"user","message":{"content":"네 번째"}}\n' >> "$PROJ/-tmp-talk/$S_ROOM.jsonl"
reflect $S_ROOM "$MEM_D"; check "깨진 설정: 회고는 다시 할 일로 남김(11)" [ $? -eq 11 ]
cfg ',"room":true'

echo "== 다시 켜기"
printf 'x\n' > "$T/nothing"; mem "$MEM_D" new-mem project global scope OTHERNEW
run "" "" bash "$REPO/scripts/mem-room.sh" on "$KEY"; check "켜기 0" [ $? -eq 0 ]; cfg ''
O=$(cat "$MEM_D"/*.md "$MEM_D"/journal/*.md); yes_ "기억과 일지가 전체로 돌아옴" "$O" ROOMMEM ROOMDAY ROOMLOOSE NEWDAY MAINMEM MAINDAY OTHERNEW NEWMEM
check "이름이 겹치면 둘 다 남김" [ -f "$MEM_D/new-mem-2.md" ]
[ "$(grep -c ROOMDAY "$MEM_D/journal/$TODAY.md")" = 1 ] && ok "일지 줄이 겹치지 않음" || bad "일지 줄이 겹치지 않음"
check "일지는 시각 순서" [ "$(grep '^## ' "$MEM_D/journal/$TODAY.md")" = "$(grep '^## ' "$MEM_D/journal/$TODAY.md" | sort -s -k2,2)" ]
no "따로 둔 폴더는 비움" "$(cat "$ROOM"/*.md "$ROOM"/journal/*.md 2>/dev/null)" ROOMMEM ROOMDAY NEWMEM
V=$(run "" "" bash -c '. "$1/scripts/lib.sh"; mem_validate "$MEM" "$(ls "$MEM"/*.md | grep -vc MEMORY)"' _ "$REPO"); [ -z "$V" ] && ok "전체 기억이 검사를 통과" || bad "검사: $V"
yes_ "다시 다른 대화에서 보임" "$(recall_ $S_MAIN "")" ROOMMEM ROOMDAY

echo "== 설정과 자리가 어긋나면 맞춘다(sync)"
sync_() { run "" "" bash "$REPO/scripts/mem-room.sh" sync; }
where() { local d; for d in "$MEM_D" "$ROOM"; do cat "$d"/*.md "$d"/journal/*.md 2>/dev/null | grep -c "$1" | sed 's/^[1-9][0-9]*$/1/'; done | tr -d '\n'; }
setup; cfg ',"room":true'; sync_; check "끈 설정: 옛 자리에 남은 것을 옮김" [ "$(where ROOMMEM)$(where ROOMDAY)$(where MAINMEM)" = 010110 ]
cfg ''; sync_; check "켠 설정(옛 백업을 되살림): 다시 합침" [ "$(where ROOMMEM)$(where ROOMDAY)$(where MAINMEM)" = 101010 ]
H1=$(ls "$DATA/backups" | wc -l); sync_; check "맞으면 아무것도 하지 않음" [ "$(ls "$DATA/backups" | wc -l)" = "$H1" ]
cfg ',"room":true'; sync_; rm -f "$DATA/project-config.json"; sync_; check "설정 파일이 없으면 합치지 않음" [ "$(where ROOMMEM)" = 01 ]
printf '{' > "$DATA/project-config.json"; sync_; check "설정이 깨졌으면 그대로" [ "$(where ROOMMEM)" = 01 ]
# 옮기는 중 어느 걸음에서 강제로 꺼져도 잃는 줄이 없고, 다음 sync 가 마저 옮긴다
cat > "$T/kill.py" <<'PY'
import os, sys
sys.path.insert(0, sys.argv[1]); import rooms, space_move as SM
n, cnt = int(sys.argv[2]), [0]
def tick(f):
    def g(*a, **k):
        cnt[0] += 1
        if cnt[0] == n: os.kill(int(open(os.path.join(sys.argv[2], "state", "lock.d", "pid")).read()), 9); os.kill(os.getpid(), 9)   # 스크립트까지 함께
        return f(*a, **k)
    return g
SM._write = tick(SM._write); SM._put_mem = tick(SM._put_mem); SM._fix_index = tick(SM._fix_index); rooms.os.unlink = tick(os.unlink)
sys.argv = ["rooms.py"] + sys.argv[3:]
r = rooms.main(sys.argv); sys.exit(r)
PY
mkdir -p "$T/kr"; cp -Rp "$REPO/scripts" "$T/kr/scripts"; mv "$T/kr/scripts/rooms.py" "$T/kr/scripts/rooms_real.py"
printf '%s\n' 'import os, sys' 'sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))' 'if len(sys.argv) > 1 and sys.argv[1] in ("off", "on") and os.environ.get("KILLAT"): os.execv(sys.executable, [sys.executable, "-I", os.environ["KILLPY"], os.environ["REALS"], os.environ["KILLAT"]] + sys.argv[1:])' 'from rooms_real import *' 'import rooms_real' 'if __name__ == "__main__": sys.exit(rooms_real.main(sys.argv))' > "$T/kr/scripts/rooms.py"
lost=; again=; killed=0
for n in 1 2 3 4 5 6 7 8; do for m in off on; do
  setup; if [ $m = on ]; then cfg ',"room":true'; sync_; cfg ''; else cfg ',"room":true'; fi
  run "" "" env KILLAT=$n KILLPY="$T/kill.py" REALS="$REPO/scripts" bash "$T/kr/scripts/mem-room.sh" $m "$KEY" >/dev/null 2>&1; [ $? -ne 137 ] || killed=$((killed+1))
  rm -rf "$DATA/state/lock.d"; for w in ROOMMEM ROOMDAY ROOMLOOSE ROOMTAGDAY WIDETAG MAINMEM MAINDAY; do [ "$(where $w)" != 00 ] || lost="$lost $m$n:$w"; done
  sync_; want=01; [ $m = on ] && want=10; for w in ROOMMEM ROOMDAY ROOMLOOSE WIDETAG; do [ "$(where $w)" = $want ] || again="$again $m$n:$w"; done
done; done
[ $killed -ge 12 ] && ok "실제로 강제 종료됨($killed)" || bad "강제 종료가 $killed 번뿐"
[ -z "$lost" ] && ok "강제로 꺼져도 잃는 줄이 없음" || bad "잃음:$lost"; [ -z "$again" ] && ok "다음에 마저 옮김" || bad "안 맞음:$again"
setup; rm -rf "$MEM_D"; run "" "" bash "$REPO/scripts/mem-room.sh" off "$KEY"; check "전체 기억 폴더가 없어도 끌 수 있음" [ $? -eq 0 ]
setup; for i in $(seq 1 90); do mem "$MEM_D" "many-$i" project project:blog/blog scope "MANY$i"; echo "- [m$i](many-$i.md) — 짧은 설명" >> "$MEM_D/MEMORY.md"; done
run "" "" bash "$REPO/scripts/mem-room.sh" off "$KEY"; check "기억이 90개여도 끌 수 있음" [ $? -eq 0 ]
setup; for i in $(seq 1 210); do mem "$MEM_D" "many-$i" project project:blog/blog scope "MANY$i"; done
run "" "" bash "$REPO/scripts/mem-room.sh" off "$KEY"; rc=$?; check "너무 많으면 5" [ $rc -eq 5 ]; check "실패하면 방에 사본을 남기지 않음" [ "$(ls "$ROOM" | grep -c many)" = 0 ]
setup
mkdir "$DATA/state/lock.d"; echo $$ > "$DATA/state/lock.d/pid"; XENV=MEMEDIT_LOCK_TRIES=1; run "" "" bash "$REPO/scripts/mem-room.sh" off "$KEY"; check "회고 중이면 12" [ $? -eq 12 ]; XENV=; rm -rf "$DATA/state/lock.d"

echo "결과: $((N-FAIL))/$N 통과"; [ $FAIL -eq 0 ]
