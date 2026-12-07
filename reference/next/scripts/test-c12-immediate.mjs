import assert from 'node:assert/strict';
import path from 'node:path';
import Database from 'better-sqlite3';

const databasePath = process.env.DATABASE_PATH;
const baseUrl = process.env.C12_TEST_BASE_URL;
if (!databasePath || !baseUrl || path.basename(databasePath).toLowerCase() === 'gemi.db') {
  throw new Error('This test requires an isolated DATABASE_PATH and C12_TEST_BASE_URL.');
}

const { createSessionToken } = await import('../src/lib/auth.js');
const db = new Database(databasePath);
const admin = db.prepare('SELECT * FROM users WHERE role = ? AND is_active = 1 LIMIT 1').get('ADMIN');
const unit = db.prepare('SELECT id FROM organizational_units WHERE is_accounting_entity = 1 LIMIT 1').get();
const target = db.prepare('SELECT id FROM organizational_units WHERE is_active = 1 LIMIT 1').get();
const person = db.prepare('SELECT id FROM personnel WHERE status != ? LIMIT 1').get('ARCHIVED');
const equipment = db.prepare(`
  SELECT e.id FROM equipment e WHERE e.logistic_state = ?
    AND NOT EXISTS (SELECT 1 FROM equipment_assignments a WHERE a.equipment_id = e.id AND a.effective_to IS NULL)
  LIMIT 1
`).get('InStock');
const consumable = db.prepare('SELECT id, stock_quantity FROM consumables WHERE is_active = 1 AND stock_quantity > 0 LIMIT 1').get();
assert.ok(admin && unit && target && person && equipment && consumable, 'test fixtures are required');

const headers = { 'Content-Type': 'application/json', Cookie: `gemi_session=${createSessionToken(admin)}` };
const request = async (method, payload) => {
  const response = await fetch(`${baseUrl}/api/documents`, { method, headers, body: JSON.stringify(payload) });
  return { status: response.status, body: await response.json() };
};

try {
  const created = await request('POST', {
    type: 'C12', source_unit_id: unit.id, target_unit_id: target.id,
    personnel_id: person.id, movement_kind: 'distribution', equipment_ids: [equipment.id],
    consumable_quantities: { [consumable.id]: 1 },
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const docId = created.body.id;
  const document = db.prepare('SELECT status, sent_at FROM accounting_documents WHERE id = ?').get(docId);
  assert.equal(document.status, 'Executed');
  assert.equal(document.sent_at, null);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM accounting_movements WHERE document_id = ?').get(docId).n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM consumable_movements WHERE document_id = ?').get(docId).n, 1);
  assert.equal(db.prepare('SELECT stock_quantity FROM consumables WHERE id = ?').get(consumable.id).stock_quantity, consumable.stock_quantity - 1);
  assert.equal(db.prepare('SELECT personnel_id FROM equipment_assignments WHERE equipment_id = ? AND effective_to IS NULL').get(equipment.id).personnel_id, person.id);

  const sent = await request('PUT', { id: docId, action: 'mark_sent' });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.ok(db.prepare('SELECT sent_at FROM accounting_documents WHERE id = ?').get(docId).sent_at);

  const c11 = await request('POST', {
    type: 'C11', source_unit_id: unit.id, target_unit_id: target.id,
    c11_expected_lines: [{ designation: 'Article de test', quantity: 1 }],
  });
  assert.equal(c11.status, 200, JSON.stringify(c11.body));
  assert.equal(db.prepare('SELECT status FROM accounting_documents WHERE id = ?').get(c11.body.id).status, 'Approved');
  assert.equal((await request('PUT', { id: c11.body.id, action: 'mark_sent' })).status, 200);

  const before = db.prepare('SELECT COUNT(*) n FROM accounting_documents').get().n;
  const rejected = await request('POST', {
    type: 'C12', source_unit_id: unit.id, target_unit_id: target.id,
    personnel_id: person.id, movement_kind: 'distribution', equipment_ids: [],
    consumable_quantities: { [consumable.id]: 999999 },
  });
  assert.equal(rejected.status, 409, JSON.stringify(rejected.body));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM accounting_documents').get().n, before);
  console.log('Immediate C11/C12 approval, mixed stock, sending and failed-create rollback: passed');
} finally {
  db.close();
}
