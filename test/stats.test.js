'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { slot, project } = require('./helpers');
const { HISTORY_MAX } = require('../core/verify');
const { summarize } = require('../core/stats');

const BIN = path.join(__dirname, '..', 'bin', 'pleach.js');
// CI sets CI=true: start every run from an environment without trigger hints.
const env = (extra = {}) => {
  const e = { ...process.env, ...extra };
  if (!('CI' in extra)) delete e.CI;
  if (!('PLEACH_TRIGGER' in extra)) delete e.PLEACH_TRIGGER;
  return e;
};
const pleach = (dir, args, extra) => spawnSync('node', [BIN, ...args], { cwd: dir, encoding: 'utf8', env: env(extra) });
const history = (dir) =>
  fs.readFileSync(path.join(dir, '.pleach', 'reports', 'history.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const runJson = (dir) => JSON.parse(fs.readFileSync(path.join(dir, '.pleach', 'reports', 'run.json'), 'utf8'));

test('verify records who launched it: PLEACH_TRIGGER, then CI, then manual', () => {
  const dir = project();
  pleach(dir, ['verify']);
  assert.deepStrictEqual(runJson(dir).context, { trigger: 'manual' });
  pleach(dir, ['verify'], { CI: 'true' });
  assert.deepStrictEqual(runJson(dir).context, { trigger: 'ci' });
  pleach(dir, ['verify'], { CI: 'true', PLEACH_TRIGGER: 'agent' });
  assert.deepStrictEqual(runJson(dir).context, { trigger: 'agent' });
  assert.deepStrictEqual(history(dir).map((l) => l.trigger), ['manual', 'ci', 'agent']);
  const r = pleach(dir, ['verify'], { PLEACH_TRIGGER: 'robot' });
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /PLEACH_TRIGGER must be one of/);
  assert.strictEqual(history(dir).length, 3, 'a misconfigured run records nothing');
});

test('verify appends one history line per run, with what ran and how it went', () => {
  const dir = project({ 'unit-tests': slot(1, 'unit-tests') });
  assert.strictEqual(pleach(dir, ['verify', '--slot', 'unit-tests']).status, 1);
  const [line] = history(dir);
  const run = runJson(dir);
  assert.strictEqual(line.id, run.id);
  assert.strictEqual(line.commit, run.git.commit);
  assert.strictEqual(line.outcome, 'fail');
  assert.deepStrictEqual(line.slots, { 'unit-tests': ['fail', run.slots[0].durationMs] }, 'only the slots that ran');
  assert.deepStrictEqual(line.only, ['unit-tests']);
  assert.strictEqual(line.changedOnly, undefined);
  assert.ok(line.durationMs >= 0);
});

test('history keeps the most recent runs only', () => {
  const dir = project();
  const file = path.join(dir, '.pleach', 'reports', 'history.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Array.from({ length: HISTORY_MAX }, (_, i) => JSON.stringify({ id: `old-${i}` })).join('\n') + '\n');
  pleach(dir, ['verify']);
  const lines = history(dir);
  assert.strictEqual(lines.length, HISTORY_MAX);
  assert.strictEqual(lines[0].id, 'old-1');
  assert.strictEqual(lines.at(-1).id, runJson(dir).id);
});

test('stats: runs by trigger and by slot; a failed agent run is a Stop hook block', () => {
  const dir = project({ 'unit-tests': slot(1, 'unit-tests') });
  pleach(dir, ['verify'], { PLEACH_TRIGGER: 'agent' });
  pleach(dir, ['verify', '--slot', 'format'], { PLEACH_TRIGGER: 'pre-commit' });
  const r = pleach(dir, ['stats', '--format', 'json']);
  assert.strictEqual(r.status, 0, r.stderr);
  const s = JSON.parse(r.stdout);
  assert.strictEqual(s.runs, 2);
  assert.strictEqual(s.stopHookBlocks, 1);
  assert.deepStrictEqual(s.byTrigger, {
    agent: { runs: 1, pass: 0, fail: 1, error: 0, nothingToCheck: 0 },
    'pre-commit': { runs: 1, pass: 1, fail: 0, error: 0, nothingToCheck: 0 },
  });
  assert.deepStrictEqual({ ...s.bySlot.format, meanMs: 0 }, { runs: 2, pass: 2, fail: 0, error: 0, meanMs: 0 });
  assert.strictEqual(s.bySlot['unit-tests'].fail, 1);
  const text = pleach(dir, ['stats']).stdout;
  assert.match(text, /Stop hook blocks: 1/);
  assert.match(text, /Warnings \(distinct\): 0 deleted tests, 0 new dependencies, 0 commits without the canary/);
  assert.match(text, /unit-tests\s+1\s+1\s+0\s+100%/);
  assert.match(text, /Never failed: format, static-analysis, architecture-rules, secrets, sast/);
});

test('stats: no history yet, and unreadable lines are skipped', () => {
  const dir = project();
  const r = pleach(dir, ['stats']);
  assert.strictEqual(r.status, 0);
  assert.match(r.stdout, /no runs recorded yet/);
  assert.strictEqual(pleach(dir, ['stats', '--bogus']).status, 2);
  const s = summarize([{ trigger: 'ci', outcome: 'error', slots: { sast: ['error', 10] } }]);
  assert.deepStrictEqual(s.byTrigger.ci, { runs: 1, pass: 0, fail: 0, error: 1, nothingToCheck: 0 });
  assert.strictEqual(s.stopHookBlocks, 0);
  const agent = (slots) => summarize([{ trigger: 'agent', outcome: 'error', slots }]).stopHookBlocks;
  assert.strictEqual(agent({ sast: ['error', 10] }), 0);
  assert.strictEqual(agent({ sast: ['error', 10], format: ['fail', 10] }), 1);
  const w = summarize([
    { warnings: { deletedTests: ['a.test.ts'], newDependencies: ['package.json left-pad'] } },
    { warnings: { deletedTests: ['a.test.ts', 'b.test.ts'] } },
    {},
  ]).warnings;
  assert.deepStrictEqual(w, { deletedTests: 2, newDependencies: 1, canary: 0 }, 'distinct, not per run (#152)');
  pleach(dir, ['verify']);
  fs.appendFileSync(path.join(dir, '.pleach', 'reports', 'history.jsonl'), 'not json\n');
  const json = JSON.parse(pleach(dir, ['stats', '--format', 'json']).stdout);
  assert.deepStrictEqual([json.runs, json.skipped], [1, 1]);
});

test('stats: runs that checked nothing are counted under nothing to check, not pass (#143)', () => {
  const dir = project();
  // Clean working tree: verify --changed-only runs no slots.
  assert.strictEqual(pleach(dir, ['verify', '--changed-only'], { PLEACH_TRIGGER: 'agent' }).status, 0);
  assert.strictEqual(pleach(dir, ['verify', '--changed-only'], { PLEACH_TRIGGER: 'agent' }).status, 0);
  // Real passing and failing runs after a change.
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a');
  assert.strictEqual(pleach(dir, ['verify', '--changed-only'], { PLEACH_TRIGGER: 'agent' }).status, 0);
  const config = JSON.parse(fs.readFileSync(path.join(dir, 'pleach.json'), 'utf8'));
  config.slots['unit-tests'] = slot(1, 'unit-tests');
  fs.writeFileSync(path.join(dir, 'pleach.json'), JSON.stringify(config));
  assert.strictEqual(pleach(dir, ['verify', '--changed-only'], { PLEACH_TRIGGER: 'agent' }).status, 1);

  const json = JSON.parse(pleach(dir, ['stats', '--format', 'json']).stdout);
  assert.deepStrictEqual(json.byTrigger.agent, { runs: 4, pass: 1, fail: 1, error: 0, nothingToCheck: 2 });
  assert.strictEqual(json.stopHookBlocks, 1);
  const text = pleach(dir, ['stats']).stdout;
  assert.match(text, /trigger\s+runs\s+pass\s+fail\s+error\s+nothing to check/);
  assert.match(text, /agent\s+4\s+1\s+1\s+0\s+2/);

  // Historical lines: only pass with empty slots counts as nothingToCheck; fail/error with empty slots stay fail/error.
  const past = summarize([
    { trigger: 'agent', outcome: 'pass', slots: {} },
    { trigger: 'agent', outcome: 'fail', slots: {} },
    { trigger: 'agent', outcome: 'error', slots: {} },
  ]);
  assert.deepStrictEqual(past.byTrigger.agent, { runs: 3, pass: 0, fail: 1, error: 1, nothingToCheck: 1 });
});
