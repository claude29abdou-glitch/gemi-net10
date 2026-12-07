import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { nextAnnualDocumentNumber } from '../src/lib/document-number.js';

console.log('Testing C12 Cancellation and Number Reuse...');

// Create an in-memory database to test isolated sequence & cancellation behavior
const db = new Database(':memory:');
db.exec('PRAGMA foreign_keys = OFF;');

db.exec(`
  CREATE TABLE accounting_documents (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    number TEXT NOT NULL UNIQUE,
    title TEXT,
    issued_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    status TEXT NOT NULL DEFAULT 'Draft',
    source_unit_id TEXT,
    target_unit_id TEXT,
    personnel_id TEXT,
    cancelled_original_number TEXT,
    notes TEXT,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE equipment (
    id TEXT PRIMARY KEY,
    inventory_number TEXT NOT NULL UNIQUE,
    designation TEXT NOT NULL,
    logistic_state TEXT NOT NULL DEFAULT 'InStock',
    custodian_unit_id TEXT
  );

  CREATE TABLE equipment_components (
    id TEXT PRIMARY KEY,
    equipment_id TEXT,
    designation TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'InLot',
    is_active INTEGER NOT NULL DEFAULT 1,
    source_notes TEXT,
    c12_document_id TEXT
  );

  CREATE TABLE equipment_assignments (
    id TEXT PRIMARY KEY,
    equipment_id TEXT,
    personnel_id TEXT,
    document_id TEXT,
    effective_from TEXT,
    effective_to TEXT
  );

  CREATE TABLE consumables (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL,
    designation TEXT NOT NULL,
    stock_quantity REAL NOT NULL DEFAULT 0
  );

  CREATE TABLE accounting_document_lines (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL,
    equipment_id TEXT,
    component_id TEXT,
    consumable_id TEXT,
    quantity_delivered REAL DEFAULT 1
  );

  CREATE TABLE consumable_movements (
    id TEXT PRIMARY KEY,
    document_id TEXT,
    consumable_id TEXT,
    quantity REAL NOT NULL
  );

  CREATE TABLE audit_logs (
    id TEXT PRIMARY KEY,
    action TEXT,
    details TEXT
  );
`);

const currentYear = new Date().getFullYear();

// Test 1: First number sequence
const firstNum = nextAnnualDocumentNumber(db, 'C12', currentYear);
assert.equal(firstNum, `C12 01/${currentYear}`, `Expected C12 01/${currentYear}`);
console.log('✓ Initial sequence generates C12 01');

// Insert C12 01 and C12 02
db.prepare(`
  INSERT INTO accounting_documents (id, type, number, status)
  VALUES ('doc-1', 'C12', ?, 'Executed'), ('doc-2', 'C12', ?, 'Executed')
`).run(`C12 01/${currentYear}`, `C12 02/${currentYear}`);

// Test 2: Next should be 03
const thirdNum = nextAnnualDocumentNumber(db, 'C12', currentYear);
assert.equal(thirdNum, `C12 03/${currentYear}`, `Expected C12 03/${currentYear}`);
console.log('✓ Sequential increment generates C12 03');

// Insert C12 03
db.prepare(`
  INSERT INTO accounting_documents (id, type, number, status)
  VALUES ('doc-3', 'C12', ?, 'Executed')
`).run(`C12 03/${currentYear}`);

// Setup fixtures for doc-2 to test cancellation and rollback
db.prepare("INSERT INTO equipment (id, inventory_number, designation, logistic_state) VALUES ('eq-1', 'INV-001', 'PC Desk', 'InService')").run();
db.prepare("INSERT INTO equipment_assignments (id, equipment_id, document_id, effective_from) VALUES ('as-1', 'eq-1', 'doc-2', '2026-01-01')").run();
db.prepare("INSERT INTO equipment_components (id, equipment_id, designation, status, c12_document_id) VALUES ('comp-1', 'eq-1', 'Screen', 'Distributed', 'doc-2')").run();
db.prepare("INSERT INTO consumables (id, code, designation, stock_quantity) VALUES ('cons-1', 'TON-01', 'Toner', 9)").run();
db.prepare("INSERT INTO accounting_document_lines (id, document_id, equipment_id, component_id) VALUES ('line-1', 'doc-2', 'eq-1', 'comp-1')").run();
db.prepare("INSERT INTO accounting_document_lines (id, document_id, consumable_id, quantity_delivered) VALUES ('line-2', 'doc-2', NULL, 2)").run();
db.prepare("INSERT INTO consumable_movements (id, document_id, consumable_id, quantity) VALUES ('cm-1', 'doc-2', 'cons-1', -2)").run();

// Cancel doc-2
const doc2Number = `C12 02/${currentYear}`;
db.transaction(() => {
  // Revert equipment
  db.prepare("UPDATE equipment_assignments SET effective_to = CURRENT_TIMESTAMP WHERE document_id = 'doc-2'").run();
  db.prepare("UPDATE equipment SET logistic_state = 'InStock' WHERE id = 'eq-1'").run();
  db.prepare("UPDATE equipment_components SET status = 'InStock', c12_document_id = NULL WHERE c12_document_id = 'doc-2'").run();
  db.prepare("UPDATE consumables SET stock_quantity = stock_quantity + 2 WHERE id = 'cons-1'").run();
  db.prepare("DELETE FROM consumable_movements WHERE document_id = 'doc-2'").run();

  // Free number
  db.prepare(`
    UPDATE accounting_documents
    SET cancelled_original_number = number,
        number = number || '_ANNULE_' || substr(id, -6),
        status = 'Cancelled',
        updated_at = CURRENT_TIMESTAMP
    WHERE id = 'doc-2'
  `).run();
})();

// Verify doc-2 status and freed number
const doc2 = db.prepare("SELECT * FROM accounting_documents WHERE id = 'doc-2'").get();
assert.equal(doc2.status, 'Cancelled');
assert.equal(doc2.cancelled_original_number, doc2Number);
assert.ok(doc2.number.includes('_ANNULE_'));
console.log('✓ Cancelled document archived original number and freed unique constraint');

// Verify rollback of equipment, assignment, component and consumables
assert.equal(db.prepare("SELECT logistic_state FROM equipment WHERE id = 'eq-1'").get().logistic_state, 'InStock');
assert.ok(db.prepare("SELECT effective_to FROM equipment_assignments WHERE id = 'as-1'").get().effective_to !== null);
assert.equal(db.prepare("SELECT status FROM equipment_components WHERE id = 'comp-1'").get().status, 'InStock');
assert.equal(db.prepare("SELECT stock_quantity FROM consumables WHERE id = 'cons-1'").get().stock_quantity, 11);
assert.equal(db.prepare("SELECT COUNT(*) n FROM consumable_movements WHERE document_id = 'doc-2'").get().n, 0);
console.log('✓ Rollback of equipment, assignment, component and consumables stock succeeded');

// Test 3: nextAnnualDocumentNumber should now reuse the cancelled number C12 02!
const reusedCandidate = nextAnnualDocumentNumber(db, 'C12', currentYear);
assert.equal(reusedCandidate, doc2Number, `Expected cancelled number ${doc2Number} to be reused, got ${reusedCandidate}`);
console.log(`✓ Cancelled number ${doc2Number} is automatically offered for reuse`);

// Test 4: Creating a new document with the reused number succeeds without UNIQUE constraint violation
db.prepare(`
  INSERT INTO accounting_documents (id, type, number, status)
  VALUES ('doc-4', 'C12', ?, 'Executed')
`).run(reusedCandidate);

const doc4 = db.prepare("SELECT * FROM accounting_documents WHERE id = 'doc-4'").get();
assert.equal(doc4.number, doc2Number);
console.log('✓ Successfully created new C12 using the exact freed number');

// Test 5: Next number after reuse is now C12 04
const fourthNum = nextAnnualDocumentNumber(db, 'C12', currentYear);
assert.equal(fourthNum, `C12 04/${currentYear}`, `Expected C12 04/${currentYear}, got ${fourthNum}`);
console.log('✓ Subsequent sequence correctly continues to C12 04');

// Test 6: Permanent deletion (حذف تام) of cancelled document
const cancelledDoc = db.prepare("SELECT * FROM accounting_documents WHERE id = 'doc-2'").get();
assert.equal(cancelledDoc.status, 'Cancelled');

// Perform permanent deletion
db.prepare('DELETE FROM accounting_document_lines WHERE document_id = ?').run('doc-2');
db.prepare('DELETE FROM accounting_documents WHERE id = ?').run('doc-2');

assert.equal(db.prepare("SELECT * FROM accounting_documents WHERE id = 'doc-2'").get(), undefined);
console.log('✓ Successfully permanently deleted the cancelled document (حذف تام)');

console.log('ALL TESTS PASSED SUCCESSFULLY! 🎉');
