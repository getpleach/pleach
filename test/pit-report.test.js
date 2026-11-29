'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { parse } = require('../bindings/java/pit-report');

// Same shape as PIT 1.30's mutations.xml (root <mutations>, single-quoted attributes, escaped names).
const mutation = (status, line, method = 'grams') =>
  `<mutation detected='${status === 'KILLED'}' status='${status}' numberOfTestsRun='1'><sourceFile>Portion.java</sourceFile>` +
  `<mutatedClass>app.quanto.domain.Portion</mutatedClass><mutatedMethod>${method}</mutatedMethod><methodDescription>(DD)V</methodDescription>` +
  `<lineNumber>${line}</lineNumber><mutator>org.pitest.mutationtest.engine.gregor.mutators.ConditionalsBoundaryMutator</mutator>` +
  `<indexes><index>10</index></indexes><blocks><block>1</block></blocks><killingTest/><description>changed conditional boundary</description></mutation>`;

test('pit-report: score, counts by status, and the mutants no test catches', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<mutations partial="true">\n${[
    mutation('KILLED', 6),
    mutation('KILLED', 7),
    mutation('TIMED_OUT', 8),
    mutation('SURVIVED', 9, '&lt;init&gt;'),
    mutation('NO_COVERAGE', 12),
    mutation('NON_VIABLE', 13),
  ].join('\n')}\n</mutations>\n`;
  const r = parse(xml);
  assert.strictEqual(r.total, 5, 'non-viable mutants are not counted');
  assert.strictEqual(r.score, 60);
  assert.deepStrictEqual(r.byStatus, { KILLED: 2, TIMED_OUT: 1, SURVIVED: 1, NO_COVERAGE: 1, NON_VIABLE: 1 });
  assert.deepStrictEqual(r.alive, [
    { status: 'SURVIVED', file: 'Portion.java', class: 'app.quanto.domain.Portion', method: '<init>', line: 9, mutator: 'ConditionalsBoundaryMutator', description: 'changed conditional boundary' },
    { status: 'NO_COVERAGE', file: 'Portion.java', class: 'app.quanto.domain.Portion', method: 'grams', line: 12, mutator: 'ConditionalsBoundaryMutator', description: 'changed conditional boundary' },
  ]);
});

test('pit-report: no mutants is a full score', () => {
  assert.deepStrictEqual(parse('<mutations/>'), { score: 100, total: 0, byStatus: {}, alive: [] });
});
