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
5. Run `bash site/set-release.sh app/dist/Maru-<version>-arm64.dmg <version>`. Then update the download file name in `site/copy.js`.
6. Commit the changes and push to `main`. Check that CI passes.
7. Run `gh release create v<version> app/dist/Maru-<version>-arm64.dmg --notes-file docs/releases/v<version>.md`.
8. Copy the contents of `site/` to the root of the `gh-pages` branch, commit, and push. The landing page is served from that branch.
