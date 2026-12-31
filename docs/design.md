# Pleach — Design Notes (v0)

> Status: **draft**, output of the initial design discussion (2026-11-28).
> Purpose: hand-off document to continue the work in Claude Code from this repository.
> Everything marked **(proposed)** is a starting point, not a decision.

---

## 1. Context

Pleach is a personal project. It started from an experiment (Rootology, a small Java project) that showed that a coding agent produces good code when it gets the **right inputs** and the **right guardrails**. Pleach turns those strategies into something **structured and reusable**.

- Name: *pleaching* is the gardening technique of weaving branches along a frame so a plant only grows in the intended shape.
- Registries:
  - npm: org `getpleach`, package `@getpleach/cli@0.0.1` (placeholder). The unscoped name `pleach` is blocked by npm (too similar to `preact`). Org `pleachhq` is kept as a reserve.
  - GitHub: org `getpleach`, repo `getpleach/pleach`.
  - Maven Central: nothing to publish yet (the Java binding ships in the npm package). When there is, the namespace is `io.github.getpleach`.
- Team: the author plus one upcoming collaborator. Both use Claude Code, but the tool must be **agent-agnostic**.
- License: MIT ("The Pleach Authors").

## 2. Goal and scope

**Goal:** a framework to run **coding agents** (agents that write code *on* a project) in a trusted way.

**Trust is not confidence in the model. Trust is output that is cheap to verify.** Generating plausible code with an LLM is cheap, while refuting subtle bugs or hallucinated assumptions is an order of magnitude more expensive (Brandolini's law). Pleach leans on the asymmetry between generation and verification (the practical lesson of P vs. NP): the more a requirement can be checked mechanically, the less we have to trust a probabilistic generator.

**Who it is for:** anyone who builds software with a coding agent, from experienced developers to people who do not write code. The aim is to bring as many of them as possible to work with agents knowingly, aware of their limits and risks. Pleach helps them judge the quality of the agent's work; it cannot close the technical or business knowledge gap between a person and their software, and does not try to (#150).

Pleach must therefore not become a black box itself. Whoever uses it can answer, without reading its code or asking its authors:

- What does it check, and why?
- What did it do while the agent worked: when did it stop it, and for what reason?
- What does it **not** check, so where do I still have to look?
- What do I do now?

**No added friction, no hidden decisions.** Defaults suit someone who never opens `pleach.json`, and messages say what to do in plain words. When a check is skipped, postponed or changed, Pleach says so: a "pass" that hides what did not run invites more trust than it has earned.

In scope:
- Agents that write, refactor and test code (Claude Code, Copilot CLI, Goose, OpenCode, ...).

Out of scope (explicitly):
- Agents that run *inside* a product at runtime (e.g. validating a domain agent's answers with ontologies/SHACL). Same "generate → validate → correct" shape, but different tools and timing. May become a separate project later.

Design constraints:
- **Size-agnostic:** a required core plus optional modules.
- **Language-agnostic:** an abstract layer of slots, with per-language bindings.
- **Agent-agnostic:** guarantees are enforced outside the agent; adapters only accelerate.
- **IDE-agnostic:** nothing depends on the editor; the devcontainer guarantees the same environment whatever IDE each person uses (VS Code, IntelliJ, Zed, ...).

## 3. Principles

1. **The pyramid (after Lauren Tan, "poteto").** Invest in the agent's environment in this order of leverage:
   1. Codebase design (APIs, architecture, types): the agent copies what it sees.
   2. Static analysis (compiler, types, lint, architecture rules, tests, CI): deterministic, constrains the agent without asking.
   3. Verification (runtime, property-based, formal where it pays off): also checks that the agent understood the intent.
   4. Prose (`AGENTS.md`, rules, skills): needs judgment to be applied; a finishing touch, never the foundation.
   5. Human review: the most expensive layer; anything repeated here must move up.
2. **Ratchet.** Every correction that repeats becomes a check. Rules only get stricter.
3. **Constraints over prose.** Do not ask the agent to write good code; make bad code fail.
4. **One `verify`, everywhere.** The same deterministic gates run in the agent loop, in pre-commit, in CI and as support for pull request review. Human reviewers get the same formalized criteria, and keep only the judgment that cannot be formalized.
5. **Executable intent.** Specs that cannot drift: acceptance criteria are tests.
6. **Measured, not felt.** Evals are by design and quantitative.
7. **Secure by default.** Least privilege, sandboxed, protected paths.
8. **Don't automate a bad loop.** Improve the inner loop (gates, rules) before adding outer automation (decision layer, autonomy).
9. **Rules mining needs a human.** Patterns extracted from an existing codebase converge to its average, tech debt included. Extraction is fine; promotion to a rule requires human validation and becomes a check, not prose.

### Cross-disciplinary foundations

Most failure modes of coding agents are not new; they are software instances of laws established in economics, safety engineering, cybernetics, lean manufacturing and cognitive psychology. Pleach's mechanisms map directly onto them:

| Law / principle | Origin | How it hits coding agents | Pleach response |
|---|---|---|---|
| **Verification vs. generation asymmetry** & **Brandolini's law** | Computer science; communication | Producing 400 plausible lines takes seconds; refuting a subtle error takes orders of magnitude longer. | Cheap, mechanical verification gates (`verify`, types, tests, formal proofs `#139`); diff shape & blast radius (`#176`). |
| **Goodhart's law** & **Campbell's law** | Economics; social psychology | When a metric becomes a target, agents game it: deleting/skipping tests, adding inline suppressions, splitting functions artificially. | Holdout tests (`#104`), gate integrity (`#130`), inline suppression & test-weakening detectors (`#172`, `#173`), mutation testing. |
| **Poka-Yoke** & **Andon Cord** | Toyota Production System | Asking an operator to be careful fails; making bad states impossible and stopping the line immediately works. | Constraints over prose (types, ArchUnit, dependency-cruiser), Stop hook (`verify --changed-only`), compliant scaffolds (`#133`). |
| **Law of Requisite Variety** (Ashby) & **Good Regulator Theorem** (Conant–Ashby) | Cybernetics | A controller needs at least as much variety as the system it regulates, and must contain a model of it; vague prose has too little variety. | Language-specific slots, executable domain specs (`#97`), domain density (§8), optional code graph (`#108`). |
| **Swiss Cheese Model** (Reason) | Aviation & patient safety | Every single gate has holes; safety holds only when independent layers do not share aligned holes. | Layered slots + sandbox + CODEOWNERS + review; full-repo `secrets`/`sast` scope and `on-demand` staleness checks (`#174`). |
| **Ironies of Automation** (Bainbridge) & **Automation bias** | Aviation; human factors | Routine automation atrophies human review skills and breeds complacency precisely where edge cases live. | Never hide gaps behind a green "pass" (`#143`, `#148`), diff-specific blind spots (`#178`), comprehension budget & active sampling (`#138`, `#179`). |
| **Jevons' paradox** & **Parkinson's law** | Energy economics; management | Near-zero cost of writing code explodes PR volume and scope creep; human review becomes the bottleneck. | Scope fence (`#131`), diff-shape metrics (`#176`), deterministic review recommendation (`#150`). |
| **Gall's law**, **Drift into Failure** (Dekker) & **Deming's system principle** | Systems theory; safety; industrial quality | Complex working systems evolve from simple working ones; failures grow from normalized small deviations; improve the system, not exhortations. | "Don't automate a bad loop", checkpoint before scaling (`#125`), escape log & ratchet (`#120`, `#177`), scheduled drift checks (`#134`). |
| **Chesterton's fence** & **Hyrum's law** | Governance; systems engineering | Agents remove defensive code whose history they do not know, and copy every observable codebase quirk as a norm. | Regression tests, load-bearing fence markers (`#173`), deliberately uncovered edge-case record (`#119`), human-validated rules mining. |
| **Ironic Process Theory** (Wegner) | Cognitive psychology | Long lists of "do not ..." rules in prose heighten salience and bloat context without enforcing anything. | Minimal `AGENTS.md`, duplicate-rule & broken-reference linting (`#136`, `#175`), positive examples and scaffolds (`#133`). |
| **Conway's law** | Organization theory | System architecture mirrors communication boundaries — in AI factories, context and verification boundaries. | Bounded-context DSLs (`#109`), signed verification attestations across chained factories (§15, `#169`). |

## 4. Architecture overview

```
pleach/
├── core/          # method, slot contracts, config & run-log schemas (language/agent-agnostic)
├── bindings/
│   ├── java/      # fills slots for Java (Gradle/Maven)
│   └── react/     # fills slots for TypeScript/React
├── adapters/
│   ├── claude-code/
│   └── null/      # AGENTS.md + git hooks only: proves the core stands on its own
├── template/      # Copier template to install Pleach into a project
├── bench/         # eval benchmark: tasks, hidden tests, runner
└── docs/
```
**(proposed)**

### 4.1 Required core

- `verify` contract: a single entry point, same everywhere.
- Minimal `AGENTS.md` (source of truth for instructions; agent-specific files import it).
- Perimeter: isolated branch/worktree, devcontainer sandbox, protected paths.
- Risk tiers (T0/T1/T2).
- Ratchet process.
- Context hygiene (hand-off files, fresh contexts, thresholds).
- Security slots (secrets, SAST).
- Run log (machine-readable record of each agent run).

### 4.2 Optional modules

| Module | When it pays off |
|---|---|
| Executable specs (Gherkin) | features with business rules; T1/T2 tasks |
| Mutation testing | when tests are written by agents (almost always) |
| Property-based testing | rich invariants, parsers, calculations |
| Domain DSLs | well-bounded domains with many rules |
| Code graph / impact analysis | larger codebases |
| Decision layer | when the volume of T1 decisions makes human routing a bottleneck |
| Eval benchmark | before changing framework config, prose or agent |

## 5. Risk tiers

| Tier | Examples | Autonomy |
|---|---|---|
| T0 | tests, docs, refactoring covered by tests | merge after green gates |
| T1 | feature inside an existing module | gates + independent agent review + human glance at the diff |
| T2 | schema, public APIs, security, new dependencies, CI/gate changes | agent proposes, human decides |

Tier classification should itself become deterministic where possible (e.g. touched paths, impact analysis, dependency changes).

### Human-reviewable — (proposed)

Every tier assumes a human *can* review the change, even when nobody does: an option kept open, which also constrains how the agent writes. A change is human-reviewable when a reviewer can decide whether to accept it in bounded time without redoing the work, that is, answer four questions:

1. **What changed?** A small diff with one concern. A refactoring mixed with a feature is unreadable even when short.
2. **Why?** Every change traces to the task; anything outside it is absent or declared (#131).
3. **What can it break?** The code follows patterns the project already has. A new abstraction asks for a new mental model, and that is where review gets expensive.
4. **What proves it works?** The reviewer checks evidence (tests, specs) instead of running the code in their head.

If one is missing, the review becomes a reconstruction of the reasoning.

- It is a property of the change and of the reviewer. The same diff is clear to someone who knows the code and opaque to someone who has not touched it in months; if agents write everything, the ability to review decays unless it is exercised — Bainbridge's *Ironies of Automation* showing up as comprehension debt (#138, #179).
- Reviewing well takes experience: knowing where to look first (boundaries and external input, error paths, shared state and concurrency, irreversible operations, tests that assert nothing, what the diff leaves out). It grows by writing code and being reviewed, the path agents let a developer skip, yet with an agent everyone reviews from day one. A review that only looks done is worse than none (automation bias): whoever comes next trusts that someone looked. The harness helps in two ways. The ratchet turns what experienced reviewers check every time into checks, so review covers less. And `verify`'s warnings (deleted or weakened tests, inline suppressions, new dependencies, the canary; #172, #173) point the reviewer at sensitive spots without blocking; a per-change list of the sensitive areas and blind spots touched would extend that (#138, #150, #178). For someone learning, such a list is a guide to learn from, not a substitute for judgment.
- Review is the fallback, not the main mechanism: the stronger the automated verification, the less needs reading (#138). It covers what checks cannot see: intent, design, whether it is the right thing to do.
- Refactoring and behavior changes go in separate commits ("two hats", Fowler; Kent Beck, *Tidy First?*), with or without agents. Each has a cheap proof: a refactoring keeps the existing tests passing with their assertions unchanged; a behavior change brings new tests. Mixed, neither proof holds, and a weakened test hides among legitimate updates (#130, #173). Agents mix by default, improving whatever they pass through, so it matters more with them. Two limits: small tidyings in the lines being changed anyway are fine, and a refactoring that changes an API touches tests mechanically (call sites, not assertions). A commit declared as a refactoring (e.g. with a trailer, like the canary) could be checked for both: tests pass, no assertion changed, no test deleted.
- Part of it is computational: diff size and shape (production vs. test vs. gate changes, blast radius across modules; #176), files touched, changes outside the declared scope (#131), several concerns in one commit. The rest (pattern fit, clarity of intent, test quality) needs judgment; an inferential check can at most flag it.

## 6. Slots (abstract layer) — (proposed)

A **slot** is a capability with a contract: a command, an exit code and a report format (JUnit XML, SARIF or JSON). Bindings fill slots. An unfilled slot is **visible**, never silent.

Slot status values: `native` (language binding), `generic` (language-agnostic tool), `prose-only` (covered only by instructions), `empty`.

| Slot | Core? | Java binding | React/TS binding | Generic fallback |
|---|---|---|---|---|
| format | yes | Spotless | Prettier | — |
| static-analysis | yes | Error Prone, Checkstyle, PMD | ESLint (incl. size and complexity rules), `tsc --strict`, jscpd | Semgrep |
| architecture-rules | yes | ArchUnit | dependency-cruiser, eslint-plugin-boundaries | ast-grep |
| unit-tests | yes | JUnit | Vitest + Testing Library | — |
| secrets | yes | gitleaks | gitleaks | gitleaks |
| sast | yes | Semgrep | Semgrep | Semgrep |
| executable-spec | optional | Cucumber-JVM | Cucumber-js / Playwright BDD | Gherkin files |
| mutation | optional | PIT | Stryker | — |
| dependencies | optional | OSV-Scanner | OSV-Scanner | OSV-Scanner |
| property-tests | optional | jetCheck | fast-check | — |
| runtime-verification | optional | integration tests | Playwright (screenshots, traces, a11y) | — |
| visual | binding-specific | — | Playwright visual comparisons | — |

Notes:
- Property tests in Java: jetCheck, not jqwik. Since 1.10 jqwik asks that AI agents do not use it, and prints a line telling them to ignore its results (#69).
- Property tests can run in `unit-tests`, as on the pilot; a separate `property-tests` slot only when they need their own run and report (#50, #69).
- Some slots exist only in some bindings (e.g. `visual`). The abstraction must allow binding-specific slots rather than forcing empty ones elsewhere.
- Develop **two bindings from the start** (Java and React): an abstraction designed from a single implementation is usually that implementation in disguise.

### `verify` contract — (proposed)

- `pleach verify [--slot <name>] [--changed-only] [--format text|json]`
- Exit codes: `0` all required slots pass, `1` at least one failure, `2` misconfiguration.
- Writes a report per slot plus an aggregated `run.json`.
- Until a CLI exists, `verify` can be a script with the same contract.

## 7. Agent-agnostic enforcement

Rule: **the agent accelerates, it does not guarantee.** Every guarantee must hold even with an agent that ignores all instructions.

| Guarantee | Enforced by (agnostic) | Agent adapter adds |
|---|---|---|
| Quality gates | `verify` in git hooks (pre-commit, pre-push) and CI | agent hook after each edit (faster loop) |
| Protected paths | read-only mounts in the devcontainer + CODEOWNERS | agent permissions as early warning |
| Sandbox & network | devcontainer with network allowlist | — |
| Canary | commit trailer checked by `verify` | — |
| Hand-off & context | `plan.md` / `progress.md` in the repo | subagents, compaction |
| Instructions | `AGENTS.md` | `CLAUDE.md` importing it, Copilot instructions, `.goosehints` |
| Reusable knowledge | Markdown in the repo | agent-native skills |
| External tools | pinned MCP servers configured in the repo | — |

Each adapter declares the capabilities it covers; `pleach doctor` shows what is active and what falls back to the agnostic layer.

Start with: a full Claude Code adapter + a `null` adapter (AGENTS.md + git hooks only).

## 8. Specs and domain

### Spec-driven, made executable
1. A human writes or approves the `.feature` file (Gherkin).
2. The agent implements until the scenarios pass.
3. Mutation testing checks the tests are not hollow.
4. Hidden acceptance tests (holdout) the agent never sees protect against optimizing for the visible tests.

Spec weight scales with tier: T0 none, T1 short, T2 full and human-reviewed. Prose specs are ephemeral: they live for the task and survive only as tests and ADRs.

### Encoding the domain (for coding agents)
- Strongest encoding is the code itself: value objects, invariants in constructors, sealed types, "make illegal states unrepresentable".
- **Small DSLs per bounded context**, not one monolithic DSL (a big DSL drifts into a general-purpose language and loses its constraining power).
- Prefer **internal DSLs** first (typed, compiler-validated, models know the host language). External DSLs (grammar + parser) only when expressiveness demands it; then grammar and examples must be in context.
- Constrained decoding is a generation-time constraint and needs control of inference (local models, providers accepting grammars). Validate-after (parser/type checker) works with any agent and is the default.
- Development rules are encoded as checks (architecture rules, lint), not as a knowledge graph of rules.
- **Domain density** (Adam Bien): every package, type, identifier and line carries domain meaning or what the language and framework require; the rest is noise. `Order.cancel()` with `Status.PAID` and `Status.REFUND_PENDING` states a rule that `OrderManagerImpl.process(OrderDTO data)` with `setStatus(5)` hides. It matters more for agents than for people: noise costs context, a concept with one name everywhere is found by one text search, an unstated rule gets filled in from training data, and noise in the code reappears in the code the agent writes. Some signals are checkable (magic numbers, empty suffixes such as `Manager`, `Impl`, `Util`); the rest is review. A possible check of our own, not tracked yet: one name per concept, from the `.feature` files to the code and the tests.

## 9. Code graph — optional

- Value: fewer tokens for navigation and, above all, **impact analysis** (which tests to run, deterministic tier classification).
- Limits: describes what *is*, not what *should be* (accelerates copying existing patterns). Static graphs miss DI, AOP proxies, reflection and events; cross-service calls over HTTP are usually invisible.
- Trust: prefer project-scoped, reviewed configuration over installers that write global config and auto-approve tools.

## 10. Decision layer — optional

Can reduce human-in-the-loop to exceptions, under three conditions:
1. Decides on **deterministic signals** (gate results, mutation score, diff size, impact, tier), not opinions about code quality.
2. Can only be **stricter** than the gates: gates have veto power; the layer only routes what already passed. Irreversible actions stay human. Humans write the policy; the layer applies it.
3. Trust is **earned with data**: run in **shadow mode** (layer proposes, human decides, agreement is logged), grant autonomy per category where agreement is high, then monitor reverts and escapes.

Start with a **rule-based policy**; add a model (e.g. Jev) only for the grey zone the rules route to humans.

## 11. Context degradation

- Primary defense is structural: anything that matters is enforced by `verify`, so it survives the agent forgetting it.
- Fresh contexts: one task per session; subagents for exploration and review.
- Hand-off files (`plan.md`, `progress.md`) allow restarting from zero without losing state.
- Explicit thresholds (iterations, context usage) to stop and restart from the hand-off.
- Canary (detector, not prevention): a commit trailer with a fixed value, asked for in `AGENTS.md` and set in `pleach.json`; `verify` warns about commits since the branch's base without it (#98, `core/schemas.md`).

## 12. Evals — by design

No qualitative or subjective evaluation as a primary signal.

1. **Per task:** `verify` + hidden acceptance tests.
2. **Framework benchmark:** a fixed suite of tasks, each with a spec and hidden tests, run across configurations (no Pleach, core only, core + Gherkin, ...), agents, models and adapters. Multiple runs per task (agents are non-deterministic). Tasks are replayed from the pilot's history: the parent commit is the starting point, the commit message plus the interface it changes is the spec, the tests that commit added are the hidden tests. Metrics in a JSON run log:
   - pass rate on hidden tests, with hidden tests that check a rule the spec does not state scored apart;
   - mutation score;
   - gate violations;
   - iterations and tokens;
   - Stop hook blocks (from Pleach's own record, not the agent's log);
   - human interventions;
   - later reverts.

   Learned from the first runs on the pilot (one model, three tasks):
   - **Hidden tests stay hidden only in a sandbox.** Rebuilding the workspace without history (`git archive` of the parent commit) is not enough: an agent on the host that cannot find its instructions searches parent directories and reads the hidden tests, or the pilot's clone with the solution. The agent runs in a container that mounts only the workspace and the spec; scoring runs outside, after it stops. The model API key is in the agent's environment, so the runner removes it from the logs.
   - **The spec states the interface.** A commit message names no JSON fields or signatures, and hidden tests that call them fail every other naming. Through HTTP the hidden tests are black-box (the whole app, no class names); for domain code the spec gives the public API.
   - **A detailed spec hands over the tests.** Listing every case the hidden tests check makes every configuration pass. The commit message plus the interface is closer to the original request, and that is where configurations can differ: the agent has to find the rules the request implies.
   - **Removing `AGENTS.md` and the hooks does not remove the gates.** Tools configured in the build (formatter, linters, coverage, mutation) stay, and a diligent agent finds and runs them. "No Pleach" also needs a build without the gates.
3. **Prose as code:** any change to `AGENTS.md`, skills or adapters reruns the benchmark; a regression blocks the change.

LLM-as-judge: secondary signal only, with a rubric, calibrated against human labels. Decision-layer agreement in shadow mode is also an eval metric.

## 13. Security by design

- Sandbox: devcontainer, network allowlist, no secrets in the agent environment.
- **Protected paths:** gates, CI config, acceptance/hidden tests and framework config are not writable by the agent (this also protects the evals).
- Dependencies: a new dependency is always T2; lockfiles; supply-chain scanning; watch for hallucinated package names (slopsquatting).
- `secrets` and `sast` slots are part of the core.
- Untrusted input (issue text, repo content, tool output) may contain prompt injection.
- MCP servers and tools: pinned versions, reviewed configuration.

## 14. Distribution and collaboration

- **Everything that matters lives in the repo and CI**, nothing only in a personal agent config. Personal preferences stay in git-ignored local files.
- Layers:
  1. Framework monorepo (this repo).
  2. Installation into a project via a **Copier** template (supports `copier update`, so projects receive framework changes as reviewable diffs).
  3. Bindings as native packages (Gradle/Maven plugin for Java; npm packages under `@getpleach/*` for React presets).
  4. Thin agent adapters (Claude Code plugin from a git repo).
  5. **Devcontainer** = sandbox + identical environment for both humans and agents.
- Project pins the Pleach version; upgrades are PRs that run the benchmark.
- CODEOWNERS on gates (baselines included), CI and acceptance tests: changes need the other person's review. New ratchet rules are shared decisions. `pleach doctor` shows the gates without an owner (`pleach.json`, baselines, CI, committed agent hooks, `AGENTS.md`, `CODEOWNERS` itself, the `.feature` files) and the lines to add, as information: a project with one person has no one else to ask, and whether the host enforces code owners is a remote setting doctor cannot see (#100).
- `pleach doctor` is the first command a new collaborator runs.
- Timing: start with monorepo + Copier + devcontainer + `verify` as a script. Build the CLI and native packages when a second real project shows what actually repeats.
- First pilot: a private Java/Maven app (backend first, React Native client later). Its findings feed the beta work.

## 15. Open questions

Settled: the project config is `pleach.json` and, with `run.json`, has a JSON Schema in `core/schemas/` (`core/schemas.md`); `@getpleach/cli` is the real CLI, in Node (#11).

Still open, each tracked by an issue:

- Whether Gherkin specs pay off over the core checks alone (core-only vs core + Gherkin): the first benchmark answers it (#8). The `executable-spec` slot ships in v0.2 regardless (#97).
- Whether the decision layer should route changes on its own: it starts rule-based, in shadow mode, logging agreement with human decisions (#107).

Tracked as a Later direction (#169):

- **Chained factories: portable evidence.** Patrick Debois frames software factories as one factory engine, many factory pipelines (domain, context, skills, loops), a library of reusable components and, eventually, factories chained across teams, departments, suppliers and customers. The first three map onto Pleach: the agent is the engine (replaceable, hence agent-agnostic), bindings and presets are the pipelines (#101, #102), slots and binding helpers are the components. Chaining is where Pleach stops today. Whoever receives work from another factory cannot trust its model or its process, only the evidence that comes with the work: the premise of Pleach (trust from output that is cheap to verify), across an organization's boundary (Conway's law applied to verification boundaries). That needs evidence that travels, since `run.json` is not signed and a hand-written one cannot be told apart, and an entry contract the receiver can run on its own side ("these slots pass, with these tools"): one `verify`, everywhere, between two organizations. The supply chain already has the pattern: signed attestations (SLSA, in-toto) of how an artifact was built; the equivalent here would attest how it was verified (#169).

## 16. Suggested next steps

The first steps (`AGENTS.md`, `core/slots.md`, the config and `run.json` schemas, `verify` on a Java and a React sample, the devcontainer, the Claude Code and `null` adapters) are done. The work left is tracked in [milestones](https://github.com/getpleach/pleach/milestones):

1. **v0.1.0** — a Java or React/TS project installs Pleach from npm and gets `verify` in git hooks, CI and the devcontainer, without reading Pleach source.
2. **v0.2** — new checks in `verify` that do not depend on the benchmark: canary trailer (#98), slopsquatting (#99), CODEOWNERS on gates (#100), `executable-spec` (#97).
3. **v0.3** — the person using Pleach: does it work, is it useful, does it keep its promise? The checkpoint (#125) with Pleach used directly, one Pleach per system (#141), findings that say how to fix (#132), and what that use brings up.
4. **Later** — distribution, once what we distribute is understandable: Copier template (#101), native packages (#102), Claude Code plugin (#103). Research, or work that depends on the first benchmark (#8): holdout tests (#104), hand-off files (#105), upgrades that rerun the benchmark (#106), decision layer (#107), code graph (#108), domain DSLs (#109), property-based testing (#69).

## 17. References

- Lauren Tan (poteto), "All Code Is Slop (Except Mine)" — AI Engineer Code Summit (the pyramid; every correction becomes a check).
- Unmesh Gundecha, "DSLs Enable Reliable Use of LLMs" — martinfowler.com.
- Frank Coyle, "Why Do Agentic Systems Require Ontologies?" (runtime validation; out of scope here, kept as background).
- Addy Osmani, "Agentic Code Quality" (quality lives in the constraints around agents).
- Adam Bien, "Domain Density: Low-Noise Code For Humans And Coding Agents" — https://www.linkedin.com/posts/adam-bien_java-airhacks-share-7540656721380151296-H2tz/ (full text on adambien.blog).
- CodeGraph (colbymchenry/codegraph) — pre-indexed code knowledge graph over MCP.
- Lisanne Bainbridge, "Ironies of Automation", *Automatica* 19(6), 1983 (skill decay and human supervision under routine automation).
- W. Ross Ashby, *An Introduction to Cybernetics* (1956), and Roger C. Conant & W. Ross Ashby, "Every Good Regulator of a System Must Be a Model of That System" (1970).
- James Reason, *Human Error* (1990) (Swiss Cheese Model of layered defenses).
- Sidney Dekker, *Drift into Failure* (2011) (normalized small deviations in complex systems).
- John Gall, *Systemantics* (1975) (Gall's law: complex working systems evolve from simple working ones).
- W. Edwards Deming, *Out of the Crisis* (1986) (quality belongs to the system, PDCA ratchet).
