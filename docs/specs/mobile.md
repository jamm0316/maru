# 모바일 화면 (1단계 진행 중)
핸드폰에서 마루를 쓰는 원격 화면. 따로 도는 앱이 아니라 맥에서 도는 마루 앱에 붙는 모바일 웹 앱(PWA, 홈 화면에 추가)이다. 맥 앱이 작은 웹 서버를 띄우고, 폰은 그 서버에 WebSocket 으로 붙는다. 1a(서버·짝짓기·허용 목록)는 구현됐고, 1b 부터는 계획이다.

## 약속
- R1. 폰은 터미널을 보이지도 열지도 않는다. 설치·짝짓기·로그인·질문 답하기가 모두 화면에서 끝난다(`app/CLAUDE.md` 제품 전제). `pty*`·`readRestart` 같은 터미널 입출력 IPC 는 폰에 열지 않는다.
- R2. 폰은 덜 믿는 화면이다. 폰이 보낸 모든 요청은 맥 main 이 허용 목록(R6)과 보내기 검사로 다시 판정한다. 폰 쪽 검사는 보여 주기용일 뿐이다.
- R3. 보내기 규칙(`readCanSend`·`readCanSendForce`·`readForceOk`, main 의 `readSendChecked`)은 맥 화면과 같은 함수를 쓴다. 폰용으로 느슨하게 하지 않는다. 모호하면 보내지 않는다(reading-view R4).
- R4. 권한 질문에는 앱이 스스로 답하지 않는다(reading-view R4·R35). 폰은 카드를 보여 주고, 사용자가 폰에서 고른 답만 `readPermPick` 으로 넘긴다. 폴더 신뢰 질문·원격 동의 질문은 폰에서도 답하지 않고 「맥에서 확인해 주세요」로 알린다.
- R5. 맥은 공개 인터넷에서 들어오는 포트를 열지 않는다. 서버는 연결 층(R12)이 준 사설 주소에만 귀를 연다.
- R6. 폰에 열린 IPC 는 허용 목록에 있는 것뿐이다. 목록에 없는 이름은 거절하고 기록한다. 목록은 1a 에서 정하고 이 문서 「파일과 데이터」에 둔다.
- R7. 비밀값(토큰, 계정 정보, 키, 환경 변수, `spacesMyAccount` 같은 계정 정보, 기억 원문)은 폰으로 보내지 않는다. 파일 경로는 보이는 이름만 보낸다.
- R8. 기기 짝짓기는 맥 앱 화면의 QR 로만 한다. 폰이 먼저 열 수 없다.
- R9. 회사 칸은 기본으로 폰에 보이지 않는다. 사용자가 맥 앱 화면에서 켠 기기만 본다(기기별). 칸 판정은 맥 main 이 한다.
- R10. 폰에서 지우기·설정 바꾸기·기억 고치기·위젯 만들기·파일 편집은 1단계에 없다.
- R11. 맥이 잠들었거나 꺼져 연결이 끊기면 폰은 마지막으로 받은 화면을 흐리게 두고 「맥이 쉬는 중이에요. 마지막으로 본 시각 …」을 띄운다. 이때 입력은 막고, 쓰던 글은 폰에 남긴다. 다시 붙으면 자동으로 이어 간다. 보내려던 글을 맥이 깨어난 뒤 몰래 보내지 않는다.
- R12. 연결 층은 갈아 끼울 수 있다. 서버·인증·허용 목록(R2~R10)은 연결 방식(Tailscale 사설망, 마루 중계 서버)과 무관하게 같다. 연결 층이 하는 일은 「폰의 바이트를 맥 서버까지 옮긴다」뿐이다.
- R13. 중계 서버를 쓰게 되더라도 대화 내용은 기기 사이에서 암호화한 채 지나가고 중계는 읽지 못한다(중계를 고를 때의 조건).

## 화면 방향(사용자 승인 2026-12-22, 시안 /mnt/project-files/mobile-app/v2/)
- 아래 탭 막대가 없다. 총괄 마루와의 대화 한 줄이 홈이다(뮤즈식: 에이전트가 위, 말풍선은 사용자 글에만).
- 맨 위에 「답이 필요해요」 유리 카드 한 장(더미). 나머지 결과·요약은 테두리 없는 대화 줄로 들어간다.
- 작업 목록, 질문·승인, 강아지(레벨·오늘의 재주)는 아래에서 올라오는 시트다. 아래에 떠 있는 유리 입력창 하나.
- 강조색은 강아지 금색 하나, 주황은 「답이 필요」에만. 상태는 강아지 자세로 보인다(연결 점 없음). 결과 줄은 눌러 여는 줄로 둔다.

## 1단계 화면
넣는다(아래 5가지를 위 방향의 홈·시트로 담는다).
1. 오늘(첫 화면): 강아지, 오늘 카드(아침 요약·예약 결과·할 일·오늘의 재주·레벨), 입력창 하나. 입력창은 총괄 마루에게 보낸다.
2. 채팅: 총괄 마루 세션의 읽기 화면 + 입력. 사진 첨부는 1b 에서 넣는다.
3. 질문·승인 카드: 권한 질문(R4), 아이 세션 질문, 예약 질문. 먼저 다가오는 카드이며 알림에서 바로 열린다.
4. 작업 공간 목록: 작업 중·답 대기 표시와 들어가서 읽기·보내기.
5. 알림 모아 보기: 종 단추와 같은 목록, 누르면 그 자리로.

뺀다: 터미널, 파일 보기·편집, 위젯 만들기, 설정, 기억 편집, 새 작업 공간 만들기, 스킬·스쿼드 설치, 업데이트, 초기화. 필요하면 「맥에서 하세요」 카드로 알리기만 한다(명령 안내 문구는 쓰지 않는다).

## 폰에서 허용할 동작(후보, 1a 에서 확정)
읽기(맥 → 폰):
- 대화·작업 공간: `getWorkspaces` `talkGet` `onSurfChanged` `onWorkspacesChanged` `agentsGet` `actGet` `readOn` `readSnap` `readDiag`
- 오늘: `getPanels` `getSchedules` `scheduleDetail` `tipsGet` `tipsTrick` `getReports` `getProfile`(레벨·이름만)
- 알림: `onNoticeToast` `onNoticeGo` `inboxDetail`(읽기만) `noticePrefs`(읽기만)
- 질문: `kidAsks` `readSaskAnswer` 상태 조회
보내기(폰 → 맥, 모두 맥 main 이 재검사):
- `readSend` `readSendQueued` `readStop` `readReact` `readCopy`
- `readPermPick` `readMenuPick` `readSurveyPick` `readAskAnswer` `readSaskAnswer` `kidAnswer` `kidFormAnswer` `answerSchedule` `answerChildConsent`(R4 에 따라 폴더 신뢰·원격 동의는 거절)
- `activateWorkspace` `markTodo` `undoTodoMark` `noticeClear` `inboxMarkSeen`
- 1b: `readPasteImage` `readPasteBytes`(크기·형식 검사는 맥 main), `readImg`
열지 않는다: `pty*` `files*` `readOpenPath` `revealWorkspace` `widget*` `setProfile` `editMemory` `getMemories` `mcp*` `spaces*`(계정) `setup*` `reset*` `update*` `hooks*` `inbox*Install*` `closeWorkspace` `deleteSchedule` `newWs*` `subOpen`.

## 짝짓기와 인증
1. 맥 앱 화면의 「폰 연결」에서 QR 을 띄운다. QR 에는 서버 주소와 한 번 쓰는 코드(5분, 한 번)가 든다. 연결 층에 따라 주소 모양만 다르다.
2. 폰이 코드를 내면 맥 화면에 「이 폰을 연결할까요? 기기 이름」 확인 창이 뜬다. 사용자가 맥에서 「연결」을 눌러야 한다.
3. 연결하면 기기마다 다른 긴 열쇠를 폰에 준다. 맥은 열쇠의 해시만 저장한다. 열쇠는 폰의 PWA 저장소에만 둔다.
4. 이후 연결마다 열쇠를 낸다. 틀린 열쇠를 여러 번 내면 잠깐 막는다.
5. 맥 앱 화면에서 기기를 보고 하나씩 끊는다(열쇠 폐기). 끊으면 그 기기의 열린 연결도 닫는다.
6. 폰 쪽 열쇠가 새면 맥에서 끊는 것이 유일한 끈이다. 그래서 열쇠 유효 기간은 길게(예: 30일 무사용 시 만료) 두되 폐기는 즉시다.
7. 기기마다 칸 보기(R9)와 질문에 답하기 가능 여부를 따로 둔다. 기본은 개인 칸만, 답하기 가능.

## 흐름
1. 맥 앱이 서버를 켠다(설정에서 켠 때만, 기본 끔).
2. 폰이 열쇠로 WebSocket 에 붙고 맥이 기기·허용 목록·칸 범위를 정한다.
3. 폰의 `window.maru` 흉내판이 허용된 이름의 호출을 `{id, name, args}` 로 보낸다.
4. 맥 서버가 R2 검사 뒤 같은 IPC 처리기를 부르고 결과를 R7 걸러서 돌려준다.
5. 맥에서 이벤트(`on*`)가 나면 붙은 기기에만 보낸다.
6. 재사용: `app/lib/*.js`(`window.MaruLib`), `renderer-read.js` 읽기 화면, `dogsprites.js`, `style.css` 변수, `i18n.js`. 모바일 전용은 레이아웃과 흉내판뿐이다.
7. 끊김은 R11 로 보여 주고, 다시 붙으면 놓친 대화를 `talkGet` 으로 채운다.

## 구현 순서
- 1a 서버 뼈대: 맥 앱 서버(연결 층 인터페이스 + Tailscale 용 첫 구현), 짝짓기 QR·확인·열쇠, 허용 목록과 R2 검사, 기기 목록·끊기. 시험: 허용 밖 이름 거절, 열쇠 틀림, 코드 재사용 거절.
- 1b 읽고 보내기: 흉내판, 모바일 채팅·작업 공간 목록·질문 카드, 사진 첨부, 맥 잠듦 표시(R11). 시험: 보내기 규칙이 맥 화면과 같은 결과, R4 폰 선택만 전달.
- 1c 오늘과 알림: 오늘 화면, 알림 모아 보기, PWA 설치·오프라인 껍데기, 웹 푸시(iOS 16.4+ 홈 화면 PWA. 페이지는 HTTPS 로 열려야 하고 — Tailscale 은 기기 주소용 인증서를 준다 — 푸시 자체는 맥이 바깥으로 보내므로 연결 층과 무관하다).
- 1c 구현(12-22): PWA(`manifest.webmanifest`, 아이콘, `sw.js` 껍데기 담기, /api 는 담지 않음), 웹 푸시(맥이 VAPID 열쇠를 `data/mobile.json` 에 만들고, 폰이 「알림 받기」를 눌러 구독. 보내는 것은 답 기다림·내 일 끝남만, 그 기기가 볼 수 있는 칸만, 폰 화면이 열려 있지 않을 때만, 기기마다 20초에 한 번. 내용은 종류·작업 이름·id 뿐이고 aes128gcm 으로 폰만 푼다. 구독 주소는 알려진 푸시 서버의 https 만 받는다(SSRF 막기)), 폰 화면 문구 한국어·영어. 오늘 화면·알림 모아 보기는 v2 시안에서 대화 한 줄 홈으로 대신해 뺐다.
- 1d 다듬기: 회사 칸 켜기(기기별, R9), 연결 층 두 번째 구현(마루 중계), 접근성·다국어.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| 허용 목록 | `app/lib/mobile.js` | `MOBILE_CALLS` | 폰이 부를 수 있는 채널과 인자 다듬기(R6), 칸(R9) |
| 서버 | `app/main/mobile.js` | `mobileStart` | 127.0.0.1 서버, `/api/pair`·`/api/call`·`/api/events`(R5) |
| 처리기 적기 | `app/main/mobile.js` | `ipcMain.handle =` | main.js 가 맨 먼저 읽어 처리기를 적어 둔다 |
| 폰 표지 | `app/main/system.js` | `function fromMain` | 폰 이벤트는 `MOB.eventOk` 만 통과(R2) |
| 폰 화면 | `app/renderer/mobile/` | `m.js`·`sw.js` | 폰 웹 화면, 서비스 워커(껍데기·푸시 알림) |
| 맥 창 | `app/renderer/renderer.js` | `function openMobile` | 「폰 연결」: 켜기·Tailscale 로 열기·QR·기기 끊기 |
| mobile-push | app/main/mobile.js | `function mobileNotify(` | 앱 알림을 폰 푸시로(notices.js `push` 가 부른다). 암호화는 `app/main/mobile-push.js`(VAPID·aes128gcm) |
| 푸시 판정 | `app/lib/mobile.js` | `mobilePushPick` | 보낼 알림 종류·칸, 구독 주소 검사(`mobilePushSubOk`) |
| 시험 | `app/tests/mobile.js` | | 순수 판정과 소스 구역 |

연결 층(R12) 첫 구현은 Tailscale serve 로 정했다(서버는 루프백만, Tailscale 이 HTTPS 이름 `*.ts.net` 으로 들여보낸다). 아직 앱이 켜 주지 않는다(1b).

## 파일과 데이터
기기 목록(이름, 열쇠 해시, 칸 범위, 마지막 접속)은 맥의 마루 데이터 폴더에 둔다. 저장소에는 쓰지 않는다. 비밀값은 어디에도 평문으로 두지 않는다.

## 시험
계획: 허용 목록·보내기 위임·R7 거르기는 순수 함수로 `app/tests/` 에서 본다. 못 보는 것: 실제 폰 PWA 설치, 연결 층 실망 환경, 푸시.

## 이력
docs/plans 에 아직 없다. 사용자 결정 2026-12-21(모바일은 원격 화면, 0단계 건너뜀, 1단계 모바일 웹 앱).

## 미결(사용자 결정 대기)
- 연결 방식: Tailscale 사설망이냐, 마루 중계 서버냐(R13 조건 포함).
- 회사 칸을 폰에 보일지(추천: 기본 끔, 기기별로 켜기).
- 폰에서 질문에 답하는 것을 기본 허용할지.
