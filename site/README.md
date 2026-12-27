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

- The page speaks to one person: someone who runs several things with Claude and loses track of what got done, what was decided and what's left. It leads with what they get, not with features. The principles behind it are in the team knowledge database in Notion (marketing).
- The first screen shows one plain request and the finished answer: the week on a sheet.
- "Your first week" (`#week`) shows how that sheet comes about. On a wide screen it is one pinned scene (`.pin`, set by `main.js`): scrolling moves the sky from Monday to Friday, each day adds a line to the sheet (`.sheet.grow`), and on Friday the same sheet moves into the chat as the answer (its place is held by `.sheet.slot`). On phones, windows under 1100 by 640 and with reduced motion the days stand one under the other.
- The shop, the person and the data are made up, and the page says so.
- What the page may promise: things get written down from chats held in Maru, and they can be missed. Never "everything", "always", "only Maru", a number of hours saved, or a weekly report that arrives by itself.
- Do not show Maru being corrected or told the same thing twice. The point of the page is that you don't have to.
- The page never asks for a terminal, as in the app. The one-line install lives in the repository README.
- On a phone the download buttons send the page's address to the visitor's Mac, because a phone cannot open the dmg.
- App pictures are HTML, not screenshots, so both languages stay sharp.
- The violet, navy, blue and rose light belongs to the sky only. Orange (`--attn`) means "waiting for you" and nothing else.

## Font

`assets/fonts/pretendard.woff2` is Pretendard Variable cut down to the characters in `copy.js` and `index.html`. After changing words, run `./make-font.sh <PretendardVariable.woff2>`. `check-copy.js` fails when a character is missing.

## Maru pictures

The logo, favicon, link preview (`og.png`) and the still dog (`maru-sit.webp`) come from `cd app && npx electron tools/make-icon.js`, the same tool that makes the Mac app icon. The moving dog is `assets/dog3d.js`, built from `app/renderer/mobile/dog3d.js` by `node make-dog.js`. Run it again when the source changes. One canvas moves between the three places it appears, because a page may hold few WebGL contexts.

## Copy check

    node check-copy.js

Verifies that every `data-i18n` key exists in both languages and that no key is unused, that the font covers every character, and that the dog matches its source.
