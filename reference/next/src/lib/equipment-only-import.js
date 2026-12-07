import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import db, { logAudit } from '@/lib/db';
import { canPerform } from '@/lib/auth';
import { activeEquipmentCategories, clean, resolveCategory, resolveLocation, resolveUnit } from '@/lib/equipment-import';
import { confirmImportDestination, defaultEquipmentLocation } from '@/lib/import-destination';

// Register an existing inventory without inventing an acquisition order or C11.
// The equipment remains available for a later document workflow by its stable ID.
export function importEquipmentOnly(body, session) {
  if (!canPerform(session, 'equipment')) {
    return NextResponse.json({ error: 'ليس لديك صلاحية استيراد العتاد' }, { status: 403 });
  }
  const items = Array.isArray(body.items) ? body.items : [];
  if (!items.length || items.length > 5000) {
    return NextResponse.json({ error: 'يجب أن يحتوي الملف على 1 إلى 5000 جهاز' }, { status: 400 });
  }
  const categories = activeEquipmentCategories();
  const units = db.prepare('SELECT * FROM organizational_units WHERE is_active = 1').all();
  const locations = db.prepare('SELECT * FROM storage_locations WHERE is_active = 1').all();
  const defaultLocation = defaultEquipmentLocation(db);
  const requestedLocation = body.location_id ? resolveLocation(body.location_id, locations) : null;
  if (body.location_id && !requestedLocation) return NextResponse.json({ error: 'موقع التخزين المحدد غير متاح' }, { status: 400 });
  const location = requestedLocation || defaultLocation;
  const warehouse = location && db.prepare(`SELECT w.id, w.name, w.name_ar, w.name_fr, w.organizational_unit_id
    FROM storage_locations l JOIN warehouses w ON w.id = l.warehouse_id WHERE l.id = ?`).get(location.id);
  const holder = resolveUnit(warehouse?.organizational_unit_id, units);
  if (!holder || !location) {
    return NextResponse.json({ error: 'يرجى تحديد الوحدة الحائزة وموقع التخزين قبل الاستيراد' }, { status: 400 });
  }
  const destinationWarning = confirmImportDestination(body, 'equipment', [{ ...warehouse, id: warehouse.id,
    warehouse_name: warehouse.name, warehouse_name_ar: warehouse.name_ar }], items.length);
  if (destinationWarning) return destinationWarning;

  const existingInventory = new Set(db.prepare('SELECT inventory_number FROM equipment').all().map((r) => clean(r.inventory_number).toUpperCase()));
  const existingSerials = new Set(db.prepare("SELECT serial_number FROM equipment WHERE serial_number IS NOT NULL AND TRIM(serial_number) <> ''").all().map((r) => clean(r.serial_number).toUpperCase()));
  const batchInventory = new Set();
  const batchSerials = new Set();
  const rows = [];
  const errors = [];
  items.forEach((item, index) => {
    const line = index + 2;
    const inventory = clean(item.inventory_number).toUpperCase();
    const designation = clean(item.designation);
    const serial = clean(item.serial_number);
    const serialKey = serial.toUpperCase();
    const category = resolveCategory(item.category_id || item.category_code, categories);
    if (!inventory || !designation || !category) {
      errors.push(`السطر ${line}: رقم الجرد والتسمية والصنف الصحيح حقول إجبارية`);
    }
    if (inventory && (existingInventory.has(inventory) || batchInventory.has(inventory))) {
      errors.push(`السطر ${line}: رقم الجرد ${inventory} مكرر`);
    }
    if (serial && (existingSerials.has(serialKey) || batchSerials.has(serialKey))) {
      errors.push(`السطر ${line}: الرقم التسلسلي ${serial} مكرر`);
    }
    if (inventory) batchInventory.add(inventory);
    if (serial) batchSerials.add(serialKey);
    rows.push({ inventory, designation, serial, category, item });
  });
  if (errors.length) {
    return NextResponse.json({ error: `الاستيراد لم يبدأ: ${errors.slice(0, 5).join('؛ ')}${errors.length > 5 ? `؛ و${errors.length - 5} أخطاء أخرى` : ''}`, errors }, { status: 409 });
  }

  const insert = db.prepare(`
    INSERT INTO equipment (
      id, inventory_number, designation, category_id, brand, model, serial_number,
      accounting_unit_id, custodian_unit_id, location_id,
      technical_state, accounting_state, logistic_state, notes, metadata_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Registered', 'InStock', ?, ?)
  `);
  db.transaction(() => {
    for (const { inventory, designation, serial, category, item } of rows) {
      const state = ['Functional', 'BrokenDown', 'UnderRepair', 'OutOfService', 'NotRepairable', 'ProposedForReform'].includes(item.technical_state)
        ? item.technical_state : 'Functional';
      insert.run(
        `eq-${randomUUID()}`, inventory, designation, category.id,
        clean(item.brand) || null, clean(item.model) || null, serial || null,
        holder.id, holder.id, location.id, state, clean(item.notes) || null,
        JSON.stringify({ imported_without_documents: true })
      );
    }
  }).immediate();
  logAudit(session.userId, 'IMPORT_EQUIPMENT_ONLY', 'Equipment', null, { count: rows.length });
  return NextResponse.json({ success: true, importedCount: rows.length, message: `تم استيراد ${rows.length} جهاز دون إنشاء أمر تحرك أو سند C11` });
}
