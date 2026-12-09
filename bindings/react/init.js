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
  // Duplicated code in the whole project, test files left out as in the Java binding's CPD; jscpd keeps to .gitignore.
  // Scanning '.' keeps the SARIF paths relative to the project.
  const jscpd = has('jscpd')
    ? ' && node_modules/.bin/jscpd --reporters sarif --output .pleach/reports/static-analysis --report-name jscpd --exit-code 1 --format javascript,typescript,jsx,tsx --ignore "**/*.test.*,**/*.spec.*" .'
    : '';
  const eslint = 'node "$PLEACH_BINDINGS/react/eslint-sarif.js" .pleach/reports/static-analysis/eslint.sarif';
  const vitest = (target, slot) => ({
    slot: {
      status: 'native',
      command: `node_modules/.bin/vitest run ${target} --reporter=default --reporter=junit --outputFile.junit=.pleach/reports/${slot}.xml`,
      report: { format: 'junit-xml' },
    },
  });
  // Stryker's JSON report location, from stryker.config.json when there is one (other config formats: the default).
  let stryker = {};
  try {
    stryker = JSON.parse(fs.readFileSync(path.join(dir, 'stryker.config.json'), 'utf8'));
  } catch {
    // no stryker.config.json, or not JSON: use Stryker's defaults
  }
  const strykerJson = stryker.jsonReporter?.fileName ?? 'reports/mutation/mutation.json';
  return {
    format: has('prettier')
      ? {
          slot: {
            status: 'native',
            command: 'node "$PLEACH_BINDINGS/react/prettier-check.js" .pleach/reports/format.json',
            changedOnly: 'node "$PLEACH_BINDINGS/react/prettier-check.js" .pleach/reports/format.json --changed',
            report: { format: 'json' },
          },
        }
      : { hint: 'add prettier to devDependencies' },
    'static-analysis': has('eslint')
      ? {
          slot: {
            status: 'native',
            command: `${eslint}${tsc}${jscpd}`,
            // tsc and jscpd still check the whole project: a change can break types, or copy code, elsewhere.
            changedOnly: `${eslint} --changed${tsc}${jscpd}`,
            report: { format: 'sarif', path: '.pleach/reports/static-analysis/' },
          },
          hint: jscpd ? undefined : 'add jscpd to devDependencies for duplicated code',
        }
      : { hint: 'add eslint (and typescript with tsconfig.json), and jscpd, to devDependencies' },
    'architecture-rules':
      has('dependency-cruiser') && has('vitest') && exists('arch')
        ? vitest('arch', 'architecture-rules')
        : { hint: 'add dependency-cruiser and vitest, and a dependency-cruiser test in arch/' },
    'unit-tests': has('vitest') && exists('src') ? vitest('src', 'unit-tests') : { hint: 'add vitest, with tests under src/' },
    // Optional: the Gherkin scenarios a human wrote or approved (docs/design.md §8); once filled, they must pass.
    ...(has('@cucumber/cucumber') && {
      'executable-spec': exists('features')
        ? {
            slot: {
              status: 'native',
              required: true,
              command: 'node_modules/.bin/cucumber-js --format progress --format junit:.pleach/reports/executable-spec.xml',
              report: { format: 'junit-xml' },
            },
          }
        : { hint: 'add .feature files under features/, with their step definitions (see examples/react)' },
    }),
    // Optional, slow: only with Stryker installed, and only when asked for (verify --slot mutation).
    ...(has('@stryker-mutator/core') && {
      mutation: {
        slot: {
          status: 'native',
          required: true,
          run: 'on-demand',
          command: `node "$PLEACH_BINDINGS/react/stryker-report.js" ${strykerJson} .pleach/reports/mutation.json`,
          report: { format: 'json' },
        },
        hint:
          (stryker.reporters ?? []).includes('json') && stryker.thresholds?.break != null
            ? undefined
            : 'Stryker needs "json" in reporters and a thresholds.break in stryker.config.json',
      },
    }),
  };
}

// The stricter checks of docs/principles.md, for pleach init --new: each one present or not, and what to add.
function strict(dir) {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const has = (name) => name in deps;
  const eslintConfig = ['js', 'mjs', 'cjs', 'ts'].map((ext) => path.join(dir, `eslint.config.${ext}`)).find((f) => fs.existsSync(f));
  return [
    {
      check: 'size and complexity limits',
      present: Boolean(eslintConfig) && fs.readFileSync(eslintConfig, 'utf8').includes('complexity'),
      add: 'the ESLint rules complexity, max-depth, max-lines and max-lines-per-function (examples/react/eslint.config.js)',
    },
    { check: 'duplicated code', present: has('jscpd'), add: 'jscpd to devDependencies' },
    { check: 'mutation testing', present: has('@stryker-mutator/core'), add: 'Stryker with thresholds.break (examples/react/stryker.config.json)' },
    {
      check: 'coverage minimums',
      present: has('@vitest/coverage-v8') || has('@vitest/coverage-istanbul'),
      add: '@vitest/coverage-v8 with coverage thresholds in the Vitest config',
    },
  ];
}

module.exports = { detect, slots, strict };
