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

const SCAN = path.join(__dirname, '..', 'bindings', 'gitleaks-scan.js');

test('gitleaks-scan: scans outside src/, skips gitignored files, catches tracked ones and respects .gitleaksignore (#174)', { skip: missing }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pleach-gl-scan-'));
  const git = (...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' });
  const runScan = () => spawnSync('node', [SCAN, '.pleach/reports/secrets.sarif'], { cwd: dir, encoding: 'utf8' });
  const secret = `TOKEN="${stateless()}"\n`;

  assert.strictEqual(git('init', '-q').status, 0);
  fs.writeFileSync(path.join(dir, '.gitignore'), '.pleach/\ntarget/\n.env\n');
  fs.mkdirSync(path.join(dir, 'target'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.pleach', 'reports'), { recursive: true });
  // Secrets inside gitignored build outputs and local .env are skipped.
  fs.writeFileSync(path.join(dir, '.env'), secret);
  fs.writeFileSync(path.join(dir, 'target', 'generated.txt'), secret);
  fs.writeFileSync(path.join(dir, '.pleach', 'reports', 'old.txt'), secret);
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'app.js'), 'export const ok = true;\n');
  git('add', '.gitignore', 'src/app.js');
  git('commit', '-qm', 'init');

  let r = runScan();
  assert.strictEqual(r.status, 0, r.stderr);
  let sarif = JSON.parse(fs.readFileSync(path.join(dir, '.pleach/reports/secrets.sarif'), 'utf8'));
  assert.deepStrictEqual(sarif.runs[0].results, []);

  // A secret outside src/ (untracked, not gitignored) is caught with its project-relative path.
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'scripts', 'deploy.sh'), secret);
  r = runScan();
  assert.strictEqual(r.status, 1, r.stderr);
  sarif = JSON.parse(fs.readFileSync(path.join(dir, '.pleach/reports/secrets.sarif'), 'utf8'));
  assert.strictEqual(sarif.runs[0].results.length, 1);
  assert.strictEqual(sarif.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri, 'scripts/deploy.sh');

  // .gitleaksignore at the project root suppresses the matching fingerprint.
  fs.writeFileSync(path.join(dir, '.gitleaksignore'), 'scripts/deploy.sh:github-app-token-stateless:1\n');
  assert.strictEqual(runScan().status, 0);

  // A gitignored file that was force-tracked is still scanned and caught.
  assert.strictEqual(git('add', '-f', '.env').status, 0);
  r = runScan();
  assert.strictEqual(r.status, 1, r.stderr);
  sarif = JSON.parse(fs.readFileSync(path.join(dir, '.pleach/reports/secrets.sarif'), 'utf8'));
  assert.strictEqual(sarif.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri, '.env');

  // A tracked file deleted in the working tree does not crash the scan.
  fs.rmSync(path.join(dir, '.env'));
  assert.strictEqual(runScan().status, 0);
});

test('gitleaks-scan: exits 2 on missing arguments or outside a git repository (#174)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pleach-gl-nogit-'));
  assert.strictEqual(spawnSync('node', [SCAN], { cwd: dir, encoding: 'utf8' }).status, 2);
  const nogit = spawnSync('node', [SCAN, 'out.sarif'], { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(nogit.status, 2);
  assert.match(nogit.stderr, /git ls-files failed/);
});
