'use strict';
// pleach init for Maven projects: fills a slot when the project already has its tool configured.
const fs = require('node:fs');
const path = require('node:path');

const detect = (dir) => fs.existsSync(path.join(dir, 'pom.xml'));

function testClasses(dir) {
  const root = path.join(dir, 'src', 'test', 'java');
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { recursive: true })
    .filter((f) => f.endsWith('Test.java'))
    .sort()
    .map((f) => {
      const text = fs.readFileSync(path.join(root, f), 'utf8');
      const name = path.basename(f, '.java');
      return { name, text };
    });
}

// Each test slot gets its own report directory: verify empties it before the slot runs, so a
// shared one (target/surefire-reports/) would lose the first slot's reports to the second (#50).
const testSlot = (slot, test) => ({
  slot: {
    status: 'native',
    command: `node "$PLEACH_BINDINGS/java/surefire-report.js" .pleach/reports/${slot}/${test ? ` ${test}` : ''}`,
    report: { format: 'junit-xml', path: `.pleach/reports/${slot}/` },
  },
});

function slots(dir) {
  const pom = fs.readFileSync(path.join(dir, 'pom.xml'), 'utf8');
  const has = (id) => pom.includes(`<artifactId>${id}</artifactId>`);
  const classes = testClasses(dir);
  const arch = classes.filter((c) => c.text.includes('com.tngtech.archunit'));
  // Cucumber scenarios run through a JUnit Platform suite class that includes the cucumber engine.
  const specs = classes.filter((c) => /@IncludeEngines\(\s*(\{\s*)?"cucumber"/.test(c.text));
  const apart = [...arch, ...specs];
  // Error Prone reaches into javac internals: without these JVM flags Maven fails with "An unknown compilation problem occurred".
  const jvmConfig = path.join(dir, '.mvn', 'jvm.config');
  const errorProneHint =
    pom.includes('error_prone_core') && !(fs.existsSync(jvmConfig) && fs.readFileSync(jvmConfig, 'utf8').includes('--add-exports'))
      ? 'Error Prone needs .mvn/jvm.config with the --add-exports/--add-opens lines (copy it from examples/java)'
      : undefined;
  // PMD (size and complexity) joins Checkstyle in static-analysis; both write SARIF into one report directory.
  const pmd = has('maven-pmd-plugin');
  const pmdHint = !pmd
    ? undefined
    : !pom.includes('net.sourceforge.pmd.renderers.SarifRenderer')
      ? 'PMD needs <format>net.sourceforge.pmd.renderers.SarifRenderer</format> (plain "sarif" is not found)'
      : has('pmd-java') && !has('pmd-core')
        ? 'override pmd-core with the same version as pmd-java (otherwise NoSuchMethodError)'
        : undefined;
  // Duplicated code: CPD has no SARIF renderer, so cpd-report.js runs it (execution "cpd") and converts its XML.
  const cpd = pmd && pom.includes('<id>cpd</id>') ? ' && node "$PLEACH_BINDINGS/java/cpd-report.js" .pleach/reports/static-analysis/' : '';
  // Log level warn, not -q: -q hides the warnings, and with -Werror they are the reason of the failure.
  const mvn = 'mvn -B -Dorg.slf4j.simpleLogger.defaultLogLevel=warn';
  const staticAnalysis = pmd
    ? { status: 'native', command: `${mvn} checkstyle:check compile pmd:check${cpd}`, report: { format: 'sarif', path: '.pleach/reports/static-analysis/' } }
    : { status: 'native', command: `${mvn} checkstyle:check compile`, report: { format: 'sarif' } };
  const staticHints = [errorProneHint, pmdHint].filter(Boolean).join('; ') || undefined;
  return {
    format: has('spotless-maven-plugin')
      ? { slot: { status: 'native', command: 'node "$PLEACH_BINDINGS/java/spotless-check.js" .pleach/reports/format.json', report: { format: 'json' } } }
      : has('spring-javaformat-maven-plugin')
        ? { slot: { status: 'native', command: 'node "$PLEACH_BINDINGS/java/spring-javaformat-check.js" .pleach/reports/format.json', report: { format: 'json' } } }
        : { hint: 'add spotless-maven-plugin (or spring-javaformat-maven-plugin) to pom.xml' },
    'static-analysis':
      has('maven-checkstyle-plugin') && /<outputFileFormat>\s*sarif\s*</.test(pom)
        ? { slot: staticAnalysis, hint: staticHints }
        : { hint: 'add maven-checkstyle-plugin with SARIF output to .pleach/reports/static-analysis.sarif (Error Prone with -Werror, PMD for size and complexity, and CPD for duplicated code are recommended; see examples/java)' },
    // ArchUnit tests are found by import; init lists the ones it sees; add later ones to -Dtest by hand.
    'architecture-rules':
      has('archunit-junit5') && arch.length
        ? testSlot('architecture-rules', arch.map((c) => c.name).join(','))
        : { hint: 'add archunit-junit5 and an ArchUnit test' },
    // Everything that is not an architecture test, including test classes added later.
    'unit-tests':
      classes.length > apart.length
        ? testSlot('unit-tests', apart.length ? `'${apart.map((c) => `!${c.name}`).join(',')}'` : '')
        : { hint: 'add a unit test class (src/test/java/**/*Test.java)' },
    // Optional: the Gherkin scenarios a human wrote or approved (docs/design.md §8); once filled, they must pass.
    ...(has('cucumber-junit-platform-engine') && {
      'executable-spec': specs.length
        ? { slot: { status: 'native', required: true, ...testSlot('executable-spec', specs.map((c) => c.name).join(',')).slot } }
        : { hint: 'add a *Test class with @Suite and @IncludeEngines("cucumber") that selects the features (see examples/java)' },
    }),
    // Optional, slow: only with PIT in the pom, and only when asked for (verify --slot mutation).
    ...(has('pitest-maven') && {
      mutation: {
        slot: {
          status: 'native',
          required: true,
          run: 'on-demand',
          command: 'node "$PLEACH_BINDINGS/java/pit-report.js" .pleach/reports/mutation.json',
          report: { format: 'json' },
        },
        hint:
          /<param>\s*XML\s*<\/param>/.test(pom) && /<timestampedReports>\s*false\s*</.test(pom)
            ? undefined
            : 'PIT needs <outputFormats><param>XML</param></outputFormats> and <timestampedReports>false</timestampedReports>',
      },
    }),
  };
}

// The stricter checks of docs/principles.md, for pleach init --new: each one present or not, and what to add.
function strict(dir) {
  const pom = fs.readFileSync(path.join(dir, 'pom.xml'), 'utf8');
  const has = (id) => pom.includes(`<artifactId>${id}</artifactId>`);
  return [
    { check: 'size and complexity limits', present: has('maven-pmd-plugin'), add: 'maven-pmd-plugin with a ruleset of size and complexity limits (examples/java/pmd.xml)' },
    { check: 'duplicated code', present: pom.includes('<id>cpd</id>'), add: 'a maven-pmd-plugin execution "cpd" with <format>xml</format> (examples/java/pom.xml)' },
    { check: 'mutation testing', present: has('pitest-maven'), add: 'pitest-maven with a mutationThreshold (examples/java/pom.xml)' },
    { check: 'coverage minimums', present: has('jacoco-maven-plugin'), add: 'jacoco-maven-plugin with a check rule, run after the unit tests' },
  ];
}

module.exports = { detect, slots, strict };
