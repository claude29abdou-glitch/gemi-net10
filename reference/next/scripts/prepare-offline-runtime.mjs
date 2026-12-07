import fs from 'node:fs';
import path from 'node:path';

const projectRoot = path.resolve(import.meta.dirname, '..');
const stagingRoot = path.resolve(process.argv[2] || '');
if (!process.argv[2]) throw new Error('Usage: node prepare-offline-runtime.mjs <staging-directory>');

const standaloneRoot = path.join(projectRoot, '.next', 'standalone');
const sourceModules = path.join(projectRoot, 'node_modules');
const appRoot = path.join(stagingRoot, 'app');
if (!fs.existsSync(path.join(standaloneRoot, 'server.js'))) {
  throw new Error('Production standalone build is missing. Run npm run build first.');
}

fs.mkdirSync(stagingRoot, { recursive: true });
fs.cpSync(standaloneRoot, appRoot, {
  recursive: true,
  dereference: false,
  filter(source) {
    const relative = path.relative(standaloneRoot, source).toLowerCase();
    return relative !== 'node_modules' && relative !== 'gemi.db'
      && relative !== 'gemi.db-wal' && relative !== 'gemi.db-shm';
  },
});
fs.cpSync(path.join(projectRoot, '.next', 'static'), path.join(appRoot, '.next', 'static'), {
  recursive: true,
});
fs.cpSync(path.join(projectRoot, 'public'), path.join(appRoot, 'public'), {
  recursive: true,
  // Never ship data from this machine: uploaded documents, or SQL exports generated from the
  // development database (public/ is served without login).
  filter: (source) => {
    const relative = path.relative(path.join(projectRoot, 'public'), source).toLowerCase();
    return !relative.startsWith('uploads') && !relative.startsWith('sqlserver');
  },
});

// This workspace uses a shared junction for node_modules. Next's standalone
// output otherwise copies that junction and would depend on another project.
// Copy the production dependency graph into a genuine local directory.
const rootPackage = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
const queued = Object.keys(rootPackage.dependencies || {});
const copied = new Set();
while (queued.length > 0) {
  const name = queued.shift();
  if (copied.has(name)) continue;
  const source = path.join(sourceModules, ...name.split('/'));
  const metadataPath = path.join(source, 'package.json');
  if (!fs.existsSync(metadataPath)) throw new Error(`Required offline dependency is missing: ${name}`);

  const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
  const target = path.join(appRoot, 'node_modules', ...name.split('/'));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(source, target, { recursive: true, dereference: true });
  copied.add(name);

  // Dependencies of this package and of the packages nested in its own node_modules
  // (e.g. tedious/node_modules/readable-stream needs the hoisted "process" package).
  for (const meta of [metadata, ...nestedPackageMetadata(source)]) {
    for (const dependency of Object.keys(meta.dependencies || {})) {
      if (fs.existsSync(path.join(sourceModules, ...dependency.split('/'), 'package.json'))) queued.push(dependency);
    }
    for (const dependency of Object.keys(meta.optionalDependencies || {})) {
      const optionalPath = path.join(sourceModules, ...dependency.split('/'), 'package.json');
      if (fs.existsSync(optionalPath)) queued.push(dependency);
    }
  }
}

function nestedPackageMetadata(packageDir) {
  const found = [];
  const walk = (modulesDir) => {
    if (!fs.existsSync(modulesDir)) return;
    for (const entry of fs.readdirSync(modulesDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const dirs = entry.name.startsWith('@')
        ? fs.readdirSync(path.join(modulesDir, entry.name), { withFileTypes: true })
          .filter((sub) => sub.isDirectory()).map((sub) => path.join(modulesDir, entry.name, sub.name))
        : [path.join(modulesDir, entry.name)];
      for (const dir of dirs) {
        const metaPath = path.join(dir, 'package.json');
        if (fs.existsSync(metaPath)) found.push(JSON.parse(fs.readFileSync(metaPath, 'utf8')));
        walk(path.join(dir, 'node_modules'));
      }
    }
  };
  walk(path.join(packageDir, 'node_modules'));
  return found;
}

const nodeModulesPath = path.join(appRoot, 'node_modules');
if (fs.lstatSync(nodeModulesPath).isSymbolicLink()) {
  throw new Error('Offline staging still contains a node_modules junction.');
}
if (fs.existsSync(path.join(appRoot, 'gemi.db'))) {
  throw new Error('The live database must never be embedded in the installer.');
}
// imports/ holds local source data (organisation charts, purchase lists): never ship it.
const embeddedImports = fs.readdirSync(appRoot, { recursive: true })
  .filter((name) => !String(name).includes('node_modules') && /(^|[\\/])imports([\\/]|$)/i.test(String(name)));
if (embeddedImports.length > 0) {
  throw new Error(`Local import files must never be embedded in the installer: ${embeddedImports.slice(0, 5).join(', ')}`);
}
const embeddedDatabases =fs.readdirSync(appRoot, { recursive: true })
  .filter((name) => !String(name).includes('node_modules') && /\.(db|db-wal|db-shm|sqlite)$|setup-code\.txt$|session\.secret$/i.test(String(name)));
if (embeddedDatabases.length > 0) {
  throw new Error(`Data files must never be embedded in the installer: ${embeddedDatabases.join(', ')}`);
}

console.log(`Prepared standalone runtime with ${copied.size} local packages.`);
console.log(`Staging directory: ${stagingRoot}`);
