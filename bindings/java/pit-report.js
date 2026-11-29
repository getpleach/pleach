#!/usr/bin/env node
'use strict';
// mutation slot for Maven + PIT: runs mutationCoverage and writes the JSON report
// {"score", "total", "byStatus", "alive": [{status, file, class, method, line, mutator, description}]}.
// Usage: node pit-report.js <reportPath>. PIT's mutationThreshold in the pom decides pass/fail.
// Needs <outputFormats>XML</outputFormats> and <timestampedReports>false</timestampedReports>.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const MUTATIONS = path.join('target', 'pit-reports', 'mutations.xml');
// Mutants a test run noticed; SURVIVED and NO_COVERAGE are the ones no test catches.
const DETECTED = ['KILLED', 'TIMED_OUT', 'MEMORY_ERROR', 'RUN_ERROR'];

const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

// shortcut: regex over PIT's flat mutations.xml, not an XML parser (no dependencies); fine for PIT's own output.
function parse(xml) {
  const mutants = [...xml.matchAll(/<mutation\b([^>]*)>([\s\S]*?)<\/mutation>/g)].map(([, attrs, body]) => {
    const field = (name) => {
      const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(body);
      return m ? unescape(m[1].trim()) : undefined;
    };
    return {
      status: /status=['"]([A-Z_]+)['"]/.exec(attrs)?.[1] ?? 'UNKNOWN',
      file: field('sourceFile'),
      class: field('mutatedClass'),
      method: field('mutatedMethod'),
      line: Number(field('lineNumber')),
      mutator: field('mutator')?.split('.').pop(),
      description: field('description'),
    };
  });
  // NON_VIABLE mutants never ran (they do not compile or load), so they count neither way.
  const counted = mutants.filter((m) => m.status !== 'NON_VIABLE');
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

function main() {
  const report = process.argv[2];
  fs.rmSync(MUTATIONS, { force: true }); // a stale report must not pass for this run's
  const run = spawnSync('mvn', ['-q', '-B', 'test-compile', 'org.pitest:pitest-maven:mutationCoverage'], { stdio: ['ignore', 2, 2] });
  // PIT exits 1 both below the threshold and on a build error; only the first writes mutations.xml.
  if (!fs.existsSync(MUTATIONS)) {
    console.error(`pit-report: PIT wrote no ${MUTATIONS} (build error, or outputFormats without XML / timestampedReports not false)`);
    process.exit(2);
  }
  const result = parse(fs.readFileSync(MUTATIONS, 'utf8'));
  fs.writeFileSync(report, JSON.stringify(result, null, 2) + '\n');
  process.exit(run.status === 0 ? 0 : 1);
}

module.exports = { parse };
if (require.main === module) main();
