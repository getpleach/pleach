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
