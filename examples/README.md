# Examples

Two tiny projects, one per binding, that fill all six core slots with real tools. They exist to prove the slot contract works for two languages, not as templates.

| Slot | [`java/`](java) (Maven) | [`react/`](react) (npm) |
|---|---|---|
| `format` | Spotless (google-java-format) | Prettier |
| `static-analysis` | Checkstyle and PMD (SARIF, one directory) + Error Prone, warnings as errors | ESLint (SARIF, with size and complexity limits) and jscpd (SARIF, one directory) + `tsc --strict` |
| `architecture-rules` | ArchUnit: `domain` must not depend on `app` | dependency-cruiser: same rule |
| `unit-tests` | JUnit | Vitest + Testing Library |
| `secrets` | gitleaks | gitleaks |
| `sast` | Semgrep `p/default` | Semgrep `p/default` |

Both also fill the optional `executable-spec` slot: the same `greeting.feature`, run by Cucumber-JVM (`java/`, through a JUnit Platform suite class, `GreetingSpecTest`) and Cucumber-js (`react/`), on every `verify`. Both fill the optional `mutation` slot too, `java/` with PIT and `react/` with Stryker. It is `on-demand`, so plain `verify` skips it: run it with `verify --slot mutation`. The `dependencies` slot (known vulnerabilities, OSV-Scanner) is on demand too: it needs `osv-scanner` on PATH and the network; run it with `verify --slot dependencies`.

Helpers that turn a tool's output into the slot report live in [`bindings/`](../bindings); slot commands reach them through `$PLEACH_BINDINGS`, which `verify` sets to the running Pleach's copy.

## Run

Easiest: inside the devcontainer (`devcontainer/README.md`), which has every tool at the pinned version. Otherwise: Node >= 22, gitleaks, Semgrep (e.g. `brew install gitleaks semgrep`), and for Java JDK 25 and Maven.

```sh
cd examples/java && node ../../bin/pleach.js verify
cd examples/react && npm ci && node ../../bin/pleach.js verify
```

Reports and `run.json` are written to `.pleach/reports/` (git-ignored).

## Known limits

- Java tests: `bindings/java/surefire-report.js` runs `mvn test` and copies Surefire's reports into each slot's own directory (`.pleach/reports/<slot>/`), so one test slot never deletes the other's. `architecture-rules` runs the ArchUnit classes by name, `executable-spec` the Cucumber suite class, `unit-tests` every other class (`-Dtest='!ArchitectureTest,!GreetingSpecTest'`), so new unit tests are picked up and new ArchUnit or suite classes must be added by name (or `pleach init` run again).
- Semgrep `p/default` rules come from the Semgrep registry at run time, so they are not pinned; the image is.
- gitleaks and Semgrep scan `src/` only.
