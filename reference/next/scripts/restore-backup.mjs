import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(projectRoot);
const input = process.argv[2];
if (!input) throw new Error('Usage: npm run db:restore -- C:\\path\\to\\backup.db');
const sourcePath = path.resolve(input);
if (path.extname(sourcePath).toLowerCase() !== '.db') throw new Error('Choose a .db backup file');
if (!fs.existsSync(sourcePath)) throw new Error('Backup file not found');

const port = Number(process.env.LOGECI_PORT || 3005);
const serverRunning = await new Promise((resolve) => {
  const socket = net.createConnection({ host: '127.0.0.1', port });
  socket.setTimeout(1000);
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('timeout', () => { socket.destroy(); resolve(false); });
  socket.once('error', () => resolve(false));
});
if (serverRunning) throw new Error(`Stop LOGECI on port ${port} before restoring a backup`);

const requiredTables = ['organization_profile', 'users', 'equipment', 'consumables', 'accounting_documents'];
function verifyDatabase(filePath) {
  const candidate = new Database(filePath, { readonly: true, fileMustExist: true });
  try {
    if (candidate.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('Backup integrity check failed');
    const tables = new Set(candidate.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name));
    if (requiredTables.some((name) => !tables.has(name))) throw new Error('The selected file is not a LOGECI database');
  } finally {
    candidate.close();
  }
}
verifyDatabase(sourcePath);

const { default: db, DB_PATH } = await import('../src/lib/db.js');
if (path.resolve(DB_PATH).toLowerCase() === sourcePath.toLowerCase()) {
  db.close();
  throw new Error('The backup file must differ from the active database');
}

const databaseDirectory = path.dirname(DB_PATH);
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const safetyDirectory = path.join(databaseDirectory, 'backups');
fs.mkdirSync(safetyDirectory, { recursive: true });
const safetyPath = path.join(safetyDirectory, `logeci-before-restore-${stamp}.db`);
const rollbackPath = `${DB_PATH}.before-restore-${stamp}`;
const candidatePath = `${DB_PATH}.restore-candidate-${stamp}`;

try {
  await db.backup(safetyPath);
  verifyDatabase(safetyPath);
  const checkpoint = db.pragma('wal_checkpoint(TRUNCATE)')[0];
  if (checkpoint?.busy) throw new Error('Database is still in use; stop all LOGECI processes');
} finally {
  db.close();
}

fs.copyFileSync(sourcePath, candidatePath, fs.constants.COPYFILE_EXCL);
verifyDatabase(candidatePath);
const movedSidecars = [];
let movedMain = false;
try {
  fs.renameSync(DB_PATH, rollbackPath);
  movedMain = true;
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${DB_PATH}${suffix}`;
    if (fs.existsSync(sidecar)) {
      fs.renameSync(sidecar, `${rollbackPath}${suffix}`);
      movedSidecars.push(suffix);
    }
  }
  fs.renameSync(candidatePath, DB_PATH);
} catch (error) {
  if (movedMain && !fs.existsSync(DB_PATH)) fs.renameSync(rollbackPath, DB_PATH);
  for (const suffix of movedSidecars) {
    if (!fs.existsSync(`${DB_PATH}${suffix}`)) fs.renameSync(`${rollbackPath}${suffix}`, `${DB_PATH}${suffix}`);
  }
  throw error;
}

console.log(`Backup restored: ${DB_PATH}`);
console.log(`Safety backup: ${safetyPath}`);
console.log(`Previous database: ${rollbackPath}`);
