# Contributing to Maru

Thank you for your interest in Maru. This guide explains how to set up the project, run the tests, and send a change.

Read [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) before you take part. To report a security problem, read [SECURITY.md](SECURITY.md). Do not use a public issue for a vulnerability.

## Before you start

Maru needs the following tools:

- macOS 15 or later on Apple Silicon (arm64).
- Node.js. CI uses Node 26.
- Xcode Command Line Tools. The command `npm run build:native` needs Swift.

For a large change, open an issue first. Describe the change and wait for feedback before you write code.

## Set up and run the tests

Run these steps on a fresh checkout:

1. Run `cd app`.
2. Run `npm run build:native`.
3. Run `npm test`.

Run the build step first. If you skip it, `npm test` fails.

The tests use only Node built-in modules. You do not need `npm ci` or `npm install` to run them.

## Run the app from source

1. Run `cd app`.
2. Run `npm install`. This command also rebuilds node-pty.
3. Run `npm start`.

## Other test scripts

The repository root has more test scripts in `scripts/`. Examples:

- `scripts/test-squads.sh`
- `scripts/test-lang.sh`
- `scripts/test-env.sh`

Other `scripts/test-*.sh` files exist. Run the scripts that relate to the code you change. The tests need no network.

## Continuous integration

The workflow `.github/workflows/ci.yml` runs on Linux runners, for every pull request and every push to `main`. It has three jobs: `npm test`, `npm run lint` (ESLint, settings in `app/eslint.config.js`), and `scripts/test-mx.sh` with `scripts/test-devcheck.sh`.

A failed job shows as a red check, but the run itself ends as success, so that GitHub sends no failure email. Look at each check, not at the run result.

CI does not build the Swift helper or run the macOS-only tests. On a Mac, run `bash scripts/ci-local.sh` before you merge.

## Code signing

A build with no signing variable is ad-hoc signed. You do not need a certificate to contribute.

You can self-sign a build if you want. Use the script `app/scripts/make-sign-cert.sh` and the environment variable `MARU_SIGN_IDENTITY`. Requirement R10a in `docs/specs/app-shell.md` gives the details.

## Specs

The specs are in `docs/specs/`. The file `docs/specs/README.md` has a table. The table maps each area to its spec.

If your change alters behavior, update the matching spec.

## Pull requests

1. Make one topic per pull request.
2. Make sure the tests pass.
3. Update the matching spec if the behavior changes.
4. Update all three README files if the change is visible to users. The files are `README.md` (English, primary), `README.ko.md`, and `README.zh-CN.md`.
5. Keep personal data out of your commits. Personal data includes names, absolute home paths, and email addresses.
6. If the change is visible to users, add one line to the Unreleased section of `CHANGELOG.md`.

The pull request template lists these checks.

## Report a bug or suggest a feature

Open an issue and choose the bug report form or the feature request form. Search the existing issues first.

You can write an issue in English or Korean.

## Releases

Maru ships patch releases once a week, in one batch. The steps are in [RELEASING.md](RELEASING.md). The history of changes is in [CHANGELOG.md](CHANGELOG.md).

## License

Maru uses the MIT license. See the file `LICENSE`. Your contributions are under the same license.
