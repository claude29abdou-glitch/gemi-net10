-- Repris tel quel de reference/next/src/lib/db.js (db.exec, ligne 776).
-- Idempotent (IF NOT EXISTS) : exécuté à chaque démarrage, comme lib/db.js.

CREATE INDEX IF NOT EXISTS idx_equipment_parent_lot ON equipment(parent_lot_number);
CREATE INDEX IF NOT EXISTS idx_equipment_components_orig ON equipment_components(original_equipment_id);
CREATE INDEX IF NOT EXISTS idx_equipment_components_status ON equipment_components(status);
CREATE INDEX IF NOT EXISTS idx_equipment_components_inv ON equipment_components(inventory_number);
CREATE INDEX IF NOT EXISTS idx_equipment_components_cat ON equipment_components(category_id);
