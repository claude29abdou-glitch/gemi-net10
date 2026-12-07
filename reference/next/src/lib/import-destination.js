import { NextResponse } from 'next/server';

export function defaultEquipmentLocation(db) {
  return db.prepare(`SELECT l.id, l.name, l.name_ar, l.name_fr, w.id AS warehouse_id,
    w.name AS warehouse_name, w.name_ar AS warehouse_name_ar, w.name_fr AS warehouse_name_fr,
    w.organizational_unit_id
    FROM storage_locations l JOIN warehouses w ON w.id = l.warehouse_id
    WHERE w.id = 'wh-main-01' AND w.is_active = 1 AND l.is_active = 1
    ORDER BY CASE WHEN l.id = 'loc-main' THEN 0 ELSE 1 END, l.code LIMIT 1`).get();
}

export function confirmImportDestination(body, kind, destinations, itemCount) {
  const ids = [...new Set(destinations.map((item) => item.id))].sort();
  const key = `${kind}:${ids.join(',')}`;
  if (body.confirmed_destination_key === key) return null;
  const names = destinations.map((item) => item.warehouse_name_ar || item.name_ar || item.warehouse_name || item.name);
  return NextResponse.json({ requires_destination_confirmation: true, destination_key: key,
    destination_names: [...new Set(names)], affected_count: itemCount,
    error: 'يجب أن يؤكد المسؤول المخزن المستلم قبل استيراد الملف' }, { status: 409 });
}
