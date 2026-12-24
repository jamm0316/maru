# Maru site

Static page. Plain HTML, CSS and JS. No build step, no network requests.

## Preview

    cd site
    python3 -m http.server

Open the address it prints (port 8000 by default).

## Set the links

The links live in `copy.js`, in the `MARU_LINKS` object at the top (`download` and `github`). Both are set to the current release and repository.

While a link is empty, its button shows the quiet "Coming soon" style and has no href.

For a new release build, run `site/set-release.sh <path to dmg> <version>` from the repository root. It pins the version and the dmg's SHA-256 in `install.sh`; update the `download` link in `copy.js` yourself if the file name changed.

## Video and posters

Copy these from `promo/out` into `site/assets/`:

- `maru-promo.mp4` and `poster.png` (English)
- `maru-promo-ko.mp4` and `poster-ko.png` (Korean)

Until they exist, the page shows a placeholder with the logo. The first paint of the page depends on JavaScript, because all text lives in `copy.js`.

## Maru pictures

The logo, favicon, link preview (`og.png`) and the dog stills (`maru-*.webp`) come from `cd app && npx electron tools/make-icon.js`, the same tool that makes the Mac app icon. The moving dog in the hero is `assets/dog3d.js`, a copy of `app/renderer/mobile/dog3d.js`. Copy it again when the source changes.

## Copy check

    node check-copy.js

Verifies that every `data-i18n` key exists in both languages and that no key is unused. It also checks that the dog copy matches its source.
