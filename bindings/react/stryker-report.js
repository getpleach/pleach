#!/usr/bin/env node
'use strict';
// mutation slot for npm + Stryker: runs `stryker run` and writes the slot's JSON report
// (bindings/mutation-report.js). Usage: node stryker-report.js <strykerJson> <reportPath>
// <strykerJson> is Stryker's jsonReporter.fileName. Stryker's thresholds.break decides pass/fail.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { summarize } = require('../mutation-report');

// Stryker's statuses (mutation-testing-report-schema) in PIT's names, so both bindings report alike.
const STATUS = {
  Killed: 'KILLED',
  Survived: 'SURVIVED',
  NoCoverage: 'NO_COVERAGE',
  Timeout: 'TIMED_OUT',
  RuntimeError: 'RUN_ERROR',
  CompileError: 'NON_VIABLE',
  Ignored: 'IGNORED',
};

function parse(report) {
  const mutants = Object.entries(report.files ?? {}).flatMap(([file, { mutants }]) =>
    mutants.map((m) => ({
      status: STATUS[m.status] ?? m.status,
      file,
      line: m.location.start.line,
      mutator: m.mutatorName,
      description: m.replacement === undefined ? m.mutatorName : `replaced with ${m.replacement}`,
    })),
  );
  return summarize(mutants);
}

function main() {
  const [strykerJson, report] = process.argv.slice(2);
  if (!strykerJson || !report) {
    console.error('usage: stryker-report.js <strykerJson> <reportPath>');
    process.exit(2);
  }
  fs.rmSync(strykerJson, { force: true }); // a stale report must not pass for this run's
  const run = spawnSync(path.join('node_modules', '.bin', 'stryker'), ['run'], { stdio: ['ignore', 2, 2] });
  // Stryker exits 1 both below thresholds.break and on an error; only the first writes the JSON report.
  if (!fs.existsSync(strykerJson)) {
    console.error(`stryker-report: Stryker wrote no ${strykerJson} (an error, or no "json" reporter / another jsonReporter.fileName)`);
    process.exit(2);
  }
  fs.writeFileSync(report, JSON.stringify(parse(JSON.parse(fs.readFileSync(strykerJson, 'utf8'))), null, 2) + '\n');
  process.exit(run.status === 0 ? 0 : 1);
}

module.exports = { parse };
if (require.main === module) main();
