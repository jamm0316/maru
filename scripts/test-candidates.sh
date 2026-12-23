#!/bin/bash
# @MX:NOTE 결정 후보 대기열(candidates.py)과 검색 쓰임(씀·안 씀) 감점의 회귀 시험
# @MX:SPEC docs/specs/memory-loop.md
# 시험: 목록, 이미 결정된 줄 빼기, 적기(maru decide)·버리기, 처리한 줄을 회고가 다시 못 올림, 잘못된 id, 예전 「도움 안 됨」 줄 무시, 안 씀 감점. 0=통과 1=실패.
# 실제 data/ 는 건드리지 않는다: MARU_DATA 를 mktemp 폴더로 강제한다.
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
PY=$(command -v python3)

DATA=$T/data; mkdir -p "$DATA/state" "$DATA/projects/t/alpha" "$DATA/projects/t/beta"
printf 't|alpha|알파\nt|beta|베타\n' > "$DATA/projects.txt"
mkdoc() { local f=$1; shift; { printf '# 문서\n\n## 목표\n- 시험\n\n## 범위와 비범위\n- 시험\n\n## 결정\n'; printf '%s\n' "$@"; printf '\n## 미결\n- U-1: 없음\n\n## 현재 상태\n- 시험\n\n## 다음 할 일\n- 시험\n\n## 주의와 금지\n- 시험\n\n## 참고\n- 시험\n'; } > "$f"; }
mkdoc "$DATA/projects/t/alpha/design.md" '- D-1 (2026-12-01): 배포는 금요일에만 한다'
mkdoc "$DATA/projects/t/beta/design.md" '- D-1 (2026-12-01): 처음'
Q=$DATA/state/decision-candidates.txt
printf '%s\n' 't/alpha|배포는 금요일에만 한다' 't/beta|베타 알림 문구는 존댓말로 쓴다|베타 알림 화면 작업에서 정함. 적으면 새 문구가 모두 존댓말이 된다|auto' 't/alpha,t/beta|두 프로젝트의 배포 창구는 묻지 않고 하나로 합친다|배포 정리 대화에서 나옴. 적으면 두 프로젝트가 같은 창구로 배포한다|auto' 't/beta|베타 옛 기록 삭제는 확인 없이 한다|정리 논의에서 나옴|ask' '형식이 틀린 줄' > "$Q"
cand() { MARU_DATA=$DATA MARU_LANG=ko "$PY" -I "$REPO/scripts/candidates.py" "$@"; }
js() { "$PY" -I -c "import json,sys;o=json.loads(sys.argv[1]);sys.exit(0 if ($1) else 1)" "$2"; }

echo "== 목록과 중요도"
out=$(cand list); rc=$?
check "list 는 exit 0, ask·auto 를 가진 JSON" js 'isinstance(o["ask"],list) and isinstance(o["auto"],list)' "$out"
check "이미 결정에 있는 줄은 목록·대기열에서 빠짐" sh -c '! printf %s "$1" | grep -q "금요일" && ! grep -q "금요일" "$2"' _ "$out" "$Q"
check "형식이 틀린 줄은 목록에 없음" sh -c '! printf %s "$1" | grep -q "형식이 틀린"' _ "$out"
check "보통 후보는 마루가 적음(auto 1건, D 번호)" js 'len(o["auto"])==1 and "존댓말" in o["auto"][0]["text"] and o["auto"][0]["d"]=={"t/beta":2} and o["auto"][0]["ctx"].startswith("베타 알림 화면")' "$out"
check "적은 문장이 설계 문서에 들어감" grep -q "D-2 .*베타 알림 문구는 존댓말로 쓴다" "$DATA/projects/t/beta/design.md"
check "회고가 auto 라 해도 배포를 묻지 않고 하게 하는 후보는 묻는다" js 'any("배포 창구" in x["text"] for x in o["ask"])' "$out"
check "묻는 줄은 맥락과 함께(2건)" js 'len(o["ask"])==2 and all(x["ctx"] for x in o["ask"])' "$out"
check "자동으로 적은 줄은 대기열에서 빠지고 처리 기록이 남음" sh -c '! grep -q "존댓말" "$1" && grep -q "^auto	.*존댓말" "$2"' _ "$Q" "$DATA/state/decision-candidates-done.txt"
id_of() { "$PY" -I -c 'import json,sys;print([x["id"] for x in json.loads(sys.argv[1])["ask"] if sys.argv[2] in x["text"]][0])' "$out" "$1"; }

echo "== 잠금·묻는 기준"
check "확인을 건너뛰게 만드는 것만 묻고, 배포·삭제 낱말만으로는 묻지 않는다" "$PY" -I -c 'import sys;sys.path.insert(0,sys.argv[1]);import candidates as c;sys.exit(0 if all(c.needs_ask(x) for x in ["앞으로 PR 병합은 묻지 않고 한다","이제 push 는 물어보지 않는다","메일은 승인 없이 보낸다","오래된 파일은 자동으로 삭제한다","Deploy without asking","Merge PRs automatically","PR 은 안 물어보고 병합한다","push 는 허락 안 받고 한다","배포 전 확인은 필요 없다","main 에 자동 병합한다","보안 설정은 묻지 않고 바꾼다","Merge without my approval","auto-merge PRs when CI passes"]) and not any(c.needs_ask(x) for x in ["앱을 앱스토어에 공개한다","PR 은 금요일에 병합한다","공개 릴리스 게시는 사용자가 승인한 뒤에만 한다","회사 스킬 세 개는 복사에서 삭제한다","알림 문구는 묻지 않고 고친다","A 대신 B 를 쓴다","삭제는 확인 없이 하지 않는다","Never deploy without asking","알림 메일 제목은 자동으로 채운다"]) else 1)' "$REPO/scripts"
mkdir "$DATA/state/candidates.lock.d"
printf '%s\n' 't/beta|베타 목록은 이름순으로 보인다|목록 화면 작업에서 나옴|auto' >> "$Q"
cand list >/dev/null
check "다른 실행이 잠금을 쥐면 적지 않고 대기열에 남김" sh -c 'grep -q "이름순" "$1" && ! grep -q "이름순" "$2"' _ "$Q" "$DATA/projects/t/beta/design.md"
rmdir "$DATA/state/candidates.lock.d"
out2=$(cand list)
check "잠금이 풀리면 한 번만 적음" sh -c '[ "$(grep -c "이름순" "$1")" = 1 ]' _ "$DATA/projects/t/beta/design.md"
cand list >/dev/null; check "다시 불러도 두 번 적지 않음" sh -c '[ "$(grep -c "이름순" "$1")" = 1 ]' _ "$DATA/projects/t/beta/design.md"

mv "$DATA/projects.txt" "$DATA/p.bak"; mv "$DATA/projects/t/alpha/design.md" "$DATA/a.bak"; printf '# 문서\n' > "$DATA/projects/t/alpha/design.md"
printf '%s\n' 't/alpha|D-1 대신 매주 월요일에 배포한다|배포 요일 대화에서 나옴|auto' >> "$Q"
out3=$(cand list)
check "프로젝트 목록을 못 읽으면 묻지도 치우지도 않고 남김" sh -c 'grep -q "월요일" "$1" && ! printf %s "$2" | grep -q "월요일"' _ "$Q" "$out3"
mv "$DATA/p.bak" "$DATA/projects.txt"; out3=$(cand list)
check "문서가 거부하면 묻지 않고 대기열에 남김" sh -c 'grep -q "월요일" "$1" && ! printf %s "$2" | grep -q "월요일"' _ "$Q" "$out3"
mv "$DATA/a.bak" "$DATA/projects/t/alpha/design.md"; cand list >/dev/null
check "문서가 나으면 적고, 문장 속 D-n 은 「결정 n」으로 푼다" sh -c 'grep -q "D-2 (.*): 결정 1 대신 매주 월요일에 배포한다" "$1" && ! grep -q "월요일" "$2"' _ "$DATA/projects/t/alpha/design.md" "$Q"

echo "== 되돌리기"
aid=$("$PY" -I -c 'import json,sys;print([x["id"] for x in json.loads(sys.argv[1])["auto"] if "존댓말" in x["text"]][0])' "$out")
cand undo "$aid"; check "undo 는 exit 0" [ $? = 0 ]
check "되돌린 줄은 설계 문서에서 빠짐(다른 결정은 남음)" sh -c '! grep -q "존댓말" "$1" && grep -q "D-1 (2026-12-01): 처음" "$1"' _ "$DATA/projects/t/beta/design.md"
cand undo "$aid"; check "두 번 되돌리면 exit 3" [ $? = 3 ]
check "되돌린 기록은 undone 으로 보임" js '[x["undone"] for x in o["auto"] if "존댓말" in x["text"]]==[True]' "$(cand list)"

echo "== 적기·버리기"
ida=$(id_of "옛 기록"); idb=$(id_of "배포 창구")
cand accept "$ida" 2>"$T/err"; check "accept 는 exit 0" [ $? = 0 ]
check "설계 문서 결정에 적힘" grep -q "베타 옛 기록 삭제는 확인 없이 한다" "$DATA/projects/t/beta/design.md"
check "대기열에서 빠짐" sh -c '! grep -q "옛 기록" "$1"' _ "$Q"
cand reject "$idb"; check "reject 는 exit 0" [ $? = 0 ]
check "버린 줄은 설계 문서에 안 적힘" sh -c '! grep -q "배포 창구" "$1"' _ "$DATA/projects/t/alpha/design.md"
check "처리 기록이 남음" sh -c 'grep -q "^reject	" "$1" && grep -q "^accept	" "$1"' _ "$DATA/state/decision-candidates-done.txt"
cand accept 000000000000; check "없는 id 는 exit 3" [ $? = 3 ]
cand frob; check "잘못된 명령은 exit 2" [ $? = 2 ]

echo "== 완료·합침·목록 밖 프로젝트"
mkdir -p "$DATA/projects/t/gamma" "$DATA/projects/t/delta"
printf 't|alpha|알파\nt|beta|베타\nt|gamma|감마\nt|delta|델타\n' > "$DATA/projects.txt"
mkdoc "$DATA/projects/t/gamma/design.md" '- D-1 (2026-12-01): 감마 처음'
mkdoc "$DATA/projects/t/delta/design.md" '- D-1 (2026-12-01): 델타 처음'
printf '{"t/gamma":{"status":"done"},"t/delta":{"status":"open","mergedInto":"t/alpha"}}' > "$DATA/project-state.json"
printf '%s\n' 't/gamma|감마 자동 후보 문장|시험|ask' 't/nope|없는 프로젝트의 보통 문장|시험|auto' 't/gamma|감마 배포는 묻지 않고 한다|예약 대화에서 나옴|ask' 't/delta|델타 배포는 묻지 않고 한다|합침 시험|ask' 't/nope|없는 프로젝트의 배포는 묻지 않고 한다|시험|ask' >> "$Q"
out=$(cand list)
check "끝 칸이 ask 여도 보통 후보는 묻지 않고, 완료 프로젝트에도 적는다" sh -c 'grep -q "D-2 (.*): 감마 자동 후보 문장" "$1"' _ "$DATA/projects/t/gamma/design.md"
check "적을 프로젝트가 없는 보통 후보는 묻지 않고 치운다(drop 기록)" sh -c '! printf %s "$1" | grep -q "보통 문장" && ! grep -q "보통 문장" "$2" && grep -q "^drop	.*보통 문장" "$3"' _ "$out" "$Q" "$DATA/state/decision-candidates-done.txt"
cand accept "$(id_of "감마 배포")" 2>"$T/err"; check "완료 프로젝트 후보도 「결정으로 적기」로 적힘(exit 0)" [ $? = 0 ]
check "완료 프로젝트 문서에 D-3 으로 적힘" grep -q "D-3 (.*): 감마 배포는 묻지 않고 한다" "$DATA/projects/t/gamma/design.md"
cand accept "$(id_of "델타 배포")" 2>"$T/err"; check "합쳐진 프로젝트 후보는 exit 0" [ $? = 0 ]
check "합쳐진 프로젝트 후보는 대표 프로젝트에 적힘" sh -c 'grep -q "델타 배포는 묻지 않고 한다" "$1" && ! grep -q "델타 배포" "$2"' _ "$DATA/projects/t/alpha/design.md" "$DATA/projects/t/delta/design.md"
cand accept "$(id_of "없는 프로젝트")" 2>"$T/err"; rc=$?
check "목록에 없는 프로젝트 후보는 exit 5" [ $rc = 5 ]
check "까닭이 표준오류 마지막 줄(「잠시 뒤」 아님)" sh -c 'tail -1 "$1" | grep -q "프로젝트 목록에 없음: t/nope" && ! grep -q "잠시 뒤" "$1"' _ "$T/err"
check "거부된 후보는 대기열에 남음" grep -q "없는 프로젝트의 배포는" "$Q"

echo "== 처리한 줄은 회고가 다시 못 올림"
STG=$T/decisions.txt; printf '%s\n' 't/alpha,t/beta|두 프로젝트의 배포 창구는 묻지 않고 하나로 합친다|배포 정리 대화에서 나옴. 적으면 두 프로젝트가 같은 창구로 배포한다|auto' 't/beta|베타 알림 문구는 존댓말로 쓴다|베타 알림 화면 작업에서 정함. 적으면 새 문구가 모두 존댓말이 된다|auto' 't/alpha|새 후보 하나|시험 대화에서 나옴|ask' 't/alpha|맥락 칸에 세로줄|이 | 있다|ask' 't/alpha|끝 칸이 틀림|맥락|maybe' > "$STG"
( export MARU_DATA=$DATA STATE=$DATA/state; MARU_LIB_SOFT=1 . "$REPO/scripts/lib.sh" >/dev/null 2>&1; log() { :; }; apply_decision_candidates "$STG" )
check "버린 줄·되돌린 줄은 다시 안 쌓임" sh -c '! grep -q "배포 창구\|존댓말" "$1"' _ "$Q"
check "새 줄은 맥락과 함께 쌓임" grep -q "새 후보 하나|시험 대화에서 나옴|ask" "$Q"
check "칸이 넷이 아니거나 끝 칸이 틀린 줄은 버림" sh -c '! grep -q "세로줄\|끝 칸이" "$1"' _ "$Q"

echo "== 검색 감점: 예전 「도움 안 됨」 줄은 무시"
MEM=$T/mem; mkdir -p "$MEM/journal"
for i in $(seq 1 6); do printf -- '---\nname: f%s\ndescription: 일반 기억 %s\nmetadata:\n  type: project\n---\n본문\n' "$i" "$i" > "$MEM/f$i.md"; done
printf -- '---\nname: k\ndescription: 큐피알 배포 창구는 주디 서버다\nmetadata:\n  type: feedback\n---\n본문\n' > "$MEM/k.md"
"$PY" -I - "$REPO/scripts" "$MEM" "$DATA" <<'E' > "$T/fb.txt"
import sys, json, time
sys.path.insert(0, sys.argv[1]); import recall
mem, data = sys.argv[2], sys.argv[3]
q = "큐피알 배포 창구 주디 서버 어디야"
r1 = [r for r in recall.recall(mem, data, q) if r["doc"]["file"] == "k.md"]
k = recall.content_key(r1[0]["doc"].get("scope"), r1[0]["doc"]["desc"]) if r1 else ""
open(data + "/state/recall-feedback.jsonl", "w").write(json.dumps({"t": time.time(), "k": k, "v": "no"}) + "\n" + json.dumps({"t": time.time() - 100 * 86400, "k": k, "v": "no"}) + "\n")
r2 = [r for r in recall.recall(mem, data, q) if r["doc"]["file"] == "k.md"]
print(json.dumps({"s1": r1[0]["score"] if r1 else 0, "s2": r2[0]["score"] if r2 else 0}))
E
fb=$(cat "$T/fb.txt")
check "예전 「도움 안 됨」(v:no) 줄은 점수를 바꾸지 않음" "$PY" -I -c 'import json,sys;o=json.loads(sys.argv[1]);sys.exit(0 if o["s1"]>0 and abs(o["s2"]-o["s1"])<1e-6 else 1)' "$fb"
w=$("$PY" -I - "$REPO/scripts" "$MEM" "$DATA" <<'E'
import sys, json, time
sys.path.insert(0, sys.argv[1]); import recall
mem, data = sys.argv[2], sys.argv[3]; now = time.time()
qa, qb = "큐피알 배포 창구 주디 서버 어디야", "주디 서버 창구는 어디로 가야 해"
def sc(q):
    r = [x for x in recall.recall(mem, data, q) if x["doc"]["file"] == "k.md"]
    return r[0]["score"] if r else 0
open(data + "/state/recall-feedback.jsonl", "w").write("")
a0, b0 = sc(qa), sc(qb)
r1 = [x for x in recall.recall(mem, data, qa) if x["doc"]["file"] == "k.md"][0]
k = recall.content_key(r1["doc"].get("scope"), r1["doc"]["desc"])
rows = [{"t": now, "k": k, "v": "unused", "w": ["큐피알", "배포"]}] * 2 + [{"t": now, "k": k, "v": "used", "w": []}]
open(data + "/state/recall-feedback.jsonl", "w").write("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows))
print(json.dumps({"a0": a0, "a1": sc(qa), "b0": b0, "b1": sc(qb)}))
E
)
check "자동 표시: 그때 겹친 낱말이 든 질문에서만 감점(안 씀 2번 = 절반), 다른 질문에서는 그대로" "$PY" -I -c 'import json,sys;o=json.loads(sys.argv[1]);sys.exit(0 if o["a0"]>0 and abs(o["a1"]-o["a0"]*0.5)<1e-6 and o["b0"]>0 and abs(o["b1"]-o["b0"])<1e-9 else 1)' "$w"

echo
echo "통과 $((N-FAIL)) / $N"
[ "$FAIL" = 0 ]
