import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const staging = path.resolve(process.argv[2] || path.join(root, 'dist', 'offline-staging'));
const runtime = path.join(staging, 'app', 'server.js');
const seed = path.join(staging, 'seed', 'gemi-seed.db');
assert.ok(fs.existsSync(runtime) && fs.existsSync(seed), 'Installer staging is not ready');
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gemi-staged-runtime-'));
const database = path.join(directory, 'gemi.db');
fs.copyFileSync(seed, database);
const listener = net.createServer();
await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve));
const port = listener.address().port;
await new Promise((resolve) => listener.close(resolve));
const server = spawn(process.execPath, [runtime], { cwd: path.dirname(runtime),
  env: { ...process.env, NODE_ENV: 'production', HOSTNAME: '127.0.0.1', PORT: String(port),
    DATABASE_PATH: database, ADMIN_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), GEMI_DISABLE_AUTO_TASKS: '1' },
  stdio: ['ignore', 'pipe', 'pipe'] });
let logs = '';
server.stdout.on('data', (data) => { logs += data; });
server.stderr.on('data', (data) => { logs += data; });
const origin = `http://127.0.0.1:${port}`;
try {
  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) throw new Error(logs);
    try { ready = (await fetch(`${origin}/api/organization-profile`)).ok; } catch { /* starting */ }
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  assert.ok(ready, logs);
  assert.equal((await fetch(`${origin}/login`)).status, 200);
  const icon = await fetch(`${origin}/gemi-icon.png`);
  assert.equal(icon.status, 200);
  assert.ok((await icon.arrayBuffer()).byteLength > 1000);
  const login = await fetch(`${origin}/api/auth/login`, { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: '' }) });
  assert.equal(login.status, 200);
  assert.equal((await login.json()).mustChangePassword, true);
  console.log('Staged offline runtime: login, first-run admin, API and icon passed');
} finally {
  server.kill();
  await new Promise((resolve) => { if (server.exitCode !== null) return resolve(); server.once('exit', resolve); setTimeout(resolve, 3000).unref(); });
  fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
