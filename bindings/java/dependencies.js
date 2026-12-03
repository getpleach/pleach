'use strict';
// The dependencies a pom.xml declares, for verify's warning about new ones: every groupId:artifactId pair, so
// plugins, the parent and annotation processors too (they run code in the build).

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

module.exports = { MANIFEST, dependencies };
