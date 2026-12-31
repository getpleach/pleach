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
const { readAgents, shown: shownAgents } = require('./agents');
const { read: readHistory } = require('./stats');

const ROOT = path.join(__dirname, '..');
const BINDINGS = { java: require('../bindings/java/init'), react: require('../bindings/react/init') };
const ADAPTERS = ['null', 'claude-code', 'goose', 'antigravity'];
const GOOSE_PLUGIN = path.join('.agents', 'plugins', 'pleach');
const ANTIGRAVITY_HOOKS = path.join('.agents', 'hooks.json');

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

// shortcut: looks at the first word of the command only, except Pleach's gitleaks wrapper whose tool is gitleaks.
function slotTool(command) {
  if (/\bgitleaks-scan\.js\b/.test(command)) return 'gitleaks';
  return command.trim().split(/\s+/)[0];
}

function toolFound(tool) {
  if (tool.includes('/')) return fs.existsSync(path.resolve(project, tool));
  return spawnSync('sh', ['-c', 'command -v "$1"', 'sh', tool], { stdio: 'ignore' }).status === 0;
}

function lastPassedBySlot(historyFile) {
  const last = new Map();
  for (const run of readHistory(historyFile).lines) {
    const ts = Date.parse(run.startedAt);
    if (Number.isNaN(ts)) continue;
    for (const [name, [outcome]] of Object.entries(run.slots ?? {})) {
      if (outcome === 'pass' && ts > (last.get(name) ?? -Infinity)) last.set(name, ts);
    }
  }
  return last;
}

function formatAge(ts, now = Date.now()) {
  const days = Math.max(0, Math.floor((now - ts) / 864e5));
  if (days === 0) return 'today';
  return days === 1 ? '1 day ago' : `${days} days ago`;
}

const agents = readAgents(project);
const shown = (f) => shownAgents(project, f);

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
  const lastPassed = lastPassedBySlot(path.resolve(project, reportsDir, 'history.jsonl'));
  for (const [name, slot] of Object.entries(config.slots)) {
    const line = `${name.padEnd(19)} ${slot.status.padEnd(10)}`;
    const required = CORE.includes(name) || slot.required === true;
    if (!slot.command) {
      if (required) bad(`${line}${hints[name] ?? (slot.status === 'empty' ? 'not filled' : slot.prose)}: verify fails until it runs`);
      else info(`${line}optional, not run`);
      continue;
    }
    const tool = slotTool(slot.command);
    const problemsHere = [];
    if (!toolFound(tool)) problemsHere.push(`${tool} not found${tool.includes('/') ? '' : ' on PATH'}`);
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
    else if (slot.run === 'on-demand') {
      const passed = lastPassed.get(name);
      if (passed === undefined) info(`${line}${tool} (on demand: never passed; run verify --slot ${name})`);
      else ok(`${line}${tool} (on demand: last passed ${formatAge(passed)}; verify --slot ${name})`);
    } else ok(`${line}${tool}`);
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
  const goose = path.join(project, GOOSE_PLUGIN);
  const antigravity = (() => {
    const text = read(path.join(project, ANTIGRAVITY_HOOKS));
    if (!text) return undefined;
    try {
      const entry = JSON.parse(text)?.pleach;
      const serialized = entry ? JSON.stringify(entry) : '';
      return serialized.includes('stop-hook --format antigravity') ? [serialized] : undefined;
    } catch {
      return undefined;
    }
  })();
  const installed = {
    null: hooks.length > 0 && hooks.every((t) => t.includes('pleach-managed')) ? hooks : undefined,
    'claude-code': settings && [settings],
    goose: read(path.join(goose, 'plugin.json')).includes('pleach-managed') ? [read(path.join(goose, 'hooks', 'hooks.json'))] : undefined,
    antigravity,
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

function baselineFiles() {
  const pom = path.join(project, 'pom.xml');
  const text = fs.existsSync(pom) ? fs.readFileSync(pom, 'utf8') : '';
  return [
    ...new Set([
      ...BASELINE_FILES.filter((f) => fs.existsSync(path.join(project, f))),
      ...[...text.matchAll(/<(?:excludeFromFailureFile|suppressionsLocation)>([^<]+)</g)].map((m) => m[1].trim()),
    ]),
  ];
}

function baselines() {
  const found = baselineFiles();
  if (!found.length) return;
  console.log('\nBaselines (known violations the gates let through)');
  for (const file of found) info(`${file}: should only shrink; review changes to it like changes to the gates`);
}

// GitHub reads the first of these; GitLab also .gitlab/.
const CODEOWNERS = ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS', '.gitlab/CODEOWNERS'];

// A CODEOWNERS pattern as a test on a path from the repository root, with gitignore's rules: a pattern with a
// slash before its end is anchored at the root, one without matches at any depth; it also matches what is below.
// shortcut: no negation or escapes, which CODEOWNERS does not support either; GitLab's [Section] headers are skipped.
function ownerPattern(pattern) {
  const dir = pattern.endsWith('/');
  const body = pattern.replace(/^\//, '').replace(/\/$/, '');
  const anchored = pattern.slice(0, -1).includes('/');
  const glob = body
    .split(/(\*\*\/?|\*|\?)/)
    .map((part) => ({ '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' })[part] ?? part.replace(/[.+^${}()|[\]\\]/g, '\\$&'))
    .join('');
  // As on GitHub, docs/* matches the files in docs/ but not those deeper down.
  const below = /\*$/.test(body) && !body.endsWith('**') ? '$' : '(?:/|$)';
  const re = new RegExp(`^${anchored ? '' : '(?:.*/)?'}${glob}${dir ? '/' : below}`);
  return (file) => re.test(file);
}

// Last matching line wins, as on GitHub; a line with no owners leaves the path without one.
function ownersOf(text) {
  const rules = text
    .split('\n')
    .map((l) => l.replace(/(^|\s)#.*/, '').trim())
    .filter((l) => l && !/^\^?\[/.test(l))
    .map((l) => l.split(/\s+/))
    .map(([pattern, ...owners]) => ({ matches: ownerPattern(pattern), owners }));
  return (file) => rules.findLast((r) => r.matches(file))?.owners ?? [];
}

// Gates, CI, installed hooks and instructions need a second person's review (docs/design.md §14, #100): information
// only, since a project with one person has no one else to ask.
function owners() {
  const top = fs.realpathSync(git('rev-parse', '--show-toplevel') ?? project);
  const fromTop = (f) => path.relative(top, path.join(fs.realpathSync(path.dirname(f)), path.basename(f)));
  const inProject = (f) => path.join(project, f);
  const gates = [
    inProject('pleach.json'),
    ...baselineFiles().map(inProject),
    path.join(top, '.github', 'workflows'),
    path.join(top, '.gitlab-ci.yml'),
    inProject(path.join('.claude', 'settings.json')),
    inProject(GOOSE_PLUGIN),
    inProject(ANTIGRAVITY_HOOKS),
    ...agents.map((a) => a.file),
  ];
  console.log('\nGate owners (CODEOWNERS)');
  const file = CODEOWNERS.find((f) => fs.existsSync(path.join(top, f)));
  // CODEOWNERS is a gate too: without an owner, a change to it can take the others' away.
  const existing = [...gates, ...(file ? [path.join(top, file)] : [])].filter((f) => fs.existsSync(f));
  // A folder is covered when every file in it is.
  const files = (f) => (fs.statSync(f).isDirectory() ? fs.readdirSync(f, { recursive: true }).map((c) => path.join(f, c)).filter((c) => fs.statSync(c, { throwIfNoEntry: false })?.isFile()) : [f]);
  const ownerOf = ownersOf(file ? fs.readFileSync(path.join(top, file), 'utf8') : '');
  if (!file) info('no CODEOWNERS: a change to the gates needs no second review');
  const checks = existing.map((gate) => ({ shown: `/${fromTop(gate)}${fs.statSync(gate).isDirectory() ? '/' : ''}`, files: files(gate) }));
  // The scenarios of executable-spec are acceptance tests a human wrote or approved (§8): all .feature files, as one gate.
  const features = (git('ls-files', '--cached', '--others', '--exclude-standard', '--', '*.feature') ?? '').split('\n').filter(Boolean);
  const below = fromTop(path.join(project, 'x')).slice(0, -1);
  if (features.length) checks.push({ shown: `/${below}**/*.feature`, files: features.map((f) => path.join(project, f)) });
  const missing = [];
  for (const gate of checks) {
    const found = gate.files.map((f) => ownerOf(fromTop(f)));
    if (found.every((o) => o.length)) ok(`${gate.shown.padEnd(19)} ${[...new Set(found.flat())].join(' ')}`);
    else missing.push(gate.shown);
  }
  // doctor reads no remote settings, so it cannot see this.
  if (file) info('owners are asked only if the host requires it (GitHub: branch protection, "Require review from Code Owners")');
  if (!missing.length) return;
  if (file) info(`${file} gives no owner to: ${missing.join(', ')}`);
  info(`to ask for a second review, add to ${file ?? '.github/CODEOWNERS'} (with your reviewers):`);
  for (const gate of missing) console.log(`        ${gate} @reviewer`);
}

console.log(`pleach doctor ${version} (${project})\n`);
environment();
slots();
adapters();
baselines();
owners();
console.log(`\ndoctor: ${problems ? `${problems} to fix (exit 1)` : 'nothing to fix (exit 0)'}`);
process.exitCode = problems ? 1 : 0;
