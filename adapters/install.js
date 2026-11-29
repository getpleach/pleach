#!/usr/bin/env node
'use strict';
// Installs an adapter into a project. Usage: node adapters/install.js <adapter> <project-dir>
// The project dir must contain pleach.json and be inside a git repository.
// shortcut: installed files use absolute paths to this checkout, so they are per clone and per machine
// (git hooks are per clone anyway; Claude Code hooks go to .claude/settings.local.json, not the shared
// settings.json); move to shared, relative config once Pleach is installed as a package.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ADAPTERS = __dirname;
const VERIFY = path.join(ADAPTERS, '..', 'core', 'verify.js');
const MARKER = 'pleach-managed';

function fail(message) {
  console.error(`install: ${message}`);
  process.exit(1);
}

function installGitHooks(project, config) {
  let hooksDir;
  try {
    hooksDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-path', 'hooks'], { cwd: project, encoding: 'utf8' }).trim();
  } catch {
    fail(`${project} is not inside a git repository`);
  }
  fs.mkdirSync(hooksDir, { recursive: true });
  for (const hook of ['pre-commit', 'pre-push']) {
    const file = path.join(hooksDir, hook);
    // Never overwrite a hook someone else wrote: that would silently drop their checks.
    if (fs.existsSync(file) && !fs.readFileSync(file, 'utf8').includes(MARKER)) {
      fail(`${file} already exists and was not installed by Pleach; merge it by hand or remove it`);
    }
    // shortcut: verify checks the working tree, not only the staged changes; fine while commits are whole.
    fs.writeFileSync(file, `#!/bin/sh\n# ${MARKER}: installed by ${path.join(ADAPTERS, 'install.js')} (null adapter); reinstall to update.\nexec node "${VERIFY}" --config "${config}"\n`, { mode: 0o755 });
    fs.chmodSync(file, 0o755);
    console.log(`installed ${file}`);
  }
}

function installClaudeCode(project, config) {
  const file = path.join(project, '.claude', 'settings.local.json');
  let settings = {};
  if (fs.existsSync(file)) {
    try {
      settings = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      fail(`${file} is not valid JSON (${e.message}); fix it before installing`);
    }
  }
  const stopHook = path.join(ADAPTERS, 'claude-code', 'stop-hook.js');
  const entry = { hooks: [{ type: 'command', command: `node "${stopHook}" "${VERIFY}" "${config}"`, timeout: 600 }] };
  settings.hooks ??= {};
  // Replace an earlier Pleach entry, keep everything else.
  settings.hooks.Stop = (settings.hooks.Stop ?? []).filter((e) => !JSON.stringify(e).includes(stopHook));
  settings.hooks.Stop.push(entry);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + '\n');
  console.log(`installed Stop hook in ${file}`);
}

const INSTALLERS = { null: installGitHooks, 'claude-code': installClaudeCode };

function install(name, project, config, done = new Set()) {
  if (done.has(name)) return;
  const manifest = path.join(ADAPTERS, name, 'adapter.json');
  if (!INSTALLERS[name] || !fs.existsSync(manifest)) fail(`unknown adapter '${name}' (known: ${Object.keys(INSTALLERS).join(', ')})`);
  for (const required of JSON.parse(fs.readFileSync(manifest, 'utf8')).requires) install(required, project, config, done);
  INSTALLERS[name](project, config);
  done.add(name);
}

const [name, projectArg] = process.argv.slice(2);
if (!name || !projectArg) fail('usage: node adapters/install.js <adapter> <project-dir>');
const project = path.resolve(projectArg);
const config = path.join(project, 'pleach.json');
if (!fs.existsSync(config)) fail(`${config} not found`);
install(name, project, config);
if (!fs.existsSync(path.join(project, 'AGENTS.md'))) console.warn(`install: warning: ${project} has no AGENTS.md; agent instructions are part of the core`);
