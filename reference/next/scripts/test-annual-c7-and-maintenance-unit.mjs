import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { isAnnualDocumentType, nextAnnualDocumentNumber } from '../src/lib/document-number.js';
import { preferredInternalMaintenanceUnit } from '../src/lib/maintenance-unit.js';

const database = new Database(':memory:');
database.exec(`
  CREATE TABLE accounting_documents (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    number TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'Approved',
    cancelled_original_number TEXT,
    updated_at TEXT
  );
`);
database.prepare('INSERT INTO accounting_documents (id, type, number, status) VALUES (?, ?, ?, ?)')
  .run('one', 'C7', 'C7 01/2026', 'Approved');
database.prepare('INSERT INTO accounting_documents (id, type, number, status) VALUES (?, ?, ?, ?)')
  .run('old', 'C7', '070123', 'Approved');

assert.equal(isAnnualDocumentType('C7'), true);
assert.equal(nextAnnualDocumentNumber(database, 'C7', 2026), 'C7 02/2026');
assert.equal(nextAnnualDocumentNumber(database, 'C7', 2027), 'C7 01/2027');

const units = [
  { id: 'maintenance', code: 'BGM', name_fr: 'Bureau gestion et maintenance', is_active: 1 },
  { id: 'division', code: 'DIV.INFO', name_fr: 'Division informatique et documentation', is_accounting_entity: 1, parent_id: 'direction', is_active: 1 },
];
assert.equal(preferredInternalMaintenanceUnit(units)?.id, 'division');

database.close();
console.log('Annual C7 numbering and maintenance unit selection: passed');

