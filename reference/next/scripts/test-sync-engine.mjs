// Tests the SQLite <-> remote synchronisation engine against an in-memory fake of SQL Server
// that has the same semantics as mssql-adapter.js (text values, soft deletes, modification
// time, transactions). Run: npm run test:sync
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { pkKey, rowHash, runSync } from '../src/lib/sync/engine.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gemi-sync-test-'));
let clock = Date.parse('2026-01-01T00:00:00Z');
const tick = (ms = 1000) => { clock += ms; return clock; };

function makeLocal(name) {
  const db = new Database(path.join(tmp, `${name}.db`));
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE units (id TEXT PRIMARY KEY, name TEXT NOT NULL, updated_at DATETIME);
    CREATE TABLE equipment (
      id TEXT PRIMARY KEY, label TEXT, qty INTEGER, price REAL,
      unit_id TEXT REFERENCES units(id), updated_at DATETIME
    );
    CREATE TABLE settings (key TEXT, scope TEXT, value TEXT, PRIMARY KEY (key, scope));
    CREATE TABLE app_secrets (name TEXT PRIMARY KEY, value TEXT);
  `);
  return db;
}

// Fake SQL Server: Map<table, Map<key, {values, time, deleted}>>, copy-on-begin transactions.
function makeRemote() {
  let committed = new Map();
  let working = null;
  const hooks = {};
  const tableOf = (name) => { if (!working.has(name)) working.set(name, new Map()); return working.get(name); };
  const clone = (store) => new Map([...store].map(([t, rows]) => [t, new Map([...rows].map(([k, v]) => [k, { ...v, values: [...v.values] }]))]));
  return {
    hooks,
    dump: (table) => committed.get(table) || new Map(),
    // Simulates an edit made directly in SQL Server by another tool.
    externalEdit(table, key, values) { committed.get(table).set(key, { values, time: tick(), deleted: false }); },
    externalDelete(table, key) { const row = committed.get(table).get(key); row.deleted = true; row.time = tick(); },
    async begin() { working = clone(committed); },
    async lock() {},
    async ensureTable(table) { tableOf(table.name); },
    async readTable(table) {
      if (hooks.onRead) hooks.onRead(table);
      const rows = new Map(); const deletedTimes = new Map();
      for (const [key, row] of tableOf(table.name)) {
        if (row.deleted) deletedTimes.set(key, row.time);
        else rows.set(key, { values: row.values, hash: rowHash(row.values), time: row.time });
      }
      return { rows, deletedTimes };
    },
    async upsert(table, key, values, time) { tableOf(table.name).set(key, { values: [...values], time, deleted: false }); },
    async markDeleted(table, key, time) {
      const row = tableOf(table.name).get(key);
      if (row) { row.deleted = true; row.time = time; }
    },
    async commit() { committed = working; working = null; },
    async rollback() { working = null; },
  };
}

const realNow = Date.now;
Date.now = () => clock;
const sync = (db, remote, direction) => runSync({ db, adapter: remote, direction });
const remoteRow = (remote, table, id) => remote.dump(table).get(pkKey([id]));
// SQLite's strftime('now') ignores the fake clock, so set change times explicitly.
const touch = (db, table, key) => db.prepare('INSERT OR REPLACE INTO sync_row_times VALUES (?, ?, ?)')
  .run(table, key, new Date(tick()).toISOString());

try {
  // 1. PUSH: remote becomes a mirror of SQLite; a second run changes nothing.
  const a = makeLocal('a');
  a.exec(`
    INSERT INTO units VALUES ('u1', 'Magasin', NULL);
    INSERT INTO equipment VALUES ('e1', 'PC « Dell » l''unité', 2, 12.5, 'u1', NULL), ('e2', NULL, 1, NULL, 'u1', NULL);
    INSERT INTO settings VALUES ('lang', 'global', 'fr');
    INSERT INTO app_secrets VALUES ('k', 'secret');
  `);
  const remote = makeRemote();
  let s = await sync(a, remote, 'push');
  assert.equal(s.pushed, 4);
  assert.deepEqual(remoteRow(remote, 'equipment', 'e1').values, ['e1', 'PC « Dell » l\'unité', '2', '12.5', 'u1', null]);
  assert.ok(remote.dump('settings').has(pkKey(['lang', 'global'])), 'composite primary key');
  assert.equal(remote.dump('app_secrets').size, 0, 'secrets are never synchronised');
  s = await sync(a, remote, 'push');
  assert.equal(s.pushed + s.pulled, 0, 'second push is a no-op');

  // 2. PULL into an empty workstation: types restored by SQLite affinity.
  const b = makeLocal('b');
  s = await sync(b, remote, 'pull');
  assert.equal(s.pulled, 4);
  const e1 = b.prepare("SELECT * FROM equipment WHERE id = 'e1'").get();
  assert.equal(e1.qty, 2); assert.equal(typeof e1.qty, 'number'); assert.equal(e1.price, 12.5);
  assert.equal(b.prepare("SELECT label FROM equipment WHERE id = 'e2'").get().label, null, 'NULL preserved');
  s = await sync(b, remote, 'pull');
  assert.equal(s.pulled, 0, 'second pull is a no-op');

  // 3. BOTH: independent changes on each side all propagate (insert, update, delete).
  await sync(a, remote, 'both'); // establishes the shared baseline
  a.prepare("UPDATE equipment SET qty = 5 WHERE id = 'e1'").run(); touch(a, 'equipment', pkKey(['e1']));
  a.prepare("INSERT INTO equipment VALUES ('e3', 'Local new', 1, NULL, 'u1', NULL)").run(); touch(a, 'equipment', pkKey(['e3']));
  remote.externalEdit('equipment', pkKey(['e2']), ['e2', 'Edited on server', '9', null, 'u1', null]);
  remote.externalEdit('units', pkKey(['u2']), ['u2', 'Remote unit', null]);
  remote.externalDelete('settings', pkKey(['lang', 'global']));
  s = await sync(a, remote, 'both');
  assert.equal(remoteRow(remote, 'equipment', 'e1').values[2], '5', 'local update pushed');
  assert.ok(remoteRow(remote, 'equipment', 'e3'), 'local insert pushed');
  assert.equal(a.prepare("SELECT label FROM equipment WHERE id = 'e2'").get().label, 'Edited on server', 'remote update pulled');
  assert.ok(a.prepare("SELECT 1 FROM units WHERE id = 'u2'").get(), 'remote insert pulled');
  assert.equal(a.prepare('SELECT COUNT(*) c FROM settings').get().c, 0, 'remote delete pulled');
  assert.equal(s.conflicts.length, 0);
  a.prepare("DELETE FROM equipment WHERE id = 'e3'").run(); touch(a, 'equipment', pkKey(['e3']));
  await sync(a, remote, 'both');
  assert.equal(remoteRow(remote, 'equipment', 'e3').deleted, true, 'local delete pushed as soft delete');
  s = await sync(a, remote, 'both');
  assert.equal(s.pushed + s.pulled + s.conflicts.length, 0, 'stable after convergence');

  // 4. CONFLICT: same row on both sides -> most recent wins.
  a.prepare("UPDATE equipment SET label = 'local edit' WHERE id = 'e1'").run(); touch(a, 'equipment', pkKey(['e1']));
  remote.externalEdit('equipment', pkKey(['e1']), ['e1', 'server edit (newer)', '5', '12.5', 'u1', null]);
  s = await sync(a, remote, 'both');
  assert.equal(s.conflicts.length, 1); assert.equal(s.conflicts[0].winner, 'remote');
  assert.equal(a.prepare("SELECT label FROM equipment WHERE id = 'e1'").get().label, 'server edit (newer)');
  remote.externalEdit('equipment', pkKey(['e1']), ['e1', 'server edit (older)', '5', '12.5', 'u1', null]);
  a.prepare("UPDATE equipment SET label = 'local edit (newer)' WHERE id = 'e1'").run(); touch(a, 'equipment', pkKey(['e1']));
  s = await sync(a, remote, 'both');
  assert.equal(s.conflicts[0].winner, 'local');
  assert.equal(remoteRow(remote, 'equipment', 'e1').values[1], 'local edit (newer)');

  // 5. Broken reference on pull: the local transaction is rolled back entirely.
  remote.externalEdit('equipment', pkKey(['e9']), ['e9', 'orphan', '1', null, 'missing-unit', null]);
  remote.externalEdit('units', pkKey(['u3']), ['u3', 'ok unit', null]);
  await assert.rejects(sync(a, remote, 'both'), /référence\(s\) cassée\(s\)/);
  assert.equal(a.prepare("SELECT COUNT(*) c FROM units WHERE id = 'u3'").get().c, 0, 'nothing half-applied');
  remote.externalDelete('equipment', pkKey(['e9']));
  await sync(a, remote, 'both');
  assert.ok(a.prepare("SELECT 1 FROM units WHERE id = 'u3'").get(), 'recovers on next run');

  // 6. A user edits a row while the server is being read: that row is deferred, not overwritten.
  remote.externalEdit('equipment', pkKey(['e2']), ['e2', 'server value', '9', null, 'u1', null]);
  // 'units' is read after 'equipment' (alphabetical order): equipment was already read locally.
  remote.hooks.onRead = (table) => {
    if (table.name === 'units') {
      a.prepare("UPDATE equipment SET label = 'typed by user meanwhile' WHERE id = 'e2'").run();
      remote.hooks.onRead = null;
    }
  };
  s = await sync(a, remote, 'both');
  assert.equal(s.deferred.length, 1);
  assert.equal(a.prepare("SELECT label FROM equipment WHERE id = 'e2'").get().label, 'typed by user meanwhile');
  touch(a, 'equipment', pkKey(['e2']));
  s = await sync(a, remote, 'both');
  assert.equal(remoteRow(remote, 'equipment', 'e2').values[1], 'typed by user meanwhile', 'deferred row synced next time');

  // 7. Change-time triggers record local edits with the same key format as the engine.
  const key = a.prepare("SELECT pk FROM sync_row_times WHERE table_name = 'settings'").all();
  a.prepare("INSERT INTO settings VALUES ('x', 'y', '1')").run();
  assert.ok(a.prepare("SELECT 1 FROM sync_row_times WHERE table_name = 'settings' AND pk = ?").get(pkKey(['x', 'y'])), `trigger key format (${key.length})`);

  // 8. Regression: application UPSERTs and INSERT OR IGNORE must keep working once the
  //    change-time triggers are installed (SQLite overrides "OR REPLACE" inside triggers).
  const upsertSetting = a.prepare(`
    INSERT INTO settings (key, scope, value) VALUES ('lock', 'u1', ?)
    ON CONFLICT(key, scope) DO UPDATE SET value = excluded.value`);
  upsertSetting.run('1'); upsertSetting.run('2'); upsertSetting.run('3');
  a.prepare("INSERT OR IGNORE INTO settings VALUES ('lock', 'u1', 'ignored')").run();
  a.prepare("INSERT OR REPLACE INTO settings VALUES ('lock', 'u1', '4')").run();
  assert.equal(a.prepare("SELECT value FROM settings WHERE key = 'lock'").get().value, '4');

  a.close(); b.close();
  console.log('Sync engine: all scenarios passed');
} finally {
  Date.now = realNow;
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* databases still open after a failure */ }
}
