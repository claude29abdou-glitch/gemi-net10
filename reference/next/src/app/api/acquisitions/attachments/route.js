import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import db, { logAudit } from '@/lib/db';
import { canPerform, getCurrentSession } from '@/lib/auth';
import { ACQ_UPLOADS_URL, ensureAcqUploadsDir, resolveAcqUploadFile } from '@/lib/uploads-dir';

const makeId = (prefix) => `${prefix}-${randomUUID()}`;
const clean = (val) => String(val ?? '').trim();


export async function GET(req) {
  try {
    const session = await getCurrentSession();
    if (!session) return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const orderId = clean(searchParams.get('order_id'));
    const attachmentId = clean(searchParams.get('id'));

    if (attachmentId) {
      const attachment = db.prepare('SELECT * FROM acquisition_attachments WHERE id = ?').get(attachmentId);
      if (!attachment) return NextResponse.json({ error: 'الملف المرفق غير موجود' }, { status: 404 });
      return NextResponse.json({ attachment });
    }

    if (orderId) {
      const attachments = db.prepare('SELECT * FROM acquisition_attachments WHERE order_id = ? ORDER BY created_at DESC').all(orderId);
      return NextResponse.json({ attachments });
    }

    return NextResponse.json({ error: 'معرف ملف التحقيق مطلوب' }, { status: 400 });
  } catch (error) {
    console.error('Acquisition attachments GET error:', error);
    return NextResponse.json({ error: 'تعذر جلب المرفقات' }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const session = await getCurrentSession();
    if (!session) return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });

    const formData = await req.formData();
    const file = formData.get('file');
    const orderId = clean(formData.get('order_id'));
    const step = clean(formData.get('step')) || 'general';
    const notes = clean(formData.get('notes'));

    if (!orderId) {
      return NextResponse.json({ error: 'معرف ملف التحقيق مطلوب' }, { status: 400 });
    }

    const order = db.prepare('SELECT id, kind, reference_number FROM acquisition_orders WHERE id = ?').get(orderId);
    if (!order) {
      return NextResponse.json({ error: 'ملف التحقيق غير موجود' }, { status: 404 });
    }

    const requiredPermission = order.kind === 'consumable' ? 'consumables' : 'equipment';
    if (!canPerform(session, requiredPermission)) {
      return NextResponse.json({ error: 'ليس لديك صلاحية إرفاق وثائق في هذا القسم' }, { status: 403 });
    }

    if (!file || typeof file === 'string' || !file.name) {
      return NextResponse.json({ error: 'يرجى اختيار ملف صالح للتحميل' }, { status: 400 });
    }

    if (file.size > 30 * 1024 * 1024) {
      return NextResponse.json({ error: 'حجم الملف يجب ألا يتجاوز 30 ميغابايت' }, { status: 400 });
    }

    const id = makeId('att');
    const originalName = file.name;
    const ext = path.extname(originalName).toLowerCase();
    const safeBaseName = path.basename(originalName, ext).replace(/[^a-zA-Z0-9_\-\u0600-\u06FF]/g, '_').slice(0, 50);
    const fileName = `${id}_${safeBaseName}${ext}`;
    // Stored in the data folder (writable), served by app/uploads/acquisitions/[name]/route.js
    const filePathOnDisk = path.join(ensureAcqUploadsDir(), fileName);

    const buffer = Buffer.from(await file.arrayBuffer());
    fs.writeFileSync(filePathOnDisk, buffer);

    const publicPath = `${ACQ_UPLOADS_URL}${fileName}`;

    db.prepare(`
      INSERT INTO acquisition_attachments (id, order_id, step, file_name, file_path, file_size, file_type, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      orderId,
      step,
      originalName,
      publicPath,
      file.size,
      file.type || ext,
      notes || null
    );

    logAudit(session.userId, 'UPLOAD_ACQUISITION_ATTACHMENT', 'AcquisitionAttachment', id, {
      order_id: orderId,
      step,
      file_name: originalName,
      file_size: file.size,
    });

    const attachment = db.prepare('SELECT * FROM acquisition_attachments WHERE id = ?').get(id);

    return NextResponse.json({
      success: true,
      message: 'تم تحميل وإرفاق الوثيقة الممسوحة بنجاح',
      attachment,
    });
  } catch (error) {
    console.error('Acquisition attachments POST error:', error);
    return NextResponse.json({ error: error.message || 'حدث خطأ أثناء تحميل الملف' }, { status: 500 });
  }
}

export async function DELETE(req) {
  try {
    const session = await getCurrentSession();
    if (!session) return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const id = clean(searchParams.get('id'));

    if (!id) return NextResponse.json({ error: 'معرف المرفق مطلوب' }, { status: 400 });

    const attachment = db.prepare(`
      SELECT a.*, o.kind, o.reference_number
      FROM acquisition_attachments a
      JOIN acquisition_orders o ON o.id = a.order_id
      WHERE a.id = ?
    `).get(id);

    if (!attachment) {
      return NextResponse.json({ error: 'الملف المرفق غير موجود' }, { status: 404 });
    }

    const requiredPermission = attachment.kind === 'consumable' ? 'consumables' : 'equipment';
    if (!canPerform(session, requiredPermission)) {
      return NextResponse.json({ error: 'ليس لديك صلاحية حذف هذه الوثيقة' }, { status: 403 });
    }

    // Try deleting from disk
    try {
      const diskPath = resolveAcqUploadFile(attachment.file_path);
      if (diskPath) {
        fs.unlinkSync(diskPath);
      }
    } catch (fsErr) {
      console.warn('Could not remove file from disk:', fsErr.message);
    }

    db.prepare('DELETE FROM acquisition_attachments WHERE id = ?').run(id);

    logAudit(session.userId, 'DELETE_ACQUISITION_ATTACHMENT', 'AcquisitionAttachment', id, {
      order_id: attachment.order_id,
      file_name: attachment.file_name,
    });

    return NextResponse.json({
      success: true,
      message: 'تم حذف الوثيقة المرفقة بنجاح',
    });
  } catch (error) {
    console.error('Acquisition attachments DELETE error:', error);
    return NextResponse.json({ error: 'تعذر حذف الوثيقة المرفقة' }, { status: 500 });
  }
}
