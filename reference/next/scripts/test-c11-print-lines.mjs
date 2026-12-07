import assert from 'node:assert/strict';
import { printableC11Lines } from '../src/lib/c11-print-lines.js';

const imported = {
  snapshot: { c11_operation: 'receipt' },
  items: [
    { nomenclature: 'Micro-ordinateur', article_code: 'PC', material_details: 'HP - ProDesk - SN-001', serial_number: 'SN-001', quantity_requested: 1, quantity_delivered: 1 },
    { nomenclature: 'Micro-ordinateur', article_code: 'PC', material_details: 'HP - ProDesk - SN-002', serial_number: 'SN-002', quantity_requested: 1, quantity_delivered: 1 },
    { nomenclature: 'Imprimante', article_code: 'PR', material_details: 'Canon - SN-003', serial_number: 'SN-003', quantity_requested: 1, quantity_delivered: 1 },
  ],
};
const summary = printableC11Lines(imported);
assert.equal(summary.length, 2);
assert.equal(summary[0].quantity_requested, 2);
assert.equal(summary[0].quantity_delivered, 2);
assert.equal(summary[0].quantity_invoiced, 2);
assert.equal(summary[0].serial_number, '');
assert.equal(summary[0].material_details, 'HP - ProDesk');
assert.equal(summary[1].quantity_requested, 1);
assert.ok(!JSON.stringify(summary).includes('SN-'));

const reform = printableC11Lines({ ...imported, snapshot: { c11_operation: 'reform' } });
assert.equal(reform.length, 3);
assert.equal(reform[0].serial_number, 'SN-001');
assert.equal(reform[1].serial_number, 'SN-002');

const manual = printableC11Lines({ snapshot: { c11_operation: 'reform', c11_expected_lines: [
  { designation: 'Serveur', quantity: 1, serial_number: 'SERVER-7' },
] } });
assert.equal(manual[0].serial_number, 'SERVER-7');

const acquisition = printableC11Lines({ snapshot: { acquisition_order_id: 'order-1', c11_expected_lines: [
  { designation: 'Écran', quantity: 5, quantity_delivered: 0 },
] } });
assert.equal(acquisition[0].quantity_requested, 5);
assert.equal(acquisition[0].quantity_delivered, '');

console.log('C11 quantitative import/acquisition and serial-detail reform: passed');
