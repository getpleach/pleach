# Devcontainer: the sandbox

The container agents (and humans) work in (`docs/design.md` §7, §13, §14). It holds guarantees that do not depend on the agent following instructions:

| Guarantee | How |
|---|---|
| Outbound network limited to an allowlist | [`init-firewall.sh`](init-firewall.sh) at container start: default deny, only DNS, the Docker host network and the hosts in [`allowlist.txt`](allowlist.txt) (plus the agent's, in [`agents/`](agents)). It checks itself: it fails if an allowed host is unreachable or `example.com` is reachable. |
| Protected paths are read-only | read-only bind mounts in `devcontainer.json` |
| No secrets | nothing from the host is mounted except the workspace; no credentials in the image or environment |
| No root | the `node` user can run only `init-firewall.sh` and `own-volumes.sh` as root |
| Same toolchain for everyone | Node 24, JDK 25, Maven 3.10, gitleaks, Semgrep, OSV-Scanner, all pinned with checksums in the [`Dockerfile`](Dockerfile) |

## Use it

- **This repo:** open it in a devcontainer-aware IDE ("Reopen in Container"), or with the CLI: `npx @devcontainers/cli up --workspace-folder .`. [`.devcontainer/devcontainer.json`](../.devcontainer/devcontainer.json) builds this template with `AGENT=claude-code` and protects `.github/`, `.devcontainer/` and `devcontainer/`. Developing Pleach means editing the gates themselves, so `core/` and `adapters/` stay writable here.
- **A project that uses Pleach:** copy this folder to the project's `.devcontainer/`. The template protects `.devcontainer/`, `.github/` and `pleach.json`; every protected path must exist. Set `AGENT` in `devcontainer.json` to enable an agent (`claude-code`), or leave it empty.

Git hooks are per clone: run `pleach install null` once. With a pinned version (`"pleach"` in `pleach.json`) the same hooks work inside and outside the container.

## Changing it

Everything here is a T2 change (`docs/design.md` §5): adding a host to the allowlist widens what an agent can reach. The folder is read-only inside the container, so change it from the host and rebuild.

## Known limits

- Hosts are resolved to IPs once, at start: if a CDN-backed host changes IPs, restart the container.
- DNS to any resolver stays open, a possible exfiltration channel.
- Semgrep's Python dependencies are not hash-pinned.
- The Claude Code allowlist has only `api.anthropic.com`: authenticate with an API key, or add the hosts your login flow needs. Not verified with a live session.
- The agent can still bypass git hooks (`git commit --no-verify`); CI is the guarantee for that.
- `.git/hooks` is not protected.
