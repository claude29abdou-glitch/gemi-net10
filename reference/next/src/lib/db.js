import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { freezeDocumentReferences } from './document-history.js';
import {
  CONSUMABLE_METADATA_TEMPLATES,
  EQUIPMENT_METADATA_TEMPLATES,
} from './metadata-fields.js';
import {
  COMPREHENSIVE_EQUIPMENT_CATEGORIES,
  COMPREHENSIVE_CONSUMABLE_CATEGORIES,
  EQUIPMENT_CATEGORY_MERGES,
  CONSUMABLE_CATEGORY_MERGES,
} from './comprehensive-categories.js';

export const DB_PATH = process.env.DATABASE_PATH || path.join(process.cwd(), 'gemi.db');
export const SETUP_CODE_PATH = path.join(path.dirname(DB_PATH), `${path.parse(DB_PATH).name}-setup-code.txt`);

// Ensure directory exists if custom path
const dbDir = path.dirname(DB_PATH);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
// Wait up to 5 s instead of failing at once when another process (daily backup, restore,
// maintenance script) briefly holds the database lock.
db.pragma('busy_timeout = 5000');

// Initialize schema
db.exec(`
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
`);

function ensureColumn(tableName, columnName, definition) {
  const columns = db.prepare(`PRAGMA table_info(${tableName})`).all();
  if (!columns.some((column) => column.name === columnName)) {
    try {
      db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
    } catch (error) {
      // Next.js may import this module concurrently in several build workers.
      // A peer can add the column between PRAGMA and ALTER TABLE.
      if (!String(error.message || '').includes('duplicate column name')) throw error;
    }
  }
}

// Non-destructive evolution of tables that already exist in installed bases.
ensureColumn('organizational_units', 'name_fr', 'TEXT');
ensureColumn('organizational_units', 'name_ar', 'TEXT');
ensureColumn('organizational_units', 'responsible_person_id', 'TEXT');
ensureColumn('organizational_units', 'observations', 'TEXT');
ensureColumn('organizational_units', 'archived_at', 'DATETIME');
ensureColumn('organization_profile', 'institution_name_fr', 'TEXT');
ensureColumn('organization_profile', 'institution_name_ar', 'TEXT');
ensureColumn('organization_profile', 'institution_acronym_fr', "TEXT NOT NULL DEFAULT 'E.S.G'");
ensureColumn('organization_profile', 'unit_name_fr', 'TEXT');
ensureColumn('organization_profile', 'unit_name_ar', 'TEXT');
ensureColumn('organization_profile', 'managing_service_fr', 'TEXT');
ensureColumn('organization_profile', 'managing_service_ar', 'TEXT');
ensureColumn('accounting_documents', 'personnel_id', 'TEXT');
ensureColumn('accounting_documents', 'position_id', 'TEXT');
ensureColumn('accounting_documents', 'movement_order_number', 'TEXT');
ensureColumn('accounting_documents', 'movement_order_date', 'TEXT');
ensureColumn('accounting_documents', 'equipment_plan_year', 'TEXT');
ensureColumn('accounting_documents', 'exit_voucher_number', 'TEXT');
ensureColumn('accounting_documents', 'exit_voucher_date', 'TEXT');
ensureColumn('accounting_documents', 'is_out_of_plan', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('accounting_documents', 'sent_at', 'DATETIME');
ensureColumn('accounting_documents', 'sent_by_user_id', 'TEXT');
ensureColumn('accounting_documents', 'cancelled_original_number', 'TEXT');
ensureColumn('accounting_document_lines', 'quantity_invoiced', 'REAL');
ensureColumn('accounting_document_lines', 'account_code', 'TEXT');
ensureColumn('accounting_document_lines', 'verification_note', 'TEXT');
ensureColumn('accounting_document_lines', 'storage_position', 'TEXT');
ensureColumn('accounting_document_lines', 'unit_or_service', 'TEXT');
ensureColumn('accounting_document_lines', 'resulting_technical_state', 'TEXT');
ensureColumn('accounting_document_lines', 'consumable_id', 'TEXT');
ensureColumn('accounting_document_lines', 'serial_number', 'TEXT');
ensureColumn('personnel', 'rank_id', 'TEXT REFERENCES ranks(id) ON DELETE SET NULL');
ensureColumn('personnel', 'is_unit_head', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('equipment_categories', 'metadata_schema', "TEXT NOT NULL DEFAULT '[]'");
ensureColumn('equipment_categories', 'name_ar', 'TEXT');
ensureColumn('equipment_categories', 'name_fr', 'TEXT');
ensureColumn('equipment_categories', 'family_key', 'TEXT');
ensureColumn('equipment_categories', 'family_ar', 'TEXT');
ensureColumn('equipment_categories', 'family_fr', 'TEXT');
ensureColumn('equipment_categories', 'family_icon', 'TEXT');
ensureColumn('equipment', 'metadata_json', "TEXT NOT NULL DEFAULT '{}'");
ensureColumn('equipment', 'parent_lot_number', 'TEXT');
ensureColumn('consumable_categories', 'metadata_schema', "TEXT NOT NULL DEFAULT '[]'");
ensureColumn('consumable_categories', 'name_ar', 'TEXT');
ensureColumn('consumable_categories', 'name_fr', 'TEXT');
ensureColumn('consumable_categories', 'family_key', 'TEXT');
ensureColumn('consumable_categories', 'family_ar', 'TEXT');
ensureColumn('consumable_categories', 'family_fr', 'TEXT');
ensureColumn('consumable_categories', 'family_icon', 'TEXT');
ensureColumn('consumables', 'metadata_json', "TEXT NOT NULL DEFAULT '{}'");
ensureColumn('equipment_components', 'category_id', 'TEXT REFERENCES equipment_categories(id) ON DELETE SET NULL');
ensureColumn('equipment_components', 'original_equipment_id', 'TEXT REFERENCES equipment(id) ON DELETE SET NULL');
ensureColumn('equipment_components', 'parent_lot_number', 'TEXT');
ensureColumn('equipment_components', 'status', "TEXT NOT NULL DEFAULT 'InLot'");
ensureColumn('equipment_components', 'source_notes', 'TEXT');
ensureColumn('equipment_components', 'detached_at', 'DATETIME');
ensureColumn('equipment_components', 'c12_document_id', 'TEXT REFERENCES accounting_documents(id) ON DELETE SET NULL');
ensureColumn('equipment_components', 'inventory_number', 'TEXT');
// Simple accessories (cables) are counted, not serial-tracked: one component line, N items.
ensureColumn('equipment_components', 'quantity', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('accounting_document_lines', 'component_id', 'TEXT REFERENCES equipment_components(id) ON DELETE SET NULL');
ensureColumn('accounting_document_lines', 'parent_inventory_number', 'TEXT');
ensureColumn('warehouses', 'name_ar', 'TEXT');
ensureColumn('warehouses', 'name_fr', 'TEXT');
ensureColumn('storage_locations', 'name_ar', 'TEXT');
ensureColumn('storage_locations', 'name_fr', 'TEXT');

// Acquisition files (تحقيق العتاد / المستهلكات).
// kind = 'equipment': ordre de mouvement → C11 → bon de sortie (detailed entry into stock).
// kind = 'consumable': bon de commande (qty, PU, TVA, remise) → direct stock entry.
db.exec(`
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
`);
ensureColumn('acquisition_orders', 'unit_snapshot_json', "TEXT NOT NULL DEFAULT '{}'");
ensureColumn('acquisition_orders', 'linked_existing_stock', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('acquisition_order_lines', 'source_receipt_id', 'TEXT');
ensureColumn('consumable_receipts', 'acquisition_order_id', 'TEXT');

// Maintenance files (prise en charge → maintenance interne → réparation externe C7 → issue).
// status: 'Internal' (En panne : maintenance interne), 'External' (En panne : réparation externe),
//         'Repaired' (rendu au détenteur, En fonction), 'Irreparable' (réformé, C12 de réintégration).
db.exec(`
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
`);
ensureColumn('maintenance_cases', 'equipment_designation_override', 'TEXT');
ensureColumn('maintenance_cases', 'equipment_serial_override', 'TEXT');

// Data repair (idempotent): a réintégration / réaffectation C12 that was cancelled (or
// cancelled then deleted) by older versions left the holder's assignment closed and the
// equipment without a holder, so it could not be réintégré again. Reopen that assignment.
try {
  const orphanReturns = db.prepare(`
    SELECT ea.* FROM equipment_assignments ea
    LEFT JOIN accounting_documents d ON d.id = ea.document_id
    WHERE ea.assignment_type IN ('RESTITUTION', 'REASSIGNMENT')
      AND (ea.document_id IS NULL OR d.id IS NULL OR d.status = 'Cancelled')
  `).all();
  const repair = db.transaction((row) => {
    const active = db.prepare('SELECT id FROM equipment_assignments WHERE equipment_id = ? AND effective_to IS NULL AND id <> ?')
      .get(row.equipment_id, row.id);
    if (active) return false;
    const newer = db.prepare(`
      SELECT ea.id FROM equipment_assignments ea
      LEFT JOIN accounting_documents d ON d.id = ea.document_id
      WHERE ea.equipment_id = ? AND ea.id <> ? AND ea.effective_from > ?
        AND ea.document_id IS NOT NULL AND d.status <> 'Cancelled'
    `).get(row.equipment_id, row.id, row.effective_from);
    if (newer) return false;
    const closedByIt = db.prepare(`
      SELECT * FROM equipment_assignments
      WHERE equipment_id = ? AND id <> ? AND assignment_type IN ('ASSIGNMENT', 'REASSIGNMENT')
        AND effective_to = ?
      ORDER BY effective_from DESC LIMIT 1
    `).get(row.equipment_id, row.id, row.effective_from);
    if (!closedByIt) return false;
    db.prepare('UPDATE equipment_assignments SET effective_to = NULL WHERE id = ?').run(closedByIt.id);
    db.prepare('DELETE FROM equipment_assignments WHERE id = ?').run(row.id);
    db.prepare(`
      UPDATE equipment
      SET custodian_unit_id = ?, logistic_state = CASE WHEN logistic_state IN ('InStock', 'InService') THEN 'InService' ELSE logistic_state END,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(closedByIt.organizational_unit_id, row.equipment_id);
    db.prepare(`
      INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details)
      VALUES (?, NULL, 'REPAIR_CANCELLED_C12_ASSIGNMENT', 'Equipment', ?, ?)
    `).run(`audit-${crypto.randomUUID()}`, row.equipment_id, JSON.stringify({
      reopened_assignment: closedByIt.id,
      removed_assignment: row.id,
      reason: 'C12 de réintégration/réaffectation annulé : le détenteur précédent retrouve son affectation',
    }));
    return true;
  });
  for (const row of orphanReturns) repair(row);
} catch (error) {
  console.error('C12 assignment repair skipped:', error.message);
}
ensureColumn('acquisition_order_lines', 'category_id', 'TEXT REFERENCES consumable_categories(id) ON DELETE SET NULL');
ensureColumn('acquisition_order_lines', 'brand', 'TEXT');
ensureColumn('acquisition_order_lines', 'metadata_json', "TEXT NOT NULL DEFAULT '{}'");

try {
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_equipment_parent_lot ON equipment(parent_lot_number);
    CREATE INDEX IF NOT EXISTS idx_equipment_components_orig ON equipment_components(original_equipment_id);
    CREATE INDEX IF NOT EXISTS idx_equipment_components_status ON equipment_components(status);
    CREATE INDEX IF NOT EXISTS idx_equipment_components_inv ON equipment_components(inventory_number);
    CREATE INDEX IF NOT EXISTS idx_equipment_components_cat ON equipment_components(category_id);
  `);
} catch (e) {
  // Ignore concurrency
}

// Merge similar categories into one: re-point usages to the target category, then delete the absorbed ones
try {
  const mergeCategories = (table, usages, merges) => {
    const byCode = db.prepare(`SELECT id FROM ${table} WHERE code = ?`);
    db.transaction(() => {
      for (const [targetCode, def] of Object.entries(merges)) {
        const target = byCode.get(targetCode);
        if (!target) continue;
        for (const srcCode of def.merges) {
          const src = byCode.get(srcCode);
          if (!src || src.id === target.id) continue;
          for (const { t, col } of usages) {
            db.prepare(`UPDATE ${t} SET ${col} = ? WHERE ${col} = ?`).run(target.id, src.id);
          }
          db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(src.id);
        }
      }
    })();
  };
  mergeCategories('equipment_categories', [
    { t: 'equipment', col: 'category_id' },
    { t: 'equipment_components', col: 'category_id' },
  ], EQUIPMENT_CATEGORY_MERGES);
  mergeCategories('consumable_categories', [
    { t: 'consumables', col: 'category_id' },
    { t: 'acquisition_order_lines', col: 'category_id' },
  ], CONSUMABLE_CATEGORY_MERGES);
} catch (e) {
  console.error('Error merging similar categories:', e.message);
}

// Ensure all comprehensive equipment and consumable categories are present and bilingual.
// Also called after a factory reset, which empties both category tables.
export function ensureReferenceCategories() {
try {
  const upsertEqCat = db.prepare(`
    INSERT INTO equipment_categories (
      id, code, name, name_ar, name_fr, family_key, family_ar, family_fr, family_icon, requires_inventory_number, requires_serial_number, metadata_schema
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(code) DO UPDATE SET
      name = excluded.name,
      name_ar = excluded.name_ar,
      name_fr = excluded.name_fr,
      family_key = excluded.family_key,
      family_ar = excluded.family_ar,
      family_fr = excluded.family_fr,
      family_icon = excluded.family_icon,
      requires_inventory_number = excluded.requires_inventory_number,
      requires_serial_number = excluded.requires_serial_number,
      metadata_schema = CASE WHEN metadata_schema IS NULL OR metadata_schema = '[]' THEN excluded.metadata_schema ELSE metadata_schema END
  `);

  for (const c of COMPREHENSIVE_EQUIPMENT_CATEGORIES) {
    const metaSchema = JSON.stringify(EQUIPMENT_METADATA_TEMPLATES[c.code] || []);
    upsertEqCat.run(c.id, c.code, c.name_ar, c.name_ar, c.name_fr, c.family_key, c.family_ar, c.family_fr, c.family_icon, c.requires_inventory_number, c.requires_serial_number, metaSchema);
  }

  const upsertConsCat = db.prepare(`
    INSERT INTO consumable_categories (
      id, code, name_ar, name_fr, family_key, family_ar, family_fr, family_icon, description, metadata_schema
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(code) DO UPDATE SET
      name_ar = excluded.name_ar,
      name_fr = excluded.name_fr,
      family_key = excluded.family_key,
      family_ar = excluded.family_ar,
      family_fr = excluded.family_fr,
      family_icon = excluded.family_icon,
      description = excluded.description,
      metadata_schema = CASE WHEN metadata_schema IS NULL OR metadata_schema = '[]' THEN excluded.metadata_schema ELSE metadata_schema END
  `);

  for (const c of COMPREHENSIVE_CONSUMABLE_CATEGORIES) {
    const metaSchema = JSON.stringify(CONSUMABLE_METADATA_TEMPLATES[c.code] || []);
    upsertConsCat.run(c.id, c.code, c.name_ar, c.name_fr, c.family_key, c.family_ar, c.family_fr, c.family_icon, c.description, metaSchema);
  }
} catch (e) {
  console.error('Error synchronizing comprehensive categories:', e.message);
}
}
ensureReferenceCategories();

// Ensure bilingual names for warehouses and storage_locations
try {
  db.prepare("UPDATE warehouses SET name_ar = 'المخزن الرئيسي', name_fr = 'Magasin Principal' WHERE (code = 'MAG-MAIN' OR id = 'wh-main-01' OR name = 'المخزن الرئيسي') AND (name_fr IS NULL OR name_fr = '')").run();
  db.prepare("UPDATE warehouses SET name_ar = 'المخزن 2', name_fr = 'Magasin 2' WHERE (code = 'MAG-02' OR id = 'wh-cons-02' OR name = 'المخزن 2') AND (name_fr IS NULL OR name_fr = '')").run();
  db.prepare("UPDATE warehouses SET name_ar = name WHERE name_ar IS NULL OR name_ar = ''").run();

  db.prepare("UPDATE storage_locations SET name_ar = 'المخزن الرئيسي', name_fr = 'Magasin Principal' WHERE (code = 'MAG-MAIN' OR id = 'loc-main' OR name = 'المخزن الرئيسي') AND (name_fr IS NULL OR name_fr = '')").run();
  db.prepare("UPDATE storage_locations SET name_ar = 'المخزن 2', name_fr = 'Magasin 2' WHERE (code = 'MAG-02' OR id = 'loc-02' OR name = 'المخزن 2') AND (name_fr IS NULL OR name_fr = '')").run();
  db.prepare("UPDATE storage_locations SET name_ar = name WHERE name_ar IS NULL OR name_ar = ''").run();
} catch (e) {
  // Ignore
}

// Backfill original_equipment_id, parent_lot_number and individual inventory_number on existing equipment_components
try {
  db.prepare(`
    UPDATE equipment_components
    SET original_equipment_id = COALESCE(original_equipment_id, equipment_id),
        parent_lot_number = COALESCE(parent_lot_number, (SELECT inventory_number FROM equipment WHERE equipment.id = equipment_components.equipment_id)),
        status = COALESCE(NULLIF(status, ''), 'InLot'),
        inventory_number = COALESCE(
          NULLIF(inventory_number, ''),
          (
            SELECT e.inventory_number || '/' || printf('%02d', equipment_components.sort_order + 1)
            FROM equipment e
            WHERE e.id = equipment_components.equipment_id
          )
        )
    WHERE original_equipment_id IS NULL 
       OR parent_lot_number IS NULL 
       OR status IS NULL 
       OR status = ''
       OR inventory_number IS NULL 
       OR inventory_number = ''
  `).run();
} catch (e) {
  // Ignore
}

// Backfill category_id on existing equipment_components according to component type & designation
try {
  // 1. Monitors / Screens -> DISPLAYS ("Écrans & Moniteurs")
  db.prepare(`
    UPDATE equipment_components
    SET category_id = (SELECT id FROM equipment_categories WHERE code = 'DISPLAYS' LIMIT 1)
    WHERE category_id IS NULL AND (
      component_type = 'MONITOR'
      OR LOWER(designation) LIKE '%écran%'
      OR LOWER(designation) LIKE '%ecran%'
      OR LOWER(designation) LIKE '%moniteur%'
      OR designation LIKE '%شاش%'
    )
  `).run();

  // 2. System Units / Central Units -> PC-DESK
  db.prepare(`
    UPDATE equipment_components
    SET category_id = (SELECT id FROM equipment_categories WHERE code = 'PC-DESK' LIMIT 1)
    WHERE category_id IS NULL AND (
      component_type IN ('SYSTEM_UNIT', 'CENTRAL_UNIT')
      OR LOWER(designation) LIKE '%unité centrale%'
      OR LOWER(designation) LIKE '%unite centrale%'
      OR LOWER(designation) LIKE '%boîtier%'
      OR LOWER(designation) LIKE '%boitier%'
      OR designation LIKE '%وحدة مركزية%'
    )
  `).run();

  // 3. Storage Drives -> STORAGE (or PC-DESK if not found)
  db.prepare(`
    UPDATE equipment_components
    SET category_id = COALESCE(
      (SELECT id FROM equipment_categories WHERE code = 'STORAGE' LIMIT 1),
      (SELECT id FROM equipment_categories WHERE code = 'PC-DESK' LIMIT 1)
    )
    WHERE category_id IS NULL AND (
      component_type = 'STORAGE_DRIVE'
      OR LOWER(designation) LIKE '%disque%'
      OR LOWER(designation) LIKE '%stockage%'
      OR LOWER(designation) LIKE '%hdd%'
      OR LOWER(designation) LIKE '%ssd%'
      OR designation LIKE '%قرص%'
    )
  `).run();

  // 4. Peripherals (Keyboards, Mice, Cables) -> PERIPHERALS (or PC-DESK if not found)
  db.prepare(`
    UPDATE equipment_components
    SET category_id = COALESCE(
      (SELECT id FROM equipment_categories WHERE code = 'PERIPHERALS' LIMIT 1),
      (SELECT id FROM equipment_categories WHERE code = 'PC-DESK' LIMIT 1)
    )
    WHERE category_id IS NULL AND (
      component_type IN ('KEYBOARD', 'MOUSE', 'VIDEO_CABLE', 'POWER_CABLE')
      OR LOWER(designation) LIKE '%clavier%'
      OR LOWER(designation) LIKE '%souris%'
      OR LOWER(designation) LIKE '%câble%'
      OR LOWER(designation) LIKE '%cable%'
      OR designation LIKE '%لوحة المفاتيح%'
      OR designation LIKE '%فأرة%'
      OR designation LIKE '%كابل%'
    )
  `).run();

  // 5. Power adapters, batteries -> UPS
  db.prepare(`
    UPDATE equipment_components
    SET category_id = (SELECT id FROM equipment_categories WHERE code = 'UPS' LIMIT 1)
    WHERE category_id IS NULL AND (
      component_type IN ('POWER_ADAPTER', 'BATTERY')
      OR LOWER(designation) LIKE '%chargeur%'
      OR LOWER(designation) LIKE '%batterie%'
      OR LOWER(designation) LIKE '%onduleur%'
      OR designation LIKE '%شاحن%'
      OR designation LIKE '%بطارية%'
    )
  `).run();

  // 6. Network modules -> NETWORK
  db.prepare(`
    UPDATE equipment_components
    SET category_id = (SELECT id FROM equipment_categories WHERE code = 'NETWORK' LIMIT 1)
    WHERE category_id IS NULL AND (
      component_type = 'NETWORK_MODULE'
      OR LOWER(designation) LIKE '%réseau%'
      OR LOWER(designation) LIKE '%reseau%'
      OR designation LIKE '%شبكة%'
    )
  `).run();

  // 7. Internal components (RAM, etc.) -> COMPONENTS
  db.prepare(`
    UPDATE equipment_components
    SET category_id = COALESCE(
      (SELECT id FROM equipment_categories WHERE code = 'COMPONENTS' LIMIT 1),
      (SELECT id FROM equipment_categories WHERE code = 'PC-DESK' LIMIT 1)
    )
    WHERE category_id IS NULL AND (
      component_type = 'RAM'
      OR LOWER(designation) LIKE '%ram%'
      OR LOWER(designation) LIKE '%mémoire%'
      OR designation LIKE '%ذاكرة%'
    )
  `).run();

  // 8. Fallback to parent equipment's category_id
  db.prepare(`
    UPDATE equipment_components
    SET category_id = (SELECT category_id FROM equipment WHERE equipment.id = equipment_components.equipment_id)
    WHERE category_id IS NULL
  `).run();
} catch (e) {
  // Ignore
}

// Recover the original serial on older C12 lines only when it is present in
// their saved material details. Never replace it with a later equipment edit.
db.prepare(`
  UPDATE accounting_document_lines
  SET serial_number = (
    SELECT e.serial_number FROM equipment e WHERE e.id = accounting_document_lines.equipment_id
  )
  WHERE serial_number IS NULL
    AND equipment_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM equipment e
      WHERE e.id = accounting_document_lines.equipment_id
        AND e.serial_number IS NOT NULL
        AND e.serial_number <> ''
        AND instr(COALESCE(accounting_document_lines.material_details, ''), e.serial_number) > 0
    )
`).run();

db.prepare(`
  UPDATE organizational_units
  SET name_fr = COALESCE(NULLIF(name_fr, ''), name),
      name_ar = COALESCE(NULLIF(name_ar, ''), name)
`).run();

db.prepare(`
  UPDATE organization_profile
  SET institution_name_fr = COALESCE(NULLIF(institution_name_fr, ''), institution_name),
      institution_name_ar = COALESCE(NULLIF(institution_name_ar, ''), institution_name),
      unit_name_fr = COALESCE(NULLIF(unit_name_fr, ''), unit_name),
      unit_name_ar = COALESCE(NULLIF(unit_name_ar, ''), unit_name),
      managing_service_fr = COALESCE(NULLIF(managing_service_fr, ''), managing_service),
      managing_service_ar = COALESCE(NULLIF(managing_service_ar, ''), managing_service)
`).run();

// Failed attempts on sensitive actions (e.g. database reset). Stored in the database so a
// server restart does not clear an active lockout.
db.exec(`
  CREATE TABLE IF NOT EXISTS security_lockouts (
    scope TEXT NOT NULL,
    user_id TEXT NOT NULL,
    failures INTEGER NOT NULL DEFAULT 0,
    locked_until INTEGER NOT NULL DEFAULT 0,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (scope, user_id)
  );
`);

// Seed initial default organization & admin if table is empty
function ensureInitialSeed() {
  const orgCheck = db.prepare('SELECT COUNT(*) as count FROM organization_profile').get();
  if (orgCheck.count === 0) {
    db.prepare(`
      INSERT INTO organization_profile (
        id, singleton_key,
        institution_name, institution_name_fr, institution_name_ar, institution_acronym_fr,
        unit_name, unit_name_fr, unit_name_ar,
        managing_service, managing_service_fr, managing_service_ar,
        language_code, backup_directory
      )
      VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'default-org-id',
      'المدرسة العليا الحربية',
      'École supérieure de guerre',
      'المدرسة العليا الحربية',
      'E.S.G',
      'قيادة المدرسة',
      "Commandement de l'école",
      'قيادة المدرسة',
      'مركز الإعلام الآلي',
      'Centre informatique',
      'مركز الإعلام الآلي',
      'fr',
      path.join(path.dirname(DB_PATH), 'backups')
    );
  }

  // Initial account: "admin" with an EMPTY password. The first login is only accepted to set a
  // personal password (must_change_password = 1): every other API refuses that session.
  const adminCheck = db.prepare("SELECT * FROM users WHERE username = 'admin'").get();
  if (!adminCheck) {
    db.prepare(`
      INSERT INTO users (id, username, display_name, password_hash, must_change_password, role, is_active)
      VALUES (?, 'admin', ?, '', 1, 'ADMIN', 1)
    `).run('admin-user-id', 'مسؤول المنظومة');
  } else if (!adminCheck.password_hash && !adminCheck.must_change_password) {
    db.prepare('UPDATE users SET must_change_password = 1 WHERE id = ?').run(adminCheck.id);
  }
  // A starter database shipped by the installer has no backup folder yet: use this PC's data folder.
  db.prepare("UPDATE organization_profile SET backup_directory = ? WHERE TRIM(backup_directory) = ''")
    .run(path.join(path.dirname(DB_PATH), 'backups'));

  // Older versions protected the first login with a code file (gemi-setup-code.txt). An admin
  // still on that code (never set a password) moves to the empty first-login password.
  if (fs.existsSync(SETUP_CODE_PATH)) {
    try {
      const code = fs.readFileSync(SETUP_CODE_PATH, 'utf8').trim();
      const [algo, salt, hash] = String(adminCheck?.password_hash || '').split('$');
      if (adminCheck?.must_change_password && algo === 'scrypt' && salt && hash
        && crypto.scryptSync(code, salt, 64).toString('hex') === hash) {
        db.prepare("UPDATE users SET password_hash = '', must_change_password = 1 WHERE id = ?").run(adminCheck.id);
      }
      fs.rmSync(SETUP_CODE_PATH, { force: true });
    } catch { /* unreadable or read-only: keep the account as it is */ }
  }

  // Check root unit
  const unitCount = db.prepare('SELECT COUNT(*) as count FROM organizational_units').get();
  if (unitCount.count === 0) {
    const rootUnitId = 'unit-root-01';
    const commandId = 'unit-cmd-esg';
    const researchId = 'unit-sub-01';
    const centerId = 'unit-ci-01';

    const insertUnit = db.prepare(`
      INSERT INTO organizational_units (id, code, name, name_ar, name_fr, is_accounting_entity, parent_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    insertUnit.run(rootUnitId, 'ESG', 'المدرسة العليا الحربية', 'المدرسة العليا الحربية', 'École supérieure de guerre', 0, null);
    insertUnit.run(commandId, 'CMD-ESG', 'قيادة المدرسة', 'قيادة المدرسة', "Commandement de l'école", 0, rootUnitId);
    insertUnit.run(researchId, 'DID', 'قسم البحث والتوثيق', 'قسم البحث والتوثيق', 'Division recherche et documentation', 0, commandId);
    insertUnit.run(centerId, 'C.I', 'مركز الإعلام الآلي', 'مركز الإعلام الآلي', 'Centre informatique', 1, researchId);

    // Default Warehouses
    const whId = 'wh-main-01';
    db.prepare(`
      INSERT INTO warehouses (id, code, name, name_ar, name_fr, organizational_unit_id)
      VALUES (?, 'MAG-MAIN', 'المخزن الرئيسي', 'المخزن الرئيسي', 'Magasin Principal', ?)
    `).run(whId, centerId);

    db.prepare(`
      INSERT INTO warehouses (id, code, name, name_ar, name_fr, organizational_unit_id)
      VALUES ('wh-cons-02', 'MAG-02', 'المخزن 2', 'المخزن 2', 'Magasin 2', ?)
    `).run(centerId);

    // Default Storage Locations (المخزن الرئيسي والمخزن 2 فقط)
    const locInsert = db.prepare(`
      INSERT INTO storage_locations (id, code, name, name_ar, name_fr, warehouse_id)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    locInsert.run('loc-main', 'MAG-MAIN', 'المخزن الرئيسي', 'المخزن الرئيسي', 'Magasin Principal', whId);
    locInsert.run('loc-02', 'MAG-02', 'المخزن 2', 'المخزن 2', 'Magasin 2', 'wh-cons-02');


  }

  // C11 usually originates from the external supplying accounting unit.
  // Keep it as reference data so users can still select a different supplier.
  db.prepare(`
    INSERT OR IGNORE INTO organizational_units (
      id, code, name, name_ar, name_fr, is_accounting_entity, parent_id, is_active
    ) VALUES ('unit-external-dcnsi', 'DCNSI', 'مديرية الرقمنة وأنظمة المعلومات',
      'مديرية الرقمنة وأنظمة المعلومات', 'Direction de la numérisation et des systèmes d''information', 1, NULL, 1)
  `).run();

  // Rename only untouched legacy starter labels. Freeze existing document names
  // first so old C11/C12 prints keep the wording used when they were issued.
  const legacyResearch = db.prepare("SELECT name_ar FROM organizational_units WHERE id = 'unit-sub-01' AND code = 'DID'").get();
  const legacyExternal = db.prepare("SELECT name_ar FROM organizational_units WHERE id = 'unit-external-dcnsi' AND code = 'DCNSI'").get();
  if (legacyResearch?.name_ar === 'قسم الإعلام الآلي والتوثيق'
    || legacyExternal?.name_ar === 'المديرية المركزية للرقمنة وأنظمة المعلومات') {
    db.transaction(() => {
      freezeDocumentReferences(db);
      if (legacyResearch?.name_ar === 'قسم الإعلام الآلي والتوثيق') {
        db.prepare("UPDATE organizational_units SET name = 'قسم البحث والتوثيق', name_ar = 'قسم البحث والتوثيق', name_fr = 'Division recherche et documentation' WHERE id = 'unit-sub-01'").run();
      }
      if (legacyExternal?.name_ar === 'المديرية المركزية للرقمنة وأنظمة المعلومات') {
        db.prepare("UPDATE organizational_units SET name = 'مديرية الرقمنة وأنظمة المعلومات', name_ar = 'مديرية الرقمنة وأنظمة المعلومات', name_fr = 'Direction de la numérisation et des systèmes d''information' WHERE id = 'unit-external-dcnsi'").run();
      }
    }).immediate();
  }

  // Default Military Ranks seed
  const rankCount = db.prepare('SELECT COUNT(*) as count FROM ranks').get();
  if (rankCount.count === 0) {
    const insertRank = db.prepare(`
      INSERT OR IGNORE INTO ranks (id, code, label_ar, label_fr, category, sort_order, is_active)
      VALUES (?, ?, ?, ?, ?, ?, 1)
    `);
    const defaultRanks = [
      { id: 'rnk-01', code: 'GEN_CA', label_ar: 'فريق', label_fr: "Général de Corps d'Armée", cat: 'OFFICER', sort: 1 },
      { id: 'rnk-02', code: 'GEN_MAJ', label_ar: 'لواء', label_fr: 'Général-Major', cat: 'OFFICER', sort: 2 },
      { id: 'rnk-03', code: 'GEN_BRIG', label_ar: 'عميد', label_fr: 'Général', cat: 'OFFICER', sort: 3 },
      { id: 'rnk-04', code: 'COL', label_ar: 'عقيد', label_fr: 'Colonel', cat: 'OFFICER', sort: 4 },
      { id: 'rnk-05', code: 'LT_COL', label_ar: 'مقدم', label_fr: 'Lieutenant-Colonel', cat: 'OFFICER', sort: 5 },
      { id: 'rnk-06', code: 'CDT', label_ar: 'رائد', label_fr: 'Commandant', cat: 'OFFICER', sort: 6 },
      { id: 'rnk-07', code: 'CPT', label_ar: 'نقيب', label_fr: 'Capitaine', cat: 'OFFICER', sort: 7 },
      { id: 'rnk-08', code: 'LTN', label_ar: 'ملازم أول', label_fr: 'Lieutenant', cat: 'OFFICER', sort: 8 },
      { id: 'rnk-09', code: 'S_LTN', label_ar: 'ملازم', label_fr: 'Sous-Lieutenant', cat: 'OFFICER', sort: 9 },
      { id: 'rnk-10', code: 'ADJ_CHEF', label_ar: 'مساعد أول', label_fr: 'Adjudant-Chef', cat: 'NCO', sort: 10 },
      { id: 'rnk-11', code: 'ADJ', label_ar: 'مساعد', label_fr: 'Adjudant', cat: 'NCO', sort: 11 },
      { id: 'rnk-12', code: 'SGT_CHEF', label_ar: 'رقيب أول', label_fr: 'Sergent-Chef', cat: 'NCO', sort: 12 },
      { id: 'rnk-13', code: 'SGT', label_ar: 'رقيب', label_fr: 'Sergent', cat: 'NCO', sort: 13 },
      { id: 'rnk-14', code: 'CPL_CHEF', label_ar: 'عريف أول', label_fr: 'Caporal-Chef', cat: 'ENLISTED', sort: 14 },
      { id: 'rnk-15', code: 'CPL', label_ar: 'عريف', label_fr: 'Caporal', cat: 'ENLISTED', sort: 15 },
      { id: 'rnk-16', code: 'DJOUNDI', label_ar: 'جندي', label_fr: 'Djoundi', cat: 'ENLISTED', sort: 16 },
      { id: 'rnk-17', code: 'PCA', label_ar: 'مستخدم مدني شبيه', label_fr: 'Personnel Civil Assimilé', cat: 'CIVILIAN', sort: 17 },
    ];
    for (const r of defaultRanks) {
      insertRank.run(r.id, r.code, r.label_ar, r.label_fr, r.cat, r.sort);
    }
  }

  // Migration: Ensure category_id exists on consumables
  try {
    db.exec('ALTER TABLE consumables ADD COLUMN category_id TEXT REFERENCES consumable_categories(id) ON DELETE SET NULL');
  } catch {}



  // Link any existing consumables with matching code/name
  try {
    db.prepare(`
      UPDATE consumables
      SET category_id = (
        SELECT id FROM consumable_categories 
        WHERE consumable_categories.code = consumables.category 
           OR consumable_categories.name_ar = consumables.category
           OR consumable_categories.name_fr = consumables.category
        LIMIT 1
      )
      WHERE category_id IS NULL AND category IS NOT NULL
    `).run();
  } catch {}

  // Ensure default system settings
  const settingsCount = db.prepare('SELECT COUNT(*) as count FROM settings').get();
  if (settingsCount.count === 0) {
    const insertSetting = db.prepare(`
      INSERT OR IGNORE INTO settings (key, value, description)
      VALUES (?, ?, ?)
    `);
    insertSetting.run('c11_auto_approve', 'false', 'الموافقة التلقائية على سندات C11');
    insertSetting.run('c12_auto_approve', 'false', 'الموافقة التلقائية على سندات C12');
    insertSetting.run('c7_auto_approve', 'false', 'الموافقة التلقائية على سندات C7');
    insertSetting.run('inventory_prefix', 'INV-', 'البادئة التلقائية لأرقام الجرد');
    insertSetting.run('require_dual_signature', 'true', 'فرض توقيع المحاسب المسلّم والمستلم لسندات C11');
  }

  // Keep inventory numbers concise: INV-ESG-2026-0001 becomes INV-2026-0001.
  // The migration is idempotent and checks uniqueness before changing legacy rows.
  db.prepare(`
    INSERT OR IGNORE INTO settings (key, value, description)
    VALUES ('inventory_prefix', 'INV-', 'البادئة التلقائية لأرقام الجرد')
  `).run();
  db.prepare(`
    UPDATE settings
    SET value = 'INV-'
    WHERE key = 'inventory_prefix' AND UPPER(value) = 'INV-ESG-'
  `).run();

  const legacyInventoryRows = db.prepare(`
    SELECT id, inventory_number
    FROM equipment
    WHERE UPPER(inventory_number) LIKE 'INV-ESG-%'
  `).all();
  const updateInventoryNumber = db.prepare(`
    UPDATE equipment SET inventory_number = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
  `);
  const findInventoryConflict = db.prepare(`
    SELECT id FROM equipment WHERE inventory_number = ? AND id <> ?
  `);
  db.transaction((rows) => {
    for (const row of rows) {
      const shortNumber = row.inventory_number.replace(/^INV-ESG-/i, 'INV-');
      const conflict = findInventoryConflict.get(shortNumber, row.id);
      if (conflict) {
        console.warn(`Inventory number migration skipped for ${row.inventory_number}: ${shortNumber} already exists.`);
        continue;
      }
      updateInventoryNumber.run(shortNumber, row.id);
    }

    // Propagate the formatting correction to the copies rendered in existing
    // official documents and journals. Technical idempotency keys remain intact.
    db.prepare(`
      UPDATE accounting_document_lines
      SET registration_number = REPLACE(registration_number, 'INV-ESG-', 'INV-')
      WHERE registration_number LIKE 'INV-ESG-%'
    `).run();
    db.prepare(`
      UPDATE accounting_movements
      SET before_state = REPLACE(before_state, 'INV-ESG-', 'INV-'),
          after_state = REPLACE(after_state, 'INV-ESG-', 'INV-')
      WHERE before_state LIKE '%INV-ESG-%' OR after_state LIKE '%INV-ESG-%'
    `).run();
    db.prepare(`
      UPDATE journal_c13
      SET details = REPLACE(details, 'INV-ESG-', 'INV-')
      WHERE details LIKE '%INV-ESG-%'
    `).run();
  })(legacyInventoryRows);

  // Replace legacy military matricules with automatic database IDs (ID-0001, ID-0002...)
  const legacyPersonnel = db.prepare(`
    SELECT id, matricule FROM personnel
    WHERE matricule LIKE '%.%.%' OR matricule LIKE 'MIL-%' OR LENGTH(matricule) > 8
    ORDER BY created_at ASC, id ASC
  `).all();
  if (legacyPersonnel.length > 0) {
    let idCounter = 1;
    const updateMatricule = db.prepare('UPDATE personnel SET matricule = ? WHERE id = ?');
    for (const p of legacyPersonnel) {
      let candidate = `ID-${String(idCounter).padStart(4, '0')}`;
      while (db.prepare('SELECT id FROM personnel WHERE matricule = ? AND id != ?').get(candidate, p.id)) {
        idCounter++;
        candidate = `ID-${String(idCounter).padStart(4, '0')}`;
      }
      updateMatricule.run(candidate, p.id);
      idCounter++;
    }
  }

  // Keep every asset attached to a valid accounting entity. When an old unit
  // loses its accounting role, move its assets to the single accounting child
  // in the same branch (or to the installation's only accounting entity).
  const activeUnits = db.prepare(`
    SELECT id, parent_id, is_accounting_entity
    FROM organizational_units
    WHERE is_active = 1
  `).all();
  const activeAccountingUnits = activeUnits.filter((unit) => Number(unit.is_accounting_entity) === 1);
  const accountingIds = new Set(activeAccountingUnits.map((unit) => unit.id));
  const childrenByParent = new Map();
  for (const unit of activeUnits) {
    if (!childrenByParent.has(unit.parent_id)) childrenByParent.set(unit.parent_id, []);
    childrenByParent.get(unit.parent_id).push(unit);
  }
  const accountingDescendants = (unitId) => {
    const result = [];
    const queue = [...(childrenByParent.get(unitId) || [])];
    while (queue.length) {
      const unit = queue.shift();
      if (accountingIds.has(unit.id)) result.push(unit.id);
      queue.push(...(childrenByParent.get(unit.id) || []));
    }
    return result;
  };
  const invalidAccountingLinks = db.prepare(`
    SELECT DISTINCT accounting_unit_id
    FROM equipment
    WHERE accounting_unit_id NOT IN (
      SELECT id FROM organizational_units WHERE is_active = 1 AND is_accounting_entity = 1
    )
  `).all();
  const moveEquipmentAccountingUnit = db.prepare(`
    UPDATE equipment SET accounting_unit_id = ?, updated_at = CURRENT_TIMESTAMP
    WHERE accounting_unit_id = ?
  `);
  for (const row of invalidAccountingLinks) {
    const descendants = accountingDescendants(row.accounting_unit_id);
    const replacementId = descendants.length === 1
      ? descendants[0]
      : (activeAccountingUnits.length === 1 ? activeAccountingUnits[0].id : null);
    if (replacementId) moveEquipmentAccountingUnit.run(replacementId, row.accounting_unit_id);
  }

  // Seed the two default warehouses without overwriting user-managed locations.
  const warehouseUnitId = db.prepare("SELECT id FROM organizational_units WHERE code = 'C.I'").get()?.id
    || db.prepare("SELECT id FROM organizational_units WHERE code = 'DIV-INF'").get()?.id
    || db.prepare('SELECT id FROM organizational_units ORDER BY created_at LIMIT 1').get()?.id;
  if (warehouseUnitId) {
    db.prepare(`
      INSERT OR IGNORE INTO warehouses (id, code, name, name_ar, name_fr, organizational_unit_id)
      VALUES ('wh-main-01', 'MAG-MAIN', 'المخزن الرئيسي', 'المخزن الرئيسي', 'Magasin Principal', ?)
    `).run(warehouseUnitId);

    db.prepare(`
      INSERT OR IGNORE INTO warehouses (id, code, name, name_ar, name_fr, organizational_unit_id)
      VALUES ('wh-cons-02', 'MAG-02', 'المخزن 2', 'المخزن 2', 'Magasin 2', ?)
    `).run(warehouseUnitId);

    db.prepare(`
      INSERT OR IGNORE INTO storage_locations (id, code, name, name_ar, name_fr, warehouse_id)
      VALUES ('loc-main', 'MAG-MAIN', 'المخزن الرئيسي', 'المخزن الرئيسي', 'Magasin Principal', 'wh-main-01')
    `).run();

    db.prepare(`
      INSERT OR IGNORE INTO storage_locations (id, code, name, name_ar, name_fr, warehouse_id)
      VALUES ('loc-02', 'MAG-02', 'المخزن 2', 'المخزن 2', 'Magasin 2', 'wh-cons-02')
    `).run();
  }

  // Ensure consumables has warehouse_id column
  const consCols = db.prepare("PRAGMA table_info(consumables)").all().map(c => c.name);
  if (!consCols.includes('warehouse_id')) {
    db.prepare("ALTER TABLE consumables ADD COLUMN warehouse_id TEXT REFERENCES warehouses(id)").run();
  }
  db.prepare("UPDATE consumables SET warehouse_id = 'wh-cons-02' WHERE warehouse_id IS NULL").run();

  const saveEquipmentSchema = db.prepare(`
    UPDATE equipment_categories SET metadata_schema = ?, updated_at = CURRENT_TIMESTAMP WHERE code = ?
  `);
  for (const [code, fields] of Object.entries(EQUIPMENT_METADATA_TEMPLATES)) {
    saveEquipmentSchema.run(JSON.stringify(fields), code);
  }
  const saveConsumableSchema = db.prepare(`
    UPDATE consumable_categories SET metadata_schema = ?, updated_at = CURRENT_TIMESTAMP WHERE code = ?
  `);
  for (const [code, fields] of Object.entries(CONSUMABLE_METADATA_TEMPLATES)) {
    saveConsumableSchema.run(JSON.stringify(fields), code);
  }
}

ensureInitialSeed();

// Tables emptied by the reset: ONLY equipment, consumables and the documents produced with them
// (O.M / B.C / C11 / C12 / C7, their lines, movements and journals). Everything else is kept:
// categories, units, stores, accounts, personnel, settings, audit log, reference values...
const RESET_CLEARED_TABLES = [
  // equipment
  'equipment', 'equipment_components', 'equipment_assignments',
  'maintenance_interventions', 'maintenance_cases', 'maintenance_case_events',
  // consumables
  'consumables', 'consumable_receipts', 'consumable_movements',
  // documents
  'accounting_documents', 'accounting_document_snapshots', 'accounting_document_lines',
  'accounting_movements', 'journal_c13',
  'acquisition_orders', 'acquisition_order_lines', 'acquisition_attachments',
];

// Adds any other table holding a foreign key to a cleared table (e.g. a table added later that
// points at equipment), so the reset never leaves dangling references.
function resetTableClosure() {
  const existing = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name));
  const cleared = new Set(RESET_CLEARED_TABLES.filter((t) => existing.has(t)));
  let added = true;
  while (added) {
    added = false;
    for (const table of existing) {
      if (cleared.has(table)) continue;
      const refs = db.prepare(`PRAGMA foreign_key_list("${table.replace(/"/g, '""')}")`).all();
      if (refs.some((fk) => cleared.has(fk.table) && fk.on_delete !== 'SET NULL')) {
        cleared.add(table);
        added = true;
      }
    }
  }
  return [...cleared];
}

// Reset: empties equipment, consumables and documents only. Categories, organisation
// structure, accounts, personnel and settings are KEPT. Runs in a single transaction:
// on any error nothing is changed. The caller is responsible for taking a backup first.
export function resetDatabaseToFactory(keepUserId) {
  if (!keepUserId || !db.prepare('SELECT id FROM users WHERE id = ?').get(keepUserId)) {
    throw new Error('Reset requires an existing administrator account to keep.');
  }
  const tables = resetTableClosure();
  const hasSequence = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'sqlite_sequence'").get());

  db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      for (const table of tables) {
        const quoted = `"${table.replace(/"/g, '""')}"`;
        db.prepare(`DELETE FROM ${quoted}`).run();
      }
      if (hasSequence) {
        db.prepare(`DELETE FROM sqlite_sequence WHERE name IN (${tables.map(() => '?').join(',')})`).run(...tables);
      }
      // Sync tables are kept: the delete triggers record the removals so a configured
      // SQL Server synchronisation propagates them instead of bringing the rows back.
      ensureReferenceCategories();
      ensureInitialSeed();
      const violations = db.pragma('foreign_key_check');
      if (violations.length > 0) {
        throw new Error(`Reset aborted: ${violations.length} foreign key violation(s).`);
      }
    })();
  } finally {
    db.pragma('foreign_keys = ON');
  }
  db.pragma('wal_checkpoint(TRUNCATE)');
  return { clearedTables: tables.length };
}

// Address of the PC each user last called the server from (set by getCurrentSession), so audit
// entries show which intranet PC did what without every route passing the request through.
// Informative only: the browser can send its own X-Forwarded-For header.
const recentClientIps = globalThis.__gemiRecentClientIps || (globalThis.__gemiRecentClientIps = new Map());

export function normalizeClientIp(value) {
  const ip = String(value || '').split(',')[0].trim().replace(/^::ffff:/i, '');
  if (!ip || ip === '::1') return '127.0.0.1';
  return /^[0-9a-f:.]{2,45}$/i.test(ip) ? ip : '127.0.0.1';
}

export function rememberClientIp(userId, ip) {
  if (userId) recentClientIps.set(userId, normalizeClientIp(ip));
}

export function logAudit(userId, action, entityType, entityId, details, ipAddress = null) {
  try {
    const id = `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const ip = ipAddress ? normalizeClientIp(ipAddress) : (recentClientIps.get(userId) || '127.0.0.1');
    db.prepare(`
      INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details, ip_address)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId, action, entityType, entityId, typeof details === 'object' ? JSON.stringify(details) : details, ip);
  } catch (err) {
    console.error('Audit log error:', err);
  }
}

export default db;
