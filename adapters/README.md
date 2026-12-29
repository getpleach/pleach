# Adapters

The agent accelerates, it does not guarantee (`docs/design.md` §7). The `null` adapter holds the guarantees that work with any agent, or none; agent adapters only add a faster loop on top and always require `null`.

| Adapter | Installs | Capabilities ([`adapter.json`](null/adapter.json)) |
|---|---|---|
| [`null`](null) | git `pre-commit` (`verify --changed-only`) and `pre-push` (`verify`; skipped when the push only deletes refs) hooks | instructions (`AGENTS.md`), quality gates |
| [`claude-code`](claude-code) | `null`, plus a Claude Code Stop hook in `.claude/settings.json` (or `.claude/settings.local.json` without a pin) | instructions (`AGENTS.md`, read natively), agent loop |
| [`goose`](goose) | `null`, plus a goose Stop hook: a project plugin in `.agents/plugins/pleach/` | instructions (`AGENTS.md`, read natively), agent loop |
| [`antigravity`](antigravity) | `null`, plus an Antigravity Stop hook in `.agents/hooks.json` | instructions (`AGENTS.md`, read natively), agent loop |

Each `adapter.json` declares the capabilities the adapter covers, `pleach doctor` shows the ones that are installed and what is missing.

## Install

For a project that has a `pleach.json` and is inside a git repository:

```sh
npx @getpleach/cli@<version> install null [project-dir]
npx @getpleach/cli@<version> install claude-code [project-dir]
npx @getpleach/cli@<version> install goose [project-dir]
npx @getpleach/cli@<version> install antigravity [project-dir]
```

| `pleach.json` | Installed hooks run | Claude Code hook goes to | goose hook | Antigravity hook |
|---|---|---|---|---|
| pins a version (`"pleach": "x.y.z"`) | `npx --yes @getpleach/cli@x.y.z`, from the repo root: no machine-specific paths, works in every clone | `.claude/settings.json` (shared, committed) | finds `pleach.json` through `$PLUGIN_ROOT`; commit `.agents/plugins/pleach/` | finds `../pleach.json` from `.agents/`; commit `.agents/hooks.json` |
| no pin (e.g. a checkout of this repo: `node bin/pleach.js install ...`) | this checkout, by absolute path | `.claude/settings.local.json` (personal) | absolute paths: do not commit (`install` warns) | absolute paths: do not commit (`install` warns) |

Git hooks are not versioned by git, so each clone runs `pleach install null` once.

Reinstalling is safe. The installer never overwrites a git hook, a goose plugin or an Antigravity `pleach` entry it did not write, and keeps any other settings and hooks in `.claude/settings.json`, `.claude/settings.local.json` and `.agents/hooks.json`.

## Claude Code Stop hook

When Claude is about to finish a turn, the hook runs `verify --changed-only`, so a turn that changed nothing stops at once:

| `verify` exit | Hook exit | Effect |
|---|---|---|
| `0` pass | `0` | Claude stops |
| `1` checks failed | `2` | Claude gets the summary, with the first findings of each failed slot, and the last 30 lines of output of each slot that did not pass, and keeps working |
| `2`, and a required slot failed in the same run | `2` | same as above: e.g. code that does not compile, which leaves the test slots without a report |
| `2` otherwise: misconfiguration or crash | `1` | shown as a hook error; Claude is not blocked (it usually cannot fix e.g. a missing tool) |

Claude Code ends the turn anyway after 8 consecutive blocks, so a failure Claude cannot fix does not loop forever.

## goose Stop hook

goose loads project plugins from `.agents/plugins/` when it starts in the project, and reads `AGENTS.md` natively. The plugin runs the same script on goose's `Stop` event (`pleach stop-hook`), with the same exit codes: on `2`, goose gets the summary and keeps working. Tried with goose 1.61.1: the model receives the reason and fixes the failing slot. goose ends the turn anyway after a number of consecutive blocks (`GOOSE_STOP_HOOK_BLOCK_CAP`).

## Antigravity Stop hook

Antigravity loads workspace lifecycle hooks from `.agents/hooks.json` (running commands with `.agents/` as the working directory) and reads `AGENTS.md` natively. Installing the adapter adds a `"pleach"` entry on `Stop` that runs `pleach stop-hook --format antigravity` (using `.agents/hooks.json` keeps it separate from goose's `.agents/plugins/pleach/`).

Antigravity expects strict protojson on `stdout` with exit `0` (non-zero exit codes fail open and are logged as hook errors):

| `verify` exit | Hook exit | `stdout` | Effect |
|---|---|---|---|
| `0` pass | `0` | `{"decision":"stop"}` | Antigravity stops |
| `1` checks failed, or `2` with a required slot failed | `0` | `{"decision":"continue","reason":"..."}` | Antigravity gets the summary, findings and last 30 lines of each slot that did not pass, and keeps working |
| `2` otherwise: misconfiguration or crash | `1` | — | logged as a hook error; Antigravity is not blocked |

The hook reads the `Stop` payload from `stdin` and only runs `verify` on normal turn completion (`terminationReason: "NO_TOOL_CALL"`), letting canceled, errored or limit-terminated turns stop. It also stops after 8 consecutive blocks (`executionNum >= 8`), in addition to Antigravity's own `MAX_FORCED_INVOCATIONS` limit.

## Known limits

- A pinned version must be published on npm for the hooks to run.
- The goose hook runs `pleach stop-hook`, which versions before 0.1.0-beta.6 do not have: pin 0.1.0-beta.6 or later before installing it.
- The Antigravity hook runs `pleach stop-hook --format antigravity`, which versions up to 0.3.0 do not have.
- Hooks have the pinned version written in: after changing the pin, run `install` again (`pleach doctor` flags stale hooks).
- The hooks tell `verify` who launched it (`PLEACH_TRIGGER`: `pre-commit`, `pre-push`, `agent`), recorded in `run.json` and in the history `pleach stats` reads.
- `verify` needs a commit, so hooks installed in a repository with none block its first commit (`install` warns).
- Git hooks check the working tree, not only the staged changes.
- One project (`pleach.json`) per git repository.
- `--changed-only` narrows only the slots with a `changedOnly` command (Prettier, ESLint in the React binding); builds and tests still run whole whenever something changed.
