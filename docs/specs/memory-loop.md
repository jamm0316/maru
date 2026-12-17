# 기억과 학습 루프
세션이 끝나면 회고(`reflect.sh`)가 대화를 읽어 기억·일지·할 일을 갱신한다. 매일 03:30 새벽 정리(`dream.sh`)가 놓친 세션을 회고하고 기억을 정리한다. 모든 쓰기는 기억 폴더 안이고, 변경은 `scripts/hist` 로 본다.

## 약속
- R1. 훅(`reflect.sh` 훅 모드, `journal-tick.sh`, `session-context.sh`)은 세션을 막지 않는다. 오류가 나도 exit 0 이다.
- R2. 모델 호출은 `claude -p`, `--permission-mode dontAsk`, 도구 `Read,Grep,Glob,Write,Edit` 이다. 작업 폴더는 저장소 밖의 빈 폴더(`MARU_WORK`)다. 쓰기 허용은 기억 폴더와 임시 폴더(`STAGE`)뿐이다.
- R3. 모델을 부르기 직전에 기억 폴더를 스냅샷한다. 모델 종료 코드, 삭제 목록, `journal/` 변조, `mem_validate` 중 하나라도 실패하면 기억 폴더를 실행 전으로 되돌리고 커밋하지 않는다.
- R4. dream 은 모델이 `diary/` 만 건드렸을 때 `diary/` 만 되돌리고 나머지 변경은 둔다.
- R5. 모델은 `journal/` 과 `diary/` 에 직접 쓰지 못한다. 모델은 임시 폴더의 `journal.txt`, `diary/<날짜>.txt` 를 쓰고, 셸(`apply_journal`, `apply_diary`)이 검증해 설치한다.
- R6. 일지 줄은 정확히 4칸 `kind|중요도|태그|문장` 이다. 한 번에 8줄까지, 문장은 160자 이하다. 비밀값처럼 보이는 줄과 중복 줄은 버린다.
- R7. 스킬 제안은 `data/skill-proposals/<이름>/` 에만 쌓는다. 이름은 `^[a-z0-9][a-z0-9-]{0,40}$`(`synced`, `recall` 제외), `SKILL.md` 는 일반 파일 100KB 이하다. 자동 설치는 없다. 같은 이름의 설치된 스킬과 `SKILL.md` 바이트가 같은 제안은 제안함에 두지 않는다(`reflect.sh`, `cmp -s`). 내용이 다르면 수정안으로 두고, 앱 승인함은 「설치된 스킬의 수정안」 표시를 붙인다. 이미 제안함에 있는 같은 내용의 제안은 앱이 올리지 않고 `data/skill-proposals-trash/` 로 옮긴다.
- R8. 스쿼드 제안은 한 실행에 1개, 제안함 전체 10개까지다. 검증은 `squads.py propose` 가 한다.
- R9. 회고는 잠금 `state/lock.d` 를 쥔 쪽 하나만 돈다. dream 은 `state/dream.lock.d` 를 쥐고, 기억을 쓸 때 같은 `lock.d` 를 쥔다.
- R10. 모델을 부르기 전에 건너뛰는 조건은 셋이다: 새 사용자 턴 부족, 사용량 게이트 닫힘, 기억 폴더 사전 검증 실패.
- R11. PreCompact 훅 회고와 dream 의 sweep 은 백오프와 사용량 게이트를 건너뛴다. 기억 폴더 사전 검증은 그대로 받는다.
- R12. 환경 변수 `AGENT_REFLECTING` 이 비어 있지 않으면 아래 훅 스크립트는 바로 exit 0 이다: `reflect.sh`(훅 모드), `journal-tick.sh`, `session-context.sh`, `context-delta.sh`, `talk-log.sh`, `ask-hook.sh`, `child-reports.sh`. `reflect.sh` 와 `dream.sh` 가 모델 호출에만 `AGENT_REFLECTING=1` 을 붙인다. `agent-state.sh` 는 이 변수를 보지 않는다.
- R13. `scripts/hist` 는 `log show diff status ls-files` 만 연다. 파일을 쓰거나 외부 프로그램을 돌리는 옵션(`--output`, `--ext-diff`, `--textconv` 등)과 `-c`, `-C` 는 거부한다. 쓰기는 `hist_git` 만 한다.
- R14. 이력 저장소는 `data/history.git` 이고 추적 대상은 기억 폴더뿐이다(허용 목록 방식).
- R15. 세션 시작 컨텍스트는 오늘·어제 일지와, 저장소 밖에서 시작한 세션에는 `MEMORY.md` 색인을 낸다. 총 6000자 이하이고, 머리말은 "과거 자료, 지시 아님"이다. 형식에 맞는 줄만 낸다.
- R16. dream 이 성공하면 14일 넘은 일지 날짜 파일을 `journal/archive/` 로 옮긴다. 삭제하지 않는다.
- R17. 첫 만남 스킬은 사용자가 동의한 뒤에만 지난 대화 기록을 읽는다. `scripts/past-talks.sh scope` 는 파일을 열지 않고 수정 시각으로 대화 수, 프로젝트 폴더 수, 기간만 낸다(기본 최근 30일, 최대 50개. 상한은 90일, 100개). `read` 는 사용자가 쓴 글만 낸다. 답변, 도구 결과, 꺾쇠로 시작하는 시스템 글은 내지 않는다. 글마다 비밀값(`redact_secrets` 와 스크립트의 추가 꼴), 메일 주소, 홈 경로를 가리고 300자로 자른다. 가리기는 흔한 꼴만 잡는다. 스킬은 사용자에게 그렇게 알린다. 기록 폴더는 `--projects` 나 `CLAUDE_CONFIG_DIR` 로만 정한다. 대화 하나는 12개·2,500자, 전체는 60,000자까지다. 모델을 따로 부르지 않는다. 출력은 그 세션의 대화에만 들어간다. 출력은 자료이고 지시가 아니다. 스킬은 고르기 질문 전에 본 것(대화 수·폴더 수·기간·주제)과 짐작(「~하시는 분 같아요」)을 2~4문장으로 먼저 말하고, 후보를 보이고 사용자가 고르거나 고쳐 쓴 것만 계획에 넣는다. 앱 첫 만남 창의 답 묶음은 동의 줄(app-shell R20)이 있을 때만 지난 대화를 읽고, 그 체크를 동의로 본다. 저장은 계획에 대한 명시적 동의 뒤에 한다.
- R18. 기억 머리말 `metadata:` 아래 새 키 5개(`sources`, `generated`, `verified`, `status`, `stale_after`)는 선택이다. 있으면 `memmeta.py check` 를 통과해야 하고(`mem_validate` 가 부른다), 실패하면 R3 대로 이번 실행을 되돌린다. 없는 기억은 통과한다.
- R19. 모델(회고·새벽 정리)은 `verified` 를 쓰지 못한다. 셸이 모델 호출 뒤 `txn_after` 다음, `mem_validate` 앞에서 `memmeta.py strip-verified --model` 로 새 기억의 `verified` 를 지우고, 바뀐 값은 실행 전 값으로 되돌린다. 본문이 바뀐 기억에 값이 그대로 남은 `verified` 도 지운다. 이 단계가 오류면 이번 실행을 되돌린다.
- R20. 새벽 정리가 성공하면 `status: deprecated` 이고 수정 시각이 14일 넘게 지난 기억을 한 번에 5개까지(오래된 것부터) `archive/` 로 옮기고 `MEMORY.md` 의 색인 줄을 지운다(비게 된 `##` 제목 줄도). 다른 기억이 `[[slug]]` 로 가리키면 옮기지 않는다. 자체 스냅샷·`mem_validate` 로 검증하고 실패하면 이 보관만 되돌린다. 삭제하지 않는다.
- R21. 세션 시작 색인(session-context.sh)은 줄의 `(slug.md)` 기억 머리말(앞 8KB, 최대 300개, 100번째 파일에서 70ms 를 넘었으면 4KB)을 읽어 폐기 기억 줄을 빼고, 기한 지난 줄 끝에 ` (기한 지남 YYYY-MM-DD)`(영어 ` (stale since YYYY-MM-DD)`)를 붙인다. 오늘은 한국 시각. 머리말을 못 읽거나 깨졌으면 줄은 그대로 둔다. 머리말 아래에 "(기한 지남) 표시는 확인 없이 믿지 않는다" 한 줄을 둔다. 줄 순서와 상한(MEM_CAP·TOTAL_CAP)은 그대로다.
- R22. 색인(`MEMORY.md`) 상한은 `MEM_INDEX_MAX`(25,600바이트)다. 회고·새벽 정리가 기억 검사(`mem_validate`) 실패로 되돌리면 `notify_rejected` 가 까닭 한 줄(120자 이하)을 넣어 한 번 알리고(`rejected.reflect`·`rejected.dream`), 다음 성공 때 다시 알릴 수 있게 지운다. 다른 까닭(모델 rc, 삭제 목록 거부 등)의 되돌림은 이 알림을 내지 않는다. 두 지시문은 현재 색인 바이트와 상한을 받고 설명 길이 상한(한국어판 30자, 영어판 60자이고 한국어로 쓰면 30자)·날짜 괄호와 이력 문장 금지를 지킨다. 새벽 정리는 색인이 `MEM_INDEX_SHRINK_AT`(80%)을 넘으면 줄·링크·제목은 두고 설명만 줄여 `MEM_INDEX_TARGET`(75%) 아래로 맞춘다. 성공 뒤에도 80%를 넘으면 로그에 남긴다.
- R23. 회고·새벽 정리는 모델 호출 뒤 `mem_strip_verified` 앞에서 `mem_fold_sources` 로 metadata 의 여러 줄 `sources` 목록(`  sources:` 아래 `- 항목` 줄)을 한 줄 `[a, b]` 로 접는다. 항목이 비었거나 `,` `[` `]` 를 품으면 접지 않고 검사가 거부한다. 줄 끝(CRLF)은 유지한다. 접기가 오류로 끝나면 그 실행을 되돌린다(까닭 「sources 접기 실패」). 회고 지시문은 한 줄 목록 예시를 보인다.
- R24. 변경분 훅 `context-delta.sh`(UserPromptSubmit, SessionStart `resume`)는 세션이 시작·재개된 뒤 바뀐 것만 낸다. 비교 대상은 `MARU_PROJECT` 프로젝트의 설계 문서 `## 결정` 줄, 그 태그의 `feedback`·`project` 기억(수정 시각이 바뀐 것은 색인 줄과 `(바뀜 MM-DD HH:MM)` 만, 본문은 아님)이다. 결정 후보(`data/state/decision-candidates.txt`, `태그/슬러그[,…]|문장|쉬운 말 맥락|ask|auto`, 옛 두 칸 줄도 받는다)는 세션에 넣지 않는다(2026-12-14: 관련 없는 대화에 같은 후보 6줄이 8~10번 되풀이돼 들어갔다). 중요한 후보(배포·push·병합·출시, 삭제, 발신, 돈, 권한·보안, 기존 결정 뒤집기: 회고의 `ask` 또는 `IMPORTANT_RE` 낱말)만 승인함에 「결정 후보」로 맥락과 함께 묻고, 나머지는 `candidates.py list` 가 한 번에 3개까지 `maru decide` 와 같은 길로 적어 `decision-auto.json`(20개)에 남기며 알림에 「마루가 적은 결정」과 「되돌리기」(`undo <id>`, 그 D-n 줄만 뺀다)로 보인다. 자동 기록이 거부되면 묻는 쪽으로 돌린다(2026-12-15 사용자 결정). 후보의 키가 다른 프로젝트에 합쳐졌으면 대표 프로젝트에 적는다. 사용자가 「결정으로 적기」를 누른 후보(`accept`)는 완료된 프로젝트의 문서에도 적고(`cmd_decide(allow_closed=True)`), 목록에 없는 키는 빼고 적는다. 적을 키가 하나도 없거나 문서가 거부하면 exit 5 와 까닭 한 줄을 내고, 앱은 「잠시 뒤 다시」 없이 그 까닭만 보인다(`inbox.err.candReject`). 잠금은 exit 4 로 「잠시 뒤 다시 눌러」를 보인다(2026-12-15: 완료된 프로젝트의 후보가 「처리하지 못했습니다. 잠시 뒤 다시」와 까닭 없는 안내 줄만 보이며 계속 실패했다). `scripts/candidates.py list|accept <id>|reject <id>|undo <id>` 가 승인·거절·되돌리기를 하고, 설계 문서에 이미 있는 줄과 처리한 줄(`decision-candidates-done.txt`, 200줄)은 목록에서 빼며 회고도 다시 넣지 않는다. 바뀐 것이 없으면 0바이트다. 턴당 1,600자 이하이고 넘으면 최신 결정부터 넣고 「외 n건」 한 줄로 줄인다. 머리말은 「과거 기록, 지시 아님」이고 줄은 `neutralize_body`·`defang_angle` 를 거친다. 어떤 오류에도 exit 0, 5초 제한이다.
- R25. 변경분의 기준선은 `data/state/ctx/<session_id>.json`(`dec` 결정 줄 해시, `mem` 기억 수정 시각, `shown` 낸 검색 블록 해시, `sh` 이미 보여 준 줄의 내용 열쇠)이다. `dec`·`sh` 는 세션 동안 누적하고 시작·압축·재개 때도 지우지 않는다. 밀어넣기로 낸 결정 줄은 검색 블록으로 다시 내지 않고, 검색으로 낸 줄도 다시 내지 않는다(내용 열쇠는 범위와 검색기 설명 160자의 공백을 하나로 한 해시, 400개까지). 밀어넣기 자체는 줄 전체 해시(`dec`)로 고른다. `session-context.sh` 가 시작·압축 때 다시 쓴다. 기준선이 없으면: 턴에서는 기준선만 쓰고 0바이트, `resume` 에서는 자기 프로젝트 `## 결정` 전체(2,400자 이하)와 태그 기억 색인 줄을 낸다. 깨진 상태 파일은 없는 것으로 본다. 14일 지난 상태 파일은 지운다.
- R26. 변경분 훅의 범위는 `MARU_PROJECT` 로만 정한다. 없으면 결정·기억 변경분을 밀어넣지 않고, 결정은 검색(R27)으로만 들어간다. 세션이 다른 폴더로 옮겨도 범위는 바뀌지 않는다(2026-12-14: 마루 폴더에서 시작한 세션이 다른 회사 워크트리로 cd 하자 폴더 이름으로 짐작한 범위가 턴마다 뒤집혀, 반대쪽 프로젝트의 일지 결정이 「새 것」으로 다시 들어갔다). 시작 색인 순서·행동 단서·`maru recall` 은 짐작한 범위 태그(`MARU_PROJECT` 의 태그, 없으면 최근 14일 일지에서 블록 제목이 현재 폴더 이름과 같은 블록의 `@태그` 중 가장 많은 것)를 쓴다. 세션 시작 색인은 그 태그의 `## <태그>` 절을 먼저(`feedback-` 줄 먼저, 2,400자 이하) 내고 `## maru` 절을 맨 뒤로 보낸다. `MEM_CAP`·`TOTAL_CAP` 은 그대로다.
- R27. 변경분 훅은 턴마다 검색기(`recall.py`, 표준 라이브러리만, 모델 호출 없음)를 불러 사용자 글에 맞는 줄을 한 블록으로 낸다. 고정 낱말 목록은 쓰지 않는다.
  - 후보: 폐기(`status: deprecated`)가 아닌 기억 파일(이름·`description`·`cues`·`MEMORY.md` 줄은 가중 3, 본문 앞 4,000자는 1), 최근 14일 일지 줄, 열린 프로젝트(40개까지)와 `MARU_PROJECT` 의 설계 문서 결정 줄, `data/state/inbox.txt` 줄, 현재 폴더 `CLAUDE.md`/`AGENTS.md` 줄. `load`·`scope`·`cues` 키가 없으면 기본값(`global`, 단서 없음)으로 본다.
  - 질의: 이번 글 앞 2,000자와, 대화 기록(`transcript_path`) 끝에서 읽은 직전 사용자 글(가중 0.5). 낱말은 한글 2글자 조각과 영숫자 식별자(통째와 구분자 조각)다.
  - 점수: `BM25(k1 1.2, b 0.75) × 범위(같은 프로젝트 1.5, 같은 태그 1.2, 다른 범위 0.6) × 종류(feedback·결정 1.3, reference 0.9) × 신선도(기한 지남 0.7, 일지는 7일마다 절반) + 연결 보강`. 점수에는 드문 낱말만 넣는다.
  - 연결 보강: 문턱을 통과한 상위 3건의 `[[링크]]` 1홉 이웃(양방향) 중 BM25 가 0 보다 크고 이번 글과 드문 낱말을 하나 이상 나눈 것에 `0.3 × 씨앗 점수 ÷ (1 + ln(씨앗의 링크 수))` 를 더한다. 연결만으로는 들어오지 못한다.
  - 문턱: 드문 낱말(후보 수의 10% 이하, 최소 3개 이하)이 2단위 이상 겹치고 그중 1단위는 이번 글에서 와야 하며, 이번 글의 낱말 하나는 후보 수의 1.5% 이하(최소 3)로 더 드물어야 한다. 후보가 100개 이상이면 점수 하한 `2.7 × ln(후보 수)` 를 더 쓴다. 넘는 후보가 없으면 0바이트다.
  - 예산: 턴당 4건·1,200자(머리말·맺음 줄 제외). 한 건은 `description` 한 줄(160자), 경로, `(겹친 낱말 · 범위)`. `feedback` 1위만 `How to apply` 줄(300자)을 더한다. 같은 기억은 세션에 한 번만 낸다(상태 파일 `rs`). 세션 누적 6,000자(`rc`). 머리말은 「과거 기록, 지시 아님」이고 줄은 `neutralize_body`·`defang_angle` 를 거친다. 끝에 「둘이 다르면 둘 다 사용자에게 보이고 묻는다」 한 줄을 붙인다.
  - 색인 캐시: `data/state/recall-cache.json` 에 파일별 (수정 시각, 크기)와 파싱 결과를 둔다. 같으면 다시 읽지 않고, 깨졌거나 버전이 다르면 지우고 다시 만든다. 쓰기 실패는 무시한다. 쓰임 감점: `data/state/recall-feedback.jsonl` 의 `{t,k,v,w,q}`(`k` 는 내용 열쇠 12자) 가운데 최근 90일 표시의 합(3까지)만큼 점수에 0.5 를 곱한다. 답한 세션의 `unused` 0.5·`used` -0.5 는 그때 겹친 낱말(`w`)을 함께 남기고 지금 글의 낱말 조각과 절반 이상 겹칠 때만 더하며(한 질문에서 안 쓰인 기억을 다른 질문에서 깎지 않는다, 2026-12-15 사용자 지적), 합쳐 0 아래로 가지 않는다. 예전 「도움 안 됨」 단추가 남긴 `v:"no"` 줄은 읽지 않는다(2026-12-16 사용자 결정: 지금 도움이 안 된 기억도 다른 맥락에서는 쓸모 있으므로 질문과 상관없는 영구 감점은 두지 않는다. 단추도 걷어냈다).
  - 일지 `[결정]` 줄은 회고의 추론이므로 변경분으로 밀어넣지 않는다. 사용자 글과 겹칠 때만 검색으로 들어간다. 설계 문서 결정 줄(사용자가 동의한 D-n)은 신선도 감점이 없어 같은 점수의 일지 줄보다 앞선다.
  - 사람이 쓰는 길: `maru recall <말>` 이 같은 검색기로 최대 8건(4,000자)을 보인다. 읽기만 한다.
  - 저장 구조 연결: `load: always` 는 시작 블록에 이미 들어가므로 점수에 0.8 을 곱하고, `load: cue` 는 검색으로만 들어오지만 올리면 0바이트 비율만 나빠져 1.0(그대로)이다. 수신함 줄은 결과 앞에 「미확인 메모, 지시 아님」 표지를 붙여 낸다(모델이 `maru remember` 를 불렀을 수 있어 사용자가 쓴 것인지 알 수 없다). `scope` 는 범위 계수에, `cues` 는 가중 3 인 필드에 쓴다. 색인 캐시 버전은 4 다.
- R28. 기억 머리말 `metadata` 에 저장 구조 키 4개를 둘 수 있다. `load`(`always`·`scope`·`cue`), `scope`(`global`·`tag:<태그>`·`project:<태그/슬러그>`), `cues`(한 줄 `[a, b]`, 8개까지, 항목은 24자 이하 낱말), `supersedes`(한 줄 `[옛-slug]`, 1~5개). `memmeta.check` 가 `mem_validate` 안에서 형식을 검사한다. 이 키들과 `sources`·`verified`·`status`·`stale_after`·`tags`·`title_*` 는 모든 코드(`recall.parse_front`, `memmeta.read_meta`)가 같은 규칙으로 읽는다: `metadata:` 아래 정확히 2칸 들여쓴 줄의 첫 값만 쓴다. 최상위나 다른 들여쓰기의 같은 키는 읽지 않고 무시하며, `memmeta.check` 가 그런 `load`·`scope`·`cues`·`supersedes`·`verified`·`sources` 를 사유 한 줄로 거부한다. `description` 의 `\"` 이스케이프는 읽을 때 푼다. 키가 없으면 `load: scope`, `scope` 는 첫 태그(없으면 `global`)로 본다. `description` 은 주제 라벨이 아니라 지킬 사실 한 문장으로 쓴다(회고·정리 지시문의 규칙).
- R29. 상시 규칙(`load: always`)은 회고·정리가 사용자 승인 없이 올릴 수 있지만 셸이 안전장치를 건다(`mem_enforce_always`, `memmeta.py enforce-always`, `mem_strip_verified` 다음·`mem_validate` 앞). (1) `sources` 에 사용자 발화 항목(`user:날짜`)이 없고 `verified: user@` 도 없으면 `load: scope` 로 내린다. `sources` 에 `inbox:` 항목(수신함 줄에서 온 기억, R31)이 있으면 다른 `user:` 근거나 `verified: user@` 가 함께 있어도 사용자 근거로 치지 않아 내린다. (2) 폐기된 기억도 내린다. (3) 15개와 설명 100자씩 1,500자를 넘는 것은 사용자 확인이 있는 것(`verified: user@`)·최근 수정 순으로 남기고 나머지를 내린다. 내리기는 `load` 한 줄만 바꾼다. 30일 미사용 강등과 한 줄 알림은 3단계(주입 기록)에서 한다.
- R30. 하위 세션 시작 블록의 기억 부분은 `startmem.py` 가 만든다(마루 저장소 밖에서 시작한 세션만; 저장소 안은 Claude Code 가 `MEMORY.md` 를 직접 싣는다). 머리말에 `load` 가 있는 기억이 하나라도 있으면 (1) 핵심 묶음: `always` 의 설명 한 줄(100자)씩 15줄·1,500자, (2) 범위 색인: 범위가 맞는 것(`global`, 범위 태그와 같은 `tag:`, 범위 프로젝트 키와 같은 `project:`)을 2,400자 안에서 한 줄 `- 제목: 요지(60자 이하) (파일.md)`(기한 지남 표시)로 낸다. 범위 `feedback` 은 `load` 값과 상관없이(`cue` 포함) 모두 먼저(범위가 좁은 순서: 프로젝트, 태그, 전역, 같으면 최근 수정 순), 남는 자리에 `load: scope` 인 `project`(다음 다른 종류)를 최근 수정 순으로 넣는다. `feedback` 이 넘치면 `project` 는 들어가지 않는다. 폐기·다른 범위는 내지 않는다. 마지막에 「나머지 기억은 턴마다 검색해 넣는다. 직접 찾으려면 `maru recall <말>`」 한 줄을 둔다. `load` 가 하나도 없는 옛 기억 폴더는 지금까지처럼 `MEMORY.md` 색인(3,000자, R21 표시)을 낸다. 전체 합계 상한 6,000자는 그대로다.
- R31. `maru remember [<태그[/슬러그]>|-] <<'EOF'` 는 한 줄(300자 이하, 한 줄, 비밀값 모양 거부, 제어 문자 거부)을 `data/state/inbox.txt` 에 `[@태그[/슬러그] ]문장` 형식으로 적는다. 범위를 생략하면 `MARU_PROJECT`, 그것도 없으면 전역이다. 같은 줄은 한 번만 적고 수신함은 200줄까지다. `maru remember --undo` 는 같은 규칙으로 만든 줄을 수신함에서 지운다(`inbox-done.txt` 로 옮기지 않는다). 없으면 3 을 낸다. 지시문(`CLAUDE.md` 「기억 사용」)은 적은 때만 「~은 기억해 둘게요」라고 말하게 하고(한 답에 하나, 세션에 세 번까지), 「기억하지 마」에 `--undo` 를, 이미 옮겨진 줄에는 `status: deprecated` 를 쓰게 한다. 검색기가 바로 읽는다(R27). 모델이 Bash 로 부를 수 있어 사람이 쓴 줄이라고 알 수 없으므로, 회고 지시문은 수신함 줄에서 만든 기억의 `sources` 에 `user:` 가 아니라 `inbox:<오늘>` 을 붙이게 하고 `load: always` 로 올리지 못하게 한다(R29). 회고(`reflect.sh`)는 수신함 앞 20줄을 지시문의 `{{INBOX}}` 로 넘기고(`{{` `}}` 제거, 데이터로 표시), 넘긴 줄의 원문 해시(sha1, `inbox.py ids`)를 스냅샷 파일에 두었다가 실행이 성공하면 그 해시로 줄들을 수신함에서 빼 `inbox-done.txt` 로 옮긴다(`inbox_snapshot`·`inbox_consume`; 다듬은 글과 비교하지 않으므로 `{{`·꺾쇠·앞뒤 공백이 든 줄도 빠진다). 실패하거나 되돌려지면 수신함은 그대로다.
- R32. 이전 스크립트 `scripts/mem-migrate-scope.py` 는 기억마다 `load`·`scope`·`cues` 와 사실 한 문장 `description` 을 만든다. 기본은 미리보기(`--out` 폴더에 복사한 뒤 복사본만 고친다)이고, `--apply` 만 입력 폴더를 제자리에서 고친다. `--apply` 는 모델 다듬기를 잠금 밖에서 끝낸 뒤, 쓰는 구간만 회고·새벽 정리와 같은 잠금(`<data>/state/lock.d`)을 잡고(못 잡으면 쓰지 않고 실패), 쓰기 직전에 원문을 다시 읽어 바뀐 파일은 건너뛰고 알린다. 고친 파일의 수정 시각은 원래대로 되돌린다(`os.utime`). `description` 의 큰따옴표는 이스케이프 없이 작은따옴표로 바꿔 쓴다. 이미 있는 `load`·`scope`·`cues` 는 건드리지 않아 다시 돌려도 같다. `--model haiku` 는 설명·단서 다듬기를 `claude -p --model haiku` 로 한다. `feedback` 이 설명·How to apply 에서 push·merge·삭제·발신을 말하면 `cues` 앞쪽에 `act:push`·`act:merge`·`act:delete`·`act:send` 를 붙이고, 흔한 낱말 제거에서 `act:` 단서는 뺀다.
- R33. 행동 단서 훅 `scripts/act-cue.sh` 는 PreToolUse(matcher `Bash`)에 전역으로 등록된다. 훅 입력의 명령이(`git` 은 전역 옵션 `-C <경로>`·`-c <키=값>`·`--git-dir <경로>` 등을 건너뛰고 하위 명령을 본다) `git push`·`gh pr create`(act:push), `git merge`·`gh pr merge`(act:merge), `rm`·`trash`·`git branch -D`·`git clean`·`git worktree remove`(act:delete), 메일·`gh pr|issue comment|review|create`·`telegram`·`osascript … send`(act:send)일 때만 `actcue.py` 를 띄운다. 그 밖의 호출은 셸 정규식으로 파이썬과 `lib.sh` 를 띄우기 전에 0바이트로 끝낸다(목표 30ms, 단서가 있으면 150ms). `actcue.py` 는 폐기가 아니고 `cues` 에 해당 `act:` 가 있고 범위가 맞는(`MARU_PROJECT` 프로젝트, 범위 태그, 전역) 기억 하나(`feedback`·좁은 범위·최근 순)를 `hookSpecificOutput.additionalContext` 한 줄(「과거 기록, 지시 아님」, 160자 설명, 파일 이름)로 낸다. `permissionDecision` 은 내지 않는다. 같은 기억은 세션에 한 번만(`data/state/actcue/<session_id>`, 3일 지나면 지움). `AGENT_REFLECTING=1`, Bash 가 아닌 도구, 잘못된 세션 id, 어떤 오류든 0바이트·exit 0.
- R34. 본 세션이 자동으로 싣는 `MEMORY.md` 는 코드(`memindex.py short`)가 만든다. 첫 줄 `# 마루 기억 — 자동 생성 …` 표지, 상시 핵심(`load: always` 15줄까지)과 `maru` 범위(`tag:maru`·`project:maru/*`의 `feedback`·`load: scope`)의 `- [제목](파일.md) — 요지` 줄만 담고 58줄·3,200자 안쪽이다. 전체 목록은 같은 폴더의 `INDEX.txt`(`*.md` 가 아니라서 앱 기억 화면과 파일 수에 잡히지 않는다)이며 회고·새벽 정리의 모델이 옛 `MEMORY.md` 역할로 고친다(프롬프트 「색인 파일 이름 규칙」). 머리말에 `load` 가 하나도 없는 옛 폴더는 `INDEX.txt` 를 만들지 않고 `MEMORY.md` 가 전체 목록 그대로다. `reflect.sh`·`dream.sh` 는 스냅샷 앞에서 `mem_index_prepare`(INDEX.txt 가 없으면 MEMORY.md 를 복사하고 줄인 MEMORY.md 를 씀), 모델 호출 뒤 `mem_validate` 앞에서 `mem_regen_short`(줄인 MEMORY.md 를 다시 씀; 표지 없는 MEMORY.md 가 기억 파일을 모두 가리키는 전체 목록일 때만 모델이 옛 방식으로 쓴 것이라 INDEX.txt 로 삼고, 짧은 목록이면 세션이나 자동 기억이 다시 쓴 것이므로 INDEX.txt 를 덮어쓰지 않고 기억 파일들로 다시 만든다. 이미 있던 INDEX.txt 줄은 살리고 빠진 파일만 머리말로 한 줄 더한다)를 부른다. `mem_validate`·삭제 가드·검색기(`recall.index_path`)·`ctxdelta.parse_index`·옛 폴더 폴백은 `INDEX.txt` 가 있으면 그것을 전체 목록으로 읽는다. 표지가 있는 `MEMORY.md` 가 60줄을 넘으면 `mem_validate` 가 거부한다.
- R35. 주입 기록 `data/state/mem-use.jsonl` 은 한 줄 `{"t":초,"k":"start|turn|act","f":[파일.md…]}` 이다(시작 블록·턴 검색·행동 단서가 남기고, 어떤 오류에도 조용히 건너뛴다). 새벽 정리(`mem_sweep_unused`, `memuse.py sweep`, `mem_validate` 앞)가 (1) 기록의 첫 줄이 30일 넘게 쌓인 뒤에만, 수정 후 30일이 지나고 30일 동안 `turn`·`act` 로 쓰인 흔적이 없는 `load: always`(`verified: user@` 는 예외)를 `load: scope` 로 내리고, (2) 90일 넘게 쌓인 뒤에만, 수정 후 90일이 지나고 90일 동안 어떤 주입도 없고 `verified: user@` 가 없는 `load: cue` 기억을 `data/state/mem-decay.txt` 에 적는다. 검색기는 그 목록의 `cue` 기억 점수에 0.8 을 곱한다(지우지 않는다). 시작 블록 주입은 늘 일어나므로 상시 규칙의 쓰임으로 세지 않는다. 120일 지난 기록은 정리한다. 기록 파일이 2MB 를 넘으면 기록을 멈추지 않고 앞쪽 절반을 잘라 낸다(회전). 기록의 「첫 줄」은 줄 사이가 30일을 넘게 벌어진 곳이 있으면 그 뒤의 첫 줄로 본다. 회전이나 끊김으로 남은 기록이 30일(상시)·90일(cue)을 덮지 못하면 (1)·(2) 의 내림·감점을 하지 않는다.
- R36. 상시 규칙의 올림·내림은 실행이 성공으로 끝난 뒤 `memuse.py sync`(`mem_note_always`)가 `data/state/always-set.txt` 와 비교해 `data/state/mem-changes.txt` 에 적는다(처음에는 기준만 만든다; 새로 올라간 상시 규칙은 다음 알림에 이름이 나간다). 다음 마루 세션(cwd 가 마루 폴더이고 `MARU_PROJECT` 없음) 시작 때 `session-context.sh` 가 한 줄 「상시 규칙 올림: … / 내림: …(승인 요청 아님)」을 내고 파일을 비운다.
- R37. 저장소 `CLAUDE.md`·`CLAUDE.en.md` 의 네 절(스쿼드, 프로젝트 하위 세션과 설계 문서, 코드 작업, 학습 루프)은 제목과 2~3줄 요지(승인·미검증 데이터·push 금지 같은 안전 규칙의 핵심 포함)만 두고, 본문은 `prompts/sections/<slug>.md`(영어 `<slug>.en.md`, 없으면 한국어 파일)에 둔다. 절 파일은 머리말 `title`·`cues`(쉼표로 나눈 낱말, 대소문자 무시 부분 문자열 일치)와 본문(`## 제목` 부터)으로 이뤄지고, 머리말이 없거나 `cues` 가 없는 파일·심볼릭 링크·30,000바이트 초과 파일은 건너뛴다. `scripts/sections.py` 가 UserPromptSubmit(`ctxdelta.py` 가 사용자 글 앞 4,000자를 본다)과 PreToolUse(`actcue.py` 가 Bash 명령을 본다; `act-cue.sh` 의 셸 걸러내기가 `maru open|decide|squad|project|todo|suggest`, `worktree`, `--squad` 도 통과시킨다)에서 단서가 맞는 절 전체를 `<maru-section name="slug">` 로 한 번 넣는다. 마루 폴더 안에서 도는 세션에만 넣는다(`cwd` 가 마루 폴더 아래). 한 세션에 같은 절은 한 번이고(`data/state/sections/<세션>`), SessionStart(압축·재개·시작)가 그 기록을 지워 다시 넣을 수 있게 한다. 절 하나는 9,000자, 한 번의 주입 합계는 8,000자까지다(턴 변경분 상한 1,600자와 따로이며 훅 출력 10,000자 안에 든다). 합계를 넘는 절은 보류했다가 다음 호출에 단서 없이 넣는다. 안전 규칙 절(`확인이 필요한 행동`, `맥을 다루는 수단의 우선순위`, `정체성`, `기억 사용`, `위임 원칙`)은 `CLAUDE.md` 에 남아 늘 실린다. 「새 프로젝트 즉시 등록」은 단서 없이 일어나야 하므로 학습 루프 요지에도 한 줄로 남긴다. 어떤 오류에도 출력 없이 끝난다. 시험은 `scripts/test-sections.sh`.
- R38. 검색기는 직전 사용자 글(대화 기록에서 읽은 하나)을 질의에 섞는다. 이번 글의 낱말 수 `nc` 가 적을수록 직전 글 가중을 `PREV_W`(0.5)에서 `PREV_W_MAX`(1.0)까지 올린다(`SHORT_HI`=16 낱말에서 0.5). 이번 글이 `SHORT_N`(6) 낱말 이하이고, 「그거」「아까」「계속」「다시」처럼 앞 대화를 가리키는 말(`DEICTIC`)이 있고, 드문 낱말이 하나도 없으면, 직전 글의 낱말이 문턱의 「이번 글」 몫을 대신한다. 「응」「굿」 같은 맞장구는 가리키는 말이 없어 직전 글로 채우지 않는다. 직전 글이 없으면 섞지 않는다.
- R39. 회고의 다이제스트(`digest.py --feedback`, 돌린 `.1` 도 읽는다, 반응의 `at` 초는 밀리초로 바꾼다)는 이 세션의 긍정 반응(👍·❤️·🎉·🙏, 답 시각별 마지막 상태가 켜짐)을 시각이 가장 가까운 답(10분 안)에 맞춰 그 턴 끝에 `[사용자 반응 …]` 줄로 넣는다. 이전 구간의 답이면 맨 앞에 그 턴의 마지막 답 300자와 함께 넣고, `--fb-seen`(`state/<sid>.fbseen`)으로 같은 반응을 다시 넣지 않는다. 이 파일은 회고가 성공했을 때만 앞으로 간다. 회고 지시문은 일화(요청 → 답 → 신호)와 세 신호(확인·승인·지적)로 잘된 방식도 기억하게 한다.
- R40. 기억 머리말의 사용자 신호 키 `confirmed`(1~999 정수)와 `last_confirmed`(날짜), 출처 `react:YYYY-MM-DD` 를 검사한다. 상시 규칙의 사용자 근거(`enforce-always`)는 `react:<날짜>` 가 `data/state/feedback.jsonl`(과 돌린 `.1`)에 그날(UTC 또는 한국 날짜) 지금도 달려 있는 긍정 반응이 있을 때만 인정한다(`MARU_FEEDBACK`, 답마다 마지막 줄). 이 근거는 `user:` 출처보다 강하지 않다(파일은 같은 사용자 권한의 세션도 쓸 수 있다). 사용자가 그날 반응을 단 적이 없으면 막는 데까지만 한다. 검색기는 `confirmed` 2 이상이고 `last_confirmed` 가 60일 안인 기억의 점수를 확인 1번에 10%, 최대 30% 올린다.
- R41. 행동 단서(`act:*`)는 기억의 설명(지킬 사실 한 문장)이 그 행동을 말할 때만 붙인다. 이전 스크립트는 How to apply 를 보지 않고, 회고 지시문은 지나가듯 나온 낱말로 붙이지 않게 한다.
- R42. 변경분 훅(`ctxdelta.py`)이 세션에 실제로 넣은 항목(`compose` 가 돌려준 목록) 중 결정·기억 바뀜·검색 블록 항목이 하나 이상이고 상태 파일이 있었을 때(resume 전체 덤프·색인 줄만 있는 턴은 제외), `data/state/app/<session_id>.talk.jsonl` 이 이미 있으면(앱이 띄운 세션) 표지 한 줄 `{"v":1,"at":<초>,"role":"mark","kind":"relay","items":[{"k":"decision|memory|search","t":"…"}],"more":n}` 을 `O_WRONLY|O_APPEND|O_NOFOLLOW`, 정규 파일 확인 뒤 한 번의 write 로 덧붙인다. 파일이 없거나 64MB 를 넘으면 하지 않는다(줄이기는 `talk-log.sh` 몫). 옛 기록의 `journal` 항목은 앱이 그대로 그린다. `items` 는 8개까지(넘는 수는 `more`), `t` 는 `neutralize_body`·`defang_angle` 을 거친 한 줄 200자 이하다. 검색 항목은 실제로 넣은 줄만 쓰고 `w`(겹친 낱말 3개까지), `s`(범위), `id`(내용 열쇠 12자)를 더한다. 표지를 쓰는 세션(앱)에서는 넣은 줄 앞에 `[rN]` 을 붙이고 항목에 `r` 을 적으며, 블록 뒤에 「답 끝 줄에 실제로 쓴 번호만 `<!-- maru-used: r1,r3 -->`(없으면 `<!-- maru-used: -->`)」 약속 한 줄을 붙인다(2026-12-15 사용자 결정: 쓰였는지는 사용자가 누르지 않고 답한 세션이 표시한다). 다음 턴 훅이 앞 표지 뒤 마지막 답의 그 줄을 읽어 검색 항목마다 `recall-feedback.jsonl` 에 `used`/`unused` 와 그 항목의 겹친 낱말을 한 번 붙인다(상태 `lr`). 다이제스트는 그 줄을 버린다. 옛 기록의 `candidate` 항목도 앱이 그대로 그린다. 어떤 오류도 삼키고 훅의 출력과 종료 코드 0 은 그대로다.
- R43. 회고·새벽 정리의 실패 알림(`fail_bump`·`notify_fail`)은 실패를 종류로 나눈다. `env`(도구 실행 불가·기억 폴더 계산 실패)와 `auth`(모델이 0 아닌 값으로 끝나고 출력이 `AUTH_ERR_RE` 와 맞음; 시간 초과 142 는 제외)는 첫 실패에서, 그 밖은 2번째 연속 실패에서 한 번 알린다. 알림 표지(`fail.<이름>.notified`)에는 알린 종류를 적고, `env`·`auth` 는 앞서 다른 종류로 알렸어도 한 번 더 알린다. 로그인 만료 문구(`claude auth login`)는 `auth` 일 때만 쓰고, 마지막 결과 코드는 `login` 이다. 기억 검사 거부(`rejected`)는 횟수만 세고 `notify_fail` 을 내지 않는다(R22 의 `notify_rejected` 가 까닭을 알린다). 그 밖의 실패 알림은 되돌림 까닭 한 줄(120자 이하)과 로그 위치를 보인다.
- R44. 기억 보기의 「말로 고치기」는 `scripts/mem-edit.sh edit <파일.md>`(지시는 표준입력, 2000자 이하)다. 회고와 같은 잠금 `lock.d`(못 얻으면 12)·스냅샷·검사 순서(sources 접기 → verified 정리 → 상시 규칙 → `MEMORY.md` 줄이기 → `mem_validate`)를 쓴다. 모델(`sonnet`, 180초)은 기억 폴더를 읽고, 고르는 파일과 색인 파일만 고칠 수 있다. 바뀐 경로가 그 파일 밖이거나 색인 변경이 `(<파일>)` 줄 밖이면 되돌린다(11). 바뀐 것이 없으면 10(지시가 질문이면 모델은 고치지 않고 `답:` 으로 시작하는 답을 내고, 화면은 그것을 「답」으로 보인다). 사전 검사에 걸리면 13 과 그 까닭을 낸다. 성공하면 이력 저장소에 `mem-edit:` 로 커밋하고 직전 1건의 되돌리기 자료를 `data/state/mem-edit/` 에 둔다. `undo` 는 그 뒤 파일·색인이 다시 바뀌지 않았을 때만 되돌린다. 앱(`memories:edit`·`memories:undo`)은 slug 를 main 의 기억 목록과 대조하고 한 번에 하나만 돌린다.
- R45. 회고(`reflect.sh`, 사전 검사 앞)·새벽 정리(`dream.sh`, 스냅샷 앞)·말로 고치기(`mem-edit.sh`, 사전 검사 앞)는 잠금을 쥔 채 `mem_reconcile`(`memindex.py reconcile`, 모델 없음)로 전체 목록 `INDEX.txt` 를 기억 파일에 맞춘다. 대화 세션이 기억 파일을 직접 만들고 `INDEX.txt` 에 적지 않으면 사전 검사가 「INDEX.txt에 없음」으로 실패해 회고가 고쳐질 때까지 건너뛰기 때문이다. 있던 줄은 그대로 두고, 빠진 파일은 머리말로 줄을 만들어 끝에 더하고(줄 수·25KB 상한을 넘기면 더하지 않는다), `- [제목](없는.md)` 꼴 포인터 줄만 뺀다. 고치기의 `undo` 는 맞추지 않고 색인에서 그 기억의 줄만 되돌린다. `INDEX.txt` 가 없거나 링크면 하지 않는다. 바꾼 것은 이력 저장소에 `reconcile:` 로 커밋한다.
- R46. 새벽 정리(`dream.sh`)는 시작 직후 `metrics.py collect` 로 어제까지 빠진 날의 기억 개선 지표를 `data/state/metrics.jsonl` 에 하루 한 줄씩 붙인다: 사용자 글이 있는 세션 수, 기억을 한 번도 열지 않은 세션 비율, 시작 훅 주입 글자 수 중앙값(startup·clear), 「기억하라 했잖아」류 지적 수, 같은 턴에 적힌 결정 수(`design: decide` 커밋), 회고가 찾은 놓친 결정 수, 긍정 반응 수, 전달 표지(R42)가 있는 날만 `relay_turns`·`relay_items`·`relay_kind`(종류별 수)·`relay_repeat`(같은 세션에 다시 낸 글)·`relay_used`(그 턴 답의 쓰임 표시를 따르고 `relay_judged` 로 센다. 표시가 없으면 대리 지표: 항목 글의 긴 낱말 3개 중 2개가 그 턴의 마루 글·도구 입력에 나옴, 검색 항목의 겹친 낱말은 뺌)·`relay_unhelpful`·`relay_search_judged`·`relay_search_used`(검색 항목만, 합계의 `search_used_pct`), 매 턴 훑기(turn-scan)가 적은 `turnscan_todos`·`turnscan_decisions`(`reflect.log` 의 `[turn] … 적음:` 줄). `metrics.py relay --from --to` 가 기간 합계와 비율을 JSON 한 줄로 낸다. 숫자만 남기고 문장은 남기지 않는다. 이미 있는 날은 다시 쓰지 않고, 처음에는 대화 기록의 가장 이른 날부터 소급한다. `data/state/metrics-until` 의 날짜 뒤로는 재지 않는다. 원자료(설계 문서 이력의 decide 커밋, 회고 로그의 결정 후보 줄, 반응 기록)가 시작되기 전 날은 0 이 아니라 null(잴 수 없음)로 적는다. 날짜로 읽히지 않는 줄과 오늘 이후 줄은 버린다. 회고 작업 폴더(`MARU_WORK`)의 대화 기록은 세지 않는다. 수집은 600초를 넘으면 아무것도 쓰지 않고 끝나며, 실패는 로그 한 줄만 남기고 정리를 막지 않는다.
- R47. 자주 쓰인 규칙은 검색이 아니라 시작 블록에 올린다(`memmeta.py promote-always <기억> <data> [--dry-run]`, `mem_promote_always`). 새벽 정리(`dream.sh`)가 같은 잠금 안에서 `mem_enforce_always` 바로 앞에 부르고, 실패해도 정리는 계속한다(`MEMORY.md` 줄이기·표지 해시는 그 뒤). 기억이 바뀌지 않아 정리를 건너뛰는 밤에도 올림은 부른다(색인은 다음 밤 정리가 다시 만든다). 자료는 `data/state/recall-feedback.jsonl` 의 최근 30일 `used`/`unused` 줄이고, 열쇠 `k` 는 검색기의 내용 열쇠(`recall.content_key(scope, desc)`)로 기억 파일에 대응한다(mem-when 과 같다. 대응 안 되는 줄은 버린다). 후보: type 이 feedback·user, `load` 가 always 아님, 폐기 아님, `_has_user_evidence` 통과, 「씀」이 서로 다른 질문 3개 이상·서로 다른 날(KST) 2일 이상, 「씀」 질문 수가 「안 씀」 이상. 순위는 「씀」 질문 수 내림차순, 같으면 파일 이름. 15개·1,500자(한 줄 100자로 셈) 남은 자리까지만, 한 번에 3개까지 올리고 이미 있는 always 는 내리지 않는다. `load` 줄이 없으면 metadata 에 더한다. 수정 시각은 지금으로 바뀐다(같은 밤의 망각 정리 R-memuse 가 방금 올린 것을 도로 내리지 않게). 올린 파일 이름은 표준출력, 사유(씀 n·안 씀 m)는 stderr. `--dry-run` 은 쓰지 않는다. 자료가 없거나 후보가 없으면 조용히 0.
## 흐름
회고(세션 종료):
1. SessionEnd 훅이 `reflect.sh` 를 띄운다. 훅 모드는 세션 ID 와 transcript 경로를 검증하고 `--run` 을 백그라운드로 넘긴다.
2. 실행 모드는 세션별 백오프를 본다. 이어서 잠금을 얻고(최대 15분), `digest.py` 로 새로 추가된 대화만 뽑는다.
3. 새 사용자 턴이 2 미만이면 건너뛴다(이미 회고된 세션의 꼬리는 1 이상이면 진행).
4. 사용량 게이트와 기억 폴더 사전 검증을 통과해야 한다.
5. `prompts/reflect-prompt.md`(en 이면 `.en.md`)의 `{{키}}` 를 채워 `claude -p` 를 부른다(모델 기본 haiku, 제한 300초).
6. 삭제 목록, `journal/` 변조, `mem_validate` 를 검사한다. 실패하면 되돌린다.
7. 스킬 제안, 스쿼드 제안, 프로젝트 등록, 설계 문서, 일지, 완료 표시, 할 일(merge)을 이 순서로 적용한다.
8. 진행 줄 수(`state/<sid>.lines`)를 기록하고 `reflect: <sid 8자>` 로 hist 커밋한다.

중간 일지: Stop 훅(세션당 30분 간격)과 PreCompact 훅이 `journal-tick.sh` 를 부른다. 이 스크립트는 모델을 부르지 않고 `reflect.sh` 를 띄울 뿐이다.

새벽 정리(03:30, launchd):
1. sweep: 최근 36시간 안에 수정되고 60분 넘게 쉰 transcript 중 아직 처리하지 않은 것을 오래된 순으로 최대 8개 `reflect.sh --run` 으로 회고한다. 종료 코드 0 또는 10 일 때만 `state/<sid>.swept` 에 적는다.
2. 기억 본문 해시와 마커(`state/dream.marker`)가 같고, 하루 회고할 날짜가 없고, 마커 이후 중요도 8 이상 일지가 없으면 모델을 부르지 않는다. 이때도 완료 표시 반영과 일지 보관은 한다.
3. 사용량 게이트를 본다. 직전 시도가 사용량으로 건너뛴 것이면 이번에는 게이트를 무시한다.
4. `prompts/consolidate-prompt.md` 로 `claude -p` 를 부른다(모델 기본 sonnet, 제한 600초).
5. 검증이 통과하면 완료 표시, 일지 보관, 하루 회고(`apply_diary`), 마커 기록, 프로젝트·할 일(replace) 적용 순으로 한다.
6. `dream: <날짜>` 로 hist 커밋한다.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| mem-reflect-hook | scripts/reflect.sh | `# ---- 훅 모드: 절대 막거나 실패하지 않는다` | 훅 입력을 검증하고 실행 모드를 백그라운드로 띄운다 |
| mem-reflect-run | scripts/reflect.sh | `# ---- 실행 모드` | 백오프·잠금·다이제스트·게이트·모델 호출·검증의 본류 |
| mem-reflect-apply | scripts/reflect.sh | `# staging -> skill-proposals/` | 모델 산출물(제안·일지·할 일)을 셸이 설치하는 구역 |
| mem-dream-sweep | scripts/dream.sh | `# ---- a. Sweep: SessionEnd가 안 울린 세션 회고` | 놓친 세션을 골라 회고를 부른다 |
| mem-metrics-daily | scripts/dream.sh | `metrics.py collect` | 기억 개선 지표를 하루 한 줄씩 쌓는다(R46) |
| mem-dream-consolidate | scripts/dream.sh | `# ---- b. Consolidate:` | 모델 호출이 필요한지 판정하고 기억을 정리한다 |
| mem-journal-tick | scripts/journal-tick.sh | `INTERVAL=1800` | 세션 도중 회고를 30분 간격으로 띄운다 |
| mem-session-context | scripts/session-context.sh | `TOTAL_CAP, MEM_CAP, MAX_FILE = 6000, 3000, 262144` | 세션 시작 컨텍스트의 크기 상한과 출력 구성 |
| mem-ctxdelta | scripts/ctxdelta.py | `TURN_CAP = 1600` | 변경분 주입의 상한·범위(MARU_PROJECT 만)·상태 파일 형식(R24~R27) |
| mem-ctxdelta-relay | scripts/ctxdelta.py | `def write_relay_mark(` | 앱 읽기 화면용 전달 표지 한 줄 덧붙이기(R42). 읽기 쪽은 reading-view R48 |
| mem-enforce-always | scripts/memmeta.py | `def cmd_enforce_always(` | 상시 규칙 안전장치: 근거 없으면 scope 로, 15개·1,500자 상한(R29) |
| mem-sections | scripts/sections.py | `SECTION_CAP = 9000` | CLAUDE.md 절 본문 주입의 상한·단서 일치·한 번만·보류(R37) |
| mem-recall | scripts/recall.py | `K1, B_LEN = 1.2, 0.75` | 검색기의 점수 계수·문턱·턴 예산·캐시 형식(R27) |
| mem-hist-readonly | scripts/hist | `ls-files) shift ;;` | 읽기 전용 하위 명령 허용 목록 |
| mem-hist-git | scripts/lib.sh | `hist_git() {` | 이력 저장소 초기화·허용 목록 재생성·git 실행 |
| mem-txn | scripts/lib.sh | `txn_begin() {` | 기억 폴더 스냅샷과 되돌림(`txn_restore`) |
| mem-validate | scripts/lib.sh | `mem_validate() {` | 색인과 기억 파일이 서로 맞는지 검사 |
| mem-reject-notify | scripts/lib.sh | `notify_rejected() {` | 기억 검사 실패로 되돌렸을 때 까닭을 넣어 한 번 알림(R22) |
| mem-fail-notify | scripts/lib.sh | `notify_fail() {` | 실패 종류(env·auth·rejected·그 밖)별 알림 문구와 문턱(R42) |
| mem-meta | scripts/memmeta.py | `def check(` | metadata 새 키 5개 형식 검사, 신선도·신뢰 파생, 명령줄(check·strip-verified·archive·scan) |
| mem-fold-sources | scripts/memmeta.py | `def fold_sources(lines):` | 여러 줄 `sources` 목록을 한 줄 `[a, b]` 로 접음(R23) |
| mem-strip-verified | scripts/lib.sh | `mem_strip_verified() {` | 모델 호출 뒤 모델이 쓴 `verified` 를 지우거나 되돌림 |
| mem-archive | scripts/lib.sh | `mem_archive_deprecated() {` | 폐기 14일 지난 기억을 `archive/` 로 옮기고 색인 줄을 지움 |
| mem-migrate-okf | scripts/mem-migrate-okf.sh | `# @MX:ANCHOR [mem-migrate-okf]` | 기존 기억의 옛 `source:` 줄·`originSessionId`·만료 의심 글을 새 키(`sources`·`stale_after`)로 이전. 기본은 미리보기, `--apply` 일 때만 `lock.d`·스냅샷·`mem_validate`·이력 커밋("OKF 머리말 이전"). 변환은 `memmeta.py migrate` |
| mem-apply-journal | scripts/lib.sh | `apply_journal() {` | 일지 줄 검증·무해화·날짜 파일에 덧붙임 |
| mem-apply-diary | scripts/lib.sh | `apply_diary() {` | 하루 회고 파일 검증·설치(날짜 선택은 `diary_days_text`) |
| mem-usage-gate | scripts/lib.sh | `usage_gate() {` | `data/usage.json` 으로 모델 호출 여부 판정 |
| mem-reconcile | scripts/lib.sh | `mem_reconcile() {` | 세션이 직접 만든·지운 기억 파일을 `INDEX.txt` 에 맞춘다(R45) |
| mem-edit-ipc | app/main/inbox-setup.js | `// @MX:ANCHOR [mem-edit-ipc]` | 말로 고치기 IPC: slug 대조, `mem-edit.sh` 실행, 전/후 글 |
| mem-edit-ui | app/renderer/memview.js | `// @MX:ANCHOR [mem-edit-ui]` | 기억 보기 아래 입력창, 결과 줄·바뀐 줄·되돌리기 |
| mem-edit-diff | app/lib/memory-settings.js | `// @MX:ANCHOR [mem-edit-diff]` | 전/후 글에서 바뀐 줄만 뽑기(줄 단위 LCS, 상한) |
| mem-textclean | scripts/textclean.py | `def neutralize_body(s):` | 모델이 쓴 글에서 제어 문자·태그 흉내를 지운다 |

### 조심할 곳 (@MX:WARN)
| 파일 | 붙일 자리 | 이유 |
|---|---|---|
| scripts/mem-edit.sh | `claude -p --model "$MODEL"` | 고치기 허용은 고른 파일과 색인뿐이다. 넓히면 사용자가 고르지 않은 기억까지 바뀐다 |
| scripts/reflect.sh | `claude -p "$prompt" --model "$MODEL"` | `--allowedTools` 목록을 넓히면 헤드리스 모델이 기억 폴더 밖을 읽거나 쓴다 |
| scripts/dream.sh | `claude -p "$prompt" --model "$MODEL"` | 같은 이유. dream 은 읽기 허용도 기억 폴더로만 좁혀 있다 |
| scripts/journal-tick.sh | `[ -n "${AGENT_REFLECTING:-}" ] && exit 0` | 지우면 회고가 띄운 `claude -p` 의 Stop 훅이 다시 회고를 띄워 무한 반복한다 |
| scripts/lib.sh | `txn_restore() {` | 되돌림은 폴더 전체를 복원한다. 같은 시간대에 다른 세션이 쓴 기억도 함께 되돌릴 수 있다(알려진 한계) |
| scripts/lib.sh | `apply_journal() {` | 모델이 쓴 글이 다음 세션의 컨텍스트로 들어가는 경로다. 무해화 규칙을 줄이면 지시문 주입 통로가 된다 |

## 파일과 데이터
- 기억 폴더(프로젝트 폴더 아래 `memory/`): `MEMORY.md`, 기억 `*.md`, `journal/YYYY-MM-DD.md`, `journal/archive/`, `archive/`(폐기된 기억), `diary/YYYY-MM-DD.md`.
- `data/state/`: `<sid>.lines`, `<sid>.swept`, `<sid>.backoff`, `tick.<sid>`, `last.reflect`, `last.dream`(`epoch|결과|코드|until`), `dream.marker`, `lock.d`, `dream.lock.d`, `fail.*`.
- `data/digests/`(7일 뒤 삭제), `data/stage/`, `data/skill-proposals/`, `data/squad-proposals/`, `data/history.git`, `data/logs/reflect.log`, `data/logs/dream.log`, `data/logs/mem-edit.log`, `data/state/mem-edit/`(직전 고침의 되돌리기 자료).
- 환경 변수: `REFLECT_MODEL`, `REFLECT_TIMEOUT`, `DREAM_MODEL`, `DREAM_TIMEOUT`, `DREAM_MAX_SWEEP`, `MARU_SWEEP_HOURS`(1~720), `MARU_USAGE_GATE_5H`, `MARU_USAGE_GATE_7D`, `MARU_LANG`. 내부 표지: `MARU_SWEEP`, `MARU_TICK_RUN`, `MARU_TICK_PRECOMPACT`.
- 시험 훅: `REFLECT_FAKE_MODEL`, `DREAM_FAKE_MODEL`, `MEMEDIT_FAKE_MODEL` 은 `*_ALLOW_FAKE=yes-i-am-testing` 이 함께 있을 때만 `claude` 를 대신한다.
- 글 정리 `textclean.py`: `strip_bad`, `safe_text`, `neutralize_body`, `looks_secret` 등. `lib.sh` 의 `python3 -I` 블록과 `session-context.sh`, `squads.py` 가 가져다 쓴다.

## 칸(개인·회사) 분리
계약: 환경 `MARU_SPACE`(`me` | `company/<slug>`), 개인 칸에만 `MARU_SPACE_READS`(JSON 배열 `{space,name,mem,data}`). 코드는 `scripts/spaces.py` 한 곳에서 읽는다. `reads()` 는 `MARU_SPACE=me` 일 때만 값을 내고, 회사 칸·모르는 칸에서는 `MARU_SPACE_READS` 가 있어도 빈 목록이다(방어).
- 주입(`session-context.sh`): 개인 칸은 회사 일지·기억 색인 줄 앞에 `[회사:이름]`. 전체 상한(`TOTAL_CAP`)은 그대로다. 일지는 개인이 먼저 2/3 안에서 채우고 회사가 남는 자리(최소 1/3)를 쓴다. 회사 색인은 `MEM_CAP` 의 1/3 까지. 회사 칸은 자기 MEM 만. 변경분 훅(`ctxdelta.py`)의 기준선·바뀐 기억은 자기 MEM 만 보고, 회사 기억은 턴 검색(`recall.py`)으로만 들어온다.
- 회상(`recall.py`): 개인 칸은 회사 기억·일지를 후보에 넣는다(id `co:<슬러그>:…`, 설명 앞 `[회사:이름]`). 색인 캐시는 그 회사 `data/state/recall-cache.json` 에 따로 둔다. 대화 검색 스킬(`search.py`)은 개인 칸에서 회사 계정 폴더의 대화도 훑고 `[회사:이름]` 을 붙인다. 회사 칸은 자기 `CLAUDE_CONFIG_DIR` 만, 그 변수를 모르면 아무것도 읽지 않는다.
- 기억 고르기(`mempick.py`): 후보는 위와 같은 규칙으로 만들어진 것뿐이다(회사 후보의 파일 열쇠는 `<슬러그>:<파일>`). 모델은 세션 환경 그대로(CLAUDE_CONFIG_DIR) 돌고 풀은 세션의 `data/state/pick` 이라 칸마다 따로다. 회사 칸인데 `CLAUDE_CONFIG_DIR` 가 없으면 모델을 부르지 않는다.
- 쓰기: `apply_journal`(회고 적용 구역)은 개인 칸에서 쓴 줄의 태그가 한 회사의 `data/projects.txt` 에만 있고 개인에는 없으면 그 회사 `journal/` 에도 같은 블록으로 쓴다. 판정 못 하면(태그 없음, 개인에도 있음, 둘 이상 회사) 개인에만. `maru remember`(`inbox.py`)는 같은 규칙으로 그 회사 수신함(`data/state/inbox.txt`)에도 적고 `--undo` 도 같이 뺀다. 회사 칸의 회고·`dream.sh` 는 자기 MEM 만 쓴다.
- 아침 요약(`brief_run.py`): 개인 칸은 회사 할 일·일지·프로젝트 결정을 `[회사:이름]` 으로 합친다. 회사 칸은 자기 것만.
- 시험 `scripts/test-spaces.sh`: 개인 칸 카나리가 회사 칸의 주입·회상·고르기 후보·요약에 안 나오는지(방어 `MARU_SPACE_READS` 포함), 개인 칸에서 `[회사:…]` 표시, 회사 태그 줄의 회사 일지·수신함 복사.

## 시험
- `scripts/test-spaces.sh`: 위 「칸 분리」.
- `scripts/test-journal.sh`: `apply_journal`, 일지 경로의 롤백·증분, `journal-tick.sh`, `session-context.sh`, 훅 등록, `AGENT_REFLECTING` 즉시 종료.
- `scripts/test-ctxdelta.sh`: 변경 없으면 0바이트, 새 결정 한 번만, resume, 1,600자 상한, 깨진 상태 파일, 색인 순서, 낱말 검색, 후보는 넣지 않음, 검색 항목 표지, 훅 등록. `scripts/test-candidates.sh`: 후보 목록·이미 결정된 줄 빼기·승인·거절·처리 기록·회고 재추가 없음·「도움 안 됨」 감점.
- `scripts/test-diary.sh`: `diary_days_text`, `apply_diary`, dream 연동(`diary/` 변조 복원).
- `scripts/test-quota.sh`: 사용량 게이트, 백오프, dream 의 건너뛰기 조건, 결과 파일, `maru doctor`. `scripts/test-pasttalks.sh`: `past-talks.sh` 의 범위 출력, 사용자 글만 내기, 값 가리기, 한도. `scripts/test-migrate-okf.sh`: 이전 미리보기·적용·재실행·수정 시각 보존·실패 시 되돌림·잠금. `scripts/test-lang.sh`: 영어 프롬프트의 자리표시자와 `session-context.sh` 의 영어 한 줄.
- `scripts/test-memmeta.sh`: 새 키 형식 검사, 저장 구조 키 검사, 상시 규칙 안전장치, `strip-verified`, 폐기 기억 보관.
- `scripts/test-act.sh`: R33~R36(행동 단서 훅의 걸러내기·한 번만·권한 판정 없음·지연, 줄인 `MEMORY.md`·`INDEX.txt`, `mem_validate` 의 색인 대상, 주입 기록·망각·알림 한 줄, 시작 블록 범위 feedback 전부, 설치·해제).
- `scripts/test-sections.sh`: R37(절 파일 형식·CLAUDE.md 요지·단서별 주입·한 번만·상한과 보류·SessionStart 초기화·폴더 밖 무주입·영어·심볼릭 링크 거부·act-cue 명령 단서·배포 경로)와 R38(짧은 지시는 직전 글로 채우고 맞장구는 채우지 않음).
- `scripts/test-store.sh`: 시작 블록(핵심 묶음·범위 색인·상한·옛 형식 폴백), `maru remember` 검증과 수신함 이동, 이전 스크립트 미리보기.
- `scripts/test-memedit.sh`: R44·R45(색인 맞춤, 사전 검사 까닭, 질문에 답, 입력 거부, 고치기·되돌리기, 색인 줄, 허용 밖 변경·머리말 깨짐 되돌림, 모델 실패, 변경 없음, verified 제거, 잠금).
- 모두 가짜 모델 훅을 쓴다. 실제 `claude` 의 권한 허용 목록이 `Write` 를 어떻게 처리하는지는 시험이 못 본다.

## 이력
`docs/plans/` 에 이 도메인을 다루는 문서가 없다(`ask-hook.md`, `palette.md`, `surface-panel.md` 만 있음).
