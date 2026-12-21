# Principles as checks

"Follow SOLID, separation of concerns, clean code" in `AGENTS.md` is prose: an agent agrees, and nothing checks it. Constraints over prose (`docs/design.md`): a principle a tool can check becomes a slot, so it fails `verify` when it is broken. Only what no tool can check stays in `AGENTS.md`, and goes to human review.

This page maps common principles to checks for each binding. `examples/java` and `examples/react` use every check marked as in the sample.

## Checked: they fail `verify`

| Principle | Check | Java | React/TS | Slot |
|---|---|---|---|---|
| Separation of concerns, layering | dependency rules between packages or folders | ArchUnit `noClasses().that().resideInAPackage(...)` (sample) | dependency-cruiser `forbidden` rules (sample) | `architecture-rules` |
| Dependency inversion | the domain depends on no framework or infrastructure | ArchUnit, e.g. no `org.springframework..` in `..domain..` | dependency-cruiser, e.g. no framework imports from `src/domain` | `architecture-rules` |
| Acyclic dependencies | no cycles between top-level packages | ArchUnit `slices().matching("<base>.(*)..").should().beFreeOfCycles()` (sample) | dependency-cruiser `{ from: {}, to: { circular: true } }` (sample) | `architecture-rules` |
| Don't repeat yourself | no duplicated code | PMD's CPD, through `bindings/java/cpd-report.js` (sample) | jscpd (sample) | `static-analysis` |
| Small units | complexity, length and nesting limits | PMD, Checkstyle (sample) | ESLint `complexity`, `max-depth`, `max-lines`, `max-lines-per-function` (sample) | `static-analysis` |
| Tests that check behaviour | every mutant killed | PIT (sample) | Stryker (sample) | `mutation` (on demand) |
| Untested code is visible | coverage minimums, raised and never lowered | JaCoCo `check` | Vitest coverage thresholds | `unit-tests` |

## Approximated: signals, not proof

Domain density (`docs/design.md` §8): names that carry no domain meaning leave the agent to guess the rules, and it copies them into new code. Magic numbers are an existing rule (Checkstyle `MagicNumber`, ESLint `no-magic-numbers`), and so are banned name suffixes (`Manager`, `Impl`, `Util`, `Helper`: an ArchUnit or ESLint naming rule with a list per project). Neither is in the samples yet. They catch the noise, not whether a name is the right one.

Single responsibility and cohesion have no exact check. Fan-out (how many classes a class depends on) and cohesion metrics (LCOM: do a class's methods use the same fields?) point at suspects without proving anything. Ratchet them, as coverage: record today's value and fail only when it gets worse, instead of a fixed limit.

## Not checkable: `AGENTS.md` and review

Open/closed, Liskov substitution, naming, the right abstraction. Write them in `AGENTS.md` as a few concrete lines with an example from the codebase, not as principle names, and check them in review. An LLM review can advise, but it does not gate: its verdict is not cheap to verify.

## Which checks carry the weight

Agents game numeric limits: a function over the length limit becomes three functions with no meaning of their own. Size limits are a signal. Architecture rules and mutation testing are harder to game: a dependency is there or it is not, and a surviving mutant is a behaviour no test checks.

## New projects

`pleach init --new` lists the checks above that the project does not have yet, with what to add for each. It only lists them: the checks live in the project's own files.

## Existing projects

On a new project these checks cost nothing to turn on. On an existing one, freeze today's violations with each tool's own baseline and let them only shrink: see "Freezing today's violations" in [`getting-started.md`](getting-started.md).
