'use strict';
// The AGENTS.md files agents read for a project, as doctor and install look for them (#118).
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

function topLevel(project) {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: project, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return undefined;
  }
}

// Agents read AGENTS.md at the repository root; a project in a subdirectory may have its own.
// The same file once, though git names the top level by its real path (e.g. /private/var for /var on macOS).
function agentsFiles(project) {
  const found = [project, topLevel(project)].filter(Boolean).map((d) => path.join(d, 'AGENTS.md')).filter((f) => fs.existsSync(f));
  return found.filter((f, i) => found.findIndex((g) => fs.realpathSync(g) === fs.realpathSync(f)) === i);
}

// Every AGENTS.md read once, up front: its text, or the error code (a directory, no permission) that keeps agents out.
// Only a regular file is read: reading a named pipe would wait for a writer, and the caller would hang. Opened without
// blocking and checked on that same descriptor, so a file swapped for a pipe in between is not read either.
function readAgents(project) {
  return agentsFiles(project).map((file) => {
    try {
      const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0));
      try {
        if (!fs.fstatSync(fd).isFile()) return { file, error: 'not a regular file' };
        return { file, text: fs.readFileSync(fd, 'utf8') };
      } finally {
        fs.closeSync(fd);
      }
    } catch (e) {
      return { file, error: e.code ?? e.message };
    }
  });
}

// Only the folder is resolved: an AGENTS.md that links to CLAUDE.md is still shown as AGENTS.md.
const shown = (project, f) => path.relative(fs.realpathSync(project), path.join(fs.realpathSync(path.dirname(f)), path.basename(f))) || f;

module.exports = { readAgents, shown };
