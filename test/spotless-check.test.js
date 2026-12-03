'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SCRIPT = path.join(__dirname, '..', 'bindings', 'java', 'spotless-check.js');

test('spotless-check: lists the files, not the diff lines or the line that cuts a long diff', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pleach-spotless-'));
  // What Spotless 3.12 prints, through a fake mvn.
  const output = `[ERROR] Failed to execute goal: The following files had format violations:
[ERROR]     src/main/java/A.java
[ERROR]         @@ -3,35 +3,35 @@
[ERROR]         -····x
[ERROR]     ... (52 more lines that didn't fit)
[ERROR] Violations also present in:
[ERROR]     src/main/java/B.java
[ERROR] Run 'mvn spotless:apply' to fix these violations.
`;
  fs.writeFileSync(path.join(dir, 'out.txt'), output);
  fs.writeFileSync(path.join(dir, 'mvn'), '#!/bin/sh\ncat out.txt\nexit 1\n', { mode: 0o755 });
  const r = spawnSync('node', [SCRIPT, 'format.json'], { cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}` } });
  assert.strictEqual(r.status, 1, r.stderr);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'format.json'), 'utf8')), { unformatted: ['src/main/java/A.java', 'src/main/java/B.java'] });
});
