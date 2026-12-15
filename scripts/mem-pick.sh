#!/bin/bash
# @MX:NOTE Stop 훅(journal-tick.sh)이 떼어 내 부른다: 다음 글에서 기억을 고를 작은 모델 프로그램을 미리 띄워 둔다(mempick.py warm)
# @MX:SPEC docs/specs/memory-search.md
# stdin 은 훅 JSON. 출력 없음, 항상 exit 0. 이미 떠 있으면 아무것도 하지 않는다. 끄기: MARU_PICK=0
[ -n "${AGENT_REFLECTING:-}" ] && exit 0
exec 2>/dev/null
SCRIPTS=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P) || exit 0
input=$(cat)
MARU_LIB_SOFT=1 . "$SCRIPTS/lib.sh" >/dev/null || exit 0
[ "${MARU_PICK:-1}" = 0 ] && exit 0
sid=$(printf '%s' "$input" | jq -r '.session_id // ""') || exit 0
[[ "$sid" =~ ^[A-Za-z0-9-]{8,64}$ ]] || exit 0
[ -n "${MARU_PICK_FAKE:-}" ] || command -v claude >/dev/null || exit 0
nohup python3 -I "$SCRIPTS/mempick.py" warm "$MARU_DATA/state" "$sid"   # 묻는 쪽(ctxdelta)과 같은 자리 </dev/null >/dev/null 2>&1 &
disown 2>/dev/null
exit 0
