# 운영체제 차이(윈도우 지원)
마루 앱이 맥 밖(윈도우)에서도 뜨도록 운영체제마다 갈리는 판정과 맞춤을 한곳에 둔다. 지금은 1단계(개인 칸 베타)의 앱 쪽 바탕이다.

## 약속
- R1. 운영체제마다 켜는 기능은 `platformFeatures(platform)` 한 곳이 정한다. 맥은 모두 켠다. 윈도우는 캘린더·미리 알림(EventKit), 오피스 미리 보기(Quick Look), 배터리(pmset), 새벽 정리 예약(launchd), 회사 칸, 래퍼(`maru-claude.sh`), 갈래 대화를 끈다. 회사 칸은 Claude Code 샌드박스가 있어야 하는데 샌드박스는 macOS·Linux·WSL2 에만 있다. 모르는 값은 리눅스로 본다.
- R2. 윈도우는 로그인 셸을 띄우지 않는다. 앱이 claude 를 찾아(`winClaudeCandidates`: PATH 의 claude.exe → `%USERPROFILE%\.local\bin\claude.exe` → npm 의 claude.cmd) `winLaunchSpec` 의 file·args·env 로 pty 에 바로 띄운다. 인자 규칙은 맥 실행 줄과 같다(`--resume` 과 `--session-id` 는 함께 쓰지 않고, 고르기는 다른 id 와 함께 쓰지 않는다). .cmd 는 cmd.exe `/d /c` 로 감싼다. 이어 열기 대상·새 세션 id 는 띄우기 전에 정한다(`launchPick`). claude 를 못 찾으면 띄우지 않고 터미널 자리에 한 줄로 알린다.
- R3. 윈도우에서는 `main/platform.js` 가 가장 먼저 읽혀 POSIX 소유자·권한 검사를 맞춘다: `process.getuid` 가 없으면 0 을 내게 하고(윈도우 stat 의 uid 와 같다), fs 의 stat 결과에서 그룹·남 쓰기 비트(0o022)를 지운다. 윈도우 권한은 ACL 이 정하고 Node 가 지어낸 mode 는 뜻이 없다. 맥·리눅스에서는 아무것도 바꾸지 않는다.
- R4. 빌드: 맥은 `npm run dist`(dmg arm64), 윈도우는 `npm run dist:win`(nsis x64). node-pty 의 판은 운영체제마다 다른 쪽을 뺀다(맥 번들은 win32, 윈도우 번들은 darwin). 그래서 빌드는 그 운영체제에서 한다. 넣을 파일은 공통 `build.files` 한 곳에만 적는다(운영체제별 `files` 에 빼기 규칙만 두면 모든 파일이 들어간다). `tools/check-files.js` 가 묶음에 다른 파일이 있으면 빌드를 실패시킨다. postinstall 은 셸 문법 없이 `tools/postinstall.js` 로 돈다. 윈도우 afterPack 은 서명하지 않고 `payload/VERSION` 만 쓴다. 시험용 윈도우 설치 파일은 `.github/workflows/win-installer.yml`(손으로 돌림, 서명 없음)이 윈도우 실행기에서 만들어 Artifacts 에 14일 둔다.
- R5. 회사 칸을 윈도우에서 띄우거나 등록하려 하면 `reason: 'platform'` 으로 거절하고 까닭을 화면 문구로 보인다. 개인 계정으로 대신 띄우지 않는다.
- R6. 문구는 맥 기준(⌘)으로 쓴다. 렌더러는 `platformOfUA(navigator.platform)` 로 운영체제를 읽고, 맥이 아니면 문구 함수 `T` 가 `modText` 로 `⇧⌘` → `Ctrl+Shift+`, `⌘` → `Ctrl+` 로 바꿔 그린다. 띠의 숫자 힌트(`kbdHint`)도 같다. 단축키 판정(띠 힌트 켜기, 프로젝트 고치기 저장)은 맥이 metaKey, 그 밖은 ctrlKey(`isModEvent`, `isModKeyName`). 메뉴 단축키는 이미 `CmdOrCtrl` 이다. 터미널 안 ⌘←·⌘⌫ 같은 맥 줄 편집 매핑은 그대로 둔다(윈도우는 셸이 Ctrl 을 직접 받는다).
- R7. 셸 스크립트(`scripts/lib.sh` 를 읽는 회고·정리·기억 고치기·`bin/maru`)는 파일 크기·만든 시각·수정 시각·md5 를 `maru_fsize`·`maru_btime`·`maru_md5`·`mem_snap`(GNU 쪽은 `md5 -r` 모양으로 맞춤) 으로 읽고, `dream.sh` 의 수정 시각 목록도 같은 판정으로 stat 형식을 고른다. 맥(BSD)은 `stat -f`·`md5`, 리눅스·윈도우 Git Bash(GNU)는 `stat -c`·`md5sum` 이다. 맥의 결과 모양은 바뀌지 않는다. 윈도우에서 `python3` 이 안 돌면 `python`(3판), `py -3` 순서로 찾아 `data/state/win-bin/python3` 실행 파일로 세우고 PATH 앞에 둔다(perl exec 같은 바깥 프로그램도 찾게). 없으면 설치 안내 문구를 윈도우용으로 낸다.
- R8. 트레이 아이콘: 맥은 검은 템플릿 그림(`tray*Template.png`)을 운영체제가 칠한다. 윈도우는 작업 표시줄이 어두우면(`nativeTheme.shouldUseDarkColorsForSystemIntegratedUI`) 흰 그림(`tray*Light.png`), 밝으면 검은 그림을 쓰고, 테마가 바뀌면 다시 읽는다. 윈도우는 왼쪽 누름에도 메뉴를 띄운다.
- R9. 윈도우 설치: 셸 스크립트(install.sh·기억 고치기·칸 자료 깔기)는 `bashBin()` 이 찾은 Git Bash 로 돈다(`winBashCandidates`: `CLAUDE_CODE_GIT_BASH_PATH` → Program Files\Git → LocalAppData\Programs\Git → PATH 의 git 옆, System32 의 WSL bash 는 뺀다). 없으면 설치 미리보기가 Git for Windows 설치 안내를 낸다. install.sh 는 윈도우를 받고 launchd(새벽 정리 예약) 단계를 건너뛴다. Git for Windows 에 없는 jq 는 빌드 때 `tools/win-prep.js` 가 공식 릴리스를 sha256 으로 확인해 받아 `payload/win/jq.exe` 로 싣고, `scripts/lib.sh` 가 윈도우에서 `$MARU_HOME/win` 을 PATH 앞에 둔다. 윈도우 묶음도 payload 의 CLAUDE.md 에서 개발용 구역을 뺀다.

## 흐름
1. `main.js` 가 `main/platform.js` 를 맨 먼저 읽는다(윈도우면 R3 맞춤).
2. 작업 공간을 띄울 때 `spawnPty` 가 하위 세션의 원래 대화를 찾고(`relinkChild`) `launchPick` 으로 이어 열기·새 id 를 정한다. 둘 다 pty 를 띄우기 전이다.
3. 윈도우면 `findWinClaude` → `winLaunchSpec` → 찾은 claude 폴더를 PATH 끝에(`winChildPath`) → `pty.spawn(file, args)`. 맥·리눅스면 로그인 셸 → `claudeLaunchCommand` 줄을 쓴다.
4. 윈도우는 띄운 직후 맥이 실행 줄을 쓴 뒤 세우는 표지(`watchProc`·`startedAt` 등)를 같이 세운다.
5. 캘린더 읽기·새벽 정리 점검·회사 칸은 `PLAT.features()` 를 보고 꺼진 길로 간다.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| platform-features | app/lib/platform.js | `function platformFeatures(` | 운영체제별 기능 켜짐표 |
| platform-win-launch | app/lib/platform.js | `function winLaunchSpec(` | 윈도우에서 셸 없이 claude 실행 모양 |
| platform-win-posix-shim | app/main/platform.js | `if (WIN) {` | 윈도우 소유자·권한 검사 맞춤 |
| platform-mod-key | app/lib/platform.js | `function modText(` | ⌘ 표시를 Ctrl+ 로, 단축키 판정 |
| platform-shell-tools | scripts/lib.sh | `MARU_OS=` | 셸에서 크기·시각·해시를 운영체제에 맞는 도구로 |

## 파일과 데이터
- `app/lib/platform.js`(순수 함수), `app/main/platform.js`(맞춤·claude 찾기), `app/tools/postinstall.js`, `app/tools/win-prep.js`(맥 전용 캘린더 도우미 자리에 빈 파일).
- 환경 변수: `ComSpec`, `APPDATA`, `LOCALAPPDATA`, `PATH`(윈도우).

## 시험
- `app/tests/platform.js`(`node test.js` 에 포함). 윈도우 CI 잡은 `node tests/platform-only.js` 만 돈다.
- 시험이 못 보는 것: 실제 윈도우에서 ConPTY 로 claude 가 뜨는지, 훅(bash·python)이 윈도우에서 도는지, 설치 파일이 깔리는지. 윈도우 PC 실측이 필요하다.

## 이력
- 2026-12-21 윈도우 지원 검토(노션 문서 DB 「윈도우 지원 검토안」), 2026-12-30 사용자 「1단계부터 해봐」.
- 남은 일: 윈도우 PC 실측(ConPTY 로 claude 띄우기, 설치·훅, 기억 폴더 slug 가 Claude Code 와 같은지), 새벽 정리 예약(작업 스케줄러)은 2단계. 기억 폴더 slug(윈도우 경로 `C:\…` 와 Git Bash 경로 `/c/…`)가 Claude Code 와 같은지는 윈도우 PC 실측이 필요하다.
