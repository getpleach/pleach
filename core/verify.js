#!/usr/bin/env node
'use strict';
// verify: runs a project's slots and writes run.json. Contract: core/slots.md, core/schemas.md.
// Usage: pleach verify (or node core/verify.js) [--config pleach.json] [--slot <name>]... [--changed-only] [--format text|json]

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { version } = require('../package.json');
const { findings, contradiction } = require('./findings');

const CORE = ['format', 'static-analysis', 'architecture-rules', 'unit-tests', 'secrets', 'sast'];
const STATUSES = ['native', 'generic', 'prose-only', 'empty'];
const EXT = { 'junit-xml': 'xml', sarif: 'sarif', json: 'json' };
const EXIT = { pass: 0, fail: 1, error: 2 };
const RUNS = ['always', 'on-demand'];
// Who launched verify (run.json context.trigger): installed hooks set PLEACH_TRIGGER, CI sets CI.
const TRIGGERS = ['agent', 'pre-commit', 'pre-push', 'ci', 'manual', 'benchmark'];
// history.jsonl keeps one line per run, the most recent HISTORY_MAX.
const HISTORY_MAX = 1000;
// How many findings the text output lists for each failed slot.
const FINDINGS_MAX = 10;
// SARIF files may also end in .sarif.json (SARIF 2.1.0 §3.2); PMD's SARIF renderer writes that.
const isReport = (file, format) => file.endsWith(`.${EXT[format]}`) || (format === 'sarif' && file.endsWith('.sarif.json'));
// Slot commands reach the binding helpers of the running Pleach through this variable.
const BINDINGS = path.join(__dirname, '..', 'bindings');
// How each binding declares dependencies, and where it looks them up.
const DEPENDENCIES = { java: require('../bindings/java/dependencies'), react: require('../bindings/react/dependencies') };
// Asking a registry about a new dependency (#99): never longer than this, never more than this much text.
const REGISTRY_TIMEOUT_MS = 5000;
const REGISTRY_MAX_BYTES = 4 * 1024 * 1024;
// A package first published less than this long ago is flagged: a hallucinated name someone registered is new.
const RECENT_DAYS = 30;

class ConfigError extends Error {}

function parseArgs(argv) {
  const opts = { config: 'pleach.json', slots: [], format: 'text', changedOnly: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      if (argv[i + 1] === undefined) throw new ConfigError(`${arg} needs a value`);
      return argv[++i];
    };
    if (arg === '--config') opts.config = value();
    else if (arg === '--slot') opts.slots.push(value());
    else if (arg === '--format') opts.format = value();
    else if (arg === '--changed-only') opts.changedOnly = true;
    else throw new ConfigError(`unknown option '${arg}'`);
  }
  if (!['text', 'json'].includes(opts.format)) throw new ConfigError(`--format must be text or json`);
  return opts;
}

// shortcut: hand-written checks for the rules verify relies on, not full validation against
// config.schema.json; upgrade when the CLI can take a schema validator dependency.
function loadConfig(file) {
  let config;
  try {
    config = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new ConfigError(`cannot read config ${file}: ${e.message}`);
  }
  if (config.version !== 1) throw new ConfigError('config version must be 1');
  // A pinned project must run with exactly that Pleach: hooks, CI and agents then share one version.
  if (config.pleach !== undefined && config.pleach !== version) {
    throw new ConfigError(`${path.basename(file)} pins pleach ${config.pleach}, but this is pleach ${version} (git hooks and the Claude Code hook run the version they were installed with: reinstall them with npx @getpleach/cli@${config.pleach} install <adapter>)`);
  }
  const slots = config.slots;
  if (!slots || typeof slots !== 'object') throw new ConfigError('config has no slots');
  const missing = CORE.filter((name) => !(name in slots));
  if (missing.length) throw new ConfigError(`core slots must be declared: ${missing.join(', ')}`);

  for (const [name, slot] of Object.entries(slots)) {
    const where = `slot '${name}'`;
    if (!STATUSES.includes(slot.status)) throw new ConfigError(`${where}: status must be one of ${STATUSES.join(', ')}`);
    if (CORE.includes(name) && slot.required === false) throw new ConfigError(`${where}: core slots are always required`);
    const runnable = slot.status === 'native' || slot.status === 'generic';
    if (runnable && (typeof slot.command !== 'string' || !slot.command)) throw new ConfigError(`${where}: needs a command`);
    if (runnable && !(slot.report?.format in EXT)) throw new ConfigError(`${where}: report.format must be one of ${Object.keys(EXT).join(', ')}`);
    if (!runnable && slot.command) throw new ConfigError(`${where}: a ${slot.status} slot has no command`);
    if (slot.status === 'prose-only' && !slot.prose) throw new ConfigError(`${where}: prose-only needs 'prose'`);
    if (slot.status === 'empty' && slot.prose) throw new ConfigError(`${where}: an empty slot has no prose`);
    if (slot.run !== undefined && !RUNS.includes(slot.run)) throw new ConfigError(`${where}: run must be one of ${RUNS.join(', ')}`);
    if (CORE.includes(name) && slot.run === 'on-demand') throw new ConfigError(`${where}: core slots always run`);
    if (slot.changedOnly !== undefined && (!runnable || typeof slot.changedOnly !== 'string' || !slot.changedOnly)) {
      throw new ConfigError(`${where}: changedOnly must be a command, on a native or generic slot`);
    }
  }
  const { canary } = config;
  // The trailer's name goes into a git format string: letters, digits and '-' only, as git's own trailers.
  // The value has no surrounding space: commits' values are trimmed before the comparison.
  const ok = (re, s) => typeof s === 'string' && re.test(s);
  if (canary !== undefined && !(ok(/^[A-Za-z0-9-]+$/, canary?.trailer) && ok(/^\S([^\n\r]*\S)?$/, canary.value))) {
    throw new ConfigError(`canary needs a trailer (letters, digits, '-') and a value on one line, with no surrounding space`);
  }
  return config;
}

function gitInfo(root) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  let commit;
  try {
    commit = git('rev-parse', 'HEAD');
  } catch {
    throw new ConfigError('verify needs a git repository with at least one commit');
  }
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  const info = { commit, dirty: git('status', '--porcelain') !== '' };
  if (branch !== 'HEAD') info.branch = branch;
  return info;
}

// verify empties a report directory before each run, so it must be a build output: inside the
// project, ignored by git, holding no tracked file, and not where verify writes its own reports.
function checkReportDir(name, dir, root, reportsDir) {
  const where = `slot '${name}': report directory`;
  const rel = path.relative(root, dir);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new ConfigError(`${where} must be inside the project, not the project itself`);
  if (!path.relative(dir, path.resolve(root, reportsDir)).startsWith('..')) throw new ConfigError(`${where} ${rel}/ must not hold ${reportsDir}`);
  const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (git('check-ignore', '-q', `${rel}/`).status !== 0) throw new ConfigError(`${where} ${rel}/ must be ignored by git (a build output); verify empties it before each run`);
  if (git('ls-files', '--', rel).stdout.trim()) throw new ConfigError(`${where} ${rel}/ holds files tracked by git; verify empties it before each run`);
}

// What --changed-only compares: the working tree (tracked changes and untracked files) against HEAD,
// within the project. `files` lists the changed files that still exist, relative to the project.
function changedFiles(root) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  const untracked = git('ls-files', '--others', '--exclude-standard');
  const deleted = git('diff', '--name-only', '--relative', '--diff-filter=D', 'HEAD');
  const files = [...git('diff', '--name-only', '--relative', '--diff-filter=d', 'HEAD'), ...untracked];
  return { any: files.length + deleted.length > 0, files };
}

// Where the branch left the default branch, so that an agent's own commits do not hide what it deleted;
// HEAD when no such branch is known (no remote, or a shallow clone).
function branchBase(root) {
  const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  const refs = [process.env.GITHUB_BASE_REF, 'HEAD', 'main', 'master'].filter(Boolean).map((b) => `refs/remotes/origin/${b}`);
  for (const ref of refs) {
    const r = git('merge-base', 'HEAD', ref);
    if (r.status === 0) return r.stdout.trim();
  }
  return git('rev-parse', 'HEAD').stdout.trim();
}

// Test files deleted since the branch's base, committed or not. The tests that are left still pass, so no slot
// notices (#77). A warning: deleting a test can be right, and whoever reviews decides.
const TEST_FILE = /(^|\/)(src\/test|__tests__)\/|\.(test|spec)\.[^/.]+$/;
function deletedTests(root, base) {
  // -M: a moved test is not a deleted one (once git knows the new file).
  const r = spawnSync('git', ['diff', '-z', '--name-only', '--relative', '--diff-filter=D', '-M', base], { cwd: root, encoding: 'utf8' });
  return { base, files: (r.stdout ?? '').split('\0').filter((f) => TEST_FILE.test(f)) };
}

// Commits since the branch's base without the trailer AGENTS.md asks for, with its value (#98): an agent that
// lost its instructions stops adding it. A detector, not a prevention: a warning. Merge commits are not looked at.
// One line per commit, fields split by NUL: neither a subject nor an (unfolded) trailer value can hold either.
// A failed git log, or a git older than 2.24 that prints the placeholder as is, is "not checked", never an all-clear.
function canaryCheck(root, base, { trailer, value }) {
  const r = spawnSync('git', ['log', '--no-merges', `--format=%H%x00%s%x00%(trailers:key=${trailer},valueonly,separator=%x00)`, `${base}..HEAD`], { cwd: root, encoding: 'utf8', maxBuffer: Infinity });
  const records = (r.stdout ?? '').split('\n').filter(Boolean).map((c) => c.split('\0'));
  if (r.status !== 0 || records.some(([, , ...values]) => values.some((v) => v.startsWith('%(trailers')))) {
    return { base, trailer, commits: [], reason: r.status !== 0 ? 'git log failed' : 'git too old (needs 2.24)' };
  }
  const commits = records.filter(([, , ...values]) => !values.some((v) => v.trim() === value)).map(([commit, subject]) => ({ commit, subject }));
  return { base, trailer, commits };
}

// GET for the bindings' lookups; text is null when the body passes REGISTRY_MAX_BYTES or the answer is not a 200.
async function get(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS) });
  if (res.status !== 200) {
    await res.body?.cancel();
    return { status: res.status, text: null };
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > REGISTRY_MAX_BYTES) return { status: res.status, text: null }; // leaving the loop cancels the body
    chunks.push(chunk);
  }
  return { status: res.status, text: Buffer.concat(chunks).toString('utf8') };
}

// Whether a new dependency is in its registry, and how new it is (slopsquatting, #99). A note on the warning:
// it never changes the result, and no answer is "unchecked", not a failure.
async function registryCheck(lookup, name, root) {
  try {
    const found = await lookup(name, root, get);
    const recent = found.firstPublished && Date.now() - Date.parse(found.firstPublished) < RECENT_DAYS * 864e5;
    return recent ? { ...found, status: 'recent' } : found;
  } catch (e) {
    const reason = e.name === 'TimeoutError' ? `no answer in ${REGISTRY_TIMEOUT_MS / 1000}s` : 'registry unreachable';
    return { status: 'unchecked', reason };
  }
}

// Direct dependencies that no manifest of the project had at the branch's base (#84). A warning: a new dependency is
// a human decision. Names, not versions; all manifests together, so a dependency moved between modules is not new.
// Each is then looked up in its registry, once per name.
async function newDependencies(root, base, bindings = []) {
  const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: Infinity }).stdout ?? '';
  const packages = [];
  const checks = new Map();
  for (const { MANIFEST, dependencies, lookup } of Object.keys(DEPENDENCIES).filter((b) => bindings.includes(b)).map((b) => DEPENDENCIES[b])) {
    const manifests = (list) => [...new Set(list.split('\0'))].filter((f) => path.posix.basename(f) === MANIFEST && !/(^|\/)node_modules\//.test(f));
    const read = (file, text) => {
      try {
        return dependencies(text());
      } catch (e) {
        console.error(`verify: warning: cannot read the dependencies in ${file}: ${e.message}`);
        return [];
      }
    };
    const before = new Set(manifests(git('ls-tree', '-r', '-z', '--name-only', base)).flatMap((f) => read(`${base.slice(0, 7)}:${f}`, () => git('show', `${base}:./${f}`))));
    for (const manifest of manifests(git('ls-files', '-z', '--cached', '--others', '--exclude-standard')).sort()) {
      const file = path.join(root, manifest);
      if (!fs.existsSync(file)) continue; // deleted, not committed yet
      for (const name of new Set(read(manifest, () => fs.readFileSync(file, 'utf8')))) {
        if (before.has(name)) continue;
        if (!checks.has(`${MANIFEST}\0${name}`)) checks.set(`${MANIFEST}\0${name}`, registryCheck(lookup, name, root));
        packages.push({ manifest, name, registry: checks.get(`${MANIFEST}\0${name}`) });
      }
    }
  }
  for (const p of packages) p.registry = await p.registry;
  return { base, packages };
}

const isRequired = (name, slot) => CORE.includes(name) || slot.required === true;

// The files of a slot's report: the report itself, or the reports in its directory.
function reportFiles(report, root) {
  const at = path.resolve(root, report.path);
  if (!fs.existsSync(at)) return [];
  return report.path.endsWith('/') ? fs.readdirSync(at).filter((f) => isReport(f, report.format)).sort().map((f) => path.join(at, f)) : [at];
}

function runSlot(name, slot, root, reportsDir, changed) {
  const result = { name, status: slot.status, required: isRequired(name, slot) };
  if (changed && !changed.any) return { ...result, outcome: 'not-run', changedOnly: 'unchanged' };
  if (!slot.command) return { ...result, outcome: 'not-run' };

  const format = slot.report.format;
  const report = { format, path: slot.report.path ?? path.join(reportsDir, `${name}.${EXT[format]}`) };
  const reportFile = path.resolve(root, report.path);
  // A path ending in '/' is a directory of reports (e.g. one JUnit file per test class).
  const isDir = report.path.endsWith('/');
  fs.rmSync(reportFile, { force: true, recursive: isDir }); // a stale report must not pass for this run's report

  const started = Date.now();
  // Slot output goes to stderr so that --format json keeps stdout clean.
  // The Stop hook finds each slot's output by this line; the newline is for a tool that did not end its last one.
  console.error(`\nverify: running slot '${name}'`);
  // With --changed-only, a slot's changedOnly command checks only the changed files; with none left
  // (only deletions), or without one, the slot runs whole.
  const onChanged = Boolean(changed && slot.changedOnly && changed.files.length);
  const env = { ...process.env, PLEACH_BINDINGS: BINDINGS, ...(changed && { PLEACH_CHANGED_FILES: changed.list, PLEACH_BASE: changed.base }) };
  const run = spawnSync(onChanged ? slot.changedOnly : slot.command, { shell: true, cwd: root, stdio: ['ignore', 2, 2], env });
  const exitCode = run.status ?? -1; // null when killed by a signal
  let outcome = exitCode === 0 ? 'pass' : exitCode === 1 ? 'fail' : 'error';
  const files = reportFiles(report, root);
  if (!files.length) {
    console.error(`verify: slot '${name}' wrote no report at ${report.path}${isDir ? `*.${EXT[format]}` : ''}`);
    outcome = 'error';
  } else if (outcome === 'pass') {
    const reason = contradiction(files, format, onChanged);
    if (reason) {
      console.error(`verify: slot '${name}' exited 0, but its report at ${report.path} does not show a pass: ${reason}`);
      outcome = 'error';
    }
  }
  return { ...result, outcome, exitCode, durationMs: Date.now() - started, report, ...(onChanged && { changedOnly: 'files' }) };
}

// Indented, under the slot's line: the Stop hook reads the slot lines.
function printFindings({ report }, root) {
  const found = findings(reportFiles(report, root), report.format, root);
  for (const line of found.slice(0, FINDINGS_MAX)) console.log(`  ${line}`);
  if (found.length > FINDINGS_MAX) console.log(`  ... ${found.length - FINDINGS_MAX} more in ${report.path}`);
}

// On GitHub Actions, as an annotation: nobody opens the log of a green run.
// File and package names come from the branch: no control characters, so that they cannot start a line of their own.
function printWarning(title, items) {
  const lines = [`${title}:`, ...items.map((i) => `  ${i.replace(/\p{Cc}/gu, '?')}`)];
  if (process.env.GITHUB_ACTIONS === 'true') console.log(`\n::warning title=pleach verify::${lines.join('\n').replace(/%/g, '%25').replace(/\n/g, '%0A')}`);
  else console.log(`\nwarning: ${lines.join('\n')}`);
}

const registryNote = ({ status, registry, firstPublished, reason }) => ({
  missing: `  not found on ${registry}: a made-up name?`,
  recent: `  first published ${firstPublished?.slice(0, 10)} on ${registry}: very new`,
  unchecked: `  not checked: ${reason}`,
})[status] ?? '';

function printText(run, root) {
  for (const s of run.slots) {
    const label = s.outcome === 'not-run' ? `not run (${s.run ?? s.changedOnly ?? s.status})` : `${s.outcome}${s.changedOnly ? ' (changed files)' : ''}`;
    const time = s.durationMs === undefined ? '' : `  ${(s.durationMs / 1000).toFixed(1)}s`;
    console.log(`${s.name.padEnd(20)} ${label.padEnd(20)}${s.required ? '' : ' optional'}${time}`);
    if (s.outcome === 'fail') printFindings(s, root);
  }
  const { deletedTests: { base, files }, newDependencies: { packages } } = run;
  if (files.length) printWarning(`test files deleted since ${base.slice(0, 7)}`, files);
  if (packages.length) printWarning(`new dependencies since ${base.slice(0, 7)} (a human decides on each)`, packages.map((p) => `${p.manifest}  ${p.name}${registryNote(p.registry)}`));
  // The value is not printed: whoever lost it should read AGENTS.md again.
  if (run.canary?.reason) printWarning(`canary not checked`, [run.canary.reason]);
  if (run.canary?.commits.length) printWarning(`commits since ${base.slice(0, 7)} without the ${run.canary.trailer} trailer AGENTS.md asks for (instructions lost?)`, run.canary.commits.map((c) => `${c.commit.slice(0, 7)}  ${c.subject}`));
  const ranAny = run.slots.some((s) => s.outcome !== 'not-run');
  const summary = run.result.outcome === 'pass' && !ranAny
    ? (run.slots.some((s) => s.changedOnly === 'unchanged') ? 'nothing changed, nothing checked' : 'nothing checked')
    : run.result.outcome;
  console.log(`\nverify: ${summary} (exit ${run.result.exitCode})`);
}

function trigger(env) {
  if (env.PLEACH_TRIGGER) {
    if (!TRIGGERS.includes(env.PLEACH_TRIGGER)) throw new ConfigError(`PLEACH_TRIGGER must be one of ${TRIGGERS.join(', ')}`);
    return env.PLEACH_TRIGGER;
  }
  return env.CI && env.CI !== 'false' ? 'ci' : 'manual';
}

// One line per run, for pleach stats: what ran, who launched it, how it went, how long it took.
function historyLine(run) {
  const ran = run.slots.filter((s) => s.outcome !== 'not-run');
  // Names, not counts: a warning repeats on every run of its branch, and labelling it needs to know which one (#152).
  const warnings = Object.fromEntries(
    [
      ['deletedTests', run.deletedTests.files],
      ['newDependencies', run.newDependencies.packages.map((p) => `${p.manifest} ${p.name}`)],
      ['canary', (run.canary?.commits ?? []).map((c) => c.commit)],
    ].filter(([, items]) => items.length),
  );
  return {
    id: run.id,
    startedAt: run.startedAt,
    durationMs: Date.parse(run.finishedAt) - Date.parse(run.startedAt),
    trigger: run.context.trigger,
    version: run.tool.version,
    commit: run.git.commit,
    dirty: run.git.dirty,
    ...(run.options.changedOnly && { changedOnly: true }),
    ...(run.options.slots && { only: run.options.slots }), // verify --slot
    outcome: run.result.outcome,
    slots: Object.fromEntries(ran.map((s) => [s.name, [s.outcome, s.durationMs]])),
    ...(Object.keys(warnings).length && { warnings }),
  };
}

function appendHistory(file, line) {
  // The history is a record, not a gate: failing to write it must not change verify's result.
  try {
    fs.appendFileSync(file, JSON.stringify(line) + '\n');
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    if (lines.length > HISTORY_MAX) fs.writeFileSync(file, lines.slice(-HISTORY_MAX).join('\n') + '\n');
  } catch (e) {
    console.error(`verify: warning: could not write ${file}: ${e.message}`);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const configFile = path.resolve(opts.config);
  const config = loadConfig(configFile);
  const root = path.dirname(configFile);
  const unknown = opts.slots.filter((name) => !(name in config.slots));
  if (unknown.length) throw new ConfigError(`unknown slot: ${unknown.join(', ')}`);

  const reportsDir = config.reportsDir ?? '.pleach/reports';
  const context = { trigger: trigger(process.env) };
  const startedAt = new Date().toISOString();
  const git = gitInfo(root); // before running slots, so dirty reflects the code under test
  fs.mkdirSync(path.resolve(root, reportsDir), { recursive: true });
  let changed;
  if (opts.changedOnly) {
    changed = { ...changedFiles(root), base: git.commit, list: path.resolve(root, reportsDir, 'changed-files.txt') };
    fs.writeFileSync(changed.list, changed.files.map((f) => `${f}\n`).join(''));
  }

  // An on-demand slot (e.g. slow mutation testing) runs only when named with --slot.
  const names = opts.slots.length ? opts.slots : Object.keys(config.slots).filter((name) => config.slots[name].run !== 'on-demand');
  const owners = new Map(); // report path -> slot: verify empties a slot's report first, so one slot would wipe another's
  for (const name of names) {
    const p = config.slots[name].report?.path;
    if (!config.slots[name].command || !p) continue;
    const resolved = path.resolve(root, p);
    if (owners.has(resolved)) throw new ConfigError(`slots '${owners.get(resolved)}' and '${name}' share the report ${p}; give each its own`);
    owners.set(resolved, name);
    if (p.endsWith('/')) checkReportDir(name, resolved, root, reportsDir);
  }
  // Without --slot, skipped on-demand slots are still listed in run.json, as not-run.
  const slots = (opts.slots.length ? names : Object.keys(config.slots)).map((name) =>
    names.includes(name)
      ? runSlot(name, config.slots[name], root, reportsDir, changed)
      : { name, status: config.slots[name].status, required: isRequired(name, config.slots[name]), outcome: 'not-run', run: 'on-demand' },
  );

  // Only required slots decide; a required slot that did not run (prose-only, empty) fails.
  // A skipped on-demand slot does not decide: it was not asked for; nor does one skipped because nothing changed.
  const required = slots.filter((s) => s.required && s.run !== 'on-demand' && s.changedOnly !== 'unchanged');
  const outcome = required.some((s) => s.outcome === 'error') ? 'error'
    : required.every((s) => s.outcome === 'pass') ? 'pass' : 'fail';

  const base = branchBase(root);
  const run = {
    version: 1,
    id: randomUUID(),
    startedAt,
    finishedAt: new Date().toISOString(),
    tool: { name: 'pleach-verify', version },
    git,
    options: { ...(opts.slots.length && { slots: opts.slots }), ...(opts.changedOnly && { changedOnly: true }) },
    context,
    slots,
    deletedTests: deletedTests(root, base),
    newDependencies: await newDependencies(root, base, config.bindings),
    ...(config.canary && { canary: canaryCheck(root, base, config.canary) }),
    result: { outcome, exitCode: EXIT[outcome] },
  };
  fs.writeFileSync(path.resolve(root, reportsDir, 'run.json'), JSON.stringify(run, null, 2) + '\n');
  appendHistory(path.resolve(root, reportsDir, 'history.jsonl'), historyLine(run));
  if (opts.format === 'json') console.log(JSON.stringify(run, null, 2));
  else printText(run, root);
  return run.result.exitCode;
}

// pleach doctor reuses the config and report-directory checks.
module.exports = { CORE, ConfigError, loadConfig, checkReportDir, gitInfo, HISTORY_MAX };

if (require.main === module) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      // Any crash is exit 2: exit 1 must only ever mean "a check found failures".
      console.error(e instanceof ConfigError ? `verify: ${e.message}` : e);
      process.exitCode = 2;
    },
  );
}
