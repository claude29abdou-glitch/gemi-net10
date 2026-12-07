import assert from 'node:assert/strict';
import Database from 'better-sqlite3';

const db = new Database(process.env.DATABASE_PATH);
const url = process.env.C11_TEST_BASE_URL;
if (!url || !process.env.DATABASE_PATH) throw new Error('Test server and isolated database required.');
try {
  const { createSessionToken } = await import('../src/lib/auth.js');
  const admin = db.prepare("SELECT * FROM users WHERE username = 'admin' AND is_active = 1").get();
  assert.ok(admin);
  const cookie = `gemi_session=${createSessionToken(admin)}`;
  const units = db.prepare('SELECT id FROM organizational_units WHERE is_active = 1 LIMIT 2').all();
  assert.equal(units.length, 2);
  const base = {
    type: 'C11', title: 'Réforme ESG → DCNSI', c11_operation: 'reform',
    c11_document_date: '2026-11-15', source_unit_id: units[0].id, target_unit_id: units[1].id,
    c11_expected_lines: [{ designation: 'Serveur rackable HP', quantity: 1, serial_number: 'HP-REF-001' }],
  };
  const post = (body) => fetch(`${url}/api/documents`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify(body),
  });
  assert.equal((await post({ ...base, c11_expected_lines: [{ ...base.c11_expected_lines[0], quantity: 2 }] })).status, 400);
  assert.equal((await post({ ...base, c11_expected_lines: [{ designation: 'Serveur', quantity: 1 }] })).status, 400);
  const response = await post(base);
  const result = await response.json();
  assert.equal(response.status, 200, JSON.stringify(result));
  const snapshot = JSON.parse(db.prepare('SELECT payload_json FROM accounting_document_snapshots WHERE document_id = ?').get(result.id).payload_json);
  assert.equal(snapshot.c11_operation, 'reform');
  assert.deepEqual(snapshot.c11_expected_lines, base.c11_expected_lines);
  console.log('C11 reform: quantity 1 and serial required; serial retained for official document');
} finally {
  db.close();
}
