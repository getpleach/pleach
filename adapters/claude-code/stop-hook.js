#!/usr/bin/env node
'use strict';
// Claude Code Stop hook: runs verify when Claude is about to stop.
// Usage (written by pleach install): pleach claude-stop-hook <pleach.json>
// Runs verify --changed-only: a turn that changed nothing since HEAD stops at once.
// Exit 0 lets Claude stop; exit 2 sends stderr to Claude and makes it continue.
// Claude Code ends the turn anyway after 8 consecutive blocks, so a failure Claude cannot fix does not loop forever.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const verify = path.join(__dirname, '..', '..', 'core', 'verify.js');
const config = process.argv[2];
const run = spawnSync(process.execPath, [verify, '--config', config, '--changed-only'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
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
if (run.status === 1) {
  console.error(`pleach verify failed. Fix the failing slots before finishing.\n\n${summary}\n\nLast tool output:\n${tail(run.stderr, 60)}\n\nReports and run.json are in the project's reports dir (default .pleach/reports). Rerun one slot with: ${pleach} verify --config ${config} --slot <name> (checks it whole)`);
  process.exit(2);
}
// Misconfiguration or crash (e.g. Docker not running): usually not something Claude can fix, so do not block.
console.error(`pleach verify could not run (exit ${run.status}): ${tail(run.stderr, 20)}`);
process.exit(1);
