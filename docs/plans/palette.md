# 앱 배색 규칙

상태: 구현 완료(app/renderer/style.css 의 :root). 설치된 앱에는 아직 반영하지 않았다.

방향: 갈색 기 없는 중립 어두운 회색. 깊이는 테두리 선이 아니라 바탕의 밝기 차이로 나타낸다. 주황은 상징 자리에만 쓴다. 긍정·부정·경고는 뜻이 있을 때만 쓴다.

## 1. 변수

색 값은 style.css 의 :root 한 곳에만 둔다. 규칙 안에는 변수만 쓴다. 시험(app/test.js)이 :root 밖의 직접 쓴 #색·rgb( 를 막는다.

| 변수 | 값 | 쓰임 |
|---|---|---|
| --bg | #0B0B0C | 창 바탕. main.js 의 WIN_BG 도 같은 값이다(시험이 비교한다) |
| --panel | #151516 | 판(작업 공간 목록, 읽기 화면, 오른쪽 판들). 터미널 바탕 |
| --box | #1E1E20 | 판 안의 상자(수치 카드, 입력창, 항목) |
| --box2 | #27272A | 상자 안의 상자, --box 위의 호버. 태그 바탕 |
| --line | #2A2A2D | 가는 선(구분선, 대화 상자 테두리) |
| --line2 | #3A3A3E | 강조 선. 단추·입력창 테두리. 스크롤 막대 |
| --ink | #F2F2F3 | 본문 |
| --soft | #C9C9CE | 조금 흐린 본문. 태그 글자 |
| --mute | #9A9AA2 | 보조 글자. 호버·입력창 포커스 테두리 |
| --sel | #2E2E32 | 선택된 항목의 바탕. --box2 보다 밝다(아래 §2 사다리) |
| --term-sel | #F2F2F347 | 터미널 선택 영역(--ink 의 약 28% 알파가 든 8자리 hex) |
| --or | #FF8A2A | 상징 주황 |
| --or2 | #FFB46B | 주황의 밝은 단계 |
| --pos | #5FCB8A | 긍정. 원격 토글 켜짐 |
| --neg | #F27B7B | 부정, 오류, 삭제 |
| --warn | #E8B33C | 경고 문구·경고 띠. 주황과 구분되게 노란 쪽 |
| --data | #7FA8F5 | 그래프의 선·막대·범위 막대, 날씨 아이콘 |
| --dog-gold | #D9A85E | 강아지 털 색(골든·푸들 등). 상태 뜻 없음 |
| --dog-tan | #B8794A | 강아지 털 색(갈색 무늬). 상태 뜻 없음 |
| --dog-brown | #6B4732 | 강아지 털 색(짙은 갈색). 상태 뜻 없음 |
| --dog-silver | #B3AFAA | 강아지 털 색(회색 계열). 상태 뜻 없음 |
| --dog-white | #EAE5DC | 강아지 털 색(흰색 계열). 상태 뜻 없음 |
| --dog-run-l, --dog-run-b | #ECECEE, #B9B9BF | STATUS 도트 강아지(dogsprites.js)의 밝은 면·기본 면. 흑백 4단 명암 |
| --dog-run-d, --dog-run-o | #7D7D85, #2B2B2F | STATUS 도트 강아지의 그늘 면·윤곽 |
| --dog-ink | #22180F | 목록 얼굴의 윤곽 필터 |
| --dog-bg-golden | #B7C6EE | 목록 얼굴 칸 바탕(골든). 파스텔 |
| --dog-bg-corgi | #AFD3DE | 목록 얼굴 칸 바탕(코기) |
| --dog-bg-beagle | #B3A6D6 | 목록 얼굴 칸 바탕(비글) |
| --dog-bg-poodle | #E6D9B3 | 목록 얼굴 칸 바탕(푸들) |
| --dog-bg-maltese | #E6B3C6 | 목록 얼굴 칸 바탕(말티즈) |
| --on-or | var(--bg) | 주황 채움 위의 글자 |
| --shade, --on-shade | #000000, #FFFFFF | 그림자·덮개의 검정 반투명, 강아지 귀 음영, 어두운 덮개 위의 흰 글자 |

답변 화면의 --surf-pos, --surf-neg, --surf-warn, --surf-box 는 --pos, --neg, --warn, --box 를 가리킨다. 기억 종류 색 넷(--mt-user 등)은 따로 둔다. --mt-user 는 --or 를 쓴다. --dog-tan·--dog-gold 는 주황 계열이지만 털 색일 뿐이다. 털은 칸의 왼쪽·아래 가장자리까지 닿는다. 상태 테두리는 outline-offset 1px 로 칸에서 떨어뜨려 털 색(--dog-tan·--dog-gold)과 주황 테두리가 붙지 않게 한다.

## 2. 판과 상자

- 판(.card, .read-wrap, .term-wrap, .mv-graph)의 테두리는 투명이다. 기억 보기 상세 판(.mv-detail)은 --box 바탕이고 그 안의 .mv-pre 는 --box2 다(같은 색 판 위에서 묻히지 않게). 바탕 밝기로 구분한다.
- 판 안 상자(수치 카드, 항목, 알림 항목, 입력창 바탕)는 --box 바탕에 투명 테두리다. 상자 안 상자는 --box2 다.
- 누르는 것 중 단추·입력창·선택 칸은 --line2 테두리를 둔다. 목록의 줄 단추(.quest, .todo, .mv-row, .mi 등)는 테두리 없이 바탕 밝기로 구분한다.
- 대화 상자와 설정 카드는 --line 테두리를 둔다(떠 있는 층이라 약한 선이 필요하다).
- --box·--box2 위의 구분선(.sep, 표 머리줄 아래 선, .kbd 테두리, 그래프 격자, 막대 길)은 --line2 를 쓴다. --line 은 --panel·--bg 위에서만 쓴다.

### 선택·호버 사다리

원칙: 기본 < 호버 < 선택 순으로 밝다.

| 바탕 | 기본 | 호버 | 선택 |
|---|---|---|---|
| --panel 위 | 바탕 그대로 | --box | --sel |
| --box 위 | --box | --box2 | --sel |

- 선택과 기본의 대비가 1.25:1 에 못 미치면(--box 위: 1.23) 테두리나 막대로 보강한다. 기억 목록(.mv-row.sel)과 설정 단계(.su-steps li.current)는 --mute 테두리, 명령 목록(.read-cmd.sel)은 왼쪽 2px --ink 막대다.
- 작업 공간(.ws.active)은 --sel + --line2 테두리 + 왼쪽 2px --ink 막대다. 프로젝트(.proj.on)는 --sel + --line2 테두리다. 달력(.cal-d.sel)은 --sel + 1px --soft 테두리이고, 오늘 표시의 --or 테두리와 구분된다(둘 다면 --or 테두리 안쪽에 --soft 선).
- 호버·선택된 줄 안의 알약(.mv-tg, .ws .chip, .cs-opt .tag)은 --line2 바탕으로 한 단계 올린다.
- --mute 글자는 --sel 위에서 4.84:1 이다. 4.5:1 이상이라 글자색을 올리지 않았다.
- 꺼진(disabled) 단추 글자는 3:1 이상이면서 켜진 상태보다 흐리다. 주 단추(.btn.primary:disabled)는 주황 채움을 빼고 --line2 테두리 + --mute 글자로 바꾼다.

## 3. 주황을 쓰는 곳

이 목록뿐이다. 점검은 `grep -nE "var\(--or2?\)" app/renderer/style.css` 로 한다.

| 자리 | 규칙 |
|---|---|
| 로고(동그라미 표식, MARU 글자) | .logo, index.html 의 svg |
| 레벨 표시와 성장도 막대 | .lv, .bar-fill |
| 주 단추 채움 | .btn.primary(모달 확인), .read-send(읽기 입력창 「보내기」) |
| 활성·대기 상태 표시(얼굴 테두리, 대기는 --or) | .ws .dog.busy, .ws .dog.waiting, .party-row.working .pd, .sq-dot, .term-bar .accent, .read-rail-dot.busy, .read-rail-dot.wait, 키프레임 breathe |
| 대기 문구(--or2) | .read-status.wait, .read-input-note.wait |
| STATUS 원 바깥 선 | .core.busy .core-ring(--or), .core.waiting .core-ring(--or2). index.html 에서 주황을 쓰는 것은 로고뿐이다 |
| 달력 | .cal-d.today(오늘 테두리), .cal-d .dots i(기록 점) |
| 키보드 포커스 고리 | :focus-visible 의 outline 과 box-shadow |
| 터미널 커서 | renderer.js 의 termTheme(--or) |
| 기억 종류 색 | --mt-user |

예외: 답변 화면의 단추(.read-sb)와 접는 머리줄(.read-surf-fold-h)의 포커스 고리는 에이전트가 만든 화면이라 주황 대신 --soft 를 쓴다.

플랜 사용량 막대(.u-fill)는 주황이 아니다. 보통은 --soft, 경고 수준은 --warn, 위험 수준은 --neg 다. 머리줄의 배터리·디스크 아이콘은 --soft, 사용자 아바타는 --line2 선 + --ink 글자다.

시험(app/test.js)이 이 목록을 선택자 단위로 검사한다.

## 4. 주황 대신 쓰는 색

| 예전 주황 자리 | 지금 |
|---|---|
| 선택된 작업 공간·항목 | --sel 바탕 + --line2 테두리(작업 공간은 왼쪽 2px --ink 막대 추가) |
| 작업 공간의 안 읽음 표시 | 상태 점에 겹친 6px --ink 점(.ws .ud) |
| 작은 단추·알약 단추의 테두리와 글자 | --line2 테두리, --ink 또는 --soft 글자 |
| 호버 | 위 사다리(--box 또는 --box2 바탕), 단추는 --mute 테두리 |
| 태그 | --box2 바탕 + --soft 글자 |
| 구역 제목, 링크처럼 보이는 글, 화살표 | --ink, --soft, --mute |
| 스크롤 막대 | --line2 |
| 「읽기 화면」 토글 | 켜짐은 --ink 테두리 + --box2 바탕 |
| 입력창 포커스 | --mute 테두리 |
| 원격 토글 켜짐 | --pos |
| 경고 문구·경고 띠, 확인 필요·위험 표지, 답변 화면의 warn | --warn(노랑은 위험·경고에만 쓴다) |
| 입력 대기(사용자의 답을 기다림) | 주황 계열: 글자 --or2 + --box 바탕, 점 --or |
| 오류·삭제 | --neg |
| 그래프 선·막대·범위 막대, 날씨 아이콘 | --data |

## 5. 터미널(xterm)

배경 --panel, 글자 --ink, 커서 --or, 선택 영역 --term-sel. renderer.js 의 termTheme 이 :root 변수를 getComputedStyle 로 읽는다. xterm 은 선택 영역 색이 불투명(#rrggbb)이면 투명도 0.3 을 자동으로 건다. 그래서 --term-sel 은 알파가 든 8자리 hex(#rrggbbaa)로 둔다. 시험이 형식을 정규식으로 본다. 선택 영역은 --panel 위에서 #535354 가 되고, 선택된 --ink 글자는 그 위에서 6.87:1, 선택 영역과 --panel 의 대비는 2.38:1 이다. ANSI 16색은 xterm 기본값 그대로다(Claude Code 가 쓰는 색).

## 6. 대비(상대 휘도 공식)

기준: 본문 글자 4.5:1 이상, 보조 글자 3:1 이상.

| 글자색 | --bg | --panel | --box | --box2 | --sel |
|---|---|---|---|---|---|
| --ink | 17.59 | 16.31 | 14.88 | 13.31 | 12.09 |
| --soft | 11.93 | 11.06 | 10.09 | 9.03 | 8.20 |
| --mute | 7.04 | 6.53 | 5.96 | 5.33 | 4.84 |
| --or | 8.36 | 7.75 | 7.07 | 6.33 | 5.74 |
| --or2 | 11.24 | 10.42 | 9.50 | 8.51 | 7.72 |
| --pos | 9.74 | 9.03 | 8.24 | 7.37 | 6.69 |
| --neg | 7.40 | 6.86 | 6.26 | 5.60 | 5.08 |
| --warn | 10.25 | 9.51 | 8.67 | 7.76 | 7.05 |
| --data | 8.26 | 7.67 | 6.99 | 6.26 | 5.68 |

종류별 얼굴 칸 바탕(--dog-bg-*)과 어두운 --panel 의 대비는 8.12(비글)~12.98(푸들)로 약 8~13:1 이다(--box 위 7.40~11.84, --sel 위 6.02~9.62).

바탕끼리의 대비: --box/--panel 1.10, --box2/--box 1.12, --sel/--box2 1.10, --sel/--box 1.23, --sel/--panel 1.35. 알약 글자 --soft 는 --line2 바탕 위에서 6.86:1 이다.

주황 채움 위의 글자(--on-or = --bg): 8.36. 경고 채움(.apv-meta .risk) 위의 글자: 10.25.

--line2 테두리는 --box 위에서 1.47:1 이다. 글자가 아니라 테두리라서 글자 기준 밖이다. 입력창은 --box 바탕이 판과 구분되고, 포커스 때 --mute 테두리(5.96:1)가 나온다.
