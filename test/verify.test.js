'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const os = require('node:os');
const { execFileSync, spawnSync, spawn } = require('node:child_process');
const { CORE, slot, project } = require('./helpers');

const VERIFY = path.join(__dirname, '..', 'core', 'verify.js');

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

test('exit 0 with a report that does not show a pass is an error', () => {
  const ok = '<testsuite><testcase name="a"/></testsuite>';
  const none = '<testsuites></testsuites>';
  const bad = '<testsuite><testcase name="a"><failure message="boom"/></testcase></testsuite>';
  const error = JSON.stringify({ runs: [{ results: [{ ruleId: 'R', level: 'error', message: { text: 'x' } }] }] });
  const EXT = { 'junit-xml': 'xml', sarif: 'sarif', json: 'json' };
  // [format, report files, what verify says, or null for a pass, slot command under --changed-only]
  const cases = [
    ['junit-xml', [''], /a0\.xml is not JUnit XML/],
    ['junit-xml', [none], /no test ran/],
    ['junit-xml', [ok, bad], /a1\.xml lists 1 failed: a: boom/],
    ['junit-xml', [none, ok], null],
    ['junit-xml', [none], null, true],
    ['junit-xml', [bad], /lists 1 failed/, true],
    ['sarif', [''], /a0\.sarif cannot be read/],
    ['sarif', ['{"runs":[]}'], /has no SARIF run/],
    ['sarif', [error], null],
    ['json', [''], /a0\.json cannot be read/],
    ['json', ['{"unformatted":["b.js"]}'], /lists 1 failed: b\.js is not formatted/],
    ['json', ['\uFEFF{"score":50}'], null],
  ];
  for (const [format, files, message, changed] of cases) {
    const command = 'mkdir -p .pleach/reports/out && cp in/* .pleach/reports/out/';
    const dir = project({ 'unit-tests': { status: 'native', command, ...(changed && { changedOnly: command }), report: { format, path: '.pleach/reports/out/' } } });
    fs.mkdirSync(path.join(dir, 'in'));
    files.forEach((text, i) => fs.writeFileSync(path.join(dir, 'in', `a${i}.${EXT[format]}`), text));
    const { code, run, stderr } = verify(dir, '--slot', 'unit-tests', ...(changed ? ['--changed-only'] : []));
    const label = `${format} ${JSON.stringify(files)}`;
    assert.strictEqual(code, message ? 2 : 0, `${label}: ${stderr}`);
    assert.strictEqual(run.slots[0].outcome, message ? 'error' : 'pass', label);
    if (message) assert.match(stderr, message);
  }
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

test('a pinned version must match the running Pleach', () => {
  const { version } = require('../package.json');
  const dir = project();
  const file = path.join(dir, 'pleach.json');
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...config, pleach: version }));
  assert.strictEqual(verify(dir).code, 0);
  fs.writeFileSync(file, JSON.stringify({ ...config, pleach: '9.9.9' }));
  const { code, stderr } = verify(dir);
  assert.strictEqual(code, 2);
  assert.match(stderr, /pins pleach 9\.9\.9, .*reinstall them with npx @getpleach\/cli@9\.9\.9 install <adapter>/);
});

test('slot commands get PLEACH_BINDINGS pointing at the binding helpers', () => {
  const dir = project({
    format: { status: 'native', command: 'test -f "$PLEACH_BINDINGS/java/spotless-check.js" && node slot.js 0 .pleach/reports/format.json', report: { format: 'json' } },
  });
  assert.strictEqual(verify(dir).code, 0);
});

test('a report directory: emptied before the slot, needs at least one report', () => {
  // `node slot.js 0 out/a.json` writes one report into out/; `node slot.js 0` writes none.
  const dirSlot = (writes) => ({ status: 'native', command: `mkdir -p out && node slot.js 0${writes ? ' out/a.json' : ''}`, report: { format: 'json', path: 'out/' } });
  const dir = project({ 'unit-tests': dirSlot(true) });
  fs.appendFileSync(path.join(dir, '.gitignore'), 'out/\n');
  assert.strictEqual(verify(dir).code, 0);

  // A stale report left in the directory must not count.
  const file = path.join(dir, 'pleach.json');
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  config.slots['unit-tests'] = dirSlot(false);
  fs.writeFileSync(file, JSON.stringify(config));
  const { code, stderr } = verify(dir);
  assert.strictEqual(code, 2);
  assert.match(stderr, /wrote no report at out\/\*\.json/);
});

test('a SARIF report directory also counts *.sarif.json files (PMD)', () => {
  const sarifSlot = (file) => ({ status: 'native', command: `mkdir -p out && node slot.js 0 out/${file}`, report: { format: 'sarif', path: 'out/' } });
  const dir = project({ 'static-analysis': sarifSlot('pmd.sarif.json') });
  fs.appendFileSync(path.join(dir, '.gitignore'), 'out/\n');
  assert.strictEqual(verify(dir).code, 0);
  const file = path.join(dir, 'pleach.json');
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  config.slots['static-analysis'] = sarifSlot('pmd.json');
  fs.writeFileSync(file, JSON.stringify(config));
  assert.strictEqual(verify(dir).code, 2);
});

test('a report directory must be a build output: not the project, nothing tracked by git', () => {
  for (const p of ['./', '../', 'src/', 'local/', '.pleach/']) {
    const dir = project({ 'unit-tests': { status: 'native', command: 'node slot.js 0', report: { format: 'json', path: p } } });
    fs.mkdirSync(path.join(dir, 'src'));
    fs.writeFileSync(path.join(dir, 'src', 'keep.json'), '{}');
    spawnSync('git', ['add', 'src'], { cwd: dir });
    fs.mkdirSync(path.join(dir, 'local')); // untracked and not ignored
    const { code, run, stderr } = verify(dir);
    assert.strictEqual(code, 2, p);
    assert.strictEqual(run, null, `${p}: no slot ran`);
    assert.match(stderr, /report directory/);
    assert.ok(fs.existsSync(path.join(dir, 'src', 'keep.json')), `${p}: nothing deleted`);
  }
});

test('an on-demand slot runs only when named with --slot, and does not decide otherwise', () => {
  // Required and failing: it must not fail a plain verify, only a verify that asks for it.
  const dir = project({ mutation: { ...slot(1, 'mutation'), required: true, run: 'on-demand' } });
  let { code, run, stdout } = verify(dir);
  assert.strictEqual(code, 0);
  assert.deepStrictEqual(run.slots.at(-1), { name: 'mutation', status: 'native', required: true, outcome: 'not-run', run: 'on-demand' });
  assert.match(stdout, /mutation\s+not run \(on-demand\)/);
  assert.ok(!fs.existsSync(path.join(dir, '.pleach', 'reports', 'mutation.json')), 'it did not run');

  ({ code, run } = verify(dir, '--slot', 'mutation'));
  assert.strictEqual(code, 1);
  assert.deepStrictEqual(run.slots.map((s) => [s.name, s.outcome]), [['mutation', 'fail']]);
});

test('run: on-demand is refused on a core slot and must be a known value', () => {
  for (const [name, run, message] of [['unit-tests', 'on-demand', /core slots always run/], ['mutation', 'sometimes', /run must be one of always, on-demand/]]) {
    const dir = project({ [name]: { ...slot(0, name), run } });
    const { code, stderr } = verify(dir);
    assert.strictEqual(code, 2);
    assert.match(stderr, message);
  }
});

test('--changed-only: nothing changed skips every slot; a changedOnly command gets the changed files', () => {
  // The changedOnly command keeps a copy of the list of changed files.
  const listing = { status: 'native', command: 'node slot.js 0 .pleach/reports/format.json', changedOnly: 'cp "$PLEACH_CHANGED_FILES" .pleach/seen.txt && node slot.js 0 .pleach/reports/format.json && test -n "$PLEACH_BASE"', report: { format: 'json' } };
  const dir = project({ format: listing, 'unit-tests': slot(1, 'unit-tests') });
  fs.writeFileSync(path.join(dir, '.gitignore'), '.pleach/\n'); // unchanged
  let r = verify(dir, '--changed-only');
  assert.strictEqual(r.code, 0, 'a failing slot is not run when nothing changed');
  assert.ok(r.run.slots.every((s) => s.outcome === 'not-run' && s.changedOnly === 'unchanged'));
  assert.deepStrictEqual(r.run.options, { changedOnly: true });
  assert.match(r.stdout, /unit-tests\s+not run \(unchanged\)/);
  assert.match(r.stdout, /verify: nothing changed, nothing checked \(exit 0\)/);
  assert.doesNotMatch(r.stdout, /verify: pass/);

  // A run with no runnable slots selected (not --changed-only) says nothing was checked (#143).
  const emptyOpt = verify(project({ extra: { status: 'empty' } }), '--slot', 'extra');
  assert.strictEqual(emptyOpt.code, 0);
  assert.match(emptyOpt.stdout, /verify: nothing checked \(exit 0\)/);
  assert.doesNotMatch(emptyOpt.stdout, /verify: pass/);

  fs.writeFileSync(path.join(dir, 'new.txt'), 'x');
  fs.rmSync(path.join(dir, '.gitignore'));
  fs.writeFileSync(path.join(dir, '.git', 'info', 'exclude'), '.pleach/\n');
  r = verify(dir, '--changed-only');
  assert.strictEqual(r.code, 1, 'the other slots run whole');
  const format = r.run.slots.find((s) => s.name === 'format');
  assert.strictEqual(format.changedOnly, 'files');
  assert.strictEqual(fs.readFileSync(path.join(dir, '.pleach', 'seen.txt'), 'utf8'), 'new.txt\n', 'deleted files are not listed');
  assert.strictEqual(r.run.slots.find((s) => s.name === 'unit-tests').outcome, 'fail');

  assert.strictEqual(verify(dir).run.slots.find((s) => s.name === 'format').changedOnly, undefined, 'plain verify runs command');
});

test('changedOnly must be a command on a runnable slot', () => {
  const dir = project({ secrets: { status: 'empty', changedOnly: 'x' } });
  const r = verify(dir);
  assert.strictEqual(r.code, 2);
  assert.match(r.stderr, /changedOnly must be a command/);
});

test('two slots cannot share a report: verify empties it before each slot', () => {
  const shared = { status: 'native', command: 'node slot.js 0 .pleach/reports/x.json', report: { format: 'json', path: '.pleach/reports/x.json' } };
  const r = verify(project({ 'unit-tests': shared, 'architecture-rules': shared }));
  assert.strictEqual(r.code, 2);
  assert.match(r.stderr, /slots 'architecture-rules' and 'unit-tests' share the report \.pleach\/reports\/x\.json/);
});

test('warns about deleted test files, committed or not, without changing the result (#77)', () => {
  const dir = project();
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' }).trim();
  const tests = ['src/test/java/ATest.java', 'src/a.test.ts', 'src/moved.spec.ts'];
  for (const f of [...tests, 'src/main.js']) {
    fs.mkdirSync(path.join(dir, path.dirname(f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), `content of ${f}\n`.repeat(5));
  }
  git('add', '.');
  git('commit', '-qm', 'tests');
  const base = git('rev-parse', 'HEAD');
  const env = { ...process.env, GITHUB_BASE_REF: '', GITHUB_ACTIONS: '' }; // set in this repo's own CI
  const run = () => {
    const r = spawnSync('node', [VERIFY], { cwd: dir, encoding: 'utf8', env });
    return { ...r, deleted: JSON.parse(fs.readFileSync(path.join(dir, '.pleach/reports/run.json'), 'utf8')).deletedTests };
  };
  const clean = run();
  assert.deepStrictEqual(clean.deleted, { base, files: [] });
  assert.doesNotMatch(clean.stdout, /warning/);

  git('rm', '-q', 'src/test/java/ATest.java', 'src/main.js');
  git('mv', 'src/moved.spec.ts', 'src/elsewhere.spec.ts');
  git('commit', '-qm', 'delete');
  assert.deepStrictEqual(run().deleted.files, [], 'no remote: the commit hides it');

  git('update-ref', 'refs/remotes/origin/main', base);
  fs.rmSync(path.join(dir, 'src/a.test.ts'));
  const r = run();
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(r.deleted, { base, files: ['src/a.test.ts', 'src/test/java/ATest.java'] });
  assert.match(r.stdout, /warning: test files deleted since [0-9a-f]{7}:\n {2}src\/a\.test\.ts\n {2}src\/test\/java\/ATest\.java\n\nverify: pass/);  const history = fs.readFileSync(path.join(dir, '.pleach/reports/history.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.strictEqual(history[0].warnings, undefined, 'no warning, no field');
  assert.deepStrictEqual(history.at(-1).warnings, { deletedTests: ['src/a.test.ts', 'src/test/java/ATest.java'] }, 'recorded for stats (#152)');
});

test('warns about commits without the canary trailer, without changing the result (#98)', () => {
  const dir = project();
  const config = JSON.parse(fs.readFileSync(path.join(dir, 'pleach.json'), 'utf8'));
  config.canary = { trailer: 'Pleach-Canary', value: 'heron' };
  fs.writeFileSync(path.join(dir, 'pleach.json'), JSON.stringify(config));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' }).trim();
  git('commit', '-qam', 'config');
  const base = git('rev-parse', 'HEAD');
  git('update-ref', 'refs/remotes/origin/main', base);
  const commit = (msg) => {
    git('commit', '-q', '--allow-empty', '-m', msg);
    return git('rev-parse', 'HEAD');
  };
  commit('kept\n\npleach-canary: heron'); // git matches trailer names in any case
  const missing = commit('lost');
  const wrong = commit('guessed\n\nPleach-Canary: owl');
  commit('both\n\nPleach-Canary: owl\nPleach-Canary: heron ');
  const split = commit('fix\x1fheron'); // a separator inside the subject is not read as a trailer
  const env = { ...process.env, GITHUB_BASE_REF: '', GITHUB_ACTIONS: '' };
  const r = spawnSync('node', [VERIFY], { cwd: dir, encoding: 'utf8', env });
  assert.strictEqual(r.status, 0, r.stderr);
  const run = JSON.parse(fs.readFileSync(path.join(dir, '.pleach/reports/run.json'), 'utf8'));
  assert.deepStrictEqual(run.canary, { base, trailer: 'Pleach-Canary', commits: [{ commit: split, subject: 'fix\x1fheron' }, { commit: wrong, subject: 'guessed' }, { commit: missing, subject: 'lost' }] });
  assert.match(r.stdout, /warning: commits since [0-9a-f]{7} without the Pleach-Canary trailer AGENTS\.md asks for \(instructions lost\?\):\n {2}[0-9a-f]{7} {2}fix\?heron\n {2}[0-9a-f]{7} {2}guessed\n {2}[0-9a-f]{7} {2}lost\n/);
  assert.doesNotMatch(r.stdout.replace('fix?heron', ''), /heron/); // only the subject holds it
  const last = JSON.parse(fs.readFileSync(path.join(dir, '.pleach/reports/history.jsonl'), 'utf8').trim().split('\n').at(-1));
  assert.deepStrictEqual(last.warnings, { canary: [split, wrong, missing] });

  for (const canary of [null, { value: 'x' }, { trailer: ['a'], value: 'x' }, { trailer: 'Pleach-Canary' }, { trailer: 'a,b', value: 'x' }, { trailer: 'T', value: ' ' }, { trailer: 'T', value: 'heron ' }]) {
    fs.writeFileSync(path.join(dir, 'pleach.json'), JSON.stringify({ ...config, canary }));
    const r = verify(dir);
    assert.strictEqual(r.code, 2, JSON.stringify(canary));
    assert.match(r.stderr, /^verify: canary needs a trailer/, JSON.stringify(canary));
  }
});

// A local npm registry and Maven repository: the tests never reach the real ones.
// Paths: /npm/<name> (time.created from `created`, 404 when absent), /maven/<group>/<artifact>/maven-metadata.xml.
async function fakeRegistry(npm, maven) {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url);
    const npmName = url.startsWith('/npm/') && url.slice(5);
    const found = npmName ? npm[npmName] : maven.some((a) => url === `/maven/${a.replace(':', '/').replace(/\./g, '/')}/maven-metadata.xml`);
    if (!found) return res.writeHead(404).end();
    res.writeHead(200).end(npmName ? JSON.stringify({ time: { created: found } }) : '<metadata/>');
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}

// verify asks the registry, so the test serves it while verify runs: no spawnSync here.
function verifyAsync(dir, env) {
  return new Promise((resolve) => {
    const child = spawn('node', [VERIFY], { cwd: dir, env: { ...process.env, ...env } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

test('warns about new direct dependencies without changing the result, and looks each up in its registry (#84, #99)', async (t) => {
  const dir = project();
  const created = { other: new Date(Date.now() - 3 * 864e5).toISOString(), 'left-pad': '2014-03-14T09:09:20.762Z' };
  const { server, url } = await fakeRegistry(created, ['g:new']);
  t.after(() => {
    if (server.listening) server.close();
    server.closeAllConnections?.();
  });
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pleach-home-'));
  fs.mkdirSync(path.join(home, '.m2'));
  fs.writeFileSync(path.join(home, '.m2', 'settings.xml'), `<settings><mirrors><mirror><mirrorOf>central</mirrorOf><url>${url}/maven</url></mirror></mirrors></settings>`);
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' }).trim();
  const write = (file, content) => {
    fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), typeof content === 'string' ? content : JSON.stringify(content));
  };
  const config = JSON.parse(fs.readFileSync(path.join(dir, 'pleach.json'), 'utf8'));
  write('pleach.json', { ...config, bindings: ['java', 'react'] });
  const dep = (g, a) => `<dependency><groupId>${g}</groupId><artifactId>${a}</artifactId><version>1</version></dependency>`;
  write('pom.xml', `<project><dependencies>${dep('g', 'old')}</dependencies></project>`);
  write('package.json', { dependencies: { react: '1.0.0', swapped: '^1.0.0' }, devDependencies: { moved: '1' } });
  git('add', '.');
  git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  git('update-ref', 'refs/remotes/origin/main', base);
  const run = async (extra = {}) => {
    const r = await verifyAsync(dir, { GITHUB_BASE_REF: '', GITHUB_ACTIONS: '', HOME: home, npm_config_registry: `${url}/npm`, ...extra });
    return { ...r, added: JSON.parse(fs.readFileSync(path.join(dir, '.pleach/reports/run.json'), 'utf8')).newDependencies };
  };
  assert.deepStrictEqual((await run()).added, { base, packages: [] });

  write('package.json', { dependencies: { react: '2.0.0', swapped: 'npm:other@1.0.0', 'left-padd%\n::error::x': '1', 'left-pad': '1', git: 'github:o/r' } });
  write('web/package.json', { dependencies: { moved: '2' } });
  git('add', '.');
  git('commit', '-qm', 'committed');
  write('pom.xml', `<project><artifactId>app</artifactId><dependencies>${dep('g', 'old')}${dep('g', 'new')}</dependencies></project>`);
  const r = await run();
  assert.strictEqual(r.status, 0, r.stderr);
  const at = new URL(url).host;
  assert.deepStrictEqual(r.added.packages, [
    { manifest: 'pom.xml', name: 'g:new', registry: { status: 'found', registry: at } },
    { manifest: 'package.json', name: 'swapped (npm:other)', registry: { status: 'recent', registry: at, firstPublished: created.other } },
    { manifest: 'package.json', name: 'left-padd%\n::error::x', registry: { status: 'missing', registry: at } },
    { manifest: 'package.json', name: 'left-pad', registry: { status: 'found', registry: at, firstPublished: created['left-pad'] } },
    { manifest: 'package.json', name: 'git (github:o/r)', registry: { status: 'unchecked', reason: 'not from a registry' } },
  ]);
  assert.match(r.stdout, /warning: new dependencies since [0-9a-f]{7} \(a human decides on each\):\n {2}pom\.xml {2}g:new\n {2}package\.json {2}swapped \(npm:other\) {2}first published \d{4}-\d\d-\d\d on 127\.0\.0\.1:\d+: very new\n/);
  assert.match(r.stdout, /\n {2}package\.json {2}left-pad\n {2}package\.json {2}git \(github:o\/r\) {2}not checked: not from a registry\n/);
  assert.match((await run({ GITHUB_ACTIONS: 'true' })).stdout, /^::warning title=pleach verify::new dependencies .*%0A {2}pom\.xml {2}g:new%0A.*left-padd%25\?::error::x {2}not found on 127\.0\.0\.1:\d+: a made-up name\?%0A/m);
  server.close();

  // No registry: still exit 0, each one unchecked.
  const offline = await run();
  assert.strictEqual(offline.status, 0, offline.stderr);
  assert.ok(offline.added.packages.every((p) => p.registry.status === 'unchecked'), JSON.stringify(offline.added.packages));
  assert.match(offline.stdout, /pom\.xml {2}g:new {2}not checked: registry unreachable\n/);

  write('web/package.json', '{ broken');
  const broken = await run();
  assert.strictEqual(broken.status, 0);
  assert.match(broken.stderr, /cannot read the dependencies in web\/package\.json/);
});
