#!/usr/bin/env node
'use strict';
// pleach stats: summarises history.jsonl (one line per verify run, written by verify).
// Usage: pleach stats [--config pleach.json] [--format text|json]. Runs no slot, writes nothing.
const fs = require('node:fs');
const path = require('node:path');
const { ConfigError, loadConfig } = require('./verify');

const OUTCOMES = ['pass', 'fail', 'error'];
const triggerCount = () => ({ runs: 0, pass: 0, fail: 0, error: 0, nothingToCheck: 0 });
const slotCount = () => ({ runs: 0, pass: 0, fail: 0, error: 0 });

function summarize(lines) {
  const byTrigger = {};
  const bySlot = {};
  for (const run of lines) {
    const t = (byTrigger[run.trigger ?? 'manual'] ??= triggerCount());
    t.runs++;
    const slots = Object.entries(run.slots ?? {});
    if (run.outcome === 'pass' && slots.length === 0) t.nothingToCheck++;
    else if (OUTCOMES.includes(run.outcome)) t[run.outcome]++;
    for (const [name, [outcome, durationMs]] of slots) {
      const s = (bySlot[name] ??= { ...slotCount(), totalMs: 0 });
      s.runs++;
      if (OUTCOMES.includes(outcome)) s[outcome]++;
      s.totalMs += durationMs ?? 0;
    }
  }
  for (const s of Object.values(bySlot)) {
    s.meanMs = Math.round(s.totalMs / s.runs);
    delete s.totalMs;
  }
  return {
    runs: lines.length,
    from: lines[0]?.startedAt,
    to: lines.at(-1)?.startedAt,
    // The Stop hook blocks when verify fails, or ends in error with a required slot failed (#78).
    // shortcut: history.jsonl does not say which slots are required, so an error with only an optional slot failed counts too; record it there if it matters.
    stopHookBlocks: lines.filter((r) => r.trigger === 'agent' && (r.outcome === 'fail' || (r.outcome === 'error' && Object.values(r.slots ?? {}).some(([o]) => o === 'fail')))).length,
    byTrigger,
    bySlot,
    // Distinct warnings: the same deleted test or new dependency shows on every run of its branch.
    warnings: Object.fromEntries(
      ['deletedTests', 'newDependencies', 'canary'].map((k) => [k, new Set(lines.flatMap((r) => r.warnings?.[k] ?? [])).size]),
    ),
  };
}

function read(file) {
  if (!fs.existsSync(file)) return { lines: [], skipped: 0 };
  let skipped = 0;
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((l) => {
    try {
      return [JSON.parse(l)];
    } catch {
      skipped++;
      return [];
    }
  });
  return { lines, skipped };
}

const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : '-');

function printText(s, file, skipped) {
  if (!s.runs) {
    console.log(`stats: no runs recorded yet in ${file} (verify writes one line per run)`);
    return;
  }
  console.log(`stats: ${s.runs} runs, ${s.from} to ${s.to} (${file})${skipped ? `, ${skipped} unreadable lines skipped` : ''}`);
  console.log(`Stop hook blocks: ${s.stopHookBlocks}`);
  const w = s.warnings;
  console.log(`Warnings (distinct): ${w.deletedTests} deleted tests, ${w.newDependencies} new dependencies, ${w.canary} commits without the canary\n`);
  console.log(`${'trigger'.padEnd(12)}${['runs', 'pass', 'fail', 'error'].map((h) => h.padStart(7)).join('')}${'nothing to check'.padStart(18)}`);
  for (const [name, t] of Object.entries(s.byTrigger)) {
    console.log(`${name.padEnd(12)}${[t.runs, t.pass, t.fail, t.error].map((n) => String(n).padStart(7)).join('')}${String(t.nothingToCheck).padStart(18)}`);
  }
  console.log(`\n${'slot'.padEnd(20)}${['runs', 'fail', 'error', 'fail%', 'mean'].map((h) => h.padStart(7)).join('')}`);
  for (const [name, t] of Object.entries(s.bySlot)) {
    const cells = [t.runs, t.fail, t.error, pct(t.fail, t.runs), `${(t.meanMs / 1000).toFixed(1)}s`];
    console.log(`${name.padEnd(20)}${cells.map((c) => String(c).padStart(7)).join('')}`);
  }
  const never = Object.entries(s.bySlot).filter(([, t]) => t.fail === 0 && t.error === 0).map(([n]) => n);
  if (never.length) console.log(`\nNever failed: ${never.join(', ')}. A check that never fails may be too lax, or not needed.`);
}

function main() {
  const argv = process.argv.slice(2);
  const opts = { config: 'pleach.json', format: 'text' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--config' && argv[i + 1] !== undefined) opts.config = argv[++i];
    else if (argv[i] === '--format' && ['text', 'json'].includes(argv[i + 1])) opts.format = argv[++i];
    else throw new ConfigError(`unknown option '${argv[i]}' (usage: pleach stats [--config pleach.json] [--format text|json])`);
  }
  const configFile = path.resolve(opts.config);
  const config = loadConfig(configFile);
  const file = path.resolve(path.dirname(configFile), config.reportsDir ?? '.pleach/reports', 'history.jsonl');
  const { lines, skipped } = read(file);
  const s = summarize(lines);
  if (opts.format === 'json') console.log(JSON.stringify({ ...s, skipped }, null, 2));
  else printText(s, path.relative(process.cwd(), file) || file, skipped);
  return 0;
}

module.exports = { summarize, read };
if (require.main === module) {
  try {
    process.exitCode = main();
  } catch (e) {
    console.error(e instanceof ConfigError ? `stats: ${e.message}` : e);
    process.exitCode = 2;
  }
}
