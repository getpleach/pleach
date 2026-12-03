#!/usr/bin/env node
'use strict';
// Duplicated code for Maven + PMD's CPD, in the static-analysis slot: runs pmd:cpd-check@cpd and turns
// cpd.xml into SARIF (CPD has no SARIF renderer), one result per duplication.
// Usage: node cpd-report.js <reportDir>, after the slot's other tools, e.g.
//   mvn -B -Dorg.slf4j.simpleLogger.defaultLogLevel=warn checkstyle:check compile pmd:check && node "$PLEACH_BINDINGS/java/cpd-report.js" .pleach/reports/static-analysis/
// The pom needs a maven-pmd-plugin execution with id "cpd" and <format>xml</format>, and PMD's
// <targetDirectory> set to <reportDir> (see examples/java). CPD's minimumTokens decides what counts.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const attributes = (text) => Object.fromEntries([...text.matchAll(/(\w+)="([^"]*)"/g)].map(([, k, v]) => [k, v]));

// shortcut: regex over CPD's flat cpd.xml, not an XML parser (no dependencies); fine for CPD's own output.
function toSarif(xml, cwd) {
  const results = [...xml.matchAll(/<duplication\b([^>]*)>([\s\S]*?)<\/duplication>/g)].map(([, attrs, body]) => {
    const { lines, tokens } = attributes(attrs);
    const places = [...body.matchAll(/<file\b([^>]*)\/>/g)].map(([, a]) => {
      const f = attributes(a);
      const uri = path.relative(cwd, path.resolve(cwd, f.path)).split(path.sep).join('/');
      return { physicalLocation: { artifactLocation: { uri }, region: { startLine: Number(f.line), endLine: Number(f.endline) } } };
    });
    const where = (l) => `${l.physicalLocation.artifactLocation.uri}:${l.physicalLocation.region.startLine}`;
    return {
      ruleId: 'CPD',
      level: 'error',
      message: { text: `${lines} duplicated lines (${tokens} tokens), also at ${places.slice(1).map(where).join(', ')}` },
      locations: places.slice(0, 1),
      relatedLocations: places.slice(1),
    };
  });
  return { version: '2.1.0', $schema: 'https://json.schemastore.org/sarif-2.1.0.json', runs: [{ tool: { driver: { name: 'CPD' } }, results }] };
}

function main() {
  const dir = process.argv[2];
  const xml = path.join(dir, 'cpd.xml');
  fs.rmSync(xml, { force: true }); // a stale report must not pass for this run's
  const run = spawnSync('mvn', ['-q', '-B', 'pmd:cpd-check@cpd'], { stdio: ['ignore', 2, 2] });
  // cpd-check exits 1 both on duplications and on a build error; only CPD writes cpd.xml.
  if (!fs.existsSync(xml)) {
    console.error(`cpd-report: CPD wrote no ${xml} (build error, no "cpd" execution with <format>xml</format>, or PMD's targetDirectory is not ${dir})`);
    process.exit(2);
  }
  const sarif = toSarif(fs.readFileSync(xml, 'utf8'), process.cwd());
  const { results } = sarif.runs[0];
  for (const r of results) console.error(`${r.locations[0].physicalLocation.artifactLocation.uri}:${r.locations[0].physicalLocation.region.startLine} ${r.message.text} (CPD)`);
  fs.writeFileSync(path.join(dir, 'cpd.sarif'), JSON.stringify(sarif, null, 2) + '\n');
  if (run.status !== 0 && !results.length) {
    console.error('cpd-report: pmd:cpd-check failed with no duplication in cpd.xml');
    process.exit(2);
  }
  process.exit(results.length ? 1 : 0);
}

module.exports = { toSarif };
if (require.main === module) main();
