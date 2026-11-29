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
const VERIFY = path.join(ROOT, 'core', 'verify.js');

const install = (adapter, dir) => spawnSync('node', [INSTALL, adapter, dir], { encoding: 'utf8' });
const git = (dir, ...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' });
const setUnitTests = (dir, code) => {
  const file = path.join(dir, 'pleach.json');
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  config.slots['unit-tests'] = slot(code, 'unit-tests');
  fs.writeFileSync(file, JSON.stringify(config));
};

test('null adapter: pre-commit runs verify and blocks a failing commit', () => {
  const dir = project();
  const r = install('null', dir);
  assert.strictEqual(r.status, 0, r.stderr);
  for (const hook of ['pre-commit', 'pre-push']) {
    assert.ok(fs.statSync(path.join(dir, '.git', 'hooks', hook)).mode & 0o100, `${hook} is executable`);
  }

  fs.writeFileSync(path.join(dir, 'a.txt'), 'a');
  git(dir, 'add', 'a.txt');
  assert.strictEqual(git(dir, 'commit', '-qm', 'passes').status, 0);

  setUnitTests(dir, 1);
  git(dir, 'add', 'pleach.json');
  assert.notStrictEqual(git(dir, 'commit', '-qm', 'fails').status, 0);
  assert.strictEqual(git(dir, 'log', '--oneline').stdout.trim().split('\n').length, 2, 'failing commit was not created');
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
  assert.match(settings.hooks.Stop[1].hooks[0].command, /stop-hook\.js/);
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

test('Stop hook: exit 0 on pass, 2 with feedback on failing checks, 1 on misconfiguration', () => {
  const dir = project();
  const config = path.join(dir, 'pleach.json');
  const stop = () => spawnSync('node', [STOP_HOOK, VERIFY, config], { input: '{"stop_hook_active":false}', encoding: 'utf8' });

  assert.strictEqual(stop().status, 0);

  setUnitTests(dir, 1);
  const failing = stop();
  assert.strictEqual(failing.status, 2);
  assert.match(failing.stderr, /verify failed/);
  assert.match(failing.stderr, /unit-tests\s+fail/);

  fs.writeFileSync(config, '{}');
  assert.strictEqual(stop().status, 1);
});
