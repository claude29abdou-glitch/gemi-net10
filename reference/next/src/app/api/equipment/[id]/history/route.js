import { NextResponse } from 'next/server';
import db from '@/lib/db';
import { getCurrentSession } from '@/lib/auth';

export async function GET(req, { params }) {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });
    }

    const { id } = await params;

    const movements = db.prepare(`
      SELECT m.*, u.display_name as actor_name
      FROM accounting_movements m
      LEFT JOIN users u ON m.actor_user_id = u.id
      WHERE m.equipment_id = ?
      ORDER BY m.occurred_at DESC
    `).all(id);

    const managementChanges = db.prepare(`
      SELECT h.*, u.display_name AS actor_name
      FROM equipment_management_history h
      LEFT JOIN users u ON u.id = h.actor_user_id
      WHERE h.equipment_id = ? ORDER BY h.changed_at DESC
    `).all(id);

    return NextResponse.json({ movements, managementChanges });
  } catch (error) {
    console.error('Equipment history error:', error);
    return NextResponse.json({ error: 'تعذر جلب سجل حركات العتاد' }, { status: 500 });
  }
}
