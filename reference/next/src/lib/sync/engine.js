// Synchronisation engine between the local SQLite database (working copy) and a remote
// database reached through an adapter (SQL Server in production, an in-memory fake in tests).
//
// Directions:
//   push : SQLite -> remote. The remote becomes an exact mirror of the local database.
//   pull : remote -> SQLite. The local database becomes an exact copy of the remote.
//   both : three-way merge using the last synchronised state; when the same row changed on
//          both sides, the most recent change wins (ties: local wins) and a conflict is logged.
//
// Every value is exchanged as text (or NULL) so the round trip is lossless; SQLite column
// affinity turns numeric text back into numbers when pulling.

import crypto from 'node:crypto';

// Tables that hold local secrets or the synchronisation's own bookkeeping.
export const SYNC_EXCLUDED_TABLES = new Set([
  'app_secrets', 'security_lockouts', 'sync_config', 'sync_state', 'sync_row_times', 'sync_runs',
]);

export const SYNC_DIRECTIONS = ['push', 'pull', 'both'];

export function normalizeValue(value) {
  if (value === null || value === undefined) return null;
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return `base64:${Buffer.from(value).toString('base64')}`;
  if (typeof value === 'boolean') return value ? '1' : '0';
  return String(value);
}

export const pkKey = (values) => JSON.stringify(values);
export const rowHash = (values) => crypto.createHash('sha1').update(JSON.stringify(values)).digest('hex');

export function toMillis(value) {
  if (!value) return 0;
  if (value instanceof Date) return value.getTime();
  const text = String(value).trim();
  const iso = text.includes('T') ? text : text.replace(' ', 'T');
  const parsed = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  return Number.isNaN(parsed) ? 0 : parsed;
}

const quoteIdent = (name) => `"${String(name).replace(/"/g, '""')}"`;

// ---------------------------------------------------------------------------
// Local (SQLite) side
// ---------------------------------------------------------------------------

export function ensureLocalSyncTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sync_state (
      table_name TEXT NOT NULL,
      pk TEXT NOT NULL,
      row_hash TEXT NOT NULL,
      synced_at TEXT NOT NULL,
      PRIMARY KEY (table_name, pk)
    );
    CREATE TABLE IF NOT EXISTS sync_row_times (
      table_name TEXT NOT NULL,
      pk TEXT NOT NULL,
      changed_at TEXT NOT NULL,
      PRIMARY KEY (table_name, pk)
    );
  `);
}

export function getLocalTables(db) {
  const tables = [];
  const skipped = [];
  const names = db.prepare(`
    SELECT name FROM sqlite_master
    WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
    ORDER BY name
  `).all().map((row) => row.name).filter((name) => !SYNC_EXCLUDED_TABLES.has(name));

  for (const name of names) {
    const info = db.prepare(`PRAGMA table_info(${quoteIdent(name)})`).all();
    const pkColumns = info.filter((col) => col.pk > 0).sort((a, b) => a.pk - b.pk).map((col) => col.name);
    if (pkColumns.length === 0) { skipped.push(name); continue; }
    tables.push({
      name,
      columns: info.map((col) => col.name),
      pkColumns,
      blobColumns: new Set(info.filter((col) => /BLOB/i.test(col.type || '')).map((col) => col.name)),
    });
  }
  return { tables, skipped };
}

// Records the time of every local change so conflicts can be decided on recency.
// The body is DELETE + plain INSERT on purpose: inside a trigger SQLite replaces any
// "OR REPLACE" with the conflict policy of the outer statement, so an application UPSERT
// (INSERT ... ON CONFLICT DO UPDATE) would otherwise abort on the second change of a row.
const TRIGGER_VERSION = 'v2';

export function installLocalChangeTriggers(db, tables) {
  const existing = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE '__gemi_sync_%'").all().map((r) => r.name));
  for (const table of tables) {
    const t = quoteIdent(table.name);
    const literal = table.name.replace(/'/g, "''");
    const key = (alias) => `json_array(${table.pkColumns.map((c) => `CAST(${alias}.${quoteIdent(c)} AS TEXT)`).join(', ')})`;
    const now = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
    const body = (alias) => `
      DELETE FROM sync_row_times WHERE table_name = '${literal}' AND pk = ${key(alias)};
      INSERT INTO sync_row_times (table_name, pk, changed_at) VALUES ('${literal}', ${key(alias)}, ${now});`;
    const safe = table.name.replace(/[^A-Za-z0-9_]/g, '_');
    for (const [kind, event, alias] of [['ai', 'INSERT', 'NEW'], ['au', 'UPDATE', 'NEW'], ['ad', 'DELETE', 'OLD']]) {
      const name = `__gemi_sync_${TRIGGER_VERSION}_${kind}_${safe}`;
      if (existing.has(name)) continue;
      // Drop any older version of this trigger before creating the current one.
      for (const old of existing) {
        if (old.endsWith(`_${kind}_${safe}`) && old !== name) db.exec(`DROP TRIGGER IF EXISTS "${old}"`);
      }
      db.exec(`CREATE TRIGGER "${name}" AFTER ${event} ON ${t} BEGIN ${body(alias)} END;`);
    }
  }
}

function readLocalTable(db, table) {
  const times = new Map(
    db.prepare('SELECT pk, changed_at FROM sync_row_times WHERE table_name = ?').all(table.name)
      .map((row) => [row.pk, row.changed_at]),
  );
  const rows = new Map();
  for (const row of db.prepare(`SELECT * FROM ${quoteIdent(table.name)}`).all()) {
    const values = table.columns.map((col) => normalizeValue(row[col]));
    const key = pkKey(table.pkColumns.map((col) => normalizeValue(row[col])));
    rows.set(key, {
      values,
      hash: rowHash(values),
      time: toMillis(times.get(key) || row.updated_at || row.created_at),
    });
  }
  // Deleted rows only leave their change time behind.
  const deletedTimes = new Map();
  for (const [key, time] of times) if (!rows.has(key)) deletedTimes.set(key, toMillis(time));
  return { rows, deletedTimes };
}

function readSyncState(db, tableName) {
  return new Map(
    db.prepare('SELECT pk, row_hash FROM sync_state WHERE table_name = ?').all(tableName)
      .map((row) => [row.pk, row.row_hash]),
  );
}

// ---------------------------------------------------------------------------
// Planning (pure)
// ---------------------------------------------------------------------------

// Returns, for one table, the writes to apply on each side and the new sync state.
export function planTable({ direction, local, remote, state }) {
  const toRemote = [];  // { key, values|null, time, fromHash }
  const toLocal = [];   // { key, values|null, time, fromHash }
  const nextState = new Map(); // key -> hash | null (null = forget)
  const conflicts = [];
  const keys = new Set([...local.rows.keys(), ...remote.rows.keys(), ...state.keys()]);

  const sendToRemote = (key, l, time) => {
    toRemote.push({ key, values: l ? l.values : null, time });
    nextState.set(key, l ? l.hash : null);
  };
  const sendToLocal = (key, r, time) => {
    toLocal.push({ key, values: r ? r.values : null, time, fromHash: local.rows.get(key)?.hash ?? null });
    nextState.set(key, r ? r.hash : null);
  };

  for (const key of keys) {
    const l = local.rows.get(key) || null;
    const r = remote.rows.get(key) || null;
    const s = state.has(key) ? state.get(key) : undefined;

    if ((l && r && l.hash === r.hash) || (!l && !r)) {
      nextState.set(key, l ? l.hash : null);
      continue;
    }
    const localTime = l ? l.time : (local.deletedTimes.get(key) || 0);
    const remoteTime = r ? r.time : (remote.deletedTimes.get(key) || 0);

    if (direction === 'push') { sendToRemote(key, l, localTime || Date.now()); continue; }
    if (direction === 'pull') { sendToLocal(key, r, remoteTime || Date.now()); continue; }

    const localChanged = l ? l.hash !== s : s !== undefined;
    const remoteChanged = r ? r.hash !== s : s !== undefined;
    if (localChanged && !remoteChanged) sendToRemote(key, l, localTime || Date.now());
    else if (remoteChanged && !localChanged) sendToLocal(key, r, remoteTime || Date.now());
    else {
      const localWins = localTime >= remoteTime;
      conflicts.push({ key, winner: localWins ? 'local' : 'remote', localTime, remoteTime });
      if (localWins) sendToRemote(key, l, localTime || Date.now());
      else sendToLocal(key, r, remoteTime || Date.now());
    }
  }
  return { toRemote, toLocal, nextState, conflicts };
}

// ---------------------------------------------------------------------------
// Local application
// ---------------------------------------------------------------------------

function denormalize(table, column, value) {
  if (value !== null && table.blobColumns.has(column) && value.startsWith('base64:')) {
    return Buffer.from(value.slice(7), 'base64');
  }
  return value;
}

function applyLocal(db, plans, syncedAt) {
  const deferred = [];
  db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      const setTime = db.prepare(`
        INSERT INTO sync_row_times (table_name, pk, changed_at) VALUES (?, ?, ?)
        ON CONFLICT(table_name, pk) DO UPDATE SET changed_at = excluded.changed_at`);
      const setState = db.prepare('INSERT OR REPLACE INTO sync_state (table_name, pk, row_hash, synced_at) VALUES (?, ?, ?, ?)');
      const dropState = db.prepare('DELETE FROM sync_state WHERE table_name = ? AND pk = ?');

      for (const { table, plan } of plans) {
        const t = quoteIdent(table.name);
        const cols = table.columns.map(quoteIdent);
        const pkWhere = table.pkColumns.map((c) => `${quoteIdent(c)} = ?`).join(' AND ');
        const nonPk = table.columns.filter((c) => !table.pkColumns.includes(c));
        const upsert = db.prepare(`
          INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
          ON CONFLICT(${table.pkColumns.map(quoteIdent).join(', ')})
          ${nonPk.length ? `DO UPDATE SET ${nonPk.map((c) => `${quoteIdent(c)} = excluded.${quoteIdent(c)}`).join(', ')}` : 'DO NOTHING'}
        `);
        const remove = db.prepare(`DELETE FROM ${t} WHERE ${pkWhere}`);
        const current = db.prepare(`SELECT * FROM ${t} WHERE ${pkWhere}`);
        const skipped = new Set();

        for (const write of plan.toLocal) {
          const pkValues = JSON.parse(write.key);
          // Optimistic check: a user may have edited this row while the remote was being read.
          const now = current.get(...pkValues);
          const nowHash = now ? rowHash(table.columns.map((c) => normalizeValue(now[c]))) : null;
          if (nowHash !== write.fromHash) { skipped.add(write.key); deferred.push(`${table.name}:${write.key}`); continue; }

          if (write.values) upsert.run(...write.values.map((v, i) => denormalize(table, table.columns[i], v)));
          else remove.run(...pkValues);
          setTime.run(table.name, write.key, new Date(write.time).toISOString());
        }

        for (const [key, hash] of plan.nextState) {
          if (skipped.has(key)) continue;
          if (hash === null) dropState.run(table.name, key);
          else setState.run(table.name, key, hash, syncedAt);
        }
      }

      const violations = db.pragma('foreign_key_check');
      if (violations.length > 0) {
        const sample = violations.slice(0, 3).map((v) => `${v.table}→${v.parent}`).join(', ');
        throw new Error(`Synchronisation annulée : ${violations.length} référence(s) cassée(s) dans SQLite (${sample}).`);
      }
    })();
  } finally {
    db.pragma('foreign_keys = ON');
  }
  return deferred;
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

/**
 * @param {object} options
 * @param {import('better-sqlite3').Database} options.db
 * @param {object} options.adapter  remote adapter (see mssql-adapter.js)
 * @param {'push'|'pull'|'both'} options.direction
 * @param {(info: object) => Promise<void>} [options.beforeLocalWrite] e.g. take a backup
 */
export async function runSync({ db, adapter, direction, beforeLocalWrite }) {
  if (!SYNC_DIRECTIONS.includes(direction)) throw new Error(`Direction inconnue : ${direction}`);
  ensureLocalSyncTables(db);
  const { tables, skipped } = getLocalTables(db);
  installLocalChangeTriggers(db, tables);

  const syncedAt = new Date().toISOString();
  const summary = { direction, tables: tables.length, skippedTables: skipped, pushed: 0, pulled: 0, conflicts: [], deferred: [] };
  const plans = [];

  await adapter.begin();
  try {
    await adapter.lock();
    for (const table of tables) {
      await adapter.ensureTable(table);
      const remote = await adapter.readTable(table);
      const local = readLocalTable(db, table);
      const plan = planTable({ direction, local, remote, state: readSyncState(db, table.name) });
      plans.push({ table, plan });
      summary.conflicts.push(...plan.conflicts.map((c) => ({ table: table.name, ...c })));
    }

    const localWrites = plans.reduce((n, p) => n + p.plan.toLocal.length, 0);
    if (localWrites > 0 && beforeLocalWrite) await beforeLocalWrite({ localWrites });

    for (const { table, plan } of plans) {
      for (const write of plan.toRemote) {
        if (write.values) await adapter.upsert(table, write.key, write.values, write.time);
        else await adapter.markDeleted(table, write.key, write.time);
      }
      summary.pushed += plan.toRemote.length;
    }
    await adapter.commit();
  } catch (error) {
    await adapter.rollback().catch(() => {});
    throw error;
  }

  summary.deferred = applyLocal(db, plans, syncedAt);
  summary.pulled = plans.reduce((n, p) => n + p.plan.toLocal.length, 0) - summary.deferred.length;
  summary.syncedAt = syncedAt;
  return summary;
}
