#!/usr/bin/env node
'use strict';
// Stop hook for Claude Code and goose: runs verify when the agent is about to stop.
// Usage (written by pleach install): pleach stop-hook <pleach.json> (also as claude-stop-hook)
// Runs verify --changed-only: a turn that changed nothing since HEAD stops at once.
// Exit 0 lets the agent stop; exit 2 sends stderr to the agent and makes it continue.
// Both agents end the turn anyway after a number of consecutive blocks (Claude Code: 8; goose:
// GOOSE_STOP_HOOK_BLOCK_CAP), so a failure the agent cannot fix does not loop forever.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const verify = path.join(__dirname, '..', '..', 'core', 'verify.js');
const config = process.argv[2];
const run = spawnSync(process.execPath, [verify, '--config', config, '--changed-only'], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
  env: { ...process.env, PLEACH_TRIGGER: 'agent' }, // recorded in run.json and history.jsonl
});
if (run.status === 0) process.exit(0);

// Suggest the command the hooks themselves run: in a pinned project there is no `pleach` on PATH (#55).
let pin;
try {
  pin = JSON.parse(fs.readFileSync(config, 'utf8')).pleach;
} catch {
  // Unreadable config: verify reports it below.
}
const pleach = pin ? `npx --yes @getpleach/cli@${pin}` : `node "${path.join(__dirname, '..', '..', 'bin', 'pleach.js')}"`;

const tail = (text, n) => (text ?? '').trimEnd().split('\n').slice(-n).join('\n');
const summary = (run.stdout ?? '').trim();
// Only the output of the slots that did not pass: the last lines of it all may belong to one that did.
function failedOutput() {
  const bad = [...summary.matchAll(/^([^\s:]+) +(?:fail|error)\b/gm)].map((m) => m[1]); // not the last line, `verify: fail`
  const [, ...parts] = (run.stderr ?? '').split(/^verify: running slot '(.+)'\n/m); // name, output, name, output...
  return bad.map((name) => `--- ${name}\n${tail(parts[parts.indexOf(name) + 1], 30)}`).join('\n\n');
}
// Code that does not compile leaves the test slots without a report: verify exits 2, with other slots failed (#78).
// A required slot that failed is the agent's to fix, whatever else went wrong. The summary is this run's: a config error prints none.
const requiredFailed = /^\S+ +fail\b(?!.* optional)/m.test(summary);
if (run.status === 1 || requiredFailed) {
  console.error(`pleach verify failed. Fix the failing slots before finishing.\n\n${summary}\n\nLast output of each:\n${failedOutput()}\n\nReports and run.json are in the project's reports dir (default .pleach/reports). Rerun one slot with: ${pleach} verify --config ${config} --slot <name> (checks it whole)`);
  process.exit(2);
}
// Only a misconfiguration or crash (e.g. Docker not running): usually not something the agent can fix, so do not block.
console.error(`pleach verify could not run (exit ${run.status}): ${tail(run.stderr, 20)}`);
process.exit(1);
