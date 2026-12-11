export type Lang = "en" | "ko";

const en = {
  ui: {
    readView: "Read view", remote: "Remote", newWs: "New workspace", past: "Past conversations", mem: "42 memories", lv: "LV 1",
    chips: { status: "STATUS", inbox: "Inbox", tasks: "Today's tasks", files: "Files made", projects: "Projects", calendar: "Calendar", squads: "Squads", skills: "Skills learned" },
    tasksW: "Today's tasks", projectsW: "Projects", statusW: "STATUS",
    task1: "Draft the weekly plan", task2: "Reply to the club note", tag: "personal",
    proj1: "Garden notes", proj2: "Trip planning",
    placeholder: "Write a message. Press Enter to send.", send: "Send", stop: "Stop",
    wsMain: "root", wsChild: "Research desk",
    working: "Working", workingTime: (s: number) => `${Math.floor(s / 60)}m ${s % 60}s`,
  },
  start: {
    title: "What should I take on?",
    sub: "Hand it over in plain words. Maru splits it up and tells you here when it is done.",
    examples: ["Introduce yourself (first meeting)", "Sort out my schedule and to-dos for today", "Sort my Downloads folder by type", "Research this topic and sum it up on one page"],
    icons: ["🐾", "📅", "📂", "🔎"],
    hint: "Press an example to hand it over right away",
    cap: "Hand it over in plain words.", mark: "plain words",
  },
  delegate: {
    user: "Research this topic and sum it up on one page",
    ack: "Got it. A research session will gather the sources while I put the page together here.",
    cardTitle: "Open a session?", cardWs: "Research desk", brief: "Brief",
    brief1: "Collect five sources on the topic.", brief2: "Draft a one-page summary.", brief3: "Report back to Maru.",
    cancel: "Cancel", open: "Open", opened: "Session opened",
    after: "Opened. I'll bring the report back here.",
    cap: "Nothing starts until you say so.", mark: "until you say so",
  },
  live: {
    h1: "Home composting, on one page",
    m: [["Sources read", "5"], ["Key points", "4"], ["Open questions", "1"]],
    th: ["Option", "Effort", "Fit"], rows: [["Backyard bin", "Low", "Good"], ["Countertop pail", "Low", "Fair"], ["Worm box", "Medium", "Good"]],
    checkTitle: "Checked", checks: ["Sources gathered", "Key points drafted", "Draft read through", "One-pager saved"],
    cap: "Watch the answer take shape.", mark: "take shape",
  },
  file: {
    reply: "Done. The one-pager is saved as a file you can open right here.",
    file: "home-composting.md", size: "1.2 KB",
    btns: ["List", "Open in default app", "Show in Finder"], close: "Close",
    h1: "Home composting, on one page", p: "Three ways to start, ranked by how little setup they need.",
    h2: "Options", li: ["Backyard bin: low effort, good fit", "Countertop pail: low effort, fair fit", "Worm box: medium effort, good fit"],
    q: "Open question: local drop-off rules.",
    cap: "The result opens right beside the chat.", mark: "right beside the chat",
  },
  memory: {
    day: "Next morning",
    user: "What did we decide last time?",
    reply: "You chose to keep it to one page, with open questions at the end. Still open: the local drop-off rules.",
    chip: "Remembered · decision · yesterday",
    cap: "It remembers, so you don't repeat yourself.", mark: "remembers",
  },
  close: {
    line1: "Many agents.", line2: "One conversation.", mark: "One conversation.",
    sub: "No terminal know-how needed.", note: "Runs on your Claude subscription · Open source · macOS",
    cmd: "curl -fsSL https://jamm0316.github.io/maru/install.sh | bash",
  },
};

const ko: typeof en = {
  ui: {
    readView: "읽기 화면", remote: "원격", newWs: "새 작업 공간", past: "지난 대화", mem: "기억 42개", lv: "LV 1",
    chips: { status: "STATUS", inbox: "알림과 승인함", tasks: "오늘 할 일", files: "만든 파일", projects: "프로젝트", calendar: "달력", squads: "스쿼드", skills: "획득한 스킬" },
    tasksW: "오늘 할 일", projectsW: "프로젝트", statusW: "STATUS",
    task1: "주간 계획 초안 쓰기", task2: "동호회 공지에 답하기", tag: "개인",
    proj1: "텃밭 기록", proj2: "여행 계획",
    placeholder: "마루에게 보낼 글을 쓰세요. Enter로 보냅니다.", send: "보내기", stop: "멈추기",
    wsMain: "root", wsChild: "조사 데스크",
    working: "일하는 중", workingTime: (s: number) => `${Math.floor(s / 60)}분 ${s % 60}초`,
  },
  start: {
    title: "무엇을 맡길까요?",
    sub: "말하듯 맡기세요. 마루가 나눠 맡기고, 끝나면 여기서 알려 드립니다.",
    examples: ["나를 소개하기(첫 만남)", "오늘 일정과 할 일을 정리해 줘", "다운로드 폴더를 종류별로 정리해 줘", "이 주제를 조사해서 한 장으로 요약해 줘"],
    icons: ["🐾", "📅", "📂", "🔎"],
    hint: "예시를 누르면 바로 맡겨집니다",
    cap: "말하듯 맡기면 됩니다.", mark: "말하듯",
  },
  delegate: {
    user: "이 주제를 조사해서 한 장으로 요약해 줘",
    ack: "알겠습니다. 조사 세션이 자료를 모으는 동안 저는 여기서 한 장을 짜 두겠습니다.",
    cardTitle: "세션을 열까요?", cardWs: "조사 데스크", brief: "브리핑",
    brief1: "주제 관련 자료 다섯 건을 모은다.", brief2: "한 장짜리 요약 초안을 쓴다.", brief3: "마루에게 보고한다.",
    cancel: "취소", open: "열기", opened: "세션을 열었습니다",
    after: "열었습니다. 보고는 여기로 가져오겠습니다.",
    cap: "허락하기 전에는 아무것도 시작하지 않습니다.", mark: "허락하기 전에는",
  },
  live: {
    h1: "집에서 하는 퇴비 만들기, 한 장 요약",
    m: [["읽은 자료", "5"], ["핵심 요점", "4"], ["남은 질문", "1"]],
    th: ["방식", "수고", "적합도"], rows: [["마당 퇴비통", "낮음", "좋음"], ["주방 퇴비통", "낮음", "보통"], ["지렁이 상자", "중간", "좋음"]],
    checkTitle: "점검", checks: ["자료 모으기", "핵심 요점 쓰기", "초안 읽어 보기", "한 장 요약 저장"],
    cap: "답이 짜이는 모습을 지켜보세요.", mark: "짜이는 모습",
  },
  file: {
    reply: "끝났습니다. 한 장 요약을 파일로 저장해 두었고, 여기서 바로 열 수 있습니다.",
    file: "퇴비-요약.md", size: "1.2KB",
    btns: ["목록", "기본 앱으로 열기", "Finder에서 보기"], close: "닫기",
    h1: "집에서 하는 퇴비 만들기, 한 장 요약", p: "준비가 적게 드는 순서로 시작 방법 세 가지를 골랐습니다.",
    h2: "방식", li: ["마당 퇴비통: 수고 낮음, 적합도 좋음", "주방 퇴비통: 수고 낮음, 적합도 보통", "지렁이 상자: 수고 중간, 적합도 좋음"],
    q: "남은 질문: 지역 수거 규칙.",
    cap: "결과물이 대화 옆에 바로 열립니다.", mark: "대화 옆",
  },
  memory: {
    day: "다음 날 아침",
    user: "지난번 결정이 뭐였지?",
    reply: "한 장으로 줄이고, 남은 질문은 끝에 모으기로 하셨습니다. 아직 열려 있는 건 지역 수거 규칙입니다.",
    chip: "기억 · 결정 · 어제",
    cap: "기억하니까 다시 설명하지 않아도 됩니다.", mark: "기억하니까",
  },
  close: {
    line1: "에이전트는 여럿,", line2: "대화는 하나.", mark: "대화는 하나.",
    sub: "터미널은 몰라도 됩니다.", note: "Claude 구독으로 동작 · 오픈소스 · macOS",
    cmd: "curl -fsSL https://jamm0316.github.io/maru/install.sh | bash",
  },
};

export const COPY = { en, ko };
export type Copy = typeof en;
export const ALL_KO = JSON.stringify(ko) + "가나다라마바사아자차카타파하";
