import fs from 'node:fs';
import path from 'node:path';
import { DB_PATH } from '@/lib/db';

// Uploaded acquisition documents are stored next to the database (writable data folder),
// never inside the application folder: once installed in Program Files it is read-only.
export const ACQ_UPLOADS_DIR = path.join(path.dirname(DB_PATH), 'uploads', 'acquisitions');

// Older versions stored them in public/uploads (still read for compatibility)
export const LEGACY_ACQ_UPLOADS_DIR = path.join(process.cwd(), 'public', 'uploads', 'acquisitions');

// Public URL prefix kept in acquisition_attachments.file_path
export const ACQ_UPLOADS_URL = '/uploads/acquisitions/';

export function ensureAcqUploadsDir() {
  fs.mkdirSync(ACQ_UPLOADS_DIR, { recursive: true });
  return ACQ_UPLOADS_DIR;
}

// Disk path of a stored attachment ("/uploads/acquisitions/x.pdf" or "x.pdf"), or null
export function resolveAcqUploadFile(fileOrUrl) {
  const name = path.basename(String(fileOrUrl || ''));
  if (!name || name === '.' || name === '..') return null;
  for (const dir of [ACQ_UPLOADS_DIR, LEGACY_ACQ_UPLOADS_DIR]) {
    const candidate = path.join(dir, name);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}
