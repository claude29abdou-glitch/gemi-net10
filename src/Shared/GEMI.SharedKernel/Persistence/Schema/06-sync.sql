-- Repris tel quel de reference/next/src/lib/sync/config.js (db.exec, ligne 12).
-- Tables de la synchronisation SQL Server (étape 5A du plan).

CREATE TABLE IF NOT EXISTS sync_config (
  singleton_key INTEGER PRIMARY KEY CHECK (singleton_key = 1),
  enabled INTEGER NOT NULL DEFAULT 0,
  server TEXT NOT NULL DEFAULT '',
  port INTEGER NOT NULL DEFAULT 1433,
  instance_name TEXT NOT NULL DEFAULT '',
  database_name TEXT NOT NULL DEFAULT '',
  schema_name TEXT NOT NULL DEFAULT 'dbo',
  username TEXT NOT NULL DEFAULT '',
  password_enc TEXT NOT NULL DEFAULT '',
  encrypt INTEGER NOT NULL DEFAULT 1,
  trust_server_certificate INTEGER NOT NULL DEFAULT 1,
  direction TEXT NOT NULL DEFAULT 'push',
  last_sync_at TEXT,
  last_status TEXT,
  last_message TEXT,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sync_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  direction TEXT NOT NULL,
  status TEXT NOT NULL,
  summary_json TEXT,
  error TEXT,
  user_id TEXT
);
