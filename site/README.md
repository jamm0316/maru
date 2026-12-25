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

- The first scene is one night on a ridge ("maru" is also Korean for a ridge). Scrolling gathers the lights into conversations, puts them out one by one, and settles them around Maru.
- The pinned window has nine screens (`.scr`), three for each chapter. They are HTML, not screenshots, so both languages stay sharp.
- "Ask Maru" is scripted. It takes no typed input, because it could not really answer.
- With reduced motion on, the first scene becomes one still picture with its four lines below.
- The violet, navy and rose light belongs to the sky only. Orange (`--attn`) means "waiting for you" and appears only inside the app pictures.

## Font

`assets/fonts/pretendard.woff2` is Pretendard Variable cut down to the characters in `copy.js` and `index.html`. After changing words, run `./make-font.sh <PretendardVariable.woff2>`. `check-copy.js` fails when a character is missing.

## Maru pictures

The logo, favicon, link preview (`og.png`) and the still dog (`maru-sit.webp`) come from `cd app && npx electron tools/make-icon.js`, the same tool that makes the Mac app icon. The moving dog is `assets/dog3d.js`, built from `app/renderer/mobile/dog3d.js` by `node make-dog.js`. Run it again when the source changes. One canvas moves between the four places it appears, because a page may hold few WebGL contexts.

## Copy check

    node check-copy.js

Verifies that every `data-i18n` key exists in both languages and that no key is unused, that the font covers every character, and that the dog matches its source.
