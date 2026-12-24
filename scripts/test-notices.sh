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
calls="$T/calls"; mkdir -p "$T/bin"; printf '%s\n' '#!/bin/sh' "echo x >> \"$calls\"" > "$T/bin/osascript"; chmod +x "$T/bin/osascript"
PATH="$T/bin:$PATH"; hash -r
notify_rejected reflect '검사 실패' ; notify_fail reflect auth
ok '앱이 켜져 있으면 맥 알림을 직접 띄우지 않음' '[ ! -s "$calls" ]'
rm -f "$MARU_STATE/app.pid"; notify_rejected reflect '검사 실패'
ok '앱이 꺼져 있으면 예전처럼 맥 알림' '[ -s "$calls" ]'
# R18: 시험의 가짜 실패가 진짜 맥 알림으로 새지 않는다. 가짜 osascript 를 「진짜」 자리로 알려 주고 부른 횟수를 본다
real() { MARU_REAL_OSASCRIPT="$T/bin/osascript" "$@"; }
rm -f "$calls"; real notify_text '시험'; real notify_fail reflect auth
ok '자료 폴더가 임시 폴더면 진짜 osascript 를 부르지 않음' '[ ! -e "$calls" ]'
notify_text '시험'
ok '시험이 둔 가짜 osascript 는 부름' '[ -s "$calls" ]'
rm -f "$calls"; MARU_DATA=/Users/u/maru/data STATE=/Users/u/maru/data/state real notify_text '실제'
ok '자료 폴더가 실제 자리면 진짜 알림을 띄움' '[ -s "$calls" ]'
rm -f "$calls"; MARU_DATA=/Users/u/maru/data STATE=/Users/u/maru/data/state real notify_fail reflect auth
ok '실제 자리의 실패 알림도 띄움' '[ -s "$calls" ]'
ok '맥의 임시 폴더 모양을 모두 임시로 봄' 'is_tmp_path /private/var/folders/a/b/T/tmp.x/data && is_tmp_path /var/folders/a/T/x && TMPDIR=/x/t/ is_tmp_path /x/t/d'
ok '실제 자리는 임시로 보지 않음(TMPDIR 이 비어도)' '! is_tmp_path /Users/u/maru/data && ! TMPDIR= is_tmp_path /Users/u/maru/data && ! TMPDIR=/ is_tmp_path /Users/u/maru/data'
if [ "$fails" -gt 0 ]; then echo "test-notices: FAIL $fails / $n"; exit 1; fi
echo "test-notices: OK ($n 항목)"
