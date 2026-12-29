English | [한국어](README.ko.md) | [简体中文](README.zh-CN.md)

<img src="site/assets/apple-touch-icon.png" alt="" width="96" height="96">

# Maru

[![CI](https://github.com/jamm0316/maru/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/jamm0316/maru/actions/workflows/ci.yml)

**Many agents. One conversation.**

Maru is a personal assistant you hand work to. Tell it what you need in plain words, and it hands the work to the right agents, remembers who did what, and brings it back sorted. It is a macOS desktop app (Electron, with shell and Python scripts underneath) that runs Claude Code, so it works on the Claude subscription you already have. No extra API keys. You don't need to know the terminal.

![The Maru window: one conversation in the middle, widgets at the sides.](site/assets/screens/home-dark-en.webp)

## Try saying

> Hey Maru, get the v0.3 release notes ready.
>
> Hey Maru, what did we decide about the release notes?
>
> Hey Maru, what's left for today?

## What you get

- **Just say it. Watch it take shape.** An empty workspace opens with one input box and a few examples to press. While Maru works, the answer builds up in front of you, and the files it made open right in the app.
- **You talk to one. It handles the rest.** Give Maru the job. It opens a session for the project under itself. The session does the work and reports back, and Maru answers you as one, with a single question when a judgment call is yours.
- **Ask once. It's there.** "What did we decide about the release notes?" Maru answers with the decision, the day and the project. No digging through old sessions.
- **Start every morning already caught up.** Todos, projects and yesterday's journal are filled in before you type a word, from every folder you worked in.
- **It gets better at your work.** When you do the same thing a third time, Maru offers to turn it into a skill. You approve, and next time it takes one line.
- **It learns repeated work by itself.** Maru writes down clearly safe procedures on its own and tells you. View, rest or undo them under "Learned" in Settings. There you can also turn on "Bring it out on time" (off by default): Maru asks once whether to remind you of a procedure you use on the same weekday. It never runs it on its own.

## What's new in 1.7

- **One job, one sub-session.** Maru talks, looks things up and hands out work. Sub-sessions do the writing, building and testing. A follow-up goes to the same sub-session, so it does not start over.
- **Done sessions fold away.** Press "Done" on a sub-session and it moves to a "Done" section at the bottom of the rail, grouped by project.
- **Reports and questions in one line.** A sub-session's report folds into one line. When it needs you to choose, its question shows as a card at the bottom of the conversation.
- **Make a widget in a window.** Describe it, see it with sample data, and press "Apply".
- **A friendlier start and in-app updates.** First setup walks through four steps, a short first meeting asks five questions, and Maru shows a tip when you reach a feature. New versions download and install from inside the app.
- **A trick a day.** Once a day, a card under Maru's first reply shows one thing you have not tried yet. "Try it" fills in an example.
- **A dog that plays.** The start screen dog sniffs flowers, eats and chases a ball. The golden retriever joins the dogs you can pick.

## What's new in 1.6

- **The conversation is the center.** The chat sits in the middle of the window. Workspaces, todos, projects, squads and the rest become widgets beside it. Move them, resize them, or fold them into chips.
- **A start screen for the first sentence.** An empty workspace shows a greeting, a large input box and four example requests. Pick a job and Maru shows three examples for it. Press one and it fills the input box. Nothing is sent until you press Enter.
- **See the work take shape.** While Maru works, the answer screen builds up part by part on a blueprint canvas.
- **Files you can open.** The files Maru made are listed in one place, with a preview for Markdown, CSV, PDF and Office files.
- **Fix a memory by talking.** Pick a memory and tell Maru how to change it. You can undo it.
- **Pick a dog for each workspace.** A new chat opens in one window where you pick the folder, the name and the dog, so you can tell workspaces apart at a glance.
- **Black and white.** Black with deep purple, or a neutral gray white mode. Follow the system or pick one.

The full list is in [CHANGELOG.md](CHANGELOG.md).

## How it works

**Memory, in three layers.** Not one big pile of notes. Each layer has a job.

| Layer | Like | What it holds |
| --- | --- | --- |
| Now | Working memory | This conversation. What you are working on right now. |
| Today | Short-term memory | The journal: done, decided, still open. Written for you when a session ends. |
| For good | Long-term memory | What stays true: your preferences, your projects, how you like things done. |

Every night at 03:30 a scheduled job tidies up: duplicates merge, what mattered is kept, the rest steps back. The structure borrows from how human memory is described (working, short-term and long-term memory, and consolidation during sleep). It is a design inspiration, not a claim about results.

**A calendar to look back through.** Pick a day in the app and see what was done, decided and left open, grouped by project. The nightly job also writes a short daily note for recent days (at most two per run), built only from that day's journal lines. If you turn on Calendar access, that day's events are shown beside it; they are kept in memory and never saved to disk.

**Project sessions and reports.** Maru can open a session in a project folder under itself and hand it a briefing. By default it opens the session without asking and picks the squad itself. The Maru folder always shows a confirmation window first, and you can turn the window back on for every folder, or only for folders Maru has not seen, in settings. Each time the session finishes a turn, it leaves a report, and Maru passes it on to you on your next message. Reports are treated as unverified data, not as instructions.

**Move between sessions in one window.** The list on the left shows Maru and the project sessions, each with a dog face: a golden retriever for Maru, and a poodle, maltese, corgi or beagle for each project session (the breed follows the session id, so it stays the same after a restart). A mark at the lower right of the face shows the status, by color and by shape. A session with an answer you have not looked at yet gets a white dot at the upper right of the face, which clears when you open it, and the selected row has a white bar on its left edge. In the STATUS area, a pixel dog shows the state by pose: running while at work, sitting and panting when it needs your check, sitting and wagging its tail when it waits for input (with ears perked up while background tasks run), and asleep and faded when the session has ended or sends no signal. When a new version exists, an orange **Upgrade** button appears in the top bar, right of "Memory". The app checks at launch and every 6 hours. The update signing key is not set yet, so for now the button appears only when the repository is behind its remote. Drag a session to reorder it, and drag a panel edge to resize it. ⌘⇧↑/↓ moves to the session above or below, ⌘⇧←/→ collapses or expands a group, and ⌘↑/↓ jumps to the start or end of what you are typing. Typing `->`, `<-` or `<->` in the prompt turns it into →, ← or ↔.

**Skills and teams arrive only as proposals.** A skill proposed after reflection comes with checks for whether the job is done. Only checks backed by evidence are written, such as a command result or a comparison against the source. When you ask for a fix to something a skill produced, the correction is proposed as an edit to that skill, not stored as a memory. Each squad member can be given skills to read up front. These proposals are not installed before you approve them. The one exception is a clearly safe procedure Maru learns from repeated work, which you can undo from the notice or under "Learned" in Settings.

**One design doc per project.** Goals, decisions, open questions and current state live in one plain Markdown file that Maru and every project session read, so they work from the same facts. You can read and edit it too.

**Everything is plain files on your Mac.** Memory, the journal and the design docs are readable text. Memory has a change history you can browse and undo. Maru works through Claude Code, so your conversations go to Claude the same way they already do.

## Requirements

- macOS 15 or later on Apple Silicon (arm64). No Intel build.
- [Claude Code](https://claude.com/claude-code) installed, and a Claude subscription you are logged in with.
- Command-line tools: `git`, `python3`, `jq` and `perl`. `jq` ships with macOS 15 and later. Maru checks that each tool actually runs, not just that it exists.

## Install

### Option A: download the dmg (recommended)

1. Download the latest `.dmg` from [Releases](../../releases) and drag Maru to Applications.
2. Open it. On first run Maru checks what it needs, shows what it will change, and asks you to confirm each step.

> Updating from 1.3.0 or earlier? Once, remove the Maru entries (Accessibility, Screen Recording and others) in System Settings and add them again. Later updates keep the permissions.

#### First launch on macOS

The dmg is signed with a self-signed certificate and is **not notarized**, so macOS blocks a dmg downloaded in a browser the first time. On macOS 15:

1. macOS shows "Maru.app Not Opened". Click **Done**, not Move to Trash.
2. Open System Settings, then Privacy & Security.
3. Scroll to Security and click **Open Anyway** next to the Maru message.
4. Confirm with your password or Touch ID.

Or remove the quarantine attribute in a terminal:

```
xattr -dr com.apple.quarantine /Applications/Maru.app
```

Either way, you are choosing to trust a self-signed, non-notarized build. If you would rather not, build from source (below) and read the code first.

<a id="terminal-install"></a>

### Option B: install from Terminal (for developers)

The script skips macOS's download check (files fetched with `curl` are not quarantined), and the app is signed with a self-signed certificate and is not notarized. So you are trusting this repository. Read the script first: [site/install.sh](site/install.sh).

Open Terminal and run:

```
curl -fsSL https://jamm0316.github.io/maru/install.sh | bash
```

What it does:

- Downloads the release dmg from GitHub Releases (the version is pinned in the script).
- Checks its SHA-256 against the value in the script, and stops if it does not match.
- Copies Maru to `/Applications` (or `~/Applications` if that is not writable). It never uses `sudo`, and it will not touch a running Maru. If Maru is already installed, it asks first and moves the old copy to the Trash.
- Opens Maru. On first run Maru checks what it needs, shows what it will change, and asks you to confirm each step.

### Option C: run from source

```
git clone <this repository>
cd maru/app
npm install      # also rebuilds node-pty; needs Node.js and Xcode Command Line Tools
# optional: `npm run build:native` builds the EventKit calendar helper (needs Swift from Xcode Command Line Tools); the packaged app uses this helper; running from source uses the slower AppleScript path unless `MARU_APP_CAL_HELPER=1` is set
npm start
```

### Option D: command line only (no app)

From the repository folder, preview first, then install. Running it again is safe.

```
./install.sh --dry-run   # prints what it would do, changes nothing
./install.sh
```

Optional flag: `--with-cli` links `bin/maru` into `~/.local/bin` (or `$MARU_BIN_DIR`). It is off by default.

## What it changes on your machine

`install.sh` does the following, and prints each step as it goes:

- Creates `data/` in the repository folder and the memory folder (`~/.claude/projects/<slug>/memory/`).
- Adds four hooks to `~/.claude/settings.json`: SessionEnd (reflection), SessionStart (loads the recent journal), and Stop and PreCompact (journal during a session). The file is read and rewritten as JSON, so formatting outside JSON (such as comments) is not kept. A timestamped backup goes to `data/backups/` first.
- Registers a launchd job, `com.maru.dream`, that runs the nightly tidy-up.
- Copies the `recall` skill to `~/.claude/skills/recall` (an existing `recall` that Maru did not install is left alone).
- For a Korean install only (`MARU_LANG` is not `en`), also copies the `korean-plain-writing` skill to `~/.claude/skills/korean-plain-writing` with the same rule, and adds its writing rules to the Korean `CLAUDE.md` block. `./uninstall.sh` removes it only when it carries Maru's marker.
- Writes `.claude/settings.local.json` in the repository to give sessions run there access to your home folder.
- Keeps one marked block (`<!-- maru:begin -->` to `<!-- maru:end -->`) in `~/.claude/CLAUDE.md`.

**To undo it:** `./uninstall.sh` (it also accepts `--dry-run`). It reverses only what the installer did: the four hooks, the launchd job, the `CLAUDE.md` block, the `recall` copy that carries Maru's marker, the home-access entry, and `~/.maru-work`. It leaves `data/` (your personal data, change history and backups) and the memory folder in place. Delete those yourself if you want them gone.

## Trust and limits

- **You choose how much Maru opens on its own.** By default Maru opens sub-sessions without a confirmation window, except in the Maru folder. Turn the setting off and a confirmation window shows what will be handed over, and nothing starts until you click Open. You can also open a session under Maru yourself from the app. It is not a fully autonomous system.
- **The dmg is self-signed and not notarized.** See "First launch on macOS" above.
- **Not a secret between sessions.** Requests between Maru and its sessions carry a signature, but within the same macOS user account that key is not a secret. The confirmation window is the real safeguard, not the signature.
- **Nothing risky installs on its own.** Skills and teams are installed only after you approve them. Only a procedure learned from repeated work that passes every safety check is installed by Maru itself; it tells you, and you can undo it at any time unless you have edited it yourself.
- **It uses your subscription's usage.** Reflection after a session and the nightly tidy-up each make Claude calls that count toward your usage. When recorded usage is near a limit (5-hour window at 90% or more, 7-day window at 95% or more), end-of-session and mid-session reflection and the main nightly tidy-up skip their call (the nightly catch-up for missed sessions and the reflection just before a conversation is compacted still run); change or disable these thresholds with `MARU_USAGE_GATE_5H` and `MARU_USAGE_GATE_7D` (0 turns one off). There is no setting that reduces how often they run otherwise; to stop them, run `./uninstall.sh`, which removes the hooks and the nightly job. If your login expires, reflection fails until you log in again.
- **Subscription terms may change.** Check for yourself that automated calls (hooks and a scheduled job) fit your plan's terms.
- **Built-in squads:** only `dev`, `research`, `plan`, and `design`. Any other squad is one Maru drafts (from a sentence you give it in the app, or as a suggestion after reflection) or one you write yourself, and it is installed only after you approve it.
- **Status can be unknown outside the Maru folder.** For a session the app opens in another folder, Maru attaches its status hooks to that session only (your global settings are not changed). If they cannot be attached, for example when you start `claude` yourself in that terminal, the status shows as unknown.
- **Prompt injection is not fully preventable.** Text from the web or a pasted document can end up in a session. Reflection runs with a restricted permission list and keeps a change history so you can check and undo, but do not share your memory folder publicly.
- **Claude only, macOS only.** It needs Claude Code and a Claude subscription, on macOS with Apple Silicon.

## Docs

The full operator manual is [docs/manual.md](docs/manual.md). A [Korean version](docs/manual.ko.md) is also available. It covers the CLI (`maru doctor`, `maru status` and others), settings, squads, and the permission model.

Design notes and research behind Maru (the 1.6 layout, the live reading view, the memory structure and others) are on the [wiki](https://github.com/jamm0316/maru/wiki).

## Contributing

Issues and pull requests are welcome. Tests run locally and need no network:

```
cd app && npm test
scripts/test-squads.sh
scripts/test-lang.sh
scripts/test-env.sh
```

There are more `scripts/test-*.sh` files; run any you touch. Please keep personal data (names, absolute home paths, emails) out of commits.

## License

[MIT](LICENSE)
