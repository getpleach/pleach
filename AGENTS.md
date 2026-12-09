# AGENTS.md

Instructions for coding agents working on this repository. This file is the source of truth. Claude Code (v2.1.281+) reads it directly, so there is no `CLAUDE.md`. Do not copy rules into agent-specific files: an agent that cannot read `AGENTS.md` gets a file that only imports it.

## What this is

Pleach is a framework for running coding agents in a trusted way: trust comes from output that is cheap to verify, not from the model. The project is in the design phase. Read [`docs/design.md`](docs/design.md) before any non-trivial change; it holds the principles, the proposed architecture and the next steps.

Current state: 0.1 (milestone "v0.1.0"); next are the milestones v0.2 and v0.3. The CLI runs `pleach init`, `pleach verify`, `pleach install`, `pleach doctor` and `pleach stats`; releases are published as `@getpleach/cli` (see `CHANGELOG.md`).

## Layout

- `.devcontainer/`, `devcontainer/` — sandbox for this repo, and the reusable template it is built from (see `devcontainer/README.md`).
- `.github/workflows/release.yml` — publishes to npm on a version tag, after approval in the `release` environment.
- `.github/workflows/ci.yml` — CI: `npm test` on Node 22/24/26 and `verify` on both samples, for every pull request.
- `.github/workflows/dependencies.yml` — the `dependencies` slot on both samples, weekly and on demand.
- `brand/` — logo, favicon, avatar, social preview and animated mark, all built by `node brand/build.js` (see `brand/README.md`); `bin/pleach.js` holds the ASCII mark.
- `bin/pleach.js` — CLI (Node >= 22, CommonJS, no dependencies); dispatches to the scripts below.
- `core/slots.md` — slot contract, status values and slot list (language/agent-agnostic core).
- `core/schemas.md`, `core/schemas/*.schema.json` — JSON Schemas for the project config (`pleach.json`) and `run.json`.
- `core/verify.js` — `verify` script (Node, no dependencies); tests in `test/`.
- `core/findings.js` — reads a failed slot's report, for the findings `verify` prints.
- `core/doctor.js` — `pleach doctor`: reads the project setup, runs no slot, writes nothing.
- `core/agents.js` — finds and reads the `AGENTS.md` files of a project, for `pleach doctor` and `pleach install`.
- `core/stats.js` — `pleach stats`: summarises `history.jsonl`, the one-line-per-run record `verify` keeps.
- `bindings/java/`, `bindings/react/` — helpers that turn a tool's output into a slot report, each binding's `init.js` (which tools fill which slot) and `dependencies.js` (the dependencies a manifest declares).
- `bindings/init.js` — `pleach init`: writes a starting `pleach.json`, never other project files.
- `adapters/` — `null` (git hooks), `claude-code` and `goose` (Stop hooks) adapters, installed with `pleach install` (see `adapters/README.md`).
- `examples/java/`, `examples/react/` — tiny sample projects filling all core slots (see `examples/README.md`).
- `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `.github/ISSUE_TEMPLATE/`, `.github/pull_request_template.md` — for contributors; `CONTRIBUTING.md` points back here.
- `docs/getting-started.md` — user guide: from an existing project to a green `verify`, hooks and CI.
- `docs/principles.md` — which design principles each binding checks, and which stay prose.
- `docs/design.md` — design notes. Items marked **(proposed)** are starting points, not decisions.
- `package.json` — npm package `@getpleach/cli`.

## Commands

- `npm test` — tests for `core/verify.js`, `pleach doctor`, `pleach stats`, `pleach init` and `adapters/` (Node's built-in test runner). Run before every commit.
- `node bin/pleach.js --help` — smoke test of the CLI.
- `node ../../bin/pleach.js verify` from `examples/java` or `examples/react` — run the samples (needs gitleaks and semgrep, or run inside the devcontainer; see `examples/README.md`). Run after changing `core/verify.js` or `bindings/`. A sample's `pleach.json` must stay what `pleach init` generates for it (tested).

## Rules

- **Do not turn proposals into decisions.** If a change settles something marked **(proposed)** or listed in "Open questions" in `docs/design.md`, say so and ask first.
- **No new dependencies** without asking: a new dependency is a T2 change (see `docs/design.md` §5).
- **Protected paths.** `.github/`, `.devcontainer/` and `devcontainer/` are read-only inside the devcontainer; changing them is a T2 change (`docs/design.md` §5, §13). Do not work around it.
- **Agent-agnostic.** Anything that matters lives in the repo (this file, scripts, CI), never only in one agent's config.
- **Constraints over prose.** When a correction repeats, propose a check (script, hook, CI step) instead of adding a rule here.
- Keep `bin/pleach.js`, `bindings/init.js`, `core/verify.js`, `core/doctor.js`, `core/stats.js`, `adapters/install.js` and `adapters/claude-code/stop-hook.js` executable (`chmod +x`).
- `core/verify.js` stays dependency-free; tool dependencies belong to the projects (and samples) that use them.
- Write code, docs and commit messages in English.

## Releases

- Releasing is a human decision (T2). Agents prepare the release PR (version in `package.json`, `CHANGELOG.md`) but never create version tags or publish.
- After the PR is merged, a maintainer tags the merge commit on `main` (`git tag v<version>`, pushed), then approves the `release` job. The job only stages the version (`npm stage publish`); it goes live when a maintainer approves it on npmjs.com with 2FA.

## Git

- Work on a branch off `main`; never commit directly to `main`.
- Commit only when asked. Do not push unless asked.
