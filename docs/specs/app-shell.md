# 앱 뼈대
Electron 앱의 뼈대다. 작업 공간(wss)마다 pty 하나를 띄우고, 그 안에서 실행기 `scripts/maru-claude.sh` 로 Claude Code 를 시작한다. 창, 메뉴, 렌더러가 부를 수 있는 IPC, 설정, 상태 파일 읽기, 업데이트도 이 도메인이다.

## 약속
- R1. 렌더러는 `app/preload.js` 가 노출한 `window.maru` 함수만 부른다. 경로·URL·명령은 보내지 않는다. 작업 공간 id, 키, 짧은 문자열, 불리언만 보낸다.
- R2. main 은 모든 IPC 에서 `fromMain(e)` 로 보낸 창과 프레임 주소(INDEX_URL)를 확인한다. 작업 공간 id 가 main 의 표에 없으면 조용히 버린다.
- R3. 창은 `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` 다. 새 창, 이동, 리다이렉트, webview 는 막는다. 권한 요청과 다운로드는 거절한다.
- R4. pty 환경은 `ptyEnv` 가 만든다. 호스트 환경에서 Claude Code 가 물려준 변수를 지우고, `MARU_APP*`, `MARU_WS`, `MARU_PARENT_*`, `MARU_PROJECT`, `MARU_CHILD_*`, `MARU_REQ*`, `MARU_ASK_PUB` 와 `ELECTRON_*` 를 지운다. 앱이 정한 값만 다시 얹는다.
- R5. 요청 인증 키(`MARU_REQ_KEY`)는 마루가 될 수 있는 작업 공간(`maruEligible`)에만 준다. 하위 세션에는 주지 않는다.
- R6. 앱은 Claude Code 의 권한 질문에 사용자 대신 답하지 않는다. 선택 창에는 사용자가 읽기 화면의 선택 창 카드에서 고른 선택지만 넣고, 평점 질문에는 카드에서 고른 숫자 키만 넣는다. 확신이 없으면 pty 에 아무것도 쓰지 않는다. 질문 카드의 `terminal` 동작은 답이 아니라 "터미널로 물러나라"는 신호다.
- R7. 앱은 실행기를 정규 파일(링크 아님), 소유자와 쓰기 권한 검사, 실행 권한 확인을 모두 통과할 때만 쓴다. 하나라도 어긋나면 그냥 `claude` 를 부른다.
- R8. 창의 닫기는 숨기기다. pty 는 계속 돈다. 종료는 ⌘Q 나 트레이 "종료"뿐이고, 주의가 필요한 작업 공간이 있으면 확인 창을 먼저 띄운다.
- R9. 시험·캡처용 환경 변수는 `app.isPackaged` 가 거짓일 때만 듣는다. 예외: `MARU_APP_SMOKE=1` 은 패키징 빌드에서도 한 줄 찍고 끝난다. 시험 모드는 실제 `data/` 를 읽거나 쓰지 않는다.
- R10. 업데이트는 서명 검증을 통과한 파일만 설치한다. 서명 키가 없으면 앱 업데이트는 "미설정"이다.
- R10a. 코드 서명 신원: 빌드는 환경 변수 `MARU_SIGN_IDENTITY`(키체인에 있는 코드 서명 인증서의 이름)로 번들과 캘린더 도우미(`maru-cal`)를 서명한다. 없으면 임시 서명(`-`)으로 빌드한다. 임시 서명은 빌드마다 지정 요구 조건(cdhash)이 달라서 업그레이드 때 macOS 권한(화면 기록, 손쉬운 사용 등)이 풀린다. 인증서로 서명한 빌드의 지정 요구 조건은 「식별자 + 인증서」 꼴이고 cdhash 가 없다(번들, `maru-cal`, 도우미 앱에서 확인, 2026-12-08). cdhash 가 들어 있으면 번들 검사(`app/tools/verify-bundle.js`)가 실패한다. 교체 뒤 권한이 실제로 유지되는지는 아직 확인하지 못했다. 자체 서명 인증서는 `app/scripts/make-sign-cert.sh` 로 로그인 키체인에 만든다. `node-pty` 의 `.node` 파일은 임시 서명으로 남는다. 값의 판정은 `app/tools/sign-identity.js` 의 `signIdentity` 가 한다. 꼴이 틀리면 빌드가 멈춘다(조용히 임시 서명으로 바꾸지 않는다). 도우미의 식별자는 `com.maru.app.maru-cal` 로 고정한다. `verify-bundle.js` 는 신원을 정했는데 번들이나 도우미가 임시 서명이면 막고, 지정 요구 조건을 출력한다. `package.json` 의 `mac.identity: null` 은 그대로다(electron-builder 는 서명하지 않고 `after-pack.js` 가 한다). 인증서, 개인 키, 암호는 저장소·문서·로그에 두지 않는다. 이 서명은 업데이트 파일의 ed25519 서명(R10)과 다른 것이다.
- R11. 작업 공간 개수에는 상한이 없다(`WS_MAX` 는 `Infinity`). 목록은 `data/workspaces.json` 에 저장하고, 시험·스모크 모드에서는 저장하지 않는다.
- R12. 앱 아이콘은 파스텔 바탕(`--dog-bg-golden`) 위의 골든 강아지 얼굴이다. 살짝 옆에서 본 얼굴이 오른쪽 아래 모서리를 채우고 가장자리에서 잘린다. 세션 목록의 얼굴(`dog-golden`)과 다른 그림이다. 도안은 `app/tools/make-icon.js` 안에 있고 색만 `style.css` 색 변수에서 읽는다. 메뉴 막대 아이콘의 도안은 `make-icon.js` 안의 격자에 있다(R13). 앉은 강아지는 18×18 격자이고 26×18 판의 가운데에 놓는다. 헤더 로고는 동심원 그대로다.
- R13. 메뉴 막대 아이콘은 강아지 도트 그림이다. 일하는 중(`busy`)인 작업 공간이 하나라도 있으면 달리고(4장, 200ms 마다 한 장), 없으면 앉는다. 판정은 `trayFrame` 과 `trayAnimates` 가 한다. 타이머는 달리는 동안만 돈다. 시스템의 「동작 줄이기」가 켜져 있으면 달리는 첫 장에서 멈춘다. 그림은 모두 가로 26칸, 세로 18칸의 검정·투명 템플릿 그림이고 `app/tools/make-icon.js --tray-only` 가 만든다. 답을 기다리는 상태는 그림이 아닌 옆 글자로만 보인다.
- R14. 기억 알림 상자(`#mem-toast`)는 두 가지를 알린다. 새 기억 파일(`mem:new`)과 회고 완료(`reflect.commit`, 속 빈 점). 회고 완료 문구는 고친 기억을 알면 그 제목을 넣고(`mem.toast.upd.one`/`mem.toast.upd.many`), 모르면 고정 문구(`mem.toast.upd.some`)다. 고친 기억은 main 의 `memWatch` 가 있던 기억 파일의 수정 시각 변화로 찾아(`memChangedNames`) `mem:upd` 로 제목·종류·slug 만 보낸다(회고 완료 시각 앞 15분부터 뒤 60초 사이에 고친 것만 쓴다(`memUpdPick`). 회고는 기억을 고친 뒤에도 몇 분 더 돌기 때문에, 받은 시각이 아니라 회고 완료 시각을 기준으로 삼는다). 「기억 보러가기」는 두 알림 모두 첫 기억(새 기억, 또는 가장 최근에 고친 기억)을 목록에서 골라 연다. 회고 완료는 `memUpdVerdict` 가 판정한다: 화면을 켠 뒤의 것만, 한 번만 알린다. 그 회고 완료 시각에서 60초 안에 새 기억 알림을 띄웠으면 알리지 않는다. 회고 완료 알림이 떠 있을 때 새 기억 알림이 오면 상자가 새 기억 알림으로 바뀐다. 변경 없는 회고는 알리지 않는다. 알림 목록 주기 때문에 최대 30초 늦게 뜬다.
- R15. 작업 공간 폴더 보기: `ws:reveal(id)` 는 작업 공간 id 만 받는다. main 이 `w.cwd` 의 lstat·realpath·stat 을 구해 `wsRevealVerdict` 로 판정하고(링크 폴더, 없는 폴더, 다른 소유자 거부) 통과한 실제 경로를 `shell.showItemInFolder` 로 보인다. 폴더를 열지(`openPath`) 않는다. pty 에 쓰지 않는다. 시험·스모크 모드에서는 부르지 않는다. 화면의 단추는 두 자리에 있다(2026-12-04 시안 승인): 읽기 화면 머리줄에서 원격 스위치와 「터미널 열기」 사이(`#read-reveal`), 작업 공간 띠 아이콘의 오른쪽 클릭 메뉴에서 「이름 변경」 다음(2026-12 화면 배치 시안 F 승인: 띠에는 아이콘만 있어 이름·상태·마지막 말은 title·aria-label 로 읽힌다). 두 자리 모두 `wsRevealNow(id)` 를 부른다. 거부되면 이유(`no-folder`, `link`, `owner`, `invalid`)와 상관없이 문구 하나(`ws.reveal.fail`)를 보이고 아무것도 열지 않는다.
- R16. 답변 속 경로 열기(바깥 파일 열기): 읽기 화면의 답변 속 코드 조각이 작업 공간 폴더 안의 파일 경로이면 누를 수 있는 단추(`.read-path`)로 그린다. 누르면 main 이 그 파일을 기본 앱으로 연다(`shell.openPath`). 지키는 것: (1) 후보는 main 이 고른다. `readPathPieces` 가 답변(assistant)의 코드 조각만 보고 `readPathCand` 가 허용 확장자(`READ_OPEN_EXTS`: html, htm, pdf, csv, xlsx, xls, docx, pptx, md, txt, png, jpg, svg)의 경로 글만 받는다. 제어 문자, 방향 바꿈 문자, 주소(`://`), 셸 기호가 든 글은 후보가 아니다. 사용자 말, 코드 블록, 평문은 보지 않는다. (2) 렌더러는 경로를 보내지 않는다. `read:open-path(id, token)` 은 작업 공간 id 와 토큰(임의 24자리 16진수)만 받는다. 토큰은 작업 공간마다 따로이고 main 이 `w.openByTok` 에서 경로 글을 찾는다. (3) main 은 토큰을 붙일 때(`resolveCand`→`fileOpenVerdict`, R18 의 판정)와 누를 때 두 번 판정한다. 바깥 앱으로 여는 옛 통로 `read:open-path` 는 `openResolve` 로 판정한다. 상대 경로의 기준은 `w.cwd` 다. `readOpenVerdict` 는 마지막 조각이 링크인 것, 보통 파일이 아닌 것, 소유자가 다른 것, realpath 가 `w.cwd` 의 realpath 밖인 것, 실제 이름의 확장자가 허용 목록 밖인 것을 거부한다. (4) 판정한 realpath 만 연다. `openPath` 의 오류 글은 보이지 않고 문구 하나(`read.open.fail`)로 알린다. (5) pty 에 쓰지 않는다. 누르면 바깥 앱이 아니라 앱 안 미리보기 칸(R18)을 연다. 토큰을 붙일 때는 미리보기 범주의 확장자(`readPathCand(v, true)`)까지 받고, 화면 블록의 `sub`·`kv` 값이 경로 글 하나뿐이어도 단추로 그린다(`surfPathSlots`). 작업 공간 밖 경로라도 이 세션이 만든 파일(R18 의 기록)이면 받는다. 시험·스모크 모드에서는 바깥 앱을 부르지 않는다. (6) 한 번에 살피는 후보는 최근 답변부터 서로 다른 경로 글 `READ_OPEN_MAX`(60)개까지다. 작업 공간 하나의 토큰은 `READ_OPEN_TOKENS_MAX`(300)개까지이고 꽉 차면 가장 오래된 것부터 버린다. (7) 글이 가리키는 곳이 `w.cwd` 밖이면 파일 시스템을 보지 않고 거부한다. 모양(코드 조각에 점선 밑줄)은 주인의 확인을 아직 받지 않았다(2026-12-04).
- R17. 지난 대화 창: 작업 공간 띠의 단추(`#ws-past`)와 앱 메뉴 「지난 대화…」가 모달(`#dlg-past`)을 연다. 지키는 것: (1) 닫은 대화 기록은 `data/past-sessions.json` 하나다. 앱이 작업 공간을 닫을 때(`pastRemember`) 세션 id·폴더·제목·시각만 적는다. 대화 내용은 적지 않는다. 대화 기록 파일이 있는 세션만 적고 최대 200줄이다(`PAST_FILE_MAX`). 세션 이어 열기 설정이 꺼져 있으면 적지 않고, 끌 때 파일을 지운다. (2) 목록은 창을 열 때마다 새로 만든다. 범위는 활성 작업 공간의 폴더 하나다(`pastScope`). 그 폴더의 Claude 대화 기록 파일(`<projects>/<폴더>/<uuid>.jsonl`, Claude Code 의 `/resume` 과 같은 출처)이 줄을 정한다(`pastScan`, 새것부터 최대 200개 `PAST_SCAN_MAX`). 같은 폴더의 열린 작업 공간, 닫은 대화 기록, 할 일 출처는 칩과 제목을 보탠다(`pastMerge`). 한 줄은 세션 uuid 하나다. 제목은 대화 기록 파일 > 열린 작업 공간 > 닫은 기록 > 할 일 순이다. 대화 기록 파일에서는 제목에 쓸 한 줄만 찾는다(`pastTitleFromChunk`): 사용자가 붙인 제목, Claude 가 붙인 제목(마지막 것), 첫 질문 순으로 고른다. 64KB(`PAST_PEEK_BYTES`)보다 큰 파일은 끝 조각에서 붙인 제목만 찾고, 없으면 처음 조각에서 붙인 제목과 첫 질문을 찾는다. 압축 요약 글, 중단 표시, 꼬리표 글은 질문으로 보지 않는다. 찾은 제목은 저장하지 않는다. 일반 파일이고 내 소유인 것만 읽는다. 제목을 찾지 못한 파일은 줄을 만들지 않는다. 창의 검색 칸(`#past-q`)은 받은 줄을 제목으로 거른다(렌더러 안에서만). (3) 줄의 칩은 `decideTodoOpen` 의 판정에서 나온다(`pastRowView`): 열려 있음, 2일 지남, 폴더 없음. 대화 기록 파일이 없는 세션은 줄을 만들지 않는다. (4) 렌더러는 세션 uuid 만 보낸다(`past:open`). main 이 목록을 다시 만들어 폴더를 찾고 다시 판정한다. 열린 세션이면 전환하고, 아니면 활성 작업 공간에서 연다: 그 작업 공간의 claude 를 끝내고 `--resume <uuid>` 로 다시 띄운다(`ws:resume-prev` 와 같은 다시 시작 길. 이 다시 시작 표지는 10초가 지나면 쓰지 않는다). 작업 공간의 제목은 바꾸지 않는다. 새 작업 공간을 만들지 않는다. 밀려나는 대화는 닫은 대화 기록에 적는다(`pastRemember`). 2일 넘게 지난 대화와 방금까지 쓴 대화는 확인 창을 띄운다. 활성 작업 공간의 대화가 일하는 중이거나 답을 기다리면 끝내기 전에 확인 창을 띄운다(`past.swap.*`). 열 수 없으면 새 세션을 만들지 않고 창 안 상태 줄에 이유를 적는다. (5) 「폴더 골라 이어 열기」(`past:pick`)는 main 의 폴더 선택 창으로 폴더를 받고 세션 id 없는 `--resume` 으로 시작한다(`claudeLaunchCommand` 의 `pick`). 처음 보는 폴더 확인 창은 띄우지 않는다. (6) 이 창은 pty 에 글을 쓰지 않고 입력창을 채우지 않는다. 읽기 입력창의 `/resume` 차단은 그대로다. (7) 아직 pty 를 띄우지 않은 작업 공간(복원된 비활성 탭)의 세션도 「열려 있음」으로 본다(`pastOpenWs`). 같은 세션을 두 작업 공간이 이어 열지 않게 한다. (8) 앱이 스스로 닫은 대화(닫은 시각이 기록의 마지막 시각보다 뒤)는 「다른 곳에서 열려 있을 수 있다」 확인을 건너뛴다(`pastSkipRecent`). (9) 한계: `--resume` 이 시작한 뒤 실패하면 기존 복원 길과 같이 그 작업 공간에서 새 세션으로 한 번 다시 띄운다. 「폴더 골라 이어 열기」로 연 작업 공간의 세션 id 는 상태 훅 기록이 올 때 정해진다. 훅이 없으면 닫아도 기록에 남지 않는다. 이어 연 대화의 예전 질문·답은 읽기 화면에 다시 그려지지 않는다(터미널에는 보인다). 시험용 화면은 `MARU_APP_UI=past` 다.
- R18. 만든 파일과 앱 안 미리보기: 이 세션이 만든·고친 파일을 「만든 파일」 위젯(`files`, 내용 `#files-card`, 0개면 위젯도 칩도 숨김)에 모으고, 누르면 오른쪽 여백 쪽 미리보기 칸(`#prev`)에 그린다. 지키는 것: (1) 목록의 출처는 훅(`talk-log.sh post`)이 Write·Edit·MultiEdit·NotebookEdit 성공 때 적는 `<세션 id>.files.jsonl`(절대 경로·도구·시각) 하나다. 답변 글은 목록의 출처가 아니다. 목록은 새것(파일의 고친 시각)부터, 같은 경로는 한 줄, 200개까지, 20줄 넘으면 「더 보기」. 지운 파일은 줄을 남기고 「없음」. (2) 렌더러는 작업 공간 id 와 토큰만 보낸다(`files:list`·`files:read`·`files:open`·`files:reveal`). 목록에는 이름·짧은 폴더·범주·시각·토큰만 주고 절대 경로는 주지 않는다. (3) main 은 읽을 때마다 `fileOpenVerdict` 로 다시 판정한다: 마지막 마디가 링크·보통 파일이 아님·남의 소유면 거부, 비밀 폴더(`FILE_DENY_DIRS`: ~/.ssh, ~/.aws, ~/Library/Keychains 등) 밑은 작업 공간 안이어도 거부(`secret`), 그 밖에는 작업 공간 폴더 안이거나 홈 안일 때만 연다. 작업 공간 밖(realpath 기준)이면 훅 기록에 그 경로 글이나 realpath 가 있을 때만 연다(작업 공간 안의 폴더 링크로 밖을 열지 못한다). (4) 그리기(`fileKindOf`): md 는 답변과 같은 `mdParse`+`readBlock`, 글·코드·설정은 고정폭 글, csv·tsv 는 표(2000줄), 그림·svg 는 `<img>` 의 data: 주소(10MB), html 은 `sandbox=""`(스크립트 없음) iframe 의 srcdoc 에 CSP(`FILE_HTML_CSP`, 바깥 연결 없음)를 앞붙여서만 그리고 「소스」로 바꿔 볼 수 있다. pdf 는 앱에 실은 pdf.js(`renderer/vendor/pdfjs`, Apache-2.0)가 격리 틀(`sandbox="allow-scripts"`, 불투명 출처)에서 쪽마다 캔버스에 그린다. 틀은 `maru-mm://pdf/` 의 정해진 네 주소(`PDF_FRAME_URLS`)만 받고 CSP(`PDF_FRAME_CSP`)는 바깥 연결·작업자·하위 틀을 막는다. 바이트(50MB 까지, 앞 1KB 에 `%PDF-`)는 틀이 준비됐다고 알릴 때 postMessage 로 보내고, CMap·표준 글꼴은 틀이 이름만 물어 main 이 `pdfAssetName` 으로 확인한 뒤 앱 안 고정 폴더에서 읽어 준다(`files:pdf-asset`). 보이는 쪽만 그리고 500쪽까지. 오피스(docx·doc·xlsx·xls·pptx·ppt)는 맥 Quick Look(`/usr/bin/qlmanage -p -o`), rtf 는 `/usr/bin/textutil -convert html` 로 html 을 만든다. 셸 없이 인자 배열로 부르고 10초가 넘으면 끝낸다(`OFFICE_TIMEOUT_MS`, qlmanage 는 스스로 끝나지 않을 때가 있다). 결과는 0700 임시 폴더에 두었다가 읽은 즉시 지운다. `qlInline` 이 script·on 속성·iframe 을 지우고, 첨부 css 는 `<style>` 로, 첨부 그림은 data: 주소로 바꾸며, 그 밖의 주소와 cid: 주소는 비운다. 그 html 은 html 파일과 같이 스크립트 없는 틀에 CSP 를 앞붙여 그린다. 시트 문서는 Quick Look 의 탭(`qlSheetTabs`)에서 시트마다 html 을 따로 받아, 칸 위 단추 띠(`.prev-sheets`)로 고른다(시트 하나면 띠 없음, 50개까지). html 이 나오지 않으면 첫 쪽 그림(`qlmanage -t`)과 「첫 쪽만」 안내, 그것도 없으면 카드. 카드의 이유는 맥이 아님·10초 초과·미리보기 못 함·50MB(원본)·20MB(묶은 html) 초과다. 맥이 아니면 변환하지 않는다. pages·numbers·key·hwp 는 카드만. 「읽는 중」은 0.3초 뒤에만 보이고 3초가 넘으면 「최대 10초」 안내를 더한다. 이진(앞 8KB 에 NUL)·비밀값 이름(`fileSecretName`: .env, .pem, .key, id_rsa 등)은 내용을 보내지 않고 카드(이름·크기·시각)만. 글은 앞 1MB 까지 읽고 넘으면 「앞부분만」을 알린다. (5) 칸이 열려 있으면 2초마다 고친 시각·크기를 견주어 바뀌었으면 다시 읽고 스크롤을 지키며 머리에 「다시 읽음 시각」을 보인다. (6) 바깥 앱은 칸의 「기본 앱으로 열기」(`READ_OPEN_EXTS` 만, `shell.openPath`)와 「Finder에서 보기」(`showItemInFolder`)로만 부른다. 시험·스모크 모드에서는 부르지 않는다. (7) 칸은 무대의 오른쪽 여백 쪽을 덮어 띄운다(`position:absolute`, 기본 480px, 창 1280px 이하는 400px, 여백보다 넓으면 대화 칼럼의 오른쪽 일부도 덮는다). 칸이 열려 있는 동안 오른쪽 여백의 위젯은 숨고(칩은 그대로), 닫으면 되돌아온다(R19). 머리의 「목록」은 칸 안에 같은 목록을 보인다(만든 파일 위젯이 접혀 있거나 숨은 때). Esc·「닫기」로 닫는다. 작업 공간이 바뀌면 닫는다.
- R19. 화면 배치(시안 F 승인): 창은 왼쪽 64px 작업 공간 띠(`#rail`) + 가운데(`.center`: 56px 머리줄 `#head56`, 경고 띠, 무대 `#cols.stage`)다. 위 막대(배터리·디스크·시계)는 없다(main 은 값을 계속 만들지만 화면에 그리지 않는다).
  - (1) 띠: 위 로고(32px, `--accent` 채움, 「m」 `--on-accent`), 작업 공간마다 40px 아이콘 단추(`.ws-main`, 강아지 얼굴 28px. 하위 세션은 32px 단추와 22px 얼굴). 활성은 `--sel` 바탕 + 왼쪽 2px `--ink` 막대. 상태 표지(`.sb`)는 아이콘 오른쪽 위 점, 안 읽음은 얼굴 둘레 `--accent2` 고리(주황 아님). 신호는 한 칸에서 섞이지 않는다: 주황 점(`--or`)은 승인 대기·답 기다림에만, 안 읽음은 둘레 고리, 선택은 `--sel` 바탕 + 왼쪽 막대(보라 아님). 이름·상태·프로젝트·위치·서브에이전트·팀·「확인 없이 열림」은 aria-label 에 넣고(`aria-expanded` 는 하위가 있는 부모에만), title 속성은 쓰지 않는다. 대신 아이콘에 마우스를 올리고 300ms 뒤(키보드 포커스는 바로) 오른쪽에 이름·상태 말풍선(`#ws-tip`, `role=tooltip`, `aria-hidden`, 글은 `textContent`)이 뜨고 Esc·벗어남·누름·끌기로 거둔다. 띠는 좁은 창(900px)에서도 아이콘이 잘리지 않게 `justify-content:safe center`·스크롤바 없음이다. `cnote` 알림은 첫 만남 띠(`#meet-banner`)가 보이면 그 아래로 내린다(`cnoteTop`). 「확인 없이 열림」은 아이콘 왼쪽 위 `--warn` 점(`.na`)으로도 보인다. 하위 세션 알림(`cnote`)은 띠 오른쪽에 8초 뜨는 `#ws-cnote`(role=status)다. 오른쪽 클릭 메뉴(이름 변경 · Finder 에서 보기 · 하위 세션 열기 · 하위 접기/펼치기 · 목록에서 잊기 · 닫기), 끌어 순서 바꾸기, ⌥↑/↓, ⌘숫자는 그대로다. 이름 변경 입력칸은 아이콘 오른쪽에 `position:fixed` 로 띄운다. 「+」 새 작업 공간, `#ws-past` 지난 대화, 아래쪽에 LV 배지·3px 성장도 막대(`#growth-bar`, role=progressbar, aria-valuenow 0~100·aria-valuetext 「LV n · 기억 n개 · 다음 레벨까지 n개」, 같은 글을 `#growth` title 로)·기억 보기 단추(`#mem-open`). 펼친 띠에서는 두 줄로 쌓는다: 윗줄 LV 배지 + 「기억 n개」(11px `--soft`), 막대, 아랫줄 「다음 레벨까지 n개」(11px `--mute`). 한 줄에 두 글을 나눠 넣지 않는다(220px 에서 말줄임으로 잘렸다). 접힌 띠는 배지·막대만 보이고 글은 시각적으로만 숨긴다·업데이트 단추(`#upgrade-btn`)·사용자 칩(`#user-chip`, 이름 글자 없음). 펼친 띠·묶음(`railGroups`·`railMode`): 하위 세션이 보이는 부모는 하위와 함께 바탕 `--box` 감싸개(`.ws-grp`, 테두리 없음, 접힌 띠 48px·반경 14px·안쪽 4px)에 담기고, 줄의 `--rowbg` 는 줄 바탕(기본 `--box`·호버 `--box2`·선택 `--sel`)과 같다. 접힌(`wsCollapsedIds`) 부모는 바탕 없이 숨은 하위의 신호를 부모 아이콘에 올린다(대기 점이 안 읽음 고리보다 앞선다, `railSignal`). 띠는 224px 로 펼쳐 이름(13px, 한 줄 말줄임)·⌘숫자(호버 때만)를 보이고(부모 행 36px, 하위 32px) 이때 이름 말풍선은 없다. 로고 아래(펼치면 로고 줄 오른쪽 끝) `#rail-tog`(`aria-expanded`), ⌘\ (Ctrl+\, 앱 메뉴 accelerator 라 터미널 포커스에서도 먹는다), 사용자 메뉴로 여닫고 `maru.rail.v1`('open'|'closed', 기본 펼침)에 저장한다(시험 모드는 저장 안 함). 창 1100px 초과면 펼친 띠가 무대를 밀고(여닫을 때와 전환 끝에 `wgPass`), 이하면 접힌 64px 로 보이며 단추·⌘\ 로 펴면 무대를 밀지 않는 층(`--panel`, 위젯 위)이 되어 저장값은 그대로이고 작업 공간 선택·Esc·바깥 누름으로 닫힌다. 폭 180ms, 이름은 60ms 늦게 120ms, reduced-motion 이면 바로.
  - (2) 머리줄: 현재 작업 공간 이름 · 상태 · 모델(`headSync`), 오른쪽에 위젯 칩 선반(`#wg-shelf`). 사용자 메뉴에 「화면 배치 처음대로」(`wg.reset`)가 있다.
  - (3) 무대: 가운데 대화 칼럼은 기본 720px(`layoutColW`: 양 여백에 위젯 최소 폭 160 이 들어가도록 줄어들되 560 아래로는 가지 않고, 무대가 더 좁으면 무대 폭)이고, 사용자가 양 가장자리 손잡이(`.colw-handle`, 양쪽이 같이 움직여 칼럼은 가운데에 남는다)로 560~1200 사이로 바꾼다(`layoutColWUser`: 저장값이 없으면 기본, 있으면 무대 폭을 넘지 않는다). 기본값 ±8px 에서 달라붙고, 끄는 동안 알약으로 폭과 위젯 열 수 변화를 보인다. 손잡이 더블클릭·Enter 는 칼럼 폭만 기본값, 사용자 메뉴 「화면 배치 처음대로」는 위젯 배치와 칼럼 폭을 함께 되돌린다. 넓혀서 위젯이 접혀도 위젯 저장값은 바꾸지 않아 좁히면 제자리로 돌아온다. 읽기 화면(`#read`)과 터미널(`#term-main`)은 이 칼럼 자리를 번갈아 쓴다(터미널은 접힌 띠이고 「터미널 열기」가 칼럼을 덮는다. 무대 전체로 넓히지 않는다: 위젯이 칼럼 밖에만 놓인다는 규칙 (a) 때문). 첫 만남·경고 띠는 칼럼 위(머리줄 아래 가운데 영역 폭 전체)에 있다.
  - (4) 위젯 열 개: `status`(STATUS 강아지), `inbox`(알림과 승인함), `todo`, `files`, `proj`, `sched`(예약, 예약이 있을 때만), `cal`, `squad`, `skills`, `usage`(플랜 사용량). 각 위젯의 내용 DOM(`#status-card`, `#inbox`, `#todo-card`, `#files-card`, `#proj-card`, `#cal-card`, `#squad-card`, `#skills-card`, `#usage`)과 그리기 함수는 예전 카드 그대로이고 `wgBuild` 가 위젯 껍데기(`#wg-<id>`: 머리 36px = 옮기기 손잡이(`.wg-grip`, 점 6개 단추, 20×28, 늘 보이며 `--mute`·호버 때 `--soft`, grab 커서, aria-label 「옮기기」)·제목 단추(`.wg-t`, `aria-expanded`·`aria-controls`=몸통 `#wg-body-<id>`)·개수·승인 대기 점. 「−」 단추는 없다. 오른쪽 아래 16px 크기 손잡이)에 옮겨 담는다. 위젯을 켜고 끄는 것은 칩뿐이다(`.chip`, 28px, `aria-pressed` 가 켜짐. 누르면 끄고, 켜면 저장된 자리·크기로 돌아가며 자리가 없으면 `layoutPlaceNew`). 위젯을 옮기는 것은 손잡이뿐이고 머리줄의 나머지를 끌어도 옮겨지지 않는다. 제목을 누르면(Enter·Space 포함) 그 자리에서 접혀 머리줄 한 줄만 남고(`wgFold`, 격자 1행 64px, 세로 가운데, 크기 손잡이 숨김, 개수·주황 점은 남는다) 다시 누르면 원래 단계로 펴지며 아래가 밀린다. 저장값에 `fold:true`(size 는 그대로)를 더하고, 압축·넘침 계산은 접힌 위젯을 1행으로 센다(`layoutCompact`·`layoutResolve`). 펴서 아래가 넘치면 펴지 않고 「자리가 모자라요」. 접힌 위젯의 크기 메뉴 항목은 펴면서 그 크기로 고른다. 칩 동작은 위와 같다. 칩 오른쪽 위 7px `--or` 점은 승인 대기가 있을 때만(펼쳐 있어도 남는다). 안 읽음은 칩 둘레 `--accent2` 고리(`.chip.unread`)다. 내용 없는 위젯(만든 파일 0개, 사용량 데이터 없음)은 칩도 숨긴다. 위젯은 `role=region` + `aria-label`. 키보드: 손잡이에 포커스가 있을 때(머리줄 자체는 `tabindex` 없음) ↑/↓ 같은 여백 안 앞뒤 위젯과 자리 바꾸기, ←/→ 반대 여백으로(2열이면 옆 열로), Alt+↑/↓ 크기 한 단계(`layoutNudge`: 자리가 모자라면 안 움직이고 「더 옮길 수 없어요」). 저장은 끌기와 같고(`wgAdopt`·`wgSave`) 뒤에 aria-live 로 「오른쪽 여백 2번째」·「크기 보통」을 알린다. 오른쪽 클릭 메뉴(`.pop`)로도 허용 단계를 고른다(현재 단계에 점).
  - (5) 칸 격자 규칙: (a) 대화 칼럼·입력창을 덮지 않는다. 위젯은 칼럼 양옆 여백(`layoutGutters`, 무대 가장자리·칼럼과 같은 16px)에만 놓인다. (b) 여백 안쪽 폭(`gridOf`)이 292 이상이면 2열(열 폭 (폭-12)/2), 142~291 이면 1열, 142 미만이면 그 여백의 위젯은 모두 칩이다. 위젯 사이 12px, 행 높이 64px(높이 = 행×64 + (행-1)×12). 크기 4단계(열×행): 작게 1×2, 보통 2×2, 크게 2×4, 길게 2×6(1열 여백에서는 폭 1열). 위젯별 허용 단계(`LAYOUT_ALLOWED`): status 작게·보통 / inbox·todo·proj·files 보통·크게·길게 / cal 크게·길게 / sched·squad·skills·usage 작게·보통. 위치는 (side, col, row) 칸 좌표다. (c) 여백마다 세로 압축(`layoutCompact`): 위로 빈틈없이 붙이고 같은 열에 겹치면 아래로 민다. 늘리면 아래 위젯이 내려간다. 여백 높이를 넘는 위젯은 칩으로 접고 칩 title 에 「자리 없어 접힘」(`layoutResolve`, 저장값 `open` 과 자리는 지우지 않아 창이 넓어지면 펴진다). 열 수가 바뀌어도(띠 펼침 등 `wgPass`) 다시 계산하고 창 900px 에서 전부 칩이어도 정상이다. (d) 끌기(손잡이만, 편집 모드 없음): 끄는 위젯은 포인터를 따라 뜨고(`.wg.drag`, scale 1.03, `--shadow-2`, 테두리 `--line2`) 포인터가 있는 여백·칸이 놓을 자리다. 자리 표시 `.wg-ph`(`--accent-a` 채움, 1px dashed `--accent2`)를 그 칸에 두고 다른 위젯은 압축 결과대로 200ms 로 밀려난다(`layoutDropAt`). 놓으면 160ms 에 제자리로. 칼럼 위이거나 새로 넘치면 자리 표시는 마지막으로 가능했던 자리에 머물고 aria-live 「자리가 모자라요」. 끄는 동안 여백에 칸 윤곽(1px dashed `--line`). 끄는 중 창 크기가 바뀌면 끌기를 취소한다. 동작 줄이기: 움직임 0ms, scale 없음, 자리 표시는 보인다. (e) 크기 바꾸기: 오른쪽 아래 손잡이 `.wg-rz`(누르는 영역 20px)를 끌면 허용 단계 중 포인터에 가장 가까운 단계로 딱 맞추고(`layoutSizeNear`) 자리 표시가 그 크기로 보이며 가운데에 「보통 2×2」. 다른 위젯은 실시간으로 밀린다. 내용이 단계 높이보다 길면 위젯 안에서 스크롤하고 아래가 `--panel` 로 흐려진다. 작게일 때 status 는 강아지·상태 한 낱말, usage 는 숫자만 보인다. (f) 칩을 눌러 펼치면 저장된 여백의 압축 결과 맨 아래에 첫 허용 단계로 붙이고, 넘치면 다른 여백, 그래도 없으면 펴지 않고 「빈자리가 없어요. 다른 위젯을 접거나 줄여 주세요.」(`layoutPlaceNew`).
  - (6) 저장: `localStorage` `maru.layout.v2` = `{v:2, w:{<id>:{open, side:'L'|'R', col, row, size:'s'|'m'|'l'|'t', fold?:true}}}`. 읽기 실패·판 다름·모르는 id·허용 밖 단계·칸 좌표 틀림이면 기본값(`layoutLoad`). v2 가 없으면 v1(`maru.layout.v1`)을 한 번 읽어 옮긴다: side 그대로, y 순서로 row, h 에서 가장 가까운 허용 단계, x·w 는 버리고 v1 키는 지우지 않는다. 「화면 배치 처음대로」는 v2 를 기본값으로 덮어쓰고 칼럼 폭 키를 지운다. 칼럼 폭은 `localStorage` `maru.colw.v1` = `{v:1, w:px}` 하나(전역, 숫자가 아니거나 560~4000 밖이면 무시). 시험 모드(R9, `colsStore` 거짓)에서는 읽지도 쓰지도 않는다. 옛 키 `maru.cols.v1`·`maru.fold.v1` 은 더 읽지 않는다. 기본 배치: 오른쪽 status 보통 + inbox 크게, 왼쪽 todo 크게, 나머지는 칩이다.
  - (7) 승인 띠: 읽기 R50. 미리보기 칸이 열려 있는 동안 오른쪽 여백의 위젯은 숨는다(R18 (7)). 펼침은 220ms 커지는 애니메이션이고, 동작 줄이기에서는 불투명도만 바뀐다.
  - (8) 시험 화면 `MARU_APP_UI=layout`: 지어낸 작업 공간 계층 + 읽기 화면 + 기본 배치(오른쪽 status·inbox, 왼쪽 todo) + 승인 1건. 저장하지 않는다.

## 흐름
1. 시작: `resolveRoot` 가 저장소 위치를 찾는다. 순서는 `MARU_HOME`, `~/.config/maru/root` 첫 줄, (개발 실행) 앱 폴더의 부모, `~/maru`, 관리형 홈(`~/.maru`)이다.
2. 저장소가 없으면 첫 설정 화면이 뜬다. 있으면 `data/profile.json` 을 읽고 메뉴, 작업 공간 복원, 창, 트레이를 만든다.
   - 프로필이 없는 첫 실행의 이름 창(`onboard`)은 이름 저장이 성공하면 닫히지 않고 환영 단계(`Lib.welcomeView`: 제목 `{name}님, 반가워요`, 본문 한 단락, 「시작하기」 단추 하나)로 바뀐다. 단추·Enter·Esc 로 닫는다. 이름 바꾸기(`rename`)에는 없다.
   - 환영 단계는 저장 값 없이 그 창의 화면 상태다. 다음 실행에는 프로필이 있어 다시 뜨지 않는다. 이름은 `cleanName` 을 거쳐 `textContent` 로만 넣고, 문구 언어는 이름 창에서 고른 언어를 따른다.
   - 환영 단계의 창에는 `.welcome` 이 붙어 너비 560px·가운데 정렬이 된다. 위에서 아래로 골든 얼굴(96px, `dog-golden` symbol, 한 번 튀어 오름), 제목, 본문, 땅선 위를 달려 가운데에서 앉는 도트 강아지(`Lib.welcomeDog`), 큰 단추(초점)다.
   - 열릴 때 효과 셋이 한 번 난다. 색종이는 화면 전체 위 `pointer-events:none` 캔버스에 창 왼쪽 위·오른쪽 위에서 약 120조각을 2.8초 터뜨린다(`Lib.confettiInit·confettiStep`, 색은 `:root` 변수를 읽는다). 소리는 Web Audio 삼각파 네 음 약 0.9초, gain 0.05, 소리 파일 없음, 만들 수 없거나 막히면 조용히 넘어가고 끝나면 `AudioContext` 를 닫는다(`Lib.fanfareNotes`). 창이 닫히면 색종이·달리기 rAF 와 캔버스를 바로 없앤다.
   - 동작 줄이기(`prefers-reduced-motion`)에서는 색종이·튀어 오름·달리기 없이 강아지가 `sit0` 한 장으로 멈춰 있다. 소리는 그대로 난다.
   - 캡처용 `MARU_APP_UI=welcome` 은 저장 없이 이 단계를 연다(효과도 같이 난다. 스모크 캡처는 한 순간만 찍는다).
3. 렌더러가 `pty:start` 를 부른다. main 의 `spawnPty` 가 로그인 셸(`$SHELL -l`)을 pty 로 띄운다. 환경은 `ptyEnv` 가 만든다.
4. 저장소 실행기가 쓸 수 있으면 `claudeLaunchCommand` 가 한 줄을 만들고 main 이 그 줄을 셸에 쓴다. 이어 열기면 `--resume <uuid>`, 새 세션이면 앱이 정한 `--session-id <uuid>` 가 붙는다.
5. 실행기(`maru-claude.sh`)는 스쿼드 JSON 과 `--settings`(상태 훅, 기록 훅, 질문 훅, 사용량 상태줄)를 붙여 `claude` 를 exec 한다. 실패해도 스쿼드나 훅 없이 뜬다.
6. 훅이 `data/state/app/<세션 id>.json` 에 상태를 쓴다. main 은 `readAgentState` 로 읽는다. 이벤트가 없어서 1초마다 읽어 트레이와 목록을 고친다.
7. `refresh()` 가 30초마다 상태 스크립트, 배터리, 디스크, 할 일 파일을 읽어 `panels()` 의 값을 만든다. 렌더러는 `panels:get` 으로 가져간다.
8. 하위 세션 요청 폴더(`data/state/app/requests`)는 `fs.watch` 로 읽는다. 질문 카드 요청은 1초마다 `askPoll` 이 읽는다.
9. 6시간마다와 시작 때 `checkUpdates` 가 새 버전을 확인한다. 설치는 사용자가 누를 때만 한다.

## 코드 위치
| 앵커 이름 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| shell-root-resolve | app/lib/read-display.js | `function resolveRoot(` | 저장소 위치를 순서대로 찾는다 |
| shell-claude-wrapper | app/main/state.js | `function claudeWrapper()` | 실행기가 안전한 정규 파일일 때만 경로를 돌려준다 |
| shell-launch-command | app/lib/read-display.js | `function claudeLaunchCommand(` | 셸에 쓸 claude 실행 한 줄을 만든다(`--resume`, `--session-id`) |
| shell-pty-env | app/lib/setup-children.js | `function ptyEnv(` | pty 환경을 만든다(`sanitizeHostEnv` 로 호스트 변수 정리) |
| shell-spawn-pty | app/main/workspaces.js | `function spawnPty(` | pty 를 띄우고 claude 실행 줄을 쓴다. 이어 열기 실패 시 한 번 새 세션으로 돌아간다 |
| shell-wrapper-script | scripts/maru-claude.sh | `exec claude --agents` | 스쿼드와 훅을 붙여 claude 를 exec 하는 끝줄 |
| shell-window | app/main/workspaces.js | `function createWindow()` | 창과 보안 옵션, 렌더러 복구, 닫기는 숨기기 |
| shell-ipc-origin | app/main/system.js | `function fromMain(e)` | IPC 를 보낸 창과 프레임을 확인한다 |
| shell-preload | app/preload.js | `contextBridge.exposeInMainWorld('maru'` | 렌더러가 할 수 있는 일의 전체 목록 |
| shell-menu | app/main/workspaces.js | `function buildMenu()` | 앱 메뉴와 ⌘숫자 이동 |
| shell-profile-save | app/main/inbox-setup.js | `ipcMain.handle('profile:set'` | 이름과 언어만 받아 프로필을 검증해 저장한다 |
| shell-agent-state | app/main/state.js | `function readAgentState(w)` | 훅이 쓴 상태 파일을 읽는다 |
| shell-ws-persist | app/main/workspaces.js | `function saveWsNow(` | 작업 공간 목록을 `data/workspaces.json` 에 쓴다 |
| shell-ws-row-talk | app/main/read-send.js | `function talkViewOf(w)` | 목록 줄의 마지막 말(`preview`)과 시각(`lastAt`)을 만든다. 끄기 설정이 꺼져 있으면 `preview` 를 비운다 |
| shell-updater-verify | app/updater.js | `async function downloadAndVerify(` | 서명, 체크섬 순서로 검증해 받는다 |
| shell-smoke | app/main/workspaces.js | `function checkSmoke()` | 스모크 판정과 화면 캡처 |
| read-open-path | app/main/system.js | `ipcMain.handle('read:open-path'` | 답변 속 파일을 기본 앱으로 연다(R16, 화면에서는 더 부르지 않는다) |
| files-list | app/main/files.js | `ipcMain.handle('files:list'` | 이 세션이 만든 파일 목록(R18) |
| files-read | app/main/files.js | `ipcMain.handle('files:read'` | 미리보기 내용을 판정 뒤 읽는다(R18) |
| files-office | app/main/files.js | `async function officeRender(` | 오피스 문서를 Quick Look·textutil 로 html 로 바꾼다(R18) |
| ui-files-preview | app/renderer/renderer-side.js | `function prevDraw(` | 만든 파일 목록과 미리보기 칸을 그린다(R18) |
| layout-gutters | app/lib/layout.js | `function layoutGutters(` | 대화 칼럼을 뺀 양쪽 여백 사각형(R19) |
| layout-grid | app/lib/layout.js | `function gridOf(` | 여백의 열 수·열 폭·행 수(R19) |
| layout-compact | app/lib/layout.js | `function layoutCompact(` | 세로 압축: 위로 붙이고 겹치면 밀고 넘치면 칩(R19) |
| layout-drop-at | app/lib/layout.js | `function layoutDropAt(` | 놓을 칸 계산과 다른 위젯의 밀려남(R19) |
| wg-layout | app/renderer/renderer-widgets.js | `const WG_DEFS = [` | 위젯 열 개 정의와 배치 상태(R19) |
| colw-handle | app/renderer/renderer-widgets.js | `let colwUser = null;` | 칼럼 폭 손잡이: 끌기·키보드·초기화·저장(R19) |
| wg-pass | app/renderer/renderer-widgets.js | `function wgPass()` | 창·저장값·내용이 바뀔 때 위젯 자리와 칩을 다시 맞춘다(R19) |
| rail-mode | app/renderer/renderer-rail.js | `function railApply()` | 띠의 펼침·접힘과 1100px 이하 층을 정한다(R19) |

### 작업 공간 목록 줄
화면 배치 시안 F(R19)부터 띠에는 아이콘(얼굴 + 상태 표지 + 안 읽음 고리)만 그린다. 띠로 옮기기 전 한 줄 모양(자리·글자·색 표)은 `docs/plans/ws-row-legacy.md` 에 옮겨 두었다. 제목·시각·마지막 말·칩은 지금 화면에 그리지 않고 title·aria-label(프로젝트·위치·서브에이전트·팀·확인 없이 열림 포함)과 이름 변경 입력칸에만 남는다. `renderWs()` 의 줄 순서와 ⌘숫자는 바뀌지 않는다. 

- 시각: 마지막 기록의 `at`(`lastAt`). 하위 세션은 보고 시각(`reportAt`)이 있으면 그것. 오늘 `HH:MM`, 어제 「어제」, 그 전 `M/D`. 순수 함수는 `wsTimeLabel`(lib.js)이다.
- 마지막 말: `app/lib/surface-talk.js` 의 `talkPreview` 가 대화 기록 끝부분에서 한 줄(80자)을 만든다. 답변은 코드 블록·표·`maru-surface` 를 건너뛰고, 사용자 글은 앞에 「나: 」를 붙인다. 비밀값처럼 보이면 만들지 않는다(`looksSecret`).
- 마지막 말이 있는 둘째 줄은 두 줄까지 보이고 넘치면 말줄임으로 자른다. 이때 ⌘숫자 힌트는 첫째 줄로 간다. 「나: 」는 따로 그린 표지(`--mute`)이고, 답변 앞의 「나:」·「You:」는 `talkPreview` 가 지운다. 보고 배지가 있는 줄은 시각을 숨긴다.
- 숨기는 때: 답 기다림, 끝남, 쓸 수 없음, 압축 중(`comp`)은 마지막 말을 숨긴다. 마지막 말이 없거나 숨기면 2줄 뒤에 폴더 경로를 보인다. 왼쪽 열이 220px 보다 좁으면(`@container left`) 마지막 말을 숨기고, 창 폭 1100px 이하에서는 시각과 2줄을 숨긴다.
- main 은 `talkLastOf` 와 같은 캐시(파일의 mtime·크기가 같으면 다시 읽지 않음)에서 `talkPreview` 를 한 번 계산한다. 목록은 `sessPeek` 로 표지를 보므로 보내기 판정의 기준값(`sessLive` 가 적는 값)을 바꾸지 않는다. 시험·캡처 모드에서는 `talkLastOf` 가 null 이고 가상 값을 쓴다(`MARU_APP_UI=wslist`).
- 끄기: 설정의 「작업 공간 목록에 마지막 말 보이기」(기본 켬)가 `data/profile.json` 의 선택 항목 `wsPreview` 에 저장된다. 끄면 main 이 `preview` 를 null 로 보내고 시각은 남는다.

### 강아지 얼굴과 STATUS 원
- 종류: `app/lib/workspace-data.js` 의 `dogBreed(w)`. `w.sub === true`(마루가 될 수 있는 작업 공간)는 늘 골든. 그 밖은 id(16자리 hex)의 뒤 8자리를 정수로 바꿔 `DOG_SUB`(푸들·말티즈·코기·비글) 개수 4로 나눈 나머지. id 가 형식에 맞지 않으면 푸들. 같은 id 는 늘 같은 종류이고 저장하는 값은 없다.
- 얼굴 그림: index.html 맨 위의 숨은 svg(`.defs`)에 `dog-*` symbol 5개가 있다(몸통 symbol 은 없다). 목록 줄은 `.dog` 에 `data-breed` 를 달아 종류별 바탕(`--dog-bg-*`)을 고르고, svg 에 --dog-ink 윤곽 필터(네 방향 drop-shadow .75px)를 건다. 줄은 `<use href="#dog-종류">` 로 그린다. 화면 읽기 프로그램에는 숨긴다(aria-hidden). 얼굴은 오른쪽을 향한다. 귀 모양·털 색·주둥이 길이로 종류를 구별한다. 귀 음영은 --shade 투명도.

| 상태 | 색 | 모양(10px) | 움직임 |
|---|---|---|---|
| `busy` | `--accent2` | 3/4 호 고리 2px | 1.2초 회전 |
| `waiting` | `--or` | 꽉 찬 원 + 20px 후광(--or 40%) | 1초 후광 맥박 |
| `idle` | `--pos` | 꽉 찬 원 | 없음 |
| `turnEnded` | `--pos` | 과녁(가운데 점 + 바깥 고리) | 없음 |
| `exited` | `--neg` | 꽉 찬 네모(모서리 2px) | 없음 |
| `unavailable` | `--neg` | 빈 원 + 사선 | 없음 |
| `pending` | `--mute` | 빈 원 실선 1.5px | 없음 |
| `unknown` | `--mute` | 빈 원 점선 1.5px | 없음 |
| none | 없음 | 표지 없음 | 없음 |

표지(`.ws .sb`)는 `.dw` 안에서 얼굴 `.dog` 밖에 놓이므로 얼굴의 overflow:hidden 에 잘리지 않는다. 얼굴 둘레에는 테두리가 없다.

- STATUS 그림 자세: `app/lib/workspace-data.js` 의 `dogPose(st, mode)`. 상태마다 자세가 다르다.

| 상태 | 자세 | 장 수 | 속도 | 동작 줄이기 |
|---|---|---|---|---|
| busy | `run0`~`run7` | 8 | 각도 a1 이 45도 넘어갈 때마다 한 장(`DOG_RUN_N`=8) | `run0` |
| waiting | `sit0`·`sit1`(앉아서 헥헥) | 2 | 150ms(`DOG_PANT_MS`, `DOG_SIT_N`=2) | `sit0` |
| idle, turnEnded(입력 대기) | `wag0`·`wag1`(앉아서 꼬리 흔들기. `sit1` 에서 혀·아래턱을 지워 입을 다문 모습이라 혀를 내밀고 헥헥대는 waiting 과 모양·박자가 다르다) | 2 | 350ms(`DOG_WAG_MS`, `DOG_WAG_N`=2) | `wag0` |
| idle, turnEnded + 백그라운드 작업(`bg`>0) | `perk0`·`perk1`(같은 장에 귀를 쫑긋 세움: 늘어진 귀는 머리 위로 선 귀를 더하고, 코기는 선 귀를 2칸 더 세운다) | 2 | 350ms(같은 박자) | `perk0` |
| exited·pending·unavailable·none·unknown | `sleep0`(엎드려 자기, 숨 없음), 불투명도 .35(`.core.still`) | 1 | 멈춤 | `sleep0` |

- 그림: `renderer/dogsprites.js` 의 56×40 도트(한 글자 = 색표 키 하나 `x`, 색표는 `--dog-run` 변수 이름만). 강아지는 종류와 상태에 상관없이 한 색 평면 실루엣이다(`--dog-run`). 상태는 자세로 나타낸다(주황을 쓰지 않는다). 렌더러가 `<canvas id="core-dog" width="56" height="40">` 에 `MaruDogSprites.paint` 로 그리고 CSS 로 112×80px(2배, `image-rendering:pixelated`)로 키운다. STATUS 그림은 원 없이 112×80 이고, 땅선 하나는 `.core-fig::after` 로 그린다. 종류는 `ringBreed`(고른 작업 공간의 종류, 없으면 골든). 훅이 없는 폴더(`ux === 'unknown'`)는 `ringMode` 도 `unknown` 이라 흐리게 자는 모습이 된다. 종류와 자세가 바뀔 때만 다시 그린다. 색은 `getComputedStyle` 로 읽어 캐시한다.
- 백그라운드 작업 표시: 입력 대기인데 백그라운드 작업이 돌면 내 차례라는 뜻(앉아서 꼬리 흔들기)은 그대로 두고 귀만 쫑긋 세운다. 달리기는 busy(일하는 중, 기다려라) 뜻이라 쓰지 않는다. `sleep1`·`DOG_BREATH_MS` 는 지금 자세 판정에 쓰이지 않는다. `bg` 는 `renderBusy` 가 `ringBg` 로 넘기고, 0 이 되면 다음 그리기에서 바로 자기로 돌아간다. 메뉴 막대 아이콘(R13)과 목록 상태 표지는 bg 를 보지 않는다.
- 동작 줄이기: `stepRing` 이 t=0, a1=0 을 돌려주므로 busy·waiting·idle 이 `run0`·`sit0`·`wag0`(백그라운드 작업 중이면 `perk0`) 한 장으로 멈춘다. 표지의 회전·맥박(`sbspin`·`sbpulse`)을 같은 규칙(`prefers-reduced-motion`)이 멈춘다.

### 조심할 곳
- `app/main/system.js` 의 `function fromMain(e)` — @MX:WARN 후보. 이유: 이 검사가 느슨해지면 다른 프레임이나 창이 모든 IPC 를 부를 수 있다.
- `app/lib/setup-children.js` 의 `function ptyEnv(` — 이유: 지우는 변수 목록이 줄면 밖에서 온 `MARU_*` 값이 하위 세션의 인증이나 경로를 바꾼다.
- `app/lib/list-send.js` 의 `function readCanSendBusy(` 와 `function readCanSendStopped(` — 이유: 권한 창이 떠 있을 때 Enter 나 Esc 가 들어가면 기본 선택지나 거절이 사용자 대신 눌린다(R6).
- `app/updater.js` 의 `async function downloadAndVerify(` — 이유: 서명 검증보다 앞에서 체크섬 파일을 믿으면 변조된 앱이 설치된다.
- `scripts/maru-claude.sh` 의 `[ "${MARU_ASK:-}" = 1 ] || unset MARU_ASK_PUB` 줄 — 이유: 밖에서 온 값이 남으면 질문 훅이 켜진 것으로 오해한다.

## 파일과 데이터
- 읽기·쓰기: `data/profile.json`(name, lang, calendar, createdAt, 선택 resumeSessions·autoChild), `data/workspaces.json`, `data/past-sessions.json`(닫은 대화 기록, R17), `data/state/app-alive`.
- 상태 폴더 `data/state/app/`: `<id>.json`(상태), `<id>.hooked`(훅 표지), `<id>.sess`, `<id>.ctx`, `<id>.talk.jsonl`, `<id>.act.jsonl`, `<id>.files.jsonl`(만든 파일 기록, R18, 대화 기록과 같이 72시간), `requests/`, `prompts/`, `paste/`. 상태 파일은 24시간, 대화 기록은 72시간이 지나면 지운다.
- 실행기가 읽는 환경 변수: `MARU_APP_SESSION`(앱 세션 표지), `MARU_NO_SQUADS`, `MARU_NO_STATE_HOOKS`, `MARU_NO_TALK_LOG`, `MARU_NO_ASK`, `MARU_NO_SURFACE`, `MARU_NO_USAGE_STATUS`, `MARU_CHILD_PROMPT_FILE`, `MARU_CHILD_SQUAD`.
- 시험·캡처용(개발 실행에서만): `MARU_APP_SMOKE`(pty 출력과 화면 그리기를 확인하고 종료. 15초 안에 못 하면 실패), `MARU_APP_SHOT`(스모크 때 PNG 저장 경로), `MARU_APP_WINSIZE`(예: `900x560`), `MARU_APP_COLS`(좌우 패널 너비), `MARU_APP_UI`(화면 모드 이름 목록은 main.js 의 `TEST_UI`), `MARU_APP_FX=1`(가짜 작업 공간 3개, 시험용 `MARU_HOME` 필요), `MARU_APP_TALK`, `MARU_APP_USAGE`, `MARU_APP_RC`, `MARU_APP_SESS`, `MARU_APP_CTX`, `MARU_APP_CONSENT`, `MARU_APP_LANG`, `MARU_APP_SETUP_STEP`, `MARU_APP_SETUP_CLAUDE`, `MARU_APP_UNSORTED`, `MARU_APP_DONE`, `MARU_APP_USERDATA`, `MARU_APP_MANAGED_HOME` 와 `MARU_APP_PAYLOAD`(둘 다 있어야 payload 사용), `MARU_APP_CAL_HELPER`.
- 업데이트: `MARU_UPDATE_REPO`(패키징 앱은 무시), `package.json` 의 `maru.updateRepo` 와 `maru.updatePublicKey`.
- IPC 핸들러(`ipcMain.handle/on` 줄 111개)의 채널 이름은 `pty:*`, `ws:*`, `panels:get`, `todos:*`, `projects:*`, `days:*`, `settings:*`, `profile:*`, `update:*`, `setup:*`, `read:*`, `files:*`, `child:*`, `sub:*`, `inbox:*` 등이다. 전체 이름은 `preload.js` 에서 찾는다.
- 창: 기본 1440x900, 최소 900x560, 바탕색은 `WIN_BG`(#0A0A0D, 팔레트 블랙의 `--bg` 와 같다. 화이트는 `WIN_BG_LIGHT` #FFFFFF, ui-theme R2).
- 업데이트 동작: 앱은 릴리스 서버에서 DMG, `SHA256SUMS`, `SHA256SUMS.sig` 를 받는다. ed25519 서명을 먼저 검증하고 체크섬을 대조한다. 허용 호스트는 고정 목록이다. 설치는 교체 헬퍼가 하고 실패하면 되돌린다. 저장소 갱신은 `git pull --ff-only` 만 쓴다. 머리줄 「기억 보기」 오른쪽의 「업그레이드」 단추(#upgrade-btn)는 panels:get 의 updateAvailable 이 참일 때만 보인다(앱 새 판 또는 저장소 뒤처짐). 단추는 팝오버만 열고 받기·설치를 시작하지 않는다. 시작 때와 6시간마다 도는 확인은 저장소를 fetch 한다. 확인이 error 를 돌려주면 마지막으로 성공한 확인의 결과를 유지한다(none·unconfigured 는 단추를 지운다). 손으로 확인하려면 사용자 메뉴 「업그레이드 확인」을 누른다. 설치 결과 알림은 사용자 칩의 점으로 보인다.

## 시험
- `cd app && npm test`(`node test.js` 가 `tests/` 의 주제 파일 여섯 개를 차례로 읽는다)가 순수 함수, 정적 검사(IPC 목록, innerHTML 금지, 환경 변수 처리), i18n 일치를 본다.
- `app/updater.test.js` 가 업데이트 모듈을 따로 본다. 이 명세를 쓰는 중에는 실행하지 않았다.
- 시험이 못 보는 것: 실제 Claude Code 와의 연결, 설치된 앱의 교체와 재시작, macOS 권한 창. 확인하지 못함.

## 이력
- docs/plans/ 에 이 도메인만 다루는 문서는 확인하지 못함. 관련 결정은 `docs/manual.ko.md` 「읽기 화면」과 「구조」, `docs/plans/ask-hook.md`.
