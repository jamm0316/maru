#!/bin/bash
# @MX:NOTE maru cal(scripts/cal_cli.py)의 시험: 가짜 도우미로 서식·칸 거르기·실패 길을 본다
# @MX:SPEC docs/specs/cli-install.md
# 실제 캘린더와 앱은 건드리지 않는다: MARU_APP_BUNDLE 을 임시 폴더의 가짜 앱으로 돌린다. 0=통과 1=실패.
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
T=$(mktemp -d) || exit 1
trap 'case "$T" in /*/*) rm -rf "$T";; esac' EXIT
FAIL=0; N=0
check() { local name=$1; shift; N=$((N+1)); if "$@"; then echo "  ok   $name"; else FAIL=$((FAIL+1)); echo "  FAIL $name"; fi; }
has() { case "$1" in *"$2"*) return 0;; *) return 1;; esac; }
hasnt() { ! has "$1" "$2"; }
B="$T/Maru.app/Contents/Resources/native"; D="$T/data"; mkdir -p "$B" "$D/state"
cat > "$B/maru-cal" <<'FAKE'
#!/bin/bash
echo "$*" >> "$FAKE_LOG"
rec() { local IFS=$'\x1f'; printf '%s\x1e' "$*"; }
case "$1" in
  status) echo "${FAKE_ST:-authorized}" ;;
  rstatus) echo "${FAKE_RST:-authorized}" ;;
  lists) case "${FAKE_CALS:-two}" in none) ;; one) printf 'Calendar\x1e' ;; *) printf 'Home\x1eWork\x1e' ;; esac ;;
  month) [ -z "${FAKE_NEAR:-}" ] || rec 2030-02-01 10:00 0 "Near" "$FAKE_NEAR" ;;
  reminders) rec 2030-03-01 "" "Too early" Home; rec 2030-03-05 18:00 "Pay rent" Home; rec 2030-03-06 "" "File report" Work; rec 2030-04-20 "" "Too late" Home ;;
  day)
    [ "${FAKE_FAIL:-}" = "$4" ] && exit 1
    case "$4" in
      25) rec 2030-03-25 "" 1 "Holiday" 2030-03-25 "" "대한민국 공휴일" "" "" ;;
      4|5) rec 2030-03-04 "" 1 "Trip" 2030-03-05 "" Home "" "" ;;
    esac
    case "$4" in
      4) rec 2030-03-04 09:30 0 "Stand<b>up" 2030-03-04 10:00 Work "Room A" $'line one\nline two' ;;
      6) rec 2030-03-06 23:00 0 "Night" 2030-03-07 01:00 Home "" "" ;;
      7) rec 2030-03-06 23:00 0 "Night" 2030-03-07 01:00 Home "" "" ;;
    esac ;;
esac
FAKE
chmod 755 "$B/maru-cal"
export FAKE_LOG="$T/log"; : > "$FAKE_LOG"
run() { # 환경 이름=값 ... -- 인자
  local e=(); while [ "$1" != -- ]; do e+=("$1"); shift; done; shift
  out=$(env -u MARU_SPACE MARU_APP_BUNDLE="$T/Maru.app" ${e[@]+"${e[@]}"} python3 -I "$REPO/scripts/cal_cli.py" "$D" "$LG" "$@" 2>&1); rc=$?
}
LG=ko
run -- 14 --from 2030-03-04
check "성공하면 0" [ "$rc" = 0 ]
check "날짜 머리에 요일" has "$out" "## 2030-03-04 (월)"
check "시각·장소·메모(한 줄로)" has "$out" "- 09:30~10:00 Stand‹b›up [Work] · 장소: Room A · 메모: line one line two"
check "여러 날 종일 일정은 한 번만" [ "$(printf '%s\n' "$out" | grep -c Trip)" = 1 ]
check "여러 날 종일 일정의 기간" has "$out" "종일 2030-03-04~2030-03-05 Trip"
check "자정을 넘는 일정" has "$out" "2030-03-06 23:00~2030-03-07 01:00 Night"
check "미리 알림" has "$out" "- 2030-03-05 (화) 18:00 Pay rent [Home]"
check "기간 밖 미리 알림은 뺀다" hasnt "$out" "Too "
check "하루에 한 번씩 부른다" [ "$(grep -c '^day ' "$FAKE_LOG")" = 14 ]
run -- 1 --from 2030-03-20; check "일정이 없으면 없다고 말한다" has "$out" "(일정 없음)"
LG=en; run -- 3 --from 2030-03-04; check "영어 출력" has "$out" "## 2030-03-04 (Mon)"; LG=ko

run FAKE_ST=denied -- 3; check "권한이 없으면 3" [ "$rc" = 3 ]
: > "$FAKE_LOG"; run FAKE_ST=notDetermined -- 3
check "묻기 전이면 읽지 않는다(권한 창 없음)" [ "$rc:$(grep -c '^day \|^reminders' "$FAKE_LOG")" = 3:0 ]
run FAKE_CALS=none -- 3 --from 2030-03-20; check "캘린더가 안 보이면 일정 없음이 아니라 실패" [ "$rc" = 3 ]
run FAKE_CALS=one -- 3 --from 2030-03-20; check "자리 표시 캘린더 하나뿐이고 앞뒤 달도 비었으면 실패" [ "$rc" = 3 ]
run FAKE_CALS=one FAKE_NEAR=Calendar -- 3 --from 2030-03-20; check "캘린더가 하나여도 앞뒤 달에 일정이 있으면 일정 없음" sh -c '[ "$1" = 0 ] && case "$2" in *"(일정 없음)"*) ;; *) exit 1;; esac' _ "$rc" "$out"
U="맥 캘린더가 비어 있음"
run -- 3 --from 2030-03-20; check "캘린더는 여럿인데 앞뒤 달까지 비었으면 안 쓰는 것으로 알린다" sh -c '[ "$1" = 0 ] && case "$2" in *"$3"*) ;; *) exit 1;; esac' _ "$rc" "$out" "$U"
run FAKE_NEAR=Home -- 3 --from 2030-03-20; check "앞뒤 달에 일정이 있으면 알리지 않는다" hasnt "$out" "$U"
run -- 3 --from 2030-03-04; check "기간에 일정이 있으면 알리지 않는다" hasnt "$out" "$U"
run FAKE_NEAR="US Holidays" -- 1 --from 2030-03-25; check "공휴일만 있으면 공휴일은 보이고 안 쓰는 것으로 알린다" sh -c 'case "$1" in *Holiday*"$2"*) ;; *) exit 1;; esac' _ "$out" "$U"
LG=en; run -- 3 --from 2030-03-20; check "영어로도 알린다" has "$out" "the Mac calendar looks unused"; LG=ko
run FAKE_FAIL=5 -- 3 --from 2030-03-04; check "하루라도 못 읽으면 1" [ "$rc" = 1 ]
run FAKE_RST=denied -- 3 --from 2030-03-04; check "미리 알림만 막히면 일정은 보이고 알린다" sh -c '[ "$1" = 0 ] && case "$2" in *Trip*"미리 알림은 읽지 못했습니다"*) ;; *) exit 1;; esac' _ "$rc" "$out"
run MARU_APP_BUNDLE="$T/none" -- 3; check "도우미가 없으면 4" [ "$rc" = 4 ]
for a in 0 63 abc "3 4" "--from 2030-02-30" "--from"; do run -- $a; check "잘못된 인자는 2: $a" [ "$rc" = 2 ]; done

printf '%s' '{"companies":[{"slug":"acme","name":"Acme"}],"lists":{"calendar":{"Work":"company/acme"},"reminders":{"Work":"company/acme"}}}' > "$D/spaces.json"
run -- 3 --from 2030-03-04
check "개인 칸은 회사 일정에 이름표" has "$out" "[Work · Acme]"
check "개인 칸 일정도 보인다" has "$out" "Trip [Home]"
run MARU_SPACE=company/acme -- 3 --from 2030-03-04; check "회사 칸에 목록이 없으면 3" [ "$rc" = 3 ]
printf '%s' '{"v":1,"calendar":["Work"],"reminders":["Work"]}' > "$D/state/lists.json"
run MARU_SPACE=company/acme -- 14 --from 2030-03-04
check "회사 칸은 회사 목록만" sh -c 'case "$1" in *Trip*|*Night*|*"Pay rent"*) exit 1;; *"[Work]"*"File report"*) ;; *) exit 1;; esac' _ "$out"
printf 'broken' > "$D/state/lists.json"
run MARU_SPACE=company/acme -- 3; check "회사 칸 목록 파일이 깨지면 읽지 않는다" [ "$rc" = 3 ]
# 링크(--with-cli)가 없는 맥: 래퍼가 띄운 세션에서 maru 명령을 찾는다
mkdir -p "$T/bin" "$T/home"; printf '#!/bin/bash\ncommand -v maru\n' > "$T/bin/claude"; chmod 755 "$T/bin/claude"
got=$(env -i HOME="$T/home" MARU_DATA="$T/data" MARU_PATH_PREFIX= PATH="$T/bin:/usr/bin:/bin" /bin/bash "$REPO/scripts/maru-claude.sh" 2>/dev/null | tail -1)
check "링크가 없어도 세션이 maru 를 찾는다" [ "$got" = "$REPO/bin/maru" ]

echo
if [ "$FAIL" = 0 ]; then echo "test-cal: OK ($N 항목)"; exit 0; else echo "test-cal: $FAIL/$N 실패"; exit 1; fi
