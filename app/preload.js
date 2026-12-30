'use strict';
// @MX:NOTE 렌더러가 부를 수 있는 IPC 의 전체 목록을 노출한다
// @MX:SPEC docs/specs/app-shell.md
const { contextBridge, ipcRenderer, webUtils } = require('electron');

// @MX:ANCHOR [shell-preload] 렌더러가 할 수 있는 일의 전체 목록
// @MX:SPEC docs/specs/app-shell.md
contextBridge.exposeInMainWorld('maru', {
  // pty·작업 공간: 모든 채널이 작업 공간 id(문자열)를 싣는다. 경로는 받지 않는다(폴더 선택은 main 의 네이티브 창).
  ptyStart: (id, cols, rows) => ipcRenderer.invoke('pty:start', String(id), cols | 0, rows | 0),
  ptyRestart: (id, cols, rows) => ipcRenderer.invoke('pty:restart', String(id), cols | 0, rows | 0),
  ptyEsc: (id) => ipcRenderer.send('pty:esc', String(id)),
  ptyWrite: (id, data) => ipcRenderer.send('pty:write', String(id), String(data)),
  ptyResize: (id, cols, rows) => ipcRenderer.send('pty:resize', String(id), cols | 0, rows | 0),
  onPtyData: (cb) => { ipcRenderer.on('pty:data', (_e, id, d) => cb(String(id), d)); },
  onPtyExit: (cb) => { ipcRenderer.on('pty:exit', (_e, id, c) => cb(String(id), c)); },
  onPtyRestart: (cb) => { ipcRenderer.on('pty:restart-request', (_e, id) => cb(String(id))); },
  getWorkspaces: () => ipcRenderer.invoke('ws:get'),
  // 모바일 화면(폰) 연결: 켜기·끄기, 짝짓기 코드, 기기 보기·끊기(docs/specs/mobile.md). 열쇠는 렌더러에 오지 않는다
  mobileStatus: () => ipcRenderer.invoke('mobile:status'),
  mobileSetEnabled: (on) => ipcRenderer.invoke('mobile:set-enabled', on === true),
  mobilePairStart: () => ipcRenderer.invoke('mobile:pair-start'),
  mobileTsServe: () => ipcRenderer.invoke('mobile:ts-serve'),
  mobileTsEnable: () => ipcRenderer.invoke('mobile:ts-enable'),
  onMobileChanged: (cb) => { ipcRenderer.on('mobile:changed', (_e, v) => cb(v)); },
  mobileRevoke: (id) => ipcRenderer.invoke('mobile:revoke', String(id).slice(0, 32)),
  mobileSetDevice: (id, o) => ipcRenderer.invoke('mobile:set-device', String(id).slice(0, 32), { company: !!(o && o.company === true), answer: !(o && o.answer === false) }),
  activateWorkspace: (id) => ipcRenderer.invoke('ws:activate', String(id)),
  newWsPick: () => ipcRenderer.invoke('ws:new-pick'), // main 이 폴더 선택창을 연다. 돌려받는 것은 표시용 문자열·폴더 이름·표(token)
  newWsDefault: () => ipcRenderer.invoke('ws:new-default'), // 인자 없음: main 이 마루 폴더를 검사해 표시용 문자열·이름·표(token)만 돌려준다
  newWsCreate: (o) => ipcRenderer.invoke('ws:new-create', { token: String(o && o.token).slice(0, 64), title: String(o && o.title).slice(0, 400), breed: o && typeof o.breed === 'string' ? o.breed.slice(0, 16) : null }),
  setWsBreed: (id, breed) => ipcRenderer.invoke('ws:breed', String(id), String(breed).slice(0, 16)),
  onOpenNewWs: (cb) => { ipcRenderer.on('ui:open-new-ws', () => cb()); },
  pastList: () => ipcRenderer.invoke('past:list'),
  pastOpen: (sid) => ipcRenderer.invoke('past:open', String(sid).slice(0, 64)),
  pastPick: () => ipcRenderer.invoke('past:pick'),
  onOpenPast: (cb) => { ipcRenderer.on('ui:open-past', () => cb()); },
  closeWorkspace: (id) => ipcRenderer.invoke('ws:close', String(id)),
  kidAsks: (parentId) => ipcRenderer.invoke('kidask:list', String(parentId)), // 하위 세션이 남긴, 아직 답하지 않은 질문
  kidAnswer: (parentId, id, idx) => ipcRenderer.invoke('kidask:answer', String(parentId), String(id), Number(idx)), // 그 하위 세션에만 선택지를 보낸다
  kidFormAnswer: (parentId, kidId, payload) => ipcRenderer.invoke('kidask:form-answer', String(parentId).slice(0, 64), String(kidId).slice(0, 64), payload && typeof payload === 'object' ? { askId: String(payload.askId).slice(0, 160), action: payload.action === 'chat' ? 'chat' : 'answer', picks: Array.isArray(payload.picks) ? payload.picks.slice(0, 8).map((p) => ({ q: p && Number.isInteger(p.q) ? p.q : -1, labels: p && Array.isArray(p.labels) ? p.labels.slice(0, 8).map((n) => (Number.isInteger(n) ? n : -1)) : [], other: p && typeof p.other === 'string' ? p.other.slice(0, 4000) : '' })) : [] } : null), // 하위 세션의 질문 카드(AskUserQuestion)를 마루 화면에서 답한다. 「답 보내기」와 chat 만, 값은 main 이 만든다
  markDone: (id) => ipcRenderer.invoke('ws:done', String(id)),
  unmarkDone: (id, activate) => ipcRenderer.invoke('ws:undone', String(id), activate === true),
  revealWorkspace: (id) => ipcRenderer.invoke('ws:reveal', String(id)),
  readOpenPath: (id, token) => ipcRenderer.invoke('read:open-path', String(id), String(token).slice(0, 64)),
  // 만든 파일 목록과 앱 안 미리보기: 작업 공간 id 와 토큰만 보낸다(경로는 main 이 토큰으로 찾는다)
  filesList: (id) => ipcRenderer.invoke('files:list', String(id).slice(0, 64)),
  filesRead: (id, token, key) => ipcRenderer.invoke('files:read', String(id).slice(0, 64), String(token).slice(0, 64), typeof key === 'string' ? key.slice(0, 80) : ''),
  filesOpen: (id, token) => ipcRenderer.invoke('files:open', String(id).slice(0, 64), String(token).slice(0, 64)),
  filesReveal: (id, token) => ipcRenderer.invoke('files:reveal', String(id).slice(0, 64), String(token).slice(0, 64)),
  filesPdfAsset: (kind, name) => ipcRenderer.invoke('files:pdf-asset', kind === 'font' ? 'font' : 'cmap', String(name).slice(0, 80)),
  filesPdfLink: (url) => ipcRenderer.invoke('files:pdf-link', String(url).slice(0, 2100)), // PDF 속 링크. main 이 주소를 다시 확인한다
  placeOpen: (url) => ipcRenderer.invoke('files:place-open', String(url).slice(0, 600)), // 가게 카드 단추. main 이 네이버 주소인지 다시 확인한다
  renameWorkspace: (id, title) => ipcRenderer.invoke('ws:rename', String(id), String(title).slice(0, 400)),
  reorderWorkspace: (id, beforeId) => ipcRenderer.invoke('ws:reorder', String(id), beforeId === null || beforeId === undefined ? null : String(beforeId)),
  onCloseRequest: (cb) => { ipcRenderer.on('ui:close-request', () => cb()); },
  onWorkspacesChanged: (cb) => { ipcRenderer.on('ws:changed', () => cb()); },
  rcToggle: (id) => ipcRenderer.invoke('rc:toggle', String(id)), // 원격 제어 켜기/끄기: 보낼 문장은 main 이 정한다(렌더러는 작업 공간 id 만)
  onRcFail: (cb) => { ipcRenderer.on('ui:rc-fail', (_e, id) => cb(String(id))); }, // 켜기를 요청했는데 꺼짐으로 확정됐다: 이유를 한 번 알린다
  onSpaceStep: (cb) => { ipcRenderer.on('ui:space-step', (_e, d) => { if (d === 1 || d === -1) cb(d); }); }, // 앱 메뉴 ⌘⌥←/→ 칸 옮기기
  onRailToggle: (cb) => { ipcRenderer.on('ui:rail-toggle', () => cb()); }, // 앱 메뉴 "작업 공간 띠 펼치기/접기"(⌘\)
  onFind: (cb) => { ipcRenderer.on('ui:find', (_e, d) => { if (d === 'open' || d === 'next' || d === 'prev') cb(d); }); }, // 앱 메뉴 찾기(⌘F·⌘G·⇧⌘G)
  onRcToggle: (cb) => { ipcRenderer.on('ui:rc-toggle', () => cb()); }, // 앱 메뉴 "원격 켜기/끄기": 단추와 같은 처리를 렌더러가 한다
  // 파일 끌어다 놓기: sandbox 렌더러에는 File.path 가 없어 webUtils 로 경로 문자열만 얻어 보낸다(내용은 읽지 않는다)
  dropFiles: (id, files) => {
    const list = Array.prototype.slice.call(files || [], 0, 11); // 11개 이상이면 main 이 too-many 로 거부
    const paths = [];
    for (const f of list) {
      let p = '';
      try { p = webUtils.getPathForFile(f); } catch (x) { p = ''; }
      if (typeof p !== 'string' || !p) return Promise.resolve({ ok: false, reason: 'missing' });
      paths.push(p);
    }
    return ipcRenderer.invoke('files:drop', String(id), paths);
  },
  readDropPaths: (id, files) => { // 읽기 입력창에 넣을 경로 글을 main 에서 받는다(터미널에는 쓰지 않는다)
    const list = Array.prototype.slice.call(files || [], 0, 11);
    const paths = [];
    for (const f of list) {
      let p = '';
      try { p = webUtils.getPathForFile(f); } catch (x) { p = ''; }
      if (typeof p !== 'string' || !p) return Promise.resolve({ ok: false, reason: 'missing' });
      paths.push(p);
    }
    return ipcRenderer.invoke('read:drop-paths', String(id).slice(0, 64), paths);
  },
  getPanels: () => ipcRenderer.invoke('panels:get'),
  fillQuest: (id, index, shown) => ipcRenderer.invoke('quest:fill', String(id), index | 0, String(shown)),
  // 할 일 완료/안 함: 위치·본 항목 문자열·종류만 싣는다(main 이 자기 항목과 대조). 되돌리기는 main 이 준 id 만.
  openTodo: (index, shown, choice) => ipcRenderer.invoke('todos:open', index | 0, String(shown).slice(0, 400), choice === 'new' || choice === 'original' ? choice : null),
  retryTodoFill: (token) => ipcRenderer.invoke('todos:retry-fill', String(token).slice(0, 32)),
  markTodo: (index, shown, kind) => ipcRenderer.invoke('todos:mark', index | 0, String(shown).slice(0, 400), String(kind).slice(0, 8)),
  undoTodoMark: (id) => ipcRenderer.invoke('todos:undo', String(id).slice(0, 32)),
  // 사용자가 만든 프로젝트(docs/specs/projects.md): 키·글·폴더 표만 싣는다. 경로는 main 이 고른다
  pjList: () => ipcRenderer.invoke('pj:list'),
  pjDetail: (key) => ipcRenderer.invoke('pj:detail', String(key).slice(0, 40)),
  pjPick: () => ipcRenderer.invoke('pj:pick'),
  pjCreate: (o) => ipcRenderer.invoke('pj:create', { name: String((o && o.name) || '').slice(0, 400), desc: String((o && o.desc) || '').slice(0, 400), rules: String((o && o.rules) || '').slice(0, 20000), token: o && o.token ? String(o.token).slice(0, 32) : null }),
  pjPatch: (key, p) => ipcRenderer.invoke('pj:patch', String(key).slice(0, 40), p && typeof p === 'object' ? { ...p } : {}),
  pjStart: (key, text) => ipcRenderer.invoke('pj:start', String(key).slice(0, 40), String(text || '').slice(0, 60000)),
  pjOpen: (key, sid) => ipcRenderer.invoke('pj:open', String(key).slice(0, 40), String(sid).slice(0, 36)),
  pjChat: (sid, key) => ipcRenderer.invoke('pj:chat', String(sid).slice(0, 36), String(key || '').slice(0, 40)),
  pjMems: (key) => ipcRenderer.invoke('pj:mems', String(key).slice(0, 40)),
  pjMem: (key, slug) => ipcRenderer.invoke('pj:mem', String(key).slice(0, 40), String(slug).slice(0, 80)),
  pjMemShare: (key, on) => ipcRenderer.invoke('pj:mem-share', String(key).slice(0, 40), on === true),
  pjMemWrite: (key, mode, slug, o) => ipcRenderer.invoke('pj:mem-write', String(key).slice(0, 40), String(mode).slice(0, 8), String(slug).slice(0, 80), { hash: String((o && o.hash) || '').slice(0, 64), desc: String((o && o.desc) || '').slice(0, 1000), body: String((o && o.body) || '').slice(0, 60000) }),
  onPjChanged: (cb) => ipcRenderer.on('pj:changed', () => cb()),
  // 프로젝트 추적: 키·상태·짧은 이름 문자열만 싣는다(경로·문장은 받지 않는다). main 이 자기 목록과 대조한다.
  getProjectDetail: (key) => ipcRenderer.invoke('projects:detail', String(key).slice(0, 40)),
  setProjectStatus: (key, status) => ipcRenderer.invoke('projects:set-status', String(key).slice(0, 40), String(status).slice(0, 8)),
  renameProject: (key, title) => ipcRenderer.invoke('projects:rename', String(key).slice(0, 40), String(title).slice(0, 400)),
  mergeProject: (key, into) => ipcRenderer.invoke('projects:merge', String(key).slice(0, 40), String(into).slice(0, 40)),
  sortUnsorted: (key, into) => ipcRenderer.invoke('projects:sort-unsorted', String(key).slice(0, 40), String(into || '').slice(0, 40)),
  continueProject: (id, key, shown) => ipcRenderer.invoke('projects:continue', String(id), String(key).slice(0, 40), String(shown).slice(0, 200)),
  // 달력 카드·하루 보기(읽기 전용): 'YYYY-MM' / 'YYYY-MM-DD' 문자열만 싣는다. main 이 다시 검증한다.
  getMonthDays: (ym) => ipcRenderer.invoke('days:month', String(ym).slice(0, 7)),
  getDayDetail: (day) => ipcRenderer.invoke('days:detail', String(day).slice(0, 10)),
  // 기억 보기(읽기 전용): 인자 없음. main 이 읽어 정리한 목록만 받는다.
  getMemories: () => ipcRenderer.invoke('memories:list'),
  // 기억 「말로 고치기」: slug 와 지시(2000자 안쪽)만 보낸다. main 이 목록·이름을 다시 확인하고 scripts/mem-edit.sh 로 고친다
  editMemory: (slug, text) => ipcRenderer.invoke('memories:edit', String(slug).slice(0, 130), String(text).slice(0, 2001)),
  undoMemoryEdit: (slug) => ipcRenderer.invoke('memories:undo', String(slug).slice(0, 130)),
  openMemorySource: (src) => ipcRenderer.invoke('memories:open-url', String(src).slice(0, 200)), // 기억 출처 'url:' 항목 하나. main 이 https 와 자기 목록을 다시 확인한다
  onMemNew: (cb) => { ipcRenderer.on('mem:new', (_e, items) => cb(Array.isArray(items) ? items : [])); }, // 기억 파일이 새로 생겼다(제목·종류·slug)
  onMemUpd: (cb) => { ipcRenderer.on('mem:upd', (_e, items) => cb(Array.isArray(items) ? items : [])); }, // 있던 기억 파일이 고쳐졌다(제목·종류·slug, 최근 것이 앞)
  // 알림과 승인함: 종류('squad'|'skill')와 slug 문자열만 싣는다(내용·경로는 받지 않는다). main 이 자기 목록과 대조하고 설치·거절은 네이티브 확인 창을 띄운다.
  inboxDetail: (kind, slug) => ipcRenderer.invoke('inbox:detail', String(kind).slice(0, 8), String(slug).slice(0, 48)),
  inboxInstallSquad: (slug, digest) => ipcRenderer.invoke('inbox:install-squad', String(slug).slice(0, 48), typeof digest === 'string' ? digest.slice(0, 80) : ''), // digest: 화면에 보인 검증 결과의 것(main 이 64 hex 와 새 검사 결과를 대조한다)
  inboxReject: (kind, slug) => ipcRenderer.invoke('inbox:reject', String(kind).slice(0, 8), String(slug).slice(0, 48)),
  inboxInstallSkill: (slug) => ipcRenderer.invoke('inbox:install-skill', String(slug).slice(0, 48)),
  inboxCandidate: (act, id) => ipcRenderer.invoke('inbox:candidate', ['accept', 'undo'].includes(act) ? act : 'reject', String(id).slice(0, 12)), // 결정 후보: 결정으로 적기·버리기, 마루가 적은 결정 되돌리기. 판단과 쓰기는 main 이 한다
  inboxSpaceAsk: (tag, slug) => ipcRenderer.invoke('inbox:space-ask', String(tag).slice(0, 12), String(slug || '').slice(0, 32)), // 소속 질문의 답: 태그와 회사 slug(빈 값은 개인)만 싣는다. 대조와 실행은 main 이 한다
  inboxReviseSkill: (id, slug, ask) => ipcRenderer.invoke('inbox:revise-skill', String(id), String(slug).slice(0, 48), String(ask).slice(0, 1200)), // 고칠 점 글은 main 이 다시 정리한다
  inboxSkillDiff: (slug, n) => ipcRenderer.invoke('inbox:skill-diff', String(slug).slice(0, 48), Number(n)),
  inboxRevertSkill: (slug, n) => ipcRenderer.invoke('inbox:revert-skill', String(slug).slice(0, 48), Number(n)),
  mcpList: () => ipcRenderer.invoke('mcp:list'),
  mcpFill: (id) => ipcRenderer.invoke('mcp:fill', String(id)),
  // MCP 창: 로고는 도메인 문자열만, 연결은 서버 이름과 붙여 넣은 주소만 싣는다(main 이 목록과 대조하고 다시 확인한다)
  mcpLogos: (domains) => ipcRenderer.invoke('mcp:logos', Array.isArray(domains) ? domains.slice(0, 50).map((d) => String(d).slice(0, 100)) : []),
  mcpConnect: (name) => ipcRenderer.invoke('mcp:connect', String(name).slice(0, 80)),
  mcpConnectState: (name) => ipcRenderer.invoke('mcp:connect-state', String(name).slice(0, 80)),
  mcpConnectPaste: (name, url) => ipcRenderer.invoke('mcp:connect-paste', { name: String(name).slice(0, 80), url: String(url).slice(0, 4100) }),
  mcpConnectOpen: (name) => ipcRenderer.invoke('mcp:connect-open', String(name).slice(0, 80)),
  mcpConnectCancel: (name) => ipcRenderer.invoke('mcp:connect-cancel', String(name).slice(0, 80)),
  inboxMarkSeen: () => ipcRenderer.invoke('inbox:mark-seen'),
  noticeClear: () => ipcRenderer.invoke('notice:clear'), // 앱 안 알림 「모두 지우기」
  noticeSkill: (space, name) => ipcRenderer.invoke('notice:skill', 'revert', String(space).slice(0, 60), String(name).slice(0, 41)), // 익힌 절차 알림의 「되돌리기」(확인 창과 판단은 main)
  // 설정 「익힌 일」(skill-learn R68~R70). main 이 지금 칸·상태 파일의 이름인지 다시 본다
  learnedList: () => ipcRenderer.invoke('learned:list'),
  learnedRoutine: (act, space, name) => ipcRenderer.invoke('learned:routine', String(act).slice(0, 8), String(space).slice(0, 60), String(name || '').slice(0, 41)),
  routineStart: (id) => ipcRenderer.invoke('schedules:routine-start', String(id).slice(0, 32)),
  learnedAct: (act, space, name) => ipcRenderer.invoke('learned:act', String(act).slice(0, 8), String(space).slice(0, 60), String(name).slice(0, 41)),
  learnedRevise: (id, name, ask) => ipcRenderer.invoke('learned:revise', String(id), String(name).slice(0, 41), String(ask).slice(0, 1200)),
  noticePrefs: (cls, level) => ipcRenderer.invoke('notice:prefs', cls, level), // 알림 종류마다 알리는 정도(notices R13)
  noticeWsPrefs: (id, mode) => ipcRenderer.invoke('notice:ws-prefs', id, mode), // 세션별 알림 설정(notices R16)
  onNoticeToast: (cb) => { ipcRenderer.on('notice:toast', (_e, n) => cb(n && typeof n === 'object' ? n : null)); }, // 앱이 앞에 있을 때 띄울 토스트 하나
  onNoticeGo: (cb) => { ipcRenderer.on('notice:go', (_e, t) => cb(t && typeof t === 'object' ? t : null)); }, // 맥 알림을 눌렀다: 그 자리로 간다
  // 사용자 위젯(widgets): id 문자열·digest·불리언만 싣는다. 위젯 화면의 글은 싣지 않는다. 설치·거절·빼기는 main 이 네이티브 확인 창을 띄운다
  widgetsList: () => ipcRenderer.invoke('widgets:list'),
  widgetData: (id, force) => ipcRenderer.invoke('widgets:data', String(id).slice(0, 48), force === true),
  widgetDetail: (id) => ipcRenderer.invoke('widgets:detail', String(id).slice(0, 48)),
  widgetInstall: (id, digest) => ipcRenderer.invoke('widgets:install', String(id).slice(0, 48), typeof digest === 'string' ? digest.slice(0, 80) : ''),
  widgetReject: (id) => ipcRenderer.invoke('widgets:reject', String(id).slice(0, 48)),
  widgetRemove: (id) => ipcRenderer.invoke('widgets:remove', String(id).slice(0, 48)),
  // 위젯 만들기 창: 요청 글(1000자 안)과 고칠 초안 id 만 싣는다. 모델·파일·검사는 main 이 한다
  widgetGen: (text, draftId) => ipcRenderer.invoke('widgets:gen', String(text).slice(0, 1200), typeof draftId === 'string' ? draftId.slice(0, 48) : null),
  widgetGenCancel: () => ipcRenderer.invoke('widgets:gen-cancel'),
  widgetGenDiscard: (id) => ipcRenderer.invoke('widgets:gen-discard', String(id).slice(0, 48)),
  onWidgetsChanged: (cb) => { ipcRenderer.on('widgets:changed', () => cb()); },
  // 순서·접힘: 종류·키·태그·불리언만 싣는다. main 이 자기 목록과 대조하고 다른 카테고리로의 이동은 거부한다.
  setCategoryCollapsed: (tag, on) => ipcRenderer.invoke('projects:set-collapsed', String(tag).slice(0, 12), on === true),
  reorderProject: (kind, id, before) => ipcRenderer.invoke('projects:reorder', String(kind).slice(0, 8), String(id).slice(0, 40), before === null || before === undefined ? null : String(before).slice(0, 40)),
  // ⌘숫자(main 메뉴): 'workspace'|'project' 와 id 문자열만 받는다
  onGoto: (cb) => { ipcRenderer.on('ui:goto', (_e, kind, id) => cb(String(kind), String(id))); },
  notifyRendered: () => ipcRenderer.send('app:rendered'),
  // 화면 모드가 정해지면 창 바탕색을 맞춘다: 'dark'|'light' 한 문자열만 보낸다
  setWinTheme: (mode) => ipcRenderer.send('win:theme', mode === 'light' ? 'light' : 'dark'),
  uiZoomGet: () => ipcRenderer.invoke('ui-zoom:get'), // 앱 전체 글자 크기(ui-theme R12)
  uiZoomSet: (z) => ipcRenderer.invoke('ui-zoom:set', Number(z)),
  onUiZoom: (cb) => { ipcRenderer.on('ui:zoom', (_e, z) => cb(Number(z))); },
  // 프로필·설정·업그레이드: URL·경로는 받지 않는다(키·불리언·짧은 문자열만)
  getProfile: () => ipcRenderer.invoke('profile:get'),
  setProfile: (patch) => {
    const p = {};
    if (patch && typeof patch.name === 'string') p.name = patch.name.slice(0, 200);
    if (patch && typeof patch.lang === 'string') p.lang = patch.lang;
    return ipcRenderer.invoke('profile:set', p);
  },
  setCalendar: (on) => ipcRenderer.invoke('calendar:set', on === true),
  // 하위 세션: 작업 공간 id·불리언만 싣는다. 보고는 읽기 전용 목록(main 이 검증해 보낸 평문)
  getReports: (id) => ipcRenderer.invoke('reports:get', String(id)),
  // 읽기 화면의 대화 기록: 작업 공간 id 와 마지막으로 받은 판 표시(key)만 싣는다. 경로는 main 이 정한다
  talkGet: (id, key) => ipcRenderer.invoke('talk:get', { id: String(id).slice(0, 64), key: typeof key === 'string' ? key.slice(0, 64) : '' }),
  // 살아 있는 화면(live-surface R24): surf 파일이 바뀌었다는 알림. 작업 공간 id 만 온다
  onSurfChanged: (cb) => { ipcRenderer.on('surf:changed', (_e, id) => cb(String(id).slice(0, 64))); },
  // 읽기 화면의 작업 중인 에이전트(R44): 작업 공간 id 만 싣는다
  agentsGet: (id) => ipcRenderer.invoke('agents:get', String(id).slice(0, 64)),
  // 읽기 화면의 활동 기록(턴 도중의 도구 호출): talkGet 과 같은 모양의 인자. 경로는 main 이 정한다
  actGet: (id, key) => ipcRenderer.invoke('act:get', { id: String(id).slice(0, 64), key: typeof key === 'string' ? key.slice(0, 64) : '' }),
  // 읽기 화면 입력창: 글을 터미널에 보낸다. 검사·정리는 main 이 다시 한다
  readSend: (id, text, tokens, now, auto) => { // 이미지 표(token)는 10개까지·각 64자까지. now: 지금 보내기(작업 중이면 대기열에 넣은 뒤 지금 보낸다). auto: 맡아 둔 명령을 앱이 보낸다(R45, 터미널 입력줄의 글을 지우지 않는다). 없으면 예전 모양 그대로
    const a = { id: String(id).slice(0, 64), text };
    if (Array.isArray(tokens) && tokens.length > 0) a.tokens = tokens.slice(0, 10).map((t) => String(t).slice(0, 64));
    if (now === true) a.now = true;
    if (auto === true) a.auto = true;
    return ipcRenderer.invoke('read:send', a);
  },
  readSendQueued: (id) => ipcRenderer.invoke('read:send-queued', String(id).slice(0, 64)), // 이미 대기열에 있는 글을 지금 보낸다(R49, Ctrl+X Ctrl+S 만). 판정은 main 이 한다
  readDiag: (line) => ipcRenderer.send('read:diag', String(line).slice(0, 200)), // 답변 짜임 판정 한 줄을 data/logs/reveal.log 에 남긴다(live-surface.md R21)
  readReact: (id, at, emoji) => ipcRenderer.invoke('read:react', id, at, emoji), // 사용자가 답변에 단 반응을 회고용 기록에 남긴다(reading-view R47)
  readCopy: (text) => ipcRenderer.invoke('read:copy', typeof text === 'string' ? text.slice(0, 200000) : ''), // 코드 블록의 복사 단추: 글을 클립보드에 넣는다
  readRestart: (id, mode) => ipcRenderer.invoke('read:restart', { id: String(id).slice(0, 64), mode: mode === 'resume' ? 'resume' : mode === 'new' ? 'new' : '' }), // 읽기 화면: 세션이 끝난 뒤 다시 시작. 세션 id 는 보내지 않는다(main 이 가진 값만 쓴다)
  readStop: (id, inputClean) => ipcRenderer.invoke('read:stop', String(id).slice(0, 64), inputClean === true), // 읽기 화면에서 Esc: 진행 중인 요청을 멈춘다. 판단과 쓰기는 모두 main 이 한다
  readMenuPick: (id, index, sig) => ipcRenderer.invoke('read:menu-pick', String(id).slice(0, 64), Number.isInteger(index) ? index : -1, typeof sig === 'string' ? sig.slice(0, 6000) : ''), // 읽기 화면의 선택 창 카드: 고른 번호와 같은 창인지 비교할 값만 보낸다. 판단과 쓰기는 main 이 한다
  readSurveyPick: (id, key, sig) => ipcRenderer.invoke('read:survey-pick', String(id).slice(0, 64), typeof key === 'string' ? key.slice(0, 1) : '', typeof sig === 'string' ? sig.slice(0, 6000) : ''), // 읽기 화면의 평점 질문 카드: 고른 숫자 키 한 글자와 같은 질문인지 비교할 값만 보낸다
  readCommands: (id) => ipcRenderer.invoke('read:commands', String(id).slice(0, 64)), // 입력창의 명령 목록(기본 명령·스킬·사용자 명령). main 이 읽고 거른다
  readPasteImage: (id) => ipcRenderer.invoke('read:paste-image', String(id).slice(0, 64)), // main 이 클립보드의 이미지를 읽어 파일로 쓴다. 돌려받는 것은 표(token)와 크기뿐(경로 없음)
  readPasteBytes: (id, bytes) => (bytes instanceof Uint8Array ? (bytes.length > 50 * 1024 * 1024 ? Promise.resolve({ ok: false, reason: 'toobig' }) : ipcRenderer.invoke('read:paste-bytes', String(id).slice(0, 64), bytes)) : Promise.resolve({ ok: false, reason: 'invalid' })), // paste 이벤트의 이미지 파일 바이트(10MB 이하). main 이 풀어 PNG 로 다시 인코딩해 쓴다
  readPasteDrop: (id, token) => ipcRenderer.invoke('read:paste-drop', String(id).slice(0, 64), String(token).slice(0, 64)),
  readPermPick: (id, index, sig) => ipcRenderer.invoke('read:perm-pick', String(id).slice(0, 64), Number.isInteger(index) ? index : -1, typeof sig === 'string' ? sig.slice(0, 200000) : ''), // 읽기 화면의 권한 질문 카드: 고른 번호와 화면에서 읽은 질문의 비교 값만 보낸다
  onReadSendLate: (cb) => { ipcRenderer.on('read:send-late', (_e, id, r) => cb(String(id), r && typeof r === 'object' ? r : {})); }, // 뒤에서 이어 보내던 글이 끝났다(R56): { ok:true, queued } 또는 { ok:false, text }
  onReadSnapReq: (cb) => { ipcRenderer.on('read:snap-req', (_e, id, nonce) => cb(String(id), String(nonce))); }, // 첫 메시지 길: main 이 그 작업 공간 터미널의 보이는 화면을 요청한다
  readSnap: (id, nonce, snap) => ipcRenderer.send('read:snap', String(id).slice(0, 64), String(nonce).slice(0, 64), snap),
  readMark: (kind) => ipcRenderer.send('read:mark', kind === 'on' || kind === 'surf' || kind === 'fill' ? kind : ''), // 읽기 화면을 단추로 켰다·화면 블록을 그렸다·단추로 입력창을 채웠다는 표지(횟수만 센다)
  readOn: (id, on) => ipcRenderer.send('read:on', String(id).slice(0, 64), on === true), // 읽기 화면이 켜졌는지(불리언만). main 이 앱이 만든 글을 터미널 대신 띠로 보낼지 정한다
  readTaDraft: (id, on) => ipcRenderer.send('read:ta-draft', String(id).slice(0, 64), on === true), // 읽기 화면 입력창에 글·첨부가 있는지(불리언만). 자동 압축이 쓰던 글을 덮지 않게 한다
  readImg: (id, n, at, big) => ipcRenderer.invoke('read:img', { id: String(id).slice(0, 64), n: Number(n) | 0, at: Number(at) || 0, big: big === true }), // 말풍선의 그림: 번호·시각만 보낸다. 대화 기록은 main 이 찾는다
  readFillTake: (id, fid) => ipcRenderer.invoke('read:fill-take', String(id).slice(0, 64), String(fid).slice(0, 40)), // 띠의 "채우기": id 만 보낸다. main 이 대기열에서 빼면서 자기가 가진 글을 돌려준다
  readFillDrop: (id, fid) => ipcRenderer.invoke('read:fill-drop', String(id).slice(0, 64), String(fid).slice(0, 40)), // 띠의 "버리기"
  connAct: (id, cid, act) => ipcRenderer.invoke('conn:act', String(id).slice(0, 64), String(cid).slice(0, 64), String(act).slice(0, 16)), connLogo: (id, cid) => ipcRenderer.invoke('conn:logo', String(id).slice(0, 64), String(cid).slice(0, 64)), connRows: (svc) => ipcRenderer.invoke('conn:rows', svc === true), connSet: (k) => ipcRenderer.invoke('conn:set', String(k).slice(0, 16)),
  readSaskAnswer: (id, payload) => ipcRenderer.invoke('read:sask-answer', String(id).slice(0, 64), payload && typeof payload === 'object' ? { askId: String(payload.askId).slice(0, 64), action: payload.action === 'skip' ? 'skip' : 'answer', values: payload.values && typeof payload.values === 'object' && !Array.isArray(payload.values) ? Object.fromEntries(Object.entries(payload.values).slice(0, 4).map(([k, v]) => [String(k).slice(0, 32), String(v).slice(0, 400)])) : {} } : null), // 입력 부품 카드의 답: 요청 id·action·부품별 글만. 서명은 main 이 한다
  readAskAnswer: (id, payload) => ipcRenderer.invoke('read:ask-answer', String(id).slice(0, 64), payload && typeof payload === 'object' ? { askId: String(payload.askId).slice(0, 160), action: payload.action === 'terminal' ? 'terminal' : payload.action === 'chat' ? 'chat' : 'answer', picks: Array.isArray(payload.picks) ? payload.picks.slice(0, 8).map((p) => ({ q: p && Number.isInteger(p.q) ? p.q : -1, labels: p && Array.isArray(p.labels) ? p.labels.slice(0, 8).map((n) => (Number.isInteger(n) ? n : -1)) : [], other: p && typeof p.other === 'string' ? p.other.slice(0, 4000) : '' })) : [] } : null), // 질문 카드의 답: 번호와 직접 입력 글만 보낸다. 값(label)은 main 이 자기가 읽은 요청에서 만든다
  setWsCollapsed: (id, on) => ipcRenderer.invoke('ws:set-collapsed', String(id), on === true),
  // 동의 창 답: 한 번만 쓰는 토큰과 'open'|'cancel' 만. main 이 토큰·보낸 창을 다시 검증한다
  answerChildConsent: (token, answer, squad) => ipcRenderer.invoke('child:answer', String(token).slice(0, 64), answer === 'open' ? 'open' : 'cancel', typeof squad === 'string' ? squad.slice(0, 40) : null), // squad: 고른 팀 slug 또는 null(팀 없이). main 이 설치된 목록과 다시 대조한다
  subPrepare: (parentId) => ipcRenderer.invoke('sub:prepare', String(parentId).slice(0, 64)), // 열기 창에 쓸 팀 목록(main 이 읽는다)
  subPickFolder: (parentId) => ipcRenderer.invoke('sub:pick-folder', String(parentId).slice(0, 64)), // main 이 폴더 선택창을 연다. 돌려받는 것은 표시용 문자열과 토큰뿐(경로는 렌더러에 오지도, 가지도 않는다)
  subOpen: (o) => ipcRenderer.invoke('sub:open', { parent: String(o && o.parent).slice(0, 64), token: String(o && o.token).slice(0, 64), title: String(o && o.title).slice(0, 400), brief: String(o && o.brief).slice(0, 20000), squad: o && typeof o.squad === 'string' ? o.squad.slice(0, 40) : null, notify: !!(o && o.notify) }), // 토큰·제목·내용·팀·알림 여부만. 최종 검증은 main
  onOpenSub: (cb) => { ipcRenderer.on('ui:open-sub', (_e, id) => cb(String(id))); },
  askMaruSort: () => ipcRenderer.invoke('projects:ask-maru-sort'), // 인자 없음: 목록과 문장은 main 이 만든다
  onProjSortAuto: (cb) => { ipcRenderer.on('proj:sort-auto', (_e, r) => cb(r && typeof r === 'object' ? r : {})); },
  onProjSortProgress: (cb) => { ipcRenderer.on('proj:sort-progress', (_e, r) => cb(r && typeof r === 'object' ? r : {})); },
  onProjSorted: (cb) => { ipcRenderer.on('proj:sorted', (_e, r) => cb(r && typeof r === 'object' ? r : {})); },
  requestProjectNew: () => ipcRenderer.invoke('projects:request-new'), // 인자 없음: 문장·작업 공간은 main 이 정한다
  requestSquadCreate: (text) => ipcRenderer.invoke('squads:request-create', typeof text === 'string' ? text.slice(0, 2000) : ''), // 글만 보낸다(작업 공간·경로는 main 이 정한다)
  resumePrevious: (id) => ipcRenderer.invoke('ws:resume-prev', String(id)),
  setResume: (on) => ipcRenderer.invoke('resume:set', on === true),
  // 예약: id·주소·불리언만 싣는다. 검사는 main 이 다시 한다. 링크는 main 이 https 만 바깥 브라우저로 연다
  getSchedules: () => ipcRenderer.invoke('schedules:get'),
  spacesList: () => ipcRenderer.invoke('spaces:list'),
  spaceListsGet: () => ipcRenderer.invoke('spaces:lists-get'),
  spaceListsSet: (lists) => ipcRenderer.invoke('spaces:lists-set', lists),
  spacesRegister: (name, slug) => ipcRenderer.invoke('spaces:register', { name, slug }),
  spacesRename: (slug, name) => ipcRenderer.invoke('spaces:rename', { slug, name }),
  spacesLogout: (slug) => ipcRenderer.invoke('spaces:logout', slug),
  spacesLoginState: (slug) => ipcRenderer.invoke('spaces:login-state', slug),
  spacesLoginCode: (slug, code) => ipcRenderer.invoke('spaces:login-code', { slug, code }),
  spacesLoginOpen: (slug) => ipcRenderer.invoke('spaces:login-open', slug),
  spacesCancel: (slug) => ipcRenderer.invoke('spaces:cancel', slug),
  spacesCheckLogin: (slug) => ipcRenderer.invoke('spaces:check-login', slug),
  spacesMyAccount: () => ipcRenderer.invoke('spaces:my-account'),
  spacesSetLast: (space) => ipcRenderer.invoke('spaces:set-last', space),
  spacesAsked: () => ipcRenderer.invoke('spaces:asked'),
  spacesLoginStart: (slug) => ipcRenderer.invoke('spaces:login-start', String(slug).slice(0, 40)),
  spacesLoginEnd: (slug) => ipcRenderer.invoke('spaces:login-end', String(slug).slice(0, 40)),
  spacesEnsureLead: (space) => ipcRenderer.invoke('spaces:ensure-lead', String(space).slice(0, 60)),
  scheduleDetail: (id) => ipcRenderer.invoke('schedules:detail', String(id).slice(0, 32)),
  scheduleEditGet: (id) => ipcRenderer.invoke('schedules:edit-get', String(id).slice(0, 32)),
  updateSchedule: (id, def) => ipcRenderer.invoke('schedules:update', String(id).slice(0, 32), def),
  deleteSchedule: (id) => ipcRenderer.invoke('schedules:delete', String(id).slice(0, 32)),
  setSchedulesPaused: (on) => ipcRenderer.invoke('schedules:set-paused', on === true),
  setScheduleEnabled: (id, on) => ipcRenderer.invoke('schedules:set-enabled', String(id).slice(0, 32), on === true),
  briefAct: (id, act, index, shown) => ipcRenderer.invoke('schedules:brief-act', String(id).slice(0, 32), act === 'start' ? 'start' : 'dismiss', Number.isInteger(index) ? index : -1, String(shown).slice(0, 1000)), // 예약 id·위치·본 글만: 글과 작업 공간은 main 이 정한다
  setScheduleNotFit: (id, url, on) => ipcRenderer.invoke('schedules:not-fit', String(id).slice(0, 32), String(url).slice(0, 500), on === true),
  openScheduleLink: (id, url) => ipcRenderer.invoke('schedules:open', String(id).slice(0, 32), String(url).slice(0, 500)),
  answerSchedule: (token, answer) => ipcRenderer.invoke('schedules:answer', String(token).slice(0, 64), answer === 'open' ? 'open' : 'cancel'),
  onSchedulesChanged: (cb) => { ipcRenderer.on('schedules:changed', () => cb()); },
  onScheduleNote: (cb) => { ipcRenderer.on('schedules:note', (_e, n) => cb(n && typeof n === 'object' ? n : {})); },
  getAutoCompact: () => ipcRenderer.invoke('autocompact:get'), // 읽기 화면: 자동 압축 토글의 값(없으면 켜짐)
  setAutoCompact: (on) => ipcRenderer.invoke('autocompact:set', on === true), // 읽기 화면: 자동 압축 토글 저장
  setWsPreview: (on) => ipcRenderer.invoke('wspv:set', on === true), // 설정 화면: 작업 공간 목록에 마지막 말 보이기(끄는 일은 main 이 한다)
  setAnyChild: (on) => ipcRenderer.invoke('anychild:set', on === true), // 마루가 여는 하위 세션: 처음 보는 폴더도 확인 없이 열기
  setAutoChild: (on) => ipcRenderer.invoke('autochild:set', on === true), // 마루가 여는 하위 세션: 연 적 있는 폴더는 확인 없이 열기
  setKidAuto: (kind, on) => ipcRenderer.invoke('kidauto:set', kind === 'autoDone' ? 'autoDone' : 'autoWake', on === true), // 하위 세션 보고로 마루 깨우기·자동 완료
  childDirs: (space) => ipcRenderer.invoke('childdirs:list', space === undefined ? undefined : String(space).slice(0, 80)), // 설정 화면의 연 적 있는 폴더 목록 { id, path, at }. space 를 주면 그 칸(main 이 다시 검사한다)
  removeChildDir: (id, space) => ipcRenderer.invoke('childdirs:remove', String(id).slice(0, 64), space === undefined ? undefined : String(space).slice(0, 80)), // main 이 만든 임의 id 로만 뺀다(경로를 보내지 않는다)
  clearChildDirs: (space) => ipcRenderer.invoke('childdirs:clear', space === undefined ? undefined : String(space).slice(0, 80)),
  companyHooksSync: (space) => ipcRenderer.invoke('settings:company-hooks', String(space).slice(0, 80)), // 설정 창 회사 구획의 훅 「설치」: 그 회사 settings.json 다시 쓰기
  forgetChildDir: (id) => ipcRenderer.invoke('child:forget-dir', String(id).slice(0, 64)), // 이 하위 세션의 폴더를 다시 확인하게(폴더는 main 이 그 작업 공간에서 구한다)
  getSettings: (recheckCalendar) => ipcRenderer.invoke('settings:get', recheckCalendar === true),
  openPane: (key) => ipcRenderer.invoke('settings:open-pane', String(key)),
  hooksPreview: () => ipcRenderer.invoke('hooks:preview'),
  hooksInstall: () => ipcRenderer.invoke('hooks:install'),
  updateNotice: () => ipcRenderer.invoke('update:notice'),
  updateCheck: () => ipcRenderer.invoke('update:check'),
  updateDownload: () => ipcRenderer.invoke('update:download'),
  updateInstall: () => ipcRenderer.invoke('update:install'),
  updatePull: () => ipcRenderer.invoke('update:pull'),
  onUpdateProgress: (cb) => { ipcRenderer.on('update:progress', (_e, p) => cb(Number(p) || 0)); },
  // 첫 설정·첫 만남: 경로는 받지 않는다(이름·언어 문자열, 작업 공간 id 만)
  setupGet: () => ipcRenderer.invoke('setup:get'),
  setupPrereqs: (force) => ipcRenderer.invoke('setup:prereqs', force === true),
  setupInstallClt: () => ipcRenderer.invoke('setup:install-clt'),
  setupRun: (kind) => ipcRenderer.invoke('setup:run', String(kind).slice(0, 20)), // 터미널 창 없이 설치·로그인(종류 enum 만)
  meetDone: () => ipcRenderer.invoke('meet:done'),
  connectNotion: () => ipcRenderer.invoke('connect:notion'),
  connectClaudeAiInfo: () => ipcRenderer.invoke('connect:claudeai-info'),
  connectClaudeAiOpen: () => ipcRenderer.invoke('connect:claudeai-open'),
  setupCreateHome: (name, lang) => ipcRenderer.invoke('setup:create-home', { name: String(name).slice(0, 200), lang: String(lang).slice(0, 8) }),
  setupConnectLater: () => ipcRenderer.invoke('setup:connect-later'),
  setupFinish: () => ipcRenderer.invoke('setup:finish'),
  meetGet: () => ipcRenderer.invoke('meet:get'),
  tipsGet: () => ipcRenderer.invoke('tips:get'),
  tipsPick: (facts, blockers) => ipcRenderer.invoke('tips:pick', facts, blockers),
  tipsOk: (id) => ipcRenderer.invoke('tips:ok', id),
  tipsUsed: (id) => ipcRenderer.invoke('tips:used', id),
  tipsTrick: (facts, blockers, opts) => ipcRenderer.invoke('tips:trick', facts, blockers, opts),
  tipsTrickUsed: (id) => ipcRenderer.invoke('tips:trick-used', id),
  tipsTrickLater: (id) => ipcRenderer.invoke('tips:trick-later', id),
  tipsSetOff:(off) => ipcRenderer.invoke('tips:set-off', off),
  // 백업과 되살리기(docs/specs/backup.md): 칸만 보낸다. 폴더와 파일은 main 의 고르기 창에서만 정한다
  backupGet: () => ipcRenderer.invoke('backup:get'),
  backupNow: (space) => ipcRenderer.invoke('backup:now', String(space)),
  backupOff: (space) => ipcRenderer.invoke('backup:off', String(space)),
  backupPick: (space) => ipcRenderer.invoke('backup:pick', String(space)),
  backupShow: (space) => ipcRenderer.invoke('backup:show', String(space)),
  backupRestore: (space) => ipcRenderer.invoke('backup:restore', String(space)),
  // 앱 오류 기록과 진단 파일(docs/specs/diag.md): 글을 거르는 일은 main 이 한다. 저장은 미리 본 글의 번호로만 부른다
  diagErr: (o) => ipcRenderer.send('diag:err', { kind: String(o.kind), name: String(o.name || '').slice(0, 60), message: String(o.message || '').slice(0, 4000), stack: String(o.stack || '').slice(0, 20000), code: String(o.code || '').slice(0, 60) }),
  diagPreview: () => ipcRenderer.invoke('diag:preview'),
  diagSave: (id) => ipcRenderer.invoke('diag:save', Number(id)),
  // 마루 리캡(docs/specs/recap.md): 기간 id, 항목 id, 켠 프로젝트 키와 창을 연 칸(main 이 지금 칸과 비교만 한다)을 보낸다
  recapList: () => ipcRenderer.invoke('recap:list'),
  recapGroups: (id, at) => ipcRenderer.invoke('recap:groups', String(id), String(at)),
  recapStart: (id, on, at) => ipcRenderer.invoke('recap:start', String(id), Array.isArray(on) ? on.slice(0, 500).map((k) => String(k)) : null, String(at)),
  recapCancel: () => ipcRenderer.invoke('recap:cancel'),
  recapGet: (id, at) => ipcRenderer.invoke('recap:get', String(id), String(at)),
  recapEdit: (id, item, ch, at) => ipcRenderer.invoke('recap:edit', String(id), String(item), ch && typeof ch.off === 'boolean' ? { off: ch.off } : { kind: String(ch && ch.kind) }, String(at)),
  recapCta: () => ipcRenderer.invoke('recap:cta'),
  recapHide: (id, at) => ipcRenderer.invoke('recap:hide', String(id), String(at)),
  recapCopy: (text) => ipcRenderer.invoke('recap:copy', String(text).slice(0, 20000)),
  recapSaveImage: (r, id) => ipcRenderer.invoke('recap:save-image', { x: Number(r.x), y: Number(r.y), width: Number(r.width), height: Number(r.height) }, String(id)),
  onRecapState: (cb) => { ipcRenderer.on('recap:state', (_e, s) => cb(s)); },
  meetStart: (id) => ipcRenderer.invoke('meet:start', String(id)),
  meetDismiss: () => ipcRenderer.invoke('meet:dismiss'),
  resetStart: (spaces) => ipcRenderer.invoke('reset:start', Array.isArray(spaces) ? spaces.slice(0, 20).map((s) => String(s).slice(0, 80)) : undefined), // spaces: 초기화할 칸들(main 이 다시 거른다). 없으면 지금 칸
  resetScopes: () => ipcRenderer.invoke('reset:scopes'), // 고를 수 있는 칸 { cur, scopes: [{ space, name }] }
  onReset: (cb) => { ipcRenderer.on('ui:reset', () => cb()); },
  onResetBusy: (cb) => { ipcRenderer.on('ui:reset-busy', (_e, on) => cb(on === true)); },
  onOpenSettings: (cb) => { ipcRenderer.on('ui:open-settings', () => cb()); },
});
