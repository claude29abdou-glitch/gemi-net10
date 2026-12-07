import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const databasePath = process.env.DATABASE_PATH;
const baseUrl = process.env.C12_TEST_BASE_URL;
if (!databasePath || !baseUrl || path.basename(databasePath).toLowerCase() === 'gemi.db') {
  throw new Error('An isolated DATABASE_PATH and C12_TEST_BASE_URL are required.');
}
const { createSessionToken, hashPassword } = await import('../src/lib/auth.js');
const db = new Database(databasePath);
const savedBackupPath = path.join(path.dirname(databasePath), 'test-download.db');

function testUser(role, suffix, mustChangePassword = 0) {
  const id = `test-${suffix}`;
  db.prepare(`
    INSERT OR REPLACE INTO users
      (id, username, display_name, password_hash, must_change_password, role, is_active)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `).run(id, id, id, hashPassword('OldPass123!'), mustChangePassword, role);
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
}

async function api(pathname, user, options = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    ...options,
    headers: {
      Cookie: `gemi_session=${createSessionToken(user)}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });
  return response;
}

try {
  const admin = db.prepare('SELECT * FROM users WHERE role = ? AND is_active = 1 LIMIT 1').get('ADMIN');
  const viewer = testUser('VIEWER', 'viewer');
  const keeper = testUser('STOREKEEPER', 'keeper');
  const technician = testUser('TECHNICIAN', 'technician');
  const accountant = testUser('MATERIAL_ACCOUNTANT', 'accountant');
  const bootstrap = testUser('VIEWER', 'bootstrap', 1);
  assert.ok(admin);

  assert.equal((await api('/api/documents', viewer)).status, 200);
  assert.equal((await api('/api/documents', viewer, { method: 'POST', body: '{}' })).status, 403);
  assert.equal((await api('/api/equipment', viewer, { method: 'POST', body: '{}' })).status, 403);
  assert.equal((await api('/api/consumables', viewer, { method: 'POST', body: '{}' })).status, 403);
  assert.equal((await api('/api/audit-logs', viewer)).status, 403);
  assert.deepEqual((await (await api('/api/settings', viewer)).json()).users, []);
  assert.equal((await (await api('/api/settings', viewer)).json()).organization.backup_directory, '');
  assert.equal((await api('/api/documents', keeper, { method: 'POST', body: '{}' })).status, 400);
  assert.equal((await api('/api/maintenance', keeper, { method: 'POST', body: '{}' })).status, 403);
  assert.equal((await api('/api/maintenance', technician, { method: 'POST', body: '{}' })).status, 400);
  assert.equal((await api('/api/equipment', technician, { method: 'POST', body: '{}' })).status, 403);
  assert.equal((await api('/api/audit-logs', accountant)).status, 200);

  assert.equal((await api('/api/dashboard', bootstrap)).status, 401);
  const bootstrapSettings = await (await api('/api/settings', bootstrap)).json();
  assert.equal(bootstrapSettings.passwordChangeRequired, true);
  assert.equal(bootstrapSettings.users, undefined);
  const bootstrapSession = await (await api('/api/auth/me', bootstrap)).json();
  assert.equal(bootstrapSession.user.mustChangePassword, true);
  const changed = await api('/api/auth/change-password', bootstrap, {
    method: 'POST',
    body: JSON.stringify({ currentPassword: 'OldPass123!', newPassword: 'NewPass456!', confirmPassword: 'NewPass456!' }),
  });
  assert.equal(changed.status, 200);
  const refreshedCookie = changed.headers.get('set-cookie')?.split(';')[0];
  assert.ok(refreshedCookie);
  assert.equal((await api('/api/dashboard', bootstrap)).status, 401);
  const afterChange = await fetch(`${baseUrl}/api/dashboard`, { headers: { Cookie: refreshedCookie } });
  assert.equal(afterChange.status, 200);

  const firstPage = await (await api('/api/documents?page=1&pageSize=5', admin)).json();
  const secondPage = await (await api('/api/documents?page=2&pageSize=5', admin)).json();
  assert.ok(firstPage.documents.length <= 5 && firstPage.total >= firstPage.documents.length);
  assert.ok(secondPage.documents.every((document) => !firstPage.documents.some((first) => first.id === document.id)));

  const downloaded = await api('/api/settings/backup/download', admin);
  assert.equal(downloaded.status, 200);
  fs.writeFileSync(savedBackupPath, Buffer.from(await downloaded.arrayBuffer()));
  const restored = new Database(savedBackupPath, { readonly: true, fileMustExist: true });
  try {
    assert.equal(restored.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal(restored.prepare('SELECT COUNT(*) AS count FROM users').get().count, db.prepare('SELECT COUNT(*) AS count FROM users').get().count);
  } finally {
    restored.close();
  }
  console.log('Role authorization, mandatory password change, pagination and WAL-safe download: passed');
} finally {
  db.close();
  if (fs.existsSync(savedBackupPath)) fs.unlinkSync(savedBackupPath);
}
