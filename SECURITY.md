# Security policy

Pleach exists to make running coding agents safer. A weakness in it can matter even when it looks small, so please report anything that lets a check be skipped, a protected path be written, or the sandbox be left.

## Reporting a vulnerability

Report it privately: **[open a private security advisory](https://github.com/getpleach/pleach/security/advisories/new)** (repository → Security → Report a vulnerability). Do not open a public issue or pull request for a vulnerability.

Include what you found, how to reproduce it, and the version (`npx @getpleach/cli@<version> --version`). We will acknowledge the report within a week, keep you updated, and credit you in the advisory unless you prefer otherwise.

## Supported versions

Pleach is 0.x. Only the latest release (the `latest` dist-tag on npm) gets fixes.

## In scope

- `pleach verify` reporting a pass it should not: exit codes, stale or missing reports.
- Installed hooks (`pleach install`) that can be bypassed silently, or that run code other than the pinned Pleach.
- `pleach init` or `verify` deleting or changing files outside what they document.
- The devcontainer template: escaping the network allowlist or the read-only protected paths, or gaining root.
- The release pipeline: publishing without the tag, environment and npm approvals.

Vulnerabilities in the tools a slot runs (Maven, ESLint, Semgrep and so on) belong to those projects.
