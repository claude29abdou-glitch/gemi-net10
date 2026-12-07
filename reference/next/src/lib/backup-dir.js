import fs from 'node:fs';
import path from 'node:path';
import db, { DB_PATH } from '@/lib/db';

// Backup folder configured in the organisation profile, or <data folder>/backups when the
// configured one cannot be created (e.g. missing drive).
export function resolveBackupDir() {
  const org = db.prepare('SELECT backup_directory FROM organization_profile WHERE singleton_key = 1').get();
  const localBackupDir = path.join(path.dirname(DB_PATH), 'backups');
  let backupDir = org?.backup_directory || localBackupDir;
  try {
    fs.mkdirSync(backupDir, { recursive: true });
  } catch {
    backupDir = localBackupDir;
    fs.mkdirSync(backupDir, { recursive: true });
  }
  return backupDir;
}
