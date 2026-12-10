#!/usr/bin/env node
'use strict';
// format slot for Maven + Spring Java Format: runs spring-javaformat:validate and writes the JSON report
// {"unformatted": [paths]}. Usage: node spring-javaformat-check.js <reportPath>
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const report = process.argv[2];
const run = spawnSync('mvn', ['-B', 'spring-javaformat:validate'], { encoding: 'utf8' });
const output = (run.stdout ?? '') + (run.stderr ?? '');
process.stderr.write(output);
// The plugin lists every file as "[ERROR]  * <absolute path>"; the report keeps them relative, as Spotless prints them.
const unformatted = [...output.matchAll(/^\[ERROR\] {2}\* (\S.*)$/gm)].map((m) => path.relative(process.cwd(), m[1].trim()));
// shortcut: the plugin exits 1 for violations and for build errors alike; a failure with no files listed is reported as misconfiguration.
const code = run.status === 0 ? 0 : unformatted.length ? 1 : 2;
if (code !== 2) fs.writeFileSync(report, JSON.stringify({ unformatted }, null, 2) + '\n');
process.exit(code);
