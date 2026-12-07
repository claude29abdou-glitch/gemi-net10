import { NextResponse } from 'next/server';
import db from '@/lib/db';
import { getCurrentSession } from '@/lib/auth';
import { REFORM_CANDIDATE_STATES, sqlStateList } from '@/lib/equipment-states';

export async function GET() {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });
    }

    // Organization details
    const org = db.prepare(`
      SELECT institution_name, institution_name_fr, institution_name_ar,
             unit_name, unit_name_fr, unit_name_ar,
             managing_service, managing_service_fr, managing_service_ar,
             language_code
      FROM organization_profile WHERE singleton_key = 1
    `).get();

    // Summary counts
    const totalEquipment = db.prepare('SELECT COUNT(*) as count FROM equipment').get().count;
    const inService = db.prepare("SELECT COUNT(*) as count FROM equipment WHERE logistic_state = 'InService'").get().count;
    const inStock = db.prepare("SELECT COUNT(*) as count FROM equipment WHERE logistic_state = 'InStock'").get().count;
    const inRepair = db.prepare("SELECT COUNT(*) as count FROM equipment WHERE logistic_state IN ('InInternalRepair', 'InExternalRepair', 'AwaitingRepair')").get().count;
    const outOfService = db.prepare(`SELECT COUNT(*) as count FROM equipment WHERE technical_state IN (${sqlStateList(REFORM_CANDIDATE_STATES)})`).get().count;
    const documentsToApprove = db.prepare("SELECT COUNT(*) as count FROM accounting_documents WHERE status IN ('Executed', 'Approved') AND sent_at IS NULL").get().count;
    const totalMovements = db.prepare('SELECT COUNT(*) as count FROM accounting_movements').get().count;

    // Technical state breakdown
    const technicalBreakdown = db.prepare(`
      SELECT technical_state, COUNT(*) as count 
      FROM equipment 
      GROUP BY technical_state
    `).all();

    // Categories breakdown
    const categoryBreakdown = db.prepare(`
      SELECT c.id AS category_id, c.code AS category_code, c.name as category_name,
             COALESCE(c.name_fr, c.name) as category_name_fr,
             COALESCE(c.name_ar, c.name) as category_name_ar,
             COUNT(e.id) as count
      FROM equipment_categories c
      LEFT JOIN equipment e ON c.id = e.category_id
      GROUP BY c.id
      ORDER BY count DESC
    `).all();

    // Recent movements
    const recentMovements = db.prepare(`
      SELECT m.*, e.inventory_number, e.designation, u.display_name as actor_name
      FROM accounting_movements m
      JOIN equipment e ON m.equipment_id = e.id
      LEFT JOIN users u ON m.actor_user_id = u.id
      ORDER BY m.occurred_at DESC
      LIMIT 6
    `).all();

    // Pending documents
    const pendingDocuments = db.prepare(`
      SELECT d.*, u1.name as source_unit_name, u2.name as target_unit_name
      FROM accounting_documents d
      LEFT JOIN organizational_units u1 ON d.source_unit_id = u1.id
      LEFT JOIN organizational_units u2 ON d.target_unit_id = u2.id
      WHERE d.status IN ('Executed', 'Approved') AND d.sent_at IS NULL
      ORDER BY d.issued_at DESC
      LIMIT 5
    `).all();

    return NextResponse.json({
      organization: org,
      summary: {
        totalEquipment,
        inService,
        inStock,
        inRepair,
        outOfService,
        documentsToApprove,
        totalMovements,
      },
      technicalBreakdown,
      categoryBreakdown,
      recentMovements,
      pendingDocuments,
    });
  } catch (error) {
    console.error('Dashboard API error:', error);
    return NextResponse.json({ error: 'تعذر جلب إحصائيات لوحة التحكم' }, { status: 500 });
  }
}
