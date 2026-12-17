# Releasing Maru

This guide describes how Maru publishes a release.

## Release cadence

Maru ships patch releases once a week, in one batch. Fixes that reach `main` during the week collect in the Unreleased section of [CHANGELOG.md](CHANGELOG.md).

Two cases ship at once:

- A security fix.
- A bug that makes the app unusable: it does not start, it loses data, or auto-update breaks.

Skip the release in a week with no change to ship.

## Version numbers

Maru follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html). A release with only bug fixes raises the patch number. A release with a new feature raises the minor number.

## Changelog rules

- When you merge a change that users can see, add one line to the Unreleased section in the same change.
- At release time, rename the Unreleased section to `## [version] - date`. Then add a new, empty Unreleased section.
- Update the comparison links at the bottom of the file.

## Release steps

1. Move the Unreleased entries of `CHANGELOG.md` into a section for the new version. Write the release notes in `docs/releases/v<version>.md`.
2. Raise the version number in `app/package.json` and `app/package-lock.json`.
3. Run the tests. The commands are in [Set up and run the tests](CONTRIBUTING.md#set-up-and-run-the-tests).
4. Build the app with `cd app && MARU_SIGN_IDENTITY="Maru Self-Signed" npm run dist`. The fixed signing identity keeps the macOS permissions after an update. See [Code signing](CONTRIBUTING.md#code-signing).
5. Before you publish anything, open the built app on the Mac: `open app/dist/mac-arm64/Maru.app`. Check that the window appears and that the app does not show a main-process error. `node test.js` does not start Electron, so it cannot catch a crash at startup (see [the 1.9.4 startup crash](docs/wiki/Startup-Crash-1.9.4.md)). If the app does not start, stop here.
6. Run `bash site/set-release.sh app/dist/Maru-<version>-arm64.dmg <version>`. Then update the download file name in `site/copy.js`.
7. Commit the changes and push to `main`. Check that CI passes.
8. Sign the update files with `bash app/scripts/sign-release.sh app/dist/Maru-<version>-arm64.dmg`. The script reads the private key from `MARU_UPDATE_KEY` (default `~/.maru-release/update-signing-key.pem`, mode 600) and writes `SHA256SUMS` and `SHA256SUMS.sig` next to the dmg. It checks the signature against `maru.updatePublicKey` in `app/package.json` and fails if they do not match. Keep a backup of the private key outside the repository, for example in a password manager. Without it, no later release can update installed apps.
9. Run `gh api user -q .login` in the repository folder. Check that it prints the repository owner's account. If `gh` has more than one account, another account can be active, and `gh release create` then fails with 404. Then run `gh release create v<version> app/dist/Maru-<version>-arm64.dmg app/dist/SHA256SUMS app/dist/SHA256SUMS.sig --notes-file docs/releases/v<version>.md`. The app installs an update only when all three files are in the release.
10. Copy the contents of `site/` to the root of the `gh-pages` branch, commit, and push. The landing page is served from that branch.
