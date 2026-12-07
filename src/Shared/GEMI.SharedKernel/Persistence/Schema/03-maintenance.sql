-- Repris tel quel de reference/next/src/lib/db.js (db.exec, ligne 663).
-- Idempotent (IF NOT EXISTS) : exécuté à chaque démarrage, comme lib/db.js.

CREATE TABLE IF NOT EXISTS maintenance_cases (
  id TEXT PRIMARY KEY,
  equipment_id TEXT NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'Internal',
  deposit_number TEXT NOT NULL,
  deposited_at TEXT NOT NULL,
  depositor_name TEXT,
  holder_personnel_id TEXT REFERENCES personnel(id) ON DELETE SET NULL,
  holder_unit_id TEXT REFERENCES organizational_units(id) ON DELETE SET NULL,
  holder_position TEXT,
  maintenance_unit_id TEXT REFERENCES organizational_units(id) ON DELETE SET NULL,
  fault_description TEXT NOT NULL,
  accessories TEXT,
  previous_logistic_state TEXT,
  previous_technical_state TEXT,
  previous_location_id TEXT,
  internal_diagnosis TEXT,
  internal_work TEXT,
  internal_technician TEXT,
  external_reason TEXT,
  external_service TEXT,
  external_sent_at TEXT,
  c7_document_id TEXT REFERENCES accounting_documents(id) ON DELETE SET NULL,
  external_return_at TEXT,
  external_work TEXT,
  external_cost REAL,
  irreparable_report TEXT,
  reintegration_document_id TEXT REFERENCES accounting_documents(id) ON DELETE SET NULL,
  pickup_number TEXT,
  pickup_at TEXT,
  intervention_summary TEXT,
  closed_at TEXT,
  created_by TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS maintenance_case_events (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES maintenance_cases(id) ON DELETE CASCADE,
  equipment_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  details TEXT,
  document_id TEXT,
  actor_user_id TEXT,
  occurred_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_maintenance_cases_equipment ON maintenance_cases(equipment_id, status);
CREATE INDEX IF NOT EXISTS idx_maintenance_cases_status ON maintenance_cases(status, created_at);
CREATE INDEX IF NOT EXISTS idx_maintenance_case_events_case ON maintenance_case_events(case_id, occurred_at);
