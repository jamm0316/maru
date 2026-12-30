#!/bin/bash
# @MX:NOTE 기억 보기의 「말로 고치기」: 사용자가 고른 기억 파일 하나를 헤드리스 모델이 사용자 지시대로 고친다(되돌리기 1단계 포함)
# @MX:SPEC docs/specs/memory-loop.md
# 쓰는 법(앱이 부른다):
#   mem-edit.sh edit <파일.md>   표준입력: 사용자 지시(1~2000자). 그 파일과 색인의 그 줄만 고칠 수 있다.
#   mem-edit.sh set <파일.md>    표준입력: {"hash","desc","body"} JSON. 사용자가 쓴 글로 바꾼다(모델 없음, projects R14). hash 는 연 때의 파일 sha256
#   mem-edit.sh drop <파일.md>   표준입력: {"hash"} JSON. `status: deprecated` 로 바꿔 더 쓰지 않는다(파일은 남는다)
#   mem-edit.sh undo <파일.md>   직전 edit·set·drop 1건을 되돌린다. 그 뒤 파일·색인 줄이 다시 바뀌었으면 거부한다.
# 표준출력 마지막 줄: 모델의 한 줄 요약(edit 성공·변경 없음) 또는 거부 까닭.
# 종료 코드: 0 고침 / 4 연 뒤에 기억이 바뀜 / 6 비밀값처럼 보임(set) / 10 변경 없음 / 11 되돌림(검사 실패·모델 실패) / 12 잠금 못 얻음 / 13 기억 폴더가 이미 어긋남 / 2 입력 거부 / 69 환경 오류
# 안전: 회고와 같은 잠금(lock.d)·스냅샷(txn)·검사(mem_validate)를 쓴다. 바뀐 경로가 그 파일과 색인 밖이면 되돌린다(R44).
MODEL="${MEMEDIT_MODEL:-sonnet}"
CLAUDE_TIMEOUT="${MEMEDIT_TIMEOUT:-180}"
INSTR_MAX=2000
SCRIPTS=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
. "$SCRIPTS/lib.sh"   # 실패하면 lib.sh 가 exit 69
LOG=$LOGS/mem-edit.log
mkdir -p "$LOGS" "$STATE" 2>/dev/null
log() { echo "$(date '+%F %T') $*" >> "$LOG"; }
say() { printf '%s\n' "$1"; }

mode=${1:-}; f=${2:-}
case $mode in edit|set|drop|undo) ;; *) say "usage: mem-edit.sh edit|set|drop|undo <file.md>"; exit 2;; esac
# 파일 이름: 앱의 기억 목록 규칙(MEM_FILE_RE)과 같다. 색인·폴더 밖 경로는 받지 않는다.
if ! [[ "$f" =~ ^[a-z0-9][a-z0-9_-]{0,79}\.md$ ]] || [ "$f" = MEMORY.md ]; then say "$(T "기억 파일 이름이 올바르지 않습니다." "Invalid memory file name.")"; exit 2; fi
[ -d "$MEM" ] || { say "$(T "기억 폴더가 없습니다." "The memory folder does not exist.")"; exit 69; }
if [ -L "$MEM/$f" ] || [ ! -f "$MEM/$f" ]; then say "$(T "그 기억 파일을 찾지 못했습니다." "That memory file was not found.")"; exit 2; fi
IDX=$(basename "$(mem_index_file "$MEM")")
EDIR=$STATE/mem-edit   # 직전 1건의 되돌리기 자료: prev/<파일>, prev/<색인>, last(파일 이름과 고친 뒤 해시)

instr=""
if [ "$mode" = edit ]; then
  instr=$(head -c $((INSTR_MAX * 4 + 1)) | python3 -I -c '
import sys
raw = sys.stdin.buffer.read()
try: t = raw.decode("utf-8")
except UnicodeDecodeError: sys.exit(3)
t = "".join(ch for ch in t if ch in "\n\t" or ord(ch) >= 32 and ord(ch) != 127).strip()
if not t or len(t) > int(sys.argv[1]): sys.exit(3)
sys.stdout.write(t)' "$INSTR_MAX") || { say "$(T "지시가 비었거나 너무 깁니다(2000자 안쪽)." "The request is empty or too long (2000 characters max).")"; exit 2; }
fi

case $mode in set|drop) instr=$(head -c 200000) ;; esac

LOCK=$STATE/lock.d
acquire_lock "$LOCK" "${MEMEDIT_LOCK_TRIES:-6}" || { say "$(T "회고나 새벽 정리가 기억을 고치는 중입니다. 잠시 뒤 다시 해 주세요." "Reflection is updating memory right now. Try again shortly.")"; exit 12; }
txn_recover "$MEM"   # 앞선 실행이 도중에 끊겨 남은 검사받지 않은 기억을 되돌린다(R3a)
TXN=${TXN_HOME:-$STATE}/txn.mem-edit
PENDING=""   # 스냅샷 뒤 아직 끝맺지 않았으면 1: 신호(앱의 시간 초과 TERM 등)로 끝나도 EXIT 가 되돌린다
trap '[ -n "$PENDING" ] && { txn_after "$MEM" "$TXN"; txn_restore "$MEM" "$TXN"; log "[$f] 중단되어 되돌림"; }; txn_end "$TXN"; rm -rf "$LOCK"' EXIT
trap 'exit 143' TERM INT HUP

[ "$mode" != undo ] && mem_reconcile "$MEM"   # 세션이 직접 만든 기억 파일로 INDEX.txt 가 어긋났으면 맞춘다(R45). undo 는 그 기억의 줄만 되돌리므로 하지 않는다
mem_settle_bad "$MEM" mem-edit   # 다른 파일의 머리말 문제로 고치기가 막히지 않게(R51)
before_n=$(find "$MEM" -maxdepth 1 -type f -name '*.md' ! -name MEMORY.md | wc -l | tr -d ' ')
if ! pre=$(mem_validate "$MEM" "$before_n"); then
  log "[$f] 기억 폴더 검사 실패 — 건너뜀: $pre"
  say "$(T "기억 폴더 검사에 걸려 고치지 않았습니다: " "The memory folder failed its check, so nothing was changed: ")$pre"; exit 13
fi
lhash() { grep -F "($f)" "$1" 2>/dev/null | maru_md5 2>/dev/null; }   # 색인에서 이 기억을 가리키는 줄만의 해시(다른 줄의 변경은 되돌리기를 막지 않는다)
fhash() { local h; h=$(maru_md5 2>/dev/null < "$1"); [ -n "$h" ] && printf '%s' "$h" || printf 'x-%s' "$RANDOM$RANDOM"; }   # 실패하면 무엇과도 맞지 않는 값
# 바뀐 경로(./이름)를 한 줄씩: 스냅샷 A 와 B 의 차이
changed_paths() { comm -3 "$TXN.A" "$TXN.B" | sed 's/^[[:space:]]*[0-9a-f]\{32\} //' | sort -u; }
# 색인 변경이 그 파일을 가리키는 줄에만 있는지: idx_only <옛 색인> <새 색인> <파일>
idx_only() {
  python3 -I - "$1" "$2" "$3" <<'PY'
import difflib, sys
a = open(sys.argv[1], encoding="utf-8", errors="replace").read().split("\n")
b = open(sys.argv[2], encoding="utf-8", errors="replace").read().split("\n")
key = "(" + sys.argv[3] + ")"
for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
    if op == "equal": continue
    old, new = a[i1:i2], b[j1:j2]
    if len(old) != len(new) or any(key not in x for x in old + new): sys.exit(1)
PY
}
# 되돌리기: 옛 색인의 「(파일)」 줄들로 지금 색인의 「(파일)」 줄들을 바꾼다(첫 자리에 넣고 나머지는 뺀다). 다른 줄은 그대로. idx_put_lines <옛> <지금> <파일>
idx_put_lines() {
  python3 -I - "$1" "$2" "$3" <<'PY'
import os, sys
old = open(sys.argv[1], encoding="utf-8").read().split("\n")
cur = open(sys.argv[2], encoding="utf-8").read().split("\n")
key = "(" + sys.argv[3] + ")"
want = [l for l in old if key in l]
out, put = [], False
for l in cur:
    if key in l:
        if not put: out.extend(want); put = True
        continue
    out.append(l)
if not put:
    while out and out[-1] == "": out.pop()
    out.extend(want); out.append("")
tmp = sys.argv[2] + ".tmp"
open(tmp, "w", encoding="utf-8").write("\n".join(out))
os.replace(tmp, sys.argv[2])
PY
}
# 검사 단계: 회고와 같은 순서(R23 → R19 → R29 → 색인 줄이기 → mem_validate). 실패하면 까닭을 내고 1
post_checks() {
  local r
  if ! mem_fold_sources "$MEM"; then echo "sources 접기 실패"; return 1; fi
  # 사용자가 직접 쓴 것(set·drop)과 되돌리기는 모델이 쓴 글이 아니므로 verified 를 지우지 않는다
  if [ "$mode" = edit ] && ! mem_strip_verified "$MEM" "$TXN"; then echo "verified 정리 실패"; return 1; fi
  if ! mem_enforce_always "$MEM" "$TXN"; then echo "상시 규칙 정리 실패"; return 1; fi
  if ! mem_regen_short "$MEM" "$TXN"; then echo "MEMORY.md 줄이기 실패"; return 1; fi
  r=$(mem_validate "$MEM" "$before_n") || { echo "$r"; return 1; }
  return 0
}
commit_hist() { # commit_hist <메시지>
  local p paths=()
  while IFS= read -r p; do [ -n "$p" ] && paths+=("$MEM/${p#./}"); done < <(changed_paths)
  [ ${#paths[@]} -gt 0 ] || return 0
  hist_commit "$1" "${paths[@]}"
  return 0
}

if [ "$mode" = undo ]; then
  last=$(cat "$EDIR/last" 2>/dev/null)
  read -r lf lh lih <<< "$last"
  if [ "$lf" != "$f" ] || [ ! -f "$EDIR/prev/$f" ]; then say "$(T "되돌릴 직전 고침이 없습니다." "There is no recent edit to undo.")"; exit 2; fi
  if [ -z "$lh" ] || [ "$(fhash "$MEM/$f")" != "$lh" ] || { [ -f "$EDIR/prev/$IDX" ] && [ "$(lhash "$MEM/$IDX")" != "$lih" ]; }; then
    say "$(T "그 뒤에 기억이 다시 바뀌어 되돌리지 않았습니다." "The memory changed again since then, so it was not undone.")"; exit 2
  fi
  txn_begin "$MEM" "$TXN" || { say "$(T "기억 폴더 스냅샷에 실패했습니다." "Could not snapshot the memory folder.")"; exit 69; }
  PENDING=1
  reason=""
  cp -p "$EDIR/prev/$f" "$MEM/$f" && { [ ! -f "$EDIR/prev/$IDX" ] || idx_put_lines "$EDIR/prev/$IDX" "$MEM/$IDX" "$f"; } || reason=$(T "복사 실패" "copy failed")
  txn_after "$MEM" "$TXN"
  [ -n "$reason" ] || reason=$(post_checks)
  if [ -n "$reason" ]; then
    txn_restore "$MEM" "$TXN"; PENDING=""; log "[$f] 되돌리기 거부: $reason"
    say "$(T "되돌린 결과가 기억 검사를 통과하지 못해 그대로 두었습니다: " "Undo failed the memory check, so nothing changed: ")$reason"; exit 11
  fi
  PENDING=""; txn_ok "$TXN"
  commit_hist "mem-edit: $f — $(T "되돌리기" "undo")"
  rm -rf "$EDIR"; log "[$f] 되돌림"
  say "$(T "직전 고침을 되돌렸습니다." "Undid the last edit.")"; exit 0
fi

# ---- edit · set · drop ----
mem_index_prepare "$MEM"   # INDEX.txt 가 없으면 만든다(스냅샷 앞)
IDX=$(basename "$(mem_index_file "$MEM")")
if [ "$mode" = edit ]; then
prompt="$(render_template "$(maru_localized "$MARU_HOME/prompts/mem-edit-prompt.md")" MEMORY_DIR="$MEM" FILE="$f" INDEX="$IDX" TODAY="$(local_date_plus 0)")
$instr"
fi
txn_begin "$MEM" "$TXN" || { say "$(T "기억 폴더 스냅샷에 실패했습니다." "Could not snapshot the memory folder.")"; exit 69; }
PENDING=1
mkdir -p "$MARU_WORK" && cd "$MARU_WORK" || { say "$(T "작업 폴더를 만들지 못했습니다." "Could not create the work folder.")"; exit 69; }
if [ "$mode" != edit ]; then
log "[$f] 사용자가 직접 고침($mode)"
out=$(printf '%s' "$instr" | python3 -I "$SCRIPTS/mem_user.py" "$mode" "$MEM" "$f" "$IDX" "$(local_date_plus 0)" 2>>"$LOG"); rc=$?
ureason=""
case $rc in
  0) ;;
  4) ureason=$(T "그 사이에 기억이 바뀌었습니다. 다시 열어 확인해 주세요." "This memory changed in the meantime. Open it again.") ;;
  6) ureason=$(T "비밀번호나 키처럼 보이는 글은 메모리에 적을 수 없습니다." "Text that looks like a password or key can't be saved to memory.") ;;
  *) ureason=$(T "이 글은 저장할 수 없습니다." "This text can't be saved.") ;;
esac
if [ -n "$ureason" ]; then
  txn_after "$MEM" "$TXN"; txn_restore "$MEM" "$TXN"; PENDING=""; log "[$f] 직접 고침 거부 rc=$rc"; say "$ureason"
  case $rc in 4|6) exit $rc;; *) exit 11;; esac
fi
[ "$mode" = drop ] && out=$(T "사용자가 지움" "removed by the user") || out=$(T "사용자가 직접 고침" "edited by the user")
else
log "[$f] 고치기 시작(model=$MODEL, 지시 ${#instr}자)"
# 시험 훅: MEMEDIT_FAKE_MODEL + MEMEDIT_ALLOW_FAKE 가 둘 다 있을 때만 claude 대신 실행
if [ -n "${MEMEDIT_FAKE_MODEL:-}" ] && [ "${MEMEDIT_ALLOW_FAKE:-}" = "yes-i-am-testing" ]; then
  out=$(AGENT_REFLECTING=1 FAKE_FILE="$MEM/$f" FAKE_INDEX="$MEM/$IDX" perl -e 'alarm shift; exec @ARGV' "$CLAUDE_TIMEOUT" "$MEMEDIT_FAKE_MODEL" <<< "$prompt" 2>&1)
else
# @MX:WARN 아래 claude -p 의 --allowedTools 목록을 넓히지 않는다
# @MX:REASON 고치기 허용은 고른 파일과 색인뿐이다. 넓히면 사용자가 고르지 않은 기억까지 바뀐다
tk_json=1   # 대입보다 앞에 둔다: 바로 아래 rc=$? 가 claude 의 종료 코드를 받아야 한다
out=$(AGENT_REFLECTING=1 perl -e 'alarm shift; exec @ARGV' "$CLAUDE_TIMEOUT" \
  claude -p --model "$MODEL" --output-format json \
  --no-session-persistence --permission-mode dontAsk --strict-mcp-config --setting-sources "" \
  --settings "$MEM_SETTINGS" \
  --tools Read,Grep,Glob,Edit \
  --allowedTools "Read(/$MEM/**)" "Grep(/$MEM/**)" "Glob(/$MEM/**)" "Edit(/$MEM/$f)" "Edit(/$MEM/$IDX)" \
  <<< "$prompt" 2>&1)
fi
rc=$?
fi
# 토큰 장부(tokenlog.py): 사용량을 logs/tokens.jsonl 에 적고 out 을 결과 글로 되돌린다. 실패해도 고치기를 막지 않는다
if [ -n "${tk_json:-}" ]; then
  tk_out=$(printf '%s' "$out" | python3 -I "$SCRIPTS/tokenlog.py" record mem-edit "$LOGS" --rc "$rc" --model "$MODEL" 2>/dev/null) && out=$tk_out
fi
txn_after "$MEM" "$TXN"
summary=$(printf '%s\n' "$out" | grep -v '^Warning: this sign-in' | grep -v '^[[:space:]]*$' | tail -n 6 | python3 -I -c 'import sys;print(" ".join(sys.stdin.read().split())[:400])')   # 질문의 답은 몇 줄일 수 있다: 한 줄로 이어 400자
log "[$f] claude 종료 rc=$rc"

reason=""
if [ $rc -ne 0 ]; then
  reason=$(T "모델 실행 실패" "model run failed"); [ $rc -eq 142 ] && reason=$(T "모델 시간 초과(${CLAUDE_TIMEOUT}초)" "model timed out (${CLAUDE_TIMEOUT}s)")
  is_auth_error "$out" && reason=$(T "Claude 로그인이 필요합니다" "Claude sign-in is required")
else
  while IFS= read -r p; do
    case $p in "./$f") ;; "./$IDX") idx_only "$TXN/$IDX" "$MEM/$IDX" "$f" || reason=$(T "색인의 다른 줄을 건드림" "touched other index lines");;
      *) reason=$(T "고른 기억 밖의 파일을 건드림" "touched files outside the chosen memory");; esac
  done < <(changed_paths)
fi
if [ -z "$reason" ] && [ -z "$(changed_paths)" ]; then
  PENDING=""; log "[$f] 변경 없음"
  say "${summary:-$(T "바꾼 것이 없습니다." "Nothing was changed.")}"; exit 10
fi
[ -n "$reason" ] || reason=$(post_checks)   # 성공하면 빈 글
if [ -n "$reason" ]; then
  txn_restore "$MEM" "$TXN"; PENDING=""; log "[$f] 되돌림: $reason"
  say "$(T "원래대로 두었습니다: " "Left unchanged: ")$reason"; exit 11
fi
# 되돌리기 자료(직전 1건): 고치기 전 파일·색인과 고친 뒤 해시
rm -rf "$EDIR"; mkdir -p "$EDIR/prev" && chmod 700 "$EDIR"
PENDING=""; txn_ok "$TXN"   # 여기부터는 고친 것을 남긴다(되돌리기 자료·커밋이 실패해도 고침은 유효하다)
if cp -p "$TXN/$f" "$EDIR/prev/$f" && { ! changed_paths | grep -qx "./$IDX" || cp -p "$TXN/$IDX" "$EDIR/prev/$IDX"; }; then
  printf '%s %s %s\n' "$f" "$(fhash "$MEM/$f")" "$(lhash "$MEM/$IDX")" > "$EDIR/last"
else rm -rf "$EDIR"; fi
commit_hist "mem-edit: $f — ${summary:-$(T "사용자 지시로 고침" "edited on request")}"
mem_note_always "$MEM"
log "[$f] 고침 완료"
say "${summary:-$(T "고쳤습니다." "Updated.")}"
exit 0
