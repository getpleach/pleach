#!/usr/bin/env node
'use strict';
// format slot for Prettier: writes the JSON report {"unformatted": [paths]}.
// Usage (from the project root): node prettier-check.js <reportPath> [--changed]
// --changed checks only the files in $PLEACH_CHANGED_FILES (verify --changed-only).
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');

const { changedFiles } = require('../changed-files');

const report = process.argv[2];
const files = process.argv[3] === '--changed' ? ['--ignore-unknown', ...changedFiles()] : ['.'];
const run = spawnSync('node_modules/.bin/prettier', ['--list-different', ...files], { encoding: 'utf8' });
process.stderr.write(run.stderr ?? '');
// Prettier: 0 all formatted, 1 some files differ, 2 error.
const code = run.status === 0 || run.status === 1 ? run.status : 2;
const unformatted = (run.stdout ?? '').split('\n').filter(Boolean);
if (code !== 2) fs.writeFileSync(report, JSON.stringify({ unformatted }, null, 2) + '\n');
process.exit(code);
