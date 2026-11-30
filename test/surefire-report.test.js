'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { copyReports } = require('../bindings/java/surefire-report');

test('surefire-report: copies only the JUnit XML reports into the slot directory', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pleach-surefire-'));
  const from = path.join(dir, 'surefire-reports');
  fs.mkdirSync(from);
  for (const f of ['TEST-a.ATest.xml', 'TEST-a.BTest.xml', 'a.ATest.txt', 'testng-results.xml']) fs.writeFileSync(path.join(from, f), f);
  const to = path.join(dir, 'reports', 'unit-tests');
  assert.strictEqual(copyReports(from, to), 2);
  assert.deepStrictEqual(fs.readdirSync(to).sort(), ['TEST-a.ATest.xml', 'TEST-a.BTest.xml']);
  assert.strictEqual(copyReports(path.join(dir, 'missing'), path.join(dir, 'empty')), 0, 'a build error leaves no report');
});
