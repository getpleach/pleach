# Adapters

The agent accelerates, it does not guarantee (`docs/design.md` §7). The `null` adapter holds the guarantees that work with any agent, or none; agent adapters only add a faster loop on top and always require `null`.

| Adapter | Installs | Capabilities ([`adapter.json`](null/adapter.json)) |
|---|---|---|
| [`null`](null) | git `pre-commit` (`verify --changed-only`) and `pre-push` (`verify`) hooks | instructions (`AGENTS.md`), quality gates |
| [`claude-code`](claude-code) | `null`, plus a Claude Code Stop hook in `.claude/settings.local.json` | instructions (`AGENTS.md`, read natively), agent loop |

Each `adapter.json` declares the capabilities the adapter covers, `pleach doctor` shows the ones that are installed and what is missing.

## Install

For a project that has a `pleach.json` and is inside a git repository:

```sh
npx @getpleach/cli@<version> install null [project-dir]
npx @getpleach/cli@<version> install claude-code [project-dir]
```

| `pleach.json` | Installed hooks run | Claude Code hook goes to |
|---|---|---|
| pins a version (`"pleach": "x.y.z"`) | `npx --yes @getpleach/cli@x.y.z`, from the repo root: no machine-specific paths, works in every clone | `.claude/settings.json` (shared, committed) |
| no pin (e.g. a checkout of this repo: `node bin/pleach.js install ...`) | this checkout, by absolute path | `.claude/settings.local.json` (personal) |

Git hooks are not versioned by git, so each clone runs `pleach install null` once.

Reinstalling is safe. The installer never overwrites a git hook it did not write, and keeps any other settings and hooks in `.claude/settings.local.json`.

## Claude Code Stop hook

When Claude is about to finish a turn, the hook runs `verify --changed-only`, so a turn that changed nothing stops at once:

| `verify` exit | Hook exit | Effect |
|---|---|---|
| `0` pass | `0` | Claude stops |
| `1` checks failed | `2` | Claude gets the summary and the last tool output, and keeps working |
| `2` misconfiguration or crash | `1` | shown as a hook error; Claude is not blocked (it usually cannot fix e.g. a missing tool) |

Claude Code ends the turn anyway after 8 consecutive blocks, so a failure Claude cannot fix does not loop forever.

## Known limits

- A pinned version must be published on npm for the hooks to run.
- Hooks have the pinned version written in: after changing the pin, run `install` again (`pleach doctor` flags stale hooks).
- `verify` needs a commit, so hooks installed in a repository with none block its first commit (`install` warns).
- Git hooks check the working tree, not only the staged changes.
- One project (`pleach.json`) per git repository.
- `--changed-only` narrows only the slots with a `changedOnly` command (Prettier, ESLint in the React binding); builds and tests still run whole whenever something changed.
