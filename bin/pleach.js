#!/usr/bin/env node
'use strict';

const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { version } = require('../package.json');

const ROOT = path.join(__dirname, '..');
// Each command is a script with its own contract; the CLI only dispatches and passes the exit code on.
const COMMANDS = {
  init: path.join(ROOT, 'bindings', 'init.js'),
  verify: path.join(ROOT, 'core', 'verify.js'),
  install: path.join(ROOT, 'adapters', 'install.js'),
  doctor: path.join(ROOT, 'core', 'doctor.js'),
  stats: path.join(ROOT, 'core', 'stats.js'),
  'stop-hook': path.join(ROOT, 'adapters', 'claude-code', 'stop-hook.js'),
  // Older name, still written in Claude Code settings installed before the goose adapter.
  'claude-stop-hook': path.join(ROOT, 'adapters', 'claude-code', 'stop-hook.js'),
};

const NAME = `pleach ${version}`;
const TAGLINE = 'A framework for running coding agents in a trusted way.';
// The name in plain ASCII on a ground line, with the version. Only --help prints it.
const BANNER = [
  '        _                 _',
  '  _ __ | | ___  __ _  ___| |__',
  " | '_ \\| |/ _ \\/ _` |/ __| '_ \\",
  ' | |_) | |  __/ (_| | (__| | | |',
  ' | .__/|_|\\___|\\__,_|\\___|_| |_|',
  '=|_|==============================',
  ` :: Pleach ::${`(v${version})`.padStart(21)}`,
].join('\n');

const HELP = `${NAME}

${TAGLINE}

Usage:
  pleach init [--binding java|react] [--new] [dir]
                                     Write a starting pleach.json for a Maven or npm project
  pleach verify [--config pleach.json] [--slot <name>]... [--format text|json]
                                     Run the slots in pleach.json and write run.json
                                     (exit 0 pass, 1 checks failed, 2 misconfiguration)
  pleach install <adapter> [dir]     Install an adapter (null, claude-code, goose, antigravity) into a project
  pleach doctor [dir]                Show slots, tools, adapters and environment, and what
                                     to fix before verify can pass (exit 0 ok, 1 to fix)
  pleach stats [--config pleach.json] [--format text|json]
                                     Summarise past verify runs: by trigger, by slot,
                                     Stop hook blocks (from history.jsonl)
  pleach --version                   Print the version
  pleach --help                      Show this help

Pin the version in pleach.json ("pleach": "${version}") and run it with
npx @getpleach/cli@${version}, so hooks, CI and agents share one version.

Project: https://github.com/getpleach/pleach
`;

const [command, ...args] = process.argv.slice(2);

if (command === '--version' || command === '-v') {
  console.log(version);
} else if (!command || command === '--help' || command === '-h') {
  console.log(`${BANNER}\n\n${HELP.slice(HELP.indexOf(TAGLINE))}`);
} else if (COMMANDS[command]) {
  const run = spawnSync(process.execPath, [COMMANDS[command], ...args], { stdio: 'inherit' });
  process.exitCode = run.status ?? 2;
} else {
  console.error(`pleach: unknown command '${command}'\n`);
  console.error(HELP);
  process.exitCode = 2;
}
