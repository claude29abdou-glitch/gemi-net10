-- Schéma SQLite d'une installation NEUVE de la version Next.js : base créée par reference/next/src/lib/db.js
-- (+ lib/sync/config.js) avec better-sqlite3, extrait de sqlite_master le 2026-12-07. Structure seule.

CREATE TABLE accounting_document_lines (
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
  , quantity_invoiced REAL, account_code TEXT, verification_note TEXT, storage_position TEXT, unit_or_service TEXT, component_id TEXT REFERENCES equipment_components(id) ON DELETE SET NULL, parent_inventory_number TEXT);

CREATE TABLE accounting_document_snapshots (
    document_id TEXT PRIMARY KEY REFERENCES accounting_documents(id) ON DELETE CASCADE,
    payload_json TEXT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE accounting_documents (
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
  , personnel_id TEXT, position_id TEXT, sent_at DATETIME, sent_by_user_id TEXT, cancelled_original_number TEXT);

CREATE TABLE accounting_movements (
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

CREATE TABLE acquisition_attachments (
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

CREATE TABLE acquisition_order_equipment (
    order_id TEXT NOT NULL REFERENCES acquisition_orders(id) ON DELETE CASCADE,
    equipment_id TEXT NOT NULL UNIQUE REFERENCES equipment(id) ON DELETE CASCADE,
    linked_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    received_at DATETIME,
    PRIMARY KEY (order_id, equipment_id)
  );

CREATE TABLE acquisition_order_lines (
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
  , category_id TEXT REFERENCES consumable_categories(id) ON DELETE SET NULL, brand TEXT, metadata_json TEXT NOT NULL DEFAULT '{}');

CREATE TABLE acquisition_orders (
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

CREATE TABLE app_secrets (
    name TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

CREATE TABLE audit_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    details TEXT,
    ip_address TEXT,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE consumable_categories (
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

CREATE TABLE consumable_movements (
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

CREATE TABLE consumable_receipts (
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
  , acquisition_order_id TEXT);

CREATE TABLE consumables (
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

CREATE TABLE equipment (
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
  , parent_lot_number TEXT);

CREATE TABLE equipment_assignments (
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

CREATE TABLE equipment_categories (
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

CREATE TABLE equipment_components (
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
  , category_id TEXT REFERENCES equipment_categories(id) ON DELETE SET NULL, original_equipment_id TEXT REFERENCES equipment(id) ON DELETE SET NULL, parent_lot_number TEXT, status TEXT NOT NULL DEFAULT 'InLot', source_notes TEXT, detached_at DATETIME, c12_document_id TEXT REFERENCES accounting_documents(id) ON DELETE SET NULL, inventory_number TEXT, quantity INTEGER NOT NULL DEFAULT 1);

CREATE TABLE equipment_management_history (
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

CREATE TABLE job_posts (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    label_fr TEXT NOT NULL,
    label_ar TEXT,
    description TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE journal_c13 (
    id TEXT PRIMARY KEY,
    movement_id TEXT REFERENCES accounting_movements(id) ON DELETE CASCADE,
    document_number TEXT NOT NULL,
    recorded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    direction TEXT NOT NULL,
    equipment_id TEXT REFERENCES equipment(id),
    details TEXT
  );

CREATE TABLE maintenance_case_events (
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

CREATE TABLE maintenance_cases (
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
  , equipment_designation_override TEXT, equipment_serial_override TEXT);

CREATE TABLE maintenance_interventions (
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

CREATE TABLE organization_profile (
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

CREATE TABLE organizational_units (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    is_accounting_entity INTEGER NOT NULL DEFAULT 1,
    parent_id TEXT REFERENCES organizational_units(id) ON DELETE SET NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  , name_fr TEXT, name_ar TEXT, responsible_person_id TEXT, observations TEXT, archived_at DATETIME);

CREATE TABLE personnel (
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
  , rank_id TEXT REFERENCES ranks(id) ON DELETE SET NULL, is_unit_head INTEGER NOT NULL DEFAULT 0);

CREATE TABLE personnel_assignment_history (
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

CREATE TABLE positions (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    label_fr TEXT NOT NULL,
    label_ar TEXT,
    description TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE ranks (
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

CREATE TABLE reference_values (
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

CREATE TABLE security_lockouts (
    scope TEXT NOT NULL,
    user_id TEXT NOT NULL,
    failures INTEGER NOT NULL DEFAULT 0,
    locked_until INTEGER NOT NULL DEFAULT 0,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (scope, user_id)
  );

CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    description TEXT,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE storage_locations (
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

CREATE TABLE sync_config (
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

CREATE TABLE sync_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    direction TEXT NOT NULL,
    status TEXT NOT NULL,
    summary_json TEXT,
    error TEXT,
    user_id TEXT
  );

CREATE TABLE users (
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

CREATE TABLE warehouses (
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

CREATE INDEX idx_acq_attachments_order ON acquisition_attachments(order_id, step);

CREATE INDEX idx_acquisition_order_equipment_order ON acquisition_order_equipment(order_id, received_at);

CREATE INDEX idx_acquisition_order_lines_order ON acquisition_order_lines(order_id, line_order);

CREATE INDEX idx_acquisition_orders_kind ON acquisition_orders(kind, status);

CREATE INDEX idx_audit_logs_created ON audit_logs(created_at);

CREATE INDEX idx_consumable_movements_article ON consumable_movements(consumable_id, occurred_at);

CREATE INDEX idx_consumable_movements_document ON consumable_movements(document_id);

CREATE INDEX idx_consumable_receipts_article ON consumable_receipts(consumable_id, receipt_date);

CREATE INDEX idx_consumables_code ON consumables(code);

CREATE INDEX idx_document_lines_document ON accounting_document_lines(document_id, line_order);

CREATE INDEX idx_document_lines_equipment ON accounting_document_lines(equipment_id);

CREATE INDEX idx_documents_status ON accounting_documents(status);

CREATE INDEX idx_documents_type ON accounting_documents(type);

CREATE INDEX idx_equipment_assignments_equipment ON equipment_assignments(equipment_id, effective_from);

CREATE INDEX idx_equipment_assignments_personnel ON equipment_assignments(personnel_id, effective_from);

CREATE INDEX idx_equipment_category ON equipment(category_id);

CREATE INDEX idx_equipment_components_cat ON equipment_components(category_id);

CREATE INDEX idx_equipment_components_equipment ON equipment_components(equipment_id, is_active, sort_order);

CREATE INDEX idx_equipment_components_inv ON equipment_components(inventory_number);

CREATE INDEX idx_equipment_components_orig ON equipment_components(original_equipment_id);

CREATE INDEX idx_equipment_components_serial ON equipment_components(serial_number);

CREATE INDEX idx_equipment_components_status ON equipment_components(status);

CREATE INDEX idx_equipment_custodian ON equipment(custodian_unit_id);

CREATE INDEX idx_equipment_inventory_number ON equipment(inventory_number);

CREATE INDEX idx_equipment_location ON equipment(location_id);

CREATE INDEX idx_equipment_management_history ON equipment_management_history(equipment_id, changed_at);

CREATE INDEX idx_equipment_parent_lot ON equipment(parent_lot_number);

CREATE INDEX idx_maintenance_case_events_case ON maintenance_case_events(case_id, occurred_at);

CREATE INDEX idx_maintenance_cases_equipment ON maintenance_cases(equipment_id, status);

CREATE INDEX idx_maintenance_cases_status ON maintenance_cases(status, created_at);

CREATE INDEX idx_maintenance_equipment ON maintenance_interventions(equipment_id);

CREATE INDEX idx_movements_document ON accounting_movements(document_id);

CREATE INDEX idx_movements_equipment ON accounting_movements(equipment_id);

CREATE INDEX idx_personnel_history_person ON personnel_assignment_history(personnel_id, effective_from);

CREATE INDEX idx_personnel_position ON personnel(position_id);

CREATE INDEX idx_personnel_unit ON personnel(organizational_unit_id);

CREATE INDEX idx_reference_values_type ON reference_values(reference_type, is_active, sort_order);
