# 답변 화면 강조 위계

상태: 설계안. 코드는 아직 바꾸지 않았다.
대상: 읽기 화면의 답변 화면 블록(`.read-surf*`)과 그 위의 직답 한 문장.
근거 자료: 개발 화면 캡처 5장(`readsurf`, `readsurfwx`, `readsurfpx`, `readsurfste`, `readsurfsteopen`), `app/renderer/style.css`, `docs/specs/ui-theme.md`, `docs/specs/surface-block.md`, `docs/plans/palette.md`.

## 1. 진단 (캡처에서 본 것)

1. 바탕이 위계를 말하지 않는다. 수치 카드, strip 칸, range 묶음, 그래프, 표, note 가 모두 같은 `--box` 바탕이다. `readsurfwx` 에서는 `--box` 상자가 14개 나온다. 눈이 먼저 갈 곳이 바탕으로 갈리지 않는다.
2. 노란 면이 화면에서 가장 큰 색 면이다. `readsurfste` 의 경고 상자는 본문 폭 전체에 높이가 약 140px 이다. 같은 화면의 다른 색(초록 화살표, 노란 점선 원)은 글자나 아이콘 크기다.
3. 경고 상자에 행동이 필요 없는 사실이 들어 있다. `readsurfpx` 의 "지수는 가상 값이며 실제 시세가 아닙니다."와 `readsurf` 의 "새 상자는 아직 적용 전입니다."는 note 에 해당한다. 지시문은 이미 좁혔지만(`prompts/read-surface.md` 28행) 화면 표현이 여전히 가장 강하다.
4. 노랑이 세 가지 뜻으로 쓰인다. `readsurfsteopen` 한 화면에 check 의 no(노란 점선 원 2개), 카드 태그 warn(노란 느낌표 1개), 경고 상자(2줄)가 함께 나온다. 뜻은 "확인 못 함", "주의", "행동이 필요한 위험"으로 서로 다르다.
5. stat 의 up/down 색이 좋고 나쁨이 아니라 방향만 나타낸다. `readsurfwx` 의 "최저 9도 ↓ 수요일"이 빨강이고 "최고 27도 ↑ 금요일"이 초록이다. `readsurfste` 의 "↑ 실패 0"도 초록이다. 빨강·초록이 뜻 없이 색 수만 늘린다. `readsurfpx` 한 화면에는 초록·빨강·파랑·노랑 네 색이 나온다.
6. stat 의 주의 상태(`st-warn`)는 색만으로 구분된다. `readsurf` 의 "경고 2 / 확인 필요"에는 아이콘이 없다. 화면 읽기 프로그램용 글만 있다.
7. 접힌 구역 머리가 본문보다 강하다. `readsurfste` 의 "바꾼 항목", "시험 기록" 머리는 테두리 상자 + 15px 굵은 글자다. 모양이 아래 입력창과 비슷하고, 펼친 근거보다 먼저 눈에 들어온다.

## 2. 위계 단계 정의

판단 기준은 "읽는 사람이 이것 없이 결론을 내릴 수 있는가"다. 없으면 결론을 못 내리는 것이 위 단계다.

| 단계 | 이름 | 무엇이 이 단계인가 | 글자색 | 크기·굵기 | 바탕 | 테두리·표지 |
|---|---|---|---|---|---|---|
| L1 | 결론 | 답 그 자체. 이것만 읽어도 결론을 안다 | `--ink` | 18 굵게(title), 20 굵게(stat 값) | 없음. stat 만 `--box` | 없음 |
| L2 | 행동·판단 | 결론을 받아들이기 전에 꼭 봐야 하는 것. 위험, 확인 못 한 일, 고를 일 | `--ink` | 14 보통. 짧은 경고 결과만 굵게 | 없음 | 상태 아이콘. 경고만 왼쪽 2px `--warn` 선 |
| L3 | 근거 | 결론을 뒷받침하지만 없어도 결론은 같다 | 머리 `--ink`, 내용 `--soft` | 머리 15 굵게, 내용 14 보통 | 자료 상자만 `--box` | 없음 |
| L4 | 보조 | 이름표, 단위, 축, 출처, 개수, 조건 | `--mute` | 12 보통 | 없음 | 없음 |

- 직답 한 문장(블록 위 마크다운 문단)은 L1 이다. 지금 14px `--ink` 그대로 둔다. 블록 title 과 함께 결론을 말하므로 크기를 올리지 않는다.
- 상한: 한 화면의 L1 은 title 1개 + stat 값 4개까지다. 파서 한도(stat 8개)는 그대로 두고, 지시문에 "stat 은 4개 이하"를 권한다. stat 이 5개를 넘으면 20px 굵은 숫자가 결론보다 많아진다.
- L2 의 노란 표지(경고 줄 + stat 주의)는 한 화면에 3개까지를 지시문에 권한다. 코드로 막지는 않는다.
- 글자 크기 다섯 단계(12/14/15/18/20)는 유지한다. 단계 구분은 크기보다 색(`--ink`/`--soft`/`--mute`)과 바탕 유무로 한다. 예외로 표 글자가 지금 13px 이다(`.read-table` 이 블록 밖 규칙). 블록 안에서는 14/12 로 맞춘다(§3).

## 3. 부품별 배정과 CSS 변경

| 부품 | 단계 | 변경 |
|---|---|---|
| 직답 한 문장 | L1 | 유지 |
| 출처 표지 `.read-surf-src` | L4 | 유지(12 `--mute`) |
| title | L1 | 유지 |
| sub | L4 | 유지(14 `--mute`). 크기는 14 그대로 둔다. title 바로 밑 설명이라 12면 너무 작다 |
| stat 값 | L1 | 유지 |
| stat 이름·설명 | L4 | 유지 |
| stat up/down | L4 | `.read-surf-stat-n.up`, `.down{color:var(--surf-pos)/var(--surf-neg)→var(--soft)}`. 화살표 아이콘이 방향을 말한다 |
| stat 주의(st-warn) | L2 | 값은 `--ink` 로 되돌리고 설명 줄에만 `--warn` + 경고 아이콘 |
| check 머리 | L3 머리 | 유지(15 굵게). 오른쪽 요약 `.read-surf-chk-s{color:var(--mute)→var(--soft)}` |
| check 항목 이름 | L2 | 유지(14 `--ink`) |
| check 근거 | L4 | 유지(12 `--mute`) |
| check ok 아이콘 | L2 | 유지(`--pos`) |
| check no 아이콘 | L2 | `.read-surf-ic.st-no{color:var(--surf-warn)→var(--soft)}`. 점선 원 모양이 뜻을 말한다 |
| check skip 아이콘 | L4 | 유지(`--mute` 줄표) |
| warn | L2 | §4 |
| section 머리(펼침) | L3 머리 | 유지 |
| section 머리(접힘) | L3 머리 | 바탕·테두리를 낮춘다(§7) |
| card | L3 | 이름 `.read-surf-card-t`, `.read-surf-cli-n{font-weight:700→600}`. 설명은 유지 |
| card 태그 | L4 | 유지. 상태 낱말 태그의 아이콘 색도 유지 |
| bar(진행 막대) | L3 | `.read-surf-bar-f{background:var(--soft)→var(--data)}` |
| kv | L3 | 유지(이름 `--mute`, 값 `--ink`) |
| note | L3 | `.read-surf-note{background:var(--surf-box)→transparent;padding:6px 12px→0}`. 글자색 `--soft` 유지 |
| table | L3 | 글자 13→14, 머리 낮춤(§7) |
| line·bars 그래프 | L3 | 유지. 제목 `.read-surf-tt` 은 L4 로 유지 |
| range | L3 | 이름 칸 폭을 줄인다(§6) |
| strip | L3 | 유지 |
| choice 질문·단추 | L2 | 유지. 주황 금지 규칙도 유지 |
| next | L4 | 유지. 위 구분선만 뺀다(§6) |

## 4. 경고의 표현

결정: 넓은 노란 바탕을 없앤다. 왼쪽 2px `--warn` 선 + `--warn` 경고 아이콘 + `--ink` 본문으로 낮춘다.

근거:
- 면적. 지금 경고 상자는 `readsurfste` 에서 약 940×140px 이다. 왼쪽 선은 2×140px 이다. 노란 면적이 수백 분의 1로 준다. 아이콘과 선이 남아서 경고라는 것은 여전히 보인다.
- 대비. 지금 노란 바탕(`--warn` 13% + `--panel` = #302A1B) 위 `--ink` 는 12.75:1, 조건 글자 `--soft` 는 8.64:1 이다. 바탕을 빼면 `--panel` 위에서 각각 16.31, 11.06 으로 오른다. 바탕과 판의 대비는 1.28:1 뿐이라 바탕이 읽기를 돕지 않는다.
- 색 수. 노랑을 선·아이콘에만 쓰면 한 화면의 노란 면이 사라진다. 노랑은 "행동이 필요한 위험"과 "stat 주의"에만 남는다(§5).
- 위계. 경고는 L2 다. L1(title, stat 값)보다 강하면 결론보다 경고를 먼저 읽는다. 지시문이 경고를 "사용자가 행동해야 하는 위험"으로 좁혔으므로 표현은 L2 의 다른 부품(check)과 같은 무게면 된다.
- 위험. 바탕을 빼면 경고가 덜 띈다. 그래서 짧은 결과(60자 이하)의 굵게는 유지한다. 굵은 `--ink` 줄 + 노란 아이콘 + 노란 선 세 가지가 함께 경고를 알린다.

겹치지 않게 하는 규칙:

| 표지 | 모양 | 색 | 뜻 |
|---|---|---|---|
| warn 줄 | 왼쪽 선 + 삼각 경고 아이콘 | `--warn` | 행동이 필요한 위험 |
| stat 주의 | 설명 줄 앞 삼각 경고 아이콘 | `--warn`(설명 글자만) | 이 숫자를 확인해야 한다 |
| check no | 점선 원 | `--soft` | 확인하지 못했다(위험인지는 모른다) |
| check skip | 줄표 | `--mute` | 범위 밖이라 하지 않았다 |
| card 태그 warn | 느낌표 원 | `--warn` | 카드 안의 주의 |

## 5. 색의 쓰임 규칙

- 상태색은 아이콘, 짧은 상태 글자, 2px 선에만 쓴다. 면(바탕 채움)에는 쓰지 않는다.
  - `--pos`: check ok, 카드 태그 ok.
  - `--neg`: 카드 태그 fail.
  - `--warn`: warn 줄, stat 주의, 카드 태그 warn.
- stat 의 up/down 은 상태색을 쓰지 않는다. 방향은 좋고 나쁨이 아니기 때문이다. 블록 문법이 좋고 나쁨을 따로 받지 않으므로 색을 줄 근거가 없다.
- 자료색 `--data` 는 양을 그리는 표시에만 쓴다: 선, 막대, 범위 막대, 진행 막대, 날씨 아이콘. 글자에는 쓰지 않는다.
- 바탕 단계와 위계:
  - `--panel`(판): L1 title, L2, L4 글자가 바로 놓인다.
  - `--box`: 자료를 담는 상자만 쓴다(stat, card, 그래프, range, strip, 표). 글 부품(note, warn)은 상자를 쓰지 않는다.
  - `--box2`: `--box` 상자 위의 호버, 접힌 머리의 호버.
  - `--bg`: 블록 안에서 쓰지 않는다(그래프 점 속 채움만 예외, 유지).
- 한 화면에 동시에 나오는 색 상한: 회색 세 글자색(`--ink`, `--soft`, `--mute`) 외에 색상 3가지까지. 변경 후 `readsurfpx` 는 파랑·노랑 2가지, `readsurfsteopen` 은 초록·노랑 2가지가 된다.
- 주황(`--or`, `--or2`)은 블록 안에서 쓰지 않는다. 포커스 고리도 지금처럼 `--soft` 다.
- 새 변수는 없다. 모든 변경은 기존 변수로 한다.

참고 대비(상대 휘도 공식): `--warn`/`--panel` 9.51(선, 비글자 3:1 기준 이상), `--data`/`--panel` 7.67, `--data`/`--line2` 4.76(진행 막대 채움과 길), `--line`/`--panel` 1.28, `--line2`/`--panel` 1.61.

## 6. 그 밖의 수정

1. 좁은 표의 빈 상자. `readsurf` 의 "남은 확인" 표는 2열이라 폭이 약 285px 인데, 회색 상자는 720px 까지 차 있다. 오른쪽이 빈 회색 면이다. `.read-surf-tb.fit .read-tw{width:fit-content}` 로 상자를 표에 맞춘다.
2. range 의 긴 빈칸. `readsurfwx` 에서 "월"과 최저값 "12" 사이가 약 190px 비어 있다. 이름 칸이 `13em` 이라서다. 눈이 줄을 따라가기 어렵다. 이름 칸을 `8em` 으로 줄인다.
3. 구분선이 겹친다. `readsurf` 블록 끝에서 choice 아래 next 위 선(`.read-surf-nextw` 의 border-top)과 블록 끝 선(`::after`)이 약 95px 간격으로 두 번 나온다. next 위 선을 뺀다.
4. 근거 목록 이름이 구역 머리와 경쟁한다. `readsurf` 의 "원인 후보"(15 굵게)와 그 아래 "설정 누락", "오래된 캐시"(14 굵게)의 차이가 1px 뿐이다. 목록 이름을 600 굵기로 낮춘다(§3).
5. 진행 막대가 가장 밝은 면이다. `readsurf` 의 "구현 단계" 막대는 `--soft`(판 위 11.06:1)로 거의 흰색이다. title 보다 먼저 눈에 들어온다. `--data`(7.67:1)로 바꿔 다른 그래프와 같은 자료색을 쓴다.

## 7. 구현 담당에게 주는 변경 목록

`app/renderer/style.css` (모두 `.read-surf` 구역 안. 색은 변수만):

```
.read-surf-stat-n.up{color:var(--soft)}
.read-surf-stat-n.down{color:var(--soft)}
.read-surf-stat.st-warn .read-surf-stat-v{color:var(--ink)}
.read-surf-stat.st-warn .read-surf-stat-n{color:var(--surf-warn)}
.read-surf-chk-s{color:var(--soft)}
.read-surf-ic.st-no{color:var(--soft)}          /* .st-warn 과 묶인 선택자를 둘로 나눈다 */
.read-surf-ic.st-warn{color:var(--surf-warn)}
.read-surf-card-t{font-weight:600}
.read-surf-cli-n{font-weight:600}
.read-surf-bar-f{background:var(--data)}
.read-surf-note{background:transparent;padding:0}
.read-surf-warn{gap:8px;border-radius:0;padding:2px 0 2px 12px;background:transparent;border-left:2px solid var(--surf-warn)}
.read-surf-fold-h{background:transparent;border:1px solid var(--line)}
.read-surf-fold-h:hover{background:var(--box);border-color:var(--line2)}
.read-surf-fold-r{color:var(--soft)}
.read-surf-tb .read-table{font-size:14px}
.read-surf-tb .read-table th{background:transparent;color:var(--mute);font-size:12px;font-weight:400}
.read-surf-tb .read-table th{border-bottom-color:var(--line2)}
.read-surf-tb.fit .read-tw{width:fit-content}
.read-surf-rr{grid-template-columns:minmax(0,8em) minmax(0,1fr) minmax(2.5em,auto)}
.read-surf-nextw{border-top:0;padding-top:0}
```

- 표 머리줄 아래 선만 `--line2` 로 둔다. 칸 사이 선은 지금의 `--ink` 9% 혼합을 유지한다. 머리 바탕을 뺐으므로 머리와 몸통을 이 선 하나로 가른다.
- 접힌 머리의 제목은 `.read-surf-sec-t`(15 굵게)를 그대로 쓴다. 펼친 구역 머리와 같은 단계라서다.
- 좁은 폭 컨테이너 쿼리 안의 `.read-surf-rr`(9em)도 `6em` 으로 줄인다.

`app/renderer/renderer-read.js` 의 `readSurfPart` stat 부분(`'read-surf-stat' + (wn ? ' st-warn' : '')` 줄 근처):
- `st-warn` 이면 설명 줄 `.read-surf-stat-n` 앞에 `surfIcon('warn')` 을 붙인다. 지금은 색만 다르다. 설명이 비었으면 아이콘만 그린다.

`prompts/read-surface.md`(크기 한도 4400바이트 안에서):
- "stat 은 4개 이하"와 "warn 은 화면에 2줄 이하"를 한 줄로 더한다.

시험(`app/tests/*.js`)에서 고칠 것:
- 글자 크기 단계 시험은 그대로 통과해야 한다(12/14/15/18/20 만 쓴다).
- 주황 허용 선택자 시험은 바뀌지 않는다(블록 안에 주황을 더하지 않는다).
- `.read-surf-warn` 의 `color-mix` 바탕을 검사하는 시험이 있으면 새 모양에 맞춘다.

조심할 점:
- `.read-surf-ic.st-no,.read-surf-ic.st-warn` 은 한 규칙이다. 둘로 나누지 않고 값만 바꾸면 카드 태그 warn 아이콘까지 회색이 된다.
- 경고에서 바탕을 빼도 `role="group"` 과 `aria-label` 은 그대로 둔다.
- 블록 글은 신뢰할 수 없다. 접힌 머리를 낮출 때 주황이나 채운 단추 모양을 쓰지 않는다.

## 8. 확인하지 못한 것

- 변경 후 화면은 그려 보지 않았다. 위 대비 값은 계산이고, 실제 보임새는 `MARU_APP_UI=readsurf*` 다섯 화면으로 다시 찍어 확인해야 한다.
- 표 글자가 캡처에서 실제 13px 인지는 재지 않았다. 코드(`.read-table{font-size:13px}`)를 근거로 썼다.
- 실제 모델 답변에서 warn 이 얼마나 자주 나오는지는 보지 못했다. 지시문을 좁힌 뒤의 빈도를 모른다.
- 밝은 화면 테마가 있는지 확인하지 못했다. 이 설계는 어두운 `:root` 값만 기준으로 했다.
- 왼쪽 2px 선이 경고로 충분히 띄는지는 사람이 봐야 한다. 부족하면 선을 3px 로 늘리는 것이 다음 단계이고, 바탕을 되살리는 것은 그 다음이다.
