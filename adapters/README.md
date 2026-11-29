# Adapters

The agent accelerates, it does not guarantee (`docs/design.md` §7). The `null` adapter holds the guarantees that work with any agent, or none; agent adapters only add a faster loop on top and always require `null`.

| Adapter | Installs | Capabilities ([`adapter.json`](null/adapter.json)) |
|---|---|---|
| [`null`](null) | git `pre-commit` and `pre-push` hooks that run `verify` | instructions (`AGENTS.md`), quality gates |
| [`claude-code`](claude-code) | `null`, plus a Claude Code Stop hook in `.claude/settings.local.json` | instructions (`AGENTS.md`, read natively), agent loop |

Each `adapter.json` declares the capabilities the adapter covers, as input for a future `pleach doctor`.

## Install

From this checkout, for a project that has a `pleach.json` and is inside a git repository:

```sh
node adapters/install.js null <project-dir>
node adapters/install.js claude-code <project-dir>
```

Reinstalling is safe. The installer never overwrites a git hook it did not write, and keeps any other settings and hooks in `.claude/settings.local.json`.

## Claude Code Stop hook

When Claude is about to finish a turn, the hook runs `verify`:

| `verify` exit | Hook exit | Effect |
|---|---|---|
| `0` pass | `0` | Claude stops |
| `1` checks failed | `2` | Claude gets the summary and the last tool output, and keeps working |
| `2` misconfiguration or crash | `1` | shown as a hook error; Claude is not blocked (it usually cannot fix e.g. Docker not running) |

Claude Code ends the turn anyway after 8 consecutive blocks, so a failure Claude cannot fix does not loop forever.

## Known limits

- Installed files use absolute paths to this checkout, so installs are per clone and per machine. That is why the Claude Code hook goes to `settings.local.json` and not the shared `settings.json`. To be revisited once Pleach is installed as a package.
- Git hooks check the working tree, not only the staged changes.
- One project (`pleach.json`) per git repository.
- `verify` runs in full on every commit, push and Stop: there is no `--changed-only` yet.
