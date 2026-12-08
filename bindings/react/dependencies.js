'use strict';
// The dependencies a package.json declares, for verify's warning about new ones, and where npm would fetch each from.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MANIFEST = 'package.json';
const FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];

// A version from the registry is not part of the name. Any other source (git, URL, alias, path) is: it is another
// package. Without its commit or its version, so that an update is not a new package.
function dependencies(text) {
  const manifest = JSON.parse(text);
  return FIELDS.flatMap((field) => Object.entries(manifest[field] ?? {})).map(([name, spec]) =>
    /[:/]/.test(spec) ? `${name} (${spec.replace(/#.*$/, '').replace(/^(npm:.+)@.*$/, '$1')})` : name);
}

// npm's settings that pick a registry: the user's .npmrc, then the project's, then npm_config_registry; ${VAR} expanded.
// shortcut: reads key=value lines only, not npm's global config nor npm_config_@scope:registry; upgrade if a project needs them.
function npmrc(root) {
  const read = (file) => {
    try {
      return fs.readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.match(/^\s*([^#;\s][^=]*?)\s*=\s*(.*?)\s*$/)).filter(Boolean)
        .map(([, k, v]) => [k, v.replace(/\$\{(\w+)\}/g, (_, name) => process.env[name] ?? '')]);
    } catch {
      return [];
    }
  };
  return Object.fromEntries([...read(path.join(os.homedir(), '.npmrc')), ...read(path.join(root, '.npmrc')),
    ...(process.env.npm_config_registry ? [['registry', process.env.npm_config_registry]] : [])]);
}

// Asks the registry npm would use, so that a private package's name does not go to the public one.
// `get` (from verify) fetches with a timeout and a size cap: text is null past the cap.
async function lookup(entry, root, get) {
  const alias = entry.match(/ \(npm:(.+)\)$/);
  if (entry.includes(' (') && !alias) return { status: 'unchecked', reason: 'not from a registry' };
  const name = alias ? alias[1] : entry;
  const settings = npmrc(root);
  const scope = name.startsWith('@') && name.split('/')[0];
  const registry = new URL((scope && settings[`${scope}:registry`]) || settings.registry || 'https://registry.npmjs.org/');
  if (!registry.pathname.endsWith('/')) registry.pathname += '/';
  const at = registry.host;
  const { status, text } = await get(new URL(name.startsWith('@') ? `@${encodeURIComponent(name.slice(1))}` : encodeURIComponent(name), registry));
  if (status === 404) return { status: 'missing', registry: at };
  if (status !== 200) return { status: 'unchecked', registry: at, reason: `${at} answered ${status}` };
  // Past the size cap the package has hundreds of versions: not a new one.
  const created = text === null ? undefined : JSON.parse(text).time?.created;
  return { status: 'found', registry: at, ...(created && { firstPublished: created }) };
}

module.exports = { MANIFEST, dependencies, lookup };
