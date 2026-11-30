'use strict';
// The files verify --changed-only lists in $PLEACH_CHANGED_FILES: one per line, relative to the project.
const fs = require('node:fs');

function changedFiles() {
  const list = process.env.PLEACH_CHANGED_FILES;
  if (!list) {
    console.error('--changed needs $PLEACH_CHANGED_FILES (set by verify --changed-only)');
    process.exit(2);
  }
  return fs.readFileSync(list, 'utf8').split('\n').filter(Boolean);
}

module.exports = { changedFiles };
