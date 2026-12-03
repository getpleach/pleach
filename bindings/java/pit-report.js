#!/usr/bin/env node
'use strict';
// mutation slot for Maven + PIT: runs mutationCoverage and writes the slot's JSON report
// (bindings/mutation-report.js), with class and method on each mutant.
// Usage: node pit-report.js <reportPath>. PIT's mutationThreshold in the pom decides pass/fail.
// Needs <outputFormats>XML</outputFormats> and <timestampedReports>false</timestampedReports>.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { summarize } = require('../mutation-report');

const MUTATIONS = path.join('target', 'pit-reports', 'mutations.xml');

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
  return summarize(mutants);
}

function main() {
  const report = process.argv[2];
  fs.rmSync(MUTATIONS, { force: true }); // a stale report must not pass for this run's
  // Log level warn, not -q, which hides the warnings -Werror fails on.
  const run = spawnSync('mvn', ['-B', '-Dorg.slf4j.simpleLogger.defaultLogLevel=warn', 'test-compile', 'org.pitest:pitest-maven:mutationCoverage'], { stdio: ['ignore', 2, 2] });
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
