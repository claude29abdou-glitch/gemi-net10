// Stored SQL Server synchronisation settings. The SQL Server password is encrypted with
// AES-256-GCM using a random key kept in app_secrets (never synchronised, never sent to
// the browser).

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import db, { DB_PATH } from '@/lib/db';
import { SYNC_DIRECTIONS } from './engine.js';

db.exec(`
  CREATE TABLE IF NOT EXISTS sync_config (
    singleton_key INTEGER PRIMARY KEY CHECK (singleton_key = 1),
    enabled INTEGER NOT NULL DEFAULT 0,
    server TEXT NOT NULL DEFAULT '',
    port INTEGER NOT NULL DEFAULT 1433,
    instance_name TEXT NOT NULL DEFAULT '',
    database_name TEXT NOT NULL DEFAULT '',
    schema_name TEXT NOT NULL DEFAULT 'dbo',
    username TEXT NOT NULL DEFAULT '',
    password_enc TEXT NOT NULL DEFAULT '',
    encrypt INTEGER NOT NULL DEFAULT 1,
    trust_server_certificate INTEGER NOT NULL DEFAULT 1,
    direction TEXT NOT NULL DEFAULT 'push',
    last_sync_at TEXT,
    last_status TEXT,
    last_message TEXT,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS sync_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    direction TEXT NOT NULL,
    status TEXT NOT NULL,
    summary_json TEXT,
    error TEXT,
    user_id TEXT
  );
`);

function encryptionKey() {
  let row = db.prepare("SELECT value FROM app_secrets WHERE name = 'sync_encryption_key'").get();
  if (!row) {
    db.prepare("INSERT OR IGNORE INTO app_secrets (name, value) VALUES ('sync_encryption_key', ?)")
      .run(crypto.randomBytes(32).toString('base64'));
    row = db.prepare("SELECT value FROM app_secrets WHERE name = 'sync_encryption_key'").get();
  }
  return Buffer.from(row.value, 'base64');
}

function encrypt(text) {
  if (!text) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':');
}

function decrypt(payload) {
  if (!payload) return '';
  const [version, iv, tag, data] = payload.split(':');
  if (version !== 'v1') throw new Error('Mot de passe SQL Server illisible : ressaisissez-le.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}

function storedRow() {
  return db.prepare('SELECT * FROM sync_config WHERE singleton_key = 1').get() || null;
}

// Public view: safe to send to the (admin) browser.
export function getSyncConfigPublic() {
  const row = storedRow();
  const base = {
    enabled: false, server: '', port: 1433, instance_name: '', database_name: '', schema_name: 'dbo',
    username: '', encrypt: true, trust_server_certificate: true, direction: 'push',
    last_sync_at: null, last_status: null, last_message: null,
  };
  if (!row) return { ...base, has_password: false };
  const { password_enc: passwordEnc, singleton_key: _key, updated_at: _updated, ...rest } = row;
  return {
    ...base,
    ...rest,
    enabled: Boolean(row.enabled),
    encrypt: Boolean(row.encrypt),
    trust_server_certificate: Boolean(row.trust_server_certificate),
    has_password: Boolean(passwordEnc),
  };
}

// Full config with the decrypted password, for the server side only.
export function getSyncConfigWithSecret() {
  const row = storedRow();
  if (!row) return null;
  return { ...row, password: decrypt(row.password_enc) };
}

const IDENT = /^[A-Za-z0-9_\-.$ ]{1,128}$/;

export function validateSyncInput(input, { requirePassword }) {
  const cleaned = {
    enabled: Boolean(input.enabled),
    server: String(input.server || '').trim(),
    port: Number.parseInt(input.port, 10) || 1433,
    instance_name: String(input.instance_name || '').trim(),
    database_name: String(input.database_name || '').trim(),
    schema_name: String(input.schema_name || 'dbo').trim() || 'dbo',
    username: String(input.username || '').trim(),
    encrypt: input.encrypt !== false,
    trust_server_certificate: input.trust_server_certificate !== false,
    direction: String(input.direction || 'push'),
  };
  if (!cleaned.server) throw new Error('Indiquez le serveur SQL Server.');
  if (!/^[A-Za-z0-9_.\-]+$/.test(cleaned.server)) throw new Error('Nom de serveur invalide (lettres, chiffres, point, tiret).');
  if (cleaned.port < 1 || cleaned.port > 65535) throw new Error('Port invalide.');
  if (cleaned.instance_name && !IDENT.test(cleaned.instance_name)) throw new Error('Nom d’instance invalide.');
  if (!cleaned.database_name || !IDENT.test(cleaned.database_name)) throw new Error('Nom de base de données invalide.');
  if (!IDENT.test(cleaned.schema_name)) throw new Error('Nom de schéma invalide.');
  if (!cleaned.username) throw new Error('Indiquez l’identifiant SQL Server.');
  if (!SYNC_DIRECTIONS.includes(cleaned.direction)) throw new Error('Direction de synchronisation invalide.');
  if (requirePassword && !input.password) throw new Error('Indiquez le mot de passe SQL Server.');
  return cleaned;
}

export function saveSyncConfig(input) {
  const existing = storedRow();
  const cleaned = validateSyncInput(input, { requirePassword: !existing?.password_enc });
  const passwordEnc = input.password ? encrypt(input.password) : (existing?.password_enc || '');
  db.prepare(`
    INSERT INTO sync_config (
      singleton_key, enabled, server, port, instance_name, database_name, schema_name, username,
      password_enc, encrypt, trust_server_certificate, direction, updated_at
    ) VALUES (1, @enabled, @server, @port, @instance_name, @database_name, @schema_name, @username,
      @password_enc, @encrypt, @trust_server_certificate, @direction, CURRENT_TIMESTAMP)
    ON CONFLICT(singleton_key) DO UPDATE SET
      enabled = excluded.enabled, server = excluded.server, port = excluded.port,
      instance_name = excluded.instance_name, database_name = excluded.database_name,
      schema_name = excluded.schema_name, username = excluded.username,
      password_enc = excluded.password_enc, encrypt = excluded.encrypt,
      trust_server_certificate = excluded.trust_server_certificate,
      direction = excluded.direction, updated_at = CURRENT_TIMESTAMP
  `).run({
    ...cleaned,
    enabled: cleaned.enabled ? 1 : 0,
    encrypt: cleaned.encrypt ? 1 : 0,
    trust_server_certificate: cleaned.trust_server_certificate ? 1 : 0,
    password_enc: passwordEnc,
  });
  return getSyncConfigPublic();
}

// Merge a form (possibly without password) with the stored secret, for "test connection".
export function configForTest(input) {
  const stored = storedRow();
  const cleaned = validateSyncInput(input, { requirePassword: !stored?.password_enc });
  return { ...cleaned, password: input.password || decrypt(stored?.password_enc || '') };
}

export function recordSyncResult({ status, message }) {
  db.prepare(`
    UPDATE sync_config SET last_sync_at = ?, last_status = ?, last_message = ? WHERE singleton_key = 1
  `).run(new Date().toISOString(), status, message);
}

export function listSyncRuns(limit = 10) {
  return db.prepare('SELECT * FROM sync_runs ORDER BY id DESC LIMIT ?').all(limit).map((run) => ({
    ...run,
    summary: run.summary_json ? JSON.parse(run.summary_json) : null,
  }));
}

export function startSyncRun(direction, userId) {
  return db.prepare('INSERT INTO sync_runs (started_at, direction, status, user_id) VALUES (?, ?, ?, ?)')
    .run(new Date().toISOString(), direction, 'running', userId).lastInsertRowid;
}

export function finishSyncRun(id, { status, summary, error }) {
  db.prepare('UPDATE sync_runs SET finished_at = ?, status = ?, summary_json = ?, error = ? WHERE id = ?')
    .run(new Date().toISOString(), status, summary ? JSON.stringify(summary) : null, error || null, id);
}

// Safety copy of SQLite before a synchronisation writes into it. Keeps the 5 most recent.
export async function backupBeforeSync(backupDir) {
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(backupDir, `logeci-avant-synchro-${stamp}.db`);
  await db.backup(target);
  const old = fs.readdirSync(backupDir)
    .filter((name) => /^logeci-avant-synchro-.*\.db$/.test(name))
    .sort()
    .reverse()
    .slice(5);
  for (const name of old) fs.rmSync(path.join(backupDir, name), { force: true });
  return target;
}

export const DEFAULT_BACKUP_DIR = path.join(path.dirname(DB_PATH), 'backups');
