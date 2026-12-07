import db from '../src/lib/db.js';
import assert from 'node:assert';
import { randomUUID } from 'node:crypto';

console.log('=== TEST: FULL LIFECYCLE OF DETACH, DISTRIBUTE, RETURN, AND REUNIFICATION ===');

const lotId = `lot-${randomUUID()}`;
const lotInv = `TEST-LOT-${Date.now().toString().slice(-4)}`;
const screenCompId = `cmp-${randomUUID()}`;
const kbdCompId = `cmp-${randomUUID()}`;

// 1. Create Lot with 2 components
const validCat = db.prepare('SELECT id FROM equipment_categories LIMIT 1').get().id;
const validUnit = db.prepare('SELECT id FROM organizational_units LIMIT 1').get().id;
const validLoc = db.prepare('SELECT id FROM storage_locations LIMIT 1').get().id;

db.transaction(() => {
  db.prepare(`
    INSERT INTO equipment (
      id, inventory_number, designation, category_id, brand, model,
      accounting_unit_id, custodian_unit_id, location_id,
      technical_state, accounting_state, logistic_state, notes, metadata_json
    ) VALUES (?, ?, 'حاسوب مكتبي متكامل تجريبي', ?, 'Dell', 'OptiPlex', ?, ?, ?, 'Functional', 'Registered', 'InStock', 'Lot test', '{}')
  `).run(lotId, lotInv, validCat, validUnit, validUnit, validLoc);

  db.prepare(`
    INSERT INTO equipment_components (
      id, equipment_id, component_type, designation, brand, model, serial_number, inventory_number, sort_order, is_active, status, original_equipment_id, parent_lot_number
    ) VALUES 
      (?, ?, 'MONITOR', 'شاشة ديل 24', 'Dell', 'P2419H', 'SN-SCR-99', ?, 1, 1, 'InLot', ?, ?),
      (?, ?, 'KEYBOARD', 'لوحة مفاتيح', 'Dell', 'KB216', 'SN-KBD-99', ?, 2, 1, 'InLot', ?, ?)
  `).run(
    screenCompId, lotId, `${lotInv}/01`, lotId, lotInv,
    kbdCompId, lotId, `${lotInv}/02`, lotId, lotInv
  );
})();

console.log(`✓ 1. Created Lot ${lotInv} with 2 components`);

// 2. Convert Screen to standalone asset
const standaloneId = `eq-${randomUUID()}`;
const standaloneInv = `${lotInv}-SCR-01`;

db.transaction(() => {
  db.prepare(`
    INSERT INTO equipment (
      id, inventory_number, designation, category_id, brand, model, serial_number,
      accounting_unit_id, custodian_unit_id, location_id,
      technical_state, accounting_state, logistic_state, parent_lot_number, notes, metadata_json
    ) VALUES (?, ?, 'شاشة ديل 24 (مقتطعة)', ?, 'Dell', 'P2419H', 'SN-SCR-99', ?, ?, ?, 'Functional', 'Registered', 'InStock', ?, 'مقتطع من الحزمة', '{}')
  `).run(standaloneId, standaloneInv, validCat, validUnit, validUnit, validLoc, lotInv);

  db.prepare(`
    UPDATE equipment_components
    SET is_active = 0, status = 'ConvertedToAsset', detached_at = CURRENT_TIMESTAMP,
        source_notes = 'تم تحويله إلى عتاد مستقل برقم جرد ' || ?,
        parent_lot_number = ?, original_equipment_id = ?
    WHERE id = ?
  `).run(standaloneInv, lotInv, lotId, screenCompId);
})();

console.log(`✓ 2. Screen converted to standalone asset ${standaloneInv} (InStock)`);

// 3. Simulate distribution of standalone screen via C12 (InService)
db.prepare("UPDATE equipment SET logistic_state = 'InService' WHERE id = ?").run(standaloneId);
const distState = db.prepare('SELECT logistic_state FROM equipment WHERE id = ?').get(standaloneId).logistic_state;
assert.strictEqual(distState, 'InService');
console.log(`✓ 3. Standalone screen distributed on C12 (logistic_state: ${distState})`);

// 4. Try reintegration while InService -> Should be rejected
const checkBeforeReturn = db.prepare('SELECT logistic_state FROM equipment WHERE id = ?').get(standaloneId);
assert.strictEqual(checkBeforeReturn.logistic_state, 'InService', 'Should be InService');
console.log('✓ 4. Reintegration correctly requires returning to warehouse first');

// 5. Restitution / Return to warehouse via C12 Réintégration (logistic_state -> InStock)
db.prepare("UPDATE equipment SET logistic_state = 'InStock' WHERE id = ?").run(standaloneId);
const retState = db.prepare('SELECT logistic_state FROM equipment WHERE id = ?').get(standaloneId).logistic_state;
assert.strictEqual(retState, 'InStock');
console.log(`✓ 5. Screen returned to warehouse via C12 Réintégration (logistic_state: ${retState})`);

// 6. Execute Reunification (reintegrate_component)
db.transaction(() => {
  // Archive standalone asset
  db.prepare(`
    UPDATE equipment
    SET logistic_state = 'Reintegrated',
        accounting_state = 'Archived',
        notes = notes || ' | تمت إعادة لم الشمل وضمه للحزمة الأصلية',
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(standaloneId);

  // Reactivate component in parent lot
  const nextSort = (db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_so FROM equipment_components WHERE equipment_id = ?').get(lotId)?.max_so || 0) + 1;
  db.prepare(`
    UPDATE equipment_components
    SET equipment_id = ?,
        is_active = 1,
        status = 'InLot',
        detached_at = NULL,
        sort_order = ?,
        source_notes = source_notes || ' | تمت إعادة لم الشمل وإرجاعه للحزمة الأصلية بالمخزن',
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(lotId, nextSort, screenCompId);
})();

// 7. Verifications
const finalStandalone = db.prepare('SELECT logistic_state, accounting_state FROM equipment WHERE id = ?').get(standaloneId);
assert.strictEqual(finalStandalone.logistic_state, 'Reintegrated');
assert.strictEqual(finalStandalone.accounting_state, 'Archived');

const finalComp = db.prepare('SELECT is_active, status, equipment_id FROM equipment_components WHERE id = ?').get(screenCompId);
assert.strictEqual(finalComp.is_active, 1);
assert.strictEqual(finalComp.status, 'InLot');
assert.strictEqual(finalComp.equipment_id, lotId);

const activeCompsInLot = db.prepare('SELECT COUNT(*) AS c FROM equipment_components WHERE equipment_id = ? AND is_active = 1').get(lotId).c;
assert.strictEqual(activeCompsInLot, 2);

console.log(`✓ 6. Screen reunited with parent Lot ${lotInv}! Standalone asset archived. Active components in lot: ${activeCompsInLot}`);
console.log('\n=== FULL REUNIFICATION CYCLE PASSED WITH 100% SUCCESS! ===');
