# Pleach

> *Pleaching*: the gardening technique of weaving branches along a frame so a plant grows only in the shape you intend.

**Pleach** is a framework for running coding agents in a trusted way. Trust does not come from the model: it comes from output that is cheap to verify.

> ⚠️ Pre-beta: usable from a checkout of this repo, not yet from npm (`@getpleach/cli@0.0.1` is a placeholder). See the [v0.1 beta milestone](https://github.com/getpleach/pleach/milestone/1).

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

## License

[MIT](LICENSE)
