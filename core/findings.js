'use strict';
// What a slot's report says. Of a failed slot, one line per finding, for verify's text output (#76): some tools
// write the file and rule only in the report, so whoever fixes the failure could not see them.
// Of a passed slot, whether the report contradicts the pass.
const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath } = require('node:url');

// One line, no control characters: messages may hold newlines, or terminal escapes from the code under check.
const oneLine = (text) => {
  const line = String(text ?? '').replace(/[\s\p{Cc}]+/gu, ' ').trim();
  return line.length > 300 ? `${line.slice(0, 300)}…` : line;
};

function relative(uri, root) {
  const file = uri.startsWith('file:') ? fileURLToPath(uri) : uri;
  // The real path too: on macOS tools may report /private/tmp for /tmp.
  const rel = [root, fs.realpathSync(root)].map((r) => path.relative(r, path.resolve(root, file))).find((p) => !p.startsWith('..'));
  return rel ?? file;
}

// Never the snippet: in a secrets report it holds the secret.
function sarif(text, root) {
  const results = JSON.parse(text).runs.flatMap((run) => run.results ?? []).filter((r) => !r.suppressions?.length);
  const errorsFirst = [...results.filter((r) => r.level === 'error'), ...results.filter((r) => r.level !== 'error')];
  return errorsFirst.map((r) => {
    const at = r.locations?.[0]?.physicalLocation;
    const uri = at?.artifactLocation?.uri;
    const where = uri ? `${relative(uri, root)}${at.region?.startLine ? `:${at.region.startLine}` : ''} ` : '';
    return `${where}${r.ruleId ?? ''} ${r.message?.text ?? ''}`;
  });
}

const ENTITIES = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
const decode = (s) => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
  name ? ENTITIES[name] ?? all : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec)));
const encode = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

// shortcut: regular expressions for the JUnit XML that Surefire and Vitest write, not an XML parser; upgrade when a tool's report is not read.
const ATTRS = String.raw`((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*`;
const attr = (attrs, name) => {
  const m = attrs.match(new RegExp(String.raw`\s${name}\s*=\s*(?:"([^"]*)"|'([^']*)')`));
  return m && decode(m[1] ?? m[2]);
};
function junit(text) {
  const xml = text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, data) => encode(data)); // test output may hold tags
  return [...xml.matchAll(new RegExp(String.raw`<testcase${ATTRS}(?:/>|>([\s\S]*?)</testcase>)`, 'g'))].flatMap(([, attrs, body = '']) => {
    const failure = body.match(new RegExp(String.raw`<(?:failure|error)${ATTRS}(?:/>|>([^<]*))`));
    if (!failure) return [];
    const message = attr(failure[1], 'message') || decode(failure[2] ?? '').trim().split('\n')[0];
    return [`${[attr(attrs, 'classname'), attr(attrs, 'name')].filter(Boolean).join(' > ')}: ${message}`];
  });
}

// The format slot's list; other JSON reports (e.g. mutation) have no findings here.
const json = (text) => (JSON.parse(text).unformatted ?? []).map((file) => `${file} is not formatted`);

const READERS = { sarif, 'junit-xml': junit, json };

// `files` are the slot's report files. An unreadable report has no findings: the exit code decides, not this.
function findings(files, format, root) {
  return files.flatMap((file) => {
    try {
      return READERS[format](fs.readFileSync(file, 'utf8'), root).map(oneLine);
    } catch {
      return [];
    }
  });
}

// Why a report cannot back an exit code 0, or undefined when it can. `partial`: the slot checked only the changed
// files, so it may have had no test to run.
// shortcut: SARIF results are not looked at, since a tool's own threshold (PMD's failurePriority) lets errors pass; upgrade if a tool is found to hide failures there.
function contradiction(files, format, partial) {
  let tests = 0;
  for (const file of files) {
    const name = path.basename(file);
    let failed;
    try {
      const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
      if (format === 'junit-xml') {
        if (!/<testsuites?[\s/>]/.test(text)) return `${name} is not JUnit XML`;
        tests += (text.match(/<testcase[\s/>]/g) ?? []).length;
      } else if (format === 'sarif' && !JSON.parse(text).runs?.length) return `${name} has no SARIF run`;
      failed = format === 'sarif' ? [] : READERS[format](text);
    } catch (e) {
      return `${name} cannot be read: ${oneLine(e.message)}`;
    }
    if (failed.length) return `${name} lists ${failed.length} failed: ${oneLine(failed[0])}`;
  }
  if (format === 'junit-xml' && !tests && !partial) return 'no test ran';
}

module.exports = { findings, contradiction };
