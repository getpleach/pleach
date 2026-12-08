'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { version } = require('../package.json');

const BIN = path.join(__dirname, '..', 'bin', 'pleach.js');
const run = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });

test('--help starts with the name in plain ASCII and the version', () => {
  const out = run('--help').stdout;
  assert.ok(out.startsWith('        _                 _\n'));
  assert.match(out, new RegExp(`\\n :: Pleach :: +\\(v${version.replace(/\./g, '\\.')}\\)\\n`));
  assert.strictEqual(out.split('Usage:').length, 2);
  assert.ok(/^[\x00-\x7f]*$/.test(out));
});

test('other output carries no banner', () => {
  assert.strictEqual(run('--version').stdout, `${version}\n`);
  const unknown = run('nope');
  assert.doesNotMatch(unknown.stderr, /:: Pleach ::/);
  assert.strictEqual(unknown.status, 2);
});
