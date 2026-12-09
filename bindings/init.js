#!/usr/bin/env node
'use strict';
// Writes a starting pleach.json. Usage: pleach init [--binding java|react] [--new] [project-dir]
// --new (a new project, where every check costs nothing to turn on) also lists the stricter checks of
// docs/principles.md that the project does not have yet (#66).
// It only writes pleach.json and never changes project files: a slot whose tool is missing is
// declared "empty" (so verify fails until it is filled) and init prints what to add.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { version } = require('../package.json');

const BINDINGS = { java: require('./java/init'), react: require('./react/init') };
const LANGUAGE_SLOTS = ['format', 'static-analysis', 'architecture-rules', 'unit-tests'];

function fail(message) {
  console.error(`init: ${message}`);
  process.exit(1);
}

const args = process.argv.slice(2);
const isNew = args.includes('--new');
if (isNew) args.splice(args.indexOf('--new'), 1);
let binding;
const i = args.indexOf('--binding');
if (i !== -1) {
  binding = args.splice(i, 2)[1];
  if (!BINDINGS[binding]) fail(`unknown binding '${binding}' (known: ${Object.keys(BINDINGS).join(', ')})`);
}
if (args.length > 1 || args[0]?.startsWith('-')) fail('usage: pleach init [--binding java|react] [--new] [project-dir]');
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
  // A filled slot can carry a hint too (something its tool needs that init cannot see in pleach.json).
  const { slot, hint } = filled[name] ?? { hint: 'no pom.xml or package.json found; fill this slot by hand' };
  slots[name] = slot ?? { status: 'empty' };
  if (hint) hints[name] = hint;
}
// Language-agnostic tools, called from PATH.
const scan = fs.existsSync(path.join(project, 'src')) ? 'src' : '.';
slots.secrets = {
  status: 'generic',
  command: `gitleaks dir ${scan} --config "$PLEACH_BINDINGS/gitleaks.toml" --no-banner --exit-code 1 --report-format sarif --report-path .pleach/reports/secrets.sarif`,
  report: { format: 'sarif' },
};
slots.sast = {
  status: 'generic',
  command: `semgrep scan --config p/default --metrics=off --error --sarif --output .pleach/reports/sast.sarif ${scan}`,
  report: { format: 'sarif' },
};

// Optional slots a binding fills when the project has their tool (e.g. PIT for mutation), after the core ones;
// empty, with its hint, when the tool is there but not yet what it runs (e.g. Cucumber with no scenarios).
for (const [name, { slot, hint }] of Object.entries(filled)) {
  if (LANGUAGE_SLOTS.includes(name)) continue;
  slots[name] = slot ?? { status: 'empty' };
  if (hint) hints[name] = hint;
}

// Known vulnerabilities, on demand: the result changes when an advisory comes out, with no code change. Only when the
// project has the tool's config file: the scan sends dependency names to osv.dev, so each project decides.
if (fs.existsSync(path.join(project, 'osv-scanner.toml'))) {
  slots.dependencies = {
    status: 'generic',
    required: true,
    run: 'on-demand',
    command: 'osv-scanner scan source -r --config osv-scanner.toml --format sarif --output-file .pleach/reports/dependencies.sarif .',
    report: { format: 'sarif' },
  };
}

const config = { version: 1, pleach: version, bindings: binding ? [binding] : [], slots };
// Same layout as the samples (bindings and report objects on one line when it fits Prettier's 80 columns),
// which Prettier keeps, so a fresh pleach.json passes a Prettier format slot.
const json = JSON.stringify(config, null, 2)
  .replace(/"bindings": \[\s+([^\]]*?)\s+\]/, (_, items) => `"bindings": [${items.replace(/,\s+/g, ', ')}]`)
  .replace(/^( *)"report": \{\s+([^}]*?)\s+\}/gm, (all, indent, fields) => {
    const line = `${indent}"report": { ${fields.replace(/,\s+/g, ', ')} }`;
    return line.length <= 80 ? line : all;
  });
fs.writeFileSync(file, json + '\n');

console.log(`wrote ${file} (pleach ${version}${binding ? `, binding ${binding}` : ''})`);
for (const [name, slot] of Object.entries(slots)) {
  console.log(`  ${name.padEnd(19)} ${slot.status.padEnd(8)}${hints[name] ? ` ${hints[name]}` : ''}`);
}
// verify needs .pleach/ and every report directory ignored by git (it empties them before each run).
const outputs = ['.pleach/', ...new Set(Object.values(slots).map((s) => s.report?.path).filter((p) => p?.endsWith('/')))];
const ignored = (p) => spawnSync('git', ['check-ignore', '-q', p], { cwd: project }).status === 0;
// A path inside another one listed (e.g. .pleach/reports/static-analysis/ in .pleach/) needs no line of its own.
const unignored = outputs.filter((p) => !ignored(p)).filter((p, _, all) => !all.some((q) => q !== p && p.startsWith(q)));
const empty = Object.values(slots).some((s) => s.status === 'empty');
console.log(`
Next:${unignored.length ? `\n  add to .gitignore: ${unignored.join(' ')} (reports and build output; verify empties them)` : ''}${empty ? '\n  fill the empty slots: verify fails until every core slot runs (see examples/ in the Pleach repo)' : ''}
  secrets and sast call gitleaks and semgrep from PATH${slots.dependencies ? ', dependencies calls osv-scanner' : ''}
  npx @getpleach/cli@${version} verify
  npx @getpleach/cli@${version} install null`);

// --new: the stricter checks the project does not have yet. Only a list: init still writes nothing but pleach.json.
if (isNew && binding) {
  const checks = [
    ...BINDINGS[binding].strict(project),
    {
      check: 'known vulnerabilities in dependencies',
      present: Boolean(slots.dependencies),
      add: 'an osv-scanner.toml and the on-demand dependencies slot (examples/java/pleach.json); it sends dependency names to osv.dev',
    },
  ];
  const missing = checks.filter((c) => !c.present);
  console.log(`
New project: stricter checks from docs/principles.md, cheap to turn on before there is code to fix.${
    missing.length ? missing.map((c) => `\n  ${c.check}: add ${c.add}`).join('') : '\n  all present'
  }`);
}
