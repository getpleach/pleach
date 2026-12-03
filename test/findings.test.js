'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { findings } = require('../core/findings');
const { project } = require('./helpers');

const read = (format, text, root = fs.mkdtempSync(path.join(os.tmpdir(), 'pleach-findings-'))) => {
  const file = path.join(root, 'report');
  fs.writeFileSync(file, typeof text === 'string' ? text : JSON.stringify(text));
  return findings([file], format, root);
};
const result = (uri, startLine, ruleId, text, more) => ({
  ruleId, message: { text }, locations: [{ physicalLocation: { artifactLocation: { uri }, region: { startLine, snippet: { text: 'SECRET' } } } }], ...more,
});

test('findings: SARIF as file:line rule message, errors first, without suppressed results or snippets', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pleach-findings-'));
  const results = [
    result('src/a.js', 3, 'W1', 'a warning', { level: 'warning' }),
    result(pathToFileURL(path.join(fs.realpathSync(root), 'src', 'B.java')).href, 7, 'E1', 'two\nlines \u001b[31mred', { level: 'error' }),
    result('src/c.js', 1, 'S1', 'suppressed', { suppressions: [{ kind: 'inSource' }] }),
    { message: { text: 'no location' } },
  ];
  assert.deepStrictEqual(read('sarif', { runs: [{ results }, {}] }, root), [
    `${path.join('src', 'B.java')}:7 E1 two lines [31mred`,
    `${path.join('src', 'a.js')}:3 W1 a warning`,
    'no location',
  ]);
});

test('findings: failed and crashed JUnit tests, not passing ones or tags in their output', () => {
  const xml = `<testsuite>
  <testcase name="passes" classname="a.T"/>
  <testcase name="prints" classname="a.T"><system-out><![CDATA[<failure message="no"></testcase>]]></system-out></testcase>
  <testcase name="a > b" classname="a.T" time="0.1"><failure message="first&#10;second ==&gt; &lt;c&gt; &amp;lt;" type="X"><![CDATA[stack]]></failure></testcase>
  <testcase name="crashes" classname="a.T"><error type="X"><![CDATA[java.lang.IllegalStateException
	at a.T.crashes(T.java:1)]]></error></testcase>
</testsuite>`;
  assert.deepStrictEqual(read('junit-xml', xml), ['a.T > a > b: first second ==> <c> &lt;', 'a.T > crashes: java.lang.IllegalStateException']);
});

test('findings: unformatted files; other or unreadable reports have none', () => {
  assert.deepStrictEqual(read('json', { unformatted: ['a.js'] }), ['a.js is not formatted']);
  assert.deepStrictEqual(read('json', { score: 50 }), []);
  assert.deepStrictEqual(read('sarif', 'not json'), []);
  assert.deepStrictEqual(read('sarif', {}), []);
});

test('verify: lists the first 10 findings of a failed slot, also through the Stop hook, not with --format json', () => {
  const report = JSON.stringify({ runs: [{ results: Array.from({ length: 12 }, (_, i) => result('a.js', i + 1, 'R', 'fail')) }] });
  const command = (code, dir) => `node -e "const fs=require('fs');fs.mkdirSync('${dir}',{recursive:true});fs.copyFileSync('findings.txt','${dir}/r.sarif')" && exit ${code}`;
  const slots = (code) => ({ 'static-analysis': { status: 'native', command: command(code, '.pleach/reports/sa'), report: { format: 'sarif', path: '.pleach/reports/sa/' } } });
  const run = (code, script, ...args) => {
    const dir = project(slots(code));
    fs.writeFileSync(path.join(dir, 'findings.txt'), report);
    return spawnSync('node', [path.join(__dirname, '..', ...script), ...args], { cwd: dir, encoding: 'utf8' });
  };
  const failed = run(1, ['core', 'verify.js']);
  assert.strictEqual(failed.status, 1, failed.stderr);
  assert.match(failed.stdout, /static-analysis +fail.*\n {2}a\.js:1 R fail\n(?: {2}a\.js:\d+ R fail\n){9} {2}\.\.\. 2 more in \.pleach\/reports\/sa\/\narchitecture-rules/);
  assert.doesNotMatch(run(0, ['core', 'verify.js']).stdout, /a\.js/, 'a passing slot lists nothing');
  assert.doesNotThrow(() => JSON.parse(run(1, ['core', 'verify.js'], '--format', 'json').stdout));
  const hook = run(1, ['adapters', 'claude-code', 'stop-hook.js'], 'pleach.json');
  assert.strictEqual(hook.status, 2, hook.stderr);
  assert.match(hook.stderr, /a\.js:1 R fail/);
});
