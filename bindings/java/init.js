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
      const pkg = text.match(/^package\s+([\w.]+)\s*;/m)?.[1];
      const name = path.basename(f, '.java');
      return { name, fqn: pkg ? `${pkg}.${name}` : name, text };
    });
}

// shortcut: one report per slot, so a slot is filled only when exactly one test class matches (#24).
function testSlot(classes, what) {
  if (classes.length !== 1) {
    return { hint: classes.length ? `${classes.length} ${what} classes; verify reads one report per slot for now (#24)` : `add a ${what} class (src/test/java/**/*Test.java)` };
  }
  const [c] = classes;
  return {
    slot: {
      status: 'native',
      command: `mvn -q -B test -Dtest=${c.name}`,
      report: { format: 'junit-xml', path: `target/surefire-reports/TEST-${c.fqn}.xml` },
    },
  };
}

function slots(dir) {
  const pom = fs.readFileSync(path.join(dir, 'pom.xml'), 'utf8');
  const has = (id) => pom.includes(`<artifactId>${id}</artifactId>`);
  const classes = testClasses(dir);
  const arch = classes.filter((c) => c.text.includes('com.tngtech.archunit'));
  return {
    format: has('spotless-maven-plugin')
      ? { slot: { status: 'native', command: 'node "$PLEACH_BINDINGS/java/spotless-check.js" .pleach/reports/format.json', report: { format: 'json' } } }
      : { hint: 'add spotless-maven-plugin to pom.xml' },
    'static-analysis':
      has('maven-checkstyle-plugin') && /<outputFileFormat>\s*sarif\s*</.test(pom)
        ? { slot: { status: 'native', command: 'mvn -q -B checkstyle:check compile', report: { format: 'sarif' } } }
        : { hint: 'add maven-checkstyle-plugin with SARIF output to .pleach/reports/static-analysis.sarif (Error Prone with -Werror is recommended)' },
    'architecture-rules': has('archunit-junit5') ? testSlot(arch, 'ArchUnit test') : { hint: 'add archunit-junit5 and an ArchUnit test' },
    'unit-tests': testSlot(classes.filter((c) => !arch.includes(c)), 'unit test'),
  };
}

module.exports = { detect, slots };
