import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import {
  componentTemplatesForProfile,
  defaultCompositionProfile,
  EQUIPMENT_COMPONENT_TYPES,
  cleanEquipmentComponents,
  parseEquipmentComponents,
} from '../src/lib/equipment-components.js';
import {
  cleanLineNomenclature,
  extractC12LotHeaders,
} from '../src/lib/c12-display.js';

console.log('--- 1. Testing Default Composition Profiles and Templates ---');
const desktopProfile = defaultCompositionProfile({ code: 'PC-DESK', name: 'أجهزة كمبيوتر مكتبية' });
assert.equal(desktopProfile, 'DESKTOP_SET');

const templates = componentTemplatesForProfile('DESKTOP_SET', 'HP', 'EliteDesk 800 G4');
const designations = templates.map((t) => t.designation);
console.log('Generated templates for DESKTOP_SET:', designations);

assert.ok(designations.includes('الوحدة المركزية'), 'Should have system unit');
assert.ok(designations.includes('الشاشة'), 'Should have monitor');
assert.ok(designations.includes('لوحة المفاتيح'), 'Should have keyboard');
assert.ok(designations.includes('الفأرة'), 'Should have mouse');
assert.ok(designations.includes('قرص التخزين'), 'Should have storage drive');
assert.ok(designations.includes('كابل الشاشة'), 'Should have video cable');
assert.ok(designations.includes('كوابل التغذية'), 'Should have power cables');
assert.equal(templates.length, 7, 'Must have exactly 7 constituent elements by default');

console.log('--- 2. Setting up isolated test database for Lot & C12 verification ---');
// Use a fresh in-memory database and import the actual application db schema
const db = new Database(':memory:');

// Execute application schema
const { DB_PATH } = await import('../src/lib/db.js');
const actualDb = new Database(DB_PATH);
const schema = actualDb.prepare("SELECT sql FROM sqlite_master WHERE type IN ('table', 'index') AND sql IS NOT NULL").all();
actualDb.close();

for (const s of schema) {
  try {
    db.exec(s.sql);
  } catch (e) {
    // Ignore duplicate or existing
  }
}

// Seed basic references
db.exec('PRAGMA foreign_keys = OFF;');
const orgUnitId = 'unit-main';
db.prepare(`
  INSERT OR IGNORE INTO organizational_units (id, code, name, is_accounting_entity, is_active)
  VALUES ('unit-main', 'U-MAIN', 'المصلحة الإدارية الرئيسية', 1, 1),
         ('unit-dest', 'U-DEST', 'مكتب الإعلام الآلي', 0, 1)
`).run();

db.prepare(`
  INSERT OR IGNORE INTO storage_locations (id, code, name, warehouse_id)
  VALUES ('loc-main', 'LOC-01', 'المخزن الرئيسي', 'wh-1')
`).run();

db.prepare(`
  INSERT OR IGNORE INTO equipment_categories (id, code, name)
  VALUES ('cat-pc', 'PC-DESK', 'أجهزة كمبيوتر مكتبية'),
         ('cat-disp', 'DISPLAYS', 'شاشات عرض')
`).run();

db.prepare(`
  INSERT OR IGNORE INTO personnel (id, matricule, first_name, last_name, organizational_unit_id, status)
  VALUES ('pers-1', 'ID-0001', 'محمد', 'العربي', 'unit-dest', 'ACTIVE')
`).run();

console.log('--- 3. Registering composite equipment (Lot) ---');
const lotEqId = 'eq-desktop-101';
const lotInventoryNumber = '2026/0042';
db.prepare(`
  INSERT INTO equipment (
    id, inventory_number, designation, category_id, brand, model, serial_number,
    accounting_unit_id, custodian_unit_id, location_id, logistic_state, technical_state
  ) VALUES (?, ?, 'حاسوب مكتبي HP EliteDesk', 'cat-pc', 'HP', 'EliteDesk 800 G4', 'UC-HP-8899',
    'unit-main', 'unit-main', 'loc-main', 'InStock', 'Functional')
`).run(lotEqId, lotInventoryNumber);

const componentsData = [
  { id: 'cmp-1', type: 'SYSTEM_UNIT', desig: 'الوحدة المركزية', sn: 'UC-HP-8899' },
  { id: 'cmp-2', type: 'MONITOR', desig: 'الشاشة', sn: 'MON-DELL-5544' },
  { id: 'cmp-3', type: 'KEYBOARD', desig: 'لوحة المفاتيح', sn: 'KB-1010' },
  { id: 'cmp-4', type: 'MOUSE', desig: 'الفأرة', sn: '' },
  { id: 'cmp-5', type: 'STORAGE_DRIVE', desig: 'قرص التخزين SSD 512GB', sn: 'SSD-7788' },
  { id: 'cmp-6', type: 'VIDEO_CABLE', desig: 'كابل الشاشة HDMI', sn: '' },
  { id: 'cmp-7', type: 'POWER_CABLE', desig: 'كوابل التغذية', sn: '' },
];

const insertComp = db.prepare(`
  INSERT INTO equipment_components (
    id, equipment_id, component_type, designation, serial_number, sort_order,
    original_equipment_id, parent_lot_number, status, is_active
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'InLot', 1)
`);

componentsData.forEach((c, idx) => {
  insertComp.run(c.id, lotEqId, c.type, c.desig, c.sn || null, idx, lotEqId, lotInventoryNumber);
});

const storedComps = db.prepare('SELECT * FROM equipment_components WHERE equipment_id = ? AND is_active = 1').all(lotEqId);
assert.equal(storedComps.length, 7, 'All 7 components must be stored');

console.log('--- 4. Creating C12 for the entire lot (جملة) ---');
// Document
const docId = 'doc-c12-001';
const docNumber = '120001';
db.prepare(`
  INSERT INTO accounting_documents (id, type, number, title, status, source_unit_id, target_unit_id, personnel_id)
  VALUES (?, 'C12', ?, 'سند توزيع حاسوب مكتبي', 'Executed', 'unit-main', 'unit-dest', 'pers-1')
`).run(docId, docNumber);

// Insert C12 lines using our composite breakdown logic
const insertLine = db.prepare(`
  INSERT INTO accounting_document_lines (
    id, document_id, equipment_id, component_id, line_order, article_code,
    nomenclature, material_details, registration_number, serial_number,
    quantity_requested, quantity_delivered, quantity_remaining, parent_inventory_number
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 0, ?)
`);

storedComps.forEach((comp, idx) => {
  const lineNomenclature = `حاسوب مكتبي HP EliteDesk (${comp.designation})`;
  insertLine.run(
    `line-${idx + 1}`, docId, lotEqId, comp.id, idx + 1, 'PC-DESK',
    lineNomenclature, 'HP EliteDesk 800 G4', lotInventoryNumber, comp.serial_number || null, lotInventoryNumber
  );
});

const c12Lines = db.prepare('SELECT * FROM accounting_document_lines WHERE document_id = ? ORDER BY line_order').all(docId);
console.log('C12 Document Lines count:', c12Lines.length);
assert.equal(c12Lines.length, 7, 'C12 must contain all 7 constituent components');
assert.equal(c12Lines[0].nomenclature, 'حاسوب مكتبي HP EliteDesk (الوحدة المركزية)');
assert.equal(c12Lines[0].serial_number, 'UC-HP-8899');
assert.equal(c12Lines[1].nomenclature, 'حاسوب مكتبي HP EliteDesk (الشاشة)');
assert.equal(c12Lines[1].serial_number, 'MON-DELL-5544');
assert.equal(c12Lines[1].registration_number, lotInventoryNumber);

// Verify new C12 display:
// 1. Table lines display actual constituent elements:
assert.equal(cleanLineNomenclature(c12Lines[0].nomenclature, true), 'الوحدة المركزية');
assert.equal(cleanLineNomenclature(c12Lines[1].nomenclature, true), 'الشاشة');
// 2. Box 19 (Field 19: الملاحظات) displays the lot title before recipient:
const docRecord = db.prepare('SELECT * FROM accounting_documents WHERE id = ?').get(docId);
const lotHeaders = extractC12LotHeaders(docRecord, c12Lines);
assert.equal(lotHeaders.length, 1);
// Official documents show serial numbers only: no inventory number in the lot header.
assert.equal(lotHeaders[0].text, 'حاسوب مكتبي HP EliteDesk');

console.log('--- 5. Testing component detachment & conversion to standalone asset (اقتطاع مكوّن وتوزيعه لوحده) ---');
// Let's create a 2nd desktop PC lot
const lot2Id = 'eq-desktop-102';
const lot2InventoryNumber = '2026/0043';
db.prepare(`
  INSERT INTO equipment (
    id, inventory_number, designation, category_id, brand, model, serial_number,
    accounting_unit_id, custodian_unit_id, location_id, logistic_state, technical_state
  ) VALUES (?, ?, 'حاسوب مكتبي Dell OptiPlex', 'cat-pc', 'Dell', 'OptiPlex 7070', 'UC-DELL-2233',
    'unit-main', 'unit-main', 'loc-main', 'InStock', 'Functional')
`).run(lot2Id, lot2InventoryNumber);

// Screen component on lot 2
const screenCmpId = 'cmp-lot2-screen';
insertComp.run(screenCmpId, lot2Id, 'MONITOR', 'شاشة Dell 24 بوصة', 'MON-778899', 1, lot2Id, lot2InventoryNumber);

// Action: Convert this screen component to a standalone equipment asset in stock
const standaloneScreenId = 'eq-screen-standalone-1';
const standaloneScreenInvNumber = '2026/0043-ECR';

db.transaction(() => {
  db.prepare(`
    INSERT INTO equipment (
      id, inventory_number, designation, category_id, brand, model, serial_number,
      accounting_unit_id, custodian_unit_id, location_id, technical_state, accounting_state, logistic_state, notes
    ) VALUES (?, ?, 'شاشة Dell 24 بوصة', 'cat-disp', 'Dell', 'P2419H', 'MON-778899',
      'unit-main', 'unit-main', 'loc-main', 'Functional', 'Registered', 'InStock', 'مقتطعة من الحزمة 2026/0043')
  `).run(standaloneScreenId, standaloneScreenInvNumber);

  db.prepare(`
    UPDATE equipment_components
    SET is_active = 0, status = 'ConvertedToAsset', detached_at = CURRENT_TIMESTAMP,
        source_notes = 'تم تحويلها إلى عتاد مستقل برقم جرد ' || ?
    WHERE id = ?
  `).run(standaloneScreenInvNumber, screenCmpId);
})();

const convertedAsset = db.prepare('SELECT * FROM equipment WHERE id = ?').get(standaloneScreenId);
assert.ok(convertedAsset, 'Standalone equipment must exist');
assert.equal(convertedAsset.inventory_number, standaloneScreenInvNumber);
assert.equal(convertedAsset.serial_number, 'MON-778899');
assert.equal(convertedAsset.logistic_state, 'InStock');

const detachedRecord = db.prepare('SELECT * FROM equipment_components WHERE id = ?').get(screenCmpId);
assert.equal(detachedRecord.is_active, 0);
assert.equal(detachedRecord.status, 'ConvertedToAsset');
assert.equal(detachedRecord.parent_lot_number, lot2InventoryNumber, 'Origin lot must be preserved for traceability');

console.log('--- 6. Testing component transfer between lots (نقل مكوّن إلى عتاد آخر) ---');
// Lot 3 desktop has no screen; transfer a screen from lot 2 or spare
const lot3Id = 'eq-desktop-103';
const lot3InventoryNumber = '2026/0044';
db.prepare(`
  INSERT INTO equipment (
    id, inventory_number, designation, category_id, brand, model, serial_number,
    accounting_unit_id, custodian_unit_id, location_id, logistic_state, technical_state
  ) VALUES (?, ?, 'حاسوب مكتبي بدون شاشة', 'cat-pc', 'Lenovo', 'M720q', 'UC-LEN-44',
    'unit-main', 'unit-main', 'loc-main', 'InStock', 'Functional')
`).run(lot3Id, lot3InventoryNumber);

const keyboardCmpId = 'cmp-lot2-kb';
insertComp.run(keyboardCmpId, lot2Id, 'KEYBOARD', 'لوحة مفاتيح Dell', 'KB-DELL-99', 2, lot2Id, lot2InventoryNumber);

// Transfer keyboard from lot 2 to lot 3
db.prepare(`
  UPDATE equipment_components
  SET equipment_id = ?,
      original_equipment_id = COALESCE(original_equipment_id, ?),
      parent_lot_number = COALESCE(parent_lot_number, ?),
      status = 'InLot',
      is_active = 1,
      notes = 'منقول من الحزمة ' || ?,
      source_notes = 'نقل إلى ' || ?
  WHERE id = ?
`).run(lot3Id, lot2Id, lot2InventoryNumber, lot2InventoryNumber, lot3InventoryNumber, keyboardCmpId);

const transferredComp = db.prepare('SELECT * FROM equipment_components WHERE id = ?').get(keyboardCmpId);
assert.equal(transferredComp.equipment_id, lot3Id, 'Component now belongs to lot 3');
assert.equal(transferredComp.parent_lot_number, lot2InventoryNumber, 'Original parent lot preserved in history');

console.log('--- 7. Distributing standalone converted screen on its own C12 ---');
const doc2Id = 'doc-c12-002';
db.prepare(`
  INSERT INTO accounting_documents (id, type, number, title, status, source_unit_id, target_unit_id, personnel_id)
  VALUES (?, 'C12', '120002', 'سند توزيع شاشة منفردة', 'Executed', 'unit-main', 'unit-dest', 'pers-1')
`).run(doc2Id);

insertLine.run(
  'line-single-screen', doc2Id, standaloneScreenId, null, 1, 'DISPLAYS',
  convertedAsset.designation, 'Dell P2419H', standaloneScreenInvNumber, convertedAsset.serial_number, lot2InventoryNumber
);

const singleScreenLine = db.prepare('SELECT * FROM accounting_document_lines WHERE document_id = ?').get(doc2Id);
assert.equal(singleScreenLine.registration_number, standaloneScreenInvNumber);
assert.equal(singleScreenLine.serial_number, 'MON-778899');
assert.equal(singleScreenLine.parent_inventory_number, lot2InventoryNumber);

console.log('\n======================================================');
console.log('ALL VERIFICATIONS PASSED:');
console.log('1. Lot composition with all 7 desktop elements: OK');
console.log('2. C12 breakdown showing all constituent components: OK');
console.log('3. Component detachment and conversion to standalone asset: OK');
console.log('4. Standalone distribution on C12 with full origin traceability: OK');
console.log('5. Component cross-transfer between lots with parent history: OK');
console.log('======================================================\n');
db.close();
