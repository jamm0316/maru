#!/bin/bash
# @MX:NOTE 회고·정리·이력·훅이 함께 쓰는 설정과 함수(기억 트랜잭션, 검증, 일지·할 일 설치, 환경 해석)
# @MX:SPEC docs/specs/memory-loop.md
# reflect.sh / dream.sh / hist 공용 설정과 함수 (source 전용). 호출 쪽이 log() 를 정의해 둬야 한다.
# 끝부분의 "환경 해석"이 python3/git 를 실제로 실행해 보고(필요하면 폴백 경로를 PATH 앞에 둔다) 기억 폴더(MEM)를
# 계산·검증한다. 실패하면 MEM 을 지우고 즉시 종료(exit 69)한다. 호출 쪽이 직접 처리하려면 source 전에
# MARU_LIB_SOFT=1 을 두면 종료 대신 return 1 한다(그때 MARU_ENV_ERR 에 원인이 있다).
# 시험용: MARU_TOOL_DIRS(폴백 후보 디렉터리, ':' 구분)로 후보 목록을 바꿀 수 있다.

# ===== 설정 블록 ==============================================================
# 우선순위: 환경변수 > $MARU_DATA/maru.conf > 기본값. maru.conf 는 `VAR=${VAR:-값}` 형식으로 쓴다.
_maru_lib=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
MARU_HOME=${MARU_HOME:-$(dirname "$_maru_lib")}            # 저장소 위치 (이 파일 기준으로 계산)
MARU_DATA=${MARU_DATA:-$MARU_HOME/data}                    # 개인 데이터(gitignore 대상)
# shellcheck disable=SC1091
[ -f "$MARU_DATA/maru.conf" ] && . "$MARU_DATA/maru.conf"
CLAUDE_DIR=${CLAUDE_CONFIG_DIR:-$HOME/.claude}             # Claude Code 설정 폴더
PROJECTS=${PROJECTS:-$CLAUDE_DIR/projects}                 # 대화 기록(transcript) 폴더
SKILLS=${SKILLS:-$CLAUDE_DIR/skills}                       # 전역 스킬 폴더(읽기 전용으로만 쓴다)

STATE=${MARU_STATE:-$MARU_DATA/state}
LOGS=${MARU_LOGS:-$MARU_DATA/logs}
DIGESTS=${MARU_DIGESTS:-$MARU_DATA/digests}
PROPOSALS=${MARU_PROPOSALS:-$MARU_DATA/skill-proposals}    # 스킬 제안만 쌓는다. 자동 설치 없음
SQUAD_PROPOSALS=${MARU_SQUAD_PROPOSALS:-$MARU_DATA/squad-proposals}   # 스쿼드 제안만 쌓는다(squads.py propose 가 검증해 옮김). 자동 설치 없음
STAGE=${MARU_STAGE:-$MARU_DATA/stage}                      # 헤드리스 모델이 쓸 수 있는 임시 폴더(memory 외 유일)
# 헤드리스 실행의 cwd. 저장소(git 루트) 밖의 빈 폴더여야 한다: 저장소 안이면 프로젝트 설정
# (홈 전체 접근 허용)과 CLAUDE.md 가 읽히고, cwd 아래 읽기는 자동 허용되기 때문이다.
case ${MARU_SPACE:-} in company/*) _maru_work_def=$MARU_DATA/work ;; *) _maru_work_def=$HOME/.maru-work ;; esac   # 회사 칸은 개인 홈 아래를 쓰지 않고 그 회사 data 안에 둔다
MARU_WORK=${MARU_WORK:-$_maru_work_def}
MARU_SKILL_AUTOINSTALL=${MARU_SKILL_AUTOINSTALL:-}         # 1이면 install.sh 가 "검토 후 문제 없으면 에이전트가 직접 설치" 문구를 쓴다(기본: 사용자 동의 후 설치)
MAX_DELETE=${MAX_DELETE:-5}                                # 한 번에 삭제 가능한 최대 기억 파일 수(비율 20%와 함께 적용)
SKILLS_VIEW=${MARU_SKILLS_VIEW:-$MARU_DATA/skills-view}    # 헤드리스 모델이 읽는 스킬 복사본(심볼릭 링크 우회 방지)
# 사용량 게이트(usage_gate): data/usage.json 의 사용률(%)이 이 값 이상이면 회고·정리의 모델 호출을 건너뛴다. 0 이면 그 기준을 끈다. 0~100 정수가 아니면 기본값을 쓴다.
MARU_USAGE_GATE_5H=${MARU_USAGE_GATE_5H:-90}                      # 5시간 창 기준(%)
MARU_USAGE_GATE_7D=${MARU_USAGE_GATE_7D:-95}                      # 7일 창 기준(%)
# PATH 앞에 둘 디렉터리(시험에서는 MARU_PATH_PREFIX= 로 비울 수 있다)
MARU_PATH_PREFIX=${MARU_PATH_PREFIX-/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$HOME/.bun/bin}
[ -z "$MARU_PATH_PREFIX" ] || PATH="$MARU_PATH_PREFIX:$PATH"
export PATH
# ==============================================================================

# ---- 운영체제 차이(platform R7): 맥은 BSD 도구(stat -f, md5), 리눅스·윈도우 Git Bash 는 GNU 도구(stat -c, md5sum) ----
# @MX:ANCHOR [platform-shell-tools] 파일 크기·시각·해시를 운영체제에 맞는 도구로 읽는다
# @MX:SPEC docs/specs/platform.md
MARU_OS=${MARU_OS:-$(uname -s 2>/dev/null)}
maru_bsd() { case $MARU_OS in Darwin|*BSD) return 0 ;; *) return 1 ;; esac; }
maru_is_win() { case $MARU_OS in MINGW*|MSYS*|CYGWIN*) return 0 ;; *) return 1 ;; esac; }
# 윈도우: 앱이 실어 온 도구(win/jq.exe)를 PATH 앞에 둔다. Git for Windows 에는 jq 가 없다(platform R9)
if maru_is_win && [ -d "$MARU_HOME/win" ]; then case ":$PATH:" in *":$MARU_HOME/win:"*) ;; *) PATH="$MARU_HOME/win:$PATH"; export PATH ;; esac; fi
# 파일 크기(바이트), 못 읽으면 0: maru_fsize <파일>
maru_fsize() { local n; if maru_bsd; then n=$(stat -f %z "$1" 2>/dev/null); else n=$(stat -c %s "$1" 2>/dev/null); fi; [[ "$n" =~ ^[0-9]+$ ]] && printf '%s\n' "$n" || echo 0; }
# 만든 시각(epoch), 모르면 빈 값: maru_btime <파일>
maru_btime() { if maru_bsd; then stat -f %B "$1" 2>/dev/null; else stat -c %W "$1" 2>/dev/null; fi; }
# 표준 입력의 md5 16진수만: maru_md5 < 파일
maru_md5() { if maru_bsd; then md5 -q; else md5sum | cut -d' ' -f1; fi; }

# 로그 1MB 초과 시 .1로 회전: rotate_log <파일>
rotate_log() {
  if [ "$(maru_fsize "$1")" -gt 1048576 ]; then mv -f "$1" "$1.1"; fi
}

# 잠금: mkdir 성공한 쪽만 소유. PID를 기록한다.
# stale = (PID 사망) 또는 (PID 기록 전에 죽은 1분 넘은 빈 잠금) 또는 (PID와 무관하게 2시간 초과).
# stale 인수는 잠금 디렉터리를 고유 이름으로 mv 한 뒤 지워서 두 대기자가 동시에 이기지 못하게 한다.
# acquire_lock <잠금디렉터리> <최대 시도(5초 간격)>. 성공 0 / 실패 1
acquire_lock() {
  local lock=$1 tries=$2 i=1 opid stale d
  while :; do
    if mkdir "$lock" 2>/dev/null; then echo $$ > "$lock/pid"; return 0; fi
    opid=$(cat "$lock/pid" 2>/dev/null); stale=0
    if [ -n "$(find "$lock" -maxdepth 0 -mmin +120 2>/dev/null)" ]; then stale=1
    elif [ -n "$opid" ]; then kill -0 "$opid" 2>/dev/null || stale=1
    elif [ -n "$(find "$lock" -maxdepth 0 -mmin +1 2>/dev/null)" ]; then stale=1
    fi
    if [ "$stale" = 1 ]; then
      d="$lock.stale.$$.$RANDOM"
      if mv "$lock" "$d" 2>/dev/null; then
        # 내가 본 그 잠금이 맞는지 확인(그 사이 누가 새로 잡은 살아있는 잠금을 옮겼다면 되돌림)
        if [ "$(cat "$d/pid" 2>/dev/null)" = "$opid" ] || [ -n "$(find "$d" -maxdepth 0 -mmin +120 2>/dev/null)" ]; then
          rm -rf "$d"
        else
          mv "$d" "$lock" 2>/dev/null || rm -rf "$d"
        fi
      fi
      continue   # stale 정리는 시도 횟수를 쓰지 않음
    fi
    [ "$i" -ge "$tries" ] && return 1
    i=$((i+1)); sleep 5
  done
}

# memory 디렉터리 스냅샷(파일별 md5): mem_snap <memdir>
mem_snap() {
  # GNU 는 md5 -r 모양(「해시 경로」)에 맞춘다: 빈 폴더면 실행 안 함(-r), 두 칸·* 표지·이스케이프 표지 \ 를 걷는다
  (cd "$1" 2>/dev/null || exit 1
   if maru_bsd; then find . -type f -print0 | xargs -0 md5 -r 2>/dev/null
   else find . -type f -print0 | xargs -0 -r md5sum -- 2>/dev/null | sed 's/^\\\{0,1\}\([0-9a-f]*\) [ *]/\1 /'; fi | sort)
}
# 기억 본문 해시(journal/·diary/ 제외): dream 의 "기억이 바뀌었나" 표지용. 일지·하루 회고만 늘어난 것은 본문 변경으로 보지 않는다.
# 기억 본문 = journal/·diary/ 밖의 *.md 파일(MEMORY.md 포함)만. .DS_Store 같은 부스러기 파일은 해시에 넣지 않는다.
mem_body_hash() { mem_snap "$1" | grep -v -e ' \./journal/' -e ' \./diary/' | grep -E ' \./(.*\.md|INDEX\.txt)$' | maru_md5; }
# 일지에서 epoch 이후 덧붙은 중요도 8 이상 항목 수: journal_high_since <memdir> <epoch>. journal/ 최상위 날짜 파일(일반 파일)의
# `## HH:MM …` 블록 시각(파일 날짜 + 시각, 로컬)이 epoch 보다 뒤인 블록의 `- [한 일|결정|남은 일] (8~10) …` 줄을 센다.
# 읽는 데 실패하면 보수적으로 1("있음")을 출력한다.
journal_high_since() {
  python3 -I - "$1/journal" "$2" <<'PY' 2>/dev/null || echo 1
import datetime, os, re, stat, sys
jd, since = sys.argv[1], int(sys.argv[2])
if os.path.islink(jd) or not os.path.isdir(jd): print(0); sys.exit(0)
ITEM = re.compile(r"^- \[(?:한 일|결정|남은 일)\] \((?:10|[89])\) \S")
HEAD = re.compile(r"^## ([0-9]{2}):([0-9]{2})")
NAME = re.compile(r"([0-9]{4}-[0-9]{2}-[0-9]{2})\.md")
n = 0
for name in os.listdir(jd):
    m = NAME.fullmatch(name)
    if not m: continue
    try: d = datetime.date.fromisoformat(m.group(1))
    except ValueError: continue
    p = os.path.join(jd, name)
    try:
        st = os.lstat(p)
        if not stat.S_ISREG(st.st_mode) or st.st_size > 262144 or st.st_mtime < since: continue
        text = open(p, "rb").read().decode("utf-8")
    except (OSError, UnicodeDecodeError): continue
    ts = None
    for line in text.split("\n"):
        h = HEAD.match(line)
        if h:
            try: ts = datetime.datetime(d.year, d.month, d.day, int(h.group(1)), int(h.group(2))).timestamp()
            except ValueError: ts = None
            continue
        if ts is not None and ts > since and ITEM.match(line.rstrip("\r")): n += 1
print(n)
PY
}

# ---- 트랜잭션: 모델 실행 직전 memory 를 복사하고 파일별 체크섬 목록 A 를 만든다.
# 모델 종료 직후 목록 B 를 만든다. 되돌릴 대상은 diff(A,B), 즉 "이번 실행이 바꾼 경로"뿐이다.
# 알려진 한계: 세션 도중(journal-tick) 회고가 실패해 되돌려질 때, 그 실행 시간대에 다른 살아 있는 세션이 쓴 기억 파일도 함께 되돌려질 수 있다.
# 한계(남는 경합): A~B 사이 약 수십 초 동안 같은 파일을 다른 세션이 고치면 그 변경도 이번 실행의 것으로 보고 되돌린다.
# 그 밖의 시간대·다른 파일에 대한 쓰기는 보존된다. 그래서 txn_begin 은 모델 호출 직전에, txn_after 는 직후에 부른다.
# 되돌리기 전에는 지금 내용을 data/backups/txn-kept/ 에 남긴다(_txn_keep_dir): 다른 세션이 쓴 기억이 함께 되돌려져도 거기서 찾을 수 있다.
# txn_begin <memdir> <snapdir> / txn_after <memdir> <snapdir> / txn_restore <memdir> <snapdir> [부분경로] / txn_end <snapdir>
# txn_restore 에 부분경로(예: diary)를 주면 그 하위만 실행 전 상태로 되돌린다(추가된 파일 삭제·바뀐/지워진 파일 복원·빈 폴더 정리). 나머지 변경은 그대로 둔다.
# @MX:ANCHOR [mem-txn] 기억 폴더 스냅샷과 되돌림(txn_restore)
# @MX:SPEC docs/specs/memory-loop.md
# 곁 파일: .A·.B 체크섬 목록, .pid 주인, .del 셸이 지운 기억 이름(apply_deletions), .ok 검사 통과 표지(txn_ok: 끊겨도 되돌리지 않는다)
txn_begin() { txn_end "$2"; echo $$ > "$2.pid"; mkdir -p "$2" && cp -Rp "$1/." "$2/" && mem_snap "$1" > "$2.A.tmp" && mv -f "$2.A.tmp" "$2.A"; }   # .A 가 있으면 스냅샷이 온전하다(txn_recover 가 믿는다)
txn_after() { mem_snap "$1" > "$2.B"; }
txn_ok() { : > "$1.ok"; }
# 되돌리기 직전 내용을 둘 새 폴더 경로를 낸다: _txn_keep_dir <snapdir>. 폴더는 되돌리는 쪽이 남길 것이 있을 때만 만든다. 14일 지난 것과 30개를 넘는 옛것은 지운다.
_txn_keep_dir() {
  local base="$MARU_DATA/backups/txn-kept" name d
  [ -L "$MARU_DATA/backups" ] || [ -L "$base" ] && return 0
  name=${1##*/}; name=${name#txn.}
  if [ -d "$base" ]; then
    find "$base" -mindepth 1 -maxdepth 1 -type d -name '20*' -mtime +14 -exec rm -rf {} + 2>/dev/null
    find "$base" -mindepth 1 -maxdepth 1 -type d -name '20*' 2>/dev/null | sort -r | tail -n +30 | while IFS= read -r d; do rm -rf "$d"; done
  fi
  printf '%s' "$base/$(date +%Y%m%d-%H%M%S)-$name-$$-$RANDOM"
}
# @MX:WARN 되돌림은 기억 폴더 전체를 복원한다
# @MX:REASON 같은 시간대에 다른 세션이 쓴 기억도 함께 되돌릴 수 있다(알려진 한계). 그래서 되돌리기 전 내용을 남긴다
# 넷째 인자 recover 는 txn_recover 전용: 바뀐 시각이 그 실행의 창 안인 파일만 되돌리고, 사라진 파일은 그 실행의 셸이 지운 것(.del)만 되살린다. 되돌리다 실패하면 1.
txn_restore() {
  [ -f "$2.B" ] || txn_after "$1" "$2"
  local out rc
  out=$(python3 -I - "$1" "$2" "${3:-}" "$(_txn_keep_dir "$2")" "${4:-}" <<'PY'
import os, shutil, stat, sys
mem, snap, sub, keep, recover = sys.argv[1:6]
sub = sub.strip("/")
WINDOW = 660   # 모델 시간 제한(최대 600초)에 여유를 더한 값
t0 = os.stat(snap + ".A").st_mtime if recover else 0
deleted = set()
if recover and os.path.isfile(snap + ".del"): deleted = {"./" + l for l in open(snap + ".del", encoding="utf-8", errors="replace").read().split("\n") if l}
kept, unkept, left = 0, 0, 0
def keep_copy(p):
    """되돌리기 전 내용을 남긴다. 실패해도 되돌리기는 한다."""
    global kept, unkept
    cur = os.path.join(mem, p)
    try:
        if not stat.S_ISREG(os.lstat(cur).st_mode): return
        if not keep: raise OSError("보관 폴더 없음")
        old = os.umask(0o077)
        try:
            to = os.path.join(keep, p); os.makedirs(os.path.dirname(to), exist_ok=True); shutil.copy2(cur, to); os.chmod(to, 0o600)
        finally: os.umask(old)
        kept += 1
    except FileNotFoundError: pass
    except OSError: unkept += 1
if sub and os.path.islink(os.path.join(mem, sub)): os.remove(os.path.join(mem, sub))   # 링크로 바꿔 놓았으면 링크만 걷어내고 복원(링크 너머로 쓰지 않는다)
def load(f):
    d = {}
    for line in open(f, encoding="utf-8", errors="surrogateescape"):
        line = line.rstrip("\n")
        if line: h, p = line.split(" ", 1); d[p] = h
    return d
A, B = load(snap + ".A"), load(snap + ".B")
for p in sorted(set(A) | set(B)):
    if A.get(p) == B.get(p): continue
    if sub and not p.startswith("./" + sub + "/"): continue
    dst, src = os.path.join(mem, p), os.path.join(snap, p)
    if recover:
        try: mt = os.lstat(dst).st_mtime
        except OSError: mt = None
        if mt is None and p not in deleted or mt is not None and not t0 - 2 <= mt <= t0 + WINDOW: left += 1; continue
    keep_copy(p)
    if p in A:
        os.makedirs(os.path.dirname(dst), exist_ok=True); shutil.copy2(src, dst)
    elif os.path.lexists(dst):
        os.remove(dst)
if sub:   # 모델이 새로 만든 빈 폴더 정리(실행 전에 없던 폴더만)
    for root, dirs, files in os.walk(os.path.join(mem, sub), topdown=False):
        rel = os.path.relpath(root, mem)
        if not os.path.isdir(os.path.join(snap, rel)) and not os.listdir(root):
            try: os.rmdir(root)
            except OSError: pass
msg = []
if kept: msg.append("되돌리기 전 기억 %d개를 남김: backups/txn-kept/%s" % (kept, os.path.basename(keep)))
if unkept: msg.append("되돌리기 전 내용을 남기지 못한 파일 %d개" % unkept)
if left: msg.append("그 실행 뒤에 바뀌거나 사라진 파일 %d개는 그대로 둠" % left)
if msg: print(", ".join(msg))
PY
  ); rc=$?
  [ $rc -eq 0 ] || out="기억 되돌리기 오류(rc=$rc) — 일부가 되돌려지지 않았을 수 있음${out:+, $out}"
  [ -n "$out" ] && declare -F log >/dev/null && log "$out"
  [ $rc -eq 0 ]
}
txn_end() { rm -rf "$1" "$1.A" "$1.B" "$1.A.tmp" "$1.pid" "$1.del" "$1.ok"; }
# 앞선 실행이 도중에 강제로 끝나 스냅샷이 남았으면, 검사받지 않은 기억을 그 실행 전으로 되돌리고 스냅샷을 지운다.
# lock.d 를 쥔 직후에만 부른다. 2시간 넘은 잠금은 주인이 살아 있어도 넘어오므로, 주인(.pid)이 살아 있는 스냅샷은 건드리지 않는다.
# 되돌리지 못한 스냅샷은 txn.stuck-<이름> 으로 두고 다음에 다시 한다. txn_recover <memdir>. 항상 0.
txn_recover() {
  local s n x pid th=${TXN_HOME:-$STATE}   # 따로 두는 메모리의 스냅샷은 그 폴더 곁에 있다: 다른 기억 폴더에 되돌리지 않게
  for s in "$th"/txn.*; do
    n=${s##*/txn.}; n=${n%%.*}; s=$th/txn.$n
    ls -d "$s" "$s".* >/dev/null 2>&1 || continue   # 앞 바퀴에서 치웠다
    pid=$(cat "$s.pid" 2>/dev/null)
    if [[ "$pid" =~ ^[0-9]+$ ]] && [ "$pid" != $$ ] && kill -0 "$pid" 2>/dev/null; then continue; fi
    if [ -d "$s" ] && [ ! -L "$s" ] && [ -f "$s.A" ] && [ ! -e "$s.ok" ]; then
      declare -F log >/dev/null && log "중단된 실행 정리: txn.$n 의 검사받지 않은 기억을 실행 전으로 돌림"
      txn_after "$1" "$s"
      if ! txn_restore "$1" "$s" "" recover; then
        case $n in stuck-*) ;; *) txn_end "$th/txn.stuck-$n"; for x in "" .A .B .del; do [ -e "$s$x" ] && mv -f "$s$x" "$th/txn.stuck-$n$x"; done ;; esac
        continue
      fi
    fi
    txn_end "$s"
  done
  return 0
}

# 색인(MEMORY.md) 크기 상한(바이트). mem_validate 가 넘으면 거부한다.
# 새벽 정리는 MEM_INDEX_SHRINK_AT(상한의 80%)을 넘으면 설명을 줄여 MEM_INDEX_TARGET(75%) 아래로 맞춘다(consolidate-prompt 3번).
MEM_INDEX_MAX=25600
MEM_INDEX_SHRINK_AT=$((MEM_INDEX_MAX * 80 / 100))
MEM_INDEX_TARGET=$((MEM_INDEX_MAX * 75 / 100))
# 전체 목록 파일: INDEX.txt 가 있으면 그것(본 세션 MEMORY.md 는 코드가 줄여 만든다), 없으면 옛 MEMORY.md.
mem_index_file() { if [ -f "$1/INDEX.txt" ] && [ ! -L "$1/INDEX.txt" ]; then echo "$1/INDEX.txt"; else echo "$1/MEMORY.md"; fi; }
# 색인 바이트 수: mem_index_bytes <memdir>. 파일이 없으면 0.
mem_index_bytes() { local f; f=$(mem_index_file "$1"); if [ -f "$f" ]; then wc -c < "$f" | tr -d ' '; else echo 0; fi; }
# 모델 호출 앞: INDEX.txt 가 없으면 지금의 MEMORY.md 로 만든다(스냅샷에 들어가도록 txn_begin 앞에서 부른다).
mem_index_prepare() { command -v python3 >/dev/null 2>&1 && [ -f "$_maru_lib/memindex.py" ] && python3 -I "$_maru_lib/memindex.py" prepare "$1" >/dev/null 2>&1; return 0; }
# 사전 검사 앞(잠금 lock.d 를 쥔 채): 대화 세션이 기억 파일을 직접 만들거나 지우면 전체 목록 INDEX.txt 가 어긋나고,
# 그러면 사전 검사(mem_validate)가 실패해 회고·고치기가 고쳐질 때까지 계속 건너뛴다. 코드로 INDEX.txt 만 맞춘다(R45).
# 맞춘 것은 이력 저장소에 커밋한다. 오류는 로그만 남기고 0(사전 검사가 그대로 판정한다).
# @MX:ANCHOR [mem-reconcile] 세션이 직접 만든·지운 기억 파일을 INDEX.txt 에 맞춘다
# @MX:SPEC docs/specs/memory-loop.md
mem_reconcile() {
  local out l
  [ -f "$_maru_lib/memindex.py" ] && [ -f "$1/INDEX.txt" ] && [ ! -L "$1/INDEX.txt" ] || return 0
  out=$(python3 -I "$_maru_lib/memindex.py" reconcile "$1" 2>&1) || { declare -F log >/dev/null && log "색인 맞추기 오류: $(printf '%s' "$out" | head -n 2 | tr '\n' ' ')"; return 0; }
  [ -n "$out" ] || return 0
  printf '%s\n' "$out" | while IFS= read -r l; do declare -F log >/dev/null && log "색인 맞춤: $l"; done
  hist_commit "reconcile: INDEX.txt 를 기억 파일에 맞춤" "$1/INDEX.txt"
  return 0
}
# 모델 호출 앞(잠금을 쥔 채, mem_reconcile 다음): 대화 세션이 기억을 직접 고치며 만든 머리말 문제를 다룬다(R51).
# (1) 여러 줄 목록 접기와 cues 상한 맞추기처럼 뜻을 바꾸지 않는 것은 코드가 고쳐 이력에 남긴다.
# (2) 못 고치는 파일은 `이름<탭>사유` 로 MEM_KNOWN_BAD 에 적는다. mem_validate 는 그 문제만 봐주므로 파일 하나가 틀려도 회고 전체가 멈추지 않는다.
# 까닭(2026-12-21): cues 가 10개인 기억 하나 때문에 두 칸의 회고가 하루 가까이 모두 건너뛰어졌다.
# mem_settle_bad <memdir> <기록 이름(reflect|dream|mem-edit)>. 항상 0.
# @MX:ANCHOR [mem-settle-bad] 틀린 기억 파일을 고치거나 따로 적어 두고 회고를 계속하게 한다
# @MX:SPEC docs/specs/memory-loop.md
MEM_KNOWN_BAD=""
mem_settle_bad() {
  local mem=$1 f name out l files
  MEM_KNOWN_BAD=""
  command -v python3 >/dev/null 2>&1 && [ -f "$_maru_lib/memmeta.py" ] || return 0
  out=$({ python3 -I "$_maru_lib/memmeta.py" fold-sources "$mem"; python3 -I "$_maru_lib/memmeta.py" trim-cues "$mem"; } 2>/dev/null | sort -u)
  if [ -n "$out" ]; then
    while IFS= read -r l; do
      declare -F log >/dev/null && log "머리말 고침: $l"
      hist_commit "settle: 머리말 목록을 형식에 맞춤" "$mem/$l"
    done <<< "$out"
  fi
  mkdir -p "$STATE" 2>/dev/null
  f="$STATE/known-bad.$2"
  [ -L "$f" ] && return 0
  { for l in "$mem"/*.md; do
      [ -e "$l" ] || continue
      name=$(basename "$l"); [ "$name" = MEMORY.md ] && continue
      if [ ! -s "$l" ]; then printf '%s\t%s\n' "$name" "빈 파일"
      elif ! mem_head_ok "$l"; then printf '%s\t%s\n' "$name" "frontmatter 없음"; fi
    done
    python3 -I "$_maru_lib/memmeta.py" problems "$mem" 2>/dev/null
  } > "$f" 2>/dev/null || return 0
  if [ ! -s "$f" ]; then rm -f "$f"; notify_clear badfile.memory; return 0; fi
  MEM_KNOWN_BAD=$f
  [ "$2" = mem-edit ] && return 0   # 앱은 회고·정리 로그만 읽는다. 여기서 알림 표지를 남기면 회고가 알릴 기회를 잃는다
  files=$(cut -f1 "$f" | sort -u | head -3 | tr '\n' ' ' | sed 's/ $//')
  notify_state badfile.memory "$files" "기억 파일 형식 오류 — 그 파일만 빼고 계속: $(head -n 3 "$f" | cut -f1,2 | tr '\t\n' ': ')" \
    "$(T "형식이 틀린 기억 파일이 있습니다($files). 나머지 기억은 계속 정리합니다. 마루에게 「형식이 틀린 기억 파일을 고쳐 줘」라고 말하면 됩니다." "Some memory files have a format error ($files). The rest is still being updated. Ask Maru to fix the memory files with a format error.")"
  return 0
}
mem_head_ok() { awk 'NR==1{ if($0!="---") exit 1; next } /^---[[:space:]]*$/{exit (n?0:1)} /^name:/{n=1} END{exit (n?0:1)}' "$1"; }
mem_is_known_bad() { [ -n "$MEM_KNOWN_BAD" ] && [ -f "$MEM_KNOWN_BAD" ] && grep -qxF "$(printf '%s\t%s' "$1" "$2")" "$MEM_KNOWN_BAD"; }
# 모델 호출 뒤, mem_validate 앞: 본 세션이 싣는 MEMORY.md 를 상시 핵심과 maru 범위 줄만으로 다시 만든다. mem_regen_short <memdir> <snapdir>
mem_regen_short() {
  [ -f "$_maru_lib/memindex.py" ] && [ -f "$1/INDEX.txt" ] || return 0
  python3 -I "$_maru_lib/memindex.py" short "$1" >/dev/null 2>&1 || { declare -F log >/dev/null && log "MEMORY.md 줄이기 오류"; return 1; }
  txn_after "$1" "$2"
  return 0
}
# 새벽 정리 전용, mem_validate 앞: 30일 안 쓰인 상시 규칙을 scope 로 내리고 90일 안 쓰인 cue 기억 목록을 갱신한다(memuse.py). mem_sweep_unused <memdir> <snapdir>
mem_sweep_unused() {
  local out
  [ -f "$_maru_lib/memuse.py" ] || return 0
  out=$(python3 -I "$_maru_lib/memuse.py" sweep "$1" "$MARU_DATA/state" 2>&1 >/dev/null) || { declare -F log >/dev/null && log "망각 정리 오류: $(printf '%s' "$out" | head -n 2 | tr '\n' ' ')"; return 0; }
  [ -z "$out" ] || { declare -F log >/dev/null && printf '%s\n' "$out" | while IFS= read -r l; do log "memuse: $l"; done; }
  txn_after "$1" "$2"
  return 0
}
# 실행이 성공으로 끝난 뒤: 상시 규칙의 올림·내림을 다음 마루 세션 시작 알림 파일에 적는다. 실패해도 일을 막지 않는다.
mem_note_always() { [ -z "${MARU_ROOM:-}" ] || return 0; [ -f "$_maru_lib/memuse.py" ] && mkdir -p "$MARU_DATA/state" && python3 -I "$_maru_lib/memuse.py" sync "$1" "$MARU_DATA/state" >/dev/null 2>&1; return 0; }

# memory 폴더 검증. 문제가 있으면 이유를 한 줄 출력하고 1 반환.
# mem_validate <memdir> <실행 전 파일 수(MEMORY.md 제외)>
# @MX:ANCHOR [mem-validate] 색인과 기억 파일이 서로 맞는지 검사한다
# @MX:SPEC docs/specs/memory-loop.md
mem_validate() {
  local mem=$1 before=$2 f n after name idx idxname
  idx=$(mem_index_file "$mem"); idxname=$(basename "$idx")
  [ -s "$mem/MEMORY.md" ] || { echo "MEMORY.md 없음/비어 있음"; return 1; }
  [ -s "$idx" ] || { echo "$idxname 없음/비어 있음"; return 1; }
  if [ "$idxname" = INDEX.txt ] && head -n 1 "$mem/MEMORY.md" | grep -q '^# 마루 기억 — 자동 생성'; then   # 줄인 MEMORY.md(memindex.py)만
    [ "$(wc -l < "$mem/MEMORY.md" | tr -d ' ')" -le 60 ] || { echo "MEMORY.md 가 60줄 초과"; return 1; }
  fi
  [ "$(wc -l < "$idx" | tr -d ' ')" -le 200 ] || { echo "$idxname 가 200줄 초과"; return 1; }
  n=$(mem_index_bytes "$mem")
  [ "$n" -le "$MEM_INDEX_MAX" ] || { echo "$idxname 가 25KB 초과(${n}/${MEM_INDEX_MAX}바이트)"; return 1; }
  after=0
  for f in "$mem"/*.md; do
    [ -e "$f" ] || continue
    name=$(basename "$f"); [ "$name" = MEMORY.md ] && continue
    after=$((after+1))
    if [ ! -s "$f" ]; then mem_is_known_bad "$name" "빈 파일" || { echo "빈 파일: $name"; return 1; }
    elif ! mem_head_ok "$f"; then mem_is_known_bad "$name" "frontmatter 없음" || { echo "frontmatter(--- / name:) 없음: $name"; return 1; }
    fi
    grep -qF "($name)" "$idx" || { echo "$idxname에 없음: $name"; return 1; }
  done
  for n in $(grep -o '([a-z0-9][a-z0-9-]*\.md)' "$idx" | tr -d '()' | sort -u); do
    [ -f "$mem/$n" ] || { echo "색인이 없는 파일을 가리킴: $n"; return 1; }
  done
  # 머리말 metadata 의 새 키 5개(sources 등) 형식 검사(R18). python3 가 없으면 건너뛴다.
  if command -v python3 >/dev/null 2>&1 && [ -f "$_maru_lib/memmeta.py" ]; then
    python3 -I "$_maru_lib/memmeta.py" check "$mem" ${MEM_KNOWN_BAD:+"$MEM_KNOWN_BAD"} || return 1
  else
    declare -F log >/dev/null && log "memmeta 검사 건너뜀(python3 또는 memmeta.py 없음)"
  fi
  if [ $((before - after)) -gt 5 ] || [ $(((before - after) * 5)) -gt "$before" ]; then
    echo "기억 파일 수 급감($before→$after)"; return 1
  fi
  return 0
}

# 모델이 여러 줄 목록으로 쓴 sources 를 한 줄 [a, b] 로 접는다(R23). mem_strip_verified 앞(그 함수의 txn_after 가 이 변경도 담는다).
# mem_fold_sources <memdir>. python3·memmeta.py 가 없으면 아무것도 하지 않는다(검사도 건너뛴다). 파이썬 오류면 1.
mem_fold_sources() {
  local out
  command -v python3 >/dev/null 2>&1 && [ -f "$_maru_lib/memmeta.py" ] || return 0
  out=$(python3 -I "$_maru_lib/memmeta.py" fold-sources "$1" 2>&1) || {
    declare -F log >/dev/null && log "sources 접기 오류: $(printf '%s' "$out" | head -n 3 | tr '\n' ' ')"; return 1; }
  [ -z "$out" ] || { declare -F log >/dev/null && printf '%s\n' "$out" | while IFS= read -r l; do log "sources 한 줄로 접음: $l"; done; }
  # 검색 단서(cues·when)만 틀렸으면 그 단서를 맞추거나 빼고 계속한다(R51). 사실·출처·적용 범위가 틀리면 아래 mem_validate 가 거부한다.
  out=$({ python3 -I "$_maru_lib/memmeta.py" trim-cues "$1"; python3 -I "$_maru_lib/memmeta.py" drop-bad-hints "$1" ${MEM_KNOWN_BAD:+"$MEM_KNOWN_BAD"}; } 2>/dev/null | sort -u)
  [ -z "$out" ] || { declare -F log >/dev/null && printf '%s\n' "$out" | while IFS= read -r l; do log "틀린 검색 단서 고침: $l"; done; }
  return 0
}
# 기억 수신함(data/state/inbox.txt): inbox_snapshot <파일> 은 회고에 넘길 줄(최대 20)을 그 파일에 쓰고 같은 글을 낸다. 비면 「(없음)」.
# 회고가 성공한 뒤 inbox_consume <파일> 이 그 줄들을 수신함에서 빼 inbox-done.txt 로 옮긴다. 어떤 오류도 회고를 막지 않는다(항상 0).
inbox_snapshot() {
  local txt
  txt=$(python3 -I "$_maru_lib/inbox.py" list "$MARU_DATA" 20 2>/dev/null) || txt=""
  if [ -n "$txt" ]; then python3 -I "$_maru_lib/inbox.py" ids "$MARU_DATA" 20 > "$1" 2>/dev/null || : > "$1"; else : > "$1"; fi
  [ -n "$txt" ] && printf '%s' "$txt" || printf '(없음)'
  return 0
}
inbox_consume() {
  [ -s "$1" ] && python3 -I "$_maru_lib/inbox.py" done "$MARU_DATA" "$1" >/dev/null 2>&1
  rm -f "$1"
  return 0
}
# 새벽 정리의 모델 호출 뒤, mem_enforce_always 앞에서 부른다. 지난 질문에 자주 필요했던 규칙(R53)과 쓰임 기록으로 자주 쓰인 규칙(R47)을 load: always 로 올린다(memory-loop). 실패해도 0(정리는 계속).
mem_promote_always() {
  local out
  [ -f "$_maru_lib/memmeta.py" ] || return 0
  out=$(MARU_FEEDBACK="$MARU_DATA/state/feedback.jsonl" python3 -I "$_maru_lib/memmeta.py" promote-always "$1" "$MARU_DATA" 2>&1 >/dev/null) || {
    declare -F log >/dev/null && log "상시 규칙 올림 오류(건너뜀): $(printf '%s' "$out" | head -n 3 | tr '\n' ' ')"; return 0; }
  [ -z "$out" ] || { declare -F log >/dev/null && printf '%s\n' "$out" | while IFS= read -r l; do log "memmeta: $l"; done; }
  return 0
}
# 모델 호출 뒤, mem_validate 앞에서 부른다. 모델이 올린 `load: always` 가 사용자 발화 근거 없이 쓰였거나 15개·1,500자를 넘으면 scope 로 내린다.
# mem_enforce_always <memdir> <snapdir>: 오류면 1. 로그는 호출 쪽 log().
mem_enforce_always() {
  local out
  [ -f "$_maru_lib/memmeta.py" ] || return 0
  out=$(MARU_FEEDBACK="$MARU_DATA/state/feedback.jsonl" python3 -I "$_maru_lib/memmeta.py" enforce-always "$1" 2>&1 >/dev/null) || {
    declare -F log >/dev/null && log "상시 규칙 정리 오류: $(printf '%s' "$out" | head -n 3 | tr '\n' ' ')"; return 1; }
  [ -z "$out" ] || { declare -F log >/dev/null && printf '%s\n' "$out" | while IFS= read -r l; do log "memmeta: $l"; done; }
  txn_after "$1" "$2"
  return 0
}
# 모델 호출 뒤(txn_after 다음), mem_validate 앞에서 부른다(R19). 모델이 쓴 verified 를 지우거나 되돌린다.
# mem_strip_verified <memdir> <snapdir>: 오류면 1(호출 쪽이 이번 실행을 되돌린다). 로그는 호출 쪽 log().
# @MX:ANCHOR [mem-strip-verified] 모델이 쓴 verified 와 본문이 바뀐 기억의 옛 verified 를 지운다
# @MX:SPEC docs/specs/memory-loop.md
mem_strip_verified() {
  local out
  [ -f "$_maru_lib/memmeta.py" ] || { declare -F log >/dev/null && log "memmeta.py 없음 — verified 정리 실패"; return 1; }
  out=$(python3 -I "$_maru_lib/memmeta.py" strip-verified "$2" "$1" --model 2>&1 >/dev/null) || {
    declare -F log >/dev/null && log "verified 정리 오류: $(printf '%s' "$out" | head -n 3 | tr '\n' ' ')"; return 1; }
  # 사유 줄은 고정 접두어 "verified 정리: " 로 시작한다. 그 밖의 줄(파이썬 경고 등)은 일반 로그로만 남긴다
  [ -z "$out" ] || { declare -F log >/dev/null && printf '%s\n' "$out" | while IFS= read -r l; do
    case $l in "verified 정리: "*) log "verified 제거: ${l#verified 정리: }";; *) log "memmeta: $l";; esac; done; }
  txn_after "$1" "$2"
  return 0
}

# 새벽 정리 성공 뒤(lock.d 를 쥔 채, archive_journal 바로 뒤) 폐기 14일 지난 기억을 한 번에 5개까지 archive/ 로 옮긴다(R20).
# 자기 스냅샷을 따로 뜨고 mem_validate 가 실패하면 이 보관만 되돌린다. 항상 0.
# 옮기면 파일 수가 일부러 줄므로 mem_validate 의 "이전 파일 수"에는 옮긴 뒤의 수를 준다(급감 검사는 이 단계에서 뜻이 없다).
# @MX:ANCHOR [mem-archive] 폐기된 지 14일 지난 기억을 archive/ 로 옮기고 색인 줄을 지운다
# @MX:SPEC docs/specs/memory-loop.md
mem_archive_deprecated() {
  local txn=$STATE/txn.archive today moved n reason
  [ -f "$_maru_lib/memmeta.py" ] || return 0
  today=$(date +%F)
  txn_begin "$MEM" "$txn" || { txn_end "$txn"; return 0; }
  moved=$(python3 -I "$_maru_lib/memmeta.py" archive "$MEM" "$today" 2>>"${LOG:-/dev/null}")
  if [ $? -ne 0 ]; then
    txn_after "$MEM" "$txn"; txn_restore "$MEM" "$txn"
    declare -F log >/dev/null && log "기억 보관 실패 — 되돌림"
  elif [ -n "$moved" ]; then
    txn_after "$MEM" "$txn"
    n=$(find "$MEM" -maxdepth 1 -type f -name '*.md' ! -name MEMORY.md | wc -l | tr -d ' ')
    if reason=$(mem_validate "$MEM" "$n"); then
      declare -F log >/dev/null && log "기억 보관: $(printf '%s' "$moved" | tr '\n' ' ')"
    else
      txn_restore "$MEM" "$txn"
      declare -F log >/dev/null && log "기억 보관 검증 실패 — 되돌림: $reason"
    fi
  fi
  txn_end "$txn"
  return 0
}

# ---- 연속 실패 알림: fail_bump <이름> [종류] [까닭] / fail_reset <이름>
# 종류(R43): env = 도구 실행 불가·기억 폴더 계산 실패 등 재시도해도 같은 결과, auth = 모델 출력에 인증 실패 문구,
# rejected = 기억 검사 거부(notify_rejected 가 따로 알리므로 횟수만 센다), 빈 값 = 그 밖.
# env·auth 는 첫 실패에서, 그 밖은 2번째 연속 실패에서 macOS 알림을 한 번만 낸다. 성공(fail_reset)이 있기 전에는 다시 알리지 않는다.
# 로그인 문구는 auth 일 때만 낸다. 그 밖은 짐작한 원인 대신 까닭 한 줄과 로그 위치를 보인다.
# osascript가 없거나 실패·지연돼도 스크립트에는 영향이 없다.
# 인증 실패로 보이는 모델 출력.
AUTH_ERR_RE='not logged in|please run /login|invalid api key|sign-in (has )?expired|session expired|run claude auth login|oauth token (has )?expired|authentication_error'
# is_auth_error <출력>: 인증 실패 문구가 있으면 0
is_auth_error() { grep -qiE "$AUTH_ERR_RE" <<<"$1"; }
# 알림용 한 줄(120자 이하): 줄바꿈·탭을 공백으로 바꾸고 글자 단위로 자른다(바이트로 자르면 한글이 깨진다). python3 가 없으면 자르지 않는다.
one_line120() {
  local s; s=$(printf '%s' "$1" | tr '\n\r\t' '   ')
  python3 -I -c 'import sys; t=sys.argv[1]; print(t if len(t)<=120 else t[:119]+"…", end="")' "$s" 2>/dev/null || printf '%s' "$s"
}
# @MX:ANCHOR [mem-fail-notify] 실패 종류별 알림 문구와 문턱. 로그인 문구는 auth 일 때만 낸다
# @MX:SPEC docs/specs/memory-loop.md
# @MX:ANCHOR [notice-app-alive] 앱이 켜져 있는가: 앱이 $STATE/app.pid 에 pid 를 적고 1분마다 고친다(app/main/notices.js).
# @MX:SPEC docs/specs/notices.md
# 3분 넘게 안 고쳤거나 그 pid 가 없으면 꺼진 것으로 본다. 켜져 있으면 회고·정리 실패와 되돌림은 앱이 로그에서 읽어 앱 안 알림으로 띄우므로 맥 알림을 직접 띄우지 않는다
app_alive() {
  local f="$STATE/app.pid" p
  [ -f "$f" ] && [ ! -L "$f" ] || return 1
  [ -n "$(find "$f" -mmin -3 2>/dev/null)" ] || return 1
  p=$(head -c 16 "$f" 2>/dev/null | tr -d '[:space:]'); [[ "$p" =~ ^[0-9]{1,9}$ ]] || return 1
  kill -0 "$p" 2>/dev/null
}
# 맥 알림을 띄워도 되는가. 시험은 자료 폴더를 임시 폴더에 두고 일부러 실패를 만들므로, 자료·상태 폴더가 임시 폴더이면 진짜 osascript 를 부르지 않는다.
# 시험이 PATH 에 둔 가짜 osascript 는 그대로 부른다. 실제 사용은 자료 폴더가 임시 폴더가 아니라서 늘 통과한다.
# @MX:ANCHOR [notice-test-mute] 시험이 만든 가짜 실패가 진짜 맥 알림으로 새지 않게 한다
# @MX:SPEC docs/specs/notices.md
notify_allowed() {
  local o; o=$(type -P osascript 2>/dev/null) || return 1   # perl 의 exec 가 부르는 것은 함수가 아니라 PATH 의 실행 파일이다
  [ "$o" = "${MARU_REAL_OSASCRIPT:-/usr/bin/osascript}" ] || return 0
  ! is_tmp_path "$MARU_DATA" && ! is_tmp_path "$STATE"
}
is_tmp_path() {
  local t=${TMPDIR:-}; t=${t%/}
  case "$1" in /tmp/*|/private/tmp/*|/var/folders/*|/private/var/folders/*) return 0 ;; esac
  [ -n "$t" ] || return 1
  case "$1" in "$t"/*|/private"$t"/*) return 0 ;; esac
  return 1
}
# notify_fail <reflect|dream> [종류] [까닭]
notify_fail() {
  notify_allowed || return 0
  app_alive && return 0
  local who why msg
  who=$(T "회고" "Reflection"); [ "$1" = dream ] && who=$(T "새벽 정리" "Nightly cleanup")
  case "${2:-}" in
    env) msg=$(T "도구 실행 또는 기억 폴더 문제로 회고/정리가 실패했습니다. 마루에게 「회고가 왜 멈췄는지 확인해 줘」라고 말하세요." \
                 "Reflection/cleanup failed because a tool could not run or the memory folder could not be found. Ask Maru to check why reflection stopped.") ;;
    auth) msg=$(T "$who 모델이 인증 오류로 끝났습니다. 로그인이 풀렸는지 마루 앱에서 확인해 주세요." \
                  "$who stopped with an authentication error. Check in the Maru app whether you are still signed in.") ;;
    *) why=$(one_line120 "${3:-}"); [ -n "$why" ] || why=$(T "까닭 기록 없음" "no reason recorded")
       msg=$(T "${who}가 연속 실패했습니다: $why (로그: data/logs/$1.log)" "$who failed repeatedly: $why (log: data/logs/$1.log)") ;;
  esac
  perl -e 'alarm 10; exec @ARGV' osascript -e 'on run argv
display notification (item 1 of argv) with title "마루"
end run' "$msg" >/dev/null 2>&1 </dev/null || true
  return 0
}
# 임의 문구 macOS 알림: notify_text <문구>. 실패해도 스크립트에는 영향 없음.
notify_text() {
  notify_allowed || return 0
  perl -e 'alarm 10; exec @ARGV' osascript -e 'on run argv
display notification (item 1 of argv) with title "마루"
end run' "$1" >/dev/null 2>&1 </dev/null || true
  return 0
}
fail_bump() {
  local f="$STATE/fail.$1" n thr=2
  case "${2:-}" in env|auth) thr=1 ;; esac
  mkdir -p "$STATE" 2>/dev/null
  n=$(cat "$f" 2>/dev/null); [[ "$n" =~ ^[0-9]+$ ]] || n=0
  n=$((n+1)); echo "$n" > "$f"
  [ "${2:-}" = rejected ] && return 0   # 기억 검사 거부는 notify_rejected 가 까닭을 넣어 이미 알렸다
  # 표지 파일에는 알린 종류를 적는다. env·auth 는 앞서 다른 종류로 알렸어도 한 번 더 알린다(로그인 만료가 묻히지 않게)
  local seen; seen=$(cat "$f.notified" 2>/dev/null) || seen=-
  if [ "$n" -ge "$thr" ] && { [ "$seen" = - ] || { [ "$thr" = 1 ] && [ "$seen" != "${2:-}" ]; }; }; then
    printf '%s' "${2:-}" > "$f.notified"; notify_fail "$1" "${2:-}" "${3:-}"
    declare -F log >/dev/null && log "연속 실패 $n회($1${2:+ $2}) — 알림 시도"
  fi
  return 0
}
fail_reset() { rm -f "$STATE/fail.$1" "$STATE/fail.$1.notified"; }
# 한 번만 알림: notify_once <이름> <문구>. $STATE/<이름>.notified 가 있으면 다시 알리지 않는다(notify_clear 가 지우면 다시 알린다).
notify_once() {
  local f="$STATE/$1.notified"
  mkdir -p "$STATE" 2>/dev/null
  [ -e "$f" ] && return 0
  : > "$f"; notify_text "$2"
  return 0
}
notify_clear() { rm -f "$STATE/$1.notified"; }
# 상태가 바뀔 때만 한 번 알림: notify_state <이름> <상태> <로그 줄> <문구>. 같은 상태면 아무것도 하지 않는다(notify_clear 가 풀면 다시).
# 로그 줄은 늘 남긴다. 앱이 켜져 있으면 앱이 그 줄을 읽어 알리고(parseLogEvents), 꺼져 있으면 맥 알림을 띄운다(notices R5).
notify_state() {
  local f="$STATE/$1.notified"
  mkdir -p "$STATE" 2>/dev/null
  [ -e "$f" ] && [ "$(cat "$f" 2>/dev/null)" = "$2" ] && return 0
  printf '%s\n' "$2" > "$f" 2>/dev/null
  declare -F log >/dev/null && log "$3"
  app_alive || notify_text "$4"
  return 0
}
# @MX:ANCHOR [mem-reject-notify] 기억 검사(mem_validate) 실패로 되돌렸을 때 한 번 알린다(성공하면 notify_clear 로 다시 알릴 수 있게 된다)
# @MX:SPEC docs/specs/memory-loop.md
# notify_rejected <reflect|dream> <검사 메시지>. 문구에 까닭을 한 줄(120자 이하)로 넣는다. 항상 0.
notify_rejected() {
  app_alive && return 0   # 앱이 켜져 있으면 로그의 「되돌림」 줄을 앱이 알린다(notices R5)
  local why; why=$(one_line120 "$2")
  if [ "$1" = dream ]; then
    notify_once rejected.dream "$(T "새벽 정리가 기억 검사에 걸려 되돌려졌습니다: $why" "Nightly cleanup was rolled back by the memory check: $why")"
  else
    notify_once rejected.reflect "$(T "회고가 기억 검사에 걸려 되돌려졌습니다: $why" "Reflection was rolled back by the memory check: $why")"
  fi
  return 0
}

# ---- 마지막 결과(기계가 읽는 한 줄) + 로그 한 줄: record_outcome <reflect|dream> <ok|skip|fail> [코드] [until epoch]
# $STATE/last.<이름> 에 `epoch|결과|코드|until` 을 원자적으로(임시 파일 + mv) 덮어쓴다. 결과 ok|skip|fail,
# 코드 = 빈 값(ok) | invalid | usage | short | backoff | timeout | lock | env | login(모델 출력에 인증 실패 문구, R43) | other. 심볼릭 링크인 STATE·대상 파일은 건드리지 않는다.
# skip/fail 은 로그에 `skip code=<코드> [until=<epoch>]` / `fail code=<코드>` 한 줄도 남긴다(앞에 OUTCOME_TAG 를 붙일 수 있다). 항상 0.
record_outcome() {
  local name=$1 res=$2 code=${3:-} utl=${4:-} f tmp
  case $res in
    skip) declare -F log >/dev/null && log "${OUTCOME_TAG:-}skip code=$code${utl:+ until=$utl}" ;;
    fail) declare -F log >/dev/null && log "${OUTCOME_TAG:-}fail code=$code" ;;
  esac
  f=$STATE/last.$name
  [ -L "$STATE" ] && return 0
  mkdir -p "$STATE" 2>/dev/null || return 0
  [ -L "$f" ] && return 0
  tmp=$(mktemp "$STATE/.last.XXXXXX" 2>/dev/null) || return 0
  if printf '%s|%s|%s|%s\n' "$(date +%s)" "$res" "$code" "$utl" > "$tmp" 2>/dev/null; then mv -f "$tmp" "$f" 2>/dev/null || rm -f "$tmp"; else rm -f "$tmp"; fi
  return 0
}
# reset_blocks <transcript>: 앱의 「처음부터 다시 시작」 시각($STATE/reset-at, epoch 초)보다 먼저 만들어진 대화 기록이면 0(회고하지 않는다)
# 시각 파일이 없거나 읽을 수 없거나 기록의 생성 시각을 모르면 1(막지 않는다)
reset_blocks() {
  local f=$STATE/reset-at at birth
  [ -f "$f" ] && [ ! -L "$f" ] || return 1
  at=$(head -c 20 "$f" 2>/dev/null | tr -d '[:space:]')
  [[ "$at" =~ ^[0-9]{9,11}$ ]] || return 1
  birth=$(maru_btime "$1")
  [[ "$birth" =~ ^[0-9]+$ ]] && [ "$birth" -gt 0 ] || return 1
  [ "$birth" -lt "$at" ]
}
# last_outcome_is <이름> <결과> <코드>: 마지막 결과 파일이 그 결과·코드면 0
last_outcome_is() {
  local f=$STATE/last.$1 line r c
  [ -f "$f" ] && [ ! -L "$f" ] || return 1
  line=$(head -c 200 "$f" 2>/dev/null | head -1)
  IFS='|' read -r _ r c _ <<< "$line"
  [ "$r" = "$2" ] && [ "$c" = "$3" ]
}

# ---- 세션별 백오프(reflect): 연속 실패 2회째부터 30분×2^(n-2)(최대 6시간) 동안 그 세션의 다음 시도를 미룬다. 성공하면 지운다.
# 파일 $STATE/<sid>.backoff = `연속실패수 until(epoch)`. backoff_bump <sid> / backoff_reset <sid> / backoff_until <sid>(기다려야 하면 until 을 출력하고 0)
backoff_bump() {
  local f=$STATE/$1.backoff n w=1800 i utl now
  mkdir -p "$STATE" 2>/dev/null || return 0
  [ -L "$f" ] && return 0
  n=""; [ -f "$f" ] && read -r n _ < "$f"; [[ "$n" =~ ^[0-9]+$ ]] || n=0
  n=$((n+1)); now=$(date +%s); utl=0
  if [ "$n" -ge 2 ]; then
    i=2; while [ "$i" -lt "$n" ] && [ "$w" -lt 21600 ]; do w=$((w*2)); i=$((i+1)); done
    [ "$w" -gt 21600 ] && w=21600
    utl=$((now+w))
  fi
  echo "$n $utl" > "$f" 2>/dev/null
  return 0
}
backoff_reset() { rm -f "$STATE/$1.backoff"; }
backoff_until() {
  local f=$STATE/$1.backoff n u
  [ -f "$f" ] && [ ! -L "$f" ] || return 1
  read -r n u < "$f" 2>/dev/null
  [[ "$u" =~ ^[0-9]+$ ]] || return 1
  local now; now=$(date +%s)
  [ "$u" -gt "$now" ] && [ $((u - now)) -le 21600 ] || return 1   # 최대 대기(6시간)보다 먼 미래 값은 시계가 거꾸로 갔던 것으로 보고 만료 처리
  printf '%s' "$u"
}

# ---- 사용량 게이트: usage_gate. 열려 있으면(모델을 불러도 됨) 0, 닫혀 있으면 1 과 이유(`five_hour 92>=90`)를 출력한다.
# 읽는 파일은 앱의 플랜 사용량 위젯과 같은 <저장소>/data/usage.json(개인 칸 세션의 usage-status.sh 가 쓴다)이다(MARU_DATA 와 무관: 저장소 = 이 lib.sh 의 상위 폴더).
# ({"v":1,"at":epoch,"five_hour":{"pct","resets_at"},"seven_day":{...}})을 읽는다.
# 파일이 없음·읽을 수 없음·형식 오류·at 이 6시간보다 오래됨·python3 없음이면 열린다. resets_at 이 지난 창은 0% 로 본다.
# 기준 MARU_USAGE_GATE_5H(기본 90)·MARU_USAGE_GATE_7D(기본 95): 사용률 >= 기준이면 닫힌다. 0 이면 그 기준은 끈다. 0~100 정수가 아니면 기본값.
# @MX:ANCHOR [mem-usage-gate] data/usage.json 으로 모델 호출 여부를 판정한다
# @MX:SPEC docs/specs/memory-loop.md
usage_gate() {
  local t5=${MARU_USAGE_GATE_5H:-90} t7=${MARU_USAGE_GATE_7D:-95} out
  case $t5 in ''|*[!0-9]*) t5=90;; *) if [ ${#t5} -le 3 ] && [ $((10#$t5)) -le 100 ]; then t5=$((10#$t5)); else t5=90; fi;; esac
  case $t7 in ''|*[!0-9]*) t7=95;; *) if [ ${#t7} -le 3 ] && [ $((10#$t7)) -le 100 ]; then t7=$((10#$t7)); else t7=95; fi;; esac
  case ${MARU_SPACE:-} in company/*) return 0 ;; esac   # 이 파일은 개인 계정의 사용량이다(회사 칸 값은 회사 data 의 usage.json). 회사 칸은 개인 자료를 읽지 않으므로 이 게이트를 열어 둔다
  command -v python3 >/dev/null 2>&1 || return 0
  out=$(python3 -I - "$_maru_lib/../data/usage.json" "$t5" "$t7" <<'PY' 2>/dev/null
import json, math, sys, time
path, t5, t7 = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
def num(v): return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)
try:
    with open(path, "rb") as f: o = json.loads(f.read(8192).decode("utf-8"))
    now = time.time()
    if not isinstance(o, dict) or o.get("v") != 1 or not num(o.get("at")) or now - o["at"] > 6 * 3600: sys.exit(0)
    for k, thr in (("five_hour", t5), ("seven_day", t7)):
        w = o.get(k)
        if thr <= 0 or not isinstance(w, dict) or not num(w.get("pct")) or not num(w.get("resets_at")): continue
        pct = 0 if w["resets_at"] <= now else w["pct"]
        if pct >= thr:
            print("%s %g>=%d" % (k, pct, thr)); break
except Exception:
    pass
PY
  ) || return 0
  [ -n "$out" ] || return 0
  printf '%s' "$out"; return 1
}

# ---- 삭제 가드(reflect·dream 공용): apply_deletions <memdir> <list>. 항목 하나라도 거부되거나 한도를 넘으면
# 아무것도 지우지 않고 1을 반환한다(호출 쪽이 run 전체를 되돌림). 전부 통과하면 지우고 0.
apply_deletions() {
  local mem=$1 list=$2 n total name stem other bad=0
  [ -f "$list" ] && [ ! -L "$list" ] || return 0
  local ok=()
  while IFS= read -r name || [ -n "$name" ]; do
    name=${name%$'\r'}
    [ -n "${name//[[:space:]]/}" ] || continue
    case " ${ok[*]} " in *" $name "*) continue;; esac   # 중복 무시
    if ! [[ "$name" =~ ^[a-z0-9][a-z0-9-]*\.md$ ]]; then log "삭제 거부(이름 형식): $name"; bad=1; continue; fi
    if [ -L "$mem/$name" ] || [ ! -f "$mem/$name" ]; then log "삭제 거부(일반 파일 아님/없음): $name"; bad=1; continue; fi
    stem=${name%.md}
    if grep -qF -e "($name)" -e "$name" -e "[[$stem]]" "$(mem_index_file "$mem")" 2>/dev/null; then
      log "삭제 거부(색인에 아직 있음): $name"; bad=1; continue
    fi
    other=$(grep -lF "[[$stem]]" "$mem"/*.md 2>/dev/null | grep -v "/$name$" | head -1)
    if [ -n "$other" ]; then log "삭제 거부(다른 기억 $(basename "$other")이 [[${stem}]] 링크): $name"; bad=1; continue; fi
    ok+=("$name")
  done < "$list"
  n=${#ok[@]}
  total=$(find "$mem" -maxdepth 1 -type f -name '*.md' ! -name MEMORY.md | wc -l | tr -d ' ')
  if [ "$n" -gt "$MAX_DELETE" ] || [ $((n * 5)) -gt "$total" ]; then
    log "삭제 목록 거부(${n}개 > 한도: 최대 ${MAX_DELETE}개·${total}개의 20%)"; bad=1
  fi
  if [ "$bad" = 1 ]; then log "삭제 목록 전체 거부 — 아무것도 지우지 않음"; return 1; fi
  [ "$n" -gt 0 ] && [ -n "${TXN:-}" ] && [ -f "$TXN.A" ] && printf '%s\n' "${ok[@]}" > "$TXN.del"   # 여기서 끊기면 txn_recover 가 되살린다(합친 새 기억만 지워지고 옛 기억도 없는 일을 막는다)
  for name in "${ok[@]}"; do rm -f -- "$mem/$name" && log "삭제: $name"; done
  return 0
}

# ---- 추천 목록(기억 트랜잭션과 독립): apply_suggestions <stage의 suggestions.txt>
# 모델이 쓴 후보를 검증해 $MARU_DATA/suggestions.txt 로 원자적 교체한다. 항상 0을 반환한다(실패는 로그만, 기존 목록 유지).
# 검증: 일반 파일(심볼릭 링크 거부)·64KB 이하·UTF-8 / 줄마다 앞뒤 공백 제거, 빈 줄 제거, 120자 초과 줄 버림,
# 제어·서식(bidi/zero-width 포함)·사설/미할당 문자, 줄 구분자, 한글 채움 문자가 든 줄 버림, 중복 제거, 앞에서 8줄까지.
# 남은 줄이 하나도 없으면 기존 목록을 그대로 둔다.
apply_suggestions() {
  local src=$1 dst=$MARU_DATA/suggestions.txt tmp res
  [ -e "$src" ] || [ -L "$src" ] || return 0     # 파일이 없으면 모델이 쓸 게 없다고 판단한 것
  mkdir -p "$MARU_DATA" 2>/dev/null || { declare -F log >/dev/null && log "추천 목록: data 폴더 없음 — 건너뜀"; return 0; }
  tmp=$(mktemp "$MARU_DATA/.suggestions.XXXXXX" 2>/dev/null) || { declare -F log >/dev/null && log "추천 목록: 임시 파일 실패 — 건너뜀"; return 0; }
  res=$(python3 -I - "$src" "$tmp" "$_maru_lib" <<'PY' 2>&1
import os, stat, sys
src, tmp = sys.argv[1:3]
sys.path.insert(0, sys.argv[3])
from textclean import has_bad, safe_start   # 제어·서식·보이지 않는 문자 판정(apply_journal 과 공용)
MAX_BYTES, MAX_LINES, MAX_CHARS = 65536, 8, 120
try:
    st = os.lstat(src)
    if not stat.S_ISREG(st.st_mode): print("거부: 일반 파일 아님(심볼릭 링크 등)"); sys.exit(1)
    if st.st_size > MAX_BYTES: print("거부: 크기 초과(%d바이트)" % st.st_size); sys.exit(1)
    with open(src, "rb") as f: raw = f.read(MAX_BYTES + 1)
    text = raw.decode("utf-8")
except (OSError, UnicodeDecodeError) as e:
    print("거부: 읽기 실패(%s)" % type(e).__name__); sys.exit(1)
out, seen, dropped = [], set(), 0
for line in text.split("\n"):
    if line.endswith("\r"): line = line[:-1]
    line = line.strip(" ")
    if not line: continue
    if len(line) > MAX_CHARS or has_bad(line) or not safe_start(line):   # 숫자·!·/ 로 시작하는 줄은 선택 프롬프트·셸·슬래시 명령으로 오해될 수 있어 버림
        dropped += 1; continue
    if line in seen: continue
    seen.add(line); out.append(line)
if not out: print("거부: 유효한 줄 없음(버린 줄 %d)" % dropped); sys.exit(1)
over = max(0, len(out) - MAX_LINES)
with open(tmp, "w", encoding="utf-8") as f: f.write("\n".join(out[:MAX_LINES]) + "\n")
print("ok %d줄(버린 줄 %d, 상한 초과 %d)" % (len(out[:MAX_LINES]), dropped, over))
PY
  ) && [ -s "$tmp" ] && chmod 600 "$tmp" && mv -f "$tmp" "$dst" 2>/dev/null
  if [ $? -eq 0 ]; then declare -F log >/dev/null && log "추천 목록 갱신: $res"
  else rm -f "$tmp"; declare -F log >/dev/null && log "추천 목록 유지(기존 목록 그대로): ${res:-반영 실패}"; fi
  return 0
}

# ---- 오늘 할 일: apply_todos <stage의 todos.txt> [merge|replace] [세션 uuid] [cwd] [transcript 경로]
# 모델이 쓴 `<태그>|<중요도>|<제목>|<프롬프트>` 줄을 검증해 $MARU_DATA/todos.txt 로 원자적으로 반영한다. 항상 0을 반환한다(실패는 로그만, 기존 목록 유지).
# 파일이 없으면 기존 목록을 그대로 둔다. 검증: 일반 파일(심볼릭 링크 거부)·32KB 이하·UTF-8 / 줄은 정확히 4칸(`|` 3개) /
# 태그 1~12자 [0-9A-Za-z가-힣-](뒤에 `/슬러그` 를 붙여 프로젝트를 가리킬 수 있다: 슬러그 [0-9a-z가-힣-]{1,24}, 형식이 틀리거나
# data/projects.txt 에 없으면 줄은 두고 슬러그만 뗀다), 중요도 1~10, 제목 1~60자, 프롬프트 0~120자(비면 사용자가 직접 할 일) / 제어·서식 문자 제거,
# 제목·프롬프트는 neutralize_body 로 무해화(일지와 같은 함수) / 비밀값처럼 보이는 줄·제목 중복은 버림.
# 모드(기본 replace):
#  - replace(dream.sh: 전체를 보고 목록 전체를 낸다): 7개를 넘으면 중요도 높은 순(안정)으로 7개만 남기고 기존 목록을 통째로 교체한다. 유효한 줄이 없으면 기존 목록 유지.
#  - merge(reflect.sh: 한 세션만 본다): 항목 단위로 합친다. 새 줄(최대 7줄)은 더하고(제목이 같으면 바꾼다), 말하지 않은 기존 항목은 같은 태그여도 보존한다(todos.md R21).
#    `<태그>|0|<기존 제목>|<까닭>` 은 "그 항목 하나를 뺀다"는 줄이다(최상위 태그와 제목 키가 모두 맞는 것만, 한 실행에 최대 8개; 같은 태그의 새 줄이 버려졌으면 빼지 않는다; replace 에서는 버린다). 뺀 항목은
#    MARU_TODO_CLOSED 가 가리키는 파일에 일지 줄로 덧붙여, 호출 쪽(reflect.sh)이 일지에 남긴다(새벽 정리가 되살리지 않게).
#    기존 data/todos.txt 는 신뢰하지 않고 같은 검증을 다시 거쳐 읽는다(읽기 실패·링크·크기 초과면 보존분 없이 새 것만). 제목이 겹치면 새 것이 이긴다.
#    `<태그>|0||`(중요도 0·빈 제목·빈 프롬프트)는 "그 태그의 할 일을 비운다" 표지로만 해석한다(목록에 안 들어감, 한 실행에 최대 3개, 태그 검증 동일; replace 에서는 무시).
#    제목 없이 프롬프트만 붙은 표지 줄은 일반 줄 검증에서 버려진다. 병합 결과는 최대 12줄이고 넘으면 보존된(옛) 항목 중 중요도 낮은 것부터 뺀다(새 항목은 안 뺀다).
# 완료 표시(data/todo-done.txt, 최근 7일): 최상위 태그(`/` 앞)와 제목 키가 모두 같은 항목은 새 항목·기존 항목 모두에서 먼저 뺀 뒤(상위 7개 선택·병합·상한 계산 전) 나머지로 계산한다.
# 제목만 같고 태그가 다르면 가리지 않는다(앱도 같은 규칙).
# 정렬: 태그 묶음을 묶음 안 최고 중요도 내림차순으로, 묶음 안은 중요도 내림차순(안정). 성공하면 비어 있지 않은 프롬프트로 data/suggestions.txt 도 병합 결과로 다시 만든다
# (apply_suggestions 의 검증 규칙을 그대로 거친다; 프롬프트가 하나도 없으면 빈 파일).
# 출처 세션(data/todo-src.txt, 셸 소유·모드 600, textclean.py 의 read_todo_src/merge_todo_src): 4칸 형식은 그대로 두고, 모델이 아니라 셸이 정한 세션 uuid·cwd 를
# merge 에서 이 실행이 추가·갱신한 항목(새 목록의 항목)에만 `<epoch>|<uuid>|<cwd>|<태그[/슬러그]>|<제목 키>` 로 기록한다(옛 줄은 보존, 같은 (최상위 태그, 제목 키)는 새 것이 이긴다).
# cwd 는 절대 경로·정규화·`|`/제어 문자 없음이어야 하고, transcript 경로는 필수이고 파일 이름이 `<세션 uuid>.jsonl`, 폴더 이름이 claude 의 slug(cwd)와 모두 같을 때만 기록한다(resume 이 같은 폴더에서 찾을 수 있어야 하므로).
# 기존 출처 파일을 읽을 수 없으면(링크·크기 초과·읽기 실패) 새로 쓰지 않고 그대로 둔다(로그에 한 줄). 깨진 줄은 그 줄만 버린다.
# 쓰기 전에 목록에 없는 항목(제목 키가 바뀐 것 포함)·30일 지난 줄을 지우고 100줄·64KB 안으로 줄인다. replace(dream)는 새 줄을 더하지 않고 살아남은 항목의 출처만 남긴다.
# todos.txt 를 옮기는 데 성공한 뒤에만 출처 파일을 옮긴다. 잠금은 호출 쪽(reflect.sh·dream.sh 가 lock.d 를 쥐고 부른다)이 쥔다.
# @MX:ANCHOR [todo-apply] 모델 출력 검증, 병합·교체, 정렬, 완료 표시와 출처 처리
# @MX:SPEC docs/specs/todos.md
# @MX:WARN 회고와 새벽 정리가 같은 잠금 안에서 부르는 함수다
# @MX:REASON 병합과 교체 모드가 섞이면 다른 태그의 할 일이 사라진다
# 칸(docs/specs/spaces.md 「소속과 원본」): 개인 칸에서 회사 소속 태그의 줄은 그 회사 data 가 원본이라 그쪽 목록에 병합한다(개인 목록에는 남기지 않는다).
# 회사 몫은 merge 로만 넣고(개인 새벽 정리가 회사 목록을 통째로 바꾸지 않게) 출처 세션은 적지 않는다(개인 세션을 회사 계정으로 이어 열지 않는다).
apply_todos() {
  local src=$1 mode=${2:-replace}
  _space_routed "$src" 0 _apply_todos_shared "$mode" "${3:-}" "${4:-}" "${5:-}" || _apply_todos_shared "$@"
  return 0
}
# 다섯째 칸(decide|act|maru)으로 사용자 몫과 마루 몫을 나눠 반영한다(todos.md R23). 다섯째 칸이 없는 줄은 예전처럼 사용자 몫이다.
_apply_todos_shared() {
  local src=$1 mode=${2:-replace} part n users maru res now=$(date +%s)
  [ "$mode" = merge ] || mode=replace
  part=$(mktemp "${TMPDIR:-/tmp}/maru-todo.XXXXXX" 2>/dev/null) || { _apply_todos_one "$@"; return 0; }
  # 링크·크기 초과·깨진 파일은 나누지 않고 _apply_todos_one 이 까닭을 적고 거부하게 한다
  n=$(python3 -I "$_maru_lib/todo_share.py" split "$src" "$part" "$MARU_DATA" "$mode" "$now" 2>/dev/null) || { rm -f "$part"; _apply_todos_one "$@"; return 0; }
  read -r users maru <<< "$n"
  if [ "${maru:-0}" -gt 0 ] && [ "${users:-0}" -eq 0 ]; then MARU_TODO_NO_USER=1 _apply_todos_one "$part" "$mode" "${@:3}"
  else _apply_todos_one "$part" "$mode" "${@:3}"; fi
  rm -f "$part"
  res=$(python3 -I "$_maru_lib/todo_share.py" apply "$src" "$MARU_DATA" "$mode" "$now" "${MARU_TODO_CLOSED:-}" 2>/dev/null)
  [ -n "$res" ] && declare -F log >/dev/null && log "마루가 맡은 일($mode): $res"
  return 0
}
# 칸별로 나눠 부르기: _space_routed <stage> <태그 칸 번호> <함수> <개인 몫 인자…>. 회사가 없으면 1(호출 쪽이 지금처럼 한 번에 처리).
# 회사 몫은 그 회사 data 의 잠금(state/lock.d)을 잡고 `<함수> <파일> merge` 로 부른다(MARU_DATA·STATE 를 그 회사로). 잠금을 못 잡으면 로그만 남기고 그 몫은 버린다.
_space_routed() {
  local stage=$1 col=$2 fn=$3 dir rows who data f clock; shift 3
  [ -f "$stage" ] && [ ! -L "$stage" ] || return 1
  dir=$(mktemp -d "${TMPDIR:-/tmp}/maru-route.XXXXXX" 2>/dev/null) || return 1
  python3 -I "$_maru_lib/spaces.py" ask-note "$MARU_DATA" "$stage" "$col" "$STATE/space-ask.txt" 2>/dev/null   # 처음 보는 태그는 소속 질문에
  rows=$(python3 -I "$_maru_lib/spaces.py" route "$MARU_DATA" "$stage" "$dir" "$col" 2>/dev/null)
  if [ -z "$rows" ]; then rm -rf "$dir"; return 1; fi
  while IFS=$'\t' read -r who data f; do
    [ -n "$who" ] && [ -f "$f" ] || continue
    if [ "$who" = me ]; then "$fn" "$f" "$@"; continue; fi
    case "$data" in /*) ;; *) continue ;; esac
    mkdir -p "$data/state" 2>/dev/null || continue
    clock=$data/state/lock.d
    if [ "$clock" != "$STATE/lock.d" ] && ! acquire_lock "$clock" 12; then
      declare -F log >/dev/null && log "회사 칸($who) 잠금을 못 잡아 회사 몫을 개인에 둠(새벽 정리의 옮기기가 회사로 보낸다)"
      "$fn" "$f" merge; continue
    fi
    MARU_DATA=$data STATE=$data/state "$fn" "$f" merge
    [ "$clock" != "$STATE/lock.d" ] && rm -rf "$clock"
  done <<< "$rows"
  rm -rf "$dir"
  return 0
}
_apply_todos_one() {
  local src=$1 mode=${2:-replace} ssid=${3:-} scwd=${4:-} stp=${5:-} dst=$MARU_DATA/todos.txt tmp stg stmp ctmp res
  [ "$mode" = merge ] || mode=replace
  [ -e "$src" ] || [ -L "$src" ] || return 0     # 파일이 없으면 모델이 쓸 게 없다고 판단한 것
  mkdir -p "$MARU_DATA" 2>/dev/null || { declare -F log >/dev/null && log "할 일 목록: data 폴더 없음 — 건너뜀"; return 0; }
  tmp=$(mktemp "$MARU_DATA/.todos.XXXXXX" 2>/dev/null) || { declare -F log >/dev/null && log "할 일 목록: 임시 파일 실패 — 건너뜀"; return 0; }
  stg=$(mktemp "$MARU_DATA/.todos-sug.XXXXXX" 2>/dev/null) || { rm -f "$tmp"; declare -F log >/dev/null && log "할 일 목록: 임시 파일 실패 — 건너뜀"; return 0; }
  stmp=$(mktemp "$MARU_DATA/.todo-src.XXXXXX" 2>/dev/null) || stmp=""   # 출처 파일 임시본(못 만들면 출처만 건너뜀)
  ctmp=""; [ -n "${MARU_TODO_CLOSED:-}" ] && ctmp=$(mktemp "$MARU_DATA/.todo-closed.XXXXXX" 2>/dev/null)   # 뺀 항목의 일지 줄(목록 교체에 성공한 뒤에만 넘긴다)
  res=$(python3 -I - "$src" "$tmp" "$stg" "$_maru_lib" "$MARU_DATA/projects.txt" "$mode" "$dst" "$MARU_DATA/todo-done.txt" "$(date +%s)" "$ssid" "$scwd" "$stp" "$MARU_DATA/todo-src.txt" "$stmp" "$ctmp" <<'PY' 2>&1
import os, re, shutil, stat, sys
src, tmp, stg, libdir, regpath, mode, dstpath, donepath, nowstr, a_sid, a_cwd, a_tp, srcpath, srctmp, closedtmp = sys.argv[1:16]
sys.path.insert(0, libdir)
from textclean import strip_bad, neutralize_body, looks_secret, valid_tag, safe_start, split_project, read_projects, read_todo_done, title_key
from textclean import valid_session_uuid, valid_src_cwd, claude_project_slug, read_todo_src_checked, merge_todo_src, format_todo_src
MAX_BYTES, MAX_NEW, MAX_TOTAL, MAX_MARKERS, MAX_TITLE, MAX_PROMPT = 32768, 7, 12, 3, 60, 120
MAX_CLOSE, MAX_REASON = 8, 60   # 8 은 apply_journal 의 한 번 상한과 같다(뺀 항목이 모두 일지에 남게)
lost = set()   # 새 줄이 버려진 태그. 「옛 항목 빼기 + 고친 새 줄」에서 새 줄만 버려지면 할 일이 사라지므로 이 태그는 빼지 않는다
def close_key(t): return title_key(t).replace("{", "(").replace("}", ")")   # 지시문에는 중괄호가 괄호로 보인다(current_todos_text)
merge = mode == "merge"
registry = {(t, s) for t, s, _ in read_projects(regpath)}   # 등록된 프로젝트만 참조할 수 있다

def read_text(path):
    st = os.lstat(path)
    if not stat.S_ISREG(st.st_mode): raise ValueError("일반 파일 아님(심볼릭 링크 등)")
    if st.st_size > MAX_BYTES: raise ValueError("크기 초과(%d바이트)" % st.st_size)
    with open(path, "rb") as f: return f.read(MAX_BYTES + 1).decode("utf-8")

saved = []
def save_bad(path):
    """읽을 수 없는 기존 목록을 덮기 전에 원본을 todos.txt.bak 으로 남긴다(예전 .bak 은 .bak2). 링크는 원본이 따로 있으므로 남기지 않는다."""
    if saved: return
    st = os.lstat(path)
    if not stat.S_ISREG(st.st_mode): return
    part = path + ".bak.part"   # 다 옮긴 뒤에만 앞선 .bak 을 민다(읽기가 실패해 빈 .bak 이 정상 백업을 밀어내지 않게)
    with open(path, "rb") as f:
        if os.path.lexists(part): os.unlink(part)
        with os.fdopen(os.open(part, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as g: shutil.copyfileobj(f, g)
    if os.path.lexists(path + ".bak"): os.replace(path + ".bak", path + ".bak2")
    os.replace(part, path + ".bak")
    saved.append(path)

def read_old(path):
    """기존 목록 -> (글, 덧붙일 말). 깨진 바이트가 있으면 원본을 남기고 그 줄만 버린다. 링크·크기 초과는 ValueError, 잠깐의 읽기 오류는 OSError."""
    try: return read_text(path), ""
    except UnicodeDecodeError:
        save_bad(path)
        with open(path, "rb") as f: lines = f.read(MAX_BYTES + 1).decode("utf-8", "replace").split("\n")
        good = [l for l in lines if "\ufffd" not in l]
        return "\n".join(good), "깨진 줄 %d개를 빼고 읽음(원본은 todos.txt.bak)" % (len(lines) - len(good))

def why(e):
    return str(e) if type(e) is ValueError else "읽기 실패(%s)" % type(e).__name__

def parse(text, markers_ok):
    """검증을 통과한 줄 -> (항목 [(태그, 슬러그, 중요도, 제목, 프롬프트)], 비우기 표지 태그 목록, 버린 줄 수, 빼기 줄 [(태그, 제목 키, 까닭)]). 제목 중복은 먼저 나온 것만."""
    items, markers, closes, seen, dropped = [], [], [], set(), 0
    def bad(t):
        if markers_ok: lost.add(split_project(t.strip(" "))[0])
    for line in text.split("\n"):
        line = strip_bad(line.rstrip("\r")).strip(" ")
        if not line: continue
        parts = line.split("|")
        if len(parts) != 4: dropped += 1; bad(parts[0]); continue
        tag, imp, title, prompt = [p.strip(" ") for p in parts]
        tag, slug = split_project(tag)
        if looks_secret("|".join((tag, imp, title, prompt))): dropped += 1; bad(tag); continue   # 틀린 슬러그(길면 비밀값처럼 보일 수 있다)는 이미 떼었으므로 줄을 버리지 않는다
        if imp == "0" and not title and not prompt:   # `태그|0||` = 그 태그 비우기 표지(merge 에서만 의미)
            if not markers_ok: continue
            if not valid_tag(tag) or len(markers) >= MAX_MARKERS: dropped += 1; continue
            if tag not in markers: markers.append(tag)
            continue
        if imp == "0" and title and markers_ok:   # `태그|0|기존 제목|까닭` = 그 항목 하나 빼기(merge 에서만 의미)
            title = neutralize_body(title)
            if not valid_tag(tag) or not title or len(title) > MAX_TITLE or len(closes) >= MAX_CLOSE: dropped += 1; continue
            closes.append((tag, close_key(title), neutralize_body(prompt)[:MAX_REASON].strip()))
            continue
        if not valid_tag(tag) or not re.fullmatch("[0-9]{1,2}", imp) or not 1 <= int(imp) <= 10: dropped += 1; bad(tag); continue
        if slug and (tag, slug) not in registry: slug = None
        if not title or len(title) > MAX_TITLE or len(prompt) > MAX_PROMPT: dropped += 1; bad(tag); continue
        title, prompt = neutralize_body(title), neutralize_body(prompt)
        if not title or len(title) > MAX_TITLE or len(prompt) > MAX_PROMPT: dropped += 1; bad(tag); continue
        if prompt and not safe_start(prompt): prompt = ""   # 숫자·!·/ 로 시작하는 프롬프트는 비운다(직접 할 일로 남김)
        key = " ".join(title.split()).casefold()
        if key in seen: continue
        seen.add(key); items.append((tag, slug, int(imp), title, prompt))
    return items, markers, dropped, closes

try:
    text = read_text(src)
except (OSError, UnicodeDecodeError, ValueError) as e:
    print("거부: %s" % why(e)); sys.exit(1)
items, markers, dropped, closes = parse(text, merge)
no_user = os.environ.get("MARU_TODO_NO_USER") == "1"   # 정리가 낸 일이 모두 마루 몫이다: 사용자 목록은 비운다(R23)
if not items and not markers and not closes and not (no_user and not merge): print("거부: 유효한 줄 없음(버린 줄 %d)" % dropped); sys.exit(1)
# 사용자가 최근 7일 안에 완료/안 함으로 표시한 할 일은 (최상위 태그, 제목 키)가 모두 같으면 뺀다(슬러그는 비교하지 않는다; 제목만 같고 태그가 다르면 안 뺀다).
# 앱 소유 파일을 읽기만 한다. 상위 7개 선택·병합·자리 계산보다 먼저, 새 항목과 기존 항목 모두에 적용한다(가려질 항목이 자리를 차지하지 않게).
try: now = int(nowstr)
except ValueError: now = 0
donepairs = {(m[2], m[5]) for m in read_todo_done(donepath, now)} if now else set()
def notdone(x): return (x[0], title_key(x[3])) not in donepairs
# 옛 세션(마지막 대화가 1시간 넘게 지남)의 회고: 그 태그의 기존 항목이 더 새 세션에서 왔거나 출처를 모르면 그 태그는 그대로 둔다(todos.md R20)
sess = os.environ.get("MARU_SESSION_AT", "")
sess = int(sess) if merge and now and re.fullmatch("[0-9]{9,11}", sess) and int(sess) < now - 3600 else 0
held, newer = set(), set()   # newer: 이 세션보다 새 기존 항목(출처를 모르면 새것으로 본다)의 (태그, 제목 키)
if sess:
    try: cur_items = parse(read_old(dstpath)[0], False)[0]
    except (FileNotFoundError, ValueError): cur_items = []
    except OSError as e: print("거부: 기존 목록 %s" % why(e)); sys.exit(1)
    src_at = {}
    for e in (read_todo_src_checked(srcpath, now)[0] or []):
        k = (e[3].split("/")[0], e[4]); src_at[k] = max(src_at.get(k, 0), e[0])
    newer = {(x[0], title_key(x[3])) for x in cur_items if notdone(x) and src_at.get((x[0], title_key(x[3])), now) > sess}
    held = {t for t, _ in newer}
    keep_titles = {k for _, k in newer}
    n_all = len(items) + len(markers) + len(closes)
    offered = items
    items = [x for x in items if x[0] not in held and title_key(x[3]) not in keep_titles]
    items = sorted(items, key=lambda x: -x[2])[:max(0, MAX_TOTAL - len(newer))]   # 새 항목이 상한 때문에 밀려나지 않게 빈자리만큼만
    lost |= {x[0] for x in offered if x not in items}
    markers = [t for t in markers if t not in held]
    closes = [c for c in closes if (c[0], c[1]) not in {(t, close_key(k)) for t, k in newer} and c[0] not in lost]
    n_held = n_all - len(items) - len(markers) - len(closes)
    if not items and not markers and not closes: print("그대로 둠: 옛 세션의 할 일이라 더 새 목록을 덮지 않음(%d줄)" % n_held); sys.exit(1)
n_hidden = len(items)
items = [x for x in items if notdone(x)]
n_hidden -= len(items)
over = max(0, len(items) - MAX_NEW)
keep = sorted(range(len(items)), key=lambda i: (-items[i][2], i))[:MAX_NEW]   # 중요도 높은 순(안정)으로 7개
lost |= {x[0] for i, x in enumerate(items) if i not in keep}
items = [items[i] for i in sorted(keep)]
note = ""
fresh = list(items)   # 이 실행이 추가·갱신하는 항목(출처 기록 대상)
closed = []           # 이 실행이 뺀 기존 항목 [(항목, 까닭)]
if merge:
    old, oldnote = [], "기존 목록 없음"
    try:
        oldtext, oldnote = read_old(dstpath)
        old = parse(oldtext, False)[0]
        n_old = len(old)
        old = [x for x in old if notdone(x)]
        n_hidden += n_old - len(old)
    except FileNotFoundError: pass
    except ValueError as e:   # 링크·크기 초과: 이어 쓸 수 없는 파일이다. 일반 파일이면 원본을 남기고 새로 쓴다
        try: save_bad(dstpath)
        except OSError as e2: print("거부: 기존 목록 보관 실패(%s)" % type(e2).__name__); sys.exit(1)
        oldnote = "기존 목록을 읽을 수 없어 보존분 없음(%s)" % why(e)
    except OSError as e: print("거부: 기존 목록 %s" % why(e)); sys.exit(1)   # 잠깐의 읽기 오류로 기존 할 일을 버리지 않는다
    newtitles = {title_key(x[3]) for x in items}
    newkeys = {close_key(x[3]) for x in items}
    why_closed = {(c[0], c[1]): c[2] for c in closes if c[1] not in newkeys and c[0] not in lost}   # 같은 실행이 다시 낸 제목은 빼지 않는다
    closed = [(x, why_closed[(x[0], close_key(x[3]))]) for x in old if (x[0], close_key(x[3])) in why_closed]
    if not items and not markers and not closed: print("거부: 유효한 줄 없음(버린 줄 %d, 적용 못 한 빼기 %d)" % (dropped, len(closes))); sys.exit(1)
    gone = {id(x) for x, _ in closed}
    kept = [x for x in old if id(x) not in gone and x[0] not in markers and title_key(x[3]) not in newtitles]
    replaced = len(old) - len(kept) - len(closed)
    room = MAX_TOTAL - len(items)
    trimmed = 0
    if len(kept) > room:   # 보존된(옛) 항목 중 중요도 낮은 것부터 뺀다(같으면 뒤쪽부터). 새 항목은 빼지 않는다
        keepidx = sorted(sorted(range(len(kept)), key=lambda i: (-kept[i][2], i))[:max(room, 0)])
        trimmed = len(kept) - len(keepidx)
        kept = [kept[i] for i in keepidx]
    items = kept + items
    note = ", 보존 %d·교체 %d·끝나서 뺌 %d·상한으로 뺌 %d·비우기 표지 %d%s" % (len(kept), replaced, len(closed), trimmed, len(markers), (", " + oldnote) if oldnote else "")
else:   # 통째로 바꿀 때도 읽을 수 없는 기존 목록은 원본을 남긴다
    try: read_text(dstpath)
    except FileNotFoundError: pass
    except OSError as e: print("거부: 기존 목록 %s" % why(e)); sys.exit(1)
    except ValueError as e:
        try: save_bad(dstpath)
        except OSError: print("거부: 기존 목록 %s" % why(e)); sys.exit(1)
if held and n_held: note += ", 옛 세션이라 넘김 %d" % n_held
if n_hidden: note += ", 완료 표시로 뺌 %d" % n_hidden
groups, order = {}, []
for it in items:
    if it[0] not in groups: groups[it[0]] = []; order.append(it[0])
    groups[it[0]].append(it)
order.sort(key=lambda t: -max(x[2] for x in groups[t]))                    # 안정 정렬: 동률이면 먼저 나온 묶음(묶음은 태그 기준)
out = []
for t in order: out.extend(sorted(groups[t], key=lambda x: -x[2]))         # 안정 정렬
with open(tmp, "w", encoding="utf-8") as f: f.write("".join("%s|%d|%s|%s\n" % (x[0] + ("/" + x[1] if x[1] else ""), x[2], x[3], x[4]) for x in out))
with open(stg, "w", encoding="utf-8") as f: f.write("".join(x[4] + "\n" for x in out if x[4]))
if closed and closedtmp:   # 일지 줄(결정, 중요도 4: 기억으로 승격되지 않게 낮게)
    from todo_share import MOVED   # 마루 몫으로 옮긴 것은 끝난 일이 아니므로 일지에 적지 않는다
    closed = [c for c in closed if c[1] != MOVED]
    with open(closedtmp, "w", encoding="utf-8") as f:
        f.write("".join("decision|4|%s|할 일에서 뺌: %s%s\n" % (x[0] + ("/" + x[1] if x[1] else ""), x[3], (" — " + w) if w else "") for x, w in closed))
# 출처 세션: 새로 쓰는 todos.txt 에 남는 항목만. 실패해도 할 일 목록 반영에는 영향 없다(여기서만 예외를 삼킨다)
wrote = False
try:
    if srctmp and now:
        newsrc, why_not = [], ""
        if merge and a_sid:
            sid_l = a_sid.lower()
            if not valid_session_uuid(sid_l): why_not = "세션 id 형식"
            elif not valid_src_cwd(a_cwd): why_not = "cwd 형식"
            elif not a_tp or os.path.basename(a_tp) != sid_l + ".jsonl": why_not = "transcript 파일 이름이 세션 id 와 다름(또는 경로 없음)"
            elif os.path.basename(os.path.dirname(a_tp)) != claude_project_slug(a_cwd): why_not = "transcript 폴더와 cwd 불일치"
            else: newsrc = [(sess or now, sid_l, a_cwd, x[0] + ("/" + x[1] if x[1] else ""), title_key(x[3])) for x in fresh]
        live = {(x[0], title_key(x[3])) for x in out}
        oldsrc, rerr = read_todo_src_checked(srcpath, now)
        if rerr: raise RuntimeError(rerr)   # 읽을 수 없는 기존 파일은 덮어쓰지 않는다(빈 목록으로 출처가 모두 사라지는 것 방지)
        rows = merge_todo_src(oldsrc, newsrc, live, now)
        body = format_todo_src(rows)
        cur = None
        try:
            if stat.S_ISREG(os.lstat(srcpath).st_mode):
                with open(srcpath, "rb") as f: cur = f.read(70000).decode("utf-8", "replace")
        except OSError: pass
        if body != (cur if cur is not None else ""):
            with open(srctmp, "w", encoding="utf-8") as f: f.write(body)
            wrote = True
        note += ", 출처 %d줄(새 %d)%s" % (len(rows), len(newsrc), (" — 새 출처 안 씀: " + why_not) if why_not else "")
except RuntimeError as e:
    wrote = False
    note += ", 출처 파일을 읽을 수 없어 건드리지 않음(%s)" % e
except Exception as e:
    wrote = False
    note += ", 출처 기록 실패(%s)" % type(e).__name__
if srctmp and not wrote:   # 쓰지 않은 임시본(빈 파일)이 출처 파일을 덮어쓰지 못하게 지운다
    try: os.unlink(srctmp)
    except OSError: pass
print("ok %d줄(버린 줄 %d, 상한 초과 %d%s)" % (len(out), dropped, over, note))
PY
  ) && [ -f "$tmp" ] && chmod 600 "$tmp" && mv -f "$tmp" "$dst" 2>/dev/null
  if [ $? -eq 0 ]; then
    declare -F log >/dev/null && log "할 일 목록 갱신($mode): $res"
    [ -n "$ctmp" ] && [ -s "$ctmp" ] && cat "$ctmp" >> "$MARU_TODO_CLOSED" 2>/dev/null
    [ -n "$stmp" ] && [ -f "$stmp" ] && [ ! -L "$stmp" ] && chmod 600 "$stmp" && mv -f "$stmp" "$MARU_DATA/todo-src.txt" 2>/dev/null
    if [ -s "$stg" ]; then apply_suggestions "$stg"
    else : > "$stg" && chmod 600 "$stg" && mv -f "$stg" "$MARU_DATA/suggestions.txt" 2>/dev/null   # 프롬프트가 있는 할 일이 없으면 추천도 비운다
    fi
  else rm -f "$tmp"; declare -F log >/dev/null && log "할 일 목록 유지(기존 목록 그대로): ${res:-반영 실패}"; fi
  rm -f "$stg" "$stmp"; [ -n "$ctmp" ] && rm -f "$ctmp"
  return 0
}

# ---- 칸 옮기기: space_move sweep | adopt <회사 slug> <태그>... | forget <태그>  (scripts/space_move.py, docs/specs/spaces.md 「소속과 원본」)
# 개인 칸에서만. 개인 잠금($STATE/lock.d)과 active 회사마다 그 data 의 state/lock.d 를 잡고 부른다(못 잡으면 하지 않는다). 결과 한 줄을 출력하고 로그에 남긴다.
space_move() {
  local rc
  case "${MARU_SPACE:-}" in ""|me) ;; *) echo "거부: 개인 칸에서만"; return 1 ;; esac
  mkdir -p "$STATE" 2>/dev/null
  acquire_lock "$STATE/lock.d" "${MARU_SPACE_MOVE_TRIES:-12}" || { echo "거부: 회고가 기억을 고치는 중(잠금)"; return 1; }
  _space_move_held "$@"; rc=$?
  rm -rf "$STATE/lock.d"
  return $rc
}
# 개인 잠금을 이미 쥔 채 부른다(space_move, 회고 끝의 space_move_mem). 기억 폴더가 바뀌면 이력 저장소에 커밋한다.
_space_move_held() {
  local res rc=0 d held=""
  while IFS= read -r d; do
    case "$d" in /*) ;; *) continue ;; esac
    mkdir -p "$d/state" 2>/dev/null
    if acquire_lock "$d/state/lock.d" "${MARU_SPACE_MOVE_TRIES:-12}"; then held="$held$d/state/lock.d"$'\n'
    else rc=1; fi
  done < <(python3 -I "$_maru_lib/spaces.py" data-dirs 2>/dev/null)
  if [ $rc -eq 0 ]; then res=$(python3 -I "$_maru_lib/space_move.py" "${1:-}" "$MARU_DATA" "$MEM" "${@:2}" 2>&1); rc=$?
  else res="거부: 회사 칸 잠금을 못 잡음"; fi
  while IFS= read -r d; do [ -n "$d" ] && rm -rf "$d"; done <<< "$held"
  case "$res" in *지움*기억*|*지움*일지*) hist_commit "space-move: 지우기로 답한 태그의 기억을 뺌" "$MEM" ;;
  *기억*)
    hist_commit "space-move: 회사 소속 기억을 회사 칸으로" "$MEM" ;;
  esac
  declare -F log >/dev/null && log "칸 옮기기: $res"
  printf '%s\n' "$res"
  return $rc
}
# 회고가 끝난 자리(되돌림 스냅샷을 지운 뒤, 개인 잠금을 쥔 채): 방금 만든 회사 소속 기억을 바로 회사 칸으로 보낸다.
# 회사 칸 잠금을 바로 못 잡으면 그만두고 새벽 정리의 sweep 에 맡긴다. 항상 0.
space_move_mem() {
  [ -z "${MARU_ROOM:-}" ] || return 0
  case "${MARU_SPACE:-}" in ""|me) ;; *) return 0 ;; esac
  [ -n "$(python3 -I "$_maru_lib/spaces.py" data-dirs 2>/dev/null)" ] || return 0
  MARU_SPACE_MOVE_TRIES=1 _space_move_held sweep-mem >/dev/null
  return 0
}

# ---- 목표 장부: apply_goals <stage의 goals.txt>
# 새벽 정리(dream.sh)가 할 일과 같은 모델 호출에서 쓴 `목표|기한|관련 산출물|상태|출처 기억 이름` 줄을 검증해 $MARU_DATA/goals.txt 로 원자적으로 통째로 교체한다.
# 기억 폴더 밖 파일이다(기억 검사·되돌리기 대상이 아님). 읽는 쪽은 아침 요약 실행기(brief_run.py)뿐이고 신뢰하지 않는다. 항상 0 을 반환한다.
# 검증: 일반 파일(링크 거부)·32KB 이하·UTF-8 / 줄은 정확히 5칸 / 목표 1~40자, 기한은 빈칸이거나 실제 달력 날짜 YYYY-MM-DD, 산출물 0~40자, 상태 0~40자,
# 출처 0~60자 / 제어·서식 문자 제거 + neutralize_body / 비밀값처럼 보이는 줄·목표 중복은 버림 / 10줄까지.
# 틀린 줄은 버린다. 맞는 줄이 0개이거나 stage 파일이 없으면 장부를 비운다(옛 장부가 낡은 채 남지 않게). stage 파일 자체가 링크·크기 초과·UTF-8 아님이면 옛 장부를 그대로 둔다.
# @MX:ANCHOR [goals-apply] 목표 장부 검증과 통째 교체
# @MX:SPEC docs/specs/todos.md
# @MX:WARN 기억 폴더 안에 쓰지 않는다
# @MX:REASON 기억 검사·되돌리기 대상이 되면 장부가 기억 변조로 오인되어 정리가 거부된다
apply_goals() {
  local src=$1 dst=$MARU_DATA/goals.txt tmp res
  mkdir -p "$MARU_DATA" 2>/dev/null || { declare -F log >/dev/null && log "목표 장부: data 폴더 없음 — 건너뜀"; return 0; }
  [ -d "$dst" ] && { declare -F log >/dev/null && log "목표 장부: 대상이 폴더 — 건너뜀"; return 0; }
  tmp=$(mktemp "$MARU_DATA/.goals.XXXXXX" 2>/dev/null) || { declare -F log >/dev/null && log "목표 장부: 임시 파일 실패 — 건너뜀"; return 0; }
  res=$(python3 -I - "$src" "$tmp" "$_maru_lib" <<'PY' 2>&1
import datetime, os, re, stat, sys
src, tmp, libdir = sys.argv[1:4]
sys.path.insert(0, libdir)
from textclean import strip_bad, neutralize_body, looks_secret, title_key
MAX_BYTES, MAX_LINES = 32768, 10
LIM = (40, 10, 40, 40, 60)
text = ""
if os.path.lexists(src):
    try:
        st = os.lstat(src)
        if not stat.S_ISREG(st.st_mode): print("거부: 일반 파일 아님(심볼릭 링크 등)"); sys.exit(1)
        if st.st_size > MAX_BYTES: print("거부: 크기 초과(%d바이트)" % st.st_size); sys.exit(1)
        with open(src, "rb") as f: text = f.read(MAX_BYTES + 1).decode("utf-8")
    except (OSError, UnicodeDecodeError):
        print("거부: 읽기 실패"); sys.exit(1)
rows, seen, dropped = [], set(), 0
for line in text.split("\n"):
    line = strip_bad(line.rstrip("\r")).strip(" ")
    if not line: continue
    parts = line.split("|")
    if len(parts) != 5: dropped += 1; continue
    f = [p.strip(" ") for p in parts]
    if looks_secret("|".join(f)): dropped += 1; continue
    if f[1]:
        try:
            if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", f[1]): raise ValueError
            datetime.date.fromisoformat(f[1])
        except ValueError: dropped += 1; continue
    g = [f[0], f[1]] + [neutralize_body(x) for x in f[2:]]
    g[0] = neutralize_body(g[0])
    if not g[0] or any(len(x) > m for x, m in zip(g, LIM)): dropped += 1; continue
    k = title_key(g[0])
    if k in seen: continue
    seen.add(k); rows.append(g)
over = max(0, len(rows) - MAX_LINES)
rows = rows[:MAX_LINES]
with open(tmp, "w", encoding="utf-8") as fh: fh.write("".join("|".join(r) + "\n" for r in rows))
print("ok %d줄(버린 줄 %d, 상한 초과 %d)" % (len(rows), dropped, over))
PY
  ) && [ -f "$tmp" ] && chmod 600 "$tmp" && mv -f "$tmp" "$dst" 2>/dev/null
  if [ $? -eq 0 ]; then declare -F log >/dev/null && log "목표 장부 갱신: $res"
  else rm -f "$tmp"; declare -F log >/dev/null && log "목표 장부 유지(기존 그대로): ${res:-반영 실패}"; fi
  return 0
}

# ---- 프로젝트 레지스트리: apply_projects <stage의 projects.txt>
# 모델이 쓴 `<태그>|<슬러그>|<제목>` 줄을 검증해 $MARU_DATA/projects.txt 에 병합한다(셸 소유; 앱은 읽기만, 사용자 상태는 앱 소유의 data/project-state.json).
# 검증: 일반 파일(심볼릭 링크 거부)·32KB 이하·UTF-8 / 줄은 정확히 3칸 / 태그 1~12자 [0-9A-Za-z가-힣-], 슬러그 1~24자 [0-9a-z가-힣-],
# 제목 1~40자 — 제어·서식·보이지 않는 문자가 든 줄은 거부(지우지 않는다), 비밀값처럼 보이는 줄은 거부, 제목은 clean_title(textclean.py: 무해화 + 공백 접기 +
# 한글·영숫자·공백과 `. , - _ / ( ) : · + # &` 만 허용; 앱 cleanProjectTitle 과 같은 규칙)을 거쳐야 하고 통과하지 못하면 줄을 버린다.
# 같은 `태그/슬러그` 는 처음 등록한 제목을 유지한다(모델이 제목을 덮어쓰지 못한다).
# 상한: 한 번에 새 등록 최대 3줄 / 열린(완료·합쳐진 것을 뺀) 프로젝트 200개 / 파일 전체 1000줄.
# 기존 data/projects.txt 가 있는데 읽을 수 없으면(링크·크기 초과·UTF-8 아님) 병합을 거부하고 파일을 그대로 둔다(로그에 이유).
# 다시 쓰기 전에 기존 파일을 projects.txt.bak 으로 남긴다(형식이 틀린 기존 줄이 조용히 사라지지 않게). 유효한 새 줄이 없으면 기존 파일을 그대로 둔다.
# 항상 0 을 반환한다(실패는 로그만). 일지·할 일 적용보다 먼저 불러야 같은 실행의 새 슬러그가 인정된다.
# 병합 본체(apply_projects 와 maru project add 가 함께 쓴다 — 규칙은 한 곳). _PROJ_RES 에 결과 문장을 두고 0=병합함 / 1=거부·새 줄 없음 / 2=환경 실패.
# 칸: 회사 소속 태그의 줄은 그 회사 data/projects.txt 에 병합한다(spaces.py route, 잠금은 그 회사 state/lock.d). _PROJ_DST 에 마지막으로 쓴 레지스트리 경로.
# 개인 칸에 회사가 있는데 처음 보는 태그면 개인에 등록하되 소속 질문($STATE/space-ask.txt, 앱의 알림과 승인함)에 올린다.
_projects_merge() {
  local src=$1 dir rows who data f clock rc=1 r any=0
  _PROJ_DST=$MARU_DATA/projects.txt
  [ -f "$src" ] && [ ! -L "$src" ] && python3 -I "$_maru_lib/spaces.py" ask-note "$MARU_DATA" "$src" 0 "$STATE/space-ask.txt" 2>/dev/null
  dir=$(mktemp -d "${TMPDIR:-/tmp}/maru-route.XXXXXX" 2>/dev/null) || dir=""
  rows=""
  [ -n "$dir" ] && [ -f "$src" ] && [ ! -L "$src" ] && rows=$(python3 -I "$_maru_lib/spaces.py" route "$MARU_DATA" "$src" "$dir" 0 2>/dev/null)
  if [ -z "$rows" ]; then [ -n "$dir" ] && rm -rf "$dir"; _projects_merge_one "$src"; return $?; fi
  while IFS=$'\t' read -r who data f; do
    [ -n "$who" ] && [ -f "$f" ] || continue
    if [ "$who" = me ]; then _projects_merge_one "$f"; r=$?; _PROJ_DST=$MARU_DATA/projects.txt
    else
      case "$data" in /*) ;; *) continue ;; esac
      mkdir -p "$data/state" 2>/dev/null || continue
      clock=$data/state/lock.d
      if ! acquire_lock "$clock" 12; then   # 못 잡으면 잃지 않게 개인에 등록(새벽 정리의 옮기기가 회사로 보낸다)
        _projects_merge_one "$f"; r=$?; _PROJ_DST=$MARU_DATA/projects.txt
        any=1; { [ $r -eq 0 ] && rc=0; } || { [ $rc -ne 0 ] && rc=$r; }; continue
      fi
      MARU_DATA=$data STATE=$data/state _projects_merge_one "$f"; r=$?
      rm -rf "$clock"; _PROJ_DST=$data/projects.txt
    fi
    any=1; { [ $r -eq 0 ] && rc=0; } || { [ $rc -ne 0 ] && rc=$r; }
  done <<< "$rows"
  rm -rf "$dir"
  [ $any -eq 1 ] || return 1
  return $rc
}
_projects_merge_one() {
  local src=$1 dst=$MARU_DATA/projects.txt tmp res addf
  _PROJ_RES=""
  mkdir -p "$MARU_DATA" 2>/dev/null || { _PROJ_RES="data 폴더 없음 — 건너뜀"; return 2; }
  tmp=$(mktemp "$MARU_DATA/.projects.XXXXXX" 2>/dev/null) || { _PROJ_RES="임시 파일 실패 — 건너뜀"; return 2; }
  addf=$tmp.added
  res=$(python3 -I - "$src" "$tmp" "$dst" "$_maru_lib" "$MARU_DATA/project-state.json" "$addf" <<'PY' 2>&1
import os, stat, sys
src, tmp, dst, libdir, statepath, addf = sys.argv[1:7]
sys.path.insert(0, libdir)
from textclean import (has_bad, looks_secret, valid_tag, valid_slug, clean_title, read_projects_checked, load_state, project_inactive,
                       PROJECT_ACTIVE_MAX, PROJECT_FILE_LINES, PROJECT_NEW_MAX)
MAX_BYTES = 32768
try:
    st = os.lstat(src)
    if not stat.S_ISREG(st.st_mode): print("거부: 일반 파일 아님(심볼릭 링크 등)"); sys.exit(1)
    if st.st_size > MAX_BYTES: print("거부: 크기 초과(%d바이트)" % st.st_size); sys.exit(1)
    with open(src, "rb") as f: raw = f.read(MAX_BYTES + 1)
    text = raw.decode("utf-8")
except (OSError, UnicodeDecodeError) as e:
    print("거부: 읽기 실패(%s)" % type(e).__name__); sys.exit(1)
cur, err = read_projects_checked(dst)
if err: print("거부: 기존 projects.txt 를 읽을 수 없어 병합하지 않음 — %s" % err); sys.exit(1)
keys = {(t, s) for t, s, _ in cur}
state = load_state(statepath)
regkeys = {t + "/" + s for t, s, _ in cur}
active = sum(1 for t, s, _ in cur if not project_inactive(state, regkeys, t + "/" + s))
added, dropped, dup, over = [], 0, 0, 0
for line in text.split("\n"):
    line = line.rstrip("\r").strip(" ")
    if not line: continue
    if has_bad(line) or looks_secret(line): dropped += 1; continue   # 제어·서식 문자나 비밀값 모양은 고쳐 쓰지 않고 거부
    parts = line.split("|")
    if len(parts) != 3: dropped += 1; continue
    tag, slug, title = [p.strip(" ") for p in parts]
    if not valid_tag(tag) or not valid_slug(slug): dropped += 1; continue
    title = clean_title(title)
    if not title: dropped += 1; continue
    if (tag, slug) in keys: dup += 1; continue                          # 첫 등록 제목 유지
    if len(added) >= PROJECT_NEW_MAX or active + len(added) >= PROJECT_ACTIVE_MAX or len(cur) + len(added) >= PROJECT_FILE_LINES: over += 1; continue
    keys.add((tag, slug)); added.append((tag, slug, title))
if not added: print("유효한 새 줄 없음(버린 줄 %d, 이미 있음 %d, 상한 초과 %d)" % (dropped, dup, over)); sys.exit(1)
with open(tmp, "w", encoding="utf-8") as f: f.write("".join("%s|%s|%s\n" % x for x in cur + added))
with open(addf, "w", encoding="utf-8") as f: f.write("".join("%s|%s|%s\n" % x for x in added))   # 새로 등록된 줄(설계 문서 골격을 만들 대상)
print("ok 새 %d줄 → 전체 %d줄(버린 줄 %d, 이미 있음 %d, 상한 초과 %d)" % (len(added), len(cur) + len(added), dropped, dup, over))
PY
  ) && [ -s "$tmp" ] && chmod 600 "$tmp" \
    && { [ ! -e "$dst" ] && [ ! -L "$dst" ] || { rm -f "$dst.bak" && cp -p "$dst" "$dst.bak"; }; } \
    && mv -f "$tmp" "$dst" 2>/dev/null
  if [ $? -eq 0 ]; then
    _PROJ_RES=$res
    design_skeletons_from "$addf"   # 새 프로젝트마다 설계 문서 골격(실패해도 등록은 유지)
    rm -f "$addf"
    return 0
  else rm -f "$tmp" "$addf"; _PROJ_RES=${res:-반영 실패}; return 1; fi
}

# ---- 등록 대기(child R29): maru project add 가 잠금을 바로 못 잡으면 한 줄을 $STATE/projects-pending/ 에 남기고 끝낸다.
# 잠금(lock.d)을 쥔 쪽(회고·새벽 정리의 apply_projects, 다음 project add)이 같은 병합 본체로 합치고 지운다. 링크·일반 파일 아닌 것은 지우기만 한다.
PROJECTS_PENDING_MAX=20
projects_pending_dir() { printf '%s\n' "$STATE/projects-pending"; }
merge_pending_projects() {
  local d f n=0
  d=$(projects_pending_dir); [ -d "$d" ] && [ ! -L "$d" ] || return 0
  for f in "$d"/*.txt; do
    [ -e "$f" ] || [ -L "$f" ] || continue
    if [ -f "$f" ] && [ ! -L "$f" ]; then
      _projects_merge "$f"
      if [ $? -eq 2 ]; then declare -F log >/dev/null && log "등록 대기 남김(환경 실패): $_PROJ_RES"; continue; fi   # 다음 잠금 때 다시
      n=$((n+1)); declare -F log >/dev/null && log "등록 대기 합침: $_PROJ_RES"
    fi
    rm -f "$f"
  done
  return 0
}
apply_projects() {
  local src=$1
  merge_pending_projects                          # 잠금을 쥔 채 불린다: 앞서 잠금을 못 잡아 남긴 등록부터 합친다
  [ -e "$src" ] || [ -L "$src" ] || return 0     # 파일이 없으면 모델이 쓸 게 없다고 판단한 것
  _projects_merge "$src"
  case $? in
    0) declare -F log >/dev/null && log "프로젝트 목록 갱신: $_PROJ_RES" ;;
    2) declare -F log >/dev/null && log "프로젝트 목록: $_PROJ_RES" ;;
    *) declare -F log >/dev/null && log "프로젝트 목록 유지(기존 그대로): $_PROJ_RES" ;;
  esac
  return 0
}

# ---- 놓친 결정 후보: apply_decision_candidates <stage의 decisions.txt>
# 회고가 쓴 `태그/슬러그[,…]|문장[|맥락|ask|auto]` 줄을 검증해 $STATE/decision-candidates.txt 에 쌓는다. 여기서는 설계 문서의 `## 결정` 을 고치지 않는다(적는 일은 scripts/candidates.py).
# 검증: 일반 파일·8KB 이하·UTF-8 / 줄은 정확히 2칸 / 앞 칸은 쉼표로 나눈 1~5개의 `태그/슬러그`, 모두 data/projects.txt 에 등록돼 있어야 한다 /
# 맥락은 200자 이하(어떤 일에서 나왔고 적으면 무엇이 바뀌는지, 쉬운 말), 끝 칸은 ask|auto(형식으로만 남음. 물을지는 scripts/candidates.py 가 문장을 보고 정한다) / 문장은 160자 이하 한 줄, `#`·`@`·`<`·백틱으로 시작하지 않는다 / 제어·서식 문자나 비밀값 모양이 든 줄은 거부(고쳐 쓰지 않는다).
# 상한: 실행당 3줄, 파일 전체 10줄(가득 차면 새 줄을 버린다). 같은 줄은 한 번만. 승인함에서 처리한 줄(decision-candidates-done.txt)은 다시 올리지 않는다. 항상 0 을 반환한다(실패는 로그만).
apply_decision_candidates() {
  local src=$1 dst="$STATE/decision-candidates.txt" res
  [ -e "$src" ] || [ -L "$src" ] || return 0
  mkdir -p "$STATE" 2>/dev/null
  res=$(python3 -I - "$src" "$dst" "$_maru_lib" "$MARU_DATA/projects.txt" <<'PY' 2>&1
import os, stat, sys
src, dst, libdir, projfile = sys.argv[1:5]
sys.path.insert(0, libdir)
from textclean import has_bad, looks_secret, valid_tag, valid_slug, read_projects
RUN_MAX, FILE_MAX, SENT_MAX, KEYS_MAX, CTX_MAX = 3, 10, 160, 5, 200
try:
    st = os.lstat(src)
    if not stat.S_ISREG(st.st_mode) or st.st_size > 8192: print("거부: 일반 파일이 아니거나 8KB 초과"); sys.exit(1)
    with open(src, "rb") as f: text = f.read().decode("utf-8")
except (OSError, UnicodeDecodeError) as e:
    print("거부: 읽기 실패(%s)" % type(e).__name__); sys.exit(1)
reg = {t + "/" + s for t, s, _ in read_projects(projfile)}
cur = []
try:
    if os.path.isfile(dst) and not os.path.islink(dst) and os.path.getsize(dst) <= 65536:
        with open(dst, "rb") as f: cur = [l for l in f.read().decode("utf-8").split("\n") if l]
except (OSError, UnicodeDecodeError):
    cur = []
done = set()   # 승인함에서 이미 처리한(적은·버린·이미 결정에 있던) 줄은 다시 올리지 않는다(scripts/candidates.py)
try:
    dn = os.path.join(os.path.dirname(dst), "decision-candidates-done.txt")
    if os.path.isfile(dn) and not os.path.islink(dn) and os.path.getsize(dn) <= 262144:
        with open(dn, "rb") as f: done = {l.split("\t", 1)[1] for l in f.read().decode("utf-8").split("\n") if "\t" in l}
except (OSError, UnicodeDecodeError):
    done = set()
added, dropped = [], 0
for line in text.split("\n"):
    line = line.rstrip("\r").strip(" ")
    if not line: continue
    if has_bad(line) or looks_secret(line): dropped += 1; continue
    parts = line.split("|")
    if len(parts) not in (2, 4) or (len(parts) == 4 and (parts[3].strip(" ") not in ("ask", "auto") or len(parts[2].strip(" ")) > CTX_MAX)): dropped += 1; continue
    keys = [k.strip(" ") for k in parts[0].split(",")]
    sent = parts[1].strip(" ")
    tail = "|" + parts[2].strip(" ") + "|" + parts[3].strip(" ") if len(parts) == 4 else ""
    okk = 1 <= len(keys) <= KEYS_MAX and len(set(keys)) == len(keys)
    for k in keys:
        tag, _, slug = k.partition("/")
        if not (valid_tag(tag) and valid_slug(slug) and k in reg): okk = False
    if not okk or not sent or len(sent) > SENT_MAX or sent[0] in "#@<" + chr(96): dropped += 1; continue
    out = ",".join(keys) + "|" + sent + tail
    if out in cur or out in added or out in done or any(l.split("|")[:2] == out.split("|")[:2] for l in cur + added + list(done)): continue
    if len(added) >= RUN_MAX or len(cur) + len(added) >= FILE_MAX: dropped += 1; continue
    added.append(out)
if not added: print("유효한 새 줄 없음(버린 줄 %d)" % dropped); sys.exit(1)
tmp = dst + ".tmp.%d" % os.getpid()
with open(tmp, "w", encoding="utf-8") as f: f.write("".join(l + "\n" for l in cur + added))
os.chmod(tmp, 0o600); os.replace(tmp, dst)
print("ok 새 %d줄 → 전체 %d줄(버린 줄 %d)" % (len(added), len(cur) + len(added), dropped))
PY
  ) && { declare -F log >/dev/null && log "결정 후보: $res"; true; } \
    || { declare -F log >/dev/null && log "결정 후보 없음: $res"; true; }
  return 0
}

# ---- maru project list | add <태그> <슬러그> <제목>
# add 는 한 줄짜리 stage 를 만들어 위 병합 본체에 넘긴다(검증·중복·상한 규칙은 apply_projects 와 같다). 회고와 같은 잠금($STATE/lock.d)을 잡고 쓴다.
# 종료 코드: 0 등록함 또는 이미 있음 / 5 등록 대기(잠금을 바로 못 잡아 대기 파일에 남김, child R29) / 2 입력 거부(형식·제어문자·비밀값 모양) / 3 열린 프로젝트 상한 / 4 대기도 못 남김 / 1 그 밖의 실패.
# 잠금은 기다리지 않는다(한 번만 시도). 환경변수 MARU_PROJECT_LOCK_TRIES(1~12, 기본 1; 5초 간격)로 늘릴 수 있다.
project_list() {
  local out pd f line
  out=$(open_projects_text)
  [ "$out" = "(없음)" ] && out=$(T "(없음)" "(none)")
  printf '%s\n' "$out"
  pd=$(projects_pending_dir)
  [ -d "$pd" ] && [ ! -L "$pd" ] || return 0
  for f in "$pd"/*.txt; do   # 등록 대기(child R29): 아직 합치지 않은 줄. 입력 검사를 거친 줄이지만 제어 문자는 다시 걷는다
    [ -f "$f" ] && [ ! -L "$f" ] || continue
    IFS= read -r line < "$f" || [ -n "$line" ] || continue
    line=$(printf '%s' "$line" | tr -d '\000-\037\177'); line=${line:0:160}
    printf '%s\n' "$(T "(등록 대기) " "(queued) ")${line%%|*}/$(printf '%s' "$line" | cut -d'|' -f2) — $(printf '%s' "$line" | cut -d'|' -f3-)"
  done
  return 0
}
project_add() {
  local tag=${1-} slug=${2-} title=${3-} a stage tries lock rc last
  [ $# -eq 3 ] || { T "사용법: maru project add <태그> <슬러그> <제목>" "Usage: maru project add <tag> <slug> <title>" >&2; echo >&2; return 2; }
  for a in "$tag" "$slug" "$title"; do
    case "$a" in
      "") ;;
      -*) a="" ;;   # 옵션처럼 보이는 인자는 받지 않는다(인자는 정확히 세 개, 쓰는 위치는 고정)
      *'|'*|*$'\n'*|*$'\r'*) a="" ;;
    esac
    [ -n "$a" ] || { T "등록 거부: 입력이 올바르지 않습니다(빈 칸·줄바꿈·|·앞의 - 는 쓸 수 없음)" "Rejected: invalid input (empty fields, newlines, | and a leading - are not allowed)" >&2; echo >&2; return 2; }
  done
  stage=$(mktemp "${TMPDIR:-/tmp}/maru-project.XXXXXX" 2>/dev/null) || { T "등록 실패: 임시 파일을 만들 수 없음" "Failed: cannot create a temporary file" >&2; echo >&2; return 1; }
  printf '%s|%s|%s\n' "$tag" "$slug" "$title" > "$stage" || { rm -f "$stage"; return 1; }
  tries=${MARU_PROJECT_LOCK_TRIES:-1}
  case "$tries" in ''|*[!0-9]*) tries=1;; esac
  [ "$tries" -ge 1 ] || tries=1; [ "$tries" -le 12 ] || tries=12
  lock=$STATE/lock.d
  mkdir -p "$STATE" 2>/dev/null
  python3 -I "$_maru_lib/space_move.py" unforget "$MARU_DATA" "$MEM" "$tag" "$slug" >/dev/null 2>&1   # 사용자가 다시 시작한 일: 「지우기」 답을 거둔다(등록 대기로 끝나도 나중에 합쳐지게 잠금 앞에서)
  if ! acquire_lock "$lock" "$tries"; then
    # 회고·정리가 잠금을 쥐고 있다: 기다리지 않고 대기 파일로 남긴다(그쪽이 합친다). 같은 태그/슬러그가 이미 대기 중이면 새로 남기지 않는다
    local pd pf n
    pd=$(projects_pending_dir)
    if mkdir -p "$pd" 2>/dev/null && [ -d "$pd" ] && [ ! -L "$pd" ] && chmod 700 "$pd" 2>/dev/null; then
      local dup="" l
      for pf in "$pd"/*.txt; do [ -f "$pf" ] && [ ! -L "$pf" ] || continue; l=""; IFS= read -r l < "$pf"; case "$l" in "${tag}|${slug}|"*) dup=1;; esac; done
      if [ -n "$dup" ]; then rm -f "$stage"; n=0
      else
        n=$(find "$pd" -maxdepth 1 -name '*.txt' -type f 2>/dev/null | wc -l | tr -d ' ')
        if [ "${n:-0}" -lt "$PROJECTS_PENDING_MAX" ]; then
          pf="$pd/$(date +%s)-$$-$RANDOM.txt"
          # 같은 폴더의 숨은 임시 파일에 쓴 뒤 이름만 바꾼다(합치는 쪽이 반쯤 쓴 파일을 읽지 않게; *.txt 만 읽는다)
          if (umask 077; cat "$stage" > "$pd/.tmp.$$") 2>/dev/null && mv "$pd/.tmp.$$" "$pf" 2>/dev/null; then n=0; else n=-1; fi
          rm -f "$stage" "$pd/.tmp.$$"
        else rm -f "$stage"; n=-1; fi
      fi
      if [ "$n" = 0 ]; then
        printf '%s\n' "$(T "등록 대기: " "Registration queued: ")${tag}/${slug}$(T " — 회고가 기억을 고치는 중이라 끝나면 합칩니다. 다시 시도하지 말고, 하위 세션은 지금 --project 없이 여세요." " — memory is being updated, it is merged when that ends. Do not retry; open the sub-session now without --project.")"
        return 5
      fi
    else rm -f "$stage"; fi
    T "등록 보류: 다른 회고가 기억을 갱신 중이고 대기 파일도 남기지 못했습니다. 다시 시도하지 말고 하위 세션부터 여세요" "Not registered: memory is being updated and the registration could not be queued. Do not retry; open the sub-session first" >&2; echo >&2
    return 4
  fi
  merge_pending_projects
  _projects_merge "$stage"; rc=$?
  last=$(grep -m1 "^${tag}|${slug}|" "${_PROJ_DST:-$MARU_DATA/projects.txt}" 2>/dev/null || tail -n 1 "$MARU_DATA/projects.txt" 2>/dev/null)
  rm -rf "$lock"; rm -f "$stage"
  if [ $rc -eq 0 ]; then
    printf '%s\n' "$(T "프로젝트 등록: " "Project registered: ")${tag}/${slug} — ${last#*|*|}"
    return 0
  fi
  # 결과 문장(lib 의 python 이 만든 "버린 줄 N, 이미 있음 M, 상한 초과 K")으로 이유를 가른다
  case "$_PROJ_RES" in
    *"이미 있음 "[1-9]*) printf '%s\n' "$(T "이미 있는 프로젝트입니다: " "Already registered: ")${tag}/${slug}$(T " (처음 등록한 제목을 유지합니다)" " (the first title is kept)")"; return 0 ;;
    *"상한 초과 "[1-9]*) T "등록 거부: 열린 프로젝트가 상한에 도달했습니다(완료·합침 정리 필요)" "Rejected: the open-project limit has been reached (finish or merge some first)" >&2; echo >&2; return 3 ;;
    *"버린 줄 "[1-9]*) T "등록 거부: 입력이 올바르지 않습니다(태그 1~12자·슬러그 1~24자 소문자·제목 1~40자 한글/영숫자/공백과 . , - _ / ( ) : · + # &)" "Rejected: invalid input (tag 1-12 chars, slug 1-24 lowercase chars, title 1-40 chars of letters, digits, spaces and . , - _ / ( ) : · + # &)" >&2; echo >&2; return 2 ;;
  esac
  T "등록 실패: 프로젝트 목록을 갱신하지 못했습니다" "Failed: could not update the project list" >&2; echo >&2
  return 1
}

# ---- 프로젝트 설계 문서($MARU_DATA/projects/<태그>/<슬러그>/design.md; scripts/designdoc.py)
# MARU_DATA 는 이 파일의 셸 변수일 뿐 export 되지 않으므로(훅·launchd 환경에는 없다) python 에는 매번 명시적으로 넘긴다.
# 변경 이력은 기억 이력(history.git, 작업 트리 = Claude 설정 폴더)과 작업 트리가 달라 같은 저장소에 못 넣는다:
# $MARU_DATA/design-history.git(작업 트리 = $MARU_DATA/projects, design.md 만 추적)을 따로 둔다. 쓰기(커밋)는 designdoc.py 가 하고,
# 조회는 `scripts/hist design log|show|diff|status|ls-files`(저장소가 없으면 만들지 않고 안내만 한다).
# git 은 전역 설정의 훅·서명에 걸리지 않게 -c core.hooksPath=/dev/null -c commit.gpgsign=false -c tag.gpgsign=false 로 부른다(hist_git 은 그대로 둠).
_design_py() { MARU_DATA="$MARU_DATA" python3 -I "$_maru_lib/designdoc.py" "$@"; }
design_git() {
  local gd="$MARU_DATA/design-history.git"
  [ -d "$gd" ] || { T "(설계 문서 이력이 아직 없습니다)" "(no design-doc history yet)"; echo; return 0; }
  git --git-dir="$gd" --work-tree="$MARU_DATA/projects" -c core.hooksPath=/dev/null -c commit.gpgsign=false -c tag.gpgsign=false "$@"
}
# design_commit <메시지> <tag/slug>: 그 문서의 현재 상태가 이력의 마지막 버전과 다르면 커밋한다. 실패해도 0.
design_commit() { _design_py commit "$2" "$1" >/dev/null 2>&1; return 0; }
# design_ensure <tag/slug>: 문서가 없으면 골격을 만들고 이력에 남긴다(designdoc.py ensure 가 커밋까지). 거부면 1.
design_ensure() { local r; r=$(_design_py ensure "$1" 2>/dev/null) || return 1; return 0; }
# design_skeletons_from <파일>: `태그|슬러그|제목` 줄마다 골격을 만든다(_projects_merge 가 새로 등록한 줄).
design_skeletons_from() {
  local f=$1 t s ti
  [ -f "$f" ] || return 0
  while IFS='|' read -r t s ti; do
    [ -n "$t" ] && [ -n "$s" ] && design_ensure "$t/$s"
  done < "$f"
  return 0
}
# maru project doc <tag/slug> [--show] / maru project docs
project_doc() {
  local key=${1-} rc
  case "$key" in ""|-*) T "사용법: maru project doc <태그/슬러그> [--show]" "Usage: maru project doc <tag/slug> [--show]" >&2; echo >&2; return 2 ;; esac
  design_ensure "$key" >/dev/null 2>&1
  _design_py doc "$@"; return $?
}
project_docs() { _design_py docs; }
# 회고 프롬프트에 넣을 문서 발췌(PROJECT_DOCS)를 stdout 으로, 쓸 수 있는 키 목록은 $2 파일에. 실패하면 `(없음)`.
design_prompt_docs() {
  _design_py prompt-docs "$1" "$2" 2>/dev/null || { : > "$2"; printf '(없음)\n'; }
}
# stage 의 design/<태그>__<슬러그>.md 를 검증해 설치한다(회고만; 새벽 정리는 부르지 않는다). apply_design_docs <stage/design 폴더> <쓸 수 있는 키 파일> <짧은 세션 id>
# 거부되면 기존 문서를 그대로 두고 한 줄만 로그. 설치 전에 현재 상태(사용자가 직접 고친 것 포함)를 먼저 이력에 남긴다. 한 번에 최대 3개. 항상 0.
apply_design_docs() {
  local dir=$1 keys=$2 short=$3 f n key res rc cnt=0
  [ -d "$dir" ] && [ ! -L "$dir" ] || return 0
  for f in "$dir"/*.md; do
    [ -e "$f" ] || [ -L "$f" ] || continue
    n=$(basename "$f" .md)
    case "$n" in *__*) key="${n%%__*}/${n#*__}" ;; *) declare -F log >/dev/null && log "[$short] 설계 문서 거부(파일 이름): $(printf '%s' "$n" | cut -c1-40 | tr -c 'A-Za-z0-9가-힣._-' '?')"; continue ;; esac
    cnt=$((cnt+1)); [ $cnt -le 3 ] || { declare -F log >/dev/null && log "[$short] 설계 문서 거부(한 실행에 3개까지)"; continue; }
    if ! grep -qxF -- "$key" "$keys" 2>/dev/null; then declare -F log >/dev/null && log "[$short] 설계 문서 $(printf '%s' "$key" | cut -c1-40 | tr -c 'A-Za-z0-9가-힣._/-' '?') 거부(이번 프롬프트에 없던 프로젝트)"; continue; fi
    design_commit "design: $key — $(T "수정 전 상태" "state before update")" "$key"
    res=$(_design_py install "$key" "$f" 2>/dev/null); rc=$?
    res=$(printf '%s' "$res" | head -n 1 | cut -c1-120 | tr -d '\000-\037')
    case $rc in
      0) design_commit "reflect: $short — design $key" "$key"; declare -F log >/dev/null && log "[$short] 설계 문서 갱신: $key${res:+ (버린 줄 ${res#dropped })}" ;;
      10) declare -F log >/dev/null && log "[$short] 설계 문서 변경 없음: $key${res:+ (버린 줄 ${res#dropped })}" ;;
      *) declare -F log >/dev/null && log "[$short] 설계 문서 거부($key): ${res:-검증 실패} — 기존 문서 유지" ;;
    esac
  done
  return 0
}

# 회고·정리 프롬프트에 넣을 "열린 프로젝트" 목록(`태그/슬러그 — 제목` 줄, 최대 50줄; 없으면 `(없음)`).
# data/project-state.json 에서 done·합쳐진 것은 뺀다(읽기만). 일지에 최근 기록이 있는 순으로 고르고, 기록 없는 것은 최근 등록순.
# 실패해도 `(없음)` 을 출력하고 0 을 반환한다. render_template 에는 반드시 다른 키보다 뒤에 넘긴다(값 안의 {{키}} 가 다시 치환되지 않게).
open_projects_text() {
  local out
  out=$(python3 -I - "$MARU_DATA/projects.txt" "$MARU_DATA/project-state.json" "$MEM/journal" "$_maru_lib" <<'PY' 2>/dev/null
import sys
sys.path.insert(0, sys.argv[4])
from textclean import open_project_lines
import os
rows = open_project_lines(sys.argv[1], sys.argv[2], sys.argv[3], 50)
try:   # 개인 칸: 회사 소속 프로젝트(원본은 그 회사 data)도 같은 목록에 넣는다. 회사 칸은 reads() 가 비어 자기 것만
    import spaces
    for r in spaces.reads():
        rows += [l for l in open_project_lines(os.path.join(r["data"], "projects.txt"), os.path.join(r["data"], "project-state.json"), os.path.join(r["mem"], "journal"), 50) if l not in rows]
except Exception:
    pass
print("\n".join(rows[:80]))
PY
  )
  [ -n "$out" ] && printf '%s\n' "$out" || printf '(없음)\n'
  return 0
}

# 회고·정리 프롬프트에 넣을 지금 할 일 목록(`태그[/슬러그]|중요도|제목|프롬프트` 줄, 완료 표시한 것은 뺌; 없으면 `(없음)`): current_todos_text [own]
# 이 목록이 없으면 모델이 무엇을 뺄지 몰라 할 일을 아예 안 쓰거나 남의 항목까지 지운다(todos.md R21). 개인 칸 회고에는 회사 목록도 넣고, own(새벽 정리)이면 자기 칸 것만 넣는다.
# @MX:ANCHOR [todo-current] 회고·새벽 정리 지시문에 넣을 지금 할 일 목록
# @MX:SPEC docs/specs/todos.md
current_todos_text() {
  local out
  out=$(python3 -I - "$MARU_DATA" "$_maru_lib" "$(date +%s)" "${1:-}" <<'PY' 2>/dev/null
import os, sys
data, libdir, now, own = sys.argv[1:5]
sys.path.insert(0, libdir)
from textclean import neutralize_body, looks_secret
from todo_cli import load_rows, hide_done
def rows(d):   # 마루 몫(todos-maru.txt)은 다섯째 칸 maru 를 붙여 함께 보인다(R23)
    f = lambda n: hide_done(load_rows(os.path.join(d, n)), os.path.join(d, "todo-done.txt"), int(now))
    return [x + ("",) for x in f("todos.txt")] + [x + ("|maru",) for x in f("todos-maru.txt")]
import rooms
items = [x for x in rows(data) if rooms.visible(data, rooms.row_key(x[0], x[4]))]   # 메모리를 따로 두는 프로젝트의 할 일은 그 프로젝트의 회고만 본다
if own != "own":
    try:
        import spaces
        for r in spaces.reads():   # 빼기 줄이 그 회사로 갈 태그만(소속을 못 정하는 태그의 빼기는 개인으로 가서 버려진다)
            items += [x for x in rows(r["data"]) if (spaces.owner(data, x[0]) or {}).get("data") == r["data"]]
    except Exception: pass
def clean(t): return neutralize_body(t).replace("{", "(").replace("}", ")")
for tag, imp, title, prompt, slug, share in items:
    line = "%s|%d|%s|%s%s" % (tag + ("/" + slug if slug else ""), imp, clean(title), clean(prompt), share)
    if not looks_secret(line): print(line)
PY
  )
  [ -n "$out" ] && printf '%s\n' "$out" || printf '(없음)\n'
  return 0
}

# 새벽 정리 프롬프트에 넣을 최근 7일의 설계 문서 결정(`태그/슬러그 D-n (날짜): 문장`, 새것 먼저 최대 40줄·줄마다 200자; 없으면 `(없음)`). 자기 칸 문서만 본다.
# 정한 일이 일지에 안 남아도 「~ 정하기」 할 일을 뺄 수 있게 하는 근거다(todos.md R21). 문서는 신뢰하지 않는 데이터로 읽는다(링크·256KB 초과는 건너뜀).
recent_decisions_text() {
  local out
  out=$(python3 -I - "$MARU_DATA/projects" "$_maru_lib" "$(date +%s)" <<'PY' 2>/dev/null
import datetime, os, re, stat, sys
root, libdir, now = sys.argv[1:4]
sys.path.insert(0, libdir)
from textclean import strip_bad, neutralize_body, looks_secret, valid_tag, split_project
import rooms
today = datetime.date.fromtimestamp(int(now)); rows = []
def isdir(p):
    try: return stat.S_ISDIR(os.lstat(p).st_mode)
    except OSError: return False
if not isdir(root): sys.exit(0)
for tag in sorted(os.listdir(root)):
    if not valid_tag(tag) or not isdir(os.path.join(root, tag)): continue
    for slug in sorted(os.listdir(os.path.join(root, tag))):
        key = tag + "/" + slug
        if not rooms.visible(os.path.dirname(root), key): continue
        if split_project(key) != (tag, slug) or not isdir(os.path.join(root, key)): continue
        p = os.path.join(root, key, "design.md")
        try:
            st = os.lstat(p)
            if not stat.S_ISREG(st.st_mode) or st.st_size > 262144: continue
            with open(p, encoding="utf-8") as f: lines = f.read().split("\n")
        except (OSError, UnicodeDecodeError): continue
        for l in lines:
            m = re.match(r"\s*[-*+]\s*D-(\d{1,4}) \((\d{4}-\d{2}-\d{2})\):\s*(.+)", strip_bad(l))
            if not m or looks_secret(l): continue
            try: d = datetime.date.fromisoformat(m[2])
            except ValueError: continue
            if not -1 <= (today - d).days <= 7: continue
            rows.append((d, int(m[1]), key, neutralize_body(m[3])[:200].replace("{", "(").replace("}", ")")))
rows.sort(key=lambda x: (x[0], x[1]), reverse=True)
print("\n".join("%s D-%d (%s): %s" % (k, n, d, t) for d, n, k, t in rows[:40]))
PY
  )
  [ -n "$out" ] && printf '%s\n' "$out" || printf '(없음)\n'
  return 0
}

# 회고·정리 프롬프트에 넣을 "최근 사용자가 완료/안 함으로 표시한 할 일"(`완료|안 함: 제목` 줄, 최대 30줄, 최근 것 먼저; 없으면 `(없음)`).
# data/todo-done.txt(앱 소유, 신뢰하지 않음)를 textclean.read_todo_done 로 검증해 읽는다. 값 안의 {{키}} 가 치환되지 않도록 중괄호는 괄호로 바꾼다. 항상 0.
recent_marks_text() {
  local out
  out=$(python3 -I - "$MARU_DATA/todo-done.txt" "$_maru_lib" "$(date +%s)" <<'PY' 2>/dev/null
import sys
sys.path.insert(0, sys.argv[2])
from textclean import read_todo_done
import os, rooms
rows = [r for r in read_todo_done(sys.argv[1], int(sys.argv[3]))[::-1] if rooms.visible(os.path.dirname(sys.argv[1]), rooms.row_key(r[2], r[3]))][:30]
print("\n".join(("완료: " if r[1] == "done" else "안 함: ") + r[4].replace("{", "(").replace("}", ")") for r in rows))
PY
  )
  [ -n "$out" ] && printf '%s\n' "$out" || printf '(없음)\n'
  return 0
}

# 사용자가 표시한 완료/안 함(data/todo-done.txt, 최근 7일, 파일에 남아 있는 줄만)을 일지에 한 번씩만 덧붙인다: apply_todo_marks
# done -> `[한 일] (5) @태그[/슬러그] 제목 (사용자가 완료 표시)`, skip -> `[결정] (4) @태그[/슬러그] 제목 — 하지 않기로 함`. 라벨은 고정 `사용자 표시`.
# 검증·슬러그 처리는 apply_journal 을 그대로 탄다(한 번에 최대 8줄, 나머지는 다음에). 이미 옮긴 표시는 $STATE/todo-done.seen
# (줄마다 `epoch 해시16`, 해시 = sha256(epoch|종류|제목 키), 최대 400줄)으로 가린다. apply_journal 이 성공해야 seen 에 적는다.
# 호출 쪽이 기억 쓰기 잠금을 쥔 상태에서 성공 경로에서만 부른다(reflect.sh·dream.sh). 일지에 덧붙였으면 0, 아니면 1.
apply_todo_marks() {
  local f=$MARU_DATA/todo-done.txt tmp n
  [ -e "$f" ] || [ -L "$f" ] || return 1
  mkdir -p "$STATE" 2>/dev/null || return 1
  tmp=$(mktemp "$STATE/.marks.XXXXXX" 2>/dev/null) || return 1
  n=$(python3 -I - collect "$f" "$tmp" "$STATE/todo-done.seen" "$_maru_lib" "$(date +%s)" <<'PY' 2>/dev/null
import hashlib, os, sys
_, f, tmp, seenpath, libdir, nowstr = sys.argv[1:7]
sys.path.insert(0, libdir)
from textclean import read_todo_done
import rooms
def h(m): return hashlib.sha256(("%d|%s|%s" % (m[0], m[1], m[5])).encode("utf-8")).hexdigest()[:16]
seen = set()
try:
    for l in open(seenpath, encoding="utf-8", errors="replace").read().split("\n")[-400:]:   # 깨진 바이트가 있어도 죽지 않는다(죽으면 일지 반영이 영원히 멈춘다)
        p = l.split(" ")
        if len(p) == 2: seen.add(p[1])
except OSError: pass
lines, ids = [], []
for m in read_todo_done(f, int(nowstr)):
    tag = m[2] + ("/" + m[3] if m[3] else "")
    if h(m) in seen or not rooms.visible(os.path.dirname(f), tag): continue   # 남의 것은 그 프로젝트의 회고가 자기 일지에 적는다
    lines.append("done|5|%s|%s (사용자가 완료 표시)" % (tag, m[4]) if m[1] == "done" else "decision|4|%s|%s — 하지 않기로 함" % (tag, m[4]))
    ids.append("%d %s" % (m[0], h(m)))
    if len(lines) >= 8: break
if lines:
    with open(tmp, "w", encoding="utf-8") as o: o.write("\n".join(lines) + "\n")
    with open(tmp + ".ids", "w", encoding="utf-8") as o: o.write("\n".join(ids) + "\n")
print(len(lines))
PY
  )
  if [ "${n:-0}" -gt 0 ] 2>/dev/null && apply_journal "$tmp" todo "사용자 표시"; then
    python3 -I - "$tmp.ids" "$STATE/todo-done.seen" <<'PY' 2>/dev/null
import os, sys
new = [l for l in open(sys.argv[1], encoding="utf-8").read().split("\n") if l]
old = []
try: old = [l for l in open(sys.argv[2], encoding="utf-8", errors="replace").read().split("\n") if l]
except OSError: pass
tmp = sys.argv[2] + ".tmp"
with open(tmp, "w", encoding="utf-8") as o: o.write("\n".join((old + new)[-400:]) + "\n")
os.replace(tmp, sys.argv[2])
PY
    rm -f "$tmp" "$tmp.ids"; return 0
  fi
  rm -f "$tmp" "$tmp.ids"; return 1
}

# ---- 일지(journal): apply_journal <stage의 journal.txt> <세션 id 앞 8자> <프로젝트 라벨(없으면 빈 문자열)>
# 모델이 쓴 `<kind>|<중요도>|<태그>|<문장>` 줄(kind=done|decision|todo, 중요도 1~10, 태그 1~12자 [0-9A-Za-z가-힣-], 없으면 빈 칸 — 정확히 4칸, 문장 160자 이하; 날짜 파일에는 `@태그 ` 접두로 기록)을 검증해 $MEM/journal/YYYY-MM-DD.md
# 태그 칸은 `태그/슬러그` 로 프로젝트를 가리킬 수 있다(슬러그 [0-9a-z가-힣-]{1,24}). 슬러그가 틀리거나 data/projects.txt 에 없으면 줄은 두고 슬러그만 뗀다(`@태그/슬러그 문장`).
# 에 블록으로 덧붙인다(헤더는 셸이 쓴다). 검증: 일반 파일(심볼릭 링크 거부)·32KB 이하·UTF-8 / 제어·서식·보이지 않는 문자는 제거
# (textclean.py, apply_suggestions 와 공용) / 문장은 neutralize_body 로 무해화(백틱 제거, < > [ ] 치환, 앞쪽 # 제거) /
# 형식에 안 맞는 줄·비밀값처럼 보이는 줄(sk-…, 16진수 32자+, base64 40자+)·중복 줄은 버림 / 앞에서 8줄까지.
# journal 이 심볼릭 링크이거나 일반 폴더가 아니면 거부. 임시 파일에 쓰고 rename 하므로 읽는 쪽은 반쪽 블록을 보지 않는다.
# 호출 쪽이 기억 쓰기 잠금을 쥔 상태에서, 기억 트랜잭션이 성공으로 끝난 뒤에만 부른다(reflect.sh). 덧붙였으면 0, 아니면 1(로그만 남김).
# @MX:ANCHOR [mem-apply-journal] 일지 줄 검증·무해화·날짜 파일에 덧붙임
# @MX:SPEC docs/specs/memory-loop.md
# @MX:WARN 무해화 규칙을 줄이지 않는다
# @MX:REASON 모델이 쓴 글이 다음 세션의 컨텍스트로 들어가는 경로라, 줄이면 지시문 주입 통로가 된다
apply_journal() {
  local src=$1 sid8=$2 label=${3:-} res rc d held=""
  [ -e "$src" ] || [ -L "$src" ] || return 1     # 파일이 없으면 모델이 쓸 게 없다고 판단한 것
  # 회사 일지에 쓰기 전에 그 회사 잠금을 잡는다(회사 회고·정리와 같은 날짜 파일을 동시에 고치지 않게). 못 잡은 회사의 몫은 개인 일지에 두고 새벽 정리의 옮기기가 보낸다
  while IFS= read -r d; do
    case "$d" in /*) ;; *) continue ;; esac
    [ "$d/state/lock.d" = "$STATE/lock.d" ] && continue
    mkdir -p "$d/state" 2>/dev/null && acquire_lock "$d/state/lock.d" 6 && held="$held$d"$'\n'
  done < <(python3 -I "$_maru_lib/spaces.py" data-dirs 2>/dev/null)
  res=$(MARU_JOURNAL_LOCKED="$held" python3 -I - "$src" "$MEM" "$(date +%F)" "$(date +%H:%M)" "$sid8" "$label" "$_maru_lib" "$MARU_DATA/projects.txt" <<'PY' 2>&1
import datetime, os, re, stat, sys, tempfile
src, mem, day, hhmm, sid8, label, libdir, regpath = sys.argv[1:9]
# 밀린 세션을 나중에 회고해도 대화한 날의 일지에 적는다(R6). 보관 기한(14일) 안의 지난 날짜일 때만 바꾸고, 아니면 지금 날짜를 쓴다
_at = os.environ.get("MARU_SESSION_AT", "")
if re.fullmatch("[0-9]{9,11}", _at):
    _d = datetime.datetime.fromtimestamp(int(_at))
    if 0 < (datetime.date.fromisoformat(day) - _d.date()).days < 14: day, hhmm = _d.strftime("%Y-%m-%d"), _d.strftime("%H:%M")
sys.path.insert(0, libdir)
from textclean import strip_bad, neutralize_body, looks_secret, valid_tag, split_project, read_projects
MAX_BYTES, MAX_LINES, MAX_CHARS = 32768, 8, 160
registry = {(t, s) for t, s, _ in read_projects(regpath)}   # 등록된 프로젝트만 참조할 수 있다
# 개인 칸(MARU_SPACE=me)이면 읽을 수 있는 회사의 프로젝트도 참조할 수 있고, 회사 소속 줄은 그 회사 일지에도 쓴다. 회사 칸에서는 reads() 가 빈 목록이라 자기 MEM 에만 쓴다.
try:
    import spaces
    co_reads = spaces.reads()
except Exception:
    co_reads = []
co_reg = {}
for _r in co_reads:
    co_reg[_r["slug"]] = {(t, s) for t, s, _ in read_projects(os.path.join(_r["data"], "projects.txt"))}
    registry |= co_reg[_r["slug"]]
KINDS = {"done": "한 일", "decision": "결정", "todo": "남은 일"}
# 정확히 4칸 kind|중요도|태그|문장. 태그 칸은 비어도 되지만(태그 없음) 비어 있지 않은데 태그 형식이 틀리면 줄을 버린다(슬러그만 틀리면 슬러그만 뗀다).
LINE = re.compile(r"^(done|decision|todo)[ ]*\|[ ]*([0-9]{1,2})[ ]*\|[ ]*([^|]*?)[ ]*\|[ ]*(.+?)[ ]*$")
try:
    st = os.lstat(src)
    if not stat.S_ISREG(st.st_mode): print("거부: 일반 파일 아님(심볼릭 링크 등)"); sys.exit(1)
    if st.st_size > MAX_BYTES: print("거부: 크기 초과(%d바이트)" % st.st_size); sys.exit(1)
    with open(src, "rb") as f: raw = f.read(MAX_BYTES + 1)
    text = raw.decode("utf-8")
except (OSError, UnicodeDecodeError) as e:
    print("거부: 읽기 실패(%s)" % type(e).__name__); sys.exit(1)
out, seen, dropped = [], set(), 0
for line in text.split("\n"):
    line = strip_bad(line.rstrip("\r")).strip(" ")
    if not line: continue
    m = LINE.match(line)
    if not m: dropped += 1; continue
    kind, imp, tfield, body = m.group(1), int(m.group(2)), m.group(3), m.group(4)
    tag, slug = split_project(tfield) if tfield else ("", None)
    if tfield and not valid_tag(tag): dropped += 1; continue   # 태그 칸이 비어 있지 않은데 태그 형식이 틀리면(`/슬러그` 만 있는 경우 포함) 줄을 버린다
    if slug and (tag, slug) not in registry: slug = None
    if slug: tag = tag + "/" + slug
    if len(body) > MAX_CHARS or looks_secret(body): dropped += 1; continue   # 원문 기준: 길이·비밀값 모양
    body = neutralize_body(body)   # 백틱 제거, < > [ ] 치환, 앞쪽 # 제거(읽을 때도 같은 함수)
    if not 1 <= imp <= 10 or not body or len(body) > MAX_CHARS:
        dropped += 1; continue
    key = (kind, body)
    if key in seen: continue
    seen.add(key); out.append((kind, imp, tag, body))
if not out: print("거부: 유효한 줄 없음(버린 줄 %d)" % dropped); sys.exit(1)
over = max(0, len(out) - MAX_LINES)
out = out[:MAX_LINES]
out.sort(key=lambda t: list(KINDS).index(t[0]))   # 안정 정렬: 한 일 → 결정 → 남은 일
lab = re.sub(r"[^0-9A-Za-z가-힣._-]+", "-", label).strip("-._")[:24]
header = "## %s %s(%s)" % (hhmm, lab + " " if lab else "", sid8)
def put_block(mem_dir, rows):
    """mem_dir/journal/<day>.md 에 블록 하나를 덧붙인다(임시 파일 + rename). 거부 사유 문자열 또는 None."""
    block = header + "\n" + "".join("- [%s] (%d) %s%s\n" % (KINDS[k], i, "@" + t + " " if t else "", b) for k, i, t, b in rows)
    jd = os.path.join(mem_dir, "journal")
    try:
        if os.path.islink(jd) or (os.path.lexists(jd) and not os.path.isdir(jd)):
            return "journal 이 심볼릭 링크이거나 폴더가 아님"
        os.makedirs(jd, mode=0o700, exist_ok=True)
        os.chmod(jd, 0o700)
        dst = os.path.join(jd, day + ".md")
        if os.path.lexists(dst):
            dst_st = os.lstat(dst)
            if not stat.S_ISREG(dst_st.st_mode): return "날짜 파일이 일반 파일 아님"
            with open(dst, "rb") as f: old = f.read()
            if not old.endswith(b"\n"): old += b"\n"
        else:
            old = ("# %s 일지\n" % day).encode("utf-8")
        fd, tmp = tempfile.mkstemp(prefix=".tmp.", dir=jd)
        try:
            with os.fdopen(fd, "wb") as f:
                f.write(old + b"\n" + block.encode("utf-8")); f.flush(); os.fsync(f.fileno())
            os.chmod(tmp, 0o600)
            os.replace(tmp, dst)
        except BaseException:
            if os.path.exists(tmp): os.unlink(tmp)
            raise
    except OSError as e:
        return "쓰기 실패(%s)" % type(e).__name__
    return None
# 회사 소속 줄(spaces.owner: 태그가 한 회사의 projects.txt 에만 있고 개인에는 없음)은 그 회사 일지가 원본이라 그쪽에만 쓴다. 판정 못 하면 개인에만.
# 회사 일지에 못 쓰면(폴더 문제) 잃지 않게 개인 일지에 남긴다.
co_n = 0
by_slug, mine = {}, []
own_data = os.path.dirname(regpath)
locked = set(l for l in os.environ.get("MARU_JOURNAL_LOCKED", "").split("\n") if l)
for row in out:
    hit = None
    if co_reads and row[2]:
        try: hit = spaces.owner(own_data, row[2])
        except Exception: hit = None
        if hit and hit["data"] not in locked: hit = None   # 잠금을 못 잡은 회사: 개인에 둔다
    if hit: by_slug.setdefault(hit["slug"], (hit, []))[1].append(row)
    else: mine.append(row)
for slug, (r, rows) in by_slug.items():
    if put_block(r["mem"], rows) is None: co_n += len(rows)
    else: mine.extend(rows)
if mine:
    why = put_block(mem, mine)
    if why: print("거부: " + why); sys.exit(1)
print("ok %d줄 → journal/%s.md(버린 줄 %d, 상한 초과 %d%s)" % (len(mine), day, dropped, over, ", 회사 일지 %d줄" % co_n if co_n else ""))
PY
  ); rc=$?
  while IFS= read -r d; do [ -n "$d" ] && rm -rf "$d/state/lock.d"; done <<< "$held"
  # 지난 날짜에 적었으면 표지를 남긴다: 새벽 정리는 머리 시각으로 새 일지를 세므로 이 표지가 없으면 놓친다(dream.sh)
  [ "$rc" = 0 ] && case "$res" in *"journal/$(date +%F).md"*) ;; *) : > "$STATE/journal.late" 2>/dev/null ;; esac
  declare -F log >/dev/null && log "일지: ${res:-반영 실패}"
  return $((rc != 0))
}

# ---- 일지 보관: archive_journal [일수=14]
# journal/ 최상위의 날짜 파일(YYYY-MM-DD.md) 중 오늘보다 일수를 넘게 오래된 것을 journal/archive/ 로 옮긴다(삭제 없음).
# 심볼릭 링크·일반 파일이 아닌 것은 건드리지 않고, journal 이나 archive 가 링크/폴더가 아니면 거부한다. 폴더 700·파일 600.
# 호출 쪽이 기억 쓰기 잠금을 쥔 상태에서, 모델 실행의 journal 변조 검사가 끝난 뒤에만 부른다(dream.sh). 항상 0.
archive_journal() {
  local res
  res=$(python3 -I - "$MEM/journal" "${1:-14}" <<'PY' 2>&1
import datetime, os, re, stat, sys
jd, days = sys.argv[1], int(sys.argv[2])
if not os.path.lexists(jd): sys.exit(0)
if os.path.islink(jd) or not os.path.isdir(jd): print("거부: journal 이 심볼릭 링크이거나 폴더가 아님"); sys.exit(0)
today = datetime.date.today(); ad = os.path.join(jd, "archive"); moved = refused = 0
for n in sorted(os.listdir(jd)):
    m = re.fullmatch(r"([0-9]{4}-[0-9]{2}-[0-9]{2})\.md", n)
    if not m: continue
    try: d = datetime.date.fromisoformat(m.group(1))
    except ValueError: continue
    if (today - d).days <= days: continue
    p = os.path.join(jd, n)
    try:
        if not stat.S_ISREG(os.lstat(p).st_mode): refused += 1; continue   # 심볼릭 링크 등
        if os.path.islink(ad) or (os.path.lexists(ad) and not os.path.isdir(ad)): print("거부: archive 가 심볼릭 링크이거나 폴더가 아님"); break
        os.makedirs(ad, mode=0o700, exist_ok=True)
        if not stat.S_ISDIR(os.lstat(ad).st_mode): print("거부: archive 가 폴더가 아님"); break
        os.chmod(ad, 0o700)
        dst, k = os.path.join(ad, n), 1
        while os.path.lexists(dst):   # 이름이 겹치면 숫자 접미사(YYYY-MM-DD.1.md …)를 붙인다. 덮어쓰지도, 원본을 남겨 두지도 않는다
            k += 1; dst = os.path.join(ad, "%s.%d.md" % (n[:-3], k - 1))
        os.rename(p, dst)
        if stat.S_ISREG(os.lstat(dst).st_mode): os.chmod(dst, 0o600)   # 링크를 따라가 chmod 하지 않는다
        moved += 1
    except OSError as e:
        refused += 1
print("보관 %d개 이동(거부·건너뜀 %d)" % (moved, refused) if moved or refused else "")
PY
  )
  [ -z "$res" ] || { declare -F log >/dev/null && log "일지 보관: $res"; }
  return 0
}

# ---- 하루 회고(diary): 일지 날짜 파일을 바탕으로 하루치 짧은 글을 `$MEM/diary/YYYY-MM-DD.md` 로 둔다.
# diary_days_text: 이번 실행에서 모델에게 맡길 날짜를 한 줄에 하나(YYYY-MM-DD)씩 stdout 으로(없으면 빈 출력). 모델이 아니라 셸이 고른다.
# 조건: journal/ 최상위 날짜 파일(일반 파일·심볼릭 링크 아님·256KB 이하) 중 오늘을 뺀 최근 7일 안이고, 유효한 항목 줄
# (`- [한 일|결정|남은 일] (1~10) …`)이 하나 이상 있고, diary/<날짜>.md 가 아직 없는 것. 최신 날짜부터 최대 2개. 항상 0.
diary_days_text() {
  python3 -I - "$MEM" "$_maru_lib" <<'PY' 2>/dev/null
import datetime, os, re, stat, sys
mem = sys.argv[1]
sys.path.insert(0, sys.argv[2])
from textclean import strip_bad
jd, dd = os.path.join(mem, "journal"), os.path.join(mem, "diary")
ITEM = re.compile(r"^- \[(?:한 일|결정|남은 일)\] \((?:10|[1-9])\) \S")
NAME = re.compile(r"([0-9]{4}-[0-9]{2}-[0-9]{2})\.md")
today = datetime.date.today()
try:
    if os.path.islink(jd) or not os.path.isdir(jd): sys.exit(0)
    names = os.listdir(jd)
except OSError:
    sys.exit(0)
found = []
for n in names:
    m = NAME.fullmatch(n)
    if not m: continue
    try: d = datetime.date.fromisoformat(m.group(1))
    except ValueError: continue
    if not 1 <= (today - d).days <= 7: continue
    if os.path.lexists(os.path.join(dd, n)): continue
    p = os.path.join(jd, n)
    try:
        st = os.lstat(p)
        if not stat.S_ISREG(st.st_mode) or st.st_size > 262144: continue
        with open(p, "rb") as f: text = f.read(262145).decode("utf-8")
    except (OSError, UnicodeDecodeError):
        continue
    if any(ITEM.match(strip_bad(l.rstrip("\r"))) for l in text.split("\n")): found.append(m.group(1))
for d in sorted(found, reverse=True)[:2]: print(d)
PY
  return 0
}

# apply_diary <stage의 diary 폴더> <이번에 맡긴 날짜 목록(줄바꿈 구분)>
# 모델이 쓴 `<날짜>.txt`(1줄 제목, 빈 줄, 본문)를 검증해 $MEM/diary/<날짜>.md(`# 제목` + 빈 줄 + 문단들)로 설치한다. 앱이 이 형식을 읽는다.
# 받는 조건: 이름이 이번에 맡긴 날짜 / 일반 파일(링크 거부)·4KB 이하·UTF-8 / 비밀값처럼 보이는 줄이 없음(있으면 파일 전체 거부) /
# 줄마다 제어문자 제거 + neutralize_body(백틱 제거, < > [ ] 치환, 앞쪽 # @ 제거) 뒤 제목(첫 비어 있지 않은 줄, 60자)이 비어 있지 않고 본문이 20자 이상(1500자까지).
# 이미 있는 diary/<날짜>.md 는 덮어쓰지 않는다. diary 가 링크이거나 폴더가 아니면 모두 거부. 임시 파일을 만든 뒤 link 로 놓아 읽는 쪽이 반쪽 파일을 보지 않는다.
# 이유는 한 줄씩 로그에 남긴다. 거부·없음이 실행을 실패시키지 않는다(항상 0). 호출 쪽이 기억 쓰기 잠금을 쥔 상태에서, 모델의 diary/ 변조 검사가 끝난 뒤에만 부른다(dream.sh).
# @MX:ANCHOR [mem-apply-diary] 하루 회고 파일 검증·설치(날짜 선택은 diary_days_text)
# @MX:SPEC docs/specs/memory-loop.md
apply_diary() {
  local sdir=$1 offered=${2:-} line res
  [ -n "${offered//[[:space:]]/}" ] || return 0
  [ -e "$sdir" ] || [ -L "$sdir" ] || return 0
  res=$(python3 -I - "$sdir" "$MEM" "$_maru_lib" "$offered" <<'PY' 2>&1
import os, re, stat, sys, tempfile
sdir, mem, libdir, offered = sys.argv[1:5]
sys.path.insert(0, libdir)
from textclean import strip_bad, neutralize_body, looks_secret
MAX_BYTES, TITLE_MAX, BODY_MIN, BODY_MAX = 4096, 60, 20, 1500
days = {d for d in offered.split() if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", d)}
def clean(line): return neutralize_body(strip_bad(line.replace("\t", " ").rstrip("\r")))
try:
    if os.path.islink(sdir) or not os.path.isdir(sdir): print("거부: stage diary 가 링크이거나 폴더가 아님"); sys.exit(0)
    names = sorted(os.listdir(sdir))
except OSError as e:
    print("거부: stage diary 읽기 실패(%s)" % type(e).__name__); sys.exit(0)
dd = os.path.join(mem, "diary")
dd_ok = None
for n in names:
    m = re.fullmatch(r"([0-9]{4}-[0-9]{2}-[0-9]{2})\.txt", n)
    if not m: print("거부(이름 형식): %s" % re.sub(r"[^0-9A-Za-z._-]", "?", n)[:40]); continue
    day = m.group(1)
    if day not in days: print("거부(이번에 맡기지 않은 날짜): %s" % day); continue
    p = os.path.join(sdir, n)
    try:
        st = os.lstat(p)
        if not stat.S_ISREG(st.st_mode): print("거부(일반 파일 아님/링크): %s" % day); continue
        if st.st_size > MAX_BYTES: print("거부(크기 초과 %d바이트): %s" % (st.st_size, day)); continue
        with open(p, "rb") as f: text = f.read(MAX_BYTES + 1).decode("utf-8")
    except (OSError, UnicodeDecodeError) as e:
        print("거부(읽기 실패 %s): %s" % (type(e).__name__, day)); continue
    if any(looks_secret(strip_bad(l)) for l in text.split("\n")): print("거부(비밀값처럼 보임): %s" % day); continue
    first = next((l for l in text.split("\n") if l.strip()), "")
    if re.fullmatch(r"[#\s]+", first): print("거부(첫 줄이 # 뿐이라 제목이 없음): %s" % day); continue   # 본문 첫 줄이 제목으로 올라가는 것 방지
    paras, cur, title = [], [], None
    for raw in text.split("\n"):
        c = clean(raw)
        if title is None:
            if c: title = c[:TITLE_MAX].strip()
            continue
        if c: cur.append(c)
        elif cur: paras.append(" ".join(cur)); cur = []
    if cur: paras.append(" ".join(cur))
    body = "\n\n".join(paras)[:BODY_MAX].rstrip()
    if not title: print("거부(제목 없음): %s" % day); continue
    if len(body) < BODY_MIN: print("거부(본문 %d자 < %d): %s" % (len(body), BODY_MIN, day)); continue
    try:
        if dd_ok is None:
            if os.path.islink(dd) or (os.path.lexists(dd) and not os.path.isdir(dd)): dd_ok = False
            else: os.makedirs(dd, mode=0o700, exist_ok=True); os.chmod(dd, 0o700); dd_ok = True
        if not dd_ok: print("거부(diary 가 링크이거나 폴더가 아님): %s" % day); continue
        dst = os.path.join(dd, day + ".md")
        if os.path.lexists(dst): print("건너뜀(이미 있음): %s" % day); continue
        fd, tmp = tempfile.mkstemp(prefix=".tmp.", dir=dd)
        try:
            with os.fdopen(fd, "wb") as f:
                f.write(("# %s\n\n%s\n" % (title, body)).encode("utf-8")); f.flush(); os.fsync(f.fileno())
            os.chmod(tmp, 0o600)
            os.link(tmp, dst)   # 이미 있으면 실패 — 덮어쓰지 않는다
        finally:
            if os.path.lexists(tmp): os.unlink(tmp)
        print("ok 설치: diary/%s.md(제목 %d자, 본문 %d자)" % (day, len(title), len(body)))
    except FileExistsError:
        print("건너뜀(이미 있음): %s" % day)
    except OSError as e:
        print("거부(쓰기 실패 %s): %s" % (type(e).__name__, day))
PY
  )
  while IFS= read -r line; do
    [ -n "$line" ] && declare -F log >/dev/null && log "하루 회고: $line"
  done <<< "$res"
  return 0
}

# 프롬프트 템플릿의 {{키}} 를 값으로 치환(경로에 어떤 문자가 있어도 안전): render_template <파일> 키=값...
render_template() {
  python3 -I -c '
import sys
t = open(sys.argv[1], encoding="utf-8").read()
for kv in sys.argv[2:]:
    k, v = kv.split("=", 1); t = t.replace("{{" + k + "}}", v)
sys.stdout.write(t)' "$@"
}

# 이 맥 시간대의 오늘(YYYY-MM-DD)에 N일을 더한 날짜: local_date_plus [N]. 프롬프트의 {{TODAY}}·{{DUE30}}·{{DUE90}} 에 쓴다.
# python3 가 없으면 GNU/BSD date 로 계산하고, 그것도 안 되면 오늘로 대신하지 않고 실패(1)한다.
local_date_plus() {
  local n=${1:-0} t r; t=$(date +%F)
  case $n in ''|*[!0-9]*) return 1;; esac
  if r=$(python3 -I -c 'import datetime,sys;print(datetime.date.fromisoformat(sys.argv[1])+datetime.timedelta(days=int(sys.argv[2])))' "$t" "$n" 2>/dev/null) && [ -n "$r" ]; then printf '%s\n' "$r"; return 0; fi
  if [ "$n" = 0 ]; then printf '%s\n' "$t"; return 0; fi
  r=$(date -d "$t +$n day" +%F 2>/dev/null) || r=$(date -j -v+"$n"d -f %F "$t" +%F 2>/dev/null) || return 1
  [ -n "$r" ] || return 1
  printf '%s\n' "$r"
}

# 스킬 읽기용 복사본: 실제 디렉터리이고 realpath 가 스킬 폴더 안이며 SKILL.md 가 일반 파일인 것만 복사한다.
# 모델에겐 이 복사본만 읽게 하므로 스킬 폴더 안 심볼릭 링크로 밖을 읽는 우회가 불가능하다.
build_skills_view() {
  rm -rf "$SKILLS_VIEW"; mkdir -p "$SKILLS_VIEW"
  python3 -I - "$SKILLS" "$SKILLS_VIEW" <<'PY'
import os, shutil, sys
root, out = os.path.realpath(sys.argv[1]), sys.argv[2]
if os.path.isdir(root):
    for n in sorted(os.listdir(root)):
        d = os.path.join(root, n); f = os.path.join(d, "SKILL.md")
        if os.path.islink(d) or not os.path.isdir(d) or not os.path.realpath(d).startswith(root + os.sep): continue
        if os.path.islink(f) or not os.path.isfile(f): continue
        os.makedirs(os.path.join(out, n)); shutil.copyfile(f, os.path.join(out, n, "SKILL.md"))
PY
}

# 가장 최근 hist 커밋의 짧은 해시(7자). 못 구하면 빈 출력. 로그 줄 `커밋 완료 hash=<7자>` 용.
hist_head7() { hist_git rev-parse --short=7 HEAD 2>/dev/null | head -1 | tr -cd '0-9a-f'; }

# 변경 이력(기억 폴더만 추적하는 별도 git). scripts/hist 는 읽기 전용 명령만 열어 주고, 쓰기는 이 함수로만 한다.
# git-dir: $MARU_DATA/history.git, work-tree: Claude 설정 폴더. 허용 목록(info/exclude)은 매번 재생성한다.
# 스킬 제안 폴더는 maru 저장소 안(중첩 .git)이라 추적할 수 없다.
# @MX:ANCHOR [mem-hist-git] 이력 저장소 초기화·허용 목록 재생성·git 실행
# @MX:SPEC docs/specs/memory-loop.md
hist_git() {
  local gd="$MARU_DATA/history.git" wt="$CLAUDE_DIR"
  if [ -n "${MARU_ROOM:-}" ]; then wt=${MEM%/memory}; gd=$wt/history.git; fi   # 따로 두는 메모리는 이력도 따로 둔다
  if [ ! -d "$gd" ]; then
    mkdir -p "$MARU_DATA" && git init -q --bare "$gd" && git --git-dir="$gd" symbolic-ref HEAD refs/heads/main
    git --git-dir="$gd" config user.name maru; git --git-dir="$gd" config user.email maru@localhost
  fi
  python3 -I - "$wt" "$gd/info/exclude" "$MEM" <<'PY'
import os, sys
wt, out = os.path.realpath(sys.argv[1]), sys.argv[2]
lines, seen = ["# 자동 생성(hist). 허용 목록 방식: 아래 경로만 추적", "/*"], set()
for p in sys.argv[3:]:
    rel = os.path.relpath(os.path.realpath(p), wt)
    if rel.startswith(".."): continue  # work-tree 밖 경로는 추적하지 않는다
    parts = rel.split(os.sep)
    for i in range(len(parts)):
        cur = "/" + "/".join(parts[:i + 1])
        if i < len(parts) - 1:
            for x in (f"!{cur}/", f"{cur}/*"):
                if x not in seen: seen.add(x); lines.append(x)
        else:
            lines.append(f"!{cur}/")
lines.append(".DS_Store")
os.makedirs(os.path.dirname(out), exist_ok=True)
new = "\n".join(lines) + "\n"
if not os.path.exists(out) or open(out).read() != new:
    open(out, "w").write(new)
PY
  git --git-dir="$gd" --work-tree="$wt" "$@"
}
# 이력 저장: hist_commit <메시지> <경로…>. 0=커밋함, 2=바뀐 것 없음, 1=실패(로그 한 줄 + 상태가 바뀔 때 한 번 알림. 다음에 성공하면 풀린다).
# 실패를 「변경 없음」으로 적지 않는다. 강제 종료가 남긴 git 잠금(index.lock 등)은 10분이 지났을 때만 치운다. 기억 파일은 건드리지 않는다.
hist_commit() {
  local msg=$1 out rc p ign keep=() lk; shift
  for lk in refs/heads/main.lock HEAD.lock index.lock; do   # 마지막이 index.lock: 아래에서 다시 본다
    if [ -n "${MARU_ROOM:-}" ]; then lk=${MEM%/memory}/history.git/$lk; else lk=$MARU_DATA/history.git/$lk; fi
    if [ -f "$lk" ] && [ -n "$(find "$lk" -mmin +10 2>/dev/null)" ]; then rm -f "$lk"; declare -F log >/dev/null && log "이력 저장소의 오래된 잠금을 치움: ${lk##*/}"; fi
  done
  out=$(hist_git add -A -- "$@" 2>&1); rc=$?
  if [ $rc -ne 0 ] && [ ! -e "$lk" ]; then   # 추적하지 않는 파일(.DS_Store 등)이나 생겼다 사라진 경로가 섞이면 add 가 통째로 실패로 끝난다: 그것만 빼고 다시 한다
    ign=$(hist_git -c core.quotePath=false check-ignore -- "$@" 2>/dev/null)
    for p in "$@"; do
      printf '%s\n' "$ign" | grep -qxF -- "$p" && continue
      [ -e "$p" ] || hist_git ls-files --error-unmatch -- "$p" >/dev/null 2>&1 || continue
      keep+=("$p")
    done
    [ ${#keep[@]} -gt 0 ] || return 2
    if [ ${#keep[@]} -lt $# ]; then set -- "${keep[@]}"; out=$(hist_git add -A -- "$@" 2>&1); rc=$?; fi
  fi
  if [ $rc -eq 0 ]; then
    out=$(hist_git diff --cached --quiet -- "$@" 2>&1); rc=$?
    if [ $rc -eq 0 ]; then notify_clear hist.memory; return 2; fi
    if [ $rc -eq 1 ] && out=$(hist_git commit -q -m "$msg" -- "$@" 2>&1); then notify_clear hist.memory; return 0; fi
  fi
  out=$(printf '%s' "$out" | tr '\n\t' '  ' | cut -c1-200)
  declare -F log >/dev/null && log "이력 커밋 오류: ${out:-까닭 모름}"
  case "${LOG:-}" in */reflect.log|*/dream.log) ;; *) return 1 ;; esac   # 앱은 회고·정리 로그만 읽는다. 다른 곳에서 표지를 남기면 회고가 알릴 기회를 잃는다
  notify_state hist.memory failed "이력 저장 실패: ${out:-까닭 모름}" \
    "$(T "기억의 변경 이력을 저장하지 못했습니다. 기억은 그대로 있습니다. 마루에게 「기억 이력이 왜 저장되지 않는지 확인해 줘」라고 말하세요." "Could not save the memory history. Your memories are intact. Ask Maru to check why the memory history is not being saved.")"
  return 1
}
# 모델을 부르기 직전(txn_begin 앞): 아직 이력에 없는 기억(대화 세션이 직접 쓴 것)을 먼저 저장한다. 되돌림이 이것을 지워도 이력에서 찾을 수 있다. 항상 0.
hist_save_before() { hist_commit "pre: $1 전 상태" "$MEM"; return 0; }

# ============ 환경 해석(파일 맨 끝, source 시 1회 실행) ========================
# 1) python3/git 를 실제로 실행해 본다(출력은 버리고 종료 코드만). Xcode 라이선스 미동의 등으로 /usr/bin 셔임이
#    실패하면 후보 디렉터리에서 동작하는 것을 찾아 그 디렉터리를 PATH 앞에 둔다(자식 프로세스도 같이 쓴다).
# 2) 기억 폴더 MEM 을 $PROJECTS/<slug>/memory 로 계산하고 검증한다. 하나라도 이상하면 진행하지 않는다.
MARU_TOOL_DIRS=${MARU_TOOL_DIRS-/Library/Developer/CommandLineTools/usr/bin:/opt/homebrew/bin:/usr/local/bin}
MARU_ENV_ERR=""
MARU_PY_FALLBACK=""; MARU_PY_WHY=""; MARU_GIT_FALLBACK=""; MARU_GIT_WHY=""

# 도구 하나를 실제로 실행해 성공 여부만 본다: _maru_probe <python3|git> [디렉터리]
_maru_probe() {
  local t=$1 d=${2:-} bin
  if [ -n "$d" ]; then bin=$d/$t; [ -x "$bin" ] || return 1; else bin=$t; fi
  case $t in
    python3) "$bin" -c 'pass' >/dev/null 2>&1 </dev/null ;;
    git)     "$bin" --version >/dev/null 2>&1 </dev/null ;;
    *)       return 1 ;;
  esac
}
# 실패 원인 한 줄(진단용): _maru_why <도구>
_maru_why() {
  local o
  case $1 in
    python3) o=$(python3 -c 'pass' 2>&1 </dev/null) ;;
    git)     o=$(git --version 2>&1 </dev/null) ;;
  esac
  o=$(printf '%s' "$o" | head -n 1 | cut -c1-200)
  printf '%s' "${o:-실행 실패}"
}
# _maru_resolve_tool <도구> <처음 실행 실패 원인(비어 있으면 처음부터 동작)>
# 동작하면 0. 아니면 폴백을 찾아 PATH 앞에 두고, 없으면 MARU_ENV_ERR 를 채우고 1.
# @MX:ANCHOR [cli-env-resolve] 도구 실행 확인과 폴백 디렉터리 선택
# @MX:SPEC docs/specs/cli-install.md
_maru_resolve_tool() {
  local t=$1 why=$2 d dirs
  [ -n "$why" ] || return 0
  IFS=: read -r -a dirs <<< "$MARU_TOOL_DIRS"
  for d in ${dirs[@]+"${dirs[@]}"}; do
    [ -n "$d" ] || continue
    if _maru_probe "$t" "$d"; then
      case ":$PATH:" in ":$d:"*) ;; *) PATH="$d:$PATH"; export PATH ;; esac
      if _maru_probe "$t"; then   # PATH 앞에 둔 뒤 실제로 이것이 선택되는지 재확인
        case $t in
          python3) MARU_PY_FALLBACK=$d; MARU_PY_WHY=$why ;;
          git)     MARU_GIT_FALLBACK=$d; MARU_GIT_WHY=$why ;;
        esac
        return 0
      fi
    fi
  done
  MARU_ENV_ERR="마루: $t 를 실행할 수 없습니다(원인: $why). 폴백 후보(${MARU_TOOL_DIRS:-없음})에도 동작하는 것이 없습니다."
  case $why in
    *license*|*xcodebuild*) MARU_ENV_ERR="$MARU_ENV_ERR Xcode 라이선스 미동의로 보입니다 -> 터미널에서: sudo xcodebuild -license" ;;
    *) if maru_is_win; then MARU_ENV_ERR="$MARU_ENV_ERR 윈도우에서는 python.org 의 Python 3 과 Git for Windows 를 설치하세요."
       else MARU_ENV_ERR="$MARU_ENV_ERR Command Line Tools(xcode-select --install) 또는 Homebrew 로 $t 를 설치하세요."; fi ;;
  esac
  return 1
}

# Claude Code의 프로젝트 슬러그 규칙: 실제 경로에서 영숫자가 아닌 문자를 모두 '-'로 바꾼다. 실패하면 비어 있는 채로 1.
maru_slug() { python3 -c 'import os,re,sys;print(re.sub(r"[^A-Za-z0-9]","-",os.path.realpath(sys.argv[1])))' "$1" 2>/dev/null; }

# 기억 폴더 경로 검증: maru_mem_check <경로>. 문제면 이유를 한 줄 출력하고 1.
# 허용 형태는 오직 <PROJECTS>/<slug>/memory (slug 는 비어 있지 않은 한 단계 이름).
maru_mem_check() {
  local m=${1:-} p=${PROJECTS:-} rest slug
  [ -n "$p" ] || { echo "PROJECTS 가 비어 있음"; return 1; }
  case $p in /*) ;; *) echo "PROJECTS 가 절대 경로가 아님: $p"; return 1;; esac
  case $p in *//*|*/../*|*/..) echo "PROJECTS 경로가 이상함: $p"; return 1;; esac
  [ -n "$m" ] || { echo "기억 폴더 경로가 비어 있음"; return 1; }
  # 「전체 메모리 사용」을 끈 프로젝트의 기억 폴더(rooms.py). 셸이 정해 자식에게 넘긴다
  if [ -n "${MARU_ROOM:-}" ] && [[ "$m" = "$MARU_DATA"/rooms/* ]] && [[ "${m#"$MARU_DATA"/rooms/}" =~ ^[0-9a-f]{12}/memory$ ]]; then return 0; fi
  case $m in /*) ;; *) echo "기억 폴더가 절대 경로가 아님: $m"; return 1;; esac
  case $m in *//*) echo "기억 폴더 경로에 // 가 있음: $m"; return 1;; esac
  case $m in */../*|*/..) echo "기억 폴더 경로에 .. 가 있음: $m"; return 1;; esac
  rest=${m#"$p"/}
  [ "$rest" != "$m" ] || { echo "기억 폴더가 projects/ 아래가 아님: $m"; return 1; }
  slug=${rest%/memory}
  { [ "$slug" != "$rest" ] && [ -n "$slug" ]; } || { echo "기억 폴더가 projects/<slug>/memory 형태가 아님: $m"; return 1; }
  case $slug in */*) echo "기억 폴더가 projects/<slug>/memory 형태가 아님: $m"; return 1;; esac
  return 0
}

# 윈도우(Git Bash)는 python3 이름이 없거나 스토어로 가는 가짜일 수 있다: python, py -3 순서로 파이썬 3 을 찾아
# data/state/win-bin/python3 실행 파일로 세워 PATH 앞에 둔다. 찾으면 0(platform R7)
_maru_win_python() {
  local d=$MARU_DATA/state/win-bin run
  if command python -c 'import sys; sys.exit(sys.version_info[0] != 3)' >/dev/null 2>&1 </dev/null; then run='python'
  elif command py -3 -c 'pass' >/dev/null 2>&1 </dev/null; then run='py -3'
  else return 1; fi
  # 함수가 아니라 실행 파일로 둔다: perl exec·timeout 같은 바깥 프로그램도 PATH 로 찾는다
  mkdir -p "$d" 2>/dev/null && printf '#!/bin/sh\nexec %s "$@"\n' "$run" > "$d/python3" && chmod +x "$d/python3" || return 1
  case ":$PATH:" in *":$d:"*) ;; *) PATH="$d:$PATH"; export PATH ;; esac
  _maru_probe python3
}

_maru_resolve_env() {
  local s why pw="" gw=""
  PROJECTS=${PROJECTS%/}
  # 둘 다 PATH 를 건드리기 전에 먼저 실행해 본다(원인을 정확히 남기기 위해)
  _maru_probe python3 || { maru_is_win && _maru_win_python; } || pw=$(_maru_why python3)
  _maru_probe git || gw=$(_maru_why git)
  _maru_resolve_tool python3 "$pw" || return 1
  _maru_resolve_tool git "$gw" || return 1
  if [ -z "${MEM:-}" ]; then
    s=$(maru_slug "$MARU_HOME") || s=""
    if [ -z "$s" ]; then MARU_ENV_ERR="마루: 기억 폴더 slug 계산 실패(python3 출력이 비어 있음, MARU_HOME=$MARU_HOME)"; return 1; fi
    MEM=$PROJECTS/$s/memory
  fi
  if ! why=$(maru_mem_check "$MEM"); then MARU_ENV_ERR="마루: 기억 폴더 계산 결과가 올바르지 않음 — $why"; return 1; fi
  return 0
}

# ---- 언어(MARU_LANG = ko|en) 해석
# 우선순위: 환경변수 MARU_LANG(정확히 ko 또는 en; data/maru.conf 에서 `MARU_LANG=${MARU_LANG:-en}` 으로 정해도 같다) >
# $MARU_DATA/profile.json 의 lang(앱이 쓴다) > ko. 로캘은 보지 않는다(launchd 처럼 LANG 이 없는 환경에서 기존 한국어 사용자가 바뀌지 않게).
# 프로필은 믿지 않는 입력: O_NOFOLLOW|O_NONBLOCK 으로 열어 일반 파일인지 fstat 로 확인하고(FIFO·링크에 멈추지 않는다) 4096바이트 이하만 읽는다.
# MARU_LANG 이 이미 유효하면 python 을 띄우지 않는다.
# @MX:ANCHOR [cli-lang-t] MARU_LANG 해석(T 는 같은 파일 끝부분)
# @MX:SPEC docs/specs/cli-install.md
maru_resolve_lang() {
  local l=""
  case "${MARU_LANG:-}" in ko|en) return 0;; esac
  l=$(python3 -I - "$MARU_DATA/profile.json" <<'PY' 2>/dev/null
import json, os, stat, sys
try:
    fd = os.open(sys.argv[1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_size > 4096: sys.exit(0)
        raw = os.read(fd, 4097)
    finally:
        os.close(fd)
    if len(raw) > 4096: sys.exit(0)
    o = json.loads(raw.decode("utf-8"))
    v = o.get("lang") if isinstance(o, dict) else None
    if v in ("ko", "en"): print(v)
except Exception:
    pass
PY
  )
  case "$l" in ko|en) MARU_LANG=$l;; *) MARU_LANG=ko;; esac
  return 0
}
# T <한국어> <영어>: MARU_LANG 이 en 이면 영어, 아니면 한국어 문구(호출 시점에 읽는다)
type T >/dev/null 2>&1 || T() { if [ "${MARU_LANG:-ko}" = en ]; then printf '%s' "$2"; else printf '%s' "$1"; fi; }
# 언어별 파일 고르기: maru_localized <경로.md> -> en 이고 <경로>.en.md 가 일반 파일이면 그것, 아니면 원래 파일
maru_localized() {
  local f=$1 e=${1%.md}.en.md
  if [ "${MARU_LANG:-}" = en ] && [ -f "$e" ] && [ ! -L "$e" ]; then printf '%s' "$e"; else printf '%s' "$f"; fi
}

. "$_maru_lib/room.sh"   # maru_room: 대화 id 로 기억 폴더를 정한다(project-memory)
if _maru_resolve_env; then
  maru_resolve_lang
  export MARU_LANG
  # ~/.claude 아래 쓰기는 허용 규칙만으로는 막히므로, 헤드리스 실행에는 이 기억 폴더를 "자동 기억 폴더"로 지정해
  # 쓰기를 허용한다(실측: 이 설정 + cwd가 저장소 밖이면 memory 쓰기만 허용되고 다른 곳은 거부된다).
  MEM_SETTINGS=$(jq -nc --arg m "$MEM" '{autoMemoryDirectory:$m}' 2>/dev/null) || MEM_SETTINGS=""
else
  unset MEM MEM_SETTINGS
  echo "$MARU_ENV_ERR" >&2
  if [ -n "${MARU_LIB_SOFT:-}" ]; then return 1; fi
  exit 69
fi
