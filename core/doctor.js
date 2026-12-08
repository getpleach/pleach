#!/usr/bin/env node
'use strict';
// doctor: shows how a project is set up for Pleach and what would stop verify, without running
// any slot or changing any file. Usage: pleach doctor [project-dir]
// Exit 0 when nothing needs fixing, 1 when something does.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');
const { version } = require('../package.json');
const { CORE, ConfigError, loadConfig, checkReportDir, gitInfo } = require('./verify');

const ROOT = path.join(__dirname, '..');
const BINDINGS = { java: require('../bindings/java/init'), react: require('../bindings/react/init') };
const ADAPTERS = ['null', 'claude-code', 'goose'];

const project = path.resolve(process.argv[2] ?? '.');
let problems = 0;
const ok = (text) => console.log(`  ok  ${text}`);
const info = (text) => console.log(`  --  ${text}`);
const bad = (text) => {
  problems++;
  console.log(`  !!  ${text}`);
};
const git = (...args) => {
  try {
    return execFileSync('git', args, { cwd: project, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return undefined;
  }
};

// shortcut: looks at the first word of the command only (a tool started by a script is not seen).
function toolFound(command) {
  const tool = command.trim().split(/\s+/)[0];
  if (tool.includes('/')) return fs.existsSync(path.resolve(project, tool));
  return spawnSync('sh', ['-c', 'command -v "$1"', 'sh', tool], { stdio: 'ignore' }).status === 0;
}

// Agents read AGENTS.md at the repository root; a project in a subdirectory may have its own.
// The same file once, though git names the top level by its real path (e.g. /private/var for /var on macOS).
const agentsFiles = () => {
  const found = [project, git('rev-parse', '--show-toplevel')].filter(Boolean).map((d) => path.join(d, 'AGENTS.md')).filter((f) => fs.existsSync(f));
  return found.filter((f, i) => found.findIndex((g) => fs.realpathSync(g) === fs.realpathSync(f)) === i);
};
// Only the folder is resolved: an AGENTS.md that links to CLAUDE.md is still shown as AGENTS.md.
const shown = (f) => path.relative(fs.realpathSync(project), path.join(fs.realpathSync(path.dirname(f)), path.basename(f))) || f;
// Every AGENTS.md read once, up front: its text, or the error code (a directory, no permission) that keeps agents out.
// Only a regular file is read: reading a named pipe would wait for a writer, and doctor would hang. Opened without
// blocking and checked on that same descriptor, so a file swapped for a pipe in between is not read either.
const agents = agentsFiles().map((file) => {
  try {
    const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0));
    try {
      if (!fs.fstatSync(fd).isFile()) return { file, error: 'not a regular file' };
      return { file, text: fs.readFileSync(fd, 'utf8') };
    } finally {
      fs.closeSync(fd);
    }
  } catch (e) {
    return { file, error: e.code ?? e.message };
  }
});

function environment() {
  console.log('Environment');
  const major = Number(process.versions.node.split('.')[0]);
  (major >= 22 ? ok : bad)(`node ${process.versions.node}${major >= 22 ? '' : ' (Pleach needs >= 22)'}`);
  try {
    gitInfo(project);
    ok('git repository');
  } catch (e) {
    bad(e.message);
  }
  if (!agents.length) bad('no AGENTS.md: agent instructions are part of the core');
  for (const { file, error } of agents) (error ? bad : ok)(`${shown(file)}${error ? `: cannot be read (${error}), so agents miss its instructions` : ''}`);
  // shortcut: recognises Pleach's own devcontainer by its firewall script; other sandboxes show as "no".
  if (fs.existsSync('/usr/local/bin/init-firewall.sh')) ok('inside the Pleach devcontainer');
  else info('not inside the Pleach devcontainer: the agent has your network and file access (see devcontainer/README.md)');
}

function slots() {
  console.log('\nSlots (pleach.json)');
  const file = path.join(project, 'pleach.json');
  if (!fs.existsSync(file)) return bad(`no pleach.json: run pleach init`);
  let config;
  try {
    config = loadConfig(file);
  } catch (e) {
    if (!(e instanceof ConfigError)) throw e;
    const pin = /pins pleach (\S+),/.exec(e.message)?.[1];
    return bad(pin ? `pleach.json pins pleach ${pin}, but this is pleach ${version}: run npx @getpleach/cli@${pin} doctor` : e.message);
  }
  // Hints from the bindings, as pleach init gives them (e.g. a tool that is missing a config file).
  const hints = {};
  for (const name of config.bindings ?? []) {
    try {
      for (const [slot, { slot: filled, hint }] of Object.entries(BINDINGS[name]?.slots(project) ?? {})) {
        // An "add this tool" hint only matters for an empty slot; a hint on a filled one is a warning.
        if (hint && (filled || config.slots[slot]?.status === 'empty')) hints[slot] = hint;
      }
    } catch {
      // A binding that cannot read the project (e.g. no pom.xml) gives no hints.
    }
  }
  const reportsDir = config.reportsDir ?? '.pleach/reports';
  for (const [name, slot] of Object.entries(config.slots)) {
    const line = `${name.padEnd(19)} ${slot.status.padEnd(10)}`;
    const required = CORE.includes(name) || slot.required === true;
    if (!slot.command) {
      if (required) bad(`${line}${hints[name] ?? (slot.status === 'empty' ? 'not filled' : slot.prose)}: verify fails until it runs`);
      else info(`${line}optional, not run`);
      continue;
    }
    const tool = slot.command.trim().split(/\s+/)[0];
    const problemsHere = [];
    if (!toolFound(slot.command)) problemsHere.push(`${tool} not found${tool.includes('/') ? '' : ' on PATH'}`);
    if (slot.report.path?.endsWith('/')) {
      try {
        checkReportDir(name, path.resolve(project, slot.report.path), project, reportsDir);
      } catch (e) {
        if (!(e instanceof ConfigError)) throw e;
        problemsHere.push(e.message.replace(`slot '${name}': `, ''));
      }
    }
    if (hints[name]) problemsHere.push(hints[name]);
    if (problemsHere.length) bad(`${line}${problemsHere.join('; ')}`);
    else ok(`${line}${tool}${slot.run === 'on-demand' ? ` (on demand: verify --slot ${name})` : ''}`);
  }
  // The canary lives in two hand-written copies: a typo in either makes verify flag every commit (#98).
  // Matched as verify matches it: the trailer's name in any case (as git does), the value exactly, each a whole word.
  // Only the readable AGENTS.md: environment() has already counted a missing or unreadable one.
  const readable = agents.filter((a) => !a.error);
  if (config.canary && agents.length && !readable.length) info(`canary              not checked: no AGENTS.md can be read`);
  if (config.canary && readable.length) {
    const { trailer, value } = config.canary;
    const anyCase = [...trailer].map((c) => (/[a-z]/i.test(c) ? `[${c.toLowerCase()}${c.toUpperCase()}]` : c)).join('');
    const asked = new RegExp(`(^|[^A-Za-z0-9-])${anyCase}:[ \\t]*${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[\\s\`'".,;:)])`, 'm');
    const found = readable.find((a) => asked.test(a.text));
    if (found) ok(`canary              ${trailer} trailer, asked for in ${shown(found.file)}`);
    else bad(`canary              ${readable.map((a) => shown(a.file)).join(', ')}: no line asks for the ${trailer} trailer with the value in pleach.json: verify would flag every commit`);
  }
  const ignored = spawnSync('git', ['check-ignore', '-q', `${reportsDir}/`], { cwd: project }).status === 0;
  if (!ignored) bad(`${reportsDir}/ is not ignored by git: add it (or .pleach/) to .gitignore`);
}

// The Pleach version an installed hook runs: the npx pin written in it, or undefined (a checkout's path).
const hookPin = (text) => /@getpleach\/cli@(\S+)/.exec(text)?.[1];

function adapters() {
  console.log('\nAdapters');
  const hooksDir = git('rev-parse', '--path-format=absolute', '--git-path', 'hooks');
  const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');
  const hooks = hooksDir === undefined ? [] : ['pre-commit', 'pre-push'].map((h) => read(path.join(hooksDir, h)));
  const settings = ['settings.json', 'settings.local.json'].map((f) => read(path.join(project, '.claude', f))).find((t) => t.includes('claude-stop-hook'));
  const goose = path.join(project, '.agents', 'plugins', 'pleach');
  const installed = {
    null: hooks.length > 0 && hooks.every((t) => t.includes('pleach-managed')) ? hooks : undefined,
    'claude-code': settings && [settings],
    goose: read(path.join(goose, 'plugin.json')).includes('pleach-managed') ? [read(path.join(goose, 'hooks', 'hooks.json'))] : undefined,
  };
  let pin;
  try {
    pin = JSON.parse(fs.readFileSync(path.join(project, 'pleach.json'), 'utf8')).pleach;
  } catch {
    // slots() already reports a missing or unreadable pleach.json.
  }
  const caps = (name) => Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, 'adapters', name, 'adapter.json'), 'utf8')).capabilities);
  for (const name of ADAPTERS) {
    const runs = installed[name]?.map(hookPin) ?? [];
    const stale = runs.findIndex((v) => v !== pin);
    if (stale >= 0) {
      // Hooks have the version written in, so a pin change needs a reinstall (verify then refuses to run).
      bad(`${name.padEnd(12)} installed for pleach ${runs[stale] ?? 'from a checkout'}, but pleach.json pins ${pin ?? 'no version'}: run pleach install ${name}`);
    } else if (installed[name]) ok(`${name.padEnd(12)} ${caps(name).join(', ')}`);
    // null holds the guarantees that work with any agent; the others only add a faster loop.
    else if (name === 'null') bad(`${name.padEnd(12)} not installed: nothing runs verify on commit or push (pleach install null)`);
    else info(`${name.padEnd(12)} not installed: no ${caps(name).filter((c) => !caps('null').includes(c)).join(', ')} (pleach install ${name})`);
  }
}

// Known violations frozen with each tool's own mechanism (docs/getting-started.md, "Existing projects").
// shortcut: default file names and the pom's own settings only; a store configured elsewhere is not seen.
const BASELINE_FILES = ['eslint-suppressions.json', '.dependency-cruiser-known-violations.json', '.gitleaksignore', 'archunit_store'];

function baselines() {
  const pom = path.join(project, 'pom.xml');
  const text = fs.existsSync(pom) ? fs.readFileSync(pom, 'utf8') : '';
  const found = [
    ...BASELINE_FILES.filter((f) => fs.existsSync(path.join(project, f))),
    ...[...text.matchAll(/<(?:excludeFromFailureFile|suppressionsLocation)>([^<]+)</g)].map((m) => m[1].trim()),
  ];
  if (!found.length) return;
  console.log('\nBaselines (known violations the gates let through)');
  for (const file of [...new Set(found)]) info(`${file}: should only shrink; review changes to it like changes to the gates`);
}

console.log(`pleach doctor ${version} (${project})\n`);
environment();
slots();
adapters();
baselines();
console.log(`\ndoctor: ${problems ? `${problems} to fix (exit 1)` : 'nothing to fix (exit 0)'}`);
process.exitCode = problems ? 1 : 0;
