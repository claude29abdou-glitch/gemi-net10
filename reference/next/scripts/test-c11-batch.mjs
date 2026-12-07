import assert from 'node:assert/strict';
import path from 'node:path';
import Database from 'better-sqlite3';

const databasePath = process.env.DATABASE_PATH;
const baseUrl = process.env.C11_TEST_BASE_URL;
if (!databasePath || !baseUrl || path.basename(databasePath).toLowerCase() === 'gemi.db') {
  throw new Error('This test requires an isolated DATABASE_PATH and C11_TEST_BASE_URL.');
}

const { createSessionToken } = await import('../src/lib/auth.js');
const db = new Database(databasePath);
const admin = db.prepare("SELECT * FROM users WHERE role = 'ADMIN' AND is_active = 1 LIMIT 1").get();
const units = db.prepare('SELECT id FROM organizational_units WHERE is_active = 1 ORDER BY id LIMIT 2').all();
const location = db.prepare('SELECT id FROM storage_locations WHERE is_active = 1 LIMIT 1').get();
const categories = db.prepare('SELECT id FROM equipment_categories WHERE is_active = 1 ORDER BY id LIMIT 2').all();
assert.ok(admin && units.length > 0 && location && categories.length > 1, 'test fixtures are required');

const headers = { 'Content-Type': 'application/json', Cookie: `gemi_session=${createSessionToken(admin)}` };
const request = async (payload) => {
  const response = await fetch(`${baseUrl}/api/equipment`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return { status: response.status, body: await response.json() };
};

try {
  const marker = Date.now();
  const created = await request({
    document_date: '2026-11-07',
    movement_order_number: `OM-TEST-${marker}`,
    accounting_unit_id: units[0].id,
    custodian_unit_id: units[1]?.id || units[0].id,
    location_id: location.id,
    items: [
      {
        category_id: categories[0].id,
        designation: 'Batch HP',
        brand: 'HP',
        model: 'Pro',
        serial_number: `HP-${marker}-1`,
        components: [
          { component_type: 'SYSTEM_UNIT', designation: 'الوحدة المركزية', serial_number: `CASE-${marker}-1` },
          { component_type: 'MONITOR', designation: 'الشاشة', brand: 'LG', model: '24MP', serial_number: `MON-${marker}-1` },
          { component_type: 'STORAGE_DRIVE', designation: 'قرص SSD', brand: 'Samsung', serial_number: `SSD-${marker}-1` },
        ],
      },
      { category_id: categories[0].id, designation: 'Batch HP', brand: 'HP', model: 'Pro', serial_number: `HP-${marker}-2` },
      { category_id: categories[1].id, designation: 'Batch LG', brand: 'LG', model: 'Ultra', serial_number: `LG-${marker}-1`, inventory_number: `INV-CUSTOM-${marker}` },
    ],
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  assert.equal(created.body.count, 3);
  assert.equal(new Set(created.body.equipmentIds).size, 3);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM accounting_document_lines WHERE document_id = ?').get(created.body.documentId).n, 3);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM accounting_movements WHERE document_id = ?').get(created.body.documentId).n, 3);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM equipment WHERE id IN (?, ?, ?)').get(...created.body.equipmentIds).n, 3);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM equipment WHERE id IN (?, ?, ?) AND inventory_number LIKE ?').get(...created.body.equipmentIds, 'INV-2026-%').n, 2);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM equipment_components WHERE equipment_id = ? AND is_active = 1').get(created.body.equipmentIds[0]).n, 3);
  const componentSearch = await fetch(`${baseUrl}/api/equipment?search=${encodeURIComponent(`SSD-${marker}-1`)}`, { headers });
  assert.equal(componentSearch.status, 200);
  const componentSearchBody = await componentSearch.json();
  assert.ok(componentSearchBody.items.some((item) => item.id === created.body.equipmentIds[0]));
  assert.equal(JSON.parse(componentSearchBody.items.find((item) => item.id === created.body.equipmentIds[0]).components_json).length, 3);

  const documentsBeforeFailure = db.prepare('SELECT COUNT(*) n FROM accounting_documents').get().n;
  const equipmentBeforeFailure = db.prepare('SELECT COUNT(*) n FROM equipment').get().n;
  const duplicateSerial = `DUP-${marker}`;
  const rejected = await request({
    document_date: '2026-11-07',
    accounting_unit_id: units[0].id,
    custodian_unit_id: units[0].id,
    location_id: location.id,
    items: [
      { category_id: categories[0].id, designation: 'Duplicate 1', components: [{ component_type: 'STORAGE_DRIVE', designation: 'قرص', serial_number: duplicateSerial }] },
      { category_id: categories[1].id, designation: 'Duplicate 2', serial_number: duplicateSerial },
    ],
  });
  assert.equal(rejected.status, 409, JSON.stringify(rejected.body));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM accounting_documents').get().n, documentsBeforeFailure);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM equipment').get().n, equipmentBeforeFailure);
  console.log('Batch C11, traceable components, component search, serial uniqueness and rollback: passed');
} finally {
  db.close();
}
