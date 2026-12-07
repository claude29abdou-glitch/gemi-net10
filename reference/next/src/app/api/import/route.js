import { NextResponse } from 'next/server';
import db, { logAudit } from '@/lib/db';
import { canPerform, getCurrentSession } from '@/lib/auth';
import { documentYear, nextAnnualDocumentNumber } from '@/lib/document-number';
import { suggestNextConsumableCode } from '@/lib/consumable-code';
import { runC12Execution } from '@/lib/c12-execution';
import { confirmImportDestination } from '@/lib/import-destination';
import {
  clean, importEquipmentWithC11, makeId, numberValue, organizationSnapshot, resolveCategory, resolveUnit, today,
} from '@/lib/equipment-import';

// Equipment + O.M + C11 import is shared with /api/equipment/import (see lib/equipment-import.js).
const handleImportEquipmentOM = importEquipmentWithC11;

// ---------------------------------------------------------------------------
// GET: Reference data and metadata for import
// ---------------------------------------------------------------------------
export async function GET(req) {
  try {
    const session = await getCurrentSession();
    if (!session) return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });

    const units = db.prepare('SELECT id, code, name, name_ar, name_fr, is_accounting_entity FROM organizational_units WHERE is_active = 1 ORDER BY code').all();
    const categories = db.prepare('SELECT id, code, name, name_ar, name_fr FROM equipment_categories WHERE is_active = 1 ORDER BY code').all();
    const locations = db.prepare('SELECT id, code, name, name_ar, name_fr, warehouse_id FROM storage_locations WHERE is_active = 1 ORDER BY code').all();
    const warehouses = db.prepare('SELECT id, code, name, name_ar, name_fr, organizational_unit_id FROM warehouses WHERE is_active = 1 ORDER BY code').all();
    const consumableCategories = db.prepare('SELECT id, code, name_ar, name_fr FROM consumable_categories WHERE is_active = 1 ORDER BY code').all();
    const consumables = db.prepare('SELECT id, code, designation, unit_of_measure, stock_quantity, category_id FROM consumables WHERE is_active = 1 ORDER BY code').all();

    // Stats
    const totalEquipment = db.prepare('SELECT COUNT(*) AS c FROM equipment').get().c;
    const totalConsumables = db.prepare('SELECT COUNT(*) AS c FROM consumables').get().c;
    const totalOrders = db.prepare('SELECT COUNT(*) AS c FROM acquisition_orders').get().c;
    const totalDocuments = db.prepare('SELECT COUNT(*) AS c FROM accounting_documents').get().c;

    return NextResponse.json({
      units,
      categories,
      locations,
      warehouses,
      consumableCategories,
      consumables,
      stats: { totalEquipment, totalConsumables, totalOrders, totalDocuments },
    });
  } catch (error) {
    console.error('Import GET error:', error);
    return NextResponse.json({ error: 'تعذر جلب البيانات المرجعية للاستيراد' }, { status: 500 });
  }
}

// ---------------------------------------------------------------------------
// POST: Execute specialized import actions
// ---------------------------------------------------------------------------
export async function POST(req) {
  try {
    const session = await getCurrentSession();
    if (!session) return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });

    const body = await req.json();
    const action = clean(body.action);

    if (action === 'import_equipment_om') return handleImportEquipmentOM(body, session);
    if (action === 'import_om') return handleImportOM(body, session);
    if (action === 'import_bon_de_sortie') return handleImportBonDeSortie(body, session);
    if (action === 'import_bon_de_commande') return handleImportBonDeCommande(body, session);
    if (action === 'import_c11') return handleImportC11(body, session);
    if (action === 'import_c12') return handleImportC12(body, session);
    if (action === 'import_consumables_stock') return handleImportConsumablesStock(body, session);

    return NextResponse.json({ error: `إجراء غير مدعوم: ${action}` }, { status: 400 });
  } catch (error) {
    console.error('Import POST error:', error);
    return NextResponse.json({ error: error.message || 'حدث خطأ غير متوقع أثناء استيراد البيانات' }, { status: 500 });
  }
}

// 2. IMPORT ORDRE DE MOUVEMENT (O.M) ----------------------------------------
function handleImportOM(body, session) {
  if (!canPerform(session, 'equipment')) {
    return NextResponse.json({ error: 'ليس لديك صلاحية إدارة العتاد' }, { status: 403 });
  }

  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length === 0) {
    return NextResponse.json({ error: 'الملف لا يحتوي على أسطر صالحة لأمر التحرك' }, { status: 400 });
  }

  const allUnits = db.prepare('SELECT * FROM organizational_units WHERE is_active = 1').all();
  const allCategories = db.prepare('SELECT * FROM equipment_categories WHERE is_active = 1').all();

  const firstRow = items[0] || {};
  const omNumber = clean(body.om_number || firstRow.om_number);
  const omDate = clean(body.om_date || firstRow.om_date) || today();
  const planYear = clean(body.plan_year || firstRow.plan_year) || String(new Date().getFullYear());
  const isOutOfPlan = Boolean(body.is_out_of_plan || firstRow.is_out_of_plan);

  if (!omNumber) {
    return NextResponse.json({ error: 'رقم أمر التحرك (N° O.M) إجباري' }, { status: 400 });
  }

  const supplier = resolveUnit(body.supplier_unit_id || firstRow.supplier_unit, allUnits) || allUnits[0];
  const recipient = resolveUnit(body.receiving_unit_id || firstRow.recipient_unit, allUnits) || allUnits[1] || allUnits[0];

  const orderId = makeId('acq');
  let lineCount = 0;

  db.transaction(() => {
    db.prepare(`
      INSERT INTO acquisition_orders (
        id, kind, reference_number, reference_date, plan_year, is_out_of_plan,
        supplier_unit_id, receiving_unit_id, status, notes, created_by
      ) VALUES (?, 'equipment', ?, ?, ?, ?, ?, ?, 'Ordered', ?, ?)
    `).run(
      orderId, omNumber, omDate, planYear, isOutOfPlan ? 1 : 0,
      supplier.id, recipient.id, clean(body.notes || firstRow.notes) || null, session.userId
    );

    const insertLine = db.prepare(`
      INSERT INTO acquisition_order_lines (id, order_id, line_order, designation, quantity, category_id)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    items.forEach((row, index) => {
      const des = clean(row.designation || row.article);
      const qty = Math.max(1, Math.floor(numberValue(row.quantity) || 1));
      const cat = resolveCategory(row.category_code, allCategories);
      if (des) {
        insertLine.run(makeId('acql'), orderId, index + 1, des, qty, cat?.id || null);
        lineCount++;
      }
    });
  })();

  logAudit(session.userId, 'IMPORT_OM', 'AcquisitionOrder', orderId, {
    om_number: omNumber, lines: lineCount,
  });

  return NextResponse.json({
    success: true,
    orderId,
    message: `تم بنجاح تسجيل أمر التحرك رقم ${omNumber} بـ ${lineCount} سطر مواد مبرمجة`,
  });
}

// 3. IMPORT BON DE SORTIE (B.S) ----------------------------------------------
function handleImportBonDeSortie(body, session) {
  if (!canPerform(session, 'equipment')) {
    return NextResponse.json({ error: 'ليس لديك صلاحية إدخال وثائق الخروج' }, { status: 403 });
  }

  // If order_id is specified, delegate to receiveEquipment in acquisitions logic
  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length === 0) {
    return NextResponse.json({ error: 'لم يتم العثور على أسطر صالحة لوثيقة الخروج' }, { status: 400 });
  }

  // If body.order_id exists, we can match and execute
  return handleImportEquipmentOM(body, session);
}

// 4. IMPORT BON DE COMMANDE (B.C) --------------------------------------------
function handleImportBonDeCommande(body, session) {
  if (!canPerform(session, 'consumables')) {
    return NextResponse.json({ error: 'ليس لديك صلاحية استيراد سندات الطلب والمستهلكات' }, { status: 403 });
  }

  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length === 0) {
    return NextResponse.json({ error: 'الملف لا يحتوي على أسطر مواد صالحة لسند الطلب' }, { status: 400 });
  }

  const firstRow = items[0] || {};
  const orderNumber = clean(body.order_number || firstRow.order_number);
  const orderDate = clean(body.order_date || firstRow.order_date) || null;
  const receiptDate = today();
  const supplierName = clean(body.supplier_name || firstRow.supplier_name) || 'مورد عام';
  const invoiceNumber = clean(body.invoice_number || firstRow.invoice_number) || null;
  const vatRate = Math.min(100, Math.max(0, numberValue(body.vat_rate || firstRow.vat_rate || 0)));
  const discountRate = Math.min(100, Math.max(0, numberValue(body.discount_rate || firstRow.discount_rate || 0)));

  if (!orderNumber) {
    return NextResponse.json({ error: 'رقم سند الطلب (Bon de commande) إجباري' }, { status: 400 });
  }

  const warehouseId = clean(body.warehouse_id) || 'wh-cons-02';
  const destination = db.prepare('SELECT id, name, name_ar, name_fr FROM warehouses WHERE id = ? AND is_active = 1').get(warehouseId);
  if (!destination) return NextResponse.json({ error: 'المخزن المحدد غير متاح للاستيراد' }, { status: 400 });
  const destinationWarning = confirmImportDestination(body, 'consumables', [destination], items.length);
  if (destinationWarning) return destinationWarning;
  if (db.prepare("SELECT id FROM acquisition_orders WHERE kind = 'consumable' AND reference_number = ? LIMIT 1").get(orderNumber)) {
    return NextResponse.json({ error: `سند الطلب رقم ${orderNumber} مستورد سابقًا` }, { status: 409 });
  }

  const invalidLine = items.findIndex((row) => !clean(row.designation || row.article)
    || !(numberValue(row.quantity) > 0)
    || !Number.isFinite(numberValue(row.unit_price))
    || numberValue(row.unit_price) < 0);
  if (invalidLine !== -1) {
    return NextResponse.json({ error: `بيانات غير صالحة في سطر سند الطلب ${invalidLine + 1}` }, { status: 400 });
  }

  const allCategories = db.prepare('SELECT * FROM consumable_categories WHERE is_active = 1').all();
  const allConsumables = db.prepare('SELECT * FROM consumables WHERE is_active = 1').all();
  const existingCodes = new Set(allConsumables.map((c) => c.code));

  const orderId = makeId('acq');
  let linesCount = 0;
  let totalHT = 0;
  const orderedHT = items.reduce((sum, row) => sum + numberValue(row.quantity) * numberValue(row.unit_price), 0);
  const expectedTTCcents = Math.round(orderedHT * (1 + vatRate / 100) * (1 - discountRate / 100) * 100);
  const roundedLineTTCcents = items.reduce((sum, row) => sum + Math.round(
    numberValue(row.quantity) * numberValue(row.unit_price)
      * (1 + vatRate / 100) * (1 - discountRate / 100) * 100
  ), 0);
  const roundingAdjustment = (expectedTTCcents - roundedLineTTCcents) / 100;

  db.transaction(() => {
    db.prepare(`
      INSERT INTO acquisition_orders (
        id, kind, reference_number, reference_date, supplier_name, invoice_number,
        vat_rate, discount_rate, status, received_at, notes, created_by
      ) VALUES (?, 'consumable', ?, ?, ?, ?, ?, ?, 'Received', ?, ?, ?)
    `).run(
      orderId, orderNumber, orderDate, supplierName, invoiceNumber,
      vatRate, discountRate, receiptDate, clean(body.notes || firstRow.notes) || null, session.userId
    );

    const insertLine = db.prepare(`
      INSERT INTO acquisition_order_lines (
        id, order_id, line_order, designation, quantity, quantity_received, unit_price,
        consumable_id, category_id, brand, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertReceipt = db.prepare(`
      INSERT INTO consumable_receipts (
        id, consumable_id, purchase_order_number, supplier_name, invoice_number,
        receipt_date, quantity, unit_price, vat_rate, discount_rate,
        total_excluding_tax, total_including_tax, notes, actor_user_id, acquisition_order_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const updateStock = db.prepare('UPDATE consumables SET stock_quantity = stock_quantity + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?');

    const insertMovement = db.prepare(`
      INSERT INTO consumable_movements (
        id, consumable_id, movement_type, quantity, reference_number, occurred_at, notes, actor_user_id
      ) VALUES (?, ?, 'ACQUISITION', ?, ?, ?, ?, ?)
    `);

    const insertArticle = db.prepare(`
      INSERT INTO consumables (id, code, designation, category_id, category, warehouse_id, unit_of_measure, metadata_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    items.forEach((row, index) => {
      const des = clean(row.designation || row.article);
      const qty = numberValue(row.quantity);
      const price = numberValue(row.unit_price);
      const uom = clean(row.unit_of_measure) || 'Unité';
      const brand = clean(row.brand) || null;
      let code = clean(row.consumable_code || row.code);
      const rowCat = resolveCategory(row.category_code, allCategories);

      if (!des) return;

      // Find or create consumable article
      let article = allConsumables.find((c) => (code && c.code.toLowerCase() === code.toLowerCase()) || c.designation.toLowerCase() === des.toLowerCase());

      if (!article) {
        if (!code) {
          code = suggestNextConsumableCode(rowCat?.code || null, [...existingCodes]);
        }
        existingCodes.add(code);
        const artId = makeId('cons');
        const meta = { manufacturer: brand || undefined };
        insertArticle.run(
          artId, code, des, rowCat?.id || null,
          rowCat ? (rowCat.name_ar || rowCat.name_fr) : null,
          warehouseId, uom, JSON.stringify(meta)
        );
        article = { id: artId, code, designation: des };
      }

      // Calculations
      const lineHT = Math.round(qty * price * 100) / 100;
      const lineTTC = Math.round((Math.round(lineHT * (1 + vatRate / 100)
        * (1 - discountRate / 100) * 100) / 100
        + (index === items.length - 1 ? roundingAdjustment : 0)) * 100) / 100;
      totalHT += lineHT;

      const lineId = makeId('acql');
      insertLine.run(
        lineId, orderId, index + 1, des, qty, qty, price,
        article.id, rowCat?.id || null, brand, JSON.stringify({ manufacturer: brand })
      );

      insertReceipt.run(
        makeId('rec'), article.id, orderNumber, supplierName, invoiceNumber,
        receiptDate, qty, price, vatRate, discountRate, lineHT, lineTTC,
        `استيراد سند الطلب رقم ${orderNumber}`, session.userId, orderId
      );

      updateStock.run(qty, article.id);

      insertMovement.run(
        makeId('cmov'), article.id, qty, orderNumber, receiptDate,
        `استيراد سند طلب ${orderNumber} - المورد: ${supplierName}`, session.userId
      );

      linesCount++;
    });
  })();

  logAudit(session.userId, 'IMPORT_BON_DE_COMMANDE', 'AcquisitionOrder', orderId, {
    order_number: orderNumber, lines: linesCount, total_ht: totalHT,
  });

  return NextResponse.json({
    success: true,
    orderId,
    message: `تم بنجاح تسجيل سند الطلب رقم ${orderNumber} وتزويد المخزون بـ ${linesCount} مادة مستهلكة`,
  });
}

// 5. IMPORT C11 OFFICIAL DOCUMENT -------------------------------------------
function handleImportC11(body, session) {
  return handleImportEquipmentOM(body, session);
}

// 6. IMPORT C12 DISTRIBUTION DOCUMENT ---------------------------------------
function handleImportC12(body, session) {
  if (!canPerform(session, 'equipment') && !canPerform(session, 'documents')) {
    return NextResponse.json({ error: 'ليس لديك صلاحية إنشاء سندات C12' }, { status: 403 });
  }

  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length === 0) {
    return NextResponse.json({ error: 'الملف لا يحتوي على عتاد أو مستهلكات صالحة لسند C12' }, { status: 400 });
  }

  const allUnits = db.prepare('SELECT * FROM organizational_units WHERE is_active = 1').all();
  const allEquipment = db.prepare('SELECT id, inventory_number, designation, custodian_unit_id, logistic_state FROM equipment').all();
  const allConsumables = db.prepare('SELECT id, code, designation, stock_quantity FROM consumables WHERE is_active = 1').all();

  const firstRow = items[0] || {};
  const docDate = clean(body.document_date || firstRow.document_date) || today();
  const recipient = resolveUnit(body.recipient_unit_id || firstRow.recipient_unit, allUnits) || allUnits[1] || allUnits[0];
  const movementKind = clean(body.movement_kind || firstRow.movement_kind).toLowerCase() === 'restitution' ? 'restitution' : 'distribution';

  const docId = makeId('doc');
  const docYear = String(documentYear(docDate));
  let docNum = '';
  let selectedEqIds = [];
  let consumableQtys = {};

  items.forEach((row) => {
    const inv = clean(row.inventory_number || row.registration_number).toUpperCase();
    if (inv) {
      const eq = allEquipment.find((e) => e.inventory_number.toUpperCase() === inv);
      if (eq) selectedEqIds.push(eq.id);
    }
    const cCode = clean(row.consumable_code || row.code);
    const cQty = Math.max(0, numberValue(row.consumable_quantity || row.quantity));
    if (cCode && cQty > 0) {
      const cons = allConsumables.find((c) => c.code.toLowerCase() === cCode.toLowerCase());
      if (cons) consumableQtys[cons.id] = (consumableQtys[cons.id] || 0) + cQty;
    }
  });

  if (selectedEqIds.length === 0 && Object.keys(consumableQtys).length === 0) {
    return NextResponse.json({ error: 'لم يتم العثور على أرقام جرد عتاد أو رموز مستهلكات مطابقة في قاعدة البيانات' }, { status: 400 });
  }

  db.transaction(() => {
    docNum = nextAnnualDocumentNumber(db, 'C12', docYear, {
      movementKind,
      // Consumable-only distributions have their own series; mixed C12 count as equipment.
      consumablesOnly: selectedEqIds.length === 0,
    });

    db.prepare(`
      INSERT INTO accounting_documents (
        id, type, number, title, status, target_unit_id, notes, issued_at, rule_version
      ) VALUES (?, 'C12', ?, ?, 'Approved', ?, ?, ?, 'C12-IMPORT-1.0')
    `).run(
      docId, docNum, `سند C12 مستورد - ${recipient.name_ar || recipient.name}`,
      recipient.id, clean(body.notes || firstRow.notes) || null, docDate
    );

    // Snapshot
    db.prepare(`
      INSERT INTO accounting_document_snapshots (document_id, payload_json)
      VALUES (?, ?)
    `).run(
      docId,
      JSON.stringify({
        organization: organizationSnapshot(),
        target_unit: { id: recipient.id, code: recipient.code, name: recipient.name_ar || recipient.name, name_fr: recipient.name_fr || recipient.name },
        movement_kind: movementKind,
        c12_document_date: docDate,
      })
    );

    // Insert lines
    const insertLine = db.prepare(`
      INSERT INTO accounting_document_lines (
        id, document_id, equipment_id, consumable_id, line_order, nomenclature, registration_number,
        quantity_requested, quantity_delivered
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1)
    `);

    let orderIdx = 1;
    selectedEqIds.forEach((eqId) => {
      const eq = allEquipment.find((e) => e.id === eqId);
      insertLine.run(makeId('line'), docId, eqId, null, orderIdx++, eq.designation, eq.inventory_number);
    });

    Object.entries(consumableQtys).forEach(([cId, qty]) => {
      const cons = allConsumables.find((c) => c.id === cId);
      insertLine.run(makeId('line'), docId, null, cId, orderIdx++, cons.designation, cons.code);
    });

    // Run execution
    runC12Execution(db, docId, session.userId);
  })();

  logAudit(session.userId, 'IMPORT_C12', 'AccountingDocument', docId, {
    c12_number: docNum, equipment_count: selectedEqIds.length,
  });

  return NextResponse.json({
    success: true,
    documentId: docId,
    documentNumber: docNum,
    message: `تم بنجاح إنشاء وتنفيذ سند C12 رقم ${docNum} (${selectedEqIds.length} عتاد و ${Object.keys(consumableQtys).length} مستهلكات)`,
  });
}

// 7. IMPORT CONSUMABLES STOCK CATALOG ----------------------------------------
function handleImportConsumablesStock(body, session) {
  if (!canPerform(session, 'consumables')) {
    return NextResponse.json({ error: 'ليس لديك صلاحية استيراد المستهلكات' }, { status: 403 });
  }

  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length === 0) {
    return NextResponse.json({ error: 'الملف لا يحتوي على أسطر صالحة للمواد المستهلكة' }, { status: 400 });
  }

  const warehouseId = clean(body.warehouse_id) || 'wh-cons-02';
  const destination = db.prepare('SELECT id, name, name_ar, name_fr FROM warehouses WHERE id = ? AND is_active = 1').get(warehouseId);
  if (!destination) return NextResponse.json({ error: 'المخزن المحدد غير متاح للاستيراد' }, { status: 400 });
  const destinationWarning = confirmImportDestination(body, 'consumables', [destination], items.length);
  if (destinationWarning) return destinationWarning;

  const allCategories = db.prepare('SELECT * FROM consumable_categories WHERE is_active = 1').all();
  const existingConsumables = db.prepare('SELECT * FROM consumables').all();
  const existingCodes = new Set(existingConsumables.map((c) => c.code));

  let imported = 0;
  let updated = 0;

  db.transaction(() => {
    const insertStmt = db.prepare(`
      INSERT INTO consumables (id, code, designation, category_id, category, warehouse_id, unit_of_measure, stock_quantity, minimum_stock, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const updateStmt = db.prepare(`
      UPDATE consumables
      SET designation = ?, stock_quantity = stock_quantity + ?, minimum_stock = ?, notes = COALESCE(?, notes), warehouse_id = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `);
    const receiptStmt = db.prepare(`
      INSERT INTO consumable_receipts (
        id, consumable_id, purchase_order_number, receipt_date, quantity, notes, actor_user_id
      ) VALUES (?, ?, '', date('now'), ?, ?, ?)
    `);
    const movementStmt = db.prepare(`
      INSERT INTO consumable_movements (
        id, consumable_id, movement_type, quantity, occurred_at, notes, actor_user_id
      ) VALUES (?, ?, 'RECEIPT', ?, CURRENT_TIMESTAMP, ?, ?)
    `);

    items.forEach((row) => {
      const des = clean(row.designation || row.article);
      let code = clean(row.consumable_code || row.code);
      const qty = Math.max(0, numberValue(row.quantity));
      const minStock = Math.max(0, numberValue(row.minimum_stock));
      const uom = clean(row.unit_of_measure) || 'Unité';
      const notes = clean(row.notes) || null;
      const rowCat = resolveCategory(row.category_code, allCategories);

      if (!des) return;

      const existing = existingConsumables.find((c) => (code && c.code.toLowerCase() === code.toLowerCase()) || c.designation.toLowerCase() === des.toLowerCase());

      let consumableId;
      if (existing) {
        updateStmt.run(des, qty, minStock, notes, warehouseId, existing.id);
        consumableId = existing.id;
        updated++;
      } else {
        if (!code) {
          code = suggestNextConsumableCode(rowCat?.code || null, [...existingCodes]);
        }
        existingCodes.add(code);
        consumableId = makeId('cons');
        insertStmt.run(
          consumableId, code, des, rowCat?.id || null,
          rowCat ? (rowCat.name_ar || rowCat.name_fr) : null,
          warehouseId, uom, qty, minStock, notes
        );
        imported++;
      }
      if (qty > 0) {
        receiptStmt.run(makeId('rcpt'), consumableId, qty, notes || 'رصيد مستورد من ملف', session.userId);
        movementStmt.run(makeId('move'), consumableId, qty, notes || 'رصيد مستورد من ملف', session.userId);
      }
    });
  })();

  logAudit(session.userId, 'IMPORT_CONSUMABLES_STOCK', 'Consumables', null, { imported, updated });

  return NextResponse.json({
    success: true,
    imported,
    updated,
    message: `تم بنجاح استيراد ${imported} مادة جديدة وتحديث مخزون ${updated} مادة سابقة`,
  });
}
