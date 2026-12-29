# Maru site

Static page. Plain HTML, CSS and JS. No build step, no network requests.

## Preview

    cd site
    python3 -m http.server

Open the address it prints (port 8000 by default).

## Set the links

The links live in `copy.js`, in the `MARU_LINKS` object at the top (`download` and `github`). Both are set to the current release and repository.

For a new release build, run `site/set-release.sh <path to dmg> <version>` from the repository root. It pins the version and the dmg's SHA-256 in `install.sh`; update the `download` link in `copy.js` yourself if the file name changed.

## How the page is built

`index.html` holds the structure, `copy.js` every string (Korean and English), `main.js` the scenes.

- Maru is the subject. The headings are lines Maru says, mostly about finished work: "All done." on the first screen, then "I found the cause and fixed it.", "Your draft is ready." and so on, and "What should I fetch next?" at the end. Claude appears only as a requirement and in the FAQ. The principles behind it are in the team knowledge database in Notion (marketing).
- The first screen says why, how and what, in that order: you give it several jobs and Maru does them at once, three kinds of work it does, and a small line for the Mac and the subscription. The line above the heading says what Maru is, because the heading alone does not.
- Below the words an app window (`.win`) does the three jobs: asked, at work, one question, all done. It plays once (`.live`, then `.t1` to `.t7` from `main.js`) and stays finished. Without scripts it is hidden, and with reduced motion it stands finished.
- Maru sits on that window with a scroll in its mouth: the finished work. `dog.hold` in `main.js` turns the scroll on, and `make-dog.js` adds it to the dog.
- The three moments (`#how`) each answer three questions: what happened (`.when`), what was said (`.b.me`) and what came back (`.res`, `.doc`). A visitor must see the problem and the finished work without knowing Maru. They show what came back from each job in the window. Each picture plays once when it comes into view (`.play.on`). With reduced motion the picture stands finished.
- The shop and the data are made up, and the page says so.
- What the page may promise: Maru splits up work, asks, remembers and reports back. Never "everything", "always", "only Maru" or a number of hours saved.
- Do not show Maru being corrected or told the same thing twice. The point of the page is that you don't have to.
- The download button is the way in, and nothing on the page needs a terminal. Under it, one small line for developers links to the one-line install in the repository README, with a note that it skips macOS's download check. Do not put the command itself on the page. The line is hidden on a phone.
- On a phone the download buttons send the page's address to the visitor's Mac, because a phone cannot open the dmg.
- App pictures are HTML, not screenshots, so both languages stay sharp.
- The light in the night sky is `pearl.js`, a WebGL picture that moves slowly and leans toward the pointer. It runs at half size and 30 frames a second, stops off screen, gets coarser and then still on a slow computer, and stands still with reduced motion. Without WebGL the plain glow (`.aura`) shows.
- The violet, navy, blue and rose light belongs to the sky only. Orange (`--attn`) means "waiting for you" and nothing else.

## Font

`assets/fonts/pretendard.woff2` is Pretendard Variable cut down to the characters in `copy.js` and `index.html`. After changing words, run `./make-font.sh <PretendardVariable.woff2>`. `check-copy.js` fails when a character is missing.

## Maru pictures

The logo, favicon, link preview (`og.png`) and the still dogs (`maru-sit.webp`, `maru-hold.webp`) come from `cd app && npx electron tools/make-icon.js`, the same tool that makes the Mac app icon. The moving dog is `assets/dog3d.js`, built from `app/renderer/mobile/dog3d.js` by `node make-dog.js`. Run it again when the source changes. One canvas moves between the three places it appears, because a page may hold few WebGL contexts.

## Copy check

    node check-copy.js

Verifies that every `data-i18n` key exists in both languages and that no key is unused, that the font covers every character, and that the dog matches its source.
