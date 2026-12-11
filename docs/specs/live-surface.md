# 살아 있는 읽기 화면 (maru-surf/1)
에이전트가 마루 전용 MCP 도구로 id 붙은 「단계」 부품을 내보내고, 같은 id 로 상태를 고치면 읽기 화면이 그 부품만 바꿔 그린다. Claude Code 기록 형식에 묶이지 않은 마루 자체 규칙이다. 1단계 부품은 `steps` 와 `note` 둘이다.

## 약속
- R1. 에이전트의 출력은 op 한 줄 JSON(`v:1`)을 `data/state/app/<MARU_APP_SESSION>.surf.jsonl` 에 덧붙이는 것뿐이다. 앱이 이 파일을 읽어 그린다. 대화 기록(`talk.jsonl`)과 섞지 않는다.
- R2. 서버(`scripts/surface_mcp.py`)는 환경(`MARU_APP_SESSION`)이 없거나 id 형식이 틀리거나 크기·종류가 어긋나면 오류 결과를 돌려주고 아무것도 쓰지 않는다. 성공 결과는 짧은 `ok` 다.
- R3. 파일은 모드 600, `O_NOFOLLOW`, 폴더·파일이 링크이거나 내 소유가 아니면 쓰지 않는다. 서버 프로세스마다 첫 쓰기 때 `{"v":1,"op":"hello","pid":<서버 pid>,"at":<ms>}` 를 한 번 쓴다(다시 띄운 서버가 옛 pid 아래에 이어 쓰지 않게). 쓰고 나서 1MB 를 넘게 되면 쓰기 전에 갈아엎는다: hello + 최근 put·patch 꼬리(512KB 이하, 잘린 첫 줄과 옛 hello 는 뺀다) + 새 줄. 갈아엎은 뒤의 patch 가 앞의 put 을 잃지 않게 하려는 것이다. 서버는 steps 항목 수(40)·label(80자)·state 값도 확인해 틀리면 오류를 돌려준다.
- R4. 앱은 일반 파일, 내 소유, 링크 아님, 1MB 이하일 때만 읽는다. 마지막 hello 의 pid 가 그 작업 공간 pty 의 후손일 때만 믿는다(`askAncestorWalk`, `ask-hook.md` R7 과 같은 확인). 결과는 hello 마다 한 번만 확인해 기억한다.
- R5. 판정은 엔진 무관 순수 함수(`app/lib/surface-proto.js`)에 둔다. id 규칙은 `[a-z0-9][a-z0-9_-]{0,31}`(서피스 s, 부품, 항목 모두), 한 줄 상한 64KB.
- R6. 실패한 op 는 서피스를 바꾸지 않는다(`dropped` 만 센다). 한도: 서피스 8개/턴, 부품 40개/서피스, steps 항목 40개, patch 40개/호출. 넘친 것은 버리고 `dropped` 를 센다. 글자 한도는 UTF-16 단위(label 80, note 120, text 300, title 60).
- R7. 부품 종류는 `steps` 와 `note` 뿐이다. 다른 종류는 버린다. patch 가 바꾸는 필드는 steps 항목의 `state`·`note`·`label`, steps 부품의 `title`, note 의 `text` 뿐이다. 그 밖의 필드는 무시한다.
- R8. 턴은 질문 항목 시각 ~ 다음 질문 항목 시각이다. 알림 줄(`sys`)은 경계가 아니고, 앞 턴에 답변 항목이 아직 없으면 그 뒤 질문(작업 중에 끼워 보낸 글)도 경계가 아니다(진행 중인 서피스가 굳지 않게). 그 창의 op 만 적용한다(`surfBuild`). 끝난 턴(답변 항목이 있거나 다음 질문이 있음)은 `surfFreeze` 로 `wait`·`run` 항목을 `unk`(확인 안 됨)로 바꾼다. 신호 없이 `ok` 로 바꾸지 않는다(거짓 체크 금지).
- R9. 읽기 화면은 서피스를 그 턴 답변 뒤(진행 중인 턴이면 마지막 대화 아래, 작업 중 표시 위)에 그린다. 출처 표지 「에이전트가 만든 화면」과 강조 규칙(`surface-block.md` R4·R12·R13)을 따른다. 상태색은 아이콘·글자에만 쓴다.
- R10. 갱신은 부분 교체다. 부품·항목 DOM 에 키를 달고, 항목별 직렬화 값이 바뀐 노드만 바꾼다. 목록 전체를 다시 그리지 않는다(스크롤이 튀지 않는다). 상태 아이콘만 150ms 로 나타나고, `prefers-reduced-motion` 이면 없다.
- R11. 글은 `textContent` 로만 넣고, 색은 `style.css` 의 `:root` 변수만 쓴다. 문구는 `i18n.js` 의 `read.live.*` 한·영.
- R13. 글에 `"hello"` 가 든 put·patch 는 경계가 아니다(op 종류가 hello 인 줄만). 부품이 하나도 들지 않고 title 도 없는 put 은 새 서피스를 만들지 않는다. 같은 id 의 부품 종류가 바뀌면 DOM 을 새로 만든다(키에 종류를 넣는다).
- R14. surf 파일은 상태 파일과 함께 지운다(`removeStateFile`: pty 를 다시 띄울 때·작업 공간을 닫을 때, `cleanOldStateFiles`: 오래된 것). 알려진 한계: 세션 값(`MARU_APP_SESSION`)이 pty 마다 새로 정해지므로 앱이나 pty 를 다시 띄우면 지난 턴의 서피스는 남지 않는다. 다시 띄운 뒤에도 남기려면 Stop 훅이 굳은 스냅숏을 대화 기록에 표지로 적는 일이 필요하다(다음 단계).
- R12. 서버는 화면 블록 지시문을 붙이는 세션(`surf_want=1`)에만 `--mcp-config` 로 붙는다. `MARU_NO_SURFACE_MCP=1` 이면 붙이지 않는다. 지시문 `prompts/read-surface.md` 는 건드리지 않는다(5000바이트 한도). 사용법은 도구 설명에 있다.

## 흐름
1. `maru-claude.sh` 가 서버 "maru" 를 `--mcp-config` 로 붙이고 도구 둘을 `permissions.allow` 에 넣는다.
2. 에이전트가 3단계 이상의 일을 시작할 때 `surface_put` 으로 steps 를 내고, 단계 시작·끝마다 `surface_patch`(묶어서)로 고친다. 마지막 답변 전에 남은 단계를 ok/fail/skip 으로 정리한다.
3. 서버가 op 한 줄을 surf 파일에 덧붙인다.
4. 렌더러가 1초마다 `talk:get` 을 부르면 main(`readSurfOf`)이 파일을 읽는다(mtime·크기·대화 꼬리로 캐시). 대화가 그대로여도 `surf` 를 실어 보낸다.
5. main 은 턴마다 `surfBuild` → 끝난 턴은 `surfFreeze` 로 `surf:[{at,snap}]` 를 만든다.
6. 렌더러(`readLiveSet`)가 턴 목록이 같으면 상자 안만 맞추고(`readLiveFill`), 달라지면 `readRender` 로 자리를 다시 정한다.

## op 문법
| op | 필드 | 뜻 |
|---|---|---|
| hello | `pid`, `at` | 파일 첫 줄(서버 pid). 마지막 hello 이후만 쓴다 |
| put | `s`, `at`, `title?`, `parts` | 서피스를 만들거나 부품을 id 기준 upsert(새 id 는 끝에) |
| patch | `s`, `at`, `patches:[{id,set}]` | `id` 는 `부품id` 또는 `부품id.항목id`. `set` 은 R7 의 필드만 |

| 부품 | 모양 |
|---|---|
| steps | `{id,t:"steps",title?,items:[{id,label,state,note?}]}`, state: wait·run·ok·fail·skip(화면에서는 굳은 항목에 unk 가 더해진다) |
| note | `{id,t:"note",text}` |

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| surf-mcp-append | scripts/surface_mcp.py | `def append_op(op):` | op 한 줄을 안전하게 덧붙인다 |
| surf-mcp-wire | scripts/maru-claude.sh | `mpy=$(find_py)` | 서버와 도구 허용을 붙인다 |
| surfp-parse | app/lib/surface-proto.js | `function surfOpParse(line) {` | 한 줄을 검증된 op 로 |
| surfp-apply | app/lib/surface-proto.js | `function surfApply(store, op) {` | put·patch 적용, 실패 op 는 무변경 |
| surfp-build | app/lib/surface-proto.js | `function surfBuild(src, sinceMs, untilMs) {` | 시각 창의 스냅숏 |
| surfp-freeze | app/lib/surface-proto.js | `function surfFreeze(snap) {` | 끝난 턴을 unk 로 굳힌다 |
| live-surf-main | app/main/read-send.js | `async function readSurfOf(w, items) {` | 파일 읽기·pid 조상 확인·턴별 스냅숏 |
| live-surf-fill | app/renderer/renderer-read.js | `function readLiveFill(root, snap, fade) {` | 키별 부분 교체로 그린다 |

### 조심할 곳 (@MX:WARN)
| 자리 | 파일 | 붙일 자리 | 이유 |
|---|---|---|---|
| surf 파일 쓰기 | scripts/surface_mcp.py | `def append_op(op):` | 링크·남의 소유 파일에 쓰면 화면이 위장된다 |
| pid 확인 | app/main/read-send.js | `async function readSurfOf(w, items) {` | 확인 없이 믿으면 다른 프로세스의 파일이 에이전트 화면으로 보인다 |

## 파일과 데이터
- 파일: `data/state/app/<MARU_APP_SESSION>.surf.jsonl`. 환경 변수 `MARU_APP_SESSION`, `MARU_SURF_DIR`(상태 폴더, 래퍼가 넣는다), `MARU_NO_SURFACE_MCP=1`(끔).
- 허용 도구: `mcp__maru__surface_put`, `mcp__maru__surface_patch`(`.claude/settings.json` 과 래퍼의 `--settings`).
- 개발 화면: `MARU_APP_UI=readsurflive`(끝난 턴 하나는 확인 안 됨으로 굳고, 진행 중인 턴은 시간에 따라 빌드·시험이 바뀐다. 가상 데이터).
- IPC: `talk:get` 응답의 `surf`.

## 시험
- `app/tests/read-surface.js`: 검증 거부, upsert 순서, 항목 패치, 실패 op 무변경, 상한, 시각 창, freeze, 연결(원문 검사).
- `scripts/test-surface-mcp.sh`: initialize → tools/list → tools/call, 거부, 링크 거부, 갈아엎기, 래퍼 배선.
- 시험이 못 보는 것: 실제 모델이 도구를 제때 쓰는지, 실제 화면의 부분 교체와 스크롤. 실제 앱에서 보지 못함.

## 이력
docs/plans 에 아직 절이 없다(1.6.0 기능, 1단계).
