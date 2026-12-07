import { randomUUID } from 'node:crypto';
import db from '@/lib/db';
import { RETURN_TECHNICAL_STATES } from '@/lib/equipment-states';

const makeId = (prefix) => `${prefix}-${randomUUID()}`;

function parseJson(value, fallback = {}) {
  try {
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

export const C12_EXECUTION_MESSAGES = {
  distribution: 'تم تنفيذ C12 وتحيين عهدة العتاد ورصيد المواد المستهلكة',
  reassignment: 'تم تنفيذ C12 وتحويل العهدة مباشرة إلى المستفيد الجديد دون التأثير على رصيد المخزن',
  restitution: 'تم تنفيذ C12 وإعادة العتاد والمواد غير المستعملة إلى المخزون مع تحيين العهدة',
};

// Executes a C12 (distribution, reassignment or restitution/réintégration):
// updates assignments, equipment state, components and consumable stock.
// Throws errors carrying an HTTP `status`. Returns { movementKind }.
export function runC12Execution(doc, session) {
  const id = doc.id;
      if (!['Draft', 'Submitted', 'Verified', 'Approved'].includes(doc.status)) {
        throw Object.assign(new Error("Ce document ne peut plus être exécuté"), { status: 400 });
      }
      if (doc.type !== 'C12') {
        throw Object.assign(new Error("L'exécution depuis cette interface est disponible pour le C12"), { status: 400 });
      }
      const snapshot = parseJson(db.prepare('SELECT payload_json FROM accounting_document_snapshots WHERE document_id = ?').get(id)?.payload_json, {});
      const movementKind = ['restitution', 'reassignment'].includes(snapshot.movement_kind)
        ? snapshot.movement_kind
        : 'distribution';
      const lines = db.prepare(`
        SELECT l.*, e.custodian_unit_id, e.location_id, e.logistic_state
        FROM accounting_document_lines l
        JOIN equipment e ON e.id = l.equipment_id
        WHERE l.document_id = ? AND l.equipment_id IS NOT NULL
        ORDER BY l.line_order
      `).all(id);
      const consumableLines = db.prepare(`
        SELECT l.*, c.stock_quantity, c.unit_of_measure
        FROM accounting_document_lines l
        JOIN consumables c ON c.id = l.consumable_id
        WHERE l.document_id = ? AND l.consumable_id IS NOT NULL
        ORDER BY l.line_order
      `).all(id);
      if (lines.length === 0 && consumableLines.length === 0) {
        throw Object.assign(new Error("Le C12 ne contient aucun article exécutable"), { status: 400 });
      }
      if (!doc.target_unit_id) {
        throw Object.assign(new Error("La structure destinataire du C12 est absente"), { status: 400 });
      }

      const activeAssignmentStmt = db.prepare(`
        SELECT * FROM equipment_assignments
        WHERE equipment_id = ? AND effective_to IS NULL
        ORDER BY created_at DESC LIMIT 1
      `);
      const uniqueEquipmentIds = [...new Set(lines.map((l) => l.equipment_id).filter(Boolean))];
      for (const eqId of uniqueEquipmentIds) {
        const line = lines.find((l) => l.equipment_id === eqId);
        const activeAssignment = activeAssignmentStmt.get(eqId);
        if (movementKind === 'distribution' && activeAssignment) {
          throw Object.assign(new Error(`L'équipement ${line.registration_number} est déjà affecté`), { status: 409 });
        }
        if (movementKind === 'restitution' && (!activeAssignment || activeAssignment.personnel_id !== doc.personnel_id)) {
          throw Object.assign(new Error(`L'équipement ${line.registration_number} n'est plus détenu par la personne sélectionnée`), { status: 409 });
        }
        if (movementKind === 'reassignment' && (
          !activeAssignment || activeAssignment.personnel_id !== snapshot.source_personnel?.id
        )) {
          throw Object.assign(new Error(`L'équipement ${line.registration_number} n'est plus détenu par le détenteur source`), { status: 409 });
        }
      }
      if (movementKind === 'reassignment' && consumableLines.length > 0) {
        throw Object.assign(new Error('Les consommables ne peuvent pas être réaffectés directement'), { status: 400 });
      }
      if (movementKind === 'distribution') {
        const unavailableConsumable = consumableLines.find((line) => Number(line.stock_quantity) < Number(line.quantity_delivered));
        if (unavailableConsumable) {
          throw Object.assign(new Error(`Stock insuffisant pour ${unavailableConsumable.nomenclature}`), { status: 409 });
        }
      }
      if (movementKind === 'restitution') {
        const outstandingStmt = db.prepare(`
          SELECT MAX(0, -COALESCE(SUM(quantity), 0)) AS outstanding_quantity
          FROM consumable_movements
          WHERE consumable_id = ? AND personnel_id = ?
        `);
        const excessiveReturn = consumableLines.find((line) => (
          Number(line.quantity_delivered) > Number(outstandingStmt.get(line.consumable_id, doc.personnel_id)?.outstanding_quantity || 0)
        ));
        if (excessiveReturn) {
          throw Object.assign(new Error(`La dotation restante de ${excessiveReturn.nomenclature} est insuffisante pour cette réintégration`), { status: 409 });
        }
      }

      const executedAt = new Date().toISOString();
      db.transaction(() => {
        const closeAssignment = db.prepare(`
          UPDATE equipment_assignments SET effective_to = ?
          WHERE equipment_id = ? AND effective_to IS NULL
        `);
        const insertAssignment = db.prepare(`
          INSERT INTO equipment_assignments (
            id, equipment_id, personnel_id, organizational_unit_id, document_id,
            assignment_type, effective_from, effective_to, snapshot_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        const updateEquipment = db.prepare(`
          UPDATE equipment SET custodian_unit_id = ?, logistic_state = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `);
        const restituteEquipment = db.prepare(`
          UPDATE equipment
          SET custodian_unit_id = ?, logistic_state = 'InStock', technical_state = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `);
        const insertMovement = db.prepare(`
          INSERT INTO accounting_movements (
            id, document_id, document_number, document_type, equipment_id,
            movement_type, scope, impacts, occurred_at, actor_user_id,
            idempotency_key, rule_version, before_state, after_state
          ) VALUES (?, ?, ?, 'C12', ?, ?, 'Internal', 'C1,U1', ?, ?, ?, 'C12-PERSONNEL-1.0', ?, ?)
        `);

        for (const eqId of uniqueEquipmentIds) {
          const firstLine = lines.find((l) => l.equipment_id === eqId);
          const equipmentBefore = db.prepare('SELECT * FROM equipment WHERE id = ?').get(eqId);
          const currentAssignment = activeAssignmentStmt.get(eqId);
          if (currentAssignment) closeAssignment.run(executedAt, eqId);

          const assignmentSnapshot = JSON.stringify({
            document_number: doc.number,
            movement_kind: movementKind,
            equipment: {
              id: eqId,
              inventory_number: firstLine?.registration_number || '',
              designation: firstLine?.nomenclature || '',
            },
            personnel: snapshot.personnel || null,
            target_unit: snapshot.target_unit || null,
          });

          if (movementKind === 'distribution' || movementKind === 'reassignment') {
            insertAssignment.run(makeId('assign'), eqId, doc.personnel_id, doc.target_unit_id,
              id, movementKind === 'reassignment' ? 'REASSIGNMENT' : 'ASSIGNMENT', executedAt, null, assignmentSnapshot);
            updateEquipment.run(doc.target_unit_id, 'InService', eqId);
          } else {
            insertAssignment.run(makeId('assign'), eqId, doc.personnel_id, doc.target_unit_id,
              id, 'RESTITUTION', executedAt, executedAt, assignmentSnapshot);
            const resultingState = RETURN_TECHNICAL_STATES.includes(firstLine?.resulting_technical_state)
              ? firstLine.resulting_technical_state
              : 'Functional';
            restituteEquipment.run(doc.target_unit_id, resultingState, eqId);
          }

          const equipmentAfter = db.prepare('SELECT * FROM equipment WHERE id = ?').get(eqId);
          insertMovement.run(
            makeId('movement'), id, doc.number, eqId,
            movementKind === 'distribution'
              ? 'PersonnelAssignment'
              : movementKind === 'reassignment' ? 'PersonnelReassignment' : 'PersonnelRestitution',
            executedAt, session.userId, `c12-personnel-${id}-${eqId}`,
            JSON.stringify({ equipment: equipmentBefore, assignment: currentAssignment || null }),
            JSON.stringify({
              equipment: equipmentAfter,
              personnel_id: movementKind === 'restitution' ? null : doc.personnel_id,
              source_personnel_id: movementKind === 'reassignment' ? snapshot.source_personnel?.id : null,
            })
          );
        }

        for (const line of lines) {
          if (line.component_id) {
            db.prepare(`
              UPDATE equipment_components
              SET status = 'Distributed', c12_document_id = ?, updated_at = CURRENT_TIMESTAMP
              WHERE id = ?
            `).run(id, line.component_id);
          }
        }

        const decrementConsumable = db.prepare(`
          UPDATE consumables
          SET stock_quantity = stock_quantity - ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND stock_quantity >= ?
        `);
        const incrementConsumable = db.prepare(`
          UPDATE consumables
          SET stock_quantity = stock_quantity + ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `);
        const insertConsumableMovement = db.prepare(`
          INSERT INTO consumable_movements (
            id, consumable_id, document_id, movement_type, quantity,
            personnel_id, organizational_unit_id, reference_number,
            occurred_at, notes, actor_user_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        const updatePrintedStockBalance = db.prepare(`
          UPDATE accounting_document_lines SET quantity_after = ? WHERE id = ?
        `);
        const currentStock = db.prepare('SELECT stock_quantity FROM consumables WHERE id = ?');
        for (const line of consumableLines) {
          const quantity = Number(line.quantity_delivered);
          if (movementKind === 'restitution') {
            incrementConsumable.run(quantity, line.consumable_id);
          } else {
            const update = decrementConsumable.run(quantity, line.consumable_id, quantity);
            if (update.changes !== 1) throw new Error(`Stock insuffisant pour ${line.nomenclature}`);
          }
          insertConsumableMovement.run(
            makeId('cons-movement'), line.consumable_id, id,
            movementKind === 'restitution' ? 'REINTEGRATION' : 'DISTRIBUTION',
            movementKind === 'restitution' ? quantity : -quantity,
            doc.personnel_id, doc.target_unit_id, doc.number, executedAt,
            snapshot.movement_reason || doc.notes || null, session.userId,
          );
          updatePrintedStockBalance.run(
            Number(currentStock.get(line.consumable_id)?.stock_quantity || 0),
            line.id,
          );
        }

        db.prepare(`
          UPDATE accounting_documents
          SET status = 'Executed', executed_at = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(executedAt, id);
        db.prepare(`
          INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details)
          VALUES (?, ?, 'EXECUTE_C12_PERSONNEL', 'AccountingDocument', ?, ?)
        `).run(makeId('audit'), session.userId, id, JSON.stringify({
          movementKind,
          equipmentCount: lines.length,
          consumableLineCount: consumableLines.length,
          personnelId: doc.personnel_id,
        }));
      })();

      return { movementKind };
}

// Undoes the equipment part of an executed C12 (used when the C12 is cancelled):
// - assignments created by this C12 are removed;
// - the assignment this C12 closed (holder before a réintégration/réaffectation) is reopened;
// - holder unit, logistic/technical state and location come back to their values
//   before execution (saved in accounting_movements.before_state).
// Refuses when a more recent, still valid C12 has moved the same equipment since.
export function reverseC12Execution(doc) {
  const snapshot = parseJson(
    db.prepare('SELECT payload_json FROM accounting_document_snapshots WHERE document_id = ?').get(doc.id)?.payload_json,
    {},
  );
  const movementKind = ['restitution', 'reassignment'].includes(snapshot.movement_kind) ? snapshot.movement_kind : 'distribution';
  const equipmentIds = [...new Set(db.prepare(`
    SELECT equipment_id FROM accounting_document_lines WHERE document_id = ? AND equipment_id IS NOT NULL
  `).all(doc.id).map((row) => row.equipment_id))];

  const movementStmt = db.prepare(`
    SELECT * FROM accounting_movements
    WHERE document_id = ? AND equipment_id = ? AND document_type = 'C12'
    ORDER BY occurred_at DESC LIMIT 1
  `);
  const laterMovementStmt = db.prepare(`
    SELECT am.document_number FROM accounting_movements am
    JOIN accounting_documents d ON d.id = am.document_id
    WHERE am.equipment_id = ? AND am.document_type = 'C12' AND am.document_id <> ?
      AND d.status <> 'Cancelled' AND am.occurred_at > ?
    ORDER BY am.occurred_at DESC LIMIT 1
  `);
  const activeAssignmentStmt = db.prepare(`
    SELECT * FROM equipment_assignments WHERE equipment_id = ? AND effective_to IS NULL LIMIT 1
  `);

  const plans = equipmentIds.map((equipmentId) => {
    const movement = movementStmt.get(doc.id, equipmentId);
    if (movement) {
      const later = laterMovementStmt.get(equipmentId, doc.id, movement.occurred_at);
      if (later) {
        const inventory = db.prepare('SELECT inventory_number FROM equipment WHERE id = ?').get(equipmentId)?.inventory_number;
        throw Object.assign(new Error(
          `لا يمكن إلغاء هذا السند: العتاد ${inventory || ''} تم تحريكه لاحقاً بالسند ${later.document_number}. ألغِ السند الأحدث أولاً.`,
        ), { status: 409 });
      }
    }
    return { equipmentId, before: movement ? parseJson(movement.before_state, {}) : null };
  });

  for (const { equipmentId, before } of plans) {
    db.prepare('DELETE FROM equipment_assignments WHERE equipment_id = ? AND document_id = ?').run(equipmentId, doc.id);

    if (before?.equipment) {
      const closedAssignment = before.assignment;
      if (closedAssignment?.id && !activeAssignmentStmt.get(equipmentId)) {
        db.prepare('UPDATE equipment_assignments SET effective_to = NULL WHERE id = ?').run(closedAssignment.id);
      }
      const previous = before.equipment;
      db.prepare(`
        UPDATE equipment
        SET custodian_unit_id = ?, logistic_state = ?, technical_state = ?, location_id = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(previous.custodian_unit_id, previous.logistic_state, previous.technical_state, previous.location_id, equipmentId);
      continue;
    }

    // No saved state (documents executed by older versions): best-effort restore.
    if (movementKind === 'distribution') {
      db.prepare(`
        UPDATE equipment SET logistic_state = 'InStock', custodian_unit_id = COALESCE(?, custodian_unit_id), updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(doc.source_unit_id || null, equipmentId);
    } else if (!activeAssignmentStmt.get(equipmentId)) {
      const previousAssignment = db.prepare(`
        SELECT * FROM equipment_assignments
        WHERE equipment_id = ? AND assignment_type <> 'RESTITUTION' AND effective_to IS NOT NULL
        ORDER BY effective_from DESC LIMIT 1
      `).get(equipmentId);
      if (previousAssignment) {
        db.prepare('UPDATE equipment_assignments SET effective_to = NULL WHERE id = ?').run(previousAssignment.id);
        db.prepare(`
          UPDATE equipment SET logistic_state = 'InService', custodian_unit_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
        `).run(previousAssignment.organizational_unit_id, equipmentId);
      }
    }
  }
  return { movementKind, equipmentCount: equipmentIds.length };
}
