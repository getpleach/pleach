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
            command: `node "$PLEACH_BINDINGS/react/eslint-sarif.js" .pleach/reports/static-analysis.sarif${tsc}`,
            // tsc still checks the whole project: a change can break types elsewhere.
            changedOnly: `node "$PLEACH_BINDINGS/react/eslint-sarif.js" .pleach/reports/static-analysis.sarif --changed${tsc}`,
            report: { format: 'sarif' },
          },
        }
      : { hint: 'add eslint (and typescript with tsconfig.json) to devDependencies' },
    'architecture-rules':
      has('dependency-cruiser') && has('vitest') && exists('arch')
        ? vitest('arch', 'architecture-rules')
        : { hint: 'add dependency-cruiser and vitest, and a dependency-cruiser test in arch/' },
    'unit-tests': has('vitest') && exists('src') ? vitest('src', 'unit-tests') : { hint: 'add vitest, with tests under src/' },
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

module.exports = { detect, slots };
