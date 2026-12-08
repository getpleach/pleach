# Contributing to Pleach

Thanks for helping. Pleach is young (0.x): bug reports from real projects are the most useful contribution right now.

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md). Security problems go through a private report, never a public issue: see [SECURITY.md](SECURITY.md).

## Before you start

- Read [`AGENTS.md`](AGENTS.md). It is written for coding agents, but its rules apply to every contributor, human or agent.
- For a non-trivial change, read [`docs/design.md`](docs/design.md) and open an issue first. Items marked **(proposed)** and the "Open questions" there are not settled: say so in the issue when your change would settle one.

## Setup

You need Node >= 22 and git. To run the samples you also need gitleaks, Semgrep, JDK 25 and Maven. The devcontainer (`devcontainer/README.md`) has all of them at pinned versions.

```sh
npm test                      # before every commit
node bin/pleach.js --help     # CLI smoke test
cd examples/java && node ../../bin/pleach.js verify    # after changing core/ or bindings/
cd examples/react && npm ci && node ../../bin/pleach.js verify
```

## Making a change

1. Branch off `main`. Nobody commits to `main` directly.
2. Keep the change small and focused. Add or update tests for new logic.
3. Write code, docs and commit messages in English.
4. Add a line under `## Unreleased` in `CHANGELOG.md` when users would notice the change.
5. Open a pull request and fill in the template. The CI checks must pass, and `main` must be up to date, before merging.

### How much review a change needs

Changes are classified by risk (`docs/design.md` §5):

| Tier | Examples | Review |
|---|---|---|
| T0 | tests, docs, refactoring covered by tests | green checks |
| T1 | a feature inside an existing module | green checks and a maintainer review |
| T2 | the slot contract or schemas, public CLI behaviour, security, **new dependencies**, `.github/`, `.devcontainer/`, `devcontainer/` | discuss in an issue first; a maintainer decides |

`core/verify.js` and the CLI have no runtime dependencies, and that is deliberate. Do not add one without agreeing on it in an issue first.

### Using a coding agent

Agent-written contributions are welcome. The person who opens the pull request is responsible for every line, so review the diff as if you had written it. Instructions for agents live only in `AGENTS.md`, never in a single agent's config.

## Releases

Maintainers release. A pull request that prepares a release only bumps `package.json` and `CHANGELOG.md`. See the "Releases" section of `AGENTS.md`.

## License

Contributions are licensed under the project's [MIT License](LICENSE). No CLA or sign-off is required.
