import { NextResponse } from 'next/server';
import db from '@/lib/db';
import { canPerform, getCurrentSession } from '@/lib/auth';

export async function GET(req) {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });
    }
    if (!canPerform(session, 'audit')) {
      return NextResponse.json({ error: 'ليس لديك صلاحية الاطلاع على سجل التدقيق' }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const search = (searchParams.get('search') || '').trim();
    const action = searchParams.get('action') || '';
    const limit = Math.min(Number(searchParams.get('limit')) || 100, 500);

    let query = `
      SELECT 
        a.*,
        u.username,
        u.display_name,
        u.role
      FROM audit_logs a
      LEFT JOIN users u ON a.user_id = u.id
      WHERE 1=1
    `;
    const params = [];

    if (search) {
      query += ` AND (a.details LIKE ? OR a.action LIKE ? OR u.display_name LIKE ? OR a.entity_id LIKE ?)`;
      const p = `%${search}%`;
      params.push(p, p, p, p);
    }

    if (action) {
      query += ` AND a.action = ?`;
      params.push(action);
    }

    query += ` ORDER BY a.created_at DESC LIMIT ?`;
    params.push(limit);

    const logs = db.prepare(query).all(...params);

    return NextResponse.json({ logs });
  } catch (error) {
    console.error('Audit logs error:', error);
    return NextResponse.json({ error: 'تعذر جلب سجل الرقابة والتتبع' }, { status: 500 });
  }
}
