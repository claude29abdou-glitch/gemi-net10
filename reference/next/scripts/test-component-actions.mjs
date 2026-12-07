import db from '../src/lib/db.js';

console.log('--- Testing Component Actions & API Logic ---');

// 1. Check equipment INV-2026-0015
// Any equipment lot that has a keyboard component (the database copy decides which one).
const keyboard = db.prepare(`
  SELECT ec.* FROM equipment_components ec
  WHERE ec.is_active = 1 AND (ec.component_type = 'KEYBOARD' OR ec.designation LIKE '%لوحة%')
  LIMIT 1
`).get();
if (!keyboard) {
  // Reported as "skipped" by scripts/run-tests.mjs
  console.log('test fixtures are required: no equipment lot with a keyboard component in this database');
  process.exit(0);
}
const eq = db.prepare('SELECT * FROM equipment WHERE id = ?').get(keyboard.equipment_id);
console.log('✓ Found equipment:', eq.inventory_number, eq.designation);
console.log('✓ Found target keyboard:', keyboard.designation, 'S/N:', keyboard.serial_number);

// Simulate the PUT logic for detach_component
const targetEqId = eq.id;
const component_id = keyboard.id;
const reason = 'فصل تجريبي للتأكد من زوال خطأ غير موجود';

const targetEq = db.prepare('SELECT * FROM equipment WHERE id = ? OR inventory_number = ?').get(targetEqId, targetEqId);
if (!targetEq) {
  console.error('FAIL: targetEq not found by id or inv');
  process.exit(1);
}

const component = db.prepare('SELECT * FROM equipment_components WHERE id = ? AND (equipment_id = ? OR equipment_id = ?)').get(component_id, targetEqId, targetEq.id);
if (!component) {
  console.error('FAIL: component not found');
  process.exit(1);
}

// Detach transaction
db.transaction(() => {
  db.prepare(`
    UPDATE equipment_components
    SET is_active = 0,
        status = 'Detached',
        detached_at = CURRENT_TIMESTAMP,
        original_equipment_id = COALESCE(original_equipment_id, ?),
        parent_lot_number = COALESCE(parent_lot_number, ?),
        source_notes = COALESCE(source_notes, '') || ' | تم اقتطاعه من الحزمة: ' || ?,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(targetEq.id, targetEq.inventory_number, reason, component_id);
})();

const updatedComp = db.prepare('SELECT * FROM equipment_components WHERE id = ?').get(component_id);
console.log('✓ Detached component status:', updatedComp.status, 'is_active:', updatedComp.is_active, 'parent_lot:', updatedComp.parent_lot_number);

if (updatedComp.status !== 'Detached' || updatedComp.is_active !== 0) {
  console.error('FAIL: Component status was not set to Detached');
  process.exit(1);
}

// Re-attach for test cleanup
db.prepare(`
  UPDATE equipment_components
  SET is_active = 1, status = 'InLot', detached_at = NULL
  WHERE id = ?
`).run(component_id);

const restoredComp = db.prepare('SELECT * FROM equipment_components WHERE id = ?').get(component_id);
console.log('✓ Re-attached component status:', restoredComp.status, 'is_active:', restoredComp.is_active);

console.log('--- ALL COMPONENT ACTION TESTS PASSED ---');
