#!/usr/bin/env node
'use strict';
// format slot for Maven + Spotless: runs spotless:check and writes the JSON report
// {"unformatted": [paths]}. Usage: node spotless-check.js <reportPath>
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');

const report = process.argv[2];
const run = spawnSync('mvn', ['-B', 'spotless:check'], { encoding: 'utf8' });
const output = (run.stdout ?? '') + (run.stderr ?? '');
process.stderr.write(output);
// File lines are indented 4 spaces (plus the separator) after "[ERROR]"; diff lines below them 8.
// A long diff is cut with a line indented like a file: "... (52 more lines that didn't fit)".
const unformatted = [...output.matchAll(/^\[ERROR\] {5}(?!\.\.\. \()(\S.*)$/gm)].map((m) => m[1].trim());
// shortcut: Spotless exits 1 for violations and for build errors alike; a failure with no files listed is reported as misconfiguration.
const code = run.status === 0 ? 0 : unformatted.length ? 1 : 2;
if (code !== 2) fs.writeFileSync(report, JSON.stringify({ unformatted }, null, 2) + '\n');
process.exit(code);
