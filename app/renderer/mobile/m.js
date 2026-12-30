'use strict';
// 마루 모바일 화면(폰). 맥 앱의 main/mobile.js 서버에 붙는다. 명세: docs/specs/mobile.md
// 바깥에서 온 글은 textContent 로만 그린다. 열쇠는 이 기기의 localStorage 에만 둔다.
(function () {
const KEY = 'maru.mobile.key';
const DRAFT = 'maru.mobile.draft'; // 쓰던 글: 대화마다 따로, 앱을 다시 열어도 남긴다(R11). 이 기기에만 두고, 보내거나 연결을 끊으면 지운다
const CO_ON = 'maru.mobile.coOn'; // 이 폰에 회사 칸이 켜져 있었는지: 맥이 쉬는 중에 열어도 입력창을 보이려고 기억한다
const TICKET = 'maru.mobile.ticket'; const PAIR_WAIT_MS = 10 * 60 * 1000; // 맥의 「연결」을 기다리는 짝짓기 하나
let pairRun = null; // 지금 묻고 있는 짝짓기(그만두면 null)
const BUILD = '1230e'; // 폰에 새 화면이 닿았는지 「설정」 맨 아래에서 본다(화면 파일을 고칠 때 올린다)
const $app = document.getElementById('app');
// 화면 글(한국어·영어). 폰 언어가 한국어면 한국어, 아니면 영어
const STR = {
  ko: { noteGo: '연결을 마치고 하던 일을 이어서 해요', cnFail: '지금은 할 수 없어요. 잠시 뒤 다시 눌러 주세요.', cnList: '연결', cnMac: '이 맥', cnSvc: '서비스', cnOn: '연결됨', cnOnMac: '맥에서', cnLink: '연결', cnUnk: '확인 못 함', cnApps: '다른 앱 다루기', cnLoad: '맥에 확인하는 중이에요…', cnErr: '맥에서 목록을 읽지 못했어요.', cnNote: '「맥에서」는 맥의 설정 「연결」에서 켤 수 있어요.', optSrc: '출처: {src}', grHi: '안녕하세요. 뭘 도와드릴까요? 😊', grBack: '다시 오셨네요. 이번엔 뭘 도와드릴까요? 😊', grLong: '오랜만이에요. 이번엔 뭘 도와드릴까요? 😊', grMorning: '좋은 아침이에요. 오늘은 뭘 도와드릴까요? ☀️', grNew: '새로 시작해요. 무엇을 도와드릴까요?', grSug: '「{t}」부터 해 보시는 건 어떠세요?', grGo: '해 볼게요', grNo: '다음에요', grYes: '권한 일을 입력창에 넣었어요. 보고 보내 주세요', grOn: '먼저 말 걸기 켜기', grOff: '먼저 말 걸기 끄기', chats: '대화', chMain: '이어지는 대화', chHere: '보는 중', chKids: '「{n}」의 하위 대화', chDone: '완료', chEtc: '기타', chNoDone: '완료한 작업이 없어요.', chNoPast: '지난 대화가 없어요.', chBack: '대화 목록으로', chPast: '지난 대화', chMoreN: '{n}개 더 보기', pjCloseNote: '닫아도 「프로젝트」에서 다시 열 수 있어요.', pjs: '프로젝트', pjNew: '새 프로젝트', pjMake: '만들기', pjMaking: '만드는 중이에요', pjMade: '「{n}」 프로젝트를 만들었어요', pjName: '이름', pjDesc: '설명 (없어도 돼요)', pjNote: '폴더와 지침은 맥에서 정할 수 있어요.', pjNone: '아직 프로젝트가 없어요.', pjEmpty: '아직 대화가 없어요.', pjBack: '프로젝트 목록으로', pjFail: '프로젝트를 읽지 못했어요. 눌러서 다시 읽기', pjGone: '이 프로젝트는 이제 열 수 없어요.', pjSame: '같은 이름의 프로젝트가 있어요.', pjBadName: '이 이름은 쓸 수 없어요. 다른 이름을 써 주세요.', pjLong: '설명은 80자까지 쓸 수 있어요.', pjMax: '프로젝트를 더 만들 수 없어요. 맥에서 안 쓰는 것을 정리해 주세요.', chNew: '새 대화', chNewWait: '새 대화를 여는 중이에요', sendUnsure: '맥에 닿았는지 확인하지 못했어요. 답을 잠시 기다려 보고 없으면 다시 보내 주세요', chWait: '앞에 누른 일을 하는 중이에요. 잠시만 기다려 주세요', chPastFail: '지난 대화를 읽지 못했어요. 눌러서 다시 읽기', chOpenWait: '대화를 여는 중이에요', chMenu: '「{n}」 관리', chRename: '이름 바꾸기', chName: '대화 이름', chSave: '저장', chClose: '닫기', chCloseNote: '닫으면 지난 대화로 옮겨져요. 다시 열 수 있어요.', chCloseQ: '아직 하던 일이 있어요. 멈추고 닫을까요?', chClear: '대화 비우기', chClearNote: '비운 대화는 지난 대화에서 다시 열 수 있어요.', chClearQ: '지금까지의 대화를 비우고 새로 시작할까요?', chFail: '지금은 할 수 없어요. 잠시 뒤에 다시 해 주세요.', chLiveQ: '방금까지 쓴 대화예요. 다른 곳에서 열려 있을 수 있어요. 그래도 여기서 열까요?', chGone: '이 대화는 이제 열 수 없어요.', chFresh: '무엇이든 물어보세요. 마루 대화는 그대로 있어요.', rsQ: '긴 대화예요. 어떻게 이어 갈까요?', rsSum: '요약해서 이어 가기', rsFull: '전체를 그대로 이어 가기', rsNote: '요약하면 사용량이 적게 들어요.', today: '오늘', yday: '어제', klOpen: '「{t}」 하위 세션 열기', klView: '끝난 하위 세션 「{t}」 보기', klDone: '끝남', klMore: '외 {n}개', klMoreA: '다른 하위 세션 {n}개 펼치기', klFold: '접기', klFoldA: '하위 세션 목록 접기', noMacbox: '맥에 확인 창이 떠 있어서 보낼 수 없어요. 맥에서 그 창을 닫아 주세요.', noWait: '먼저 답이 필요한 질문이 있어요.', noSess: '맥에서 이 대화가 아직 준비되지 않았어요. 꺼져 있으면 맥 마루에서 다시 열어 주세요.', noSlash: '이 명령은 폰에서 보낼 수 없어요.', noImgSlash: '사진과 명령은 함께 보낼 수 없어요.', pasteN: '붙여 넣은 글 · {n}줄', fromSess: '다른 세션이 보낸 말', sendBusy: '앞에 쓴 말을 보내는 중이에요', photoN: '사진 {n}장', projMac: '전하기는 맥 앱에서 눌러 주세요', sNeed: '확인이 필요해요', sThink: '생각하는 중', sWork: '일하는 중', sListen: '듣는 중', pdWake: '쉬던 대화를 다시 여는 중이에요. 열리면 바로 보낼게요', pdFirst: '새 대화를 준비하고 있어요. 준비되면 바로 보낼게요', pdSend: '맥에 보내고 있어요', pdLong: '조금 더 걸리고 있어요. 다시 보내지 않으셔도 돼요', sendA: '보내기', petDog: '마루 부르기', stop: '멈추기', cantStop: '지금은 멈출 수 없어요.', stopped: '멈췄어요.', noteWake: '보고가 와서 마루가 확인합니다', noteKid: '하위 세션 보고', noteTask: '백그라운드 작업 알림', noteAgent: '에이전트 보고', offAt: '맥이 쉬는 중 · 마지막 {t}', waitN: '답을 기다리는 일이 {n}개', offPill: '맥이 깨면 바로 이어져요. 쓰던 글은 남겨 둘게요.', need: '답이 필요해요', waitsFor: '「{n}」가 답을 기다려요', answer: '답하기', empty: '아직 대화가 없어요.', memo: '맥이 깨면 보낼 수 있어요', sayChild: '이 작업에 말하기', backLead: '마루로 돌아가기', loading: '대화를 불러오는 중이에요.', emptyOff: '지금은 대화를 불러올 수 없어요. 맥이 깨면 보여 드릴게요.', offNever: '맥이 쉬는 중', more: '모두 보기', lessTx: '접기', say: '마루에게 말하기', busyN: '{n}개 일하는 중', settings: '설정', working: '마루가 일하는 중',  idle: '쉬는 중', maru: '마루', noWork: '열린 작업이 없어요.', askMac: '이 질문은 맥에서 답해 주세요', reading: '질문을 읽는 중이에요', readingNote: '맥 화면에 질문이 보이면 여기에도 나와요. 폴더 사용 허락은 맥에서 확인해 주세요.', allow: '이 일을 허락할까요?', pickNote: '고른 답만 맥으로 보내요. 마루가 대신 고르지 않아요.', macOff: '맥이 쉬는 중이에요', macOn: '맥과 연결됨', unpair: '이 폰 연결 끊기', unpairQ: '이 폰의 연결을 끊을까요? 다시 쓰려면 맥에서 QR 을 찍어야 해요.', pairing: '맥과 연결하는 중', pairingP: '맥의 마루 화면에서\n「연결」을 눌러 주세요.', pairFar: '맥에 닿지 못하고 있어요.\n맥과 두 기기의 Tailscale 이 켜져 있는지 봐 주세요.', pairFail: '연결하지 못했어요', pairFailP: '맥의 마루에서 「폰 연결」을 눌러 새 QR 을 찍어 주세요.', pairQ: '이 폰을 마루에 연결할까요?', pairGo: '연결하기', spMe: '개인', spCo: '회사', coOff: '이 폰에는 회사 칸이 꺼져 있어요. 맥의 마루에서 설정의 「폰 연결」을 열고 이 기기의 「회사 칸 보기」를 켜 주세요.', attach: '사진 붙이기', attFail: '사진을 붙이지 못했어요.', attBig: '사진이 너무 커요.', attMax: '사진은 한 번에 4장까지예요.', theme: '화면', thSys: '기기 설정', thDark: '어둡게', thLight: '밝게', unattach: '사진 빼기', pairNeed: '마루와 연결해 주세요', pairNeedP: '맥의 마루에서 「폰 연결」을 누르고, 나오는 QR 을 이 폰 카메라로 찍어 주세요.', pairCodeP: '맥의 마루에서 「폰 연결」을 누르면 QR 아래에 8자리 코드가 나와요. 그 코드를 넣어 주세요.', codePh: '8자리 코드', orCode: '코드로 연결하기', badCode: '코드를 다시 확인해 주세요. 맥에서 「새 QR」을 누르면 새 코드가 나와요.', nextQ: '이어서 말하기', choose: '골라서 답하기', cantSend: '지금은 보낼 수 없어요. 잠시 뒤에 다시 보내 주세요.', lost: '연결이 끊겼어요.', sendFail: '보내지 못했어요.', changed: '질문이 바뀌었어요. 다시 확인해 주세요.', answerFail: '답을 보내지 못했어요.', notiOn: '알림 받기', notiOff: '알림 끄기', notiOnNow: '답이 필요할 때 이 폰에 알려 드려요.', notiInstall: '알림을 받으려면 공유 단추에서 「홈 화면에 추가」를 누르고 홈 화면의 마루로 열어 주세요. 홈 화면 앱은 사파리와 따로라서, 처음 한 번 맥의 8자리 코드로 다시 연결해요.', notiDenied: '알림이 꺼져 있어요. 폰 설정의 알림에서 마루를 켜 주세요.', notiFail: '알림을 켜지 못했어요.', notiNone: '이 브라우저는 알림을 받을 수 없어요.' },
  en: { noteGo: 'Connected, going on with the work', cnFail: 'Not possible right now. Try again in a moment.', cnList: 'Connections', cnMac: 'This Mac', cnSvc: 'Services', cnOn: 'Connected', cnOnMac: 'On the Mac', cnLink: 'Connect', cnUnk: 'Not checked', cnApps: 'Work in other apps', cnLoad: 'Checking with your Mac…', cnErr: 'Could not read the list from your Mac.', cnNote: 'Turn on the "On the Mac" items in Settings, Connections on your Mac.', optSrc: 'Source: {src}', grHi: 'Hello. What can I help with? 😊', grBack: 'Welcome back. What can I help with this time? 😊', grLong: 'It has been a while. What can I help with? 😊', grMorning: 'Good morning. What can I help with today? ☀️', grNew: 'A fresh start. What can I help with?', grSug: 'How about starting with "{t}"?', grGo: 'Let\'s do it', grNo: 'Not now', grYes: 'I put it in the message box. Check it and send', grOn: 'Let Maru speak first', grOff: 'Stop Maru speaking first', chats: 'Chats', chMain: 'Ongoing chat', chHere: 'open now', chKids: 'Chats under “{n}”', chDone: 'Done', chEtc: 'Other', chNoDone: 'Nothing is done yet.', chNoPast: 'No past chats.', chBack: 'Back to chats', chPast: 'Past chats', chMoreN: 'Show {n} more', pjCloseNote: 'You can open it again from Projects.', pjs: 'Projects', pjNew: 'New project', pjMake: 'Create', pjMaking: 'Creating', pjMade: 'Created the project “{n}”', pjName: 'Name', pjDesc: 'Description (optional)', pjNote: 'You can set the folder and instructions on your Mac.', pjNone: 'No projects yet.', pjEmpty: 'No chats yet.', pjBack: 'Back to projects', pjFail: 'Could not read projects. Tap to try again', pjGone: 'This project can no longer be opened.', pjSame: 'A project with this name already exists.', pjBadName: 'This name can’t be used. Please try another.', pjLong: 'The description can be up to 80 characters.', pjMax: 'No more projects can be created. Tidy up unused ones on your Mac.', chNew: 'New chat', chNewWait: 'Opening a new chat', sendUnsure: 'Could not confirm it reached your Mac. Wait a moment for an answer before sending again', chWait: 'Still working on your last tap. One moment', chPastFail: 'Could not read past chats. Tap to try again', chOpenWait: 'Opening the chat', chMenu: 'Manage "{n}"', chRename: 'Rename', chName: 'Chat name', chSave: 'Save', chClose: 'Close', chCloseNote: 'Closed chats move to Past chats. You can open them again.', chCloseQ: 'This chat is still working. Stop it and close?', chClear: 'Clear chat', chClearNote: 'You can open the cleared chat again from Past chats.', chClearQ: 'Clear this chat and start fresh?', chFail: 'Can\'t do that right now. Please try again in a moment.', chLiveQ: 'This chat was used a few minutes ago and may be open elsewhere. Open it here anyway?', chGone: 'This chat can no longer be opened.', chFresh: 'Ask anything. Your chat with Maru stays as it is.', rsQ: 'This is a long chat. How do you want to continue?', rsSum: 'Continue from a summary', rsFull: 'Continue with the full chat', rsNote: 'A summary uses less of your plan.', today: 'Today', yday: 'Yesterday', klOpen: 'Open sub-session “{t}”', klView: 'View completed sub-session “{t}”', klDone: 'Done', klMore: '+{n} more', klMoreA: 'Show other sub-sessions: {n}', klFold: 'Collapse', klFoldA: 'Collapse sub-session list', noMacbox: 'A dialog is open on your Mac. Close it there, then send again.', noWait: 'A question needs your answer first.', noSess: 'This conversation isn\'t ready on your Mac. If it is closed, open it again in Maru there.', noSlash: 'This command can\'t be sent from the phone.', noImgSlash: 'Photos and commands can\'t be sent together.', pasteN: 'Pasted text · lines: {n}', fromSess: 'Sent by another session', sendBusy: 'Still sending your last message', photoN: 'Photos: {n}', projMac: 'Send this from the Mac app', sNeed: 'Needs your answer', sThink: 'Thinking', sWork: 'Working', sListen: 'Listening', pdWake: 'Waking this chat up. Your message goes as soon as it is ready', pdFirst: 'Getting the new chat ready. Your message goes as soon as it is', pdSend: 'Sending to your Mac', pdLong: 'Taking a little longer. No need to send it again', sendA: 'Send', petDog: 'Call Maru', stop: 'Stop', cantStop: 'Can\'t stop right now.', stopped: 'Stopped.', noteWake: 'A report arrived, Maru is reading it', noteKid: 'Sub-session report', noteTask: 'Background task notice', noteAgent: 'Agent report', offAt: 'Mac is resting · last {t}', waitN: '{n} waiting for your answer', offPill: 'This picks up as soon as your Mac wakes. Your draft stays here.', need: 'Needs your answer', waitsFor: '"{n}" is waiting for you', answer: 'Answer', empty: 'No messages yet.', memo: 'You can send when your Mac wakes', sayChild: 'Message this task', backLead: 'Back to Maru', loading: 'Loading the conversation.', emptyOff: 'The conversation cannot be loaded now. It will show when your Mac wakes.', offNever: 'Mac is resting', more: 'Show all', lessTx: 'Show less', say: 'Message Maru', busyN: '{n} working', settings: 'Settings', working: 'Maru is working',  idle: 'Resting', maru: 'Maru', noWork: 'No open work.', askMac: 'Please answer this one on your Mac', reading: 'Reading the question', readingNote: 'When the question shows on your Mac, it shows here too. Folder access is confirmed on the Mac.', allow: 'Allow this?', pickNote: 'Only the answer you pick goes to your Mac. Maru never picks for you.', macOff: 'Your Mac is resting', macOn: 'Connected to your Mac', unpair: 'Disconnect this phone', unpairQ: 'Disconnect this phone? To use it again, scan the QR on your Mac.', pairing: 'Connecting to your Mac', pairingP: 'Click Connect\nin Maru on your Mac.', pairFar: 'Can\'t reach your Mac.\nCheck that the Mac is on and Tailscale is on for both.', pairFail: 'Could not connect', pairFailP: 'Open Connect phone in Maru on your Mac and scan the new QR.', pairQ: 'Connect this phone to Maru?', pairGo: 'Connect', spMe: 'Personal', spCo: 'Company', coOff: 'Company tasks are off on this phone. In Maru on your Mac, open Settings, then Connect phone, and turn on Show company tasks for this device.', attach: 'Attach photo', attFail: 'Could not attach the photo.', attBig: 'The photo is too large.', attMax: 'Up to 4 photos at a time.', theme: 'Appearance', thSys: 'System', thDark: 'Dark', thLight: 'Light', unattach: 'Remove photo', pairNeed: 'Connect to Maru', pairNeedP: 'Open Connect phone in Maru on your Mac, then scan the QR with this phone\'s camera.', pairCodeP: 'Open Connect phone in Maru on your Mac. An 8-character code shows under the QR. Enter it here.', codePh: '8-character code', orCode: 'Connect with a code', badCode: 'Please check the code. Click New QR on your Mac for a new one.', nextQ: 'Continue with', choose: 'Pick an answer', cantSend: 'Can\'t send right now. Please try again in a moment.', lost: 'Disconnected.', sendFail: 'Could not send.', changed: 'The question changed. Please check again.', answerFail: 'Could not send your answer.', notiOn: 'Get notifications', notiOff: 'Turn off notifications', notiOnNow: 'This phone will be notified when Maru needs your answer.', notiInstall: 'To get notifications, tap Share, choose Add to Home Screen, then open Maru from your Home Screen. The Home Screen app is separate from Safari, so connect it once with the 8-character code on your Mac.', notiDenied: 'Notifications are off. Turn them on for Maru in your phone settings.', notiFail: 'Could not turn on notifications.', notiNone: 'This browser can\'t receive notifications.' },
};
// 사용자가 쓰지 않은 기록(맥이 sys 로 표시)은 말풍선 대신 한 줄로 그린다(reading-view R37)
const NOTE = { go: 'noteGo', wake: 'noteWake', idle: 'noteKid', task: 'noteTask', agent: 'noteAgent' };
const LANG = /^ko\b/i.test(navigator.language || '') ? 'ko' : 'en';
document.documentElement.lang = LANG;
function T(k, p) { let s = (STR[LANG][k] !== undefined ? STR[LANG][k] : STR.ko[k]) || k; if (p) for (const x in p) s = s.split('{' + x + '}').join(String(p[x])); return s; }
function readDrafts() { try { const o = JSON.parse(localStorage.getItem(DRAFT) || '{}'); return new Map(Object.entries(o && typeof o === 'object' ? o : {}).filter((x) => typeof x[1] === 'string')); } catch { return new Map(); } }
const st = { tops: {}, dgOpen: new Map(), dgAll: new Set(), greets: new Map(), goMs: 0, kids: [], klOpen: new Set(), pends: [], goAt: 0, coOn: localStorage.getItem(CO_ON) === '1', atts: [], theme: ['dark', 'light'].includes(localStorage.getItem('maru.mobile.theme')) ? localStorage.getItem('maru.mobile.theme') : '', space: localStorage.getItem('maru.mobile.space') === 'co' ? 'co' : 'me', pushOn: false, key: localStorage.getItem(KEY) || '', list: [], active: null, cur: null, talk: [], perm: null, sheet: null, off: false, offAt: 0, drafts: readDrafts(), busy: false, talkFor: null, talkKey: '', surf: [], sentAt: 0 };

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
function svg(d) { const NS = 'http://www.w3.org/2000/svg'; const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); for (const x of d) { const p = document.createElementNS(NS, x[0]); for (const k in x[1]) p.setAttribute(k, x[1][k]); s.appendChild(p); } return s; }
function dog(pose, scale) {
  const D = globalThis.MaruDogSprites; const c = document.createElement('canvas');
  c.width = D.W; c.height = D.H; c.className = 'dogc'; c.style.width = D.W * scale + 'px'; c.style.height = D.H * scale + 'px';
  try { const col = getComputedStyle(document.documentElement).getPropertyValue(st.off ? '--dogoff' : '--gold').trim() || 'gray'; D.paint(c.getContext('2d'), 'golden', pose, () => col); /* 시안대로 한 색(금색, 쉬는 중엔 회색) */ } catch { /* 그림 실패: 빈 칸 */ }
  return c;
}
// 알림은 다시 그려도 지워지지 않게 화면(.app) 밖에 둔다(12-23 실기: 보내기가 거절된 알림이 바로 지워져 말없이 안 보내진 것처럼 보였다)
function toast(t) { for (const o of document.querySelectorAll('.toast')) o.remove(); const x = el('div', 'toast', t); x.setAttribute('role', 'alert'); document.body.appendChild(x); setTimeout(() => x.remove(), 2600); }
// 초안 열쇠: 그 칸의 마루 대화는 칸 이름(작업 목록을 받기 전에도 같다), 다른 작업은 작업 id. 다른 대화의 글이 입력창에 뜨지 않게 한다
function draftKey() { const l = lead(); return !st.cur || (l && l.id === st.cur) ? '@' + st.space : st.cur; }
function setDraft(v, k) {
  const key = k || draftKey(); st.drafts.delete(key); if (v) st.drafts.set(key, v);
  while (st.drafts.size > 20) st.drafts.delete(st.drafts.keys().next().value); // 끝난 작업의 초안이 쌓이지 않게 오래된 것부터 버린다
  saveDrafts();
}
// 보내는 중인 글도 함께 저장한다: 다 보내기 전에 앱이 꺼져도 글이 남는다
function saveDrafts() {
  const o = Object.fromEntries(st.drafts); for (const p of st.pends) if (!p.okAt && p.text) o[p.dk] = p.text + (o[p.dk] ? '\n' + o[p.dk] : '');
  try { localStorage.setItem(DRAFT, JSON.stringify(o)); } catch { /* 저장 공간이 없으면 이번에만 남는다 */ }
}
const hm = (ms) => { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

// ---- 서버 ----
// 부름마다 기다리는 한도를 둔다. 아이폰은 앱을 나가면 가던 요청이 끊긴 줄도 모르고 멈춘다(실기 2026-12-25: 그 요청을 기다리느라 「대화」 시트와 「새 대화」 단추가 잠겼다)
const callMs = (n) => (n === 'mobile:greet' ? 2000 : n === 'ws:activate' ? 5000 : n === 'read:paste-bytes' || n === 'files:read' ? 60000 : n === 'mobile:pj-make' ? 40000 : /^mobile:(chat-|past-open|pj-chat|pj-past)/.test(n) ? 20000 : /^read:/.test(n) ? 45000 : 10000);
const flying = new Set(); // 가 있는 부름. 다시 앞으로 오면 나가기 전에 떠난 것은 버린다(보내기·답하기는 한도까지 기다린다: 닿았는지 기록으로 확인한다)
function callsCut() { for (const x of flying) if (x.old && !/^(read|files):/.test(x.name)) x.ac.abort(); }
async function call(name, ...args) {
  const x = { name, ac: new AbortController(), old: document.hidden }; const cut = setTimeout(() => x.ac.abort(), callMs(name)); flying.add(x);
  try { return await callOnce(name, args, x.ac.signal); } finally { clearTimeout(cut); flying.delete(x); }
}
async function callOnce(name, args, signal) {
  const r = await fetch('/api/call', { method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + st.key }, body: JSON.stringify({ name, args }) });
  if (r.status === 401) { forget(); throw new Error('key'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(j.reason || 'error');
  return j.value;
}
function forget() { localStorage.removeItem(KEY); localStorage.removeItem(DRAFT); localStorage.removeItem(CO_ON); for (const k of [SEEN, REST, GR_OFF]) localStorage.removeItem(k); st.greets.clear(); st.open = null; st.drafts.clear(); st.coOn = false; st.key = ''; st.sheet = null; FV.close(); render(); }
// 맥에서 오는 알림 줄. 45초 동안 아무 줄(15초마다 ping)도 없으면 끊긴 것으로 보고 다시 붙는다.
// 폰이 앞으로 돌아오면 기다리지 않고 바로 다시 붙는다. 「맥이 쉬는 중」은 다시 붙기를 한 번 더 실패했을 때만 보인다(R11)
let evAbort = null; let wakeUp = null; let upAt = 0; let lastLineAt = 0;
async function stream() {
  let fails = 0;
  for (let wait = 1000; st.key; wait = Math.min(wait * 2, 15000)) {
    const ac = new AbortController(); evAbort = ac; let dog = 0;
    const pet = () => { clearTimeout(dog); dog = setTimeout(() => ac.abort(), 45000); };
    try {
      pet();
      const r = await fetch('/api/events', { headers: { Authorization: 'Bearer ' + st.key }, cache: 'no-store', signal: ac.signal });
      if (r.status === 401) { forget(); return; }
      if (!r.ok || !r.body) throw new Error('events');
      const rd = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
      upAt = Date.now(); lastLineAt = upAt;
      if (st.off) { st.off = false; await refresh(); } else refresh();
      for (;;) {
        const { value, done } = await rd.read(); if (done) break;
        pet(); lastLineAt = Date.now();
        buf += dec.decode(value, { stream: true });
        let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); try { onEvent(JSON.parse(line)); } catch { /* 깨진 줄 */ } }
      }
    } catch { /* 끊김 */ }
    clearTimeout(dog); evAbort = null;
    // 10초 넘게 붙어 있던 흐름이 끊긴 것만 처음 끊김으로 센다(곧바로 다시 끊기면 기다림을 늘려 맥을 두드리지 않는다)
    if (upAt && Date.now() - upAt > 10000) { fails = 0; wait = 1000; }
    upAt = 0; fails++;
    if (fails >= 2 && !st.off) { st.off = true; st.offAt = lastLineAt; render(); }
    await new Promise((r) => { const t = setTimeout(r, fails === 1 ? 300 : wait); wakeUp = () => { clearTimeout(t); r(); }; });
    wakeUp = null;
  }
}
// 폰이 앞으로 오면(앱 전환·화면 켜짐·망 바뀜) 바로 다시 붙는다
function nudge() {
  if (!st.key || document.visibilityState !== 'visible') return;
  if (wakeUp) wakeUp(); else if (evAbort && Date.now() - lastLineAt > 20000) evAbort.abort(); // 줄이 잘 오고 있으면 그대로 둔다
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { callsCut(); back(); opened(); nudge(); stageLoop(); } else { seenNow(); st.away = true; st.awayAt = Date.now(); for (const x of flying) x.old = true; } });
// 오래 나갔다 오면 열어 둔 목록·설정 시트를 닫고 대화부터 보인다(R27 의 인사도 시트가 열려 있으면 나오지 않는다)
function back() { if (['chats', 'done', 'past', 'pjs', 'pj', 'me'].includes(st.sheet) && Date.now() - (st.awayAt || Date.now()) > 10 * 60000) { st.sheet = null; render(); } }
window.addEventListener('online', nudge);
window.addEventListener('pageshow', (e) => { if (e.persisted) nudge(); });
let reloadT = 0;
function onEvent(ev) {
  if (ev.ch === 'ws:changed') { clearTimeout(reloadT); reloadT = setTimeout(refresh, 300); }
  else if (ev.ch === 'surf:changed' && ev.args[0] === st.cur) { clearTimeout(reloadT); reloadT = setTimeout(loadTalk, 200); }
  else if (ev.ch === 'notice:toast' && ev.args[0]) { const n = ev.args[0]; toast((n.name ? n.name + ' · ' : '') + (n.l1 || '')); refresh(); }
}

// ---- 데이터 ----
// 칸: 개인(me)과 회사(company/…). 회사 칸은 맥의 「폰 연결」에서 그 기기에 켰을 때만 목록에 온다
const spaceOf = (w) => (w && typeof w.space === 'string' && w.space.startsWith('company/') ? 'co' : 'me');
const inSpace = () => st.list.filter((w) => spaceOf(w) === st.space);
const hasCo = () => st.list.some((w) => spaceOf(w) === 'co');
const lead = () => { const xs = inSpace(); return xs.find((w) => w.role === 'lead') || xs.find((w) => w.depth === 0 && !w.done) || xs[0] || null; }; // 이어지는 마루 대화(맥이 매긴다)
const waiting = () => inSpace().filter((w) => w.state === 'waiting');
const waitingIn = (sp) => st.list.filter((w) => spaceOf(w) === sp && w.state === 'waiting').length;
// 맥 화면은 1초마다 대화를 다시 읽는다. 폰은 알림 줄만 믿으면 답·진행 표시를 놓치므로(대화 기록이 바뀌어도 알림이 없다) 스스로 다시 읽는다:
// 일하는 중·방금 보낸 뒤는 2초, 아니면 10초. 화면이 숨었거나 질문 창을 연 동안은 쉰다
let pollT = 0; let composing = false; // 한글을 조합하는 동안은 다시 그리지 않는다(조합 중인 글자가 끊기지 않게)
document.addEventListener('compositionstart', () => { composing = true; }); document.addEventListener('compositionend', () => { composing = false; });
function pollLater() { clearTimeout(pollT); const fast = !st.off && Date.now() - st.sentAt < 60000 || inSpace().some((w) => w.state === 'busy'); pollT = setTimeout(pollTick, fast ? 2000 : 10000); }
async function pollTick() { seenNow(); try { if (st.key && !document.hidden && !st.busy && !st.sheet && !composing) await refresh(); } finally { pollLater(); } }
async function refresh() {
  try { const v = await call('mobile:ws-list'); const ls = JSON.stringify([v.list, v.company]); if (ls !== st.listSig) { st.listSig = ls; st.dirty = true; } st.list = v.list; st.active = v.active; st.coOn = v.company === true; localStorage.setItem(CO_ON, st.coOn ? '1' : '0'); } catch { return false; }
  if (!st.cur || !inSpace().some((w) => w.id === st.cur) && !(st.young && st.young.id === st.cur && Date.now() - st.young.at < 5000)) { // 방금 연 대화는 그 전에 떠난 목록에 아직 없을 수 있다
    const had = st.cur; st.cur = lead() ? lead().id : null; if (had && had !== st.cur) { clearTalk(); render(); } } // 보던 대화가 사라졌다: 앞 대화 화면이 남은 채 다른 대화로 보내지 않게 바로 그린다
  if (await loadTalk()) greetJudge();
  pollLater(); return true; // 상태가 바뀌었을 수 있다: 다음 읽기 간격을 다시 정한다. true: 맥의 목록을 읽었다
}
// 다른 대화로 옮긴다: 앞 대화 글을 먼저 지우고 그려, 보이는 대화와 보내는 곳이 늘 같다
function clearTalk() { revealStop(); st.askAt = null; st.talk = []; st.talkFor = null; st.talkKey = ''; st.surf = []; st.kids = []; st.surfSig = ''; st.react = ''; st.scroll = null; st.doneAt = 0; st.revAt = st.revLive = null; }
// 답 위의 하위 세션 라벨(child R41): 누르면 그 대화로 옮긴다. 목록에 없는 세션은 옮길 곳이 없어 그리지 않는다
function kidLab(at) {
  const x = st.kids.find((k) => k.at === at); const list = (x ? x.list : []).filter((k) => st.list.some((w) => w.id === k.id)); if (!list.length) return null;
  const key = st.cur + ':' + at; const open = list.length > 1 && st.klOpen.has(key); const box = el('div', 'kl' + (open ? ' open' : ''));
  const row = (...n) => { const r = el('div', 'kl-row'); r.append(...n); box.appendChild(r); };
  const go = (k) => { const b = el('button', 'kl-go'); b.append(el('span', 'kl-t', k.title)); if (k.done) b.append(el('span', 'kl-done', '· ' + T('klDone'))); b.setAttribute('aria-label', T(k.done ? 'klView' : 'klOpen', { t: k.title })); b.onclick = () => goTalk(k.id); return b; };
  const more = (s, a) => { const b = el('button', 'kl-more', s); b.setAttribute('aria-expanded', String(open)); b.setAttribute('aria-label', a); b.onclick = () => { if (open) st.klOpen.delete(key); else st.klOpen.add(key); render(); }; return b; };
  if (open) { for (const k of list) row(go(k)); row(more(T('klFold'), T('klFoldA'))); }
  else if (list.length > 1) row(go(list[0]), more(T('klMore', { n: list.length - 1 }), T('klMoreA', { n: list.length - 1 })));
  else row(go(list[0]));
  return box;
}
function goTalk(id) { FV.close(); if (st.cur !== id || st.talkFor !== id) { st.cur = id; clearTalk(); } render(); loadTalk().then((ok) => { if (ok) greetJudge(); }); }
// ---- 먼저 말 걸기(R27): 비웠다가 열면 인사와 할 일 하나. 폰 화면에만 있고 대화 기록·맥에는 남지 않는다 ----
const G = globalThis.MaruGreet; const SEEN = 'maru.mobile.seen'; const REST = 'maru.mobile.greetrest'; const GR_OFF = 'maru.mobile.greetoff';
const store = (k) => { try { const o = JSON.parse(localStorage.getItem(k) || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };
const keepIn = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장 공간이 없으면 이번에만 */ } };
const greetOn = () => localStorage.getItem(GR_OFF) !== '1';
const onLead = () => { const l = lead(); return !!l && l.id === st.cur; };
// 폰을 열었다(앱 켜기·다시 보기·칸 바꾸기): 마지막으로 본 때를 잡아 두고, 대화를 다 읽은 뒤 한 번 판정한다
function opened() { st.away = false; if (st.key && Date.now() - st.goMs > 3000) st.open = { sp: st.space, last: Number(store(SEEN)[st.space]) || 0 }; }
// 보고 있는 때를 적는다. 판정 전(아직 못 붙었다)과 끊긴 동안은 적지 않는다: 붙기 전에 나갔다 와도 인사를 놓치지 않게
function seenNow() { if (st.key && !st.away && !st.off && !st.open && onLead()) keepIn(SEEN, { ...store(SEEN), [st.space]: Date.now() }); }
const greetCalm = () => !document.hidden && !st.off && !st.sheet && !st.busy && !composing && !curBusy() && !waiting().length && !st.pends.length && !myAtts(st.cur).length && !st.drafts.get(draftKey()) && !(st.scroll && st.scroll.bottom === false);
async function greetJudge() {
  const o = st.open; if (!o || st.judging || document.hidden || st.off || !st.cur || st.talkFor !== st.cur) return;
  st.judging = true;
  try { if (o.sp === st.space && onLead() && greetOn() && greetCalm()) await greetTry(o); } finally { st.judging = false; }
  if (st.open === o && !document.hidden) { st.open = null; seenNow(); } // 기다리는 동안 나갔으면 판정하지 않은 것으로 두고, 돌아왔을 때 다시 본다
}
async function greetTry(o) {
  const id = st.cur; const key = st.talkKey; const now = Date.now(); const last = st.talk[st.talk.length - 1]; const ask = [...st.talk].reverse().find((x) => x.role === 'user' && !x.sys);
  if (!G.due({ now, last: o.last, lastAt: last ? last.at * 1000 : 0, askAt: ask ? ask.at * 1000 : 0, sentAt: Number(store(SEEN)['sent:' + o.sp]) || 0 })) return;
  let list = []; try { list = await call('mobile:greet', id); } catch { list = []; } // 늦거나 못 읽으면 인사만 한다
  if (st.open !== o || st.cur !== id || st.talkKey !== key || !st.key || !greetCalm()) return;
  const sug = G.pick(list, store(REST), o.sp, now); if (sug) greetRest(sug.title, G.REST_MS);
  st.greets.set(id, { after: last ? last.at : 0, at: now, hello: G.hello({ now, last: o.last }), sug, fresh: true }); render(); stageAct('hop');
}
function greetRest(title, ms) { const now = Date.now(); keepIn(REST, G.restAdd(store(REST), st.space, title, now + ms, now)); }
// 지금 대화에 그릴 인사. 인사 바로 앞 기록이 화면에 없으면(비웠거나 멀리 지나갔으면) 그리지 않는다
function greetNow() { const g = st.greets.get(st.cur); return g && (!g.after || st.talk.slice(-60).some((x) => x.at === g.after)) ? g : null; }
// 권한 일에 아직 답할 수 있는가: 그 뒤로 오간 말이 없을 때만
function greetOpen() { const g = greetNow(); return g && g.sug && !g.taken && !st.talk.some((x) => x.at > g.after) && !st.pends.some((p) => p.id === st.cur) ? g : null; }
function greetTake(g, yes) { const cur = yes ? '' : st.drafts.get(draftKey()); g.taken = true; setDraft((cur ? cur + '\n' : '') + g.sug.prompt); render(); const ta = document.querySelector('.cmp textarea'); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } }
function greetRow(g) {
  const box = el('div', 'g greet'); const say = (s) => { const m = el('div', 'a m'); m.appendChild(el('p', '', s)); box.appendChild(m); };
  say(T(g.hello)); if (g.sug) say(T('grSug', { t: g.sug.title }));
  if (greetOpen()) {
    const w = el('div', 'sf-next'); const go = el('button', 'sf-chip', T('grGo')); go.onclick = () => greetTake(g);
    const no = el('button', 'sf-chip', T('grNo')); no.onclick = () => { greetRest(g.sug.title, G.NO_MS); g.sug = null; render(); };
    w.append(go, no); box.appendChild(w);
  }
  return box;
}
async function loadTalk() {
  if (!st.cur) { const ch = st.talk.length > 0 || st.dirty || st.talkFor !== null; st.talk = []; st.talkFor = null; st.dirty = false; if (ch) render(); return; } // 그대로면 다시 그리지 않는다(쓰던 글 보호)
  const id = st.cur; const same0 = st.talkFor === id; let got = false; // got: 맥에서 제대로 읽었다
  try {
    const v = await call('talk:get', { id, key: same0 ? st.talkKey : '' });
    if (st.cur !== id || !v) return; // 그 사이 대화를 옮겼다
    const surf = Array.isArray(v.surf) ? v.surf : []; const was = st.wasBusy; const prevAns = st.ansKey; const prevAsk = st.askAt; const react = typeof v.live === 'string' ? v.live : '';
    const kids = Array.isArray(v.kids) ? v.kids : []; const sig = JSON.stringify([surf, react, kids]);
    const unchanged = v.same === true || (same0 && v.key === '' && st.talkKey === '' && !(Array.isArray(v.items) && v.items.length) && !st.talk.length); // 빈 대화는 key 가 늘 '' 다
    if (unchanged && same0 && sig === st.surfSig && !st.dirty && curBusy() === st.wasBusy) return true; // 맥 기록이 그대로면 다시 그리지 않는다(쓰는 글·스크롤 유지)
    if (!unchanged || !same0) { st.talk = Array.isArray(v.items) ? v.items : []; st.talkKey = typeof v.key === 'string' ? v.key : ''; st.talkFor = id; }
    st.surf = surf; st.kids = kids; st.surfSig = sig; st.react = react;
    // 일하는 것을 보고 있던 대화에 새 말풍선이 오면 하나씩 펼쳐지게 그린다(R17). 처음 읽은 기록과 옮겨 온 대화는 그대로 놓는다
    const last = st.talk[st.talk.length - 1]; st.ansKey = last && last.role === 'assistant' ? id + ':' + last.at : '';
    const ask = [...st.talk].reverse().find((x) => x.role === 'user'); st.askAt = ask ? ask.at : null;
    const lv = surf.length && surf[surf.length - 1] ? id + ':' + surf[surf.length - 1].at : '';
    if (same0 && st.askAt !== null && st.askAt !== prevAsk && !ask.sys) { if (!st.pends.some((p) => p.id === id)) st.popAt = ask.at; stageAct('nod'); }
    if (same0 && (was || (prevAns === '' && prevAsk !== null && prevAsk !== undefined))) { // 상태가 먼저 「쉼」으로 바뀌고 답이 한 박자 늦게 올 수도 있다
      if (st.ansKey && !unchanged) { st.revAt = last.at; st.revFrom = st.ansKey === prevAns ? st.shownN : 0; }
      if (lv && lv !== st.lvKey) st.revLive = surf[surf.length - 1].at;
      if (!curBusy() && st.ansKey) { st.doneAt = Date.now(); stageAct('spin'); }
    }
    st.lvKey = lv; got = true;
  } catch { if (st.cur === id && st.talkFor !== id) { st.talk = []; st.talkFor = null; st.surf = []; } } // 같은 대화면 그대로 두고, 다른 대화의 글은 남기지 않는다
  st.dirty = false; st.wasBusy = curBusy();
  if (st.rev) { st.revPend = true; stageSync(); return got; } // 답이 펼쳐지는 동안은 다시 그리지 않고, 끝난 뒤 한 번 그린다
  render(); return got;
}
// 맥이 지금 보고 있는 작업 공간에서만 보내고 답할 수 있다. 다르면 먼저 그 작업 공간을 연다
async function focus(id) { if (st.active !== id) { await call('ws:activate', id); st.active = id; } }
// 누르자마자 내 말풍선을 흐리게 놓고 입력창을 비운다. 못 보내면 글을 입력창에 돌려주고 알린다(R21).
// 맥이 방금 답을 마쳐 화면이 가라앉는 중(settling)이거나 앞 보내기와 겹쳤으면(rate) 아무것도 쓰지 않고 돌려준 것이라 잠시 뒤 다시 보낸다
const SEND_AGAIN = ['settling', 'rate', 'waking']; const SEND_AGAIN_MS = 6000;
// 오랜만에 여는 대화(R34): 맥이 그때서야 Claude 를 띄우면 waking 으로 거절하고, 폰은 켜질 때까지(YOUNG_MS) 다시 보낸다.
// 나갔다 온 직후에는 망이 아직 안 붙어 첫 부름이 바로 실패한다. 작업 공간 맞추기는 글을 싣지 않아 되풀이해도 되므로 그것으로 닿는지 먼저 본다
const REACH_MS = 12000; const netErr = (e) => e instanceof TypeError || e.name === 'AbortError';
async function reach(id, t0) {
  for (;;) {
    try { await call('ws:activate', id); st.active = id; return; } catch (e) { if (!st.key || !netErr(e) || Date.now() - t0 > REACH_MS) throw e; }
    await new Promise((k) => setTimeout(k, 700));
  }
}
// 방금 연 대화는 맥에서 Claude 가 뜨는 데 몇 초 걸린다: 그동안의 거절(모두 아무것도 쓰기 전)도 기다렸다 다시 보낸다(R26)
const YOUNG_AGAIN = [...SEND_AGAIN, 'nosession', 'shell', 'notclaude', 'first-screen', 'force-screen', 'img-nosession', 'img-screen']; const YOUNG_MS = 25000;
// 첫 말은 맥이 더 까다롭게 확인하고 보낸다(readCanSendFirst). 연 지 오래된 새 대화라도 첫 말이면 막 연 대화만큼 기다린다. 글은 아직 아무 데도 쓰이지 않았다
const FIRST_AGAIN = [...SEND_AGAIN, 'first-screen', 'force-screen', 'img-screen'];
const isFirst = (id) => st.talkFor === id && !st.talk.some((x) => x.role === 'user' && !x.sys);
// 보낸 말이 맥에 닿기를 기다리는 동안 말풍선 아래에 까닭을 적는다(R30). 금방 가면 아무것도 보이지 않는다
const NOTE_MS = 1200; const NOTE_LONG_MS = 10000;
const pendNote = (p, now) => { const d = now - p.at; return p.okAt || !(d >= NOTE_MS) ? '' : T(d >= NOTE_LONG_MS ? 'pdLong' : p.wake ? 'pdWake' : p.first ? 'pdFirst' : 'pdSend'); };
function noteSync() { for (const n of document.querySelectorAll('.pnote')) { const p = st.pends.find((x) => String(x.at) === n.dataset.at); const t = p ? pendNote(p, Date.now()) : ''; if (n.textContent !== t) n.textContent = t; } }
// 맥이 거절한 까닭을 사용자가 할 수 있는 일로 말한다(R24). 모르는 까닭이면 잠시 뒤 다시
const WHY = { waking: 'noSess', macbox: 'noMacbox', waiting: 'noWait', shell: 'noSess', nosession: 'noSess', notclaude: 'noSess', 'slash-nosession': 'noSess', 'img-nosession': 'noSess', 'slash-term': 'noSlash', 'img-slash': 'noImgSlash' };
const whyNot = (r, k) => T((r && Object.prototype.hasOwnProperty.call(WHY, r.reason) && WHY[r.reason]) || k);
async function sendText(text) {
  const id = st.cur; if (st.busy) { toast(T('sendBusy')); return; }
  if (!id) { toast(T('noWork')); return; } // 보낼 대화가 없으면 말없이 넘기지 않는다
  const gr = greetOpen(); if (gr && !myAtts(id).length && G.isYes(text)) { greetTake(gr, true); toast(T('grYes')); return; } // 마루는 이 화면의 인사를 모른다: 「응」 대신 권한 일을 채운다
  st.busy = true; const dk = draftKey(); const atts = myAtts(id); const tokens = atts.map((a) => a.token);
  // since: 이보다 새 질문만 이 말로 본다. 기록의 때(at)는 초다. 아직 기록을 못 읽은 대화면 맥 시계와 조금 어긋날 수 있어 1분을 뺀다
  const first = !!st.young && st.young.id === id && Date.now() - st.young.at < 60000 || isFirst(id);
  const pend = { id, dk, text, n: tokens.length, at: Date.now(), first, since: st.talkFor === id ? Math.max(0, ...st.talk.filter((x) => x.role === 'user').map((x) => x.at || 0)) : Math.floor(Date.now() / 1000) - 60, okAt: 0 };
  if (onLead()) keepIn(SEEN, { ...store(SEEN), ['sent:' + st.space]: Date.now() }); // 묻고 바로 폰을 잠가도 그 답을 못 읽은 답으로 알아본다(R27)
  st.pends.push(pend); st.atts = st.atts.filter((a) => !tokens.includes(a.token)); setDraft('', dk); revealStop(); st.scroll = null; render();
  for (const ms of [NOTE_MS, NOTE_LONG_MS]) setTimeout(noteSync, ms + 30);
  const back = (msg) => {
    st.pends = st.pends.filter((p) => p !== pend); toast(msg); if (!st.key) return; // 연결이 끊겼으면 폰에 글을 남기지 않는다
    const cur = st.drafts.get(dk); setDraft(text + (cur ? '\n' + cur : ''), dk); st.atts = [...atts, ...st.atts];
  };
  const sent = async () => { st.sentAt = pend.okAt = Date.now(); st.sentTo = id; saveDrafts(); pollLater(); setTimeout(() => { if (st.pends.includes(pend)) { st.dirty = true; refresh(); } }, PEND_MS + 200); await loadTalk(); };
  let went = false; // 글을 실어 보낸 적이 있다: 그 전의 실패는 맥에 닿지 않은 것이 분명하다
  try {
    const t0 = Date.now(); let r = null; let wakes = 0; let t1 = t0; let look = t0; const young = !!st.young && st.young.id === id && t0 - st.young.at < 60000; const again = young ? YOUNG_AGAIN : first ? FIRST_AGAIN : SEND_AGAIN; let limit = first ? YOUNG_MS : SEND_AGAIN_MS;
    await reach(id, t0); t1 = look = Date.now(); // 다시 보내는 한도는 닿은 때부터 센다. 맥에서 다른 작업 공간을 열었을 수 있다: 폰이 기억한 값을 믿지 않고 늘 맞춘다(이미 열려 있으면 맥은 아무것도 하지 않는다)
    for (;;) {
      went = true; r = await call('read:send', tokens.length ? { id, text, tokens } : { id, text });
      if (r && r.ok === false && r.reason === 'waking') {
        if (!wakes++) { pend.wake = true; limit = YOUNG_MS; noteSync(); }
        // 큰 대화는 켜지면서 요약으로 이을지 묻는다(R26). 그 창이 떠 있으면 기다려도 열리지 않으므로 글을 돌려주고 질문을 보인다
        if (st.cur === id && (wakes % 4 === 0 || Date.now() - look > 3000)) { look = Date.now(); const p = await call('mobile:perm', id).catch(() => null); if (p && p.kind === 'resume') { r = { ok: false, reason: 'waiting' }; break; } }
      }
      if (!r || r.ok !== false || !(again.includes(r.reason) || (first || wakes) && r.reason === 'invalid') || Date.now() - t1 > limit) break;
      await new Promise((k) => setTimeout(k, 500));
      if (r.reason === 'invalid' && st.cur === id) { await call('ws:activate', id); st.active = id; } // 기다리는 사이 맥이 다른 대화로 옮겨 갔다: 아직 이 대화를 보고 있으면 되돌린다. 폰에서 다른 대화로 갔으면 돌아올 때까지 기다린다
    }
    if (r && r.ok === false) { back(whyNot(r, 'cantSend')); askResume(id, 1); } else await sent();
  } catch (e) {
    // 맥은 받았는데 대답만 끊겼을 수 있다: 기록에 올라와 있으면 보낸 것으로 본다(다시 보내 두 번 들어가지 않게)
    for (let i = 0; went && i < 4 && st.key && st.cur === id && !pendIn(pend); i++) { if (i) await new Promise((k) => setTimeout(k, 1000)); await loadTalk().catch(() => {}); }
    if (went && pendIn(pend)) await sent(); else back(T(e.message === 'key' ? 'lost' : went && (netErr(e) || curBusy()) ? 'sendUnsure' : 'sendFail')); // 글을 실은 부름의 대답이 끊겼으면 맥이 이어서 보내고 있을 수 있다: 못 보냈다고 하지 않고 모른다고 말한다
  }
  finally { st.busy = false; render(); }
}
// 보낸 말이 맥 기록에 올라오면 임시 말풍선을 거둔다. 일하는 중에 보낸 말은 차례가 올 때까지 남긴다.
// 사진만 보냈거나 / 명령·표지 꼴이 든 글이면 기록의 글이 다를 수 있어 새 질문이 오른 것만 본다
const PEND_MS = 20000;
const flat = (s) => String(s || '').replace(/\s+/g, '');
const said = (x) => flat(String(x.text || '') + (Array.isArray(x.pastes) ? x.pastes.map((p) => p.text).join('') : ''));
function pendIn(p) {
  if (st.talkFor !== p.id) return p.seen === true;
  const k = /^\/|\[Image #|^<\/?[A-Za-z]/m.test(p.text) ? '' : flat(p.text).slice(0, 40);
  return p.seen = st.talk.some((x) => x.role === 'user' && !x.sys && x.at > p.since && said(x).includes(k));
}
function pendOn() {
  st.pends = st.pends.filter((p) => !p.okAt || !(pendIn(p) || !curBusy() && Date.now() - p.okAt > PEND_MS));
  return st.pends.filter((p) => p.id === st.cur && !pendIn(p));
}
async function stopWork() {
  const id = st.cur; if (!id) return; if (st.busy) { toast(T('sendBusy')); return; } st.busy = true;
  try { await focus(id); const r = await call('read:stop', id, true); st.sentAt = 0; // true: 폰 입력창이 비어 있다(그때만 멈추기가 보인다)
    if (r && r.ok === false) toast(whyNot(r, 'cantStop'));
    else { st.pends = st.pends.filter((p) => p.id !== id); toast(T('stopped')); if (r && typeof r.restored === 'string' && r.restored && st.cur === id && !st.drafts.get(draftKey())) { setDraft(r.restored); st.dirty = true; } } // 답이 나오기 전에 멈췄으면 보낸 글을 입력창에 돌려준다
  } catch (e) { toast(e.message === 'key' ? T('lost') : T('cantStop')); }
  finally { st.busy = false; refresh(); }
}
async function openAsk(w) {
  if (w.conn && w.conn.wait === true) { goTalk(w.id); return; } // 연결 카드는 시트가 아니라 그 대화 속에 있다
  if (st.cur !== w.id) { st.cur = w.id; clearTalk(); }
  st.perm = null; st.sheet = 'ask'; render();
  st.permTry = 0;
  try { await focus(w.id); } catch { /* 아래에서 다시 읽는다 */ }
  // 맥 화면이 막 바뀌었으면 질문이 아직 안 그려졌을 수 있다: 몇 번 더 읽고, 끝내 못 읽으면 맥에서 확인해 달라고 한다
  for (let i = 0; i < 5 && st.sheet === 'ask' && st.cur === w.id; i++) {
    try { st.perm = await call('mobile:perm', w.id); } catch { st.perm = null; }
    if (st.perm) break;
    st.permTry = i + 1; render(); await new Promise((r) => setTimeout(r, 400 * (i + 1)));
  }
  await loadTalk();
}
// 큰 대화를 이어 열면 Claude 가 요약으로 이을지 묻는다. 훅이 알리지 않는 창이라 연 뒤 잠깐 스스로 살핀다(R26)
async function askResume(id, tries) {
  for (let i = 0; i < tries && st.key && st.cur === id && !st.sheet; i++) {
    if (i) await new Promise((r) => setTimeout(r, 1000));
    let p = null; try { p = await call('mobile:perm', id); } catch { p = null; }
    if (p && p.kind === 'resume' && st.cur === id && !st.sheet) { st.perm = p; st.sheet = 'ask'; render(); return; }
  }
}
// ---- 대화 만들기·관리(R26) ----
async function act(name, ...args) { try { const r = await call(name, ...args); return r || { ok: false }; } catch (e) { return { ok: false, reason: e.message === 'key' ? 'key' : '' }; } }
const CH_WHY = { stale: 'chGone', macbox: 'noMacbox', key: 'lost' };
const chFail = (r) => toast(T((r && Object.prototype.hasOwnProperty.call(CH_WHY, r.reason) && CH_WHY[r.reason]) || 'chFail'));
function openList() { st.sheet = 'chats'; st.tops = {}; st.dgOpen = new Map(); st.dgAll = new Set(); render(); loadPast(); loadPjs(); }
async function loadPast() {
  const l = lead(); if (!l) return; const sp = st.space;
  let v = null; st.pastErr = false; try { v = await call('mobile:past', l.id); } catch { if (sp === st.space) { st.pastErr = true; if (st.sheet === 'past') render(); } return; } // 못 읽으면 앞에 읽은 것을 둔다
  if (sp !== st.space) return; st.past = { sp, rows: Array.isArray(v) ? v : [] }; if (st.sheet === 'past') render();
}
async function go(r, title, resumed, pj) { // 맥이 새로 연 대화로 옮긴다. 목록을 다시 읽기 전에 먼저 그린다(읽기가 늦어도 시트가 남지 않게)
  for (const o of document.querySelectorAll('.toast')) o.remove(); // 「여는 중」 알림은 열리면 거둔다
  if (!st.list.some((w) => w.id === r.id)) { const l = lead(); st.list = [...st.list, { id: r.id, title, space: l ? l.space : 'me', depth: 0, state: 'idle', role: 'conv', done: false, ...(pj ? { pjk: pj, pj: ((pjRows() || []).find((x) => x.key === pj) || {}).name || '' } : {}) }]; }
  st.sheet = null; st.active = r.id; st.young = { id: r.id, at: Date.now() }; st.cur = r.id; clearTalk(); render(); await refresh(); render();
  if (resumed) askResume(r.id, 20);
}
function chStart() { // 대화를 만들고 닫는 일은 한 번에 하나. 못 하면 말없이 넘기지 않는다
  if (st.off || !lead()) { toast(T(st.off ? 'macOff' : 'noWork')); return false; }
  if (st.chBusy) { toast(T('chWait')); return false; }
  st.chBusy = true; return true;
}
function chEnd() { st.chBusy = false; if (st.sheet) render(); } // 잠갔던 「새 대화」 단추를 다시 켠다
// 새 대화의 대답이 끊겼으면 맥에는 이미 생겼을 수 있다. 목록을 실제로 읽을 때까지 몇 번 살피고, 못 읽으면 적어 두었다가 다음에 누를 때 먼저 찾는다(두 개 만들지 않는다)
async function chMade(tries) {
  const m = st.made; if (!m) return null;
  for (let i = 0; i < tries && st.made === m && st.space === m.sp; i++) {
    if (i) await new Promise((k) => setTimeout(k, 1000));
    if (!await refresh()) continue; m.read = true;
    const n = inSpace().find((w) => (m.pj ? w.pjk === m.pj : w.role === 'conv' && !w.pjk) && !m.had.has(w.id)); if (n) { st.made = null; return { ok: true, id: n.id }; }
  }
  return null;
}
async function newChat(pj) { // pj: 프로젝트 열쇠. 있으면 그 프로젝트의 새 대화(R29)
  if (!chStart()) return; const sp = st.space; const lid = lead().id; let r = null; render();
  try {
    if (st.made && (st.made.sp !== sp || st.made.pj !== pj || Date.now() - st.made.at > 10 * 60000)) st.made = null;
    if (st.made) { st.made.read = false; r = await chMade(2); if (!r && st.made && !st.made.read) r = { ok: false }; else if (!r) st.made = null; if (st.space !== sp) return; }
    if (!r) {
      const m = { sp, pj, at: Date.now(), read: false, had: new Set(st.list.map((w) => w.id)) };
      r = await (pj ? act('mobile:pj-chat', lid, pj) : act('mobile:chat-new', lid));
      if (!r.ok && !r.reason) { st.made = m; r = await chMade(5) || r; if (m.read) st.made = null; } // 목록을 읽어 없음을 확인했으면 적어 두지 않는다(나중에 연 다른 대화를 이것으로 오인하지 않게)
    }
  } finally { st.chBusy = false; }
  if (r.ok && st.space === sp) go(r, T('chNew'), false, pj); else { if (!r.ok) chFail(r); render(); }
}
// ---- 프로젝트(R29): 목록, 만들기, 안에서 대화 열기. 폴더·지침·메모리는 맥에서 고친다 ----
async function loadPjs() {
  const l = lead(); if (!l) return; const sp = st.space; const v = await act('mobile:pj-list', l.id); if (sp !== st.space) return;
  st.pjErr = !v.ok; if (v.ok) st.pjs = { sp, rows: v.list };
  if (st.sheet === 'chats' || st.sheet === 'pjs') render();
}
const pjRows = () => (st.pjs && st.pjs.sp === st.space ? st.pjs.rows : null);
function openPj(key) { const p = (pjRows() || []).find((x) => x.key === key); st.pj = { sp: st.space, key, name: p ? p.name : '', desc: p ? p.desc : '', chats: null }; st.tops.pj = 0; st.sheet = 'pj'; render(); loadPj(); }
async function loadPj() {
  const l = lead(); const m = st.pj; if (!l || !m || m.sp !== st.space) return; const v = await act('mobile:pj-one', l.id, m.key); if (st.pj !== m || m.sp !== st.space) return;
  if (v.ok) Object.assign(m, { name: v.name, desc: v.desc, chats: v.chats, err: false }); else if (v.reason === 'gone') { st.pj = null; loadPjs(); if (st.sheet !== 'pj') return; st.sheet = 'pjs'; toast(T('pjGone')); } else m.err = true;
  if (st.sheet === 'pj' || st.sheet === 'pjs') render();
}
const pjDraft = () => { if (!st.pjF || st.pjF.sp !== st.space) st.pjF = { sp: st.space, n: '', d: '' }; return st.pjF; }; // 쓰던 이름·설명은 칸마다 따로
async function makePj() {
  const f = pjDraft(); const name = f.n.trim(); const desc = f.d.trim(); if (!name || !chStart()) return; const l = lead(); const sp = st.space; st.pjWhy = ''; pjForm();
  const same = (x) => x.name === name.replace(/\s+/g, ' '); let r = { ok: false };
  try {
    const v = await act('mobile:pj-list', l.id); const had = new Set((v.ok ? v.list : []).map((x) => x.key)); // 만들기 전 목록: 대답이 끊겼을 때 새로 생긴 것만 찾는다
    if (v.ok) r = await act('mobile:pj-make', l.id, name, desc);
    for (let i = 0; v.ok && !r.ok && i < (r.reason === 'same' ? 1 : r.reason ? 0 : 6); i++) { // 대답만 끊겼으면 맥에는 생겼거나 만드는 중일 수 있다(두 번 만들지 않는다). 망이 같은 요청을 두 번 보내면 둘째 대답이 「같은 이름」으로 온다
      if (i) await new Promise((k) => setTimeout(k, 1500)); const u = await act('mobile:pj-list', l.id); const p = u.ok ? u.list.find((x) => same(x) && !had.has(x.key)) : null; if (p) r = { ok: true, key: p.key };
    }
  } finally { st.chBusy = false; }
  if (r.ok) f.n = f.d = '';
  if (st.space !== sp) { if (st.sheet) render(); return; }
  if (r.ok) { st.pjs = { sp, rows: [{ key: r.key, name, desc, at: Date.now(), wait: 0, busy: 0 }, ...(pjRows() || []).filter((x) => x.key !== r.key)] }; loadPjs(); if (st.sheet === 'pjnew') openPj(r.key); else { toast(T('pjMade', { n: name })); if (st.sheet) render(); } return; }
  const k = { same: 'pjSame', name: 'pjBadName', desc: 'pjLong', max: 'pjMax' };
  if (st.sheet === 'pjnew') { st.pjWhy = T(Object.prototype.hasOwnProperty.call(k, r.reason) ? k[r.reason] : CH_WHY[r.reason] || 'chFail'); pjForm(); } else { chFail(r); if (st.sheet) render(); }
}
async function openPjChat(c) {
  const w = c.id ? st.list.find((x) => x.id === c.id) : null; if (w) { if (w.state === 'waiting') openAsk(w); else { st.sheet = null; goTalk(w.id); } return; }
  if (!c.sid || !chStart()) return; const l = lead(); const sp = st.space; const key = st.pj.key; let r = null; toast(T('chOpenWait'));
  try {
    r = await act('mobile:pj-past', l.id, key, c.sid);
    if (!r.ok && r.reason === 'live') { if (!confirm(T('chLiveQ'))) return; r = await act('mobile:pj-past', l.id, key, c.sid, true); }
  } finally { chEnd(); }
  if (r.ok) { if (st.space === sp) go(r, c.title, true, key); } else { chFail(['no-transcript', 'dir'].includes(r.reason) ? { reason: 'stale' } : r); loadPj(); }
}
async function openPast(sid) {
  if (!chStart()) return; const l = lead(); const p = (st.past ? st.past.rows : []).find((x) => x.sid === sid); let r = null; toast(T('chOpenWait'));
  try {
    r = await act('mobile:past-open', l.id, sid);
    if (!r.ok && r.reason === 'live') { if (!confirm(T('chLiveQ'))) return; r = await act('mobile:past-open', l.id, sid, true); }
  } finally { chEnd(); }
  if (r.ok) { st.made = null; if (l.space === (lead() || {}).space) go(r, p ? p.title : T('chNew'), true); } else { chFail(r); loadPast(); } // 여는 동안 칸을 바꿨으면 그 칸에 끌어 오지 않는다
}
const convUp = () => (st.convUp === 'pj' && st.pj && st.pj.sp === st.space ? 'pj' : 'chats'); // ⋯ 를 누른 자리로 돌아간다
async function closeChat(w) {
  if (!chStart()) return;
  try {
    let r = await act('mobile:chat-close', w.id);
    if (!r.ok && r.reason === 'working') { if (!confirm(T('chCloseQ'))) return; r = await act('mobile:chat-close', w.id, true); }
    if (!r.ok) { chFail(r); return; }
    setDraft('', w.id); st.sheet = convUp(); await refresh(); render(); if (st.sheet === 'pj') loadPj(); else loadPast();
  } finally { chEnd(); }
}
async function renameChat(w) {
  const v = (st.nameV || '').trim(); if (!v || !chStart()) return;
  try { const r = await act('mobile:chat-name', w.id, v); if (!r.ok) { chFail(r); return; } st.sheet = convUp(); await refresh(); render(); if (st.sheet === 'pj') loadPj(); } finally { chEnd(); }
}
async function clearChat(w) { // 맥 입력줄의 /clear 와 같다. 비운 대화는 지난 대화에 남는다
  if (st.busy) { toast(T('sendBusy')); return; } if (!confirm(T('chClearQ')) || !chStart()) return; st.busy = true;
  try {
    const t0 = Date.now(); let r = null;
    do { if (r) await new Promise((k) => setTimeout(k, 500)); await call('ws:activate', w.id); r = await act('read:send', { id: w.id, text: '/clear' }); } while (!r.ok && SEND_AGAIN.includes(r.reason) && Date.now() - t0 < SEND_AGAIN_MS);
    if (!r.ok) { toast(whyNot(r, 'chFail')); return; }
    st.active = w.id; st.sheet = null; st.cur = w.id; clearTalk(); st.greets.delete(w.id);
  } catch { chFail(null); } finally { st.chBusy = st.busy = false; await refresh(); render(); }
}
function dayOf(ms) { // 지난 대화의 날짜: 오늘·어제·12월 20일
  if (!ms) return ''; const d = new Date(ms); const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(); const n = Math.round((day(new Date()) - day(d)) / 86400000);
  return n <= 0 ? T('today') : n === 1 ? T('yday') : d.toLocaleDateString(LANG === 'ko' ? 'ko-KR' : 'en-US', { month: 'long', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
}
async function pick(i) {
  const p = st.perm; if (!p) return;
  try { const r = await call('read:perm-pick', st.cur, i, p.sig); if (r && r.ok === false) toast(whyNot(r, 'changed')); }
  catch { toast(T('answerFail')); }
  st.sheet = null; st.perm = null; refresh();
}

// ---- 누름: 손가락이 닿는 동안 색이 바뀌고(R21), 그동안은 다시 그리지 않는다(누르던 단추가 새것으로 바뀌면 누름이 사라진다) ----
const press = { on: false, pend: false, t: 0, el: null };
function pressEnd(ms) {
  const e = press.el; press.el = null; if (e) setTimeout(() => e.classList.remove('press'), 140); // 짧게 눌러도 색이 보이게 조금 남긴다
  clearTimeout(press.t); press.t = setTimeout(() => { press.on = false; if (press.pend) render(); }, ms);
}
document.addEventListener('pointerdown', (e) => {
  const b = e.target instanceof Element ? e.target.closest('button,label.plus,summary') : null; if (!b || b.disabled) return;
  clearTimeout(press.t); if (press.el) press.el.classList.remove('press'); press.on = true; press.el = b; b.classList.add('press'); press.t = setTimeout(() => pressEnd(0), 5000); // 떼는 신호를 놓쳐도 화면이 멈추지 않게 한다
}, { passive: true });
for (const n of ['pointerup', 'pointercancel']) document.addEventListener(n, () => { if (press.el) pressEnd(350); }, { passive: true });
document.addEventListener('visibilitychange', () => { if (press.on) pressEnd(0); }); // 누른 채 앱을 나가면 떼는 신호가 오지 않는다
document.addEventListener('click', () => { press.on = false; }, true); // 누름이 끝났다: 처리기가 바로 그릴 수 있다

// ---- 그리기 ----
// 내 말풍선 하나. 맥이 갈라 준 대로(R22) 인용·붙여 넣은 글(접어 두고 누르면 펼친다)·쓴 글 순서로 놓는다. 글은 모두 textContent
function userRow(it) {
  const row = el('div', 'u' + (st.popAt === it.at ? ' pop' : '')); const text = String(it.text || '');
  if (typeof it.from === 'string') row.appendChild(el('small', 'u-from', it.from || T('fromSess')));
  if (it.reply) row.appendChild(el('blockquote', 'u-re', String(it.reply)));
  (Array.isArray(it.pastes) ? it.pastes : []).forEach((p, i) => {
    const d = el('details', 'u-paste'); const s = el('summary'); s.append(el('span', '', T('pasteN', { n: p.lines })), el('b', '', String(p.head || ''))); d.append(s, el('div', 'u-pt', String(p.text || '')));
    keepFold(d, st.cur + '\n' + it.at + '\n' + i); row.appendChild(d);
  });
  if (text || it.imgs) row.appendChild(document.createTextNode(text || T('photoN', { n: it.imgs })));
  return row;
}
// 입력창은 한 벌만 만들어 그대로 둔다. 화면을 다시 그릴 때 떼었다 붙이면 아이폰이 키보드를 내렸다 올린다(실기 2026-12-25: 일하는 중 이어서 보낼 때 깜빡임)
const cmpKit = (() => {
  const box = el('div', 'cmp'); const line = el('div', 'line'); const ta = el('textarea'); ta.rows = 1; let atts = null; let attSig = '';
  ta.oninput = () => { setDraft(ta.value); grow(ta); mode(); stageSync(); };
  ta.onfocus = ta.onblur = () => stageSync();
  // 보내기. 일하는 중이고 쓴 글·사진이 없으면 같은 자리가 멈추기가 된다(쓰기 시작하면 다시 보내기)
  const sendB = el('button', 'send');
  const mode = () => {
    const stopNow = !st.off && st.list.some((w) => w.id === st.cur && w.state === 'busy') && !ta.value.trim() && !myAtts(st.cur).length;
    if (sendB.dataset.m === (stopNow ? 'stop' : 'send')) return;
    sendB.dataset.m = stopNow ? 'stop' : 'send'; sendB.textContent = ''; sendB.setAttribute('aria-label', T(stopNow ? 'stop' : 'sendA'));
    sendB.appendChild(stopNow ? el('i', 'sq') : svg([['path', { d: 'M12 19V5M6 11l6-6 6 6' }]]));
  };
  const go = () => { if (st.off) return; if (sendB.dataset.m === 'stop') { if (Date.now() - st.goAt > 800) stopWork(); return; } const t = ta.value.trim(); if (t || myAtts(st.cur).length) { st.goAt = Date.now(); sendText(t); } }; // 보낸 직후의 둘째 누름이 멈추기가 되지 않게 한다
  sendB.onclick = go;
  // 손가락을 떼는 순간 바로 보낸다: 키보드가 접히면 입력창이 내려가, 뒤늦게 오는 click 이 단추를 비켜 갈 수 있다
  sendB.addEventListener('touchend', (e) => { if (sendB.disabled) return; const t = e.changedTouches[0]; const r = sendB.getBoundingClientRect(); if (!t || t.clientX < r.left - 8 || t.clientX > r.right + 8 || t.clientY < r.top - 8 || t.clientY > r.bottom + 8) return; e.preventDefault(); press.on = false; go(); });
  // + : 사진 붙이기(사진 보관함·카메라). 맥에 올려 표를 받아 두고, 보낼 때 표만 낸다
  const plus = el('label', 'plus'); plus.appendChild(document.createTextNode('+'));
  const fi = el('input'); fi.type = 'file'; fi.accept = 'image/*'; fi.multiple = true; fi.hidden = true;
  fi.onchange = () => { const fs = [...(fi.files || [])]; fi.value = ''; addAtts(fs); };
  plus.appendChild(fi); line.append(plus, ta, sendB); box.appendChild(line);
  const draw = (child) => {
    const sig = st.cur + ' ' + myAtts(st.cur).map((a) => a.token).join(' ');
    if (sig !== attSig) { // 붙인 사진: 지금 대화에 붙인 것만 작은 미리보기로, 눌러서 뺀다
      attSig = sig; if (atts) atts.remove(); atts = null;
      if (myAtts(st.cur).length) {
        atts = el('div', 'atts');
        for (const a of myAtts(st.cur)) { const b = el('button', 'att'); b.setAttribute('aria-label', T('unattach')); if (a.thumb) { const im = el('img'); im.src = a.thumb; im.alt = ''; b.appendChild(im); } b.appendChild(el('span', 'x', '×')); b.onclick = () => { const k = st.atts.indexOf(a); if (k >= 0) dropAtt(k); }; atts.appendChild(b); }
        box.insertBefore(atts, line);
      }
    }
    ta.placeholder = T(st.off ? 'memo' : child ? 'sayChild' : 'say'); plus.setAttribute('aria-label', T('attach'));
    const v = st.drafts.get(draftKey()) || ''; if (ta.value !== v) ta.value = v; // 같으면 건드리지 않는다(커서·조합 중인 글자를 지킨다)
    sendB.disabled = fi.disabled = st.off; mode();
  };
  return { box, ta, draw };
})();
function cmpDraw(child) { cmpKit.draw(child); if (cmpKit.box.parentNode !== $app) $app.appendChild(cmpKit.box); requestAnimationFrame(() => grow(cmpKit.ta)); }
const put = (n) => $app.insertBefore(n, cmpKit.box.parentNode === $app ? cmpKit.box : null); // 화면의 나머지는 입력창 앞에 끼운다
function render() {
  if (press.on || pull.on) { press.pend = true; return; }
  press.pend = false;
  if ((st.sheet === 'name' || st.sheet === 'pjnew') && document.querySelector('.name-in')) { st.dirty = true; return; } // 이름을 쓰는 동안은 다시 그리지 않는다(한글 조합·키보드가 끊기지 않게)
  const oldSh = document.querySelector('.sheet.tall'); if (oldSh) st.tops[oldSh.dataset.k] = oldSh.scrollTop;
  // 위로 올려 읽는 중이면 그 자리를 지킨다. 자리는 사용자가 실제로 굴린 값(onscroll)으로만 기억한다: 한 프레임에 두 번 그리면 새 피드의 scrollTop 이 아직 0 이라 맨 위로 튀었다(12-23 실기)
  revealStop();
  const keep = st.scroll && st.scroll.ws === String(st.cur) && !st.scroll.bottom ? st.scroll.top : null;
  if (stage.cv.parentNode !== stage.av) stage.av.appendChild(stage.cv); // 짝짓기 화면에서 돌아온다
  for (const n of [...$app.children]) if (n !== cmpKit.box) n.remove(); if (!st.key || st.space === 'co' && !st.coOn) cmpKit.box.remove(); // 입력창은 떼지 않는다(쓸 수 없는 화면에서만 뺀다)
  $app.className = 'app' + (st.off ? ' off' : '') + ($app.classList.contains('kb') ? ' kb' : '');
  if (!st.key) return renderPair();
  const th = el('div', 'th');
  const w = st.list.find((x) => x.id === st.cur);
  const wt = waiting(); const child = !!(w && w.depth > 0); const side = !!(w && lead() && lead().id !== w.id); // side: 이어지는 마루 대화가 아닌 곳(다른 대화·하위 작업)
  // 머리: 왼쪽에 칸 탭(하위 세션을 보는 동안은 돌아가기), 오른쪽에 [작업 목록][설정]. 가운데는 강아지(stage)가 앉는다
  const hd = el('div', 'hd');
  const ic = el('button', 'ic'); ic.setAttribute('aria-label', T('chats')); ic.appendChild(svg([['path', { d: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01' }]])); ic.onclick = openList;
  const gear = el('button', 'ic set'); gear.setAttribute('aria-label', T('settings')); gear.appendChild(svg([['circle', { cx: 12, cy: 12, r: 3 }], ['path', { d: 'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z' }]])); gear.onclick = () => { st.sheet = 'me'; render(); };
  if (side) { // 다른 대화나 하위 작업을 보는 동안: 마루 대화로 바로 돌아간다. 다른 곳에 답이 필요한 일이 있으면 점으로 알린다
    const bk = el('button', 'back'); bk.setAttribute('aria-label', T('backLead')); bk.appendChild(svg([['path', { d: 'M15 5l-7 7 7 7' }]]));
    if (waitingIn(st.space === 'me' ? 'co' : 'me') || wt.some((x) => x.id !== st.cur)) bk.appendChild(el('i', 'dot'));
    bk.onclick = () => { const l = lead(); if (!l) return; goTalk(l.id); };
    hd.appendChild(bk);
  } else { // 칸 탭(늘 보인다. 회사 칸을 이 폰에 켜지 않았으면 회사 탭에 켜는 법을 보인다): 개인·회사. 다른 칸에 답이 필요한 일이 있으면 점으로 알린다
    const tabs = el('div', 'tabs'); tabs.setAttribute('role', 'tablist');
    for (const [sp, k] of [['me', 'spMe'], ['co', 'spCo']]) {
      const b = el('button', 'tab' + (st.space === sp ? ' on' : ''), T(k)); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(st.space === sp));
      if (st.space !== sp && waitingIn(sp)) b.appendChild(el('i', 'dot'));
      b.onclick = () => { if (st.space === sp) return; seenNow(); st.space = sp; localStorage.setItem('maru.mobile.space', sp); opened(); goTalk(lead() ? lead().id : null); };
      tabs.appendChild(b);
    }
    hd.appendChild(tabs);
  }
  const caps = el('div', 'caps'); caps.append(ic, gear); hd.append(el('span', 'sp'), caps);
  const feed = el('div', 'feed'); feed.dataset.ws = String(st.cur);
  feed.addEventListener('scroll', () => { if (feed.isConnected && feed.dataset.ready) st.scroll = { ws: feed.dataset.ws, top: feed.scrollTop, bottom: feed.scrollHeight - feed.scrollTop - feed.clientHeight < 120 }; }, { passive: true });
  const coOff = st.space === 'co' && !st.coOn; const gr = greetNow();
  if (coOff && st.listSig) feed.appendChild(el('div', 'empty', T('coOff')));
  else if (!st.talk.length && side && !child && !st.off && st.listSig && st.talkFor === st.cur && greetOn()) feed.appendChild(greetRow({ hello: 'grNew' }));
  else if (!st.talk.length && !gr) feed.appendChild(el('div', 'empty', T(st.off ? 'emptyOff' : !st.listSig || (st.cur && st.talkFor !== st.cur) ? 'loading' : side && !child ? 'chFresh' : 'empty'))); // 아직 못 읽은 것을 「대화가 없다」로 말하지 않는다
  let grBox = null; const putGr = () => { if (!gr || grBox || coOff) return; if (st.talk.length) feed.appendChild(el('div', 'note when', dayOf(gr.at) + ' ' + new Date(gr.at).toLocaleTimeString(LANG === 'ko' ? 'ko-KR' : 'en-US', { hour: 'numeric', minute: '2-digit' }))); grBox = greetRow(gr); feed.appendChild(grBox); };
  let lastN = 0; let ub = null; // ub: 마루의 이모지 반응을 달 사용자 말풍선
  for (const it of st.talk.slice(-60)) {
    if (gr && it.at > gr.after) putGr();
    if (it.role === 'user') {
      const row = it.sys ? el('div', 'note', T(NOTE[it.sys] || 'noteAgent')) : userRow(it); ub = it.sys ? null : row; feed.appendChild(row);
      const lv = st.surf.find((x) => x && x.at === it.at); if (lv) { const g = el('div', 'g live'); g.dataset.live = String(it.at); liveBox(g, lv.snap); if (g.childNodes.length) feed.appendChild(g); }
    } else if (it.role === 'assistant') {
      const g = el('div', 'g'); g.dataset.at = String(it.at); if (it.react) reactOn(ub, it.react);
      const raw = !(Array.isArray(it.blocks) && it.blocks.length); const bs = !raw ? it.blocks : String(it.copy || '').split(/\n{2,}/).filter((x) => x.trim()).map((x) => ({ t: 'p', inl: [{ s: '', v: x.trim() }] }));
      for (const bb of B.bubblesOf(bs.slice(0, 80))) {
        const m = el('div', 'a m' + (bb.wide ? ' w' : '') + (raw ? ' raw' : ''));
        for (const b of bb.blocks) { try { block(m, b); } catch { /* 이 블록만 건너뛴다 */ } }
        const nx = [...m.querySelectorAll('.sf-next')]; for (const n of nx) n.remove(); // 이어서 말하기 칩은 말풍선 밖, 바로 아래에 둔다
        if (m.textContent.trim()) g.appendChild(m); g.append(...nx);
      }
      if (g.childNodes.length) { const kl = kidLab(it.at); if (kl) feed.appendChild(kl); feed.appendChild(g); } lastN = g.childNodes.length;
    }
  }
  putGr(); st.shownN = lastN; st.popAt = null;
  for (const pd of pendOn()) { const row = el('div', 'u' + (pd.okAt ? '' : ' pend'), pd.text || T('photoN', { n: pd.n })); ub = null; feed.appendChild(row); if (!pd.okAt) { const nt = el('div', 'pnote', pendNote(pd, Date.now())); nt.dataset.at = String(pd.at); nt.setAttribute('role', 'status'); feed.appendChild(nt); } }
  if (st.react) reactOn(ub, st.react);
  const cw = coOff ? null : w; const cv = cw && cw.conn && !st.off ? connCard(cw) : null; if (cv) feed.appendChild(cv);
  if (curBusy() && !liveNow() && !(cv && (cw.conn.wait === true || cw.conn.step === 'going'))) { const g = el('div', 'g'); const d = el('div', 'a typing'); d.setAttribute('role', 'img'); d.setAttribute('aria-label', T('working')); d.append(el('i'), el('i'), el('i')); g.appendChild(d); feed.appendChild(g); } // 도는 진행 항목이 있으면 그것이 상태를 보인다
  if (!st.off && !coOff && wt.length) { // 답이 필요한 일: 마루가 보낸 말풍선 하나로. 위로 올려 읽는 중이면 강아지 아래 글이 알리고, 강아지를 누르면 열린다
    const g = el('div', 'g ask'); const nc = el('div', 'a w');
    const lab = el('div', 'lab', T('need')); if (wt.length > 1) lab.appendChild(el('span', '', '1/' + wt.length)); nc.append(lab, el('h3', '', T('waitsFor', { n: wt[0].title })));
    const b = el('button', 'b pri', T('answer')); b.onclick = () => openAsk(wt[0]); nc.appendChild(b); g.appendChild(nc); feed.appendChild(g);
  }
  th.append(feed, el('div', 'veil'), stage.root, hd); put(th);
  const pin = () => { feed.scrollTop = keep === null ? feed.scrollHeight : keep; };
  const rAt = keep === null ? st.revAt : null; const rFrom = st.revFrom || 0; const rLive = keep === null ? st.revLive : null; st.revAt = st.revLive = null; st.revFrom = 0;
  const pickG = (k, at) => (at === null || at === undefined ? [] : [...([...feed.children].reverse().find((x) => x.dataset[k] === String(at)) || { children: [] }).children]);
  const fresh = [...pickG('live', rLive), ...pickG('at', rAt).slice(rFrom), ...(grBox && gr.fresh && keep === null ? grBox.children : [])]; if (grBox) gr.fresh = false;
  if (canReveal() && fresh.length) for (const n of fresh) n.classList.add('rv-wait');
  stageSync();
  requestAnimationFrame(() => {
    if (!feed.isConnected) return;
    pin(); feed.dataset.ready = '1';
    if (fresh.length) reveal(feed, fresh);
    else requestAnimationFrame(() => { if (keep === null && !st.rev && st.scroll && st.scroll.bottom !== false) pin(); }); // 입력창 높이가 한 박자 늦게 바뀌면 한 번 더 바닥에 붙인다
  });
  if (coOff) { st.past = null; if (['done', 'past', 'pjs', 'pj', 'pjnew'].includes(st.sheet)) st.sheet = 'chats'; if (st.sheet) renderSheet(); return; } // 꺼진 칸에는 보낼 곳이 없으니 입력창을 두지 않는다
  put(el('div', 'fade')); cmpDraw(!!child);
  if (st.sheet) renderSheet();
}
// 답 속 파일 열어 보기(R28). 보고 있는 대화의 작업 공간 id 와 맥이 붙인 표만 낸다
const FV = globalThis.MaruFile({ el, svg, block, table, call, ws: () => st.cur, lang: LANG, icon: () => sfIcon('file'), again: async (ws, path) => {
  if (ws !== st.cur) return ''; st.talkKey = ''; await loadTalk(); let t = '';
  const see = (x) => { if (t || !x || typeof x !== 'object') return; if (x.v === path && FV.tokOk(x.o)) t = x.o; else if (x.sub === path && FV.tokOk(x.subO)) t = x.subO; else Object.values(x).forEach(see); };
  st.talk.slice().reverse().forEach(see); return t;
} });
// ---- 답 그리기: 맥이 읽기 화면용으로 나눈 블록(마크다운·마루 화면 블록)을 폰 크기로. 글은 textContent 로만 ----
function inl(p, xs) {
  if (!Array.isArray(xs)) { if (typeof xs === 'string') p.appendChild(document.createTextNode(xs)); return; }
  for (const x of xs) { if (!x || typeof x.v !== 'string') continue; p.appendChild(x.s === 'b' ? el('strong', '', x.v) : x.s === 'c' ? (FV.tokOk(x.o) ? FV.link(x.v, x.o) : el('code', '', x.v)) : document.createTextNode(x.v)); }
}
function list(b, depth) {
  const l = el(b.t === 'ol' ? 'ol' : 'ul');
  if (b.t === 'ol' && Number.isInteger(b.start) && b.start > 0 && b.start < 1e6) l.start = b.start;
  for (const x of (Array.isArray(b.items) ? b.items : []).slice(0, 60)) {
    if (!x || typeof x !== 'object') continue;
    const li = el('li'); inl(li, x.inl);
    if (depth < 1 && x.sub && Array.isArray(x.sub.items)) li.appendChild(list({ t: x.sub.t, start: x.sub.start, items: x.sub.items }, depth + 1));
    l.appendChild(li);
  }
  return l;
}
function table(b, max) {
  const w = el('div', 'tw'); const t = el('table'); const head = Array.isArray(b.head) ? b.head : [];
  const hr = el('tr'); for (const c of head) { const th = el('th'); inl(th, c); hr.appendChild(th); } t.appendChild(hr);
  for (const r of (Array.isArray(b.rows) ? b.rows : []).slice(0, max || 60)) { if (!Array.isArray(r)) continue; const tr = el('tr'); for (let k = 0; k < head.length; k++) { const td = el('td'); inl(td, r[k]); tr.appendChild(td); } t.appendChild(tr); }
  w.appendChild(t); return w;
}
// 선으로 그린 그림(표·폴더 나무)은 줄을 바꾸면 모양이 깨진다. 이런 줄이 둘 이상이면 그대로 둔다(R31)
const isArt = (s) => s.split('\n').filter((x) => /[│┃║┌┐└┘├┤┬┴┼╔╗╚╝╠╣╭╮╰╯]/.test(x)).length > 1;
function block(host, b) {
  if (!b || typeof b !== 'object') return;
  const t = b.t;
  if (t === 'surface') return surface(host, b);
  if (t === 'h') { const h = el(b.level === 1 ? 'h3' : 'h4'); inl(h, b.inl); host.appendChild(h); }
  else if (t === 'ul' || t === 'ol') host.appendChild(list(b, 0));
  else if (t === 'quote') { const q = el('blockquote'); for (const ln of Array.isArray(b.lines) ? b.lines : [b.inl]) { const d = el('div'); inl(d, ln); q.appendChild(d); } host.appendChild(q); }
  else if (t === 'hr') host.appendChild(el('hr'));
  else if (t === 'table') host.appendChild(table(b));
  else if (t === 'code') { const s = typeof b.text === 'string' ? b.text : ''; const pre = el('pre', isArt(s) ? 'art' : ''); pre.appendChild(el('code', '', s)); host.appendChild(pre); }
  else if (Array.isArray(b.inl)) { const p = el('p'); inl(p, b.inl); host.appendChild(p); }
}
const ST_MARK = { ok: '✓', no: '✕', skip: '–' };
// 시간·단계 띠의 선 아이콘(맥 renderer-read.js 의 SURF_ICON_D 와 같은 그림). 이모티콘은 쓰지 않는다(사용자 12-23: 너무 많다)
const foldOpen = new Set(); // 펼쳐 둔 묶음(대화를 다시 그려도 접히지 않게, 화면을 닫으면 잊는다)
function keepFold(f, key) {
  f.open = foldOpen.has(key);
  f.addEventListener('toggle', () => { if (f.open) foldOpen.add(key); else foldOpen.delete(key); const fd = f.closest('.feed'); if (fd && fd.dataset.ready && !st.rev) st.scroll = { ws: fd.dataset.ws, top: fd.scrollTop, bottom: fd.scrollHeight - fd.scrollTop - fd.clientHeight < 120 }; });
}
const SF_ICON = {
  sun: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8Z M12 2v2 M12 20v2 M4.9 4.9l1.4 1.4 M17.7 17.7l1.4 1.4 M2 12h2 M20 12h2 M4.9 19.1l1.4-1.4 M17.7 6.3l1.4-1.4',
  cloud: 'M7 18a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 8.5 4.5 4.5 0 0 1 17.5 18Z',
  rain: 'M7 14a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 4.5 4.5 4.5 0 0 1 17.5 14Z M8 17l-1 3 M12 17l-1 3 M16 17l-1 3',
  snow: 'M12 2v20 M4 7l16 10 M20 7L4 17 M9 3.5l3 2.5 3-2.5 M9 20.5l3-2.5 3 2.5',
  storm: 'M7 14a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 4.5 4.5 4.5 0 0 1 17.5 14Z M12 13l-3 5h4l-2 4',
  wind: 'M3 8h11a3 3 0 1 0-3-3 M3 12h16a3 3 0 1 1-3 3 M3 16h8',
  fog: 'M4 8h16 M3 12h14 M6 16h15 M9 20h8',
  moon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z',
  up: 'M12 19V5 M5 12l7-7 7 7', down: 'M12 5v14 M5 12l7 7 7-7', flat: 'M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7', warn: 'M12 3L2 20h20Z M12 10v5 M12 17.5v.5',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z M12 7v5l3 2', calendar: 'M4 6h16v14H4Z M4 10h16 M8 3v4 M16 3v4',
  money: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z M14.5 9.5c-.5-1-1.5-1.5-2.5-1.5-1.5 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1 0-2-.5-2.5-1.5 M12 6.5V8 M12 16v1.5',
  home: 'M3 11l9-8 9 8 M5 10v10h14V10 M10 20v-6h4v6', user: 'M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8Z M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7',
  file: 'M6 3h8l5 5v13H6Z M14 3v5h5 M9 13h6 M9 17h6', star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9Z',
};
const sfIcon = (n) => (typeof n === 'string' && Object.prototype.hasOwnProperty.call(SF_ICON, n) ? svg([['path', { d: SF_ICON[n] }]]) : null);
function strip(c) {
  const d = el('div', 'sf-strip'); const ic = el('span', 'sf-ic'); ic.appendChild(sfIcon(c.icon) || document.createTextNode('•')); ic.setAttribute('aria-hidden', 'true'); const tx = el('div');
  tx.appendChild(el('div', 'sf-s', String(c.head || c.name || ''))); tx.appendChild(el('div', 'sf-sv', String(c.value || [c.lowText, c.highText].filter(Boolean).join(' – '))));
  if (c.sub) tx.appendChild(el('div', 'sf-s', String(c.sub)));
  d.append(ic, tx); return d;
}
// 가게 카드(surface-block R17~R19): 맥과 같은 판정(place.js)으로 네이버 주소만 누른 그 순간에 연다
const PL = globalThis.MaruLibParts;
function place(box, p) {
  const PT = (k) => PL.placeText(LANG, k); const ico = (k) => svg([['path', { d: PL.PLACE_ICON[k] }]]);
  const c = el('div', 'plc'); const ic = el('div', 'plc-i'); const tx = el('div', 'plc-x'); tx.appendChild(el('div', 'plc-n', String(p.name || '')));
  if (p.t === 'booked') {
    const w = PL.placeWhenText(p, LANG); if (!w) return;
    ic.append(el('span', 'plc-m', w.mon), el('span', 'plc-d', w.day)); tx.appendChild(el('div', 'plc-w', w.line)); if (p.addr) tx.appendChild(el('div', 'plc-s', String(p.addr)));
    const ok = el('div', 'plc-ok'); ok.append(ico('done'), el('span', '', PT('cal'))); c.append(ic, tx, ok); box.appendChild(c); return;
  }
  ic.setAttribute('aria-hidden', 'true'); ic.appendChild(ico(PL.placeCat(p.cat)));
  const sub = [p.addr, p.tel].filter(Boolean).join(' · '); if (sub) tx.appendChild(el('div', 'plc-s', sub));
  const l = PL.placeLink(p.url); if (!l || l.kind === 'find') tx.appendChild(el('div', 'plc-s', PT(l ? 'findHint' : 'bad')));
  c.append(ic, tx);
  if (l) { const b = el('button', 'plc-b'); b.setAttribute('aria-label', PT(l.kind) + ', ' + PT('out')); b.append(el('span', '', PT(l.kind)), ico('out')); b.onclick = () => window.open(l.url, '_blank', 'noopener'); c.appendChild(b); }
  box.appendChild(c);
}
// 마루 화면 블록(maru-surface): 제목·부품을 카드 하나로. 단추(선택지·이어서 말하기)는 입력창을 채우기만 한다
function surface(host, b) {
  const root = el('div', 'sf'); let box = root;
  if (b.title) box.appendChild(el('div', 'sf-t', String(b.title)));
  if (b.sub) box.appendChild(FV.tokOk(b.subO) ? FV.row('', b.sub, b.subO) : el('div', 'sf-s', String(b.sub)));
  let left = 0; // 접힌 묶음 안에 남은 부품 수. 맥이 센 값(p.len)을 쓴다: 확인·위험·선택은 접히지 않는다(R19)
  for (const p of (Array.isArray(b.parts) ? b.parts : []).slice(0, 40)) {
    if (!p || typeof p !== 'object') continue;
    if (box !== root && left-- <= 0) box = root;
    const items = Array.isArray(p.items) ? p.items.slice(0, 30) : [];
    if (p.t === 'section') {
      if (p.closed === true && p.len > 0) { left = p.len; box = el('details', 'sf-fold'); box.appendChild(el('summary', 'sf-h', String(p.title || '') + (p.n > 0 ? ' ' + p.n : ''))); keepFold(box, st.cur + '\n' + p.title + '\n' + JSON.stringify(b)); root.appendChild(box); } else { box = root; box.appendChild(el('div', 'sf-h', String(p.title || ''))); } // 접힌 묶음은 누르면 펼쳐진다. 다음 묶음부터는 다시 밖에 둔다
      if (p.desc) box.appendChild(el('div', 'sf-s', String(p.desc)));
    }
    else if (p.t === 'text') box.appendChild(el('p', 'pre', String(p.text || '')));
    else if (p.t === 'note') { const d = el('div', 'sf-note' + (p.kind === 'warn' ? ' warn' : ''), String(p.text || '')); if (p.cond) d.appendChild(el('div', 'sf-s', String(p.cond))); box.appendChild(d); }
    else if (p.t === 'project') { const d = el('div', 'sf-card'); d.appendChild(el('div', 'sf-ct', String(p.name || ''))); if (p.msg) d.appendChild(el('div', 'sf-cd', String(p.msg))); d.appendChild(el('div', 'sf-s', T('projMac'))); box.appendChild(d); }
    else if (p.t === 'place' || p.t === 'booked') place(box, p);
    else if (p.t === 'cards') for (const c of items) { const d = el('div', 'sf-card'); const top = el('div', 'sf-ct', String(c.title || '')); if (c.tag) top.appendChild(el('span', 'sf-tag', String(c.tag))); d.appendChild(top); if (c.desc) d.appendChild(el('div', 'sf-cd', String(c.desc))); box.appendChild(d); }
    else if (p.t === 'checks') for (const c of items) { const d = el('div', 'sf-row'); d.appendChild(el('span', 'sf-ck ' + (c.state || ''), ST_MARK[c.state] || '·')); const tx = el('div'); tx.appendChild(el('div', '', String(c.item || ''))); if (c.basis) tx.appendChild(el('div', 'sf-s', String(c.basis))); d.appendChild(tx); box.appendChild(d); }
    else if (p.t === 'stats') { const g = el('div', 'sf-stats'); for (const c of items) { const d = el('div', 'sf-stat'); d.appendChild(el('div', 'sf-s', String(c.label || ''))); d.appendChild(el('div', 'sf-v' + (c.trend === 'warn' ? ' warn' : ''), String(c.value || '') + (c.trend === 'up' ? ' ↑' : c.trend === 'down' ? ' ↓' : ''))); if (c.note) d.appendChild(el('div', 'sf-s', String(c.note))); g.appendChild(d); } box.appendChild(g); }
    else if (p.t === 'kv') for (const c of items) { if (c && FV.tokOk(c.o)) { box.appendChild(FV.row(c.k, c.v, c.o)); continue; } const d = el('div', 'sf-kv'); d.appendChild(el('span', 'sf-s', String(c.k || ''))); d.appendChild(el('span', '', String(c.v || ''))); box.appendChild(d); }
    else if (p.t === 'bars') for (const c of items) box.appendChild(barRow(c.label, 0, c.max > 0 ? c.value / c.max : 0, c.text));
    else if (p.t === 'ranges' && p.max > p.min) for (const c of items) box.appendChild(barRow(c.name, (c.low - p.min) / (p.max - p.min), (c.high - p.min) / (p.max - p.min), [c.lowText, c.highText].filter(Boolean).join(' – ')));
    else if (p.t === 'strips' || p.t === 'ranges') for (const c of items) box.appendChild(strip(c));
    else if (p.t === 'table') { if (p.title) box.appendChild(el('div', 'sf-h', String(p.title))); box.appendChild(table(p)); }
    else if (p.t === 'chart') chart(box, p);
    else if (p.t === 'choice') { if (p.q) box.appendChild(el('div', 'sf-h', String(p.q))); const w = el('div', 'sf-next'); (Array.isArray(p.options) ? p.options : []).slice(0, 6).forEach((o, i) => { const s = typeof o === 'string' ? o : o && (o.label || o.text); if (s) w.appendChild(chip(String(s), Array.isArray(p.notes) ? p.notes[i] : null)); }); box.appendChild(w); }
  }
  const nx = (Array.isArray(b.next) ? b.next : []).filter((s) => typeof s === 'string' && s).slice(0, 4);
  if (nx.length) { const w = el('div', 'sf-next'); for (const s of nx) w.appendChild(chip(s)); root.appendChild(w); }
  host.appendChild(root);
}
// 이름 · 막대 · 값 한 줄. a·b 는 막대의 시작과 끝(0~1)
function barRow(name, a, b, text) {
  const cl = (x) => Math.min(1, Math.max(0, Number.isFinite(x) ? x : 0)); const lo = cl(a); const hi = Math.max(lo, cl(b));
  const d = el('div', 'sf-bar'); const tr = el('span', 'sf-bt'); tr.setAttribute('aria-hidden', 'true'); const f = el('i'); f.style.left = lo * 100 + '%'; f.style.width = (hi - lo) * 100 + '%'; tr.appendChild(f);
  d.append(el('span', 'sf-bl', String(name || '')), tr, el('span', 'sf-bx', String(text === undefined || text === null ? '' : text))); return d;
}
// 그래프: 막대는 가로 막대 줄로(좁은 화면에서 이름이 잘리지 않게), 선은 꺾은선 하나로. 숫자가 아닌 값이 있으면 이름·값 줄로만
function chart(box, p) {
  if (p.title || p.unit) box.appendChild(el('div', 'sf-h', String(p.title || '') + (p.unit ? ' (' + p.unit + ')' : '')));
  const pts = (Array.isArray(p.points) ? p.points : []).filter((q) => q && Number.isFinite(q.value)).slice(0, 60); const tx = (q) => String(q.text || q.value);
  if (p.fallback === true || pts.length < 2) { for (const r of (Array.isArray(p.rows) ? p.rows : pts.map((q) => [q.name, tx(q)])).slice(0, 40)) { const d = el('div', 'sf-kv'); d.append(el('span', 'sf-s', String(r[0] || '')), el('span', '', String(r[1] || ''))); box.appendChild(d); } return; }
  const vs = pts.map((q) => q.value);
  if (p.kind === 'bars') { const lo = Math.min(0, ...vs); const span = Math.max(0, ...vs) - lo || 1; for (const q of pts) box.appendChild(barRow(q.name, (Math.min(0, q.value) - lo) / span, (Math.max(0, q.value) - lo) / span, tx(q))); return; }
  const lo = Math.min(...vs); const span = Math.max(...vs) - lo || 1; const xy = pts.map((q, k) => (k / (pts.length - 1) * 296 + 2).toFixed(1) + ',' + (76 - (q.value - lo) / span * 68).toFixed(1));
  const g = svg([['polyline', { points: xy.join(' '), pathLength: 1 }]]); g.setAttribute('viewBox', '0 0 300 84'); g.setAttribute('class', 'sf-line'); g.setAttribute('role', 'img'); g.setAttribute('aria-label', pts.map((q) => q.name + ' ' + tx(q)).join(', ')); box.appendChild(g);
  const a = pts[0]; const z = pts[pts.length - 1]; const ends = el('div', 'sf-ends'); for (const q of [a, z]) { const e = el('span'); e.append(el('small', '', String(q.name || '')), el('b', '', tx(q))); ends.appendChild(e); } box.appendChild(ends);
}
// 칩: 누르면 입력창에 채운다(바로 보내지 않는다)
// note: 선택지의 설명·출처(surface-block R16). 보이기만 하고 입력창에는 선택지 글만 채운다
function chip(s, note) { const c = el('button', 'sf-chip', s); if (note && (note.desc || note.src)) { c.classList.add('noted'); if (note.desc) c.appendChild(el('span', 'sf-optd', String(note.desc))); if (note.src) c.appendChild(el('span', 'sf-opts', T('optSrc', { src: String(note.src) }))); } c.onclick = () => { setDraft(s); render(); const ta = document.querySelector('.cmp textarea'); if (ta) { ta.focus(); ta.setSelectionRange(s.length, s.length); } }; return c; }
// 입력창: 글이 길어지면 화면 40% 까지 늘어난다
function grow(ta) { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, Math.round(((window.visualViewport && visualViewport.height) || innerHeight) * 0.4)) + 'px'; const c = ta.closest('.cmp'); if (c) document.documentElement.style.setProperty('--cmph', c.offsetHeight + 'px'); }
// 사진: 긴 변 2048 의 JPEG 로 줄여(HEIC 도 브라우저가 풀어 준다) 맥에 올린다
function shrink(file) {
  return new Promise((ok, no) => {
    const u = URL.createObjectURL(file); const im = new Image();
    im.onload = () => { const s = Math.min(1, 2048 / Math.max(im.naturalWidth, im.naturalHeight)); const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * s); c.height = Math.round(im.naturalHeight * s); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u); ok(c.toDataURL('image/jpeg', 0.85).split(',')[1] || ''); };
    im.onerror = () => { URL.revokeObjectURL(u); no(new Error('img')); };
    im.src = u;
  });
}
async function addAtts(files) {
  const id = st.cur; if (!id || !files.length) return;
  try { await focus(id); } catch { /* 아래에서 실패를 알린다 */ }
  for (const f of files) {
    if (myAtts(id).length >= 4) { toast(T('attMax')); break; }
    try {
      const b64 = await shrink(f);
      const r = await call('read:paste-bytes', id, b64);
      if (!r || !r.ok || !r.token) { toast(r && r.reason === 'toobig' ? T('attBig') : T('attFail')); continue; }
      st.atts.push({ token: r.token, thumb: r.thumb || '', ws: id }); render();
    } catch { toast(T('attFail')); }
  }
}
// 사진은 붙인 대화에 묶인다(맥이 다른 대화로 보내기를 막는다). 대화를 옮겨도 남겨 두고, 돌아오면 다시 보인다
function myAtts(id) { return st.atts.filter((a) => a.ws === id); }
function dropAtt(k) { const a = st.atts[k]; st.atts.splice(k, 1); render(); if (a) call('read:paste-drop', a.ws, a.token).catch(() => { /* 맥이 하루 뒤 지운다 */ }); }
// 화면(테마): 기기 설정·어둡게·밝게
function applyTheme() {
  const t = st.theme; if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
  const dark = t ? t === 'dark' : !(matchMedia && matchMedia('(prefers-color-scheme: light)').matches);
  for (const m of document.querySelectorAll('meta[name=theme-color]')) {
    if (!m.dataset.media) m.dataset.media = m.getAttribute('media') || '';
    if (t) { m.content = dark ? '#0d0d0f' : '#ffffff'; m.removeAttribute('media'); } else { m.content = /light/.test(m.dataset.media) ? '#ffffff' : '#0d0d0f'; if (m.dataset.media) m.setAttribute('media', m.dataset.media); }
  }
}
// 키보드: iOS 는 키보드가 떠도 화면 높이가 그대로라 입력창이 떠 보인다. 보이는 영역(visualViewport)에 화면을 맞춘다
// 키보드가 떴는지는 이 폭에서 본 가장 큰 화면 높이와 견준다. iOS 는 키보드가 뜨면 innerHeight 도 함께 줄 때가 있어, 그것과 견주면 키보드를 놓치고
// 바닥 여백(34px)이 그대로 남아 입력창이 떠 보이고 머리가 화면 밖으로 밀렸다(실기 2026-12-26)
// 켜는 것은 글을 쓰는 동안만이다(화면을 돌리거나 나눠 써서 낮아진 것을 키보드로 보지 않는다). 가로로 처음 돌렸을 때는 화면 치수로 어림한다
const tallest = new Map(); let fitSig = ''; const writing = () => !!document.activeElement && /^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName);
function fitViewport() {
  const v = window.visualViewport; if (!v || v.scale > 1.01) return; // 손가락으로 확대한 동안은 키보드로 보지 않는다
  const full = Math.max(tallest.get(innerWidth) || 0, innerHeight, document.documentElement.clientHeight, v.height, writing() && innerWidth > innerHeight ? Math.min(screen.width, screen.height, innerWidth) : 0); tallest.set(innerWidth, full);
  const was = $app.classList.contains('kb'); const kb = full - v.height > 120 && (writing() || was); const sig = [kb, Math.round(v.height), Math.round(v.offsetTop)].join(); if (sig === fitSig && was === kb) return; fitSig = sig;
  // 키보드가 없을 땐 화면 전체(position:fixed; inset:0)를 쓴다. iOS 홈 화면 앱은 visualViewport 높이가 아래 안전 영역만큼 짧게 나와 바닥에 띠가 남았다(12-22 실기)
  document.documentElement.style.setProperty('--vvh', Math.round(v.height) + 'px');
  $app.style.transform = kb && v.offsetTop ? 'translateY(' + Math.round(v.offsetTop) + 'px)' : '';
  $app.classList.toggle('kb', kb); stageSync();
}
if (window.visualViewport) { visualViewport.addEventListener('resize', fitViewport); visualViewport.addEventListener('scroll', fitViewport); }
// 크기 신호가 빠지거나 키보드가 다 뜨기 전에 와도 맞도록, 글 쓰는 동안은 스스로 다시 잰다(바뀐 것이 없으면 아무것도 하지 않는다)
let fitT = 0;
function fitWatch() {
  clearTimeout(fitT); let n = 0;
  const tick = () => {
    fitViewport(); if (!document.hidden && (writing() || ++n < 6)) { fitT = setTimeout(tick, 250); return; }
    if (!writing()) { tallest.delete(innerWidth); $app.classList.remove('kb'); fitSig = ''; fitViewport(); } // 다 내려간 뒤에는 처음부터 다시 잰다(잘못 기억한 높이가 남지 않게)
  };
  tick();
}
for (const n of ['focusin', 'focusout']) document.addEventListener(n, fitWatch); document.addEventListener('visibilitychange', () => { if (!document.hidden) fitWatch(); });
// 지금 대화가 일하는 중인가: 목록의 상태, 또는 방금 보낸 뒤 맥이 아직 상태를 바꾸지 않은 짧은 틈
function curBusy() { const w = st.list.find((x) => x.id === st.cur); return !st.off && !!w && (w.state === 'busy' || (st.sentTo === st.cur && Date.now() - st.sentAt < 8000 && w.state !== 'waiting')); }
// 마루의 이모지 반응: 사용자 말풍선 아래 모서리에(reading-view R42 와 같은 값)
function reactOn(ub, e) { if (!ub || typeof e !== 'string' || !e) return; const old = ub.querySelector('em'); if (old) old.remove(); ub.classList.add('r'); ub.appendChild(el('em', '', e)); }
// ---- 위 가운데 강아지(stage, R16). render() 가 화면을 통째로 다시 그려도 이 노드와 그림 문맥은 그대로 옮겨 담아 동작이 끊기지 않게 한다 ----
const D3 = globalThis.MaruDog3D; const B = globalThis.MaruBubbles; const calmQ = matchMedia('(prefers-reduced-motion: reduce)');
const DONE_MS = 2400; const TAPS = ['lean', 'spin', 'hop', 'wink', 'shake'];
const IDLE_ACTS = { idle: ['lean', 'spin', 'tilt', 'look', 'hop', 'shake', 'wink'], need: ['lean', 'tilt'], work: ['look', 'nod'] }; // 가만히 있을 때 스스로 하는 동작
const stage = (() => {
  const root = el('div', 'stage'); const av = el('button', 'av'); av.setAttribute('aria-label', T('petDog')); const cv = el('canvas', 'dog3');
  const nm = el('div', 'nm'); const name = el('b'); const say = el('small'); say.setAttribute('role', 'status'); nm.append(name, say); av.appendChild(cv); root.append(av, nm);
  const d3 = new D3.Dog3D(cv, 224); if (!d3.ok) { cv.hidden = true; const c = dog('sit0', 1); c.classList.add('flat'); av.appendChild(c); } // 3D 를 못 그리는 브라우저: 지금까지의 도트 강아지
  const cv2 = el('canvas', 'dog3 pal'); cv2.width = cv2.height = 224; cv2.hidden = true; av.appendChild(cv2); // 마루가 아닌 작업의 강아지(맥과 같은 그림)
  const o = { root, av, cv, cv2, breed: '', pal: null, nm, name, say, d3, s: 'idle', at: 0, tap: 0, last: '', next: 0, aim: { x: 0, y: 0 } };
  av.onclick = () => { const wt = st.off ? [] : waiting(); if (wt.length) openAsk(wt[0]); else stageAct(TAPS[o.tap++ % TAPS.length]); };
  return o;
})();
// 보고 있는 대화의 강아지로 바꾼다. 골든(마루)은 폰의 강아지, 나머지는 맥 화면의 강아지(maru3d.js)를 얼굴 카메라로 그린다
const M3 = globalThis.MaruBody; const breedOf = (b) => (M3.BREEDS.includes(b) ? b : 'golden');
function stageDog(b0) {
  const b = breedOf(b0); const S = stage; const own = b === 'golden';
  if (b !== S.breed) {
    S.breed = b; if (S.pal) S.pal.stop(); S.pal = null; S.next = 0; S.av.style.transform = S.nm.style.transform = '';
    S.cv2.hidden = own; S.cv.hidden = !own || !S.d3.ok; const f = S.av.querySelector('.flat'); if (f) f.hidden = !own;
  }
  if (!own && !(S.pal && S.pal.live())) S.pal = M3.put(S.cv2, { breed: b, px: 224, face: true, state: S.s });
}
function stageAct(n) { if (calmQ.matches || document.hidden) return; const t = performance.now(); if (stage.pal) stage.pal.play(n); else stage.d3.play(n, t); stage.next = t + 7000; stageLoop(); }
document.addEventListener('pointermove', (e) => { const r = stage.av.getBoundingClientRect(); if (!r.width) return; const c = (v) => Math.max(-1, Math.min(1, v)); stage.aim = { x: c((e.clientX - r.left - r.width / 2) / 200), y: c(-(e.clientY - r.top - r.height / 2) / 260) }; }, { passive: true });
for (const n of ['pointerup', 'pointercancel']) document.addEventListener(n, () => { stage.aim = { x: 0, y: 0 }; });
// 지금 도는 진행 항목(이번 질문의 체크리스트에서 「하는 중」)의 이름. 없으면 ''
function liveNow() {
  const q = [...st.talk].reverse().find((x) => x.role === 'user'); const lv = q && st.surf.find((x) => x && x.at === q.at); if (!lv || !lv.snap) return '';
  for (const sf of Array.isArray(lv.snap.surfaces) ? lv.snap.surfaces : []) for (const p of Array.isArray(sf.parts) ? sf.parts : []) if (p.t === 'steps') for (const it of Array.isArray(p.items) ? p.items : []) if (it.state === 'run') return String(it.label || T('sWork'));
  return '';
}
let stageT = 0;
// 상태와 이름 아래 한 줄을 맞춘다. 글은 폰이 아는 사실로만 만든다(모델을 부르지 않는다)
function stageSync() {
  if (!st.key) return;
  const w = st.list.find((x) => x.id === st.cur); const live = liveNow(); const ae = document.activeElement; const done = Date.now() - (st.doneAt || 0) < DONE_MS;
  const s = B.stageOf({ off: st.off, waiting: waiting().length, busy: curBusy(), steps: !!live, done, typing: !!(ae && ae.tagName === 'TEXTAREA' && ae.closest('.cmp')) });
  const say = s === 'off' ? (st.offAt ? T('offAt', { t: hm(st.offAt) }) : T('offNever')) : s === 'need' ? T('sNeed') : s === 'work' ? live : s === 'think' ? T('sThink') : s === 'listen' ? T('sListen') : '';
  const ld = lead(); const name = w && ld && w.id !== ld.id && w.title ? w.title : T('maru'); if (stage.name.textContent !== name) stage.name.textContent = name;
  stageDog(w ? w.breed : ld ? ld.breed : 'golden');
  if (s !== stage.s) { stage.s = s; stage.at = performance.now(); if (s === 'need') stageAct('lean'); }
  if (stage.say.textContent !== say) stage.say.textContent = say;
  stage.nm.classList.toggle('on', !!say); stage.nm.classList.toggle('need', s === 'need');
  const al = T(s === 'need' ? 'answer' : 'petDog'); if (stage.av.getAttribute('aria-label') !== al) stage.av.setAttribute('aria-label', al);
  clearTimeout(stageT); if (done) stageT = setTimeout(stageSync, 300);
  stageLoop();
}
let palT = 0;
function palActs() { // 맥 강아지도 5~10초마다 스스로 동작 하나
  if (palT) return; palT = setTimeout(() => {
    palT = 0; const S = stage; if (!S.pal || document.hidden) return;
    const xs = (IDLE_ACTS[S.s] || []).filter((x) => x !== S.last); if (xs.length && !calmQ.matches) { S.last = xs[Math.floor(Math.random() * xs.length)]; S.pal.play(S.last); }
    palActs();
  }, 5000 + Math.random() * 5000);
}
let loopOn = false; let blinkAt = 0; let blinkN = 0; let frameAt = 0;
function stageLoop() {
  const S = stage; if (S.pal) { S.pal.rest(!!st.sheet); S.pal.set(S.s); palActs(); return; } if (S.cv.hidden) return; // 도트 강아지는 움직이지 않는다
  const draw = (t) => {
    if (t >= blinkAt + 130) { blinkN++; blinkAt = t + (blinkN % 5 === 4 ? 110 : 2000 + Math.random() * 2000); } // 2~4초마다 한 번, 다섯 번에 한 번은 두 번 이어서
    if (!S.next) S.next = t + 4000;
    if (t > S.next && !S.d3.act && !calmQ.matches) { // 5~10초마다 동작 하나. 바로 앞의 동작은 되풀이하지 않는다
      const xs = (IDLE_ACTS[S.s] || []).filter((x) => x !== S.last); if (xs.length) { S.last = xs[Math.floor(Math.random() * xs.length)]; S.d3.play(S.last, t); }
      S.next = t + 5000 + Math.random() * 5000;
    }
    S.d3.draw(S.s, Math.max(0, t - S.at), t, t >= blinkAt, S.aim, calmQ.matches);
    const l = Math.max(0, S.d3.lean); const tf = l ? 'scale(' + (1 + 0.26 * l).toFixed(3) + ')' : ''; if (S.av.style.transform !== tf) { S.av.style.transform = tf; S.nm.style.transform = l ? 'translateY(' + (11 * l).toFixed(1) + 'px)' : ''; } // 얼굴을 들이댈 때는 동그라미도 앞으로 나온다
  };
  if (calmQ.matches) { requestAnimationFrame(() => draw(performance.now())); return; } // 움직임 줄이기: 상태가 바뀔 때 한 장만
  if (loopOn) return; loopOn = true;
  const step = (t) => {
    if (document.hidden || S.pal || !S.cv.isConnected || st.sheet || calmQ.matches) { loopOn = false; return; } // 안 보이면 멈춘다(배터리)
    if (t - frameAt > (S.s === 'idle' && !S.d3.act && t < blinkAt - 40 ? 60 : 31)) { frameAt = t; draw(t); } // 숨만 쉬는 동안은 절반만 그린다
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// ---- 말풍선이 하나씩 와서 펼쳐지고 채워진다(R17): 높이가 자라고, 안의 자리가 놓이고, 위에서부터 채워진 뒤 다음 말풍선이 온다 ----
function canReveal() { return !calmQ.matches && !document.hidden; }
function revealClean(n) { n.classList.remove('rv', 'rv-wait'); n.style.height = n.style.transition = ''; for (const x of n.querySelectorAll('.rv-sk')) x.remove(); for (const b of n.querySelectorAll('.rv-b')) b.classList.remove('rv-b', 'rv-in'); }
function revealStop() { const r = st.rev; if (!r) return; st.rev = null; r.mark(); for (const t of r.timers) clearTimeout(t); cancelAnimationFrame(r.raf); for (const n of r.nodes) revealClean(n); }
// 말풍선 하나를 펼치고, 끝나기까지 걸리는 ms 를 돌려준다. k: 말풍선이 많을수록 빠르게
function unfold(r, node, k) {
  node.classList.remove('rv-wait'); const H = node.offsetHeight; if (H < 24) return 0;
  const box = node.children.length === 1 && node.firstElementChild.classList.contains('sf') ? node.firstElementChild : node; // 화면 블록은 안의 부품 하나하나로
  const b0 = node.getBoundingClientRect(); const geo = [...box.children].slice(0, 40).map((b) => { const q = b.getBoundingClientRect(); return { b, t: q.top - b0.top, l: q.left - b0.left, w: q.width, h: q.height }; }).filter((g) => g.h > 0);
  const from = Math.min(44, H - 1); const G = Math.round(Math.min(1100, Math.max(280, 200 + (H - from) * 2.2)) * k); let end = G;
  node.classList.add('rv');
  geo.forEach((g, i) => {
    g.b.classList.add('rv-b'); const fill = G * 0.7 + Math.min(i * 100, 1200) * k; end = Math.max(end, fill + 300);
    const sk = geo.length > 1 ? el('span', 'rv-sk') : null; if (sk) { sk.setAttribute('aria-hidden', 'true'); for (const [n, v] of [['top', g.t], ['left', g.l], ['width', g.w], ['height', g.h]]) sk.style[n] = v + 'px'; node.appendChild(sk); r.timers.push(setTimeout(() => sk.classList.add('on'), G * 0.8 * Math.min(1, g.t / H))); }
    r.timers.push(setTimeout(() => { if (sk) sk.classList.remove('on'); g.b.classList.add('rv-in'); }, fill));
  });
  node.style.height = from + 'px'; void node.offsetHeight; node.style.transition = 'height ' + G + 'ms cubic-bezier(.45,.05,.25,1)'; node.style.height = H + 'px';
  return end;
}
function reveal(feed, nodes) {
  if (!canReveal()) { for (const n of nodes) n.classList.remove('rv-wait'); return; }
  const mark = () => { if (feed.isConnected) st.scroll = { ws: feed.dataset.ws, top: feed.scrollTop, bottom: feed.scrollHeight - feed.scrollTop - feed.clientHeight < 120 }; }; // 아래만 자라면 scroll 알림이 없다: 끝날 때 지금 자리를 다시 적어, 긴 답이 다음 그리기에 맨 아래로 튀지 않게 한다
  const r = st.rev = { nodes, timers: [], raf: 0, mark }; const k = Math.min(1, 6 / nodes.length); let i = 0;
  let follow = true; const off = () => { follow = false; }; feed.addEventListener('touchstart', off, { passive: true, once: true }); feed.addEventListener('wheel', off, { passive: true, once: true });
  const cut = parseFloat(getComputedStyle(feed).paddingTop) || 0;
  const step = () => { // 새 말풍선을 따라 내려가되 첫 말풍선이 위에 닿으면 멈춘다(긴 답은 첫 줄부터 읽게). 손을 대면 따라가지 않는다
    if (st.rev !== r) return;
    if (follow) feed.scrollTop = Math.min(feed.scrollHeight, Math.max(0, feed.scrollTop + nodes[0].getBoundingClientRect().top - feed.getBoundingClientRect().top - cut));
    r.raf = requestAnimationFrame(step);
  };
  const next = () => {
    if (st.rev !== r) return;
    if (i > 0) revealClean(nodes[i - 1]);
    if (i < nodes.length) { r.timers.push(setTimeout(next, unfold(r, nodes[i++], k) + 160 * k)); return; }
    revealStop(); const pend = st.revPend; st.revPend = false; if (pend) { if (composing) st.dirty = true; else render(); } // 한글 조합 중이면 다음 읽기 때 그린다
  };
  next(); step();
}
// 살아 있는 화면(맥 읽기 화면의 진행 체크리스트): 그 턴의 질문 바로 아래에 둔다
const LIVE_MARK = { ok: '✓', fail: '✕', skip: '–', run: '', wait: '○', unk: '?' };
function liveBox(host, snap) {
  const surfs = snap && Array.isArray(snap.surfaces) ? snap.surfaces.slice(0, 6) : [];
  for (const sf of surfs) {
    const box = el('div', 'a w live');
    if (sf.title) box.appendChild(el('div', 'sf-t', String(sf.title)));
    for (const p of (Array.isArray(sf.parts) ? sf.parts : []).slice(0, 12)) {
      if (p.t === 'steps') {
        if (p.title) box.appendChild(el('div', 'sf-st', String(p.title)));
        for (const it of (Array.isArray(p.items) ? p.items : []).slice(0, 30)) {
          const s = Object.prototype.hasOwnProperty.call(LIVE_MARK, it.state) ? it.state : 'wait';
          const row = el('div', 'lv-it st-' + s); row.appendChild(el('span', 'lv-mk', LIVE_MARK[s]));
          const tx = el('span', 'lv-tx'); tx.appendChild(el('span', '', String(it.label || ''))); if (typeof it.note === 'string' && it.note) tx.appendChild(el('small', '', it.note)); row.appendChild(tx);
          box.appendChild(row);
        }
      } else if (p.t === 'note' && p.text) box.appendChild(el('div', 'sf-note', String(p.text)));
    }
    if (box.childNodes.length) host.appendChild(box);
  }
}
// 시트를 끌어내려 닫는다(실기 2026-12-25). 시트 안의 글이 맨 위일 때 아래로 끌면 따라 내려오고, 90px 를 넘기거나 빠르게 튕기면 닫힌다. 닫기는 바깥을 누른 것과 같다
const pull = { on: false, end: null };
function pullable(sh, close) {
  let y0 = 0; let x0 = 0; let t0 = 0; let dy = 0; let on = null; // on: null 아직 모름, true 끄는 중, false 글을 굴리는 중
  const done = (shut) => {
    if (on !== true) { on = false; return; } on = false; pull.on = false; pull.end = null; const pend = press.pend;
    sh.style.transition = 'transform .2s'; sh.style.transform = shut ? 'translateY(100%)' : '';
    if (shut) setTimeout(close, calmQ.matches ? 0 : 160); else if (pend) render();
  };
  const canPull = (n) => { if (!(n instanceof Element) || n.closest('input,textarea')) return false; for (; n; n = n.parentElement) { if (n.scrollTop > 0) return false; if (n === sh) return true; } return true; }; // 안쪽에 굴린 글이 있으면 그것부터 올린다
  sh.addEventListener('touchstart', (e) => { if (on === true || e.touches.length !== 1) { done(false); return; } y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; t0 = Date.now(); dy = 0; on = canPull(e.target) ? null : false; }, { passive: true });
  sh.addEventListener('touchmove', (e) => {
    if (on === false) return; dy = e.touches[0].clientY - y0;
    if (on === null) { if (Math.abs(dy) < 6 && Math.abs(e.touches[0].clientX - x0) < 6) return; if (dy <= 0 || Math.abs(e.touches[0].clientX - x0) > dy) { on = false; return; } on = true; pull.on = true; pull.end = () => done(false); sh.style.transition = 'none'; }
    if (e.cancelable) e.preventDefault(); sh.style.transform = 'translateY(' + Math.max(0, dy) + 'px)';
  }, { passive: false });
  sh.addEventListener('touchend', () => done(dy > 90 || (dy > 30 && dy / Math.max(1, Date.now() - t0) > 0.5)), { passive: true });
  sh.addEventListener('touchcancel', () => done(false), { passive: true });
}
document.addEventListener('visibilitychange', () => { if (pull.end) pull.end(); }); // 끄는 도중 앱을 나가면 떼는 신호가 오지 않는다
// 화면 높이 진단(12-22 실기: 홈 화면 앱 바닥 띠). 설정 시트 맨 아래 작은 글로 보인다. 숫자만, 개인 정보 없음
function diagText() {
  const probe = (h) => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;left:0;top:0;width:1px;visibility:hidden;pointer-events:none;height:' + h; document.body.appendChild(d); const v = Math.round(d.getBoundingClientRect().height); d.remove(); return v; };
  const v = window.visualViewport; const r = $app.getBoundingClientRect();
  const sb = probe('env(safe-area-inset-bottom)'); const stp = probe('env(safe-area-inset-top)');
  const sa = (navigator.standalone === true || (matchMedia && matchMedia('(display-mode: standalone)').matches)) ? 'app' : 'web';
  return ['v' + BUILD + ' ' + sa, 'scr ' + screen.width + 'x' + screen.height + ' in ' + innerWidth + 'x' + innerHeight + ' doc ' + document.documentElement.clientHeight,
    'vv ' + (v ? Math.round(v.height) + '@' + Math.round(v.offsetTop) + ' s' + v.scale.toFixed(2) : '-') + ' app ' + Math.round(r.top) + '-' + Math.round(r.bottom),
    'dvh ' + probe('100dvh') + ' lvh ' + probe('100lvh') + ' svh ' + probe('100svh') + ' safe ' + stp + '/' + sb].join('\n');
}
function sheetBox(cls) {
  const sc = el('div', 'scrim'); sc.onclick = () => { st.sheet = null; render(); };
  const sh = el('div', 'sheet' + (cls ? ' ' + cls : '')); sh.appendChild(el('div', 'grab'));
  pullable(sh, () => sc.onclick()); $app.append(sc, sh); return sh;
}
// 「대화」 시트(R26): 이어지는 마루, 끝나지 않은 것, 한 단계 들어가는 「완료」·「지난 대화」, 맨 아래 「새 대화」
// 목록의 얼굴: 맥 띠와 같은 강아지. 일하는 중·답이 필요함은 얼굴 모서리의 점으로 알린다
function faceOf(w) {
  const f = el('span', 'fc'); const im = el('img'); im.src = '/dogs/face-' + breedOf(w.breed) + '.png'; im.alt = ''; im.draggable = false; f.appendChild(im);
  if (w.state === 'waiting' || w.state === 'busy') f.appendChild(el('i', 'st ' + (w.state === 'waiting' ? 'need' : 'run'))); return f;
}
function chatRow(w, sub) {
  const row = el('div', 'row' + (w.id === st.cur ? ' here' : '')); row.appendChild(faceOf(w));
  const t = el('button', 'tx'); t.append(el('b', '', w === lead() ? T('maru') : w.title), el('small', '', sub)); row.appendChild(t);
  t.onclick = () => { if (w.state === 'waiting') openAsk(w); else { st.sheet = null; goTalk(w.id); } };
  if (w.role && !st.off) {
    const m = el('button', 'mo'); m.setAttribute('aria-label', T('chMenu', { n: w === lead() ? T('maru') : w.title })); m.appendChild(svg([['path', { d: 'M5 12h.01M12 12h.01M19 12h.01' }]]));
    m.onclick = () => { st.convId = w.id; st.convUp = st.sheet; st.sheet = 'conv'; render(); }; row.appendChild(m);
  }
  return row;
}
const stateOf = (w) => (w.state === 'waiting' ? T('need') : w.state === 'busy' ? T('sWork') : T('idle'));
function renderChats() {
  const sh = sheetBox('tall chats'); sh.dataset.k = 'chats'; sh.appendChild(el('div', 'h1', T('chats')));
  const stOf = (w) => (w.pj ? w.pj + ' · ' : '') + stateOf(w); const here = (w, s) => (w.id === st.cur ? s + ' · ' + T('chHere') : s);
  const l = lead(); const done = inSpace().filter((w) => w !== l && w.done).length;
  if (!l) sh.appendChild(el('div', 'empty', T('noWork')));
  for (const g of B.chatTree(inSpace(), l)) { // 하위 대화는 맡긴 대화 바로 아래에 들여서
    sh.appendChild(chatRow(g.w, here(g.w, g.w === l && l.state !== 'waiting' && l.state !== 'busy' ? T('chMain') : stOf(g.w))));
    if (!g.kids.length) continue;
    const box = el('div', 'kids'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', T('chKids', { n: g.w === l ? T('maru') : g.w.title })); sh.appendChild(box);
    for (const k of g.kids) { const d = el('div', 'kid'); d.appendChild(chatRow(k, here(k, stOf(k)))); box.appendChild(d); }
  }
  if (l) {
    const nav = el('div', 'navs'); // 끝난 것은 한 단계 들어가서 본다
    for (const [k, t, n] of [['pjs', T('pjs'), (pjRows() || []).length], ['done', T('chDone'), done], ['past', T('chPast'), 0]]) {
      if (k === 'done' && !n) continue;
      const b = el('button', 'nav'); b.append(el('b', '', t), el('em', '', n ? String(n) : ''), svg([['path', { d: 'M9 5l7 7-7 7' }]])); b.onclick = () => { st.sheet = k; render(); if (k === 'past') loadPast(); if (k === 'pjs') loadPjs(); }; nav.appendChild(b);
    }
    sh.appendChild(nav);
    const f = el('div', 'foot'); const b = el('button', 'opt pri', st.chBusy ? T('chNewWait') : '+ ' + T('chNew')); b.disabled = st.off || !!st.chBusy; b.onclick = () => newChat(); f.appendChild(b); sh.appendChild(f);
  }
  sh.scrollTop = st.tops.chats || 0;
}
function subSheet(k, title, up) { // 한 단계 들어간 시트: 머리의 「‹」 가 앞 시트(up, 없으면 대화 목록)로 돌아간다
  const sh = sheetBox('tall sub'); sh.dataset.k = k; const h = el('div', 'subh'); const b = el('button', 'bk'); b.setAttribute('aria-label', T(up ? 'pjBack' : 'chBack')); b.appendChild(svg([['path', { d: 'M15 5l-7 7 7 7' }]])); b.onclick = () => { st.sheet = up || 'chats'; render(); };
  h.append(b, el('div', 'h1', title)); sh.appendChild(h); return sh;
}
// 완료: 맥의 띠 아래 「완료」와 같은 묶음(프로젝트, 없으면 폴더). 가장 최근 묶음만 펼쳐 둔다
const DONE_SHOW = 5;
function renderDone() {
  const sh = subSheet('done', T('chDone')); const l = lead(); const m = new Map();
  for (const w of inSpace().filter((x) => x.done && x !== l).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0))) { if (!m.has(w.grp)) m.set(w.grp, []); m.get(w.grp).push(w); }
  if (!m.size) sh.appendChild(el('div', 'empty', T('chNoDone')));
  [...m].forEach(([g, ws], i) => {
    if (i === 0 && !st.dgOpen.size) st.dgOpen.set(g, true); // 들어왔을 때 펼친 묶음을 적어 둔다: 다른 묶음에 새로 끝난 일이 생겨도 읽던 것이 접히지 않는다
    const on = st.dgOpen.get(g) === true; const h = el('button', 'dg' + (on ? ' on' : '')); h.setAttribute('aria-expanded', String(on));
    h.append(svg([['path', { d: 'M9 5l7 7-7 7' }]]), el('b', '', g || T('chEtc')), el('em', '', String(ws.length))); h.onclick = () => { st.dgOpen.set(g, !on); render(); }; sh.appendChild(h);
    if (!on) return; const all = st.dgAll.has(g);
    for (const w of all ? ws : ws.slice(0, DONE_SHOW)) sh.appendChild(chatRow(w, dayOf(w.doneAt) + (w.id === st.cur ? ' · ' + T('chHere') : '')));
    if (!all && ws.length > DONE_SHOW) { const b = el('button', 'pmore', T('chMoreN', { n: ws.length - DONE_SHOW })); b.onclick = () => { st.dgAll.add(g); render(); }; sh.appendChild(b); }
  });
  sh.scrollTop = st.tops.done || 0;
}
function renderPast() {
  const sh = subSheet('past', T('chPast')); const ps = st.past && st.past.sp === st.space ? st.past.rows : null;
  if (st.pastErr) { const b = el('button', 'pmore', T('chPastFail')); b.onclick = () => { st.pastErr = false; render(); loadPast(); }; sh.appendChild(b); }
  if (ps ? !ps.length : !st.pastErr) sh.appendChild(el('div', 'empty', T(ps ? 'chNoPast' : 'loading')));
  for (const p of ps || []) { const row = el('div', 'row'); row.appendChild(el('i', 'st done')); const t = el('button', 'tx'); t.disabled = st.off; t.append(el('b', '', p.title), el('small', '', dayOf(p.at))); t.onclick = () => openPast(p.sid); row.appendChild(t); sh.appendChild(row); }
  sh.scrollTop = st.tops.past || 0;
}
// 프로젝트 목록 → 하나(설명·대화·새 대화) / 만들기(이름·설명)
function footBtn(sh, label, wait, fn) { const f = el('div', 'foot'); const b = el('button', 'opt pri', st.chBusy ? wait : '+ ' + label); b.disabled = st.off || !!st.chBusy; b.onclick = fn; f.appendChild(b); sh.appendChild(f); }
function pjFace() { const f = el('span', 'fc pjf'); f.appendChild(svg([['path', { d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' }]])); return f; }
function renderPjs() {
  const sh = subSheet('pjs', T('pjs')); const ps = pjRows();
  if (st.pjErr) { const b = el('button', 'pmore', T('pjFail')); b.onclick = () => { st.pjErr = false; render(); loadPjs(); }; sh.appendChild(b); }
  if (ps ? !ps.length : !st.pjErr) sh.appendChild(el('div', 'empty', T(ps ? 'pjNone' : 'loading')));
  for (const p of ps || []) {
    const row = el('div', 'row'); const f = pjFace(); if (p.wait || p.busy) f.appendChild(el('i', 'st ' + (p.wait ? 'need' : 'run'))); const t = el('button', 'tx');
    t.append(el('b', '', p.name), el('small', '', p.wait ? T('need') : p.busy ? T('sWork') : p.desc || dayOf(p.at))); t.onclick = () => openPj(p.key); row.append(f, t); sh.appendChild(row);
  }
  footBtn(sh, T('pjNew'), T('pjMaking'), () => { st.pjWhy = ''; st.sheet = 'pjnew'; render(); });
  sh.scrollTop = st.tops.pjs || 0;
}
function renderPj() {
  const m = st.pj; if (!m || m.sp !== st.space) { st.sheet = 'pjs'; renderPjs(); return; }
  const sh = subSheet('pj', m.name, 'pjs'); if (m.desc) sh.appendChild(el('div', 'pjd', m.desc));
  if (m.err) { const b = el('button', 'pmore', T('chPastFail')); b.onclick = () => { m.err = false; render(); loadPj(); }; sh.appendChild(b); }
  if (m.chats ? !m.chats.length : !m.err) sh.appendChild(el('div', 'empty', T(m.chats ? 'pjEmpty' : 'loading')));
  for (const c of m.chats || []) {
    const w = c.id ? st.list.find((x) => x.id === c.id) : null; if (w && w.role && !w.done) { sh.appendChild(chatRow(w, stateOf(w) + (w.id === st.cur ? ' · ' + T('chHere') : ''))); continue; } const row = el('div', 'row' + (w && w.id === st.cur ? ' here' : '')); row.appendChild(w ? faceOf(w) : el('i', 'st done'));
    const t = el('button', 'tx'); t.disabled = st.off; t.append(el('b', '', w ? w.title : c.title), el('small', '', w ? stateOf(w) + (w.id === st.cur ? ' · ' + T('chHere') : '') : dayOf(c.at))); t.onclick = () => openPjChat(c); row.appendChild(t); sh.appendChild(row);
  }
  footBtn(sh, T('chNew'), T('chNewWait'), () => newChat(m.key));
  sh.scrollTop = st.tops.pj || 0;
}
function renderPjNew() {
  const sh = subSheet('pjnew', T('pjNew'), 'pjs'); const f = el('form', 'pjform');
  const mk = (k, v, max, set) => { const i = el('input', 'name-in'); i.type = 'text'; i.maxLength = max; i.value = v || ''; i.setAttribute('aria-label', T(k)); i.oninput = () => { set(i.value); if (st.pjWhy) st.pjWhy = ''; pjForm(); }; const l = el('label', '', T(k)); l.appendChild(i); f.appendChild(l); return i; };
  const n = mk('pjName', pjDraft().n, 60, (v) => { pjDraft().n = v; }); n.enterKeyHint = 'next'; const d = mk('pjDesc', pjDraft().d, 80, (v) => { pjDraft().d = v; }); d.enterKeyHint = 'done';
  n.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!e.isComposing) d.focus(); } };
  const why = el('div', 'pjwhy'); why.setAttribute('role', 'alert'); const b = el('button', 'opt pri'); b.type = 'submit'; f.onsubmit = (e) => { e.preventDefault(); makePj(); };
  f.append(why, b, el('div', 'note', T('pjNote'))); sh.appendChild(f); pjForm(); n.focus();
}
function pjForm() { const f = document.querySelector('.pjform'); if (!f) return; const b = f.querySelector('.opt'); b.textContent = T(st.chBusy ? 'pjMaking' : 'pjMake'); b.disabled = st.off || !!st.chBusy || !pjDraft().n.trim(); for (const i of f.querySelectorAll('input')) i.readOnly = !!st.chBusy; f.querySelector('.pjwhy').textContent = st.pjWhy || ''; } // 쓰는 동안은 시트를 다시 그리지 않고 단추와 까닭만 바꾼다
// ⋯ 시트: 다른 대화는 이름 바꾸기·닫기, 이어지는 마루는 비우기만
function renderConv() {
  const w = st.list.find((x) => x.id === st.convId); if (!w || !w.role) { st.sheet = convUp(); return; }
  const sh = sheetBox('conv'); sh.previousSibling.onclick = () => { st.sheet = convUp(); render(); };
  const main = w.role === 'lead'; sh.appendChild(el('h2', '', w === lead() ? T('maru') : w.title));
  if (st.sheet === 'name') {
    const i = el('input', 'name-in'); i.type = 'text'; i.maxLength = 60; i.value = st.nameV; i.setAttribute('aria-label', T('chName')); i.enterKeyHint = 'done';
    const b = el('button', 'opt pri', T('chSave')); b.disabled = !st.nameV.trim(); i.oninput = () => { st.nameV = i.value; b.disabled = !i.value.trim(); }; i.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) renameChat(w); };
    b.onclick = () => renameChat(w); sh.append(i, b); i.focus(); return;
  }
  if (main) { const b = el('button', 'opt', T('chClear')); b.onclick = () => clearChat(w); sh.append(b, el('div', 'note', T('chClearNote'))); return; }
  const r = el('button', 'opt', T('chRename')); r.onclick = () => { st.nameV = w.title; st.sheet = 'name'; render(); };
  const c = el('button', 'opt', T('chClose')); c.onclick = () => closeChat(w); sh.append(r, c, el('div', 'note', T(w.pjk ? 'pjCloseNote' : 'chCloseNote')));
}
// ---- 연결 카드(connect-card R9): 대화 속에 그린다. claude.ai 연결은 이 폰의 브라우저로 끝내고, 맥 권한은 맥에서 누르게 알린다 ----
const CN = globalThis.MaruLibParts; const CN_URL = 'https://claude.ai/customize/connectors';
const connIc = (k) => svg((CN.CONN_ICON[k] || CN.CONN_ICON.connector).map((d) => ['path', { d }]));
const cnLogos = new Map(); // 카드 id -> data URL | ''
function connTile(w, c, name) { // 서비스는 로고, 못 받으면 첫 글자. 맥 권한은 선 그림
  const b = el('div', 'cn-tile'); b.setAttribute('aria-hidden', 'true'); const plain = () => { if (c.k === 'connector') b.replaceChildren(el('span', '', [...name][0] || '')); else b.replaceChildren(connIc(c.k)); };
  plain(); if (!c.logo) return b;
  if (!cnLogos.has(c.id)) { if (cnLogos.size > 30) cnLogos.clear(); cnLogos.set(c.id, ''); call('mobile:conn-logo', w.id, c.id).then((u) => { if (u) { cnLogos.set(c.id, u); st.dirty = true; render(); } }, () => setTimeout(() => cnLogos.delete(c.id), 5000)); } // 연결이 끊겨 못 받은 것은 잠시 뒤 다시 받는다
  const u = cnLogos.get(c.id); if (u) { const m = el('img'); m.alt = ''; m.onerror = plain; m.src = u; b.replaceChildren(m); }
  return b;
}
function connCard(w) {
  const c = w.conn; const t = CN.connText(c, LANG, true); const g = el('div', 'g');
  const box = el('div', 'conn' + (c.step === 'ask' || c.step === 'no' ? ' wait' : '')); box.setAttribute('role', 'group'); box.setAttribute('aria-label', t.name);
  const btn = (b, pri) => { const x = el('button', 'cbtn' + (pri ? ' pri' : ''), b.label); x.disabled = !!st.cnBusy; x.onclick = () => connDo(w.id, c, b.act); return x; };
  const top = el('div', 'cn-top'); const x = el('div', 'cn-x'); x.append(el('div', 'cn-t', t.name), el('div', 'cn-d', t.desc)); top.append(connTile(w, c, t.name), x);
  if (t.mark) { const m = el('div', 'cn-ok' + (t.mark === 'spin' ? ' run' : '')); m.setAttribute('aria-hidden', 'true'); m.appendChild(t.mark === 'spin' ? el('i', 'cn-spin') : svg(CN.CONN_CHECK.map((d) => ['path', { d }]))); top.appendChild(m); }
  if (t.side) top.appendChild(btn(t.side, false)); box.appendChild(top);
  if (t.pri || t.sec) { const b = el('div', 'cn-b'); if (t.sec) b.appendChild(btn(t.sec, false)); if (t.pri) b.appendChild(btn(t.pri, true)); box.appendChild(b); }
  g.appendChild(box); return g;
}
async function connDo(id, c, a) {
  if (st.cnBusy) return;
  if (c.web && (a === 'go' || a === 'open')) window.open(CN_URL, '_blank', 'noopener'); // 누른 그 순간에 열어야 폰 브라우저가 막지 않는다
  st.cnBusy = true; render(); const r = await act('mobile:conn-act', id, c.id, a); st.cnBusy = false;
  if (!r.ok && !['stale', 'busy', 'stuck'].includes(r.reason)) toast(T('cnFail')); st.dirty = true; await refresh(); render();
}
async function loadConn() { const id = st.cur; st.cn = null; render(); const r = id ? await act('mobile:conn-rows', id) : { ok: false }; if (st.sheet === 'conn') { st.cn = r; render(); } }
function renderConn() {
  const sh = subSheet('conn', T('cnList'), 'me'); const v = st.cn;
  if (!v) { sh.appendChild(el('div', 'note', T('cnLoad'))); return; }
  if (!v.ok) { sh.appendChild(el('div', 'note', T('cnErr'))); return; }
  const row = (k, name, right) => { const r = el('div', 'cn-row'); const i = el('span', 'cn-i'); i.appendChild(connIc(k)); r.append(i, el('b', '', name), right); sh.appendChild(r); };
  const word = (s) => el('span', 'cn-s' + (s === 'on' ? ' on' : ''), T(s === 'on' ? 'cnOn' : s === 'unknown' ? 'cnUnk' : 'cnOnMac'));
  sh.appendChild(el('div', 'cn-h', T('cnMac')));
  for (const x of v.mac) row(x.k, x.k === 'automation' ? T('cnApps') : CN.connText({ k: x.k, step: 'ask' }, LANG, false).name, word(x.k === 'automation' ? 'off' : x.state));
  sh.appendChild(el('div', 'cn-h', T('cnSvc'))); if (!v.svcOk) sh.appendChild(el('div', 'note', T('cnErr')));
  for (const x of v.svc) { let r = word(x.state); if (x.state === 'off' && x.web) { r = el('button', 'b', T('cnLink')); r.onclick = () => window.open(CN_URL, '_blank', 'noopener'); } row('connector', x.label, r); }
  sh.appendChild(el('div', 'note', T('cnNote')));
}
function renderSheet() {
  if (st.sheet === 'conn') return renderConn();
  if (st.sheet === 'done') renderDone();
  else if (st.sheet === 'past') renderPast();
  else if (st.sheet === 'pjs') renderPjs();
  else if (st.sheet === 'pj') renderPj();
  else if (st.sheet === 'pjnew') renderPjNew();
  else if (st.sheet === 'chats' || st.sheet === 'conv' || st.sheet === 'name') {
    if (st.sheet !== 'chats' && convUp() === 'pj') renderPj(); else renderChats(); if (st.sheet !== 'chats') renderConv();
  } else if (st.sheet === 'ask') {
    const sh = sheetBox(); const w = st.list.find((x) => x.id === st.cur);
    if (w) sh.appendChild(el('span', 'chip', w.title));
    const p = st.perm;
    if (!p) { sh.appendChild(el('h2', '', st.permTry >= 5 ? T('askMac') : T('reading'))); sh.appendChild(el('div', 'note', T('readingNote'))); return; }
    const rs = p.kind === 'resume'; sh.appendChild(el('h2', '', rs ? T('rsQ') : p.q || p.title || T('allow')));
    const body = [p.title].concat(Array.isArray(p.desc) ? p.desc : [], Array.isArray(p.body) ? p.body : []).filter(Boolean).join('\n');
    if (body) { // 긴 명령은 잘렸다는 것을 알리고 모두 볼 수 있게 한다(읽지 않고 허락하지 않게)
      const pb = el('div', 'pbody' + (st.permAll === p.sig ? ' all' : ''), body); sh.appendChild(pb);
      const mo = el('button', 'pmore', T(st.permAll === p.sig ? 'lessTx' : 'more')); mo.onclick = () => { st.permAll = st.permAll === p.sig ? '' : p.sig; render(); };
      sh.appendChild(mo); mo.hidden = st.permAll !== p.sig && pb.scrollHeight <= pb.clientHeight + 1;
    }
    (p.opts || []).forEach((o, i) => {
      const b = el('button', 'opt pick', rs ? T(o.kind === 'sum' ? 'rsSum' : 'rsFull') : (o.lines || []).join(' ').replace(/^\s*\d+\.\s*/, ''));
      b.onclick = () => pick(i); sh.appendChild(b);
    });
    sh.appendChild(el('div', 'note', T(rs ? 'rsNote' : 'pickNote')));
  } else if (st.sheet === 'me') {
    const sh = sheetBox('me');
    sh.appendChild(el('div', 'h1', T('settings')));
    sh.appendChild(el('div', 'sub', st.off ? T('macOff') : T('macOn')));
    setTimeout(() => { const d = sh.querySelector('.diag'); if (d) d.textContent = diagText(); }, 0);
    const out = el('button', 'opt neg', T('unpair')); out.onclick = async () => { if (!confirm(T('unpairQ'))) return; try { await call('mobile:forget-me'); } catch { /* 맥이 꺼져 있으면 폰에서만 지운다 */ } forget(); };
    const seg = el('div', 'seg'); seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', T('theme'));
    for (const [v, k] of [['', 'thSys'], ['dark', 'thDark'], ['light', 'thLight']]) { const b = el('button', st.theme === v ? 'on' : '', T(k)); b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(st.theme === v)); b.onclick = () => { st.theme = v; if (v) localStorage.setItem('maru.mobile.theme', v); else localStorage.removeItem('maru.mobile.theme'); applyTheme(); render(); }; seg.appendChild(b); }
    sh.appendChild(seg);
    renderNoti(sh);
    const gb = el('button', 'opt', T(greetOn() ? 'grOff' : 'grOn')); gb.onclick = () => { if (greetOn()) { localStorage.setItem(GR_OFF, '1'); st.greets.clear(); } else localStorage.removeItem(GR_OFF); render(); }; sh.appendChild(gb);
    const cb = el('button', 'opt', T('cnList')); cb.disabled = st.off; cb.onclick = () => { st.sheet = 'conn'; loadConn(); }; sh.appendChild(cb);
    sh.appendChild(out);
    sh.appendChild(el('div', 'diag'));
  }
}
// ---- 알림(웹 푸시, 1c). iOS 는 홈 화면에 추가한 앱에서만, 사용자가 단추를 눌렀을 때만 허락을 묻는다 ----
const standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
const pushable = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function renderNoti(sh) {
  const note = el('div', 'note');
  if (!pushable()) { note.textContent = /iPhone|iPad/.test(navigator.userAgent) && !standalone() ? T('notiInstall') : T('notiNone'); sh.appendChild(note); return; }
  if (Notification.permission === 'denied') { note.textContent = T('notiDenied'); sh.appendChild(note); return; }
  const b = el('button', 'opt', st.pushOn ? T('notiOff') : T('notiOn'));
  b.onclick = async () => { b.disabled = true; try { if (st.pushOn) await pushOff(); else await pushOn(); } finally { render(); } };
  sh.appendChild(b);
  if (st.pushOn) { note.textContent = T('notiOnNow'); sh.appendChild(note); }
}
const keyBytes = (s) => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
async function pushOn() {
  try {
    if ((await Notification.requestPermission()) !== 'granted') { toast(T('notiDenied')); return; }
    const reg = await swReady();
    const k = await call('mobile:push-key');
    let sub = await reg.pushManager.getSubscription();
    if (sub) await sub.unsubscribe();
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(k) });
    st.pushOn = (await call('mobile:push-sub', sub.toJSON())) === true;
    if (!st.pushOn) throw new Error('sub');
  } catch { toast(T('notiFail')); }
}
async function pushOff() {
  try { const reg = await swReady(); const sub = await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch { /* 이미 없음 */ }
  try { await call('mobile:push-sub', null); } catch { /* 맥이 쉬는 중: 다음에 맥이 끝난 구독을 지운다 */ }
  st.pushOn = false;
}
async function pushState() {
  if (!pushable() || Notification.permission !== 'granted') return;
  // 맥이 끝난 구독을 지웠을 수 있으니, 이 폰의 구독을 열 때마다 다시 적는다
  try { const reg = await swReady(); const sub = await reg.pushManager.getSubscription(); st.pushOn = !!sub && (await call('mobile:push-sub', sub.toJSON())) === true; } catch { st.pushOn = false; }
}
// 서비스 워커 등록이 실패하면 ready 가 끝나지 않는다: 8초 뒤에는 포기한다
function swReady() { return Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error('sw')), 8000))]); }
// 알림을 눌러 열면 그 작업으로 간다(#w=작업 id)
function goHash() {
  const m = /^#w=([A-Za-z0-9_-]{1,64})$/.exec(location.hash); if (!m || !st.key) return;
  const w = st.list.find((x) => x.id === m[1]); if (w) st.space = spaceOf(w);
  history.replaceState(null, '', '/'); goTalk(m[1]);
}
// 짝짓기 화면: 맥의 QR 로 연 주소(#p=코드)를 쓴다. 맥에서 「연결」을 누를 때까지 기다린다
function renderPair(state) {
  const box = el('div', 'pair'); const big = el('div', 'big'); stage.s = 'idle'; big.appendChild(stage.d3.ok ? stage.cv : dog('sit0', 3)); requestAnimationFrame(stageLoop); box.appendChild(big);
  const code = (/^#p=([A-Za-z0-9_-]{22,64})$/.exec(location.hash) || [])[1];
  if (state === 'wait' || state === 'far') { box.appendChild(el('h1', '', T('pairing'))); box.appendChild(el('p', '', T(state === 'far' ? 'pairFar' : 'pairingP'))); const d = el('div', 'dots'); d.append(el('i'), el('i'), el('i')); box.appendChild(d); const b = el('button', 'b', T('orCode')); b.style.marginTop = '24px'; b.onclick = () => { pairStop(); renderPair(); }; box.appendChild(b); }
  else if (state === 'fail') { box.appendChild(el('h1', '', T('pairFail'))); box.appendChild(el('p', '', T('pairFailP'))); const b = el('button', 'b', T('orCode')); b.style.marginTop = '20px'; b.onclick = () => { history.replaceState(null, '', '/'); renderPair(); }; box.appendChild(b); }
  else if (code) { box.appendChild(el('h1', '', T('pairQ'))); const b = el('button', 'b pri', T('pairGo')); b.style.marginTop = '24px'; b.onclick = () => doPair(code); box.appendChild(b); }
  else {
    box.appendChild(el('h1', '', T('pairNeed')));
    const inApp = standalone();
    box.appendChild(el('p', '', inApp ? T('pairCodeP') : T('pairNeedP')));
    // 코드로 연결: 홈 화면 앱(사파리와 저장소가 따로)이나 카메라를 못 쓸 때
    const f = el('form', 'codef'); const inp = el('input'); inp.placeholder = T('codePh'); inp.autocomplete = 'one-time-code'; inp.autocapitalize = 'characters'; inp.spellcheck = false; inp.maxLength = 9; inp.setAttribute('aria-label', T('codePh'));
    const go = el('button', 'b pri', inApp ? T('pairGo') : T('orCode')); go.type = 'submit';
    f.onsubmit = (e) => { e.preventDefault(); const v = inp.value.toUpperCase().replace(/[\s-]/g, ''); if (/^[A-HJKMNP-Z2-9]{8}$/.test(v)) doPair(v); else toast(T('badCode')); };
    f.append(inp, go); box.appendChild(f);
  }
  box.querySelector('p') && (box.querySelector('p').style.whiteSpace = 'pre-line');
  $app.textContent = ''; $app.className = 'app'; $app.appendChild(box);
}
// 맥에서 「연결」을 누를 때까지 같은 요청을 되풀이해 묻는다. 요청이 끊기거나 화면이 꺼져도 다음 물음에서 열쇠를 받고, 앱을 다시 열어도 이어 묻는다
function pairSaved() { try { const p = JSON.parse(localStorage.getItem(TICKET) || 'null'); return p && typeof p.ticket === 'string' && typeof p.code === 'string' && Date.now() - p.at < PAIR_WAIT_MS ? p : null; } catch { return null; } }
// 기다리기를 그만둔다. 맥에도 알려 뒤늦게 「연결」을 눌러도 이 폰이 등록되지 않게 한다(못 알리면 맥이 10분 뒤 스스로 거절한다)
function pairStop() {
  const p = pairRun || pairSaved(); pairRun = null; localStorage.removeItem(TICKET);
  if (p) fetch('/api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticket: p.ticket, cancel: true }) }).catch(() => { /* 맥에 닿지 않음 */ });
}
function doPair(code) {
  pairStop();
  const b = crypto.getRandomValues(new Uint8Array(32));
  const p = { code, ticket: btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), at: Date.now() };
  try { localStorage.setItem(TICKET, JSON.stringify(p)); } catch { /* 저장 공간이 없으면 이번에만 */ }
  history.replaceState(null, '', '/');
  return pairWait(p);
}
async function pairWait(p) {
  pairRun = p; renderPair('wait'); let far = 0;
  const name = /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android' : 'phone';
  let key = '';
  while (!key && pairRun === p && Date.now() - p.at < PAIR_WAIT_MS) {
    const ac = new AbortController(); const cut = setTimeout(() => ac.abort(), 10000); let j = null;
    try { const r = await fetch('/api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: p.code, ticket: p.ticket, name }), signal: ac.signal }); j = await r.json(); } catch { /* 끊김: 다시 묻는다 */ }
    clearTimeout(cut);
    if (pairRun !== p) return; // 그 사이 그만뒀다
    const was = far >= 2; far = j ? 0 : far + 1; if (was !== (far >= 2)) renderPair(far >= 2 ? 'far' : 'wait');
    if (j && j.ok === true && typeof j.key === 'string' && j.key) key = j.key;
    else if (j && j.ok === false && j.reason) break; // 맥이 거절했다(취소·틀린 코드·꽉 참)
    else await new Promise((r) => setTimeout(r, 1500));
  }
  if (pairRun !== p) return;
  if (!key) { pairStop(); renderPair('fail'); return; }
  pairRun = null; localStorage.removeItem(TICKET);
  localStorage.setItem(KEY, key); st.key = key;
  start();
}
function start() { if (!/^#w=/.test(location.hash)) opened(); render(); refresh().finally(goHash); stream(); pushState(); }
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => { /* 껍데기 담기 실패: 그냥 웹으로 쓴다 */ });
  navigator.serviceWorker.addEventListener('message', (e) => { const ws = e.data && typeof e.data.go === 'string' ? e.data.go : ''; if (ws && st.key && /^[A-Za-z0-9_-]{1,64}$/.test(ws)) { const w = st.list.find((x) => x.id === ws); if (w) st.space = spaceOf(w); st.sheet = null; st.open = null; st.goMs = Date.now(); goTalk(ws); } }); // 알림으로 들어왔으면 그 일이 먼저다(이 말이 「다시 보기」보다 먼저 올 수 있어 때를 적어 둔다)
}
applyTheme(); fitViewport(); pollLater();
const pairing = pairSaved();
if (st.key) start(); else if (pairing && !/^#p=/.test(location.hash)) pairWait(pairing); else renderPair();
})();
