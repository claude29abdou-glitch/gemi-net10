import { NextResponse } from 'next/server';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import db from '@/lib/db';
import { getCurrentSession } from '@/lib/auth';

export async function GET() {
  try {
    const session = await getCurrentSession();
    if (!session || session.role !== 'ADMIN') {
      return NextResponse.json({ error: 'فقط المسؤول يمكنه تنزيل قاعدة البيانات' }, { status: 403 });
    }

    const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'logeci-download-'));
    const backupPath = path.join(temporaryDirectory, 'snapshot.db');
    let fileBuffer;
    try {
      await db.backup(backupPath);
      fileBuffer = await fs.readFile(backupPath);
    } finally {
      await fs.rm(temporaryDirectory, { recursive: true, force: true });
    }
    const fileName = `logeci-database-${new Date().toISOString().slice(0, 10)}.db`;

    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Content-Type': 'application/octet-stream',
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('Backup download error:', error);
    return NextResponse.json({ error: 'حدث خطأ أثناء تنزيل النسخة الاحتياطية' }, { status: 500 });
  }
}
