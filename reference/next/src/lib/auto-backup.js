// Automatic daily backup made by the running GEMI server itself (the installed app has no
// scheduled task). One file per day, "logeci-auto-YYYY-MM-DD.db", in the configured backup
// folder; only the most recent AUTO_BACKUP_KEEP files are kept.
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import db from '@/lib/db';
import { resolveBackupDir } from '@/lib/backup-dir';

export const AUTO_BACKUP_KEEP = Math.max(1, Number.parseInt(process.env.GEMI_AUTO_BACKUP_KEEP, 10) || 30);
const PREFIX = 'logeci-auto-';
const PATTERN = /^logeci-auto-\d{4}-\d{2}-\d{2}\.db$/;
const FIRST_CHECK_DELAY_MS = 60 * 1000;
const CHECK_EVERY_MS = 60 * 60 * 1000;

const state = globalThis.__gemiAutoBackup || (globalThis.__gemiAutoBackup = { timer: null, running: false, lastError: null });

function localDate(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function listAutoBackups(dir) {
  try {
    return fs.readdirSync(dir).filter((name) => PATTERN.test(name)).sort();
  } catch {
    return [];
  }
}

// Creates today's backup if it does not exist yet. Returns its path, or null if already done.
export async function runDailyBackupIfNeeded() {
  if (state.running) return null;
  state.running = true;
  try {
    const dir = resolveBackupDir();
    const target = path.join(dir, `${PREFIX}${localDate()}.db`);
    if (fs.existsSync(target)) return null;

    const temporary = `${target}.partial`;
    const removeTemporary = () => {
      for (const file of [temporary, `${temporary}-wal`, `${temporary}-shm`]) fs.rmSync(file, { force: true });
    };
    removeTemporary();
    await db.backup(temporary);
    // Switch the copy to a self-contained single file (no -wal / -shm companions), then check it.
    const check = new Database(temporary, { fileMustExist: true });
    try {
      check.pragma('journal_mode = DELETE');
      if (check.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('contrôle d’intégrité échoué');
    } finally {
      check.close();
    }
    fs.renameSync(temporary, target);
    for (const file of [`${temporary}-wal`, `${temporary}-shm`]) fs.rmSync(file, { force: true });

    for (const old of listAutoBackups(dir).slice(0, -AUTO_BACKUP_KEEP)) {
      fs.rmSync(path.join(dir, old), { force: true });
    }
    state.lastError = null;
    return target;
  } catch (error) {
    state.lastError = `${new Date().toISOString()} — ${error.message}`;
    console.error('Sauvegarde automatique :', error.message);
    return null;
  } finally {
    state.running = false;
  }
}

export function autoBackupStatus() {
  let dir = null;
  try { dir = resolveBackupDir(); } catch { /* reported below */ }
  const files = dir ? listAutoBackups(dir) : [];
  const last = files.at(-1) || null;
  let lastAt = null;
  if (last) {
    try { lastAt = fs.statSync(path.join(dir, last)).mtime.toISOString(); } catch { /* ignore */ }
  }
  return { directory: dir, keep: AUTO_BACKUP_KEEP, count: files.length, last_file: last, last_at: lastAt, last_error: state.lastError };
}

export function startAutoBackup() {
  if (state.timer) return;
  const tick = async () => {
    await runDailyBackupIfNeeded();
    state.timer = setTimeout(tick, CHECK_EVERY_MS);
    state.timer.unref?.();
  };
  state.timer = setTimeout(tick, FIRST_CHECK_DELAY_MS);
  state.timer.unref?.();
}
