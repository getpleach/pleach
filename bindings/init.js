#!/usr/bin/env node
'use strict';
// Writes a starting pleach.json. Usage: pleach init [--binding java|react] [project-dir]
// It only writes pleach.json and never changes project files: a slot whose tool is missing is
// declared "empty" (so verify fails until it is filled) and init prints what to add.
const fs = require('node:fs');
const path = require('node:path');
const { version } = require('../package.json');

const BINDINGS = { java: require('./java/init'), react: require('./react/init') };
const LANGUAGE_SLOTS = ['format', 'static-analysis', 'architecture-rules', 'unit-tests'];

function fail(message) {
  console.error(`init: ${message}`);
  process.exit(1);
}

const args = process.argv.slice(2);
let binding;
const i = args.indexOf('--binding');
if (i !== -1) {
  binding = args.splice(i, 2)[1];
  if (!BINDINGS[binding]) fail(`unknown binding '${binding}' (known: ${Object.keys(BINDINGS).join(', ')})`);
}
if (args.length > 1 || args[0]?.startsWith('-')) fail('usage: pleach init [--binding java|react] [project-dir]');
const project = path.resolve(args[0] ?? '.');
const file = path.join(project, 'pleach.json');
if (fs.existsSync(file)) fail(`${file} already exists; edit it, or remove it to start over`);

if (!binding) {
  const found = Object.keys(BINDINGS).filter((name) => BINDINGS[name].detect(project));
  if (found.length > 1) fail(`found ${found.join(' and ')} projects; choose one with --binding`);
  binding = found[0];
}

const filled = binding ? BINDINGS[binding].slots(project) : {};
const hints = {};
const slots = {};
for (const name of LANGUAGE_SLOTS) {
  const { slot, hint = 'no pom.xml or package.json found; fill this slot by hand' } = filled[name] ?? {};
  slots[name] = slot ?? { status: 'empty' };
  if (!slot) hints[name] = hint;
}
// Language-agnostic tools, called from PATH.
const scan = fs.existsSync(path.join(project, 'src')) ? 'src' : '.';
slots.secrets = {
  status: 'generic',
  command: `gitleaks dir ${scan} --no-banner --exit-code 1 --report-format sarif --report-path .pleach/reports/secrets.sarif`,
  report: { format: 'sarif' },
};
slots.sast = {
  status: 'generic',
  command: `semgrep scan --config p/default --metrics=off --error --sarif --output .pleach/reports/sast.sarif ${scan}`,
  report: { format: 'sarif' },
};

const config = { version: 1, pleach: version, bindings: binding ? [binding] : [], slots };
// Same layout as the samples (bindings and report objects on one line), which Prettier keeps,
// so a fresh pleach.json passes a Prettier format slot.
const json = JSON.stringify(config, null, 2)
  .replace(/"bindings": \[\s+([^\]]*?)\s+\]/, (_, items) => `"bindings": [${items.replace(/,\s+/g, ', ')}]`)
  .replace(/"report": \{\s+([^}]*?)\s+\}/g, (_, fields) => `"report": { ${fields.replace(/,\s+/g, ', ')} }`);
fs.writeFileSync(file, json + '\n');

console.log(`wrote ${file} (pleach ${version}${binding ? `, binding ${binding}` : ''})`);
for (const [name, slot] of Object.entries(slots)) {
  console.log(`  ${name.padEnd(19)} ${slot.status.padEnd(8)}${hints[name] ? ` ${hints[name]}` : ''}`);
}
const gitignore = path.join(project, '.gitignore');
const ignored = fs.existsSync(gitignore) && /^\/?\.pleach\/?$/m.test(fs.readFileSync(gitignore, 'utf8'));
console.log(`
Next:${ignored ? '' : '\n  add .pleach/ to .gitignore (reports and run.json go there)'}${Object.keys(hints).length ? '\n  fill the empty slots: verify fails until every core slot runs (see examples/ in the Pleach repo)' : ''}
  secrets and sast call gitleaks and semgrep from PATH
  npx @getpleach/cli@${version} verify
  npx @getpleach/cli@${version} install null`);
