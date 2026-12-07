-- Repris tel quel de reference/next/src/lib/db.js (db.exec, ligne 590).
-- Idempotent (IF NOT EXISTS) : exécuté à chaque démarrage, comme lib/db.js.

CREATE TABLE IF NOT EXISTS acquisition_orders (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'equipment',
  reference_number TEXT NOT NULL,
  reference_date TEXT,
  plan_year TEXT,
  is_out_of_plan INTEGER NOT NULL DEFAULT 0,
  supplier_unit_id TEXT REFERENCES organizational_units(id) ON DELETE SET NULL,
  receiving_unit_id TEXT REFERENCES organizational_units(id) ON DELETE SET NULL,
  unit_snapshot_json TEXT NOT NULL DEFAULT '{}',
  linked_existing_stock INTEGER NOT NULL DEFAULT 0,
  supplier_name TEXT,
  invoice_number TEXT,
  vat_rate REAL NOT NULL DEFAULT 0,
  discount_rate REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Ordered',
  c11_document_id TEXT REFERENCES accounting_documents(id) ON DELETE SET NULL,
  exit_voucher_number TEXT,
  exit_voucher_date TEXT,
  received_at TEXT,
  notes TEXT,
  created_by TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS acquisition_order_lines (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES acquisition_orders(id) ON DELETE CASCADE,
  line_order INTEGER NOT NULL DEFAULT 1,
  designation TEXT NOT NULL,
  quantity REAL NOT NULL DEFAULT 0,
  quantity_received REAL NOT NULL DEFAULT 0,
  unit_price REAL NOT NULL DEFAULT 0,
  consumable_id TEXT REFERENCES consumables(id) ON DELETE SET NULL,
  source_receipt_id TEXT REFERENCES consumable_receipts(id) ON DELETE SET NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS acquisition_order_equipment (
  order_id TEXT NOT NULL REFERENCES acquisition_orders(id) ON DELETE CASCADE,
  equipment_id TEXT NOT NULL UNIQUE REFERENCES equipment(id) ON DELETE CASCADE,
  linked_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  received_at DATETIME,
  PRIMARY KEY (order_id, equipment_id)
);

CREATE INDEX IF NOT EXISTS idx_acquisition_orders_kind ON acquisition_orders(kind, status);
CREATE INDEX IF NOT EXISTS idx_acquisition_order_lines_order ON acquisition_order_lines(order_id, line_order);
CREATE INDEX IF NOT EXISTS idx_acquisition_order_equipment_order ON acquisition_order_equipment(order_id, received_at);

CREATE TABLE IF NOT EXISTS acquisition_attachments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES acquisition_orders(id) ON DELETE CASCADE,
  step TEXT NOT NULL DEFAULT 'general',
  file_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  file_size INTEGER NOT NULL DEFAULT 0,
  file_type TEXT,
  notes TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_acq_attachments_order ON acquisition_attachments(order_id, step);
