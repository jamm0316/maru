'use strict';
// @MX:NOTE Electron 메인 프로세스 진입점: 조각(app/main/)을 읽어 들이고, mermaid 주소·창·앱 시작 순서를 둔다
// @MX:SPEC docs/specs/app-shell.md
// 코드는 app/main/ 에 있다. 이 파일은 조각을 아래 순서로 읽어 들인다. 읽어 들이는 동안에는 다른 조각의 이름을 쓰지 않고, 함수 몸통 안에서만 쓴다.
const { app, ipcMain, powerMonitor, session, protocol } = require('electron');
const path = require('path');
const fs = require('fs');
require('./main/platform'); // 가장 먼저: 윈도우에서 POSIX 소유자·권한 검사를 맞춘다(platform R3)
const DIAG = require('./main/diag'); // 맨 먼저: 아래 조각을 읽어 들이다 나는 오류도 기록한다
const L = require('./lib');
const MOB = require('./main/mobile'); // 다른 조각보다 먼저: ipcMain.handle 을 감싸 처리기를 적어 둔다(모바일 화면)
require('./main/mobile-push'); // 폰 웹 푸시(mobile.js 가 쓴다, MAIN_PARTS 순서를 맞춘다)
const ST = require('./main/state');
const { S, found, ROOT, SMOKE, REFRESH_MS, TEST_UI, FAKE_PROJ, FAKE_TALK, TEST_FX, PERSIST, wsOrder } = ST;
require('./main/spaces');
const ASK = require('./main/ask');
const WS = require('./main/workspaces');
require('./main/session-tui');
const SYS = require('./main/system');
require('./main/open-past');
const READ = require('./main/read-send');
require('./main/files');
const KIDS = require('./main/children');
const INBOX = require('./main/inbox-setup');
const SCHED = require('./main/schedules');
const WIDGETS = require('./main/widgets');
require('./main/candidates');
require('./main/tips');
require('./main/mcp-connect');
const NOTICES = require('./main/notices');
require('./main/space-ask');
require('./main/recap');
require('./main/mobile-chats'); // 폰의 「대화」 목록(mobile.js 가 쓴다)
const BACKUP = require('./main/backup');
require('./main/projects');
require('./main/learned'); // 설정 「익힌 일」
const CONN = require('./main/connect-card'); // 대화 속 연결 카드

ipcMain.on('app:rendered', (e) => {
  if (!SYS.fromMain(e)) return;
  if (S.refreshed) S.rendered = true;
  if (SMOKE) WS.checkSmoke();
});

// ---- mermaid 격리 프레임용 주소 체계(§31) ----
// 불투명 출처의 프레임은 file:// 하위 자원을 싣지 못해, 전용 체계로 고정된 세 파일만 내준다. 권한은 standard·secure 뿐이다(fetch·CORS·CSP 우회·스트림 없음).
protocol.registerSchemesAsPrivileged([{ scheme: 'maru-mm', privileges: { standard: true, secure: true } }]);
// 키(Lib.mermaidFrameKey 의 결과) -> 고정 파일과 형. 요청 주소로 경로를 이어 붙이지 않는다
const MM_FRAME_FILES = {
  'index.html': { file: path.join(__dirname, 'renderer', 'mermaid-frame.html'), type: 'text/html; charset=utf-8', csp: true },
  'mermaid-frame.js': { file: path.join(__dirname, 'renderer', 'mermaid-frame.js'), type: 'text/javascript; charset=utf-8', csp: false },
  'vendor/mermaid.min.js': { file: path.join(__dirname, 'renderer', 'vendor', 'mermaid.min.js'), type: 'text/javascript; charset=utf-8', csp: false },
  'pdf:index.html': { file: path.join(__dirname, 'renderer', 'pdf-frame.html'), type: 'text/html; charset=utf-8', csp: true },
  'pdf:pdf-frame.js': { file: path.join(__dirname, 'renderer', 'pdf-frame.js'), type: 'text/javascript; charset=utf-8', csp: false },
  'pdf:vendor/pdfjs/pdf.min.js': { file: path.join(__dirname, 'renderer', 'vendor', 'pdfjs', 'pdf.min.js'), type: 'text/javascript; charset=utf-8', csp: false },
  'pdf:vendor/pdfjs/pdf.worker.min.js': { file: path.join(__dirname, 'renderer', 'vendor', 'pdfjs', 'pdf.worker.min.js'), type: 'text/javascript; charset=utf-8', csp: false },
};
async function handleMermaidFrame(request) {
  if (WIDGETS.frameAllowed(request.url)) return WIDGETS.handleWidgetFrame(request); // 사용자 위젯 프레임(maru-mm://wg/…, widgets R6)
  if (request.method !== 'GET') return new Response('', { status: 405, headers: { Allow: 'GET' } });
  const key = L.mermaidFrameKey(request.url) || L.pdfFrameKey(request.url); // PDF 프레임(maru-mm://pdf/…)도 정해진 주소만(app-shell R18)
  const ent = key ? MM_FRAME_FILES[key] : null;
  if (!ent) return new Response('', { status: 404 });
  try {
    const body = await fs.promises.readFile(ent.file);
    const headers = { 'Content-Type': ent.type, 'X-Content-Type-Options': 'nosniff' };
    if (ent.csp) headers['Content-Security-Policy'] = key.startsWith('pdf:') ? L.PDF_FRAME_CSP : L.MERMAID_FRAME_CSP;
    return new Response(body, { status: 200, headers });
  } catch { return new Response('', { status: 404 }); }
}

app.whenReady().then(() => {
  if (TEST_FX && !(found && found.source === 'env')) { console.error('MARU_APP_FX 에는 시험용 저장소(MARU_HOME)가 필요합니다'); app.exit(1); return; }
  BACKUP.startBackup(); // 자료를 읽기 전에: 끊긴 되살리기를 되돌리고(backup R10), 하루 한 번 백업을 건다(R3)
  S.profile = ROOT ? L.loadProfile(WS.profilePath()) : null;
  DIAG.startDiag(); // 앱 오류 기록: 시작 표지와 진단 IPC(diag R1)
  INBOX.loadSetup();
  WS.buildMenu();
  session.defaultSession.protocol.handle('maru-mm', handleMermaidFrame); // 창은 기본 세션을 쓴다
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.on('will-download', (e) => e.preventDefault());
  ST.cleanOldStateFiles();
  ASK.askKeyPair(); // 질문 카드 답의 서명 키 쌍: 시작할 때 만들어 메모리에만 둔다
  WS.initWorkspaces();
  if (PERSIST) KIDS.loadChildStores(); // 하위 세션 통로가 꺼져 있어도 앱 소유 파일은 한 번 읽는다(읽기 전에는 setApproved 가 파일을 쓰지 않는다)
  KIDS.startChildChannel(); // 요청 폴더 감시·보고 읽기(저장소가 있고 저장 모드일 때만)
  SCHED.startScheduler(); // 예약 타이머·등록 요청(저장 모드일 때만)
  NOTICES.startNotices(); // 앱 안 알림: 목록 읽기·새 승인·실패 로그·예약 결과 점검, 앱이 켜져 있다는 표지(notices R1)
  WS.createWindow();
  WS.createTray();
  ST.refresh();
  setInterval(ST.refresh, REFRESH_MS).unref();
  if (!(SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK)) setInterval(INBOX.memWatch, L.MEM_TOAST_POLL_MS).unref(); // 기억 알림: 시험 실행에서는 실제 기억 폴더를 보지 않는다
  ST.refreshSquads(); setInterval(ST.refreshSquads, 60000).unref(); // 스쿼드 목록은 시작 때와 60초마다(1초 폴링에 넣지 않는다)
  // 훅이 쓰는 상태 파일은 이벤트가 없으므로 1초마다 읽어 트레이를 갱신한다
  setInterval(() => {
    if (TEST_FX) for (const w of wsOrder()) if (w.term) WS.writeFxState(w);
    for (const w of wsOrder()) if (w.unavailable && WS.dirOk(w.cwd)) { w.unavailable = false; WS.wsChanged(false); } // 디스크가 다시 연결됨
    ASK.askPoll(); // 질문 카드: askon 유지(10초마다 mtime)와 질문 요청 읽기
    CONN.connTick(); // 연결 카드: 표지 유지·요청 읽기·상태 다시 보기
    WS.trackUnread();
    SYS.trackRc();
    READ.autoCompactTick().catch(() => {}); // 자동 압축: 조건이 맞으면 /compact 한 줄(app/CLAUDE.md 의 예외, R46)
    WS.refreshTray();
  }, 1000).unref();
  if (!SMOKE && !FAKE_PROJ) { SYS.readCalendar(); setInterval(SYS.readCalendar, 15 * 60 * 1000).unref(); setInterval(SYS.readRemindersTick, 60 * 1000).unref(); } // 스모크에서는 캘린더를 읽지 않는다. 미리 알림은 마루가 방금 넣은 것도 곧 보이게 1분마다
  if (!SMOKE) { SYS.finishPendingInstall().then(() => SYS.checkUpdates(true)); setInterval(() => SYS.checkUpdates(true), 6 * 3600 * 1000).unref(); }
  if (!(SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK)) setInterval(ST.cleanOldPastes, 6 * 3600 * 1000).unref(); // 보낸 이미지 파일: 24시간 넘은 것을 6시간마다 지운다
  if (!(SMOKE || TEST_UI || TEST_FX || FAKE_PROJ || FAKE_TALK)) MOB.mobileStart(); // 모바일 화면 서버: 설정에서 켠 때만(기본 끔)
  if (SMOKE) setTimeout(() => { console.error('SMOKE FAIL: 15초 초과 (pty-output/rendered 미충족)'); app.exit(1); }, 15000);
});
// 시스템 종료·재시작·로그아웃: 확인 창으로 막지 않는다. 이 신호 뒤에 오는 before-quit 은 확인된 것으로 취급한다.
app.whenReady().then(() => {
  powerMonitor.on('shutdown', () => { S.quitting = true; DIAG.end(); WS.cleanup(); });
  powerMonitor.on('lock-screen', () => { S.screenLocked = true; try { ASK.askPoll(); } catch { /* 무시 */ } }); // 화면이 잠기면 사용자가 카드를 볼 수 없다: askon 을 지운다
  powerMonitor.on('unlock-screen', () => { S.screenLocked = false; try { ASK.askPoll(); } catch { /* 무시 */ } });
});
app.on('activate', WS.showWindow); // Dock 아이콘 클릭
app.on('before-quit', (e) => {
  if (S.quitting) return;
  if (!(!app.isPackaged && (SMOKE || TEST_FX)) && WS.attention().length) { e.preventDefault(); WS.confirmQuit(); return; }
  S.quitting = true; MOB.mobileStop(); WS.cleanup();
});
app.on('will-quit', () => { DIAG.end(); WS.cleanup(); });
app.on('window-all-closed', () => { if (S.quitting) { WS.cleanup(); app.quit(); } }); // 창만 닫힌 것은 종료가 아니다
