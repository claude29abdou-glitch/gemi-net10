import db from '@/lib/db';

// Unit that holds and manages new equipment (its store, C12 distribution, maintenance).
// It is always an INTERNAL accounting entity (active, accounting entity, with a parent):
// an external supplier such as DCNSI never holds equipment, even when it is the C11 source.
// C12 only offers equipment whose accounting unit is the distributing unit, so callers set
// both accounting_unit_id and custodian_unit_id to this unit.
function isInternalAccountingUnit(unitId) {
  if (!unitId) return false;
  return Boolean(db.prepare(`
    SELECT 1 FROM organizational_units
    WHERE id = ? AND is_active = 1 AND is_accounting_entity = 1 AND parent_id IS NOT NULL
  `).get(unitId));
}

export function resolveHolderUnitId({ locationId = null, recipientUnitId = null } = {}) {
  // 1. The unit that owns the store the equipment enters (e.g. Magasin Principal -> C.I)
  const storeUnitId = locationId
    ? db.prepare(`
        SELECT w.organizational_unit_id AS id
        FROM storage_locations l JOIN warehouses w ON w.id = l.warehouse_id
        WHERE l.id = ?
      `).get(locationId)?.id
    : null;
  if (isInternalAccountingUnit(storeUnitId)) return storeUnitId;

  // 2. The recipient, when it is itself an internal accounting entity
  if (isInternalAccountingUnit(recipientUnitId)) return recipientUnitId;

  // 3. Default internal accounting entity (same rule as the default C12 source)
  const fallback = db.prepare(`
    SELECT id FROM organizational_units
    WHERE is_active = 1 AND is_accounting_entity = 1 AND parent_id IS NOT NULL
    ORDER BY created_at LIMIT 1
  `).get()?.id;
  return fallback || recipientUnitId || null;
}
