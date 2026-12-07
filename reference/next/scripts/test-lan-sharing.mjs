// Smoke test on this PC: the production server binds to its LAN interface,
// and three HTTP sessions (admin + two users) read the same database.
// This cannot replace a test from separate physical PCs and their firewall.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = path.join(root, 'gemi.db');
const standalone = path.join(root, '.next', 'standalone', 'server.js');
if (!fs.existsSync(standalone)) throw new Error('Lancez npm run build avant ce test.');
const interfaces = Object.entries(os.networkInterfaces())
  .filter(([name]) => !/vEthernet|WSL|VMware|VirtualBox|VBox|Loopback|Docker|TAP-|Tailscale|ZeroTier/i.test(name))
  .flatMap(([, entries]) => entries || [])
  .filter((entry) => entry.family === 'IPv4' && !entry.internal && !entry.address.startsWith('169.254.'));
if (!interfaces.length) throw new Error('Aucune interface LAN physique disponible pour le test.');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'gemi-lan-'));
const dbPath = path.join(temp, 'lan-test.db');
const source = new Database(sourcePath, { readonly: true, fileMustExist: true });
await source.backup(dbPath);
source.close();
const db = new Database(dbPath);
const salt = crypto.randomBytes(16).toString('hex');
const password = crypto.randomBytes(16).toString('hex');
const hash = `scrypt$${salt}$${crypto.scryptSync(password, salt, 64).toString('hex')}`;
db.prepare("UPDATE users SET password_hash = ?, must_change_password = 0 WHERE username = 'admin'").run(hash);
for (const name of ['lan-user-1', 'lan-user-2']) {
  db.prepare('INSERT OR REPLACE INTO users (id, username, display_name, password_hash, role, is_active, must_change_password) VALUES (?, ?, ?, ?, ?, 1, 0)')
    .run(name, name, name, hash, 'VIEWER');
}
db.close();

const listener = net.createServer();
await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve));
const port = listener.address().port;
await new Promise((resolve) => listener.close(resolve));
const server = spawn(process.execPath, [standalone], {
  cwd: path.dirname(standalone),
  env: { ...process.env, NODE_ENV: 'production', HOSTNAME: '0.0.0.0', PORT: String(port),
    DATABASE_PATH: dbPath, ADMIN_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), GEMI_DISABLE_AUTO_TASKS: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let logs = '';
server.stdout.on('data', (chunk) => { logs += chunk; });
server.stderr.on('data', (chunk) => { logs += chunk; });

const request = async (origin, username) => {
  const login = await fetch(`${origin}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(login.status, 200, `${username}: ${await login.text()}`);
  const cookie = login.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie, `${username}: session cookie missing`);
  const me = await fetch(`${origin}/api/auth/me`, { headers: { Cookie: cookie } });
  assert.equal(me.status, 200);
  const identity = (await me.json()).user;
  assert.equal(identity.username, username);
  return cookie;
};

try {
  const local = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) throw new Error(`Serveur arrêté : ${logs}`);
    try { if ((await fetch(`${local}/api/organization-profile`)).ok) break; } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const adminCookie = await request(local, 'admin');
  let lan = null;
  for (const entry of interfaces) {
    const candidate = `http://${entry.address}:${port}`;
    try {
      const response = await fetch(`${candidate}/api/organization-profile`, { signal: AbortSignal.timeout(2000) });
      if (response.ok) { lan = candidate; break; }
    } catch { /* another interface may be reachable */ }
  }
  assert.ok(lan, 'Le serveur ne répond sur aucune adresse LAN physique de ce PC.');
  const readiness = await fetch(`${lan}/api/organization-profile`);
  assert.equal((await readiness.json()).client_install_ready, true, 'Le poste client doit pouvoir vérifier que les comptes ont été créés.');
  const liveDb = new Database(dbPath);
  try {
    liveDb.prepare("UPDATE users SET is_active = 0 WHERE role <> 'ADMIN'").run();
    const noUsers = await fetch(`${lan}/api/organization-profile`);
    assert.equal((await noUsers.json()).client_install_ready, false, 'Un PC sans compte utilisateur actif ne doit pas autoriser une installation cliente.');
    liveDb.prepare("UPDATE users SET is_active = 1 WHERE username IN ('lan-user-1', 'lan-user-2')").run();
  } finally {
    liveDb.close();
  }
  const user1Cookie = await request(lan, 'lan-user-1');
  const user2Cookie = await request(lan, 'lan-user-2');
  const forbidden = await fetch(`${lan}/api/settings/connection`, { headers: { Cookie: user1Cookie } });
  assert.equal(forbidden.status, 403);
  const adminSettings = await fetch(`${local}/api/settings/connection`, { headers: { Cookie: adminCookie } });
  assert.equal(adminSettings.status, 200);
  const secondUser = await fetch(`${lan}/api/auth/me`, { headers: { Cookie: user2Cookie } });
  assert.equal((await secondUser.json()).user.username, 'lan-user-2');
  console.log(`LAN sharing: admin + 2 users authenticated on ${lan}; same server, role checks passed`);
} finally {
  server.kill();
  await new Promise((resolve) => {
    if (server.exitCode !== null) { resolve(); return; }
    server.once('exit', resolve);
    setTimeout(resolve, 3000).unref();
  });
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
