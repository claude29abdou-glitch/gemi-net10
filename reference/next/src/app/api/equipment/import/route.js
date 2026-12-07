import { NextResponse } from 'next/server';
import { getCurrentSession } from '@/lib/auth';
import { importEquipmentWithC11 } from '@/lib/equipment-import';
import { importEquipmentOnly } from '@/lib/equipment-only-import';

// Import from the equipment list (ExcelImportModal). Same logic as the Import page
// (lib/equipment-import.js); this route only maps the modal's field names (ids) onto it.
export async function POST(req) {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });
    }

    const body = await req.json();
    const items = Array.isArray(body.items)
      ? body.items.map((row) => ({
        ...row,
        // The shared import resolves categories / locations by id or by code.
        category_code: row.category_id || row.category_code,
        location_code: row.location_id || row.location_code,
      }))
      : [];

    if (body.mode === 'equipment_only') {
      return importEquipmentOnly({ ...body, items }, session);
    }

    return importEquipmentWithC11({
      ...body,
      items,
      // Unit sending the equipment (C11 source); the modal only chooses the receiving unit.
      supplier_unit_id: body.supplier_unit_id || body.accounting_unit_id,
      custodian_unit_id: body.custodian_unit_id,
    }, session);
  } catch (error) {
    console.error('Import API error:', error);
    return NextResponse.json({ error: error.message || 'حدث خطأ أثناء استيراد البيانات' }, { status: 500 });
  }
}
