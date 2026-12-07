import { randomUUID } from 'node:crypto';
import db from '@/lib/db';
import { reverseC12Execution } from '@/lib/c12-execution';

const makeId = (prefix) => `${prefix}-${randomUUID()}`;

function conflict(message) {
  throw Object.assign(new Error(message), { status: 409 });
}

export function purgeAccountingDocument(documentId) {
  const document = db.prepare('SELECT number FROM accounting_documents WHERE id = ?').get(documentId);
  db.prepare('DELETE FROM journal_c13 WHERE movement_id IN (SELECT id FROM accounting_movements WHERE document_id = ?)').run(documentId);
  if (document?.number) db.prepare('DELETE FROM journal_c13 WHERE document_number = ?').run(document.number);
  db.prepare('DELETE FROM accounting_movements WHERE document_id = ?').run(documentId);
  db.prepare('DELETE FROM consumable_movements WHERE document_id = ?').run(documentId);
  db.prepare('DELETE FROM accounting_document_lines WHERE document_id = ?').run(documentId);
  db.prepare('DELETE FROM accounting_document_snapshots WHERE document_id = ?').run(documentId);
  db.prepare('UPDATE equipment_assignments SET document_id = NULL WHERE document_id = ?').run(documentId);
  db.prepare('UPDATE equipment_components SET c12_document_id = NULL WHERE c12_document_id = ?').run(documentId);
  db.prepare('UPDATE acquisition_orders SET c11_document_id = NULL WHERE c11_document_id = ?').run(documentId);
  db.prepare('UPDATE maintenance_interventions SET document_id = NULL WHERE document_id = ?').run(documentId);
  db.prepare('UPDATE maintenance_cases SET c7_document_id = NULL WHERE c7_document_id = ?').run(documentId);
  db.prepare('UPDATE maintenance_cases SET reintegration_document_id = NULL WHERE reintegration_document_id = ?').run(documentId);
  db.prepare('DELETE FROM accounting_documents WHERE id = ?').run(documentId);
}

function assertNoLaterEquipmentUse(equipment, ignoredDocumentId) {
  const laterDocument = db.prepare(`
    SELECT d.number FROM accounting_document_lines l
    JOIN accounting_documents d ON d.id = l.document_id
    WHERE l.equipment_id = ? AND l.document_id <> ? AND d.status <> 'Cancelled'
    UNION ALL
    SELECT d.number FROM accounting_movements m
    JOIN accounting_documents d ON d.id = m.document_id
    WHERE m.equipment_id = ? AND m.document_id <> ? AND d.status <> 'Cancelled'
    LIMIT 1
  `).get(equipment.id, ignoredDocumentId || '', equipment.id, ignoredDocumentId || '');
  const maintenance = db.prepare('SELECT deposit_number FROM maintenance_cases WHERE equipment_id = ? LIMIT 1').get(equipment.id);
  const assignment = db.prepare('SELECT id FROM equipment_assignments WHERE equipment_id = ? AND effective_to IS NULL LIMIT 1').get(equipment.id);
  if (laterDocument || maintenance || assignment || equipment.logistic_state !== 'InStock') {
    const reference = laterDocument?.number || (maintenance ? `bon de dépôt ${maintenance.deposit_number}` : 'un mouvement ultérieur');
    conflict(`Impossible de supprimer l’O.M : le matériel ${equipment.inventory_number} est déjà utilisé par ${reference}. Supprimez d’abord le mouvement le plus récent.`);
  }
}

export function deleteAcquisitionOrderCascade(orderId, session, reason = '') {
  const order = db.prepare("SELECT * FROM acquisition_orders WHERE id = ? AND kind = 'equipment'").get(orderId);
  if (!order) throw Object.assign(new Error('Ordre de mouvement introuvable'), { status: 404 });

  const c11 = order.c11_document_id
    ? db.prepare('SELECT * FROM accounting_documents WHERE id = ?').get(order.c11_document_id)
    : null;
  const documentEquipment = c11 ? db.prepare(`
    SELECT DISTINCT e.* FROM accounting_document_lines l
    JOIN equipment e ON e.id = l.equipment_id
    WHERE l.document_id = ?
  `).all(c11.id) : [];
  const linkedIds = new Set(db.prepare('SELECT equipment_id FROM acquisition_order_equipment WHERE order_id = ?').all(order.id).map((row) => row.equipment_id));
  const createdEquipment = documentEquipment.filter((equipment) => !linkedIds.has(equipment.id));
  createdEquipment.forEach((equipment) => assertNoLaterEquipmentUse(equipment, c11?.id));

  const consumableEntries = c11 ? db.prepare(`
    SELECT consumable_id, SUM(quantity) AS quantity
    FROM consumable_movements
    WHERE document_id = ? AND movement_type = 'ACQUISITION'
    GROUP BY consumable_id
  `).all(c11.id) : [];
  for (const entry of consumableEntries) {
    const article = db.prepare('SELECT code, designation, stock_quantity FROM consumables WHERE id = ?').get(entry.consumable_id);
    if (article && Number(article.stock_quantity) < Number(entry.quantity)) {
      conflict(`Impossible de supprimer l’O.M : une partie du stock de « ${article.designation || article.code} » a déjà été utilisée.`);
    }
  }

  db.transaction(() => {
    for (const entry of consumableEntries) {
      db.prepare('UPDATE consumables SET stock_quantity = stock_quantity - ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
        .run(entry.quantity, entry.consumable_id);
    }
    if (c11) purgeAccountingDocument(c11.id);
    for (const equipment of createdEquipment) db.prepare('DELETE FROM equipment WHERE id = ?').run(equipment.id);
    db.prepare('DELETE FROM acquisition_orders WHERE id = ?').run(order.id);
    db.prepare(`INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details)
      VALUES (?, ?, 'DELETE_MOVEMENT_ORDER_CASCADE', 'AcquisitionOrder', ?, ?)`)
      .run(makeId('audit'), session.userId, order.id, JSON.stringify({
        reference_number: order.reference_number,
        c11_number: c11?.number || null,
        removed_equipment: createdEquipment.map((item) => item.inventory_number),
        restored_consumables: consumableEntries,
        reason: String(reason || '').trim() || null,
      }));
  }).immediate();

  return {
    referenceNumber: order.reference_number,
    documentNumber: c11?.number || null,
    equipmentCount: createdEquipment.length,
    consumableCount: consumableEntries.length,
  };
}

export function deleteMaintenanceCaseCascade(caseId, session, reason = '') {
  const caseRow = db.prepare('SELECT * FROM maintenance_cases WHERE id = ?').get(caseId);
  if (!caseRow) throw Object.assign(new Error('Dossier de maintenance introuvable'), { status: 404 });
  const equipment = db.prepare('SELECT * FROM equipment WHERE id = ?').get(caseRow.equipment_id);
  if (!equipment) throw Object.assign(new Error('Équipement du dossier introuvable'), { status: 404 });

  const newerCase = db.prepare('SELECT deposit_number FROM maintenance_cases WHERE equipment_id = ? AND created_at > ? ORDER BY created_at LIMIT 1')
    .get(caseRow.equipment_id, caseRow.created_at);
  if (newerCase) conflict(`Supprimez d’abord le dossier de maintenance plus récent (bon de dépôt ${newerCase.deposit_number}).`);

  const ignoredDocs = [caseRow.c7_document_id, caseRow.reintegration_document_id].filter(Boolean);
  const placeholders = ignoredDocs.length ? ignoredDocs.map(() => '?').join(',') : "''";
  const laterMovement = db.prepare(`
    SELECT d.number FROM accounting_movements m
    JOIN accounting_documents d ON d.id = m.document_id
    WHERE m.equipment_id = ? AND m.document_id NOT IN (${placeholders})
      AND m.occurred_at > ? AND d.status <> 'Cancelled'
    ORDER BY m.occurred_at LIMIT 1
  `).get(caseRow.equipment_id, ...ignoredDocs, caseRow.created_at);
  if (laterMovement) conflict(`Supprimez d’abord le mouvement ultérieur ${laterMovement.number}.`);

  const c7 = caseRow.c7_document_id
    ? db.prepare('SELECT * FROM accounting_documents WHERE id = ?').get(caseRow.c7_document_id)
    : null;
  const reintegration = caseRow.reintegration_document_id
    ? db.prepare('SELECT * FROM accounting_documents WHERE id = ?').get(caseRow.reintegration_document_id)
    : null;

  db.transaction(() => {
    if (reintegration?.status === 'Executed') reverseC12Execution(reintegration);
    if (reintegration) purgeAccountingDocument(reintegration.id);
    if (c7) purgeAccountingDocument(c7.id);

    db.prepare(`DELETE FROM maintenance_interventions
      WHERE equipment_id = ? AND started_at = ?
        AND (document_id IS NULL OR document_id = ?)`)
      .run(caseRow.equipment_id, caseRow.deposited_at, caseRow.c7_document_id || '');
    db.prepare(`
      UPDATE equipment
      SET technical_state = COALESCE(?, technical_state),
          logistic_state = COALESCE(?, logistic_state),
          location_id = ?,
          custodian_unit_id = CASE WHEN ? = 'InService' THEN COALESCE(?, custodian_unit_id) ELSE custodian_unit_id END,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      caseRow.previous_technical_state || 'Functional',
      caseRow.previous_logistic_state || 'InStock',
      caseRow.previous_location_id || null,
      caseRow.previous_logistic_state || 'InStock',
      caseRow.holder_unit_id || null,
      caseRow.equipment_id,
    );
    db.prepare('DELETE FROM maintenance_cases WHERE id = ?').run(caseRow.id);
    db.prepare(`INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details)
      VALUES (?, ?, 'DELETE_MAINTENANCE_CASE_CASCADE', 'MaintenanceCase', ?, ?)`)
      .run(makeId('audit'), session.userId, caseRow.id, JSON.stringify({
        deposit_number: caseRow.deposit_number,
        c7_number: c7?.number || null,
        reintegration_number: reintegration?.number || null,
        equipment: equipment.inventory_number,
        restored_state: {
          technical: caseRow.previous_technical_state,
          logistic: caseRow.previous_logistic_state,
          location_id: caseRow.previous_location_id,
        },
        reason: String(reason || '').trim() || null,
      }));
  }).immediate();

  return {
    depositNumber: caseRow.deposit_number,
    c7Number: c7?.number || null,
    reintegrationNumber: reintegration?.number || null,
    inventoryNumber: equipment.inventory_number,
  };
}

