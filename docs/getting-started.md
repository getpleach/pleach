# Getting started

From an existing Maven or npm project to a green `pleach verify`, then the same check on every commit, in the agent loop and in CI.

Reference: slots and their contract in [`core/slots.md`](../core/slots.md); `pleach.json` and `run.json` in [`core/schemas.md`](../core/schemas.md); adapters in [`adapters/README.md`](../adapters/README.md).

## 1. Prerequisites

- Node >= 22 and git; the project must be a git repository.
- [gitleaks](https://github.com/gitleaks/gitleaks) and [Semgrep](https://semgrep.dev) on `PATH` (e.g. `brew install gitleaks semgrep`). They fill the `secrets` and `sast` slots.
- Your build: JDK and Maven, or npm.

Or work inside the [devcontainer](../devcontainer/README.md), which has every tool at a pinned version.

## 2. `pleach init`

From the project root:

```sh
npx @getpleach/cli init
```

It writes `pleach.json`, pinned to the exact Pleach version, and prints one line per slot:

```
  format              empty    add spotless-maven-plugin (or spring-javaformat-maven-plugin) to pom.xml
  static-analysis     empty    add maven-checkstyle-plugin with SARIF output ...
  architecture-rules  empty    add archunit-junit5 and an ArchUnit test
  unit-tests          native
  secrets             generic
  sast                generic
```

A slot is filled when your project already has its tool; an `empty` slot gets a hint. `init` never changes other files and never overwrites `pleach.json`: to run it again after adding tools, delete `pleach.json` first (or edit it by hand).

On a new project, `init --new` also lists the stricter checks of [`principles.md`](principles.md) the project does not have yet (size limits, duplicated code, mutation testing, coverage minimums, known vulnerabilities), each with what to add. They cost nothing before there is code to fix. `pleach.json` is the same as without `--new`.

Use the version `init` printed from now on (`npx @getpleach/cli@<version> ...`), so every clone, hook and CI job runs the same Pleach.

## 3. Ignore the build outputs

Add to `.gitignore`:

```
.pleach/
target/          # Maven
node_modules/    # npm
```

`.pleach/reports/` holds the slot reports and `run.json`. Test-report directories (e.g. `target/surefire-reports/`) must be ignored by git, because `verify` empties them before each run. `init` lists the paths that are not ignored yet; if one is still missing, `verify` stops with exit `2` and says so.

## 4. Fill the empty slots

`verify` fails until every core slot runs: an `empty` slot is a gap, not a pass. Add the tools from the hints, then delete `pleach.json` and run `init` again. The [samples](../examples) are a complete setup to copy from. Which principle each check covers (layering, cycles, duplication, size, test strength): [Principles as checks](principles.md).

### Java (Maven)

From [`examples/java`](../examples/java):

| Slot | Copy |
|---|---|
| `format` | `spotless-maven-plugin` with `<googleJavaFormat/>` (`pom.xml`), or `spring-javaformat-maven-plugin` for the Spring style (used only when the pom has no Spotless) |
| `static-analysis` | `maven-checkstyle-plugin` with `outputFileFormat` `sarif`, plus `checkstyle.xml`; Error Prone in `maven-compiler-plugin` with `-Werror`; `maven-pmd-plugin` with `pmd.xml` (size and complexity limits), and an execution `cpd` with `<format>xml</format>` for duplicated code. Checkstyle's `outputFile` and PMD's `targetDirectory` both in `.pleach/reports/static-analysis/` (`pom.xml`) |
| `architecture-rules` | `archunit-junit5` (test scope) and a test class that imports `com.tngtech.archunit` |
| `unit-tests` | any other `*Test.java` class (JUnit) |

Error Prone also needs **`.mvn/jvm.config`** (the `--add-exports`/`--add-opens` lines in the sample). Without it the build fails with `An unknown compilation problem occurred`; `init` warns when it is missing.

PMD has two traps, both flagged by `init` and `doctor`: override `pmd-core` together with `pmd-java` (same version), and write `<format>net.sourceforge.pmd.renderers.SarifRenderer</format>`, since plain `sarif` is not found. Its report is `pmd.sarif.json`, which `verify` counts as SARIF. CPD (duplicated code) has no SARIF renderer and PMD's `<format>` applies to it too, so it runs as its own execution `cpd` writing `cpd.xml`; with that execution in the pom, `init` adds `bindings/java/cpd-report.js` to the slot, which runs it and writes `cpd.sarif`.

`init` puts the ArchUnit classes it finds in the `architecture-rules` command by name; `unit-tests` runs every other class. If you add an ArchUnit class later, add it to both commands in `pleach.json`.

### React / TypeScript (npm)

From [`examples/react`](../examples/react):

| Slot | Copy |
|---|---|
| `format` | `prettier` (devDependency), `.prettierignore` |
| `static-analysis` | `eslint`, `@eslint/js`, `typescript-eslint`, `typescript`, `jscpd` (duplicated code); `eslint.config.js` (with the `complexity`, `max-depth` and `max-lines` rules), `tsconfig.json` |
| `architecture-rules` | `dependency-cruiser` and a Vitest test in `arch/` (`arch/architecture.test.ts`) |
| `unit-tests` | `vitest`, tests under `src/` |

The sample's architecture test uses Vitest globals: copy **`vitest.config.ts`** too (`globals: true`; `environment: "jsdom"` only if you test components).

The sample's `package.json` has `"type": "module"`. In a project without it (CommonJS, e.g. Expo), name the two files `eslint.config.mjs` and `vitest.config.mts`, and add `**/*.mts` to `include` in `tsconfig.json`, or `tsc` stops checking the Vitest config.

## 5. `pleach doctor`, then `pleach verify`

```sh
npx @getpleach/cli@<version> doctor
```

`doctor` runs no slot and changes no file. It lists each slot with its tool, and marks with `!!` what would stop `verify`: an empty slot, a tool not on `PATH`, a report directory git does not ignore, a missing `.mvn/jvm.config`, no `AGENTS.md`, git hooks not installed. Exit `0` when nothing needs fixing, `1` otherwise. Run it first on a new clone, too.

Under "Gate owners" it shows who must review a change to the gates: `pleach.json`, the baselines, CI (`.github/workflows/`, `.gitlab-ci.yml`), the committed agent hooks (`.claude/settings.json`, `.agents/plugins/pleach/`, `.agents/hooks.json`), `AGENTS.md` and `CODEOWNERS` itself, as `.github/CODEOWNERS` (or `CODEOWNERS`, `docs/CODEOWNERS`, `.gitlab/CODEOWNERS`) assigns them. For the paths with no owner it prints the lines to add; put a second person in place of `@reviewer`, so an agent's change to the gates cannot go in without them. It is information, never a problem: a project with one person has no one else to ask. The owners are asked only if the host requires it (on GitHub, the branch protection rule "Require review from Code Owners"), which `doctor` cannot see.


```sh
npx @getpleach/cli@<version> verify
```

One line per slot, then the result: exit `0` pass, `1` a check failed, `2` misconfiguration (missing tool, bad `pleach.json`). Under a failed slot come its first 10 findings (file, line, rule, message). Warnings, which never change the result, list the test files deleted and the direct dependencies added on the branch (and, when a canary is configured in `pleach.json`, commits without that trailer; see section 6): check that each deletion is meant, and that each new package is real and wanted (agents can invent names, and someone may have registered one). `verify` looks each new package up in the registry your package manager uses and marks one that is not found, or that was first published less than 30 days ago (npm only); it sends only the names of the new packages, and with no answer in 5 seconds it says "not checked". In CI they need the git history (`fetch-depth: 0` with `actions/checkout`); GitHub Actions shows them as annotations. Tool output is printed above the summary.

`.pleach/reports/run.json` tells you *which* slot failed; the slot's report tells you *why*:

| Slot | Where to look |
|---|---|
| `format` | `.pleach/reports/format.json` lists the unformatted files; fix with `mvn spotless:apply`, `mvn spring-javaformat:apply` or `prettier --write .` |
| `static-analysis`, `secrets`, `sast` | the slot's `.sarif` file in `.pleach/reports/`, and the tool output |
| Java tests | `.pleach/reports/architecture-rules/` and `.pleach/reports/unit-tests/` (Surefire's XML, copied from `target/surefire-reports/`); a compile error shows up as `error` on both test slots |
| npm tests | `.pleach/reports/<slot>.xml` |

### Checking only what changed

```sh
npx @getpleach/cli@<version> verify --changed-only
```

checks what changed since the last commit. With no change it passes at once; a slot with a `changedOnly` command (in `pleach.json`) checks only the changed files; the others run whole. The `pre-commit` and agent Stop hooks use it; `pre-push` and CI run the full `verify`. `init` writes `changedOnly` where the tool can take a file list (Prettier, ESLint); add your own the same way, reading the list from `$PLEACH_CHANGED_FILES`.

### Executable specs (optional)

A Gherkin `.feature` file states what a change must do, in scenarios a human writes or approves; the agent implements until they pass (`docs/design.md` §8). The `executable-spec` slot runs them on every `verify`, and once filled it is required: a failing or undefined step fails `verify`, and the failed scenarios show up as findings.

Java: add `cucumber-java`, `cucumber-junit-platform-engine` (with `cucumber-bom`) and `junit-platform-suite` to the pom, the features under `src/test/resources/features/`, and a `*Test` class with `@Suite`, `@IncludeEngines("cucumber")` and `@SelectPackages("features")`, as in [`examples/java`](../examples/java). `init` runs that class in `executable-spec` and leaves it out of `unit-tests`; its report is Surefire's XML in `.pleach/reports/executable-spec/`.

React/TypeScript: add `@cucumber/cucumber`, the features under `features/` and the step definitions in TypeScript, loaded by a `cucumber.json` as in [`examples/react`](../examples/react); Node runs them without a build step (type stripping, Node 22.18 or later), so steps import with the `.ts` extension (`allowImportingTsExtensions` in `tsconfig.json`). The report is `.pleach/reports/executable-spec.xml`.

The scenarios are acceptance tests: `pleach doctor` lists the `.feature` files among the gates that need an owner in `CODEOWNERS`, so an agent cannot change what it is checked against without a second review.

### Mutation testing (optional, on demand)

Mutation testing changes the code on purpose (a `>=` into `>`, a return value into `null`) and checks that some test fails: it finds tests that run the code without checking it, which coverage cannot. It is slow, so the `mutation` slot is `on-demand`: plain `verify` (git hooks, the agent loop) skips it, and you run it with

```sh
npx @getpleach/cli@<version> verify --slot mutation
```

Java: add `pitest-maven` with `pitest-junit5-plugin` to the pom, as in [`examples/java`](../examples/java), with `<outputFormats><param>XML</param></outputFormats>`, `<timestampedReports>false</timestampedReports>` and a `<mutationThreshold>`: PIT's threshold decides pass or fail. `init` then adds the slot; its report (`.pleach/reports/mutation.json`) lists the score and the mutants no test catches, with file and line.

React/TypeScript: add `@stryker-mutator/core` and `@stryker-mutator/vitest-runner`, and a `stryker.config.json` as in [`examples/react`](../examples/react) with `"reporters": ["json", ...]`, a `jsonReporter.fileName` (the sample uses `.pleach/stryker/mutation.json`, already ignored by git) and `thresholds.break`, which decides pass or fail. Same report as Java.

### Known vulnerabilities in dependencies (optional)

[OSV-Scanner](https://google.github.io/osv-scanner/) compares the dependencies in `pom.xml` and the npm lockfile, transitive ones too, with the advisories on osv.dev, malicious packages included. The `dependencies` slot is `on-demand`: a new advisory changes its result with no code change, so it should not block a commit.

```sh
npx @getpleach/cli@<version> verify --slot dependencies
```

Install `osv-scanner` (2.7.1 tested) and add an `osv-scanner.toml` at the project root, which may be empty: `init` then adds the slot. In an existing `pleach.json`, copy it from [`examples/java`](../examples/java/pleach.json). **The scan sends the names and versions of your dependencies to osv.dev, and uses deps.dev for Maven**: for a private project, decide whether that is acceptable.

An advisory that does not matter, or has no fix yet, goes in `osv-scanner.toml` with its id, a reason and an end date (`effectiveUntil`), as in [`examples/react`](../examples/react/osv-scanner.toml). A scanner does not know a malicious package published yesterday: for that, see the warning about new dependencies above.

### Existing projects: freeze today's violations

On a project with years of history, `verify` fails on the first run because of violations that are already there. Do not turn the rules off: record today's violations once in a **baseline**, so `verify` fails only on new ones, and fix the old ones a hotspot at a time. Pleach uses each tool's own baseline; the slot commands do not change.

| Slot | Tool | Baseline | Shrinks by itself? |
|---|---|---|---|
| `static-analysis` | ESLint (≥ 9.24) | `eslint --suppress-all` writes `eslint-suppressions.json` | yes: a fixed violation left in it fails the slot until `eslint --prune-suppressions` removes it |
| `static-analysis` | PMD, CPD (`maven-pmd-plugin`) | `<excludeFromFailureFile>` in the plugin configuration: for PMD a properties file, one `fully.qualified.Class=RuleA,RuleB` per line; for CPD a list of files ([format](https://maven.apache.org/plugins/maven-pmd-plugin/examples/violation-exclusions.html)) | no |
| `static-analysis` | Checkstyle | `<suppressionsLocation>` pointing to a suppressions file (`<suppress files="Foo\.java" checks="LineLength"/>`) | no |
| `architecture-rules` | ArchUnit | `FreezingArchRule.freeze(rule)`; the first run writes `archunit_store/` with `freeze.store.default.allowStoreCreation=true` in `src/test/resources/archunit.properties` | yes: fixed violations are removed from the store |
| `architecture-rules` | dependency-cruiser | `depcruise --output-type baseline src > .dependency-cruiser-known-violations.json`, then `--ignore-known` | no |
| `sast` | Semgrep | `// nosemgrep: <rule-id>` on the line, with the reason | no |
| `secrets` | gitleaks | none: rotate the secret. `.gitleaksignore` (one fingerprint per line) only for false positives | — |
| `format` | Spotless, Prettier | none: format everything once, in a commit of its own (or Spotless `ratchetFrom` for files changed since a branch) | — |

A baseline is part of the gates: a change that adds to it lets a violation through. Commit it, review changes to it like changes to `pleach.json` (a T2 change; give it a `CODEOWNERS` entry, which `doctor` suggests), and make it smaller in the same change that fixes a violation. For the tools whose baseline does not shrink by itself, that review is the only ratchet. `pleach doctor` lists the baselines it finds.

New projects start at zero and need none.

## 6. Run it on every commit and in the agent loop

```sh
npx @getpleach/cli@<version> install null          # git pre-commit and pre-push hooks
npx @getpleach/cli@<version> install claude-code   # also a Claude Code Stop hook
npx @getpleach/cli@<version> install goose         # or a goose Stop hook
npx @getpleach/cli@<version> install antigravity   # or an Antigravity Stop hook
```

Install after the first commit: `verify` needs one, so in a repository with no commit the `pre-commit` hook blocks the first commit (`install` warns; make that commit with `git commit --no-verify`, then run `verify`).

Git hooks are not versioned, so each clone runs `install null` once. The Claude Code hook goes to `.claude/settings.json`, the goose hook to `.agents/plugins/pleach/` and the Antigravity hook to `.agents/hooks.json`; commit them. Hooks run the version they were installed with: after you change the pin in `pleach.json`, run `install` again with the new version (and commit the agent hook files). Until then `verify` refuses to run and `doctor` marks the hooks with `!!`. See [`adapters/README.md`](../adapters/README.md) for what each exit code does.

### What the checks did

Every `verify` adds a line to `.pleach/reports/history.jsonl` (the last 1000 runs, local to the clone, never sent anywhere): who launched it (`agent` for the Stop hook, `pre-commit`, `pre-push`, `ci` when `CI` is set, otherwise `manual`), the result, each slot's outcome and time, and the warnings it printed. `pleach stats` sums it up:

```sh
npx @getpleach/cli@<version> stats                 # add --format json for scripts
```

It shows how often the Stop hook sent the agent back, which slots fail and how long they take, and the slots that never failed: a check that never fails may be too lax, or not needed. The installed hooks say who launched `verify` (`PLEACH_TRIGGER`); hooks installed by an older version count as `manual` until you run `install` again.

`install` warns if the project has no `AGENTS.md`. Agent instructions are part of the core: add one with the build and test commands and the project's rules.

To notice when an agent has lost those instructions (a long session, a compacted context), add a canary: a line in `AGENTS.md` such as "End every commit message with the trailer `Pleach-Canary: heron`", a word of your own choosing, and the same in `pleach.json`:

```json
"canary": { "trailer": "Pleach-Canary", "value": "heron" }
```

`pleach doctor` checks that `AGENTS.md` asks for exactly that trailer and value (`Pleach-Canary: heron`): a typo in either copy would flag every commit. `verify` then warns about the branch's commits without it (`pre-push`, CI and the Stop hook see them; `pre-commit` runs before the message exists). It is a warning, never a failure: humans committing on the branch add the trailer too, or ignore the warning for their commits.

## 7. CI

Run the same `verify` in CI ("one verify, everywhere"). A GitHub Actions job for a Maven project, adapted from this repo's own [`ci.yml`](../.github/workflows/ci.yml) (pin the actions by commit SHA there):

```yaml
jobs:
  verify:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - uses: actions/setup-java@v6
        with:
          distribution: temurin
          java-version: 25
          cache: maven
      - name: Install gitleaks and Semgrep
        run: |
          curl -fsSLo /tmp/gitleaks.tgz https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_linux_x64.tar.gz
          echo "551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb  /tmp/gitleaks.tgz" | sha256sum -c -
          sudo tar -xzf /tmp/gitleaks.tgz -C /usr/local/bin gitleaks
          python3 -m venv /tmp/semgrep && /tmp/semgrep/bin/pip install --quiet semgrep==1.187.0
          echo /tmp/semgrep/bin >> "$GITHUB_PATH"
      - run: npx --yes @getpleach/cli@<version> verify
```

For npm, replace `setup-java` with `npm ci`.

## Stuck?

[Open an issue](https://github.com/getpleach/pleach/issues/new) with the `verify` output and `.pleach/reports/run.json`.
