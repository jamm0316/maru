# Changelog

All notable changes to Maru are in this file.

The format follows [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/). Maru follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed
- On the phone, the first message to a chat that was resting now goes with one tap. Maru waits for the chat to open and then sends it. Before, you had to tap Send two or three times.

## [1.11.3] - 2026-12-30

### Changed
- Phone notifications now read like messages: the chat name on top, then the start of the answer. Before, they only said that a task was done.
- The dot wave no longer plays after you send a message. A short status line shows that Maru is working, and the answer appears right away.
- Connection cards have one look for permissions and services, on the Mac and the phone: logo, name, Connect, and Not now. When the connection is done, the same card shows a check mark.
- Maru can now show a connection card for more services, such as Supabase, Vercel, Figma, and Stripe.

### Fixed
- On the phone, the Connections sheet shows the Connect button again for services you connect on claude.ai.
- A connection card that you dismissed or finished no longer comes back when you reopen the app.

## [1.11.2] - 2026-12-30

### Added
- When Maru is blocked by a missing permission or service, a card appears in the chat so you can connect it there: Calendar, Reminders, controlling other apps, Accessibility, Screen Recording, and services such as Gmail. On the phone you can finish claude.ai services; Mac permissions need one tap on the Mac.
- Ask Maru to find a local shop and it now looks beyond one map, then answers with a shop card. Its button opens the Naver booking page, the shop page, or a map search, whichever is closest. Tell Maru the time you booked and it adds the visit to your calendar and shows the date. Works on the Mac and the phone.
- On the Mac, PDFs in the file preview now behave like documents: select and copy text, and click links.

### Changed
- Settings: the Permissions group is now Connections and also lists your services.

### Fixed
- PDFs in the file preview stay sharp when you widen the panel or use the bigger view. Before, the page was stretched and looked blurry.
- A sub-session's question no longer shows twice on the Mac, once as its card and once at the end of Maru's reply. You see the card only.
- On the Mac, a message you send now always goes through. Before, if the session started a tool at that moment, the message stayed in the session and Maru asked you to press Enter there. Maru now waits and sends it once, also after a permission question or when you switch chats.
- Maru now looks up memories for the first message after a break. Before, it fell back to plain word search when it had been idle for 15 minutes.
- Maru no longer repeats lines from project instructions it has already read as if they were memories.
- In long chats, Maru can use a memory again after the chat is compacted. Before, each memory was shown once per chat, so a rule could be lost for the rest of a long chat.

## [1.11.1] - 2026-12-27

### Added
- Ask Maru to rename something and it does it: a sub-session, the current chat, a work item or a project. Before, Maru told you to rename it in the app.

### Changed
- On the Mac, Projects now sits below Done in the sidebar.
- Replies are easier to read: headings sit closer to the text they introduce, list items have more room, and on the Mac text wraps at a comfortable width and no longer splits Korean words. Tables and code still use the full width.
- A sub-session's question now sits in the chat where it was asked and moves up as the chat goes on, instead of staying pinned at the bottom.
- When you give a sub-session a different instruction, its waiting question closes and the instruction goes in.
- Question cards are simpler: no outer box, and the choices sit in one list. After you answer, a one-line record stays in the chat. A button above the input stays until you answer and takes you to the waiting question.
- Opening a file preview now narrows the chat beside it instead of covering it. The chat follows when you drag the preview or resize the window, and returns to its width when you close it.
- On the phone, drafts, prompts and commands in a box now wrap to the screen, so you read them by scrolling down instead of sideways. Diagrams drawn with line characters keep their shape.
- Suggested replies now say what they mean instead of showing only a number such as D-16. Each choice can show a short reason and its source below it, on the Mac, on the phone and in a sub-session's question.

### Fixed
- On the phone, the first message in a new chat no longer gets stuck. If the Mac is still opening the chat, a short line under the message says so, and the message goes through on its own.
- On the Mac, a choice longer than one line no longer runs outside its box.

## [1.11.0] - 2026-12-26

First public release since 1.10.20. 1.10.27 plus the change below; see [docs/releases/v1.11.0.md](docs/releases/v1.11.0.md) for 1.10.21 to 1.10.27 together.

### Added
- On the phone, you can open your projects, make a new one and start or reopen its chats.

## [1.10.27] - 2026-12-26

### Added
- Projects: keep a project's chats, instructions and folder in one place. Each project has its own memory that you can view, edit and delete, and a "Use all memory" switch.
- Maru learns procedures from work you repeat on this Mac and uses them without asking. It asks first only when a procedure involves the web, connectors, pasted text, or sending, deleting or paying. See and undo them in Settings > Learned.

### Changed
- On the phone, the Chats list shows each delegated chat under the chat that started it.

### Fixed
- Project design notes are no longer left out when a session starts with a lot of context.
- A to-do that mentions a pull request number is no longer removed because another repository has a merged pull request with the same number.

## [1.10.26] - 2026-12-26

### Fixed
- On the phone, the message box no longer floats when the keyboard opens, and the dog and buttons at the top stay in place. The gap between the keyboard and the message box is smaller.

## [1.10.25] - 2026-12-26

### Added
- Settings > Advanced > Diagnostics file lets you read the app's error log and save it as a file. If the window keeps closing on its own, Maru shows a window to open it again.
- Turn on backup in Settings > Memory and Maru saves a copy once a day. You can restore any of the last 7 days.

### Changed
- On the start screen, your dog waves hello, sways and wags its tail while it waits, and keeps playing even when you leave unsent text in the message box.

## [1.10.24] - 2026-12-25

### Fixed
- From your personal space, Maru can now open a chat in a company project folder.
- When a chat can't be opened, Maru tells you why instead of saying the app didn't answer.
- Moving a calendar event to a new time works more reliably.

## [1.10.23] - 2026-12-25

### Added
- On the phone, each chat shows its own dog, the same as on the Mac, at the top and in the Chats list.

### Fixed
- Maru can pass an instruction to a chat that is already open even when some text is left in that chat's input line.
- A chat that Maru opens in a project folder for the first time no longer stops at the folder trust question.

## [1.10.22] - 2026-12-25

### Added
- On the phone, files mentioned in Maru's answers open with a tap.
- Choose the text size in Settings > General, from 80% to 150%. The View menu and ⌘+ / ⌘− use the same steps.

### Changed
- On the phone, the Chats list is tidier: finished chats are grouped, and past chats sit one step further in. You can close a sheet by pulling it down.

### Fixed
- On the phone, the Chats sheet and "New chat" no longer lock up after you leave the app and come back.
- On the phone, the keyboard no longer flickers when you send another message while Maru is working.

## [1.10.21] - 2026-12-24

### Added
- When you open the phone after more than an hour away, Maru says hello first and suggests one thing to do. You can turn this off in Settings.

### Fixed
- The dogs on your Mac and your phone keep the same eye size when they turn their heads. Before, the nearer eye shrank and the farther one grew.

## [1.10.20] - 2026-12-24

### Changed
- Every workspace dog is now a 3D character: golden, poodle, Maltese, corgi and beagle. Faces drawn just like the app icon appear in the workspace list, the dog picker, the finished list and notifications.
- The status widget and the start screen show the dog of the workspace you selected, not always Maru.

### Fixed
- If you use a calendar that isn't on your Mac, such as Google Calendar on the web, Maru no longer says you have no events. It checks your connected calendar, or tells you how to add it to your Mac.

## [1.10.19] - 2026-12-24

### Changed
- Maru on your Mac is now the same 3D dog as on your phone, and it walks on two feet. You see it on the start screen, in the status widget, on the welcome screen, and while a recap is made.
- Maru has one face everywhere. The Mac app icon, the logo in the app and the website now show the same winking dog as the phone app.

### Fixed
- Maru's own tests no longer show false "reflection is skipped" or "cleanup was rolled back" notifications on your Mac. Notifications about real failures still appear.

## [1.10.18] - 2026-12-24

### Changed
- New users get more of Maru's working style from the start: the conclusion first, the cause of a bug before a patch, the reason and cost of a proposal, and no changes before you pick an option. Your own preferences still come first.
- Maru asks for permission less often for its own safe commands, such as reading your schedule or saving a memory.

### Fixed
- Maru uses your Mac's time zone for "today". Before, it used Korean time, so due dates and memory dates could be a day off in other time zones.
- Instructions and agents meant only for developing Maru are no longer included in the app.

## [1.10.17] - 2026-12-23

### Added
- On the phone, the list button now opens Chats. You can start a new chat next to your ongoing chat with Maru, rename or close it, clear the ongoing chat, and open past chats again.

## [1.10.16] - 2026-12-23

### Added
- Maru's answers show which sub-session they are about, in a small label above the answer. Select the label to open that session, on the Mac or on the phone.

## [1.10.15] - 2026-12-23

### Added
- Maru answers questions about your schedule faster. It now reads Calendar and Reminders in one step instead of working out how to read them each time. Every answer uses your current events.

### Fixed
- On a Mac where Maru was installed as an app only, Maru can now find its own `maru` command in its sessions.

## [1.10.14] - 2026-12-23

### Fixed
- After you stop a turn, or stop one and start a new conversation with `/clear`, messages from the phone and the Mac are sent again. Before, Maru typed the message but never pressed Enter.
- A quit, close, or restart question left open on the Mac no longer stops messages from the phone. Maru cancels the question and sends the message.
- When a message can't be sent from the phone, Maru says why.

## [1.10.13] - 2026-12-23

### Changed
- Answers no longer start with a label such as `[유형 1 → 양식 없음]`, on the Mac and on the phone. Earlier answers that have the label are shown without it.

## [1.10.12] - 2026-12-23

### Changed
- On the phone, Maru picks emoji that fit what it says, two or three in an answer, instead of using the paw every time.
- The phone Home Screen icon is now Maru's 3D dog winking. To see it on an iPhone, add Maru to the Home Screen again.

### Fixed
- In long conversations, Maru keeps finding your memories. Before, the search stopped for the rest of a conversation after a set amount.
- When you ask what you did today, Maru reads the whole day's journal, newest first, so recent work is no longer left out.

## [1.10.11] - 2026-12-23

### Fixed
- On the phone, your messages no longer show marks such as `<pasted_content id="…">`. Text you pasted is folded inside the bubble, and a tap opens it.

## [1.10.10] - 2026-12-23

### Changed
- On the phone, buttons change color while you press them, and a double tap no longer zooms the screen. You can still zoom with two fingers.
- On the phone, your message appears right away when you tap Send.
- On the phone, Maru uses only one or two emoji in an answer, and none inside cards.

### Fixed
- On the phone, a message no longer fails to send without telling you. If your Mac is not ready for a moment, the phone tries again by itself. If it still cannot send, your text goes back to the text box and a message tells you.

## [1.10.9] - 2026-12-23

### Changed
- When you write from your phone, Maru first sums up the answer in a few short messages with emoji, then shows lists, numbers and schedules as one card that fits the phone.
- On the phone, cards show schedule icons and notes, and folded sections open with a tap.

## [1.10.8] - 2026-12-23

### Added
- The approvals question "Which space does this work belong to?" now has a Delete button. It removes the projects, to-dos, journal lines and memories saved for that work, keeps a backup on your Mac, and Maru does not save that work again.

### Changed
- When you write from your phone, Maru answers like a chat: a few short messages with the answer first. When you write from your Mac, answers stay as they are.

### Fixed
- Maru no longer asks where work tagged "personal" belongs, and does not ask again after you answer "Personal".

## [1.10.7] - 2026-12-23

### Changed
- The phone screen now looks like a messenger. A 3D dog sits at the top, blinks, moves and shows what Maru is doing. Maru's answers arrive as separate bubbles that unfold and fill in, and bar and line charts are drawn as charts.
- On the phone, the send button becomes a stop button while Maru works.
- The to-do list now shows only what needs you: choices that are hard to undo, and things only you can do. Maru looks after small checks, research and fixes itself, and no longer lists them.
- Maru checks for itself whether open to-dos are already finished, using its journal, your decisions, recent commits and pull requests, and removes the finished ones.

### Fixed
- Phone connection is steadier: the phone stays connected after the Mac app restarts, the connected devices list is easier to manage, the home-screen app no longer leaves an empty band at the bottom, and Maru's automatic notices show as their own bubbles.
- The orange dot on the Personal and company buttons no longer shows for a workspace that is not connected. It shows only when a session waits for your answer or has an answer that you did not read.

## [1.10.6] - 2026-12-23

### Changed
- Text across the whole app is 10% larger. To change the size, use "Bigger Text" (⌘+), "Smaller Text" (⌘-) and "Default Text Size" (⌘0) in the new View menu. Maru remembers your choice.
- Maru remembers the right rules more often. Each night it checks which of your preferences and work rules your recent messages needed, and keeps the ones you need most ready in every conversation.
- Maru starts on your message right away and looks for memories while it works. Before it changes files or sends work out, it reads the rules that it found. If Maru answers first, it uses the memories with your next message.
- When several conversations run at once, Maru more often picks the memories that fit each message, because it can now handle three at a time instead of two.
- Settings is now divided into seven groups: General, Accounts & connections, Calendar, Child sessions, Memory, Permissions and Advanced. Each row shows a name, one line and one control. Only the things that need your attention show a "!".
- The user menu is shorter. Name, language, appearance, the start screen, how-to tips, MCP connections and phone connection are now in Settings.
- The Schedules card has one "Run schedules" switch. Before, the switch in Settings was on when schedules were paused.
- On the phone, a child session shows a button to go back to Maru, and the text box says who gets your message. All answers to a permission question look the same, and you can see the full command.

### Fixed
- Reopening a finished child session opens its earlier conversation instead of an empty one.
- Maru keeps your data safer: a side session keeps its marker after a restart, a file Maru could not read is no longer treated as empty, and undoing a memory change and saving history no longer fail quietly.
- Maru no longer looks up memories for its own automatic notices, so unrelated memories no longer appear there.
- On the phone, a message you started to write is still there when you open the app again.
- On the phone, the "Mac is resting" message shows the time of the last contact with your Mac, not the time when the phone noticed.
- On the phone, the Company tab no longer shows a text box that does nothing when that space is off.
- When a tool that Maru needs is missing, setup opens Software Update for you. Before, it told you to run a command.

## [1.10.5] - 2026-12-23

### Changed
- Maru no longer asks you to confirm decisions you already made in conversation. It records them and lists them in notifications with "Undo". The approval inbox asks only when a decision would let Maru do something hard to reverse, such as a release, a deletion or a message, without asking you first.

### Fixed
- Maru Recap now shows each month as a few big things instead of small task titles, so you can recall what you did at a glance. Click a big thing to see the tasks in it. A recap you already made can switch to the new look without starting over.
- A recap button now appears at the top of the window, next to the bell, when a recap can be made, is being made, or is ready. Before, you had to find it in the user menu.
- Maru tells you when a recap can be made, is ready, or could not finish: a notification appears, stays under the bell, and opens the recap when you click it. Before, only one line showed for 8 seconds.
- On the phone, the conversation no longer jumps to the top after you send a message.
- Finished and already decided items now leave "Today's todos" soon after the conversation. Before, Maru could not see the current list while it reviewed a conversation, so it often left the list unchanged for fear of erasing other items. The nightly cleanup now also checks the list against recent decisions.

## [1.10.4] - 2026-12-23

### Added
- Maru Recap: flip through what you finished, card by card. You can make a half-year recap in June and July, and a year recap in November and December, from "Maru Recap" in the user menu. You choose what to leave out first. Every number opens the list behind it, where you can take things out or change their kind.

## [1.10.3] - 2026-12-22

### Added
- Use Maru from your phone (first stage): "Connect phone" in the user menu pairs a phone with a one-time code and a QR, and the phone opens Maru on your Mac as a home-screen web app over Tailscale. A home-screen app connects with an 8-character code shown under the QR. You can read answers as they appear on the Mac (headings, lists, tables, cards), answer questions Maru is waiting on, and get push notices when Maru needs an answer or your work is done. The phone has personal and company tabs, but the company tab shows only after you turn on "Show company space" for that device on the Mac. The input box grows with longer text and sits right above the keyboard, the "+" button attaches photos, and the Settings button at the top right picks a light, dark or system theme. The phone keeps the conversation in step with the Mac on its own, and shows the plan checklist and a running dog while Maru works.

### Changed
- The plan usage widget shows the account of the current space. Before, it always showed the personal account. When an account has sent no values, the widget says so.
- The plan usage widget shows the plan name next to its title, for example "Plan usage (Max)".

### Fixed
- The company space shows context usage below the input box. Before, it appeared only in the personal space.
- Work reviewed late is written to the journal of the day you did it, not the day of the review.
- A late review of an old session no longer replaces newer to-dos.
- A resumed session no longer holds its first tool calls when its plan is already on screen.
- `maru recall` finds records by a single common name. Before, it could return nothing.
- One memory source that looks like a secret no longer discards the whole session review. Notion page links are accepted.
- A sub-session that moved into a git worktree while working comes back with its conversation after you update or restart the app. Before, it opened as an empty chat.
- A work memory now lives only in the company space. Before, the same memory could sit in both the personal and company spaces, and new work memories saved from the personal space did not reach the company space. Existing copies are cleaned up overnight, with a backup.

## [1.10.2] - 2026-12-22

### Added
- In-app notices by kind: each of seven kinds (waiting for your answer, approval, failure, work you asked for done, progress, new memory or decision, background work) can notify, only list, or be off. The panel has a "Needed by me" tab and filters by space, session and kind.
- Per-session notices: the workspace menu sets a session to follow the default, needed only, all, list only, or off for an hour.
- An instruction to a working sub-session goes in right away and runs alongside its current work. `maru tell --after` waits until the current work ends (up to 12 hours).
- `maru tell --fork` opens a side session that copies a sub-session's conversation for long side work (up to two per session).

### Changed
- Every session follows fact-checking rules: it states only what it checked, says when a check came back empty, and does not hand you terminal commands.
- Answers start faster: the memory hook that runs every turn no longer reloads its setup.
- The running dog moves like a seesaw instead of sliding.

### Fixed
- After an app update, the personal space also gets the new session rules (such as fact-checking). Before, only a fresh install refreshed them.
- One memory file with a format error no longer stops session review. Maru fixes what it can, skips the rest, and notifies you in the app.
- Session review is no longer thrown away when search hints are written over several lines.
- Maru compares your project's decisions, including a linked outside design doc, before it lists something as undecided.
- The company space sandbox no longer blocks builds (Gradle, Maven, npm caches) or branch switches.
- Skills you uploaded to your personal Claude account now appear in the company space.
- A long pasted question is no longer cut short, and its paste card shows instead of raw tags.

## [1.10.1] - 2026-12-21

### Added
- Find in the reading view: ⌘F opens a find bar, ⌘G and ⇧⌘G move between matches, and Esc closes it. "Find…" is also in the Edit menu.

### Changed
- Background work (session review, nightly cleanup, memory edits, checks) no longer loads hooks from other tools in your global Claude settings. A background run that took about 3 minutes now takes seconds.
- Your always-on rules (such as answer style) are loaded in full at the start of every session in every space, not only as a one-line summary.
- The company space can use your personal Claude account skills (except ones you keep personal), and the `/` list sends their text there too.
- When a question needs code read and no fitting session is open, Maru opens one right away instead of asking first, and tells you whether it opened.
- A reply quote shows as a quote box at the top of your message bubble, and the reply line in the input box shows up to two lines.
- The large mermaid view centers a short diagram vertically.
- Settings: the per-space calendar and reminder lists moved under "This Mac", work in any space, and list every Mac calendar.
- When a sub-session's report ends with a question for you, Maru asks you the same question with the same options and sends your pick to that session.
- Maru reports a sub-session's work as its own report ("I did …") instead of passing it on as hearsay. What it has not checked itself is marked once as not yet checked.

### Fixed
- Reopening a large session showed Claude Code's "resume from summary" menu only in the terminal. It now shows as a choice card in the reading view.
- In the company space, Maru could not open a sub-session for a company project ("project unknown").
- A reply sent with a pasted picture showed a raw `<reply-to>` tag in the bubble.
- The plan checklist could still appear two or three times in one turn when the plan changed during the work. A turn now shows one plan.
- Maru's checklist could end with items marked "Not confirmed" after it handed them to a sub-session. Maru now closes every item before its last answer.
- "Maru passed along": when Maru hands the work to a sub-session, the items are no longer marked "Not used" against Maru's own answer. The sub-session marks which ones it used.
- A follow-up instruction (`maru tell`) to a sub-session waited 30 minutes and was dropped when the session had compacted its conversation. Maru now puts the instruction in, keeps the result in the workspace list, and explains in plain words when an instruction does not go through.
- In the personal space, the morning brief linked events only to personal goals. It now also uses company goals, marked with the company name.
- Moving company work to the company space stopped with "not an active company" when it ran outside the app, and its output had unrelated macOS help text in it.
- After the app was replaced or restarted, a session in the company space opened as an empty new conversation. It now reopens its earlier conversation, like personal sessions do.

## [1.10.0] - 2026-12-21

### Added
- The file preview can be resized by dragging its edge, made large with "Expand", and zoomed in and out (⌘+ / ⌘−). "Pin" lets you click a place in a document and send what to change there straight to the session.
- In-app notifications. When Maru is in front, a toast slides in at the top right. When it is behind, a macOS notification appears. A bell button in the header collects past notifications. Clicking one goes to its place: the session, the inbox item, "View memories" or the schedule.
- The morning brief has "Start" and "Not for me" buttons on each item. "Start" fills the input line without sending. "Not for me" hides that item for 30 days.
- The morning brief can look at today's and tomorrow's calendar events to judge what is timely. With a goals list kept by the nightly cleanup, it can suggest up to two follow-up tasks that connect an event and a goal.
- A session can ask with a card in the reading view: a choice list or a one-line field, with "Send" and "Skip".
- When a new project tag in the personal space could belong to the company, Maru asks "Personal or company?" in the inbox instead of guessing.

### Changed
- Company work has one home. To-dos, projects, the journal, decisions and done marks that belong to a company are stored in the company space. The personal space shows personal and company items together, and the company space shows the same company items.
- The company space follows your personal writing and working rules: your personal CLAUDE.md text, skills, agents, commands and your global feedback memories (such as answer style). Personal history stays out. You can keep some skills personal-only.
- Memory search finds memories from one identifier: a ticket key (`DEV2-372`), a commit hash, a PR number (`#175`, `PR 175`) or a file name. A ticket key inside a Notion link or a branch name in your question also counts.
- The checklist always comes first. Maru does not run tools until the plan is on the screen.
- The tool log line stays under each answer after the turn ends.
- The "Notifications and inbox" widget now shows the inbox only. Past notifications moved to the bell button.

### Fixed
- In the company space, a pasted picture stopped with "stopped while adding to the session". Pictures are now saved in that space's folder.
- Sending a dragged file whose name has Korean letters stopped with "added to the input line but not sent".
- A scheduled result such as the morning brief could succeed but not appear in the chat. Maru now delivers it and shows the delivery state in the schedule details.
- The same checklist could appear twice in the reading view.
- The company space showed no to-dos while the personal space showed company to-dos.

## [1.9.5] - 2026-12-17

### Fixed
- 1.9.4 closed with a main-process error right after it started. 1.9.5 fixes it and includes all 1.9.4 changes. 1.9.4 is withdrawn.

## [1.9.4] - 2026-12-17

### Changed
- The company space now runs Maru the same way as the personal space: the same learning-loop hooks (session review, nightly cleanup, "What Maru passed on" each turn), the same writing rules and the same built-in skills. Maru installs them into the company account folder when the app starts or you switch spaces.
- In the company space, widgets, decision candidates, squads, skill proposals and installs, the `/` command list and the list of folders you opened now use that space only. They no longer read or write your personal data.
- Settings are split into "This Mac", "Personal" and "Company · <name>". In the company space, the personal section is hidden.
- "Start over" lets you pick which spaces to reset: Personal, or each company.
- The MCP window shows the servers of the space you are in, with each server's logo. A server that needs sign-in has a "Connect" button that signs in through the browser.
- "View memories" shows personal and company memories together in any space, with a company tag. "Memories found" in "What Maru passed on" also shows the company tag.
- Pressing ⌘ shows ⌘ numbers on sessions. ⌘ numbers no longer jump to projects.
- The user chip shows the account of the space you are in, and "Today" shows only that space's to-dos.

### Removed
- Telegram support. Maru stops a leftover Telegram background job if one is still installed.

### Fixed
- The "Personal" button did not switch to the personal space.
- Checklist items that had finished could stay "not confirmed". The checklist now appears first.
- The input box hint uses interface words, and the rating question always closes.

## [1.9.3] - 2026-12-17

### Changed
- Maru no longer tells you to open a terminal. When a session is waiting on a question or a choice, a "session screen" card shows it and lets you answer with the arrow keys, Enter, Esc or Tab, or type text. Personal sign-in also runs in the background and opens the browser.
- A new company session no longer stops on Claude Code's first-run screens (text style, folder trust). Maru fills these in before the session starts.
- ⌘1–⌘9, the number hints and ⌘⇧↑/↓ count only the sessions in the space you are in.

### Added
- The building menu shows which account the company space is signed in with, and "Change <company> account…" signs out only that space and opens the browser to sign in again.
- A warning band appears if the company space is signed in with the same account as your personal space.

### Fixed
- The unread dot for the other space now sits on that space's icon corner.

## [1.9.2] - 2026-12-17

### Changed
- Adding a company account no longer asks you to use a terminal. Maru signs in in the background and opens the browser. If the browser shows a code, paste it into the card. No extra "sign-in" session appears in your personal space.
- Sub-sessions that stall on the start screen are now detected. If a sub-session shows no sign of starting within 90 seconds, Maru tells you and the lead session, and its checklist item stops showing "in progress".

### Added
- Rename a company from the building menu ("Rename <company>…"). Only the shown name changes; the folder, memory and sign-in stay the same.
- Switch between Personal and Company with ⌘⌥← and ⌘⌥→.

## [1.9.1] - 2026-12-17

### Added
- You can use a second Claude account for work. Register your company account from the building icon in the workspace rail (or answer "yes" when the first meeting asks), sign in once, and switch between Personal (house) and Company (building) there. Each side keeps its own Claude settings, memory and data folder. Personal can read your company memory, so it can brief you on both; the company side cannot read your personal memory, conversations or files. Company-related notes you make on the personal side are also written to the company memory, so the company account keeps the context.
- Calendars, reminder lists and scheduled briefs can be assigned to Personal or Company. The company side only reads what is assigned to it.
- In the reading view you can select part of a message and press "Reply" to quote only that part.

### Fixed
- The MCP connections window shows a spinner while it reads the connection list.

## [1.9.0] - 2026-12-17

### Added
- When a sub-session stops to ask you a question with choices, the question card now also appears at the bottom of the Maru chat under "Sub-session question". Pick an answer there and Maru sends it to that sub-session. "Skip, take new instruction first" closes the question so a waiting instruction reaches the sub-session first.
- The notifications widget shows your upcoming reminders from the Reminders app under "Upcoming reminders". Maru asks for Reminders access the first time, next to the Calendar request, and only reads them.

### Fixed
- Work that needs several tools now shows a task checklist instead of only the dot wave, and Maru no longer ends a turn with "working on it" when nothing is running.
- Hidden Maru markers such as `maru-react` no longer show up as text in an answer, wherever they sit in the line.
- Maru no longer reacts to its own background turns, such as sub-session reports.
- An empty inbox, to-do or project widget no longer shows the count 1.
- The start-screen dog no longer opens with the panting sit pose, which looked frozen. It starts by wagging or standing.

## [1.8.3] - 2026-12-16

### Added
- You can close sub-sessions by asking. Tell Maru to move a sub-session to Done and it closes it, or say it inside the sub-session itself. A session that is still working is not closed, and telling it more later reopens the same conversation.

### Changed
- Sub-session reports reach Maru in fuller form. Long reports keep their conclusion and Maru can open the full text when it needs it. Sub-sessions now say how each point was checked, and check guesses themselves when it is safe to.
- When Maru needs to look at another project's code to answer, it says it will check in that session and get back to you, instead of saying it cannot tell.

## [1.8.2] - 2026-12-16

### Added
- Schedules can run on the days you pick. The schedule editor now has Mon to Sun buttons under "Weekdays" and "Every day", and the list shows the days, such as "Mon, Wed, Fri 20:00".
- Every schedule now reports back in the Maru chat when it finishes. Job collection lists the new postings with links, the morning brief lists what needs your attention, and a failed or missed run says why. The morning brief no longer uses a macOS notification.

### Changed
- The widget board can be four columns wide when the conversation sits on the left or right, so two small widgets fit beside a medium one. A small schedule widget now shows all your schedules, not only the next one.
- The progress checklist shows tasks, not tool calls. Turns without a checklist keep the dot wave, and the checklist sits right under your question, above the answer.
- The "Not helpful" button on recalled memories is gone. It lowered a memory for every question, even where it was useful. Memories are now lowered only for similar questions, based on whether the answer used them.

### Fixed
- A sub-session's reply no longer ends with a visible `maru-used` marker.

## [1.8.1] - 2026-12-15

### Changed
- Maru now hands lookups to the background too, not only long builds. Anything that needs more than a quick read or two runs in a background agent, so you can keep talking while it works, and Maru answers when it finishes.
- The working indicator turns into a checklist. The dot wave shows first; as soon as Maru starts using tools, the same spot becomes a list that checks off each step, and the answer appears below it when the work is done.

### Fixed
- Background tasks now show up as a checklist even when Maru does not draw one itself. Each task checks itself off when it finishes, or shows a failure mark if it fails.

## [1.8.0] - 2026-12-15

### Added
- Long tasks run in the background. When Maru starts something that can take a while, such as a build or a sub-session's work, it shows the steps as a checklist in the reading view and ends its reply, so you can keep talking. Each step checks itself off when its task finishes, or shows a failure mark if it fails.

### Changed
- Maru no longer attaches memories to turns that are not your own words, such as sub-agent reports and background task notices. Fewer unrelated memories get passed along.
- Journal lines take at most one of the four memory slots per turn, so saved memories are not pushed out.
- Memories are now chosen by reading, not only by matching words: on each message a small model looks at up to 20 candidate memories and keeps only the ones this turn needs. It waits at most 1.5 seconds; if the answer is late, Maru falls back to the word search as before. In our evaluation, must-have memories found rose from 35% to 49% and the share of attached memories that were actually relevant rose from 15% to 35%. This uses a small amount of your Claude usage on each message.
- Rules you rely on often move up by themselves: overnight, Maru looks at which rule memories it actually used across several days and questions, and keeps up to 15 of them loaded from the start of every session. Rules that go unused for 30 days move back down.

## [1.7.3] - 2026-12-15

### Added
- First meeting: you can let Maru look at your past Claude Code conversations (off by default; the window shows what it reads and what it hides). Maru then speaks first, saying what it saw and what it guesses about you, and saves only what you confirm.
- "I'll remember that": when you say something worth keeping, such as a preference or a working rule, Maru notes it at once and tells you in one line. Say "don't remember that" and it takes the note back. It says this at most three times a session and never notes passwords or keys.
- After each reply, Maru takes a quick look at your message and writes down new to-dos and decision candidates right away, instead of waiting for the end of the session.

### Changed
- "Maru passed along": you no longer need to judge each item yourself. Maru marks which items it actually used in its answer, and each item shows "Used in the answer" or "Not used". When Maru doesn't use a found memory, that memory comes up a little less, but only for similar questions. It is not lowered for other topics, and using it again brings it back. "Not helpful" stays for when you disagree.
- Decision candidates: Maru now asks you only about important ones (deploy, push, merge or release, deleting, sending, money, permissions or security, or reversing an earlier decision), and each comes with a plain explanation of where it came from and what changes if you record it. Maru records the rest itself and shows each one in Notifications with an Undo button.
- Memory search now also weighs what you are working on (Maru's last reply and the open project), so short questions like "do that again" find the right memories more often. Each memory keeps a few phrases for when it applies, and Maru adjusts them from how the memory was used.
- When a sub-session reports back, Maru gives you the result in one or two lines and what you need to check or decide. The full report stays in the folded report card.

### Fixed
- Notifications and approvals: when a decision candidate was already handled, pressing a button on it no longer says "The list changed, so nothing was done." The card just goes away. If Maru can't record a candidate, it now says so and gives the reason.

## [1.7.2] - 2026-12-14

### Added
- Trick of the day: once a day, after Maru finishes its first reply, a card under that reply introduces one thing Maru can do that you have not tried yet, in a fixed order of seven. "Try it" fills an example into the input box without sending it, "Later" brings the same trick back tomorrow, and the Usage tips window lists all seven. It follows the same on/off switch as Usage tips and shares the one-per-day limit with the tip bubbles.

### Changed
- Sub-sessions: a sub-session moves to "Done" on its own only when every task it was given is finished. The sub-session keeps a hidden list of its tasks, each "in progress" or "done", judged from the conversation. A task that waits for someone's answer stays in progress. When the list is missing, a small model reads the end of the conversation to make it, and the session stays open if that is unclear.
- Notifications and approvals: the skill button is now "Install". The app installs the skill right after you confirm, instead of filling a request into the input box for Maru. It does not install a skill with risk signals or with subfolders, and says why.
- Decision candidates no longer go into your conversations. They wait in Notifications and approvals, where you can make one a decision or reject it. Candidates that are already decisions are dropped.
- "Maru passed along" now also shows the memories Maru found for your message, with the words that matched. You can press "Not helpful" on one, and Maru brings it up less often.
- Sub-sessions: Maru opens the sub-session right away even while memory is being updated. Before, it first tried to register a new project and waited for the memory lock, so handing work over could take several minutes. A registration that cannot be written yet is queued and added when the update ends.

### Fixed
- Notifications and approvals: a card goes away as soon as you install or reject it. Before, it could stay for a while, or stay after the skill was installed.
- Reading view: images over 10MB can now be attached (up to 50MB). Maru shrinks a large image to the size Claude reads before it sends it, so high-resolution photos and screenshots go through.

## [1.7.1] - 2026-12-14

### Added
- Sub-sessions: when a sub-session finishes, Maru passes on its report right away instead of waiting for your next message. A sub-session that has been quiet for 10 minutes after its last report, with no open question or waiting work, moves to "Done" on its own. You can undo it. Both are on by default and can be turned off in settings.

### Changed
- A sub-session's question now shows as a full card at the bottom of the conversation, with wide buttons, instead of a small band above the input box.
- A report from a sub-session shows as a folded "sub-session report" line in Maru's conversation. Press it to read the whole report. The report window shows it as plain text.
- Maru no longer reads another project's code itself. It hands questions that need the code to that project's sub-session, or asks you first.

### Fixed
- A follow-up for a sub-session that was brought back after restarting the app now reaches it. If it cannot be delivered yet, Maru shows it as waiting and says why.
- A sub-session brought back after a restart, or given a follow-up, answers in the app's language even if the earlier conversation was in English.
- After you type `/clear` in the input box, the new start screen shows at once. Before, a "The conversation was cleared" notice with the "Reopen the previous conversation" button showed for about 15 seconds first.

## [1.7.0] - 2026-12-14

### Added
- Sub-sessions: Maru sends a follow-up to the same sub-session that did the work, instead of opening a new one. A sub-session that was closed is picked up where it left off. While Maru only talks, looks things up and hands out work, the sub-sessions do the writing, building and testing.
- Sub-sessions: each one has a "Done" button. Done sessions fold into a "Done" section at the bottom of the rail, grouped by project. After 30 days they move to past conversations.
- Sub-sessions: Maru opens them without a confirmation window and picks the squad itself. The Maru folder still asks. Turn off the new "New folders" setting to get the confirmation window back for folders Maru has not seen.
- Reading view: a report from a sub-session folds into one short line. When a sub-session asks you to choose, a band with its question appears above the input box. Your choice goes only to that sub-session, and Maru does not ask it again.
- Widget window: "+ Widget" opens a window. Describe the widget, see it drawn with sample data, change it in words, and press "Apply" to place it in a free spot.
- Send to a Claude Project by talking: ask Maru to pass something to a claude.ai Project, and the input box fills with the command. You press Enter and confirm.
- Start screen: the dog sniffs flowers, eats, plays with a ball and does other things now and then while it waits. The golden retriever is now one of the dogs you can pick for a new chat.
- First setup: a setup cover walks through four steps: language and name, account, the Maru folder, and connections. When Claude Code asks whether to trust the Maru folder, a bubble explains the question. Maru never answers it for you.
- First meeting: a window asks five short questions: your side of the work, what you do, what you want help with, how answers should come, and what Maru must never do without asking. It can also connect Calendar, Notion, and Gmail with Google Calendar. "Introduce yourself" in the user menu opens it again.
- Usage tips: Maru shows a short tip for a feature when you reach it, one at a time. Turn them on or off in the user menu, or open "Usage tips…" to read them all.
- User menu: items are grouped. New lines open "MCP connections" (a read-only list of your MCP servers) and the inbox with its count.
- Skill "Edit" in the approval window: Maru keeps the last five versions of a skill. You can see what changed, check it again, or go back to an earlier version.
- Auto-compact: a switch runs `/compact` once when the conversation passes 55% of the context window. It does not run while you have a draft.
- "Clear chat" button: clears the conversation after a confirmation window. It is off while Maru works or while you have a draft.
- In-app updates: Maru checks for a new version, downloads it, checks its signature, and installs it. If a conversation is working, "Restart when done" installs once every conversation is idle.

### Changed
- The "working" sign on the rail is a purple light that runs around the dog's face, instead of a small spinner in the corner.
- After `/clear` the new start screen shows. The way back to the last conversation is a line under the greeting. An example on the start screen sends at once.
- "Alerts and approvals" no longer offers a squad, skill or widget that is already installed. A skill that changed is offered as an update.
- "Start over" moved to a "Danger zone" at the bottom of the settings window.

### Fixed
- Text you typed next to pasted text no longer folds into the "pasted text" card when you also attach a picture. The `[Image #N]` mark no longer shows in your message.
- With Korean selected, sub-sessions answer and report in Korean.
- Picking a model in the reading view after `/compact` or `/clear` switches the model at once, instead of leaving `/model` in the input box.
- "What Maru passed on" no longer brings in decisions from another project when a session moves to another folder.

## [1.6.2] - 2026-12-13

### Added
- Workspace rail: a parent row with sub-sessions has a small arrow in front of its dog. Press it, or press ← and →, to fold and unfold its sub-sessions. Maru remembers the folded state. In the icon-only rail a thin bar marks a folded parent.
- New chat window: the folder starts filled in with the Maru folder, and the name with the folder name. A line under the folder says how to pick another project. Press Enter once to create it, or press "Change…" to choose another folder.

### Changed
- The "New workspace" button, menu item and window are now called "New chat". The feature is the same: it opens a new session.
- Memory view: the whole growth block on the rail (level, memory count, bar and next-level text) is now the button that opens the memory view. The separate button under it is gone. In the wide rail a small book icon marks it, and the block stays highlighted while the memory view is open.

### Fixed
- A Maru workspace now shows the dog you picked for it. Before, every workspace in the Maru folder showed the golden retriever whatever you picked. "Change dog" is now in the menu of Maru workspaces too. A Maru workspace with no picked dog stays golden.

## [1.6.1] - 2026-12-13

### Added
- Start screen: an empty workspace shows job chips. Pick a job and see three example requests for it. After the first run the examples shrink to a small chip row under the input box, and you can close it. Only new users with no memories see them.
- Morning brief schedule: Maru can read local files at a set time and tell you up to three things worth your attention. It does not repeat the same item within seven days.
- Widgets by talking: ask for a widget in words, and Maru writes a widget package for you to preview and approve in "Alerts and approvals". Approved widgets sit on the chip shelf in an isolated frame.

### Changed
- Examples no longer send at once. Pressing one fills the input box, and you press Enter to send it.
- The working area folds the list of what Maru did into one line that changes with each step. Press it to open the list. If a step failed, the line shows "Errors N".
- Loading animation: when the answer arrives, the working wave carries on into the answer without a break.
- "Redo first meeting" is now "Start Over…". After one confirmation, Maru moves your name, memories, to-dos and suggestions to a "Maru reset" folder in the Trash, then restarts from the name step. You can restore them from the Trash. Widgets, schedules, projects, squads and connections stay. Conversations from before the reset are not reflected into memory and are not resumed.

### Removed
- cmux integration: the install option, the Dock file and the cmux folder are gone. `uninstall.sh --with-cmux` stays to clean up an old install.

## [1.6.0] - 2026-12-11

Maru becomes something you hand work to and talk with, not a dashboard to watch.

### Added
- New layout: the conversation sits in the middle of the window, and everything else becomes widgets beside it. Drag a widget between others, change its size, or fold it into a chip. The chat can sit left, center or right, and it grows when the window grows. "Reset layout" in the user menu puts it all back.
- Black and white modes with a new palette: black with deep purple, and a neutral gray white mode. Pick System, Black or White from the user menu.
- New start screen: an empty workspace shows a greeting, a large input box and four example requests. Press an example and it goes out at once.
- Live reading view: while Maru works, the answer screen builds up in front of you on a blueprint canvas, part by part.
- Files: see the files Maru made, and preview Markdown, CSV, HTML, PDF and Office documents inside the app.
- Memory view: pick a memory and tell Maru in words how to change it. You can undo it.
- Projects: "Let Maru sort these" files unsorted records into the projects they fit, with one press and again after the nightly tidy-up.
- New workspace window: pick the folder, the name and the dog in one window. The dog tells your workspaces apart when the rail is folded, and "Change dog" switches it later.

### Changed
- The left rail shows workspaces as icons and opens to show names.
- No limit on the number of workspaces and child sessions.
- The context gauge shows the real share of the model's window and the token count.

## [1.5.0] - 2026-12-09

### Added
- Reading view: each message has copy and emoji reaction buttons. You can reply to an earlier message.
- Reading view: Maru adds an emoji reaction to each of your messages as soon as it starts reading.
- Reading view: a slash command you send while Maru works waits and goes out when the turn ends.
- Reading view: you can pick the model from a list. The model switch confirmation shows as a question card with the token count and estimated cost.
- Reading view: agent report lines show the agent name and the first line of the report. A line shows the agents that are still working.
- Reading view: MCP tool names show in a readable form.
- Reading view: when you stop a turn with Esc, the message you sent returns to the input box.
- Reading view: you can send images while Maru works or after you stop it with Esc.
- The status dog sits and wags its tail while it waits for input. It lies down awake while a background task runs.
- First meeting: you pick your job, and Maru turns on only the squads for it.
- Memory view: shows the source, trust, and freshness keys of a memory.
- A tool moves existing memory headers to the new keys (source, expiry, and others).
- The memory notification's "View memory" opens the changed memory.
- Reflection and nightly cleanup tell you once when a memory check fails and they roll back.
- CI runs ESLint.

### Changed
- Reading view: the working indicator, the compacting line, and the waiting line show as one header line with a step list, without a box.
- Reading view: message buttons no longer cover the text.
- The session start index leaves out deprecated memories and marks expired ones.
- Reflection and nightly cleanup keep the memory index under a size limit.
- Large source files are split into smaller files. App behavior does not change.

### Fixed
- Workspaces list: rows no longer overlap when the window is short. In a short window each row shows only the session name.
- The question card history shows the right answers.

## [1.4.0] - 2026-12-08

> **Signing change.** Starting with this version, Maru builds use a fixed self-signed certificate. When you move from an ad-hoc signed build (1.3.0 or earlier), reset the permissions once. Open macOS System Settings, remove the Maru entries (Accessibility, Screen Recording and others), and add them again. Later updates keep the permissions. Self-signing does not remove the macOS first-launch warning (Gatekeeper).

### Added
- Reading view: the thread keeps the questions you answered and the options you chose.
- The menu bar dog runs while a session works and sits while it rests.
- The past conversations window shows the conversations of the current folder and opens one in the same workspace.
- The build reads the signing identity from the `MARU_SIGN_IDENTITY` environment variable.
- A script creates a self-signed signing certificate. The bundle check fails a certificate-signed build whose designated requirement is pinned to a cdhash.
- CI runs the tests on GitHub Actions for every push and pull request.
- Contributor documents: `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, and issue and pull request templates.
- An English operations manual, `docs/manual.md`. The app bundle includes it.
- mac-control docs: a KakaoTalk send script, KakaoTalk accessibility and Return-to-send notes, and a Calendar all-day event end-date pitfall.

### Changed
- Reading view: the image attachment limit in the input box rises from 4 to 10.
- The app icon is now a dog face seen slightly from the side.

### Fixed
- Reading view: a slash command sent after `/compact` now runs.
- Reading view: text that starts with a path is no longer read as a slash command.
- Reading view: the notice for an old conversation no longer tells you to continue in the terminal.
- Reading view: an answer is no longer drawn in part.
- The English Telegram notice in the app now points to the English manual.
- mac-control docs: the KakaoTalk document blank lines are aligned.

## [1.3.0] - 2026-12-05

### Added
- Reading view: a permission card shows the tool permission question. If the top of the question is off screen, the card offers "No" only.
- Reading view: the input box sends after a terminal screen check, and holds text typed while the session starts.
- Reading view: a top bar with "Open terminal", "Stop", "Answer in terminal" and the model in use.
- Reading view: "Reopen previous conversation" appears after `/clear`.
- Reading view: pasted text appears as a card with a full-text window, and sent images appear above the message.
- Reading view: a suggested prompt button replaces the input text and offers "Undo".
- "Show in Finder", and paths in an answer open.
- A past conversations window lists conversations of closed workspaces and reopens one.
- The "+" on the project card puts a new project request in the input box.
- `/first-meeting` can suggest first memories from your recent Claude Code conversations. It asks first and masks common secret shapes, and nothing is saved before you confirm.
- A new app icon and tray icon.
- An unread workspace has an orange ring around the dog face.

### Changed
- Reading view: if text typed in the terminal is waiting, the reading view clears that line first and then sends.
- Reading view: a long message folds with "Show more".
- Reading view: the working box stays when a session works again after an answer.
- Reading view: switching workspaces shows the end of the conversation.
- Reading view: a background task notice or a message from another agent is one short line.
- Answer screen blocks: a `strip` value can be 60 characters, and long values become a list of lines.

Full notes: [docs/releases/v1.3.0.md](docs/releases/v1.3.0.md)

## [1.2.0] - 2026-12-03

### Added
- Workspace list: dog faces replace the status dot, with a status mark that differs in color and shape.
- STATUS area: a pixel dog replaces the spinning circle.
- Top bar: an "Upgrade" button appears when a new version exists and opens a popover.
- First launch: a welcome step shows once after you enter your name.
- Squads: `plan` and `design` join `dev` and `research`.
- A Korean install copies the `korean-plain-writing` skill and adds a rules summary to the `CLAUDE.md` block.
- A toast appears when a new memory file appears and opens the memory view.
- Question cards show numbers when there are two or more questions.

### Changed
- Workspace list: an unread session has a white dot on the face, and the selected row has a white bar on its left edge.
- Reading view: each `>` line of a quote is drawn on its own line.
- Question card: after 9 minutes without an answer, the question goes to the terminal selection window with a reason line.
- Question card: the question text is bold at 15px.

Full notes: [docs/releases/v1.2.0.md](docs/releases/v1.2.0.md)

## [1.1.8] - 2026-12-03

### Added
- The app accepts a question from a workspace that is not open, and the list shows it as waiting.
- The input box note gives the reason when a slash command or image cannot join the queue during work.

### Changed
- A question from an unopened workspace goes to the terminal selection window after 9 minutes.
- The slash command and image button is disabled during work.
- Memory graph: pinch zoom is about 12 times faster, and scroll and wheel zoom are 2.5 times faster.

### Fixed
- The line that tells why a question card did not appear was empty. It now shows after the activity record arrives.

Full notes: [docs/releases/v1.1.8.md](docs/releases/v1.1.8.md)

## [1.1.7] - 2026-12-02

### Changed
- The instruction for each session tells the agent to draw flows, structures and sequences as mermaid blocks.

Full notes: [docs/releases/v1.1.7.md](docs/releases/v1.1.7.md)

## [1.1.6] - 2026-12-02

### Added
- The `/` list in the reading view includes skills and commands from installed plugins, up to 200 items.
- The "waiting for an answer in the terminal" notice ends with one line that gives the reason.

Full notes: [docs/releases/v1.1.6.md](docs/releases/v1.1.6.md)

## [1.1.5] - 2026-12-02

### Added
- Reading view: a selection prompt card for terminal prompts that end with "Enter to confirm".
- Reading view: a rating question card for terminal rating questions.
- Both cards say the text was read from the terminal screen and have an "Answer in terminal" button.

Full notes: [docs/releases/v1.1.5.md](docs/releases/v1.1.5.md)

## [1.1.4] - 2026-12-01

### Changed
- Workspace list: an unread row has an accent-color border instead of a white dot.
- Reading view: the reason for a refused drop shows under the input for four seconds.

### Fixed
- Mermaid: text and lines on a colored area switch between dark and light to keep contrast.
- Reading view: an image the app could not decode, such as webp, is now converted to PNG and attached.

Full notes: [docs/releases/v1.1.4.md](docs/releases/v1.1.4.md)

## [1.1.3] - 2026-12-01

### Added
- Workspace list: each row shows the last message and its time.
- Workspace list: a compacting session says so in its row.
- Settings: "Last message in the workspace list" turns the last message off. The time stays.

Full notes: [docs/releases/v1.1.3.md](docs/releases/v1.1.3.md)

## [1.1.2] - 2026-11-30

### Added
- Compaction stays in the history as a divider line.
- Enter during compaction holds your message and sends it when compaction ends.
- Reading view: the git branch, and the worktree folder name, show next to the context meter.

### Changed
- The "compacting" status is a boxed, bold line.
- Reading view: sending scrolls to the bottom.
- Reading view: a strip cell keeps 120 characters, and long text draws as a list of rows.
- Reading view: the answer-screen instruction tells the agent to write in the user's language.

### Fixed
- Question card: "Chat about this" waits to confirm that the hook received it.
- Question card: Enter in the "Other" box no longer sends during a Korean (IME) composition.
- Question card: an empty "Other" box says why the answer cannot be sent.

Full notes: [docs/releases/v1.1.2.md](docs/releases/v1.1.2.md)

## [1.1.1] - 2026-11-30

### Added
- Question card: a "Chat about this" button declines the question so you can talk first.
- Reading view: each paste card has a name such as PASTED1, and the sent text wraps it in matching tags.
- Reading view: typing `/` in the middle of a message lists skills and custom commands.

### Changed
- Mermaid: "Enlarge" opens a dialog that scales the diagram to the window.
- Answer screens follow an emphasis order: conclusion, actions, evidence, labels.
- Warnings have a thin left line and an icon, and the agent uses them for risks only.
- The up and down marks under a number are neutral.
- Checks fold into one closed group below the evidence.
- Question card: the selected option is orange, and a second click clears it.
- Question card: "Other" is selected when you click it, and Enter in its box sends the answer.
- Child sessions put the conclusion first and add no separate report.

Full notes: [docs/releases/v1.1.1.md](docs/releases/v1.1.1.md)

## [1.1.0] - 2026-11-30

### Added
- Reading view: read answers and reply in one place, with the terminal on the right.
- Answer screens: a title, key numbers, checks, warnings and foldable evidence, with line graphs, bars and range bars.
- Mermaid diagrams, with code view, copy and enlarge.
- Question cards for AskUserQuestion, with an "Answer in terminal" button.
- Drag and drop: images attach, and other files insert their paths.
- Long pastes fold into a card.
- Text the app wants to insert waits in a strip above the input until you send it.
- Keyboard: `/` moves the cursor to the input, Esc stops a running turn, and an ended session restarts from the reading view.
- Maru can choose the squad for a child session it opens.
- A child session opened without a dialog is marked in the list until you look at it.
- Contributors: `docs/specs/` holds one short spec per domain, with `@MX` tags and `scripts/test-mx.sh`.

### Changed
- An approved folder opens a child session without asking again. Maru asks again after the folder is recreated, its `.claude/settings.json` or `.claude/settings.local.json` changes, or you remove it from Settings.
- The Open button no longer requires scrolling to the end of the brief.
- The app uses one dark palette. Orange stays for the logo, level, primary buttons and active state.
- The root `CLAUDE.md` is shorter, with folder-level instructions in `app/CLAUDE.md` and `scripts/CLAUDE.md`.

### Security
- Text inside an answer screen is untrusted. The app draws it as plain text and its buttons only fill the input box.
- Mermaid runs in an isolated frame with no network access.
- The app signs an answer to a question card, and the hook rejects an answer that another process wrote.
- The app does not answer Claude Code permission prompts for you.

Full notes: [docs/releases/v1.1.0.md](docs/releases/v1.1.0.md)

## [0.1.0] - 2026-11-17

Initial public release.

[Unreleased]: https://github.com/jamm0316/maru/compare/v1.10.0...HEAD
[1.10.0]: https://github.com/jamm0316/maru/compare/v1.9.5...v1.10.0
[1.9.5]: https://github.com/jamm0316/maru/compare/v1.9.4...v1.9.5
[1.9.4]: https://github.com/jamm0316/maru/compare/v1.9.3...v1.9.4
[1.9.3]: https://github.com/jamm0316/maru/compare/v1.9.2...v1.9.3
[1.9.2]: https://github.com/jamm0316/maru/compare/v1.9.1...v1.9.2
[1.9.1]: https://github.com/jamm0316/maru/compare/v1.9.0...v1.9.1
[1.9.0]: https://github.com/jamm0316/maru/compare/v1.8.3...v1.9.0
[1.8.3]: https://github.com/jamm0316/maru/compare/v1.8.2...v1.8.3
[1.8.2]: https://github.com/jamm0316/maru/compare/v1.8.1...v1.8.2
[1.8.1]: https://github.com/jamm0316/maru/compare/v1.8.0...v1.8.1
[1.8.0]: https://github.com/jamm0316/maru/compare/v1.7.3...v1.8.0
[1.7.3]: https://github.com/jamm0316/maru/compare/v1.7.2...v1.7.3
[1.7.2]: https://github.com/jamm0316/maru/compare/v1.7.1...v1.7.2
[1.7.1]: https://github.com/jamm0316/maru/compare/v1.7.0...v1.7.1
[1.7.0]: https://github.com/jamm0316/maru/compare/v1.6.2...v1.7.0
[1.6.2]: https://github.com/jamm0316/maru/compare/v1.6.1...v1.6.2
[1.6.1]: https://github.com/jamm0316/maru/compare/v1.6.0...v1.6.1
[1.6.0]: https://github.com/jamm0316/maru/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/jamm0316/maru/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/jamm0316/maru/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/jamm0316/maru/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/jamm0316/maru/compare/v1.1.8...v1.2.0
[1.1.8]: https://github.com/jamm0316/maru/compare/v1.1.7...v1.1.8
[1.1.7]: https://github.com/jamm0316/maru/compare/v1.1.6...v1.1.7
[1.1.6]: https://github.com/jamm0316/maru/compare/v1.1.5...v1.1.6
[1.1.5]: https://github.com/jamm0316/maru/compare/v1.1.4...v1.1.5
[1.1.4]: https://github.com/jamm0316/maru/compare/v1.1.3...v1.1.4
[1.1.3]: https://github.com/jamm0316/maru/compare/v1.1.2...v1.1.3
[1.1.2]: https://github.com/jamm0316/maru/compare/v1.1.1...v1.1.2
[1.1.1]: https://github.com/jamm0316/maru/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/jamm0316/maru/compare/v0.1.0...v1.1.0
[0.1.0]: https://github.com/jamm0316/maru/releases/tag/v0.1.0
