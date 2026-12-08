# Security policy

## Supported versions

Only the latest release receives security fixes. Releases are at https://github.com/jamm0316/maru/releases.

The project has one maintainer.

## Report a vulnerability

Use GitHub private vulnerability reporting. Do not open a public issue for a vulnerability.

1. Open the repository on GitHub.
2. Select the Security tab.
3. Select "Report a vulnerability".

You can also go directly to https://github.com/jamm0316/maru/security/advisories/new.

Include this information in your report:

- The affected Maru version.
- Your macOS version.
- The steps that show the problem.
- The impact of the problem.

## Known limits that are not vulnerabilities

The README section "Trust and limits" describes these limits. See [README.md](README.md).

- The dmg is not notarized.
- Requests between Maru and its sessions carry a signature. Inside one macOS user account, that key is not a secret. This fact alone is a known limit. It is not a vulnerability.
- Prompt injection through web text or pasted text is not fully preventable. This is a known limit.

## Disclosure

Keep your report private until a fix is released.
