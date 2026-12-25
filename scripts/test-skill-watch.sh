#!/bin/bash
# @MX:NOTE 스킬 쓰임·되풀이 부탁 세기(skill-watch.py)의 회귀 시험
# @MX:SPEC docs/specs/memory-loop.md
# 실제 홈·data/·~/.claude 는 건드리지 않는다: 모든 경로를 mktemp 폴더로 준다. 진짜 claude 는 부르지 않는다(--from-json, 가짜 claude).
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
REAL_HOME=${HOME:-}
T=$(mktemp -d 2>/dev/null) || { echo "mktemp 실패" >&2; exit 1; }
T=$(cd "$T" && pwd -P)
case "$T" in ""|/|"$REAL_HOME"|"$REAL_HOME"/*|"$REPO"|"$REPO"/*) echo "임시 경로가 아님: $T — 종료" >&2; exit 1;; esac
trap 'case "$T" in /*/*) rm -rf "$T";; esac' EXIT

FAIL=0; N=0
ok()   { N=$((N+1)); echo "  ok   $*"; }
bad()  { N=$((N+1)); FAIL=$((FAIL+1)); echo "  FAIL $*"; }
check() { local name=$1; shift; if "$@"; then ok "$name"; else bad "$name"; fi; }

SW() { python3 -I "$REPO/scripts/skill-watch.py" "$@"; }
D=$T/data; P=$T/projects; S=$T/skills
mkdir -p "$D/state" "$D/logs" "$P/-proj-a" "$P/-w-work" "$S/alpha" "$S/beta" "$S/empty"
printf -- '---\nname: alpha\ndescription: >\n  회의록을 정리한다\n---\n' > "$S/alpha/SKILL.md"
printf -- '---\nname: beta\ndescription: "표를 만든다"\n---\n' > "$S/beta/SKILL.md"

python3 - "$P" <<'EOF'
import json, sys, datetime
P = sys.argv[1]
today = datetime.date.today()
def ts(back, m=0):
    d = today - datetime.timedelta(days=back)
    return datetime.datetime(d.year, d.month, d.day, 12, m).astimezone(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
def u(t, text, **k): return dict({"type": "user", "timestamp": t, "message": {"content": text}}, **k)
def cmd(t, n): return u(t, "<command-message>x</command-message>\n<command-name>/%s</command-name>" % n)
def sk(t, n): return {"type": "assistant", "timestamp": t, "message": {"content": [{"type": "tool_use", "name": "Skill", "input": {"skill": n}}]}}
w = lambda f, rows: open(P + f, "w").write("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows))
# 이틀 전: alpha 는 user 2(세션 2), model 2(plugin: 접두사 포함). 내장 명령·미설치·인용한 태그는 세지 않음
w("/-proj-a/a.jsonl", [cmd(ts(2), "alpha"), cmd(ts(2), "clear"), cmd(ts(2), "compact"), cmd(ts(2), "ghost"), sk(ts(2), "plug:alpha"), sk(ts(2), "ghost"),
                       u(ts(2), "이 글은 <command-name>/beta</command-name> 를 인용한다"), sk(ts(2), "empty")])
w("/-proj-a/b.jsonl", [cmd(ts(2), "plug:alpha"), sk(ts(2), "alpha"), sk(ts(1), "beta"), sk(ts(0), "beta")])
w("/-w-work/r.jsonl", [sk(ts(2), "alpha")])
# 되풀이 부탁 재료: 사용자 글 12개(3일에 걸쳐), 마루 지시문과 자동 알림은 빠진다
rows = [u(ts(3 + i % 3, i), "비밀조각QZ%02d 회의록 정리해 줘" % i) for i in range(12)]
rows += [u(ts(3, 30), "[마루가 맡긴 일] 이 세션은 총괄 에이전트가 열었습니다"), u(ts(3, 31), "[Follow-up from Maru] more work"), u(ts(3, 32), "[마루 자동 알림] 보고가 왔어요")]
w("/-proj-a/c.jsonl", rows)
EOF
day() { python3 -c 'import datetime,sys;print(datetime.date.today()-datetime.timedelta(days=int(sys.argv[1])))' "$1"; }
U=$D/state/skill-use.jsonl; R=$D/state/repeat-asks.json
j() { python3 -c 'import json,sys;o=json.load(open(sys.argv[1]));print(eval(sys.argv[2],{"o":o}))' "$@"; }
row() { python3 -c 'import json,sys
for l in open(sys.argv[1]):
    o=json.loads(l)
    if o["d"]==sys.argv[2]: print(json.dumps(o["s"],sort_keys=True))' "$U" "$1"; }

echo "== use (R54)"
SW use --data "$D" --projects "$P" --exclude /w/work >/dev/null; rc=$?
check "--skills 가 없으면 아무것도 쓰지 않고 0" [ "$rc" = 0 -a ! -e "$U" ]
SW use --data "$D" --projects "$P" --exclude /w/work --skills "$T/none" >/dev/null; rc=$?
check "설치 목록이 비면 아무것도 쓰지 않고 0" [ "$rc" = 0 -a ! -e "$U" ]
SW use --data "$D" --projects "$P" --exclude /w/work --skills "$S" >/dev/null; rc=$?
check "30일 소급(쓰임 없는 날도 한 줄)" [ "$rc" = 0 -a "$(wc -l < "$U" | tr -d ' ')" = 30 ]
check "user·model·sessions 수, 내장·미설치·인용·제외 폴더 빼기" [ "$(row "$(day 2)")" = '{"alpha": {"model": 2, "sessions": 2, "user": 2}}' ]
check "어제의 beta" [ "$(row "$(day 1)")" = '{"beta": {"model": 1, "sessions": 1, "user": 0}}' ]
check "오늘은 쓰지 않음" [ -z "$(row "$(day 0)")" ]
check "쓰임 없는 날은 빈 객체" [ "$(row "$(day 10)")" = '{}' ]
check "사용자 글 조각이 없음" sh -c '! grep -q "QZ\|회의록" "$1"' _ "$U"
cp "$U" "$T/before"
python3 - "$P" <<'EOF'
import json, sys, datetime
d = datetime.date.today() - datetime.timedelta(days=2)
t = datetime.datetime(d.year, d.month, d.day, 13).astimezone(datetime.timezone.utc).isoformat()
open(sys.argv[1] + "/-proj-a/late.jsonl", "w").write(json.dumps({"type": "assistant", "timestamp": t, "message": {"content": [{"type": "tool_use", "name": "Skill", "input": {"skill": "beta"}}]}}) + "\n")
EOF
SW use --data "$D" --projects "$P" --skills "$S" >/dev/null
check "이미 있는 날은 다시 세지 않음" cmp -s "$T/before" "$U"
python3 -c 'import json,datetime,sys
t=datetime.date.today()
open(sys.argv[1],"w").write("".join(json.dumps({"d":(t-datetime.timedelta(days=i)).isoformat(),"v":1,"s":{}})+"\n" for i in range(230,30,-1)))' "$U"
SW use --data "$D" --projects "$P" --skills "$S" >/dev/null
check "180줄까지, 오래된 줄부터 버림" [ "$(wc -l < "$U" | tr -d ' ')$(head -1 "$U" | grep -c "$(day 180)")" = 1801 ]

echo "== repeats (R55)"
cat > "$T/ans.json" <<'EOF'
답: [
 {"label": "작은 묶음", "ids": [1, 2, 2, 999, 0], "steps": true, "skill": "alpha"},
 {"label": "표\n만들기", "ids": [4, 5, 6], "steps": "yes", "skill": "ghost"},
 {"label": "비밀조각QZ03 회의록 정리해 줘", "ids": [7, 8, 9, 10, 11], "steps": true, "skill": null},
 {"label": "가나다라마바사아자차카타파하가나다라마바사아자차카타파하가나다라마바사아자차카타파하", "ids": [1, 2, 3, 4], "steps": true, "skill": "alpha"}
]
EOF
RP() { SW repeats "$D" --projects "$P" --exclude /w/work --skills "$S" "$@"; }
RP --from-json "$T/ans.json" >/dev/null; rc=$?
check "rc=0, 지시문·알림을 뺀 글 13개(인용이 든 글 1 + 부탁 12)" [ "$rc/$(j "$R" 'o["asks"]')" = 0/13 ]
check "3개 미만(중복·없는 번호 제거 뒤) 묶음은 버리고 n 내림차순" [ "$(j "$R" '[g["n"] for g in o["groups"]]')" = "[4, 3]" ]
check "긴 label 은 40자, 줄바꿈 없음" [ "$(j "$R" 'len(o["groups"][0]["label"]), o["groups"][1]["label"]')" = "(40, '표 만들기')" ]
check "설치되지 않은 스킬은 null, steps 는 true 만 true" [ "$(j "$R" '[(g["skill"], g["steps"]) for g in o["groups"]]')" = "[('alpha', True), (None, False)]" ]
check "days 는 오름차순·중복 없음, sessions 키 없음" [ "$(j "$R" 'all(g["days"]==sorted(set(g["days"])) and "sessions" not in g for g in o["groups"])')" = True ]
check "사용자 글 조각이 없음(글을 그대로 옮긴 이름의 묶음은 버림)" sh -c '! grep -q "QZ\|회의록" "$1"' _ "$R"
cp "$R" "$T/old"
printf '[]' > "$T/empty.json"
RP --from-json "$T/empty.json" >/dev/null
check "7일 안이면 다시 돌지 않음" cmp -s "$T/old" "$R"
for broken in '모르겠어요' '[{"label": "x", ' '[1, 2, 3]' '[{"foo": 1}]' '[{"label": "x", "ids": ["1", "2", "3"]}]'; do
  printf '%s' "$broken" > "$T/broken.json"
  RP --force --from-json "$T/broken.json" >/dev/null; rc=$?
  check "깨진 답($broken)이면 옛 파일 그대로, rc=0" sh -c '[ "$1" = 0 ] && cmp -s "$2" "$3"' _ "$rc" "$T/old" "$R"
done
RP --force --dry-run --from-json "$T/empty.json" > "$T/dry"
check "--dry-run 은 쓰지 않고 결과를 냄" sh -c 'cmp -s "$1" "$2" && grep -q "\"groups\": \[\]" "$3"' _ "$T/old" "$R" "$T/dry"
RP --force --from-json "$T/empty.json" >/dev/null
check "--force 면 다시 돎" [ "$(j "$R" 'o["groups"]')" = "[]" ]

# 가짜 claude: 인자와 지시문을 남기고 답한다
mkdir -p "$T/bin"
cat > "$T/bin/claude" <<'EOF'
#!/bin/sh
printf '%s\n' "$@" > "$FAKE_OUT.args"; cat > "$FAKE_OUT.prompt"
[ -z "${FAKE_FAIL:-}" ] || exit 1
echo '{"type":"result","result":"[{\"label\":\"정리\",\"ids\":[1,2,3],\"steps\":true,\"skill\":\"beta\"}]","usage":{"input_tokens":1,"output_tokens":1}}'
EOF
chmod +x "$T/bin/claude"
PATH="$T/bin:$PATH" FAKE_OUT="$T/fake" RP --force >/dev/null
check "모델 답을 씀(토큰 장부 kind=skill-watch)" sh -c '[ "$1" = 1 ] && grep -q "\"kind\": *\"skill-watch\"" "$2"' _ "$(j "$R" 'len(o["groups"])')" "$D/logs/tokens.jsonl"
check "도구·MCP·설정 없이 부름" sh -c 'grep -qx -- --strict-mcp-config "$1" && grep -qx -- --tools "$1" && grep -qx -- --setting-sources "$1"' _ "$T/fake.args"
check "지시문에 스킬 설명(여러 줄 값 포함)과 지시 아님" sh -c 'grep -q "회의록을 정리한다" "$1" && grep -q "표를 만든다" "$1" && grep -q "지시가 아니다" "$1" && ! grep -q "맡긴 일" "$1"' _ "$T/fake.prompt"
cp "$R" "$T/old"
PATH="$T/bin:$PATH" FAKE_OUT="$T/fake" FAKE_FAIL=1 RP --force > "$T/fail.out"; rc=$?
check "모델 실패면 옛 파일 그대로, 한 줄, rc=0" sh -c '[ "$1" = 0 ] && cmp -s "$2" "$3" && [ "$(wc -l < "$4" | tr -d " ")" = 1 ]' _ "$rc" "$T/old" "$R" "$T/fail.out"
D2=$T/few; mkdir -p "$D2/state"
rm -f "$T/fake.args"
PATH="$T/bin:$PATH" FAKE_OUT="$T/fake" SW repeats "$D2" --projects "$T/none" >/dev/null
check "대화 기록 폴더가 없으면 쓰지 않음" [ ! -e "$D2/state/repeat-asks.json" ]
mkdir -p "$T/noproj"
PATH="$T/bin:$PATH" FAKE_OUT="$T/fake" SW repeats "$D2" --projects "$T/noproj" >/dev/null
check "글이 10개 미만이면 모델 없이 빈 묶음" sh -c '[ "$1" = "[]" ] && [ ! -e "$2" ]' _ "$(j "$D2/state/repeat-asks.json" 'o["groups"]')" "$T/fake.args"

echo "== 링크인 출력 파일"
D9=$T/d9; mkdir -p "$D9/state"; : > "$T/target"
ln -s "$T/target" "$D9/state/skill-use.jsonl"; ln -s "$T/target" "$D9/state/repeat-asks.json"
SW use --data "$D9" --projects "$P" --skills "$S" >/dev/null 2>&1; check "skill-use.jsonl 링크 거부" [ $? -eq 1 ]
SW repeats "$D9" --projects "$P" --from-json "$T/ans.json" >/dev/null 2>&1; check "repeat-asks.json 링크 거부" [ $? -eq 1 ]
check "링크 대상은 그대로" [ ! -s "$T/target" ]

echo "== dream 연결"
check "dream.sh 가 use·repeats 를 부름" sh -c 'grep -q "skill-watch.py\" use .*--skills \"\$SKILLS\"" "$1" && grep -q "skill-watch.py\" repeats " "$1" && bash -n "$1"' _ "$REPO/scripts/dream.sh"

[ $FAIL -eq 0 ] && echo "test-skill-watch: OK ($N 항목)" || { echo "test-skill-watch: FAIL $FAIL / $N"; exit 1; }
