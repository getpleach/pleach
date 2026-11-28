#!/usr/bin/env node
'use strict';

const { version } = require('../package.json');

const HELP = `pleach ${version}

A framework for running coding agents in a trusted way.
This is an early placeholder release: commands are not implemented yet.

Install:
  npm install -g @getpleach/cli

Usage:
  pleach --version     Print the version
  pleach --help        Show this help

Planned commands:
  pleach verify        Run all deterministic gates
  pleach doctor        Check the local environment and agent adapters

Project: https://github.com/getpleach/pleach
`;

const arg = process.argv[2];

if (arg === '--version' || arg === '-v') {
  console.log(version);
} else if (!arg || arg === '--help' || arg === '-h') {
  console.log(HELP);
} else {
  console.error(`pleach: '${arg}' is not available yet in ${version}.\n`);
  console.error(HELP);
  process.exitCode = 1;
}
