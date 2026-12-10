#!/bin/bash
# @MX:NOTE PreToolUse(Bash) 훅: push·merge·삭제·발신 명령 앞에 `act:` 단서가 달린 기억 한 줄을 넣는다(권한 판정은 내지 않는다)
# @MX:SPEC docs/specs/memory-loop.md
# stdout 이 추가 컨텍스트로 붙는다. 단서가 없으면 0바이트. 모델 호출 없음. 판단은 actcue.py.
# 같은 훅이 CLAUDE.md 절 본문(prompts/sections)도 낸다: maru open·decide·squad·project, worktree 명령이 걸리면 파이썬(sections.py)이 단서를 본다.
# 단서 없는 호출(대부분)은 셸 정규식으로 파이썬·lib.sh 를 띄우기 전에 끝낸다(30ms 안). 어떤 오류에도 exit 0.
# 재귀 방지: 회고·정리의 헤드리스 claude -p 는 AGENT_REFLECTING=1 로 돈다.
[ -n "${AGENT_REFLECTING:-}" ] && exit 0
IN=""
IFS= read -r -d '' IN || true
case $IN in *'"Bash"'*) ;; *) exit 0;; esac
RX='git[[:space:]]+(-[Cc][[:space:]]+([^[:space:]"]|"[^"]*")+[[:space:]]+|--(git-dir|work-tree|namespace|super-prefix|config-env)[[:space:]]+[^[:space:]]+[[:space:]]+|-[^[:space:]]+[[:space:]]+)*(push|merge|clean|branch[[:space:]]+-D|worktree[[:space:]]+remove)|gh[[:space:]]+(pr|issue|repo|release)[[:space:]]|(^|[^[:alnum:]_/.-])(rm|trash|rmdir|sendmail|mail|mutt|msmtp)([[:space:]]|\\|")|telegram|osascript|maru[[:space:]]+(open|decide|squad|project|todo|suggest)|worktree|--squad'
[[ $IN =~ $RX ]] || exit 0
exec 2>/dev/null
SCRIPTS=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P) || exit 0
# macOS 의 /usr/bin/python3 은 개발자 도구가 없으면 설치 창을 띄운다(R17). 그 경우에는 아무것도 하지 않는다.
PYBIN=$(command -v python3) || exit 0
if [ "$PYBIN" = /usr/bin/python3 ] && ! xcode-select -p >/dev/null 2>&1; then exit 0; fi
# lib.sh 는 부르지 않는다(source 만 160ms 걸린다). 기억 폴더·data·언어는 actcue.py 가 lib.sh 와 같은 규칙으로 정한다.
printf '%s' "$IN" | python3 -I "$SCRIPTS/actcue.py" "${MARU_HOME:-$(dirname "$SCRIPTS")}" "${MARU_PROJECT:-}" || true
exit 0
