'use strict';
// The mutation slot's JSON report, the same for every binding:
// {"score", "total", "byStatus", "alive": [{status, file, line, mutator, description, ...}]}.
// Statuses use PIT's names; other tools map onto them (see core/slots.md).

// Mutants a test run noticed; SURVIVED and NO_COVERAGE are the ones no test catches.
const DETECTED = ['KILLED', 'TIMED_OUT', 'MEMORY_ERROR', 'RUN_ERROR'];
// Mutants that never ran (they do not compile, or the tool skipped them) count neither way.
const UNCOUNTED = ['NON_VIABLE', 'IGNORED'];

function summarize(mutants) {
  const counted = mutants.filter((m) => !UNCOUNTED.includes(m.status));
  const detected = counted.filter((m) => DETECTED.includes(m.status)).length;
  const byStatus = {};
  for (const m of mutants) byStatus[m.status] = (byStatus[m.status] ?? 0) + 1;
  return {
    score: counted.length ? Math.round((100 * detected) / counted.length) : 100,
    total: counted.length,
    byStatus,
    alive: mutants.filter((m) => m.status === 'SURVIVED' || m.status === 'NO_COVERAGE'),
  };
}

module.exports = { summarize };
