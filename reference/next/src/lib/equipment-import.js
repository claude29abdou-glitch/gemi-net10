// Import of equipment from an Excel file with its C11 entry document (and O.M / acquisition
// order). Shared by the Import page (/api/import) and the equipment list import (/api/equipment/import)
// so both behave the same way (duplicate inventory / serial checks, C11 reuse, holder unit...).
import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import db, { logAudit, ensureReferenceCategories } from '@/lib/db';
import { canPerform } from '@/lib/auth';
import { documentYear, nextAnnualDocumentNumber } from '@/lib/document-number';
import { suggestNextInventoryNumber } from '@/lib/metadata-fields';
import { resolveHolderUnitId } from '@/lib/holder-unit';
import { allowsRepeatedAccessoryNumber } from '@/lib/equipment-components';
import { confirmImportDestination, defaultEquipmentLocation } from '@/lib/import-destination';

export const makeId = (prefix) => `${prefix}-${randomUUID()}`;
export const clean = (value) => String(value ?? '').trim();
export const today = () => new Date().toISOString().slice(0, 10);
export const numberValue = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);

// "2025/1" (register style YYYY/N) or "15/2026" -> app format "C11 01/2025"; other text kept as is
export function normalizeC11Number(value) {
  const raw = clean(value);
  if (!raw) return '';
  const body = raw.replace(/^C\s*11[\s-]*/i, '');
  let m = body.match(/^(\d{4})\s*\/\s*(\d{1,4})$/);
  if (m) return `C11 ${m[2].padStart(2, '0')}/${m[1]}`;
  m = body.match(/^(\d{1,4})\s*\/\s*(\d{4})$/);
  if (m) return `C11 ${m[1].padStart(2, '0')}/${m[2]}`;
  return raw;
}

// Equipment needs a category (NOT NULL). If the table was emptied (e.g. by an older
// factory reset), the default categories are recreated before giving up.
export function activeEquipmentCategories() {
  const load = () => db.prepare('SELECT * FROM equipment_categories WHERE is_active = 1').all();
  let categories = load();
  if (categories.length === 0) {
    ensureReferenceCategories();
    categories = load();
  }
  return categories;
}

export function organizationSnapshot() {
  const org = db.prepare('SELECT * FROM organization_profile WHERE singleton_key = 1').get() || {};
  return {
    institution_name: org.institution_name || '',
    institution_name_fr: org.institution_name_fr || '',
    institution_acronym_fr: org.institution_acronym_fr || 'E.S.G',
    unit_name: org.unit_name || '',
    managing_service: org.managing_service || '',
  };
}

export function resolveUnit(val, units) {
  if (!val) return null;
  const str = String(val).trim().toLowerCase();
  return units.find((u) => u.id === val || (u.code && u.code.toLowerCase() === str) || (u.name && u.name.toLowerCase() === str) || (u.name_fr && u.name_fr.toLowerCase() === str) || (u.name_ar && u.name_ar === clean(val))) || null;
}

export function resolveCategory(val, categories) {
  if (!val) return null;
  const str = String(val).trim().toLowerCase();
  return categories.find((c) => c.id === val || (c.code && c.code.toLowerCase() === str) || (c.name && c.name.toLowerCase() === str) || (c.name_fr && c.name_fr.toLowerCase() === str) || (c.name_ar && c.name_ar === clean(val))) || null;
}

export function resolveLocation(val, locations) {
  if (!val) return null;
  const str = String(val).trim().toLowerCase();
  return locations.find((l) => l.id === val || (l.code && l.code.toLowerCase() === str) || (l.name && l.name.toLowerCase() === str) || (l.name_fr && l.name_fr.toLowerCase() === str) || (l.name_ar && l.name_ar === clean(val))) || null;
}

// 1. IMPORT EQUIPMENT + O.M & C11 -------------------------------------------
export function importEquipmentWithC11(body, session) {
  if (!canPerform(session, 'equipment')) {
    return NextResponse.json({ error: 'ليس لديك صلاحية استيراد العتاد' }, { status: 403 });
  }

  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length === 0) {
    return NextResponse.json({ error: 'لم يتم العثور على أجهزة صالحة للاستيراد في الملف' }, { status: 400 });
  }
  if (items.some((row) => row.consumable_code || row['رمز المادة'] || row['Code Article'])) {
    return NextResponse.json({ error: 'هذا الملف يخص المستهلكات. اختر «جرد المواد المستهلكة» لاستيراده.' }, { status: 400 });
  }

  const allUnits = db.prepare('SELECT * FROM organizational_units WHERE is_active = 1').all();
  const allCategories = activeEquipmentCategories();
  const allLocations = db.prepare('SELECT * FROM storage_locations WHERE is_active = 1').all();
  if (allCategories.length === 0) {
    return NextResponse.json({ error: 'Aucune catégorie d’équipement active : créez-en une dans Paramètres avant l’import.' }, { status: 400 });
  }

  const defUnit = allUnits[0]?.id;
  const defLoc = defaultEquipmentLocation(db)?.id || allLocations[0]?.id;
  const defCat = allCategories[0]?.id;

  // Header / Global fields or from first row.
  // Blank values stay blank (no "today" / current-year defaults): the file is reproduced as is,
  // and missing data can be completed later from the Acquisitions page.
  const firstRow = items[0] || {};
  const omNumber = clean(body.om_number || firstRow.om_number);
  const omDate = clean(body.om_date || firstRow.om_date);
  const planYear = clean(body.plan_year || firstRow.plan_year);
  const exitVoucherNumber = clean(body.exit_voucher_number || firstRow.exit_voucher_number);
  const exitVoucherDate = clean(body.exit_voucher_date || firstRow.exit_voucher_date);
  const isOutOfPlan = Boolean(body.is_out_of_plan || firstRow.is_out_of_plan);
  const fileDocNumber = normalizeC11Number(body.document_number || firstRow.document_number);

  const globalSupplier = resolveUnit(body.supplier_unit_id || firstRow.supplier_unit, allUnits);
  const globalRecipient = resolveUnit(body.custodian_unit_id || body.recipient_unit_id || firstRow.recipient_unit, allUnits);
  const globalLocation = resolveLocation(body.location_id || firstRow.location_code, allLocations);

  const accUnitId = globalSupplier?.id || defUnit;   // O.M / C11 supplier
  const custUnitId = globalRecipient?.id || defUnit; // O.M / C11 recipient
  const locationId = globalLocation?.id || defLoc;
  const destinations = new Map();
  const warehouseForLocation = db.prepare(`SELECT w.id, w.name, w.name_ar, w.name_fr
    FROM storage_locations l JOIN warehouses w ON w.id = l.warehouse_id WHERE l.id = ?`);
  for (const row of items) {
    const rowLocation = resolveLocation(row.location_code, allLocations) || allLocations.find((l) => l.id === locationId);
    const warehouse = rowLocation && warehouseForLocation.get(rowLocation.id);
    if (warehouse) destinations.set(warehouse.id, warehouse);
  }
  if (!destinations.size) return NextResponse.json({ error: 'تعذر تحديد مخزن الاستيراد' }, { status: 400 });
  const destinationWarning = confirmImportDestination(body, 'equipment', [...destinations.values()], items.length);
  if (destinationWarning) return destinationWarning;
  // Unit that holds and manages the equipment (its stores, C12 distribution, maintenance).
  // It can differ from the O.M recipient (e.g. O.M to ESG, equipment held by the C.I).
  // C12 only offers equipment whose accounting unit is the distributing unit, so both
  // accounting_unit_id and custodian_unit_id are set to it.
  const holderUnitId = resolveUnit(body.holder_unit_id || firstRow.holder_unit, allUnits)?.id
    || resolveHolderUnitId({ locationId, recipientUnitId: custUnitId });

  const usedInventory = new Set(db.prepare('SELECT inventory_number FROM equipment').all().map((r) => String(r.inventory_number).trim().toUpperCase()));
  const usedSerials = new Set(db.prepare("SELECT serial_number, designation FROM equipment WHERE serial_number IS NOT NULL AND TRIM(serial_number) != ''")
    .all().filter((row) => !allowsRepeatedAccessoryNumber(row)).map((r) => String(r.serial_number).trim().toUpperCase()));

  // A C11 number given in the file is kept as is. If that C11 already exists (several
  // register entries / O.M under the same C11), the equipment is added to it.
  const existingDoc = fileDocNumber
    ? db.prepare("SELECT id, number, target_unit_id FROM accounting_documents WHERE number = ? AND type = 'C11'").get(fileDocNumber)
    : null;
  if (fileDocNumber && !existingDoc && db.prepare('SELECT 1 FROM accounting_documents WHERE number = ?').get(fileDocNumber)) {
    return NextResponse.json({ error: `Le numéro ${fileDocNumber} est déjà utilisé par un document d'un autre type` }, { status: 400 });
  }
  const docId = existingDoc?.id || makeId('doc');
  const docYear = String(documentYear(omDate || exitVoucherDate));
  let docNum = existingDoc?.number || fileDocNumber || '';
  let importedCount = 0;
  let orderId = null;
  const errors = [];

  db.transaction(() => {
    if (!docNum) docNum = nextAnnualDocumentNumber(db, 'C11', docYear);

    // 1. Create C11 Document (unless we are adding to an existing one)
    if (!existingDoc) db.prepare(`
      INSERT INTO accounting_documents (
        id, type, number, title, status, source_unit_id, target_unit_id,
        movement_order_number, movement_order_date, equipment_plan_year,
        exit_voucher_number, exit_voucher_date, is_out_of_plan,
        executed_at, rule_version, issued_at
      ) VALUES (?, 'C11', ?, ?, 'Executed', ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, 'C11-IMPORT-OM-1.0', ?)
    `).run(
      docId,
      docNum,
      omNumber ? `سند إدخال C11 - أمر التحرك رقم ${omNumber}` : 'استيراد جماعي للعتاد والتجهيزات',
      accUnitId,
      custUnitId,
      omNumber || null,
      omDate || null,
      planYear || null,
      exitVoucherNumber || null,
      exitVoucherDate || null,
      isOutOfPlan ? 1 : 0,
      // issued_at is mandatory: O.M date when known, otherwise the import date (editable later)
      omDate || exitVoucherDate || today()
    );

    const sourceUnit = allUnits.find((u) => u.id === accUnitId) || null;
    const targetUnit = allUnits.find((u) => u.id === custUnitId) || null;

    if (!existingDoc) db.prepare(`
      INSERT INTO accounting_document_snapshots (document_id, payload_json)
      VALUES (?, ?)
    `).run(
      docId,
      JSON.stringify({
        organization: organizationSnapshot(),
        source_unit: sourceUnit ? { id: sourceUnit.id, code: sourceUnit.code, name: sourceUnit.name_ar || sourceUnit.name, name_fr: sourceUnit.name_fr || sourceUnit.name } : null,
        target_unit: targetUnit ? { id: targetUnit.id, code: targetUnit.code, name: targetUnit.name_ar || targetUnit.name, name_fr: targetUnit.name_fr || targetUnit.name } : null,
        c11_operation: 'receipt',
        c11_operation_label: 'تحصيل - إستلام',
        c11_movement_order_number: omNumber || '',
        c11_movement_order_date: omDate || '',
        c11_plan_year: planYear || '',
        c11_exit_voucher_number: exitVoucherNumber || '',
        c11_exit_voucher_date: exitVoucherDate || '',
        c11_is_out_of_plan: isOutOfPlan,
        c11_dispatch_reference: [omNumber, omDate].filter(Boolean).join(' — '),
        c11_transfer_reference: planYear ? `مخطط التجهيز ${planYear}` : 'استيراد جماعي للعتاد',
      })
    );

    // 2. Acquisition order: always created (even without O.M number) so the O.M, dates and
    //    C11 details can be completed later from the Acquisitions page.
    {
      // Reuse an order with the same O.M only if it is not already tied to another C11,
      // otherwise this C11 would end up with no order (and could not be edited later)
      const existingOrder = omNumber
        ? db.prepare(`
            SELECT id FROM acquisition_orders
            WHERE reference_number = ? AND kind = 'equipment' AND (c11_document_id IS NULL OR c11_document_id = ?)
          `).get(omNumber, docId)
        : null;
      if (existingOrder) {
        orderId = existingOrder.id;
        db.prepare(`
          UPDATE acquisition_orders
          SET c11_document_id = COALESCE(c11_document_id, ?), exit_voucher_number = COALESCE(exit_voucher_number, ?),
              exit_voucher_date = COALESCE(exit_voucher_date, ?), status = 'Received', updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(docId, exitVoucherNumber || null, exitVoucherDate || null, orderId);
      } else {
        orderId = makeId('acq');
        db.prepare(`
          INSERT INTO acquisition_orders (
            id, kind, reference_number, reference_date, plan_year, is_out_of_plan,
            supplier_unit_id, receiving_unit_id, status, c11_document_id,
            exit_voucher_number, exit_voucher_date, received_at, created_by
          ) VALUES (?, 'equipment', ?, ?, ?, ?, ?, ?, 'Received', ?, ?, ?, ?, ?)
        `).run(
          orderId,
          omNumber || '',
          omDate || null,
          planYear || null,
          isOutOfPlan ? 1 : 0,
          accUnitId,
          custUnitId,
          docId,
          exitVoucherNumber || null,
          exitVoucherDate || null,
          exitVoucherDate || omDate || null,
          session.userId
        );
      }
    }

    // 3. Insert equipment items
    const insertEquipment = db.prepare(`
      INSERT INTO equipment (
        id, inventory_number, designation, category_id, brand, model, serial_number,
        accounting_unit_id, custodian_unit_id, location_id,
        technical_state, accounting_state, logistic_state, notes, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Functional', 'Registered', 'InStock', ?, '{}')
    `);

    const insertLine = db.prepare(`
      INSERT INTO accounting_document_lines (
        id, document_id, equipment_id, line_order, article_code,
        nomenclature, material_details, registration_number, serial_number,
        quantity_requested, quantity_delivered, quantity_remaining,
        quantity_invoiced, unit_price, quantity_after,
        account_code, storage_position, unit_or_service
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 0, 1, ?, 1, ?, ?, ?)
    `);

    const insertMovement = db.prepare(`
      INSERT INTO accounting_movements (
        id, document_id, document_number, document_type, equipment_id,
        movement_type, scope, impacts, actor_user_id, idempotency_key, rule_version, before_state, after_state
      ) VALUES (?, ?, ?, 'C11', ?, 'ExternalAssetEntry', 'ExternalInbound', 'C1,C13', ?, ?, 'C11-IMPORT-OM-1.0', '{}', ?)
    `);

    const insertJournal = db.prepare(`
      INSERT INTO journal_c13 (id, movement_id, document_number, direction, equipment_id, details)
      VALUES (?, ?, ?, 'Entrée externe', ?, ?)
    `);

    const insertOrderLine = orderId ? db.prepare(`
      INSERT INTO acquisition_order_lines (id, order_id, line_order, designation, quantity, quantity_received)
      VALUES (?, ?, ?, ?, 1, 1)
    `) : null;

    const lineOffset = existingDoc
      ? db.prepare('SELECT COALESCE(MAX(line_order), 0) AS m FROM accounting_document_lines WHERE document_id = ?').get(docId).m
      : 0;

    for (let i = 0; i < items.length; i++) {
      const row = items[i];
      let inv = clean(row.inventory_number).toUpperCase();
      const des = clean(row.designation) || 'تجهيز إعلام آلي';
      const brand = clean(row.brand) || null;
      const model = clean(row.model) || null;
      let sn = clean(row.serial_number);
      const rowCat = resolveCategory(row.category_code, allCategories) || allCategories.find((c) => c.id === defCat);
      const rowLoc = resolveLocation(row.location_code, allLocations) || allLocations.find((l) => l.id === locationId);
      const rowPrice = numberValue(row.unit_price) || null;
      const rowNotes = clean(row.notes) || [omNumber ? `أمر التحرك ${omNumber}` : null, exitVoucherNumber ? `وثيقة الخروج ${exitVoucherNumber}` : null].filter(Boolean).join(' - ') || null;

      // Auto-assign inventory number if missing
      if (!inv) {
        inv = suggestNextInventoryNumber(`INV-${docYear}-0000`, [...usedInventory]);
      }

      if (usedInventory.has(inv)) {
        errors.push(`رقم الجرد ${inv} مكرر في السجل (تم تخطي السطر ${i + 1})`);
        continue;
      }
      usedInventory.add(inv);

      if (sn && !allowsRepeatedAccessoryNumber({ designation: des })) {
        const snUpper = sn.toUpperCase();
        if (usedSerials.has(snUpper)) {
          errors.push(`الرقم التسلسلي ${sn} مسجل مسبقاً (تم تخطي السطر ${i + 1})`);
          continue;
        }
        usedSerials.add(snUpper);
      }

      const eqId = makeId('eq');
      insertEquipment.run(
        eqId, inv, des, rowCat?.id || defCat, brand, model, sn || null,
        holderUnitId, holderUnitId, rowLoc?.id || locationId, rowNotes
      );

      insertLine.run(
        makeId('line'), docId, eqId, lineOffset + i + 1, rowCat?.code || '',
        des, [brand, model, sn].filter(Boolean).join(' - '),
        inv, sn || null, rowPrice, rowCat?.code || '',
        rowLoc?.name || rowLoc?.code || '', targetUnit?.name || ''
      );

      const movId = makeId('mov');
      insertMovement.run(
        movId, docId, docNum, eqId, session.userId, `imp-om-${inv}`,
        JSON.stringify({ inventory_number: inv, designation: des, state: 'InStock' })
      );

      insertJournal.run(
        makeId('j13'), movId, docNum, eqId,
        `استيراد عتاد + C11 (${inv}) ${omNumber ? `[O.M: ${omNumber}]` : ''}`
      );

      if (insertOrderLine) {
        insertOrderLine.run(makeId('acql'), orderId, i + 1, des);
      }

      importedCount++;
    }
  })();

  logAudit(session.userId, 'IMPORT_EQUIPMENT_OM', 'Equipment', docId, {
    c11_number: docNum, count: importedCount, om_number: omNumber,
  });

  return NextResponse.json({
    success: true,
    documentId: docId,
    documentNumber: docNum,
    importedCount,
    errors,
    message: `تم بنجاح استيراد ${importedCount} جهاز وإنشاء سند C11 رقم ${docNum} ${omNumber ? `المرتبط بأمر التحرك ${omNumber}` : ''}`,
  });
}
