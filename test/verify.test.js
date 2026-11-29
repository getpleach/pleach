'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');

const VERIFY = path.join(__dirname, '..', 'core', 'verify.js');
const CORE = ['format', 'static-analysis', 'architecture-rules', 'unit-tests', 'secrets', 'sast'];

// Fake slot: `node slot.js <exitCode> [reportPath]` writes the report (if given) and exits.
const SLOT_JS = `const [code, report] = process.argv.slice(2);
if (report) require('fs').writeFileSync(report, '{}');
process.exit(Number(code));`;

const slot = (code, name, writeReport = true) => ({
  status: 'native',
  command: `node slot.js ${code}${writeReport ? ` .pleach/reports/${name}.json` : ''}`,
  report: { format: 'json' },
});

function project(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pleach-verify-'));
  const slots = Object.fromEntries(CORE.map((name) => [name, slot(0, name)]));
  Object.assign(slots, overrides);
  fs.writeFileSync(path.join(dir, 'slot.js'), SLOT_JS);
  fs.writeFileSync(path.join(dir, 'pleach.json'), JSON.stringify({ version: 1, slots }));
  fs.writeFileSync(path.join(dir, '.gitignore'), '.pleach/\n');
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, stdio: 'ignore' });
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'init');
  return dir;
}

function verify(dir, ...args) {
  const r = spawnSync('node', [VERIFY, ...args], { cwd: dir, encoding: 'utf8' });
  const runFile = path.join(dir, '.pleach', 'reports', 'run.json');
  const run = fs.existsSync(runFile) ? JSON.parse(fs.readFileSync(runFile, 'utf8')) : null;
  return { code: r.status, run, stdout: r.stdout, stderr: r.stderr };
}

test('all core slots pass: exit 0 and a complete run.json', () => {
  const { code, run } = verify(project());
  assert.strictEqual(code, 0);
  assert.deepStrictEqual(run.result, { outcome: 'pass', exitCode: 0 });
  assert.deepStrictEqual(run.slots.map((s) => s.name), CORE);
  assert.ok(run.slots.every((s) => s.outcome === 'pass' && s.required && s.report.path));
  assert.match(run.git.commit, /^[0-9a-f]{40}$/);
  assert.strictEqual(run.git.dirty, false);
});

test('a failing core slot: exit 1', () => {
  const { code, run } = verify(project({ 'unit-tests': slot(1, 'unit-tests') }));
  assert.strictEqual(code, 1);
  assert.strictEqual(run.slots.find((s) => s.name === 'unit-tests').outcome, 'fail');
});

test('an empty or prose-only core slot fails verify', () => {
  const { code, run } = verify(project({ sast: { status: 'empty' }, secrets: { status: 'prose-only', prose: 'AGENTS.md' } }));
  assert.strictEqual(code, 1);
  assert.deepStrictEqual(run.slots.filter((s) => s.outcome === 'not-run').map((s) => s.name), ['secrets', 'sast']);
});

test('a failing optional slot does not fail verify, a required one does', () => {
  assert.strictEqual(verify(project({ mutation: slot(1, 'mutation') })).code, 0);
  assert.strictEqual(verify(project({ mutation: { ...slot(1, 'mutation'), required: true } })).code, 1);
});

test('exit code 2 or a missing report is an error: exit 2', () => {
  assert.strictEqual(verify(project({ sast: slot(2, 'sast') })).code, 2);
  const { code, run } = verify(project({ sast: slot(0, 'sast', false) }));
  assert.strictEqual(code, 2);
  assert.strictEqual(run.slots.find((s) => s.name === 'sast').outcome, 'error');
});

test('a stale report from an earlier run does not count', () => {
  const dir = project({ sast: slot(0, 'sast', false) });
  fs.mkdirSync(path.join(dir, '.pleach', 'reports'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.pleach', 'reports', 'sast.json'), '{}');
  assert.strictEqual(verify(dir).code, 2);
});

test('misconfiguration: exit 2 and no run.json', () => {
  const dir = project();
  const config = JSON.parse(fs.readFileSync(path.join(dir, 'pleach.json'), 'utf8'));
  delete config.slots.sast;
  fs.writeFileSync(path.join(dir, 'pleach.json'), JSON.stringify(config));
  const { code, run, stderr } = verify(dir);
  assert.strictEqual(code, 2);
  assert.strictEqual(run, null);
  assert.match(stderr, /core slots must be declared: sast/);

  assert.strictEqual(verify(project({ format: { ...slot(0, 'format'), required: false } })).code, 2);
  assert.strictEqual(verify(project({ sast: { status: 'native' } })).code, 2);
  assert.strictEqual(verify(project(), '--slot', 'nope').code, 2);
  assert.strictEqual(verify(project(), '--changed-only').code, 2);
});

test('--slot runs only the selected slots', () => {
  const { code, run } = verify(project({ sast: { status: 'empty' } }), '--slot', 'unit-tests');
  assert.strictEqual(code, 0);
  assert.deepStrictEqual(run.slots.map((s) => s.name), ['unit-tests']);
  assert.deepStrictEqual(run.options, { slots: ['unit-tests'] });
});

test('--format json prints run.json on stdout', () => {
  const { stdout, run } = verify(project(), '--format', 'json');
  assert.deepStrictEqual(JSON.parse(stdout), run);
});
