'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { CORE } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const BIN = path.join(ROOT, 'bin', 'pleach.js');
const { version } = require('../package.json');

const init = (...args) => spawnSync('node', [BIN, 'init', ...args], { encoding: 'utf8' });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pleach-init-'));
const read = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'pleach.json'), 'utf8'));

// A copy of a sample without its pleach.json or build output.
function sample(name) {
  const dir = tmp();
  fs.cpSync(path.join(ROOT, 'examples', name), dir, {
    recursive: true,
    filter: (src) => !/[/\\](node_modules|target|\.pleach|pleach\.json)$/.test(src),
  });
  return dir;
}

for (const name of ['java', 'react']) {
  test(`init on examples/${name} regenerates its pleach.json, pinned`, () => {
    const dir = sample(name);
    const r = init(dir);
    assert.strictEqual(r.status, 0, r.stderr);
    const expected = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples', name, 'pleach.json'), 'utf8'));
    assert.deepStrictEqual(read(dir), { ...expected, pleach: version });
    // Same text too (the sample is Prettier-formatted), so a fresh pleach.json passes the format slot.
    const text = fs.readFileSync(path.join(dir, 'pleach.json'), 'utf8').replace(`  "pleach": "${version}",\n`, '');
    assert.strictEqual(text, fs.readFileSync(path.join(ROOT, 'examples', name, 'pleach.json'), 'utf8'));
    assert.doesNotMatch(r.stdout, /empty/);
  });
}

test('init without a known project: language slots empty, with hints', () => {
  const dir = tmp();
  const r = init(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  const config = read(dir);
  assert.deepStrictEqual(Object.keys(config.slots), CORE);
  assert.deepStrictEqual(config.bindings, []);
  for (const slot of ['format', 'static-analysis', 'architecture-rules', 'unit-tests']) assert.strictEqual(config.slots[slot].status, 'empty');
  assert.match(r.stdout, /add to \.gitignore: \.pleach\//);
  assert.match(r.stdout, /fill the empty slots/);
});

test('init on Maven: hints for missing tools, every test class covered', () => {
  const dir = tmp();
  const pom = path.join(dir, 'pom.xml');
  fs.writeFileSync(pom, '<project><artifactId>junit-jupiter</artifactId></project>');
  const tests = path.join(dir, 'src', 'test', 'java', 'a');
  fs.mkdirSync(tests, { recursive: true });
  for (const c of ['ATest', 'BTest']) fs.writeFileSync(path.join(tests, `${c}.java`), `package a;\nclass ${c} {}\n`);
  let r = init(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  let { slots } = read(dir);
  assert.strictEqual(slots.format.status, 'empty');
  assert.match(r.stdout, /spotless-maven-plugin/);
  assert.match(r.stdout, /archunit-junit5/);
  assert.strictEqual(slots['unit-tests'].command, 'node "$PLEACH_BINDINGS/java/surefire-report.js" .pleach/reports/unit-tests/');

  fs.rmSync(path.join(dir, 'pleach.json'));
  fs.writeFileSync(pom, '<project><artifactId>archunit-junit5</artifactId></project>');
  for (const c of ['LayersTest', 'NamingTest']) fs.writeFileSync(path.join(tests, `${c}.java`), `package a;\nimport com.tngtech.archunit.core.importer.ClassFileImporter;\nclass ${c} {}\n`);
  r = init(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  ({ slots } = read(dir));
  assert.strictEqual(slots['architecture-rules'].command, 'node "$PLEACH_BINDINGS/java/surefire-report.js" .pleach/reports/architecture-rules/ LayersTest,NamingTest');
  assert.strictEqual(slots['unit-tests'].command, `node "$PLEACH_BINDINGS/java/surefire-report.js" .pleach/reports/unit-tests/ '!LayersTest,!NamingTest'`);
  assert.strictEqual(slots['unit-tests'].report.path, '.pleach/reports/unit-tests/');
  assert.strictEqual(slots['architecture-rules'].report.path, '.pleach/reports/architecture-rules/');
});

test('init never overwrites pleach.json; asks to choose between two bindings', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'pom.xml'), '<project/>');
  fs.writeFileSync(path.join(dir, 'package.json'), '{}');
  const both = init(dir);
  assert.strictEqual(both.status, 1);
  assert.match(both.stderr, /--binding/);
  assert.strictEqual(init('--binding', 'react', dir).status, 0);
  assert.strictEqual(read(dir).bindings[0], 'react');
  fs.writeFileSync(path.join(dir, 'pleach.json'), 'mine');
  const again = init(dir);
  assert.strictEqual(again.status, 1);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'pleach.json'), 'utf8'), 'mine');
});

test('init lists outputs git must ignore, and flags Error Prone without .mvn/jvm.config', () => {
  const dir = sample('java');
  fs.rmSync(path.join(dir, '.mvn'), { recursive: true });
  fs.rmSync(path.join(dir, '.gitignore'));
  spawnSync('git', ['init', '-q'], { cwd: dir });
  let r = init(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /static-analysis\s+native\s+Error Prone needs \.mvn\/jvm\.config/);
  assert.match(r.stdout, /add to \.gitignore: \.pleach\/ \(/);
  assert.doesNotMatch(r.stdout, /fill the empty slots/);

  fs.rmSync(path.join(dir, 'pleach.json'));
  fs.cpSync(path.join(ROOT, 'examples', 'java', '.mvn'), path.join(dir, '.mvn'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.gitignore'), '/.pleach/\ntarget/\n');
  r = init(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /Error Prone|add to \.gitignore/);
});

test('init on Maven with PMD: static-analysis reads a SARIF directory; hints for PMD traps', () => {
  const dir = tmp();
  const pom = (pmd) => fs.writeFileSync(path.join(dir, 'pom.xml'), `<project><artifactId>maven-checkstyle-plugin</artifactId><outputFileFormat>sarif</outputFileFormat><artifactId>maven-pmd-plugin</artifactId>${pmd}</project>`);
  const run = () => {
    fs.rmSync(path.join(dir, 'pleach.json'), { force: true });
    const r = init(dir);
    assert.strictEqual(r.status, 0, r.stderr);
    return r;
  };
  pom('<format>sarif</format>');
  assert.match(run().stdout, /static-analysis\s+native\s+PMD needs <format>net\.sourceforge\.pmd\.renderers\.SarifRenderer/);
  pom('<format>net.sourceforge.pmd.renderers.SarifRenderer</format><artifactId>pmd-java</artifactId>');
  assert.match(run().stdout, /override pmd-core with the same version as pmd-java/);
  pom('<format>net.sourceforge.pmd.renderers.SarifRenderer</format><artifactId>pmd-core</artifactId><artifactId>pmd-java</artifactId>');
  assert.doesNotMatch(run().stdout, /PMD needs|pmd-core/);
  assert.deepStrictEqual(read(dir).slots['static-analysis'], {
    status: 'native',
    command: 'mvn -B -Dorg.slf4j.simpleLogger.defaultLogLevel=warn checkstyle:check compile pmd:check',
    report: { format: 'sarif', path: '.pleach/reports/static-analysis/' },
  });
  // A PMD execution "cpd" adds duplicated code, converted to SARIF by cpd-report.js.
  pom('<format>net.sourceforge.pmd.renderers.SarifRenderer</format><executions><execution><id>cpd</id></execution></executions>');
  run();
  assert.strictEqual(
    read(dir).slots['static-analysis'].command,
    'mvn -B -Dorg.slf4j.simpleLogger.defaultLogLevel=warn checkstyle:check compile pmd:check && node "$PLEACH_BINDINGS/java/cpd-report.js" .pleach/reports/static-analysis/',
  );
});

test('init on Maven with PIT: an on-demand mutation slot, with a hint when PIT writes no flat XML', () => {
  const dir = tmp();
  const pom = (config) => fs.writeFileSync(path.join(dir, 'pom.xml'), `<project><artifactId>pitest-maven</artifactId>${config}</project>`);
  pom('<outputFormats><param>HTML</param></outputFormats>');
  let r = init(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /mutation\s+native\s+PIT needs <outputFormats><param>XML<\/param>/);
  fs.rmSync(path.join(dir, 'pleach.json'));
  pom('<outputFormats><param>XML</param></outputFormats><timestampedReports>false</timestampedReports>');
  r = init(dir);
  assert.doesNotMatch(r.stdout, /PIT needs/);
  const { slots } = read(dir);
  assert.deepStrictEqual(Object.keys(slots).at(-1), 'mutation');
  assert.strictEqual(slots.mutation.run, 'on-demand');
  assert.strictEqual(slots.mutation.required, true);

  fs.rmSync(path.join(dir, 'pleach.json'));
  fs.writeFileSync(path.join(dir, 'pom.xml'), '<project/>');
  assert.ok(!('mutation' in (init(dir), read(dir)).slots), 'no PIT, no mutation slot');
});

test('init on npm with Stryker: an on-demand mutation slot reading jsonReporter.fileName, with a hint', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ devDependencies: { '@stryker-mutator/core': '10.1.1' } }));
  let r = init(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /mutation\s+native\s+Stryker needs "json" in reporters/);
  assert.match(read(dir).slots.mutation.command, /stryker-report\.js" reports\/mutation\/mutation\.json \.pleach\/reports\/mutation\.json$/);

  fs.rmSync(path.join(dir, 'pleach.json'));
  fs.writeFileSync(path.join(dir, 'stryker.config.json'), JSON.stringify({ reporters: ['json'], jsonReporter: { fileName: 'out/m.json' }, thresholds: { break: 80 } }));
  r = init(dir);
  assert.doesNotMatch(r.stdout, /Stryker needs/);
  const { mutation } = read(dir).slots;
  assert.strictEqual(mutation.run, 'on-demand');
  assert.match(mutation.command, /stryker-report\.js" out\/m\.json /);
});

test('init adds the dependencies slot only with an osv-scanner.toml (#70)', () => {
  const dir = tmp();
  assert.strictEqual(init(dir).status, 0);
  assert.ok(!('dependencies' in read(dir).slots));
  fs.rmSync(path.join(dir, 'pleach.json'));
  fs.writeFileSync(path.join(dir, 'osv-scanner.toml'), '');
  const r = init(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  const { required, run } = read(dir).slots.dependencies;
  assert.deepStrictEqual({ required, run }, { required: true, run: 'on-demand' });
  assert.match(r.stdout, /dependencies calls osv-scanner/);
});

test('init on npm adds jscpd to static-analysis only when the project has it (#67)', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ devDependencies: { eslint: '10.16.0' } }));
  let r = init(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.doesNotMatch(read(dir).slots['static-analysis'].command, /jscpd/);
  assert.match(r.stdout, /static-analysis\s+native\s+add jscpd/);

  fs.rmSync(path.join(dir, 'pleach.json'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ devDependencies: { eslint: '10.16.0', jscpd: '5.4.3' } }));
  r = init(dir);
  const slot = read(dir).slots['static-analysis'];
  assert.match(slot.command, /&& node_modules\/\.bin\/jscpd .* --exit-code 1 .* \.$/);
  assert.strictEqual(slot.report.path, '.pleach/reports/static-analysis/');
  assert.doesNotMatch(r.stdout, /add jscpd/);
});

test('init --new lists the stricter checks the project lacks, and writes the same pleach.json (#66)', () => {
  const plain = tmp();
  const strict = tmp();
  for (const dir of [plain, strict]) fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ devDependencies: { jscpd: '5.4.3' } }));
  assert.doesNotMatch(init(plain).stdout, /stricter checks/);
  const r = init('--new', strict);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(read(strict), read(plain));
  assert.match(r.stdout, /mutation testing: add Stryker/);
  assert.match(r.stdout, /known vulnerabilities in dependencies: add an osv-scanner\.toml/);
  assert.doesNotMatch(r.stdout, /duplicated code/, 'jscpd is there');

  const java = sample('java');
  const lines = init('--new', java).stdout.split('\n').filter((l) => /^  [a-z ]+: add /.test(l));
  assert.deepStrictEqual(lines.map((l) => l.split(':')[0].trim()), ['coverage minimums']);
});

test('init fills executable-spec with the Cucumber scenarios, kept out of unit-tests (#97)', () => {
  // Maven: the cucumber engine alone gives a hint; a suite class that includes it fills the slot.
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'pom.xml'), '<project><artifactId>cucumber-junit-platform-engine</artifactId></project>');
  const tests = path.join(dir, 'src', 'test', 'java', 'a');
  fs.mkdirSync(tests, { recursive: true });
  fs.writeFileSync(path.join(tests, 'ATest.java'), 'package a;\nclass ATest {}\n');
  let r = init(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /executable-spec .*@IncludeEngines\("cucumber"\)/);
  fs.rmSync(path.join(dir, 'pleach.json'));
  fs.writeFileSync(path.join(tests, 'SpecTest.java'), 'package a;\n@Suite\n@IncludeEngines("cucumber")\nclass SpecTest {}\n');
  r = init(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  let { slots } = read(dir);
  assert.deepStrictEqual(slots['executable-spec'], {
    status: 'native',
    required: true,
    command: 'node "$PLEACH_BINDINGS/java/surefire-report.js" .pleach/reports/executable-spec/ SpecTest',
    report: { format: 'junit-xml', path: '.pleach/reports/executable-spec/' },
  });
  assert.match(slots['unit-tests'].command, / '!SpecTest'$/);

  // npm: @cucumber/cucumber with a features/ folder.
  const npm = tmp();
  fs.writeFileSync(path.join(npm, 'package.json'), JSON.stringify({ devDependencies: { '@cucumber/cucumber': '13.3.0' } }));
  r = init(npm);
  assert.match(r.stdout, /executable-spec .*features\//);
  fs.rmSync(path.join(npm, 'pleach.json'));
  fs.mkdirSync(path.join(npm, 'features'));
  r = init(npm);
  ({ slots } = read(npm));
  assert.match(slots['executable-spec'].command, /^node_modules\/\.bin\/cucumber-js .*--format junit:\.pleach\/reports\/executable-spec\.xml$/);
  assert.strictEqual(slots['executable-spec'].required, true);

  // Without Cucumber, no executable-spec slot at all.
  const none = tmp();
  fs.writeFileSync(path.join(none, 'package.json'), '{}');
  init(none);
  assert.ok(!('executable-spec' in read(none).slots));
});

test('init fills format with Spring Java Format when the pom has no Spotless', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'pom.xml'), '<project><artifactId>spring-javaformat-maven-plugin</artifactId></project>');
  const r = init(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(read(dir).slots.format.command, 'node "$PLEACH_BINDINGS/java/spring-javaformat-check.js" .pleach/reports/format.json');
});
