'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const CORE = ['format', 'static-analysis', 'architecture-rules', 'unit-tests', 'secrets', 'sast'];

// Fake slot: `node slot.js <exitCode> [reportPath]` writes the report (if given) and exits.
const SLOT_JS = `const [code, report] = process.argv.slice(2);
if (report) require('fs').writeFileSync(report, '{"runs":[{}]}');
process.exit(Number(code));`;

const slot = (code, name, writeReport = true) => ({
  status: 'native',
  command: `node slot.js ${code}${writeReport ? ` .pleach/reports/${name}.json` : ''}`,
  report: { format: 'json' },
});

// A git repo with one commit and a pleach.json whose core slots all pass unless overridden.
function project(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pleach-verify-'));
  const slots = Object.fromEntries(CORE.map((name) => [name, slot(0, name)]));
  Object.assign(slots, overrides);
  fs.writeFileSync(path.join(dir, 'slot.js'), SLOT_JS);
  fs.writeFileSync(path.join(dir, 'pleach.json'), JSON.stringify({ version: 1, slots }));
  fs.writeFileSync(path.join(dir, '.gitignore'), '.pleach/\n');
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, stdio: 'ignore' });
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'init');
  return dir;
}

module.exports = { CORE, slot, project };
