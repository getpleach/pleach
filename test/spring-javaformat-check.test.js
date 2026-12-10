'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SCRIPT = path.join(__dirname, '..', 'bindings', 'java', 'spring-javaformat-check.js');

function run(output, status) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pleach-sjf-')));
  fs.writeFileSync(path.join(dir, 'out.txt'), output.replaceAll('$DIR', dir));
  fs.writeFileSync(path.join(dir, 'mvn'), `#!/bin/sh\ncat out.txt\nexit ${status}\n`, { mode: 0o755 });
  const r = spawnSync('node', [SCRIPT, 'format.json'], { cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}` } });
  const report = path.join(dir, 'format.json');
  return { status: r.status, stderr: r.stderr, report: fs.existsSync(report) ? JSON.parse(fs.readFileSync(report, 'utf8')) : undefined };
}

test('spring-javaformat-check: lists the files relative to the project', () => {
  // What spring-javaformat-maven-plugin 0.0.48 prints, through a fake mvn.
  const r = run(
    `[ERROR] Failed to execute goal io.spring.javaformat:spring-javaformat-maven-plugin:0.0.48:validate (default-cli) on project a: Formatting violations found in the following files:
[ERROR]  * $DIR/src/main/java/A.java
[ERROR]  * $DIR/src/test/java/BTest.java
[ERROR] 
[ERROR] Run \`spring-javaformat:apply\` to fix.
`,
    1,
  );
  assert.strictEqual(r.status, 1, r.stderr);
  assert.deepStrictEqual(r.report, { unformatted: ['src/main/java/A.java', 'src/test/java/BTest.java'] });
});

test('spring-javaformat-check: a build failure with no files listed is a misconfiguration, with no report', () => {
  const r = run('[ERROR] No plugin found for prefix \'spring-javaformat\'\n', 1);
  assert.strictEqual(r.status, 2);
  assert.strictEqual(r.report, undefined);
});

test('spring-javaformat-check: a clean run writes an empty list', () => {
  const r = run('[INFO] BUILD SUCCESS\n', 0);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(r.report, { unformatted: [] });
});
