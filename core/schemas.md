# Schemas: config and `run.json`

> Status: **draft**. Step 3 of "Suggested next steps" in [`docs/design.md`](../docs/design.md). Builds on [`slots.md`](slots.md). Everything marked **(proposed)** is a starting point, not a decision.

Two JSON Schemas (draft 2020-12) are the source of truth; this page explains them.

| Schema | Describes | Written by | Read by |
|---|---|---|---|
| [`schemas/config.schema.json`](schemas/config.schema.json) | a project's slots and how each is filled | humans (T2 change, protected path) | `verify`, `pleach doctor` |
| [`schemas/run.schema.json`](schemas/run.schema.json) | one `verify` run | `verify` | humans, CI, benchmark, decision layer |

Both carry `"version": 1`. A breaking change bumps it.

## Config

File: `pleach.json` at the project root. JSON, so `verify` reads it with no parser dependency. Full examples: [`examples/java/pleach.json`](../examples/java/pleach.json), [`examples/react/pleach.json`](../examples/react/pleach.json).

```json
{
  "version": 1,
  "bindings": ["java"],
  "reportsDir": ".pleach/reports",
  "slots": {
    "format": { "status": "native", "command": "node \"$PLEACH_BINDINGS/java/spotless-check.js\" .pleach/reports/format.json", "report": { "format": "json" } },
    "static-analysis": { "status": "native", "command": "mvn -q -B checkstyle:check compile", "report": { "format": "sarif" } },
    "architecture-rules": { "status": "native", "command": "node \"$PLEACH_BINDINGS/java/surefire-report.js\" .pleach/reports/architecture-rules/ ArchitectureTest", "report": { "format": "junit-xml", "path": ".pleach/reports/architecture-rules/" } },
    "unit-tests": { "status": "native", "command": "node \"$PLEACH_BINDINGS/java/surefire-report.js\" .pleach/reports/unit-tests/ '!ArchitectureTest'", "report": { "format": "junit-xml", "path": ".pleach/reports/unit-tests/" } },
    "secrets": { "status": "generic", "command": "gitleaks dir src --config \"$PLEACH_BINDINGS/gitleaks.toml\" --exit-code 1 --report-format sarif --report-path .pleach/reports/secrets.sarif", "report": { "format": "sarif" } },
    "sast": { "status": "empty" },
    "mutation": { "status": "native", "required": true, "run": "on-demand", "command": "node \"$PLEACH_BINDINGS/java/pit-report.js\" .pleach/reports/mutation.json", "report": { "format": "json" } }
  }
}
```

Optional `"canary": { "trailer": "Pleach-Canary", "value": "heron" }` names a commit trailer that `AGENTS.md` asks for, with its value: `verify` warns about commits that lack it (see `canary` below).

Optional `"pleach": "x.y.z"` pins the Pleach version: `verify` refuses to run with any other, and `pleach install` writes hooks that run `npx @getpleach/cli@x.y.z`.

Rules the schema enforces:

- All six core slots must be declared, even if `prose-only` or `empty`: a gap is written down, never implied.
- `native` / `generic` need `command` and `report`; `prose-only` needs `prose` (where the instruction lives) and no `command`; `empty` has neither.
- Report format is one of `junit-xml`, `sarif`, `json`.

Rules `verify` enforces (not expressible in the schema):

- Core slots are always required; `required: false` on a core slot is a misconfiguration (exit `2`).
- `run` is `always` (default) or `on-demand`. An on-demand slot runs only when named with `--slot`; otherwise `run.json` lists it with `outcome: not-run` and `run: on-demand`, and it does not decide the result, even when required. Core slots always run (`run: on-demand` on one is exit `2`).
- `changedOnly` (on a `native` or `generic` slot) is the command `verify --changed-only` runs instead of `command` when some changed file still exists; it checks only the files listed in `$PLEACH_CHANGED_FILES` and writes the same report. In `run.json` such a slot has `changedOnly: files`; when nothing changed, every slot has `outcome: not-run` and `changedOnly: unchanged`, and does not decide the result.
- A core slot that is `prose-only` or `empty` fails `verify` (see `slots.md`). In the example above `sast: empty` makes `verify` fail until it is filled.
- Default report path is `<reportsDir>/<slot>.<ext>` (`.xml`, `.sarif`, `.json`) **(proposed)**.
- Two slots cannot share a report path (exit `2`): `verify` empties a slot's report before it runs, so the second slot would delete the first one's.
- A report path ending in `/` is a directory of reports, e.g. one JUnit file per test class. `verify` empties it before the slot runs and needs at least one `*.<ext>` file in it afterwards (for SARIF also `*.sarif.json`). It must be a build output: inside the project, ignored by git, with no tracked file, and not holding `reportsDir` (otherwise exit `2`, before any slot runs).

## `run.json`

Written to `<reportsDir>/run.json` **(proposed)** at the end of every `verify` run, also on failure.

```json
{
  "version": 1,
  "id": "6f1c2e0a-8b4d-4c3e-9a7f-2d5b1e8c4a90",
  "startedAt": "2026-11-29T10:00:00Z",
  "finishedAt": "2026-11-29T10:01:12Z",
  "tool": { "name": "pleach", "version": "0.1.0" },
  "git": { "commit": "838ea3a", "branch": "feature/x", "dirty": false },
  "options": { "changedOnly": false },
  "context": { "trigger": "agent", "agent": "claude-code", "adapter": "claude-code", "tier": "T1" },
  "slots": [
    { "name": "unit-tests", "status": "native", "required": true, "outcome": "fail", "exitCode": 1, "durationMs": 41000,
      "report": { "format": "junit-xml", "path": ".pleach/reports/unit-tests.xml" },
      "summary": { "total": 120, "failed": 2 } },
    { "name": "sast", "status": "empty", "required": true, "outcome": "not-run" }
  ],
  "deletedTests": { "base": "17394a0", "files": [] },
  "newDependencies": { "base": "17394a0", "packages": [
    { "manifest": "package.json", "name": "left-pad", "registry": { "status": "recent", "registry": "registry.npmjs.org", "firstPublished": "2026-11-20T08:00:00Z" } }
  ] },
  "result": { "outcome": "fail", "exitCode": 1 }
}
```

Rules `verify` guarantees (not expressible in the schema):

- `result.exitCode` is the process exit code: `0` ⇔ `outcome: pass`, `1` ⇔ `fail`, `2` ⇔ `error`.
- `pass` only if every required slot has `outcome: pass`. A required slot with `not-run` because it is `prose-only`/`empty` counts as a failure.
- A slot's `outcome` comes from its exit code (`0` pass, `1` fail, `2` or anything else error). A missing report, or one that contradicts an exit `0` ([`slots.md`](slots.md), Contract), makes it `error`.
- `deletedTests` lists the test files (`src/test/`, `__tests__/`, `*.test.*`, `*.spec.*`) deleted since `base`, committed or not. It is a warning and never changes the result. `base` is where the branch left `origin/$GITHUB_BASE_REF`, `origin/HEAD`, `origin/main` or `origin/master` (the first one found), otherwise `HEAD`: then only uncommitted deletions show. In CI, fetch the history (`fetch-depth: 0` with `actions/checkout`). A test moved without `git add` counts as deleted.
- `newDependencies` lists the direct dependencies added since the same `base`, committed or not, for the project's `bindings`. It is a warning and never changes the result. Java: every `groupId:artifactId` in a `pom.xml` (dependencies, plugins, parent, annotation processors), without resolving properties. React: the dependency fields of `package.json`; one that moves from the registry to git, a URL, a path or an alias is new. Version changes, lockfiles, transitive dependencies, npm `overrides` and Maven `<repository>` entries are not looked at.
- Each new dependency's `registry` says what its registry answered (slopsquatting): `found`, `missing` (not there: a made-up name?), `recent` (npm: first published less than 30 days ago, `firstPublished`), or `unchecked` with a `reason` (not from a registry, no answer in 5 s, an error status). It never changes the result either. The registry is the one the package manager would use: npm's from `.npmrc` (the user's, then the project's, a scope's own first) or `npm_config_registry`, otherwise registry.npmjs.org; Maven's is the mirror of `central` in `~/.m2/settings.xml`, otherwise Maven Central. Only the names of new dependencies are sent, and only when there are some.
- `canary` is there only when the config sets `canary`. It lists the commits between the same `base` and `HEAD`, merges left out, with no `trailer` trailer of exactly `value` (the name in any case, the value trimmed): an agent that lost its instructions stops adding it. A detector, not a prevention: a warning that never changes the result. The text output names the trailer, not its value. Uncommitted work has no message yet, so the `pre-commit` hook cannot see it; `pre-push`, CI and the agent Stop hooks do, once the commit is made. With no remote branch to compare with, `base` is `HEAD` and no commit is checked. It needs git 2.24 or later; when `git log` fails or git is older, `canary` has a `reason`, no commits, and the text output says it was not checked.
- In the text output on GitHub Actions (`GITHUB_ACTIONS=true`), the warnings are `::warning::` annotations, shown on the run's page.
- `context` is optional: a run triggered by a git hook with no agent is still a complete run.
- `verify` writes `context.trigger`: `PLEACH_TRIGGER` when set (one of the schema's values; anything else is exit `2`), `ci` when `CI` is set and not `false`, otherwise `manual`. The installed hooks set `pre-commit`, `pre-push` and `agent`. The other `context` fields are not written yet.

## `history.jsonl`

`verify` appends one line per run to `<reportsDir>/history.jsonl` and keeps the most recent 1000; `pleach stats` reads it. Local to the clone (inside `reportsDir`, which git ignores), never sent anywhere. A line is a summary of `run.json`, not a copy:

```json
{"id":"6f1c2e0a-…","startedAt":"2026-11-29T10:00:00Z","durationMs":72000,"trigger":"agent","version":"0.1.0","commit":"838ea3a…","dirty":true,"changedOnly":true,"outcome":"fail","slots":{"format":["pass",1200],"unit-tests":["fail",41000]}}
```

- `slots` maps each slot that ran (not `not-run`) to `[outcome, durationMs]`.
- `changedOnly` and `only` (the slots named with `--slot`) appear only when used.
- `warnings` appears only when the run printed one: `deletedTests` (files), `newDependencies` (`"<manifest> <name>"`) and `canary` (commits without the trailer), each only when not empty. Names rather than counts, because a warning repeats on every run of its branch; `pleach stats` counts the distinct ones. "Canary not checked" is not recorded: it is about the setup, not the change.
- A run that stops on a misconfiguration before its slots run (exit `2` from the config checks) writes no line. Failing to write the history is a warning: it never changes `verify`'s result.

## Open questions

- Benchmark metrics from `docs/design.md` §12 (iterations, tokens, human interventions, later reverts) describe an agent *task*, not a `verify` run. Proposal: a separate benchmark record that references one or more `run.json` by `id`, rather than growing this schema.
- Where the decision layer records its proposal and the human decision (shadow mode).
