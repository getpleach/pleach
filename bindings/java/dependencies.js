'use strict';
// The dependencies a pom.xml declares, for verify's warning about new ones: every groupId:artifactId pair, so
// plugins, the parent and annotation processors too (they run code in the build).

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MANIFEST = 'pom.xml';

// shortcut: reads tags, not XML: properties are not resolved and CDATA is not read; upgrade when Pleach can take an XML parser.
function dependencies(text) {
  const found = new Set();
  const stack = [{}]; // one object per open element
  for (const [, close, tag, selfClosing, value] of text.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(\/?)([\w.:-]+)[^>]*?(\/?)>([^<]*)/g)) {
    if (close) {
      const { groupId, artifactId } = stack.length > 1 ? stack.pop() : {};
      // Not the project's own name, nor what it excludes.
      if (!artifactId || tag === 'project' || tag === 'exclusion') continue;
      const group = groupId ?? (tag === 'plugin' ? 'org.apache.maven.plugins' : undefined);
      found.add(group ? `${group}:${artifactId}` : artifactId);
    } else if (!selfClosing) {
      if (tag === 'groupId' || tag === 'artifactId') stack.at(-1)[tag] = value.trim();
      stack.push({});
    }
  }
  return [...found];
}

// Maven Central, or the mirror that ~/.m2/settings.xml puts in front of it, so that a private artifact's name stays there.
// shortcut: the first mirror of *, external:* or central, read with a regex; profiles and pom <repositories> are not read.
function repository() {
  try {
    const xml = fs.readFileSync(path.join(os.homedir(), '.m2', 'settings.xml'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    for (const [, mirror] of xml.matchAll(/<mirror>([\s\S]*?)<\/mirror>/g)) {
      const of = mirror.match(/<mirrorOf>([^<]*)<\/mirrorOf>/)?.[1] ?? '';
      const url = mirror.match(/<url>([^<]*)<\/url>/)?.[1]?.trim();
      if (url && of.split(',').some((s) => ['*', 'external:*', 'central'].includes(s.trim()))) return url.endsWith('/') ? url : `${url}/`;
    }
  } catch {
    // no settings.xml: Maven Central
  }
  return 'https://repo1.maven.org/maven2/';
}

// Whether the artifact exists. Central has no first-publication date to read cheaply, and its namespaces are verified.
async function lookup(name, root, get) {
  const [group, artifact] = name.split(':');
  if (!artifact) return { status: 'unchecked', reason: 'no groupId' };
  if (name.includes('${')) return { status: 'unchecked', reason: 'a property, not resolved' };
  const repo = new URL(repository());
  const { status } = await get(new URL(`${group.split('.').map(encodeURIComponent).join('/')}/${encodeURIComponent(artifact)}/maven-metadata.xml`, repo));
  if (status === 404) return { status: 'missing', registry: repo.host };
  if (status !== 200) return { status: 'unchecked', registry: repo.host, reason: `${repo.host} answered ${status}` };
  return { status: 'found', registry: repo.host };
}

module.exports = { MANIFEST, dependencies, lookup };
