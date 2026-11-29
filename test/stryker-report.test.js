'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { parse } = require('../bindings/react/stryker-report');

// Same shape as Stryker 10's JSON reporter (mutation-testing-report-schema).
const mutant = (status, line, mutatorName = 'ConditionalExpression', replacement = 'false') => ({
  id: String(line),
  mutatorName,
  replacement,
  status,
  location: { start: { line, column: 7 }, end: { line, column: 21 } },
});

test('stryker-report: Stryker statuses in PIT names, same report as the Java binding', () => {
  const r = parse({
    schemaVersion: '1',
    files: {
      'src/domain/greeting.ts': { language: 'typescript', source: '', mutants: [mutant('Killed', 3), mutant('Timeout', 4), mutant('Survived', 6), mutant('CompileError', 7)] },
      'src/app/Greeter.tsx': { language: 'tsx', source: '', mutants: [mutant('NoCoverage', 2, 'StringLiteral', '""'), mutant('Ignored', 9)] },
    },
  });
  assert.strictEqual(r.total, 4, 'compile errors and ignored mutants are not counted');
  assert.strictEqual(r.score, 50);
  assert.deepStrictEqual(r.byStatus, { KILLED: 1, TIMED_OUT: 1, SURVIVED: 1, NON_VIABLE: 1, NO_COVERAGE: 1, IGNORED: 1 });
  assert.deepStrictEqual(r.alive, [
    { status: 'SURVIVED', file: 'src/domain/greeting.ts', line: 6, mutator: 'ConditionalExpression', description: 'replaced with false' },
    { status: 'NO_COVERAGE', file: 'src/app/Greeter.tsx', line: 2, mutator: 'StringLiteral', description: 'replaced with ""' },
  ]);
});
