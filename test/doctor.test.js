'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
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
  assert.match(r.stdout, /-- {2}antigravity {2}not installed: no agent-loop \(pleach install antigravity\)/);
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

  // git, and so verify, match the trailer's name in any case.
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), 'End with the trailer\npleach-canary: heron\n');
  assert.strictEqual(doctor(dir).status, 0);

  // Near misses verify would not accept: another value, a longer one, another trailer, another case of the value.
  for (const line of ['Pleach-Canary: owl', '`Pleach-Canary: herons`', 'X-Pleach-Canary: heron', 'Pleach-Canary: Heron']) {
    fs.writeFileSync(path.join(dir, 'AGENTS.md'), `End every commit message with ${line}.\n`);
    const typo = doctor(dir);
    assert.strictEqual(typo.status, 1, line);
    assert.match(typo.stdout, /!! {2}canary {14}AGENTS\.md: no line asks for the Pleach-Canary trailer with the value in pleach\.json/, line);
  }
  assert.doesNotMatch(doctor(dir).stdout.replace(/Heron/g, ''), /heron/i, 'doctor does not print the value');

  // A project in a subdirectory: the instruction may be in the repository's AGENTS.md.
  const app = path.join(dir, 'app');
  fs.mkdirSync(app);
  fs.copyFileSync(path.join(dir, 'pleach.json'), path.join(app, 'pleach.json'));
  fs.writeFileSync(path.join(app, 'AGENTS.md'), '# App\n');
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), 'Pleach-Canary: heron\n');
  assert.match(doctor(app).stdout, /ok {2}canary {14}Pleach-Canary trailer, asked for in \.\.\/AGENTS\.md/);

  // With no AGENTS.md, the missing file is counted once.
  fs.rmSync(path.join(app, 'AGENTS.md'));
  fs.rmSync(path.join(dir, 'AGENTS.md'));
  assert.doesNotMatch(doctor(dir).stdout, /canary/);

  // An unreadable AGENTS.md (here a directory) is one problem, reported once, with its path once.
  fs.mkdirSync(path.join(dir, 'AGENTS.md'));
  const unreadable = doctor(dir);
  assert.match(unreadable.stdout, /!! {2}AGENTS\.md: cannot be read \(not a regular file\), so agents miss its instructions\n/);
  assert.match(unreadable.stdout, /-- {2}canary {14}not checked: no AGENTS\.md can be read/);
  assert.match(unreadable.stdout, /1 to fix \(exit 1\)/);

  // A readable AGENTS.md without the canary is still reported beside an unreadable one, in either order.
  fs.writeFileSync(path.join(app, 'AGENTS.md'), 'Pleach-Canary: owl\n');
  const both = doctor(app);
  assert.match(both.stdout, /!! {2}\.\.\/AGENTS\.md: cannot be read \(not a regular file\)/);
  assert.match(both.stdout, /!! {2}canary {14}AGENTS\.md: no line asks for the Pleach-Canary trailer/);
  assert.match(both.stdout, /2 to fix \(exit 1\)/);
  fs.rmSync(path.join(dir, 'AGENTS.md'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), 'Pleach-Canary: owl\n');
  fs.rmSync(path.join(app, 'AGENTS.md'));
  fs.mkdirSync(path.join(app, 'AGENTS.md'));
  const reversed = doctor(app);
  assert.match(reversed.stdout, /!! {2}AGENTS\.md: cannot be read \(not a regular file\)/);
  assert.match(reversed.stdout, /!! {2}canary {14}\.\.\/AGENTS\.md: no line asks for the Pleach-Canary trailer/);
  assert.match(reversed.stdout, /2 to fix \(exit 1\)/);
});

test('doctor: an unreadable AGENTS.md is a problem without a canary too, and a named pipe does not hang it', () => {
  const dir = project();
  assert.strictEqual(install(dir).status, 0);
  fs.mkdirSync(path.join(dir, 'AGENTS.md'));
  const r = doctor(dir);
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, /!! {2}AGENTS\.md: cannot be read \(not a regular file\)/);
  assert.doesNotMatch(r.stdout, /canary/);

  // An AGENTS.md that links to another file is shown by its own name.
  fs.rmSync(path.join(dir, 'AGENTS.md'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '# Agents\n');
  fs.symlinkSync('CLAUDE.md', path.join(dir, 'AGENTS.md'));
  const linked = doctor(dir);
  assert.strictEqual(linked.status, 0, linked.stdout);
  assert.match(linked.stdout, /ok {2}AGENTS\.md\n/);

  fs.rmSync(path.join(dir, 'AGENTS.md'), { recursive: true });
  if (spawnSync('mkfifo', [path.join(dir, 'AGENTS.md')]).status !== 0) return; // no mkfifo here
  const fifo = spawnSync('node', [path.join(ROOT, 'bin', 'pleach.js'), 'doctor', dir], { encoding: 'utf8', timeout: 10000 });
  assert.strictEqual(fifo.signal, null, 'doctor hung on a named pipe');
  assert.match(fifo.stdout, /!! {2}AGENTS\.md: cannot be read \(not a regular file\)/);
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

test('doctor: shows the Antigravity hook, flags it when the pin moves, and lists it in gate owners', () => {
  const dir = project();
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Agents\n');
  const { version } = require('../package.json');
  config(dir, (c) => (c.pleach = '0.0.1'));
  const agy = () => spawnSync('node', [path.join(ROOT, 'adapters', 'install.js'), 'antigravity', dir], { encoding: 'utf8' });
  assert.strictEqual(agy().status, 0);
  const okOut = doctor(dir).stdout;
  assert.match(okOut, /ok {2}antigravity {2}instructions, agent-loop/);
  assert.match(okOut, /\/\.agents\/hooks\.json @reviewer/);
  config(dir, (c) => (c.pleach = version));
  assert.match(doctor(dir).stdout, /!! {2}antigravity {2}installed for pleach 0\.0\.1, .*run pleach install antigravity/);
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

test('doctor: gates without an owner in CODEOWNERS are information, with the lines to add (#100)', () => {
  const dir = project();
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Agents\n');
  assert.strictEqual(install(dir).status, 0);
  const none = doctor(dir);
  assert.strictEqual(none.status, 0, none.stdout);
  assert.match(none.stdout, /-- {2}no CODEOWNERS: a change to the gates needs no second review/);
  assert.match(none.stdout, /add to \.github\/CODEOWNERS .*:\n {8}\/pleach\.json @reviewer\n {8}\/AGENTS\.md @reviewer\n/);

  // Last matching line wins, a line with no owner removes it, docs/* stops at its folder, comments and sections are skipped.
  fs.mkdirSync(path.join(dir, '.github', 'workflows', 'sub'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.github', 'workflows', 'ci.yml'), '');
  fs.writeFileSync(path.join(dir, '.github', 'workflows', 'sub', 'x.yml'), '');
  fs.writeFileSync(path.join(dir, '.gitleaksignore'), '');
  fs.writeFileSync(
    path.join(dir, '.github', 'CODEOWNERS'),
    '# gates\n*.json @json\n/.github/ @ci\n/.github/workflows/* @wf\n/pleach.json\n[Docs]\nAGENTS.md @docs # instructions\n',
  );
  const r = doctor(dir);
  assert.strictEqual(r.status, 0, r.stdout);
  assert.match(r.stdout, /ok {2}\/\.github\/workflows\/ @wf @ci\n/);
  assert.match(r.stdout, /ok {2}\/AGENTS\.md {10}@docs\n/);
  assert.match(r.stdout, /ok {2}\/\.github\/CODEOWNERS @ci\n/);
  assert.match(r.stdout, /-- {2}owners are asked only if the host requires it/);
  assert.match(r.stdout, /-- {2}\.github\/CODEOWNERS gives no owner to: \/pleach\.json, \/\.gitleaksignore\n/);
  assert.match(r.stdout, /add to \.github\/CODEOWNERS .*:\n {8}\/pleach\.json @reviewer\n {8}\/\.gitleaksignore @reviewer\n/);

  // The .feature files are one gate (#97), covered only when every one of them has an owner.
  fs.mkdirSync(path.join(dir, 'features', 'more'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'features', 'a.feature'), '');
  fs.writeFileSync(path.join(dir, 'features', 'more', 'b.feature'), '');
  fs.appendFileSync(path.join(dir, '.github', 'CODEOWNERS'), '/features/*.feature @specs\n');
  assert.match(doctor(dir).stdout, /gives no owner to: .*\/\*\*\/\*\.feature\n/);
  fs.appendFileSync(path.join(dir, '.github', 'CODEOWNERS'), '*.feature @specs\n');
  assert.match(doctor(dir).stdout, /ok {2}\/\*\*\/\*\.feature {7}@specs\n/);
});

test('doctor: reports on-demand slot last-passed status from history.jsonl without failing exit code (#174)', () => {
  const dir = project({
    mutation: { status: 'native', required: true, run: 'on-demand', command: 'node slot.js 0 .pleach/reports/mutation.json', report: { format: 'json' } },
    dependencies: { status: 'generic', required: true, run: 'on-demand', command: 'node slot.js 0 .pleach/reports/dependencies.sarif', report: { format: 'sarif' } },
  });
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Agents\n');
  assert.strictEqual(install(dir).status, 0);

  // No history yet: informational notice (--), exit 0.
  let r = doctor(dir);
  assert.strictEqual(r.status, 0, r.stdout);
  assert.match(r.stdout, /-- {2}mutation {12}native {4}node \(on demand: never passed; run verify --slot mutation\)/);
  assert.match(r.stdout, /-- {2}dependencies {8}generic {3}node \(on demand: never passed; run verify --slot dependencies\)/);

  // History with only a failed run still shows never passed; passing runs show factual age from the newest pass.
  const history = path.join(dir, '.pleach', 'reports', 'history.jsonl');
  fs.mkdirSync(path.dirname(history), { recursive: true });
  const daysAgo = (d) => new Date(Date.now() - d * 864e5 - 60_000).toISOString();
  fs.writeFileSync(history, [
    'not json',
    JSON.stringify({ startedAt: daysAgo(1), slots: { mutation: ['fail', 100] } }),
    JSON.stringify({ startedAt: daysAgo(10), slots: { dependencies: ['pass', 200] } }),
    JSON.stringify({ startedAt: daysAgo(3), slots: { dependencies: ['pass', 200] } }),
  ].join('\n') + '\n');
  r = doctor(dir);
  assert.strictEqual(r.status, 0, r.stdout);
  assert.match(r.stdout, /-- {2}mutation {12}native {4}node \(on demand: never passed; run verify --slot mutation\)/);
  assert.match(r.stdout, /ok {2}dependencies {8}generic {3}node \(on demand: last passed 3 days ago; verify --slot dependencies\)/);

  fs.appendFileSync(history, [
    JSON.stringify({ startedAt: new Date().toISOString(), slots: { mutation: ['pass', 100] } }),
    JSON.stringify({ startedAt: daysAgo(1), slots: { dependencies: ['pass', 200] } }),
  ].join('\n') + '\n');
  r = doctor(dir);
  assert.strictEqual(r.status, 0, r.stdout);
  assert.match(r.stdout, /ok {2}mutation {12}native {4}node \(on demand: last passed today; verify --slot mutation\)/);
  assert.match(r.stdout, /ok {2}dependencies {8}generic {3}node \(on demand: last passed 1 day ago; verify --slot dependencies\)/);
});

test('doctor: checks gitleaks on PATH when secrets uses gitleaks-scan.js (#174)', () => {
  const dir = project({
    secrets: { status: 'generic', command: 'node "$PLEACH_BINDINGS/gitleaks-scan.js" .pleach/reports/secrets.sarif', report: { format: 'sarif' } },
  });
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Agents\n');
  assert.strictEqual(install(dir).status, 0);
  const fakeBin = fs.mkdtempSync(path.join(os.tmpdir(), 'pleach-bin-'));
  fs.symlinkSync(process.execPath, path.join(fakeBin, 'node'));
  const r = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'pleach.js'), 'doctor', dir], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${fakeBin}:/usr/bin:/bin` },
  });
  assert.strictEqual(r.status, 1, r.stdout || r.stderr);
  assert.match(r.stdout, /!! {2}secrets {13}generic {3}gitleaks not found on PATH/);
  assert.match(r.stdout, /1 to fix \(exit 1\)/);
});
