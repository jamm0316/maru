'use strict';
// @MX:NOTE 연결 카드(connect-card): 세션이 권한·서비스 연결에 막혔을 때 대화 속에 띄우는 카드의 판정과 문구(순수). 파일·프로세스는 main/connect-card.js 가 맡는다
// @MX:SPEC docs/specs/connect-card.md
(function () {
const isNode = typeof module !== 'undefined' && module.exports;
const { mcpDisplay, mcpConnectKind } = isNode ? require('./skill-revise') : globalThis.MaruLibParts || {}; // 폰 화면은 이 파일만 싣는다(connText·CONN_ICON)

const CONN_KINDS = ['calendar', 'reminders', 'automation', 'accessibility', 'screen', 'connector'];
const CONN_MAC = ['calendar', 'reminders', 'automation', 'accessibility', 'screen']; // 맥 화면에서만 켤 수 있는 것
const CONN_SWITCH = ['accessibility', 'screen']; // 시스템 설정의 스위치로만 켜는 것
const CONN_PERSONAL = ['calendar', 'reminders']; // 회사 칸에서는 띄우지 않는다(개인 일정)
const CONN_NAMED = ['automation', 'connector']; // 이름(앱·서비스)이 있어야 하는 것
const CONN_ACTIONS = ['connected', 'already', 'skip', 'rest', 'refused', 'space', 'unknown']; // 도구에 돌려주는 답
const CONN_ID_RE = /^[0-9a-f]{16,32}$/;
const CONN_REQ_MAX_BYTES = 4096;
const CONN_WAIT_MAX = 570;
const CONN_NAME_MAX = 40;
const CONN_REST_MS = 7 * 24 * 3600 * 1000; // 「지금은 안 함」 뒤 쉬는 때
const CONN_KEEP_MS = 24 * 3600 * 1000; // 도구가 끝난 뒤에도 카드를 남기는 때
// 앱·서비스 이름: 글자·숫자와 몇 가지 기호만(세션이 쓴 글이 문장으로 보이지 않게)
const CONN_NAME_RE = /^[\p{L}\p{N}](?:[\p{L}\p{N} .&+_-]*[\p{L}\p{N}+])?$/u;
const connNameOk = (s) => typeof s === 'string' && s.length <= CONN_NAME_MAX && CONN_NAME_RE.test(s);

// 요청 파일 한 개를 검증한다(순수). -> { ok, req: { id, pid, at, until, k, name, asked } } | { ok:false }
function connParseRequest(text) {
  const bad = { ok: false };
  if (typeof text !== 'string' || text.length > CONN_REQ_MAX_BYTES) return bad;
  let o; try { o = JSON.parse(text); } catch { return bad; }
  if (!o || typeof o !== 'object' || Array.isArray(o) || o.v !== 1) return bad;
  if (typeof o.id !== 'string' || !CONN_ID_RE.test(o.id) || !Number.isSafeInteger(o.pid) || o.pid < 2) return bad;
  if (!Number.isFinite(o.at) || !Number.isFinite(o.until) || !(o.until > o.at) || o.until - o.at > CONN_WAIT_MAX + 5) return bad;
  if (!CONN_KINDS.includes(o.k)) return bad;
  const named = CONN_NAMED.includes(o.k);
  if (named ? !connNameOk(o.name) : o.name !== undefined) return bad;
  return { ok: true, req: { id: o.id, pid: o.pid, at: o.at, until: o.until, k: o.k, name: named ? o.name : '', asked: o.asked === true } };
}
// 서명할 글: maru-conn-v1, id, action (scripts/surface_mcp.py conn_sign_text 와 같다)
function connSignText(id, action) { return typeof id === 'string' && CONN_ID_RE.test(id) && CONN_ACTIONS.includes(action) ? ['maru-conn-v1', id, action].join('\n') : null; }
function connAnswerJson(id, action, sig) {
  if (!connSignText(id, action) || typeof sig !== 'string' || !/^[0-9a-f]{2,1024}$/.test(sig)) return null;
  return JSON.stringify({ v: 1, id, action, sig }) + '\n';
}

// ---- 「지금은 안 함」 쉼: 칸·종류·이름마다 7일. 사용자가 그 일을 다시 직접 시키면(asked) 쉬지 않는다 ----
const connKey = (space, k, name) => [space || 'me', k, String(name || '').toLowerCase()].join('|');
function connRestClean(rest, now) { const out = {}; for (const [k, v] of Object.entries(rest && typeof rest === 'object' && !Array.isArray(rest) ? rest : {})) if (Number.isFinite(v) && v > now && v <= now + CONN_REST_MS) out[k] = v; return out; }
function connResting(rest, space, req, now) { const u = rest ? rest[connKey(space, req.k, req.name)] : 0; return req.asked !== true && Number.isFinite(u) && u > now; }

// 요청을 받고 상태를 확인한 뒤 무엇을 할지(순수). status: 'ok' | 'no'(아직 안 물음·꺼짐) | 'denied'(전에 거절) | 'none'(그런 앱·서비스가 없음) | 'unknown'
//  -> { answer } 바로 답한다 | { card: 'ask' } 카드를 띄운다. 확인하지 못했으면 카드를 띄우지 않는다
const CONN_PERSONAL_APP = ['com.apple.ical', 'com.apple.reminders']; // 자동화로 돌아가도 개인 일정은 회사 칸에 열지 않는다
function connDecide(c) {
  if (c.space !== 'me' && c.req.k === 'automation' && CONN_PERSONAL_APP.includes(String(c.bundle || '').toLowerCase())) return { answer: 'space' };
  if (c.space !== 'me' && CONN_PERSONAL.includes(c.req.k)) return { answer: 'space' };
  if (c.status === 'ok') return { answer: 'already' };
  if (c.status !== 'no' && c.status !== 'denied') return { answer: 'unknown' };
  if (connResting(c.rest, c.space, c.req, c.now)) return { answer: 'rest' };
  return { card: 'ask' };
}
// 카드의 걸음(순수). step: ask(물음) | run(맥 창·설정·로그인을 기다림) | no(맥에서 거절) | fail(확인 못 함) | off(지금은 안 함) | done(연결됨) | going(이어서 하는 중)
//  ev: go | stop | skip | got | refused | error | resume | sent | stuck  -> 다음 걸음(바뀌지 않으면 그대로)
function connNext(step, ev) {
  const T = {
    ask: { go: 'run', skip: 'off', got: 'done' },
    run: { stop: 'ask', got: 'done', refused: 'no', error: 'fail', go: 'run' },
    no: { go: 'run', got: 'done', skip: 'off' },
    fail: { go: 'run', got: 'done', skip: 'off' },
    off: { go: 'run', got: 'done' },
    done: { resume: 'going' },
    going: { stuck: 'done' },
  };
  return (T[step] && T[step][ev]) || step;
}
// 도구가 아직 기다리면 이 걸음에서 줄 답. 없으면 ''(계속 기다린다)
function connAnswerFor(step) { return { done: 'connected', off: 'skip', no: 'refused', fail: 'unknown' }[step] || ''; }
// 연결을 마쳤을 때 「이어서 하기」가 필요한가: 세션을 다시 열어야 쓸 수 있는 연결(서비스)이거나, 기다리던 도구에 「연결됨」을 주지 못했으면(fed 가 아님)
function connNeedsGo(conn) { return conn.k === 'connector' || conn.fed !== true; }

// ---- 서비스 이름 찾기: `claude mcp list` 의 줄에서 이름이 맞는 서버. 앞말(claude.ai)·큰작은글자·공백은 보지 않는다 ----
const connNorm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
// 목록에 없어도 claude.ai 의 커넥터 화면에서 이을 수 있다고 아는 서비스
const CONN_CLAUDEAI = ['Gmail', 'Google Calendar', 'Google Drive', 'Notion', 'Slack', 'GitHub', 'Linear', 'Atlassian', 'Asana', 'Figma', 'Canva', 'Microsoft 365'];
// -> { status, label, name(서버 이름), via: 'login' | 'claudeai' | '' }
function connFindServer(servers, name) {
  const n = connNorm(name);
  const xs = (Array.isArray(servers) ? servers : []).map((s) => ({ s, d: mcpDisplay(s.name) })).filter((x) => n && connNorm(x.d.label) === n);
  const hit = xs.find((x) => x.s.status === 'connected') || xs.find((x) => mcpConnectKind(x.s)) || xs[0];
  if (hit) {
    const label = connNameOk(hit.d.label) ? hit.d.label : name;
    if (hit.s.status === 'connected') return { status: 'ok', label, name: hit.s.name, via: '' };
    const via = mcpConnectKind(hit.s);
    return via ? { status: 'no', label, name: hit.s.name, via } : { status: 'unknown', label, name: hit.s.name, via: '' };
  }
  const known = CONN_CLAUDEAI.find((x) => connNorm(x) === n);
  return known ? { status: 'no', label: known, name: '', via: 'claudeai' } : { status: 'none', label: '', name: '', via: '' };
}

// ---- 맥 권한 상태 읽기: osascript(JXA)의 출력 한 낱말 ----
// 자동화: 0 허용, -1743 거절, -1744 아직 안 물음, -600 앱이 꺼져 있음(물을 수 없다)
function connAutoWord(out) { const n = Number.parseInt(String(out).trim(), 10); return { 0: 'ok', '-1743': 'denied', '-1744': 'no', '-600': 'off' }[n] || 'unknown'; }
function connBoolWord(out) { const s = String(out).trim(); return s === 'true' || s === '1' ? 'ok' : s === 'false' || s === '0' ? 'no' : 'unknown'; }

// 화면에 보낼 모양. 서버 이름·주소·요청 id 밖의 값은 보내지 않는다. key 는 답할 때 맞춰 보는 값
function connView(c) {
  if (!c) return null;
  return { id: c.id, k: c.k, label: c.label || '', step: c.step, go: c.step === 'done' && connNeedsGo(c), web: c.via === 'claudeai', pane: c.denied === true, wait: c.live === true && ['ask', 'run', 'no', 'fail'].includes(c.step), err: c.err || '' };
}

// ---- 문구(PC·폰이 함께 쓴다). 세션이 쓴 글은 넣지 않고, 이름(label)만 앱이 확인한 값으로 넣는다 ----
const CONN_TEXT = {
  ko: {
    name: { calendar: '캘린더', reminders: '미리 알림', automation: '{n}', accessibility: '손쉬운 사용', screen: '화면 기록', connector: '{n}' },
    ask: { calendar: '캘린더를 연결할까요?', reminders: '미리 알림을 연결할까요?', automation: '{n} 앱을 다룰 수 있게 할까요?', accessibility: '손쉬운 사용을 켤까요?', screen: '화면 기록을 켤까요?', connector: '{n} 연결이 필요해요' },
    askD: { calendar: '일정을 보려면 필요해요. 「계속」을 누르면 맥이 작은 창으로 한 번 물어요.', reminders: '할 일을 보려면 필요해요. 「계속」을 누르면 맥이 작은 창으로 한 번 물어요.', automation: '이 앱에서 대신 일하려면 필요해요. 「계속」을 누르면 맥이 작은 창으로 한 번 물어요.', accessibility: '다른 앱의 단추와 글을 다루려면 필요해요. 「계속」을 누르면 시스템 설정으로 가요.', screen: '화면을 보고 도우려면 필요해요. 「계속」을 누르면 시스템 설정으로 가요.', connector: '「연결」을 누르면 브라우저가 열려요. 거기서 로그인하면 돼요.' },
    askWeb: '「연결」을 누르면 claude.ai 가 열려요. 거기서 {n} 연결을 마쳐 주세요.',
    run: { calendar: '맥이 띄운 창에서 허용해 주세요', reminders: '맥이 띄운 창에서 허용해 주세요', automation: '맥이 띄운 창에서 허용해 주세요', accessibility: '시스템 설정에서 Maru 를 켜 주세요', screen: '시스템 설정에서 Maru 를 켜 주세요', connector: '브라우저에서 연결을 마쳐 주세요' },
    runD: '마치면 저절로 이어져요.', runSw: '목록에서 Maru 의 스위치를 켜면 저절로 이어져요. 맥이 다시 열라고 하면 그렇게 해 주세요. 이 카드는 남아 있어요.',
    done: { calendar: '캘린더를 연결했어요', reminders: '미리 알림을 연결했어요', automation: '{n} 앱을 다룰 수 있어요', accessibility: '손쉬운 사용을 켰어요', screen: '화면 기록을 켰어요', connector: '{n} 연결을 마쳤어요' },
    off: { calendar: '캘린더를 연결하지 않았어요', reminders: '미리 알림을 연결하지 않았어요', automation: '{n} 앱을 연결하지 않았어요', accessibility: '손쉬운 사용을 켜지 않았어요', screen: '화면 기록을 켜지 않았어요', connector: '{n} 연결은 하지 않았어요' },
    no: '맥에서 허용하지 않았어요', noD: '시스템 설정에서 Maru 를 켜면 이어서 할 수 있어요.', fail: '연결을 확인하지 못했어요', failD: '다시 해 보거나, 지금은 넘어가도 돼요.', going: '하던 일을 이어서 하고 있어요',
    mac: '맥에서 한 번만 눌러 주세요', macD: { perm: '{n} 연결은 맥 화면에서만 할 수 있어요. 맥의 이 대화에 같은 카드가 있어요.', connector: '{n} 로그인은 맥의 브라우저에서 해요. 맥의 이 대화에 같은 카드가 있어요.' },
    err: { busy: '지금 하는 답이 끝나면 다시 눌러 주세요.', bg: '뒤에서 도는 작업이 끝나면 다시 눌러 주세요. 이어서 하려면 이 대화를 다시 열어야 해요.', draft: '입력줄에 쓰던 글이 있어요. 보내거나 지운 뒤 다시 눌러 주세요.', stuck: '이어서 하지 못했어요. 다시 누르거나 직접 말해 주세요.' },
    b: { go: '계속', link: '연결', skip: '지금은 안 함', stop: '그만두기', pane: '설정 열기', again: '다시 열기', retry: '다시 하기', resume: '이어서 하기' },
  },
  en: {
    name: { calendar: 'Calendar', reminders: 'Reminders', automation: '{n}', accessibility: 'Accessibility', screen: 'Screen Recording', connector: '{n}' },
    ask: { calendar: 'Connect Calendar?', reminders: 'Connect Reminders?', automation: 'Let Maru work in {n}?', accessibility: 'Turn on Accessibility?', screen: 'Turn on Screen Recording?', connector: '{n} needs to be connected' },
    askD: { calendar: 'Needed to see your events. After "Continue", your Mac asks once in a small window.', reminders: 'Needed to see your to-dos. After "Continue", your Mac asks once in a small window.', automation: 'Needed to work in this app for you. After "Continue", your Mac asks once in a small window.', accessibility: 'Needed to use buttons and text in other apps. "Continue" opens System Settings.', screen: 'Needed to see your screen and help. "Continue" opens System Settings.', connector: '"Connect" opens your browser. Sign in there.' },
    askWeb: '"Connect" opens claude.ai. Connect {n} there.',
    run: { calendar: 'Allow it in the window on your Mac', reminders: 'Allow it in the window on your Mac', automation: 'Allow it in the window on your Mac', accessibility: 'Turn on Maru in System Settings', screen: 'Turn on Maru in System Settings', connector: 'Finish connecting in your browser' },
    runD: 'Maru goes on by itself when you are done.', runSw: 'Turn on the switch for Maru and it goes on by itself. If your Mac asks to reopen Maru, do so. This card stays here.',
    done: { calendar: 'Calendar is connected', reminders: 'Reminders is connected', automation: 'Maru can work in {n}', accessibility: 'Accessibility is on', screen: 'Screen Recording is on', connector: '{n} is connected' },
    off: { calendar: 'Calendar was not connected', reminders: 'Reminders was not connected', automation: '{n} was not connected', accessibility: 'Accessibility was not turned on', screen: 'Screen Recording was not turned on', connector: '{n} was not connected' },
    no: 'Not allowed on your Mac', noD: 'Turn on Maru in System Settings to go on.', fail: 'Could not check the connection', failD: 'Try again, or skip it for now.', going: 'Going on with the work',
    mac: 'One tap on your Mac', macD: { perm: '{n} can only be connected on the Mac. The same card is in this chat on your Mac.', connector: 'You sign in to {n} in the browser on your Mac. The same card is in this chat on your Mac.' },
    err: { busy: 'Tap again when the current answer is done.', bg: 'Tap again when the background work is done. Going on reopens this chat.', draft: 'There is unsent text in the input line. Send or clear it, then tap again.', stuck: 'Could not go on. Tap again, or just say it.' },
    b: { go: 'Continue', link: 'Connect', skip: 'Not now', stop: 'Stop', pane: 'Open Settings', again: 'Open again', retry: 'Try again', resume: 'Go on' },
  },
};
// 카드 한 장의 글과 단추(순수). phone: 폰에서 그린다. -> { name, title, desc, line(한 줄로 보임), spin, pri, sec }  pri·sec: { act, label } | null
function connText(v, lang, phone) {
  const X = CONN_TEXT[lang] || CONN_TEXT.ko; const f = (s) => String(s).split('{n}').join(v.label || X.name[v.k]);
  const btn = (act, key) => ({ act, label: X.b[key] }); const named = f(X.name[v.k]);
  const out = (title, desc, pri, sec, o) => ({ name: named, title: f(title), desc: f(desc || ''), pri: pri || null, sec: sec || null, line: false, spin: false, ...o });
  const onMac = phone && !v.web; const sw = v.pane === true || CONN_SWITCH.includes(v.k); // 한 번 거절한 것은 맥이 다시 묻지 않아 설정에서 켠다
  if (v.step === 'done') return out(X.done[v.k], X.err[v.err] || '', v.go ? btn('resume', 'resume') : null, null, { line: true });
  if (v.step === 'going') return out(X.going, '', null, null, { line: true, spin: true });
  if (v.step === 'off') return out(X.off[v.k], '', onMac ? null : btn('go', 'link'), null, { line: true });
  if (onMac) return out(X.mac, v.k === 'connector' ? X.macD.connector : X.macD.perm, null, v.step === 'run' ? null : btn('skip', 'skip'));
  if (v.step === 'run') return out(sw ? X.run.screen : X.run[v.k], sw ? X.runSw : X.runD, sw ? btn('pane', 'again') : v.k === 'connector' ? btn('open', 'again') : null, btn('stop', 'stop'), { spin: true });
  if (v.step === 'no') return out(X.no, X.noD, btn('pane', 'pane'), btn('skip', 'skip'));
  if (v.step === 'fail') return out(X.fail, X.failD, btn('go', 'retry'), btn('skip', 'skip'));
  return out(X.ask[v.k], v.web ? X.askWeb : X.askD[v.k], v.k === 'connector' ? btn('go', 'link') : btn('go', 'go'), btn('skip', 'skip'));
}
// 종류마다 아이콘(24칸 선 그림). PC·폰·설정이 함께 쓴다
const CONN_ICON = {
  calendar: ['M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z', 'M4 10.5h16', 'M8.5 3.5v4', 'M15.5 3.5v4'],
  reminders: ['M4 6.5l1.5 1.5L8 5', 'M4 13l1.5 1.5L8 11.5', 'M4 19.5L5.5 21 8 18', 'M11.5 6.5H20', 'M11.5 13H20', 'M11.5 19.5H20'],
  automation: ['M4 5h12v9H4z', 'M4 8h12', 'M12 12l8 3.2-3.4 1.4L15.200 20z'],
  accessibility: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 7.300v.01', 'M8 10l4 1 4-1', 'M12 11v2.500', 'M9.500 17.500l2.500-4 2.500 4'],
  screen: ['M4 5h16v11H4z', 'M9 20h6', 'M12 16v4', 'M12 8.500a2 2 0 1 0 0 4 2 2 0 0 0 0-4z'],
  connector: ['M9.500 14.500l5-5', 'M11 6.500l1.500-1.500a4 4 0 0 1 6 6L17 12.500', 'M13 17.500L11.500 19a4 4 0 0 1-6-6L7 11.500'],
};
const CONN_ACTS = ['go', 'skip', 'stop', 'pane', 'open', 'resume'];
// 폰에서 받는 동작: 맥 화면이 필요한 것은 받지 않는다
function connPhoneActOk(v, act) { return !!v && (act === 'resume' || act === 'skip' || (v.web === true && ['go', 'stop', 'open'].includes(act))); }

// 「이어서 하기」를 눌렀을 때 앱이 보내는 고정 문장. 읽기 화면은 똑같은 글일 때만 말풍선 대신 한 줄로 그린다
const CONN_GO = {
  ko: '[마루 자동 알림] 사용자가 「이어서 하기」를 눌렀어요. 앞서 요청한 연결이 끝났으니, 그 연결이 없어 멈춘 일을 이어서 해 주세요.',
  en: '[Maru auto notice] The user pressed "Go on". The connection you asked for is ready. Go on with the work that stopped because of it.',
};
function connGoText(lang) { return CONN_GO[lang] || CONN_GO.ko; }
function connIsGo(text) { const s = typeof text === 'string' ? text.trim() : ''; return s === CONN_GO.ko || s === CONN_GO.en; }

// ---- 설정 「연결」 묶음의 줄(순수). st: { calendar, reminders, accessibility, screen } 는 'ok'|'no'|'denied'|'unknown', servers: 목록 ----
//  -> { mac: [{ k, state }], svc: [{ name, label, state, via }] }  state: on | off | denied | unknown
function connRows(st, servers) {
  const word = (s) => ({ ok: 'on', no: 'off', denied: 'denied' }[s] || 'unknown');
  const mac = ['calendar', 'reminders', 'automation', 'accessibility', 'screen'].map((k) => ({ k, state: k === 'automation' ? 'unknown' : word(st && st[k]) }));
  const svc = (Array.isArray(servers) ? servers : []).map((s) => { const via = mcpConnectKind(s); return { name: s.name, label: mcpDisplay(s.name).label, state: s.status === 'connected' ? 'on' : via ? 'off' : 'unknown', via }; });
  return { mac, svc };
}

// 폰에는 서버 이름을 빼고, 폰에서 이을 수 있는지(web)만 보낸다(R9)
function connPhoneRows(r) { return { ok: r.ok === true, mac: r.mac || [], svc: (r.svc || []).map((x) => ({ label: x.label, state: x.state, web: x.via === 'claudeai' })), svcOk: r.svcOk === true }; }

const api = {
  CONN_KINDS, CONN_MAC, CONN_SWITCH, CONN_ACTIONS, CONN_ACTS, CONN_ICON, CONN_REQ_MAX_BYTES, CONN_REST_MS, CONN_KEEP_MS, connNameOk, connParseRequest, connSignText, connAnswerJson, connKey, connRestClean, connResting,
  connDecide, connNext, connAnswerFor, connNeedsGo, connFindServer, connAutoWord, connBoolWord, connView, connText, connPhoneActOk, connGoText, connIsGo, connRows, connPhoneRows,
};
if (isNode) module.exports = api;
else Object.assign(globalThis.MaruLibParts || (globalThis.MaruLibParts = {}), api);
})();
