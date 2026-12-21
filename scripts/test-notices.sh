#!/bin/bash
# @MX:NOTE 앱 안 알림 시험: lib.sh app_alive 가 앱이 켜져 있는지 바르게 본다(docs/specs/notices.md R5)
# @MX:SPEC docs/specs/notices.md
set -u
cd "$(dirname "$0")/.." || exit 1
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
export MARU_DATA="$T/data" MARU_STATE="$T/data/state"
mkdir -p "$MARU_STATE"
# shellcheck disable=SC1091
. scripts/lib.sh
fails=0; n=0
ok() { n=$((n+1)); if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; fails=$((fails+1)); fi; }
ok '표지가 없으면 꺼짐' '! app_alive'
echo "$$" > "$MARU_STATE/app.pid"
ok '살아 있는 pid·새 표지면 켜짐' 'app_alive'
touch -d '10 minutes ago' "$MARU_STATE/app.pid" 2>/dev/null || touch -t "$(date -v-10M +%Y%m%d%H%M 2>/dev/null)" "$MARU_STATE/app.pid"
ok '3분 넘게 안 고친 표지면 꺼짐' '! app_alive'
sleep 0 & dead=$!; wait "$dead"; echo "$dead" > "$MARU_STATE/app.pid"
ok '죽은 pid 면 꺼짐' '! app_alive'
echo 'abc' > "$MARU_STATE/app.pid"
ok '숫자가 아니면 꺼짐' '! app_alive'
rm -f "$MARU_STATE/app.pid"; ln -s /dev/null "$MARU_STATE/app.pid"
ok '링크 표지는 믿지 않음' '! app_alive'
rm -f "$MARU_STATE/app.pid"; echo "$$" > "$MARU_STATE/app.pid"
calls="$T/calls"; osascript() { echo x >> "$calls"; }; perl() { shift 2; "$@"; }
export -f osascript 2>/dev/null
notify_rejected reflect '검사 실패' ; notify_fail reflect auth
ok '앱이 켜져 있으면 맥 알림을 직접 띄우지 않음' '[ ! -s "$calls" ]'
rm -f "$MARU_STATE/app.pid"; notify_rejected reflect '검사 실패'
ok '앱이 꺼져 있으면 예전처럼 맥 알림' '[ -s "$calls" ]'
if [ "$fails" -gt 0 ]; then echo "test-notices: FAIL $fails / $n"; exit 1; fi
echo "test-notices: OK ($n 항목)"
