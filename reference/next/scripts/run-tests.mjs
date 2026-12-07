// npm test — runs every test script, each on its own throw-away copy of the database, so the
// real gemi.db is never modified. Tests that call the HTTP API get their own temporary server
// (built app: run `npm run build` first).
//
//   npm test                 all tests
//   npm test -- c12 sync     only tests whose name contains "c12" or "sync"
//
// Source database copied for each test: $GEMI_TEST_SOURCE_DB, else ./gemi.db, else a new empty
// database (tests that need existing equipment / personnel are then reported as skipped).
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const filters = process.argv.slice(2).map((f) => f.toLowerCase());

const UNIT_TESTS = [
  'test-fresh-install',
  'test-annual-c7-and-maintenance-unit',
  'test-c11-print-lines',
  'test-c12-cancel-reuse', 'test-c12-display', 'test-composite-c12-lot', 'test-sync-engine',
  'test-import-roundtrip', 'test-location-persistence', 'test-workflow', 'test-component-actions',
  'test-reintegration', 'test-full-reintegration-cycle', 'test-stock-component-search',
  'test-existing-equipment-documents', 'test-date-format',
];
// Tests calling the API of a running server: [script, environment variable holding its URL]
const SERVER_TESTS = [
  ['test-document-editing', 'DOCUMENT_EDIT_TEST_BASE_URL'],
  ['test-c11-batch', 'C11_TEST_BASE_URL'],
  ['test-c11-reform', 'C11_TEST_BASE_URL'],
  ['test-c12-immediate', 'C12_TEST_BASE_URL'],
  ['test-security-backup', 'C12_TEST_BASE_URL'],
];

const selected = (name) => filters.length === 0 || filters.some((f) => name.toLowerCase().includes(f));
const sourceDb = [process.env.GEMI_TEST_SOURCE_DB, path.join(root, 'gemi.db')].find((p) => p && fs.existsSync(p)) || null;
const sessionSecret = crypto.randomBytes(32).toString('hex');

// Fresh folder with a copy of the source database, made safe for testing.
async function prepareDatabase() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gemi-test-'));
  const dbPath = path.join(dir, 'test.db');
  if (sourceDb) {
    const source = new Database(sourceDb, { readonly: true, fileMustExist: true });
    try { await source.backup(dbPath); } finally { source.close(); }
    const copy = new Database(dbPath);
    try {
      // Backups made during the tests stay in the temporary folder; no SQL Server synchronisation.
      try { copy.prepare('UPDATE organization_profile SET backup_directory = ?').run(path.join(dir, 'backups')); } catch { /* old schema */ }
      try { copy.prepare('UPDATE sync_config SET enabled = 0').run(); } catch { /* table absent */ }
      // API tests need an authenticated admin; the source installation may still
      // be at its mandatory first-password setup state.
      try {
        const admin = copy.prepare("SELECT id, password_hash, must_change_password FROM users WHERE role = 'ADMIN' AND is_active = 1 LIMIT 1").get();
        if (admin && (!admin.password_hash || admin.must_change_password)) {
          const salt = crypto.randomBytes(16).toString('hex');
          const hash = crypto.scryptSync('test-only-password', salt, 64).toString('hex');
          copy.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?')
            .run(`scrypt$${salt}$${hash}`, admin.id);
        }
      } catch { /* old schema */ }
    } finally {
      copy.close();
    }
  }
  return { dir, dbPath };
}

function run(command, args, { env, cwd = root, timeoutMs = 180000 } = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (d) => { output += d; });
    child.stderr.on('data', (d) => { output += d; });
    const timer = setTimeout(() => { output += '\n[timeout]'; child.kill(); }, timeoutMs);
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, output }); });
  });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function startServer(dbPath) {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), 'start', '-p', String(port), '-H', '127.0.0.1'], {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      DATABASE_PATH: dbPath,
      ADMIN_SESSION_SECRET: sessionSecret,
      GEMI_DISABLE_AUTO_TASKS: '1',
      NEXT_TELEMETRY_DISABLED: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw new Error(`Le serveur de test s'est arrêté :\n${log}`);
    try {
      const res = await fetch(`${url}/api/organization-profile`);
      if (res.ok) return { url, stop: () => child.kill() };
    } catch { /* not ready yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill();
  throw new Error(`Le serveur de test ne répond pas :\n${log}`);
}

const lastLines = (text, n = 12) => text.trim().split(/\r?\n/).slice(-n).map((l) => `      ${l}`).join('\n');
const results = [];

async function record(name, fn) {
  const started = Date.now();
  let status = 'passed';
  let details = '';
  try {
    const { code, output } = await fn();
    if (/test fixtures are required/i.test(output)) {
      status = 'skipped';
      details = 'données de test absentes (copiez une base contenant du matériel, du personnel et des consommables)';
    } else if (code !== 0) {
      status = 'failed';
      details = lastLines(output);
    }
  } catch (error) {
    status = 'failed';
    details = lastLines(String(error.message || error));
  }
  results.push({ name, status, seconds: (Date.now() - started) / 1000 });
  const mark = { passed: 'OK  ', failed: 'FAIL', skipped: 'SKIP' }[status];
  console.log(`${mark}  ${name.padEnd(32)} ${((Date.now() - started) / 1000).toFixed(1)}s`);
  if (details) console.log(status === 'failed' ? details : `      ${details}`);
}

console.log(`Base copiée pour chaque test : ${sourceDb || '(nouvelle base vide)'}\n`);

for (const name of UNIT_TESTS.filter(selected)) {
  await record(name, async () => {
    const { dir, dbPath } = await prepareDatabase();
    try {
      return await run(process.execPath, [path.join('scripts', `${name}.mjs`)], {
        env: { DATABASE_PATH: dbPath, ADMIN_SESSION_SECRET: sessionSecret },
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

const serverTests = SERVER_TESTS.filter(([name]) => selected(name));
if (serverTests.length > 0) {
  if (!fs.existsSync(path.join(root, '.next', 'BUILD_ID'))) {
    for (const [name] of serverTests) {
      results.push({ name, status: 'skipped' });
      console.log(`SKIP  ${name.padEnd(32)} application non compilée : lancez d'abord "npm run build"`);
    }
  } else {
    for (const [name, urlVariable] of serverTests) {
      await record(name, async () => {
        const { dir, dbPath } = await prepareDatabase();
        let server = null;
        try {
          server = await startServer(dbPath);
          return await run(process.execPath, [path.join('scripts', `${name}.mjs`)], {
            env: { DATABASE_PATH: dbPath, ADMIN_SESSION_SECRET: sessionSecret, [urlVariable]: server.url },
          });
        } finally {
          server?.stop();
          await new Promise((r) => setTimeout(r, 500));
          fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
        }
      });
    }
  }
}

const count = (status) => results.filter((r) => r.status === status).length;
console.log(`\n${count('passed')} réussi(s), ${count('failed')} échec(s), ${count('skipped')} ignoré(s)`);
process.exit(count('failed') > 0 ? 1 : 0);
