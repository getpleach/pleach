'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { slot, project } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const INSTALL = path.join(ROOT, 'adapters', 'install.js');
const STOP_HOOK = path.join(ROOT, 'adapters', 'claude-code', 'stop-hook.js');
const BIN = path.join(ROOT, 'bin', 'pleach.js');
const { failedOutput } = require('../adapters/claude-code/stop-hook');
const { version } = require('../package.json');

const install = (adapter, dir) => spawnSync('node', [INSTALL, adapter, dir], { encoding: 'utf8' });
const git = (dir, ...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' });
const setUnitTests = (dir, code) => {
  const file = path.join(dir, 'pleach.json');
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  config.slots['unit-tests'] = slot(code, 'unit-tests');
  fs.writeFileSync(file, JSON.stringify(config));
};

// Who launched each verify, from history.jsonl.
const triggers = (dir) =>
  fs.readFileSync(path.join(dir, '.pleach', 'reports', 'history.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).trigger);

test('null adapter: pre-commit runs verify and blocks a failing commit', () => {
  const dir = project();
  const r = install('null', dir);
  assert.strictEqual(r.status, 0, r.stderr);
  for (const hook of ['pre-commit', 'pre-push']) {
    assert.ok(fs.statSync(path.join(dir, '.git', 'hooks', hook)).mode & 0o100, `${hook} is executable`);
  }
  assert.match(fs.readFileSync(path.join(dir, '.git', 'hooks', 'pre-commit'), 'utf8'), /verify --config pleach\.json --changed-only\n/);
  assert.match(fs.readFileSync(path.join(dir, '.git', 'hooks', 'pre-push'), 'utf8'), /verify --config pleach\.json\n/);

  fs.writeFileSync(path.join(dir, 'a.txt'), 'a');
  git(dir, 'add', 'a.txt');
  assert.strictEqual(git(dir, 'commit', '-qm', 'passes').status, 0);

  setUnitTests(dir, 1);
  git(dir, 'add', 'pleach.json');
  assert.notStrictEqual(git(dir, 'commit', '-qm', 'fails').status, 0);
  assert.strictEqual(git(dir, 'log', '--oneline').stdout.trim().split('\n').length, 2, 'failing commit was not created');
  assert.deepStrictEqual(triggers(dir), ['pre-commit', 'pre-commit'], 'the hook says who launched verify');
});

test('null adapter: pre-push skips verify when the push only deletes refs', () => {
  const dir = project();
  assert.strictEqual(install('null', dir).status, 0);
  setUnitTests(dir, 1);
  const prePush = (input) => spawnSync('sh', [path.join(dir, '.git', 'hooks', 'pre-push')], { cwd: dir, input, encoding: 'utf8' });
  const zero = '0'.repeat(40);
  const head = git(dir, 'rev-parse', 'HEAD').stdout.trim();
  // git's format: <local ref> <local sha> <remote ref> <remote sha>; deletions send (delete) and zeros.
  assert.strictEqual(prePush(`(delete) ${zero} refs/heads/old ${head}\n`).status, 0);
  assert.strictEqual(prePush('').status, 0);
  assert.notStrictEqual(prePush(`refs/heads/main ${head} refs/heads/main ${zero}\n`).status, 0);
  assert.notStrictEqual(prePush(`(delete) ${zero} refs/heads/old ${head}\nrefs/heads/main ${head} refs/heads/main ${zero}\n`).status, 0);
});

test('null adapter: refuses to overwrite a hook it did not install, reinstalls its own', () => {
  const dir = project();
  const hook = path.join(dir, '.git', 'hooks', 'pre-commit');
  fs.writeFileSync(hook, '#!/bin/sh\necho mine\n');
  const r = install('null', dir);
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /not installed by Pleach/);
  assert.strictEqual(fs.readFileSync(hook, 'utf8'), '#!/bin/sh\necho mine\n');

  fs.rmSync(hook);
  assert.strictEqual(install('null', dir).status, 0);
  assert.strictEqual(install('null', dir).status, 0);
});

test('install fails without pleach.json or with an unknown adapter', () => {
  const dir = project();
  assert.strictEqual(install('nope', dir).status, 1);
  fs.rmSync(path.join(dir, 'pleach.json'));
  assert.strictEqual(install('null', dir).status, 1);
});

test('install warns that the hooks will block the first commit of a repository with none', () => {
  const dir = project();
  assert.doesNotMatch(install('null', dir).stderr, /no commit yet/);
  fs.rmSync(path.join(dir, '.git'), { recursive: true });
  git(dir, 'init', '-q');
  const r = install('null', dir);
  assert.strictEqual(r.status, 0);
  assert.match(r.stderr, /no commit yet.*block the first commit.*--no-verify/);
});

test('install looks for AGENTS.md as doctor does: at the repository root too, and readable (#118)', () => {
  const dir = project();
  const app = path.join(dir, 'app');
  fs.mkdirSync(app);
  fs.copyFileSync(path.join(dir, 'pleach.json'), path.join(app, 'pleach.json'));
  assert.match(install('null', app).stderr, /has no AGENTS\.md, nor has its repository/);

  // The repository's AGENTS.md is the one agents read for a project in a subdirectory.
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Agents\n');
  assert.doesNotMatch(install('null', app).stderr, /AGENTS\.md/);

  // One that cannot be read (here a directory) is named, by its path from the project.
  fs.rmSync(path.join(dir, 'AGENTS.md'));
  fs.mkdirSync(path.join(dir, 'AGENTS.md'));
  const r = install('null', app);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stderr, /warning: \.\.\/AGENTS\.md cannot be read \(not a regular file\), so agents miss its instructions/);
});

test('claude-code adapter: installs git hooks and merges the Stop hook into settings.local.json', () => {
  const dir = project();
  const file = path.join(dir, '.claude', 'settings.local.json');
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, JSON.stringify({ permissions: { allow: ['Bash(ls)'] }, hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo other' }] }] } }));

  assert.strictEqual(install('claude-code', dir).status, 0);
  assert.strictEqual(install('claude-code', dir).status, 0); // idempotent
  const settings = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepStrictEqual(settings.permissions, { allow: ['Bash(ls)'] });
  assert.strictEqual(settings.hooks.Stop.length, 2);
  assert.match(settings.hooks.Stop[1].hooks[0].command, /claude-stop-hook/);
  assert.ok(fs.existsSync(path.join(dir, '.git', 'hooks', 'pre-commit')), 'requires the null adapter');
});

test('claude-code adapter: refuses to overwrite invalid settings', () => {
  const dir = project();
  const file = path.join(dir, '.claude', 'settings.local.json');
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, '{ not json');
  assert.strictEqual(install('claude-code', dir).status, 1);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), '{ not json');
});

test('goose adapter: installs git hooks and a project plugin whose Stop hook runs verify', () => {
  const dir = project();
  const plugin = path.join(dir, '.agents', 'plugins', 'pleach');
  const r = install('goose', dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stderr, /do not commit it/);
  assert.ok(fs.existsSync(path.join(dir, '.git', 'hooks', 'pre-commit')), 'requires null');
  assert.match(fs.readFileSync(path.join(plugin, 'plugin.json'), 'utf8'), /pleach-managed/);
  const command = JSON.parse(fs.readFileSync(path.join(plugin, 'hooks', 'hooks.json'), 'utf8')).hooks.Stop[0].hooks[0].command;
  assert.match(command, / stop-hook /);

  const stop = () => spawnSync('sh', ['-c', command], { cwd: dir, input: '{"event":"Stop","session_id":"t"}', encoding: 'utf8' });
  assert.strictEqual(stop().status, 0);
  setUnitTests(dir, 1);
  const failing = stop();
  assert.strictEqual(failing.status, 2);
  assert.match(failing.stderr, /unit-tests\s+fail/);

  // Reinstalling replaces its own plugin; a plugin someone else wrote is never overwritten.
  assert.strictEqual(install('goose', dir).status, 0);
  fs.writeFileSync(path.join(plugin, 'plugin.json'), '{"name":"pleach"}');
  const refused = install('goose', dir);
  assert.notStrictEqual(refused.status, 0);
  assert.match(refused.stderr, /not installed by Pleach/);
});

test('antigravity adapter: installs git hooks, merges into .agents/hooks.json and speaks protojson', () => {
  const dir = project();
  const file = path.join(dir, '.agents', 'hooks.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ other: { Stop: [{ type: 'command', command: 'echo other' }] } }));

  const r = install('antigravity', dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stderr, /do not commit it/);
  assert.strictEqual(install('antigravity', dir).status, 0); // idempotent
  assert.ok(fs.existsSync(path.join(dir, '.git', 'hooks', 'pre-commit')), 'requires null');

  const hooks = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepStrictEqual(hooks.other, { Stop: [{ type: 'command', command: 'echo other' }] });
  assert.strictEqual(hooks.pleach.Stop.length, 1);
  assert.strictEqual(hooks.pleach.Stop[0].type, 'command');
  assert.strictEqual(hooks.pleach.Stop[0].timeout, 600);
  const { command } = hooks.pleach.Stop[0];
  assert.match(command, /stop-hook --format antigravity/);

  const stop = (payload = { terminationReason: 'NO_TOOL_CALL', executionNum: 0 }) =>
    spawnSync('sh', ['-c', command], { cwd: path.dirname(file), input: JSON.stringify(payload), encoding: 'utf8' });

  const passed = stop();
  assert.strictEqual(passed.status, 0, passed.stderr);
  assert.deepStrictEqual(JSON.parse(passed.stdout), { decision: 'stop' });

  setUnitTests(dir, 1);
  const failing = stop();
  assert.strictEqual(failing.status, 0, failing.stderr);
  const decision = JSON.parse(failing.stdout);
  assert.strictEqual(decision.decision, 'continue');
  assert.match(decision.reason, /verify failed/);
  assert.match(decision.reason, /unit-tests\s+fail/);

  // Non-normal termination reasons and hitting the consecutive block cap allow stopping without running verify.
  for (const payload of [
    { terminationReason: 'USER_CANCELED', executionNum: 0 },
    { terminationReason: 'ERROR', executionNum: 0 },
    { terminationReason: 'MAX_FORCED_INVOCATIONS', executionNum: 2 },
    { terminationReason: 'NO_TOOL_CALL', executionNum: 8, continuationActive: true },
  ]) {
    const allowed = stop(payload);
    assert.strictEqual(allowed.status, 0, allowed.stderr);
    assert.deepStrictEqual(JSON.parse(allowed.stdout), { decision: 'stop' });
  }
  assert.deepStrictEqual(triggers(dir), ['agent', 'agent'], 'skipped turns did not invoke verify');

  // Misconfiguration fails open (exit 1, error on stderr) without blocking the agent.
  fs.writeFileSync(path.join(dir, 'pleach.json'), '{}');
  const broken = stop();
  assert.strictEqual(broken.status, 1);
  assert.strictEqual(broken.stdout, '');
  assert.match(broken.stderr, /pleach verify could not run/);
});

test('antigravity adapter: refuses to overwrite invalid hooks.json or a foreign pleach entry', () => {
  const dir = project();
  const file = path.join(dir, '.agents', 'hooks.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });

  fs.writeFileSync(file, '{ not json');
  assert.strictEqual(install('antigravity', dir).status, 1);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), '{ not json');

  fs.writeFileSync(file, '[]');
  assert.strictEqual(install('antigravity', dir).status, 1);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), '[]');

  fs.writeFileSync(file, JSON.stringify({ pleach: { Stop: [{ type: 'command', command: 'echo mine' }] } }));
  const refused = install('antigravity', dir);
  assert.strictEqual(refused.status, 1);
  assert.match(refused.stderr, /not installed by Pleach/);
});

test('Stop hook: exit 0 on pass, 2 with feedback on failing checks, 1 on misconfiguration', () => {
  const dir = project();
  const config = path.join(dir, 'pleach.json');
  const stop = () => spawnSync('node', [STOP_HOOK, config], { input: '{"stop_hook_active":false}', encoding: 'utf8' });

  assert.strictEqual(stop().status, 0);

  setUnitTests(dir, 1);
  const failing = stop();
  assert.strictEqual(failing.status, 2);
  assert.match(failing.stderr, /verify failed/);
  assert.match(failing.stderr, /unit-tests\s+fail/);
  assert.ok(failing.stderr.includes(`Rerun one slot with: node "${BIN}" verify --config ${config} --slot <name>`), failing.stderr);

  assert.deepStrictEqual(triggers(dir), ['agent', 'agent']);

  fs.writeFileSync(config, '{}');
  assert.strictEqual(stop().status, 1);

  assert.strictEqual(spawnSync('node', [STOP_HOOK, '--format', 'nope', config], { encoding: 'utf8' }).status, 1);
});

test('Stop hook: an error blocks only when a required slot failed too, e.g. code that does not compile (#78)', () => {
  const noReport = slot(1, 'unit-tests', false);
  const stop = (overrides) => {
    const dir = project(overrides);
    fs.writeFileSync(path.join(dir, 'a.txt'), 'a'); // with nothing changed, the hook runs no slot
    return spawnSync('node', [STOP_HOOK, path.join(dir, 'pleach.json')], { encoding: 'utf8' });
  };

  const broken = stop({ 'unit-tests': noReport, 'static-analysis': slot(1, 'static-analysis') });
  assert.strictEqual(broken.status, 2, broken.stderr);
  assert.match(broken.stderr, /static-analysis\s+fail/);
  assert.match(broken.stderr, /unit-tests\s+error/);

  assert.strictEqual(stop({ 'unit-tests': noReport }).status, 1, 'only an error');

  // The output of the slots that did not pass, not of one that ran later and passed.
  const says = (code, name, text) => ({ ...slot(code, name), command: `printf ${text} >&2 && ${slot(code, name).command}` });
  const { stderr } = stop({ 'static-analysis': says(1, 'static-analysis', 'WHY_IT_FAILED'), sast: says(0, 'sast', 'ALL_GOOD'), 'unit-tests': noReport });
  assert.match(stderr, /--- static-analysis\nWHY_IT_FAILED\n/);
  assert.match(stderr, /--- unit-tests\nverify: slot 'unit-tests' wrote no report/);
  assert.doesNotMatch(stderr, /ALL_GOOD|--- verify/);
  const optional = { ...slot(1, 'extra'), required: false };
  assert.strictEqual(stop({ 'unit-tests': noReport, extra: optional }).status, 1, 'only an optional slot failed');
});

test('Stop hook: attributes output by slot header, not by matching earlier slot output (#160)', () => {
  // Direct unit check: an earlier slot's output equals the failing slot's name, and a missing slot gets an empty tail.
  const out = failedOutput(
    'unit-tests           fail\nmissing              error\n\nverify: error (exit 2)',
    "verify: running slot 'format'\nunit-tests\nverify: running slot 'unit-tests'\nREAL_FAILURE\n",
  );
  assert.strictEqual(out, '--- unit-tests\nREAL_FAILURE\n\n--- missing\n');

  // End-to-end: an earlier passing slot writes the failing slot's name and header on stderr.
  const says = (code, name, text) => ({ ...slot(code, name), command: `printf ${JSON.stringify(text)} >&2 && ${slot(code, name).command}` });
  const dir = project({
    format: says(0, 'format', "unit-tests\nverify: running slot 'unit-tests'\nWRONG_OUTPUT\n"),
    'unit-tests': says(1, 'unit-tests', 'REAL_UNIT_FAILURE\n'),
  });
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a');
  const r = spawnSync('node', [STOP_HOOK, path.join(dir, 'pleach.json')], { encoding: 'utf8' });
  assert.strictEqual(r.status, 2, r.stderr);
  assert.match(r.stderr, /--- unit-tests\nREAL_UNIT_FAILURE\n/);
  assert.doesNotMatch(r.stderr, /WRONG_OUTPUT/);
});

// A fake `npx` on PATH: `npx --yes @getpleach/cli@x <args>` runs this checkout's CLI, so pinned
// hooks can be tested without publishing.
function fakeNpx() {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'pleach-npx-'));
  fs.writeFileSync(path.join(dir, 'npx'), `#!/bin/sh\n[ "$1" = --yes ] && [ "$2" = "@getpleach/cli@${version}" ] || exit 99\nshift 2\nexec node "${BIN}" "$@"\n`, { mode: 0o755 });
  return { ...process.env, PATH: `${dir}:${process.env.PATH}` };
}

const pin = (dir) => {
  const file = path.join(dir, 'pleach.json');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), pleach: version }));
};

test('pinned project: hooks run npx @getpleach/cli@<version>, with no machine-specific paths', () => {
  const repo = project();
  // The Pleach project lives in a subdirectory of the git repository.
  const dir = path.join(repo, 'app');
  fs.mkdirSync(dir);
  fs.renameSync(path.join(repo, 'pleach.json'), path.join(dir, 'pleach.json'));
  fs.renameSync(path.join(repo, 'slot.js'), path.join(dir, 'slot.js'));
  pin(dir);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'move to app/', '--no-verify');

  assert.strictEqual(install('claude-code', dir).status, 0);
  const hook = fs.readFileSync(path.join(repo, '.git', 'hooks', 'pre-commit'), 'utf8');
  assert.match(hook, new RegExp(`npx --yes @getpleach/cli@${version.replace(/\./g, '\\.')} verify`));
  assert.ok(!hook.includes(ROOT), 'hook has no path to this checkout');
  assert.ok(fs.existsSync(path.join(dir, '.claude', 'settings.json')), 'shared settings, not settings.local.json');
  const command = JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'settings.json'), 'utf8')).hooks.Stop[0].hooks[0].command;
  assert.ok(!command.includes(ROOT), 'Stop hook has no path to this checkout');

  const env = fakeNpx();
  const commit = (msg) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', msg], { cwd: repo, env, encoding: 'utf8' });
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a');
  git(repo, 'add', '-A');
  assert.strictEqual(commit('passes').status, 0);

  setUnitTests(dir, 1);
  git(repo, 'add', '-A');
  assert.notStrictEqual(commit('fails').status, 0);
  const stop = spawnSync('sh', ['-c', command], { cwd: dir, env: { ...env, CLAUDE_PROJECT_DIR: dir }, encoding: 'utf8' });
  assert.strictEqual(stop.status, 2);
  assert.match(stop.stderr, /unit-tests\s+fail/);
  // The suggested command runs the pinned version too: an agent has no `pleach` on PATH (#55).
  assert.ok(stop.stderr.includes(`Rerun one slot with: npx --yes @getpleach/cli@${version} verify --config`), stop.stderr);
});

test('pinned project: the goose Stop hook finds pleach.json through $PLUGIN_ROOT, from any directory', () => {
  const dir = project();
  pin(dir);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'pin', '--no-verify');
  assert.strictEqual(install('goose', dir).status, 0);
  const plugin = path.join(dir, '.agents', 'plugins', 'pleach');
  const files = ['plugin.json', path.join('hooks', 'hooks.json')].map((f) => fs.readFileSync(path.join(plugin, f), 'utf8'));
  assert.ok(files.every((t) => !t.includes(ROOT) && !t.includes(dir)), 'no machine-specific paths: the plugin is committed');
  const command = JSON.parse(files[1]).hooks.Stop[0].hooks[0].command;
  assert.match(command, new RegExp(`npx --yes @getpleach/cli@${version.replace(/\./g, '\\.')} stop-hook`));

  setUnitTests(dir, 1);
  const env = { ...fakeNpx(), PLUGIN_ROOT: plugin };
  const stop = spawnSync('sh', ['-c', command], { cwd: path.parse(dir).root, env, encoding: 'utf8' });
  assert.strictEqual(stop.status, 2, stop.stderr);
  assert.match(stop.stderr, /unit-tests\s+fail/);
});

test('pinned project: the Antigravity Stop hook finds ../pleach.json from .agents/, with no machine-specific paths', () => {
  const dir = project();
  pin(dir);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'pin', '--no-verify');
  assert.strictEqual(install('antigravity', dir).status, 0);
  const file = path.join(dir, '.agents', 'hooks.json');
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(!text.includes(ROOT) && !text.includes(dir), 'no machine-specific paths: hooks.json is committed');
  const { command } = JSON.parse(text).pleach.Stop[0];
  assert.match(command, new RegExp(`npx --yes @getpleach/cli@${version.replace(/\./g, '\\.')} stop-hook --format antigravity \\.\\./pleach\\.json`));

  setUnitTests(dir, 1);
  // Antigravity executes hooks with CWD set to the directory containing hooks.json (.agents/).
  const stop = spawnSync('sh', ['-c', command], {
    cwd: path.dirname(file),
    env: fakeNpx(),
    input: JSON.stringify({ terminationReason: 'NO_TOOL_CALL', executionNum: 0 }),
    encoding: 'utf8',
  });
  assert.strictEqual(stop.status, 0, stop.stderr);
  const out = JSON.parse(stop.stdout);
  assert.strictEqual(out.decision, 'continue');
  assert.match(out.reason, /unit-tests\s+fail/);
  // Suggested rerun command resolves ../pleach.json so it works from the project root too.
  assert.ok(out.reason.includes(`Rerun one slot with: npx --yes @getpleach/cli@${version} verify --config ${fs.realpathSync(path.join(dir, 'pleach.json'))} --slot <name>`), out.reason);
});

test('pleach CLI dispatches commands and passes exit codes on', () => {
  const dir = project();
  const cli = (...args) => spawnSync('node', [BIN, ...args], { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(cli('verify').status, 0);
  setUnitTests(dir, 1);
  assert.strictEqual(cli('verify').status, 1);
  assert.strictEqual(cli('nope').status, 2);
  assert.strictEqual(cli('--version').stdout.trim(), version);
});
