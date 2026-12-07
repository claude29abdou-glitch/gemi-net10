// Exercises the first-run path used by the Windows installer, on a disposable database.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'gemi-fresh-install-'));
const databasePath = path.join(temp, 'data', 'gemi.db');
const seed = spawnSync(process.execPath, [path.join(root, 'scripts', 'build-seed-db.mjs'), databasePath], { cwd: root, encoding: 'utf8' });
assert.equal(seed.status, 0, seed.stderr || seed.stdout);

const listener = net.createServer();
await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve));
const port = listener.address().port;
await new Promise((resolve) => listener.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), 'start', '-p', String(port), '-H', '127.0.0.1'], {
  cwd: root,
  env: { ...process.env, NODE_ENV: 'production', DATABASE_PATH: databasePath,
    ADMIN_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), GEMI_DISABLE_AUTO_TASKS: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let logs = '';
server.stdout.on('data', (chunk) => { logs += chunk; });
server.stderr.on('data', (chunk) => { logs += chunk; });

async function post(route, body, cookie) {
  return fetch(`${origin}${route}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });
}

try {
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (server.exitCode !== null) throw new Error(`Server exited: ${logs}`);
    try { ready = (await fetch(`${origin}/api/organization-profile`)).ok; } catch { /* starting */ }
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert.ok(ready, logs);
  const loginPage = await fetch(`${origin}/login`);
  assert.equal(loginPage.status, 200);
  assert.match(loginPage.headers.get('content-type') || '', /text\/html/);
  for (const icon of ['gemi-icon.png', 'gemi-icon-32.png', 'gemi-icon-180.png']) {
    const response = await fetch(`${origin}/${icon}`);
    assert.equal(response.status, 200, `${icon} is missing from the production build`);
    assert.match(response.headers.get('content-type') || '', /image\/png/);
  }
  let profile = await (await fetch(`${origin}/api/organization-profile`)).json();
  assert.equal(profile.requires_initial_setup, true);
  assert.equal(profile.client_install_ready, false);
  let checkClient;
  if (process.platform === 'win32') {
    const configPath = path.join(temp, 'client.json');
    fs.writeFileSync(configPath, JSON.stringify({ server_address: '127.0.0.1', port }));
    checkClient = () => spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
      path.join(root, 'installer', 'Check-ClientReady.ps1'), '-ConfigPath', configPath], { encoding: 'utf8' });
    assert.equal(checkClient().status, 0, 'A reachable admin PC should allow client installation before account setup.');
    fs.writeFileSync(configPath, JSON.stringify({ server_address: '127.0.0.1', port: 1023 }));
    assert.equal(checkClient().status, 1, 'An invalid client port must be rejected.');
    fs.writeFileSync(configPath, JSON.stringify({ server_address: '127.0.0.1', port }));
  }

  const firstLogin = await post('/api/auth/login', { username: 'admin', password: '' });
  const firstLoginBody = await firstLogin.json();
  assert.equal(firstLogin.status, 200, JSON.stringify(firstLoginBody));
  assert.equal(firstLoginBody.mustChangePassword, true);
  const firstCookie = firstLogin.headers.get('set-cookie')?.split(';')[0];
  assert.ok(firstCookie);

  const changed = await post('/api/auth/change-password', {
    currentPassword: '', newPassword: 'FreshInstall123!', confirmPassword: 'FreshInstall123!',
  }, firstCookie);
  assert.equal(changed.status, 200, await changed.text());
  const adminCookie = changed.headers.get('set-cookie')?.split(';')[0];
  assert.ok(adminCookie);
  profile = await (await fetch(`${origin}/api/organization-profile`)).json();
  assert.equal(profile.requires_initial_setup, false);
  assert.equal(profile.client_install_ready, false);

  const user = await post('/api/settings', {
    action: 'save_user', username: 'poste1', display_name: 'Utilisateur poste 1',
    role: 'VIEWER', password: 'UserPass1234!', must_change_password: false, is_active: true,
  }, adminCookie);
  assert.equal(user.status, 200, await user.text());
  profile = await (await fetch(`${origin}/api/organization-profile`)).json();
  assert.equal(profile.client_install_ready, true);

  if (process.platform === 'win32') {
    assert.equal(checkClient().status, 0, 'The client installer should accept a configured admin PC.');
    const db = new Database(databasePath);
    db.prepare("UPDATE users SET is_active = 0 WHERE username = 'poste1'").run();
    db.close();
    assert.equal(checkClient().status, 0, 'Incomplete account setup should not prevent installing a client.');
  }

  console.log('Fresh install: empty admin login, password change, user role and client connectivity passed');
} finally {
  server.kill();
  await new Promise((resolve) => {
    if (server.exitCode !== null) { resolve(); return; }
    server.once('exit', resolve);
    setTimeout(resolve, 3000).unref();
  });
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
