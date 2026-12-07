// Crée (ou réinitialise) un compte administrateur de test dans la base de développement GEMI_MVC\data\gemi.db.
// Mot de passe haché en scrypt exactement comme lib/auth.js (scrypt$<sel hex>$<hash hex>, N=16384, r=8, p=1, 64 octets),
// donc reconnu par la version .NET comme par la version Next.js.
// Usage (depuis GEMI_MVC) : node tools\create-test-admin.mjs [identifiant] [mot de passe]
import crypto from 'crypto';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const modulesDir = path.resolve(root, '..', 'code', 'node_modules');
const require = createRequire(path.join(modulesDir, 'noop.js'));
const Database = require('better-sqlite3');

const username = process.argv[2] || 'admin_test';
const password = process.argv[3] || '12345678';
const dbPath = path.join(root, 'data', 'gemi.db');

const salt = crypto.randomBytes(16).toString('hex');
const hash = `scrypt$${salt}$${crypto.scryptSync(password, salt, 64).toString('hex')}`;

const db = new Database(dbPath);
db.pragma('busy_timeout = 5000');
const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
let userId = existing?.id;
if (existing) {
  db.prepare(`UPDATE users SET password_hash = ?, role = 'ADMIN', is_active = 1, must_change_password = 0,
    updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(hash, existing.id);
  console.log(`Compte « ${username} » existant : mot de passe réinitialisé, rôle ADMIN, compte actif.`);
} else {
  const id = `user-${crypto.randomUUID()}`;
  userId = id;
  db.prepare(`INSERT INTO users (id, username, display_name, password_hash, must_change_password, role, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, 0, 'ADMIN', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`).run(id, username, 'Administrateur de test', hash);
  console.log(`Compte administrateur « ${username} » créé (id ${id}).`);
}
// Verrouillage anti-force brute éventuel levé pour ce compte.
const lockTable = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'security_lockouts'").get();
if (lockTable) {
  db.prepare('DELETE FROM security_lockouts WHERE user_id = ?').run(userId);
}
console.log(`Base : ${dbPath}`);
db.close();
