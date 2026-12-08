'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const java = require('../bindings/java/dependencies');
const react = require('../bindings/react/dependencies');

test('pom.xml: dependencies, plugins, parent and annotation processors; not the project, exclusions or comments', () => {
  const pom = `<?xml version="1.0"?>
    <project xmlns="http://maven.apache.org/POM/4.0.0">
      <parent><groupId>p</groupId><artifactId>parent</artifactId><relativePath/></parent>
      <groupId>me</groupId><artifactId>app</artifactId>
      <!-- <dependency><groupId>c</groupId><artifactId>commented</artifactId></dependency> -->
      <dependencies><dependency>
        <artifactId>reversed</artifactId><version>1</version><groupId> g </groupId>
        <exclusions><exclusion><groupId>x</groupId><artifactId>excluded</artifactId></exclusion></exclusions>
      </dependency></dependencies>
      <build><plugins><plugin><artifactId>maven-jar-plugin</artifactId>
        <configuration><annotationProcessorPaths><path><groupId>a</groupId><artifactId>processor</artifactId></path></annotationProcessorPaths></configuration>
        <dependencies><dependency><groupId>i</groupId><artifactId>inner</artifactId></dependency></dependencies>
      </plugin></plugins></build>
    </project>`;
  assert.deepStrictEqual(java.dependencies(pom), ['p:parent', 'g:reversed', 'a:processor', 'i:inner', 'org.apache.maven.plugins:maven-jar-plugin']);
});

test('package.json: a source that is not the registry is part of the name, its version is not', () => {
  const names = (dependencies) => react.dependencies(JSON.stringify({ dependencies }));
  assert.deepStrictEqual(names({ a: '^1.0.0 || 2', b: 'latest' }), ['a', 'b']);
  assert.deepStrictEqual(names({ a: 'npm:@x/y@1.0.0', b: 'npm:@x/y', c: 'github:o/r#abc' }), ['a (npm:@x/y)', 'b (npm:@x/y)', 'c (github:o/r)']);
  assert.deepStrictEqual(react.dependencies('{}'), []);
});

// lookup gets verify's `get`; here a fake that records the URL asked and answers from a table.
const fakeGet = (answers) => {
  const asked = [];
  const get = async (url) => {
    asked.push(String(url));
    return answers[String(url)] ?? { status: 404, text: null };
  };
  return { asked, get };
};
const withHome = async (files, fn) => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pleach-home-'));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pleach-root-'));
  for (const [file, text] of Object.entries(files)) {
    const at = file.startsWith('~/') ? path.join(home, file.slice(2)) : path.join(root, file);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.writeFileSync(at, text);
  }
  const saved = { HOME: process.env.HOME, npm_config_registry: process.env.npm_config_registry, TOKEN: process.env.TOKEN };
  process.env.HOME = home;
  delete process.env.npm_config_registry;
  try {
    return await fn(root);
  } finally {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
};

test('npm lookup: the registry npm would use, a scope first; aliases looked up by their target', async () => {
  await withHome({ '~/.npmrc': 'registry=https://user.example/npm\n', '.npmrc': '@corp:registry=https://corp.example/${TOKEN}/\n' }, async (root) => {
    process.env.TOKEN = 't';
    const { asked, get } = fakeGet({
      'https://user.example/npm/a': { status: 200, text: JSON.stringify({ time: { created: '2020-01-01T00:00:00Z' } }) },
      'https://corp.example/t/@corp%2Fb': { status: 200, text: '{}' },
    });
    assert.deepStrictEqual(await react.lookup('x (npm:a)', root, get), { status: 'found', registry: 'user.example', firstPublished: '2020-01-01T00:00:00Z' });
    assert.deepStrictEqual(await react.lookup('@corp/b', root, get), { status: 'found', registry: 'corp.example' });
    assert.deepStrictEqual(await react.lookup('gone', root, get), { status: 'missing', registry: 'user.example' });
    assert.deepStrictEqual(asked, ['https://user.example/npm/a', 'https://corp.example/t/@corp%2Fb', 'https://user.example/npm/gone']);
    process.env.npm_config_registry = 'https://env.example/';
    assert.strictEqual((await react.lookup('a', root, get)).registry, 'env.example');
  });
});

test('npm lookup: not from a registry, an error status, or a document past the size cap', async () => {
  await withHome({}, async (root) => {
    const { asked, get } = fakeGet({
      'https://registry.npmjs.org/big': { status: 200, text: null },
      'https://registry.npmjs.org/private': { status: 401, text: null },
    });
    assert.deepStrictEqual(await react.lookup('c (github:o/r)', root, get), { status: 'unchecked', reason: 'not from a registry' });
    assert.deepStrictEqual(await react.lookup('big', root, get), { status: 'found', registry: 'registry.npmjs.org' });
    assert.deepStrictEqual(await react.lookup('private', root, get), { status: 'unchecked', registry: 'registry.npmjs.org', reason: 'registry.npmjs.org answered 401' });
    assert.deepStrictEqual(asked, ['https://registry.npmjs.org/big', 'https://registry.npmjs.org/private']);
  });
});

test('Maven lookup: Central, or the mirror of central in ~/.m2/settings.xml; no groupId or a property is unchecked', async () => {
  await withHome({}, async (root) => {
    const { asked, get } = fakeGet({ 'https://repo1.maven.org/maven2/org/junit/junit-bom/maven-metadata.xml': { status: 200, text: '<m/>' } });
    assert.deepStrictEqual(await java.lookup('org.junit:junit-bom', root, get), { status: 'found', registry: 'repo1.maven.org' });
    assert.deepStrictEqual(await java.lookup('a', root, get), { status: 'unchecked', reason: 'no groupId' });
    assert.deepStrictEqual(await java.lookup('${g}:a', root, get), { status: 'unchecked', reason: 'a property, not resolved' });
    assert.strictEqual(asked.length, 1);
  });
  const settings = '<settings><mirrors><!-- <mirror><mirrorOf>*</mirrorOf><url>https://no.example</url></mirror> -->'
    + '<mirror><mirrorOf>other</mirrorOf><url>https://other.example</url></mirror>'
    + '<mirror><mirrorOf>external:*, central</mirrorOf><url> https://nexus.example/repo </url></mirror></mirrors></settings>';
  await withHome({ '~/.m2/settings.xml': settings }, async (root) => {
    const { asked, get } = fakeGet({});
    assert.deepStrictEqual(await java.lookup('g.h:a', root, get), { status: 'missing', registry: 'nexus.example' });
    assert.deepStrictEqual(asked, ['https://nexus.example/repo/g/h/a/maven-metadata.xml']);
  });
});
