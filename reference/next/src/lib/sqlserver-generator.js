// Generator for SQL Server (T-SQL) database scripts, deployment packs, and migrations.
import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';

// Mapping from SQLite types & column names to SQL Server T-SQL types
export function getSqlServerColumnDef(tableName, col) {
  const name = col.name;
  const sqliteType = (col.type || '').toUpperCase();
  const isPk = col.pk > 0;

  // Primary key special casing
  if (isPk) {
    if (tableName === 'sync_config') return `[${name}] INT NOT NULL`;
    if (tableName === 'sync_runs') return `[${name}] INT IDENTITY(1,1) NOT NULL`;
    return `[${name}] NVARCHAR(128) NOT NULL`;
  }

  // Singleton keys
  if (name === 'singleton_key') {
    return `[${name}] INT NOT NULL CONSTRAINT [DF_${tableName}_singleton_key] DEFAULT 1`;
  }

  // Common identifiers and foreign keys
  if (name === 'id' || name.endsWith('_id') || name.endsWith('_key') || name.endsWith('_number') ||
      name === 'code' || name === 'matricule' || name === 'type' || name === 'status' ||
      name === 'direction' || name === 'role' || name === 'rule_version' || name === 'scope' ||
      name === 'component_type' || name === 'kind' || name === 'intervention_type' ||
      name === 'event_type' || name === 'language_code' || name === 'account_code' ||
      name === 'storage_position') {
    return `[${name}] NVARCHAR(150) NULL`;
  }

  // Booleans / Flags
  if (name.startsWith('is_') || name.startsWith('requires_') || name === 'must_change_password' ||
      name === 'is_accounting_entity' || name === 'linked_existing_stock' || name === 'enabled' ||
      name === 'encrypt' || name === 'trust_server_certificate') {
    const dflt = col.dflt_value !== null ? col.dflt_value : '0';
    return `[${name}] INT NOT NULL CONSTRAINT [DF_${tableName}_${name}] DEFAULT ${dflt}`;
  }

  // Counts / Sorting / Integers
  if (name.endsWith('_order') || name === 'sort_order' || name === 'file_size' || name === 'port' ||
      name === 'line_order') {
    const dflt = col.dflt_value !== null ? col.dflt_value : '0';
    return `[${name}] INT NOT NULL CONSTRAINT [DF_${tableName}_${name}] DEFAULT ${dflt}`;
  }

  // Floating point / Currency / Quantities
  if (name.startsWith('quantity') || name.endsWith('_quantity') || name === 'quantity' ||
      name === 'stock_quantity' || name === 'minimum_stock') {
    return `[${name}] DECIMAL(18,4) NOT NULL CONSTRAINT [DF_${tableName}_${name}] DEFAULT 0`;
  }

  if (name.endsWith('_price') || name === 'unit_price' || name === 'cost' || name.startsWith('total_') ||
      name.endsWith('_cost')) {
    return `[${name}] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_${tableName}_${name}] DEFAULT 0`;
  }

  if (name.endsWith('_rate') || name === 'vat_rate' || name === 'discount_rate') {
    return `[${name}] DECIMAL(5,2) NOT NULL CONSTRAINT [DF_${tableName}_${name}] DEFAULT 0`;
  }

  // Timestamps
  if (name.endsWith('_at') || name === 'configured_at') {
    if (name === 'created_at' || name === 'updated_at' || name === 'configured_at' || name === 'started_at') {
      return `[${name}] DATETIME2(3) NOT NULL CONSTRAINT [DF_${tableName}_${name}] DEFAULT SYSUTCDATETIME()`;
    }
    return `[${name}] DATETIME2(3) NULL`;
  }

  // Large text fields / JSON
  if (name.includes('json') || name.includes('schema') || name === 'notes' || name === 'description' ||
      name === 'details' || name === 'observations' || name === 'fault_description' || name === 'diagnostic' ||
      name === 'work_performed' || name === 'parts_replaced' || name === 'accessories' ||
      name.startsWith('internal_') || name.startsWith('external_') || name.includes('report') ||
      name === 'payload_json' || name === 'snapshot_json' || name === 'metadata_json' ||
      name === 'metadata_schema' || name === 'summary_json' || name === 'source_notes' ||
      name === 'verification_note' || name === 'audit_note' || name === 'backup_directory') {
    return `[${name}] NVARCHAR(MAX) NULL`;
  }

  // Titles, designations, names
  if (name === 'designation' || name === 'name' || name === 'title' || name.startsWith('name_') ||
      name.startsWith('label_') || name.startsWith('institution_') || name.startsWith('unit_') ||
      name.startsWith('managing_') || name === 'full_name_ar' || name === 'last_name' ||
      name === 'first_name' || name === 'brand' || name === 'model' || name === 'serial_number' ||
      name === 'supplier_name' || name === 'invoice_number' || name === 'technician_name' ||
      name === 'depositor_name' || name === 'display_name' || name === 'username' ||
      name === 'password_hash' || name === 'file_name' || name === 'file_path' ||
      name === 'nomenclature' || name === 'material_details' || name === 'registration_number') {
    const isNotNull = col.notnull && !col.dflt_value;
    return `[${name}] NVARCHAR(500) ${isNotNull ? 'NOT NULL' : 'NULL'}`;
  }

  // Default fallback based on SQLite type
  if (sqliteType.includes('INT')) {
    return `[${name}] INT NULL`;
  }
  if (sqliteType.includes('REAL') || sqliteType.includes('FLOA') || sqliteType.includes('DOUB')) {
    return `[${name}] DECIMAL(18,2) NULL`;
  }
  if (sqliteType.includes('DATE') || sqliteType.includes('TIME')) {
    return `[${name}] DATETIME2(3) NULL`;
  }

  return `[${name}] NVARCHAR(MAX) NULL`;
}

// Convert SQLite literal value to SQL Server T-SQL literal
export function sqlServerLiteral(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return 'NULL';
    return String(value);
  }
  if (typeof value === 'boolean') {
    return value ? '1' : '0';
  }
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return `0x${Buffer.from(value).toString('hex')}`;
  }
  const str = String(value);
  return `N'${str.replace(/'/g, "''")}'`;
}

// Complete list of tables in topological creation order
export const TABLES_ORDER = [
  'organization_profile',
  'users',
  'ranks',
  'positions',
  'job_posts',
  'equipment_categories',
  'consumable_categories',
  'reference_values',
  'settings',
  'app_secrets',
  'audit_logs',
  'organizational_units',
  'personnel',
  'warehouses',
  'storage_locations',
  'consumables',
  'equipment',
  'equipment_management_history',
  'equipment_components',
  'accounting_documents',
  'accounting_document_snapshots',
  'accounting_document_lines',
  'accounting_movements',
  'journal_c13',
  'personnel_assignment_history',
  'equipment_assignments',
  'consumable_receipts',
  'consumable_movements',
  'maintenance_interventions',
  'maintenance_cases',
  'maintenance_case_events',
  'acquisition_orders',
  'acquisition_order_lines',
  'acquisition_order_equipment',
  'acquisition_attachments',
  'security_lockouts',
  'sync_config',
  'sync_runs'
];

// Tables that should have sync tracking columns (__modified_at, __deleted) and triggers
export const SYNC_TRACKED_TABLES = TABLES_ORDER.filter(
  (t) => !['sync_config', 'sync_runs', 'app_secrets', 'security_lockouts'].includes(t)
);

// Standard Unique constraints for SQL Server
export const UNIQUE_CONSTRAINTS = [
  { table: 'organization_profile', name: 'UQ_organization_profile_singleton', cols: ['singleton_key'] },
  { table: 'users', name: 'UQ_users_username', cols: ['username'] },
  { table: 'ranks', name: 'UQ_ranks_code', cols: ['code'] },
  { table: 'organizational_units', name: 'UQ_org_units_code', cols: ['code'] },
  { table: 'warehouses', name: 'UQ_warehouses_code', cols: ['code'] },
  { table: 'storage_locations', name: 'UQ_storage_locations_code', cols: ['code'] },
  { table: 'equipment_categories', name: 'UQ_equip_categories_code', cols: ['code'] },
  { table: 'consumable_categories', name: 'UQ_consum_categories_code', cols: ['code'] },
  { table: 'positions', name: 'UQ_positions_code', cols: ['code'] },
  { table: 'job_posts', name: 'UQ_job_posts_code', cols: ['code'] },
  { table: 'personnel', name: 'UQ_personnel_matricule', cols: ['matricule'] },
  { table: 'equipment', name: 'UQ_equipment_inventory_number', cols: ['inventory_number'] },
  { table: 'consumables', name: 'UQ_consumables_code', cols: ['code'] },
  { table: 'accounting_documents', name: 'UQ_documents_number', cols: ['number'] },
  { table: 'reference_values', name: 'UQ_reference_values_type_code', cols: ['reference_type', 'code'] },
];

export function generateSqlServerDatabaseScript({ db, includeData = true, databaseName = 'GEMI' }) {
  const lines = [];

  // UTF-8 BOM so SSMS opens without encoding questions
  lines.push(`\uFEFF-- =============================================================================`);
  lines.push(`-- LOGECI / GEMI - Script de Déploiement Microsoft SQL Server`);
  lines.push(`-- Logiciel de Gestion des Équipements et Consommables Informatiques`);
  lines.push(`-- Généré le : ${new Date().toISOString()}`);
  lines.push(`-- Mode : ${includeData ? 'Schéma complet + Données actuelles' : 'Schéma vierge avec données initiales'}`);
  lines.push(`-- Base cible : [${databaseName}]`);
  lines.push(`-- =============================================================================`);
  lines.push(``);
  lines.push(`SET NOCOUNT ON;`);
  lines.push(`SET XACT_ABORT ON;`);
  lines.push(`GO`);
  lines.push(``);

  // 1. Database Creation
  lines.push(`-- 1. Création de la base de données`);
  lines.push(`IF NOT EXISTS (SELECT 1 FROM sys.databases WHERE name = N'${databaseName}')`);
  lines.push(`BEGIN`);
  lines.push(`    PRINT 'Création de la base de données [${databaseName}]...';`);
  lines.push(`    CREATE DATABASE [${databaseName}] COLLATE French_CI_AS;`);
  lines.push(`END`);
  lines.push(`GO`);
  lines.push(``);
  lines.push(`USE [${databaseName}];`);
  lines.push(`GO`);
  lines.push(``);
  lines.push(`-- Configuration de l'isolation pour éviter les verrous de lecture`);
  lines.push(`IF (SELECT is_read_committed_snapshot_on FROM sys.databases WHERE name = N'${databaseName}') = 0`);
  lines.push(`BEGIN`);
  lines.push(`    ALTER DATABASE [${databaseName}] SET READ_COMMITTED_SNAPSHOT ON;`);
  lines.push(`END`);
  lines.push(`GO`);
  lines.push(``);

  // 2. Table Creation
  lines.push(`-- 2. Création des tables`);
  for (const table of TABLES_ORDER) {
    const cols = db.prepare(`PRAGMA table_info("${table}")`).all();
    if (cols.length === 0) continue;

    const pkCols = cols.filter(c => c.pk > 0).sort((a, b) => a.pk - b.pk).map(c => c.name);
    const hasSyncCols = SYNC_TRACKED_TABLES.includes(table);

    lines.push(`-- Table: [${table}]`);
    lines.push(`IF OBJECT_ID(N'[dbo].[${table}]', N'U') IS NULL`);
    lines.push(`BEGIN`);
    lines.push(`    CREATE TABLE [dbo].[${table}] (`);

    const colDefs = cols.map(c => `        ${getSqlServerColumnDef(table, c)}`);

    if (hasSyncCols) {
      colDefs.push(`        [__modified_at] DATETIME2(3) NOT NULL CONSTRAINT [DF_gemi_${table}_mod] DEFAULT SYSUTCDATETIME()`);
      colDefs.push(`        [__deleted] BIT NOT NULL CONSTRAINT [DF_gemi_${table}_del] DEFAULT 0`);
    }

    if (pkCols.length > 0) {
      const pkName = `PK_${table}`;
      colDefs.push(`        CONSTRAINT [${pkName}] PRIMARY KEY CLUSTERED (${pkCols.map(c => `[${c}]`).join(', ')})`);
    }

    lines.push(colDefs.join(',\n'));
    lines.push(`    );`);
    lines.push(`    PRINT 'Table [dbo].[${table}] créée avec succès.';`);
    lines.push(`END`);
    lines.push(`GO`);
    lines.push(``);
  }

  // 3. Unique Constraints
  lines.push(`-- 3. Contraintes d'unicité`);
  for (const uq of UNIQUE_CONSTRAINTS) {
    lines.push(`IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'${uq.name}' AND object_id = OBJECT_ID(N'[dbo].[${uq.table}]'))`);
    lines.push(`BEGIN`);
    lines.push(`    ALTER TABLE [dbo].[${uq.table}] ADD CONSTRAINT [${uq.name}] UNIQUE (${uq.cols.map(c => `[${c}]`).join(', ')});`);
    lines.push(`END`);
    lines.push(`GO`);
  }
  lines.push(``);

  // 4. Triggers for sync recency
  lines.push(`-- 4. Déclencheurs (Triggers) de traçabilité pour la synchronisation`);
  for (const table of SYNC_TRACKED_TABLES) {
    const cols = db.prepare(`PRAGMA table_info("${table}")`).all();
    const pkCols = cols.filter(c => c.pk > 0).sort((a, b) => a.pk - b.pk).map(c => c.name);
    if (pkCols.length === 0) continue;

    const joinCondition = pkCols.map(c => `t.[${c}] = i.[${c}]`).join(' AND ');

    lines.push(`CREATE OR ALTER TRIGGER [dbo].[TR_gemi_${table}_touch]`);
    lines.push(`ON [dbo].[${table}]`);
    lines.push(`AFTER UPDATE`);
    lines.push(`AS`);
    lines.push(`BEGIN`);
    lines.push(`    SET NOCOUNT ON;`);
    lines.push(`    IF TRIGGER_NESTLEVEL() > 1 RETURN;`);
    lines.push(`    IF NOT UPDATE([__modified_at])`);
    lines.push(`    BEGIN`);
    lines.push(`        UPDATE t`);
    lines.push(`        SET [__modified_at] = SYSUTCDATETIME()`);
    lines.push(`        FROM [dbo].[${table}] t`);
    lines.push(`        INNER JOIN inserted i ON ${joinCondition};`);
    lines.push(`    END`);
    lines.push(`END`);
    lines.push(`GO`);
    lines.push(``);
  }

  // 5. Performance Indexes
  lines.push(`-- 5. Index de performance`);
  const indexes = [
    { table: 'equipment', name: 'idx_equipment_inventory_number', cols: ['inventory_number'] },
    { table: 'equipment', name: 'idx_equipment_category', cols: ['category_id'] },
    { table: 'equipment', name: 'idx_equipment_custodian', cols: ['custodian_unit_id'] },
    { table: 'equipment', name: 'idx_equipment_location', cols: ['location_id'] },
    { table: 'equipment', name: 'idx_equipment_parent_lot', cols: ['parent_lot_number'] },
    { table: 'equipment_components', name: 'idx_equipment_components_equipment', cols: ['equipment_id', 'is_active', 'sort_order'] },
    { table: 'equipment_components', name: 'idx_equipment_components_serial', cols: ['serial_number'] },
    { table: 'equipment_components', name: 'idx_equipment_components_inv', cols: ['inventory_number'] },
    { table: 'consumables', name: 'idx_consumables_code', cols: ['code'] },
    { table: 'consumable_receipts', name: 'idx_consumable_receipts_article', cols: ['consumable_id', 'receipt_date'] },
    { table: 'consumable_movements', name: 'idx_consumable_movements_article', cols: ['consumable_id', 'occurred_at'] },
    { table: 'personnel', name: 'idx_personnel_unit', cols: ['organizational_unit_id'] },
    { table: 'personnel', name: 'idx_personnel_matricule', cols: ['matricule'] },
    { table: 'accounting_documents', name: 'idx_documents_type', cols: ['type'] },
    { table: 'accounting_documents', name: 'idx_documents_number', cols: ['number'] },
    { table: 'accounting_documents', name: 'idx_documents_status', cols: ['status'] },
    { table: 'accounting_document_lines', name: 'idx_doc_lines_document', cols: ['document_id', 'line_order'] },
    { table: 'accounting_movements', name: 'idx_movements_document', cols: ['document_id'] },
    { table: 'accounting_movements', name: 'idx_movements_equipment', cols: ['equipment_id'] },
    { table: 'maintenance_cases', name: 'idx_maintenance_cases_equipment', cols: ['equipment_id', 'status'] },
    { table: 'audit_logs', name: 'idx_audit_logs_created', cols: ['created_at'] },
  ];

  for (const idx of indexes) {
    lines.push(`IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'${idx.name}' AND object_id = OBJECT_ID(N'[dbo].[${idx.table}]'))`);
    lines.push(`BEGIN`);
    lines.push(`    CREATE NONCLUSTERED INDEX [${idx.name}] ON [dbo].[${idx.table}] (${idx.cols.map(c => `[${c}]`).join(', ')});`);
    lines.push(`END`);
    lines.push(`GO`);
  }
  lines.push(``);

  // 6. Data Population (either live snapshot or clean seeds)
  lines.push(`-- 6. Chargement des données`);
  lines.push(`PRINT 'Démarrage du chargement des données...';`);
  lines.push(`EXEC sp_msforeachtable 'ALTER TABLE ? NOCHECK CONSTRAINT ALL';`);
  lines.push(`GO`);
  lines.push(``);

  // Local secrets (session key, SQL Server password key and encrypted password), login
  // lockouts and sync bookkeeping are never written into an SQL file (same rule as the sync).
  const NEVER_EXPORTED = ['app_secrets', 'security_lockouts', 'sync_config', 'sync_runs'];
  const tablesToExport = includeData
    ? TABLES_ORDER.filter(t => !NEVER_EXPORTED.includes(t))
    : ['organization_profile', 'users', 'ranks', 'equipment_categories', 'consumable_categories', 'settings', 'organizational_units', 'warehouses', 'storage_locations'];

  for (const table of tablesToExport) {
    const cols = db.prepare(`PRAGMA table_info("${table}")`).all();
    const colNames = cols.map(c => c.name);
    const rows = db.prepare(`SELECT * FROM "${table}"`).all();
    if (rows.length === 0) continue;

    const hasSyncCols = SYNC_TRACKED_TABLES.includes(table);
    const isIdentity = table === 'sync_runs';

    lines.push(`-- Données pour [${table}] (${rows.length} lignes)`);
    if (isIdentity) lines.push(`SET IDENTITY_INSERT [dbo].[${table}] ON;`);

    // Insert in chunks of 50
    const chunkSize = 50;
    for (let i = 0; i < rows.length; i += chunkSize) {
      const chunk = rows.slice(i, i + chunkSize);
      const insertCols = [...colNames];
      if (hasSyncCols) {
        insertCols.push('__modified_at', '__deleted');
      }

      lines.push(`INSERT INTO [dbo].[${table}] (${insertCols.map(c => `[${c}]`).join(', ')})`);
      lines.push(`VALUES`);

      const valueRows = chunk.map((row, rIdx) => {
        const vals = colNames.map(col => sqlServerLiteral(row[col]));
        if (hasSyncCols) {
          vals.push('SYSUTCDATETIME()', '0');
        }
        return `    (${vals.join(', ')})${rIdx === chunk.length - 1 ? ';' : ','}`;
      });

      lines.push(valueRows.join('\n'));
    }

    if (isIdentity) lines.push(`SET IDENTITY_INSERT [dbo].[${table}] OFF;`);
    lines.push(`PRINT 'Données insérées pour [${table}] (${rows.length} lignes).';`);
    lines.push(`GO`);
    lines.push(``);
  }

  // 7. Foreign Key Constraints
  lines.push(`-- 7. Contraintes d'intégrité référentielle (Clés Étrangères)`);
  const foreignKeys = [
    { from: 'organizational_units', col: 'parent_id', to: 'organizational_units', toCol: 'id', onDel: 'NO ACTION' },
    { from: 'warehouses', col: 'organizational_unit_id', to: 'organizational_units', toCol: 'id', onDel: 'CASCADE' },
    { from: 'storage_locations', col: 'warehouse_id', to: 'warehouses', toCol: 'id', onDel: 'CASCADE' },
    { from: 'personnel', col: 'rank_id', to: 'ranks', toCol: 'id', onDel: 'SET NULL' },
    { from: 'personnel', col: 'organizational_unit_id', to: 'organizational_units', toCol: 'id', onDel: 'SET NULL' },
    { from: 'personnel', col: 'position_id', to: 'positions', toCol: 'id', onDel: 'SET NULL' },
    { from: 'personnel', col: 'job_post_id', to: 'job_posts', toCol: 'id', onDel: 'SET NULL' },
    { from: 'consumables', col: 'category_id', to: 'consumable_categories', toCol: 'id', onDel: 'SET NULL' },
    { from: 'consumables', col: 'warehouse_id', to: 'warehouses', toCol: 'id', onDel: 'SET NULL' },
    { from: 'equipment', col: 'category_id', to: 'equipment_categories', toCol: 'id', onDel: 'NO ACTION' },
    { from: 'equipment', col: 'accounting_unit_id', to: 'organizational_units', toCol: 'id', onDel: 'NO ACTION' },
    { from: 'equipment', col: 'custodian_unit_id', to: 'organizational_units', toCol: 'id', onDel: 'NO ACTION' },
    { from: 'equipment', col: 'location_id', to: 'storage_locations', toCol: 'id', onDel: 'NO ACTION' },
    { from: 'equipment_management_history', col: 'equipment_id', to: 'equipment', toCol: 'id', onDel: 'CASCADE' },
    { from: 'equipment_management_history', col: 'old_unit_id', to: 'organizational_units', toCol: 'id', onDel: 'SET NULL' },
    { from: 'equipment_management_history', col: 'new_unit_id', to: 'organizational_units', toCol: 'id', onDel: 'SET NULL' },
    { from: 'equipment_management_history', col: 'warehouse_id', to: 'warehouses', toCol: 'id', onDel: 'SET NULL' },
    { from: 'equipment_components', col: 'equipment_id', to: 'equipment', toCol: 'id', onDel: 'CASCADE' },
    { from: 'accounting_documents', col: 'source_unit_id', to: 'organizational_units', toCol: 'id', onDel: 'NO ACTION' },
    { from: 'accounting_documents', col: 'target_unit_id', to: 'organizational_units', toCol: 'id', onDel: 'NO ACTION' },
    { from: 'accounting_document_snapshots', col: 'document_id', to: 'accounting_documents', toCol: 'id', onDel: 'CASCADE' },
    { from: 'accounting_document_lines', col: 'document_id', to: 'accounting_documents', toCol: 'id', onDel: 'CASCADE' },
    { from: 'accounting_document_lines', col: 'equipment_id', to: 'equipment', toCol: 'id', onDel: 'SET NULL' },
    { from: 'accounting_document_lines', col: 'consumable_id', to: 'consumables', toCol: 'id', onDel: 'SET NULL' },
    { from: 'accounting_movements', col: 'document_id', to: 'accounting_documents', toCol: 'id', onDel: 'CASCADE' },
    { from: 'accounting_movements', col: 'equipment_id', to: 'equipment', toCol: 'id', onDel: 'NO ACTION' },
    { from: 'journal_c13', col: 'movement_id', to: 'accounting_movements', toCol: 'id', onDel: 'CASCADE' },
    { from: 'maintenance_cases', col: 'equipment_id', to: 'equipment', toCol: 'id', onDel: 'CASCADE' },
    { from: 'maintenance_case_events', col: 'case_id', to: 'maintenance_cases', toCol: 'id', onDel: 'CASCADE' },
    { from: 'acquisition_order_lines', col: 'order_id', to: 'acquisition_orders', toCol: 'id', onDel: 'CASCADE' },
    { from: 'acquisition_order_lines', col: 'source_receipt_id', to: 'consumable_receipts', toCol: 'id', onDel: 'SET NULL' },
    { from: 'consumable_receipts', col: 'acquisition_order_id', to: 'acquisition_orders', toCol: 'id', onDel: 'SET NULL' },
    { from: 'acquisition_order_equipment', col: 'order_id', to: 'acquisition_orders', toCol: 'id', onDel: 'CASCADE' },
    { from: 'acquisition_order_equipment', col: 'equipment_id', to: 'equipment', toCol: 'id', onDel: 'CASCADE' },
    { from: 'acquisition_attachments', col: 'order_id', to: 'acquisition_orders', toCol: 'id', onDel: 'CASCADE' },
  ];

  for (const fk of foreignKeys) {
    const fkName = `FK_${fk.from}_${fk.col}`;
    lines.push(`IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'${fkName}')`);
    lines.push(`BEGIN`);
    lines.push(`    ALTER TABLE [dbo].[${fk.from}] WITH CHECK ADD CONSTRAINT [${fkName}]`);
    lines.push(`    FOREIGN KEY ([${fk.col}]) REFERENCES [dbo].[${fk.to}] ([${fk.toCol}])`);
    if (fk.onDel && fk.onDel !== 'NO ACTION') {
      lines.push(`    ON DELETE ${fk.onDel};`);
    } else {
      lines.push(`    ;`);
    }
    lines.push(`END`);
    lines.push(`GO`);
  }
  lines.push(``);

  lines.push(`-- Réactivation de la vérification de toutes les contraintes`);
  lines.push(`EXEC sp_msforeachtable 'ALTER TABLE ? WITH CHECK CHECK CONSTRAINT ALL';`);
  lines.push(`GO`);
  lines.push(``);
  lines.push(`PRINT '=============================================================================';`);
  lines.push(`PRINT 'Déploiement SQL Server terminé avec succès ! Base de données prête pour GEMI.';`);
  lines.push(`PRINT '=============================================================================';`);
  lines.push(`GO`);

  return lines.join('\n');
}

export function generatePowerShellDeployScript({ databaseName = 'GEMI' }) {
  return `# =============================================================================
# LOGECI / GEMI - Script de Déploiement Automatisé Microsoft SQL Server
# =============================================================================
[CmdletBinding()]
param(
    [Parameter(Position=0)]
    [string]$Server = "localhost",

    [Parameter(Position=1)]
    [string]$Database = "${databaseName}",

    [Parameter(Position=2)]
    [string]$SqlFile = "GEMI_SQLServer_Full_Snapshot.sql",

    [Parameter()]
    [string]$Username,

    [Parameter()]
    [string]$Password,

    [Parameter()]
    [switch]$UseWindowsAuth
)

$ErrorActionPreference = "Stop"
Write-Host ""
Write-Host "=====================================================================" -ForegroundColor Cyan
Write-Host "   LOGECI / GEMI - Déploiement Base de Données Microsoft SQL Server  " -ForegroundColor White
Write-Host "=====================================================================" -ForegroundColor Cyan
Write-Host ""

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$resolvedSqlFile = Join-Path $scriptDir $SqlFile

if (-not (Test-Path $resolvedSqlFile)) {
    # Try looking for clean schema if full not found
    $fallbackFile = Join-Path $scriptDir "GEMI_SQLServer_Clean_Schema.sql"
    if (Test-Path $fallbackFile) {
        $resolvedSqlFile = $fallbackFile
    } else {
        Write-Error "Fichier SQL introuvable : $resolvedSqlFile"
        return
    }
}

# If server is default localhost, ask user for confirmation or custom server
if ($PSCmdlet.MyInvocation.BoundParameters.Count -eq 0) {
    $inputServer = Read-Host "Entrez le nom ou l'IP du serveur SQL Server (par défaut: localhost ou .\\SQLEXPRESS)"
    if ($inputServer) { $Server = $inputServer }

    $authChoice = Read-Host "Type d'authentification ? [1] Authentification Windows (par défaut)  [2] Identifiant SQL (sa)"
    if ($authChoice -eq "2") {
        $Username = Read-Host "Nom d'utilisateur SQL (ex: sa)"
        $Password = Read-Host -AsSecureString "Mot de passe"
        $BSTR = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($Password)
        $Password = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($BSTR)
        $UseWindowsAuth = $false
    } else {
        $UseWindowsAuth = $true
    }
}

Write-Host "Connexion au serveur : $Server ..." -ForegroundColor Yellow
Write-Host "Base de données cible : $Database" -ForegroundColor Yellow
Write-Host "Fichier script : $resolvedSqlFile" -ForegroundColor Yellow
Write-Host ""

# Check sqlcmd availability
$hasSqlCmd = $null -ne (Get-Command "sqlcmd" -ErrorAction SilentlyContinue)

if ($hasSqlCmd) {
    Write-Host "Utilisation de l'outil sqlcmd officiel..." -ForegroundColor Green
    if ($UseWindowsAuth -or [string]::IsNullOrEmpty($Username)) {
        & sqlcmd -S $Server -i "$resolvedSqlFile" -b
    } else {
        & sqlcmd -S $Server -U "$Username" -P "$Password" -i "$resolvedSqlFile" -b
    }

    if ($LASTEXITCODE -eq 0) {
        Write-Host ""
        Write-Host "=====================================================================" -ForegroundColor Green
        Write-Host "   SUCCÈS : La base SQL Server '$Database' est déployée avec succès !" -ForegroundColor Green
        Write-Host "=====================================================================" -ForegroundColor Green
        Write-Host ""
        Write-Host "Pour connecter GEMI à ce serveur :" -ForegroundColor White
        Write-Host "  1. Ouvrez l'application GEMI" -ForegroundColor White
        Write-Host "  2. Allez dans Paramètres -> Base SQL Server et synchronisation" -ForegroundColor White
        Write-Host "  3. Renseignez :" -ForegroundColor White
        Write-Host "     - Serveur        : $Server" -ForegroundColor Cyan
        Write-Host "     - Base de données: $Database" -ForegroundColor Cyan
        if (-not $UseWindowsAuth) {
            Write-Host "     - Identifiant    : $Username" -ForegroundColor Cyan
        }
        Write-Host "  4. Cliquez sur 'Tester la connexion' puis 'Enregistrer'" -ForegroundColor White
        Write-Host ""
    } else {
        Write-Host "Erreur lors de l'exécution du script SQL (Code de sortie: $LASTEXITCODE)." -ForegroundColor Red
    }
} else {
    Write-Host "sqlcmd non détecté, tentative via le client .NET System.Data.SqlClient..." -ForegroundColor Yellow
    $connString = if ($UseWindowsAuth -or [string]::IsNullOrEmpty($Username)) {
        "Server=$Server;Integrated Security=True;TrustServerCertificate=True;"
    } else {
        "Server=$Server;User Id=$Username;Password=$Password;TrustServerCertificate=True;"
    }

    $connection = New-Object System.Data.SqlClient.SqlConnection($connString)
    try {
        $connection.Open()
        Write-Host "Connexion établie avec succès !" -ForegroundColor Green

        $sqlContent = Get-Content -Path $resolvedSqlFile -Raw -Encoding UTF8
        # Split by GO batches
        $batches = [System.Text.RegularExpressions.Regex]::Split($sqlContent, "^\\s*GO\\s*$", [System.Text.RegularExpressions.RegexOptions]::Multiline -bor [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)

        $total = $batches.Count
        $current = 0
        foreach ($batch in $batches) {
            $current++
            $trimmed = $batch.Trim()
            if ($trimmed.Length -eq 0) { continue }
            $cmd = $connection.CreateCommand()
            $cmd.CommandText = $trimmed
            $cmd.CommandTimeout = 300
            try {
                [void]$cmd.ExecuteNonQuery()
            } catch {
                Write-Warning "Avertissement sur le lot $current / $total : $($_.Exception.Message)"
            }
        }
        Write-Host ""
        Write-Host "Déploiement .NET terminé avec succès !" -ForegroundColor Green
    } catch {
        Write-Error "Échec de connexion ou d'exécution : $($_.Exception.Message)"
    } finally {
        if ($connection.State -eq [System.Data.ConnectionState]::Open) {
            $connection.Close()
        }
    }
}
`;
}

export function generateBatchDeployScript() {
  return `@echo off
chcp 65001 > nul
title LOGECI / GEMI - Déploiement SQL Server
echo =====================================================================
echo    LOGECI / GEMI - Déploiement Base de Données Microsoft SQL Server
echo =====================================================================
echo.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy_to_sqlserver.ps1"
echo.
pause
`;
}

export function generateInstructionsText({ databaseName = 'GEMI' }) {
  return `===============================================================================
LOGECI / GEMI - GUIDE DE DÉPLOIEMENT MICROSOFT SQL SERVER
دليل نشر قاعدة بيانات LOGECI على خادم Microsoft SQL Server
===============================================================================

Ce pack contient tout le nécessaire pour déployer et connecter la base de données
LOGECI (Gestion des Équipements et Consommables Informatiques) sur votre serveur SQL Server.

Contenu du pack :
-----------------
1. GEMI_SQLServer_Full_Snapshot.sql :
   Script complet contenant le schéma T-SQL natif et TOUTES vos données actuelles
   (matériels, stocks, documents C11, C12, C13, utilisateurs, historiques).

2. GEMI_SQLServer_Clean_Schema.sql :
   Script vierge contenant le schéma T-SQL et les données de référence initiales
   (pour une installation neuve sans reprendre les données existantes).

3. deploy_to_sqlserver.ps1 :
   Script PowerShell d'automatisation du déploiement en une seule commande.

4. deploy.bat :
   Double-cliquez pour lancer le déploiement interactif sous Windows.


MÉTHODE 1 : DÉPLOIEMENT VIA SQL SERVER MANAGEMENT STUDIO (SSMS) (Recommandé)
-----------------------------------------------------------------------------
1. Ouvrez Microsoft SQL Server Management Studio (SSMS) ou Azure Data Studio.
2. Connectez-vous à votre instance SQL Server (ex: localhost, SRV-SQL01, etc.).
3. Ouvrez le fichier "GEMI_SQLServer_Full_Snapshot.sql" (Fichier -> Ouvrir -> Fichier).
4. Cliquez sur "Exécuter" ou appuyez sur [F5].
5. Le script crée automatiquement la base [${databaseName}], toutes les tables,
   les déclencheurs de synchronisation, les index et importe l'intégralité des données.


MÉTHODE 2 : DÉPLOIEMENT AUTOMATIQUE EN UN CLIC (Script Windows)
----------------------------------------------------------------
1. Double-cliquez sur "deploy.bat" ou ouvrez PowerShell dans ce dossier :
      .\\deploy_to_sqlserver.ps1
2. Renseignez le nom du serveur et choisissez le mode d'authentification.
3. Le script effectue le déploiement et vous affiche les paramètres de connexion.


MÉTHODE 3 : DÉPLOIEMENT EN LIGNE DE COMMANDE (sqlcmd)
------------------------------------------------------
Avec authentification Windows :
   sqlcmd -S localhost -i GEMI_SQLServer_Full_Snapshot.sql

Avec authentification SQL (sa) :
   sqlcmd -S localhost -U sa -P VotreMotDePasse -i GEMI_SQLServer_Full_Snapshot.sql


COMMENT CONNECTER L'APPLICATION GEMI AU SERVEUR :
-------------------------------------------------
Une fois la base déployée sur le serveur :
1. Connectez-vous à l'application GEMI (en tant qu'administrateur).
2. Ouvrez la page "Paramètres" -> onglet "Base SQL Server et synchronisation".
3. Renseignez vos informations de connexion :
   - Serveur         : Nom ou adresse IP de votre serveur SQL Server (ex: SRV-SQL01 ou 192.168.1.50)
   - Instance        : (Laissez vide ou indiquez SQLEXPRESS si applicable)
   - Port            : 1433
   - Base de données : ${databaseName}
   - Identifiant     : Votre utilisateur SQL Server (ou sa)
   - Mot de passe    : Votre mot de passe
4. Cliquez sur "Tester la connexion" : un message vert confirme la liaison.
5. Cliquez sur "Enregistrer".
6. Cochez "Activer la synchronisation avec SQL Server" et choisissez la direction :
   - SQLite -> SQL Server (Miroir)
   - SQL Server -> SQLite (Récupération)
   - Dans les deux sens (Fusion bidirectionnelle automatique)

L'application est maintenant connectée et synchronisée avec votre serveur SQL Server !
===============================================================================
`;
}

// Build the full zip deployment bundle
export async function buildDeploymentZip({ db, databaseName = 'GEMI' }) {
  const zip = new JSZip();

  const fullSql = generateSqlServerDatabaseScript({ db, includeData: true, databaseName });
  const cleanSql = generateSqlServerDatabaseScript({ db, includeData: false, databaseName });
  const ps1Script = generatePowerShellDeployScript({ databaseName });
  const batScript = generateBatchDeployScript();
  const instructions = generateInstructionsText({ databaseName });

  zip.file('GEMI_SQLServer_Full_Snapshot.sql', fullSql);
  zip.file('GEMI_SQLServer_Clean_Schema.sql', cleanSql);
  zip.file('deploy_to_sqlserver.ps1', ps1Script);
  zip.file('deploy.bat', batScript);
  zip.file('GUIDE_DEPLOIEMENT_SQLSERVER.txt', instructions);

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });

  return {
    buffer,
    fullSql,
    cleanSql,
    ps1Script,
    batScript,
    instructions,
  };
}
