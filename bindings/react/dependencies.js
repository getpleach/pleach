'use strict';
// The dependencies a package.json declares, for verify's warning about new ones.

const MANIFEST = 'package.json';
const FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];

// A version from the registry is not part of the name. Any other source (git, URL, alias, path) is: it is another
// package. Without its commit or its version, so that an update is not a new package.
function dependencies(text) {
  const manifest = JSON.parse(text);
  return FIELDS.flatMap((field) => Object.entries(manifest[field] ?? {})).map(([name, spec]) =>
    /[:/]/.test(spec) ? `${name} (${spec.replace(/#.*$/, '').replace(/^(npm:.+)@.*$/, '$1')})` : name);
}

module.exports = { MANIFEST, dependencies };
