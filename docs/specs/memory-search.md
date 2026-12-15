# 기억 의미 검색(하이브리드)
턴마다 기억을 고르는 검색기(`recall.py`, memory-loop R27)에 뜻 유사도를 더하는 선택 기능이다. 작은 로컬 임베딩 모델을 맥에 받아 두고, 상주 도우미가 유사도를 계산한다. 기억 글은 맥 밖으로 나가지 않는다. 설치하지 않으면 지금의 BM25 검색이 그대로 돈다.

## 약속
- S1. `maru embed install [--model e5-small|bge-m3]` 은 `data/embed/` 에 전용 venv(onnxruntime·tokenizers·numpy)와 ONNX 모델(`model/manifest.json`·`model.onnx`·`tokenizer.json`)을 받는다. 모델을 바꾸면 옛 벡터 캐시를 지운다. `status` 는 상태 한 줄(JSON), `remove` 는 `data/embed` 를 `data/embed.removed-<초>` 로 옮긴다(지우지 않는다). 모델·venv·캐시는 모두 `data/` 아래라 저장소에 섞이지 않는다.
- S2. 상주 도우미 `embed.py serve` 는 `data/embed/embed.sock`(0600)에서 한 줄 JSON 요청(`ping`·`sim`·`quit`)을 받는다. `sim` 은 질의와 후보 `[키, 글]` 의 코사인을 돌려준다. 글 벡터는 접두어를 포함한 글의 해시로 캐시하고(`cache.npz`, 2만 개, 30초 간격·끝날 때 저장), 15분 동안 요청이 없으면 끝난다. 잠금(`serve.lock`)으로 하나만 뜬다. 클라이언트가 기다리다 떠나도 계산한 벡터는 캐시에 남는다.
- S3. 검색기는 표준 라이브러리 클라이언트 `embedc.py` 로 0.6초까지만 기다린다. 응답이 없으면 그 턴은 BM25 만 쓰고, 모델이 설치돼 있으면 도우미를 뒤에서 띄운다(60초에 한 번). 미설치·`MARU_EMBED=0`·어떤 오류도 BM25 그대로다. 훅의 종료 코드와 표준출력 규칙(R1)은 그대로다.
- S4. 응답이 오면 BM25 가 맞은 후보의 순위와 유사도가 `vmin` 이상인 후보의 순위를 RRF(k 60, 가중 `w_bm`·`w_vec`)로 합치고, R27 의 범위·종류·신선도·「도움 안 됨」 곱을 그대로 곱한다. 문턱은 「R27 문턱과 점수 하한 통과」 또는 「유사도 `vpass` 이상」이다. 유사도가 `vdrop` 아래면 BM25 로 넘었어도 뺀다. 연결 보강·예산(턴당 4건·1,200자)은 R27 그대로다.
- S5. 맞장구·짧은 승낙(`is_ack`: 2자 이하이거나 「좋아」「roger 진행하라」 꼴)은 의미 검색이 있어도 비운다. 짧은 글(낱말 16개 미만)의 질의에는 직전 사용자 글 앞 400자를 붙인다.
- S6. 계수는 기본값(`recall.HYB`) ← 모델 manifest 의 `hyb` ← `data/state/recall-tune.json`(`model` 이 같을 때, `HYB_BOUNDS` 범위 안 값만) 순서로 덮는다. 유사도 눈금은 모델마다 달라 문턱(`vmin`·`vpass`·`vdrop`·`fbsim`)은 모델별로 잰 값을 쓴다. 2026-12-15 맥 실측(154문항): BM25 nDCG@4 0.151·빈 결과 31·잡음 40/46, e5-small 격자 1위 nDCG 0.166·빈 결과 4·잡음 43/46(질의 107ms), bge-m3 격자 1위 nDCG 0.171·잡음 46/46(질의 885ms). 그래서 기본 모델은 e5-small 이고, bge-m3 의 `vpass`·`fbsim` 은 잡음을 줄이려 유사도 p99 근처로 올린 값이다(재측정 전).
- S7. 쓰임 표시(memory-loop R42)는 그 턴의 사용자 글(`q`, 300자)을 함께 남긴다. 답한 세션의 `used`/`unused` 는 유사도를 알면 지금 질문과 그때 질문의 코사인이 `fbsim` 이상일 때만 더하고, 모르면 그때 겹친 낱말과 절반 이상 겹칠 때만 더한다. 기억 전체를 깎지 않는다. 표시 파일이 1MB 를 넘으면 끝 2,000줄만 남긴다.
- S8. 평가는 `scripts/eval-hybrid.py --eval DIR --mem DIR --data DIR [--grid]` 다. 평가 묶음(`prompts.json`, `gold.json` 등급 2·1)은 저장소 밖에 둔다. BM25 와 하이브리드를 같은 지표로 잰다: recall@4, nDCG@4, 정밀도(넣은 기억 파일 중 정답), 빈칸(정답이 있는데 못 넣은 글), 잡음(정답 없는 글에 넣은 수), 턴당 글자, 지연. `load: always` 기억은 정답에서 뺀다. `--grid` 는 유사도 분포의 분위수로 문턱 격자를 돌려 상위 5개를 보인다.
- S9. 새벽 정리(`dream.sh`, 지표 수집 바로 뒤)가 `recall-tune.py` 를 부른다. 의미 검색이 설치돼 있고, 최근 90일 쓰임 표시 중 질문 글(`q`)이 있는 질문이 30개, 「씀」이 20개 이상일 때만 돈다. 그 질문들을 지금 계수와 둘레 격자(`vmin`·`vpass` ±0.02, `w_vec` 0.5·1·2, 범위 안)로 다시 검색해, 넣게 되는 줄 중 「씀」 +1·「안 씀」 -0.5 점수가 지금보다 「씀」 수의 5%(최소 2) 이상 높을 때만 `recall-tune.json` 을 바꾸고 `recall-tune.log` 에 한 줄 남긴다. 300초 안쪽이고 실패해도 정리는 계속된다. 표시는 실제로 넣은 줄에만 있으므로 넣지 않았던 기억을 새로 찾는 쪽은 배우지 못한다(그쪽은 S8 평가 묶음이 맡는다).

## 흐름
1. 사용자가 `maru embed install` 을 한 번 돌린다.
2. 턴마다 변경분 훅 → `recall.recall` → `vec_sims` 가 후보 글(기억: 이름·설명·단서·적용·본문 앞, 합쳐 600자 / 줄: 설명)과 쓰임 표시의 옛 질문을 보낸다.
3. 처음 몇 턴은 도우미가 뜨고 벡터를 만드는 동안 BM25 만 쓴다. 그 뒤로는 바뀐 기억의 벡터만 새로 만든다.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| mem-recall-hybrid | scripts/recall.py | `def fuse(` | BM25 와 유사도의 RRF 결합·하이브리드 문턱(S4) |
| mem-embed-models | scripts/embed.py | `MODELS = {` | 고를 수 있는 모델과 접두어·풀링(S1) |

## 파일과 데이터
- `data/embed/`: `venv/`, `model/`(manifest·onnx·tokenizer), `cache.npz`, `embed.sock`, `serve.lock`, `serve.log`, `spawn.at`.
- `data/state/recall-tune.json`: `{"model": 이름, "hyb": {계수}}`.
- 환경 변수: `MARU_EMBED=0`(끄기), `MARU_EMBED_FAKE=1`(시험용 글자 2-gram 가짜 모델).

## 시험
- `scripts/test-embed.sh`: 미설치·끄기는 BM25 그대로, 가짜 모델로 띄우기·유사도·캐시, 결합 문턱(vpass·vdrop·맞장구), 계수 범위·모델 불일치, 쓰임 표시의 질문 유사도, 표시 파일 자르기. numpy 가 없으면 건너뛴다.
- 계수 맞추기(S9)는 시험용으로 최소 표본을 낮춰 읽기·시험 실행·격자 범위를 본다.
- 실제 모델의 품질은 시험이 아니라 `eval-hybrid.py` 로 잰다.
