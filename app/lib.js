'use strict';
// @MX:NOTE 순수 함수 모음: 판정, 파싱, 모양 만들기(Electron 의존 없음)
// @MX:SPEC docs/specs/app-shell.md
// 순수 함수 모음(Electron·파일·프로세스 의존 없음). test.js 로 검사한다.
// The code lives in app/lib/. This file collects the parts and exports the same object as before.
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
// Order matters: a part can use only the parts before it.
const P = isNode
  ? Object.assign({},
    require('./lib/base'),
    require('./lib/todos-input'),
    require('./lib/read-display'),
    require('./lib/workspace-data'),
    require('./lib/memory-settings'),
    require('./lib/setup-children'))
  : globalThis.MaruLibParts;
const {
  CHILD_MAX, CHILD_RATE_MAX, CHILD_RATE_MS, CHILD_DAY_MAX, REQ_MAX_BYTES, REQ_STALE_MS, REQ_NAME_RE, cleanPromptText, validAbsDir, childMacMessage, childMac,
  childMacOk, maruEligible, requesterOf, parseChildRequest, budgetOk, recordLaunch, validateBudget, readBudgetFile, saveBudgetFile, APPROVED_MAX,
  validateApproved, readApprovedFile, saveApprovedFile, approvedFind, approvedHas, approvedAdd, approvedRemove, CFG_UNREADABLE, dirStamp, isMaruRootTree,
  childConsentNeeded, autoOpenSquad, decideChildRequest, childLaunchCheck, parentUsable, childWindowReady, expandParent, consentAnswer, consentView,
  consentChoice, squadChoices, cleanSquadAsk, SQUAD_ASK_MAX, childReasonKey, childReasonCode, reqDirOk, takeChildRequests, purgeChildRequests, macSeen,
  rememberMac, noticeOk, logGate, CHILD_HEADER, PROMPT_FILE_MAX, childPromptText, CHILD_HEADER_USER, parseSubOpen, subDraftAdd, subDraftCheck, subDraftUse,
  subLimitCheck, subNoticeLine, cleanNoticePart, SUB_TITLE_MAX, SUB_BRIEF_MAX, SUB_DRAFT_MS, SUB_DRAFT_MAX, promptHandoff, childBriefPlan, briefAtSpawn,
  isMaruRootDir, writeChildPromptFile, cleanStalePromptFiles, childEnvVars, ptyEnv, hierarchyOrder, reorderWs, validWsId, validStableId, validRecCwd,
  WS_COLLAPSED_MAX, MANAGED_MARKER, SYNC_MARKER, FIRST_MEETING_TEXT, cmpVersion, readPayloadVersion, readSyncing, homeStatus, cleanStaleTmp, appendSyncLog,
  firstMeetingPaste, parseOnboarded, firstMeetingGate, probeMemoryDir, deriveSetupState, mergeProfile, safeManifestPath, parseMarker, readMarker, scanPayload,
  syncPayload, syncClaudeMd, managedAction, defaultSetupState, validateSetupState, parseSetupState, loadSetupState, saveSetupState, setupStage,
  setupUnfinished, claudeUpAfter, PREREQ_IDS, childPath, findInPath, modelPrereqs, prereqsReady, claudeCandidates, nvmVersionDirs, parseClaudeProbe,
  CLAUDE_PROBE_CMD, setupCommand, buildSetupScript, SETUP_KINDS, SETUP_INSTALL_CMD, firstMeetingBanner, INBOX_NOTIF_MAX, PROPOSAL_FILE_MAX, PROPOSAL_TOTAL_MAX,
  PROPOSAL_FILES_MAX, logAtMs, plausibleLogAt, fmtLogAt, seenToStore, PROPOSAL_LIST_MAX, INBOX_SEEN_MAX_BYTES, validProposalSlug, cleanDisplay,
  cleanProposalText, proposalMeta, scanProposalDir, listProposals, proposalDetail, trashProposalDir, skillRequestText, parseSquadCheck, summarizeSquadCheck,
  validateInboxSeen, parseInboxSeen, readInboxSeenFile, saveInboxSeen, markUnseen, newestAt, relativeAgo, MEMORIES_PER_LEVEL, QUEST_MAX_CHARS,
  SUGGESTIONS_MAX_BYTES, LOG_TAIL_BYTES, BRIEFING_MAX, readSlashFocus, DROP_MAX, DROP_PATH_MAX, validDropPath, shellQuote, buildDropPaste, buildDropText,
  buildDropMessage, readDropWhy, readDropCan, readDropRate, readDropGate, READ_DROP_RATE_MAX, READ_DROP_RATE_MS, readDropPlan, readDropInsert, dropNoticeKey,
  isLineNavKey, isBufNavKey, isPromptBorder, promptEdgeRows, bufNavSeq, isStepKey, stepTarget, isFoldKey, foldTarget, arrowInput, validModelId, shortModelName,
  validTranscriptPath, pathInside, parseTranscriptModel, parseAgentFile, buildAgentParty, isDevAgentName, summarizeSubs, MERMAID_CODE_MAX, MERMAID_PER_ANSWER,
  MERMAID_TIMEOUT_MS, MERMAID_W_MAX, MERMAID_H_MAX, MERMAID_COLOR_KEYS, mermaidDrawVerdict, mermaidReply, mermaidOpenMsg, mermaidColors, mermaidReadyMsg,
  mermaidCodeHash, mermaidBoxKey, mermaidFrameKey, MERMAID_FRAME_CSP, isUnderMaruRootById, validSubFileName, parseSubType, PARTY_MAX, hasBadChars,
  isSafeQuestStart, parseAgentState, parseAgentRecord, effectiveAgent, escInterrupted, refineAgentAt, ESC_IDLE_MS, isSessionId, resolveRoot, keyToSeq,
  isNewlineKey, isShiftEnter, imeCanReset, isClaudeUi, levelInfo, parseSuggestions, cleanQuestText, parseTodos, todosFromSuggestions, resolveTodos, todoKey,
  todoStarred, matchTodo, fillNoticeKey, sanitizeHostEnv, bgCount, showSubs, agentStatusText, TODO_MAX, isShellProcessName, isUserInput, bpStep, fillStep,
  retryCheck, sessionUuidOf, workspacesToSave, workspacesJson, decideRestore, pickAliveAt, startupMode, resumeFailureDecision, noteVisible, shouldDropPrev,
  resumeSessionsOn, RESTORE_ALIVE_SLACK_MS, OTHER_INSTANCE_MS, RESUME_FAIL_MS, RESUME_RECENT_MS, RETRY_TTL_MS, READY_QUIET_MS, TODO_SRC_MAX_BYTES,
  TODO_SRC_MAX_LINES, TODO_SRC_TTL_SEC, TODO_SRC_CWD_MAX, TODO_RESUME_STALE_SEC, validSessionUuid, validSrcCwd, parseTodoSrc, readTodoSrcFile, findTodoSrc,
  todoSrcHint, transcriptFileFor, transcriptSessionId, decideTodoOpen, openNoticeKey, readEnded, endedResumeVerdict, claudeSeenStep, restartTicketOk,
  RESTART_TICKET_MS, endedResumeRecent, ENDED_RESUME_SLACK_MS, validSkillName, mergeSkillNames, PAST_FILE_MAX, PAST_LIST_MAX, PAST_TITLE_MAX, pastRecOk,
  pastParse, pastPut, pastJson, readPastFile, savePastFile, pastMerge, pastRowView, pastAgo, pastNoticeKey, pastSkipRecent, PAST_MAX_BYTES, PAST_SCAN_MAX,
  PAST_PEEK_BYTES, pastTitleFromChunk, READ_OPEN_EXTS, READ_OPEN_MAX, READ_OPEN_TOKENS_MAX, readOpenExt, readPathCand, readPathPieces, readOpenTokPut,
  readOpenVerdict, validOpenToken, readOpenFailKey, parseBattery, parseDiskFree, parseUsage, usageView, usageLevel, fmtUsageReset, fmtUsageAge,
  USAGE_MAX_BYTES, parseLogEvents, mergeBriefing, rcScan, draftStep, rcView, clearPrevSid, prevSidDrop, wsRevealVerdict, readStopBtnShow, readWaitBtnShow,
  readModelLabel, wsRevealFailKey, rcCanSend, rcCanSendConfirmed, rcResendVerdict, rcOnFailed, RC_FAIL_MAX_MS, readTouchedKey, READ_TOUCH_SRCS, rcMarkerOk,
  RC_PENDING_MS, RC_MARKER_MS, RC_TAIL_MAX, readRegular, cleanName, welcomeView, confettiInit, confettiStep, confettiDone, confettiAlpha, fanfareNotes,
  welcomeDog, CONFETTI_N, CONFETTI_MS, defaultLang, validateProfile, parseProfile, loadProfile, saveProfile, NAME_MAX_CHARS, HOOK_EVENTS, HOOK_SCRIPTS,
  hookStatus, parseAuthStatus, cleanBlock, parseInstallSections, sanitizeUpdate, cleanVersion, updCtaView, updKeepAvailable, SETTINGS_PANES, settingsPaneUrl,
  projectSlug, CAL_SCRIPT, parseCalendarOutput, calMonthScript, calMonthDateSetup, parseCalendarMonth, calDayScript, calDayDateSetup, parseCalendarDay,
  calNotes, CAL_HELPER_FIRST_MS, CAL_HELPER_MS, CAL_OSA_MS, calHelperArgs, calHelperExit, calStatusWord, calChooseReader, calDayJobStale, calDayVictim,
  calDayAfterFail, CAL_DAY_FRESH_MS, DIARY_FILE_MAX_BYTES, DIARY_FILES_MAX, DIARY_TITLE_MAX, DIARY_BODY_MAX, parseDiaryText, readDiaries, parseYm, shiftYm,
  shiftDay, monthLayout, buildMonthSummary, buildDayGroups, SQUADS_MAX, SQUAD_MEMBERS_MAX, SQUAD_NAME_MAX, SQUAD_DESC_MAX, SQUAD_META_MAX_BYTES,
  parseSquadMeta, squadView, teamChip, matchSubs, squadOpen, claudeLaunchCommand, TODO_DONE_MAX, TODO_DONE_MAX_BYTES, fitTodoDone, todoMarkKey,
  TODO_DONE_KEEP_SEC, TODO_DONE_HIDE_SEC, titleKey, todoTitleRecordable, validTodoDoneEntry, makeTodoDone, todoMarkable, formatTodoDone, parseTodoDone,
  pruneTodoDone, addTodoDone, removeTodoDone, filterTodos, readTodoDoneFile, saveTodoDone, projectOpenTodos, confirmClose, confirmRestart, closeRequestAction,
  lookupWs, ringFrameInterval, readWorkspacesFile, backupCorruptFile, WS_MAX, WS_TITLE_MAX, WS_STATES, workspaceTitle, managedWsTitle, cleanWsTitle,
  uniqueTitle, normalizeWorkspaces, parseWorkspaces, loadWorkspaces, saveWorkspaces, workspaceDirOk, newSessionId, shortenPath, LOGO, logoShapesSvg, RING,
  ringInit, stepRing, ringView, DOG_SUB, DOG_RUN_N, DOG_SIT_N, DOG_SLEEP_N, DOG_PANT_MS, DOG_BREATH_MS, dogBreed, dogPose, traySummary, trayTitle,
  trayTodoTitles, trayMenuModel, trayIconPath, trayFrame, trayAnimates, TRAY_RUN_N, TRAY_RUN_MS, TRAY_FRAME_NAMES, splitProjectField, projectKey, isProjectKey,
  neutralizeBody, looksSecret, cleanProjectTitle, parseProjectRegistry, parseJournalText, readJournalEntries, validateProjectState, projectStateFits,
  parseProjectState, readProjectStateFile, saveProjectState, projectRoot, daysBetween, buildProjects, groupProjects, canMerge, stateWithStatus, stateWithTitle,
  stateWithMerge, PROJ_UI_MAX_BYTES, PROJ_UI_MAX_TAGS, PROJ_UI_MAX_PER_TAG, GOTO_MAX, defaultProjectUi, validateProjectUi, parseProjectUi, readProjectUiFile,
  projectUiFits, pruneProjectUi, saveProjectUi, applyOrder, applyProjectUi, moveInOrder, visibleProjectKeys, numberTargets, parseMemoryMeta, relatedMemories,
  readMemoryMetas, buildProjectDetail, GRAPH_WHEEL_SCROLL, GRAPH_WHEEL_PINCH, GRAPH_WHEEL_MAX_STEP, graphWheelFactor, MEMV_FILES_MAX, MEMV_FILE_MAX_BYTES,
  MEMV_TOTAL_MAX_BYTES, MEMV_TYPES, MEMV_TAG_EDGE_MEMBERS_MAX, MEMV_EDGES_MAX, parseMemoryFile, MEM_TOAST_MAX, MEM_TOAST_TRIES, MEM_TOAST_MS,
  MEM_TOAST_POLL_MS, MEM_UPD_NEAR_MS, MEM_UPD_FRESH_MS, memUpdVerdict, memNewNames, memFileNames, memToastView, buildMemoryModel, readMemoryFiles,
  buildMemoryGraph, simulateGraph, fitGraph, layoutGraph, graphDrift, graphStep, graphSettle, graphLabelCount, graphLabelOrder, GRAPH_LABEL_ALL_MAX,
  graphLabelOpacity, graphEaseView, GRAPH_DRIFT_AMP, GRAPH_DT_MAX_MS, filterMemories, memorySearchText, memoryDisplay, MEMV_CACHE_TTL_MS, MEMV_DIR_SCAN_MAX,
  MEM_FILE_RE, MEM_LINE_MAX, PROJ_TITLE_MAX, PROJ_LOG_MAX, PROJ_MEM_MAX, PROJ_REG_MAX_BYTES, PROJ_STATE_MAX_BYTES, PROJ_STATE_MAX_ENTRIES, CHECK_DAYS,
  validDay, ttlCache, READ_SEND_MAX, wsPreviewOn, readPasteJoin, SUB_TYPE_RE, BAD_CHARS_G, readPasteNorm, talkLine, cpLen, hasOwn, writeJsonAtomic,
} = P;
// 화면에 보이는 작업 공간 id(⌘숫자 대상). 접힌 부모(고정 id)의 자식은 숨긴다(활성인 자식은 보인다). ordered = hierarchyOrder 결과
function visibleWsIds(ordered, collapsedIds, activeId) {
  const closed = new Set(Array.isArray(collapsedIds) ? collapsedIds : []);
  let cur = null; const out = [];
  for (const x of Array.isArray(ordered) ? ordered : []) {
    if (x.depth === 0) { cur = x.id; out.push(x.id); continue; }
    if (closed.has(cur) && x.id !== activeId) continue;
    out.push(x.id);
  }
  return out;
}

// ---- 상태 표시 ----
// 저장소(훅이 도는 곳) 밖 폴더의 작업 공간은 상태 훅이 없다: 바쁨도 입력 대기도 아닌 '알 수 없음'. 단, 읽지 않은 보고가 있고 그 뒤로 pty 출력이 거의 없으면(turnEnded) 턴이 끝났음이 증명된다
const REPORT_PROOF_SLACK_MS = 5000;
function stateDisplay({ state, hasTerm, outsideRoot, reportedAt, lastOutputAt }) {
  if (state !== 'none' || hasTerm !== true || outsideRoot !== true) return state;
  if (Number.isFinite(reportedAt) && reportedAt > 0 && !(Number.isFinite(lastOutputAt) && lastOutputAt > reportedAt + REPORT_PROOF_SLACK_MS)) return 'turnEnded';
  return 'unknown';
}
// 안 읽은 답변 표시: 표시 상태가 busy→idle/waiting/turnEnded(또는 unknown→turnEnded)로 바뀌었을 때, 사용자가 보고 있지 않으면 켠다. 보고 있으면(활성 작업 공간 + 창 포커스) 끈다. 시작·복원(prev 없음)·none/pending→idle·exited 는 켜지 않는다
function unreadNext({ prev, next, unread, looking }) {
  if (looking === true) return false;
  if (next === 'busy') return false; // 다시 작업 중이면 아직 끝난 답변이 아니다(조용한 구간을 대기로 잘못 본 표시를 거둔다). 진짜로 끝나면 다시 표시된다
  if (unread === true) return true;
  if (prev === 'busy') return next === 'idle' || next === 'waiting' || next === 'turnEnded';
  return prev === 'unknown' && next === 'turnEnded';
}
// 훅 기록의 cwd 가 작업 공간을 연 폴더와 다르면 그 폴더 이름(마지막 조각), 아니면 null. 다른 출처로 짐작하지 않는다
function currentLocation({ recCwd, cwd, cwdReal }) {
  if (!validRecCwd(recCwd)) return null;
  const norm = (p) => (typeof p === 'string' && p.length > 1 ? p.replace(/\/+$/, '') : p);
  const c = norm(recCwd);
  if (c === norm(cwd) || c === norm(cwdReal)) return null;
  const base = c.split('/').filter(Boolean).pop();
  return base ? [...base].slice(0, 40).join('') : null;
}
// 하위 세션 줄 아래에 보일 실행 중 서브에이전트 이름(상태가 알려졌을 때만; summarizeSubs 결과 [{type,count}] 에서 최대 3개)
function childSubNames(subs) {
  return (Array.isArray(subs) ? subs : []).filter((s) => s && typeof s.type === 'string' && SUB_TYPE_RE.test(s.type)).slice(0, 3).map((s) => s.type);
}

// ---- 보고(스크립트가 쓰는 <ROOT>/data/state/app/reports/<마루 작업 공간 고정 id>/<epoch-ms>-<자식 고정 id>.json): 표시만 한다 ----
const REPORT_MAX_BYTES = 8192; const REPORT_TEXT_MAX = 2000; const REPORT_FILES_MAX = 50; const REPORT_SCAN_MAX = 200; const REPORT_FUTURE_MS = 60 * 1000; const REPORT_FLASH_GAP_MS = 60 * 1000;
const REPORT_NAME_RE = /^(\d{13})-([A-Za-z0-9_-]{4,64})\.json$/;
const REPORT_KEYS = ['v', 'from', 'project', 'cwd_name', 'at', 'bg', 'text'];
// text 가 비어 있어도 유효하다(= "턴이 끝났다" 표지). nowMs 가 있으면 at 이 now+60초보다 미래인 보고는 버린다
function parseReport(text, nowMs) { // -> { from, project, cwdName, at, bg, text } | null
  if (typeof text !== 'string' || text.length > REPORT_MAX_BYTES) return null;
  let o; try { o = JSON.parse(text); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o) || Object.keys(o).some((k) => !REPORT_KEYS.includes(k))) return null;
  if (o.v !== 1 || !validStableId(o.from) || typeof o.text !== 'string' || !Number.isSafeInteger(o.at) || o.at < 1e12 || o.at > 1e14) return null;
  if (Number.isFinite(nowMs) && o.at > nowMs + REPORT_FUTURE_MS) return null;
  const body = [...cleanPromptText(o.text)].slice(0, REPORT_TEXT_MAX).join('');
  const project = hasOwn(o, 'project') && isProjectKey(o.project) ? o.project : null;
  const cwdName = hasOwn(o, 'cwd_name') && typeof o.cwd_name === 'string' && o.cwd_name && cpLen(o.cwd_name) <= 80 && !hasBadChars(o.cwd_name) ? o.cwd_name : null;
  const bg = hasOwn(o, 'bg') ? (o.bg === true ? 1 : Number.isInteger(o.bg) && o.bg >= 0 && o.bg <= 99 ? o.bg : 0) : 0;
  return { from: o.from, project, cwdName, at: o.at, bg, text: body };
}
// 보고 폴더 읽기(읽기 전용, 비동기): 진짜 폴더·내 소유·group/other 쓰기 없음, 파일은 일반 파일·내 소유·8KB 이하·이름 규칙. 이름 200개까지만 훑고 최신순 50개. fsp = fs.promises 와 같은 API
async function readReportsDir({ dir, fsp, uid, nowMs }) {
  const path = require('path'); const fsc = require('fs').constants;
  try { const st = await fsp.lstat(dir); if (!st.isDirectory() || st.isSymbolicLink() || st.uid !== uid || (st.mode & 0o022) !== 0) return []; } catch { return []; }
  let names = []; try { names = await fsp.readdir(dir); } catch { return []; }
  const out = [];
  for (const name of names.filter((n) => REPORT_NAME_RE.test(n)).sort().reverse().slice(0, REPORT_SCAN_MAX)) {
    if (out.length >= REPORT_FILES_MAX) break;
    let fh = null;
    try {
      const f = path.join(dir, name); const ls = await fsp.lstat(f);
      if (!ls.isFile() || ls.uid !== uid || ls.size > REPORT_MAX_BYTES) continue;
      fh = await fsp.open(f, fsc.O_RDONLY | fsc.O_NOFOLLOW | fsc.O_NONBLOCK);
      const st = await fh.stat();
      if (!st.isFile() || st.size > REPORT_MAX_BYTES) continue;
      const buf = Buffer.alloc(st.size); const { bytesRead } = await fh.read(buf, 0, st.size, 0);
      const rep = parseReport(buf.toString('utf8', 0, bytesRead), nowMs);
      if (rep) out.push(rep);
    } catch { /* 건너뜀 */ } finally { if (fh) try { await fh.close(); } catch { /* 무시 */ } }
  }
  return out.sort((a, b) => b.at - a.at);
}
// reports: parseReport 결과 배열, kids: [{ id(고정 작업 공간 id; 보고의 from 과 같다), title, project }]
// -> { count(알려진 하위 세션의 보고만), items: [{ at, title|null, project, text, bg, known }], lastAt: { <하위 세션 id>: 시각 } }. 모르는 보낸이는 목록에는 보이지만 세지 않는다
function summarizeReports(reports, kids) {
  const byId = new Map((Array.isArray(kids) ? kids : []).filter((k) => k && validStableId(k.id)).map((k) => [k.id, k]));
  const items = []; const lastAt = {}; let known = 0;
  for (const r of Array.isArray(reports) ? reports : []) {
    const k = byId.get(r.from) || null;
    items.push({ at: r.at, title: k ? k.title : null, project: k ? k.project || null : null, text: r.text, bg: r.bg, known: !!k });
    if (k) { known++; if (!(lastAt[k.id] >= r.at)) lastAt[k.id] = r.at; }
  }
  return { count: Math.min(known, 99), items: items.slice(0, REPORT_FILES_MAX), lastAt };
}
// 0 -> 1 이상으로 바뀌었고 마루 작업 공간이 활성이 아닐 때만, 같은 작업 공간에서 60초에 한 번까지
function reportFlash({ prev, next, active, lastFlashAt, nowMs }) {
  if (!(Number.isInteger(prev) && Number.isInteger(next) && prev === 0 && next > 0 && active !== true)) return false;
  return !(Number.isFinite(lastFlashAt) && Number.isFinite(nowMs) && nowMs - lastFlashAt < REPORT_FLASH_GAP_MS);
}
// 한 줄 기록(개인 정보 없이: 이유 코드와 파일 이름뿐)
function childLogLine(kind, reason, name) { return String(kind).replace(/[^a-z-]/g, '').slice(0, 12) + ' ' + String(reason).replace(/[^a-z-]/g, '').slice(0, 20) + ' ' + (typeof name === 'string' && REQ_NAME_RE.test(name) ? name : '-'); }

// ---- 좌우 패널 너비(끌어서 조절) ----
// 기본값은 style.css 의 .left / .right-col flex-basis 와 같아야 한다. 가운데 열은 최소 PANEL_CENTER_MIN 이 남아야 한다.
const PANEL_DEFAULT = { left: 220, right: 340 };
const PANEL_RANGE = { left: [180, 480], right: [260, 560] };
const PANEL_CENTER_MIN = 420;
const PANEL_PAD = 16; // .cols 의 좌우 안쪽 여백과 열 사이 간격(각 16px): 가운데 = 창 - 여백 2개 - 간격 2개 - 왼쪽 - 오른쪽
const PANEL_NARROW_MAX = 1100; // 이하에서는 CSS 가 왼쪽을 PANEL_LEFT_NARROW 로 고정한다
const PANEL_LEFT_NARROW = 150;
const PANEL_STORE_KEY = 'maru.cols.v1';
const panelNum = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : d);
const panelVw = (vw) => (typeof vw === 'number' && Number.isFinite(vw) && vw > 0 ? vw : null);
// side 쪽 패널이 가질 수 있는 [min, max]. other 는 반대쪽의 지금 너비(숫자가 아니면 기본값). 창 너비가 없으면 고정 범위만. 최소값이 항상 이긴다.
function panelRange(side, other, viewportWidth) {
  const s = side === 'left' ? 'left' : 'right'; const o = s === 'left' ? 'right' : 'left';
  const [min, max] = PANEL_RANGE[s];
  const vw = panelVw(viewportWidth);
  if (vw === null) return { min, max };
  let otherEff = panelNum(other, PANEL_DEFAULT[o]);
  if (vw <= PANEL_NARROW_MAX) { if (s === 'left') return { min, max }; otherEff = PANEL_LEFT_NARROW; } // 좁은 배치의 왼쪽은 CSS 가 150px 로 고정(여기서는 저장값만 범위 안으로)
  const room = vw - 4 * PANEL_PAD - PANEL_CENTER_MIN - otherEff;
  return { min, max: Math.max(min, Math.min(max, room)) };
}
// 저장·입력값 -> 화면에 적용할 너비. 잘못된 값(NaN·문자열 등)은 기본값. 저장값 자체는 바꾸지 않는다(호출한 쪽이 보관).
function clampPanelWidths(w, viewportWidth) {
  const src = w && typeof w === 'object' ? w : {};
  const cl = (v, r) => Math.max(r.min, Math.min(r.max, v));
  const l0 = cl(panelNum(src.left, PANEL_DEFAULT.left), { min: PANEL_RANGE.left[0], max: PANEL_RANGE.left[1] }); const r0 = cl(panelNum(src.right, PANEL_DEFAULT.right), { min: PANEL_RANGE.right[0], max: PANEL_RANGE.right[1] });
  const right = cl(r0, panelRange('right', l0, viewportWidth));
  const left = cl(l0, panelRange('left', right, viewportWidth));
  return { left, right };
}
// 저장된 JSON 문자열 -> {left,right} 또는 null(없음·깨짐·두 값 모두 숫자 아님)
function parsePanelWidths(text) {
  let o = null; try { o = JSON.parse(text); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  if (!(typeof o.left === 'number' && Number.isFinite(o.left)) && !(typeof o.right === 'number' && Number.isFinite(o.right))) return null;
  return { left: panelNum(o.left, PANEL_DEFAULT.left), right: panelNum(o.right, PANEL_DEFAULT.right) };
}
// 개발용 환경변수 MARU_APP_COLS="왼쪽,오른쪽"(정수 둘) -> {left,right} 또는 null
function parseColsEnv(s) {
  const m = /^\s*(\d{1,4})\s*,\s*(\d{1,4})\s*$/.exec(typeof s === 'string' ? s : '');
  return m ? { left: Number(m[1]), right: Number(m[2]) } : null;
}
// 키보드 조절: 손잡이가 움직이는 방향 기준(왼쪽 손잡이 → 는 왼쪽을 넓히고, 오른쪽 손잡이 ← 는 오른쪽을 넓힌다). 반환: 'default' | 'min' | 'max' | 변화량(px) | null
function panelKeyDelta(side, key, shift) {
  if (key === 'Enter') return 'default';
  if (key === 'Home') return 'min';
  if (key === 'End') return 'max';
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null;
  const step = shift ? 64 : 16; const toRight = key === 'ArrowRight';
  return side === 'left' ? (toRight ? step : -step) : (toRight ? -step : step);
}

// ---- 읽기 화면 배치·표 정렬·작업 공간별 상태 ----
const READ_TERM_DEFAULT = 420; // 읽기 화면을 켰을 때 터미널 기본 폭
const READ_TERM_MIN = 320;
const READ_MAIN_MIN = 360; // 읽기 영역이 항상 남겨야 할 폭
const READ_STORE_KEY = 'maru.read.v1';
const READ_STORE_MAX = 100; // 저장하는 작업 공간 수 상한
// 좁은 창(읽기 영역만 보이고 터미널은 띠로 접힌다). 창 너비를 모르면 좁지 않다고 본다
function readIsNarrow(viewportWidth) { const v = panelVw(viewportWidth); return v !== null && v <= PANEL_NARROW_MAX; }
// 터미널이 가질 수 있는 가장 큰 폭: 창 - 여백 2개 - 간격 2개(왼쪽|읽기|터미널) - 왼쪽 열 - 읽기 영역 최소 폭. 최소값이 항상 이긴다
function readTermMax(viewportWidth, leftWidth) {
  const v = panelVw(viewportWidth); if (v === null) return READ_TERM_MIN;
  const left = readIsNarrow(v) ? PANEL_LEFT_NARROW : panelNum(leftWidth, PANEL_DEFAULT.left);
  return Math.max(READ_TERM_MIN, v - 4 * PANEL_PAD - left - READ_MAIN_MIN);
}
// 읽기 화면의 「끝 따라가기」: 작업 공간에 들어온 뒤 사용자가 위로 올리기 전까지는 높이가 늦게 늘어도(그림·mermaid 프레임·늦게 온 항목) 맨 아래를 다시 맞춘다.
// scroll 이벤트마다 부른다. prev = 마지막으로 기억한 자리, now = 지금 자리. 둘 다 { top: scrollTop, h: scrollHeight, ch: clientHeight }.
//   'keep'    맨 아래다(남은 거리 1px 이하). 자리를 새로 기억한다. 보이는 높이가 커져 scrollTop 이 줄어든 경우도 여기다.
//   'release' 자리가 기억한 곳보다 1px 넘게 올라갔고 전체 높이가 줄지 않았다: 사용자가 올렸다. 따라가기를 푼다.
//   'hold'    1px 이하로 올라갔다: 아직 모른다. 기억한 자리를 바꾸지 않는다(천천히 올리면 쌓여서 'release' 가 된다).
//   'pin'     올라가지 않았는데 맨 아래가 아니다(높이가 늘었다): 맨 아래로 다시 맞춘다.
// 값을 모르면 'keep'(풀지도 맞추지도 않는다).
function readTailStep(prev, now) {
  const ok = (o) => !!o && Number.isFinite(o.top) && Number.isFinite(o.h) && Number.isFinite(o.ch);
  if (!ok(now)) return 'keep';
  if (now.h - now.top - now.ch <= 1) return 'keep';
  if (!ok(prev)) return 'pin';
  if (now.top < prev.top - 1 && now.h >= prev.h) return 'release';
  if (now.top < prev.top && now.h >= prev.h) return 'hold';
  return 'pin';
}
// 터미널이 접혔을 때(자리를 차지하지 않는다) 오른쪽 카드 열을 같이 보일 수 있나: 창 - 여백 2개 - 간격 2개 - 왼쪽 열 - 오른쪽 열 이 읽기 영역 최소 폭 이상이어야 한다
// 오른쪽 열 폭은 화면에 적용된 값(clampPanelWidths 의 right)을 받는다. 창 너비를 모르면 보이지 않는다
function readSideShown(viewportWidth, leftWidth, rightWidth) {
  const v = panelVw(viewportWidth); if (v === null) return false;
  const left = readIsNarrow(v) ? PANEL_LEFT_NARROW : panelNum(leftWidth, PANEL_DEFAULT.left);
  const right = panelNum(rightWidth, PANEL_DEFAULT.right);
  return v - 4 * PANEL_PAD - left - right >= READ_MAIN_MIN;
}
// 읽기 화면 머리의 「터미널 열기」 단추에 주황 점을 달 때: 터미널이 접혀 있고, 터미널 쪽에 답할 것이 있다(답 대기이거나 접힌 터미널에 확인 창이 있을 수 있는 안내)
function readTermWait(folded, wait, stripAlert) { return folded === true && (wait === true || stripAlert === true); }
// 원하는 폭(숫자가 아니면 기본값) -> 화면에 적용할 폭
function readTermWidth(want, viewportWidth, leftWidth) {
  return Math.max(READ_TERM_MIN, Math.min(readTermMax(viewportWidth, leftWidth), panelNum(want, READ_TERM_DEFAULT)));
}
// 표 칸 글이 숫자 모양인가: 부호, 쉼표 묶음 또는 연속 숫자, 소수점, 끝의 % 만. 단위 글자가 붙으면 아니다
// 앞자리 0 이 둘 이상인 값('00012')은 코드·식별자일 수 있어 숫자로 보지 않는다. '0'·'-0'·'0.5' 는 숫자다
function readIsNumText(s) { if (typeof s !== 'string') return false; const t = s.trim(); return /^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?%?$/.test(t) && !/^[+-]?0{2,}/.test(t); }
// 열 정렬 목록. align 이 있으면 그대로, 없으면 본문 칸이 모두 숫자 모양(빈 칸은 건너뜀, 숫자 칸이 하나 이상)일 때 'right', 아니면 null
function readTableAligns(table) {
  const t = table && typeof table === 'object' ? table : {};
  const head = Array.isArray(t.head) ? t.head : []; const rows = Array.isArray(t.rows) ? t.rows : []; const al = Array.isArray(t.align) ? t.align : [];
  const txt = (cell) => (Array.isArray(cell) ? cell.map((p) => (p && typeof p.v === 'string' ? p.v : '')).join('') : '');
  const out = [];
  for (let k = 0; k < head.length; k++) {
    if (al[k] === 'left' || al[k] === 'right' || al[k] === 'center') { out.push(al[k]); continue; }
    let nums = 0; let other = 0;
    for (const r of rows) { const s = txt(Array.isArray(r) ? r[k] : null).trim(); if (s === '') continue; if (readIsNumText(s)) nums++; else other++; }
    out.push(nums > 0 && other === 0 ? 'right' : null);
  }
  return out;
}
// 저장 글 -> { <작업 공간 id>: { on, w, rail } }. 깨진 값은 버린다(id 는 64자 이하 문자열, 최대 READ_STORE_MAX 개)
function readParseStore(text) {
  let o = null; try { o = JSON.parse(text); } catch { return {}; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
  const out = {}; let n = 0;
  for (const id of Object.keys(o)) {
    if (n >= READ_STORE_MAX) break;
    const v = o[id]; if (!id || id.length > 64 || id === '__proto__' || !v || typeof v !== 'object' || Array.isArray(v)) continue;
    out[id] = { on: v.on === true, w: panelNum(v.w, READ_TERM_DEFAULT), rail: v.rail === true }; n++;
  }
  return out;
}
// 저장된 상태가 없는 작업 공간의 기본값: 읽기 화면이 켜져 있고 터미널은 접힌 띠다. 저장된 상태가 있으면 그것을 따른다
function readDefault() { return { on: true, w: READ_TERM_DEFAULT, rail: true }; }
// 앱을 켤 때의 배치: 저장값에서 터미널 폭만 잇고, 읽기 화면 켜짐과 터미널 접힘은 언제나 기본값(둘 다 켜짐)으로 시작한다. 실행 중에 바꾼 배치는 그 실행 동안만 유지된다
function readStoreStart(store) {
  const out = {}; const base = store && typeof store === 'object' && !Array.isArray(store) ? store : {};
  for (const id of Object.keys(base)) { const v = base[id]; if (!v || typeof v !== 'object') continue; out[id] = { ...readDefault(), w: panelNum(v.w, READ_TERM_DEFAULT) }; }
  return out;
}
// store 에 id 의 상태 일부를 바꾼 새 객체. 상한을 넘으면 앞쪽(오래된) 것부터 뺀다
function readStoreSet(store, id, patch) {
  const base = store && typeof store === 'object' ? store : {}; const cur = base[id] || readDefault(); const p = patch && typeof patch === 'object' ? patch : {};
  const next = { on: p.on === undefined ? cur.on === true : p.on === true, w: p.w === undefined ? panelNum(cur.w, READ_TERM_DEFAULT) : panelNum(p.w, READ_TERM_DEFAULT), rail: p.rail === undefined ? cur.rail === true : p.rail === true };
  const out = {}; for (const k of Object.keys(base)) if (k !== id) out[k] = base[k];
  out[id] = next;
  const keys = Object.keys(out); for (let i = 0; i < keys.length - READ_STORE_MAX; i++) delete out[keys[i]];
  return out;
}

// ---- 읽기 화면 입력창: 보낼 글 정리와 보내도 되는지 판정(순수 함수). main 이 렌더러의 판단을 믿지 않고 다시 검사한다 ----
const READ_LINE_SEP = new RegExp('[\\u2028\\u2029]', 'g'); // 줄 구분 문자(\n 으로 바꾼다)
const READ_KEEP = [String.fromCodePoint(0x200C), String.fromCodePoint(0x200D), String.fromCodePoint(0xFE0F)]; // ZWNJ·ZWJ·변형 선택자 FE0F: 지우지 않는다
const READ_INVISIBLE_ONLY = new RegExp('^[\\s\\u200C\\u200D\\uFE0F]*$');
// 글 -> { ok:true, text } | { ok:false, reason:'invalid'|'empty'|'toolong' }. \r\n·\r 은 \n, 탭은 공백 하나, \n 만 남기고 ESC 를 포함한 제어 문자와 BAD_CHARS 계열은 지운다.
// ESC 가 지워지므로 글 안의 붙여넣기 끝 표시(ESC[201~)는 힘을 잃는다(남는 "[201~" 는 그냥 글자다). 앞뒤 공백·빈 줄은 자른다.
// U+2028·U+2029 는 \n 으로 바꾸고, ZWJ(U+200D)·ZWNJ(U+200C)·변형 선택자 U+FE0F 는 남긴다. 나머지(C0·C1·DEL·양방향 덮어쓰기·짝 없는 서로게이트 등)는 지운다
// @MX:ANCHOR [read-clean-send] 보낼 글을 정리하고 16000자 한도를 본다
// @MX:SPEC docs/specs/reading-view.md
function readCleanSend(s) {
  if (typeof s !== 'string') return { ok: false, reason: 'invalid' };
  if (s.length > READ_SEND_MAX * 4) return { ok: false, reason: 'toolong' }; // 정리 전의 터무니없는 크기는 훑지 않는다
  // U+2028·U+2029 는 줄 구분이라 \n 으로 바꾼다. 터미널에서 제어 기능이 없는 ZWJ·ZWNJ·변형 선택자 FE0F 는 남긴다(이모지 묶음·일부 문자 체계가 깨진다)
  const t = s.replace(/\r\n?/g, '\n').replace(READ_LINE_SEP, '\n').replace(/\t/g, ' ').replace(BAD_CHARS_G, (c) => (c === '\n' || READ_KEEP.includes(c) ? c : '')).trim();
  if (!t || READ_INVISIBLE_ONLY.test(t)) return { ok: false, reason: 'empty' }; // 보이지 않는 글자뿐인 글은 보내지 않는다
  if (t.length > READ_SEND_MAX) return { ok: false, reason: 'toolong' };
  return { ok: true, text: t };
}
// ---- 읽기 입력창 "붙여넣은 글 카드": 긴 글을 입력창에 넣지 않고 카드로 접는다(순수 함수). 카드는 작업 공간마다 렌더러 메모리에만 둔다 ----
const READ_PASTE_MIN_CHARS = 800; // 한 줄이어도 이 길이 이상이면 접는다
const READ_PASTE_MAX_CARDS = 5;
// 붙여넣은 글을 접어야 하나: 여러 줄이거나 READ_PASTE_MIN_CHARS 자 이상. 비거나 공백뿐이면 접지 않는다
// @MX:ANCHOR [read-paste-fold] 붙여넣은 글을 카드로 접을지 정한다
// @MX:SPEC docs/specs/reading-view.md
function readPasteShouldFold(raw) {
  const t = readPasteNorm(raw);
  if (t.trim() === '') return false;
  return t.includes('\n') || t.length >= READ_PASTE_MIN_CHARS;
}
// 천 단위 쉼표(1234 -> '1,234'). 정수가 아니거나 음수면 '0'
function readPasteNum(n) { return Number.isSafeInteger(n) && n > 0 ? String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : '0'; }
// 카드의 줄 수·글자 수와 이름표: kind 'lines'(여러 줄이면 줄 수) | 'chars'(한 줄짜리 긴 글이면 글자 수). num 은 천 단위 쉼표를 넣은 글
function readPasteInfo(raw) {
  const t = readPasteNorm(raw); const lines = t === '' ? 0 : t.split('\n').length;
  return { lines, chars: t.length, kind: lines > 1 ? 'lines' : 'chars', num: readPasteNum(lines > 1 ? lines : t.length), linesText: readPasteNum(lines), charsText: readPasteNum(t.length) };
}
// 카드의 이름: 붙여넣은 순서대로 PASTED1, PASTED2 … 사용자가 입력창의 글에서 이 이름으로 카드를 가리킨다
const readPasteName = (i) => 'PASTED' + (i + 1);
// 실제로 보내는 글: readPasteJoin 과 같은 순서이되 카드 글마다 위아래를 <PASTEDn> </PASTEDn> 줄로 감싼다. 길이 한도는 이 글로 센다
function readPasteSend(cards, ta) {
  const parts = (Array.isArray(cards) ? cards : []).map(readPasteNorm).filter((x) => x.trim() !== '').map((x, i) => '<' + readPasteName(i) + '>\n' + x + '\n</' + readPasteName(i) + '>');
  const tail = typeof ta === 'string' ? ta.replace(/\r\n?/g, '\n').trim() : '';
  if (tail !== '') parts.push(tail);
  return parts.join('\n\n');
}
// 새 붙여넣기를 카드로 받을 수 있나: { ok:true } | { ok:false, reason:'max'(카드가 이미 5개) | 'toolong'(합친 글이 READ_SEND_MAX 를 넘는다) }
function readPasteAccept(cards, ta, text) {
  const cur = Array.isArray(cards) ? cards : [];
  if (cur.length >= READ_PASTE_MAX_CARDS) return { ok: false, reason: 'max' };
  if (readPasteSend([...cur, text], ta).length > READ_SEND_MAX) return { ok: false, reason: 'toolong' };
  return { ok: true };
}
// 카드가 있는데 슬래시 명령을 보내려 하나(입력창의 글이나 합친 글이 / 로 시작): 보내지 않는다
function readPasteCmdBlock(cards, ta) {
  return Array.isArray(cards) && cards.length > 0 && (/^\s*\//.test(typeof ta === 'string' ? ta : '') || /^\s*\//.test(readPasteJoin(cards, ta)));
}
// "입력창에 풀기": 카드의 글을 입력창의 선택 자리(start~end)에 넣는다. 남은 카드와 합친 글이 READ_SEND_MAX 를 넘으면 { ok:false, reason:'toolong' }. 성공하면 { ok:true, value, caret }
function readPasteUnfold(value, start, end, text, restCards) {
  const v = typeof value === 'string' ? value : ''; const t = readPasteNorm(text);
  const s = Number.isInteger(start) ? Math.min(Math.max(start, 0), v.length) : v.length; const e = Number.isInteger(end) ? Math.min(Math.max(end, s), v.length) : s;
  const next = v.slice(0, s) + t + v.slice(e);
  if (readPasteSend(restCards, next).length > READ_SEND_MAX) return { ok: false, reason: 'toolong' };
  return { ok: true, value: next, caret: s + t.length };
}
// ---- 읽기 화면 "채울 글 띠": 앱이 만든 글을 터미널에 쓰지 않고 읽기 입력창 위에 띄워 둔다(순수 함수). 대기열은 작업 공간마다 최대 READ_FILL_MAX 개, 메모리에만 둔다 ----
const READ_FILL_MAX = 3;
// 띠에 넣을 글 정리. writePrompt 와 같은 검사(cleanQuestText·isSafeQuestStart)에 읽기 입력창의 정리(readCleanSend)를 더한다. keepLines 가 참이면(여러 줄 브리핑) cleanQuestText 는 거치지 않는다(개행을 지우므로). 거부면 ''
// ---- 사용자 말풍선: 붙여넣은 글 가르기(그리는 쪽 전용. 보내는 글은 바꾸지 않는다) ----
// 여는 줄과 닫는 줄이 각각 한 줄을 통째로 차지하고 짝이 맞을 때만 붙여넣은 글로 본다. 짝이 없으면 그 줄은 글자 그대로 둔다(사용자가 직접 쓴 같은 꼴의 글을 지우지 않는다)
// 표지 둘: 마루 입력창의 <PASTEDn> ... </PASTEDn>, 다른 앱의 <pasted_content id="16진수"> ... </pasted_content id="같은 값"> (id 없는 꼴도 받는다)
// -> { text: 표지와 붙여넣은 글을 뺀 나머지, pastes: [{ text, lines, head }] }. 붙여넣은 글은 READ_USER_PASTE_MAX 개까지만 가른다(넘는 것은 글자 그대로)
// @MX:ANCHOR [read-user-parts] 사용자 글에서 붙여넣은 글을 가른다
// @MX:SPEC docs/specs/reading-view.md
const READ_USER_PASTE_MAX = 8; const READ_USER_HEAD_MAX = 60;
const READ_PASTE_OPEN_RE = /^<(?:(PASTED[1-9][0-9]?)|pasted_content(?: id="([0-9a-f]{1,16})")?)>$/;
// ---- 사용자 말풍선의 그림: 글의 [Image #N] 표시와 대화 기록(Claude Code 의 .jsonl)의 그림 블록을 잇는다 ----
// 글에서 그림 번호를 뽑는다(나온 순서, 중복 없음, READ_USER_IMG_MAX 개까지). 번호는 1~99999
const READ_ATT_MAX = 10; // 읽기 입력창에 한 번에 붙이는 이미지 수. 렌더러·preload·main 이 같은 값을 쓴다(preload 는 숫자를 따로 적는다)
const READ_USER_IMG_MAX = 10; const READ_IMG_DATA_MAX = 14 * 1024 * 1024; const READ_IMG_AT_SLACK = 600; const READ_IMG_URL_MAX = 6 * 1024 * 1024;
const READ_IMG_MEDIA = ['image/png', 'image/jpeg'];
function readUserImgNums(raw) {
  const out = []; if (typeof raw !== 'string' || raw.indexOf('[Image #') < 0) return out;
  const re = /\[Image #([1-9][0-9]{0,4})\]/g; let m;
  while ((m = re.exec(raw)) && out.length < READ_USER_IMG_MAX) { const n = Number(m[1]); if (!out.includes(n)) out.push(n); }
  return out;
}
// 대화 기록의 한 줄에서 그림 n 을 찾는다 -> { at(초), media, data(base64 글) } | null. 예외를 던지지 않는다
// 사용자 줄이고, imagePasteIds 에 n 이 있고, 그 자리(같은 순번)의 image 블록이 base64 PNG·JPEG 일 때만 돌려준다
function transcriptImageOf(line, n) {
  try {
    if (typeof line !== 'string' || !Number.isInteger(n) || n < 1 || line.indexOf('"imagePasteIds"') < 0) return null;
    const o = JSON.parse(line);
    if (!o || typeof o !== 'object' || Array.isArray(o) || o.type !== 'user' || o.isSidechain === true) return null;
    const ids = Array.isArray(o.imagePasteIds) ? o.imagePasteIds : null; const k = ids ? ids.indexOf(n) : -1; if (k < 0) return null;
    const c = o.message && typeof o.message === 'object' && Array.isArray(o.message.content) ? o.message.content : null; if (!c) return null;
    const imgs = c.filter((b) => b && typeof b === 'object' && b.type === 'image'); if (imgs.length !== ids.length) return null; // 수가 다르면 짝을 믿지 않는다
    const s = imgs[k].source;
    if (!s || typeof s !== 'object' || s.type !== 'base64' || !READ_IMG_MEDIA.includes(s.media_type)) return null;
    if (typeof s.data !== 'string' || s.data.length < 16 || s.data.length > READ_IMG_DATA_MAX || !/^[A-Za-z0-9+/]+=*$/.test(s.data)) return null;
    const ms = typeof o.timestamp === 'string' ? Date.parse(o.timestamp) : NaN;
    return { at: Number.isFinite(ms) ? Math.floor(ms / 1000) : 0, media: s.media_type, data: s.data };
  } catch { return null; }
}
// 대화 기록의 한 줄에서 그림 번호와 시각만 뽑는다(색인용) -> { at(초), ids: [번호…] } | null. 예외를 던지지 않는다
function transcriptImageMeta(line) {
  try {
    if (typeof line !== 'string' || line.indexOf('"imagePasteIds"') < 0) return null;
    const o = JSON.parse(line);
    if (!o || typeof o !== 'object' || Array.isArray(o) || o.type !== 'user' || o.isSidechain === true) return null;
    const ids = Array.isArray(o.imagePasteIds) ? o.imagePasteIds.filter((x) => Number.isInteger(x) && x >= 1 && x <= 99999).slice(0, 64) : [];
    const ms = typeof o.timestamp === 'string' ? Date.parse(o.timestamp) : NaN;
    return ids.length && Number.isFinite(ms) ? { at: Math.floor(ms / 1000), ids } : null;
  } catch { return null; }
}
// 색인 줄 [{ pos, len, at, ids }] 가운데 그림 n 이 있고 말풍선 시각에 가장 가까운 줄. READ_IMG_AT_SLACK 초보다 멀면 null
function transcriptIndexPick(rows, n, at) {
  if (!Array.isArray(rows) || !Number.isInteger(n)) return null;
  return transcriptImagePick(rows.filter((r) => r && Array.isArray(r.ids) && r.ids.includes(n)), at);
}
// 상한이 있는 캐시에 넣는다(순수하지 않다: map 을 바꾼다). 같은 키는 맨 뒤로 옮기고, max 를 넘으면 가장 오래된 것부터 지운다
function cachePut(map, key, val, max) {
  if (!(map instanceof Map) || !Number.isInteger(max) || max < 1) return;
  map.delete(key); map.set(key, val);
  while (map.size > max) map.delete(map.keys().next().value);
}
// 화면이 「그림 없음」을 기억해도 되는가: 말풍선이 방금 것이면(기록에 아직 안 쓰였을 수 있다) 잠깐만 기억한다
const READ_IMG_NO_FRESH = 600; const READ_IMG_NO_HOLD = 15;
function readImgNoKeep(bubbleAt, notedAt, now) {
  if (![bubbleAt, notedAt, now].every((x) => typeof x === 'number' && Number.isFinite(x))) return false;
  if (now - bubbleAt > READ_IMG_NO_FRESH) return true;
  return now - notedAt < READ_IMG_NO_HOLD;
}
// 후보(같은 번호가 여러 줄에 있을 수 있다: /clear 뒤 번호가 다시 1부터다) 가운데 말풍선 시각(at, 초)에 가장 가까운 것. READ_IMG_AT_SLACK 초보다 멀면 null
function transcriptImagePick(cands, at) {
  if (!Array.isArray(cands) || typeof at !== 'number' || !Number.isFinite(at) || at <= 0) return null;
  let best = null; let gap = Infinity;
  for (const c of cands) { if (!c || !(c.at > 0)) continue; const g = Math.abs(c.at - at); if (g < gap) { gap = g; best = c; } }
  return best && gap <= READ_IMG_AT_SLACK ? best : null;
}
// 사용자가 쓰지 않은 사용자 기록: 백그라운드 작업 알림('task')과 다른 에이전트가 보낸 글('agent'). 읽기 화면은 말풍선 대신 한 줄 표지로 그린다. 그 밖은 null
const TALK_USER_SYS_RE = /^\s*<(task-notification|agent-message|teammate-message)\b/u;
function talkUserSys(text) {
  const m = typeof text === 'string' ? TALK_USER_SYS_RE.exec(text) : null;
  return m ? (m[1] === 'task-notification' ? 'task' : 'agent') : null;
}
// Claude Code 는 한 번에 붙여넣은 입력 전체를 <pasted_content id> 로 감싼다. 마루 읽기 입력창은 글을 붙여넣기로 보내므로 사용자가 친 글까지 그 안에 들어간다.
// 그래서 글 전체가 pasted_content 한 덩이뿐이면 겉만 벗기고, 그 안에서는 마루의 <PASTEDn> 만 가른다(한 번만 벗긴다)
function readUserParts(raw, inner) {
  const src = typeof raw === 'string' ? raw.replace(/\r\n?/g, '\n') : '';
  if (src.indexOf('<') < 0) return { text: src, pastes: [] };
  const lines = src.split('\n'); const keep = []; const pastes = [];
  for (let i = 0; i < lines.length; i++) {
    const m = pastes.length < READ_USER_PASTE_MAX ? READ_PASTE_OPEN_RE.exec(lines[i]) : null;
    if (!m || (inner === true && !m[1])) { keep.push(lines[i]); continue; }
    const closes = m[1] ? ['</' + m[1] + '>'] : m[2] ? ['</pasted_content id="' + m[2] + '">'] : ['</pasted_content>']; // id 가 있으면 같은 id 의 닫는 줄만 짝이다
    let j = -1; for (let k = i + 1; k < lines.length; k++) if (closes.includes(lines[k])) { j = k; break; }
    if (j < 0) { keep.push(lines[i]); continue; }
    const body = lines.slice(i + 1, j); const text = body.join('\n');
    if (text.trim() === '') { keep.push(lines[i]); continue; } // 빈 짝은 표지로 보지 않는다
    const first = (body.find((x) => x.trim() !== '') || '').trim();
    const head = [...first].length > READ_USER_HEAD_MAX ? [...first].slice(0, READ_USER_HEAD_MAX).join('') + '…' : first;
    pastes.push({ text, lines: body.length, head, wrap: !m[1] });
    i = j;
  }
  if (!pastes.length) return { text: src, pastes: [] };
  const rest = keep.join('\n').trim();
  if (inner !== true && rest === '' && pastes.length === 1 && pastes[0].wrap) { const r = readUserParts(pastes[0].text, true); return { text: r.text.trim(), pastes: r.pastes }; }
  for (const p of pastes) delete p.wrap;
  return { text: keep.join('\n').replace(/\n{3,}/g, '\n\n').trim(), pastes };
}
function readFillClean(raw, keepLines) {
  const base = keepLines === true ? raw : cleanQuestText(raw);
  const r = readCleanSend(base);
  return r.ok && isSafeQuestStart(r.text) ? r.text : '';
}
// 대기열에 넣는다: item = { id, text }. 한도를 넘으면 가장 오래된 것부터 뺀다. 새 배열을 돌려준다(입력은 바꾸지 않는다). 모양이 틀린 item 이면 목록을 그대로(복사해서) 돌려준다
// @MX:ANCHOR [read-fill-push] 채울 글 대기열에 글을 넣는다
// @MX:SPEC docs/specs/reading-view.md
function readFillPush(list, item, max) {
  const cur = Array.isArray(list) ? list.filter((x) => x && typeof x.id === 'string' && typeof x.text === 'string') : [];
  if (!item || typeof item.id !== 'string' || !item.id || typeof item.text !== 'string' || !item.text) return cur;
  const lim = Number.isInteger(max) && max >= 1 ? max : READ_FILL_MAX;
  return [...cur.filter((x) => x.id !== item.id), { id: item.id, text: item.text }].slice(-lim);
}
// id 로 하나 뺀다: { item, list } | null(없다). 입력은 바꾸지 않는다
function readFillTake(list, id) {
  if (!Array.isArray(list) || typeof id !== 'string' || !id) return null;
  const i = list.findIndex((x) => x && x.id === id);
  if (i < 0) return null;
  return { item: { id: list[i].id, text: list[i].text }, list: list.filter((_, k) => k !== i) };
}
// ---- 읽기 입력창 아래의 git 브랜치 표시(순수 함수): 파일 읽기는 main 이 한다. git 명령은 실행하지 않는다 ----
const GIT_FILE_MAX = 4096; const GIT_NAME_MAX = 200; const GIT_UP_MAX = 12; const GIT_CACHE_MS = 5000;
const gitNameOk = (s) => typeof s === 'string' && s.length >= 1 && s.length <= GIT_NAME_MAX && !hasBadChars(s); /* 제어 문자와 줄 구분 문자(U+2028·U+2029)는 hasBadChars 가 거른다 */
// HEAD 파일 글 -> { kind:'branch', name } | { kind:'detached', name(앞 7자) } | null
// @MX:ANCHOR [read-git-head] HEAD 파일 글을 브랜치·분리된 HEAD 로 해석한다
// @MX:SPEC docs/specs/reading-view.md
function gitHeadParse(text) {
  if (typeof text !== 'string' || text.length > GIT_FILE_MAX) return null;
  const line = text.split('\n')[0].replace(/\r$/, '').trim();
  const m = /^ref: refs\/heads\/(.+)$/.exec(line);
  if (m) return gitNameOk(m[1]) ? { kind: 'branch', name: m[1] } : null;
  if (/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(line)) return { kind: 'detached', name: line.slice(0, 7) };
  return null;
}
// 워크트리의 .git 파일 글(첫 줄 `gitdir: <경로>`) -> 경로 | null
function gitDirPointer(text) {
  if (typeof text !== 'string' || text.length > GIT_FILE_MAX) return null;
  const m = /^gitdir: (.+)$/.exec(text.split('\n')[0].replace(/\r$/, '').trim());
  return m && m[1].length <= 1024 && !hasBadChars(m[1]) ? m[1] : null;
}
// head(gitHeadParse 결과), worktree(워크트리 폴더의 마지막 이름 또는 '') -> { branch, worktree, detached } | null
function gitRefLabel(head, worktree) {
  if (!head || typeof head !== 'object' || (head.kind !== 'branch' && head.kind !== 'detached') || !gitNameOk(head.name)) return null;
  const wt = typeof worktree === 'string' && gitNameOk(worktree) ? worktree : '';
  return { branch: head.name, worktree: wt, detached: head.kind === 'detached' };
}
// 렌더러가 받은 값을 다시 확인한다: 모양이 맞으면 같은 모양, 아니면 null
function gitView(g) {
  if (!g || typeof g !== 'object' || !gitNameOk(g.branch)) return null;
  const wt = typeof g.worktree === 'string' && gitNameOk(g.worktree) ? g.worktree : '';
  return { branch: g.branch, worktree: wt, detached: g.detached === true };
}
// 화면 글: `브랜치` 또는 `브랜치 · 워크트리폴더이름`
function gitViewText(g) { const v = gitView(g); return v ? (v.worktree ? v.branch + ' · ' + v.worktree : v.branch) : ''; }
// 폴더 바뀜·5초 지남일 때만 다시 읽는다. c: { dir, at } | null
function gitCacheStale(c, dir, now) { return !c || typeof c !== 'object' || c.dir !== dir || !Number.isFinite(c.at) || !Number.isFinite(now) || now - c.at >= GIT_CACHE_MS || now < c.at; }
// ---- 대화 압축 중에 쓴 글 맡아 두기(순수 함수): 렌더러 메모리에만 둔다 ----
const COMP_HOLD_GIVEUP_MS = 60000; const COMP_HOLD_SETTLE_MS = 1500;
// cur: 맡아 둔 글(없으면 ''), text: 새 글 -> { ok:true, text(합친 글) } | { ok:false, reason:'empty'|'invalid'|'toolong'|'slash' }
function compHoldAdd(cur, text) {
  const c = readCleanSend(text);
  if (!c.ok) return { ok: false, reason: c.reason === 'toolong' ? 'toolong' : c.reason === 'empty' ? 'empty' : 'invalid' };
  if (/^\s*\//.test(c.text)) return { ok: false, reason: 'slash' };
  const prev = typeof cur === 'string' ? cur : '';
  const joined = prev === '' ? c.text : prev + '\n\n' + c.text;
  if (joined.length > READ_SEND_MAX) return { ok: false, reason: 'toolong' };
  return { ok: true, text: joined };
}
// 맡아 둔 글을 입력창으로 되돌릴 글: 입력창에 글이 있으면 맡아 둔 글 뒤에 줄을 바꾸고 이어 붙인다
function compHoldRestore(held, cur) {
  const h = typeof held === 'string' ? held : ''; const c = typeof cur === 'string' ? cur : '';
  return c.trim() === '' ? h : h + '\n' + c;
}
// s: { comp(표지가 precompact 인가, 불리언), sinceEndMs(압축이 끝난 것을 안 뒤 지난 시간, 모르면 null), active, readOn, visible, modal, sending, ask, ended, lock } -> 'send' | 'wait' | 'giveup'
// @MX:ANCHOR [read-comp-hold] 압축 중 맡아 둔 글을 보낼지 판정한다
// @MX:SPEC docs/specs/reading-view.md
function compHoldVerdict(s) {
  if (!s || typeof s !== 'object' || s.comp !== false) return 'wait';
  const settled = Number.isFinite(s.sinceEndMs) && s.sinceEndMs >= COMP_HOLD_SETTLE_MS; // 표지가 잠깐 사라진 것을 압축이 끝난 것으로 오해하지 않도록 끝난 뒤 1.5초는 기다린다
  const ok = settled && s.active === true && s.readOn === true && s.visible === true && s.modal === false && s.sending === false && s.ask === false && s.ended === false && s.lock === '';
  if (ok) return 'send';
  return Number.isFinite(s.sinceEndMs) && s.sinceEndMs > COMP_HOLD_GIVEUP_MS ? 'giveup' : 'wait';
}
// 블록 단추(선택지·다음 질문)가 입력창을 어떻게 바꿀지 정한다. cur = 입력창의 글, text = 단추의 글(이미 정리한 글).
//   'same' 입력창의 글이 단추의 글과 글자 그대로 같다: 포커스만 준다.
//   'fill' 입력창이 비었다(공백뿐이어도): 채운다.
//   'swap' 다른 글이 있다: 그 글을 지우고 단추의 글로 바꿔 넣는다. 쓰던 글은 「되돌리기」로 되찾는다.
// 첨부는 보지 않는다(글만 바꾸고 첨부는 그대로 둔다). 단추의 글이 글이 아니거나 비었으면 'none'.
function readFillPlan(cur, text) {
  if (typeof text !== 'string' || text.trim() === '') return 'none';
  const c = typeof cur === 'string' ? cur : '';
  if (c === text) return 'same';
  return c.trim() === '' ? 'fill' : 'swap';
}
// 「되돌리기」가 되살릴 글. plan = readFillPlan 의 결과, cur = 바꾸기 전 입력창의 글, chained = 입력창의 글이 방금 단추가 바꿔 넣은 글 그대로이고 되돌리기가 아직 떠 있다, saved = 그때 기억해 둔 글.
// 단추를 연달아 누르면 처음에 쓰던 글을 계속 기억한다(앞 단추의 글로 덮지 않는다). 바꿔 넣기가 아니면 null(되돌릴 것이 없다).
function readFillPrevNext(plan, cur, chained, saved) {
  if (plan !== 'swap' || typeof cur !== 'string') return null;
  return chained === true && typeof saved === 'string' ? saved : cur;
}
// 렌더러에 보낼 모양: [{ id, text }]
function readFillView(list) { return Array.isArray(list) ? list.filter((x) => x && typeof x.id === 'string' && typeof x.text === 'string').map((x) => ({ id: x.id, text: x.text })) : []; }
// 입력창의 글(cur)에 띠의 글(add)을 넣을 글을 만든다: 입력창이 비어 있으면 그대로 채운다(mode 'fill'), 쓰던 글이 있으면 줄바꿈 뒤에 덧붙인다(mode 'append', 쓰던 글 끝의 공백·빈 줄은 줄바꿈 하나로 바뀐다). 합친 글이 READ_SEND_MAX 를 넘으면 { ok:false, reason:'toolong' }
// cards(붙여넣은 글 카드의 글 목록, 선택): 있으면 보낼 때 앞에 붙는 카드 글까지 합친 길이(readPasteSend)로 판정한다. 만들어 주는 text 에는 카드를 넣지 않는다
function readFillAppend(cur, add, cards) {
  if (typeof add !== 'string' || add.trim() === '') return { ok: false, reason: 'empty' };
  const c = typeof cur === 'string' ? cur : '';
  const mode = c.trim() === '' ? 'fill' : 'append';
  const text = mode === 'fill' ? add : c.replace(/\s+$/, '') + '\n' + add;
  if (text.length > READ_SEND_MAX) return { ok: false, reason: 'toolong' };
  if (Array.isArray(cards) && cards.length > 0 && readPasteSend(cards, text).length > READ_SEND_MAX) return { ok: false, reason: 'toolong' };
  return { ok: true, mode, text };
}
// ---- 읽기 화면 질문 카드(순수 함수): 훅이 넘긴 질문 요청 파일을 검증하고, 사용자의 선택으로 답 값을 만든다. 앱은 답을 스스로 만들지 않는다 ----
const ASK_REQ_MAX_BYTES = 65536; const ASK_VALUE_MAX = 2000;
// @MX:WARN 요청 id 형식을 훅의 ID_RE 와 따로 좁히지 않는다
// @MX:REASON 한쪽만 좁히면 다른 쪽 검증이 의미를 잃는다
const ASK_ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;
// 줄바꿈·탭을 포함한 제어 문자와 방향 전환 문자(소스에 보이지 않는 글자가 들어가지 않게 코드 번호로 만든다)
const ASK_BAD = new RegExp('[\\u0000-\\u001F\\u007F-\\u009F' + [0x2028, 0x2029, 0x061C, 0x200E, 0x200F].map((c) => String.fromCodePoint(c)).join('') + String.fromCodePoint(0x202A) + '-' + String.fromCodePoint(0x202E) + String.fromCodePoint(0x2066) + '-' + String.fromCodePoint(0x2069) + ']');
const ASK_INVISIBLE_ONLY = new RegExp('^[\\s' + [0x200B, 0x200C, 0x200D, 0x2060, 0xFEFF, 0x00AD, 0x2800, 0x3164, 0xFE0F].map((c) => String.fromCodePoint(c)).join('') + ']*$'); // 보이지 않는 글자뿐인 직접 입력은 답이 아니다
const ASK_BAD_NL = new RegExp('[\\u0000-\\u0008\\u000B-\\u001F\\u007F-\\u009F' + [0x2028, 0x2029, 0x061C, 0x200E, 0x200F].map((c) => String.fromCodePoint(c)).join('') + String.fromCodePoint(0x202A) + '-' + String.fromCodePoint(0x202E) + String.fromCodePoint(0x2066) + '-' + String.fromCodePoint(0x2069) + ']'); // 줄바꿈(\n)·탭(\t)은 허용하는 판: 질문 글·description 용
const ASK_LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/; // 짝 없는 서로게이트
const askCps = (s) => [...s].length; // 코드 포인트 수(UTF-16 길이가 아니다)
// multiline: true 면 \n·\t 를 허용한다. 길이는 코드 포인트로 센다
const askText = (s, min, max, multiline) => {
  if (typeof s !== 'string' || ASK_LONE_SURROGATE.test(s)) return false;
  const n = askCps(s);
  return n >= min && n <= max && !(multiline ? ASK_BAD_NL : ASK_BAD).test(s);
};
const askOptText = (s, max, multiline) => s === undefined || s === null || askText(s, 0, max, multiline); // 없거나 null 이면 빈 글로 본다
const askBlank = (s) => s.trim() === '' || ASK_INVISIBLE_ONLY.test(s); // 공백류(보이지 않는 글자 포함)뿐인 글
// 요청 파일의 글 -> { ok:true, req:{ id, at, until, questions:[{ question, header, multi, options:[{ label, description }] }] } } | { ok:false, reason:'invalid'|'expired' }. nowSec: 지금(epoch 초)
// @MX:ANCHOR [ask-parse-request] 질문 요청 파일을 검증한다(순수)
// @MX:SPEC docs/specs/ask-hook.md
function askParseRequest(text, nowSec) {
  const bad = { ok: false, reason: 'invalid' };
  if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > ASK_REQ_MAX_BYTES || !Number.isFinite(nowSec)) return bad;
  let o; try { o = JSON.parse(text); } catch { return bad; }
  if (!o || typeof o !== 'object' || Array.isArray(o) || o.v !== 2) return bad;
  if (typeof o.id !== 'string' || !ASK_ID_RE.test(o.id)) return bad;
  if (typeof o.pid !== 'number' || !Number.isSafeInteger(o.pid) || o.pid < 1) return bad;
  if (typeof o.at !== 'number' || !Number.isFinite(o.at) || typeof o.until !== 'number' || !Number.isFinite(o.until)) return bad;
  if (!Array.isArray(o.questions) || o.questions.length < 1 || o.questions.length > 4) return bad;
  const questions = []; const seen = new Set();
  for (const q of o.questions) {
    if (!q || typeof q !== 'object' || Array.isArray(q)) return bad;
    if (!askText(q.question, 1, 2000, true) || askBlank(q.question) || !askOptText(q.header, 40, false)) return bad;
    if (q.multiSelect !== undefined && typeof q.multiSelect !== 'boolean') return bad; // 없으면 false
    if (seen.has(q.question)) return bad; // 질문 글이 답의 열쇠이므로 같은 글이 둘이면 답이 겹친다
    seen.add(q.question);
    if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 4) return bad;
    const options = []; const labels = new Set();
    for (const op of q.options) {
      if (!op || typeof op !== 'object' || Array.isArray(op)) return bad;
      if (!askText(op.label, 1, 200, false) || askBlank(op.label) || !askOptText(op.description, 500, true)) return bad;
      if (labels.has(op.label)) return bad; // 한 질문 안에서 label 이 같으면 답이 겹친다
      labels.add(op.label);
      options.push({ label: op.label, description: op.description || '' });
    }
    questions.push({ question: q.question, header: q.header || '', multi: q.multiSelect === true, options });
  }
  if (!(o.until > nowSec)) return { ok: false, reason: 'expired' };
  return { ok: true, req: { id: o.id, pid: o.pid, at: o.at, until: o.until, questions } };
}
// 받지 않은 요청 파일에서 id·pid 만 읽는다(훅을 물러나게 할 terminal 답을 쓸 때 쓴다). 읽을 수 없으면 null. 요청 전체를 믿지 않는다: id 모양과 pid(양의 안전 정수)만 본다
function askRequestIdent(text) {
  if (typeof text !== 'string' || text.length > 1 << 20) return null;
  let o; try { o = JSON.parse(text); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  if (typeof o.id !== 'string' || !ASK_ID_RE.test(o.id) || typeof o.pid !== 'number' || !Number.isSafeInteger(o.pid) || o.pid < 1) return null;
  return { id: o.id, pid: o.pid };
}
// pid 조상 확인(순수): 한 걸음. ppid 는 cur 의 부모 pid(정수 아님이면 읽기 실패). 'ok'(부모가 target) | 'fail'(읽기 실패·1 이하에 닿음) | 'next'(더 올라간다)
const ASK_ANCESTOR_MAX = 16;
function askAncestorStep(ppid, target) {
  if (!Number.isSafeInteger(ppid) || ppid <= 1) return 'fail';
  return ppid === target ? 'ok' : 'next';
}
// 부모 조회 함수(ppidOf(pid) -> 정수|null)로 pid 가 target 의 후손인지(순수, 동기). 최대 ASK_ANCESTOR_MAX 번 올라간다. target 은 1 보다 큰 안전 정수여야 한다
// @MX:ANCHOR [ask-ancestor] pid 가 pty 의 후손인지 판정한다(순수)
// @MX:SPEC docs/specs/ask-hook.md
function askAncestorOf(pid, target, ppidOf) {
  if (!Number.isSafeInteger(pid) || pid <= 1 || !Number.isSafeInteger(target) || target <= 1 || typeof ppidOf !== 'function') return false;
  let cur = pid;
  for (let i = 0; i < ASK_ANCESTOR_MAX; i++) {
    const p = ppidOf(cur);
    const r = askAncestorStep(p, target);
    if (r === 'ok') return true;
    if (r === 'fail') return false;
    cur = p;
  }
  return false;
}
// askon 을 유지할 조건(순수): 그 작업 공간의 읽기 화면이 켜져 있고 사용자가 앱을 볼 수 있을 때만 참.
// 활성 작업 공간인지는 보지 않는다: 다른 작업 공간을 보는 동안 나온 질문도 훅이 맡아 두고, 사용자가 그 작업 공간을 열면 카드로 그린다(목록에는 확인 필요로 보인다)
function askWantOn(c) {
  const x = c || {};
  return x.readOn === true && x.winVisible === true && x.locked !== true && x.hasTerm === true;
}
// ---- 질문 카드를 띄우지 못한 이유(순수). 터미널로 넘어간 질문 아래에 한 줄로 보이는 데만 쓴다. 판정에는 쓰지 않는다 ----
const ASK_WHYS = ['on', 'readoff', 'inactive', 'hidden', 'locked', 'noterm', 'nosid', 'askonfail', 'badpid', 'badreq', 'timeout'];
// 떠 있던 질문 카드가 답 없이 시간 한도를 넘겼는가(순수): 요청이 사라졌고, 사용자가 답하거나 터미널로 넘긴 적이 없고, 한도(until)까지 2초 안이거나 지났을 때만 참
function askTimedOut(ask, reqGone, answered, nowSec) {
  return !!ask && typeof ask === 'object' && reqGone === true && answered !== true && Number.isFinite(ask.until) && Number.isFinite(nowSec) && nowSec >= ask.until - 2;
}
// askWantOn 과 같은 값 + sidOk -> 받을 수 있으면 'on', 아니면 처음 어긋난 조건의 이름
function askOffReason(c) {
  const x = c || {};
  if (x.hasTerm !== true) return 'noterm';
  if (x.readOn !== true) return 'readoff';
  if (x.winVisible !== true) return 'hidden';
  if (x.locked === true) return 'locked';
  if (x.sidOk !== true) return 'nosid';
  return 'on';
}
// 이력([{ at, why }], 시각 오름차순)에 상태가 바뀔 때만 한 줄을 더한다. 30줄까지. 새 배열을 돌려준다(바뀌지 않았으면 받은 배열)
function askHistPush(hist, at, why) {
  const h = Array.isArray(hist) ? hist : [];
  if (!Number.isFinite(at) || !ASK_WHYS.includes(why)) return h;
  if (h.length && h[h.length - 1].why === why) return h;
  return h.concat([{ at, why }]).slice(-30);
}
// 질문이 나온 시각(at, 밀리초)의 이유: 그 무렵(2초 전 ~ 15초 뒤) 앱이 거부한 요청이 있으면 그 이유, 없으면 그 시각에 걸려 있던 상태. 모르면 ''
function askWhyAt(hist, rej, at) {
  try {
    if (!Number.isFinite(at)) return '';
    if (rej && typeof rej === 'object' && Number.isFinite(rej.at) && rej.at >= at - 2000 && rej.at <= at + 15000 && ASK_WHYS.includes(rej.why)) return rej.why;
    let why = '';
    for (const e of Array.isArray(hist) ? hist : []) { if (!e || !Number.isFinite(e.at) || e.at > at) break; why = e.why; }
    return ASK_WHYS.includes(why) ? why : '';
  } catch { return ''; }
}
const ASK_MIN_LEFT_SEC = 3; // until 까지 이보다 적게 남았으면 답을 보내지 않는다(훅이 받기 전에 끝난다)
const askTimeLeftOk = (until, nowSec) => Number.isFinite(until) && Number.isFinite(nowSec) && until - nowSec >= ASK_MIN_LEFT_SEC;
const ASK_ACK_MS = 3000; // 답 파일을 쓴 뒤 훅이 요청 파일을 지우기까지 기다리는 시간
// 답을 쓴 뒤 상태(순수): reqGone(요청 파일이 사라졌거나 다른 요청으로 바뀜), 경과 ms -> 'ok' | 'wait' | 'lost'
function askAckState(reqGone, elapsedMs) {
  if (reqGone === true) return 'ok';
  return Number.isFinite(elapsedMs) && elapsedMs >= ASK_ACK_MS ? 'lost' : 'wait';
}
// 공개키 jwk 의 n(base64url) -> 16진수 소문자 512자. 틀리면 ''
function askPubHex(jwk) {
  if (!jwk || typeof jwk.n !== 'string' || !/^[A-Za-z0-9_-]+$/.test(jwk.n)) return '';
  const h = Buffer.from(jwk.n, 'base64url').toString('hex');
  return h.length === 512 ? h : '';
}
// 질문 카드에서 한 질문의 선택이 바뀌는 규칙(순수). sel = { labels:[번호], other:글, otherOn:불리언 } -> 새 sel. kind: 'opt'(선택지 oi 를 눌렀다) | 'other'(직접 입력 줄을 눌렀다) | 'text'(글 칸을 바꿨다; sel.other 는 이미 새 글)
// 고른 것을 다시 누르면 풀린다. 직접 입력은 글이 없어도 골라진다. 하나 고르기에서는 선택지와 직접 입력이 서로를 푼다(글은 남는다)
function askPickStep(sel, multi, kind, oi) {
  const s = { labels: Array.isArray(sel && sel.labels) ? sel.labels.filter((n) => Number.isInteger(n) && n >= 0) : [], other: typeof (sel && sel.other) === 'string' ? sel.other : '', otherOn: !!(sel && sel.otherOn === true) };
  if (kind === 'opt' && Number.isInteger(oi) && oi >= 0) {
    if (multi) s.labels = s.labels.includes(oi) ? s.labels.filter((n) => n !== oi) : [...s.labels, oi];
    else if (s.labels.includes(oi)) s.labels = [];
    else { s.labels = [oi]; s.otherOn = false; }
  } else if (kind === 'other') {
    s.otherOn = !s.otherOn;
    if (s.otherOn && !multi) s.labels = [];
  } else if (kind === 'text') {
    if (s.other.trim() !== '') { s.otherOn = true; if (!multi) s.labels = []; }
  }
  return s;
}
// 한 질문의 선택 상태(순수): 'ok'(보낼 수 있다) | 'needtext'(직접 입력을 골랐는데 글이 없다) | 'none'(고른 것이 없다)
function askSelState(sel) {
  if (!sel || !Array.isArray(sel.labels)) return 'none';
  if (sel.otherOn === true && (typeof sel.other !== 'string' || sel.other.trim() === '')) return 'needtext';
  return sel.labels.length + (sel.otherOn === true ? 1 : 0) >= 1 ? 'ok' : 'none';
}
// 서명하는 글 M(약속 v2): 줄을 \n 으로 이은 것. answers 는 질문 글 -> 값. answer 인데 값이 빠졌거나 문자열이 아니면 null
const askHex = (s) => Buffer.from(s, 'utf8').toString('hex');
// @MX:ANCHOR [ask-sign-text] 서명할 글을 만든다
// @MX:SPEC docs/specs/ask-hook.md
function askSignText(req, action, answers) {
  if (!req || typeof req.id !== 'string' || (action !== 'answer' && action !== 'terminal' && action !== 'chat')) return null;
  const lines = ['maru-ask-v2', req.id, action];
  if (action === 'answer') {
    if (!Array.isArray(req.questions) || !answers) return null;
    for (const q of req.questions) {
      const v = answers[q.question];
      if (typeof v !== 'string') return null;
      lines.push(askHex(q.question) + ':' + askHex(v));
    }
  }
  return lines.join('\n');
}
// 남은 초(0 이상의 정수)
function askRemainingSec(req, nowSec) { return req && Number.isFinite(req.until) && Number.isFinite(nowSec) ? Math.max(0, Math.floor(req.until - nowSec)) : 0; }
// 렌더러에 보낼 모양
function askView(req) {
  return { id: req.id, until: req.until, questions: req.questions.map((q) => ({ question: q.question, header: q.header, multi: q.multi, options: q.options.map((o) => ({ label: o.label, description: o.description })) })) };
}
// 사용자의 선택(번호)으로 답을 만든다. 렌더러가 보낸 label 글자는 쓰지 않는다: 번호로 req(main 이 읽은 요청)의 label 을 찾는다.
// picks: [{ q, labels:[선택지 번호], other:'직접 입력 글' }]. 성공: { ok:true, answers(열쇠 = 질문 글 전체), summary:[{ head, value }] }. 실패: reason 'invalid'|'expired'|'incomplete'|'conflict'|'badtext'
// @MX:ANCHOR [ask-build-answer] 고른 번호와 직접 입력을 답 값으로 바꾸고 검증한다
// @MX:SPEC docs/specs/ask-hook.md
function askBuildAnswer(req, picks, nowSec) {
  if (!req || !Array.isArray(req.questions) || !Number.isFinite(nowSec)) return { ok: false, reason: 'invalid' };
  if (!(req.until > nowSec)) return { ok: false, reason: 'expired' };
  if (!Array.isArray(picks) || picks.length !== req.questions.length) return { ok: false, reason: 'invalid' };
  const byQ = new Map();
  for (const p of picks) {
    if (!p || typeof p !== 'object' || !Number.isInteger(p.q) || p.q < 0 || p.q >= req.questions.length || byQ.has(p.q)) return { ok: false, reason: 'invalid' };
    if (!Array.isArray(p.labels) || typeof p.other !== 'string') return { ok: false, reason: 'invalid' };
    byQ.set(p.q, p);
  }
  const answers = Object.create(null); const summary = [];
  for (let i = 0; i < req.questions.length; i++) {
    const q = req.questions[i]; const p = byQ.get(i);
    if (!p) return { ok: false, reason: 'invalid' };
    const idx = [];
    for (const n of p.labels) { if (!Number.isInteger(n) || n < 0 || n >= q.options.length || idx.includes(n)) return { ok: false, reason: 'invalid' }; idx.push(n); }
    let other = p.other.trim();
    if (other !== '') {
      if (askCps(other) > ASK_VALUE_MAX) return { ok: false, reason: 'toolong' };
      if (!askText(other, 1, ASK_VALUE_MAX, false) || ASK_INVISIBLE_ONLY.test(other)) return { ok: false, reason: 'badtext' };
      const same = q.options.findIndex((o) => o.label === other); // 직접 입력이 선택지 글과 같으면 그 선택지를 고른 것으로 합친다("A, A" 방지)
      if (same >= 0) { if (!idx.includes(same)) idx.push(same); other = ''; }
    }
    const count = idx.length + (other !== '' ? 1 : 0);
    if (count === 0) return { ok: false, reason: 'incomplete' };
    if (!q.multi && count > 1) return { ok: false, reason: 'conflict' };
    const parts = idx.sort((a, b) => a - b).map((n) => q.options[n].label);
    if (other !== '') parts.push(other);
    const value = parts.join(', ');
    if (askCps(value) < 1) return { ok: false, reason: 'badtext' };
    if (askCps(value) > ASK_VALUE_MAX) return { ok: false, reason: 'toolong' };
    answers[q.question] = value; summary.push({ head: q.header || q.question, value });
  }
  return { ok: true, answers, summary };
}
// 답 파일의 글(끝에 줄바꿈 하나). action 이 terminal 이면 answers 는 빈 객체
// sig: askSignText 로 만든 글의 서명(16진수 소문자). 아니면 null
function askAnswerJson(req, action, answers, sig) {
  if (typeof sig !== 'string' || !/^[0-9a-f]{2,1024}$/.test(sig)) return null;
  const act = action === 'answer' ? 'answer' : action === 'chat' ? 'chat' : 'terminal';
  return JSON.stringify({ v: 2, id: req.id, action: act, answers: act === 'answer' ? answers : {}, sig }) + '\n';
}
// 포그라운드 프로세스가 Claude Code 인가(순수). 허용 목록 방식이다: 이름을 모르거나 비었거나 셸이면 아니다.
// knownName: 앱이 그 pty 에서 Claude 화면이 떴다고 판정한 시점의 포그라운드 이름(없으면 ''). 있으면 현재 이름이 그것과 같아야 하고, 없으면 이름 허용 목록(claude·node·버전 번호 모양)에 있어야 한다
const CLAUDE_FRONT_NAMES = new Set(['claude']); // 'node' 는 넣지 않는다: 기억한 이름이 없을 때 node 대화형 셸이 통과하면 글이 코드로 실행된다(node 로 도는 설치는 기억한 이름으로만 통과한다)
function procBase(name) {
  if (typeof name !== 'string' || !name || name.length > 1024) return '';
  return name.trim().replace(/\/+$/, '').split('/').pop().replace(/^-+/, '').toLowerCase();
}
function isClaudeFront(procName, knownName) {
  const n = procBase(procName);
  if (!n || isShellProcessName(n)) return false;
  const k = procBase(knownName);
  if (k && !isShellProcessName(k)) return n === k;
  return CLAUDE_FRONT_NAMES.has(n) || /^\d+\.\d+\.\d+$/.test(n);
}
// 터미널이 스스로 보내는 응답만으로 이뤄진 글인가(순수, 엄격). 전체가 아래 응답의 이어 붙임일 때만 true 이고, 한 글자라도 다르면 false(= 사용자 입력으로 친다).
//  포커스 알림 ESC[I / ESC[O, 커서 위치 보고 ESC[<숫자>;<숫자>R, 장치 속성 응답 ESC[?…c / ESC[>…c(숫자와 ; 만), 상태 보고 ESC[0n~ESC[3n.
// isUserInput·draftStep 은 CSI 를 넓게 걸러서(방향키 ESC[A 까지 응답으로 본다) 이 판정에 쓰지 않는다. 빈 문자열·문자열이 아닌 값은 false
// 단 ESC[1;2R ~ ESC[1;8R 은 Shift·Ctrl·Alt 와 F3 을 함께 누른 입력과 같은 모양이라 입력으로 본다(실제 보고가 1행 2~8열일 때 입력으로 치는 것은 안전한 쪽의 오판)
// 더한 응답(Claude Code 가 시작할 때 묻는 것): XTVERSION 답 ESC P > | 글 ESC \, DECRPM 답 ESC[?번호;0~4$y, OSC 색 답(10·11·12·4;번호), kitty 키보드 답 ESC[?숫자u
const TERM_REPLY_ITEM = /\x1b\[[IO]|\x1b\[(?!1;[2-8]R)\d{1,5};\d{1,5}R|\x1b\[[?>][0-9;]{0,32}c|\x1b\[[0-3]n|\x1bP>\|[\x20-\x7e]{0,64}\x1b\\|\x1b\[\?\d{1,5};[0-4]\$y|\x1b\](?:10|11|12|4;\d{1,3});rgb:[0-9a-fA-F/]{1,32}(?:\x07|\x1b\\)|\x1b\[\?\d{0,3}u/;
const TERM_REPLY_RE = new RegExp('^(?:' + TERM_REPLY_ITEM.source + ')+$');
function isTermReply(data) {
  return typeof data === 'string' && data.length > 0 && data.length <= 4096 && TERM_REPLY_RE.test(data);
}
// 단추 없이 움직이기만 한 SGR 마우스 보고(마우스 모드 1003): b 에서 움직임 비트(32)가 켜지고 아래 두 비트가 3(눌린 단추 없음)이고 휠 비트(64)가 꺼진 것. 수식 키 비트(4·8·16)는 상관없다. 클릭·놓기(m)·끌기·휠은 아니다
const MOUSE_MOVE_ITEM = /\x1b\[<(\d{1,3});\d{1,5};\d{1,5}M/y;
const TERM_REPLY_STICKY = new RegExp(TERM_REPLY_ITEM.source, 'y');
// 사용자 입력이 아닌 글인가(순수): 전체가 터미널 자동 응답과 움직임 보고의 이어 붙임일 때만 true(둘이 섞여도 된다). markIn 을 건너뛸지 가리는 데 쓴다
function isPassiveTermInput(data) {
  if (typeof data !== 'string' || data.length === 0 || data.length > 4096) return false;
  let pos = 0;
  while (pos < data.length) {
    TERM_REPLY_STICKY.lastIndex = pos;
    let m = TERM_REPLY_STICKY.exec(data);
    if (m) { pos += m[0].length; continue; }
    MOUSE_MOVE_ITEM.lastIndex = pos;
    m = MOUSE_MOVE_ITEM.exec(data);
    if (!m) return false;
    const b = Number(m[1]);
    if (!(b < 128 && (b & 32) && (b & 3) === 3 && !(b & 64))) return false;
    pos += m[0].length;
  }
  return true;
}
// 대화 기록 파일의 끝부분 글 -> { role, at(밀리초) } | null. 마지막 비지 않은 줄 하나만 본다(talkLine 과 같은 검증). 해석하지 못하면 null.
// atStart: 이 글이 파일의 맨 처음부터인가(아니면 첫 줄이 잘렸을 수 있으므로 줄이 하나뿐일 때 믿지 않는다). at 은 기록의 초 단위 값을 밀리초로 바꾼다(상태 기록의 atMs 와 같은 단위)
function talkLast(text, atStart) {
  if (typeof text !== 'string') return null;
  const lines = text.split('\n');
  let i = lines.length - 1;
  while (i >= 0 && !lines[i].trim()) i--;
  if (i < 0) return null;
  if (i === 0 && atStart !== true) return null; // 앞이 잘려 줄 일부일 수 있다
  const c = talkLine(lines[i]);
  return c ? { role: c.role, at: c.at * 1000 } : null;
}
// 마지막 두 줄: { role, at(밀리초), prevRole, prevAt } | null. 앞 줄이 없거나 잘렸을 수 있거나(atStart 가 아니고 첫 줄) 해석하지 못하면 prevRole·prevAt 은 null. 마지막 줄은 talkLast 와 같은 규칙
function talkLastTwo(text, atStart) {
  const last = talkLast(text, atStart);
  if (!last) return null;
  const lines = text.split('\n');
  let i = lines.length - 1;
  while (i >= 0 && !lines[i].trim()) i--;
  let j = i - 1;
  while (j >= 0 && !lines[j].trim()) j--;
  let prev = null;
  if (j >= 0 && !(j === 0 && atStart !== true)) prev = talkLine(lines[j]);
  return { role: last.role, at: last.at, prevRole: prev ? prev.role : null, prevAt: prev ? prev.at * 1000 : null };
}
// 입력창이 글을 터미널에 넣어도 되는가. 보내기를 통과하는 조합은 "모든 조건이 맞을 때" 하나뿐이다. 애매하면 거부한다.
// 원칙: "방금 답변이 정상으로 끝났고 그 뒤로 터미널에 아무 입력도 없었다"가 확인될 때만 보낸다.
// c = { hasTerm, cc(Claude 화면), procName, knownName, hooked(훅으로 상태가 들어오는 세션), ux(화면에 그리는 상태), bg(백그라운드 작업 수), bracketed, quietMs, dirty,
//   rawState(상태 파일의 원래 기록 state; 낮추지 않은 값. 없으면 null), recAt(그 기록 시각, 밀리초 T), talkRole(대화 기록 마지막 줄의 role; 못 읽으면 null), talkAt(그 줄의 시각, 밀리초),
//   inAt(작업 공간 pty 에 마지막으로 쓴 시각, 밀리초; 없으면 0), startAt(pty 를 띄운 시각, 밀리초) }
//  -> { ok:true } | { ok:false, reason }. 이유의 우선순위는 검사 순서다:
//   nosession(터미널·Claude 화면 아님, 상태 모름) > notclaude(앞에 있는 것이 Claude 가 아님) > waiting > busy(표시 상태·백그라운드 작업·표시가 idle 이 아닐 때의 원래 기록) >
//   first(끝난 답변 없음·pty 가 기록보다 늦게 뜸) > failed(표시는 idle 인데 원래 기록이 idle 이 아님(중단된 턴 등)·그 시각의 assistant 줄 없음) > touched(답변 뒤 터미널 입력) > settling(출력이 아직 움직임) > draft(입력줄에 글)
const READ_TALK_SLACK_MS = 15000;
// 상태 기록 시각(recAt)은 훅이 파일을 다 쓴 시각이라 실제 턴 종료보다 조금 늦다. 그 틈의 입력이 "답변 앞"으로 판정되지 않게, 기록 시각보다 이만큼 앞선 입력까지 답변 뒤 입력으로 본다.
// 턴이 이보다 길다는 가정이다. 틀리면(더 짧은 턴) 잘못 거부하는 쪽이라 안전하다
const READ_IN_SLACK_MS = 2000; // idle 기록과 assistant 줄 시각이 이 안이어야 같은 턴의 끝으로 본다(Stop 훅이 둘을 거의 동시에 쓴다)
// @MX:ANCHOR [read-can-send] 쉬는 중 보내기를 해도 되는지 판정한다
// @MX:SPEC docs/specs/reading-view.md
// @MX:WARN 이 함수의 본문은 시험이 해시로 고정한다
// @MX:REASON 판정이 느슨해지면 셸이나 다른 프로그램에 글이 들어간다
function readCanSend(c) {
  const { hasTerm, cc, procName, knownName, hooked, ux, bg, bracketed, quietMs, dirty, rawState, recAt, talkRole, talkAt, inAt, startAt, talkUserAt } = c && typeof c === 'object' ? c : {};
  if (hasTerm !== true || cc !== true) return { ok: false, reason: 'nosession' };
  if (!isClaudeFront(procName, knownName)) return { ok: false, reason: 'notclaude' };
  if (ux === 'waiting') return { ok: false, reason: 'waiting' };
  if (ux === 'busy') return { ok: false, reason: 'busy' };
  if (typeof bg !== 'number' || !(bg >= 0)) return { ok: false, reason: 'nosession' };
  if (bg > 0) return { ok: false, reason: 'busy' }; // 백그라운드 작업이 끝나면 Claude 가 스스로 다음 턴을 시작할 수 있다(그 턴의 권한 확인 창이 입력을 받는다)
  if (ux !== 'idle' && rawState === 'waiting') return { ok: false, reason: 'waiting' }; // 표시 상태는 낮춰졌어도(effectiveAgent: busy 기록이 20초 조용하면 idle) 원래 기록이 busy·waiting 이면 보내지 않는다(권한 확인 창은 출력 없이 멈춘다). 표시가 idle 인 경우는 아래 failed 가 맡는다
  if (ux !== 'idle' && rawState === 'busy') return { ok: false, reason: 'busy' };
  if (hooked !== true) return { ok: false, reason: 'nosession' }; // 상태를 알 수 없는 세션
  if ((rawState === null || rawState === undefined) && ux === 'none') return { ok: false, reason: 'first' }; // 훅 기록이 아직 없다: 첫 메시지는 터미널에서
  if (ux === 'idle' && rawState !== 'idle') return { ok: false, reason: 'failed' }; // 표시는 idle 인데 원래 기록은 idle 이 아니다: 사용자가 Esc 로 중단한 턴 등(답변으로 끝나지 않았다)
  if (ux !== 'idle') return { ok: false, reason: 'nosession' }; // none·unknown·turnEnded 등
  if (bracketed !== true) return { ok: false, reason: 'nosession' };
  if (!Number.isFinite(recAt) || !Number.isFinite(startAt) || recAt < startAt) return { ok: false, reason: 'first' }; // 시각이 없거나, 이 pty 가 뜨기 전의 낡은 기록
  if (talkRole === null || talkRole === undefined) return { ok: false, reason: 'first' }; // 대화 기록이 없거나 읽지 못했다
  if (talkRole !== 'assistant' || !Number.isFinite(talkAt) || Math.abs(talkAt - recAt) > READ_TALK_SLACK_MS) return { ok: false, reason: 'failed' }; // 정상 종료(Stop)가 아니면 assistant 줄이 그 시각에 없다
  if (!Number.isFinite(inAt) || (inAt > recAt - READ_IN_SLACK_MS && !(Number.isFinite(talkUserAt) && talkUserAt <= talkAt && inAt < talkUserAt + 1000 && inAt < recAt && talkUserAt >= startAt - 1000))) return { ok: false, reason: 'touched' }; // 답변이 끝난 뒤 터미널에 입력이 있었다(읽기 입력 자신의 쓰기 포함)
  if (!(Number.isFinite(quietMs) && quietMs >= READY_QUIET_MS)) return { ok: false, reason: 'settling' };
  if (dirty !== false) return { ok: false, reason: 'draft' };
  return { ok: true };
}

// ---- 읽기 화면 우선 보내기: 읽기 입력창의 글이 터미널 입력줄보다 우선한다 ----
// readCanSend 가 touched(답변 뒤 터미널 입력)나 draft(입력줄에 쓰던 글 추측)로만 막는 경우의 진입 판정. 두 조건만 빼고 readCanSend 의 나머지 조건(세션·Claude 화면·waiting·busy·first·failed·settling)은 그대로 본다.
// 이 판정을 통과해도 곧바로 쓰지 않는다: main 의 readSendChecked 가 터미널 화면에서 입력줄 상자를 확인하고(선택 창·권한 질문이 떠 있으면 거부), 상자에 글이 남아 있으면 지운 뒤에 보낸다. readCanSend 본문은 건드리지 않는다
// @MX:WARN touched·draft 밖의 거부 이유를 풀지 않는다. 화면 확인 없이 이 판정만으로 쓰지 않는다
// @MX:REASON 답변 뒤에 사용자가 연 선택 창(`/model` 등)이나 원격 동의 질문에는 훅 기록이 없다. 화면 확인이 없으면 Enter 가 그 창에 들어간다
function readCanSendForce(c) {
  try {
    if (!c || typeof c !== 'object') return { ok: false, reason: 'nosession' };
    return readCanSend({ ...c, inAt: 0, dirty: false });
  } catch { return { ok: false, reason: 'nosession' }; }
}
// readCanSend 의 거부(r)를 읽기 화면 우선 보내기로 넘겨도 되는가(순수): 이유가 touched·draft 이고 readCanSendForce 가 통과할 때만
// 화면을 확인하며 보내는 길의 공통 조건(readFirstBase: claude 가 떠 있음 등)도 함께 본다: 그 길이 어차피 거부할 상태를 미리 통과시키지 않는다
function readForceOk(r, c) { return !!r && r.ok === false && (r.reason === 'touched' || r.reason === 'draft') && readCanSendForce(c).ok === true && readForceBase(c) === null; }
// 읽기 화면 우선 보내기의 공통 조건(순수): readFirstBase 에서 claudeUp 만 뺀다. 그 밖의 조건(이름 기억, waiting·busy, 붙여넣기 모드 등)은 그대로 본다.
// claudeUp 은 앱이 claude 를 기다리며 띄운 작업 공간(awaitClaude)에서만 참이 된다. 시작 때 되살린 작업 공간은 늘 거짓이다(실제 세션에서 확인).
// 뺄 수 있는 근거: readCanSendForce 가 통과했다 = 이 pty 가 뜬 뒤의 Stop 훅 기록과 답변 줄이 있다 = claude 가 이 pty 에서 떠 있었다
function readForceBase(c) { return c && typeof c === 'object' ? readFirstBase({ ...c, claudeUp: true }) : 'nosession'; }

// ---- 읽기 화면에서 화면을 확인하며 보내는 길(R34): 터미널을 열어야만 풀리던 거부를 화면 확인으로 대신한다 ----
// readCanSend 가 failed(답변으로 끝나지 않은 턴)·first(훅 기록 없음, 낡은 기록, 대화 기록 없음)·touched·draft 로 막거나, 백그라운드 작업만 남아 busy 로 막는 경우의 진입 판정. readCanSend·readCanSendFirst·readCanSendForce 의 본문은 건드리지 않는다.
// 훅이 아는 상태(waiting, 진행 중인 턴)는 그대로 거부한다. 훅이 모르는 상태(끊긴 턴, 시작 전, 백그라운드 작업 뒤)는 이 판정이 아니라 main 의 readSendChecked 가 터미널 화면으로 가린다: 빈 입력줄 상자가 보이고 `esc to interrupt` 와 선택 창 흔적이 없을 때만 쓴다
// @MX:ANCHOR [read-can-send-screen] 화면을 확인하며 보내는 길의 진입 판정
// @MX:SPEC docs/specs/reading-view.md
// @MX:WARN 화면 확인 없이 이 판정만으로 쓰지 않는다. waiting 과 진행 중인 턴을 풀지 않는다
// @MX:REASON 이 판정이 넘기는 상태에는 훅 기록이 없거나 낡았다. 권한 질문·폴더 신뢰 질문·선택 창이 떠 있는지는 화면만 안다
// 공통 조건(readFirstBase)에 넘길 문맥: claudeUp 과 백그라운드 작업 수를 보지 않게 바꾼다. claudeUp 을 대신하는 근거는 앞에 있는 프로세스가 기억한 claude 이름이라는 것과 화면의 입력줄 상자다. 백그라운드 작업이 다음 턴을 스스로 시작해 확인 창이 뜨는 경우는 Enter 직전 화면 확인이 가린다
function readScreenCtx(c) { return { ...c, claudeUp: true, bg: typeof c.bg === 'number' && c.bg > 0 ? 0 : c.bg }; }
function readScreenBase(c) { return c && typeof c === 'object' ? readFirstBase(readScreenCtx(c)) : 'nosession'; }
function readCanSendScreen(c) {
  try {
    if (!c || typeof c !== 'object') return { ok: false, reason: 'nosession' };
    const bad = readScreenBase(c); if (bad) return { ok: false, reason: bad };
    if (c.rawState === 'waiting') return { ok: false, reason: 'waiting' };
    if (c.ux !== 'idle' && c.ux !== 'none') return { ok: false, reason: 'nosession' };
    if (c.ux !== 'idle' && c.rawState === 'busy') return { ok: false, reason: 'busy' };
    if (!(Number.isFinite(c.quietMs) && c.quietMs >= READY_QUIET_MS)) return { ok: false, reason: 'settling' };
    return { ok: true };
  } catch { return { ok: false, reason: 'nosession' }; }
}
// readCanSend 의 거부(r)를 화면 확인 길로 넘겨도 되는가(순수): 이유가 failed·first·touched·draft 이거나, 백그라운드 작업만 남은 busy 일 때. 가라앉기(settling)는 보지 않는다(부르는 쪽이 readCanSendScreen 으로 다시 본다)
function readScreenOk(r, c) {
  if (!r || r.ok !== false || !c || typeof c !== 'object') return false;
  const bgOnly = r.reason === 'busy' && c.ux !== 'busy' && c.rawState !== 'busy' && typeof c.bg === 'number' && c.bg > 0;
  if (!(r.reason === 'failed' || r.reason === 'first' || r.reason === 'touched' || r.reason === 'draft' || bgOnly)) return false;
  const g = readCanSendScreen(c);
  return g.ok === true || g.reason === 'settling';
}

// ---- 읽기 화면 입력창: 세션의 첫 메시지만 다루는 길(readCanSend 는 이 경우 'first' 로 거부한다. 거기에는 손대지 않는다) ----
// 사전 판정(순수). 이 pty 를 띄운 뒤 훅 기록이 하나도 없고(rawState 없음·ux none), 앱이 claude 실행 줄을 쓴 뒤 pty 에 입력이 없고, 출력이 1초 이상 조용하고, claude 가 뜬 지 2초가 지났을 때만 ok.
// c = readCanSend 의 c + { inN(pty 입력 횟수, markIn 마다 오른다), launchInN(앱이 claude 실행 줄을 쓴 직후의 inN; 없으면 0), claudeUp, claudeUpAt(claudeUp 이 참이 된 시각), now }  -> { ok:true } | { ok:false, reason }
const READ_FIRST_QUIET_MS = 1000; const READ_FIRST_UP_MS = 2000; const READ_FIRST_LIVE_QUIET_MS = 150;
// Enter 직전에도 쓰는 공통 조건(1~4번과 백그라운드 작업·붙여넣기 모드). 거부 이유 또는 null
function readFirstBase(c) {
  const { hasTerm, cc, procName, knownName, claudeUp, hooked, ux, bg, bracketed } = c;
  if (hasTerm !== true || cc !== true) return 'nosession';
  if (!procBase(knownName) || !isClaudeFront(procName, knownName)) return 'notclaude'; // 이름 허용 목록만으로는 통과시키지 않는다
  if (ux === 'waiting') return 'waiting';
  if (ux === 'busy') return 'busy';
  if (typeof bg !== 'number' || !(bg >= 0)) return 'nosession';
  if (bg > 0) return 'busy';
  if (claudeUp !== true || hooked !== true) return 'nosession';
  if (bracketed !== true) return 'nosession';
  return null;
}
// @MX:ANCHOR [read-can-send-first] 첫 메시지 보내기를 해도 되는지 판정한다
// @MX:SPEC docs/specs/reading-view.md
function readCanSendFirst(c) {
  try {
    if (!c || typeof c !== 'object') return { ok: false, reason: 'nosession' };
    const bad = readFirstBase(c); if (bad) return { ok: false, reason: bad };
    const { rawState, ux, inN, launchInN, quietMs, dirty, claudeUpAt, now } = c;
    if ((rawState !== null && rawState !== undefined) || ux !== 'none') return { ok: false, reason: 'first' }; // 훅 기록이 이미 있다
    if (!Number.isSafeInteger(launchInN) || launchInN <= 0 || !Number.isSafeInteger(inN)) return { ok: false, reason: 'first' };
    if (inN !== launchInN) return { ok: false, reason: 'touched' }; // claude 실행 줄을 쓴 뒤 pty 에 입력이 있었다(밀리초 시각이 아니라 계속 오르는 횟수로 비교)
    if (!(Number.isFinite(quietMs) && quietMs >= READ_FIRST_QUIET_MS)) return { ok: false, reason: 'settling' };
    if (!Number.isFinite(claudeUpAt) || claudeUpAt <= 0 || !Number.isFinite(now) || now - claudeUpAt < READ_FIRST_UP_MS) return { ok: false, reason: 'settling' };
    if (dirty !== false) return { ok: false, reason: 'draft' };
    return { ok: true };
  } catch { return { ok: false, reason: 'nosession' }; }
}
// 화면 판정(순수). snap = { lines:[문자열], plain:[문자열], cursorX, cursorY, rows, cols }. plain 은 lines 와 같은 줄 수이고 흐린 글자(안내 글) 칸을 공백으로 바꾼 글이다.
// 경계선·커서·선택 창 흔적은 lines 로, 비어 있음과 글 비교는 plain 으로 본다. text 가 없으면 사전 확인(상자 안이 비어 있고 커서가 입력줄 표시 줄에 있어야 한다), 있으면 사후 확인(붙여넣은 글이 상자 안에 보여야 한다) -> { ok, why }
const PB_MAX_LINES = 1000; const PB_MAX_LINE = 2000; const PB_BOX_MAX = 30; const PB_FOLD_MIN = 800;
const pbNoWs = (s) => s.replace(/\s+/g, '');
// 상자 밖의 선택 창 흔적: 커서 표시가 붙은 번호 선택지, 숫자+쌍점 줄이 둘 이상 이어진 설문. 이유 문자열 또는 null(promptBoxCheck·promptBoxImages 가 같이 쓴다)
function pbOutsideTrace(lines, a, b) {
  let run = 0;
  for (let i = 0; i < lines.length; i++) {
    if (i >= a && i <= b) { run = 0; continue; }
    const t = lines[i].replace(/^[\s│]+/, '');
    if (/^[❯>]\s*\d+\s*[.)]/.test(t)) return 'choice';
    if ((t.match(/(?:^|\s)\d+:\s/g) || []).length >= 2) return 'survey'; // 한 줄에 `숫자: ` 가 둘 이상
    if (/^\d+:\s/.test(t)) { run++; if (run >= 2) return 'survey'; } else run = 0;
  }
  return null;
}
function promptBoxCheck(snap, text) {
  const no = (why) => ({ ok: false, why });
  try {
    if (!snap || typeof snap !== 'object' || !Array.isArray(snap.lines)) return no('shape');
    const { lines, cursorX, cursorY, rows, cols } = snap;
    if (lines.length < 1 || lines.length > PB_MAX_LINES) return no('size');
    if (!Number.isInteger(cursorX) || cursorX < 0 || !Number.isInteger(cursorY) || cursorY < 0 || cursorY >= lines.length) return no('shape');
    if (!Number.isInteger(rows) || rows < 1 || !Number.isInteger(cols) || cols < 1) return no('shape');
    for (const s of lines) { if (typeof s !== 'string') return no('shape'); if (s.length > PB_MAX_LINE) return no('size'); }
    const plain = snap.plain; // 흐린 글자 칸을 공백으로 바꾼 같은 줄들. 비어 있음·글 비교는 이것으로 본다(안내 글은 흐리고 입력된 글은 흐리지 않다)
    if (!Array.isArray(plain) || plain.length !== lines.length) return no('plain');
    for (const s of plain) { if (typeof s !== 'string') return no('shape'); if (s.length > PB_MAX_LINE) return no('size'); }
    const post = text !== undefined && text !== null;
    if (post && typeof text !== 'string') return no('shape');
    if (isPromptBorder(lines[cursorY])) return no('cursor');
    let a = -1; let b = -1;
    for (let i = cursorY - 1; i >= 0; i--) if (isPromptBorder(lines[i])) { a = i; break; }
    for (let i = cursorY + 1; i < lines.length; i++) if (isPromptBorder(lines[i])) { b = i; break; }
    if (a < 0 || b < 0) return no('border');
    if (b - a - 1 > PB_BOX_MAX || b - a - 1 < 1) return no('border');
    // 입력줄 표시: 위 경계선 바로 다음 줄이 > 또는 ❯ 로 시작한다(앞의 공백·│ 는 허용)
    const first = lines[a + 1].replace(/^[\s│]+/, '');
    if (!(first.startsWith('>') || first.startsWith('❯'))) return no('marker');
    if (first.length > 1 && !/[  ]/.test(first[1])) return no('marker'); // 표시 뒤는 공백(U+00A0 포함)이거나 줄 끝
    if (!post) { // 사전 확인: 상자 안은 정확히 한 줄이고, 커서는 입력줄 표시 바로 뒤(표시 칸 + 1 또는 + 2)에 있다
      if (b - a - 1 !== 1) return no('box');
      if (cursorY !== a + 1) return no('cursor');
      const col = lines[a + 1].length - first.length; // 표시 앞은 공백·│ 뿐(한 칸 글자)이라 글자 위치가 칸 위치다
      if (cursorX !== col + 1 && cursorX !== col + 2) return no('cursor');
    }
    const trace = pbOutsideTrace(lines, a, b); if (trace) return no(trace);
    const parts = [];
    for (let i = a + 1; i < b; i++) {
      let t = plain[i].replace(/^[\s│]+/, '');
      if (i === a + 1) t = (t.startsWith('>') || t.startsWith('❯')) ? t.slice(1) : '?' + t; // 입력줄 표시(plain 에 없으면 글이 남은 것으로 본다)
      parts.push(t.replace(/[\s│]+$/, ''));
    }
    const inner = pbNoWs(parts.join('\n'));
    if (!post) return inner === '' ? { ok: true, why: 'empty' } : no('notempty');
    const tl = text.split('\n'); const l1 = pbNoWs(tl[0]); if (!l1) return no('text');
    const oneLine = tl.length === 1;
    if (/^\[Pastedtext#\d+/.test(inner) && (!oneLine || Array.from(text).length >= PB_FOLD_MIN)) return { ok: true, why: 'folded' }; // 접힘 표시는 여러 줄이거나 800자 이상인 글에만
    if (oneLine) return inner === pbNoWs(text) ? { ok: true, why: 'same' } : no('mismatch'); // 한 줄 글: 공백을 뺀 전체가 같아야 한다(상자 안 줄바꿈은 이어 붙여 비교)
    const pre = Array.from(l1).length < 8 ? l1 + pbNoWs(tl[1]) : l1; // 여러 줄 글: 첫 줄 전체(8자 미만이면 둘째 줄까지)로 시작해야 한다
    return inner.startsWith(pre) ? { ok: true, why: 'prefix' } : no('mismatch');
  } catch { return no('shape'); }
}
// 터미널 입력 상자에 흐리게 뜬 추천 글(순수). snap 은 promptBoxCheck 가 받는 것과 같다 -> 문자열(없으면 ''). 예외를 던지지 않는다.
// promptBoxCheck 사전 확인(상자가 한 줄이고 plain 에서 비어 있으며 커서가 입력줄 표시 줄에 있다)이 통과할 때만 본다.
// 입력줄(커서 줄)의 lines 글에서 표시(❯ 또는 >)와 그 뒤 공백(U+00A0 포함)을 뗀 나머지가 후보다. plain 의 같은 자리는 비어 있다(= 전부 흐린 글자였다).
// 시작 안내(Try "…")·대기열 안내(Press up…)는 추천이 아니다. !·/·# 로 시작하는 글은 명령처럼 보낼 수 있으므로 채우지 않는다
const GHOST_MAX = 200;
function promptGhost(snap) {
  try {
    if (!promptBoxCheck(snap).ok) return '';
    const { lines, plain, cursorY } = snap;
    const first = lines[cursorY].replace(/^[\s│]+/, '');
    if (!(first.startsWith('>') || first.startsWith('❯'))) return '';
    const rest = first.slice(1).replace(/[\s│]+$/, '').replace(/^[\s  ]+/, '');
    if (rest === '') return '';
    const pl = plain[cursorY].replace(/^[\s│]+/, ''); // 표지 뒤가 모두 비어 있어야 한다(흐리지 않은 글이 있으면 쓰던 글이다)
    if (pbNoWs((pl.startsWith('>') || pl.startsWith('❯')) ? pl.slice(1) : '?' + pl).replace(/│/g, '') !== '') return '';
    const c = readCleanSend(rest); if (!c.ok) return '';
    const t = c.text.replace(/\s+/g, ' ').trim();
    if (t === '' || t.length > GHOST_MAX) return '';
    if (t.startsWith('Try "') || t.startsWith('Press up') || '!/#'.includes(t[0])) return '';
    return t;
  } catch { return ''; }
}
// 이미지 붙이기용 화면 판정(순수). 상자 안 글(plain, 공백 제외)이 `[Image #N]` 표시 count 개로만 이뤄졌는지(text 가 있으면 표시 count 개 + 글인지) 본다.
// 경계선·커서(상자 안)·상자 밖 선택 창 흔적은 promptBoxCheck 와 같다. 글 비교 규칙도 promptBoxCheck 의 사후 확인과 같다 -> { ok, why }
const PB_IMG_ONE = /^\[Image#\d+\]/;
function promptBoxImages(snap, count, text) {
  const no = (why) => ({ ok: false, why });
  try {
    if (!Number.isInteger(count) || count < 1 || count > 20) return no('count');
    if (!snap || typeof snap !== 'object' || !Array.isArray(snap.lines)) return no('shape');
    const { lines, cursorX, cursorY, rows, cols } = snap;
    if (lines.length < 1 || lines.length > PB_MAX_LINES) return no('size');
    if (!Number.isInteger(cursorX) || cursorX < 0 || !Number.isInteger(cursorY) || cursorY < 0 || cursorY >= lines.length) return no('shape');
    if (!Number.isInteger(rows) || rows < 1 || !Number.isInteger(cols) || cols < 1) return no('shape');
    for (const s of lines) { if (typeof s !== 'string') return no('shape'); if (s.length > PB_MAX_LINE) return no('size'); }
    const plain = snap.plain;
    if (!Array.isArray(plain) || plain.length !== lines.length) return no('plain');
    for (const s of plain) { if (typeof s !== 'string') return no('shape'); if (s.length > PB_MAX_LINE) return no('size'); }
    if (text !== undefined && text !== null && typeof text !== 'string') return no('shape');
    const hasText = typeof text === 'string' && text !== '';
    if (isPromptBorder(lines[cursorY])) return no('cursor');
    let a = -1; let b = -1;
    for (let i = cursorY - 1; i >= 0; i--) if (isPromptBorder(lines[i])) { a = i; break; }
    for (let i = cursorY + 1; i < lines.length; i++) if (isPromptBorder(lines[i])) { b = i; break; }
    if (a < 0 || b < 0) return no('border');
    if (b - a - 1 > PB_BOX_MAX || b - a - 1 < 1) return no('border');
    const first = lines[a + 1].replace(/^[\s│]+/, '');
    if (!(first.startsWith('>') || first.startsWith('❯'))) return no('marker');
    if (first.length > 1 && !/[  ]/.test(first[1])) return no('marker');
    const trace =pbOutsideTrace(lines, a, b); if (trace) return no(trace);
    const parts = [];
    for (let i = a + 1; i < b; i++) {
      let t = plain[i].replace(/^[\s│]+/, '');
      if (i === a + 1) t = (t.startsWith('>') || t.startsWith('❯')) ? t.slice(1) : '?' + t;
      parts.push(t.replace(/[\s│]+$/, ''));
    }
    let rest = pbNoWs(parts.join('\n')); let k = 0;
    for (let m = PB_IMG_ONE.exec(rest); m; m = PB_IMG_ONE.exec(rest)) { k++; rest = rest.slice(m[0].length); }
    if (k !== count) return no('count');
    if (!hasText) return rest === '' ? { ok: true, why: 'images' } : no('extra');
    const tl = text.split('\n'); const l1 = pbNoWs(tl[0]); if (!l1) return no('text');
    const oneLine = tl.length === 1;
    if (/^\[Pastedtext#\d+/.test(rest) && (!oneLine || Array.from(text).length >= PB_FOLD_MIN)) return { ok: true, why: 'folded' };
    if (oneLine) return rest === pbNoWs(text) ? { ok: true, why: 'same' } : no('mismatch');
    const pre = Array.from(l1).length < 8 ? l1 + pbNoWs(tl[1]) : l1;
    return rest.startsWith(pre) ? { ok: true, why: 'prefix' } : no('mismatch');
  } catch { return no('shape'); }
}
// 붙여넣은 뒤 Enter 를 보낼지 가리는 판단(순수). s = { elapsedMs, now, pasteAt, lastOutputAt, boxOk, ctx(readCtxOf 와 같은 모양), sameWs, sameTerm, ptyInN, firstPasteInN, snapAt(그 화면을 요청하기 직전 시각; 출력은 그보다 먼저여야 한다) }
// -> { act:'send' } | { act:'wait' } | { act:'fail', why }. 실패 조건(작업 공간·pty 바뀜, 붙여넣기 뒤 다른 입력, 세션 조건 깨짐)이 먼저, 그다음 준비 여부, 마지막에 시간 초과
const READ_FIRST_WAIT_MS = 1500; const READ_FIRST_POLL_MS = 50;
function firstSendVerdict(s) {
  try {
    if (!s || typeof s !== 'object') return { act: 'fail', why: 'shape' };
    if (s.sameWs !== true) return { act: 'fail', why: 'workspace' };
    if (s.sameTerm !== true) return { act: 'fail', why: 'pty' };
    if (!Number.isSafeInteger(s.ptyInN) || !Number.isSafeInteger(s.firstPasteInN) || s.ptyInN !== s.firstPasteInN) return { act: 'fail', why: 'input' }; // 붙여넣은 뒤 pty 입력이 없었다(횟수 비교)
    const bad = s.ctx && typeof s.ctx === 'object' ? readFirstBase(s.ctx) : 'nosession'; // dirty 는 보지 않는다: 앱이 방금 붙여넣어 참이다
    if (bad) return { act: 'fail', why: bad };
    const ready = Number.isFinite(s.lastOutputAt) && Number.isFinite(s.pasteAt) && s.lastOutputAt > s.pasteAt && Number.isFinite(s.snapAt) && s.lastOutputAt < s.snapAt && Number.isFinite(s.now) && s.now - s.lastOutputAt >= READ_FIRST_LIVE_QUIET_MS && s.boxOk === true;
    if (ready) return { act: 'send' };
    if (!Number.isFinite(s.elapsedMs) || s.elapsedMs >= READ_FIRST_WAIT_MS) return { act: 'fail', why: 'timeout' };
    return { act: 'wait' };
  } catch { return { act: 'fail', why: 'shape' }; }
}

// ---- 읽기 화면 입력창: 작업 중 보내기(Claude Code 의 대기열에 넣기)와 지금 보내기 ----
// 원칙: 앱은 권한 확인 창·선택 창에 사용자 대신 답하지 않는다. 확신이 없으면 보내지 않는다. 위 readCanSend·readCanSendFirst 는 건드리지 않고 새 함수로 만든다.
const READ_BUSY_TOOL_MS = 3000; // 짝 없는 pre(열린 도구 호출)가 이보다 새것이면 권한 확인 창이 막 뜨는 중일 수 있다
const READ_BUSY_WAIT_MS = 1500; const READ_BUSY_POLL_MS = 50;
const READ_NOW_KEY = '\x18\x13'; // Ctrl+X Ctrl+S: 대기열의 글을 지금 보낸다(진행 중인 작업은 멈춘다)
// 활동 기록 항목({ done, at(밀리초) })에서 짝(post)이 없는 pre 가운데 가장 새 것의 나이(밀리초). 짝 없는 pre 가 없으면 Infinity, 입력이 틀리면 NaN
function actOpenPreAge(items, now) {
  try {
    if (!Array.isArray(items) || !Number.isFinite(now)) return NaN;
    let newest = -Infinity;
    for (const it of items) {
      if (!it || typeof it !== 'object' || it.done === true) continue;
      if (!Number.isFinite(it.at)) return NaN; // 시각을 모르는 열린 호출: 모른다고 본다
      if (it.at > newest) newest = it.at;
    }
    return newest === -Infinity ? Infinity : now - newest;
  } catch { return NaN; }
}
// 작업 중 보내기의 판정(순수). c = readCtxOf 의 값 + { openPreAge(actOpenPreAge 의 결과; 활동 기록을 못 읽었으면 NaN·없음), precompact(대화 압축 중) }.
// o.afterPaste 가 참이면 dirty 를 보지 않는다(앱이 방금 붙여넣어 참이다). -> { ok:true } | { ok:false, reason }
// 이유: nosession·notclaude·waiting(어떤 경우에도 통과 못 함)·busy(작업 중이 아니거나 백그라운드 작업뿐)·first(상태 기록이 이 pty 보다 앞섬)·draft·busy-tool(열린 도구 호출이 새것)·busy-noact(활동 기록 못 읽음)
// @MX:ANCHOR [read-can-send-busy] 작업 중 보내기를 해도 되는지 판정한다
// @MX:SPEC docs/specs/reading-view.md
// @MX:WARN 이 함수의 본문은 시험이 해시로 고정한다
// @MX:REASON 권한 확인 창이 떠 있을 때 Enter 나 글이 들어가 기본 선택지가 사용자 대신 눌린다(R6)
function readCanSendBusy(c, o) {
  try {
    if (!c || typeof c !== 'object') return { ok: false, reason: 'nosession' };
    const { hasTerm, cc, procName, knownName, claudeUp, hooked, bracketed, ux, rawState, bg, recAt, startAt, dirty, openPreAge, precompact } = c;
    if (hasTerm !== true || cc !== true) return { ok: false, reason: 'nosession' };
    if (!procBase(knownName) || !isClaudeFront(procName, knownName)) return { ok: false, reason: 'notclaude' };
    if (ux === 'waiting' || rawState === 'waiting') return { ok: false, reason: 'waiting' }; // 권한 확인 창은 어떤 경우에도 건드리지 않는다
    if (claudeUp !== true || hooked !== true || bracketed !== true) return { ok: false, reason: 'nosession' };
    if (precompact === true) return { ok: false, reason: 'busy' }; // 대화를 압축하는 중
    if (rawState !== 'busy' || ux !== 'busy') return { ok: false, reason: 'busy' }; // 두 값이 모두 busy 일 때만. 백그라운드 작업(bg)만 남은 경우·끝난 턴은 통과하지 않는다
    if (typeof bg !== 'number' || !(bg >= 0)) return { ok: false, reason: 'nosession' };
    if (!Number.isFinite(recAt) || !Number.isFinite(startAt) || recAt < startAt) return { ok: false, reason: 'first' }; // 상태 기록이 이 pty 가 뜨기 전의 것이다
    if (!(o && o.afterPaste === true) && dirty !== false) return { ok: false, reason: 'draft' };
    if (typeof openPreAge !== 'number' || Number.isNaN(openPreAge)) return { ok: false, reason: 'busy-noact' };
    if (openPreAge < READ_BUSY_TOOL_MS) return { ok: false, reason: 'busy-tool' };
    return { ok: true };
  } catch { return { ok: false, reason: 'nosession' }; }
}
// 작업 중에 대기열에 넣지 않는 글(순수): 슬래시 명령이면 'busycmd', 이미지 첨부가 있으면 'busyatt', 그 밖은 ''. 단추를 미리 잠그고 이유를 알리는 데 쓴다(보내기 규칙은 그대로다)
function readBusyBlock(raw, attCount) {
  if (typeof raw === 'string' && /^\s*\//.test(raw)) return 'busycmd';
  return Number.isInteger(attCount) && attCount > 0 ? 'busyatt' : '';
}
// 붙여넣은 뒤 Enter 를 보낼지 가리는 판단(순수). s = { elapsedMs, boxOk(promptBoxCheck(snap, text) 결과), ctx, sameWs, sameTerm, ptyInN, pasteInN }
// -> { act:'send' } | { act:'wait' } | { act:'stop', why }. 조용함은 요구하지 않는다(작업 중에는 출력이 계속된다). 호출한 쪽은 화면을 받은 같은 틱에서 곧바로 \r 을 쓴다
function busySendVerdict(s) {
  try {
    if (!s || typeof s !== 'object') return { act: 'stop', why: 'shape' };
    if (s.sameWs !== true) return { act: 'stop', why: 'workspace' };
    if (s.sameTerm !== true) return { act: 'stop', why: 'pty' };
    if (!Number.isSafeInteger(s.ptyInN) || !Number.isSafeInteger(s.pasteInN) || s.ptyInN !== s.pasteInN) return { act: 'stop', why: 'input' };
    const r = readCanSendBusy(s.ctx, { afterPaste: true });
    if (!r.ok) return { act: 'stop', why: r.reason };
    if (s.boxOk === true) return { act: 'send' };
    if (!Number.isFinite(s.elapsedMs) || s.elapsedMs >= READ_BUSY_WAIT_MS) return { act: 'stop', why: 'timeout' };
    return { act: 'wait' };
  } catch { return { act: 'stop', why: 'shape' }; }
}
// 화면 글(lines)에 지금 보내기 키 안내(`ctrl+x ctrl+s`)가 있는가
const QUEUE_LINE_RE = /^\s*⎿\s+Queued\b.{0,40}ctrl\+x ctrl\+s to send now\s*$/; // 대기열 표시 줄의 모양 그대로일 때만(대화 글에 든 같은 낱말은 맞지 않는다)
// 작업 중 길로 보내기에는 위험한 글: 아주 짧거나 숫자·y·n 뿐이면 선택 창의 단축키로 읽힐 수 있다
function busyTextRisky(text) { const t = typeof text === 'string' ? text.trim() : ''; return t.length <= 3 || /^[\s0-9yYnN.]+$/.test(t); }
function queueKeyShown(lines) {
  try { return Array.isArray(lines) && lines.length <= PB_MAX_LINES && lines.some((l) => typeof l === 'string' && l.length <= PB_MAX_LINE && QUEUE_LINE_RE.test(l)); } catch { return false; }
}
// 대기열에 넣은 뒤 지금 보내기 키를 쓸지 가리는 판단(순수). s = { elapsedMs, boxOk(promptBoxCheck(snap) 결과), keyShown(queueKeyShown), ctx, sameWs, sameTerm, ptyInN, queuedInN }
// 상태가 busy 가 아니게 되면(턴이 끝나 대기열의 글이 자동으로 갔다) 키를 쓰지 않는다 -> { act:'send' } | { act:'wait' } | { act:'stop', why }
function nowSendVerdict(s) {
  try {
    if (!s || typeof s !== 'object') return { act: 'stop', why: 'shape' };
    if (s.sameWs !== true) return { act: 'stop', why: 'workspace' };
    if (s.sameTerm !== true) return { act: 'stop', why: 'pty' };
    if (!Number.isSafeInteger(s.ptyInN) || !Number.isSafeInteger(s.queuedInN) || s.ptyInN !== s.queuedInN) return { act: 'stop', why: 'input' };
    const r = readCanSendBusy(s.ctx, { afterPaste: true });
    if (!r.ok) return { act: 'stop', why: r.reason };
    if (s.boxOk === true && s.keyShown === true) return { act: 'send' };
    if (!Number.isFinite(s.elapsedMs) || s.elapsedMs >= READ_BUSY_WAIT_MS) return { act: 'stop', why: 'timeout' };
    return { act: 'wait' };
  } catch { return { act: 'stop', why: 'shape' }; }
}

// ---- 읽기 화면 Esc 로 멈추기와 멈춘 뒤 보내기 ----
// 원칙: 앱은 권한 확인 창·선택 창에 사용자 대신 답하지 않는다(그 창에서 Esc 는 거절이다). 확신이 없으면 \x1b 을 쓰지 않는다. 아래 함수는 모두 순수이고 예외를 던지지 않으며, 애매하면 거부한다
const STOP_KEY_RE = /esc to interrupt/i; const STOP_KEY_ABOVE = 10; const STOP_KEY_BELOW = 6; // 입력 상자 위 10줄·아래 6줄 안의 줄만 본다(대화 글의 같은 낱말을 줄이려는 거름)
const READ_STOP_WAIT_MS = 2000; const READ_STOP_POLL_MS = 50; const READ_STOP_GAP_MS = 1000; const READ_STOP_SNAP_MS = 60;
const READ_STOP_ESC = '\x1b'; const READ_STOP_CLEAR = '\x03'; // Esc 한 번 / Ctrl+C 한 번(상자에 글이 있을 때 전부 비운다)
// 화면 줄(lines)에서 상자 경계선(a: 위, b: 아래 줄 번호) 밖 가까운 줄에 `esc to interrupt` 가 있는가
function stopKeyShown(lines, a, b) {
  try {
    if (!Array.isArray(lines) || lines.length > PB_MAX_LINES || !Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b <= a || b >= lines.length) return false;
    for (let i = Math.max(0, a - STOP_KEY_ABOVE); i <= Math.min(lines.length - 1, b + STOP_KEY_BELOW); i++) {
      if (i >= a && i <= b) continue;
      const s = lines[i];
      if (typeof s === 'string' && s.length <= PB_MAX_LINE && STOP_KEY_RE.test(s)) return true;
    }
    return false;
  } catch { return false; }
}
// 화면 줄(lines)의 상자 밖 모든 줄(가까운 줄만이 아니다)에 `esc to interrupt` 가 있는가. 멈춤 확인("사라졌다")이 쓴다
function stopKeyAnywhere(lines, a, b) {
  try {
    if (!Array.isArray(lines) || lines.length > PB_MAX_LINES || !Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b <= a || b >= lines.length) return true; // 모르면 있는 것으로 본다
    for (let i = 0; i < lines.length; i++) {
      if (i >= a && i <= b) continue;
      const s = lines[i];
      if (typeof s !== 'string' || s.length > PB_MAX_LINE || STOP_KEY_RE.test(s)) return true;
    }
    return false;
  } catch { return true; }
}
// 화면 사진의 멈추기용 판독 -> { box: 'none'|'empty'|'filled', key, any }. key 는 상자 가까운 줄만 본 값(멈추기 전 "보인다"), any 는 상자 밖 모든 줄을 본 값(멈춤 확인 "사라졌다"). empty 는 promptBoxCheck(snap).ok 와 같다(상자가 비고 커서가 입력줄). filled 는 상자 안에 흐리지 않은 글이 있다. 그 밖(상자를 못 찾음·선택 창 흔적·모양 이상)은 { box:'none', key:false } (any 없음)
function stopScreenState(snap) {
  const none = { box: 'none', key: false };
  try {
    if (!snap || typeof snap !== 'object' || !Array.isArray(snap.lines) || !Array.isArray(snap.plain) || snap.plain.length !== snap.lines.length) return none;
    const { lines, plain, cursorY } = snap;
    if (lines.length < 1 || lines.length > PB_MAX_LINES || !Number.isInteger(cursorY) || cursorY < 0 || cursorY >= lines.length) return none;
    for (let i = 0; i < lines.length; i++) if (typeof lines[i] !== 'string' || typeof plain[i] !== 'string' || lines[i].length > PB_MAX_LINE || plain[i].length > PB_MAX_LINE) return none;
    if (isPromptBorder(lines[cursorY])) return none;
    let a = -1; let b = -1;
    for (let i = cursorY - 1; i >= 0; i--) if (isPromptBorder(lines[i])) { a = i; break; }
    for (let i = cursorY + 1; i < lines.length; i++) if (isPromptBorder(lines[i])) { b = i; break; }
    if (a < 0 || b < 0 || b - a - 1 > PB_BOX_MAX || b - a - 1 < 1) return none;
    const first = lines[a + 1].replace(/^[\s│]+/, '');
    if (!(first.startsWith('>') || first.startsWith('❯'))) return none;
    if (pbOutsideTrace(lines, a, b)) return none;
    const key = stopKeyShown(lines, a, b); const any = stopKeyAnywhere(lines, a, b);
    if (promptBoxCheck(snap).ok) return { box: 'empty', key, any };
    for (let i = a + 1; i < b; i++) if (/^[❯>]\s*\d+\s*[.)]/.test(lines[i].replace(/^[\s│]+/, ''))) return none; // 상자 안에 커서 표시가 붙은 번호 선택지가 있다: 입력줄이 아니라 선택 창일 수 있다. 쓰던 글로 보지 않는다(지우는 Ctrl+C 를 쓰지 않게)
    const parts = [];
    for (let i = a + 1; i < b; i++) {
      let t = plain[i].replace(/^[\s│]+/, '');
      if (i === a + 1) t = (t.startsWith('>') || t.startsWith('❯')) ? t.slice(1) : '?' + t;
      parts.push(t.replace(/[\s│]+$/, ''));
    }
    return pbNoWs(parts.join('\n')) !== '' ? { box: 'filled', key, any } : none;
  } catch { return none; }
}
// 멈추기를 시작해도 되는가(순수). c = readCtxBusy 와 같은 값(openPreAge·precompact 포함) -> { ok:true } | { ok:false, reason }
// 이유: nosession·notclaude·waiting·not-busy(표시와 원래 기록이 모두 busy 가 아님·대화 압축 중)·first·busy-noact(활동 기록 못 읽음)·busy-tool(열린 도구 호출이 3초보다 새것)
// @MX:ANCHOR [read-stop-verdict] Esc 멈춤을 해도 되는지 판정한다
// @MX:SPEC docs/specs/reading-view.md
function stopVerdict(c) {
  try {
    if (!c || typeof c !== 'object') return { ok: false, reason: 'nosession' };
    const { hasTerm, cc, procName, knownName, hooked, ux, rawState, recAt, startAt, openPreAge, precompact } = c;
    if (hasTerm !== true || cc !== true) return { ok: false, reason: 'nosession' };
    if (!procBase(knownName) || !isClaudeFront(procName, knownName)) return { ok: false, reason: 'notclaude' };
    if (ux === 'waiting' || rawState === 'waiting') return { ok: false, reason: 'waiting' }; // 권한 확인 창에 앱이 답하지 않는다
    if (hooked !== true) return { ok: false, reason: 'nosession' };
    if (precompact === true) return { ok: false, reason: 'not-busy' };
    if (rawState !== 'busy' || ux !== 'busy') return { ok: false, reason: 'not-busy' };
    if (!Number.isFinite(recAt) || !Number.isFinite(startAt) || recAt < startAt) return { ok: false, reason: 'first' };
    if (typeof openPreAge !== 'number' || Number.isNaN(openPreAge)) return { ok: false, reason: 'busy-noact' };
    if (openPreAge < READ_BUSY_TOOL_MS) return { ok: false, reason: 'busy-tool' };
    return { ok: true };
  } catch { return { ok: false, reason: 'nosession' }; }
}
// 쓴 Esc 가 먹었는지 가리는 판단(순수). s = { elapsedMs, state(stopScreenState), sameWs, sameTerm, ptyInN, writeInN } -> { act:'done', box } | { act:'wait' } | { act:'fail', why }
// 끝난 조건: `esc to interrupt` 가 상자 밖 모든 줄에서 사라졌고 입력 상자가 보인다(box 가 empty 또는 filled). 앱이 쓴 Esc 뒤에 다른 pty 입력이 있었으면 실패
function stopConfirmVerdict(s) {
  try {
    if (!s || typeof s !== 'object') return { act: 'fail', why: 'shape' };
    if (s.sameWs !== true) return { act: 'fail', why: 'workspace' };
    if (s.sameTerm !== true) return { act: 'fail', why: 'pty' };
    if (!Number.isSafeInteger(s.ptyInN) || !Number.isSafeInteger(s.writeInN) || s.ptyInN !== s.writeInN) return { act: 'fail', why: 'input' };
    const st = s.state;
    if (st && typeof st === 'object' && st.key === false && st.any === false && (st.box === 'empty' || st.box === 'filled')) return { act: 'done', box: st.box }; // any: 상자 밖 모든 줄에서 사라졌다
    if (!Number.isFinite(s.elapsedMs) || s.elapsedMs >= READ_STOP_WAIT_MS) return { act: 'fail', why: 'timeout' };
    return { act: 'wait' };
  } catch { return { act: 'fail', why: 'shape' }; }
}
// 멈춤이 아직 유효한가(순수). ctx = readCtxOf 의 값, stop = { okAt(멈춤 확인 시각), inN(그때의 pty 입력 횟수), sameTerm }.
// 아래가 모두 참일 때만: 확인 시각이 있고, 같은 pty 이고, 그 뒤로 새 상태 기록이 없고(recAt <= okAt), 원래 기록이 busy 이고, 앱이 쓴 것 말고 입력이 없었다
function stopValid(ctx, stop) {
  try {
    if (!ctx || typeof ctx !== 'object' || !stop || typeof stop !== 'object') return false;
    if (!Number.isFinite(stop.okAt) || stop.okAt <= 0 || stop.sameTerm !== true) return false;
    if (!Number.isFinite(ctx.recAt) || ctx.recAt > stop.okAt) return false;
    if (ctx.rawState !== 'busy') return false;
    if (!Number.isSafeInteger(ctx.inN) || !Number.isSafeInteger(stop.inN) || ctx.inN !== stop.inN) return false;
    return true;
  } catch { return false; }
}
// 멈춤이 유효하면 표시 상태만 idle 로 합성한다(sessCtx 와 같은 방식. rawState 는 그대로). 아니면 같은 객체
function stoppedCtx(ctx, stop) { return stopValid(ctx, stop) ? { ...ctx, ux: 'idle' } : ctx; }
// Ctrl+C 로 상자를 비워도 되는가(순수): 상자의 글이 방금 보낸 글과 "같다"(why === 'same')고 확인될 때만. folded(접힘 표시)·prefix(여러 줄의 앞머리만 같음)는 글이 남은 것으로 본다
function stopClearOk(snap, text) {
  try { const r = promptBoxCheck(snap, text); return r.ok === true && r.why === 'same'; } catch { return false; }
}
// 멈춘 턴의 기록은 busy 라 bgCount 가 늘 0 이다: 하위 작업 폴더의 항목 수(n)를 bg 로 합친 문맥(순수). n 이 정수가 아니면 1 로 본다(거부 쪽)
function ctxWithSubs(ctx, n) {
  try {
    const k = Number.isSafeInteger(n) && n >= 0 ? n : 1;
    if (!ctx || typeof ctx !== 'object') return ctx;
    const bg = typeof ctx.bg === 'number' && ctx.bg >= 0 ? ctx.bg : 0;
    return k > 0 ? { ...ctx, bg: Math.max(bg, k) } : ctx;
  } catch { return ctx; }
}
// 멈춘 뒤 보내기의 진입 판정(순수). readCanSend 가 busy 로 막아도 멈춤이 유효하면 화면을 확인하며 보내는 길로 간다. 화면 확인(`esc to interrupt` 없음·상자 비어 있음)은 호출한 쪽이 따로 한다
// 이유: stop-invalid(멈춤이 유효하지 않다: 기존 길로)·nosession·notclaude·waiting·busy(백그라운드 작업·압축 중)·settling(출력이 1초 안에 움직임)·draft
// @MX:WARN 권한 창이 떠 있을 때 Esc 가 들어가지 않게 하는 규칙을 느슨하게 하지 않는다
// @MX:REASON Esc 가 들어가면 권한 창의 거절이 사용자 대신 눌린다(R6)
function readCanSendStopped(ctx, stop) {
  try {
    if (!stopValid(ctx, stop)) return { ok: false, reason: 'stop-invalid' };
    const { hasTerm, cc, procName, knownName, claudeUp, hooked, bracketed, ux, rawState, bg, quietMs, dirty, precompact } = ctx;
    if (hasTerm !== true || cc !== true) return { ok: false, reason: 'nosession' };
    if (!procBase(knownName) || !isClaudeFront(procName, knownName)) return { ok: false, reason: 'notclaude' };
    if (ux === 'waiting' || rawState === 'waiting') return { ok: false, reason: 'waiting' };
    if (claudeUp !== true || hooked !== true || bracketed !== true) return { ok: false, reason: 'nosession' };
    if (precompact === true) return { ok: false, reason: 'busy' };
    if (typeof bg !== 'number' || !(bg >= 0)) return { ok: false, reason: 'nosession' };
    if (bg > 0) return { ok: false, reason: 'busy' };
    if (!(Number.isFinite(quietMs) && quietMs >= READ_FIRST_QUIET_MS)) return { ok: false, reason: 'settling' };
    if (dirty !== false) return { ok: false, reason: 'draft' };
    return { ok: true };
  } catch { return { ok: false, reason: 'nosession' }; }
}
// 대화 기록 꼬리 글에서 마지막 줄이 user 이고 글이 온전할 때만 그 글을 돌려준다(없으면 null)
function talkLastUserText(text, atStart) {
  try {
    if (typeof text !== 'string') return null;
    const lines = text.split('\n');
    let i = lines.length - 1;
    while (i >= 0 && !lines[i].trim()) i--;
    if (i < 0 || (i === 0 && atStart !== true)) return null;
    const c = talkLine(lines[i]);
    return c && c.role === 'user' && !c.cut && !c.lost && c.text.trim() !== '' && !talkUserSys(c.text) ? c.text : null;
  } catch { return null; }
}

// ---- 읽기 화면 사용 횟수(내용 없이 날짜별 횟수만): { v:1, days: { 'YYYY-MM-DD': { on, sent } } } ----
const READ_STATS_KEEP_DAYS = 60;
const READ_STATS_MAX = 1000000; // 한 값의 상한
const READ_STATS_FILE_MAX = 64 * 1024; // 파일 크기 상한(넘으면 빈 것으로 본다)
const READ_STATS_DAY_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
// 지역 시간의 YYYY-MM-DD
function readDayKey(date) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
const readStatsInt = (v) => Number.isSafeInteger(v) && v >= 0;
// 글 -> 검증된 구조. 깨졌거나 모양이 틀리면 빈 구조. 정수가 아닌 값·날짜 모양이 아닌 키·__proto__ 는 버린다
function readStatsParse(text) {
  const out = { v: 1, days: Object.create(null) };
  let o = null;
  try { o = typeof text === 'string' ? JSON.parse(text) : null; } catch { o = null; }
  if (!o || typeof o !== 'object' || Array.isArray(o) || o.v !== 1 || !o.days || typeof o.days !== 'object' || Array.isArray(o.days)) return { v: 1, days: {} };
  for (const k of Object.keys(o.days)) {
    if (!READ_STATS_DAY_RE.test(k)) continue;
    const e = o.days[k];
    if (!e || typeof e !== 'object' || Array.isArray(e)) continue;
    const g = (v) => (readStatsInt(v) ? Math.min(v, READ_STATS_MAX) : 0);
    out.days[k] = { on: g(e.on), sent: g(e.sent), surf: g(e.surf), fill: g(e.fill) };
  }
  return { v: 1, days: { ...out.days } };
}
// key 가 on|sent|surf|fill 일 때만 그날 값에 1 을 더하고 keepDays 보다 오래된 날을 지운 새 객체를 돌려준다(입력은 바꾸지 않는다)
function readStatsBump(stats, day, key, keepDays = READ_STATS_KEEP_DAYS) {
  const src = readStatsParse(JSON.stringify(stats));
  if ((key !== 'on' && key !== 'sent' && key !== 'surf' && key !== 'fill') || typeof day !== 'string' || !READ_STATS_DAY_RE.test(day)) return src;
  const cur = src.days[day] || { on: 0, sent: 0, surf: 0, fill: 0 };
  src.days[day] = { ...cur, [key]: Math.min(cur[key] + 1, READ_STATS_MAX) };
  const keep = Object.keys(src.days).sort().reverse().slice(0, Number.isSafeInteger(keepDays) && keepDays > 0 ? keepDays : READ_STATS_KEEP_DAYS);
  const days = {};
  for (const k of keep.sort()) days[k] = src.days[k];
  return { v: 1, days };
}
// 파일 읽기(일반 파일만, 심볼릭 링크·큰 파일·없음이면 빈 구조)
function readStatsLoad(file) {
  const fs = require('fs');
  try {
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.size > READ_STATS_FILE_MAX) return { v: 1, days: {} };
    return readStatsParse(fs.readFileSync(file, 'utf8'));
  } catch { return { v: 1, days: {} }; }
}
// 파일 쓰기(임시 파일 + 이름 바꾸기, 모드 600). 실패하면 false
function readStatsSave(file, stats) { return writeJsonAtomic(file, readStatsParse(JSON.stringify(stats)), 'read-stats'); }

// ---- 마크다운 해석(읽기 화면용). 글 -> 블록 목록. 렌더러는 textContent 로만 그리므로 이스케이프하지 않는다 ----
const MD_INPUT_MAX = 512 * 1024; // 입력 길이 상한. UTF-16 코드 단위 기준이라 글자 수와 다를 수 있다(넘는 뒷부분은 버린다)
const MD_BLOCK_MAX = 210000; // 블록 개수 상한. 아래 한도들은 기록 훅이 남기는 답변 한 편(200000자, UTF-16 으로 많아야 400000 단위)이 닿지 않는 값이다: 읽기 화면은 받은 답변을 다 그린다
const MD_TABLE_COLS = 40; // 표 열 상한
const MD_TABLE_ROWS = 205000; // 표 행 상한(머리줄 제외)
const MD_CODE_LINES = 410000; // 코드 블록 줄 상한
const MD_PIECE_MAX = 410000; // 조각 v 와 코드 text 글자 상한
const MD_LANG_MAX = 40;
const MD_CELLS_MAX = 410000; // 표 칸 총수 상한(모든 표 합계, 머리줄 포함)
const MD_PIECES_MAX = 1200000; // 조각 총수 상한(모든 블록 합계)
// 글을 max 길이(UTF-16 단위)로 자른다. 자른 끝이 짝 없는 높은 서로게이트면 한 칸 더 줄인다
function mdCut(str, max) {
  if (str.length <= max) return str;
  let e = max; const c = str.charCodeAt(e - 1);
  if (c >= 0xD800 && c <= 0xDBFF) e--;
  return str.slice(0, e);
}
// 줄 안 꾸밈을 훑어 push(스타일, 글) 로 낸다. bold 면 일반 글도 'b' 조각이 된다(굵게 안쪽을 한 겹으로 편다).
// 닫는 표시 검색은 위치를 기억하거나 한 번만 훑어 같은 곳을 다시 훑지 않는다(선형)
function mdScan(s, bold, push) {
  const n = s.length; const base = bold ? 'b' : 'text'; let buf = '';
  const cache = Object.create(null);
  const find = (needle, from) => { // from 이 늘어나기만 하는 호출에서만 쓴다
    let p = cache[needle];
    if (p === undefined || (p !== -1 && p < from)) { p = s.indexOf(needle, from); cache[needle] = p; }
    return p;
  };
  const lastTick = s.lastIndexOf('`'); let boldDead = n + 1; // boldDead: 이 위치부터는 닫는 ** 가 없다고 이미 확인됨
  const closeBold = (from) => { // from 부터 코드 조각 밖의 첫 ** 위치, 없으면 -1
    let p = from;
    while (p < n) {
      const c = s.charCodeAt(p);
      if (c === 96) { // 코드 조각이면 통째로 건너뛴다(짝이 없거나 바로 옆이면 글자)
        const q = p === lastTick ? -1 : s.indexOf('`', p + 1);
        p = q > p + 1 ? q + 1 : p + 1; continue;
      }
      if (c === 42 && s.charCodeAt(p + 1) === 42) return p;
      p++;
    }
    return -1;
  };
  const flush = () => { if (buf) { push(base, buf); buf = ''; } };
  const link = (at) => { // s[at] === '[' 일 때 [글](주소) 를 찾는다. {label,url,end} 또는 null
    const j = find(']', at + 1);
    if (j === -1 || s[j + 1] !== '(') return null;
    const k = find(')', j + 2);
    if (k === -1) return null;
    return { label: s.slice(at + 1, j), url: s.slice(j + 2, k), end: k + 1 };
  };
  let i = 0;
  while (i < n) {
    const c = s[i];
    if (c === '`') {
      const j = find('`', i + 1);
      if (j > i + 1) { flush(); push('c', s.slice(i + 1, j)); i = j + 1; continue; }
    } else if (c === '*' && s[i + 1] === '*' && !bold) {
      if (i + 2 < n && i + 2 < boldDead && !/\s/.test(s[i + 2])) {
        const j = closeBold(i + 2);
        if (j === -1) boldDead = i + 2;
        else if (j > i + 2 && !/\s/.test(s[j - 1])) { flush(); mdScan(s.slice(i + 2, j), true, push); i = j + 2; continue; }
      }
    } else if (c === '[' || (c === '!' && s[i + 1] === '[')) {
      const at = c === '[' ? i : i + 1; const r = link(at);
      if (r) {
        if (r.label) { flush(); mdScan(r.label, bold, push); if (r.url) push(base, ' (' + r.url + ')'); } else buf += r.url;
        i = r.end; continue;
      }
    }
    buf += c; i++;
  }
  flush();
}
// 줄 안 꾸밈 -> [{s,v}]. 이웃한 같은 종류(코드 제외)는 합친다. 조각 총수가 상한이면 남는 조각을 버린다
function mdInline(src, st) {
  const out = [];
  mdScan(String(src), false, (s, v) => {
    if (v === '') return;
    const l = out[out.length - 1];
    if (l && s !== 'c' && l.s === s) l.v += v; else out.push({ s, v });
  });
  const res = [];
  for (const p of out) {
    if (st.pieces >= MD_PIECES_MAX) { st.truncated = true; st.full = true; break; }
    st.pieces++;
    if (p.v.length > MD_PIECE_MAX) { st.truncated = true; res.push({ s: p.s, v: mdCut(p.v, MD_PIECE_MAX) }); } else res.push(p);
  }
  return res;
}
const MD_FENCE_RE = /^([ \t]*)(`{3,}|~{3,})(.*)$/; // 1: 들여쓰기, 2: 펜스, 3: 나머지(들여쓰기 칸 수는 가리지 않는다)
const MD_HEAD_RE = /^ {0,3}(#{1,6})[ \t]+(.*)$/;
const MD_LIST_RE = /^([ \t]*)([-*]|\d{1,9}\.)[ \t]+(.*)$/;
function mdIsHr(line) { return /^(-{3,}|\*{3,}|_{3,})$/.test(line.replace(/[ \t]/g, '')); }
function mdIsTable(line) { return /^[ \t]*\|/.test(line); }
function mdIsQuote(line) { return /^ {0,3}>/.test(line); }
function mdListItem(line) {
  const m = MD_LIST_RE.exec(line);
  if (!m) return null;
  let indent = 0; for (const ch of m[1]) indent += ch === '\t' ? 4 : 1;
  const ordered = m[2].length > 1 || /\d/.test(m[2]);
  return { indent, type: ordered ? 'ol' : 'ul', num: ordered ? parseInt(m[2], 10) : 0, text: m[3].trim() };
}
function mdTableStart(line) { return mdIsTable(line) && line.trim() !== '|'; } // | 하나뿐인 줄은 칸이 없어 표를 열지 못한다(이미 열린 표의 행으로는 쓰인다)
// 문단 도중(inPara)에는 1. 로 시작하는 번호 항목만 목록을 연다. 그 밖의 숫자 줄은 문단에 이어진다
function mdIsStart(line, inPara) {
  if (MD_FENCE_RE.test(line) || MD_HEAD_RE.test(line) || mdIsHr(line) || mdTableStart(line) || mdIsQuote(line)) return true;
  const li = mdListItem(line);
  return !!li && !(inPara && li.type === 'ol' && li.num !== 1);
}
// 표 구분 줄이면 칸 배열, 아니면 null. - 와 | 와 : 와 공백만으로 되고 - 와 | 가 모두 있어야 한다
function mdSepCells(line) {
  if (line === undefined || !/^[-|: \t]+$/.test(line) || !line.includes('-') || !line.includes('|')) return null;
  const sc = mdCells(line);
  return sc.length > 0 && sc.every((c) => /^:?-+:?$/.test(c)) ? sc : null;
}
// 표 한 줄 -> 칸 글자 배열. 맨 앞 | 와 맨 뒤 | 는 칸이 아니다. \| 는 글자 |
function mdCells(line) {
  const t = line.trim(); const cells = []; let cur = ''; let endsSep = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]; endsSep = false;
    if (ch === '\\' && t[i + 1] === '|') { cur += '|'; i++; } else if (ch === '|') { cells.push(cur); cur = ''; endsSep = true; } else cur += ch;
  }
  cells.push(cur);
  if (t[0] === '|') cells.shift();
  if (endsSep) cells.pop();
  return cells.map((c) => c.trim());
}
function mdAlignOf(cell) {
  const l = cell[0] === ':'; const r = cell[cell.length - 1] === ':';
  return l && r ? 'center' : l ? 'left' : r ? 'right' : null;
}
// 표 줄 목록(첫 줄이 머리줄, 둘째 줄이 구분 줄이면 정렬을 뽑는다) -> 표 블록. 칸 총수 상한이면 머리줄도 못 만들어 null.
// inl(칸 글자) 은 칸 하나의 조각 배열을 낸다. mdParse 와 화면 블록(surfaceParse)이 같이 쓴다
function mdTableBuild(rowsRaw, st, maxCols, maxRows, inl) {
  const headCells = mdCells(rowsRaw[0]); let align = []; let from = 1;
  if (rowsRaw.length > 1) {
    const sc = mdSepCells(rowsRaw[1]);
    if (sc) { align = sc.map(mdAlignOf); from = 2; }
  }
  const width = Math.min(headCells.length, maxCols); let cut = headCells.length > maxCols;
  const fit = (cells) => { // 칸 총수 상한을 넘기면 null
    if (st.cells + width > MD_CELLS_MAX) { st.truncated = true; st.full = true; return null; }
    st.cells += width; const r = []; for (let k = 0; k < width; k++) r.push(inl(cells[k] === undefined ? '' : cells[k])); return r;
  };
  const head = fit(headCells);
  if (!head) return null;
  const rows = [];
  for (let k = from; k < rowsRaw.length && !st.full; k++) {
    if (rows.length >= maxRows) { cut = true; break; }
    const r = fit(mdCells(rowsRaw[k]));
    if (!r) { cut = true; break; }
    rows.push(r);
  }
  const al = []; for (let k = 0; k < width; k++) al.push(align[k] === undefined ? null : align[k]);
  const b = { t: 'table', align: al, head, rows };
  if (cut) { b.cut = true; st.truncated = true; }
  return b;
}
function mdParse(text) {
  const st = { truncated: false, full: false, pieces: 0, cells: 0 }; const blocks = []; let clean = '';
  try {
    if (typeof text !== 'string') return { blocks: [], truncated: false };
    if (text.length > MD_INPUT_MAX) { text = mdCut(text, MD_INPUT_MAX); st.truncated = true; }
    // 탭과 \n 만 남기고 BAD_CHARS 에 드는 문자를 지운다. 줄 구분 문자(U+2028/2029)는 \n 으로 바꾼다
    clean = text.replace(/\r\n/g, '\n').replace(BAD_CHARS_G, (c) => (c === '\t' || c === '\n' ? c : c === ' ' || c === ' ' ? '\n' : ''));
    const lines = clean.split('\n');
    const nl = lines.length;
    const add = (b) => { if (blocks.length >= MD_BLOCK_MAX) { st.truncated = true; return false; } blocks.push(b); return !st.full; };
    let i = 0;
    while (i < nl) {
      const line = lines[i];
      if (line.trim() === '') { i++; continue; }
      let m = MD_FENCE_RE.exec(line);
      if (m && !(m[2][0] === '`' && m[3].includes('`'))) { // 코드 펜스
        const ind = m[1].length; const ch = m[2][0]; const len = m[2].length; const lang = m[3].trim().split(/\s/)[0].slice(0, MD_LANG_MAX);
        const body = []; let cut = false; let closed = false; i++;
        while (i < nl) {
          const cl = lines[i]; const cm = MD_FENCE_RE.exec(cl);
          if (cm && cm[2][0] === ch && cm[2].length >= len && cm[3].trim() === '') { i++; closed = true; break; }
          if (body.length < MD_CODE_LINES) { let k = 0; while (k < ind && (cl[k] === ' ' || cl[k] === '\t')) k++; body.push(cl.slice(k)); } else cut = true; // 여는 펜스의 들여쓰기만큼만 걷는다
          i++;
        }
        let code = body.join('\n');
        if (code.length > MD_PIECE_MAX) { code = mdCut(code, MD_PIECE_MAX); cut = true; }
        const b = { t: 'code', lang, text: code };
        if (!closed) b.open = true; // 닫는 펜스 없이 끝났다(화면 블록은 이런 블록을 화면으로 바꾸지 않는다)
        if (cut) { b.cut = true; st.truncated = true; }
        if (!add(b)) break;
        continue;
      }
      m = MD_HEAD_RE.exec(line);
      if (m) { if (!add({ t: 'h', level: Math.min(m[1].length, 3), inl: mdInline(m[2].trim(), st) })) break; i++; continue; }
      if (mdIsHr(line)) { if (!add({ t: 'hr' })) break; i++; continue; }
      const pipeless = !mdIsTable(line) && line.includes('|') && mdSepCells(lines[i + 1]) !== null && !MD_LIST_RE.test(line) && !mdIsQuote(line); // 첫 칸 앞 | 가 없는 표: 다음 줄이 구분 줄일 때만
      if (mdTableStart(line) || pipeless) { // 표
        const rowsRaw = [lines[i++]];
        if (pipeless) { rowsRaw.push(lines[i++]); while (i < nl && lines[i].trim() !== '' && lines[i].includes('|') && !mdIsStart(lines[i])) rowsRaw.push(lines[i++]); } else while (i < nl && mdIsTable(lines[i])) rowsRaw.push(lines[i++]);
        const b = mdTableBuild(rowsRaw, st, MD_TABLE_COLS, MD_TABLE_ROWS, (c) => mdInline(c, st));
        if (!b) break;
        if (!add(b)) break;
        continue;
      }
      if (mdIsQuote(line)) { // 인용
        // 줄마다 따로 둔다(화면이 줄을 바꾼다). 빈 > 줄은 빈 줄 하나로 남기고, 앞뒤 빈 줄과 이어진 빈 줄은 버린다
        const parts = []; while (i < nl && mdIsQuote(lines[i])) { const q = lines[i++].replace(/^ {0,3}>[ \t]?/, '').trim(); if (q || (parts.length && parts[parts.length - 1])) parts.push(q); }
        while (parts.length && !parts[parts.length - 1]) parts.pop();
        if (!add({ t: 'quote', lines: parts.map((q) => (q ? mdInline(q, st) : [])) })) break;
        continue;
      }
      const first = mdListItem(line);
      if (first) { // 목록: 첫 항목 들여쓰기보다 2칸 이상 깊으면 하위 항목
        const items = []; let cur = null; let last = null;
        while (i < nl) {
          const ln = lines[i];
          if (ln.trim() === '') { let k = i; while (k < nl && lines[k].trim() === '') k++; if (k < nl && !mdIsHr(lines[k]) && mdListItem(lines[k])) { i = k; continue; } break; }
          if (mdIsHr(ln)) break;
          const li = mdListItem(ln);
          if (li) {
            if (li.indent >= first.indent + 2 && cur) {
              if (!cur.sub) cur.sub = { t: li.type, start: li.num, items: [] };
              last = { raw: li.text }; cur.sub.items.push(last);
            } else if (li.type !== first.type) break;
            else { cur = { raw: li.text }; items.push(cur); last = cur; }
          } else if (/^[ \t]{2,}/.test(ln) && !mdIsStart(ln) && last) last.raw += ' ' + ln.trim();
          else break;
          i++;
        }
        const b = { t: first.type, items: items.map((it) => {
          const o = { inl: mdInline(it.raw, st) };
          if (it.sub) { o.sub = { t: it.sub.t, items: it.sub.items.map((x) => ({ inl: mdInline(x.raw, st) })) }; if (it.sub.t === 'ol') o.sub.start = it.sub.start; }
          return o;
        }) };
        if (first.type === 'ol') b.start = first.num;
        if (!add(b)) break;
        continue;
      }
      const para = [line.trim()]; i++; // 문단(모르는 모양도 여기로 온다)
      while (i < nl && lines[i].trim() !== '' && !mdIsStart(lines[i], true)) para.push(lines[i++].trim());
      if (!add({ t: 'p', inl: mdInline(para.join(' '), st) })) break;
    }
  } catch { // 예외가 나도 답변을 지우지 않는다: 정리한 원문 앞부분을 문단 하나로 낸다
    try {
      const v = mdCut(clean.trim(), MD_PIECE_MAX);
      return { blocks: v ? [{ t: 'p', inl: [{ s: 'text', v }] }] : [], truncated: true };
    } catch { return { blocks: [], truncated: true }; }
  }
  return { blocks, truncated: st.truncated };
}

// ---- 화면 블록 해석(읽기 화면 2부). 언어 이름이 maru-surface 인 코드 블록의 글 -> 부품 목록. 규격은 docs/plans/surface-panel.md 11절 ----
// @MX:ANCHOR [surf-limits] 블록과 부품의 한도 상수가 모인 구역의 시작
// @MX:SPEC docs/specs/surface-block.md
const SURF_LINES_MAX = 2000; // 블록 줄 상한. 넘으면 블록을 바꾸지 않고 코드 블록으로 둔다(talkSurface)
const SURF_CHARS_MAX = 200000; // 블록 글자 상한(정리 뒤, UTF-16 단위)
const SURF_TITLE_MAX = 60;
const SURF_SUB_MAX = 120; // sub(제목 아래 부제) 는 1개
const SURF_SECTIONS_MAX = 40; const SURF_SECTION_TITLE_MAX = 60; const SURF_SECTION_DESC_MAX = 120;
const SURF_CARDS_MAX = 60; const SURF_CARD_TITLE_MAX = 40; const SURF_CARD_DESC_MAX = 160; const SURF_CARD_TAG_MAX = 24; // 연달은 card 줄은 한 묶음
const SURF_STATS_MAX = 40; const SURF_STAT_LABEL_MAX = 30; const SURF_STAT_VALUE_MAX = 20; const SURF_STAT_NOTE_MAX = 40;
const SURF_BARS_MAX = 40; const SURF_BAR_TEXT_MAX = 20; // 막대 이름은 SURF_STAT_LABEL_MAX 를 쓴다
const SURF_KV_MAX = 80; const SURF_KV_KEY_MAX = 30; const SURF_KV_VALUE_MAX = 200;
const SURF_NOTES_MAX = 30; const SURF_NOTE_TEXT_MAX = 300; // note 와 warn 을 합친 개수
const SURF_TABLE_COLS = 8; const SURF_TABLE_ROWS = 100; const SURF_CELL_MAX = 200;
const SURF_CHOICE_MIN = 2; const SURF_CHOICE_MAX = 5; const SURF_OPTION_MAX = 120; const SURF_QUESTION_MAX = 300;
const SURF_NEXT_MAX = 3; const SURF_NEXT_TEXT_MAX = 120;
const SURF_TEXT_MAX = 2000; // 글 한 줄 부품의 글자 상한. 넘는 줄은 버리지 않고 여러 부품으로 나눈다
// 질문에 맞게 고르는 항목(§25): line·bars 그래프(블록당 합쳐 3개, 점 2~24개), range·strip 묶음(각 2개, 묶음당 12줄), stat 의 증감, 아이콘 허용 목록
const SURF_GRAPHS_MAX = 12; const SURF_PTS_MIN = 2; const SURF_PTS_MAX = 60; const SURF_UNIT_MAX = 12; const SURF_NUMTEXT_MAX = 24; const SURF_NUM_ABS_MAX = 1e12; const SURF_LABELS_MAX = 8;
const SURF_RANGE_MAX = 40; const SURF_RANGE_GROUPS_MAX = 12; const SURF_STRIP_MAX = 40; const SURF_STRIP_GROUPS_MAX = 12;
const SURF_STRIP_SUB_MAX = 120; // strip 의 작은 글 한도(check 근거와 같다). 예전에는 stat 설명 한도(40자)로 잘라 문장이 중간에 끊겼다
const SURF_STRIP_VALUE_MAX = 60; // strip 의 값 한도. 예전에는 stat 의 큰 글자 값 한도(20자)를 같이 써서 클래스 이름 같은 값이 중간에 끊겼다
const SURF_STRIP_LIST_SUB = 12; // 작은 글이 이보다 긴 칸이 있으면 그 묶음을 칸이 아니라 줄 목록으로 그린다
const SURF_STRIP_LIST_VALUE = 20; // 값이 이보다 긴 칸이 있으면 그 묶음을 줄 목록으로 그린다. stat 의 값 한도와 따로 둔다
const SURF_TRENDS = new Set(['up', 'down', 'flat', 'warn']); // warn: 값과 설명을 경고색으로(화살표 없음)
// 열 수(§26). 수치 카드: 1~4개는 그 수, 5개는 5, 6개는 3(3x2), 7~8개는 4. 카드: 1개 1, 2개 2, 3개 3, 4개 2(2x2), 5~9개 3
function surfStatCols(n) { const k = Math.floor(Number(n)); if (!(k >= 1)) return 1; return k <= 5 ? k : k === 6 ? 3 : 4; }
function surfCardCols(n) { const k = Math.floor(Number(n)); if (!(k >= 1)) return 1; return k <= 3 ? k : k === 4 ? 2 : 3; }
// @MX:ANCHOR [surf-icons] 아이콘 허용 목록
// @MX:SPEC docs/specs/surface-block.md
const SURF_ICONS = new Set(['sun', 'cloud', 'rain', 'snow', 'storm', 'wind', 'fog', 'moon', 'up', 'down', 'flat', 'check', 'warn', 'clock', 'calendar', 'money', 'home', 'user', 'file', 'star']);
const SURF_STRICT_NUM_RE = /^-?[0-9]+(?:\.[0-9]+)?$/; // 쉼표·단위·지수·부호 + 가 붙은 글은 숫자가 아니다
// 숫자 칸 검증: 엄격한 십진수이고 유한하며 절댓값 1e12 이하일 때만 수. 아니면 NaN
// @MX:ANCHOR [surf-num] 그래프 숫자를 엄격하게 해석한다
// @MX:SPEC docs/specs/surface-block.md
function surfNum(s) {
  if (typeof s !== 'string') return NaN;
  const v = s.trim(); if (!SURF_STRICT_NUM_RE.test(v)) return NaN;
  const n = Number(v); return Number.isFinite(n) && Math.abs(n) <= SURF_NUM_ABS_MAX ? (n === 0 ? 0 : n) : NaN;
}
function surfIcon(s) { const v = typeof s === 'string' ? s.trim().toLowerCase() : ''; return SURF_ICONS.has(v) ? v : ''; } // 허용 목록 밖은 빈 글
function surfTrend(s) { const v = typeof s === 'string' ? s.trim().toLowerCase() : ''; return SURF_TRENDS.has(v) ? v : ''; }
// 눈금 글: 소수 둘째 자리까지, 천 단위 쉼표
function surfFmt(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '';
  const d = Math.abs(n) >= 1 || n === 0 ? 2 : 6; const f = Math.pow(10, d); const r = Math.round(n * f) / f; return (r === 0 ? 0 : r).toLocaleString('en-US', { maximumFractionDigits: d });
}
// 세로축: 값들의 최솟값~최댓값에 여유를 두고 눈금 3개쯤. zeroBase 면 0 을 항상 포함(막대의 기준선). 값이 모두 같아도 0 으로 나누지 않는다
// @MX:ANCHOR [surf-axis] 그래프 눈금을 정한다
// @MX:SPEC docs/specs/surface-block.md
function surfAxis(values, zeroBase) {
  const vs = (Array.isArray(values) ? values : []).filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (!vs.length) return { min: 0, max: 1, ticks: [0, 1] };
  let lo = Math.min(...vs); let hi = Math.max(...vs);
  if (zeroBase) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); if (hi === lo) hi = 1; }
  else if (hi === lo) { const d = Math.abs(hi) > 0 ? Math.abs(hi) * 0.1 : 1; lo -= d; hi += d; }
  const pad = (hi - lo) * 0.08;
  if (zeroBase) { if (lo < 0) lo -= pad; if (hi > 0) hi += pad; } else { lo -= pad; hi += pad; }
  if (!(hi > lo)) hi = lo + 1; // 아주 작거나 아주 가까운 값은 여유를 더해도 같다: 0 으로 나누지 않게
  const ends = () => { const a = Number(lo.toPrecision(12)); const b = Number(hi.toPrecision(12)); return a === b ? [a] : [a, b]; }; // 같은 값의 눈금은 하나로
  const raw = (hi - lo) / 2; const mag = Math.pow(10, Math.floor(Math.log10(raw))); const norm = raw / mag;
  const step = (norm >= 5 ? 5 : norm >= 2 ? 2 : 1) * mag; // span/2 를 넘지 않는 가장 큰 1·2·5 꼴 간격: 눈금 3개쯤
  if (!(step > 0) || !Number.isFinite(step)) return { min: lo, max: hi, ticks: ends() }; // 간격을 구하지 못하면 [min, max] 두 눈금
  const ticks = []; const k0 = Math.ceil(lo / step - 1e-9); // 아래 반복은 g 로 64번까지만(같은 값이 이어져도 끝난다)
  for (let k = k0, g = 0; ticks.length < 8 && g < 64; k++, g++) { const v = Number((k * step).toPrecision(12)); if (k * step > hi + step * 1e-9) break; if (!ticks.length || ticks[ticks.length - 1] !== v) ticks.push(v); }
  if (ticks.length < 2) return { min: lo, max: hi, ticks: ends() };
  return { min: lo, max: hi, ticks };
}
// 큰 수 줄여 적기(눈금·값 글자): 절댓값 1만 미만은 surfFmt 그대로. 한국어는 만·억·조, 그 밖의 언어는 K·M·B·T. 유효 숫자 3자리쯤
function surfFmtShort(n, lang) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '';
  if (Math.abs(n) < 1e4) return surfFmt(n);
  const ko = lang === 'ko'; const units = ko ? [['만', 1e4], ['억', 1e8], ['조', 1e12]] : [['K', 1e3], ['M', 1e6], ['B', 1e9], ['T', 1e12]];
  const lim = ko ? 1e4 : 1e3; // 이 값에 닿으면 다음 단위로 올린다
  const a = Math.abs(n); let u = 0; while (u + 1 < units.length && a >= units[u + 1][1]) u++;
  const fmt = (x) => (x >= 100 ? String(Math.round(x)) : String(Number(x.toPrecision(3))));
  let s = fmt(a / units[u][1]);
  if (Number(s) >= lim && u + 1 < units.length) { u++; s = fmt(a / units[u][1]); }
  return (n < 0 ? '-' : '') + s + units[u][0];
}
// 가로축 이름표: n 개 중 겹치지 않게 최대 max 개쯤만 고른 위치(처음부터 일정한 간격)
function surfLabelIdx(n, max) {
  const out = []; if (!(n > 0)) return out;
  const m = Math.max(1, Math.floor(max)); if (n <= m) { for (let i = 0; i < n; i++) out.push(i); return out; }
  const step = Math.ceil((n - 1) / Math.max(1, m - 1));
  for (let i = 0; i < n; i += step) out.push(i);
  return out;
}
function surfKvShort(items) { return Array.isArray(items) && items.length > 0 && items.every((x) => x && typeof x.v === 'string' && Array.from(x.v).length <= 24); } // kv 값이 모두 24자 이하면 가로 3칸 격자
// ---- 새 답변 형식(§27): check 부품, warn 조건 칸, 접히는 section, 카드 목록 전환, choice 가로 한 줄 ----
const SURF_CHECKS_MAX = 40; const SURF_CHECK_ITEM_MAX = 60; const SURF_CHECK_BASIS_MAX = 120; // check 줄은 블록당 40줄
const SURF_WARN_COND_MAX = 120; const SURF_WARN_BOLD_MAX = 60; // warn 첫 칸이 이 글자 수를 넘으면 굵게 그리지 않는다
const SURF_CARD_LIST_DESC = 20; const SURF_CARD_LIST_COUNT = 5; // 카드 설명이 20자를 넘는 것이 있거나 5개 이상이면 상태 목록
const SURF_CHOICE_ROW_COUNT = 3; const SURF_CHOICE_ROW_LEN = 20; // 선택지 3개 이하, 모두 20자 이하면 가로 한 줄
// check 의 첫 칸: ok(확인함)·no(확인 못 함)·skip(하지 않음)만. 다른 값은 ''
function surfCheckState(s) { const v = typeof s === 'string' ? s.trim().toLowerCase() : ''; return v === 'ok' || v === 'no' || v === 'skip' ? v : ''; }
function surfCheckCounts(items) {
  const c = { ok: 0, no: 0, skip: 0 };
  for (const x of Array.isArray(items) ? items : []) if (x && Object.prototype.hasOwnProperty.call(c, x.state)) c[x.state]++;
  return c;
}
function surfWarnBold(text) { return typeof text === 'string' && Array.from(text).length <= SURF_WARN_BOLD_MAX; }
const SURF_TAG_POS = new Set(['안전', '통과', '완료', '정상', '해결', 'ok', 'pass', 'safe', 'done']);
const SURF_TAG_WARN = new Set(['주의', '미확인', '확인 필요', '보류', 'warn', 'caution', 'pending']);
const SURF_TAG_NEG = new Set(['실패', '위험', '오류', '차단', 'fail', 'error', 'risk', 'blocked']);
// 카드 태그가 상태 낱말이면 pos·warn·neg, 아니면 ''. 대소문자와 앞뒤 공백은 무시하고 정확히 일치할 때만
function surfTagKind(tag) {
  const v = typeof tag === 'string' ? tag.trim().toLowerCase() : '';
  return SURF_TAG_POS.has(v) ? 'pos' : SURF_TAG_WARN.has(v) ? 'warn' : SURF_TAG_NEG.has(v) ? 'neg' : '';
}
// strip 묶음을 줄 목록으로 그릴까(순수): 작은 글이 SURF_STRIP_LIST_SUB 자를 넘거나 값이 SURF_STRIP_LIST_VALUE 자를 넘는 칸이 하나라도 있으면 참. 좁은 칸에 문장을 넣으면 서너 글자씩 접혀 읽을 수 없다
function surfStripsList(items) {
  return Array.isArray(items) && items.some((s) => s && ((typeof s.sub === 'string' && Array.from(s.sub).length > SURF_STRIP_LIST_SUB) || (typeof s.value === 'string' && Array.from(s.value).length > SURF_STRIP_LIST_VALUE)));
}
function surfCardsList(items) {
  if (!Array.isArray(items) || !items.length) return false;
  return items.length >= SURF_CARD_LIST_COUNT || items.some((x) => x && typeof x.desc === 'string' && Array.from(x.desc).length > SURF_CARD_LIST_DESC);
}
function surfChoiceRow(options) {
  return Array.isArray(options) && options.length > 0 && options.length <= SURF_CHOICE_ROW_COUNT && options.every((o) => typeof o === 'string' && Array.from(o).length <= SURF_CHOICE_ROW_LEN);
}
// 구역 몸통이 끝나는 부품: 다음 section, check, choice, warn(note 는 아니다). title·sub 는 부품이 아니라 몸통 밖이고 next 도 parts 밖이다
function surfFoldEnd(p) { return !!p && (p.t === 'section' || p.t === 'checks' || p.t === 'choice' || (p.t === 'note' && p.kind === 'warn')); }
function surfItemCount(p) {
  if (!p || typeof p !== 'object') return 0;
  if (Array.isArray(p.items)) return p.items.length;
  if (p.t === 'chart') return Array.isArray(p.points) ? p.points.length : Array.isArray(p.rows) ? p.rows.length : 0;
  if (p.t === 'table') return Array.isArray(p.rows) ? p.rows.length : 0;
  return 1;
}
// parts[k] 가 접히는(closed) section 일 때 그 몸통 부품 개수. 접을 수 있는 부품만 센다
function surfFoldLen(parts, k) {
  if (!Array.isArray(parts) || !parts[k] || parts[k].t !== 'section') return 0;
  let j = k + 1; while (j < parts.length && !surfFoldEnd(parts[j])) j++;
  return j - k - 1;
}
const SURF_KEYS = new Set(['title', 'sub', 'section', 'check', 'card', 'stat', 'bar', 'kv', 'note', 'warn', 'table', 'choice', 'next', 'line', 'bars', 'range', 'strip']);
const SURF_KEY_RE = /^ {0,4}([a-z]+) *:(.*)$/; // 앞 공백 4칸 이하, 콜론 앞 공백을 받는다
const SURF_OPT_RE = /^[ \t]*[-*][ \t]+(.*)$/;
const SURF_LSEP_RE = new RegExp('^[\\n\\r\\u2028\\u2029]$'); // 줄 구분 글자 하나
const SURF_LAST_LINE_RE = new RegExp('[\\n\\r\\u2028\\u2029][^\\n\\r\\u2028\\u2029]*$'); // 마지막 줄(구분 글자부터)
const SURF_CMD_RE =/^[!\/#]/; // 정리한 뒤 맨 앞이 이 글자인 글은 단추로 만들지 않는다(명령·슬래시 명령·주석처럼 보낼 수 있다)
const SURF_NUM = '[0-9]+(?:\\.[0-9]+)?';
const SURF_FRAC_RE = new RegExp('^(' + SURF_NUM + ')[ \\t]*/[ \\t]*(' + SURF_NUM + ')$');
const SURF_PCT_RE = new RegExp('^(' + SURF_NUM + ')[ \\t]*%$');
// 칸 나누기: | 로 나누고 \| 는 글자 |. 칸 앞뒤 공백은 지운다
function surfCells(s) {
  const cells = []; let cur = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && s[i + 1] === '|') { cur += '|'; i++; } else if (ch === '|') { cells.push(cur.trim()); cur = ''; } else cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}
// @MX:ANCHOR [surf-parse] 블록 글을 부품 목록으로 바꾸는 파서
// @MX:SPEC docs/specs/surface-block.md
function surfaceParse(text) {
  const out = { ok: false, title: '', sub: '', parts: [], next: [], truncated: false };
  try {
    if (typeof text !== 'string') return out;
    let raw = text;
    let tailCut = false; // 제한 때문에 뒤쪽 글을 읽지 않았다
    if (raw.length > SURF_CHARS_MAX * 4) { // 정리 전의 터무니없는 크기는 훑지 않는다. 줄 끝이 아닌 곳에서 잘렸으면 마지막 줄 전체를 버린다
      const e = mdCut(raw, SURF_CHARS_MAX * 4); const nx = raw.charAt(e.length);
      raw = SURF_LSEP_RE.test(nx) ? e : e.slice(0, Math.max(e.search(SURF_LAST_LINE_RE), 0));
      out.truncated = true; tailCut = true;
    }
    // mdParse 와 같은 정리: 탭·\n 만 남기고 BAD_CHARS 를 지운다. 줄 구분 문자는 \n 으로. 탭은 공백으로
    let clean = raw.replace(/\r\n?/g, '\n').replace(BAD_CHARS_G, (c) => (c === '\t' || c === '\n' ? c : c === '\u2028' || c === '\u2029' ? '\n' : '')).replace(/\t/g, ' ').trimEnd();
    if (clean.length > SURF_CHARS_MAX) { // 글자 상한: 잘린 곳이 줄 끝이 아니면 마지막 줄 전체를 버린다(잘린 문장이 단추가 되지 않게)
      const e = mdCut(clean, SURF_CHARS_MAX);
      clean = clean.charAt(e.length) === '\n' ? e : e.slice(0, Math.max(e.lastIndexOf('\n'), 0));
      out.truncated = true; tailCut = true;
    }
    let lines = clean.split('\n');
    if (lines.length > SURF_LINES_MAX) { lines = lines.slice(0, SURF_LINES_MAX); out.truncated = true; tailCut = true; }
    const parts = out.parts;
    // 버리지 않는다: 부품이 담지 못한 내용이 있으면(개수 한도를 넘은 줄, 잘린 칸) lost 를 세우고, 그 줄의 원문을 글 부품으로 바로 뒤에 그린다(flush)
    let lost = false; let from = 0;
    const fit = (s, max, dots) => { // 공백을 줄이고 max 로 자른다(자르면 lost). dots 가 참이면 자른 끝에 … 를 붙인다(전체 길이는 max 를 넘지 않는다)
      const v = s.replace(/\s+/g, ' ').trim();
      if (v.length <= max) return v;
      lost = true; return dots === true ? mdCut(v, max - 1).trim() + '…' : mdCut(v, max).trim();
    };
    const full = (s) => { const r = readCleanSend(s); return r.ok ? r.text.replace(/\s+/g, ' ').trim() : ''; }; // 선택지·next: 입력창이 보낼 때와 같은 정리를 거친 한 줄. 자르지 않는다
    // 부품이 쓰지 않는 뒤 칸(n 번째부터)에 글이 있으면 원문 줄을 덧붙이게 한다: 칸을 말없이 버리지 않는다
    const extra = (c, n) => { for (let k = n; k < c.length; k++) if (c[k]) { lost = true; return; } };
    // 넷째 칸이 아이콘 이름 모양(영문 한 낱말)이면 목록에 없는 이름이어도 내용으로 보지 않는다
    const iconSlot = (v) => typeof v === 'string' && /^[A-Za-z][A-Za-z-]{0,19}$/.test(v.trim());
    const addText = (s) => { // 글 한 줄. 길면 자르지 않고 SURF_TEXT_MAX 씩 여러 부품으로 나눈다
      let v = s.replace(/\s+/g, ' ').trim();
      while (v.length > SURF_TEXT_MAX) { const h = mdCut(v, SURF_TEXT_MAX); if (!h) break; parts.push({ t: 'text', text: h }); v = v.slice(h.length); }
      if (v) parts.push({ t: 'text', text: v });
    };
    const flush = (to) => { if (lost) { for (let k = from; k < to; k++) if (lines[k].trim()) addText(lines[k]); } lost = false; from = to; };
    const cnt = { checks: 0, stats: 0, bars: 0, kv: 0, notes: 0, sections: 0, cards: 0, graphs: 0, rangeGroups: 0, stripGroups: 0 }; let haveTitle = false; let haveSub = false; let haveTable = false; let haveChoice = false;
    const group = (kind, item) => { const l = parts[parts.length - 1]; if (l && l.t === kind) l.items.push(item); else parts.push({ t: kind, items: [item] }); };
    let i = 0;
    while (i < lines.length) {
      flush(i);
      const line = lines[i]; i++;
      if (!line.trim()) continue;
      const m = SURF_KEY_RE.exec(line);
      const key = m && SURF_KEYS.has(m[1]) ? m[1] : null;
      if (!key) { addText(line); continue; }
      const rest = m[2].trim();
      if (key === 'title') {
        if (!rest) addText(line); else if (!haveTitle) { out.title = fit(rest, SURF_TITLE_MAX); haveTitle = true; } else lost = true; // 둘째 title 은 버린다
      } else if (key === 'sub') {
        if (!rest) addText(line); else if (!haveSub) { out.sub = fit(rest, SURF_SUB_MAX); haveSub = true; } else lost = true; // 둘째 sub 는 버린다
      } else if (key === 'section') {
        const c = surfCells(rest);
        if (!c[0]) addText(line);
        else if (cnt.sections >= SURF_SECTIONS_MAX) lost = true;
        else {
          cnt.sections++; const two = c.length === 2 && c[1].trim().toLowerCase() === 'closed'; // 칸이 둘이고 둘째 칸이 closed 면 설명 없이 접는다
          const sec = { t: 'section', title: fit(c[0], SURF_SECTION_TITLE_MAX), desc: two ? '' : fit(c[1] || '', SURF_SECTION_DESC_MAX) };
          const third = (c[2] || '').trim().toLowerCase() === 'closed';
          extra(c, two || third ? 3 : 2);
          if (two || third) sec.closed = true; // 몸통이 비면 아래에서 평범한 제목으로 되돌린다
          parts.push(sec);
        }
      } else if (key === 'check') {
        const c = surfCells(rest); const st = surfCheckState(c[0]);
        if (!st || !c[1]) addText(line); // 첫 칸이 ok·no·skip 이 아니거나 항목이 비면 예전처럼 글 한 줄
        else if (cnt.checks >= SURF_CHECKS_MAX) lost = true;
        else { cnt.checks++; extra(c, 3); group('checks', { state: st, item: fit(c[1], SURF_CHECK_ITEM_MAX), basis: fit(c[2] || '', SURF_CHECK_BASIS_MAX) }); }
      } else if (key === 'card') {
        const c = surfCells(rest);
        if (!c[0]) addText(line);
        else if (cnt.cards >= SURF_CARDS_MAX) lost = true;
        else { cnt.cards++; extra(c, 3); group('cards', { title: fit(c[0], SURF_CARD_TITLE_MAX), desc: fit(c[1] || '', SURF_CARD_DESC_MAX), tag: fit(c[2] || '', SURF_CARD_TAG_MAX) }); }
      } else if (key === 'stat') {
        const c = surfCells(rest);
        if (c.length < 2 || !c[0] || !c[1]) addText(line);
        else if (cnt.stats >= SURF_STATS_MAX) lost = true;
        else {
          cnt.stats++; const it = { label: fit(c[0], SURF_STAT_LABEL_MAX), value: fit(c[1], SURF_STAT_VALUE_MAX), note: fit(c[2] || '', SURF_STAT_NOTE_MAX) };
          const tr = surfTrend(c[3] || ''); extra(c, tr ? 4 : 3); if (tr) it.trend = tr; // 넷째 칸이 up·down·flat 일 때만. 아니면 예전 모양 그대로
          group('stats', it);
        }
      } else if (key === 'line' || key === 'bars') {
        const raws = []; while (i < lines.length && SURF_OPT_RE.test(lines[i])) raws.push(SURF_OPT_RE.exec(lines[i++])[1]);
        const c = surfCells(rest);
        if (!raws.length) addText(line); // 점 줄이 없다
        else if (cnt.graphs >= SURF_GRAPHS_MAX) lost = true;
        else {
          cnt.graphs++;
          if (raws.length > SURF_PTS_MAX) { raws.length = SURF_PTS_MAX; lost = true; }
          extra(c, 2);
          const rows = raws.map(surfCells); for (const r of rows) extra(r, 2);
          const title = fit(c[0] || '', SURF_TITLE_MAX); const unit = fit(c[1] || '', SURF_UNIT_MAX);
          const nums = rows.map((r) => (r.length >= 2 && r[0] ? surfNum(r[1]) : NaN));
          if (rows.length >= SURF_PTS_MIN && nums.every((n) => !Number.isNaN(n))) {
            const points = rows.map((r, k) => ({ name: fit(r[0], SURF_STAT_LABEL_MAX), value: nums[k], text: fit(r[1], SURF_NUMTEXT_MAX) }));
            parts.push({ t: 'chart', kind: key, title, unit, points, axis: surfAxis(nums, key === 'bars'), labels: surfLabelIdx(points.length, SURF_LABELS_MAX) });
          } else { // 숫자가 아닌 칸이 하나라도 있거나 점이 모자라면 그래프 전체를 그리지 않고 같은 데이터를 표(이름·값)로 낸다
            parts.push({ t: 'chart', kind: key, title, unit, fallback: true, rows: rows.map((r) => [fit(r[0] || '', SURF_STAT_LABEL_MAX), fit(r[1] || '', SURF_CELL_MAX)]) });
          }
        }
      } else if (key === 'range') {
        const c = surfCells(rest); const a = surfNum(c[1] || ''); const b = surfNum(c[2] || '');
        if (!c[0] || Number.isNaN(a) || Number.isNaN(b)) addText(line);
        else {
          const l = parts[parts.length - 1]; const cont = !!l && l.t === 'ranges';
          if (cont ? l.items.length >= SURF_RANGE_MAX : cnt.rangeGroups >= SURF_RANGE_GROUPS_MAX) lost = true;
          else {
            if (!cont) cnt.rangeGroups++;
            extra(c, iconSlot(c[3]) ? 4 : 3);
            const sw = a > b; const ta = fit(c[1], SURF_NUMTEXT_MAX); const tb = fit(c[2], SURF_NUMTEXT_MAX);
            group('ranges', { name: fit(c[0], SURF_STAT_LABEL_MAX), low: sw ? b : a, high: sw ? a : b, lowText: sw ? tb : ta, highText: sw ? ta : tb, icon: surfIcon(c[3] || '') });
          }
        }
      } else if (key === 'strip') {
        const c = surfCells(rest);
        if (c.length < 2 || !c[0] || !c[1]) addText(line);
        else {
          const l = parts[parts.length - 1]; const cont = !!l && l.t === 'strips';
          if (cont ? l.items.length >= SURF_STRIP_MAX : cnt.stripGroups >= SURF_STRIP_GROUPS_MAX) lost = true;
          else {
            if (!cont) cnt.stripGroups++;
            extra(c, iconSlot(c[3]) ? 4 : 3);
            group('strips', { head: fit(c[0], SURF_STAT_LABEL_MAX), value: fit(c[1], SURF_STRIP_VALUE_MAX, true), sub: fit(c[2] || '', SURF_STRIP_SUB_MAX), icon: surfIcon(c[3] || '') });
          }
        }
      } else if (key === 'bar') {
        const c = surfCells(rest); let value = NaN; let max = NaN;
        if (c.length >= 2 && c[0] && c[1]) {
          let b = SURF_FRAC_RE.exec(c[1]);
          if (b) { value = Number(b[1]); max = Number(b[2]); } else { b = SURF_PCT_RE.exec(c[1]); if (b) { value = Number(b[1]); max = 100; } }
        }
        if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) addText(line);
        else if (cnt.bars >= SURF_BARS_MAX) lost = true;
        else { cnt.bars++; extra(c, 2); group('bars', { label: fit(c[0], SURF_STAT_LABEL_MAX), value: Math.min(Math.max(value, 0), max), max, text: fit(c[1], SURF_BAR_TEXT_MAX) }); }
      } else if (key === 'kv') {
        const c = surfCells(rest);
        if (c.length < 2 || !c[0]) addText(line);
        else if (cnt.kv >= SURF_KV_MAX) lost = true;
        else { cnt.kv++; extra(c, 2); group('kv', { k: fit(c[0], SURF_KV_KEY_MAX), v: fit(c[1], SURF_KV_VALUE_MAX) }); }
      } else if (key === 'note' || key === 'warn') {
        if (!rest) addText(line);
        else if (cnt.notes >= SURF_NOTES_MAX) lost = true;
        else if (key === 'warn') {
          // 둘째 칸은 조건(언제 생기는가). 칸이 하나면 예전 모양 그대로. 첫 칸이 비고 둘째 칸만 있으면 둘째 칸이 결과
          let c = surfCells(rest);
          if (!c[0] && c.length >= 2 && c[1]) c = c.slice(1);
          // 결과 칸이 비면 칸을 자르기 전에 글로 그린다: 자른 뒤에 그리면 같은 줄이 두 번 나온다
          if (!c[0]) addText(line);
          else {
            cnt.notes++;
            const p = { t: 'note', kind: 'warn', text: fit(c[0], SURF_NOTE_TEXT_MAX) }; const cond = fit(c.slice(1).join(' | '), SURF_WARN_COND_MAX);
            if (cond) p.cond = cond;
            parts.push(p);
          }
        } else { cnt.notes++; parts.push({ t: 'note', kind: key, text: fit(rest, SURF_NOTE_TEXT_MAX) }); }
      } else if (key === 'table') {
        const rows = []; while (i < lines.length && mdIsTable(lines[i])) rows.push(lines[i++]);
        if (!rows.length || !mdTableStart(rows[0])) { addText(line); for (const r of rows) addText(r); } // 표 줄이 없다
        else if (haveTable) lost = true; // 표는 1개
        else {
          const st = { truncated: false, full: false, pieces: 0, cells: 0 };
          const b = mdTableBuild(rows, st, SURF_TABLE_COLS, SURF_TABLE_ROWS, (c) => { const v = fit(c, SURF_CELL_MAX); return v ? [{ s: 'text', v }] : []; });
          if (st.truncated) lost = true;
          // 머리줄보다 칸이 많은 줄은 넘는 칸이 표에 들어가지 않는다
          const hw = mdCells(rows[0]).length; const sep = rows.length > 1 && !!mdSepCells(rows[1]);
          if (rows.some((r, k) => k > (sep ? 1 : 0) && mdCells(r).slice(hw).some((x) => x.trim()))) lost = true;
          if (b) { haveTable = true; const p = { t: 'table', title: fit(rest, SURF_TITLE_MAX), align: b.align, head: b.head, rows: b.rows }; if (b.cut) p.cut = true; parts.push(p); }
        }
      } else if (key === 'choice') {
        if (i + 1 < lines.length && !lines[i].trim() && SURF_OPT_RE.test(lines[i + 1])) i++; // 질문과 첫 선택지 사이의 빈 줄 하나
        const raws = []; while (i < lines.length && SURF_OPT_RE.test(lines[i])) raws.push(SURF_OPT_RE.exec(lines[i++])[1]);
        if (haveChoice) { lost = true; continue; } // 선택지 묶음은 1개. 둘째 묶음은 글로 그린다
        const cleaned = raws.map((o) => full(o));
        const opts = cleaned.filter(Boolean);
        // 정리하면 비는 선택지(보낼 수 있는 길이를 넘은 글 등)가 있으면 묶음을 통째로 원문 글로 낸다: 남은 선택지만 단추로 만들지 않는다
        const bad = cleaned.some((o, k) => !o && raws[k].trim());
        const toText = () => { if (rest) addText(rest); for (const o of (bad ? raws : opts)) addText(o); };
        if (bad) { toText(); continue; }
        if (opts.length < SURF_CHOICE_MIN) { toText(); continue; }
        // 단추로 만들지 못하는 묶음은 통째로 글로 낸다(일부만 단추로 만들지 않는다)
        if (opts.length > SURF_CHOICE_MAX || opts.some((o) => o.length > SURF_OPTION_MAX)) { toText(); continue; }
        if (tailCut && i >= lines.length) { toText(); continue; } // 제한이 선택지 줄 바로 뒤나 중간을 잘랐을 수 있다
        if (opts.some((o) => SURF_CMD_RE.test(o))) { toText(); continue; }
        haveChoice = true; parts.push({ t: 'choice', q: fit(rest, SURF_QUESTION_MAX), options: opts });
      } else if (key === 'next') {
        const v = full(rest);
        if (!v) { if (rest.trim()) addText(rest); continue; }
        if (v.length > SURF_NEXT_TEXT_MAX) addText(rest); // 120자를 넘으면 단추로 만들지 않는다
        else if (SURF_CMD_RE.test(v)) addText(rest);
        else if (out.next.length >= SURF_NEXT_MAX) addText(rest); else out.next.push(v);
      }
    }
    flush(lines.length);
    for (let k = 0; k < parts.length; k++) { // closed 구역: 몸통 부품 수(len)와 항목 수(n)를 적는다. 몸통이 비면 평범한 제목
      const p = parts[k]; if (p.t !== 'section' || p.closed !== true) continue;
      const len = surfFoldLen(parts, k);
      if (len < 1) { delete p.closed; continue; }
      let n = 0; for (let j = k + 1; j <= k + len; j++) n += surfItemCount(parts[j]);
      p.len = len; p.n = n;
    }
    for (const p of parts) if (p.t === 'ranges') { p.min = Math.min(...p.items.map((x) => x.low)); p.max = Math.max(...p.items.map((x) => x.high)); } // 묶음의 공통 축
    out.ok = haveTitle || haveSub || out.next.length > 0 || parts.some((p) => p.t !== 'text');
    return out;
  } catch { return { ok: false, title: '', sub: '', parts: [], next: [], truncated: true }; }
}

// ---- 대화 기록(읽기 화면용). data/state/app/<세션 값>.talk.jsonl 의 글 -> 최근 항목 목록 ----
const TALK_MAX_DEFAULT = 80; // 돌려줄 항목 수 기본값(최근 것부터)
const TALK_USER_MAX = 20000; // 질문 글 길이 상한(UTF-16 단위, 넘으면 자르고 cut)
const TALK_BLOCKS_MAX = 3000; // 결과 전체의 블록 수 상한(질문 하나는 블록 1개로 센다)
const TALK_FILE_MAX = 16 * 1024 * 1024; // 이보다 큰 기록 파일은 읽지 않는다(훅이 8MB 근처에서 줄인다)
const TALK_USER_TOTAL_MAX = 200000; // 결과 전체의 질문 글 길이 합계 상한(UTF-16 단위). 넘으면 오래된 항목부터 버린다
// 읽기 결과의 key: <세션 값>:<mtimeMs>-<size>. 세션 값이 다르면 파일 시각·크기가 같아도 key 가 다르다
function talkKey(sid, mtimeMs, size) { return String(sid) + ':' + mtimeMs + '-' + size; }
// 호출자가 가진 key 가 지금 key 와 같은가(빈 key 는 같지 않다). 호출자마다 자기 key 로 판정한다
function talkSame(callerKey, key) { return typeof callerKey === 'string' && callerKey !== '' && callerKey === key; }
// 질문 글 정리: mdParse 와 같은 규칙(탭·\n 만 남기고 BAD_CHARS 를 지운다, \r\n·U+2028·U+2029 는 줄바꿈으로). 마크다운은 해석하지 않는다
function talkCleanText(s) {
  return s.replace(/\r\n/g, '\n').replace(BAD_CHARS_G, (c) => (c === '\t' || c === '\n' ? c : c === ' ' || c === ' ' ? '\n' : ''));
}
// 답변 블록 중 언어 이름이 정확히 maru-surface 인 코드 블록의 마지막 하나를 화면 블록으로 바꾼다(제자리). 잘린 코드 블록이거나 부품이 없으면 그대로 둔다
// 닫는 펜스가 없는 블록(open)은 화면으로 바꾸지 않는다. 답변의 mdParse 결과가 잘렸으면(mdTruncated) 어떤 블록도 바꾸지 않는다(뒤가 잘려 선택지가 반쪽일 수 있다)
// @MX:ANCHOR [surf-talk-surface] 답변의 마지막 블록을 화면 블록으로 바꾼다
// @MX:SPEC docs/specs/surface-block.md
// @MX:WARN 잘린 답변이나 닫히지 않은 블록의 처리를 바꾸지 않는다
// @MX:REASON 바꾸면 반쪽 선택지가 단추가 된다
function talkSurface(blocks, mdTruncated) {
  if (mdTruncated) return;
  let at = -1;
  for (let i = blocks.length - 1; i >= 0; i--) { if (blocks[i].t === 'code' && blocks[i].lang === 'maru-surface') { at = i; break; } }
  if (at < 0 || blocks[at].cut || blocks[at].open) return;
  const s = surfaceParse(blocks[at].text);
  if (s.ok && !s.truncated) blocks[at] = { t: 'surface', title: s.title, sub: s.sub, parts: s.parts, next: s.next, truncated: false }; // 뒤를 읽지 못한 블록은 바꾸지 않는다: 코드 블록이 원문을 다 보인다
}
const TALK_ASK_QA_MAX = 4; const TALK_ASK_Q_MAX = 300; const TALK_ASK_A_MAX = 500; // 답한 질문 표지(kind ask)의 상한
const TALK_MARKS_MAX = 50; // 돌려줄 구분 표지 수(최근 것)
// 기록 파일에서 role 이 mark 인 줄 -> [{ at, kind:'compact', trigger:'manual'|'auto' }] (오래된 것부터, 최대 50개). 모르는 kind·at 이 수가 아닌 줄은 버린다
// 기록 글에서 압축 표시 줄(role mark)을 뺀다(순수). 마지막 줄 판정(talkLastTwo)에 넘기기 전에 쓴다: 표시 줄은 대화 줄이 아니므로 "마지막 사용자 글"·"마지막 줄의 역할"을 바꾸면 안 된다
function talkDropMarks(text) {
  if (typeof text !== 'string' || !text.includes('"mark"')) return typeof text === 'string' ? text : '';
  return text.split('\n').filter((l) => {
    if (!l.includes('"mark"')) return true;
    try { const o = JSON.parse(l); return !(o && typeof o === 'object' && o.role === 'mark'); } catch { return true; }
  }).join('\n');
}
// ---- 작업 공간 목록 줄: 마지막 말 미리 보기 ----
const TALK_PREVIEW_MAX = 80; // 미리 보기 글자 수 상한(코드 포인트)
// 한 줄을 미리 보기 글로 정리한다: 줄 앞 마크다운 표지와 강조 표지를 벗기고(answer 일 때만), 제어·양방향 문자를 지우고, 공백을 하나로 합친다
function talkPreviewClean(s) {
  return s.replace(/[\t\r\n]/g, ' ').replace(BAD_CHARS_G, '').replace(/\s+/g, ' ').trim(); /* U+2028·U+2029 와 양방향 문자는 BAD_CHARS_G 가 지운다   */
}
function talkPreviewMd(line) {
  let s = line.trim(); let prev;
  do { prev = s; s = s.replace(/^(?:#{1,6}\s+|>+\s*|[-*+]\s+|\d+[.)]\s+)/, '').trim(); } while (s !== prev);
  return s.replace(/\*\*/g, '').replace(/`/g, '');
}
// 대화 기록 파일의 끝부분 글(JSONL) -> { role, at(기록의 초 단위 값), text } | null. 마지막 줄만 본다(표지 줄은 뺀다).
// 답변은 코드 울타리 블록과 표 줄을 건너뛰고 첫 의미 있는 줄을, 사용자 글은 첫 비어 있지 않은 줄을 쓴다. 비밀처럼 보이면 null. 예외를 던지지 않는다
function talkPreview(text) {
  try {
    if (typeof text !== 'string') return null;
    const lines = talkDropMarks(text).split('\n');
    let i = lines.length - 1;
    while (i >= 0 && !lines[i].trim()) i--;
    if (i < 0) return null;
    const c = talkLine(lines[i]);
    if (!c || c.lost || !c.text) return null;
    if (c.role === 'user' && talkUserSys(c.text)) return null; // 사용자가 쓰지 않은 알림은 목록 줄에 「나」의 글로 보이지 않게 한다
    let pick = '';
    if (c.role === 'assistant') {
      let fence = '';
      for (const raw of c.text.split('\n')) {
        const t = raw.trim().replace(/^(?:>\s*)+/, '');
        const fm = /^(`{3,}|~{3,})/.exec(t);
        if (fm) {
          if (!fence) fence = fm[1];
          else if (fm[1][0] === fence[0] && fm[1].length >= fence.length) fence = '';
          continue;
        }
        if (fence || !t || t.startsWith('|') || /^[-*_=]{3,}$/.test(t)) continue;
        const one = talkPreviewClean(talkPreviewMd(raw)).replace(/^(?:나|me|you|user)\s*[:：]\s*/i, '');
        if (one) { pick = one; break; }
      }
    } else {
      for (const raw of c.text.split('\n')) { const one = talkPreviewClean(raw); if (one) { pick = one; break; } }
    }
    if (!pick || looksSecret(pick)) return null;
    const cps = Array.from(pick);
    return { role: c.role, at: c.at, text: cps.length > TALK_PREVIEW_MAX ? cps.slice(0, TALK_PREVIEW_MAX).join('') : pick };
  } catch { return null; }
}
// 목록 줄의 시각 표지(순수). atSec = 기록의 초 단위 시각, nowMs = 지금(밀리초). 오늘이면 HH:MM, 어제면 yesterday(문구는 i18n 'ws.yesterday'), 그 전이면 M/D. 값이 틀리면 null
function wsTimeLabel(atSec, nowMs) {
  if (typeof atSec !== 'number' || !Number.isFinite(atSec) || atSec <= 0 || typeof nowMs !== 'number' || !Number.isFinite(nowMs)) return null;
  const d = new Date(atSec * 1000); const n = new Date(nowMs);
  if (Number.isNaN(d.getTime()) || Number.isNaN(n.getTime())) return null;
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(n) - day(d)) / 86400000);
  const p2 = (v) => String(v).padStart(2, '0');
  if (diff <= 0) return { kind: 'time', text: p2(d.getHours()) + ':' + p2(d.getMinutes()) };
  if (diff === 1) return { kind: 'yesterday', text: '' };
  return { kind: 'date', text: (d.getMonth() + 1) + '/' + d.getDate() };
}
function talkMarks(lines) {
  const out = [];
  for (const ln of lines) {
    if (ln.indexOf('"mark"') < 0) continue;
    let o; try { o = JSON.parse(ln); } catch { continue; }
    if (!o || typeof o !== 'object' || Array.isArray(o)) continue;
    const has = (k) => Object.prototype.hasOwnProperty.call(o, k);
    if (!has('role') || o.role !== 'mark' || !has('kind') || (o.kind !== 'compact' && o.kind !== 'ask')) continue;
    if (!has('at') || typeof o.at !== 'number' || !Number.isFinite(o.at) || o.at <= 0) continue;
    if (o.kind === 'ask') { // 답한 질문: 질문과 고른 답만 담는다(4개까지). 꼴이 틀린 항목은 버리고, 남는 것이 없으면 표지를 버린다
      const qa = [];
      for (const x of has('qa') && Array.isArray(o.qa) ? o.qa.slice(0, TALK_ASK_QA_MAX) : []) {
        if (!x || typeof x !== 'object' || typeof x.q !== 'string' || typeof x.a !== 'string') continue;
        const q = [...cleanQuestText(x.q.slice(0, 4000).replace(/\s+/g, ' '))].slice(0, TALK_ASK_Q_MAX).join('').trim();
        const a = [...cleanQuestText(x.a.slice(0, 4000).replace(/\s+/g, ' '))].slice(0, TALK_ASK_A_MAX).join('').trim();
        if (q && a) qa.push({ q, a });
      }
      if (qa.length) out.push({ at: o.at, kind: 'ask', qa });
      continue;
    }
    out.push({ at: o.at, kind: 'compact', trigger: has('trigger') && o.trigger === 'manual' ? 'manual' : 'auto' });
  }
  return out.length > TALK_MARKS_MAX ? out.slice(out.length - TALK_MARKS_MAX) : out;
}
// 기록 파일의 글 -> { items, more, marks }. 끝에서부터 훑어 max 개만 해석한다(옛 줄은 해석하지 않는다). 예외를 던지지 않는다
function talkParse(text, opts) {
  try {
    if (typeof text !== 'string') return { items: [], more: false, marks: [] };
    const o = opts && typeof opts === 'object' ? opts : {};
    const max = Number.isInteger(o.max) && o.max >= 1 ? Math.min(o.max, 1000) : TALK_MAX_DEFAULT;
    const lines = text.split('\n'); const got = []; let more = false;
    for (let i = lines.length - 1; i >= 0; i--) {
      const ln = lines[i]; if (!ln.trim()) continue;
      const c = talkLine(ln); if (!c) continue;
      if (got.length >= max) { more = true; break; }
      got.push(c);
    }
    // got 는 최근 것부터. 끝에서부터 항목을 만들다가 블록 수·질문 글자 수 상한에 닿으면 더 오래된 것은 해석하지 않고 멈춘다(가장 최근 하나는 남긴다)
    const blocksMax = Number.isInteger(o.blocksMax) && o.blocksMax >= 1 ? o.blocksMax : TALK_BLOCKS_MAX;
    const userTotalMax = Number.isInteger(o.userTotalMax) && o.userTotalMax >= 1 ? o.userTotalMax : TALK_USER_TOTAL_MAX;
    const items = []; let blocks = 0; let userChars = 0;
    for (const c of got) {
      let it; let nb = 0; let nc = 0;
      if (c.role === 'user') {
        let t = c.text; let cut = c.cut;
        if (t.length > TALK_USER_MAX) { t = mdCut(t, TALK_USER_MAX); cut = true; }
        it = { role: 'user', at: c.at, text: talkCleanText(t) };
        const sys = talkUserSys(c.text);
        if (sys) it.sys = sys;
        if (cut) it.cut = true;
        if (c.lost) it.lost = true;
        nb = 1; nc = it.text.length;
        if (items.length && userChars + nc > userTotalMax) { more = true; break; }
      } else {
        if (items.length && blocks >= blocksMax) { more = true; break; } // 이미 상한: 답변을 해석하지 않고 멈춘다
        const m = c.lost ? { blocks: [], truncated: false } : mdParse(c.text);
        it = { role: 'assistant', at: c.at, blocks: m.blocks, truncated: m.truncated };
        if (c.cut) it.cut = true;
        if (c.lost) it.lost = true;
        nb = m.blocks.length || 1;
        if (!c.lost && !c.cut) talkSurface(m.blocks, m.truncated); // surface 는 코드 블록 자리에 들어가므로 블록 수는 그대로 1개
      }
      if (items.length && blocks + nb > blocksMax) { more = true; break; }
      items.push(it); blocks += nb; userChars += nc;
    }
    items.reverse(); // 오래된 것 -> 최근 것
    let marks = talkMarks(lines);
    if (more && items.length) marks = marks.filter((m) => m.at >= items[0].at); // 해석하지 않은 옛 항목의 표지는 맨 위에 매달리지 않게 버린다
    return { items, more, marks };
  } catch { return { items: [], more: false, marks: [] }; }
}

// ---- 활동 기록(읽기 화면 3부). data/state/app/<세션 값>.act.jsonl 의 글 -> 항목 목록. 한 턴의 도구 호출만 담는다. 내용은 신뢰하지 않는다 ----
const ACT_TEXT_MAX = 512 * 1024; // 읽는 글 상한(UTF-16 단위). 넘으면 뒤쪽만 읽고 첫 줄은 버린다
const ACT_FILE_MAX = 4 * 1024 * 1024; // 이보다 큰 활동 파일은 읽지 않는다(훅은 256KB 근처에서 줄인다)
const ACT_ITEMS_MAX = 200; // 돌려줄 항목 수(최근 것)
const ACT_SUM_MAX = 160; // 요약 글자 수 상한(코드 포인트)
const ACT_MS_MAX = 86400000; // 걸린 시간 상한(하루)
const ACT_AT_MAX = 1e11; // 시각(초 단위) 상한: 약 5138년. 밀리초 값이 잘못 들어온 줄을 버린다
const ACT_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const ACT_TOOL_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
const ACT_KINDS = { Bash: 'cmd', Read: 'read', NotebookRead: 'read', Edit: 'edit', Write: 'edit', NotebookEdit: 'edit', MultiEdit: 'edit', Grep: 'find', Glob: 'find', WebFetch: 'web', WebSearch: 'web', Agent: 'agent', Task: 'agent' };
function actKind(tool) { return Object.prototype.hasOwnProperty.call(ACT_KINDS, tool) ? ACT_KINDS[tool] : 'other'; }
function actSum(s) {
  if (typeof s !== 'string') return '';
  const t = s.replace(/[\r\n\t]+/g, ' ').replace(new RegExp('[\\u2028\\u2029]+', 'g'), ' ').replace(BAD_CHARS_G, '').replace(/ {2,}/g, ' ').trim();
  return [...t].slice(0, ACT_SUM_MAX).join('').trim();
}
// 활동 기록 글 -> { items:[{id,tool,kind,sum,at(밀리초),done,ms,err}], more(버린 항목 수) }. 예외를 던지지 않는다
function actParse(text) {
  try {
    if (typeof text !== 'string') return { items: [], more: 0 };
    let t = text;
    if (t.length > ACT_TEXT_MAX) { t = t.slice(t.length - ACT_TEXT_MAX); const nl = t.indexOf('\n'); t = nl < 0 ? '' : t.slice(nl + 1); }
    const pres = new Map(); const posts = new Map();
    for (const ln of t.split('\n')) {
      if (!ln.trim()) continue;
      let o; try { o = JSON.parse(ln); } catch { continue; }
      if (!o || typeof o !== 'object' || Array.isArray(o)) continue;
      const has = (k) => Object.prototype.hasOwnProperty.call(o, k);
      if (!has('v') || o.v !== 1 || !has('k') || !has('id') || !has('tool') || !has('at')) continue;
      const { k, id, tool, at } = o;
      if (k !== 'pre' && k !== 'post') continue;
      if (typeof id !== 'string' || !ACT_ID_RE.test(id) || typeof tool !== 'string' || !ACT_TOOL_RE.test(tool)) continue;
      if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0 || at > ACT_AT_MAX) continue;
      if (k === 'pre') {
        if (pres.has(id)) continue; // 같은 id 의 pre 가 둘이면 첫 것만
        pres.set(id, { id, tool, kind: actKind(tool), sum: has('sum') ? actSum(o.sum) : '', at: Math.round(at * 1000), done: false, ms: null, err: false });
      } else if (!posts.has(id)) {
        const ms = has('ms') && Number.isInteger(o.ms) && o.ms >= 0 && o.ms <= ACT_MS_MAX ? o.ms : null;
        posts.set(id, { ms, err: has('err') && o.err === true });
      }
    }
    const all = [];
    for (const it of pres.values()) { const p = posts.get(it.id); if (p) { it.done = true; it.ms = p.ms; it.err = p.err; } all.push(it); }
    const more = Math.max(0, all.length - ACT_ITEMS_MAX);
    return { items: more ? all.slice(more) : all, more };
  } catch { return { items: [], more: 0 }; }
}

// ---- 터미널 미리보기: 터미널 화면에서 입력줄 상자 위의 마지막 줄들 ----
const TERM_PEEK_DEFAULT = 8; const TERM_PEEK_MAX = 20; const TERM_PEEK_LINE = 200;
// snap = { lines:[문자열], cursorY, rows } (promptBoxCheck 가 받는 모양의 일부) -> { lines:[문자열] }. 예외를 던지지 않는다
function termPeek(snap, maxLines) {
  try {
    if (!snap || typeof snap !== 'object' || !Array.isArray(snap.lines)) return { lines: [] };
    const src = snap.lines;
    if (src.length < 1 || src.length > PB_MAX_LINES) return { lines: [] };
    for (const s of src) if (typeof s !== 'string') return { lines: [] };
    const max = Number.isInteger(maxLines) && maxLines >= 1 ? Math.min(maxLines, TERM_PEEK_MAX) : TERM_PEEK_DEFAULT;
    let end = src.length; // 이 줄 앞까지가 후보
    for (let b = src.length - 1; b > 0; b--) {
      if (!isPromptBorder(src[b])) continue;
      let a = -1; for (let i = b - 1; i >= 0; i--) if (isPromptBorder(src[i])) { a = i; break; }
      if (a >= 0 && b - a - 1 >= 1 && b - a - 1 <= PB_BOX_MAX) { end = a; break; }
    }
    const out = [];
    for (let i = end - 1; i >= 0 && out.length < max; i--) {
      const l = src[i].slice(0, PB_MAX_LINE).replace(/\t/g, ' ').replace(BAD_CHARS_G, '').trimEnd();
      const c = [...l].slice(0, TERM_PEEK_LINE).join('').trimEnd();
      if (!c) { if (!out.length || out[out.length - 1] === '') continue; out.push(''); } else out.push(c);
    }
    out.reverse();
    while (out.length && out[0] === '') out.shift();
    return { lines: out };
  } catch { return { lines: [] }; }
}

// ---- 터미널의 선택 창(❯ 표시가 붙은 목록): 읽기 화면이 카드로 그린다 ----
const TERM_PERM_RE = /do you want|don['’]t ask again|allow|proceed|permission|trust/i;
const TERM_MENU_HEAD_MAX = 12; const TERM_MENU_HEAD_LINE = 200; const TERM_MENU_OPT_LINE = 120;
// snap = { lines:[문자열], … } -> { ok:true, head:[문자열], opts:[문자열], cur, foot } | { ok:false }. 예외를 던지지 않는다
function termMenu(snap) {
  const no = { ok: false };
  try {
    if (!snap || typeof snap !== 'object' || !Array.isArray(snap.lines)) return no;
    const src = snap.lines;
    if (src.length < 1 || src.length > PB_MAX_LINES) return no;
    for (const s of src) if (typeof s !== 'string' || s.length > PB_MAX_LINE) return no;
    let f = src.length - 1;
    while (f >= 0 && !src[f].trim()) f--;
    if (f < 1 || !src[f].trim().startsWith('Enter to confirm')) return no;
    let end = f - 1;
    while (end >= 0 && !src[end].trim()) end--;
    if (end < 0) return no;
    let start = end;
    while (start > 0 && src[start - 1].trim()) start--;
    const n = end - start + 1;
    if (n < 2 || n > 9) return no;
    let cur = -1; let col = -1;
    for (let i = start; i <= end; i++) {
      const m = /^(\s*)❯\s+(\S)/u.exec(src[i]);
      if (!m) continue;
      if (cur >= 0) return no;
      cur = i - start; col = src[i].length - src[i].replace(/^\s*❯\s+/u, '').length;
    }
    if (cur < 0) return no;
    const opts = [];
    for (let i = start; i <= end; i++) {
      const raw = src[i];
      let text;
      if (i - start === cur) text = raw.replace(/^\s*❯\s+/u, '');
      else {
        if (!/^\s/.test(raw)) return no;
        const lead = raw.length - raw.replace(/^\s+/, '').length;
        if (lead !== col) return no;
        text = raw.slice(lead);
      }
      text = text.replace(/[\s]+$/, '');
      if (!text || [...text].length > TERM_MENU_OPT_LINE || /^[(（[]?\s*[0-9０-９]/.test(text) || TERM_PERM_RE.test(text)) return no;
      if (text.replace(BAD_CHARS_G, '') !== text) return no;
      opts.push(text);
    }
    if (new Set(opts).size !== opts.length) return no;
    for (let i = start; i <= f; i++) if (isPromptBorder(src[i])) return no;
    for (let i = end + 1; i < src.length; i++) if (isPromptBorder(src[i])) return no;
    let top = -1;
    for (let i = start - 1; i >= 0; i--) if (isPromptBorder(src[i])) { top = i; break; }
    if (top < 0 || /[╰╯╭╮│]/.test(src[top])) return no;
    const head = [];
    for (let i = top + 1; i < start; i++) {
      const l = src[i].replace(/\t/g, ' ').replace(BAD_CHARS_G, '').trim();
      head.push([...l].slice(0, TERM_MENU_HEAD_LINE).join('').trim());
    }
    while (head.length && head[0] === '') head.shift();
    while (head.length && head[head.length - 1] === '') head.pop();
    if (head.length < 1 || head.length > TERM_MENU_HEAD_MAX || head.some((l) => TERM_PERM_RE.test(l))) return no;
    return { ok: true, head, opts, cur, foot: src[f].replace(BAD_CHARS_G, '').trim() };
  } catch { return no; }
}
// 같은 선택 창인지 비교하는 값
function termMenuSig(m) { return m && Array.isArray(m.opts) && Array.isArray(m.head) ? m.head.join('\n') + '\n\n' + m.opts.join('\n') : ''; }

// ---- 읽기 화면의 보통 글이 갈 길 하나를 고른다(순수). 보내기(read:send)와 미리 잠금(작업 공간 목록의 sr)이 같이 쓴다 ----
// c = readCtxOf 의 값, stopOk = Esc 로 멈춘 턴이 아직 유효한가(stopValid).
// -> { route, can, first? }. route: 'plain'(readCanSend 통과) | 'stopped' | 'first'(훅 기록이 없는 세션의 첫 메시지) | 'busy'(대기열) | 'force'(R26) | 'screen'(R34) | 'deny'
function readSendRoute(c, stopOk) {
  const can = readCanSend(c);
  if (can.ok) return { route: 'plain', can };
  if (stopOk === true) return { route: 'stopped', can };
  if (can.reason === 'first' && c && c.rawState == null && c.ux === 'none') { const first = readCanSendFirst(c); if (first.ok || first.reason === 'settling' || !readScreenOk(can, c)) return { route: 'first', can, first }; }
  if (can.reason === 'busy' && !readScreenOk(can, c)) return { route: 'busy', can };
  if (readForceOk(can, c)) return { route: 'force', can };
  if (readScreenOk(can, c)) return { route: 'screen', can };
  return { route: 'deny', can };
}
// 미리 잠금 값(sr): 그 길이 지금 받으면 '', 아니면 잠그는 이유
function readSendRouteLock(c, stopOk) {
  const r = readSendRoute(c, stopOk);
  if (r.route === 'plain' || r.route === 'force') return '';
  if (r.route === 'first') return r.first.ok || r.first.reason === 'settling' ? '' : r.first.reason === 'touched' ? 'first-touched' : r.first.reason;
  if (r.route === 'screen') return readCanSendScreen(c).ok ? '' : 'settling';
  return r.can.reason === 'nosession' && !(c && c.hooked === true) ? 'nohook' : r.can.reason;
}

// ---- 터미널의 권한 질문 상자: 읽기 화면이 카드로 그린다(R35) ----
// 권한 질문 상자는 termMenu 가 읽지 않는다(번호 선택지·권한 문구를 거부한다). 이 판정만 권한 질문을 읽는다.
// 상자 모양: 맨 위 ─ 가로줄, 제목 줄, 설명 줄들, ╌ 점선, 내용, ╌ 점선, `Do you want …?` 질문 줄, 번호 선택지(` ❯ 1. Yes`, 이어지는 줄은 6칸 들여쓰기), 끝 안내 줄(없을 수 있다). 상자 아래에는 아무것도 없다.
// 내용이 길면 CLI 가 상자 윗부분을 잘라 내고 선택지 아래에 `↑ N more lines` 만 남긴다(전체 화면 모드에서는 위로 감긴 줄에도 남지 않는다. 실제 세션에서 확인). 그때는 partial 이다: 읽은 만큼만 돌려준다.
const TERM_PERM_Q_RE = /^Do you want\b.{0,300}\?$/u;
const TERM_PERM_RULE_RE = /^─{8,}$/u; const TERM_PERM_DASH_RE = /^╌{8,}$/u;
const TERM_PERM_MORE_RE = /^ ↑ (\d{1,5}) more lines?$/u;
const TERM_PERM_OPT_RE = /^ ([❯ ]) (\d)\. (\S.*)$/u; const TERM_PERM_CONT_RE = /^ {6}(\S.*)$/u;
const TERM_PERM_OPTS_MAX = 6; const TERM_PERM_OPT_LINES = 8; const TERM_PERM_HEAD_MAX = 10; const TERM_PERM_BODY_MAX = 400;
// 선택지 첫 줄로 답의 종류를 가른다: 'yes'(이번만 허용) | 'no'(거절) | 'broad'(그 밖의 모든 답. 다음부터 묻지 않게 하거나 모드를 바꾼다)
function termPermKind(first) { return first === 'Yes' ? 'yes' : /^No(?:$|[,\s])/u.test(first) ? 'no' : 'broad'; }
// @MX:ANCHOR [term-perm] 터미널 화면에서 권한 질문 상자를 읽는다
// @MX:SPEC docs/specs/reading-view.md
// @MX:WARN 모양이 조금이라도 어긋나면 { ok:false } 다. 넉넉하게 읽지 않는다
// @MX:REASON 이 결과로 카드를 그리고 방향키와 Enter 를 쓴다. 잘못 읽으면 사용자가 본 것과 다른 답이 들어간다
// snap = { lines, cursorY? } -> { ok:true, title, desc:[…], body:[…], q, opts:[{ n, lines:[…], kind }], cur, partial, more, foot } | { ok:false }. 예외를 던지지 않는다
function termPerm(snap) {
  const no = { ok: false };
  try {
    if (!snap || typeof snap !== 'object' || !Array.isArray(snap.lines)) return no;
    const view = snap.lines;
    if (view.length < 4 || view.length > PB_MAX_LINES) return no;
    for (const s of view) if (typeof s !== 'string' || s.length > PB_MAX_LINE) return no;
    const src = view; const cols = Number.isInteger(snap.cols) && snap.cols >= 8 ? snap.cols : 0;
    const isRule = (l) => TERM_PERM_RULE_RE.test(l) && (cols === 0 || l.length === cols); const isDash = (l) => TERM_PERM_DASH_RE.test(l) && (cols === 0 || l.length === cols); // 가로줄·점선은 0번 칸에서 시작해 폭 전체를 채운 줄만 인정한다
    const ruleLike = (l) => /^[─╌━┄┈╍═-]{4,}$/u.test(l.trim()); // 내용·머리 안에 선처럼 보이는 줄이 있으면 읽지 않는다(내용 안의 가짜 머리를 진짜 머리로 읽지 않게)
    let f = src.length - 1;
    while (f >= 0 && !src[f].trim()) f--;
    if (f < 3) return no;
    let e = f; let foot = ''; let more = 0;
    if (/^ Esc to cancel\b/u.test(src[e])) { foot = src[e].trim(); e--; }
    const mm = TERM_PERM_MORE_RE.exec(src[e]);
    if (mm) { more = Number(mm[1]); e--; }
    while (e >= 0 && !src[e].trim()) e--;
    const opts = []; let pend = []; let i = e; let curRow = -1;
    for (; i >= 0; i--) {
      const o = TERM_PERM_OPT_RE.exec(src[i]);
      if (o) {
        if (pend.length + 1 > TERM_PERM_OPT_LINES) return no;
        const text = [o[3].replace(/\s+$/u, ''), ...pend]; pend = [];
        if (o[1] === '❯') { if (curRow >= 0) return no; curRow = i; }
        opts.unshift({ n: Number(o[2]), lines: text, kind: text.length > 1 && termPermKind(text[0]) === 'yes' ? 'broad' : termPermKind(text[0]), cur: o[1] === '❯' });
        if (opts.length > TERM_PERM_OPTS_MAX) return no;
        continue;
      }
      const c = TERM_PERM_CONT_RE.exec(src[i]);
      if (c) { pend.unshift(c[1].replace(/\s+$/u, '')); continue; }
      break;
    }
    if (pend.length || opts.length < 2 || curRow < 0) return no;
    for (let k = 0; k < opts.length; k++) if (opts[k].n !== k + 1) return no;
    for (const o of opts) for (const l of o.lines) if (l.replace(BAD_CHARS_G, '') !== l) return no;
    if (!opts.some((o) => o.kind === 'no')) return no;
    if (typeof snap.cursorY === 'number' && snap.cursorY !== curRow) return no;
    const qi = i;
    if (qi < 1 || !/^ \S/u.test(src[qi])) return no;
    const q = src[qi].trim();
    if (!TERM_PERM_Q_RE.test(q) || /\btrust\b|remote control/iu.test(q) || q.replace(BAD_CHARS_G, '') !== q) return no;
    if (!isDash(src[qi - 1])) return no;
    const clean = (l) => l.replace(/\t/g, ' ').replace(BAD_CHARS_G, '').replace(/\s+$/u, '');
    const body = []; let partial = false; let j = qi - 2;
    for (; j >= 0; j--) {
      if (isDash(src[j])) break;
      if (ruleLike(src[j]) || (src[j] !== '' && !/^ /u.test(src[j]))) return no;
      body.unshift(clean(src[j]).replace(/^ (?:│ ?)?/u, ''));
      if (body.length > TERM_PERM_BODY_MAX) { partial = true; break; }
    }
    if (j < 0) partial = true;
    let title = ''; const desc = [];
    if (!partial) {
      const head = []; let t = j - 1;
      for (; t >= 0; t--) {
        if (isRule(src[t])) break;
        if (ruleLike(src[t]) || !/^ \S/u.test(src[t]) || head.length >= TERM_PERM_HEAD_MAX) return no;
        head.unshift(clean(src[t]).trim());
      }
      if (t < 0) partial = true;
      if (!partial) {
        if (head.length < 1) return no;
        title = head[0].split(/\s{3,}/u)[0].trim();
        if (!title || [...title].length > 80 || /\btrust\b|remote control/iu.test(title)) return no;
        // Tip 줄은 설명에 넣지 않는다. 낱말 단위로 꺾인 다음 줄(앞줄 끝에 그 줄의 첫 낱말이 들어갈 자리가 없었던 줄)도 Tip 의 일부로 보고 뺀다
        let tip = false;
        for (let k = 1; k < head.length; k++) {
          const wrapped = tip && cols > 0 && 1 + [...head[k - 1]].length + 1 + [...head[k].split(/\s/u)[0]].length > cols;
          tip = /^Tip:/u.test(head[k]) || wrapped;
          if (!tip) desc.push([...head[k]].slice(0, TERM_MENU_HEAD_LINE).join(''));
        }
        if (more > 0) return no;
        for (let u = t - 1; u >= 0; u--) if (/^╌{8,}$/u.test(src[u].trim())) return no; // 맨 위 가로줄 위에 점선이 또 있다: 지금 읽은 머리가 다른 상자의 내용 안에 있을 수 있다
      }
    }
    if (partial && more === 0) return no;
    return { ok: true, title, desc, body: partial ? body.slice(-TERM_PERM_BODY_MAX) : body, q, opts: opts.map((o) => ({ n: o.n, lines: o.lines, kind: o.kind })), cur: opts.findIndex((o) => o.cur), partial, more, foot };
  } catch { return no; }
}
// 같은 권한 질문인지 비교하는 값. 선택 위치(cur)는 넣지 않는다
function termPermSig(p) {
  if (!p || p.ok !== true || !Array.isArray(p.opts)) return '';
  return [p.partial ? 'partial' : 'full', p.title, p.desc.join('\n'), p.body.join('\n'), p.q, p.opts.map((o) => o.n + '. ' + o.lines.join('\n')).join('\n')].join('\n\n');
}
// 카드에서 그 선택지를 고를 수 있는가. 질문 전체를 읽지 못했으면(partial) 거절만 고를 수 있다
function termPermCanPick(p, index) {
  if (!p || p.ok !== true || !Number.isInteger(index) || index < 0 || index >= p.opts.length) return false;
  return p.partial !== true || p.opts[index].kind === 'no';
}

// ---- 터미널의 평점 질문(입력줄 상자 위의 `1: Bad  2: Fine` 줄): 읽기 화면이 카드로 그린다 ----
// snap -> { ok:true, q, opts:[{ key, label }], sig } | { ok:false }. promptBoxCheck 가 survey 로 막는 화면에서만 읽는다. 예외를 던지지 않는다
function termSurvey(snap) {
  const no = { ok: false };
  try {
    if (!snap || typeof snap !== 'object' || !Array.isArray(snap.lines) || !Array.isArray(snap.plain)) return no;
    const pb = promptBoxCheck(snap);
    if (pb.ok || pb.why !== 'survey') return no;
    const src = snap.lines;
    let at = -1; let opts = null;
    for (let i = 0; i < src.length; i++) {
      const t = src[i].replace(/^[\s│]+/, '').replace(/[\s│]+$/, '');
      const m = t.match(/(?:^|\s)\d+:\s/g);
      if (!m || m.length < 2) continue;
      const parts = t.split(/\s{2,}/);
      const got = [];
      for (const p of parts) {
        const mm = /^(\d): (\S(?:.*\S)?)$/u.exec(p);
        if (!mm || [...mm[2]].length > 24 || /[0-9:]/.test(mm[2])) { got.length = 0; break; }
        got.push({ key: mm[1], label: mm[2] });
      }
      if (got.length < 2 || got.length > 6 || new Set(got.map((o) => o.key)).size !== got.length) return no;
      if (at >= 0) return no;
      at = i; opts = got;
    }
    if (at < 1) return no;
    const q = src[at - 1].replace(/^[\s│]+/, '').replace(/^●\s*/, '').replace(BAD_CHARS_G, '').trim();
    if (!q || [...q].length > 200 || TERM_PERM_RE.test(q) || TERM_PERM_RE.test(opts.map((o) => o.label).join(' '))) return no;
    const lines2 = src.slice(); const plain2 = snap.plain.slice();
    lines2[at] = ''; lines2[at - 1] = ''; plain2[at] = ''; plain2[at - 1] = '';
    const r = promptBoxCheck({ ...snap, lines: lines2, plain: plain2 });
    if (!(r.ok === true && r.why === 'empty')) return no;
    return { ok: true, q, opts, sig: q + '\n' + opts.map((o) => o.key + ':' + o.label).join('\n') };
  } catch { return no; }
}

// ---- 활동 상자(읽기 화면 3부)의 순수 함수 ----
// 걸린 시간(밀리초) -> { key, params }. 1초 미만 "0.3초", 1분 미만 "12초", 1시간 미만 "1분 5초", 그 위 "1시간 2분". 잘못된 값은 0초
function actDur(ms) {
  const v = typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? ms : 0;
  if (v < 1000) return { key: 'read.d.s', params: { n: v === 0 ? '0' : (Math.max(1, Math.ceil(v / 100)) / 10).toFixed(1) } };
  const s = Math.floor(v / 1000);
  if (s < 60) return { key: 'read.d.s', params: { n: s } };
  if (s < 3600) return { key: 'read.d.ms', params: { m: Math.floor(s / 60), s: s % 60 } };
  return { key: 'read.d.hm', params: { h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60) } };
}
// 활동 줄에서 보일 것과 접을 것: items(오래된 것부터), more(받은 목록 앞에서 이미 버려진 수), expanded -> { shown:[항목], folded:접힌 수 }
function actWindow(items, more, expanded, maxShown) {
  const list = Array.isArray(items) ? items : []; const max = Number.isInteger(maxShown) && maxShown >= 1 ? maxShown : 8;
  const extra = Number.isInteger(more) && more > 0 ? more : 0;
  if (expanded === true || list.length <= max) return { shown: list, folded: extra };
  return { shown: list.slice(list.length - max), folded: list.length - max + extra };
}
// 턴이 끝난 뒤 한 줄 요약을 보일지. items: 활동 항목들(at 밀리초), conv: 대화 항목들(role, at 초). 마지막 항목이 답변이고, 바로 앞 질문보다 뒤의 활동이 1개 이상이면 { count, ms }, 아니면 null
const ACT_TURN_PRE_MS = 1000; const ACT_TURN_POST_MS = 2000; // 대화 시각은 초 단위라 앞뒤로 오차를 둔다
// 마지막 답변 턴의 활동만 거른다. 질문 시각 - 1초 < at <= 답변 시각 + 2초. 마지막 항목이 답변이 아니거나 앞 질문이 없으면 null. 요약의 개수와 펼친 목록이 같은 결과를 쓴다
function actTurnItems(items, conv) {
  try {
    if (!Array.isArray(items) || !Array.isArray(conv) || conv.length < 2) return null;
    const last = conv[conv.length - 1]; if (!last || last.role !== 'assistant' || !Number.isFinite(last.at)) return null;
    let q = null; for (let i = conv.length - 2; i >= 0; i--) if (conv[i] && conv[i].role === 'user') { q = conv[i]; break; }
    if (!q || !Number.isFinite(q.at)) return null;
    const lo = q.at * 1000 - ACT_TURN_PRE_MS; const hi = last.at * 1000 + ACT_TURN_POST_MS;
    return items.filter((it) => it && Number.isFinite(it.at) && it.at > lo && it.at <= hi);
  } catch { return null; }
}
// 마지막 항목이 질문일 때 그 질문 시각 - 1초보다 뒤의 활동(작업 중 상자·중단된 턴의 요약용). 마지막 항목이 질문이 아니면 null
function actSinceQuestion(items, conv) {
  try {
    if (!Array.isArray(items) || !Array.isArray(conv) || !conv.length) return null;
    const q = conv[conv.length - 1]; if (!q || q.role !== 'user' || !Number.isFinite(q.at)) return null;
    const lo = q.at * 1000 - ACT_TURN_PRE_MS;
    return items.filter((it) => it && Number.isFinite(it.at) && it.at > lo);
  } catch { return null; }
}
// 작업 중 상자의 기준: 대화의 마지막 항목(시각이 있는 것). 없으면 null.
//   마지막 항목이 질문이면 그 질문의 턴이다: 질문 시각 - 1초보다 뒤의 활동을 쓰고, 지난 시간은 질문부터 센다.
//   마지막 항목이 답변이면 그 답변 뒤에 세션이 다시 일하는 것이다(질문 없이 시작된 턴: 백그라운드 에이전트의 결과가 돌아옴 등).
//   이때는 답변 시각보다 뒤의 활동만 쓴다(이미 답한 턴의 활동을 다시 보이지 않는다). 지난 시간은 그 첫 활동부터 센다. 활동이 아직 없으면 시간을 비운다.
function actLiveBase(conv) {
  if (!Array.isArray(conv)) return null;
  for (let i = conv.length - 1; i >= 0; i--) {
    const it = conv[i]; if (!it || !Number.isFinite(it.at)) continue;
    if (it.role === 'user') return { role: 'user', lo: it.at * 1000 - ACT_TURN_PRE_MS, from: it.at * 1000 };
    if (it.role === 'assistant') return { role: 'assistant', lo: it.at * 1000, from: null };
  }
  return null;
}
// 작업 중 상자를 보일 상태인가. ux = 세션 상태, nowMs = 지금 시각.
// 작업 중·답 대기일 때만 참이다. 마지막 항목이 답변이고 그 답변이 적힌 지 3초가 안 됐으면 거짓이다:
// 턴이 끝난 직후에는 상태가 잠깐 「작업 중」으로 남는다. 그동안 빈 상자가 깜박이지 않게 한다.
const ACT_LIVE_GRACE_MS = 3000;
function actLiveShow(conv, ux, nowMs) {
  if (ux !== 'busy' && ux !== 'waiting') return false;
  if (!Array.isArray(conv) || !conv.length) return false;
  const b = actLiveBase(conv);
  if (b && b.role === 'assistant' && Number.isFinite(nowMs) && nowMs - b.lo < ACT_LIVE_GRACE_MS) return false;
  return true;
}
// 작업 중 상자에 그릴 활동. 기준이 없으면 null
function actLiveItems(items, conv) {
  try {
    const b = actLiveBase(conv); if (!Array.isArray(items) || !b) return null;
    return items.filter((it) => it && Number.isFinite(it.at) && it.at > b.lo);
  } catch { return null; }
}
// 작업 중 상자의 머리에 쓸 「지난 시간」의 시작 시각(ms). 모르면 null(시간을 비운다)
function actLiveFrom(items, conv) {
  const b = actLiveBase(conv); if (!b) return null;
  if (b.from !== null) return b.from;
  const mine = actLiveItems(items, conv) || []; let lo = null;
  for (const it of mine) if (lo === null || it.at < lo) lo = it.at;
  return lo;
}
// 대화 끝에 어떤 요약을 낼지. last = 대화의 마지막 항목, live = 작업 중 상자가 보이는가.
//   'none'    상자가 보이는 동안은 요약을 내지 않는다(같은 활동이 두 번 보이지 않게). 항목이 없을 때도.
//   'turn'    마지막 항목이 답변이다: 그 턴의 요약.
//   'aborted' 마지막 항목이 질문인데 상자가 없다(중단·실패): 질문 뒤의 활동 요약.
function actSumKind(last, live) {
  if (live === true || !last) return 'none';
  return last.role === 'assistant' ? 'turn' : last.role === 'user' ? 'aborted' : 'none';
}
function actSummary(items, conv) {
  try {
    const turn = actTurnItems(items, conv); if (!turn || turn.length < 1) return null;
    const last = conv[conv.length - 1]; let q = null; for (let i = conv.length - 2; i >= 0; i--) if (conv[i] && conv[i].role === 'user') { q = conv[i]; break; }
    return { count: turn.length, ms: Math.max(0, last.at * 1000 - q.at * 1000) };
  } catch { return null; }
}
// 이미지 보내기의 진입 판정(순수). can = readCanSend 또는 첫 메시지 길의 결과, ctx = readCtxOf 의 결과. 통과해도 Enter 직전 판정(readFirstBase)의 공통 조건을 못 넘으면 img-nosession
function imgGateVerdict(can, ctx) {
  try {
    if (!can || typeof can !== 'object' || can.ok !== true) return can && typeof can === 'object' && can.ok === false ? can : { ok: false, reason: 'img-nosession' };
    if (!ctx || typeof ctx !== 'object' || readFirstBase(ctx)) return { ok: false, reason: 'img-nosession' };
    return can;
  } catch { return { ok: false, reason: 'img-nosession' }; }
}

// ---- 세션 시작 표지(<세션 값>.sess; 훅이 쓴다) 읽기와 보내기 문맥 합성(순수 함수). 표지는 "첫 메시지 길을 쓴다"만 정한다. 보내기 전후의 화면 확인은 그대로다 ----
// ---- 컨텍스트 사용량(<세션 값>.ctx; 상태줄 명령이 쓴다) 읽기와 화면 값(순수 함수) ----
const CTX_TEXT_MAX = 4096; // 이보다 긴 글은 읽지 않는다
const CTX_SIZE_MAX = 100000000; // 창 크기 상한(토큰)
const CTX_FUTURE_MS = 5000; // 기록 시각이 지금보다 이만큼 넘게 뒤면 버린다
const CTX_START_SLACK_MS = 1000; // pty 시작보다 이만큼 넘게 앞선 기록은 앞 세션의 것이다
// 글(한 줄 JSON) -> { at(밀리초), pct(0~100), size(정수 또는 null) } | null
function ctxParse(text) {
  if (typeof text !== 'string' || text.length > CTX_TEXT_MAX) return null;
  let o; try { o = JSON.parse(text); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o) || o.v !== 1) return null;
  if (typeof o.at !== 'number' || !Number.isFinite(o.at) || o.at <= 0) return null;
  if (typeof o.pct !== 'number' || !Number.isFinite(o.pct) || o.pct < 0 || o.pct > 100) return null;
  const size = Number.isInteger(o.size) && o.size >= 1 && o.size <= CTX_SIZE_MAX ? o.size : null;
  return { at: o.at, pct: o.pct, size };
}
// 읽은 값 -> 화면 값 { pct(정수), level('low'|'mid'|'high'), size } | null. 미래 시각·pty 시작 전 기록(앞 세션의 낡은 파일)은 null
// @MX:ANCHOR [read-ctx-view] 컨텍스트 사용량을 화면 값으로 바꾼다
// @MX:SPEC docs/specs/reading-view.md
function ctxView(ctx, opts) {
  if (!ctx || typeof ctx !== 'object') return null;
  const now = opts && Number.isFinite(opts.now) ? opts.now : Date.now();
  const startAt = opts ? opts.startAt : NaN;
  if (!Number.isFinite(ctx.at) || !Number.isFinite(ctx.pct)) return null;
  if (ctx.at > now + CTX_FUTURE_MS) return null;
  if (Number.isFinite(startAt) && ctx.at < startAt - CTX_START_SLACK_MS) return null;
  const pct = Math.min(100, Math.max(0, Math.round(ctx.pct)));
  const level = pct >= 90 ? 'high' : pct >= 70 ? 'mid' : 'low'; // 화면에 보이는 정수로 가른다(69.5 는 70% 로 보이므로 mid)
  return { pct, level, size: Number.isInteger(ctx.size) ? ctx.size : null };
}
// 창 크기(토큰) -> '1M' | '200K' | '123K' | ''
function ctxSizeLabel(size) {
  if (!Number.isFinite(size) || size < 1000) return '';
  if (size >= 1000000) return (Math.round(size / 100000) / 10) + 'M';
  return Math.round(size / 1000) + 'K';
}
const SESS_SOURCES = ['startup', 'resume', 'clear', 'compact', 'precompact'];
const SESS_FUTURE_MS = 5000; // 표지 시각이 지금보다 이만큼 넘게 뒤면 버린다
const SESS_MTIME_MS = 5000; // 표지 파일의 mtime 과 표지 시각이 이만큼 넘게 다르면 버린다
const SESS_PRECOMPACT_MAX_MS = 120000; // precompact 표지는 이보다 오래되면 무시한다(압축이 실패해 끝 표지가 오지 않은 경우)
const SESS_INPUT_SLACK_MS = 50; // 기준 시각 이 안의 입력은 표지 앞의 것으로 본다
// 글 -> { at(밀리초), sid, source } | null
function sessParse(text) {
  try {
    if (typeof text !== 'string' || text.length > 4096) return null;
    const o = JSON.parse(text);
    if (!o || typeof o !== 'object' || Array.isArray(o) || o.v !== 1) return null;
    if (typeof o.at !== 'number' || !Number.isFinite(o.at) || !(o.at > 0) || o.at > 1e11) return null;
    if (!isSessionId(o.sid)) return null;
    if (typeof o.source !== 'string' || !SESS_SOURCES.includes(o.source)) return null;
    return { at: o.at * 1000, sid: o.sid, source: o.source };
  } catch { return null; }
}
// 표지가 살아 있는가. 아래 중 하나라도 맞으면 버린다.
// - 표지 시각(at)이 이 pty 가 뜬 때(startAt)보다 앞선다(훅은 pty 가 뜬 뒤에만 돈다)
// - 표지 시각이 지금(o.now)보다 5초 넘게 뒤다
// - 표지 파일의 mtime(sess.mtimeMs 또는 o.mtimeMs)과 표지 시각이 5초 넘게 다르다
// - 상태 기록이 있고 표지가 상태 기록 시각(recAt)보다 뒤가 아니다
function sessAlive(sess, recAt, startAt, o) {
  if (!sess || typeof sess !== 'object' || !Number.isFinite(sess.at) || !SESS_SOURCES.includes(sess.source)) return false;
  const op = o && typeof o === 'object' ? o : {};
  if (Number.isFinite(op.now) && sess.at > op.now + SESS_FUTURE_MS) return false;
  if (Number.isFinite(startAt) && sess.at < startAt) return false;
  const mt = Number.isFinite(op.mtimeMs) ? op.mtimeMs : sess.mtimeMs;
  if (Number.isFinite(mt) && Math.abs(mt - sess.at) > SESS_MTIME_MS) return false;
  if (Number.isFinite(recAt) && !(sess.at > recAt)) return false;
  return true;
}
// 표지를 처음 본 때의 입력 횟수 기준값(sessInN): 기준 시각(표지 시각과 main 이 표지를 처음 본 시각 seenAt 중 앞선 것) 뒤로 입력이 없었으면 지금의 횟수, 있었으면 -1
function sessBaseInN(sess, ptyInAt, ptyInN, seenAt) {
  const n = Number.isSafeInteger(ptyInN) ? ptyInN : 0;
  const ref = Number.isFinite(seenAt) ? Math.min(sess.at, seenAt) : sess.at;
  return Number.isFinite(ptyInAt) && ptyInAt <= ref + SESS_INPUT_SLACK_MS ? n : -1;
}
// 보내기 판정용 문맥 합성. ctx 는 readCtxOf 의 값. o = { startAt, sessInN, now }. 표지가 없거나 살아 있지 않거나 원래 문맥이 busy·waiting 이면 ctx 를 그대로(같은 객체) 돌려준다
function sessCtx(ctx, sess, o) {
  try {
    if (!ctx || typeof ctx !== 'object' || !sess) return ctx;
    const op = o && typeof o === 'object' ? o : {};
    if (!sessAlive(sess, ctx.recAt, op.startAt, { now: op.now })) return ctx;
    if (ctx.rawState === 'busy' || ctx.rawState === 'waiting' || ctx.ux === 'busy' || ctx.ux === 'waiting') return ctx; // 표지가 원래의 busy·waiting 을 지우지 않는다(모든 source)
    if (sess.source === 'precompact') {
      if (!Number.isFinite(op.now) || op.now - sess.at > SESS_PRECOMPACT_MAX_MS) return ctx;
      return { ...ctx, ux: 'busy' };
    }
    const inN = Number.isSafeInteger(ctx.inN) ? ctx.inN : 0;
    const base = Number.isSafeInteger(op.sessInN) ? op.sessInN : null;
    if (base === null) return { ...ctx, rawState: null, ux: 'none', launchInN: 0 }; // 기준을 모르면 첫 메시지 길이 거부한다
    return { ...ctx, rawState: null, ux: 'none', launchInN: base === -1 ? inN + 1 : base }; // -1(표지 뒤 입력 있음): inN 과 다른 양수 -> first-touched
  } catch { return ctx; }
}
// ---- 입력창의 슬래시 명령 ----
// 알려진 내장 명령(clear·compact 만 뺀다). 이 이름은 목록에서 빼고 입력창에서 보내지 않는다
const SLASH_BLOCK = new Set(['model', 'config', 'settings', 'resume', 'permissions', 'allowed-tools', 'login', 'logout', 'mcp', 'agents', 'hooks', 'memory', 'plugin', 'status', 'help', 'doctor', 'vim', 'theme', 'terminal-setup', 'ide', 'quit', 'export', 'rewind', 'add-dir', 'bashes', 'tasks', 'output-style', 'privacy-settings', 'install-github-app', 'feedback', 'bug', 'upgrade', 'usage', 'sandbox', 'statusline', 'keybindings', 'color', 'rename', 'copy', 'stats', 'mobile', 'desktop', 'release-notes', 'remote-env', 'migrate-installer', 'plan', 'fast', 'effort', 'reset', 'new', 'context', 'cost', 'init', 'review', 'pr-comments', 'security-review', 'todos', 'skills', 'btw', 'loop', 'schedule']);
const SLASH_BASE = ['clear', 'compact', 'exit']; // 내장 중에서 입력창이 보내는 것
const SLASH_NAME_RE = /^[a-z0-9][a-z0-9:_-]{0,63}$/;
// 디스크에서 읽은 스킬·명령의 이름을 목록에 넣어도 되는가: 알려진 내장 명령·clear·compact 와 겹치면 안 된다
function slashDiskOk(name) { return typeof name === 'string' && SLASH_NAME_RE.test(name) && !SLASH_BLOCK.has(name) && !SLASH_BASE.includes(name); }
// ---- 플러그인으로 들어온 스킬·명령의 이름(순수) ----
// 플러그인 이름과 스킬 이름 -> `플러그인:스킬`(소문자). 목록에 넣을 수 없는 이름이면 null
const SLASH_PART_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
function slashPluginName(plugin, name) {
  try {
    if (typeof plugin !== 'string' || typeof name !== 'string') return null;
    const a = plugin.toLowerCase(); const b = name.toLowerCase();
    if (!SLASH_PART_RE.test(a) || !SLASH_PART_RE.test(b)) return null;
    const full = a + ':' + b;
    return slashDiskOk(full) ? full : null;
  } catch { return null; }
}
// 동기화된 스킬 목록 파일(JSON 글) -> 플러그인으로 묶인 스킬의 폴더 이름들(source 가 plugin 인 것만. 이 스킬의 명령 이름은 `이름:이름` 이다). 잘못된 글은 []
function slashSyncedNames(text) {
  try {
    const j = JSON.parse(text); const out = [];
    if (!j || typeof j !== 'object' || !Array.isArray(j.skills)) return [];
    for (const x of j.skills) {
      if (out.length >= 200) break;
      if (!x || typeof x !== 'object' || x.source !== 'plugin' || typeof x.name !== 'string') continue;
      if (SLASH_PART_RE.test(x.name.toLowerCase()) && !out.includes(x.name)) out.push(x.name);
    }
    return out;
  } catch { return []; }
}
// 설치된 플러그인 기록(JSON 글)과 플러그인 폴더(절대 경로) -> [{ plugin, dir }]. 키는 `이름@마켓` 꼴이고 dir 은 플러그인 폴더 아래의 절대 경로일 때만 받는다. 잘못된 글은 []
function slashInstalledPlugins(text, root) {
  try {
    const j = JSON.parse(text); const out = [];
    if (!j || typeof j !== 'object' || !j.plugins || typeof j.plugins !== 'object' || typeof root !== 'string' || !root.startsWith('/')) return [];
    const base = root.endsWith('/') ? root : root + '/';
    for (const k of Object.keys(j.plugins)) {
      if (out.length >= 50) break;
      const plugin = k.split('@')[0].toLowerCase();
      if (!SLASH_PART_RE.test(plugin)) continue;
      const v = j.plugins[k]; const list = Array.isArray(v) ? v : [v];
      for (const e of list) {
        const dir = e && typeof e === 'object' ? e.installPath : null;
        if (typeof dir !== 'string' || dir.length > 1000 || !dir.startsWith(base) || dir.split('/').includes('..') || dir.includes('\0')) continue;
        if (!out.some((o) => o.dir === dir)) out.push({ plugin, dir });
        break;
      }
    }
    return out;
  } catch { return []; }
}
// 허용 목록 판단(순수): 이름이 목록(items = [{ name, kind }])에 정확히 있을 때만 참. 알려진 내장 명령은 목록에 있어도 거짓이고, clear·compact 는 kind 가 builtin 인 항목만 인정한다
// @MX:ANCHOR [read-slash] 슬래시 명령 허용 목록을 판정한다
// @MX:SPEC docs/specs/reading-view.md
function slashAllowed(name, items) {
  try {
    if (typeof name !== 'string' || !SLASH_NAME_RE.test(name) || SLASH_BLOCK.has(name) || !Array.isArray(items)) return false;
    const it = items.find((x) => x && typeof x === 'object' && x.name === name); if (!it) return false;
    return SLASH_BASE.includes(name) ? it.kind === 'builtin' : (it.kind === 'skill' || it.kind === 'command');
  } catch { return false; }
}
// 목록 거르기·정렬(순수). q 는 `/` 뒤의 글(소문자). 정확히 같은 이름 -> 앞머리가 맞는 것 -> 포함하는 것. 같은 급 안에서는 기본 명령이 먼저
function slashFilter(items, q) {
  try {
    if (!Array.isArray(items) || typeof q !== 'string') return [];
    const tier = (x) => (x.name === q ? 0 : x.name.startsWith(q) ? 1 : x.name.includes(q) ? 2 : 3);
    const k = (x) => (x.kind === 'builtin' ? 0 : 1);
    return items.filter((x) => x && typeof x.name === 'string' && tier(x) < 3).map((x, i) => ({ x, i })).sort((a, b) => tier(a.x) - tier(b.x) || k(a.x) - k(b.x) || a.i - b.i).map((o) => o.x);
  } catch { return []; }
}
// 커서가 놓인 `/낱말` 조각(순수): { start, end, q, whole } | null. 조각은 글의 맨 앞이나 공백·줄바꿈 뒤의 `/` 에서 시작하고 커서에서 끝난다. 커서 바로 뒤가 공백·줄바꿈·글의 끝이어야 한다
// whole 은 입력창 전체가 `/낱말` 하나일 때(명령을 보내려는 경우). 아니면 글 중간에서 스킬 이름을 쓰는 중이다. q 는 `/` 뒤의 글(소문자)
function slashTokenAt(value, caret) {
  try {
    if (typeof value !== 'string' || !Number.isInteger(caret) || caret < 1 || caret > value.length) return null;
    if (caret < value.length && !/\s/.test(value[caret])) return null;
    let s = caret;
    while (s > 0 && !/\s/.test(value[s - 1])) s--;
    if (value[s] !== '/') return null;
    const q = value.slice(s + 1, caret);
    if (!/^[A-Za-z0-9:_-]{0,64}$/.test(q)) return null; // 경로(/a/b)나 다른 글자가 섞이면 이름이 아니다
    return { start: s, end: caret, q: q.toLowerCase(), whole: /^\/\S*$/.test(value) };
  } catch { return null; }
}
// 조각을 `/이름 ` 으로 바꾼 글과 커서 자리(순수): { value, caret } | null
function slashTokenFill(value, tok, name) {
  try {
    if (typeof value !== 'string' || !tok || !SLASH_NAME_RE.test(name) || !Number.isInteger(tok.start) || !Number.isInteger(tok.end) || tok.start < 0 || tok.end > value.length || tok.start >= tok.end || value[tok.start] !== '/') return null;
    const tail = value.slice(tok.end); const ins = '/' + name + (/^[ \t]/.test(tail) ? '' : ' ');
    return { value: value.slice(0, tok.start) + ins + tail, caret: tok.start + ins.length };
  } catch { return null; }
}
// 입력창에서 Enter 를 눌렀을 때의 동작(순수): 'send' | 'fill' | 'none' | 'wait'. items 는 목록(아직 못 받았으면 null), open 은 목록이 열려 있고 항목이 보이는가
function slashEnterAction(text, items, open) {
  try {
    const c = readCleanSend(text);
    if (!c.ok || c.text[0] !== '/' || c.text.includes('\n')) return 'send'; // 한 줄 슬래시 글이 아니면 이 규칙 밖(main 이 따로 거른다)
    if (!Array.isArray(items)) return 'wait';
    if (slashPathLike(c.text, items)) return 'send'; // 경로로 시작하는 글(`/Users/a/b.pdf 를 봐줘`)은 명령이 아니다
    const word = /^\/(\S*)/.exec(c.text)[1].toLowerCase();
    if (slashAllowed(word, items)) return 'send';
    if (open === true && /^\/\S*$/.test(c.text) && slashFilter(items.filter((x) => x && slashAllowed(x.name, items)), word).length > 0) return 'fill';
    return 'none';
  } catch { return 'none'; }
}
// 글이 경로로 시작하는 보통 글인가(순수). 네 조건이 모두 맞아야 true: 정리한 글이 / 로 시작한다, 첫 낱말에 / 가 더 있다, 첫 낱말 뒤에 글이 더 있다,
// 첫 마디(`/Users/a` 의 users)와 그 앞머리가 막는 목록(SLASH_BLOCK)·기본 명령(SLASH_BASE)·명령 목록(items)에 없다. 첫 낱말 뒤의 공백은 빈칸·탭·줄바꿈만 센다. 목록을 받지 못했으면(items 가 배열이 아니면) false
function slashPathLike(text, items) {
  try {
    if (!Array.isArray(items)) return false;
    const c = readCleanSend(text); if (!c.ok || c.text[0] !== '/') return false;
    const m = /^\/([^\/\s]+)\/\S*[ \t\n]+\S/.exec(c.text); if (!m) return false;
    const names = [m[1].toLowerCase(), slashCmdOf(c.text)]; // 첫 마디 전체(`clear.x`)와 slashCmdOf 가 읽는 앞머리(`clear`)를 둘 다 본다
    const known = (n) => typeof n === 'string' && (SLASH_BLOCK.has(n) || SLASH_BASE.includes(n) || items.some((x) => x && typeof x === 'object' && typeof x.name === 'string' && x.name.toLowerCase() === n));
    return !names.some(known);
  } catch { return false; }
}
// 글 -> 명령 이름(소문자) | null. 정리(readCleanSend) 뒤의 글이 / 로 시작하면 첫 낱말 앞머리에서 이름을 읽는다
function slashCmdOf(text) {
  try {
    const c = readCleanSend(text); if (!c.ok || c.text[0] !== '/') return null;
    const m = /^\/([A-Za-z0-9][A-Za-z0-9:_-]{0,63})/.exec(c.text);
    return m ? m[1].toLowerCase() : null;
  } catch { return null; }
}
// 스킬(SKILL.md)·사용자 명령(.md)의 앞머리(frontmatter) -> { name, desc } | null. name 이 없으면 fallback(폴더·파일 이름). 이름 규칙 불통과·user-invocable: false 이면 null. desc 는 나쁜 글자를 지우고 120자
const SLASH_DESC_MAX = 120;
// kind: 'skill' 이면 frontmatter name 이 폴더 이름(fallback)과 같을 때만 쓰고 다르면 폴더 이름. 'command' 이면 frontmatter name 을 쓰지 않고 파일 이름(fallback). kind 가 없으면 예전처럼 frontmatter name 우선
function slashEntryParse(text, fallback, kind) {
  try {
    if (typeof text !== 'string') return null;
    const t = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    const fm = {};
    if (t.startsWith('---\n')) {
      const end = t.indexOf('\n---', 4);
      const lines = (end < 0 ? t.slice(4) : t.slice(4, end)).split('\n');
      for (let i = 0; i < lines.length; i++) {
        const m = /^([A-Za-z][A-Za-z0-9_-]*):[ \t]*(.*)$/.exec(lines[i]); if (!m) continue;
        let v = m[2].trim();
        if (/^[>|][+-]?$/.test(v)) { const buf = []; while (i + 1 < lines.length && /^[ \t]+\S|^\s*$/.test(lines[i + 1])) { buf.push(lines[++i].trim()); } v = buf.join(' '); }
        else if (v.length >= 2 && ((v[0] === '"' && v[v.length - 1] === '"') || (v[0] === "'" && v[v.length - 1] === "'"))) v = v.slice(1, -1);
        if (!(m[1] in fm)) fm[m[1]] = v;
      }
    }
    if (typeof fm['user-invocable'] === 'string' && fm['user-invocable'].toLowerCase() === 'false') return null;
    const fb = String(fallback || '');
    const fmName = typeof fm.name === 'string' && fm.name ? fm.name : '';
    const name = (kind === 'command' ? fb : kind === 'skill' ? (fmName && fmName.toLowerCase() === fb.toLowerCase() ? fmName : fb) : (fmName || fb)).toLowerCase();
    if (!SLASH_NAME_RE.test(name)) return null;
    return { name, desc: cleanDisplay(typeof fm.description === 'string' ? fm.description : '', SLASH_DESC_MAX) };
  } catch { return null; }
}
// 슬래시 명령을 입력줄에 넣은 뒤의 사후 확인(promptBoxCheck 와 같다. 다만 상자 밖에서 `❯ /` 로 시작하는 명령 안내 줄은 선택 창 흔적으로 보지 않는다)
function promptBoxSlash(snap, text) {
  try {
    if (!snap || typeof snap !== 'object' || !Array.isArray(snap.lines) || !Array.isArray(snap.plain) || snap.plain.length !== snap.lines.length) return promptBoxCheck(snap, text);
    const r = promptBoxCheck(snap, text);
    if (!r.ok && r.why !== 'choice' && r.why !== 'survey') return r;
    const name = slashCmdOf(text); if (!name) return { ok: false, why: 'slash-other' };
    // 상자(커서 줄을 둘러싼 두 경계선) 밖에서 `❯` 가 붙은 `/…` 안내 줄은 고른 후보다. 그 이름이 보낼 이름과 정확히 같을 때만 허용한다. 다른 모양(`❯ /경로…`)이나 다른 이름이면 거부
    const { cursorY } = snap; const L0 = snap.lines;
    if (!Number.isInteger(cursorY) || cursorY < 0 || cursorY >= L0.length) return r;
    let a = -1; let b = -1;
    for (let i = cursorY - 1; i >= 0; i--) if (isPromptBorder(L0[i])) { a = i; break; }
    for (let i = cursorY + 1; i < L0.length; i++) if (isPromptBorder(L0[i])) { b = i; break; }
    if (a < 0 || b < 0) return r;
    // 후보 목록의 자리(zone): 상자 아래 전부와, 상자 위 경계선에 빈 줄 없이 붙은 줄 묶음.
    // 그보다 위의 `❯ /다른이름` 줄은 지나간 대화에 남은 명령 줄일 수 있다(예: `/compact` 뒤의 `❯ /compact`).
    // 그 줄을 넘기는 조건은 하나다: 후보 목록의 자리에서 보낼 이름과 같은 고른 줄을 이미 봤다. 고른 줄은 목록에 하나뿐이므로 그때 위의 줄은 후보가 아니다
    let z = a;
    while (z > 0 && typeof L0[z - 1] === 'string' && L0[z - 1].trim() !== '') z--;
    const lines = L0.slice(); let seen = false; let seenZone = false;
    const pickOf = (s) => {
      if (typeof s !== 'string' || !/^[\s│]*[❯>][  ]*\//.test(s)) return null;
      const m = /^[\s│]*[❯>][  ]+\/([A-Za-z0-9][A-Za-z0-9:_-]{0,63})(?=\s|$)/.exec(s);
      return m && m[1].toLowerCase() === name ? 'same' : 'other';
    };
    for (let i = z; i < L0.length; i++) {
      if (i >= a && i <= b) continue;
      const k = pickOf(L0[i]); if (!k) continue;
      if (k === 'other') return { ok: false, why: 'slash-other' };
      lines[i] = ''; seen = true; seenZone = true;
    }
    for (let i = 0; i < z; i++) {
      const k = pickOf(L0[i]); if (!k) continue;
      if (k === 'other' && !seenZone) return { ok: false, why: 'slash-other' };
      if (k === 'same') { lines[i] = ''; seen = true; }
    }
    if (r.ok) return r;
    return seen ? promptBoxCheck({ ...snap, lines }, text) : r;
  } catch { return { ok: false, why: 'shape' }; }
}

// 읽기 화면 입력창: 줄바꿈이 들어가려는 순간(beforeinput)에 보낼지 판정한다(순수).
// ctx = { now, enterAt(마지막 Enter keydown 시각), enterPlain(Shift·Alt·Ctrl·Meta 없음), enterRepeat, fillHeld, fillAt } -> 'send' | 'block' | 'newline'
function enterLineBreakVerdict(ctx) {
  const c = ctx && typeof ctx === 'object' ? ctx : {};
  if (!Number.isFinite(c.enterAt) || !Number.isFinite(c.now) || c.now - c.enterAt > 400) return 'newline'; // Enter 키에서 온 줄바꿈이 아니다
  if (!c.enterPlain) return 'newline'; // Shift·Alt·Ctrl·Meta 를 누른 Enter 는 줄바꿈
  if (c.enterRepeat || c.fillHeld || c.now - (Number.isFinite(c.fillAt) ? c.fillAt : -Infinity) < 500) return 'block'; // 줄바꿈도 보내기도 하지 않는다
  return 'send';
}

// 붙여넣기 항목이 이미지인가(순수). items = [{ kind, type }]
function pasteIsImage(items) {
  if (!Array.isArray(items)) return false;
  const ok = items.filter((it) => it && typeof it === 'object');
  if (!ok.some((it) => it.kind === 'file' && typeof it.type === 'string' && it.type.startsWith('image/'))) return false;
  const strs = ok.filter((it) => it.kind === 'string').map((it) => (typeof it.type === 'string' ? it.type.toLowerCase() : ''));
  if (!strs.includes('text/plain')) return true; // 이미지 복사에 text/html 글이 같이 올 수 있다
  return !strs.includes('text/html') && !strs.includes('text/rtf'); // 파일 관리자에서 이미지 파일을 복사: 파일 이름 글만 같이 온다. html·rtf 가 있으면 문서 앱의 글이다
}

// 이미지 바이트의 머리에서 가로×세로를 읽는다(풀기 전에 큰 이미지를 거르기 위해). PNG 는 IHDR, JPEG 는 SOF 조각을 본다. 모르는 형식이면 null
function imgHeaderPixels(buf) {
  try {
    if (!buf || typeof buf.length !== 'number' || buf.length < 24) return null;
    const u32 = (i) => ((buf[i] * 16777216) + (buf[i + 1] << 16) + (buf[i + 2] << 8) + buf[i + 3]);
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) {
      if (!(buf[12] === 0x49 && buf[13] === 0x48 && buf[14] === 0x44 && buf[15] === 0x52)) return null;
      return u32(16) * u32(20);
    }
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      for (let n = 0; n < 2000 && i + 9 < buf.length; n++) {
        if (buf[i] !== 0xff) return null;
        const m = buf[i + 1];
        if (m === 0xff) { i += 1; continue; }
        if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; }
        const len = (buf[i + 2] << 8) + buf[i + 3]; if (len < 2) return null;
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return ((buf[i + 5] << 8) + buf[i + 6]) * ((buf[i + 7] << 8) + buf[i + 8]);
        if (m === 0xda || m === 0xd9) return null;
        i += 2 + len;
      }
    }
    return null;
  } catch (x) { return null; }
}

const api = {
  busyTextRisky, enterLineBreakVerdict, pasteIsImage, imgHeaderPixels,
  ctxParse, ctxView, ctxSizeLabel,
  SESS_SOURCES, SESS_PRECOMPACT_MAX_MS, SESS_FUTURE_MS, SESS_MTIME_MS, SESS_INPUT_SLACK_MS, sessParse, sessAlive, sessBaseInN, sessCtx, ASK_WHYS, askOffReason, askTimedOut, askHistPush, askWhyAt, slashPluginName, slashSyncedNames, slashInstalledPlugins, SLASH_BLOCK,SLASH_BASE, slashDiskOk, slashAllowed, slashFilter, slashEnterAction, slashPathLike, SLASH_NAME_RE, SLASH_DESC_MAX, slashEntryParse, slashCmdOf, promptBoxSlash,
  ACT_TEXT_MAX, ACT_FILE_MAX, ACT_ITEMS_MAX, ACT_SUM_MAX, ACT_MS_MAX, ACT_ID_RE, ACT_TOOL_RE, actKind, actParse, actDur, actWindow, actSummary, actTurnItems, actSinceQuestion, actSumKind, actLiveBase, actLiveShow, ACT_LIVE_GRACE_MS, actLiveItems, actLiveFrom, imgGateVerdict, ACT_AT_MAX, termPeek, termMenu, termMenuSig, termSurvey, TERM_PEEK_DEFAULT, TERM_PEEK_MAX, TERM_PEEK_LINE,
  CHILD_MAX, CHILD_RATE_MAX, CHILD_RATE_MS, CHILD_DAY_MAX, REQ_MAX_BYTES, REQ_STALE_MS, REQ_NAME_RE, REPORT_NAME_RE, REPORT_MAX_BYTES, cleanPromptText, validAbsDir, childMacMessage, childMac, childMacOk, maruEligible, requesterOf, parseChildRequest, budgetOk, recordLaunch, validateBudget, readBudgetFile, saveBudgetFile, APPROVED_MAX, validateApproved, readApprovedFile, saveApprovedFile, approvedFind, approvedHas, approvedAdd, approvedRemove, CFG_UNREADABLE, dirStamp, isMaruRootTree, childConsentNeeded, autoOpenSquad, decideChildRequest, childLaunchCheck, parentUsable, childWindowReady, expandParent, consentAnswer, consentView, consentChoice, squadChoices, cleanSquadAsk, SQUAD_ASK_MAX, childReasonKey, childReasonCode, reqDirOk, takeChildRequests, purgeChildRequests,
  macSeen, rememberMac, noticeOk, logGate, CHILD_HEADER, PROMPT_FILE_MAX, childPromptText, CHILD_HEADER_USER, parseSubOpen, subDraftAdd, subDraftCheck, subDraftUse, subLimitCheck, subNoticeLine, cleanNoticePart, SUB_TITLE_MAX, SUB_BRIEF_MAX, SUB_DRAFT_MS, SUB_DRAFT_MAX, promptHandoff, childBriefPlan, briefAtSpawn, isMaruRootDir, writeChildPromptFile, cleanStalePromptFiles, childEnvVars, ptyEnv,
  hierarchyOrder, reorderWs, visibleWsIds, stateDisplay, unreadNext, currentLocation, childSubNames, parseReport, readReportsDir, summarizeReports, reportFlash, childLogLine, validWsId, validStableId, validRecCwd, WS_COLLAPSED_MAX,
  MANAGED_MARKER, SYNC_MARKER, FIRST_MEETING_TEXT, cmpVersion, readPayloadVersion, readSyncing, homeStatus, cleanStaleTmp, appendSyncLog, firstMeetingPaste, parseOnboarded, firstMeetingGate, probeMemoryDir, deriveSetupState, mergeProfile, safeManifestPath, parseMarker, readMarker, scanPayload, syncPayload, syncClaudeMd, managedAction,
  defaultSetupState, validateSetupState, parseSetupState, loadSetupState, saveSetupState, setupStage, setupUnfinished,
  claudeUpAfter, PREREQ_IDS, childPath, findInPath, modelPrereqs, prereqsReady, claudeCandidates, nvmVersionDirs, parseClaudeProbe, CLAUDE_PROBE_CMD, setupCommand, buildSetupScript, SETUP_KINDS, SETUP_INSTALL_CMD, firstMeetingBanner,
  INBOX_NOTIF_MAX, PROPOSAL_FILE_MAX, PROPOSAL_TOTAL_MAX, PROPOSAL_FILES_MAX, logAtMs, plausibleLogAt, fmtLogAt, seenToStore, PROPOSAL_LIST_MAX, INBOX_SEEN_MAX_BYTES, validProposalSlug, cleanDisplay, cleanProposalText, proposalMeta, scanProposalDir, listProposals, proposalDetail, trashProposalDir, skillRequestText, parseSquadCheck, summarizeSquadCheck, validateInboxSeen, parseInboxSeen, readInboxSeenFile, saveInboxSeen, markUnseen, newestAt, relativeAgo,
  MEMORIES_PER_LEVEL, QUEST_MAX_CHARS, SUGGESTIONS_MAX_BYTES, LOG_TAIL_BYTES, BRIEFING_MAX,
  readSlashFocus,
  DROP_MAX, DROP_PATH_MAX, validDropPath, shellQuote, buildDropPaste, buildDropText, buildDropMessage, readDropWhy, readDropCan, readDropRate, readDropGate, READ_DROP_RATE_MAX, READ_DROP_RATE_MS, readDropPlan, readDropInsert, dropNoticeKey, isLineNavKey, isBufNavKey, isPromptBorder, promptEdgeRows, bufNavSeq, isStepKey, stepTarget, isFoldKey, foldTarget, arrowInput,
  validModelId, shortModelName, validTranscriptPath, pathInside, parseTranscriptModel, parseAgentFile, buildAgentParty, isDevAgentName, summarizeSubs, MERMAID_CODE_MAX, MERMAID_PER_ANSWER, MERMAID_TIMEOUT_MS, MERMAID_W_MAX, MERMAID_H_MAX, MERMAID_COLOR_KEYS, mermaidDrawVerdict, mermaidReply, mermaidOpenMsg, mermaidColors, mermaidReadyMsg, mermaidCodeHash, mermaidBoxKey, mermaidFrameKey, MERMAID_FRAME_CSP, isUnderMaruRootById, validSubFileName, parseSubType, PARTY_MAX,
  hasBadChars, isSafeQuestStart, parseAgentState, parseAgentRecord, effectiveAgent, escInterrupted, refineAgentAt, ESC_IDLE_MS, isSessionId, resolveRoot, keyToSeq, isNewlineKey, isShiftEnter, imeCanReset, isClaudeUi, levelInfo, parseSuggestions, cleanQuestText, parseTodos, todosFromSuggestions, resolveTodos, todoKey, todoStarred, matchTodo, fillNoticeKey, sanitizeHostEnv, bgCount, showSubs, agentStatusText, TODO_MAX, isShellProcessName, isUserInput, bpStep, fillStep, retryCheck, sessionUuidOf, workspacesToSave, workspacesJson, decideRestore, pickAliveAt, startupMode, resumeFailureDecision, noteVisible, shouldDropPrev, resumeSessionsOn, RESTORE_ALIVE_SLACK_MS, OTHER_INSTANCE_MS, RESUME_FAIL_MS, RESUME_RECENT_MS, RETRY_TTL_MS, READY_QUIET_MS, TODO_SRC_MAX_BYTES, TODO_SRC_MAX_LINES, TODO_SRC_TTL_SEC, TODO_SRC_CWD_MAX, TODO_RESUME_STALE_SEC, validSessionUuid, validSrcCwd, parseTodoSrc, readTodoSrcFile, findTodoSrc, todoSrcHint, transcriptFileFor, transcriptSessionId, decideTodoOpen, openNoticeKey, readEnded, endedResumeVerdict, claudeSeenStep, restartTicketOk, RESTART_TICKET_MS, endedResumeRecent, ENDED_RESUME_SLACK_MS, validSkillName, mergeSkillNames,
  PAST_FILE_MAX, PAST_LIST_MAX, PAST_TITLE_MAX, pastRecOk, pastParse, pastPut, pastJson, readPastFile, savePastFile, pastMerge, pastRowView, pastAgo, pastNoticeKey, pastSkipRecent, PAST_MAX_BYTES, PAST_SCAN_MAX, PAST_PEEK_BYTES, pastTitleFromChunk,
  READ_OPEN_EXTS, READ_OPEN_MAX, READ_OPEN_TOKENS_MAX, readOpenExt, readPathCand, readPathPieces, readOpenTokPut, readOpenVerdict, validOpenToken, readOpenFailKey,
  parseBattery, parseDiskFree, parseUsage, usageView, usageLevel, fmtUsageReset, fmtUsageAge, USAGE_MAX_BYTES, parseLogEvents, mergeBriefing, rcScan, draftStep, rcView, readCanSendForce, readForceOk, readSendRoute, readSendRouteLock, clearPrevSid, prevSidDrop, termPerm, termPermSig, termPermCanPick, termPermKind, readForceBase, readCanSendScreen, readScreenBase, readScreenCtx, readScreenOk, wsRevealVerdict, readStopBtnShow, readWaitBtnShow, readModelLabel, wsRevealFailKey, rcCanSend, rcCanSendConfirmed, rcResendVerdict, rcOnFailed, RC_FAIL_MAX_MS, readTouchedKey, READ_TOUCH_SRCS, rcMarkerOk, RC_PENDING_MS, RC_MARKER_MS, RC_TAIL_MAX,
  readRegular, cleanName, welcomeView, confettiInit, confettiStep, confettiDone, confettiAlpha, fanfareNotes, welcomeDog, CONFETTI_N, CONFETTI_MS,defaultLang, validateProfile, parseProfile, loadProfile, saveProfile, NAME_MAX_CHARS,
  HOOK_EVENTS, HOOK_SCRIPTS, hookStatus, parseAuthStatus, cleanBlock, parseInstallSections, sanitizeUpdate, cleanVersion, updCtaView, updKeepAvailable,
  SETTINGS_PANES, settingsPaneUrl, projectSlug, CAL_SCRIPT, parseCalendarOutput, calMonthScript, calMonthDateSetup, parseCalendarMonth, calDayScript, calDayDateSetup, parseCalendarDay, calNotes, CAL_HELPER_FIRST_MS, CAL_HELPER_MS, CAL_OSA_MS, calHelperArgs, calHelperExit, calStatusWord, calChooseReader, calDayJobStale, calDayVictim, calDayAfterFail, CAL_DAY_FRESH_MS,
  DIARY_FILE_MAX_BYTES, DIARY_FILES_MAX, DIARY_TITLE_MAX, DIARY_BODY_MAX, parseDiaryText, readDiaries, parseYm, shiftYm, shiftDay, monthLayout, buildMonthSummary, buildDayGroups,
  SQUADS_MAX, SQUAD_MEMBERS_MAX, SQUAD_NAME_MAX, SQUAD_DESC_MAX, SQUAD_META_MAX_BYTES, parseSquadMeta, squadView, teamChip, matchSubs, squadOpen, claudeLaunchCommand,
  TODO_DONE_MAX, TODO_DONE_MAX_BYTES, fitTodoDone, todoMarkKey, TODO_DONE_KEEP_SEC, TODO_DONE_HIDE_SEC, titleKey, todoTitleRecordable, validTodoDoneEntry, makeTodoDone, todoMarkable, formatTodoDone, parseTodoDone, pruneTodoDone, addTodoDone, removeTodoDone, filterTodos, readTodoDoneFile, saveTodoDone, projectOpenTodos,
  confirmClose, confirmRestart, closeRequestAction, lookupWs, ringFrameInterval, readWorkspacesFile, backupCorruptFile,
  WS_MAX, WS_TITLE_MAX, WS_STATES, workspaceTitle, managedWsTitle, cleanWsTitle, uniqueTitle, normalizeWorkspaces, parseWorkspaces, loadWorkspaces, saveWorkspaces, workspaceDirOk, newSessionId, shortenPath,
  LOGO, logoShapesSvg, RING, ringInit, stepRing, ringView, DOG_SUB, DOG_RUN_N, DOG_SIT_N, DOG_SLEEP_N, DOG_PANT_MS, DOG_BREATH_MS, dogBreed, dogPose,
  traySummary, trayTitle, trayTodoTitles, trayMenuModel, trayIconPath, trayFrame, trayAnimates, TRAY_RUN_N, TRAY_RUN_MS, TRAY_FRAME_NAMES,
  splitProjectField, projectKey, isProjectKey, neutralizeBody, looksSecret, cleanProjectTitle, parseProjectRegistry, parseJournalText, readJournalEntries,
  validateProjectState, projectStateFits, parseProjectState, readProjectStateFile, saveProjectState, projectRoot, daysBetween, buildProjects, groupProjects, canMerge,
  stateWithStatus, stateWithTitle, stateWithMerge,
  PROJ_UI_MAX_BYTES, PROJ_UI_MAX_TAGS, PROJ_UI_MAX_PER_TAG, GOTO_MAX, defaultProjectUi, validateProjectUi, parseProjectUi, readProjectUiFile, projectUiFits, pruneProjectUi, saveProjectUi, applyOrder, applyProjectUi, moveInOrder, visibleProjectKeys, numberTargets, parseMemoryMeta, relatedMemories, readMemoryMetas, buildProjectDetail,
  GRAPH_WHEEL_SCROLL, GRAPH_WHEEL_PINCH, GRAPH_WHEEL_MAX_STEP, graphWheelFactor,
  MEMV_FILES_MAX, MEMV_FILE_MAX_BYTES, MEMV_TOTAL_MAX_BYTES, MEMV_TYPES, MEMV_TAG_EDGE_MEMBERS_MAX, MEMV_EDGES_MAX, parseMemoryFile, MEM_TOAST_MAX, MEM_TOAST_TRIES, MEM_TOAST_MS, MEM_TOAST_POLL_MS, MEM_UPD_NEAR_MS, MEM_UPD_FRESH_MS, memUpdVerdict, memNewNames, memFileNames, memToastView, buildMemoryModel, readMemoryFiles, buildMemoryGraph, simulateGraph, fitGraph, layoutGraph, graphDrift, graphStep, graphSettle, graphLabelCount, graphLabelOrder, GRAPH_LABEL_ALL_MAX, graphLabelOpacity, graphEaseView, GRAPH_DRIFT_AMP, GRAPH_DT_MAX_MS, filterMemories, memorySearchText, memoryDisplay, MEMV_CACHE_TTL_MS, MEMV_DIR_SCAN_MAX, MEM_FILE_RE, MEM_LINE_MAX,
  PROJ_TITLE_MAX, PROJ_LOG_MAX, PROJ_MEM_MAX, PROJ_REG_MAX_BYTES, PROJ_STATE_MAX_BYTES, PROJ_STATE_MAX_ENTRIES, CHECK_DAYS, validDay, ttlCache,
  PANEL_DEFAULT, PANEL_RANGE, PANEL_CENTER_MIN, PANEL_STORE_KEY, panelRange, clampPanelWidths, parsePanelWidths, parseColsEnv, panelKeyDelta,
  talkParse, TALK_ASK_QA_MAX, TALK_ASK_Q_MAX, TALK_ASK_A_MAX, talkCleanText, talkKey, talkSame, TALK_MAX_DEFAULT, TALK_USER_MAX, TALK_USER_TOTAL_MAX, TALK_BLOCKS_MAX, TALK_FILE_MAX,
  talkUserSys, readUserParts, READ_USER_PASTE_MAX, readUserImgNums, READ_USER_IMG_MAX, READ_ATT_MAX, transcriptImageOf, transcriptImagePick, READ_IMG_DATA_MAX, transcriptImageMeta, transcriptIndexPick, cachePut, readImgNoKeep, READ_IMG_URL_MAX, READ_IMG_NO_HOLD,
  READ_TERM_DEFAULT, READ_TERM_MIN, READ_MAIN_MIN, READ_STORE_KEY, READ_STORE_MAX, readIsNarrow, readSideShown, readTailStep, readFillPlan, readFillPrevNext, readTermWait, readTermMax, readTermWidth, readIsNumText, readTableAligns, readParseStore, readStoreSet, readDefault, readStoreStart, READ_SEND_MAX, readCleanSend, READ_PASTE_MIN_CHARS, READ_PASTE_MAX_CARDS, readPasteShouldFold, readPasteNum, slashTokenAt, slashTokenFill, talkDropMarks, talkPreview, wsTimeLabel, TALK_PREVIEW_MAX, wsPreviewOn, askPickStep, askSelState, readPasteInfo, readPasteJoin, readPasteName, readPasteSend, readPasteAccept, readPasteCmdBlock, readPasteUnfold, READ_FILL_MAX, readFillClean, readFillPush, readFillTake, readFillView, GIT_FILE_MAX, GIT_UP_MAX, GIT_CACHE_MS, gitNameOk, gitHeadParse, gitDirPointer, gitRefLabel, gitView, gitViewText, gitCacheStale, COMP_HOLD_GIVEUP_MS, COMP_HOLD_SETTLE_MS, compHoldAdd, compHoldRestore, compHoldVerdict, readFillAppend,ASK_REQ_MAX_BYTES, ASK_VALUE_MAX, ASK_ANCESTOR_MAX, ASK_MIN_LEFT_SEC, ASK_ACK_MS, askParseRequest, askRequestIdent, askAncestorStep, askAncestorOf, askWantOn, askTimeLeftOk, askAckState, askPubHex, askSignText, askRemainingSec, askView, askBuildAnswer, askAnswerJson, readCanSend, readCanSendFirst, readFirstBase, promptBoxCheck, promptGhost, promptBoxImages, firstSendVerdict, READ_BUSY_TOOL_MS, READ_BUSY_WAIT_MS, READ_BUSY_POLL_MS, READ_NOW_KEY, actOpenPreAge, readCanSendBusy, readBusyBlock, busySendVerdict, queueKeyShown, nowSendVerdict, READ_STOP_WAIT_MS, READ_STOP_POLL_MS, READ_STOP_GAP_MS, READ_STOP_SNAP_MS, READ_STOP_ESC, READ_STOP_CLEAR, stopKeyShown, stopKeyAnywhere, stopScreenState, stopVerdict, stopConfirmVerdict, stopValid, stoppedCtx, stopClearOk, ctxWithSubs, readCanSendStopped, talkLastUserText, READ_FIRST_WAIT_MS, READ_FIRST_POLL_MS, isClaudeFront, isTermReply, isPassiveTermInput, talkLast, talkLastTwo, READ_TALK_SLACK_MS, READ_STATS_KEEP_DAYS, READ_STATS_MAX, readDayKey, readStatsParse, readStatsBump, readStatsLoad, readStatsSave,
  mdParse, MD_INPUT_MAX, MD_BLOCK_MAX, MD_TABLE_COLS, MD_TABLE_ROWS, MD_CODE_LINES, MD_PIECE_MAX, MD_CELLS_MAX, MD_PIECES_MAX,
  surfaceParse, surfKvShort, surfCheckState, surfCheckCounts, surfWarnBold, surfTagKind, surfCardsList, surfStripsList, SURF_STRIP_SUB_MAX, SURF_STRIP_LIST_SUB, SURF_STRIP_LIST_VALUE, SURF_STRIP_VALUE_MAX, surfChoiceRow, surfFoldEnd, surfFoldLen, surfItemCount, SURF_CHECKS_MAX, SURF_CHECK_ITEM_MAX, SURF_CHECK_BASIS_MAX, SURF_WARN_COND_MAX, SURF_WARN_BOLD_MAX, surfStatCols, surfCardCols, surfNum, surfIcon, surfTrend, surfFmt, surfFmtShort, surfAxis, surfLabelIdx, SURF_ICONS, SURF_TRENDS, SURF_GRAPHS_MAX, SURF_PTS_MIN, SURF_PTS_MAX, SURF_UNIT_MAX, SURF_NUM_ABS_MAX, SURF_LABELS_MAX, SURF_RANGE_MAX, SURF_RANGE_GROUPS_MAX, SURF_STRIP_MAX, SURF_STRIP_GROUPS_MAX, SURF_LINES_MAX, SURF_CHARS_MAX, SURF_TITLE_MAX, SURF_SUB_MAX, SURF_SECTIONS_MAX, SURF_SECTION_TITLE_MAX, SURF_SECTION_DESC_MAX, SURF_CARDS_MAX, SURF_CARD_TITLE_MAX, SURF_CARD_DESC_MAX, SURF_CARD_TAG_MAX, SURF_KEYS, SURF_STATS_MAX, SURF_STAT_LABEL_MAX, SURF_STAT_VALUE_MAX, SURF_STAT_NOTE_MAX, SURF_BARS_MAX, SURF_BAR_TEXT_MAX, SURF_KV_MAX, SURF_KV_KEY_MAX, SURF_KV_VALUE_MAX, SURF_NOTES_MAX, SURF_NOTE_TEXT_MAX, SURF_TABLE_COLS, SURF_TABLE_ROWS, SURF_CELL_MAX, SURF_CHOICE_MIN, SURF_CHOICE_MAX, SURF_OPTION_MAX, SURF_QUESTION_MAX, SURF_NEXT_MAX, SURF_NEXT_TEXT_MAX, SURF_TEXT_MAX,
};
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else { globalThis.MaruLib = api; delete globalThis.MaruLibParts; } // 렌더러(번들러 없음)에서는 전역으로 노출
})();
