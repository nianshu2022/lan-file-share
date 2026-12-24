#!/usr/bin/env node
'use strict';

/**
 * Zero-dependency CommonJS bundler & Node.js SEA (Single Executable Application) config generator.
 * Packs src/** + node_modules/** into dist/sea-bundle.cjs and registers public/** as embedded SEA assets.
 */

const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const ENTRY_FILE = path.join(ROOT_DIR, 'src', 'index.js');

const builtinList = new Set([
  ...Module.builtinModules,
  ...Module.builtinModules.map((m) => (m.startsWith('node:') ? m.slice(5) : `node:${m}`))
]);

function isNodeBuiltin(spec) {
  return spec.startsWith('node:') || builtinList.has(spec) || (typeof Module.isBuiltin === 'function' && Module.isBuiltin(spec));
}

const modules = new Map(); // absPath -> { id, code, deps: Map<rawReq, depId> }
let nextId = 1;

function normalizeRelId(absPath) {
  return path.relative(ROOT_DIR, absPath).replace(/\\/g, '/');
}

function extractRequireSpecifiers(source) {
  // Strip single-line and multi-line comments so commented require() calls are ignored
  const stripped = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  const specs = new Set();
  const re = /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  let match;
  while ((match = re.exec(stripped)) !== null) {
    specs.add(match[1]);
  }
  return Array.from(specs);
}

function collectModule(absPath) {
  const realAbs = fs.realpathSync(absPath);
  if (modules.has(realAbs)) {
    return modules.get(realAbs).id;
  }

  const id = nextId++;
  const rawCode = fs.readFileSync(realAbs, 'utf8');
  const isJson = realAbs.endsWith('.json');
  const code = isJson ? `module.exports = ${rawCode.trim()};\n` : rawCode;

  const record = {
    id,
    relPath: normalizeRelId(realAbs),
    code,
    deps: {}
  };
  modules.set(realAbs, record);

  if (!isJson) {
    const customRequire = Module.createRequire(realAbs);
    const specs = extractRequireSpecifiers(code);
    for (const spec of specs) {
      if (isNodeBuiltin(spec)) continue;
      const resolved = customRequire.resolve(spec);
      if (isNodeBuiltin(resolved)) continue;
      record.deps[spec] = collectModule(resolved);
    }
  }

  return id;
}

function collectPublicAssets(dir, prefix = 'public') {
  const assets = {};
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const key = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      Object.assign(assets, collectPublicAssets(full, key));
    } else if (entry.isFile()) {
      assets[key] = full;
    }
  }
  return assets;
}

function buildBundle() {
  if (!fs.existsSync(DIST_DIR)) {
    fs.mkdirSync(DIST_DIR, { recursive: true });
  }

  const entryId = collectModule(ENTRY_FILE);

  const moduleEntriesCode = Array.from(modules.values())
    .map((m) => {
      const depsJson = JSON.stringify(m.deps);
      return `${m.id}: [function(require, module, exports, __filename, __dirname) {\n${m.code}\n}, ${depsJson}, ${JSON.stringify(m.relPath)}]`;
    })
    .join(',\n');

  const bundleSource = `'use strict';
(function() {
  const nativeRequire = require;
  const path = nativeRequire('path');
  const execDir = path.dirname(process.execPath);
  const registry = {
${moduleEntriesCode}
  };
  const cache = {};

  function load(id) {
    if (cache[id]) return cache[id].exports;
    const tuple = registry[id];
    if (!tuple) throw new Error('Bundled module not found: ' + id);
    const [fn, depMap, relPath] = tuple;
    const mod = { exports: {} };
    cache[id] = mod;

    function localRequire(spec) {
      if (Object.prototype.hasOwnProperty.call(depMap, spec)) {
        return load(depMap[spec]);
      }
      return nativeRequire(spec);
    }

    const fakeFilename = path.join(execDir, relPath);
    const fakeDirname = path.dirname(fakeFilename);
    fn(localRequire, mod, mod.exports, fakeFilename, fakeDirname);
    return mod.exports;
  }

  load(${entryId});
})();
`;

  const bundlePath = path.join(DIST_DIR, 'sea-bundle.cjs');
  fs.writeFileSync(bundlePath, bundleSource, 'utf8');

  const seaConfig = {
    main: bundlePath,
    output: path.join(DIST_DIR, 'sea-prep.blob'),
    disableExperimentalSEAWarning: true,
    useSnapshot: false,
    useCodeCache: false,
    assets: collectPublicAssets(PUBLIC_DIR)
  };

  const seaConfigPath = path.join(DIST_DIR, 'sea-config.json');
  fs.writeFileSync(seaConfigPath, JSON.stringify(seaConfig, null, 2), 'utf8');

  console.log(`[SEA Bundle] Packed ${modules.size} modules -> ${bundlePath}`);
  console.log(`[SEA Config] Registered ${Object.keys(seaConfig.assets).length} static assets -> ${seaConfigPath}`);
}

buildBundle();
