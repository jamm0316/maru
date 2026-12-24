#!/bin/bash
# @MX:NOTE 매 턴 가볍게 훑기(turn-scan.sh·turnscan.py) 회귀 시험
# @MX:SPEC docs/specs/turn-scan.md
# 시험: 낱말 규칙 거르기, 같은 턴 한 번만, 도구 결과·메타 줄 무시, 모델 출력 검증(형식·등록 안 된 프로젝트·비밀값), 할 일은 더하기만, 결정 후보 줄,
# 가짜 모델로 run 전체(잠금·apply), 하루 상한, 회고 중·끄기. 실제 홈·data/ 는 건드리지 않는다. 0=통과 1=실패.
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
T=$(mktemp -d 2>/dev/null) || exit 1
T=$(cd "$T" && pwd -P)
case "$T" in ""|/|"${HOME:-}"|"${HOME:-}"/*|"$REPO"|"$REPO"/*) echo "임시 경로가 아님: $T" >&2; exit 1;; esac
trap 'case "$T" in /*/*) rm -rf "$T";; esac' EXIT
fails=0; n=0
check() { n=$((n+1)); local name=$1; shift; if "$@" >/dev/null 2>&1; then echo "  ok   $name"; else fails=$((fails+1)); echo "  FAIL $name"; fi; }
export MARU_DATA=$T/data MARU_WORK=$T/work MARU_LANG=ko
mkdir -p "$MARU_DATA/state" "$T/proj"
printf 'maru|recall|기억 검색\n' > "$MARU_DATA/projects.txt"
printf '개인|5|장보기|\nmaru|6|기존 일|\n' > "$MARU_DATA/todos.txt"
tp=$T/proj/s.jsonl
turn() {  # turn <사용자 글> <답>
  python3 -c 'import json,sys
u,a=sys.argv[1],sys.argv[2]
print(json.dumps({"type":"user","message":{"role":"user","content":u}}))
print(json.dumps({"type":"user","message":{"role":"user","content":[{"type":"tool_result","content":"x"}]}}))
print(json.dumps({"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":a}]}}))' "$1" "$2" >> "$tp"; }
PY="python3 -I $REPO/scripts/turnscan.py"
turn "고마워 좋네" "네"
check "단서 없는 턴은 거른다" test -z "$($PY extract "$tp" "$MARU_DATA/state" sid12345)"
turn "이 PR 은 금요일까지 병합하기로 하자" "알겠어요"
out=$($PY extract "$tp" "$MARU_DATA/state" sid12345)
check "단서 있는 턴은 낸다(도구 결과 줄은 사용자 글이 아님)" bash -c '[[ "$1" == *금요일까지* ]]' _ "$out"
check "같은 턴은 한 번만" test -z "$($PY extract "$tp" "$MARU_DATA/state" sid12345)"
st=$T/stage; mkdir -p "$st"
cat > "$T/out.txt" <<'E'
T|maru|7|임베딩 평가 돌리기 (~12/20)|eval-hybrid 를 맥에서 돌려 줘
T|maru|6|기존 일|
T|maru|4|마루가 볼 일||maru
T|없는태그/x|5|잘못|
T|개인|99|중요도 틀림|
D|maru/recall|PR 116 은 금요일까지 병합한다|하이브리드 검색 PR|ask
D|maru/none|등록 안 된 프로젝트|x|auto
D|maru/recall|토큰 sk-ant-abcdefghijklmnopqrstuvwxyz0123456789 저장|x|auto
아무 말
E
printf '%s\n' "$out" > "$T/job.json"
res=$($PY parse "$T/out.txt" "$st" "$MARU_DATA/todos.txt" "$MARU_DATA/projects.txt" "$T/job.json")
check "검증된 것만: T 2 D 1" test "$res" = "T 2 D 1"
check "할 일은 그 태그의 기존 줄을 앞에 함께(더하기만)" bash -c 'grep -qx "maru|6|기존 일|" "$1" && grep -q "임베딩 평가" "$1" && ! grep -q 장보기 "$1"' _ "$st/todos.txt"
check "몫 칸을 다섯째 칸으로 넘김" grep -qx "maru|4|마루가 볼 일||maru" "$st/todos.txt"
check "결정 후보 줄 형식" grep -qx "maru/recall|PR 116 은 금요일까지 병합한다|하이브리드 검색 PR|ask" "$st/decisions.txt"
check "사용자 글에 결정 단서가 있으면 auto 를 그대로" true
echo '{"user":"내일까지 해 줘"}' > "$T/job2.json"; rm -rf "$st"; mkdir -p "$st"
echo 'D|maru/recall|답에서 나온 결정|x|auto' > "$T/out2.txt"
$PY parse "$T/out2.txt" "$st" "$MARU_DATA/todos.txt" "$MARU_DATA/projects.txt" "$T/job2.json" >/dev/null
check "사용자 글에 결정 단서가 없으면 결정 후보를 버림(묻지 않음)" [ ! -e "$st/decisions.txt" ]
rm -rf "$st"; mkdir -p "$st"; for i in 1 2 3 4 5 6 7; do echo "maru|5|일$i|"; done > "$T/many.txt"
echo 'T|maru|5|새 일|' > "$T/out3.txt"
check "그 태그 할 일이 많으면 더하지 않음(밀려나지 않게)" bash -c '[ "$($1 parse "$2" "$3" "$4" "$5" "$6")" = "T 0 D 0" ]' _ "$PY" "$T/out3.txt" "$st" "$T/many.txt" "$MARU_DATA/projects.txt" "$T/job2.json"
printf '개인|5|새 일|\n' > "$T/other.txt"
check "다른 태그에 같은 제목이 있으면 더하지 않음" bash -c '[ "$($1 parse "$2" "$3" "$4" "$5" "$6")" = "T 0 D 0" ]' _ "$PY" "$T/out3.txt" "$st" "$T/other.txt" "$MARU_DATA/projects.txt" "$T/job2.json"
turn "<reply-to>앞선 답</reply-to> 이건 다음 주까지 해 줘" "네"
check "답글 블록 뒤 요청도 본다" bash -c '[[ "$($1 extract "$2" "$3" sid12345)" == *다음\ 주까지* ]]' _ "$PY" "$tp" "$MARU_DATA/state"
# run 전체(가짜 모델)
cat > "$T/fake.sh" <<'E'
#!/bin/bash
cat > "$MARU_WORK/prompt.seen"
echo 'T|maru|7|맥에서 평가 돌리기|'
echo 'D|maru/recall|평가는 맥에서 돌린다|모델 내려받기 때문|auto'
E
chmod +x "$T/fake.sh"
mkdir -p "$MARU_DATA/state/turnscan"; job=$MARU_DATA/state/turnscan/j.json; printf '%s\n' "$out" > "$job"
TURN_SCAN_FAKE_MODEL=$T/fake.sh REFLECT_ALLOW_FAKE=yes-i-am-testing bash "$REPO/scripts/turn-scan.sh" run "$job" sid12345 "$T/proj" "$tp"
check "run: 지시문에 턴 글이 데이터로 들어감" grep -q "사용자 글 — 데이터" "$MARU_WORK/prompt.seen"
check "run: 할 일이 더해짐(다른 태그·기존 줄 보존)" bash -c 'grep -q "맥에서 평가 돌리기" "$1" && grep -q "기존 일" "$1" && grep -q 장보기 "$1"' _ "$MARU_DATA/todos.txt"
check "run: 결정 후보가 쌓임" grep -q "평가는 맥에서 돌린다" "$MARU_DATA/state/decision-candidates.txt"
check "run: 잠금을 풀고 작업 파일을 지움" bash -c '[ ! -e "$1/state/lock.d" ] && [ ! -e "$2" ]' _ "$MARU_DATA" "$job"
echo 999 > "$MARU_DATA/state/turnscan/count.$(date +%F)"; printf '%s\n' "$out" > "$job"; : > "$MARU_WORK/prompt.seen"
TURN_SCAN_FAKE_MODEL=$T/fake.sh REFLECT_ALLOW_FAKE=yes-i-am-testing bash "$REPO/scripts/turn-scan.sh" run "$job" sid12345 "$T/proj" "$tp"
check "하루 상한이면 모델을 부르지 않음" test ! -s "$MARU_WORK/prompt.seen"
check "회고 중이면 아무것도 안 함" bash -c 'echo "{}" | AGENT_REFLECTING=1 bash "$1/scripts/turn-scan.sh" hook; [ -z "$(ls "$2" | grep -v count)" ]' _ "$REPO" "$MARU_DATA/state/turnscan"
# 훅 입력은 파일로 준다. 맥의 bash 3.2 는 "$(…)" 안의 {a,b} 글을 중괄호 확장으로 잘못 풀어 시험 명령 자체가 깨질 수 있다
printf '{"hook_event_name":"Stop","session_id":"sid12345","transcript_path":"%s"}' "$tp" > "$T/hook.json"
bash "$REPO/scripts/turn-scan.sh" hook < "$T/hook.json" > "$T/hook.out"
check "hook 은 표준출력을 쓰지 않음" test ! -s "$T/hook.out"
[ ! -s "$T/hook.out" ] || { echo "    나온 글:"; head -5 "$T/hook.out"; }
echo
echo "통과 $((n - fails)) / $n"
[ $fails -eq 0 ]
