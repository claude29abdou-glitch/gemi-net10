import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(projectRoot);
const { default: db, DB_PATH } = await import('../src/lib/db.js');

try {
  const org = db.prepare('SELECT backup_directory FROM organization_profile WHERE singleton_key = 1').get();
  let backupDirectory = process.env.LOGECI_BACKUP_DIR || org?.backup_directory || path.join(path.dirname(DB_PATH), 'backups');
  try {
    fs.mkdirSync(backupDirectory, { recursive: true });
  } catch (error) {
    if (process.env.LOGECI_BACKUP_DIR) throw error;
    backupDirectory = path.join(path.dirname(DB_PATH), 'backups');
    fs.mkdirSync(backupDirectory, { recursive: true });
    console.warn(`Configured backup directory unavailable; using ${backupDirectory}`);
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDirectory, `logeci-daily-${stamp}.db`);
  await db.backup(backupPath);
  const backup = new Database(backupPath, { readonly: true, fileMustExist: true });
  try {
    if (backup.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('Backup integrity check failed');
  } finally {
    backup.close();
  }
  console.log(`Backup created: ${backupPath}`);
} finally {
  db.close();
}
