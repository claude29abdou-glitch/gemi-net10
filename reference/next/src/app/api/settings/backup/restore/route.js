import { NextResponse } from 'next/server';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import db, { DB_PATH, logAudit } from '@/lib/db';
import { getCurrentSession, verifyPassword } from '@/lib/auth';
import { resolveBackupDir } from '@/lib/backup-dir';

const REQUIRED_TABLES = ['organization_profile', 'users', 'equipment', 'consumables', 'accounting_documents'];
const SQLITE_HEADER = 'SQLite format 3\u0000';

function verifyDatabase(filePath) {
  const candidate = new Database(filePath, { readonly: true, fileMustExist: true });
  try {
    if (candidate.pragma('integrity_check', { simple: true }) !== 'ok') {
      throw new Error('Le fichier est endommagé (contrôle d’intégrité échoué).');
    }
    const tables = new Set(candidate.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name));
    if (REQUIRED_TABLES.some((name) => !tables.has(name))) {
      throw new Error('Ce fichier n’est pas une base LOGECI.');
    }
    if (!candidate.prepare("SELECT 1 FROM users WHERE role = 'ADMIN' LIMIT 1").get()) {
      throw new Error('La sauvegarde ne contient aucun compte administrateur.');
    }
  } finally {
    candidate.close();
  }
}

// Replaces the content of the active database with an uploaded .db backup.
// Admin only, password required, and a safety backup of the current data is written first.
export async function POST(req) {
  let tempDir = null;
  try {
    const session = await getCurrentSession();
    if (!session || session.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Seul un administrateur peut restaurer une sauvegarde. / الاسترجاع مخصص للمسؤول فقط.' }, { status: 403 });
    }

    const form = await req.formData();
    const file = form.get('file');
    const password = String(form.get('password') || '');
    if (!file || typeof file.arrayBuffer !== 'function') {
      return NextResponse.json({ error: 'Choisissez un fichier .db. / اختر ملف .db' }, { status: 400 });
    }
    if (path.extname(file.name || '').toLowerCase() !== '.db') {
      return NextResponse.json({ error: 'Le fichier doit avoir l’extension .db. / يجب أن يكون الملف بامتداد .db' }, { status: 400 });
    }

    const user = db.prepare('SELECT id, username, password_hash FROM users WHERE id = ?').get(session.userId);
    if (!user?.password_hash || !verifyPassword(password, user.password_hash)) {
      logAudit(session.userId, 'DATABASE_RESTORE_DENIED', 'Database', null, { reason: 'wrong_password' });
      return NextResponse.json({ error: 'Mot de passe incorrect. / كلمة المرور غير صحيحة.' }, { status: 403 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.length < 512 || buffer.subarray(0, 16).toString('latin1') !== SQLITE_HEADER) {
      return NextResponse.json({ error: 'Ce fichier n’est pas une base SQLite valide. / الملف ليس قاعدة SQLite صالحة.' }, { status: 400 });
    }

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'logeci-restore-'));
    const candidatePath = path.join(tempDir, 'candidate.db');
    fs.writeFileSync(candidatePath, buffer);
    try {
      verifyDatabase(candidatePath);
    } catch (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    // Safety backup of the current data: if it cannot be written, nothing is replaced.
    const backupDir = resolveBackupDir();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const safetyPath = path.join(backupDir, `logeci-avant-restauration-${stamp}.db`);
    await db.backup(safetyPath);
    if (!fs.existsSync(safetyPath) || fs.statSync(safetyPath).size === 0) {
      throw new Error('La sauvegarde de sécurité a échoué : restauration annulée.');
    }

    // SQLite online backup from the uploaded file into the live database file:
    // the open connection sees the restored content immediately.
    const source = new Database(candidatePath, { readonly: true });
    try {
      await source.backup(DB_PATH);
    } finally {
      source.close();
    }
    db.pragma('wal_checkpoint(TRUNCATE)');

    // The audit row goes into the restored database; the user id may not exist there.
    try {
      const actor = db.prepare('SELECT id FROM users WHERE id = ?').get(session.userId) ? session.userId : null;
      logAudit(actor, 'DATABASE_RESTORE', 'Database', null, { file: file.name, safety_backup: safetyPath, by: user.username });
    } catch (error) {
      console.error('Restore audit log failed:', error);
    }

    return NextResponse.json({
      success: true,
      safetyPath,
      message: `Sauvegarde restaurée. Copie de sécurité de l’ancienne base : ${safetyPath}. Redémarrez LOGECI puis reconnectez-vous.`,
    });
  } catch (error) {
    console.error('Database restore error:', error);
    return NextResponse.json({ error: error.message || 'Échec de la restauration' }, { status: 500 });
  } finally {
    if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
