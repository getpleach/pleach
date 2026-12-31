#!/usr/bin/env node
'use strict';
// Stop hook for Claude Code, goose and Antigravity: runs verify when the agent is about to stop.
// Usage (written by pleach install): pleach stop-hook [--format antigravity] <pleach.json> (also as claude-stop-hook)
// Runs verify --changed-only: a turn that changed nothing since HEAD stops at once.
// Claude Code and goose: exit 0 lets the agent stop; exit 2 sends stderr to the agent and makes it continue.
// Antigravity (--format antigravity): reads the Stop payload from stdin and writes protojson to stdout
// ({"decision":"continue","reason":"..."} to block, {"decision":"stop"} to allow) with exit 0; non-zero
// exit codes fail open and log as hook errors.
// All three cap consecutive blocks (Claude Code: 8; goose: GOOSE_STOP_HOOK_BLOCK_CAP; Antigravity:
// MAX_FORCED_INVOCATIONS, plus MAX_BLOCKS here), so a failure the agent cannot fix does not loop forever.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const MAX_BLOCKS = 8;

function parseArgs(argv) {
  let format = 'exit-code';
  let config;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--format') format = argv[++i];
    else if (config === undefined) config = argv[i];
  }
  return { format, config };
}

function readStdin() {
  if (process.stdin.isTTY) return {};
  try {
    const text = fs.readFileSync(0, 'utf8').trim();
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}

const tail = (text, n) => (text ?? '').trimEnd().split('\n').slice(-n).join('\n');

// Only the output of the slots that did not pass: the last lines of it all may belong to one that did.
function failedOutput(summary, stderr) {
  const bad = [...summary.matchAll(/^([^\s:]+) +(?:fail|error)\b/gm)].map((m) => m[1]); // not the last line, `verify: fail`
  const [, ...parts] = (stderr ?? '').split(/^verify: running slot '(.+)'\n/m); // name, output, name, output...
  const bySlot = new Map();
  for (let i = 0; i < parts.length; i += 2) bySlot.set(parts[i], parts[i + 1]);
  return bad.map((name) => `--- ${name}\n${tail(bySlot.get(name), 30)}`).join('\n\n');
}

function main() {
  const { format, config: configArg } = parseArgs(process.argv.slice(2));
  if (format !== 'exit-code' && format !== 'antigravity') {
    console.error(`stop-hook: unknown --format '${format}' (known: exit-code, antigravity)`);
    process.exit(1);
  }
  const antigravity = format === 'antigravity';
  const allowStop = () => {
    if (antigravity) console.log(JSON.stringify({ decision: 'stop' }));
    process.exit(0);
  };
  if (antigravity) {
    const payload = readStdin();
    if (payload.terminationReason && payload.terminationReason !== 'NO_TOOL_CALL') allowStop();
    if (typeof payload.executionNum === 'number' && payload.executionNum >= MAX_BLOCKS) allowStop();
  }

  const verify = path.join(__dirname, '..', '..', 'core', 'verify.js');
  const config = configArg ? path.resolve(configArg) : '';
  const run = spawnSync(process.execPath, [verify, '--config', config, '--changed-only'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, PLEACH_TRIGGER: 'agent' }, // recorded in run.json and history.jsonl
  });
  if (run.status === 0) allowStop();

  // Suggest the command the hooks themselves run: in a pinned project there is no `pleach` on PATH (#55).
  let pin;
  try {
    pin = JSON.parse(fs.readFileSync(config, 'utf8')).pleach;
  } catch {
    // Unreadable config: verify reports it below.
  }
  const pleach = pin ? `npx --yes @getpleach/cli@${pin}` : `node "${path.join(__dirname, '..', '..', 'bin', 'pleach.js')}"`;

  const summary = (run.stdout ?? '').trim();
  // Code that does not compile leaves the test slots without a report: verify exits 2, with other slots failed (#78).
  // A required slot that failed is the agent's to fix, whatever else went wrong. The summary is this run's: a config error prints none.
  const requiredFailed = /^\S+ +fail\b(?!.* optional)/m.test(summary);
  if (run.status === 1 || requiredFailed) {
    const message = `pleach verify failed. Fix the failing slots before finishing.\n\n${summary}\n\nLast output of each:\n${failedOutput(summary, run.stderr)}\n\nReports and run.json are in the project's reports dir (default .pleach/reports). Rerun one slot with: ${pleach} verify --config ${config} --slot <name> (checks it whole)`;
    if (antigravity) {
      console.log(JSON.stringify({ decision: 'continue', reason: message }));
      process.exit(0);
    }
    console.error(message);
    process.exit(2);
  }
  // Only a misconfiguration or crash (e.g. Docker not running): usually not something the agent can fix, so do not block.
  console.error(`pleach verify could not run (exit ${run.status}): ${tail(run.stderr, 20)}`);
  process.exit(1);
}

module.exports = { failedOutput };
if (require.main === module) main();
