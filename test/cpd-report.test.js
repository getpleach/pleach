'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { toSarif } = require('../bindings/java/cpd-report');

// Same shape as PMD 7.30's cpd.xml: absolute paths, a <file> list, then one <duplication> per clone.
const cwd = '/work/project';
const place = (file, line, endline) =>
  `<file begintoken="33" column="1" endcolumn="2" endline="${endline}" endtoken="85" line="${line}" path="${cwd}/${file}"/>`;
const report = (duplications) =>
  `<?xml version="1.0" encoding="UTF-8"?><pmd-cpd pmdVersion="7.30.0" version="1.0.0" xmlns="https://pmd-code.org/schema/cpd-report">\n` +
  `    <file path="${cwd}/src/A.java" totalNumberOfTokens="53"/>\n${duplications}</pmd-cpd>\n`;

test('cpd-report: one SARIF result per duplication, first place as location, the others related', () => {
  const xml = report(
    `<duplication lines="12" tokens="53">${place('src/copy/A.java', 4, 15)}${place('src/A.java', 4, 15)}${place('src/B.java', 20, 31)}` +
      `<codefragment><![CDATA[public record A() {}\n]]></codefragment></duplication>\n`,
  );
  const { results } = toSarif(xml, cwd).runs[0];
  assert.strictEqual(results.length, 1);
  const [r] = results;
  assert.strictEqual(r.ruleId, 'CPD');
  assert.strictEqual(r.level, 'error');
  assert.strictEqual(r.message.text, '12 duplicated lines (53 tokens), also at src/A.java:4, src/B.java:20');
  assert.deepStrictEqual(r.locations, [
    { physicalLocation: { artifactLocation: { uri: 'src/copy/A.java' }, region: { startLine: 4, endLine: 15 } } },
  ]);
  assert.deepStrictEqual(
    r.relatedLocations.map((l) => l.physicalLocation.artifactLocation.uri),
    ['src/A.java', 'src/B.java'],
  );
});

test('cpd-report: no duplication is an empty SARIF run', () => {
  const sarif = toSarif(report(''), cwd);
  assert.strictEqual(sarif.version, '2.1.0');
  assert.deepStrictEqual(sarif.runs[0].results, []);
  assert.strictEqual(sarif.runs[0].tool.driver.name, 'CPD');
});
