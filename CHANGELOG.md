# Changelog

All notable changes to `@getpleach/cli`. Versions follow [semver](https://semver.org); while in 0.x, minor versions may break, and every breaking change is listed.

## Unreleased

- `secrets` and `sast` full-repo scan, and `on-demand` staleness in `pleach doctor`: `pleach init` now scans the full repository instead of only `src/` — `sast` runs `semgrep scan ... .` and `secrets` runs `bindings/gitleaks-scan.js`, which runs `gitleaks dir` over non-gitignored files only (`git ls-files --cached --others --exclude-standard`) so build outputs (`target/`, `.pleach/`) and local ignored `.env` files are skipped while tracked files and files outside `src/` are scanned; `pleach doctor` checks `gitleaks` on `PATH` for the wrapper and shows when each `on-demand` slot last passed (`last passed ...` or `--` `never passed`, from `history.jsonl`, without changing exit code) (#174).
- `pleach stats`: runs that checked no slot (such as `verify --changed-only` with no changes since `HEAD`) are counted in their own `nothing to check` column (`nothingToCheck` in `--format json`) instead of `pass`, including past runs in `history.jsonl`; `verify` prints `nothing changed, nothing checked` (or `nothing checked`) instead of `pass` in text output (#143).
- Stop hook: look up each failing slot's output by slot header instead of searching the split array with `indexOf`, so an earlier slot's output cannot misattribute a failing slot's tail (#160).
- `antigravity` adapter: `pleach install antigravity` adds a `"pleach"` `Stop` hook in `.agents/hooks.json` that runs `verify --changed-only` via `pleach stop-hook --format antigravity` and makes Antigravity continue on failure, like the Claude Code and goose hooks; `pleach doctor` shows it, flags a stale pin and lists `.agents/hooks.json` under Gate owners (#158).

## 0.3.0

`verify` is stricter: a slot that passed with an empty or contradictory report is now an error (exit `2`). And `history.jsonl` keeps the warnings, so `pleach stats` can count them.

Upgrading, after moving the pin to this version:

1. Run `pleach install` again for every adapter you use: the hooks have the version written in. `pleach doctor` flags hooks still on the old version.
2. Run `pleach verify` once. A slot that now ends in `error` passed with a report that shows no pass: fix the tool's output (for a test slot with no tests, add a test, or mark an optional slot `empty`).

- `verify` reads the report of a slot that exits `0`, and makes the slot an `error` when the report cannot be read in its format, a SARIF file has no run, a JUnit test failed or no test ran, or the `format` report lists unformatted files. Until now it only checked that the report existed. A test slot that passes with no tests (e.g. Vitest's `--passWithNoTests`) now fails: add a test, or mark an optional slot `empty`. SARIF results do not count, because a tool's own threshold may let some through.
- `history.jsonl` records `verify`'s warnings (deleted tests, new dependencies, commits without the canary trailer), which until now were only in `run.json`, overwritten by every run; `pleach stats` counts the distinct ones (#152).

## 0.2.1

Spring Java Format in the Java `format` slot. Upgrading, after moving the pin to this version: run `pleach install` again for every adapter you use (the hooks have the version written in). On a project formatted with Spring Java Format and an empty `format` slot, run `pleach init` in a copy, or copy the slot from its output.

- `pleach init` fills the Java `format` slot with Spring Java Format (`spring-javaformat-maven-plugin`) when the pom has it and no Spotless: `bindings/java/spring-javaformat-check.js` runs `spring-javaformat:validate` and writes the same JSON report as Spotless, with paths relative to the project.

## 0.2.0

New checks that do not depend on the benchmark: a canary for lost instructions, new dependencies looked up in their registry, code owners on the gates, and executable specs. `verify` now contacts the network: for each new direct dependency it asks the package manager's registry, sending only the names, and says "not checked" when there is no answer in 5 seconds. It never changes the result.

Upgrading, after moving the pin to this version:

1. Run `pleach install` again for every adapter you use: the hooks have the version written in. `pleach doctor` flags hooks still on the old version.
2. Optional: add a canary (`"canary"` in `pleach.json` and the matching line in `AGENTS.md`, see `docs/getting-started.md`), the `CODEOWNERS` lines `pleach doctor` prints, and, with Cucumber in the project, the `executable-spec` slot (run `pleach init` in a copy, or copy it from the samples).

- `verify` looks each new dependency up in its registry and marks it in the warning and in `run.json` (`registry`) when it is not found there, or, on npm, was first published less than 30 days ago: a name an agent made up, which someone may have registered (slopsquatting). It asks the registry the package manager would use (npm's `.npmrc` and `npm_config_registry`, the mirror of `central` in `~/.m2/settings.xml`), sends only the names of new dependencies, and says "not checked" when there is no answer in 5 seconds. It never changes the result (#99).
- `verify` checks a canary: with `"canary": { "trailer": "Pleach-Canary", "value": "heron" }` in `pleach.json`, and an instruction in `AGENTS.md` to end every commit message with `Pleach-Canary: heron`, it warns about the commits since the branch's base that lack it, a sign the agent lost its instructions, and lists them in `run.json` (`canary`). A detector, not a prevention: it never changes the result. `pleach doctor` checks that `AGENTS.md` holds the same `<trailer>: <value>` (#98).
- `pleach install` looks for `AGENTS.md` as `pleach doctor` does: a project in a subdirectory may use the repository's, so it no longer warns that there is none; and it warns about one that cannot be read (a directory, no permission), which agents miss (#118).
- `pleach doctor` shows who owns the gates in `CODEOWNERS` (`pleach.json`, baselines, CI, committed agent hooks, `AGENTS.md` and `CODEOWNERS` itself) and prints the lines to add for those without an owner. Information only: it never changes the exit code (#100).
- `pleach init` fills the optional `executable-spec` slot with Cucumber scenarios: Cucumber-JVM through a JUnit Platform suite class (left out of `unit-tests`), or `@cucumber/cucumber` with a `features/` folder. Once filled it is required. With Cucumber but nothing to run, the slot is written `empty`, with what to add. `pleach doctor` lists the `.feature` files among the gates that need a code owner. Both samples fill it (#97).

## 0.1.0

First release out of beta: `npx @getpleach/cli init` installs it without `@beta`. It is 0.x: a minor version may still break, and every breaking change is listed here.

Upgrading, after moving the pin to this version:

1. Run `pleach install` again for every adapter you use: the hooks have the version written in. `pleach doctor` flags hooks still on the old version.

- `pleach --help` starts with the name in plain ASCII and the version; no other output changes. The README shows the new logo (#95).
- `pleach init --new`: for a new project, also lists the stricter checks of `docs/principles.md` it does not have yet (size limits, duplicated code, mutation testing, coverage minimums, known vulnerabilities), with what to add. It writes the same `pleach.json` as without it (#66).
- Devcontainer: with `AGENT=claude-code`, Claude Code's install script is allowed explicitly, so the image keeps working when its Node version ships npm 12, which skips dependency install scripts unless allowed (#73).

## 0.1.0-beta.9

Upgrading, after moving the pin to this version:

1. Run `pleach install` again for every adapter you use: the hooks have the version written in. `pleach doctor` flags hooks still on the old version.
2. Optional, to check dependencies for known vulnerabilities: add an `osv-scanner.toml` and copy the `dependencies` slot from a fresh `pleach init`; it needs `osv-scanner` on PATH (#70).
3. React projects: to check duplicated code, add `jscpd` to `devDependencies` and copy the `static-analysis` command from a fresh `pleach init` (it now writes to the report directory `.pleach/reports/static-analysis/`). The old command keeps working (#67).

- React binding: duplicated code with [jscpd](https://github.com/kucherenko/jscpd) in the `static-analysis` slot, through its own SARIF report, as CPD does for Java. `pleach init` adds it when the project has jscpd; it checks JavaScript and TypeScript files, test files left out, and keeps to `.gitignore`. The slot's report is now a directory, with ESLint's in `eslint.sarif` (#67).
- New optional slot `dependencies`, on demand: known vulnerabilities and malicious packages in the dependencies, transitive ones too, with [OSV-Scanner](https://google.github.io/osv-scanner/) (`verify --slot dependencies`). `pleach init` adds it to projects with an `osv-scanner.toml`. It sends dependency names and versions to osv.dev, and existing projects do not get it on their own (#70).
- `verify` warns about direct dependencies added since the branch left the default branch, in the text output and in `run.json` (`newDependencies`): `package.json` with the `react` binding, `pom.xml` (plugins, parent and annotation processors too) with `java`. Names, not version changes. It never changes the result. In CI it needs `fetch-depth: 0`, like the warning about deleted tests (#84).
- On GitHub Actions, the text output gives this warning and the one about deleted tests as annotations, shown on the run's page (#84).
- `pleach init` writes a `report` object on one line only when it fits in 80 columns, as Prettier does, so a fresh `pleach.json` passes a Prettier `format` slot (#67).
- Devcontainer: OSV-Scanner 2.7.1, and `api.osv.dev` and `api.deps.dev` in the allowlist, for the `dependencies` slot. Both receive the names and versions of the dependencies: a private project may remove them (#70).

## 0.1.0-beta.8

Upgrading, after moving the pin to this version:

1. Run `pleach install` again for every adapter you use: the hooks have the version written in. `pleach doctor` flags hooks still on the old version.
2. Add `--config "$PLEACH_BINDINGS/gitleaks.toml"` to the `secrets` command in `pleach.json`, unless the project has its own gitleaks config (#72).
3. Java projects: in `static-analysis`, replace `mvn -q -B` with `mvn -B -Dorg.slf4j.simpleLogger.defaultLogLevel=warn` (#83).
4. CI: set `fetch-depth: 0` in `actions/checkout`, or the warning about deleted test files does not work there (#77).

- `verify` warns about test files deleted since the branch left the default branch, in the text output and in `run.json` (`deletedTests`). The tests that are left still pass, so no slot noticed. It never changes the result. In CI it needs the git history: `fetch-depth: 0` with `actions/checkout` (#77).
- `secrets` slot: gitleaks runs with `bindings/gitleaks.toml`, its default rules plus the new GitHub App installation tokens (`ghs_<app id>_<JWT>`, `GITHUB_TOKEN` in Actions too), which gitleaks 8.30.1 misses. Existing projects: add `--config "$PLEACH_BINDINGS/gitleaks.toml"` to the `secrets` command in `pleach.json`. A project with its own gitleaks config keeps it and copies the rule (#72).
- Stop hook (Claude Code and goose): when `verify` exits `2` but a required slot failed in the same run, the agent is blocked. Before, code that did not compile let it finish, because the test slots write no report. `pleach stats` counts these blocks (#78).
- `verify` lists the first 10 findings of each failed slot under its line: SARIF results as `file:line rule message`, failed JUnit tests, unformatted files. Some tools write them only in the report, so an agent blocked by the Stop hook could not see what to fix. `--format json` and `run.json` do not change (#76).
- Stop hook: the agent gets the last 30 lines of output of each slot that did not pass, instead of the last 60 lines of the whole run, which could belong to a slot that passed. `verify` prints `verify: running slot '<name>'` on stderr before each slot (#76).
- Java binding: Maven runs with log level `warn` instead of `-q`, which hid the compiler warnings: with `-Werror` the output only said "warnings found and -Werror specified". Existing projects: in `static-analysis`, replace `mvn -q -B` with `mvn -B -Dorg.slf4j.simpleLogger.defaultLogLevel=warn`, or regenerate `pleach.json` with `pleach init`; the test and mutation slots change with the pin.
- Java binding: `spotless-check.js` no longer lists Spotless's "... (52 more lines that didn't fit)" as an unformatted file.

## 0.1.0-beta.7

Upgrading, after moving the pin to this version:

1. Run `pleach install` again for every adapter you use: the hooks have the version written in, and they now tell `verify` who launched it (#62). `pleach doctor` flags hooks still on the old version.
2. Optional, Java projects: to check duplicated code, add the `cpd` execution of `maven-pmd-plugin` as in `examples/java`, then regenerate `pleach.json` with `pleach init` or change `static-analysis` by hand (#61).

- `verify` records who launched it in `run.json` (`context.trigger`): `PLEACH_TRIGGER` when set (the installed hooks set `pre-commit`, `pre-push` or `agent`), `ci` when `CI` is set, otherwise `manual`. An unknown `PLEACH_TRIGGER` is exit `2`. Reinstall the hooks to get it (#62).
- `verify` appends one line per run to `<reportsDir>/history.jsonl` (the last 1000 runs): trigger, result, version, commit, and each slot's outcome and duration. Local only; a write error is a warning, never a different result (#62).
- `pleach stats [--config pleach.json] [--format text|json]`: runs by trigger and by slot, Stop hook blocks (an `agent` run that failed), slots that never failed (#62).
- Java binding: duplicated code with PMD's CPD. `bindings/java/cpd-report.js` runs `pmd:cpd-check@cpd` and turns `cpd.xml` into `cpd.sarif` (CPD has no SARIF renderer), one result per duplication; exit `1` on a duplication, `2` when CPD wrote no report. With a `maven-pmd-plugin` execution `cpd` in the pom, `pleach init` adds it to `static-analysis`. `examples/java` uses it (#61).
- Samples: a rule against dependency cycles between top-level packages (ArchUnit `beFreeOfCycles` in `examples/java`, dependency-cruiser `circular` in `examples/react`) (#61).
- Docs: [`docs/principles.md`](docs/principles.md), which design principles become checks in each binding, which can only be approximated, and which stay in `AGENTS.md` and review (#61).
- Docs: the getting-started guide says which config file names a CommonJS project (e.g. Expo) needs for ESLint and Vitest.

## 0.1.0-beta.6

Upgrading, after moving the pin to this version:

1. Java projects: regenerate `pleach.json` with `pleach init` (or change the two test slots by hand as in `examples/java`). `verify` now refuses `architecture-rules` and `unit-tests` sharing `target/surefire-reports/` (#50).
2. Run `pleach install` again for every adapter you use: the hooks have the version written in, and the `pre-push` and Stop hooks changed (#52, #55). `pleach doctor` flags hooks still on the old version.
3. goose: `pleach install goose` needs this version or later pinned (#56).

- The `pre-push` hook skips `verify` when the push only deletes refs (e.g. `git push origin --delete <branch>`): no code is pushed. Reinstall the hooks to get it (#52).
- `goose` adapter: `pleach install goose` writes a project plugin in `.agents/plugins/pleach/` whose `Stop` hook runs `verify --changed-only` and makes goose continue on failure, like the Claude Code hook; `pleach doctor` shows it and flags a stale pin (#56).
- `pleach stop-hook` is the agent-neutral name of the Stop hook command; `claude-stop-hook` still works (#56).
- The Stop hook's "rerun one slot" hint names the command the hooks run: `npx --yes @getpleach/cli@<pinned version>` in a pinned project, instead of a bare `pleach` that agents had to guess (one guessed `@latest`) (#55).
- Java binding: each test slot has its own report directory. `bindings/java/surefire-report.js` runs `mvn test` and copies Surefire's XML into `.pleach/reports/architecture-rules/` or `.pleach/reports/unit-tests/`; before, both slots read `target/surefire-reports/`, and `unit-tests` deleted the report of a failing `architecture-rules`. Regenerate `pleach.json` with `pleach init`, or change the two test slots by hand as in `examples/java` (#50).
- `verify` refuses two slots that share a report path (exit `2`) (#50).
- `examples/java`: the ArchUnit rule names the full `app` package; `..app..` also matches a base package with an `app` segment (#50).

## 0.1.0-beta.5

Upgrading: after moving the pin to this version, run `pleach install` again (the hooks have the version written in, and now `pre-commit` and the Stop hook use `--changed-only`); `pleach doctor` flags hooks that are still on the old version.

- `pleach install` warns when the repository has no commit yet: `verify` needs one, so the `pre-commit` hook would block the first commit (#38).
- `pleach doctor` marks hooks installed for another version than the one `pleach.json` pins, and names the `install` command that updates them (#38).
- `verify`'s pin-mismatch error says that installed hooks run the version they were installed with, and how to reinstall them (#38).
- Getting-started guide: install the hooks after the first commit, and reinstall them after changing the pin.
- `verify --changed-only` checks what changed since `HEAD`: with no change no slot runs and `verify` passes; a slot's optional `changedOnly` command checks only the changed files (`$PLEACH_CHANGED_FILES`, `$PLEACH_BASE`), the other slots run whole. `run.json` records `options.changedOnly` and each slot's `changedOnly` (`files` or `unchanged`) (#22).
- The `pre-commit` and Claude Code Stop hooks run `verify --changed-only`; `pre-push` and CI keep the full `verify`. Reinstall the hooks to get it (#22).
- React binding: `pleach init` writes `changedOnly` for Prettier and ESLint (`--changed` on both helpers); `tsc` still checks the whole project (#22).
- Getting-started guide: freezing today's violations on an existing project with each tool's own baseline (ESLint suppressions, PMD/CPD `excludeFromFailureFile`, Checkstyle suppressions, ArchUnit `FreezingArchRule`, dependency-cruiser known violations, `nosemgrep`), and reviewing baseline changes like gate changes (#41).
- React binding: ESLint's unused suppressions (a fixed violation still in `eslint-suppressions.json`) fail the `static-analysis` slot instead of making it a misconfiguration, so the baseline only shrinks (#41).
- `pleach doctor` lists the baselines it finds (#41).

## 0.1.0-beta.4

- Slots can be `"run": "on-demand"`: `verify` runs them only when named with `--slot`, so git hooks and the agent loop skip them; `run.json` lists a skipped one as `not-run` with `run: on-demand`, and it does not decide the result. Core slots always run (#40).
- Java binding: `mutation` slot with PIT. With `pitest-maven` in the pom, `pleach init` adds an on-demand, required `mutation` slot; `bindings/java/pit-report.js` runs PIT and turns `mutations.xml` into the JSON report (score, counts by status, the mutants no test catches). PIT's `mutationThreshold` decides pass or fail. `examples/java` uses it (#40).
- React binding: `mutation` slot with Stryker. With `@stryker-mutator/core` in the devDependencies, `pleach init` adds the same on-demand slot; `bindings/react/stryker-report.js` runs `stryker run` and writes the same JSON report as the Java binding (Stryker statuses mapped to PIT's names, see `core/slots.md`). `examples/react` uses it (#40).
- `pleach doctor` marks on-demand slots with the command that runs them.
- Java binding: PMD in `static-analysis`. When the pom has `maven-pmd-plugin`, `pleach init` runs `checkstyle:check compile pmd:check` and reads `.pleach/reports/static-analysis/` (Checkstyle and PMD SARIF); `init` and `doctor` flag the two PMD traps (the SARIF renderer class name, `pmd-core` not overridden with `pmd-java`). `examples/java` uses PMD with a size and complexity ruleset (#39).
- React sample: ESLint `complexity`, `max-depth`, `max-lines` and `max-lines-per-function` limits (#39).
- `verify` counts `*.sarif.json` files as SARIF in a report directory (PMD writes `pmd.sarif.json`).
- `pleach init` no longer lists a path to ignore that another listed path already covers.

Not yet: `verify --changed-only`, a baseline for existing projects (#41).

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
