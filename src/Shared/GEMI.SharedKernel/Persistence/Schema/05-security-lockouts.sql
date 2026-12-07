-- Repris tel quel de reference/next/src/lib/db.js (db.exec, ligne 1060).
-- Idempotent (IF NOT EXISTS) : exécuté à chaque démarrage, comme lib/db.js.

CREATE TABLE IF NOT EXISTS security_lockouts (
  scope TEXT NOT NULL,
  user_id TEXT NOT NULL,
  failures INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (scope, user_id)
);
