import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { mapRowFields } from '../src/lib/import-templates.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const standalone = path.join(root, '.next', 'standalone', 'server.js');
if (!fs.existsSync(standalone)) throw new Error('Run npm run build first.');
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gemi-existing-docs-'));
const dbPath = path.join(directory, 'test.db');
process.env.DATABASE_PATH = dbPath;
process.env.GEMI_DISABLE_AUTO_TASKS = '1';
const db = (await import('../src/lib/db.js')).default;
const password = crypto.randomBytes(16).toString('hex');
const salt = crypto.randomBytes(16).toString('hex');
const hash = `scrypt$${salt}$${crypto.scryptSync(password, salt, 64).toString('hex')}`;
db.prepare("UPDATE users SET password_hash = ?, must_change_password = 0 WHERE username = 'admin'").run(hash);
const category = db.prepare('SELECT id FROM equipment_categories WHERE is_active = 1 LIMIT 1').get();
const consumableCategory = db.prepare('SELECT id FROM consumable_categories WHERE is_active = 1 LIMIT 1').get();
assert.ok(category && consumableCategory);
db.prepare(`INSERT INTO organizational_units (id, code, name, name_ar, is_accounting_entity, parent_id)
  VALUES ('unit-test-new', 'TEST-NEW', 'مصلحة جديدة', 'مصلحة جديدة', 1, 'unit-sub-01')`).run();
db.close();

const listener = net.createServer();
await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve));
const port = listener.address().port;
await new Promise((resolve) => listener.close(resolve));
const server = spawn(process.execPath, [standalone], { cwd: path.dirname(standalone),
  env: { ...process.env, NODE_ENV: 'production', HOSTNAME: '127.0.0.1', PORT: String(port),
    DATABASE_PATH: dbPath, ADMIN_SESSION_SECRET: crypto.randomBytes(32).toString('hex') },
  stdio: ['ignore', 'pipe', 'pipe'] });
let logs = '';
server.stdout.on('data', (data) => { logs += data; });
server.stderr.on('data', (data) => { logs += data; });
const base = `http://127.0.0.1:${port}`;
let cookie = '';
const post = async (route, body) => {
  const response = await fetch(`${base}${route}`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
};
const get = async (route) => {
  const response = await fetch(`${base}${route}`, { headers: { Cookie: cookie } });
  if (response.status !== 200) throw new Error(`${route}: ${response.status} ${await response.text()}`);
  return response.json();
};

try {
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) throw new Error(logs);
    try { if ((await fetch(`${base}/api/organization-profile`)).ok) break; } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  const login = await fetch(`${base}/api/auth/login`, { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password }) });
  assert.equal(login.status, 200, await login.text());
  cookie = login.headers.get('set-cookie')?.split(';')[0] || '';
  assert.ok(cookie);

  const equipmentBody = { mode: 'equipment_only', items: [1, 2, 3].map((n) => ({
    inventory_number: `TEST-${n}`, designation: 'حاسوب اختبار', category_id: category.id,
  })) };
  const equipmentPreview = await post('/api/equipment/import', equipmentBody);
  assert.equal(equipmentPreview.status, 409, JSON.stringify(equipmentPreview.data));
  assert.equal(equipmentPreview.data.destination_key, 'equipment:wh-main-01');
  const equipmentImport = await post('/api/equipment/import', { ...equipmentBody,
    confirmed_destination_key: equipmentPreview.data.destination_key });
  assert.equal(equipmentImport.status, 200, JSON.stringify(equipmentImport.data));

  const consumableBody = { items: [{ code: 'TEST-CONS', designation: 'ورق اختبار', category_id: consumableCategory.id, stock_quantity: 2 }] };
  const wrongEquipmentRoute = await post('/api/import', { action: 'import_equipment_om', items: [{
    consumable_code: 'TEST-CONS-WRONG', designation: 'ورق اختبار', quantity: 2,
  }] });
  assert.equal(wrongEquipmentRoute.status, 400);
  const consumablePreview = await post('/api/consumables/import', consumableBody);
  assert.equal(consumablePreview.status, 409, JSON.stringify(consumablePreview.data));
  assert.equal(consumablePreview.data.destination_key, 'consumables:wh-cons-02');
  const consumableImport = await post('/api/consumables/import', { ...consumableBody,
    confirmed_destination_key: consumablePreview.data.destination_key });
  assert.equal(consumableImport.status, 200, JSON.stringify(consumableImport.data));
  const zeroModalImport = await post('/api/consumables/import', {
    warehouse_id: 'wh-cons-02', confirmed_destination_key: 'consumables:wh-cons-02',
    items: [{ code: 'TEST-ZERO-MODAL', designation: 'Article sans stock', stock_quantity: 0 }],
  });
  assert.equal(zeroModalImport.status, 200, JSON.stringify(zeroModalImport.data));
  assert.equal(zeroModalImport.data.importedCount, 1);
  const importedConsumables = await get('/api/consumables');
  assert.equal(importedConsumables.items.find((item) => item.code === 'TEST-ZERO-MODAL').stock_quantity, 0);
  assert.ok(!importedConsumables.receipts.some((receipt) => receipt.code === 'TEST-ZERO-MODAL'));
  const importedReceipt = importedConsumables.receipts.find((receipt) => receipt.code === 'TEST-CONS');
  assert.ok(importedReceipt);
  assert.equal(importedReceipt.purchase_order_number, '');
  const unlinkedStock = await get('/api/acquisitions?kind=consumable');
  assert.ok(unlinkedStock.unlinkedConsumableReceipts.some((receipt) => receipt.id === importedReceipt.id));
  const stockOrder = await post('/api/acquisitions', { action: 'save_consumable_order',
    existing_stock_mode: true, reference_number: 'BC-EXISTING-2026',
    existing_receipts: [{ id: importedReceipt.id, unit_price: 100 }], vat_rate: 19 });
  assert.equal(stockOrder.status, 200, JSON.stringify(stockOrder.data));
  const stockAfterLink = await get('/api/consumables');
  assert.equal(stockAfterLink.items.find((item) => item.code === 'TEST-CONS').stock_quantity, 2);
  assert.equal(stockAfterLink.receipts.find((receipt) => receipt.id === importedReceipt.id).purchase_order_number, 'BC-EXISTING-2026');
  const linkedOrders = await get('/api/acquisitions?kind=consumable');
  const linkedOrder = linkedOrders.orders.find((order) => order.id === stockOrder.data.id);
  assert.equal(linkedOrder.linked_existing_stock, 1);
  assert.equal(linkedOrder.lines[0].source_receipt_id, importedReceipt.id);
  assert.ok(!linkedOrders.unlinkedConsumableReceipts.some((receipt) => receipt.id === importedReceipt.id));
  const editedStockOrder = await post('/api/acquisitions', { action: 'save_consumable_order',
    id: linkedOrder.id, reference_number: 'BC-EXISTING-2026-EDIT', vat_rate: 19,
    lines: [{ id: linkedOrder.lines[0].id, source_receipt_id: importedReceipt.id,
      consumable_id: importedReceipt.consumable_id, designation: linkedOrder.lines[0].designation,
      category_id: consumableCategory.id, quantity: 2, unit_price: 120 }] });
  assert.equal(editedStockOrder.status, 200, JSON.stringify(editedStockOrder.data));
  const stockAfterEdit = await get('/api/consumables');
  assert.equal(stockAfterEdit.items.find((item) => item.code === 'TEST-CONS').stock_quantity, 2);
  const editedReceipt = stockAfterEdit.receipts.find((receipt) => receipt.id === importedReceipt.id);
  assert.equal(editedReceipt.purchase_order_number, 'BC-EXISTING-2026-EDIT');
  assert.equal(editedReceipt.unit_price, 120);
  assert.equal(editedReceipt.total_including_tax, 285.6);
  const repeatLink = await post('/api/acquisitions', { action: 'save_consumable_order',
    existing_stock_mode: true, reference_number: 'BC-DUPLICATE-2026',
    existing_receipts: [{ id: importedReceipt.id, unit_price: 100 }] });
  assert.equal(repeatLink.status, 409);

  const stockBody = { action: 'import_consumables_stock', items: [{
    consumable_code: 'TEST-STOCK-FILE', designation: 'Cartouche test',
    category_code: consumableCategory.code, quantity: 3, notes: 'Relevé du magasin 2',
  }] };
  const stockPreview = await post('/api/import', stockBody);
  assert.equal(stockPreview.status, 409, JSON.stringify(stockPreview.data));
  const stockImport = await post('/api/import', { ...stockBody,
    confirmed_destination_key: stockPreview.data.destination_key });
  assert.equal(stockImport.status, 200, JSON.stringify(stockImport.data));
  const stockFileAfter = await get('/api/consumables');
  assert.equal(stockFileAfter.items.find((item) => item.code === 'TEST-STOCK-FILE').stock_quantity, 3);
  assert.ok(stockFileAfter.receipts.some((receipt) => receipt.code === 'TEST-STOCK-FILE'
    && receipt.purchase_order_number === '' && receipt.quantity === 3));
  const secondStockPreview = await post('/api/import', { ...stockBody,
    items: [{ ...stockBody.items[0], quantity: 4, notes: 'Bon de commande distinct' }] });
  assert.equal(secondStockPreview.status, 409, JSON.stringify(secondStockPreview.data));
  const secondStockImport = await post('/api/import', { ...stockBody,
    items: [{ ...stockBody.items[0], quantity: 4, notes: 'Bon de commande distinct' }],
    confirmed_destination_key: secondStockPreview.data.destination_key });
  assert.equal(secondStockImport.status, 200, JSON.stringify(secondStockImport.data));
  const stockAfterBoth = await get('/api/consumables');
  assert.equal(stockAfterBoth.items.find((item) => item.code === 'TEST-STOCK-FILE').stock_quantity, 7);
  assert.equal(stockAfterBoth.receipts.filter((receipt) => receipt.code === 'TEST-STOCK-FILE').length, 2);
  const chosenWarehouseImport = await post('/api/import', { action: 'import_consumables_stock',
    warehouse_id: 'wh-main-01', confirmed_destination_key: 'consumables:wh-main-01',
    items: [{ consumable_code: 'TEST-CHOOSEN-WH', designation: 'Câble test', quantity: 1 }],
  });
  assert.equal(chosenWarehouseImport.status, 200, JSON.stringify(chosenWarehouseImport.data));
  const chosenWarehouseStock = await get('/api/consumables');
  assert.equal(chosenWarehouseStock.items.find((item) => item.code === 'TEST-CHOOSEN-WH').warehouse_id, 'wh-main-01');
  const zeroStockImport = await post('/api/import', {
    action: 'import_consumables_stock', warehouse_id: 'wh-cons-02',
    confirmed_destination_key: 'consumables:wh-cons-02',
    items: [{ consumable_code: 'TEST-ZERO-STOCK', designation: 'Article stock nul', quantity: '0' }],
  });
  assert.equal(zeroStockImport.status, 200, JSON.stringify(zeroStockImport.data));
  assert.equal(zeroStockImport.data.imported, 1);
  const zeroStockCatalog = await get('/api/consumables');
  assert.equal(zeroStockCatalog.items.find((item) => item.code === 'TEST-ZERO-STOCK').stock_quantity, 0);
  assert.ok(!zeroStockCatalog.receipts.some((receipt) => receipt.code === 'TEST-ZERO-STOCK'));
  const inventoryWithZeroStock = await get('/api/inventory');
  for (const code of ['TEST-ZERO-MODAL', 'TEST-ZERO-STOCK']) {
    const article = inventoryWithZeroStock.magasin.consumables.find((item) => item.code === code);
    assert.ok(article, `${code} must remain visible in the magasin inventory`);
    assert.equal(article.stock_quantity, 0);
  }
  assert.equal(inventoryWithZeroStock.magasin.totalConsumablesCount,
    inventoryWithZeroStock.magasin.consumables.length);

  const orderWorkbook = new ExcelJS.Workbook();
  await orderWorkbook.xlsx.readFile(path.join(root, 'outputs', '2026-11-15-consumables-import',
    'bon_de_commande_01-2026_pour_import.xlsx'));
  const orderSheet = orderWorkbook.worksheets[0];
  const orderHeaders = orderSheet.getRow(1).values;
  const orderItems = [];
  orderSheet.eachRow((row, line) => {
    if (line === 1) return;
    const raw = {};
    orderHeaders.forEach((header, column) => {
      if (header) raw[header] = String(row.getCell(column).value ?? '');
    });
    if (Object.values(raw).some(Boolean)) orderItems.push(mapRowFields(raw));
  });
  assert.equal(orderItems.length, 137);
  assert.equal(orderItems.reduce((sum, row) => sum + Number(row.quantity), 0), 1181);
  const orderBody = { action: 'import_bon_de_commande', items: orderItems,
    warehouse_id: 'wh-cons-02', confirmed_destination_key: 'consumables:wh-cons-02',
    order_number: orderItems[0].order_number, order_date: orderItems[0].order_date,
    supplier_name: orderItems[0].supplier_name, vat_rate: orderItems[0].vat_rate,
    discount_rate: orderItems[0].discount_rate };
  const orderImport = await post('/api/import', orderBody);
  assert.equal(orderImport.status, 200, JSON.stringify(orderImport.data));
  const repeatOrder = await post('/api/import', orderBody);
  assert.equal(repeatOrder.status, 409);

  const initial = await get('/api/acquisitions?kind=equipment');
  const assets = initial.availableEquipment.filter((item) => item.inventory_number.startsWith('TEST-'));
  assert.equal(assets.length, 3);
  const createOrder = async (number, ids) => {
    const result = await post('/api/acquisitions', { action: 'save_equipment_order', reference_number: number,
      supplier_unit_id: 'unit-external-dcnsi', receiving_unit_id: 'unit-root-01',
      existing_equipment_mode: true, existing_equipment_ids: ids, lines: [] });
    assert.equal(result.status, 200, JSON.stringify(result.data));
    return result.data.id;
  };
  const firstId = await createOrder('OM-TEST-1', assets.slice(0, 2).map((item) => item.id));
  const secondId = await createOrder('OM-TEST-2', [assets[2].id]);
  const firstC11 = await post('/api/acquisitions', { action: 'generate_c11', order_id: firstId, document_date: '2026-11-15' });
  assert.equal(firstC11.status, 200, JSON.stringify(firstC11.data));
  const secondC11 = await post('/api/acquisitions', { action: 'generate_c11', order_id: secondId, document_date: '2026-11-15' });
  assert.equal(secondC11.status, 200, JSON.stringify(secondC11.data));
  const firstVoucher = await post('/api/acquisitions', { action: 'receive_equipment', order_id: firstId,
    exit_voucher_number: 'BS-TEST-1', exit_voucher_date: '2026-11-15',
    existing_equipment_ids: assets.slice(0, 2).map((item) => item.id), equipment: [], consumables: [] });
  assert.equal(firstVoucher.status, 200, JSON.stringify(firstVoucher.data));
  const secondVoucher = await post('/api/acquisitions', { action: 'receive_equipment', order_id: secondId,
    exit_voucher_number: 'BS-TEST-2', exit_voucher_date: '2026-11-15',
    existing_equipment_ids: [assets[2].id], equipment: [], consumables: [] });
  assert.equal(secondVoucher.status, 200, JSON.stringify(secondVoucher.data));

  const person = await post('/api/administration', { action: 'save_personnel', matricule: 'TEST-PERSON',
    last_name: 'Ancien', first_name: 'Agent', full_name_ar: 'المستلم الأصلي',
    organizational_unit_id: 'unit-ci-01' });
  assert.equal(person.status, 200, JSON.stringify(person.data));
  const distribution = await post('/api/documents', { type: 'C12', source_unit_id: 'unit-ci-01',
    target_unit_id: 'unit-ci-01', personnel_id: person.data.id, movement_kind: 'distribution',
    equipment_ids: [assets[0].id] });
  assert.equal(distribution.status, 200, JSON.stringify(distribution.data));
  const personRename = await post('/api/administration', { action: 'save_personnel', id: person.data.id,
    matricule: 'TEST-PERSON', last_name: 'Nouveau', first_name: 'Agent',
    full_name_ar: 'المستلم الجديد', organizational_unit_id: 'unit-ci-01' });
  assert.equal(personRename.status, 200, JSON.stringify(personRename.data));
  const historicalDistribution = await get(`/api/documents?id=${distribution.data.id}`);
  assert.equal(historicalDistribution.documents[0].personnel_full_name_ar, 'المستلم الأصلي');

  const rename = await post('/api/administration', { action: 'save_structure', id: 'unit-root-01', code: 'ESG',
    name_ar: 'اسم جديد للمدرسة', name_fr: 'Nouvelle école', is_accounting_entity: false, is_active: true });
  assert.equal(rename.status, 200, JSON.stringify(rename.data));
  const historical = await get(`/api/documents?id=${firstC11.data.documentId}`);
  assert.equal(historical.documents[0].target_unit_name_ar, 'المدرسة العليا الحربية');
  const historicalOrders = await get('/api/acquisitions?kind=equipment');
  assert.equal(historicalOrders.orders.find((order) => order.id === firstId).receiving_unit_name_ar, 'المدرسة العليا الحربية');

  const warehouseBody = { action: 'save_warehouse', id: 'wh-main-01', code: 'MAG-MAIN',
    name_ar: 'المخزن الرئيسي', name_fr: 'Magasin Principal', organizational_unit_id: 'unit-test-new' };
  const transferPreview = await post('/api/settings', warehouseBody);
  assert.equal(transferPreview.status, 409, JSON.stringify(transferPreview.data));
  assert.equal(transferPreview.data.affected_equipment_count, 3);
  const transfer = await post('/api/settings', { ...warehouseBody, confirmed_transfer: true,
    expected_old_unit_id: transferPreview.data.previous_unit_id,
    expected_equipment_count: transferPreview.data.affected_equipment_count });
  assert.equal(transfer.status, 200, JSON.stringify(transfer.data));
  const verify = (await import('better-sqlite3')).default;
  const check = new verify(dbPath, { readonly: true });
  try {
    assert.equal(check.prepare("SELECT COUNT(*) AS n FROM equipment WHERE inventory_number LIKE 'TEST-%'").get().n, 3);
    assert.equal(check.prepare("SELECT COUNT(*) AS n FROM equipment WHERE inventory_number LIKE 'TEST-%' AND accounting_unit_id = 'unit-test-new'").get().n, 3);
    assert.equal(check.prepare('SELECT custodian_unit_id FROM equipment WHERE id = ?').get(assets[0].id).custodian_unit_id, 'unit-ci-01');
    assert.equal(check.prepare('SELECT COUNT(*) AS n FROM equipment_management_history').get().n, 3);
    assert.equal(check.prepare('SELECT COUNT(*) AS n FROM accounting_document_lines WHERE document_id = ?').get(firstC11.data.documentId).n, 2);
    assert.equal(check.prepare('SELECT warehouse_id FROM consumables WHERE code = ?').get('TEST-CONS').warehouse_id, 'wh-cons-02');
    const purchaseOrder = check.prepare("SELECT id, reference_date, supplier_name, vat_rate, discount_rate FROM acquisition_orders WHERE kind = 'consumable' AND reference_number = '01/2026'").get();
    assert.equal(purchaseOrder.reference_date, null);
    assert.equal(purchaseOrder.supplier_name, 'EURL SAFETY DISTRIBUTION');
    assert.equal(purchaseOrder.vat_rate, 19);
    assert.equal(purchaseOrder.discount_rate, 3);
    const orderTotals = check.prepare('SELECT COUNT(*) AS lines, SUM(quantity) AS qty, SUM(quantity * unit_price) AS ht FROM acquisition_order_lines WHERE order_id = ?').get(purchaseOrder.id);
    assert.deepEqual(orderTotals, { lines: 137, qty: 1181, ht: 5197930 });
    const receiptsTTC = check.prepare('SELECT ROUND(SUM(total_including_tax), 2) AS total FROM consumable_receipts WHERE acquisition_order_id = ?').get(purchaseOrder.id);
    assert.equal(receiptsTTC.total, 5999970.6);
    assert.equal(check.prepare("SELECT warehouse_id FROM consumables WHERE code = 'IMP-CONS-2026-001'").get().warehouse_id, 'wh-cons-02');
    const { generateSqlServerDatabaseScript } = await import('../src/lib/sqlserver-generator.js');
    const sql = generateSqlServerDatabaseScript({ db: check, includeData: false, databaseName: 'GEMI_TEST' });
    assert.match(sql, /acquisition_order_equipment/i);
    assert.match(sql, /equipment_management_history/i);
    assert.match(sql, /\[linked_existing_stock\] INT NOT NULL/i);
    assert.match(sql, /FK_acquisition_order_lines_source_receipt_id/i);
  } finally { check.close(); }
  console.log('Existing equipment split across O.M/C11/vouchers, import destinations, transfer and document history: passed');
} finally {
  server.kill();
  await new Promise((resolve) => { if (server.exitCode !== null) return resolve(); server.once('exit', resolve); setTimeout(resolve, 3000).unref(); });
  fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
