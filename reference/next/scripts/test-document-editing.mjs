import assert from 'node:assert/strict';
import Database from 'better-sqlite3';

const url = process.env.DOCUMENT_EDIT_TEST_BASE_URL;
const dbPath = process.env.DATABASE_PATH;
if (!url || !dbPath) throw new Error('Isolated test server required');
const db = new Database(dbPath);
try {
  const { createSessionToken, hashPassword } = await import('../src/lib/auth.js');
  let admin = db.prepare("SELECT * FROM users WHERE username = 'admin' AND is_active = 1").get();
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword('cascade-test-password'), admin.id);
  admin = db.prepare('SELECT * FROM users WHERE id = ?').get(admin.id);
  const cookie = `gemi_session=${createSessionToken(admin)}`;
  const headers = { 'Content-Type': 'application/json', Cookie: cookie };
  const post = async (route, body) => {
    const response = await fetch(`${url}${route}`, { method: 'POST', headers, body: JSON.stringify(body) });
    return { status: response.status, data: await response.json() };
  };
  const put = async (route, body) => {
    const response = await fetch(`${url}${route}`, { method: 'PUT', headers, body: JSON.stringify(body) });
    return { status: response.status, data: await response.json() };
  };
  const get = async (route) => {
    const response = await fetch(`${url}${route}`, { headers: { Cookie: cookie }, cache: 'no-store' });
    if (response.status !== 200) throw new Error(`${route}: ${response.status} ${await response.text()}`);
    return response.json();
  };

  const preview = await get('/api/documents?numberPreview=C12');
  assert.match(preview.suggested, /^C12 \d+\/\d{4}$/);
  const taken = `C12 77/${new Date().getFullYear()}`;
  db.prepare("INSERT INTO accounting_documents (id, type, number, status) VALUES ('test-number-taken', 'C12', ?, 'Executed')").run(taken);
  const check = await get(`/api/documents?numberPreview=C12&candidate=${encodeURIComponent(taken)}`);
  assert.equal(check.available, false);
  const free = await get(`/api/documents?numberPreview=C12&candidate=${encodeURIComponent(`78/${new Date().getFullYear()}`)}`);
  assert.equal(free.available, true);

  db.prepare(`INSERT INTO organizational_units (id, code, name, parent_id) VALUES
    ('test-branch', 'TEST-BRANCH', 'Test branch', 'unit-root-01'),
    ('test-child', 'TEST-CHILD', 'Test child', 'test-branch')`).run();
  const archived = await post('/api/administration', { action: 'delete_structure', id: 'test-branch' });
  assert.equal(archived.status, 200, JSON.stringify(archived.data));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM organizational_units WHERE id IN ('test-branch', 'test-child') AND is_active = 0").get().n, 2);

  const roots = db.prepare("SELECT id, code FROM organizational_units WHERE code IN ('ESG', 'DCNSI')").all();
  const esg = roots.find((row) => row.code === 'ESG').id;
  const dcnsi = roots.find((row) => row.code === 'DCNSI').id;
  const internal = db.prepare("SELECT id FROM organizational_units WHERE parent_id IS NOT NULL AND is_active = 1 LIMIT 1").get().id;
  const standalone = await post('/api/documents', {
    type: 'C11', title: 'Essai C11', c11_document_date: '2026-11-17',
    source_unit_id: dcnsi, target_unit_id: esg,
    c11_expected_lines: [{ designation: 'Clavier', quantity: 1 }],
  });
  assert.equal(standalone.status, 200, JSON.stringify(standalone.data));
  const corrected = await put('/api/documents', {
    id: standalone.data.id, action: 'edit_standalone', type: 'C11', number: 'C11 77/2026',
    title: 'Essai C11 corrigé', c11_document_date: '2026-11-18',
    source_unit_id: dcnsi, target_unit_id: esg,
    c11_expected_lines: [{ designation: 'Souris', quantity: 3 }],
  });
  assert.equal(corrected.status, 200, JSON.stringify(corrected.data));
  const standaloneRow = db.prepare('SELECT number, title, issued_at FROM accounting_documents WHERE id = ?').get(standalone.data.id);
  assert.equal(standaloneRow.number, 'C11 77/2026');
  assert.equal(standaloneRow.title, 'Essai C11 corrigé');
  assert.match(standaloneRow.issued_at, /^2026-11-18/);
  const standaloneSnapshot = JSON.parse(db.prepare('SELECT payload_json FROM accounting_document_snapshots WHERE document_id = ?').get(standalone.data.id).payload_json);
  assert.deepEqual(standaloneSnapshot.c11_expected_lines, [{ designation: 'Souris', quantity: 3, serial_number: '' }]);
  const baseOrder = { action: 'save_equipment_order', reference_number: 'OM-EDIT-TEST',
    supplier_unit_id: dcnsi, receiving_unit_id: esg,
    lines: [{ designation: 'Clavier', quantity: 2 }] };
  assert.equal((await post('/api/acquisitions', { ...baseOrder, receiving_unit_id: internal })).status, 400);
  const created = await post('/api/acquisitions', baseOrder);
  assert.equal(created.status, 200, JSON.stringify(created.data));
  let order = (await get('/api/acquisitions?kind=equipment')).orders.find((row) => row.id === created.data.id);
  const issue = await post('/api/acquisitions', { action: 'generate_c11', order_id: order.id, document_date: '2026-11-17' });
  assert.equal(issue.status, 200, JSON.stringify(issue.data));
  const editOm = await post('/api/acquisitions', { ...baseOrder, id: order.id,
    reference_number: 'OM-EDIT-TEST-2', lines: [{ id: order.lines[0].id, designation: 'Clavier', quantity: 3 }] });
  assert.equal(editOm.status, 200, JSON.stringify(editOm.data));
  const c11Edit = await post('/api/acquisitions', { action: 'update_c11', order_id: order.id,
    document_number: 'C11 88/2026', document_date: '2026-11-18',
    lines: [{ id: order.lines[0].id, designation: 'Clavier', quantity: 2 }] });
  assert.equal(c11Edit.status, 200, JSON.stringify(c11Edit.data));
  order = (await get('/api/acquisitions?kind=equipment')).orders.find((row) => row.id === order.id);
  assert.equal(order.lines[0].quantity, 2);
  assert.equal(order.c11_number, 'C11 88/2026');
  const category = db.prepare("SELECT id FROM equipment_categories WHERE code = 'PERIPHERALS'").get();
  assert.ok(category);
  const receipt = await post('/api/acquisitions', { action: 'receive_equipment', order_id: order.id,
    exit_voucher_number: 'BS-EDIT-TEST', exit_voucher_date: '2026-11-18', location_id: 'loc-main',
    equipment: [1, 2].map((n) => ({ line_id: order.lines[0].id, category_id: category.id,
      designation: 'Clavier', inventory_number: `INV-EDIT-TEST-${n}`, serial_number: 'MODEL-KB-01',
      components: n === 1 ? [
        { component_type: 'KEYBOARD', designation: 'Clavier USB', serial_number: 'COMP-EDIT-KB-01' },
        { component_type: 'MOUSE', designation: 'Souris USB', serial_number: 'COMP-EDIT-MOUSE-01' },
      ] : [],
    })) });
  assert.equal(receipt.status, 200, JSON.stringify(receipt.data));
  const renumber = await post('/api/acquisitions', { action: 'update_c11', order_id: order.id,
    document_number: 'C11 89/2026', document_date: '2026-11-18' });
  assert.equal(renumber.status, 200, JSON.stringify(renumber.data));
  assert.equal(db.prepare('SELECT DISTINCT document_number FROM accounting_movements WHERE document_id = ?').get(order.c11_document_id).document_number, 'C11 89/2026');
  order = (await get('/api/acquisitions?kind=equipment')).orders.find((row) => row.id === order.id);
  assert.equal(order.received_equipment.length, 2);
  assert.equal(JSON.parse(order.received_equipment[0].components_json).length, 2);
  const change = await post('/api/acquisitions', { action: 'update_exit_voucher', order_id: order.id,
    exit_voucher_number: 'BS-EDIT-TEST-2', exit_voucher_date: '2026-11-19',
    equipment: order.received_equipment.map((row, index) => index === 0
      ? { ...row, inventory_number: 'INV-EDIT-TEST-A', model: 'KB-A', components: [
        ...JSON.parse(row.components_json).map((component, componentIndex) => componentIndex === 0
          ? { ...component, model: 'EDITED-KB' } : component),
        { component_type: 'POWER_ADAPTER', designation: 'Chargeur', serial_number: 'COMP-EDIT-CHARGER-01' },
      ] } : { ...row, components: JSON.parse(row.components_json) }) });
  assert.equal(change.status, 200, JSON.stringify(change.data));
  assert.equal(db.prepare("SELECT model FROM equipment WHERE inventory_number = 'INV-EDIT-TEST-A'").get().model, 'KB-A');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM equipment_components WHERE equipment_id = (SELECT id FROM equipment WHERE inventory_number = 'INV-EDIT-TEST-A')").get().n, 3);
  assert.equal(db.prepare("SELECT model FROM equipment_components WHERE serial_number = 'COMP-EDIT-KB-01'").get().model, 'EDITED-KB');
  order = (await get('/api/acquisitions?kind=equipment')).orders.find((row) => row.id === order.id);
  const removal = await post('/api/acquisitions', { action: 'update_exit_voucher', order_id: order.id,
    exit_voucher_number: order.exit_voucher_number, equipment: order.received_equipment.slice(1),
    remove_equipment_ids: [order.received_equipment[0].id] });
  assert.equal(removal.status, 200, JSON.stringify(removal.data));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM equipment WHERE inventory_number = 'INV-EDIT-TEST-A'").get().n, 0);
  order = (await get('/api/acquisitions?kind=equipment')).orders.find((row) => row.id === order.id);
  assert.equal(order.status, 'PartiallyReceived');
  const addedArticle = await post('/api/acquisitions', { action: 'receive_equipment', order_id: order.id,
    exit_voucher_number: 'BS-EDIT-TEST-2', location_id: 'loc-main',
    equipment: [{ line_id: order.lines[0].id, category_id: category.id, designation: 'Clavier',
      inventory_number: 'INV-EDIT-TEST-NEW', serial_number: 'MODEL-KB-01' }] });
  assert.equal(addedArticle.status, 200, JSON.stringify(addedArticle.data));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM equipment WHERE inventory_number = 'INV-EDIT-TEST-NEW'").get().n, 1);
  const consumableReceipt = await post('/api/acquisitions', { action: 'receive_equipment', order_id: order.id,
    exit_voucher_number: 'BS-EDIT-TEST-2', equipment: [],
    consumables: [{ designation: 'Sacoche de test', quantity: 3 }] });
  assert.equal(consumableReceipt.status, 200, JSON.stringify(consumableReceipt.data));
  order = (await get('/api/acquisitions?kind=equipment')).orders.find((row) => row.id === order.id);
  assert.equal(order.received_consumables.length, 1);
  const consLine = order.received_consumables[0];
  const consEdit = await post('/api/acquisitions', { action: 'update_exit_voucher', order_id: order.id,
    exit_voucher_number: 'BS-EDIT-TEST-2', equipment: order.received_equipment,
    consumables: [{ ...consLine, quantity: 2 }] });
  assert.equal(consEdit.status, 200, JSON.stringify(consEdit.data));
  assert.equal(db.prepare('SELECT stock_quantity FROM consumables WHERE id = ?').get(consLine.consumable_id).stock_quantity, 2);
  const maintainedEquipment = db.prepare("SELECT id FROM equipment WHERE inventory_number = 'INV-EDIT-TEST-NEW'").get();
  const deposit = await post('/api/maintenance', {
    action: 'deposit', equipment_id: maintainedEquipment.id, fault_description: 'Panne initiale',
    deposited_at: '2026-11-17',
  });
  assert.equal(deposit.status, 200, JSON.stringify(deposit.data));
  const editDeposit = await post('/api/maintenance', {
    action: 'edit_case', case_id: deposit.data.id, deposit_number: 'DEP-EDIT-01',
    deposited_at: '2026-11-18', fault_description: 'Panne corrigée',
    designation: 'Clavier corrigé', serial_number: 'MODEL-KB-02',
  });
  assert.equal(editDeposit.status, 200, JSON.stringify(editDeposit.data));
  const maintenanceCase = db.prepare('SELECT * FROM maintenance_cases WHERE id = ?').get(deposit.data.id);
  assert.equal(maintenanceCase.deposit_number, 'DEP-EDIT-01');
  assert.equal(maintenanceCase.equipment_designation_override, 'Clavier corrigé');
  const sendExternal = await post('/api/maintenance', {
    action: 'send_external', case_id: deposit.data.id,
    external_reason: 'Diagnostic approfondi', external_service: 'Atelier externe',
    external_sent_at: '2026-11-19',
  });
  assert.equal(sendExternal.status, 200, JSON.stringify(sendExternal.data));
  const editC7 = await post('/api/maintenance', {
    action: 'edit_case', case_id: deposit.data.id, deposit_number: 'DEP-EDIT-02',
    deposited_at: '2026-11-18', fault_description: 'Panne corrigée',
    designation: 'Clavier corrigé', serial_number: 'MODEL-KB-02',
    c7_number: 'C7-EDIT-01', external_sent_at: '2026-11-20',
    external_service: 'Atelier corrigé', external_reason: 'Réparation corrigée',
  });
  assert.equal(editC7.status, 200, JSON.stringify(editC7.data));
  assert.equal(db.prepare('SELECT number FROM accounting_documents WHERE id = ?').get(sendExternal.data.documentId).number, 'C7-EDIT-01');
  assert.equal(db.prepare('SELECT nomenclature FROM accounting_document_lines WHERE document_id = ?').get(sendExternal.data.documentId).nomenclature, 'Clavier corrigé');
  const repaired = await post('/api/maintenance', {
    action: 'external_repaired', case_id: deposit.data.id, external_work: 'Pièce remplacée',
    validated: true, external_return_at: '2026-11-21', pickup_at: '2026-11-21',
  });
  assert.equal(repaired.status, 200, JSON.stringify(repaired.data));
  const editPickup = await post('/api/maintenance', {
    action: 'edit_case', case_id: deposit.data.id, deposit_number: 'DEP-EDIT-02',
    deposited_at: '2026-11-18', fault_description: 'Panne corrigée',
    designation: 'Clavier corrigé', serial_number: 'MODEL-KB-02',
    c7_number: 'C7-EDIT-01', external_sent_at: '2026-11-20',
    external_service: 'Atelier corrigé', external_reason: 'Réparation corrigée',
    external_work: 'Pièce remplacée', external_return_at: '2026-11-21',
    pickup_number: 'ENL-EDIT-01', pickup_at: '2026-11-22',
    intervention_summary: 'Pièce et câble remplacés',
  });
  assert.equal(editPickup.status, 200, JSON.stringify(editPickup.data));
  assert.equal(db.prepare('SELECT pickup_number FROM maintenance_cases WHERE id = ?').get(deposit.data.id).pickup_number, 'ENL-EDIT-01');

  // A sent document remains correctable by a document manager.
  const markedSent = await put('/api/documents', { id: standalone.data.id, action: 'mark_sent' });
  assert.equal(markedSent.status, 200, JSON.stringify(markedSent.data));
  const correctedAfterSend = await put('/api/documents', {
    id: standalone.data.id, action: 'edit_standalone', type: 'C11', number: 'C11 77/2026',
    title: 'Essai C11 corrigé après envoi', c11_document_date: '2026-11-19',
    source_unit_id: dcnsi, target_unit_id: esg,
    c11_expected_lines: [{ designation: 'Souris', quantity: 4 }],
  });
  assert.equal(correctedAfterSend.status, 200, JSON.stringify(correctedAfterSend.data));

  // Secure standalone C11 deletion, including a document marked as sent.
  const deletedStandalone = await put('/api/documents', {
    id: standalone.data.id, action: 'delete_document_cascade', confirm_number: 'C11 77/2026',
    reason: 'Test de suppression en cascade', password: 'cascade-test-password',
  });
  assert.equal(deletedStandalone.status, 200, JSON.stringify(deletedStandalone.data));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM accounting_documents WHERE id = ?').get(standalone.data.id).n, 0);

  // The maintenance cascade removes the deposit, C7 and repair intervention, then restores the asset.
  const deletedMaintenance = await post('/api/maintenance', {
    action: 'delete_case', case_id: deposit.data.id, reason: 'Test cascade maintenance',
  });
  assert.equal(deletedMaintenance.status, 200, JSON.stringify(deletedMaintenance.data));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM maintenance_cases WHERE id = ?').get(deposit.data.id).n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM accounting_documents WHERE id = ?').get(sendExternal.data.documentId).n, 0);
  const restoredEquipment = db.prepare('SELECT technical_state, logistic_state FROM equipment WHERE id = ?').get(maintainedEquipment.id);
  assert.deepEqual(restoredEquipment, { technical_state: 'Functional', logistic_state: 'InStock' });

  // Deleting the O.M also removes its C11, bon de sortie entries, newly created assets and received stock.
  const orderId = order.id;
  const orderC11Id = order.c11_document_id;
  const deletedOrder = await post('/api/acquisitions', {
    action: 'delete_order', id: orderId, reason: 'Test cascade O.M',
  });
  assert.equal(deletedOrder.status, 200, JSON.stringify(deletedOrder.data));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM acquisition_orders WHERE id = ?').get(orderId).n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM accounting_documents WHERE id = ?').get(orderC11Id).n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM equipment WHERE inventory_number IN ('INV-EDIT-TEST-2', 'INV-EDIT-TEST-NEW')").get().n, 0);
  assert.equal(db.prepare('SELECT stock_quantity FROM consumables WHERE id = ?').get(consLine.consumable_id).stock_quantity, 0);

  console.log('Document correction after send and C11/O.M/maintenance cascade deletion passed');
} finally {
  db.close();
}
