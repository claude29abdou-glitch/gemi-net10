import { NextResponse } from 'next/server';
import db from '@/lib/db';
import { getCurrentSession } from '@/lib/auth';

export async function GET(req) {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const unitId = searchParams.get('unitId');

    // Organization info
    const org = db.prepare('SELECT * FROM organization_profile WHERE singleton_key = 1').get();

    if (!unitId) {
      // List all units that hold equipment with their counts
      const unitsWithCounts = db.prepare(`
        SELECT 
          u.id, 
          u.code, 
          u.name, 
          u.is_accounting_entity,
          COUNT(e.id) as equipment_count
        FROM organizational_units u
        LEFT JOIN equipment e ON e.custodian_unit_id = u.id AND e.logistic_state != 'OutOfService'
        GROUP BY u.id
        ORDER BY equipment_count DESC, u.name ASC
      `).all();

      return NextResponse.json({ org, units: unitsWithCounts });
    }

    // Get specific unit
    const unit = db.prepare('SELECT * FROM organizational_units WHERE id = ?').get(unitId);
    if (!unit) {
      return NextResponse.json({ error: 'الوحدة المطلوبة غير موجودة' }, { status: 404 });
    }

    // Get equipment currently held by this unit (excluding decommissioned ones)
    const equipmentList = db.prepare(`
      SELECT 
        e.*,
        c.name as category_name,
        COALESCE(c.name_fr, c.name) as category_name_fr,
        COALESCE(c.name_ar, c.name) as category_name_ar,
        c.code as category_code,
        CASE 
          WHEN e.logistic_state = 'InService' THEN 'موزع'
          WHEN w.id = 'wh-cons-02' OR w.name = 'المخزن 2' THEN 'المخزن 2'
          ELSE COALESCE(w.name_ar, w.name, 'المخزن الرئيسي')
        END as location_name,
        CASE 
          WHEN e.logistic_state = 'InService' THEN 'موزع'
          WHEN w.id = 'wh-cons-02' OR w.name = 'المخزن 2' THEN 'المخزن 2'
          ELSE COALESCE(w.name_ar, w.name, 'المخزن الرئيسي')
        END as location_name_ar,
        CASE 
          WHEN e.logistic_state = 'InService' THEN 'Déployé'
          WHEN w.id = 'wh-cons-02' OR w.name = 'المخزن 2' THEN 'Magasin 2'
          ELSE COALESCE(w.name_fr, 'Magasin Principal')
        END as location_name_fr,
        w.name as warehouse_name,
        COALESCE(w.name_ar, w.name) as warehouse_name_ar,
        COALESCE(w.name_fr, CASE WHEN w.id = 'wh-cons-02' OR w.name = 'المخزن 2' THEN 'Magasin 2' ELSE 'Magasin Principal' END) as warehouse_name_fr
      FROM equipment e
      JOIN equipment_categories c ON e.category_id = c.id
      JOIN storage_locations l ON e.location_id = l.id
      JOIN warehouses w ON l.warehouse_id = w.id
      WHERE e.custodian_unit_id = ? AND e.logistic_state != 'OutOfService'
      ORDER BY c.name ASC, e.inventory_number ASC
    `).all(unitId);

    return NextResponse.json({
      org,
      unit,
      equipment: equipmentList,
      totalCount: equipmentList.length,
      generatedAt: new Date().toISOString()
    });
  } catch (error) {
    console.error('Fiche U1 error:', error);
    return NextResponse.json({ error: 'تعذر توليد بيانات بطاقة الحيازة U1' }, { status: 500 });
  }
}
