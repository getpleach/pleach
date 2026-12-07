#!/usr/bin/env node
'use strict';
// static-analysis slot for ESLint: converts ESLint's JSON output to a minimal SARIF 2.1.0 report,
// so no SARIF formatter dependency is needed. Usage (from the project root): node eslint-sarif.js <reportPath> [--changed]
// --changed lints only the files in $PLEACH_CHANGED_FILES (verify --changed-only).
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { changedFiles } = require('../changed-files');

const report = process.argv[2];
const files = process.argv[3] === '--changed' ? ['--no-warn-ignored', ...changedFiles()] : ['.'];
const run = spawnSync('node_modules/.bin/eslint', ['--format', 'json', ...files], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
process.stderr.write(run.stderr ?? '');
// ESLint: 0 no errors, 1 lint errors, 2 config or crash (stdout is then not JSON). It also exits 2
// when eslint-suppressions.json (the baseline) lists violations that are fixed: the baseline must
// shrink, so that is a failure to fix, not a misconfiguration.
const unpruned = run.status === 2 && /suppressions left that do not occur anymore/.test(run.stderr ?? '');
if (run.status !== 0 && run.status !== 1 && !unpruned) process.exit(2);

const results = JSON.parse(run.stdout).flatMap((file) =>
  file.messages.map((m) => ({
    ruleId: m.ruleId ?? 'eslint',
    level: m.severity === 2 ? 'error' : 'warning',
    message: { text: m.message },
    locations: [{
      physicalLocation: {
        artifactLocation: { uri: path.relative(process.cwd(), file.filePath) },
        region: { startLine: m.line ?? 1, startColumn: m.column ?? 1 },
      },
    }],
  })),
);
if (unpruned) {
  results.push({
    ruleId: 'eslint-suppressions',
    level: 'error',
    message: { text: 'the suppressions file lists violations that are fixed: remove them with eslint --prune-suppressions' },
    locations: [{ physicalLocation: { artifactLocation: { uri: 'eslint-suppressions.json' }, region: { startLine: 1, startColumn: 1 } } }],
  });
}
for (const r of results) console.error(`${r.locations[0].physicalLocation.artifactLocation.uri}:${r.locations[0].physicalLocation.region.startLine} ${r.level} ${r.message.text} (${r.ruleId})`);
const sarif = { version: '2.1.0', $schema: 'https://json.schemastore.org/sarif-2.1.0.json', runs: [{ tool: { driver: { name: 'ESLint' } }, results }] };
fs.mkdirSync(path.dirname(report), { recursive: true }); // verify removes a report directory before the run
fs.writeFileSync(report, JSON.stringify(sarif, null, 2) + '\n');
process.exit(unpruned ? 1 : run.status);
