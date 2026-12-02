'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const CONFIG = path.join(__dirname, '..', 'bindings', 'gitleaks.toml');
// Random tokens built here, so the repository holds nothing that looks like a secret.
const random = (n) => crypto.randomBytes(n).toString('hex').slice(0, n);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const stateless = () => `ghs_123456_${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: 'test', jti: random(40) })}.${crypto.randomBytes(256).toString('base64url')}`;

test('gitleaks.toml: the rule matches a stateless ghs_ token, not an old one or an identifier', () => {
  const regex = new RegExp(/^regex = '''(.*)'''$/m.exec(fs.readFileSync(CONFIG, 'utf8'))[1]);
  const token = stateless();
  assert.strictEqual(regex.exec(`curl -H Authorization:${token} https://api.github.com`)[0], token);
  assert.doesNotMatch(`ghs_${random(36)}`, regex); // gitleaks' own rule finds it
  assert.doesNotMatch('ghs_client.session.refresh()', regex);
});

const missing = spawnSync('gitleaks', ['version']).error && 'gitleaks is not on PATH';
test('gitleaks with gitleaks.toml finds both formats and passes on clean code', { skip: missing }, () => {
  const scan = (content) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pleach-gitleaks-'));
    fs.writeFileSync(path.join(dir, 'a.txt'), content);
    return spawnSync('gitleaks', ['dir', dir, '--config', CONFIG, '--no-banner', '--exit-code', '1']).status;
  };
  assert.strictEqual(scan(`token = "${stateless()}"\n`), 1);
  assert.strictEqual(scan(`token = "ghs_${crypto.randomBytes(60).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 36)}"\n`), 1);
  assert.strictEqual(scan('const ghs_client = connect();\n'), 0);
});
