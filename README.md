<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo-dark.svg">
    <img alt="Pleach" src="brand/logo.svg" width="330">
  </picture>
</h1>

> *Pleaching*: the gardening technique of weaving branches along a frame so a plant grows only in the shape you intend.

**Pleach** is a framework for running coding agents in a trusted way. Trust does not come from the model: it comes from output that is cheap to verify.

> Version 0.3: it works on Java/Maven and React/TypeScript projects, and is still 0.x, so a minor version may break (see the [CHANGELOG](CHANGELOG.md)). What comes next is in the [milestones](https://github.com/getpleach/pleach/milestones).

## Getting started

You need Node >= 22 and git, plus [gitleaks](https://github.com/gitleaks/gitleaks) and [Semgrep](https://semgrep.dev) (e.g. `brew install gitleaks semgrep`), and whatever your project builds with (JDK and Maven, or npm).

From the root of a Maven or npm project in a git repository:

```sh
npx @getpleach/cli init
```

`init` writes `pleach.json`, pinned to the exact Pleach version, and prints the next commands with that version. It never changes other files. For each slot (format, static analysis, architecture rules, unit tests, secrets, SAST) it uses the tool your project already has; a slot with no tool is left `empty` with a hint on what to add, and `verify` fails until every slot runs. The samples in [`examples/`](examples) show a complete setup for Java (Spotless, Checkstyle, Error Prone, ArchUnit, JUnit) and React/TypeScript (Prettier, ESLint, tsc, dependency-cruiser, Vitest).

Then, with the version `init` printed:

```sh
npx @getpleach/cli@<version> verify          # exit 0 pass, 1 a check failed, 2 misconfigured
npx @getpleach/cli@<version> install null    # run verify on every commit and push (once per clone)
npx @getpleach/cli@<version> doctor          # what is set up, and what to fix before verify can pass
npx @getpleach/cli@<version> stats           # past verify runs: who launched them, which checks fail, Stop hook blocks
```

Add `.pleach/` (reports and `run.json`) to `.gitignore`. Optional:

- `install claude-code` adds a Stop hook to `.claude/settings.json`, so Claude Code keeps working until `verify` passes; `install goose` does the same for goose (`.agents/plugins/pleach/`) and `install antigravity` for Antigravity (`.agents/hooks.json`) ([`adapters/`](adapters/README.md)).
- Run the agent in the [devcontainer](devcontainer/README.md): outbound network allowlist, read-only protected paths.
- Run `verify` in CI too.

Step by step, with the extra files each binding needs and where to look when a slot fails: [Getting started](docs/getting-started.md). Which design principles become checks, and which stay in `AGENTS.md`: [Principles as checks](docs/principles.md).

Found a bug or a confusing step? [Open an issue](https://github.com/getpleach/pleach/issues/new).

## Principles

- **Constraints over prose.** Deterministic checks (types, lint, architecture rules, tests) beat instructions the agent may ignore.
- **Ratchet.** Every correction repeated in review becomes a check.
- **One `verify`, everywhere.** The same gates run in the agent loop, pre-commit, CI and pull request review.
- **Executable specs.** Acceptance criteria are tests, not documents that drift.
- **Evals by design.** Measured outcomes (hidden acceptance tests, mutation score, interventions), not impressions.
- **Security by design.** Sandboxed, least-privilege, protected paths.

## Design

- **Agent-agnostic core** (`AGENTS.md`, git hooks, CI, devcontainer) with thin adapters per agent.
- **Language-agnostic slots** (format, static analysis, architecture rules, tests, mutation, ...) filled by language bindings.
- **Required core, optional modules** — use only what your project needs.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md). Report vulnerabilities privately ([SECURITY.md](SECURITY.md)).

## License

[MIT](LICENSE)
