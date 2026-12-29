#!/usr/bin/env node
'use strict';
// Installs an adapter into a project. Usage: pleach install <adapter> [project-dir]
// The project dir must contain pleach.json and be inside a git repository.
//
// If pleach.json pins a version ("pleach": "x.y.z"), installed hooks run `npx @getpleach/cli@x.y.z`:
// no machine-specific paths, so the Claude Code hook goes to the shared .claude/settings.json.
// Without a pin (e.g. a checkout of this repo), hooks use absolute paths to this checkout and the
// Claude Code hook goes to .claude/settings.local.json.
// The goose hook is a project plugin in .agents/plugins/pleach/ and the Antigravity hook lives in
// .agents/hooks.json either way.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { readAgents, shown } = require('../core/agents');

const ADAPTERS = __dirname;
const BIN = path.join(ADAPTERS, '..', 'bin', 'pleach.js');
const MARKER = 'pleach-managed';
const STOP_HOOK_MARKERS = ['claude-stop-hook', path.join(ADAPTERS, 'claude-code', 'stop-hook.js')];
const GOOSE_PLUGIN = path.join('.agents', 'plugins', 'pleach');
const ANTIGRAVITY_HOOKS = path.join('.agents', 'hooks.json');
const ANTIGRAVITY_MARKER = 'stop-hook --format antigravity';

function fail(message) {
  console.error(`install: ${message}`);
  process.exit(1);
}

// How installed files invoke Pleach.
function launcher(pin) {
  return pin ? `npx --yes @getpleach/cli@${pin}` : `node "${BIN}"`;
}

function installGitHooks({ project, pin }) {
  let hooksDir, top;
  try {
    const git = (...args) => execFileSync('git', args, { cwd: project, encoding: 'utf8' }).trim();
    hooksDir = git('rev-parse', '--path-format=absolute', '--git-path', 'hooks');
    top = git('rev-parse', '--show-toplevel');
  } catch {
    fail(`${project} is not inside a git repository`);
  }
  // Pinned hooks find the project relative to the repo root, so they work in any clone.
  const rel = path.relative(top, project);
  const cd = pin ? `cd "$(git rev-parse --show-toplevel)${rel ? `/${rel}` : ''}"` : `cd "${project}"`;
  fs.mkdirSync(hooksDir, { recursive: true });
  for (const hook of ['pre-commit', 'pre-push']) {
    const file = path.join(hooksDir, hook);
    // Never overwrite a hook someone else wrote: that would silently drop their checks.
    if (fs.existsSync(file) && !fs.readFileSync(file, 'utf8').includes(MARKER)) {
      fail(`${file} already exists and was not installed by Pleach; merge it by hand or remove it`);
    }
    // shortcut: verify checks the working tree, not only the staged changes; fine while commits are whole.
    // pre-commit checks what changed since HEAD; pre-push (and CI) run everything.
    const only = hook === 'pre-commit' ? ' --changed-only' : '';
    // git sends pre-push one line per ref; a local sha of all zeros is a deletion, which pushes no code (#52).
    const skipDeletions = hook === 'pre-push' ? 'while read -r _ sha _ _; do case $sha in *[!0]*) pushes=1 ;; esac; done\n[ -n "$pushes" ] || exit 0\n' : '';
    fs.writeFileSync(file, `#!/bin/sh\n# ${MARKER}: installed by pleach install (null adapter); reinstall to update.\n${skipDeletions}${cd} && PLEACH_TRIGGER=${hook} exec ${launcher(pin)} verify --config pleach.json${only}\n`);
    fs.chmodSync(file, 0o755);
    console.log(`installed ${file}`);
  }
}

function installClaudeCode({ project, config, pin }) {
  const file = path.join(project, '.claude', pin ? 'settings.json' : 'settings.local.json');
  let settings = {};
  if (fs.existsSync(file)) {
    try {
      settings = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      fail(`${file} is not valid JSON (${e.message}); fix it before installing`);
    }
  }
  const configArg = pin ? '"$CLAUDE_PROJECT_DIR/pleach.json"' : `"${config}"`;
  const entry = { hooks: [{ type: 'command', command: `${launcher(pin)} claude-stop-hook ${configArg}`, timeout: 600 }] };
  settings.hooks ??= {};
  // Replace an earlier Pleach entry, keep everything else.
  settings.hooks.Stop = (settings.hooks.Stop ?? []).filter((e) => !STOP_HOOK_MARKERS.some((m) => JSON.stringify(e).includes(m)));
  settings.hooks.Stop.push(entry);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + '\n');
  console.log(`installed Stop hook in ${file}`);
}

// goose runs the same Stop hook script: exit 2 with the reason on stderr blocks the end of the turn.
function installGoose({ project, config, pin }) {
  const dir = path.join(project, GOOSE_PLUGIN);
  const manifest = path.join(dir, 'plugin.json');
  if (fs.existsSync(manifest) && !fs.readFileSync(manifest, 'utf8').includes(MARKER)) {
    fail(`${manifest} already exists and was not installed by Pleach; merge it by hand or remove it`);
  }
  // goose sets $PLUGIN_ROOT to the plugin dir, so a pinned hook finds pleach.json in any clone.
  const configArg = pin ? `"$PLUGIN_ROOT/../../../pleach.json"` : `"${config}"`;
  const hooks = { hooks: { Stop: [{ hooks: [{ type: 'command', command: `${launcher(pin)} stop-hook ${configArg}`, timeout: 600 }] }] } };
  fs.mkdirSync(path.join(dir, 'hooks'), { recursive: true });
  fs.writeFileSync(manifest, JSON.stringify({ name: 'pleach', version: pin ?? '0.0.0', description: `${MARKER}: runs pleach verify when goose finishes a turn (pleach install goose; reinstall to update)` }, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'hooks', 'hooks.json'), JSON.stringify(hooks, null, 2) + '\n');
  console.log(`installed goose Stop hook in ${dir}`);
  if (!pin) console.warn(`install: ${dir} has paths to this machine; do not commit it`);
}

// Antigravity runs Stop hooks from .agents/hooks.json, with CWD set to .agents/: exit 0 with
// {"decision":"continue","reason":"..."} on stdout blocks the end of the turn.
function installAntigravity({ project, config, pin }) {
  const file = path.join(project, ANTIGRAVITY_HOOKS);
  let hooks = {};
  if (fs.existsSync(file)) {
    try {
      hooks = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      fail(`${file} is not valid JSON (${e.message}); fix it before installing`);
    }
    if (!hooks || typeof hooks !== 'object' || Array.isArray(hooks)) {
      fail(`${file} must be a JSON object; fix it before installing`);
    }
    if (hooks.pleach !== undefined && !JSON.stringify(hooks.pleach).includes(ANTIGRAVITY_MARKER)) {
      fail(`${file} already has a 'pleach' entry not installed by Pleach; merge it by hand or remove it`);
    }
  }
  // Antigravity runs hooks with CWD set to the directory containing hooks.json (.agents/), so ../pleach.json works in any clone.
  const configArg = pin ? '../pleach.json' : `"${config}"`;
  hooks.pleach = {
    Stop: [{ type: 'command', command: `${launcher(pin)} ${ANTIGRAVITY_MARKER} ${configArg}`, timeout: 600 }],
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(hooks, null, 2) + '\n');
  console.log(`installed Antigravity Stop hook in ${file}`);
  if (!pin) console.warn(`install: ${file} has paths to this machine; do not commit it`);
}

const INSTALLERS = { null: installGitHooks, 'claude-code': installClaudeCode, goose: installGoose, antigravity: installAntigravity };

function install(name, target, done = new Set()) {
  if (done.has(name)) return;
  const manifest = path.join(ADAPTERS, name, 'adapter.json');
  if (!INSTALLERS[name] || !fs.existsSync(manifest)) fail(`unknown adapter '${name}' (known: ${Object.keys(INSTALLERS).join(', ')})`);
  for (const required of JSON.parse(fs.readFileSync(manifest, 'utf8')).requires) install(required, target, done);
  INSTALLERS[name](target);
  done.add(name);
}

const [name, projectArg = '.'] = process.argv.slice(2);
if (!name) fail('usage: pleach install <adapter> [project-dir]');
const project = path.resolve(projectArg);
const config = path.join(project, 'pleach.json');
if (!fs.existsSync(config)) fail(`${config} not found`);
let pin;
try {
  pin = JSON.parse(fs.readFileSync(config, 'utf8')).pleach;
} catch (e) {
  fail(`${config} is not valid JSON (${e.message})`);
}
if (!pin) console.warn(`install: ${config} pins no Pleach version; hooks use absolute paths to this checkout (${path.dirname(BIN)})`);
install(name, { project, config, pin });
// verify needs a commit, so the pre-commit hook would block the first one (#38).
try {
  execFileSync('git', ['rev-parse', '--verify', '-q', 'HEAD'], { cwd: project, stdio: 'ignore' });
} catch {
  console.warn('install: warning: this repository has no commit yet, and verify needs one: the pre-commit hook will block the first commit. Make it with git commit --no-verify, then run verify.');
}
// Looked for as doctor does: here or at the repository root, and readable.
const agents = readAgents(project);
if (!agents.length) console.warn(`install: warning: ${project} has no AGENTS.md, nor has its repository; agent instructions are part of the core`);
for (const { file, error } of agents) {
  if (error) console.warn(`install: warning: ${shown(project, file)} cannot be read (${error}), so agents miss its instructions`);
}
