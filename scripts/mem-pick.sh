#!/bin/bash
# @MX:NOTE Stop 훅(journal-tick.sh)이 떼어 내 부른다: 다음 글에서 기억을 고를 작은 모델 프로그램을 미리 띄워 둔다(mempick.py warm)
# @MX:SPEC docs/specs/memory-search.md
# stdin 은 훅 JSON. 출력 없음, 항상 exit 0. 자리(기본 2개)를 모든 세션이 나눠 쓴다. 이미 떠 있으면 아무것도 하지 않는다. 끄기: MARU_PICK=0
[ -n "${AGENT_REFLECTING:-}" ] && exit 0
exec 2>/dev/null
SCRIPTS=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P) || exit 0
cat >/dev/null
MARU_LIB_SOFT=1 . "$SCRIPTS/lib.sh" >/dev/null || exit 0
[ "${MARU_PICK:-1}" = 0 ] && exit 0
[ -n "${MARU_PICK_FAKE:-}" ] || command -v claude >/dev/null || exit 0
# 상태 자리는 묻는 쪽(ctxdelta)과 같아야 한다
n=${MARU_PICK_SLOTS:-2}; case "$n" in 1|2|3|4) ;; *) n=2 ;; esac
i=0
while [ "$i" -lt "$n" ]; do
  nohup python3 -I "$SCRIPTS/mempick.py" warm "$MARU_DATA/state" "$i" </dev/null >/dev/null 2>&1 &
  disown 2>/dev/null
  i=$((i + 1))
done
exit 0
