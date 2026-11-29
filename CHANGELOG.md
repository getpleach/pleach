# Changelog

All notable changes to `@getpleach/cli`. Versions follow [semver](https://semver.org); while in 0.x, minor versions may break, and every breaking change is listed.

## 0.1.0-beta.3

- `pleach doctor [dir]`: shows each slot with its status and whether its tool is found, report directories git must ignore, the binding hints `init` gives (e.g. Error Prone without `.mvn/jvm.config`), installed adapters and their capabilities, Node, git, `AGENTS.md` and the devcontainer. It runs no slot and changes no file; exit 0 when nothing needs fixing, 1 otherwise.
- `pleach init` lists every path git must ignore (`.pleach/` and test-report directories such as `target/surefire-reports/`), checked with `git check-ignore`.
- `pleach init` on Maven warns when the pom uses Error Prone and `.mvn/jvm.config` has no `--add-exports` lines (the build would fail with "An unknown compilation problem occurred").
- Getting-started guide: [`docs/getting-started.md`](docs/getting-started.md).

Not yet: `verify --changed-only`.

## 0.1.0-beta.2

- `pleach init [--binding java|react] [dir]`: writes a starting `pleach.json`, pinned to the running version. Detects Maven (`pom.xml`) or npm (`package.json`) and fills each slot whose tool is already configured; the others are `empty`, with a hint on what to add. It never changes other project files and never overwrites `pleach.json`. On Maven, `architecture-rules` runs the classes that import ArchUnit and `unit-tests` every other test class.
- A slot report can be a directory (`"path": "target/surefire-reports/"`): `verify` empties it before the slot and needs at least one report in it. Java projects with many test classes now work (#24).

Not yet: `pleach doctor`, `verify --changed-only`.

## 0.1.0-beta.1

First usable pre-release (milestone "v0.1 beta", not complete yet).

- `pleach verify`: runs the slots declared in `pleach.json` and writes `run.json`. Exit 0 pass, 1 checks failed, 2 misconfiguration. Contract: `core/slots.md`, `core/schemas.md`.
- `pleach install null|claude-code`: git hooks, and a Claude Code Stop hook that runs `verify` before Claude finishes.
- `pleach.json` can pin the Pleach version (`"pleach": "0.1.0-beta.1"`); hooks then run `npx @getpleach/cli@<version>`.
- Bindings for Java (Maven: Spotless, Checkstyle, Error Prone, ArchUnit, JUnit) and React/TypeScript (Prettier, ESLint, tsc, dependency-cruiser, Vitest); gitleaks and Semgrep as generic slots.
- Devcontainer template: pinned toolchain, outbound allowlist firewall, read-only protected paths.

Not yet: `pleach init`, `pleach doctor`, `verify --changed-only`, Java reports for more than one test class.

## 0.1.0-beta.0

Tagged but never published: the release workflow used `npm publish`, which a stage-only trusted publisher rejects. Same content as 0.1.0-beta.1.

## 0.0.1

Name placeholder.
