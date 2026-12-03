#!/usr/bin/env node
'use strict';
// Test slots for Maven + Surefire: runs `mvn test` and copies the JUnit XML reports into the slot's
// own report directory, so one test slot never empties another's (#50). Surefire has no command-line
// property for its reports directory. Usage: node surefire-report.js <reportDir> [<-Dtest filter>]
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SUREFIRE = path.join('target', 'surefire-reports');

function copyReports(from, to) {
  fs.mkdirSync(to, { recursive: true });
  const reports = fs.existsSync(from) ? fs.readdirSync(from).filter((f) => /^TEST-.*\.xml$/.test(f)) : [];
  for (const f of reports) fs.copyFileSync(path.join(from, f), path.join(to, f));
  return reports.length;
}

function main() {
  const [reportDir, test] = process.argv.slice(2);
  if (!reportDir) {
    console.error('usage: surefire-report.js <reportDir> [<-Dtest filter>]');
    process.exit(2);
  }
  fs.rmSync(SUREFIRE, { recursive: true, force: true }); // reports from an earlier run must not count
  // Log level warn, not -q, which hides the warnings -Werror fails on.
  const run = spawnSync('mvn', ['-B', '-Dorg.slf4j.simpleLogger.defaultLogLevel=warn', 'test', ...(test ? [`-Dtest=${test}`] : [])], { stdio: ['ignore', 2, 2] });
  // A build error writes no report; verify then reports the slot as an error.
  copyReports(SUREFIRE, reportDir);
  process.exit(run.status ?? 2);
}

module.exports = { copyReports };
if (require.main === module) main();
