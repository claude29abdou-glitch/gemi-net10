import { randomUUID } from 'node:crypto';

export function managedEquipment(db, warehouseId, locationId = null) {
  const where = locationId ? 'e.location_id = ?' : 'l.warehouse_id = ?';
  return db.prepare(`
    SELECT e.id, e.accounting_unit_id, e.custodian_unit_id,
      EXISTS (SELECT 1 FROM equipment_assignments a WHERE a.equipment_id = e.id AND a.effective_to IS NULL) AS has_active_assignment,
      COALESCE(NULLIF(u.name_ar, ''), u.name) AS old_unit_name
    FROM equipment e
    JOIN storage_locations l ON l.id = e.location_id
    JOIN organizational_units u ON u.id = e.accounting_unit_id
    WHERE ${where}
  `).all(locationId || warehouseId);
}

// Run inside the caller's transaction, together with the warehouse/location edit.
export function transferEquipmentManagement(db, { equipment, oldUnitId, newUnit, warehouseId, actorUserId }) {
  const record = db.prepare(`
    INSERT INTO equipment_management_history
      (id, equipment_id, old_unit_id, new_unit_id, old_unit_name, new_unit_name, warehouse_id, actor_user_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const update = db.prepare(`
    UPDATE equipment
    SET accounting_unit_id = ?,
      custodian_unit_id = CASE WHEN custodian_unit_id = ? AND ? = 0 THEN ? ELSE custodian_unit_id END,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `);
  const newName = newUnit.name_ar || newUnit.name;
  for (const item of equipment) {
    if (item.accounting_unit_id === newUnit.id && (item.custodian_unit_id !== oldUnitId || item.has_active_assignment)) continue;
    record.run(`management-${randomUUID()}`, item.id, item.accounting_unit_id, newUnit.id,
      item.old_unit_name, newName, warehouseId, actorUserId);
    update.run(newUnit.id, oldUnitId, item.has_active_assignment, newUnit.id, item.id);
  }
}
