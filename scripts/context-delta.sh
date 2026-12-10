#!/bin/bash
# @MX:NOTE UserPromptSubmit·SessionStart(resume) 훅: 세션이 시작·재개된 뒤 바뀐 결정·기억만 컨텍스트에 다시 넣는다
# @MX:SPEC docs/specs/memory-loop.md
# stdout 이 그대로 컨텍스트에 붙는다. 바뀐 것이 없으면 0바이트. 모델 호출 없음. 계산은 ctxdelta.py.
# 어떤 오류에도 세션을 막지 않는다(항상 exit 0). 파이썬 쪽이 5초 뒤 스스로 끝낸다.
# 재귀 방지: 회고·정리의 헤드리스 claude -p 는 AGENT_REFLECTING=1 로 돈다. 그 세션에는 아무것도 넣지 않는다.
[ -n "${AGENT_REFLECTING:-}" ] && exit 0
exec 2>/dev/null
SCRIPTS=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P) || exit 0
input=$(cat)
MARU_LIB_SOFT=1 . "$SCRIPTS/lib.sh" >/dev/null || exit 0
unset MARU_LIB_SOFT
printf '%s' "$input" | python3 -I "$SCRIPTS/ctxdelta.py" delta "$MEM" "$MARU_HOME" "$MARU_DATA" "${MARU_LANG:-ko}" "${MARU_PROJECT:-}" || true
exit 0
