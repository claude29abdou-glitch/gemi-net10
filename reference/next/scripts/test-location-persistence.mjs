import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'logeci-locations-'));
process.env.DATABASE_PATH = path.join(directory, 'test.db');

try {
  const first = (await import('../src/lib/db.js?location-test-first')).default;
  const warehouse = first.prepare('SELECT id FROM warehouses ORDER BY id LIMIT 1').get();
  assert.ok(warehouse, 'default warehouse should exist');
  first.prepare('INSERT INTO storage_locations (id, code, name, warehouse_id) VALUES (?, ?, ?, ?)')
    .run('test-custom-location', 'TEST-LOCATION', 'Custom location', warehouse.id);
  first.prepare("UPDATE storage_locations SET name = 'Customized main' WHERE id = 'loc-main'").run();
  first.close();

  const restarted = (await import('../src/lib/db.js?location-test-restart')).default;
  assert.equal(
    restarted.prepare("SELECT name FROM storage_locations WHERE id = 'test-custom-location'").get()?.name,
    'Custom location',
    'user-created locations must survive startup',
  );
  assert.equal(
    restarted.prepare("SELECT name FROM storage_locations WHERE id = 'loc-main'").get()?.name,
    'Customized main',
    'user-edited default locations must survive startup',
  );
  restarted.close();
  console.log('Location persistence: passed');
} finally {
  // The app also writes other files next to the database (setup code, backups...)
  fs.rmSync(directory, { recursive: true, force: true });
}
