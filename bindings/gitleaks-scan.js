#!/usr/bin/env node
'use strict';
// secrets slot helper: runs `gitleaks dir` over the repository's non-gitignored files only
// (tracked and untracked, via `git ls-files --cached --others --exclude-standard`), because
// `gitleaks dir .` ignores .gitignore and would scan build outputs (target/, .pleach/) and local .env files (#174).
// Usage (from the project root): node gitleaks-scan.js <reportPath> [extra gitleaks flags...]
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PATH_FLAGS = new Set(['-c', '--config', '-b', '--baseline-path', '-i', '--gitleaks-ignore-path']);

function resolveFlags(args, project) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (PATH_FLAGS.has(a) && args[i + 1] !== undefined) {
      out.push(a, path.resolve(project, args[++i]));
    } else {
      const eq = a.indexOf('=');
      if (eq > 0 && PATH_FLAGS.has(a.slice(0, eq))) out.push(`${a.slice(0, eq)}=${path.resolve(project, a.slice(eq + 1))}`);
      else out.push(a);
    }
  }
  return out;
}

function hasFlag(args, ...names) {
  return args.some((a) => names.some((n) => a === n || a.startsWith(`${n}=`)));
}

function main() {
  const reportArg = process.argv[2];
  if (!reportArg) {
    console.error('gitleaks-scan: usage: node gitleaks-scan.js <reportPath> [gitleaks flags...]');
    process.exit(2);
  }
  const project = process.cwd();
  const report = path.resolve(project, reportArg);
  const extra = resolveFlags(process.argv.slice(3), project);

  const listed = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: project,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (listed.status !== 0) {
    console.error(`gitleaks-scan: git ls-files failed: ${listed.stderr?.trim() || 'not a git repository'}`);
    process.exit(2);
  }

  // Stage only non-gitignored regular files into a temp dir with hardlinks (falling back to copies across filesystems).
  // Hardlinks keep real relative paths in SARIF and make .gitleaksignore fingerprints match, unlike symlinks.
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'pleach-gitleaks-'));
  try {
    const dirs = new Set([stage]);
    const files = [...new Set((listed.stdout ?? '').split('\0').filter(Boolean))];
    for (const rel of files) {
      const src = path.join(project, rel);
      const stat = fs.lstatSync(src, { throwIfNoEntry: false });
      if (!stat?.isFile()) continue;
      const dst = path.join(stage, rel);
      const dir = path.dirname(dst);
      if (!dirs.has(dir)) {
        fs.mkdirSync(dir, { recursive: true });
        dirs.add(dir);
      }
      try {
        fs.linkSync(src, dst);
      } catch {
        fs.copyFileSync(src, dst);
      }
    }

    fs.mkdirSync(path.dirname(report), { recursive: true });
    const args = ['dir', '.'];
    if (!hasFlag(extra, '-c', '--config')) args.push('--config', path.join(__dirname, 'gitleaks.toml'));
    if (!hasFlag(extra, '-i', '--gitleaks-ignore-path')) args.push('--gitleaks-ignore-path', project);
    args.push('--no-banner', '--exit-code', '1', '--report-format', 'sarif', '--report-path', report, ...extra);

    const run = spawnSync('gitleaks', args, { cwd: stage, stdio: ['ignore', 2, 2] });
    if (run.error) {
      console.error(`gitleaks-scan: ${run.error.code === 'ENOENT' ? 'gitleaks not found on PATH' : run.error.message}`);
      process.exit(2);
    }
    process.exit(run.status === 0 || run.status === 1 ? run.status : 2);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

if (require.main === module) main();
