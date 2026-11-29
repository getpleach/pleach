'use strict';
// pleach init for npm (React/TypeScript) projects: fills a slot when the project already has its tool.
const fs = require('node:fs');
const path = require('node:path');

const detect = (dir) => fs.existsSync(path.join(dir, 'package.json'));

function slots(dir) {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const has = (name) => name in deps;
  const exists = (f) => fs.existsSync(path.join(dir, f));
  const tsc = has('typescript') && exists('tsconfig.json') ? ' && (node_modules/.bin/tsc || exit 1)' : '';
  const vitest = (target, slot) => ({
    slot: {
      status: 'native',
      command: `node_modules/.bin/vitest run ${target} --reporter=default --reporter=junit --outputFile.junit=.pleach/reports/${slot}.xml`,
      report: { format: 'junit-xml' },
    },
  });
  return {
    format: has('prettier')
      ? { slot: { status: 'native', command: 'node "$PLEACH_BINDINGS/react/prettier-check.js" .pleach/reports/format.json', report: { format: 'json' } } }
      : { hint: 'add prettier to devDependencies' },
    'static-analysis': has('eslint')
      ? { slot: { status: 'native', command: `node "$PLEACH_BINDINGS/react/eslint-sarif.js" .pleach/reports/static-analysis.sarif${tsc}`, report: { format: 'sarif' } } }
      : { hint: 'add eslint (and typescript with tsconfig.json) to devDependencies' },
    'architecture-rules':
      has('dependency-cruiser') && has('vitest') && exists('arch')
        ? vitest('arch', 'architecture-rules')
        : { hint: 'add dependency-cruiser and vitest, and a dependency-cruiser test in arch/' },
    'unit-tests': has('vitest') && exists('src') ? vitest('src', 'unit-tests') : { hint: 'add vitest, with tests under src/' },
  };
}

module.exports = { detect, slots };
