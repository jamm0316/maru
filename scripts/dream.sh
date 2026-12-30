#!/bin/bash
# @MX:NOTE 매일 1회 놓친 세션을 회고하고 기억을 정리한다
# @MX:SPEC docs/specs/memory-loop.md
# 매일 1회 정리(dream): 놓친 세션 회고(sweep) → 기억 정리(consolidate) → 커밋
# 테스트용: dream.sh --apply-deletions <memdir> <delete.txt>  (삭제 가드만 실행)
# 결과는 data/state/last.dream 에도 `epoch|ok|skip|fail|코드|until` 한 줄로 남는다(lib.sh record_outcome).
MODEL="${DREAM_MODEL:-sonnet}"            # 정리에 쓸 모델
CLAUDE_TIMEOUT="${DREAM_TIMEOUT:-600}"    # claude -p 하드 제한(초)
MAX_SWEEP="${DREAM_MAX_SWEEP:-8}"         # 한 번에 회고할 최대 세션 수
SWEEP_HOURS=${MARU_SWEEP_HOURS:-36}       # 최근 이 시간 안에 수정된 transcript만(기본 36). 놓친 세션 보충용으로 MARU_SWEEP_HOURS=96 처럼 일시 확장(1~720)
IDLE_MIN=60                               # 이 분 안에 수정된 건 진행 중일 수 있어 제외
SCRIPTS=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
# lib.sh 가 도구·기억 폴더 검증에 실패하면 여기서 로그·알림 처리 후 종료한다(조용히 넘어가지 않는다)
MARU_LIB_SOFT=1 . "$SCRIPTS/lib.sh"; lib_rc=$?   # MARU_HOME/MARU_DATA/MEM/STAGE 등 설정
unset MARU_LIB_SOFT
LOG=$LOGS/dream.log
MARKER=$STATE/dream.marker
mkdir -p "$LOGS" "$STATE" "$MARU_DATA/backups" 2>/dev/null
log() { echo "$(date '+%F %T') [dream] $*" >> "$LOG"; }

# 삭제 가드 apply_deletions 는 lib.sh 에 있다(reflect 와 공용)

if [ "${1:-}" = "--apply-deletions" ]; then apply_deletions "$2" "$3"; exit $?; fi

# @MX:NOTE 칸 환경이 없는 실행(launchd)은 등록된 active 회사마다 그 칸 환경으로 이 스크립트를 한 번씩 더 돌린다(R50)
# @MX:SPEC docs/specs/memory-loop.md
# 회사 칸 실행은 CLAUDE_CONFIG_DIR·MARU_DATA 가 그 회사 것이라 회사 기억·data 만 다룬다. 개인 쪽에서 읽는 것은 회사 slug·이름 목록뿐이다.
# 회사 쪽 실패는 개인 정리와 종료 코드에 영향을 주지 않는다. 기억 폴더가 아직 없는 회사(세션을 한 번도 안 연 회사)는 건너뛴다
if [ -z "${MARU_SPACE:-}" ] && [ "$lib_rc" -eq 0 ] && [ -f "$MARU_DATA/spaces.json" ]; then
  space_move sweep >/dev/null 2>&1   # 개인에 남은 회사 소속 줄을 회사 원본으로(spaces.md 「소속과 원본」). 실패해도 정리는 계속
  _croot=${MARU_COMPANY_ROOT:-$HOME/maru-company}
  while IFS=$'\t' read -r _cs _cn _cc _cd; do
    [ -n "$_cs" ] || continue
    log "회사 칸 정리 시작: $_cs"
    env CLAUDE_CONFIG_DIR="$_cc" MARU_DATA="$_cd" MARU_SPACE="company/$_cs" MARU_SPACE_NAME="$_cn" MARU_SPACE_READS= \
      PROJECTS= SKILLS= MEM= MARU_STATE= MARU_LOGS= MARU_DIGESTS= MARU_STAGE= MARU_WORK= MARU_SKILLS_VIEW= MARU_PROPOSALS= MARU_SQUAD_PROPOSALS= \
      bash "$SCRIPTS/dream.sh" >/dev/null 2>&1
    log "회사 칸 정리 끝: $_cs rc=$?"
  done < <(python3 -I "$SCRIPTS/spaces.py" dream-list "$MARU_DATA" "$_croot" "$MARU_HOME" 2>/dev/null)
fi

# 환경 오류: 로그 + 실패 횟수(첫 번째에 알림) 후 종료. 이 경우 어떤 세션도 처리 완료로 표시하지 않는다.
env_fail() { log "환경 오류: $*"; echo "마루 dream: $*" >&2; fail_bump dream env; record_outcome dream fail env; }
envreason=""
if [ "$lib_rc" -ne 0 ]; then envreason=${MARU_ENV_ERR:-도구/기억 폴더 확인 실패}
elif [ -z "${MEM_SETTINGS:-}" ]; then envreason="jq 로 설정 JSON 을 만들지 못함(jq 실행 불가?)"
elif [ ! -d "$MEM" ]; then envreason="기억 폴더가 없음: $MEM"
fi
if [ -n "$envreason" ]; then env_fail "$envreason — 정리 중단(sweep 도 하지 않음)"; exit 1; fi

# sweep 시간 창 검증: 1~720 정수만(앞의 0은 10진수로 취급)
case $SWEEP_HOURS in ''|*[!0-9]*) SWEEP_HOURS=bad ;; esac
if [ "$SWEEP_HOURS" != bad ] && [ ${#SWEEP_HOURS} -le 4 ]; then SWEEP_HOURS=$((10#$SWEEP_HOURS)); else SWEEP_HOURS=bad; fi
if [ "$SWEEP_HOURS" = bad ] || [ "$SWEEP_HOURS" -lt 1 ] || [ "$SWEEP_HOURS" -gt 720 ]; then
  log "MARU_SWEEP_HOURS 값이 올바르지 않음(1~720 정수): ${MARU_SWEEP_HOURS:-} — 종료"
  echo "MARU_SWEEP_HOURS 는 1~720 사이 정수여야 합니다: ${MARU_SWEEP_HOURS:-}" >&2
  record_outcome dream fail env
  exit 2
fi

# 잠금: 동시에 둘째 dream은 즉시 종료
DLOCK=$STATE/dream.lock.d
bash "$SCRIPTS/mem-room.sh" sync >/dev/null 2>&1   # 설정과 자리가 어긋난 프로젝트 메모리를 먼저 맞춘다(project-memory R2). 써 본 적이 없으면 바로 끝난다
acquire_lock "$DLOCK" 1 || { log "이미 실행 중 — 종료"; exit 0; }
trap 'rm -rf "$DLOCK"; rotate_log "$LOG"' EXIT
log "시작 (model=$MODEL, sweep 최대 $MAX_SWEEP, 시간 창 ${SWEEP_HOURS}시간)"

# @MX:ANCHOR [mem-metrics-daily] 기억 개선 지표: 어제까지 빠진 날을 metrics.jsonl 에 한 줄씩 붙인다(R46). 실패해도 정리는 계속한다
# @MX:SPEC docs/specs/memory-loop.md
mres=$(python3 -I "$MARU_HOME/scripts/metrics.py" collect --data "$MARU_DATA" --projects "$PROJECTS" --exclude "$MARU_WORK" 2>&1); mrc=$?
mres=$(printf '%s' "$mres" | tail -1)
if [ $mrc -eq 0 ]; then log "${mres:0:200}"; else log "metrics 실패 rc=$mrc(정리는 계속): ${mres:0:200}"; fi
# @MX:ANCHOR [mem-skill-use] 설치한 스킬이 불린 횟수를 skill-use.jsonl 에 하루 한 줄씩 붙인다(R54). 실패해도 정리는 계속한다
# @MX:SPEC docs/specs/skill-learn.md
sres=$(python3 -I "$MARU_HOME/scripts/skill-watch.py" use --data "$MARU_DATA" --projects "$PROJECTS" --exclude "$MARU_WORK" --skills "$SKILLS" 2>&1); src=$?
sres=$(printf '%s' "$sres" | tail -1)
if [ $src -eq 0 ]; then log "${sres:0:200}"; else log "skill-use 실패 rc=$src(정리는 계속): ${sres:0:200}"; fi
# @MX:ANCHOR [mem-skill-tend] 익힌 절차를 다듬는다: 쓴 횟수·검증됨·쉼·보관(R66·R67, 모델 없음). 쓰임 기록이 됐을 때만, 실패해도 정리는 계속
# @MX:SPEC docs/specs/skill-learn.md
if [ $src -eq 0 ]; then
  dres=$(python3 -I "$MARU_HOME/scripts/skill-learn.py" tend "$MARU_DATA" --skills "$SKILLS" 2>&1); drc=$?
  dres=$(printf '%s' "$dres" | tail -1)
  if [ $drc -ne 0 ]; then log "익힌 절차 다듬기 실패 rc=$drc(정리는 계속): ${dres:0:200}"; elif [ -n "$dres" ]; then log "${dres:0:200}"; fi
fi
# 의미 검색 계수 맞추기(설치했을 때만, 300초 안쪽, 실패해도 정리는 계속; docs/specs/memory-search.md S9)
tres=$(python3 -I "$MARU_HOME/scripts/recall-tune.py" --mem "$MEM" --data "$MARU_DATA" 2>&1 | tail -1)
[ -n "$tres" ] && log "${tres:0:200}"
# 지난 질문마다 필요했던 규칙 가리기(R53). 뒤의 mem_promote_always 가 이 수로 상시 규칙을 고른다. 600초 안쪽, 실패해도 정리는 계속.
# 사용량이 한도에 가까우면 부르지 않는다(다음 밤에 이어서 본다)
rm -f "$STATE/always-auto.txt.prev"
if [ -z "${DREAM_FAKE_MODEL:-}" ] && command -v claude >/dev/null 2>&1 && usage_gate >/dev/null; then
  nres=$(perl -e 'alarm shift; exec @ARGV' 600 python3 -I "$MARU_HOME/scripts/mem-needed.py" "$MEM" "$MARU_DATA" --projects "$PROJECTS" --exclude "$MARU_WORK" --lang "$MARU_LANG" --model "${NEEDED_MODEL:-sonnet}" 2>&1 | tail -1)
  [ -n "$nres" ] && log "${nres:0:200}"
  # @MX:ANCHOR [mem-repeat-asks] 되풀이되는 부탁을 7일에 한 번 세어 repeat-asks.json 에 둔다(R55). 200초 안쪽, 실패해도 정리는 계속
  # @MX:SPEC docs/specs/skill-learn.md
  qres=$(perl -e 'alarm shift; exec @ARGV' 200 python3 -I "$MARU_HOME/scripts/skill-watch.py" repeats "$MARU_DATA" --projects "$PROJECTS" --exclude "$MARU_WORK" --skills "$SKILLS" --lang "$MARU_LANG" 2>&1); qrc=$?
  qres=$(printf '%s' "$qres" | tail -1)
  if [ $qrc -ne 0 ]; then log "되풀이 부탁 세기 실패 rc=$qrc(정리는 계속): ${qres:0:200}"; elif [ -n "$qres" ]; then log "${qres:0:200}"; fi
  # @MX:ANCHOR [mem-skill-learn] 되풀이된 일의 절차를 하룻밤에 하나 만든다(R56~R65). 200초 안쪽, 실패해도 정리는 계속
  # @MX:SPEC docs/specs/skill-learn.md
  kres=$(perl -e 'alarm shift; exec @ARGV' 200 python3 -I "$MARU_HOME/scripts/skill-learn.py" make "$MARU_DATA" --projects "$PROJECTS" --exclude "$MARU_WORK" --skills "$SKILLS" --lang "$MARU_LANG" 2>&1); krc=$?
  kres=$(printf '%s' "$kres" | tail -1)
  if [ $krc -ne 0 ]; then log "익히기 실패 rc=$krc(정리는 계속): ${kres:0:200}"; elif [ -n "$kres" ]; then log "${kres:0:200}"; fi
fi

# @MX:ANCHOR [mem-dream-sweep] 놓친 세션을 골라 회고를 부른다
# @MX:SPEC docs/specs/memory-loop.md
# ---- a. Sweep: SessionEnd가 안 울린 세션 회고
# 일이 필요한 것만 상한에 센다: UUID 이름이 아니거나, 이미 끝까지 처리했거나(state/<sid>.lines),
# 이미 한 번 시도했거나(state/<sid>.swept) 하면 세지 않고 건너뜀. 오래된 것부터 처리해 시간 창(기본 36시간) 밖으로 밀려나지 않게 한다.
if maru_bsd; then st_fmt=(-f '%m %N'); else st_fmt=(-c '%Y %n'); fi   # 맥은 BSD stat, 그 밖은 GNU stat(platform R7)
cands=$(find "$PROJECTS" -maxdepth 2 -name '*.jsonl' -type f -mmin -$((SWEEP_HOURS*60)) -mmin +$IDLE_MIN \
  -exec stat "${st_fmt[@]}" {} + 2>/dev/null | sort -n | cut -d' ' -f2-)
found=0; cnt=0; skipped=0
while IFS= read -r f; do
  [ -n "$f" ] || continue
  found=$((found+1))
  sid=$(basename "$f" .jsonl)
  if ! [[ "$sid" =~ ^[0-9a-fA-F-]{36}$ ]]; then skipped=$((skipped+1)); continue; fi
  if reset_blocks "$f"; then skipped=$((skipped+1)); continue; fi   # 앱의 「처음부터 다시 시작」 이전 대화는 회고하지 않는다(lib.sh reset_blocks)
  total=$(wc -l < "$f" | tr -d ' ')
  done_l=$(cat "$STATE/$sid.lines" 2>/dev/null); [[ "$done_l" =~ ^[0-9]+$ ]] || done_l=0
  done_s=$(cat "$STATE/$sid.swept" 2>/dev/null); [[ "$done_s" =~ ^[0-9]+$ ]] || done_s=0
  if [ "$done_l" -ge "$total" ] || [ "$done_s" -ge "$total" ]; then skipped=$((skipped+1)); continue; fi
  [ "$cnt" -ge "$MAX_SWEEP" ] && break
  cnt=$((cnt+1))
  log "sweep $cnt: ${sid:0:8} (줄 ${done_l}→${total})"
  MARU_SWEEP=1 bash "$SCRIPTS/reflect.sh" --run "$f" "$sid" >> "$LOGS/reflect.log" 2>&1 </dev/null
  rrc=$?
  # 성공(0)이거나 의도적 건너뜀(10)일 때만 처리 완료로 표시한다. 실패(11)·잠금 시간 초과(12)는 다음 실행에서 재시도.
  case $rrc in
    0|10) echo "$total" > "$STATE/$sid.swept" ;;
    *) log "sweep ${sid:0:8}: reflect rc=$rrc — 처리 완료로 표시하지 않음(다음에 재시도)" ;;
  esac
done <<< "$cands"
log "sweep 끝: 후보 ${found}개, 건너뜀 ${skipped}개, 처리 ${cnt}개(상한 $MAX_SWEEP)"

# @MX:ANCHOR [mem-dream-consolidate] 모델 호출이 필요한지 판정하고 기억을 정리한다
# @MX:SPEC docs/specs/memory-loop.md
# ---- b. Consolidate: 모델 호출(sonnet)이 필요한 경우에만 부른다.
# 마커 = `v2 <기억 본문 해시> <epoch>`(해시는 journal/·diary/ 제외, epoch 는 그 정리를 시작한 때에서 1분 앞). 옛 형식(해시만)은 한 번 정상 실행시킨다.
# 다음을 모두 만족하면 모델을 부르지 않는다: (a) 본문이 마커 이후 안 바뀜 (b) 하루 회고를 맡길 날짜가 없음 (c) 마커 이후 덧붙은 중요도 8 이상 일지 항목이 없음.
cur=$(mem_body_hash "$MEM")
mk=$(cat "$MARKER" 2>/dev/null); mk_hash=""; mk_at=0
mk_re='^v2 ([0-9a-f]{32}) ([0-9]+)$'
if [[ "$mk" =~ $mk_re ]]; then mk_hash=${BASH_REMATCH[1]}; mk_at=${BASH_REMATCH[2]}; fi
if [ -n "$mk_hash" ] && [ "$cur" = "$mk_hash" ] && [ -z "$(diary_days_text)" ] && [ "$(journal_high_since "$MEM" "$mk_at")" = 0 ] && [ ! "$STATE/journal.late" -nt "$MARKER" ]; then
  log "기억 변경 없음 — 정리 건너뜀"
  # 모델 출력에 기대지 않는 정리만 한다: 일지 완료 표시 반영·오래된 일지 보관(기억 쓰기 잠금 아래에서)
  RLOCK=$STATE/lock.d
  acquire_lock "$RLOCK" 180 || { log "reflect 잠금 실패 — 일지 정리 건너뜀"; record_outcome dream skip lock; exit 0; }
  trap 'merge_pending_projects; rm -rf "$RLOCK" "$DLOCK"; rotate_log "$LOG"' EXIT
  txn_recover "$MEM"   # 앞선 실행이 도중에 끊겨 남은 검사받지 않은 기억을 되돌린다(R3a)
  apply_todo_marks
  archive_journal 14
  mem_promote_always "$MEM"   # R47: 기억이 안 바뀐 밤에도 쓰임 기록은 쌓인다. 올린 것이 있으면 기억 해시가 달라져 다음 밤 정리가 색인(MEMORY.md)을 다시 만든다
  mem_note_always "$MEM"
  hist_commit "dream: $(date +%F) — 일지 정리" "$MEM" && log "일지 정리 커밋 hash=$(hist_head7)"
  record_outcome dream ok
  exit 0
fi

# 사용량 게이트: 한도에 가까우면 모델을 부르지 않는다. 바로 전 시도가 사용량으로 건너뛴 것이면 이번에는 그대로 실행한다(이틀 연속 건너뛰지 않음).
if last_outcome_is dream skip usage; then
  log "어제도 사용량으로 건너뛰어 이번에는 게이트와 무관하게 실행"
elif ! ug=$(usage_gate); then
  log "사용량 게이트 닫힘($ug) — 정리 건너뜀"; record_outcome dream skip usage; exit 0
fi

# 기억 쓰기는 reflect와 같은 잠금을 쥐고 한다(최대 15분 대기)
RLOCK=$STATE/lock.d
acquire_lock "$RLOCK" 180 || { log "reflect 잠금 실패 — 정리 건너뜀"; record_outcome dream skip lock; exit 0; }
trap 'merge_pending_projects; rm -rf "$RLOCK" "$DLOCK"; rotate_log "$LOG"' EXIT   # 잠금을 놓기 전에 등록 대기를 합친다(child R29)
txn_recover "$MEM"   # 앞선 실행이 도중에 끊겨 남은 검사받지 않은 기억을 되돌린다(R3a)
rm -rf "$STAGE"; mkdir -p "$STAGE"
CONSOLIDATE_AT=$(( $(date +%s) / 60 * 60 - 60 ))   # 마커 epoch(분 단위로 기록되는 일지 블록 시각과 비교하므로 한 분 앞)
TXN=$STATE/txn.dream
mem_reconcile "$MEM"   # 세션이 직접 만든 기억 파일로 INDEX.txt 가 어긋났으면 맞춘다(R45, 스냅샷 앞: 모델이 실패해 되돌려도 남는다)
mem_settle_bad "$MEM" dream   # 머리말이 틀린 파일은 고치거나 따로 적고 계속한다(R51)
mem_index_prepare "$MEM"   # 전체 목록 INDEX.txt 가 없으면 MEMORY.md 로 만든다(스냅샷 앞)
before_n=$(find "$MEM" -maxdepth 1 -type f -name '*.md' ! -name MEMORY.md | wc -l | tr -d ' ')
DIARY_DAYS=$(diary_days_text)   # 하루 회고를 맡길 날짜(셸이 고른다, 최대 2개)
prompt="$(render_template "$(maru_localized "$MARU_HOME/prompts/consolidate-prompt.md")" MEMORY_DIR="$MEM" STAGE_DIR="$STAGE" DIARY_DAYS="$DIARY_DAYS" TODAY="$(local_date_plus 0)" DUE30="$(local_date_plus 30)" DUE90="$(local_date_plus 90)" CURRENT_TODOS="$(current_todos_text own)" RECENT_DECISIONS="$(recent_decisions_text)" RECENT_MARKS="$(recent_marks_text)" OPEN_PROJECTS="$(open_projects_text)" INDEX_BYTES="$(mem_index_bytes "$MEM")" INDEX_MAX="$MEM_INDEX_MAX" INDEX_SHRINK_AT="$MEM_INDEX_SHRINK_AT" INDEX_TARGET="$MEM_INDEX_TARGET")"
mkdir -p "$MARU_WORK" && cd "$MARU_WORK" || { env_fail "작업 폴더를 만들 수 없음: $MARU_WORK"; exit 1; }
# 되돌림 창을 최소화하려고 스냅샷은 모델 호출 직전에 뜬다(lib.sh txn_begin 설명 참고)
hist_save_before "정리"
txn_begin "$MEM" "$TXN" || { env_fail "기억 폴더 스냅샷 실패 — 정리 건너뜀(MEM 경로·권한 확인)"; txn_end "$TXN"; exit 1; }
log "정리 시작"
# 테스트 훅: DREAM_FAKE_MODEL(스크립트 경로)이 claude 호출을 대신한다. 사고 방지를 위해
# DREAM_ALLOW_FAKE=yes-i-am-testing 도 함께 있어야만 동작한다. launchd plist·훅 환경에는 둘 다 없다.
if [ -n "$DREAM_FAKE_MODEL" ] && [ "$DREAM_ALLOW_FAKE" = "yes-i-am-testing" ]; then
  log "!! 테스트 훅 사용: $DREAM_FAKE_MODEL"
  out=$(AGENT_REFLECTING=1 perl -e 'alarm shift; exec @ARGV' "$CLAUDE_TIMEOUT" "$DREAM_FAKE_MODEL" </dev/null 2>&1)
else
# @MX:WARN 아래 claude -p 의 --allowedTools 목록을 넓히지 않는다. --setting-sources "" 를 빼지 않는다(사용자 전역 훅이 -p 를 3분 붙잡는다, tests/headless-claude.js)
# @MX:REASON 넓히면 헤드리스 모델이 기억 폴더 밖을 읽거나 쓴다. dream 은 읽기 허용도 기억 폴더로만 좁혀 있다
tk_json=1   # 대입보다 앞에 둔다: 바로 아래 rc=$? 가 claude 의 종료 코드를 받아야 한다
out=$(AGENT_REFLECTING=1 perl -e 'alarm shift; exec @ARGV' "$CLAUDE_TIMEOUT" \
  claude -p "$prompt" --model "$MODEL" --output-format json \
  --no-session-persistence --permission-mode dontAsk --strict-mcp-config --setting-sources "" \
  --settings "$MEM_SETTINGS" \
  --tools Read,Grep,Glob,Write,Edit \
  --allowedTools "Read(/$MEM/**)" "Grep(/$MEM/**)" "Glob(/$MEM/**)" \
    "Edit(/$MEM/**)" "Edit(/$STAGE/**)" \
  </dev/null 2>&1)
fi
rc=$?
# 토큰 장부(tokenlog.py): 결과 JSON 의 사용량을 logs/tokens.jsonl 에 적고 out 을 결과 글로 되돌린다. 실패해도 정리를 막지 않는다
if [ -n "${tk_json:-}" ]; then
  tk_out=$(printf '%s' "$out" | python3 -I "$SCRIPTS/tokenlog.py" record dream "$LOGS" --rc "$rc" --model "$MODEL" --fixed "$(wc -c < "$(maru_localized "$MARU_HOME/prompts/consolidate-prompt.md")" 2>/dev/null | tr -d ' ')" --mem "$(find "$MEM" -maxdepth 1 -type f -name '*.md' 2>/dev/null | wc -l | tr -d ' ')" 2>/dev/null) && out=$tk_out
fi
txn_after "$MEM" "$TXN"
[ $rc -eq 142 ] && log "claude ${CLAUDE_TIMEOUT}s 초과 — 강제 종료"
log "claude 종료 rc=$rc"
printf '%s\n' "$out" | grep -v '^Warning: this sign-in' >> "$LOG"

reason=""; vfail=""
if [ $rc -ne 0 ]; then reason="모델 rc=$rc"
elif ! apply_deletions "$MEM" "$STAGE/delete.txt"; then reason="삭제 목록 거부"
elif comm -3 "$TXN.A" "$TXN.B" | grep -Eq ' \./journal(/|$)'; then reason="모델이 journal/ 을 건드림"
elif ! mem_fold_sources "$MEM"; then reason="sources 접기 실패"   # R23: 여러 줄 sources 를 한 줄로(검사 앞)
elif ! mem_strip_verified "$MEM" "$TXN"; then reason="verified 정리 실패"   # R19: txn_after 다음, mem_validate 앞
elif ! mem_promote_always "$MEM"; then reason="상시 규칙 올림 실패"   # R47: 쓰임 기록으로 자주 쓰인 규칙을 always 로(실패해도 0 이라 정리는 계속)
elif ! mem_enforce_always "$MEM" "$TXN"; then reason="상시 규칙 정리 실패"   # R28: 근거 없는 always 는 scope 로
elif ! mem_sweep_unused "$MEM" "$TXN"; then reason="망각 정리 실패"   # 30일 안 쓰인 상시 규칙은 scope 로, 90일 안 쓰인 cue 는 점수 0.8
elif ! mem_regen_short "$MEM" "$TXN"; then reason="MEMORY.md 줄이기 실패"   # 본 세션 색인은 코드가 만든다
else reason=$(mem_validate "$MEM" "$before_n") || true; vfail=$reason   # 기억 검사 실패만 사용자에게 알린다
fi
# 모델이 diary/ 를 직접 썼으면 그 하위만 실행 전 상태로 복원한다(실행 전체는 되돌리지 않는다). 하루 회고는 apply_diary 만 설치한다.
if [ -z "$reason" ] && comm -3 "$TXN.A" "$TXN.B" | grep -Eq ' \./diary(/|$)'; then
  txn_restore "$MEM" "$TXN" diary
  log "모델이 diary/ 를 건드림 — diary/ 만 실행 전 상태로 복원(나머지 변경은 유지)"
fi
if [ -n "$reason" ]; then
  txn_restore "$MEM" "$TXN"
  [ -f "$STATE/always-auto.txt.prev" ] && mv -f "$STATE/always-auto.txt.prev" "$STATE/always-auto.txt"   # 판정으로 올린 규칙 목록도 기억 폴더와 함께 되돌린다(R53)
  log "되돌림(변경 폐기, 커밋·삭제 없음): $reason"
  [ -n "$vfail" ] && notify_rejected dream "$vfail"
  # 실패 종류(R43): 기억 검사 거부는 횟수만 세고, 로그인 문구는 모델 출력에 인증 실패 문구가 있을 때만 낸다
  fkind=""; [ -n "$vfail" ] && fkind=rejected
  [ $rc -ne 0 ] && [ $rc -ne 142 ] && is_auth_error "$out" && fkind=auth
  nreason=$reason; [ $rc -eq 142 ] && nreason="모델 ${CLAUDE_TIMEOUT}초 초과"
  fail_bump dream "$fkind" "$nreason"
  fcode=other; [ $rc -eq 142 ] && fcode=timeout; [ "$fkind" = auth ] && fcode=login
  record_outcome dream fail "$fcode"
else
  txn_end "$TXN"   # 검사를 통과했다: 아래 단계에서 끊겨도 다음 실행이 통과한 정리를 되돌리지 않게 스냅샷을 먼저 지운다
  # 모델의 journal/ 변조 검사가 끝난 뒤에 셸이 오래된 일지를 archive/ 로 옮긴다(검사에 걸리지 않는 순서). 보관 뒤 스냅샷으로 마커를 기록한다.
  apply_todo_marks   # 사용자가 표시한 완료/안 함을 일지에 한 번만 반영(모델의 journal 변조 검사 뒤, 보관·마커 기록 앞)
  archive_journal 14
  mem_archive_deprecated   # R20: 폐기 14일 지난 기억을 archive/ 로(lock.d 를 쥔 채, 자체 스냅샷·검증)
  mem_note_always "$MEM"   # 상시 규칙 올림·내림을 다음 마루 세션 시작 알림에 남긴다
  apply_diary "$STAGE/diary" "$DIARY_DAYS"   # 하루 회고 설치: 모델의 diary/ 변조 검사 뒤(검사에 걸리지 않는 순서), 마커 기록·hist 커밋 앞(lib.sh)
  printf 'v2 %s %s\n' "$(mem_body_hash "$MEM")" "$CONSOLIDATE_AT" > "$MARKER"
  fail_reset dream
  notify_clear rejected.dream
  idx=$(mem_index_bytes "$MEM")
  [ "$idx" -gt "$MEM_INDEX_SHRINK_AT" ] && log "색인 크기 ${idx}바이트 — 줄이기 기준(${MEM_INDEX_SHRINK_AT}) 초과가 남음"
  record_outcome dream ok
fi
txn_end "$TXN"
if [ -z "$reason" ]; then   # 추천·할 일 목록: 기억 트랜잭션과 독립(lib.sh)
  apply_projects "$STAGE/projects.txt"         # 새 프로젝트 등록: 아래 할 일이 새 슬러그를 참조할 수 있게 먼저(lib.sh)
  apply_suggestions "$STAGE/suggestions.txt"   # (옛 방식)
  # 메모리를 따로 두는 프로젝트의 할 일은 모델이 보지 못했다: 적어 두었다가 통째로 바꾼 뒤 도로 더한다. 적지 못하면 이번에는 할 일을 바꾸지 않는다
  rm -f "$STAGE/room-todos.txt"; python3 -I "$SCRIPTS/rooms.py" keep-todos "$MARU_DATA" "$STAGE/room-todos.txt" || rm -f "$STAGE/todos.txt"
  apply_todos "$STAGE/todos.txt" replace       # 정리는 전체를 보고 전체 목록을 내므로 통째로 교체(옛 추천보다 우선)
  [ -f "$STAGE/todos.txt" ] && [ -f "$STAGE/room-todos.txt" ] && apply_todos "$STAGE/room-todos.txt" merge
  apply_goals "$STAGE/goals.txt"               # 목표 장부(기억 폴더 밖 data/goals.txt, 아침 요약의 엮기 재료): 같은 모델 호출에서 나온 것을 통째로 교체
fi
rm -rf "$STAGE"
# 기억의 「쓰는 상황」(when): 없는 기억 채우기 → 쓰임 기록으로 고치기. 같은 잠금 안, 각 10개·300초 안쪽, 실패해도 정리는 계속(docs/specs/memory-search.md S11)
if [ -z "$reason" ] && command -v claude >/dev/null 2>&1; then
  maru_resolve_lang
  whash=$(mem_body_hash "$MEM")
  for wm in fill revise; do
    wres=$(perl -e 'alarm shift; exec @ARGV' 300 python3 -I "$MARU_HOME/scripts/mem-when.py" "$wm" "$MEM" "$MARU_DATA" --max 10 --lang "$MARU_LANG" --model "${WHEN_MODEL:-haiku}" 2>&1 | tail -1)
    [ -n "$wres" ] && log "${wres:0:200}"
  done
  rm -f "$MEM"/*.memmeta.tmp 2>/dev/null
  # 검색 단서만 바뀐 것이라 정리 마커의 본문 해시를 새로 맞춘다(안 그러면 다음 밤에 「변경 있음」으로 정리 모델을 또 부른다)
  if [ -f "$MARKER" ] && [ "$(awk '{print $2}' "$MARKER")" = "$whash" ]; then
    printf 'v2 %s %s\n' "$(mem_body_hash "$MEM")" "$(awk '{print $3}' "$MARKER")" > "$MARKER"
  fi
fi
[ -n "$reason" ] && exit 0

# ---- c. Commit: 기억 폴더만
summary=$(printf '%s\n' "$out" | grep -v '^Warning: this sign-in' | grep -v '^$' | head -1 \
  | python3 -c 'import sys;print(sys.stdin.read().strip()[:100])')
# 일지 승격으로 만들거나 고친 기억 파일 목록(요약 출력의 `승격:` 줄, 모델이 쓴 그대로 — 검증하지 않은 로그용)
promoted=$(printf '%s\n' "$out" | grep -m1 -E '^(승격|Promoted):' | cut -c1-300)
[ -n "$promoted" ] && log "일지 승격 보고 — $promoted"
hist_commit "dream: $(date +%F) — ${summary:-정리}" "$MEM"
case $? in
  0) log "커밋 완료 hash=$(hist_head7)" ;;
  2) log "변경 없음(커밋 안 함)" ;;
esac   # 1(실패)은 hist_commit 이 로그와 알림을 남겼다
