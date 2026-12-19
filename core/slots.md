# Slots

> Status: **draft**. Derived from [`docs/design.md`](../docs/design.md) §6. The open questions at the end are still undecided.

A **slot** is a capability with a contract. Bindings fill slots; `verify` runs them. An unfilled slot is **visible**, never silent.

## Contract

Every slot, whatever fills it, exposes:

| Part | Requirement |
|---|---|
| Command | a single command that runs the check non-interactively |
| Exit code | `0` pass, `1` the check found failures, `2` misconfiguration (tool missing, bad config) (mirrors `verify`) |
| Report | a machine-readable file in one of: JUnit XML, SARIF, JSON; or a directory of such files (e.g. one JUnit file per test class) |

The exit code decides pass/fail; the report explains it. A slot whose exit code and report disagree is a misconfiguration. After an exit `0`, `verify` reads the report and makes the slot an `error` when:

- a report file cannot be read in its format (empty, not JSON, not JUnit XML), or a SARIF file has no run;
- a JUnit test failed, or no test ran at all (no test is fine for a `changedOnly` command);
- the `format` report lists unformatted files.

SARIF results do not count: a tool's own threshold may let some through (e.g. PMD's `failurePriority`).

## Status values

Each slot in a project has exactly one status:

| Status | Meaning |
|---|---|
| `native` | filled by the language binding (e.g. ArchUnit for Java) |
| `generic` | filled by a language-agnostic tool (e.g. Semgrep) |
| `prose-only` | covered only by instructions in `AGENTS.md`; nothing enforces it |
| `empty` | not covered at all |

`verify` and `pleach doctor` report the status of every slot, so `prose-only` and `empty` are always visible. A **core** slot that is `prose-only` or `empty` fails `verify`.

## Slots

| Slot | Core? | Report format | Java binding | React/TS binding | Generic fallback |
|---|---|---|---|---|---|
| `format` | yes | JSON (list of unformatted files) | Spotless or Spring Java Format | Prettier | — |
| `static-analysis` | yes | SARIF | Error Prone, Checkstyle, PMD | ESLint (incl. size and complexity rules), `tsc --strict`, jscpd | Semgrep |
| `architecture-rules` | yes | SARIF or JUnit XML | ArchUnit | dependency-cruiser, eslint-plugin-boundaries | ast-grep |
| `unit-tests` | yes | JUnit XML | JUnit | Vitest + Testing Library | — |
| `secrets` | yes | SARIF | gitleaks | gitleaks | gitleaks |
| `sast` | yes | SARIF | Semgrep | Semgrep | Semgrep |
| `executable-spec` | optional | JUnit XML | Cucumber-JVM | Cucumber-js / Playwright BDD | Gherkin files |
| `mutation` | optional, on demand | JSON (score, survived mutants) | PIT | Stryker | — |
| `dependencies` | optional, on demand | SARIF | OSV-Scanner | OSV-Scanner | OSV-Scanner |
| `property-tests` | optional | JUnit XML | jetCheck | fast-check | — |
| `runtime-verification` | optional | JUnit XML | integration tests | Playwright (screenshots, traces, a11y) | — |
| `visual` | binding-specific | JUnit XML | — | Playwright visual comparisons | — |

### `executable-spec`

Gherkin scenarios a human wrote or approved (`docs/design.md` §8). A binding fills it when the project has Cucumber and scenarios to run, and marks it `required`: once there, they must pass. Undefined steps fail too. The `.feature` files are acceptance tests, so `pleach doctor` lists them among the gates that need a code owner.

### `property-tests`

Property tests can run in `unit-tests`, as on the pilot; a separate `property-tests` slot only when they need their own run and report (#50, #69).

### `mutation` report

The same JSON for every binding (`bindings/mutation-report.js`): `score` (0–100, detected / counted mutants), `total` (counted mutants), `byStatus` (count per status) and `alive` (the mutants no test catches: `status`, `file`, `line`, `mutator`, `description`; PIT adds `class` and `method`). Statuses use PIT's names; Stryker's map onto them (`Killed` → `KILLED`, `Survived` → `SURVIVED`, `NoCoverage` → `NO_COVERAGE`, `Timeout` → `TIMED_OUT`, `RuntimeError` → `RUN_ERROR`, `CompileError` → `NON_VIABLE`, `Ignored` → `IGNORED`). `NON_VIABLE` and `IGNORED` mutants never ran and are not counted. Pass/fail is the tool's own threshold (PIT `mutationThreshold`, Stryker `thresholds.break`), through the exit code.

### Binding-specific slots

Some slots exist only in some bindings (e.g. `visual`). A binding may declare extra slots; other bindings do not have to list them as `empty`. Only core slots are required everywhere.

## Relation to `verify`

`pleach verify [--slot <name>] [--changed-only] [--format text|json]` runs the slots and aggregates their results:

- exit `0`: all required slots pass; `1`: at least one failure; `2`: misconfiguration;
- an `on-demand` slot (e.g. `mutation`, too slow for every commit, or `dependencies`, whose result changes when an advisory comes out) runs only with `--slot <name>`; git hooks and the agent loop do not name it, so they skip it;
- `--changed-only` checks what changed in the working tree since `HEAD` (tracked changes and untracked files, within the project). With no change, no slot runs and `verify` passes. Otherwise a slot with a `changedOnly` command runs that instead of `command`, with `$PLEACH_CHANGED_FILES` (a file listing the changed files that still exist, one per line, relative to the project) and `$PLEACH_BASE` (the `HEAD` commit); every other slot runs whole. The `pre-commit` and agent Stop hooks (Claude Code, goose) use it; `pre-push` and CI run plain `verify`;
- the text output lists the first 10 findings of each failed slot under its line, from its report: SARIF results (errors first, suppressed ones left out), failed JUnit tests, unformatted files. Git hooks, CI and the agent Stop hooks show them too; `--format json` does not;
- one report (file or directory) per slot plus an aggregated `run.json` (schema: next step in `docs/design.md` §16).

Until the CLI exists, `verify` can be a script with the same contract.

## Open questions

- Where reports are written (e.g. `.pleach/reports/<slot>.<ext>`) and how `run.json` references them.
- How a project declares which optional slots it requires (config file, see `docs/design.md` §15).
- Whether `format` should report or fix (agents benefit from auto-fix; CI must only check).
