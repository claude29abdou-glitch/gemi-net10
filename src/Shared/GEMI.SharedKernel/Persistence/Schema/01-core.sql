-- Repris tel quel de reference/next/src/lib/db.js (db.exec, ligne 34).
-- Idempotent (IF NOT EXISTS) : exécuté à chaque démarrage, comme lib/db.js.

-- Organization & Institution Profile
CREATE TABLE IF NOT EXISTS organization_profile (
  id TEXT PRIMARY KEY,
  singleton_key INTEGER NOT NULL UNIQUE DEFAULT 1,
  institution_name TEXT NOT NULL,
  institution_name_fr TEXT,
  institution_name_ar TEXT,
  institution_acronym_fr TEXT NOT NULL DEFAULT 'E.S.G',
  unit_name TEXT NOT NULL,
  unit_name_fr TEXT,
  unit_name_ar TEXT,
  managing_service TEXT NOT NULL,
  managing_service_fr TEXT,
  managing_service_ar TEXT,
  language_code TEXT NOT NULL DEFAULT 'fr',
  backup_directory TEXT NOT NULL DEFAULT '',
  configured_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Users and Security
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL DEFAULT '',
  must_change_password INTEGER NOT NULL DEFAULT 0,
  role TEXT NOT NULL DEFAULT 'VIEWER',
  is_active INTEGER NOT NULL DEFAULT 1,
  last_login_at DATETIME,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS app_secrets (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Military Ranks (الرتب العسكرية)
CREATE TABLE IF NOT EXISTS ranks (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  label_ar TEXT NOT NULL,
  label_fr TEXT,
  category TEXT DEFAULT 'OFFICER',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Organizational Units (الوحدات والمصالح)
CREATE TABLE IF NOT EXISTS organizational_units (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  is_accounting_entity INTEGER NOT NULL DEFAULT 1,
  parent_id TEXT REFERENCES organizational_units(id) ON DELETE SET NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Warehouses / Stores (المخازن والمستودعات)
CREATE TABLE IF NOT EXISTS warehouses (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  name_ar TEXT,
  name_fr TEXT,
  organizational_unit_id TEXT NOT NULL REFERENCES organizational_units(id) ON DELETE CASCADE,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Storage Locations (أماكن التخزين والمكاتب)
CREATE TABLE IF NOT EXISTS storage_locations (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  name_ar TEXT,
  name_fr TEXT,
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Equipment Categories (أصناف العتاد)
CREATE TABLE IF NOT EXISTS equipment_categories (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  name_ar TEXT,
  name_fr TEXT,
  family_key TEXT,
  family_ar TEXT,
  family_fr TEXT,
  family_icon TEXT,
  requires_inventory_number INTEGER NOT NULL DEFAULT 1,
  requires_serial_number INTEGER NOT NULL DEFAULT 1,
  metadata_schema TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Administrative positions are distinct from job posts.  A position is the
-- person's current administrative situation; a post is the occupied job.
CREATE TABLE IF NOT EXISTS positions (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  label_fr TEXT NOT NULL,
  label_ar TEXT,
  description TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS job_posts (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  label_fr TEXT NOT NULL,
  label_ar TEXT,
  description TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS personnel (
  id TEXT PRIMARY KEY,
  matricule TEXT NOT NULL UNIQUE,
  last_name TEXT NOT NULL,
  first_name TEXT NOT NULL,
  full_name_ar TEXT,
  rank_title TEXT,
  organizational_unit_id TEXT REFERENCES organizational_units(id) ON DELETE SET NULL,
  position_id TEXT REFERENCES positions(id) ON DELETE SET NULL,
  job_post_id TEXT REFERENCES job_posts(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  assignment_date TEXT,
  observations TEXT,
  archived_at DATETIME,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS personnel_assignment_history (
  id TEXT PRIMARY KEY,
  personnel_id TEXT NOT NULL REFERENCES personnel(id) ON DELETE CASCADE,
  organizational_unit_id TEXT REFERENCES organizational_units(id) ON DELETE SET NULL,
  position_id TEXT REFERENCES positions(id) ON DELETE SET NULL,
  job_post_id TEXT REFERENCES job_posts(id) ON DELETE SET NULL,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  change_reason TEXT,
  snapshot_json TEXT NOT NULL DEFAULT '{}',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS equipment_assignments (
  id TEXT PRIMARY KEY,
  equipment_id TEXT NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  personnel_id TEXT REFERENCES personnel(id) ON DELETE SET NULL,
  organizational_unit_id TEXT REFERENCES organizational_units(id) ON DELETE SET NULL,
  document_id TEXT REFERENCES accounting_documents(id) ON DELETE SET NULL,
  assignment_type TEXT NOT NULL DEFAULT 'ASSIGNMENT',
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  snapshot_json TEXT NOT NULL DEFAULT '{}',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Unified, extensible administrative reference values (brands, suppliers,
-- technical states, movement reasons, units of measure, etc.).
CREATE TABLE IF NOT EXISTS reference_values (
  id TEXT PRIMARY KEY,
  reference_type TEXT NOT NULL,
  code TEXT NOT NULL,
  label_fr TEXT NOT NULL,
  label_ar TEXT,
  description TEXT,
  parent_id TEXT REFERENCES reference_values(id) ON DELETE SET NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(reference_type, code)
);

-- Equipment / Assets (العتاد والتجهيزات الإعلامية)
CREATE TABLE IF NOT EXISTS equipment (
  id TEXT PRIMARY KEY,
  inventory_number TEXT NOT NULL UNIQUE,
  designation TEXT NOT NULL,
  category_id TEXT NOT NULL REFERENCES equipment_categories(id),
  brand TEXT,
  model TEXT,
  serial_number TEXT,
  accounting_unit_id TEXT NOT NULL REFERENCES organizational_units(id),
  custodian_unit_id TEXT NOT NULL REFERENCES organizational_units(id),
  location_id TEXT NOT NULL REFERENCES storage_locations(id),
  technical_state TEXT NOT NULL DEFAULT 'Functional',
  accounting_state TEXT NOT NULL DEFAULT 'Registered',
  logistic_state TEXT NOT NULL DEFAULT 'InStock',
  acquisition_date TEXT,
  notes TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Administrative changes of the unit managing an existing asset.
CREATE TABLE IF NOT EXISTS equipment_management_history (
  id TEXT PRIMARY KEY,
  equipment_id TEXT NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  old_unit_id TEXT REFERENCES organizational_units(id) ON DELETE SET NULL,
  new_unit_id TEXT REFERENCES organizational_units(id) ON DELETE SET NULL,
  old_unit_name TEXT NOT NULL,
  new_unit_name TEXT NOT NULL,
  warehouse_id TEXT REFERENCES warehouses(id) ON DELETE SET NULL,
  actor_user_id TEXT,
  changed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Individually traceable parts and peripherals belonging to one inventoried
-- asset (screen, system unit, storage drive, keyboard, mouse, etc.).
CREATE TABLE IF NOT EXISTS equipment_components (
  id TEXT PRIMARY KEY,
  equipment_id TEXT NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  component_type TEXT NOT NULL DEFAULT 'OTHER',
  designation TEXT NOT NULL,
  brand TEXT,
  model TEXT,
  serial_number TEXT,
  notes TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  installed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  removed_at DATETIME,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Consumable Categories (أصناف المواد المستهلكة)
CREATE TABLE IF NOT EXISTS consumable_categories (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name_ar TEXT NOT NULL,
  name_fr TEXT,
  family_key TEXT,
  family_ar TEXT,
  family_fr TEXT,
  family_icon TEXT,
  description TEXT,
  metadata_schema TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Consumable articles are quantity-managed and are never assigned an
-- inventory number. Their acquisitions and distributions remain traceable.
CREATE TABLE IF NOT EXISTS consumables (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  designation TEXT NOT NULL,
  category TEXT,
  category_id TEXT REFERENCES consumable_categories(id) ON DELETE SET NULL,
  warehouse_id TEXT REFERENCES warehouses(id),
  unit_of_measure TEXT NOT NULL DEFAULT 'Unité',
  stock_quantity REAL NOT NULL DEFAULT 0,
  minimum_stock REAL NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS consumable_receipts (
  id TEXT PRIMARY KEY,
  consumable_id TEXT NOT NULL REFERENCES consumables(id),
  purchase_order_number TEXT NOT NULL,
  supplier_name TEXT,
  invoice_number TEXT,
  receipt_date TEXT NOT NULL,
  quantity REAL NOT NULL,
  unit_price REAL NOT NULL DEFAULT 0,
  vat_rate REAL NOT NULL DEFAULT 0,
  discount_rate REAL NOT NULL DEFAULT 0,
  total_excluding_tax REAL NOT NULL DEFAULT 0,
  total_including_tax REAL NOT NULL DEFAULT 0,
  notes TEXT,
  actor_user_id TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS consumable_movements (
  id TEXT PRIMARY KEY,
  consumable_id TEXT NOT NULL REFERENCES consumables(id),
  document_id TEXT REFERENCES accounting_documents(id) ON DELETE SET NULL,
  movement_type TEXT NOT NULL,
  quantity REAL NOT NULL,
  personnel_id TEXT REFERENCES personnel(id) ON DELETE SET NULL,
  organizational_unit_id TEXT REFERENCES organizational_units(id) ON DELETE SET NULL,
  reference_number TEXT,
  occurred_at TEXT NOT NULL,
  notes TEXT,
  actor_user_id TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Accounting Documents (السندات المحاسبية C11, C12, C7, etc.)
CREATE TABLE IF NOT EXISTS accounting_documents (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  number TEXT NOT NULL UNIQUE,
  title TEXT,
  issued_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  status TEXT NOT NULL DEFAULT 'Draft',
  source_unit_id TEXT REFERENCES organizational_units(id),
  target_unit_id TEXT REFERENCES organizational_units(id),
  remitting_accountant_id TEXT,
  remitting_validated_at DATETIME,
  receiving_accountant_id TEXT,
  receiving_validated_at DATETIME,
  executed_at DATETIME,
  rule_version TEXT,
  movement_order_number TEXT,
  movement_order_date TEXT,
  equipment_plan_year TEXT,
  exit_voucher_number TEXT,
  exit_voucher_date TEXT,
  is_out_of_plan INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Immutable payload used to render historical official documents even when
-- organization or reference data changes later.
CREATE TABLE IF NOT EXISTS accounting_document_snapshots (
  document_id TEXT PRIMARY KEY REFERENCES accounting_documents(id) ON DELETE CASCADE,
  payload_json TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Immutable official-document rows.  C12 needs quantities and accounting
-- columns that are not properties of the equipment master record itself.
CREATE TABLE IF NOT EXISTS accounting_document_lines (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES accounting_documents(id) ON DELETE CASCADE,
  equipment_id TEXT REFERENCES equipment(id) ON DELETE SET NULL,
  consumable_id TEXT REFERENCES consumables(id) ON DELETE SET NULL,
  line_order INTEGER NOT NULL DEFAULT 1,
  article_code TEXT,
  nomenclature TEXT NOT NULL,
  material_details TEXT,
  registration_number TEXT,
  serial_number TEXT,
  quantity_requested REAL NOT NULL DEFAULT 1,
  quantity_delivered REAL NOT NULL DEFAULT 1,
  quantity_remaining REAL NOT NULL DEFAULT 0,
  unit_price REAL,
  quantity_after REAL,
  resulting_technical_state TEXT,
  audit_note TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Accounting Movements (حركات المحاسبة المادية)
CREATE TABLE IF NOT EXISTS accounting_movements (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES accounting_documents(id) ON DELETE CASCADE,
  document_number TEXT NOT NULL,
  document_type TEXT NOT NULL,
  equipment_id TEXT NOT NULL REFERENCES equipment(id),
  movement_type TEXT NOT NULL,
  scope TEXT NOT NULL,
  impacts TEXT NOT NULL,
  occurred_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actor_user_id TEXT,
  idempotency_key TEXT,
  rule_version TEXT,
  before_state TEXT,
  after_state TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Journal C13 Entries (دفتر اليومية C13 للدخول والخروج الخارجي)
CREATE TABLE IF NOT EXISTS journal_c13 (
  id TEXT PRIMARY KEY,
  movement_id TEXT REFERENCES accounting_movements(id) ON DELETE CASCADE,
  document_number TEXT NOT NULL,
  recorded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  direction TEXT NOT NULL,
  equipment_id TEXT REFERENCES equipment(id),
  details TEXT
);

-- General Settings Key-Value (إعدادات عامة)
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  description TEXT,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Audit Log (سجل العمليات والرقابة)
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details TEXT,
  ip_address TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Maintenance Interventions (سجل بطاقات التدخل الفني والصيانة)
CREATE TABLE IF NOT EXISTS maintenance_interventions (
  id TEXT PRIMARY KEY,
  equipment_id TEXT NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  document_id TEXT REFERENCES accounting_documents(id) ON DELETE SET NULL,
  intervention_type TEXT NOT NULL DEFAULT 'Corrective',
  fault_description TEXT NOT NULL,
  diagnostic TEXT,
  work_performed TEXT,
  parts_replaced TEXT,
  technician_name TEXT,
  cost REAL DEFAULT 0,
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME,
  result_status TEXT NOT NULL DEFAULT 'Completed',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Indexes for Performance
CREATE INDEX IF NOT EXISTS idx_equipment_inventory_number ON equipment(inventory_number);
CREATE INDEX IF NOT EXISTS idx_equipment_category ON equipment(category_id);
CREATE INDEX IF NOT EXISTS idx_equipment_custodian ON equipment(custodian_unit_id);
CREATE INDEX IF NOT EXISTS idx_equipment_location ON equipment(location_id);
CREATE INDEX IF NOT EXISTS idx_equipment_management_history ON equipment_management_history(equipment_id, changed_at);
CREATE INDEX IF NOT EXISTS idx_equipment_components_equipment ON equipment_components(equipment_id, is_active, sort_order);
CREATE INDEX IF NOT EXISTS idx_equipment_components_serial ON equipment_components(serial_number);
CREATE INDEX IF NOT EXISTS idx_consumables_code ON consumables(code);
CREATE INDEX IF NOT EXISTS idx_consumable_receipts_article ON consumable_receipts(consumable_id, receipt_date);
CREATE INDEX IF NOT EXISTS idx_consumable_movements_article ON consumable_movements(consumable_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_consumable_movements_document ON consumable_movements(document_id);
CREATE INDEX IF NOT EXISTS idx_personnel_unit ON personnel(organizational_unit_id);
CREATE INDEX IF NOT EXISTS idx_personnel_position ON personnel(position_id);
CREATE INDEX IF NOT EXISTS idx_personnel_history_person ON personnel_assignment_history(personnel_id, effective_from);
CREATE INDEX IF NOT EXISTS idx_equipment_assignments_equipment ON equipment_assignments(equipment_id, effective_from);
CREATE INDEX IF NOT EXISTS idx_equipment_assignments_personnel ON equipment_assignments(personnel_id, effective_from);
CREATE INDEX IF NOT EXISTS idx_reference_values_type ON reference_values(reference_type, is_active, sort_order);
CREATE INDEX IF NOT EXISTS idx_documents_type ON accounting_documents(type);
CREATE INDEX IF NOT EXISTS idx_documents_status ON accounting_documents(status);
CREATE INDEX IF NOT EXISTS idx_document_lines_document ON accounting_document_lines(document_id, line_order);
CREATE INDEX IF NOT EXISTS idx_document_lines_equipment ON accounting_document_lines(equipment_id);
CREATE INDEX IF NOT EXISTS idx_movements_document ON accounting_movements(document_id);
CREATE INDEX IF NOT EXISTS idx_movements_equipment ON accounting_movements(equipment_id);
CREATE INDEX IF NOT EXISTS idx_maintenance_equipment ON maintenance_interventions(equipment_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);
