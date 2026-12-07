import db from '../src/lib/db.js';
import assert from 'assert';
import { randomUUID } from 'crypto';

console.log('Testing Component Re-integration (إعادة لم الشمل للحزمة)...');

const testLotInv = `TEST-LOT-REINT-${Date.now().toString().slice(-4)}`;
const lotId = `eq-lot-${Date.now()}`;

// 1. Create a composite Lot
const cat = db.prepare("SELECT id FROM equipment_categories WHERE code = 'PC-DESK' LIMIT 1").get();
const unit = db.prepare("SELECT id FROM organizational_units LIMIT 1").get();
const loc = db.prepare("SELECT id FROM storage_locations LIMIT 1").get();

db.prepare(`
  INSERT INTO equipment (
    id, inventory_number, designation, category_id, brand, model, serial_number,
    accounting_unit_id, custodian_unit_id, location_id,
    technical_state, accounting_state, logistic_state, notes, metadata_json
  ) VALUES (?, ?, 'PC Bureau Test Lot', ?, 'Dell', 'Optiplex', 'SN-LOT-999',
    ?, ?, ?, 'Functional', 'Registered', 'InStock', 'Lot for reintegration test', '{}')
`).run(lotId, testLotInv, cat.id, unit.id, unit.id, loc.id);

const comp1Id = `comp-${randomUUID()}`;
const comp2Id = `comp-${randomUUID()}`;

// Insert 2 components: Central Unit and Screen
db.prepare(`
  INSERT INTO equipment_components (
    id, equipment_id, component_type, designation, brand, model,
    serial_number, inventory_number, notes, sort_order, is_active,
    original_equipment_id, parent_lot_number, status
  ) VALUES (?, ?, 'CENTRAL_UNIT', 'Unité Centrale', 'Dell', 'Optiplex', 'SN-CU-1', ?, '', 1, 1, ?, ?, 'InLot')
`).run(comp1Id, lotId, `${testLotInv}/01`, lotId, testLotInv);

db.prepare(`
  INSERT INTO equipment_components (
    id, equipment_id, component_type, designation, brand, model,
    serial_number, inventory_number, notes, sort_order, is_active,
    original_equipment_id, parent_lot_number, status
  ) VALUES (?, ?, 'MONITOR', 'Écran 24 pouces', 'Dell', 'P2419H', 'SN-MON-1', ?, '', 2, 1, ?, ?, 'InLot')
`).run(comp2Id, lotId, `${testLotInv}/02`, lotId, testLotInv);

console.log('✓ Lot created with 2 components');

// 2. Detach component 2 as a spare part in Magasin
db.prepare(`
  UPDATE equipment_components
  SET is_active = 0, status = 'Detached', detached_at = CURRENT_TIMESTAMP,
      source_notes = 'Détaché en pièce de rechange'
  WHERE id = ?
`).run(comp2Id);

let activeCount = db.prepare('SELECT count(*) as c FROM equipment_components WHERE equipment_id = ? AND is_active = 1').get(lotId).c;
assert.strictEqual(activeCount, 1, 'Lot should have 1 active component after detachment');
console.log('✓ Component detached: 1 active remaining in lot');

// 3. Reintegrate detached component 2 back into lot
const nextSortOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_so FROM equipment_components WHERE equipment_id = ?').get(lotId)?.max_so || 0) + 1;
db.prepare(`
  UPDATE equipment_components
  SET equipment_id = ?, is_active = 1, status = 'InLot', detached_at = NULL,
      sort_order = ?, source_notes = source_notes || ' | تمت إعادة لم الشمل للحزمة'
  WHERE id = ?
`).run(lotId, nextSortOrder, comp2Id);

activeCount = db.prepare('SELECT count(*) as c FROM equipment_components WHERE equipment_id = ? AND is_active = 1').get(lotId).c;
assert.strictEqual(activeCount, 2, 'Lot should have 2 active components after reintegration');
console.log('✓ Detached spare part successfully reintegrated into Lot');

// 4. Convert component 2 to standalone asset, then reintegrate
const standaloneInv = `${testLotInv}-ECR-STANDALONE`;
const standaloneEqId = `eq-standalone-${Date.now()}`;
db.prepare(`
  INSERT INTO equipment (
    id, inventory_number, designation, category_id, brand, model, serial_number,
    accounting_unit_id, custodian_unit_id, location_id,
    technical_state, accounting_state, logistic_state, parent_lot_number, notes, metadata_json
  ) VALUES (?, ?, 'Écran Standalone', ?, 'Dell', 'P2419H', 'SN-MON-1',
    ?, ?, ?, 'Functional', 'Registered', 'InStock', ?, 'Converti en équipement', '{}')
`).run(standaloneEqId, standaloneInv, cat.id, unit.id, unit.id, loc.id, testLotInv);

db.prepare(`
  UPDATE equipment_components
  SET is_active = 0, status = 'ConvertedToAsset', detached_at = CURRENT_TIMESTAMP,
      source_notes = 'تم تحويله إلى عتاد مستقل برقم جرد ' || ?
  WHERE id = ?
`).run(standaloneInv, comp2Id);

activeCount = db.prepare('SELECT count(*) as c FROM equipment_components WHERE equipment_id = ? AND is_active = 1').get(lotId).c;
assert.strictEqual(activeCount, 1, 'Lot has 1 active component during standalone asset lifecycle');
console.log('✓ Component converted to standalone asset');

// 5. Test Reintegrating the standalone asset back into the Lot
// Archive standalone equipment
db.prepare(`
  UPDATE equipment
  SET logistic_state = 'Reintegrated', accounting_state = 'Archived',
      notes = notes || ' | تمت إعادة لم الشمل وضمه كعنصر داخل الحزمة الأصلية'
  WHERE id = ?
`).run(standaloneEqId);

// Reactivate component in lot
db.prepare(`
  UPDATE equipment_components
  SET equipment_id = ?, is_active = 1, status = 'InLot', detached_at = NULL,
      source_notes = source_notes || ' | تمت إعادة لم الشمل وإرجاعه للحزمة الأصلية'
  WHERE id = ?
`).run(lotId, comp2Id);

const finalLotComponents = db.prepare('SELECT count(*) as c FROM equipment_components WHERE equipment_id = ? AND is_active = 1').get(lotId).c;
const standaloneStatus = db.prepare('SELECT logistic_state FROM equipment WHERE id = ?').get(standaloneEqId).logistic_state;

assert.strictEqual(finalLotComponents, 2, 'Lot must have 2 active components after standalone reintegration');
assert.strictEqual(standaloneStatus, 'Reintegrated', 'Standalone equipment must be archived as Reintegrated');

console.log('✓ Standalone asset archived and component fully reunited with parent Lot!');
console.log('ALL RE-INTEGRATION TESTS PASSED SUCCESSFULLY! 🎉');
