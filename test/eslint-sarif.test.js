'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HELPER = path.join(__dirname, '..', 'bindings', 'react', 'eslint-sarif.js');

// A project whose node_modules/.bin/eslint prints `stdout`, `stderr` and exits `code`.
function run(code, stderr) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pleach-eslint-'));
  fs.mkdirSync(path.join(dir, 'node_modules', '.bin'), { recursive: true });
  const eslint = path.join(dir, 'node_modules', '.bin', 'eslint');
  fs.writeFileSync(eslint, `#!/bin/sh\necho '[]'\necho '${stderr}' >&2\nexit ${code}\n`);
  fs.chmodSync(eslint, 0o755);
  const r = spawnSync('node', [HELPER, 'report.sarif'], { cwd: dir, encoding: 'utf8' });
  const file = path.join(dir, 'report.sarif');
  return { status: r.status, sarif: fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined };
}

test('eslint-sarif: fixed violations left in the suppressions file fail the slot (the baseline must shrink)', () => {
  const r = run(2, 'There are suppressions left that do not occur anymore. To resolve this, re-run the command with `--prune-suppressions`');
  assert.strictEqual(r.status, 1);
  assert.strictEqual(r.sarif.runs[0].results[0].ruleId, 'eslint-suppressions');
});

test('eslint-sarif: any other exit 2 is a misconfiguration, with no report', () => {
  const r = run(2, 'Oops! Something went wrong!');
  assert.strictEqual(r.status, 2);
  assert.strictEqual(r.sarif, undefined);
});
