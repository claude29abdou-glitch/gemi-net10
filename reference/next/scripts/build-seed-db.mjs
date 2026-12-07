// Build the installer database from the application schema and its built-in defaults.
// No data from this workspace's gemi.db is copied into a new installation.
// Usage: node scripts/build-seed-db.mjs <output.db>
import fs from 'node:fs';
import path from 'node:path';

if (!process.argv[2]) throw new Error('Usage: node scripts/build-seed-db.mjs <output.db>');
const outputPath = path.resolve(process.argv[2]);
fs.mkdirSync(path.dirname(outputPath), { recursive: true });
for (const suffix of ['', '-wal', '-shm', '-journal']) fs.rmSync(outputPath + suffix, { force: true });

process.env.DATABASE_PATH = outputPath;
const { default: db } = await import('../src/lib/db.js');

// Each installed PC chooses its own backup directory on first launch.
db.prepare("UPDATE organization_profile SET backup_directory = ''").run();
db.pragma('wal_checkpoint(TRUNCATE)');
db.pragma('journal_mode = DELETE');
db.exec('VACUUM');
if (db.pragma('integrity_check', { simple: true }) !== 'ok') {
  throw new Error('Starter database integrity check failed.');
}

const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get().n;
const admin = db.prepare("SELECT password_hash, must_change_password FROM users WHERE username = 'admin' AND role = 'ADMIN' AND is_active = 1").get();
const summary = {
  users: count('users'),
  equipment: count('equipment'),
  consumables: count('consumables'),
  documents: count('accounting_documents'),
  audit_logs: count('audit_logs'),
  services: count('organizational_units'),
  equipment_categories: count('equipment_categories'),
  consumable_categories: count('consumable_categories'),
};
db.close();
for (const suffix of ['-wal', '-shm']) fs.rmSync(outputPath + suffix, { force: true });

if (!admin || admin.password_hash || !admin.must_change_password ||
    summary.users !== 1 || summary.equipment || summary.consumables || summary.documents || summary.audit_logs) {
  throw new Error(`Starter database is not clean: ${JSON.stringify(summary)}`);
}
console.log(`Fresh starter database: ${outputPath}`);
console.log(JSON.stringify(summary));
