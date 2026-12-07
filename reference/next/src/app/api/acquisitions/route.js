import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import db, { logAudit } from '@/lib/db';
import { canPerform, getCurrentSession } from '@/lib/auth';
import { documentYear, nextAnnualDocumentNumber } from '@/lib/document-number';
import { suggestNextInventoryNumber } from '@/lib/metadata-fields';
import { suggestNextConsumableCode } from '@/lib/consumable-code';
import { cleanEquipmentComponents, getDefaultCategoryForComponentType, itemCarriesOwnSerial, allowsRepeatedAccessoryNumber } from '@/lib/equipment-components';
import { resolveHolderUnitId } from '@/lib/holder-unit';
import { deleteAcquisitionOrderCascade } from '@/lib/cascade-delete';

// Acquisition workflow (تحقيق العتاد والمستهلكات)
//
// Equipment (kind = 'equipment'):
//   1. Ordre de mouvement (O.M) received: number, date, plan year, expected lines (designation × qty).
//   2. C11 generated from the O.M: new annual C11 number, manual date, same expected lines.
//   3. Bon de sortie entered: detailed lines. Equipment rows (one per item, with serial number)
//      enter the equipment register; accessory/consumable rows (quantity) enter consumable stock.
//      A row may be composite (desktop PC, graphics workstation...): its components and
//      accessories, each with its own serial number, are stored in equipment_components.
//
// Consumables (kind = 'consumable'):
//   Bon de commande: lines (qty × unit price), document-level TVA and discount rates.
//   Saving it records the receipts and increases stock immediately.

const makeId = (prefix) => `${prefix}-${randomUUID()}`;
const clean = (value) => String(value ?? '').trim();
const numberValue = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const today = () => new Date().toISOString().slice(0, 10);
const round2 = (value) => Math.round(value * 100) / 100;

const C11_OPERATION_LABEL = 'تحصيل - إستلام';

function unitLabel(unit) {
  if (!unit) return null;
  return { id: unit.id, code: unit.code, name: unit.name_ar || unit.name,
    name_ar: unit.name_ar || unit.name, name_fr: unit.name_fr || unit.name };
}

function orderUnitSnapshot(supplierId, receivingId) {
  return JSON.stringify({ supplier_unit: unitLabel(getUnit(supplierId)),
    receiving_unit: unitLabel(getUnit(receivingId)) });
}

function getUnit(id) {
  if (!id) return null;
  return db.prepare('SELECT * FROM organizational_units WHERE id = ?').get(id) || null;
}

function isMovementParty(unit) {
  return Boolean(unit?.is_active) && !unit.parent_id;
}

function organizationSnapshot() {
  const organization = db.prepare('SELECT * FROM organization_profile WHERE singleton_key = 1').get() || {};
  return {
    institution_name: organization.institution_name || '',
    institution_name_fr: organization.institution_name_fr || '',
    institution_acronym_fr: organization.institution_acronym_fr || 'E.S.G',
    unit_name: organization.unit_name || '',
    managing_service: organization.managing_service || '',
  };
}

function cleanOrderLines(lines, { withPrice = false } = {}) {
  if (!Array.isArray(lines)) return [];
  return lines
    .map((line) => {
      const metadata = line?.metadata && typeof line.metadata === 'object' ? line.metadata : {};
      const brand = clean(line?.brand) || clean(metadata?.manufacturer) || null;
      return {
        id: clean(line?.id) || null,
        designation: clean(line?.designation),
        quantity: Math.max(0, Math.floor(numberValue(line?.quantity))),
        unit_price: withPrice ? Math.max(0, numberValue(line?.unit_price)) : 0,
        consumable_id: clean(line?.consumable_id) || null,
        source_receipt_id: clean(line?.source_receipt_id) || null,
        category_id: clean(line?.category_id) || null,
        brand,
        unit_of_measure: clean(line?.unit_of_measure) || 'Unité',
        metadata,
      };
    })
    .filter((line) => (line.designation || line.consumable_id || line.category_id) && line.quantity > 0);
}

function updateExpectedEquipmentLines(order, lines) {
  if (!lines.length) throw Object.assign(new Error('Ajoutez au moins un article à l’O.M'), { status: 400 });
  const saved = db.prepare('SELECT * FROM acquisition_order_lines WHERE order_id = ?').all(order.id);
  const byId = new Map(saved.map((line) => [line.id, line]));
  const kept = new Set();
  const update = db.prepare('UPDATE acquisition_order_lines SET line_order = ?, designation = ?, quantity = ? WHERE id = ?');
  const insert = db.prepare(`INSERT INTO acquisition_order_lines (id, order_id, line_order, designation, quantity)
    VALUES (?, ?, ?, ?, ?)`);
  lines.forEach((line, index) => {
    const previous = line.id ? byId.get(line.id) : null;
    if (line.id && !previous) throw Object.assign(new Error('Une ligne de l’O.M a changé sur le serveur'), { status: 409 });
    if (previous && Number(line.quantity) < Number(previous.quantity_received)) {
      throw Object.assign(new Error(`La quantité de « ${previous.designation} » ne peut être inférieure à la quantité déjà reçue`), { status: 409 });
    }
    if (previous) {
      kept.add(previous.id);
      update.run(index + 1, line.designation, line.quantity, previous.id);
    } else {
      insert.run(makeId('acql'), order.id, index + 1, line.designation, line.quantity);
    }
  });
  saved.filter((line) => !kept.has(line.id)).forEach((line) => {
    if (Number(line.quantity_received) > 0) {
      throw Object.assign(new Error(`L’article « ${line.designation} » a déjà été reçu et ne peut être retiré ici`), { status: 409 });
    }
    db.prepare('DELETE FROM acquisition_order_lines WHERE id = ?').run(line.id);
  });
  const refreshed = db.prepare('SELECT * FROM acquisition_order_lines WHERE order_id = ? ORDER BY line_order').all(order.id);
  if (order.c11_document_id) {
    const snapshotRow = db.prepare('SELECT payload_json FROM accounting_document_snapshots WHERE document_id = ?').get(order.c11_document_id);
    let snapshot = {};
    try { snapshot = JSON.parse(snapshotRow?.payload_json || '{}'); } catch { snapshot = {}; }
    snapshot.c11_expected_lines = refreshed.map((line) => ({
      line_id: line.id, designation: line.designation, quantity: line.quantity, quantity_delivered: line.quantity_received,
    }));
    db.prepare(`INSERT INTO accounting_document_snapshots (document_id, payload_json) VALUES (?, ?)
      ON CONFLICT(document_id) DO UPDATE SET payload_json = excluded.payload_json`)
      .run(order.c11_document_id, JSON.stringify(snapshot));
  }
  if (order.status === 'Received' || order.status === 'PartiallyReceived') {
    const fullyReceived = refreshed.every((line) => Number(line.quantity_received) >= Number(line.quantity));
    db.prepare('UPDATE acquisition_orders SET status = ? WHERE id = ?').run(fullyReceived ? 'Received' : 'PartiallyReceived', order.id);
  }
}

function loadOrders(kind) {
  const orders = db.prepare(`
    SELECT o.*,
      su.name AS supplier_unit_name, su.name_ar AS supplier_unit_name_ar, su.name_fr AS supplier_unit_name_fr,
      ru.name AS receiving_unit_name, ru.name_ar AS receiving_unit_name_ar, ru.name_fr AS receiving_unit_name_fr,
      d.number AS c11_number, d.issued_at AS c11_date, d.status AS c11_status
    FROM acquisition_orders o
    LEFT JOIN organizational_units su ON su.id = o.supplier_unit_id
    LEFT JOIN organizational_units ru ON ru.id = o.receiving_unit_id
    LEFT JOIN accounting_documents d ON d.id = o.c11_document_id
    WHERE o.kind = ?
    ORDER BY o.created_at DESC
  `).all(kind);
  const linesStmt = db.prepare(`
    SELECT l.*, c.code AS consumable_code, c.designation AS consumable_designation, c.unit_of_measure,
           c.category_id AS consumable_category_id,
           COALESCE(l.category_id, c.category_id) AS effective_category_id,
           COALESCE(NULLIF(l.brand, ''), json_extract(c.metadata_json, '$.manufacturer')) AS effective_brand,
           COALESCE(NULLIF(l.metadata_json, '{}'), c.metadata_json, '{}') AS effective_metadata_json,
           cc.code AS category_code, cc.name_ar AS category_name_ar, cc.name_fr AS category_name_fr
    FROM acquisition_order_lines l
    LEFT JOIN consumables c ON c.id = l.consumable_id
    LEFT JOIN consumable_categories cc ON cc.id = COALESCE(l.category_id, c.category_id)
    WHERE l.order_id = ?
    ORDER BY l.line_order
  `);
  const attachmentsStmt = db.prepare(`
    SELECT * FROM acquisition_attachments
    WHERE order_id = ?
    ORDER BY created_at DESC
  `);
  const linkedEquipmentStmt = db.prepare(`
    SELECT e.id, e.inventory_number, e.designation, e.brand, e.model, e.serial_number,
      l.received_at
    FROM acquisition_order_equipment l JOIN equipment e ON e.id = l.equipment_id
    WHERE l.order_id = ? ORDER BY e.inventory_number
  `);
  const receivedEquipmentStmt = db.prepare(`
    SELECT l.id AS line_id, e.id, e.inventory_number, e.designation, e.brand, e.model,
      e.serial_number, e.logistic_state, e.category_id,
      COALESCE((
        SELECT json_group_array(json_object(
          'id', ec.id,
          'component_type', ec.component_type,
          'category_id', ec.category_id,
          'designation', ec.designation,
          'brand', COALESCE(ec.brand, ''),
          'model', COALESCE(ec.model, ''),
          'serial_number', COALESCE(ec.serial_number, ''),
          'inventory_number', COALESCE(ec.inventory_number, ''),
          'quantity', COALESCE(ec.quantity, 1),
          'notes', COALESCE(ec.notes, ''),
          'sort_order', ec.sort_order,
          'is_active', ec.is_active,
          'status', COALESCE(ec.status, 'InLot'),
          'detached_at', ec.detached_at,
          'c12_document_id', ec.c12_document_id
        ))
        FROM equipment_components ec
        WHERE ec.equipment_id = e.id
        ORDER BY ec.sort_order, ec.created_at
      ), '[]') AS components_json
    FROM accounting_document_lines l JOIN equipment e ON e.id = l.equipment_id
    WHERE l.document_id = ? ORDER BY l.line_order
  `);
  const receivedConsumablesStmt = db.prepare(`
    SELECT m.id, m.consumable_id, m.quantity, c.code, c.designation
    FROM consumable_movements m JOIN consumables c ON c.id = m.consumable_id
    WHERE m.document_id = ? AND m.movement_type = 'ACQUISITION' ORDER BY m.occurred_at, m.id
  `);
  return orders.map((order) => {
    let saved = {};
    try { saved = JSON.parse(order.unit_snapshot_json || '{}'); } catch { /* legacy order */ }
    return {
      ...order,
      supplier_unit_name: saved.supplier_unit?.name || order.supplier_unit_name,
      supplier_unit_name_ar: saved.supplier_unit?.name_ar || order.supplier_unit_name_ar,
      supplier_unit_name_fr: saved.supplier_unit?.name_fr || order.supplier_unit_name_fr,
      receiving_unit_name: saved.receiving_unit?.name || order.receiving_unit_name,
      receiving_unit_name_ar: saved.receiving_unit?.name_ar || order.receiving_unit_name_ar,
      receiving_unit_name_fr: saved.receiving_unit?.name_fr || order.receiving_unit_name_fr,
      lines: linesStmt.all(order.id), attachments: attachmentsStmt.all(order.id),
      linked_equipment: order.kind === 'equipment' ? linkedEquipmentStmt.all(order.id) : [],
      received_equipment: order.c11_document_id ? receivedEquipmentStmt.all(order.c11_document_id) : [],
      received_consumables: order.c11_document_id ? receivedConsumablesStmt.all(order.c11_document_id) : [],
    };
  });
}

function requireOrder(id, kind) {
  const order = db.prepare('SELECT * FROM acquisition_orders WHERE id = ?').get(clean(id));
  if (!order || (kind && order.kind !== kind)) {
    const error = new Error('ملف التحقيق غير موجود');
    error.status = 404;
    throw error;
  }
  return order;
}

function createConsumableArticle(line, userId) {
  const codes = db.prepare('SELECT code FROM consumables').all().map((row) => row.code);
  const category = line.category_id ? db.prepare('SELECT * FROM consumable_categories WHERE id = ?').get(line.category_id) : null;
  const code = suggestNextConsumableCode(category?.code || null, codes);
  const id = makeId('consumable');
  const metadata = line.metadata && typeof line.metadata === 'object' ? { ...line.metadata } : {};
  if (line.brand && !metadata.manufacturer) {
    metadata.manufacturer = line.brand;
  }
  const metadataJson = JSON.stringify(metadata);

  db.prepare(`
    INSERT INTO consumables (id, code, designation, category_id, category, warehouse_id, unit_of_measure, metadata_json)
    VALUES (?, ?, ?, ?, ?, 'wh-cons-02', ?, ?)
  `).run(
    id,
    code,
    line.designation,
    category?.id || null,
    category ? (category.name_ar || category.name_fr) : null,
    line.unit_of_measure || 'Unité',
    metadataJson
  );
  logAudit(userId, 'CREATE_CONSUMABLE', 'Consumable', id, { code, designation: line.designation, source: 'acquisition' });
  return db.prepare('SELECT * FROM consumables WHERE id = ?').get(id);
}

function resolveConsumable(line, userId) {
  if (line.consumable_id) {
    const article = db.prepare('SELECT * FROM consumables WHERE id = ? AND is_active = 1').get(line.consumable_id);
    if (!article) throw Object.assign(new Error('مادة مستهلكة غير موجودة'), { status: 400 });

    const categoryId = line.category_id || article.category_id;
    let existingMeta = {};
    try { existingMeta = JSON.parse(article.metadata_json || '{}'); } catch {}
    const newMeta = line.metadata && typeof line.metadata === 'object' ? line.metadata : {};
    const mergedMeta = { ...existingMeta, ...newMeta };
    if (line.brand && !mergedMeta.manufacturer) mergedMeta.manufacturer = line.brand;

    db.prepare(`
      UPDATE consumables
      SET category_id = COALESCE(?, category_id),
          metadata_json = ?,
          unit_of_measure = COALESCE(?, unit_of_measure),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(categoryId || null, JSON.stringify(mergedMeta), line.unit_of_measure || null, article.id);

    return db.prepare('SELECT * FROM consumables WHERE id = ?').get(article.id);
  }

  const existing = db.prepare(`
    SELECT * FROM consumables WHERE is_active = 1 AND LOWER(TRIM(designation)) = LOWER(TRIM(?)) LIMIT 1
  `).get(line.designation);

  if (existing) {
    if (line.category_id || line.metadata || line.brand) {
      let existingMeta = {};
      try { existingMeta = JSON.parse(existing.metadata_json || '{}'); } catch {}
      const mergedMeta = { ...existingMeta, ...(line.metadata || {}) };
      if (line.brand && !mergedMeta.manufacturer) mergedMeta.manufacturer = line.brand;
      db.prepare(`
        UPDATE consumables
        SET category_id = COALESCE(?, category_id),
            metadata_json = ?,
            unit_of_measure = COALESCE(?, unit_of_measure),
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(line.category_id || null, JSON.stringify(mergedMeta), line.unit_of_measure || null, existing.id);
    }
    return db.prepare('SELECT * FROM consumables WHERE id = ?').get(existing.id);
  }

  return createConsumableArticle(line, userId);
}

// ---------------------------------------------------------------------------
// GET
// ---------------------------------------------------------------------------
export async function GET(req) {
  try {
    const session = await getCurrentSession();
    if (!session) return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const kind = searchParams.get('kind') === 'consumable' ? 'consumable' : 'equipment';
    const availableEquipment = kind === 'equipment' ? db.prepare(`
      SELECT e.id, e.inventory_number, e.designation, e.brand, e.model, e.serial_number
      FROM equipment e
      WHERE NOT EXISTS (SELECT 1 FROM acquisition_order_equipment a WHERE a.equipment_id = e.id)
        AND NOT EXISTS (
          SELECT 1 FROM accounting_document_lines l
          JOIN accounting_documents d ON d.id = l.document_id
          WHERE l.equipment_id = e.id AND d.type = 'C11' AND d.status != 'Cancelled'
        )
      ORDER BY e.inventory_number LIMIT 10000
    `).all() : [];
    const unlinkedConsumableReceipts = kind === 'consumable' ? db.prepare(`
      SELECT r.id, r.consumable_id, r.quantity, r.receipt_date,
        c.code, c.designation, c.category_id, c.unit_of_measure
      FROM consumable_receipts r JOIN consumables c ON c.id = r.consumable_id
      WHERE r.acquisition_order_id IS NULL AND r.purchase_order_number = '' AND r.quantity > 0
        AND c.is_active = 1
      ORDER BY c.code, r.receipt_date, r.id
    `).all() : [];
    return NextResponse.json({ orders: loadOrders(kind), availableEquipment, unlinkedConsumableReceipts });
  } catch (error) {
    console.error('Acquisitions GET error:', error);
    return NextResponse.json({ error: 'تعذر جلب ملفات التحقيق' }, { status: 500 });
  }
}

// ---------------------------------------------------------------------------
// POST
// ---------------------------------------------------------------------------
export async function POST(req) {
  try {
    const session = await getCurrentSession();
    if (!session) return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });

    const body = await req.json();
    const action = clean(body.action);
    const permission = action === 'save_consumable_order' ? 'consumables' : 'equipment';
    if (!canPerform(session, permission)) {
      return NextResponse.json({ error: 'ليس لديك صلاحية تنفيذ هذه العملية' }, { status: 403 });
    }

    if (action === 'save_equipment_order') return saveEquipmentOrder(body, session);
    if (action === 'delete_order') return deleteOrder(body, session);
    if (action === 'generate_c11') return generateC11(body, session);
    if (action === 'update_c11') return updateC11(body, session);
    if (action === 'receive_equipment') return receiveEquipment(body, session);
    if (action === 'update_exit_voucher') return updateExitVoucher(body, session);
    if (action === 'save_consumable_order') return saveConsumableOrder(body, session);

    return NextResponse.json({ error: 'إجراء غير مدعوم' }, { status: 400 });
  } catch (error) {
    if (error.status) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Acquisitions POST error:', error);
    return NextResponse.json({ error: error.message || 'تعذر حفظ العملية' }, { status: 500 });
  }
}

// 1. Ordre de mouvement -------------------------------------------------------
function saveEquipmentOrder(body, session) {
  const referenceNumber = clean(body.reference_number);
  const selectedIds = Array.isArray(body.existing_equipment_ids)
    ? [...new Set(body.existing_equipment_ids.map(clean).filter(Boolean))] : [];
  if (body.existing_equipment_mode && selectedIds.length === 0) return NextResponse.json({ error: 'اختر قطعة عتاد واحدة على الأقل لأمر التحرك' }, { status: 400 });
  const selectedEquipment = selectedIds.length ? db.prepare(`
    SELECT id, designation FROM equipment WHERE id IN (${selectedIds.map(() => '?').join(',')})
  `).all(...selectedIds) : [];
  if (selectedEquipment.length !== selectedIds.length) return NextResponse.json({ error: 'بعض العتاد المحدد غير موجود أو غير نشط' }, { status: 400 });
  const existingId = clean(body.id);
  if (selectedIds.length) {
    const reserved = db.prepare(`SELECT equipment_id FROM acquisition_order_equipment
      WHERE equipment_id IN (${selectedIds.map(() => '?').join(',')}) AND order_id != ?`).all(...selectedIds, existingId);
    if (reserved.length) return NextResponse.json({ error: 'بعض العتاد مرتبط بالفعل بأمر تحرك آخر' }, { status: 409 });
    const documented = db.prepare(`SELECT l.equipment_id FROM accounting_document_lines l
      JOIN accounting_documents d ON d.id = l.document_id
      WHERE l.equipment_id IN (${selectedIds.map(() => '?').join(',')})
        AND d.type = 'C11' AND d.status != 'Cancelled'
        AND d.id != COALESCE((SELECT c11_document_id FROM acquisition_orders WHERE id = ?), '')`).all(...selectedIds, existingId);
    if (documented.length) return NextResponse.json({ error: 'بعض العتاد لديه سند C11 سابق' }, { status: 409 });
  }
  const quantityByName = new Map();
  selectedEquipment.forEach((item) => quantityByName.set(item.designation, (quantityByName.get(item.designation) || 0) + 1));
  const lines = selectedIds.length
    ? [...quantityByName].map(([designation, quantity]) => ({ designation, quantity }))
    : cleanOrderLines(body.lines);
  if (!referenceNumber) return NextResponse.json({ error: 'رقم أمر التحرك (O.M) إجباري' }, { status: 400 });
  if (!isMovementParty(getUnit(clean(body.supplier_unit_id))) || !isMovementParty(getUnit(clean(body.receiving_unit_id)))) {
    return NextResponse.json({ error: 'اختر ESG أو هيكلاً خارجياً نشطاً لكل من الجهة الممونة والمستلمة' }, { status: 400 });
  }

  let existingOrder = null;
  if (existingId) {
    existingOrder = requireOrder(existingId, 'equipment');
  } else {
    if (lines.length === 0) return NextResponse.json({ error: 'أضف سطراً واحداً على الأقل (التسمية والعدد)' }, { status: 400 });
  }
  const id = existingId || makeId('acq');

  db.transaction(() => {
    const values = [
      referenceNumber, clean(body.reference_date) || null, clean(body.plan_year) || null,
      body.is_out_of_plan ? 1 : 0, clean(body.supplier_unit_id), clean(body.receiving_unit_id),
      clean(body.notes) || null,
    ];
    if (existingId) {
      if (existingOrder.status !== 'Ordered' && Array.isArray(body.existing_equipment_ids)) {
        const priorIds = db.prepare('SELECT equipment_id FROM acquisition_order_equipment WHERE order_id = ? ORDER BY equipment_id').all(id).map((row) => row.equipment_id);
        if (JSON.stringify([...selectedIds].sort()) !== JSON.stringify(priorIds)) throw Object.assign(new Error('لا يمكن تغيير قائمة العتاد بعد إنشاء C11'), { status: 409 });
      }
      db.prepare(`
        UPDATE acquisition_orders
        SET reference_number = ?, reference_date = ?, plan_year = ?, is_out_of_plan = ?,
            supplier_unit_id = ?, receiving_unit_id = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(...values, id);
      db.prepare('UPDATE acquisition_orders SET unit_snapshot_json = ? WHERE id = ?')
        .run(orderUnitSnapshot(clean(body.supplier_unit_id), clean(body.receiving_unit_id)), id);

      if (Array.isArray(body.lines) && !body.existing_equipment_mode) updateExpectedEquipmentLines(existingOrder, lines);
      else if (existingOrder.status === 'Ordered' && lines.length > 0) {
        db.prepare('DELETE FROM acquisition_order_lines WHERE order_id = ?').run(id);
        const insertLine = db.prepare(`INSERT INTO acquisition_order_lines (id, order_id, line_order, designation, quantity)
          VALUES (?, ?, ?, ?, ?)`);
        lines.forEach((line, index) => insertLine.run(makeId('acql'), id, index + 1, line.designation, line.quantity));
      }

      // Synchronize with linked C11 document if already issued
      if (existingOrder.c11_document_id) {
        const supplier = getUnit(clean(body.supplier_unit_id));
        const recipient = getUnit(clean(body.receiving_unit_id));

        db.prepare(`
          UPDATE accounting_documents
          SET movement_order_number = ?, movement_order_date = ?, equipment_plan_year = ?,
              is_out_of_plan = ?, source_unit_id = ?, target_unit_id = ?,
              title = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(
          referenceNumber, clean(body.reference_date) || null, clean(body.plan_year) || null,
          body.is_out_of_plan ? 1 : 0, clean(body.supplier_unit_id), clean(body.receiving_unit_id),
          `سند C11 - أمر التحرك رقم ${referenceNumber}`,
          existingOrder.c11_document_id
        );

        const snapRow = db.prepare('SELECT payload_json FROM accounting_document_snapshots WHERE document_id = ?').get(existingOrder.c11_document_id);
        let snap = {};
        try { snap = JSON.parse(snapRow?.payload_json || '{}'); } catch { snap = {}; }
        snap.c11_movement_order_number = referenceNumber;
        snap.c11_movement_order_date = clean(body.reference_date) || '';
        snap.c11_plan_year = clean(body.plan_year) || '';
        snap.c11_is_out_of_plan = Boolean(body.is_out_of_plan);
        snap.source_unit = unitLabel(supplier);
        snap.target_unit = unitLabel(recipient);
        snap.c11_dispatch_reference = [referenceNumber, clean(body.reference_date)].filter(Boolean).join(' — ');
        if (body.plan_year) {
          snap.c11_transfer_reference = `مخطط التجهيز ${body.plan_year}`;
        }

        db.prepare(`
          INSERT INTO accounting_document_snapshots (document_id, payload_json) VALUES (?, ?)
          ON CONFLICT(document_id) DO UPDATE SET payload_json = excluded.payload_json
        `).run(existingOrder.c11_document_id, JSON.stringify(snap));
      }
    } else {
      db.prepare(`
        INSERT INTO acquisition_orders (
          id, kind, reference_number, reference_date, plan_year, is_out_of_plan,
          supplier_unit_id, receiving_unit_id, notes, status, created_by
        ) VALUES (?, 'equipment', ?, ?, ?, ?, ?, ?, ?, 'Ordered', ?)
      `).run(id, ...values, session.userId);
      db.prepare('UPDATE acquisition_orders SET unit_snapshot_json = ? WHERE id = ?')
        .run(orderUnitSnapshot(clean(body.supplier_unit_id), clean(body.receiving_unit_id)), id);

      const insertLine = db.prepare(`
        INSERT INTO acquisition_order_lines (id, order_id, line_order, designation, quantity)
        VALUES (?, ?, ?, ?, ?)
      `);
      lines.forEach((line, index) => insertLine.run(makeId('acql'), id, index + 1, line.designation, line.quantity));
    }
    if (!existingId || existingOrder.status === 'Ordered') {
      db.prepare('DELETE FROM acquisition_order_equipment WHERE order_id = ?').run(id);
      const link = db.prepare('INSERT INTO acquisition_order_equipment (order_id, equipment_id) VALUES (?, ?)');
      selectedIds.forEach((equipmentId) => link.run(id, equipmentId));
    }
  })();

  logAudit(session.userId, existingId ? 'UPDATE_MOVEMENT_ORDER' : 'CREATE_MOVEMENT_ORDER', 'AcquisitionOrder', id, {
    reference_number: referenceNumber, lines: lines.length,
  });
  return NextResponse.json({ success: true, id, message: `تم حفظ أمر التحرك رقم ${referenceNumber}` });
}

function updateC11(body, session) {
  const orderId = clean(body.order_id);
  const order = requireOrder(orderId, 'equipment');
  if (!order.c11_document_id) {
    return NextResponse.json({ error: 'سند C11 غير منشأ لهذا الأمر بعد' }, { status: 400 });
  }

  const documentDate = clean(body.document_date);
  const documentNumber = clean(body.document_number);
  const notes = clean(body.notes);

  if (!documentDate || !/^\d{4}-\d{2}-\d{2}$/.test(documentDate)) {
    return NextResponse.json({ error: 'تاريخ سند C11 غير صالح' }, { status: 400 });
  }

  db.transaction(() => {
    if (Array.isArray(body.lines)) updateExpectedEquipmentLines(order, cleanOrderLines(body.lines));
    if (documentNumber) {
      db.prepare(`
        UPDATE accounting_documents
        SET number = ?, issued_at = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(documentNumber, documentDate, notes || null, order.c11_document_id);
      db.prepare('UPDATE accounting_movements SET document_number = ? WHERE document_id = ?')
        .run(documentNumber, order.c11_document_id);
      db.prepare(`UPDATE journal_c13 SET document_number = ?
        WHERE movement_id IN (SELECT id FROM accounting_movements WHERE document_id = ?)`)
        .run(documentNumber, order.c11_document_id);
    } else {
      db.prepare(`
        UPDATE accounting_documents
        SET issued_at = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(documentDate, notes || null, order.c11_document_id);
    }

    const snapRow = db.prepare('SELECT payload_json FROM accounting_document_snapshots WHERE document_id = ?').get(order.c11_document_id);
    let snap = {};
    try { snap = JSON.parse(snapRow?.payload_json || '{}'); } catch { snap = {}; }
    snap.c11_document_date = documentDate;
    if (notes) snap.notes = notes;

    db.prepare(`
      INSERT INTO accounting_document_snapshots (document_id, payload_json) VALUES (?, ?)
      ON CONFLICT(document_id) DO UPDATE SET payload_json = excluded.payload_json
    `).run(order.c11_document_id, JSON.stringify(snap));
  })();

  logAudit(session.userId, 'UPDATE_C11_DETAILS', 'AccountingDocument', order.c11_document_id, {
    order_id: orderId, document_date: documentDate, document_number: documentNumber,
  });

  return NextResponse.json({ success: true, message: 'تم تحديث بيانات سند C11 بنجاح' });
}

function updateExitVoucher(body, session) {
  const orderId = clean(body.order_id);
  const order = requireOrder(orderId, 'equipment');
  const voucherNumber = clean(body.exit_voucher_number);
  const voucherDate = clean(body.exit_voucher_date) || today();
  const notes = clean(body.notes);

  if (!voucherNumber) {
    return NextResponse.json({ error: 'رقم وثيقة الخروج إجباري' }, { status: 400 });
  }

  const receivedRows = db.prepare(`SELECT l.id AS line_id, e.* FROM accounting_document_lines l
    JOIN equipment e ON e.id = l.equipment_id WHERE l.document_id = ?`).all(order.c11_document_id || '');
  const submitted = Array.isArray(body.equipment) ? body.equipment : null;
  const submittedConsumables = Array.isArray(body.consumables) ? body.consumables : null;
  const removedIds = new Set(Array.isArray(body.remove_equipment_ids) ? body.remove_equipment_ids.map(clean) : []);
  if (submitted) {
    const submittedIds = submitted.map((row) => clean(row.id));
    const expectedIds = receivedRows.map((row) => row.id);
    if (new Set(submittedIds).size !== submittedIds.length ||
      [...submittedIds, ...removedIds].some((id) => !expectedIds.includes(id)) ||
      new Set([...submittedIds, ...removedIds]).size !== expectedIds.length) {
      return NextResponse.json({ error: 'La liste des articles a changé. Rechargez le bon de sortie.' }, { status: 409 });
    }
  }
  const savedConsumables = submittedConsumables ? db.prepare(`SELECT m.id, m.consumable_id, m.quantity, c.designation
    FROM consumable_movements m JOIN consumables c ON c.id = m.consumable_id
    WHERE m.document_id = ? AND m.movement_type = 'ACQUISITION'`).all(order.c11_document_id || '') : [];
  if (submittedConsumables && (new Set(submittedConsumables.map((row) => clean(row.id))).size !== savedConsumables.length ||
    submittedConsumables.some((row) => !savedConsumables.some((saved) => saved.id === clean(row.id))))) {
    return NextResponse.json({ error: 'La liste des consommables a changé. Rechargez le bon de sortie.' }, { status: 409 });
  }

  // Prepare component edits before opening the transaction. The edit form sends
  // the complete composition of every received item, including keyboards,
  // mice, chargers and other accessories belonging to a laptop/AIO/desktop lot.
  const componentPlans = new Map();
  if (submitted) {
    const categoryList = db.prepare('SELECT * FROM equipment_categories').all();
    const categoryIds = new Set(categoryList.map((category) => category.id));
    const comparable = (component) => [
      component.component_type, component.category_id || '', component.designation,
      component.brand || '', component.model || '', component.serial_number || '',
      component.inventory_number || '', Number(component.quantity) || 1, component.notes || '',
    ];

    for (const row of submitted) {
      if (!Array.isArray(row.components)) continue;
      const equipment = receivedRows.find((item) => item.id === clean(row.id));
      const existing = db.prepare(`SELECT * FROM equipment_components WHERE equipment_id = ? ORDER BY sort_order, created_at`).all(equipment.id);
      const existingById = new Map(existing.map((component) => [component.id, component]));
      const rawIds = row.components.map((component) => clean(component?.id)).filter(Boolean);
      if (new Set(rawIds).size !== rawIds.length || rawIds.some((id) => !existingById.has(id))) {
        return NextResponse.json({ error: `La liste des composants de ${equipment.inventory_number} a changé. Rechargez le bon de sortie.` }, { status: 409 });
      }
      if (row.components.length > 50) {
        return NextResponse.json({ error: `Le matériel ${equipment.inventory_number} ne peut pas dépasser 50 composants.` }, { status: 400 });
      }

      const nextInventory = clean(row.inventory_number).toUpperCase() || equipment.inventory_number;
      const cleaned = cleanEquipmentComponents(row.components, { categories: categoryList }).map((component, index) => {
        const previous = component.id ? existingById.get(component.id) : null;
        let componentInventory = component.inventory_number || `${nextInventory}/${String(index + 1).padStart(2, '0')}`;
        if (previous && nextInventory !== equipment.inventory_number
          && componentInventory.startsWith(`${equipment.inventory_number}/`)) {
          componentInventory = `${nextInventory}${componentInventory.slice(equipment.inventory_number.length)}`;
        }
        return {
          ...component,
          id: previous?.id || '',
          category_id: previous ? previous.category_id : (categoryIds.has(component.category_id)
            ? component.category_id
            : (getDefaultCategoryForComponentType(component.component_type, categoryList)?.id || equipment.category_id)),
          inventory_number: componentInventory,
          is_active: previous ? previous.is_active : 1,
          status: previous ? previous.status : 'InLot',
          original_equipment_id: previous?.original_equipment_id || equipment.id,
          parent_lot_number: nextInventory,
          c12_document_id: previous?.c12_document_id || null,
          detached_at: previous?.detached_at || null,
        };
      });

      const keptIds = new Set(cleaned.map((component) => component.id).filter(Boolean));
      const removed = existing.filter((component) => !keptIds.has(component.id));
      const protectedComponent = (component) => Number(component.is_active) === 0
        || ['Detached', 'ConvertedToAsset'].includes(component.status) || component.c12_document_id || component.detached_at;
      for (const component of removed) {
        if (protectedComponent(component)) {
          return NextResponse.json({ error: `Le composant « ${component.designation} » est déjà détaché ou utilisé et ne peut être retiré du bon.` }, { status: 409 });
        }
      }
      for (const component of cleaned) {
        const previous = component.id ? existingById.get(component.id) : null;
        if (previous && protectedComponent(previous)
          && JSON.stringify(comparable(component)) !== JSON.stringify(comparable(previous))) {
          return NextResponse.json({ error: `Le composant « ${previous.designation} » est protégé par un mouvement ultérieur.` }, { status: 409 });
        }
      }

      const serials = new Set();
      for (const component of cleaned) {
        const serial = clean(component.serial_number).toUpperCase();
        if (!serial || allowsRepeatedAccessoryNumber(component)) continue;
        if (serials.has(serial)) {
          return NextResponse.json({ error: `Le numéro S/N ${component.serial_number} est répété dans ${equipment.inventory_number}.` }, { status: 409 });
        }
        serials.add(serial);
        const duplicate = db.prepare(`
          SELECT id FROM equipment WHERE UPPER(TRIM(serial_number)) = ? AND id <> ?
          UNION ALL
          SELECT id FROM equipment_components
          WHERE UPPER(TRIM(serial_number)) = ? AND equipment_id <> ? AND is_active = 1
          LIMIT 1
        `).get(serial, equipment.id, serial, equipment.id);
        if (duplicate) {
          return NextResponse.json({ error: `Le numéro S/N ${component.serial_number} du composant « ${component.designation} » existe déjà.` }, { status: 409 });
        }
      }

      const changed = removed.length > 0 || cleaned.some((component, index) => {
        const previous = component.id ? existingById.get(component.id) : null;
        return !previous || JSON.stringify(comparable(component)) !== JSON.stringify(comparable({ ...previous, sort_order: index }));
      }) || cleaned.length !== existing.length;
      componentPlans.set(equipment.id, { cleaned, removed, changed });
    }
  }

  db.transaction(() => {
    if (submitted || submittedConsumables) {
      const byId = new Map(receivedRows.map((row) => [row.id, row]));
      for (const id of removedIds) {
        const previous = byId.get(id);
        const later = db.prepare(`SELECT 1 FROM accounting_document_lines WHERE equipment_id = ? AND document_id <> ?
          UNION SELECT 1 FROM accounting_movements WHERE equipment_id = ? AND document_id <> ? LIMIT 1`)
          .get(id, order.c11_document_id, id, order.c11_document_id);
        if (previous.logistic_state !== 'InStock' || later) {
          throw Object.assign(new Error(`L’article ${previous.inventory_number} a déjà été utilisé et ne peut être retiré`), { status: 409 });
        }
        const linked = db.prepare('SELECT 1 FROM acquisition_order_equipment WHERE order_id = ? AND equipment_id = ?')
          .get(orderId, id);
        db.prepare('DELETE FROM journal_c13 WHERE equipment_id = ? AND movement_id IN (SELECT id FROM accounting_movements WHERE document_id = ?)').run(id, order.c11_document_id);
        db.prepare('DELETE FROM accounting_movements WHERE document_id = ? AND equipment_id = ?').run(order.c11_document_id, id);
        db.prepare('DELETE FROM accounting_document_lines WHERE id = ?').run(previous.line_id);
        if (linked) db.prepare('UPDATE acquisition_order_equipment SET received_at = NULL WHERE order_id = ? AND equipment_id = ?').run(orderId, id);
        else db.prepare('DELETE FROM equipment WHERE id = ?').run(id);
        const expected = db.prepare(`SELECT id FROM acquisition_order_lines WHERE order_id = ? AND designation = ? AND quantity_received > 0
          ORDER BY line_order LIMIT 1`).get(orderId, previous.designation);
        if (expected) db.prepare('UPDATE acquisition_order_lines SET quantity_received = quantity_received - 1 WHERE id = ?').run(expected.id);
      }
      for (const row of submitted || []) {
        const previous = byId.get(clean(row.id));
        const componentPlan = componentPlans.get(previous.id);
        const inventory = clean(row.inventory_number).toUpperCase();
        const designation = clean(row.designation);
        const serial = clean(row.serial_number);
        const brand = clean(row.brand);
        const model = clean(row.model);
        if (!inventory || !designation) throw Object.assign(new Error('Désignation et numéro d’inventaire requis pour chaque article'), { status: 400 });
        const equipmentChanged = [inventory !== previous.inventory_number, designation !== previous.designation,
          serial !== clean(previous.serial_number), brand !== clean(previous.brand), model !== clean(previous.model)].some(Boolean);
        if (!equipmentChanged && !componentPlan?.changed) continue;
        const later = db.prepare(`SELECT 1 FROM accounting_document_lines WHERE equipment_id = ? AND document_id <> ?
          UNION SELECT 1 FROM accounting_movements WHERE equipment_id = ? AND document_id <> ? LIMIT 1`)
          .get(previous.id, order.c11_document_id, previous.id, order.c11_document_id);
        if (previous.logistic_state !== 'InStock' || later) {
          throw Object.assign(new Error(`L’article ${previous.inventory_number} a déjà été distribué : ses références historiques sont protégées`), { status: 409 });
        }
        if (equipmentChanged && serial && !allowsRepeatedAccessoryNumber({ designation })) {
          const duplicate = db.prepare(`SELECT id FROM equipment WHERE UPPER(TRIM(serial_number)) = ? AND id <> ?
            UNION ALL SELECT id FROM equipment_components WHERE UPPER(TRIM(serial_number)) = ?
              AND equipment_id <> ? AND is_active = 1 LIMIT 1`)
            .get(serial.toUpperCase(), previous.id, serial.toUpperCase(), previous.id);
          if (duplicate) throw Object.assign(new Error(`Le numéro S/N ${serial} existe déjà`), { status: 409 });
        }
        if (equipmentChanged) {
          db.prepare(`UPDATE equipment SET inventory_number = ?, designation = ?, brand = ?, model = ?, serial_number = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
            .run(inventory, designation, brand || null, model || null, serial || null, previous.id);
          db.prepare(`UPDATE accounting_movements SET idempotency_key = ?, after_state = ? WHERE document_id = ? AND equipment_id = ?`)
            .run(`entry-${inventory}`, JSON.stringify({ inventory_number: inventory, designation, state: 'InStock' }), order.c11_document_id, previous.id);
          db.prepare('UPDATE equipment_components SET parent_lot_number = ? WHERE equipment_id = ? AND parent_lot_number = ?')
            .run(inventory, previous.id, previous.inventory_number);
        }

        if (componentPlan?.changed) {
          for (const component of componentPlan.removed) {
            const used = db.prepare(`SELECT 1 FROM accounting_document_lines
              WHERE component_id = ? AND document_id <> ? LIMIT 1`).get(component.id, order.c11_document_id);
            if (used) throw Object.assign(new Error(`Le composant « ${component.designation} » est référencé par un document ultérieur.`), { status: 409 });
            db.prepare('DELETE FROM equipment_components WHERE id = ? AND equipment_id = ?').run(component.id, previous.id);
          }
          const updateComponent = db.prepare(`
            UPDATE equipment_components SET component_type = ?, category_id = ?, designation = ?, brand = ?, model = ?,
              serial_number = ?, inventory_number = ?, quantity = ?, notes = ?, sort_order = ?,
              parent_lot_number = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND equipment_id = ?
          `);
          const insertComponent = db.prepare(`
            INSERT INTO equipment_components (
              id, equipment_id, component_type, category_id, designation, brand, model, serial_number,
              inventory_number, quantity, notes, sort_order, original_equipment_id, parent_lot_number, status, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'InLot', 1)
          `);
          componentPlan.cleaned.forEach((component, index) => {
            if (component.id) {
              updateComponent.run(
                component.component_type, component.category_id || null, component.designation,
                component.brand || null, component.model || null, component.serial_number || null,
                component.inventory_number || null, component.quantity, component.notes || null,
                index + 1, inventory, component.id, previous.id,
              );
            } else {
              insertComponent.run(
                makeId('cmp'), previous.id, component.component_type, component.category_id || null,
                component.designation, component.brand || null, component.model || null,
                component.serial_number || null, component.inventory_number || null, component.quantity,
                component.notes || null, index + 1, previous.id, inventory,
              );
            }
          });
        }

        const finalComponents = db.prepare(`SELECT designation, serial_number, quantity FROM equipment_components
          WHERE equipment_id = ? AND is_active = 1 AND status NOT IN ('Detached', 'ConvertedToAsset')
          ORDER BY sort_order, created_at`).all(previous.id);
        const componentDetails = finalComponents
          .filter((component) => component.serial_number || Number(component.quantity) > 1)
          .map((component) => component.serial_number
            ? `${component.designation}: ${component.serial_number}`
            : `${component.designation} ×${component.quantity}`);
        db.prepare(`UPDATE accounting_document_lines
          SET nomenclature = ?, material_details = ?, registration_number = ?, serial_number = ? WHERE id = ?`)
          .run(designation, [brand, model, serial, ...componentDetails].filter(Boolean).join(' - '), inventory, serial || null, previous.line_id);
      }
      const savedConsumablesById = new Map(savedConsumables.map((row) => [row.id, row]));
      for (const row of submittedConsumables || []) {
        const previous = savedConsumablesById.get(clean(row.id));
        const nextQuantity = Number(row.quantity);
        if (!Number.isInteger(nextQuantity) || nextQuantity < 0) {
          throw Object.assign(new Error(`Quantité invalide pour ${previous.designation}`), { status: 400 });
        }
        const difference = nextQuantity - Number(previous.quantity);
        if (!difference) continue;
        const stock = db.prepare('SELECT stock_quantity FROM consumables WHERE id = ?').get(previous.consumable_id);
        if (Number(stock.stock_quantity) + difference < 0) {
          throw Object.assign(new Error(`Stock déjà utilisé : impossible de réduire ${previous.designation} de ${-difference}`), { status: 409 });
        }
        db.prepare('UPDATE consumables SET stock_quantity = stock_quantity + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
          .run(difference, previous.consumable_id);
        if (nextQuantity === 0) db.prepare('DELETE FROM consumable_movements WHERE id = ?').run(previous.id);
        else db.prepare('UPDATE consumable_movements SET quantity = ? WHERE id = ?').run(nextQuantity, previous.id);
        const expected = db.prepare(`SELECT id FROM acquisition_order_lines WHERE order_id = ? AND designation = ?
          ORDER BY line_order LIMIT 1`).get(orderId, previous.designation);
        if (expected) db.prepare('UPDATE acquisition_order_lines SET quantity_received = MAX(0, quantity_received + ?) WHERE id = ?')
          .run(difference, expected.id);
      }
      const refreshed = db.prepare('SELECT * FROM acquisition_order_lines WHERE order_id = ? ORDER BY line_order').all(orderId);
      const remainingEntries = db.prepare('SELECT COUNT(*) AS count FROM accounting_document_lines WHERE document_id = ?').get(order.c11_document_id).count;
      const remainingConsumables = db.prepare('SELECT COUNT(*) AS count FROM consumable_movements WHERE document_id = ?').get(order.c11_document_id).count;
      const status = remainingEntries + remainingConsumables === 0 ? 'C11Issued'
        : refreshed.every((line) => Number(line.quantity_received) >= Number(line.quantity)) ? 'Received' : 'PartiallyReceived';
      db.prepare('UPDATE acquisition_orders SET status = ? WHERE id = ?').run(status, orderId);
      db.prepare("UPDATE accounting_documents SET status = ?, executed_at = CASE WHEN ? = 'Approved' THEN NULL ELSE executed_at END WHERE id = ?")
        .run(status === 'C11Issued' ? 'Approved' : 'Executed', status === 'C11Issued' ? 'Approved' : 'Executed', order.c11_document_id);
      const snapshotRow = db.prepare('SELECT payload_json FROM accounting_document_snapshots WHERE document_id = ?').get(order.c11_document_id);
      let snapshot = {};
      try { snapshot = JSON.parse(snapshotRow?.payload_json || '{}'); } catch { snapshot = {}; }
      snapshot.c11_expected_lines = refreshed.map((line) => ({ line_id: line.id, designation: line.designation,
        quantity: line.quantity, quantity_delivered: line.quantity_received }));
      db.prepare('UPDATE accounting_document_snapshots SET payload_json = ? WHERE document_id = ?')
        .run(JSON.stringify(snapshot), order.c11_document_id);
    }
    db.prepare(`
      UPDATE acquisition_orders
      SET exit_voucher_number = ?, exit_voucher_date = ?, notes = COALESCE(?, notes), updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(voucherNumber, voucherDate, notes || null, orderId);

    if (order.c11_document_id) {
      db.prepare(`
        UPDATE accounting_documents
        SET exit_voucher_number = ?, exit_voucher_date = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(voucherNumber, voucherDate, order.c11_document_id);

      const snapRow = db.prepare('SELECT payload_json FROM accounting_document_snapshots WHERE document_id = ?').get(order.c11_document_id);
      let snap = {};
      try { snap = JSON.parse(snapRow?.payload_json || '{}'); } catch { snap = {}; }
      snap.c11_exit_voucher_number = voucherNumber;
      snap.c11_exit_voucher_date = voucherDate;
      snap.c11_supporting_document = [voucherNumber, voucherDate].filter(Boolean).join(' — ');

      db.prepare(`
        INSERT INTO accounting_document_snapshots (document_id, payload_json) VALUES (?, ?)
        ON CONFLICT(document_id) DO UPDATE SET payload_json = excluded.payload_json
      `).run(order.c11_document_id, JSON.stringify(snap));

      // Also update movements reference_number
      db.prepare(`
        UPDATE consumable_movements
        SET reference_number = ?, occurred_at = ?
        WHERE document_id = ?
      `).run(voucherNumber, voucherDate, order.c11_document_id);
    }
  }).immediate();

  logAudit(session.userId, 'UPDATE_EXIT_VOUCHER', 'AcquisitionOrder', orderId, {
    exit_voucher_number: voucherNumber, exit_voucher_date: voucherDate,
  });

  return NextResponse.json({ success: true, message: `تم تحديث وثيقة الخروج رقم ${voucherNumber}` });
}

function deleteOrder(body, session) {
  const order = requireOrder(body.id, 'equipment');
  const result = deleteAcquisitionOrderCascade(order.id, session, body.reason);
  return NextResponse.json({
    success: true,
    ...result,
    message: result.documentNumber
      ? `تم حذف أمر التحرك ${result.referenceNumber} وسند C11 المرتبط وكل الإدخالات التابعة له`
      : `تم حذف أمر التحرك ${result.referenceNumber}`,
  });
}

// 2. C11 from the O.M -----------------------------------------------------------
function generateC11(body, session) {
  const order = requireOrder(body.order_id, 'equipment');
  if (order.c11_document_id) {
    return NextResponse.json({ error: 'تم إنشاء سند C11 لهذا الأمر مسبقاً' }, { status: 409 });
  }
  const documentDate = clean(body.document_date) || today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(documentDate)) {
    return NextResponse.json({ error: 'تاريخ سند C11 غير صالح' }, { status: 400 });
  }
  const lines = db.prepare('SELECT * FROM acquisition_order_lines WHERE order_id = ? ORDER BY line_order').all(order.id);
  const supplier = getUnit(order.supplier_unit_id);
  const recipient = getUnit(order.receiving_unit_id);
  let savedOrderUnits = {};
  try { savedOrderUnits = JSON.parse(order.unit_snapshot_json || '{}'); } catch { /* legacy order */ }
  const documentId = makeId('doc');
  let documentNumber = '';

  db.transaction(() => {
    documentNumber = nextAnnualDocumentNumber(db, 'C11', documentYear(documentDate));
    db.prepare(`
      INSERT INTO accounting_documents (
        id, type, number, title, status, source_unit_id, target_unit_id,
        movement_order_number, movement_order_date, equipment_plan_year, is_out_of_plan,
        notes, issued_at, rule_version
      ) VALUES (?, 'C11', ?, ?, 'Approved', ?, ?, ?, ?, ?, ?, ?, ?, 'C11-ACQ-1.0')
    `).run(
      documentId, documentNumber, `سند C11 - أمر التحرك رقم ${order.reference_number}`,
      order.supplier_unit_id, order.receiving_unit_id,
      order.reference_number, order.reference_date, order.plan_year, order.is_out_of_plan,
      order.notes, documentDate,
    );
    db.prepare('INSERT INTO accounting_document_snapshots (document_id, payload_json) VALUES (?, ?)').run(
      documentId,
      JSON.stringify({
        organization: organizationSnapshot(),
        source_unit: savedOrderUnits.supplier_unit || unitLabel(supplier),
        target_unit: savedOrderUnits.receiving_unit || unitLabel(recipient),
        acquisition_order_id: order.id,
        c11_operation: 'receipt',
        c11_operation_label: C11_OPERATION_LABEL,
        c11_supplier_name: supplier ? (supplier.name_ar || supplier.name) : '',
        c11_recipient_name: recipient ? (recipient.name_ar || recipient.name) : '',
        c11_movement_order_number: order.reference_number,
        c11_movement_order_date: order.reference_date || '',
        c11_plan_year: order.plan_year || '',
        c11_is_out_of_plan: Boolean(order.is_out_of_plan),
        c11_document_date: documentDate,
        c11_exit_voucher_number: '',
        c11_exit_voucher_date: '',
        c11_dispatch_reference: [order.reference_number, order.reference_date].filter(Boolean).join(' — '),
        c11_transfer_reference: order.plan_year ? `مخطط التجهيز ${order.plan_year}` : (order.notes || ''),
        c11_expected_lines: lines.map((line) => ({
          line_id: line.id,
          designation: line.designation,
          quantity: line.quantity,
          quantity_delivered: 0,
        })),
      }),
    );
    db.prepare(`
      UPDATE acquisition_orders
      SET c11_document_id = ?, status = 'C11Issued', updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(documentId, order.id);
  }).immediate();

  logAudit(session.userId, 'GENERATE_C11_FROM_OM', 'AccountingDocument', documentId, {
    number: documentNumber, movement_order: order.reference_number,
  });
  return NextResponse.json({
    success: true, documentId, documentNumber,
    message: `تم إنشاء سند C11 رقم ${documentNumber} انطلاقاً من أمر التحرك ${order.reference_number}`,
  });
}

// 3. Bon de sortie: detailed entry into the register and stock ------------------
function receiveEquipment(body, session) {
  const order = requireOrder(body.order_id, 'equipment');
  if (!order.c11_document_id) {
    return NextResponse.json({ error: 'أنشئ سند C11 قبل إدخال وثيقة الخروج' }, { status: 409 });
  }
  const c11 = db.prepare('SELECT * FROM accounting_documents WHERE id = ?').get(order.c11_document_id);
  if (!c11 || c11.status === 'Cancelled') {
    return NextResponse.json({ error: 'سند C11 المرتبط غير موجود أو ملغى' }, { status: 409 });
  }

  const voucherNumber = clean(body.exit_voucher_number) || order.reference_number;
  const voucherDate = clean(body.exit_voucher_date) || today();
  const orderLines = db.prepare('SELECT * FROM acquisition_order_lines WHERE order_id = ? ORDER BY line_order').all(order.id);
  const orderLineIds = new Set(orderLines.map((line) => line.id));

  const equipmentRows = (Array.isArray(body.equipment) ? body.equipment : []).map((row) => ({
    line_id: orderLineIds.has(clean(row?.line_id)) ? clean(row.line_id) : null,
    category_id: clean(row?.category_id),
    designation: clean(row?.designation),
    brand: clean(row?.brand),
    model: clean(row?.model),
    serial_number: clean(row?.serial_number),
    inventory_number: clean(row?.inventory_number).toUpperCase(),
    rawComponents: Array.isArray(row?.components) ? row.components : [],
  }));
  const existingEquipmentIds = Array.isArray(body.existing_equipment_ids)
    ? [...new Set(body.existing_equipment_ids.map(clean).filter(Boolean))] : [];
  const linkedEquipment = db.prepare(`
    SELECT e.*, l.received_at FROM acquisition_order_equipment l
    JOIN equipment e ON e.id = l.equipment_id WHERE l.order_id = ?
  `).all(order.id);
  const existingEquipment = existingEquipmentIds.map((id) => linkedEquipment.find((item) => item.id === id));
  if (existingEquipment.some((item) => !item || item.received_at)) {
    return NextResponse.json({ error: 'بعض العتاد لم يعد متاحًا لهذه الوثيقة أو أُدخل سابقًا' }, { status: 409 });
  }
  const consumableRows = (Array.isArray(body.consumables) ? body.consumables : [])
    .map((row) => ({
      ...cleanOrderLines([row])[0],
      line_id: orderLineIds.has(clean(row?.line_id)) ? clean(row.line_id) : null,
    }))
    .filter((row) => row.quantity > 0);
  if (linkedEquipment.length && (existingEquipment.length !== linkedEquipment.length || equipmentRows.length || consumableRows.length)) {
    return NextResponse.json({ error: 'وثيقة الخروج لهذا الأمر تشمل جميع القطع المختارة فيه. إذا كانت القطع تتبع وثائق خروج مختلفة، أنشئ أمر تحرك مستقلاً لكل مجموعة.' }, { status: 409 });
  }

  if (equipmentRows.length === 0 && existingEquipment.length === 0 && consumableRows.length === 0) {
    return NextResponse.json({ error: 'أدخل سطراً واحداً على الأقل في وثيقة الخروج' }, { status: 400 });
  }
  if (equipmentRows.length + existingEquipment.length > 500) {
    return NextResponse.json({ error: 'لا يمكن أن تتجاوز وثيقة الخروج 500 جهاز' }, { status: 400 });
  }

  // Validate equipment rows.
  const categoryList = db.prepare('SELECT * FROM equipment_categories').all();
  const categories = new Map(categoryList.map((row) => [row.id, row]));
  const usedInventory = new Set(db.prepare('SELECT inventory_number FROM equipment').all()
    .map((row) => String(row.inventory_number).trim().toUpperCase()));
  const usedSerials = new Set(db.prepare(`
    SELECT e.serial_number, e.designation, NULL AS component_type FROM equipment e
    WHERE e.serial_number IS NOT NULL AND TRIM(e.serial_number) <> ''
    UNION ALL
    SELECT ec.serial_number, ec.designation, ec.component_type FROM equipment_components ec
    WHERE ec.is_active = 1 AND ec.serial_number IS NOT NULL AND TRIM(ec.serial_number) <> ''
  `).all().filter((row) => !allowsRepeatedAccessoryNumber(row)).map((row) => String(row.serial_number).trim().toUpperCase()));
  const inventoryYear = String(documentYear(voucherDate));

  for (let index = 0; index < equipmentRows.length; index += 1) {
    const row = equipmentRows[index];
    const label = `السطر ${index + 1}`;
    row.category = categories.get(row.category_id);
    if (!row.category) return NextResponse.json({ error: `اختر صنف العتاد في ${label}` }, { status: 400 });
    if (!row.designation) {
      row.designation = orderLines.find((line) => line.id === row.line_id)?.designation || '';
    }
    if (!row.designation) return NextResponse.json({ error: `تسمية العتاد مطلوبة في ${label}` }, { status: 400 });
    // A desktop set (lot) has no serial number of its own: its system unit carries it.
    // Laptops / all-in-ones keep theirs (their components are only accessories).
    if (!itemCarriesOwnSerial(row.rawComponents)) row.serial_number = '';
    if (!row.inventory_number) {
      row.inventory_number = suggestNextInventoryNumber(`INV-${inventoryYear}-0000`, [...usedInventory]);
    }
    if (usedInventory.has(row.inventory_number)) {
      return NextResponse.json({ error: `رقم الجرد ${row.inventory_number} مكرر أو مسجل مسبقاً` }, { status: 409 });
    }
    usedInventory.add(row.inventory_number);
    const serialKey = row.serial_number.toUpperCase();
    if (serialKey && !allowsRepeatedAccessoryNumber(row)) {
      if (usedSerials.has(serialKey)) {
        return NextResponse.json({ error: `الرقم التسلسلي ${row.serial_number} مكرر أو موجود مسبقاً` }, { status: 409 });
      }
      usedSerials.add(serialKey);
    }

    // Components and accessories of a composite set (free list: the O.M is rarely detailed).
    if (row.rawComponents.length > 50) {
      return NextResponse.json({ error: `لا يمكن أن يتجاوز عدد مكوّنات الجهاز 50 في ${label}` }, { status: 400 });
    }
    row.components = cleanEquipmentComponents(row.rawComponents, { categories: categoryList }).map((component, cIdx) => ({
      ...component,
      id: makeId('cmp'),
      category_id: categories.has(component.category_id)
        ? component.category_id
        : (getDefaultCategoryForComponentType(component.component_type, categoryList)?.id || row.category.id),
      inventory_number: component.inventory_number || `${row.inventory_number}/${String(cIdx + 1).padStart(2, '0')}`,
    }));
    for (const component of row.components) {
      const componentKey = component.serial_number.toUpperCase();
      if (!componentKey || allowsRepeatedAccessoryNumber(component)) continue;
      if (usedSerials.has(componentKey)) {
        return NextResponse.json({
          error: `الرقم التسلسلي ${component.serial_number} للمكوّن «${component.designation}» مكرر أو موجود مسبقاً (${label})`,
        }, { status: 409 });
      }
      usedSerials.add(componentKey);
    }
  }

  const effectiveLocationId = clean(body.location_id) || db.prepare(`
    SELECT l.id FROM storage_locations l
    JOIN warehouses w ON w.id = l.warehouse_id
    ORDER BY CASE WHEN w.organizational_unit_id = ? THEN 0 ELSE 1 END, l.created_at
    LIMIT 1
  `).get(order.receiving_unit_id)?.id;
  if (equipmentRows.length > 0 && !effectiveLocationId) {
    return NextResponse.json({ error: 'لا يوجد موقع تخزين مرتبط بالمخازن' }, { status: 400 });
  }
  const storageLocation = effectiveLocationId
    ? db.prepare('SELECT code, name FROM storage_locations WHERE id = ?').get(effectiveLocationId)
    : null;
  const recipient = getUnit(order.receiving_unit_id);
  // The O.M recipient (e.g. ESG) may differ from the unit that holds the equipment (e.g. C.I)
  const holderUnitId = resolveHolderUnitId({ locationId: effectiveLocationId, recipientUnitId: order.receiving_unit_id });

  const receivedByLine = new Map();
  const extraLines = new Map();
  const countReceived = (lineId, designation, quantity) => {
    if (lineId) {
      receivedByLine.set(lineId, (receivedByLine.get(lineId) || 0) + quantity);
    } else {
      extraLines.set(designation, (extraLines.get(designation) || 0) + quantity);
    }
  };

  db.transaction(() => {
    const lineOffset = db.prepare('SELECT COALESCE(MAX(line_order), 0) AS max FROM accounting_document_lines WHERE document_id = ?')
      .get(c11.id).max;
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
        quantity_invoiced, unit_price, quantity_after, audit_note,
        account_code, storage_position, unit_or_service
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 0, 1, NULL, 1, NULL, ?, ?, ?)
    `);
    const insertMovement = db.prepare(`
      INSERT INTO accounting_movements (
        id, document_id, document_number, document_type, equipment_id,
        movement_type, scope, impacts, actor_user_id, idempotency_key, rule_version, before_state, after_state
      ) VALUES (?, ?, ?, 'C11', ?, 'ExternalAssetEntry', 'ExternalInbound', 'C1', ?, ?, 'C11-ACQ-1.0', '{}', ?)
    `);

    const insertComponent = db.prepare(`
      INSERT INTO equipment_components (
        id, equipment_id, component_type, designation, brand, model,
        serial_number, inventory_number, category_id, notes, sort_order, original_equipment_id, parent_lot_number, status, quantity
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'InLot', ?)
    `);

    equipmentRows.forEach((row, index) => {
      const equipmentId = makeId('eq');
      insertEquipment.run(
        equipmentId, row.inventory_number, row.designation, row.category.id,
        row.brand || null, row.model || null, row.serial_number || null,
        holderUnitId, holderUnitId, effectiveLocationId,
        `وثيقة الخروج رقم ${voucherNumber} - أمر التحرك ${order.reference_number}`,
      );
      row.components.forEach((component, cIdx) => {
        insertComponent.run(
          component.id, equipmentId, component.component_type, component.designation,
          component.brand || null, component.model || null, component.serial_number || null,
          component.inventory_number, component.category_id, component.notes || null,
          cIdx + 1, equipmentId, row.inventory_number, component.quantity,
        );
      });
      const componentDetails = row.components
        .filter((component) => component.serial_number || component.quantity > 1)
        .map((component) => (component.serial_number
          ? `${component.designation}: ${component.serial_number}`
          : `${component.designation} ×${component.quantity}`));
      insertLine.run(
        makeId('line'), c11.id, equipmentId, lineOffset + index + 1, row.category.code || '',
        row.designation, [row.brand, row.model, row.serial_number, ...componentDetails].filter(Boolean).join(' - '),
        row.inventory_number, row.serial_number || null, row.category.code || '',
        storageLocation?.name || storageLocation?.code || '', recipient?.name || '',
      );
      insertMovement.run(
        makeId('mov'), c11.id, c11.number, equipmentId, session.userId,
        `entry-${row.inventory_number}`,
        JSON.stringify({ inventory_number: row.inventory_number, designation: row.designation, state: 'InStock' }),
      );
      countReceived(row.line_id, row.designation, 1);
    });

    const markLinked = db.prepare(`UPDATE acquisition_order_equipment SET received_at = CURRENT_TIMESTAMP
      WHERE order_id = ? AND equipment_id = ? AND received_at IS NULL`);
    existingEquipment.forEach((equipment, index) => {
      const matchingLine = orderLines.find((line) => line.designation === equipment.designation);
      if (markLinked.run(order.id, equipment.id).changes !== 1) throw new Error('تغيّر وضع أحد الأجهزة أثناء الحفظ');
      insertLine.run(
        makeId('line'), c11.id, equipment.id, lineOffset + equipmentRows.length + index + 1,
        equipment.category_id || '', equipment.designation,
        [equipment.brand, equipment.model].filter(Boolean).join(' - '),
        equipment.inventory_number, equipment.serial_number || null,
        equipment.category_id || '', storageLocation?.name || storageLocation?.code || '', recipient?.name || '',
      );
      insertMovement.run(makeId('mov'), c11.id, c11.number, equipment.id, session.userId,
        `entry-${equipment.inventory_number}`,
        JSON.stringify({ inventory_number: equipment.inventory_number, designation: equipment.designation, state: equipment.logistic_state }),
      );
      countReceived(matchingLine?.id || null, equipment.designation, 1);
    });

    const updateStock = db.prepare('UPDATE consumables SET stock_quantity = stock_quantity + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?');
    const insertConsumableMovement = db.prepare(`
      INSERT INTO consumable_movements (
        id, consumable_id, document_id, movement_type, quantity, organizational_unit_id,
        reference_number, occurred_at, notes, actor_user_id
      ) VALUES (?, ?, ?, 'ACQUISITION', ?, ?, ?, ?, ?, ?)
    `);
    consumableRows.forEach((row) => {
      const article = resolveConsumable(row, session.userId);
      updateStock.run(row.quantity, article.id);
      insertConsumableMovement.run(
        makeId('cons-movement'), article.id, c11.id, row.quantity, order.receiving_unit_id,
        voucherNumber, voucherDate,
        `وثيقة الخروج رقم ${voucherNumber} - أمر التحرك ${order.reference_number}`, session.userId,
      );
      countReceived(row.line_id, row.designation || article.designation, row.quantity);
    });

    // Order lines: received quantities and status.
    const updateOrderLine = db.prepare('UPDATE acquisition_order_lines SET quantity_received = quantity_received + ? WHERE id = ?');
    receivedByLine.forEach((quantity, lineId) => updateOrderLine.run(quantity, lineId));
    const insertExtraLine = db.prepare(`
      INSERT INTO acquisition_order_lines (id, order_id, line_order, designation, quantity, quantity_received)
      VALUES (?, ?, ?, ?, 0, ?)
    `);
    let nextOrder = orderLines.length;
    const extraLineIds = new Map();
    extraLines.forEach((quantity, designation) => {
      nextOrder += 1;
      const id = makeId('acql');
      insertExtraLine.run(id, order.id, nextOrder, designation, quantity);
      extraLineIds.set(designation, id);
    });
    const refreshedLines = db.prepare('SELECT * FROM acquisition_order_lines WHERE order_id = ? ORDER BY line_order').all(order.id);
    const fullyReceived = refreshedLines.every((line) => line.quantity_received >= line.quantity);

    db.prepare(`
      UPDATE acquisition_orders
      SET exit_voucher_number = ?, exit_voucher_date = ?, received_at = ?, status = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(voucherNumber, voucherDate, voucherDate, fullyReceived ? 'Received' : 'PartiallyReceived', order.id);

    // C11: exit voucher reference and delivered quantities per line.
    db.prepare(`
      UPDATE accounting_documents
      SET exit_voucher_number = ?, exit_voucher_date = ?, status = 'Executed',
          executed_at = COALESCE(executed_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(voucherNumber, voucherDate, c11.id);
    const snapshotRow = db.prepare('SELECT payload_json FROM accounting_document_snapshots WHERE document_id = ?').get(c11.id);
    let snapshot = {};
    try { snapshot = JSON.parse(snapshotRow?.payload_json || '{}'); } catch { snapshot = {}; }
    snapshot.c11_exit_voucher_number = voucherNumber;
    snapshot.c11_exit_voucher_date = voucherDate;
    snapshot.c11_supporting_document = [voucherNumber, voucherDate].filter(Boolean).join(' — ');
    snapshot.c11_expected_lines = refreshedLines.map((line) => ({
      line_id: line.id,
      designation: line.designation,
      quantity: line.quantity,
      quantity_delivered: line.quantity_received,
    }));
    db.prepare(`
      INSERT INTO accounting_document_snapshots (document_id, payload_json) VALUES (?, ?)
      ON CONFLICT(document_id) DO UPDATE SET payload_json = excluded.payload_json
    `).run(c11.id, JSON.stringify(snapshot));
  }).immediate();

  logAudit(session.userId, 'RECEIVE_EXIT_VOUCHER', 'AcquisitionOrder', order.id, {
    exit_voucher_number: voucherNumber, equipment: equipmentRows.length, consumables: consumableRows.length, c11: c11.number,
  });
  return NextResponse.json({
    success: true,
    message: `تم إدخال وثيقة الخروج رقم ${voucherNumber}: ${equipmentRows.length + existingEquipment.length} جهاز و ${consumableRows.length} سطر مستهلكات`,
  });
}

// Consumables: bon de commande --------------------------------------------------
function linkExistingConsumableStock(body, session, referenceNumber, receiptDate, vatRate, discountRate, supplierName, invoiceNumber) {
  const selected = Array.isArray(body.existing_receipts) ? body.existing_receipts : [];
  const ids = selected.map((row) => clean(row?.id));
  if (!ids.length || ids.some((id) => !id) || new Set(ids).size !== ids.length) {
    return NextResponse.json({ error: 'اختر وصول استيراد واحداً على الأقل دون تكرار' }, { status: 400 });
  }
  const id = makeId('acq');
  const totals = { gross: 0, ht: 0, ttc: 0 };
  db.transaction(() => {
    const receipts = db.prepare(`
      SELECT r.*, c.designation, c.category_id, c.unit_of_measure
      FROM consumable_receipts r JOIN consumables c ON c.id = r.consumable_id
      WHERE r.id IN (${ids.map(() => '?').join(',')})
        AND r.acquisition_order_id IS NULL AND r.purchase_order_number = '' AND r.quantity > 0
        AND c.is_active = 1
    `).all(...ids);
    if (receipts.length !== ids.length) {
      throw Object.assign(new Error('بعض أرصدة المستهلكات مرتبطة بسند طلب أو لم تعد متاحة'), { status: 409 });
    }
    const byId = new Map(receipts.map((receipt) => [receipt.id, receipt]));
    db.prepare(`
      INSERT INTO acquisition_orders (
        id, kind, reference_number, reference_date, supplier_name, invoice_number,
        vat_rate, discount_rate, status, received_at, notes, created_by, linked_existing_stock
      ) VALUES (?, 'consumable', ?, ?, ?, ?, ?, ?, 'Received', ?, ?, ?, 1)
    `).run(id, referenceNumber, receiptDate, supplierName, invoiceNumber, vatRate,
      discountRate, receiptDate, clean(body.notes) || null, session.userId);
    const insertLine = db.prepare(`
      INSERT INTO acquisition_order_lines (
        id, order_id, line_order, designation, quantity, quantity_received, unit_price,
        consumable_id, category_id, source_receipt_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updateReceipt = db.prepare(`
      UPDATE consumable_receipts SET acquisition_order_id = ?, purchase_order_number = ?,
        supplier_name = ?, invoice_number = ?, unit_price = ?, vat_rate = ?, discount_rate = ?,
        total_excluding_tax = ?, total_including_tax = ?
      WHERE id = ? AND acquisition_order_id IS NULL AND purchase_order_number = ''
    `);
    selected.forEach((selectedReceipt, index) => {
      const receipt = byId.get(ids[index]);
      const price = Number(selectedReceipt.unit_price ?? 0);
      if (!Number.isFinite(price) || price < 0) {
        throw Object.assign(new Error('سعر الوحدة غير صالح'), { status: 400 });
      }
      const gross = receipt.quantity * price;
      const ht = gross * (1 - discountRate / 100);
      const ttc = ht * (1 + vatRate / 100);
      totals.gross += gross; totals.ht += ht; totals.ttc += ttc;
      insertLine.run(makeId('acql'), id, index + 1, receipt.designation,
        receipt.quantity, receipt.quantity, price, receipt.consumable_id,
        receipt.category_id, receipt.id);
      const changed = updateReceipt.run(id, referenceNumber, supplierName, invoiceNumber,
        price, vatRate, discountRate, round2(ht), round2(ttc), receipt.id);
      if (changed.changes !== 1) {
        throw Object.assign(new Error('تعذر ربط رصيد مستهلك بسند الطلب'), { status: 409 });
      }
    });
  }).immediate();
  logAudit(session.userId, 'LINK_EXISTING_CONSUMABLE_STOCK', 'AcquisitionOrder', id,
    { reference_number: referenceNumber, receipt_count: ids.length });
  return NextResponse.json({ success: true, id,
    totals: { gross: round2(totals.gross), ht: round2(totals.ht), ttc: round2(totals.ttc) },
    message: `تم ربط سند الطلب رقم ${referenceNumber} بالمخزون الموجود دون زيادة الكميات` });
}

function saveConsumableOrder(body, session) {
  const referenceNumber = clean(body.reference_number);
  const lines = cleanOrderLines(body.lines, { withPrice: true });
  if (!referenceNumber) return NextResponse.json({ error: 'رقم سند الطلب (Bon de commande) إجباري' }, { status: 400 });

  const existingId = clean(body.id);
  const vatRate = Math.min(100, Math.max(0, numberValue(body.vat_rate)));
  const discountRate = Math.min(100, Math.max(0, numberValue(body.discount_rate)));
  const receiptDate = clean(body.reference_date) || today();
  const supplierName = clean(body.supplier_name) || null;
  const invoiceNumber = clean(body.invoice_number) || null;
  const notes = clean(body.notes) || null;

  if (body.existing_stock_mode && !existingId) {
    return linkExistingConsumableStock(body, session, referenceNumber, receiptDate,
      vatRate, discountRate, supplierName, invoiceNumber);
  }

  if (existingId) {
    const existingOrder = requireOrder(existingId, 'consumable');

    db.transaction(() => {
      db.prepare(`
        UPDATE acquisition_orders
        SET reference_number = ?, reference_date = ?, supplier_name = ?, invoice_number = ?,
            vat_rate = ?, discount_rate = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(referenceNumber, receiptDate, supplierName, invoiceNumber, vatRate, discountRate, notes, existingId);

      // Update existing lines if provided
      if (lines.length > 0) {
        lines.forEach((line) => {
          const metadata = line.metadata && typeof line.metadata === 'object' ? { ...line.metadata } : {};
          if (line.brand && !metadata.manufacturer) metadata.manufacturer = line.brand;
          const metadataJson = JSON.stringify(metadata);

          if (line.id) {
            db.prepare(`
              UPDATE acquisition_order_lines
              SET designation = ?, unit_price = ?, category_id = ?, brand = ?, metadata_json = ?
              WHERE id = ? AND order_id = ?
            `).run(line.designation, line.unit_price, line.category_id || null, line.brand || metadata.manufacturer || null, metadataJson, line.id, existingId);
          }

          if (existingOrder.linked_existing_stock && line.source_receipt_id) {
            const originalReceipt = db.prepare('SELECT quantity FROM consumable_receipts WHERE id = ? AND acquisition_order_id = ?')
              .get(line.source_receipt_id, existingId);
            if (!originalReceipt) throw Object.assign(new Error('رصيد المستهلك المرتبط غير موجود'), { status: 409 });
            const ht = originalReceipt.quantity * line.unit_price * (1 - discountRate / 100);
            const ttc = ht * (1 + vatRate / 100);
            db.prepare(`UPDATE consumable_receipts SET unit_price = ?, vat_rate = ?, discount_rate = ?,
              total_excluding_tax = ?, total_including_tax = ? WHERE id = ? AND acquisition_order_id = ?`)
              .run(line.unit_price, vatRate, discountRate, round2(ht), round2(ttc), line.source_receipt_id, existingId);
          }

          if (line.consumable_id) {
            let existingMeta = {};
            try {
              const row = db.prepare('SELECT metadata_json FROM consumables WHERE id = ?').get(line.consumable_id);
              existingMeta = JSON.parse(row?.metadata_json || '{}');
            } catch {}
            const merged = { ...existingMeta, ...metadata };
            db.prepare(`
              UPDATE consumables
              SET category_id = COALESCE(?, category_id),
                  metadata_json = ?,
                  unit_of_measure = COALESCE(?, unit_of_measure),
                  updated_at = CURRENT_TIMESTAMP
              WHERE id = ?
            `).run(line.category_id || null, JSON.stringify(merged), line.unit_of_measure || null, line.consumable_id);
          }
        });
      }

      // Update linked consumable_receipts
      if (existingOrder.linked_existing_stock) {
        db.prepare(`UPDATE consumable_receipts SET purchase_order_number = ?, supplier_name = ?,
          invoice_number = ?, vat_rate = ?, discount_rate = ? WHERE acquisition_order_id = ?`)
          .run(referenceNumber, supplierName, invoiceNumber, vatRate, discountRate, existingId);
      } else {
        db.prepare(`
          UPDATE consumable_receipts
          SET purchase_order_number = ?, supplier_name = ?, invoice_number = ?, receipt_date = ?,
              vat_rate = ?, discount_rate = ?, notes = ?
          WHERE acquisition_order_id = ?
        `).run(referenceNumber, supplierName, invoiceNumber, receiptDate, vatRate, discountRate, notes, existingId);
      }

      // Update linked consumable_movements
      db.prepare(`
        UPDATE consumable_movements
        SET reference_number = ?, occurred_at = ?
        WHERE reference_number = ? OR notes LIKE '%سند الطلب رقم ' || ? || '%'
      `).run(referenceNumber, receiptDate, existingOrder.reference_number, existingOrder.reference_number);
    })();

    logAudit(session.userId, 'UPDATE_PURCHASE_ORDER', 'AcquisitionOrder', existingId, {
      reference_number: referenceNumber, supplier_name: supplierName,
    });

    return NextResponse.json({
      success: true,
      id: existingId,
      message: `تم تعديل وتحديث سند الطلب رقم ${referenceNumber}`,
    });
  }

  if (lines.length === 0) return NextResponse.json({ error: 'أضف سطراً واحداً على الأقل (المادة والكمية)' }, { status: 400 });
  const id = makeId('acq');
  let totals = { gross: 0, ht: 0, ttc: 0 };

  db.transaction(() => {
    db.prepare(`
      INSERT INTO acquisition_orders (
        id, kind, reference_number, reference_date, supplier_name, invoice_number,
        vat_rate, discount_rate, status, received_at, notes, created_by
      ) VALUES (?, 'consumable', ?, ?, ?, ?, ?, ?, 'Received', ?, ?, ?)
    `).run(id, referenceNumber, receiptDate, supplierName, invoiceNumber, vatRate, discountRate, receiptDate,
      clean(body.notes) || null, session.userId);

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

    lines.forEach((line, index) => {
      const article = resolveConsumable(line, session.userId);
      const gross = line.quantity * line.unit_price;
      const ht = gross * (1 - discountRate / 100);
      const ttc = ht * (1 + vatRate / 100);
      totals = { gross: totals.gross + gross, ht: totals.ht + ht, ttc: totals.ttc + ttc };

      const metadata = line.metadata && typeof line.metadata === 'object' ? { ...line.metadata } : {};
      if (line.brand && !metadata.manufacturer) metadata.manufacturer = line.brand;
      const metadataJson = JSON.stringify(metadata);

      insertLine.run(
        makeId('acql'), id, index + 1, line.designation || article.designation,
        line.quantity, line.quantity, line.unit_price, article.id,
        line.category_id || article.category_id || null,
        line.brand || metadata.manufacturer || null,
        metadataJson
      );
      insertReceipt.run(
        makeId('cons-receipt'), article.id, referenceNumber, supplierName, invoiceNumber,
        receiptDate, line.quantity, line.unit_price, vatRate, discountRate,
        round2(ht), round2(ttc), clean(body.notes) || null, session.userId, id,
      );
      updateStock.run(line.quantity, article.id);
      insertMovement.run(makeId('cons-movement'), article.id, line.quantity, referenceNumber, receiptDate,
        `سند الطلب رقم ${referenceNumber}`, session.userId);
    });
  }).immediate();

  logAudit(session.userId, 'RECEIVE_PURCHASE_ORDER', 'AcquisitionOrder', id, {
    reference_number: referenceNumber, lines: lines.length, vatRate, discountRate, total_ttc: round2(totals.ttc),
  });
  return NextResponse.json({
    success: true, id,
    totals: { gross: round2(totals.gross), ht: round2(totals.ht), ttc: round2(totals.ttc) },
    message: `تم تسجيل سند الطلب رقم ${referenceNumber} وتحيين رصيد المخزون`,
  });
}
