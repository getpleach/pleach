'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { project } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const doctor = (dir) => spawnSync('node', [path.join(ROOT, 'bin', 'pleach.js'), 'doctor', dir], { encoding: 'utf8' });
const install = (dir) => spawnSync('node', [path.join(ROOT, 'adapters', 'install.js'), 'null', dir], { encoding: 'utf8' });
const config = (dir, change) => {
  const file = path.join(dir, 'pleach.json');
  const c = JSON.parse(fs.readFileSync(file, 'utf8'));
  change(c);
  fs.writeFileSync(file, JSON.stringify(c));
};

test('doctor: a ready project has nothing to fix, and doctor runs no slot', () => {
  const dir = project();
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Agents\n');
  assert.strictEqual(install(dir).status, 0);
  const r = doctor(dir);
  assert.strictEqual(r.status, 0, r.stdout);
  assert.match(r.stdout, /ok {2}format {14}native {4}node/);
  assert.match(r.stdout, /ok {2}null {9}instructions, quality-gates/);
  assert.match(r.stdout, /-- {2}claude-code {2}not installed: no agent-loop/);
  assert.match(r.stdout, /-- {2}goose {8}not installed: no agent-loop \(pleach install goose\)/);
  assert.match(r.stdout, /nothing to fix \(exit 0\)/);
  assert.ok(!fs.existsSync(path.join(dir, '.pleach')), 'doctor must not run slots or write reports');
});

test('doctor: the canary in pleach.json must be the one AGENTS.md asks for (#98)', () => {
  const dir = project();
  assert.strictEqual(install(dir).status, 0);
  config(dir, (c) => (c.canary = { trailer: 'Pleach-Canary', value: 'heron' }));
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Agents\n\nEnd every commit message with `Pleach-Canary: heron`.\n');
  const r = doctor(dir);
  assert.strictEqual(r.status, 0, r.stdout);
  assert.match(r.stdout, /ok {2}canary {14}Pleach-Canary trailer, asked for in AGENTS\.md/);

  fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Agents\n\nEnd every commit message with `Pleach-Canary: owl`.\n');
  const typo = doctor(dir);
  assert.strictEqual(typo.status, 1);
  assert.match(typo.stdout, /!! {2}canary {14}AGENTS\.md does not ask for the Pleach-Canary trailer with the value in pleach\.json/);
  assert.doesNotMatch(typo.stdout, /heron/);
});

test('doctor: lists what stops verify', () => {
  const dir = project({ format: { status: 'empty' }, sast: { status: 'generic', command: 'no-such-tool-xyz scan', report: { format: 'sarif' } } });
  fs.writeFileSync(path.join(dir, '.gitignore'), '');
  const r = doctor(dir);
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, /!! {2}no AGENTS\.md/);
  assert.match(r.stdout, /!! {2}format {14}empty {5}not filled: verify fails until it runs/);
  assert.match(r.stdout, /!! {2}sast .*no-such-tool-xyz not found on PATH/);
  assert.match(r.stdout, /!! {2}\.pleach\/reports\/ is not ignored by git/);
  assert.match(r.stdout, /!! {2}null .*not installed/);
  assert.match(r.stdout, /5 to fix \(exit 1\)/);
});

test('doctor: a pinned project points to its own version; no pleach.json points to init', () => {
  const dir = project();
  config(dir, (c) => (c.pleach = '0.0.1'));
  assert.match(doctor(dir).stdout, /pins pleach 0\.0\.1, .*: run npx @getpleach\/cli@0\.0\.1 doctor/);
  fs.rmSync(path.join(dir, 'pleach.json'));
  const r = doctor(dir);
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, /no pleach\.json: run pleach init/);
});

test('doctor: hooks installed for another version than the pin need a reinstall', () => {
  const dir = project();
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Agents\n');
  const { version } = require('../package.json');
  config(dir, (c) => (c.pleach = '0.0.1'));
  assert.strictEqual(install(dir).status, 0);
  config(dir, (c) => (c.pleach = version));
  const r = doctor(dir);
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, new RegExp(`!! {2}null {9}installed for pleach 0\\.0\\.1, but pleach\\.json pins ${version.replace(/\./g, '\\.')}: run pleach install null`));
  assert.strictEqual(install(dir).status, 0);
  assert.strictEqual(doctor(dir).status, 0);
});

test('doctor: shows the goose plugin and flags it when the pin moves', () => {
  const dir = project();
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Agents\n');
  const { version } = require('../package.json');
  config(dir, (c) => (c.pleach = '0.0.1'));
  const goose = () => spawnSync('node', [path.join(ROOT, 'adapters', 'install.js'), 'goose', dir], { encoding: 'utf8' });
  assert.strictEqual(goose().status, 0);
  assert.match(doctor(dir).stdout, /ok {2}goose {8}instructions, agent-loop/);
  config(dir, (c) => (c.pleach = version));
  assert.match(doctor(dir).stdout, /!! {2}goose {8}installed for pleach 0\.0\.1, .*run pleach install goose/);
});

test('doctor: lists the baselines it finds, without counting them as problems', () => {
  const dir = project();
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Agents\n');
  assert.strictEqual(install(dir).status, 0);
  assert.doesNotMatch(doctor(dir).stdout, /Baselines/);
  fs.writeFileSync(path.join(dir, 'eslint-suppressions.json'), '{}');
  fs.writeFileSync(path.join(dir, 'pom.xml'), '<project><excludeFromFailureFile>pmd-baseline.properties</excludeFromFailureFile></project>');
  const r = doctor(dir);
  assert.strictEqual(r.status, 0, r.stdout);
  assert.match(r.stdout, /-- {2}eslint-suppressions\.json: should only shrink/);
  assert.match(r.stdout, /-- {2}pmd-baseline\.properties: should only shrink/);
});
