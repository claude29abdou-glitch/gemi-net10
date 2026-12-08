using System.IO.Compression;
using System.Text;
using Microsoft.Data.Sqlite;

namespace GEMI.Modules.Identite.Core.Synchronisation;

/// <summary>
/// Scripts SQL Server à télécharger (ex-lib/sqlserver-generator.js) : base complète avec les données actuelles,
/// schéma vierge avec les données de référence, script PowerShell, lanceur .bat, guide, et le pack ZIP qui les réunit.
/// </summary>
public static class SqlServerScriptGenerator
{
    private sealed record Column(string Name, string Type, bool NotNull, string? Default, int Pk);

    /// <summary>
    /// Correctif par rapport à la version Next.js : une colonne d'une contrainte d'unicité ou d'un index ne peut pas
    /// être en NVARCHAR(MAX) dans SQL Server (le script s'arrêtait sur accounting_documents.number, reference_values…),
    /// et une clé étrangère doit avoir la même longueur que la clé primaire visée (NVARCHAR(128)).
    /// </summary>
    private static string ColumnDef(string table, Column col)
    {
        if (col.Pk == 0 && ForeignKeys.Any(f => f.From == table && f.Col == col.Name)) return $"[{col.Name}] NVARCHAR(128) NULL";
        var definition = BaseColumnDef(table, col);
        var keyed = UniqueConstraints.Any(u => u.Table == table && u.Cols.Contains(col.Name)) || Indexes.Any(i => i.Table == table && i.Cols.Contains(col.Name));
        return keyed ? definition.Replace("NVARCHAR(MAX)", "NVARCHAR(450)") : definition;
    }

    /// <summary>getSqlServerColumnDef : type T-SQL d'une colonne SQLite (d'après son nom, puis son type).</summary>
    private static string BaseColumnDef(string table, Column col)
    {
        var name = col.Name;
        var sqliteType = col.Type.ToUpperInvariant();
        if (col.Pk > 0)
        {
            if (table == "sync_config") return $"[{name}] INT NOT NULL";
            if (table == "sync_runs") return $"[{name}] INT IDENTITY(1,1) NOT NULL";
            return $"[{name}] NVARCHAR(128) NOT NULL";
        }
        if (name == "singleton_key") return $"[{name}] INT NOT NULL CONSTRAINT [DF_{table}_singleton_key] DEFAULT 1";

        if (name == "id" || name.EndsWith("_id") || name.EndsWith("_key") || name.EndsWith("_number") ||
            name is "code" or "matricule" or "type" or "status" or "direction" or "role" or "rule_version" or "scope" or
                "component_type" or "kind" or "intervention_type" or "event_type" or "language_code" or "account_code" or "storage_position")
        {
            return $"[{name}] NVARCHAR(150) NULL";
        }
        if (name.StartsWith("is_") || name.StartsWith("requires_") ||
            name is "must_change_password" or "is_accounting_entity" or "linked_existing_stock" or "enabled" or "encrypt" or "trust_server_certificate")
        {
            return $"[{name}] INT NOT NULL CONSTRAINT [DF_{table}_{name}] DEFAULT {col.Default ?? "0"}";
        }
        if (name.EndsWith("_order") || name is "sort_order" or "file_size" or "port" or "line_order")
        {
            return $"[{name}] INT NOT NULL CONSTRAINT [DF_{table}_{name}] DEFAULT {col.Default ?? "0"}";
        }
        if (name.StartsWith("quantity") || name.EndsWith("_quantity") || name is "quantity" or "stock_quantity" or "minimum_stock")
        {
            return $"[{name}] DECIMAL(18,4) NOT NULL CONSTRAINT [DF_{table}_{name}] DEFAULT 0";
        }
        if (name.EndsWith("_price") || name == "unit_price" || name == "cost" || name.StartsWith("total_") || name.EndsWith("_cost"))
        {
            return $"[{name}] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_{table}_{name}] DEFAULT 0";
        }
        if (name.EndsWith("_rate") || name is "vat_rate" or "discount_rate")
        {
            return $"[{name}] DECIMAL(5,2) NOT NULL CONSTRAINT [DF_{table}_{name}] DEFAULT 0";
        }
        if (name.EndsWith("_at") || name == "configured_at")
        {
            if (name is "created_at" or "updated_at" or "configured_at" or "started_at")
            {
                return $"[{name}] DATETIME2(3) NOT NULL CONSTRAINT [DF_{table}_{name}] DEFAULT SYSUTCDATETIME()";
            }
            return $"[{name}] DATETIME2(3) NULL";
        }
        if (name.Contains("json") || name.Contains("schema") || name.Contains("report") || name.StartsWith("internal_") || name.StartsWith("external_") ||
            name is "notes" or "description" or "details" or "observations" or "fault_description" or "diagnostic" or "work_performed" or
                "parts_replaced" or "accessories" or "payload_json" or "snapshot_json" or "metadata_json" or "metadata_schema" or "summary_json" or
                "source_notes" or "verification_note" or "audit_note" or "backup_directory")
        {
            return $"[{name}] NVARCHAR(MAX) NULL";
        }
        if (name.StartsWith("name_") || name.StartsWith("label_") || name.StartsWith("institution_") || name.StartsWith("unit_") || name.StartsWith("managing_") ||
            name is "designation" or "name" or "title" or "full_name_ar" or "last_name" or "first_name" or "brand" or "model" or "serial_number" or
                "supplier_name" or "invoice_number" or "technician_name" or "depositor_name" or "display_name" or "username" or "password_hash" or
                "file_name" or "file_path" or "nomenclature" or "material_details" or "registration_number")
        {
            var isNotNull = col.NotNull && string.IsNullOrEmpty(col.Default);
            return $"[{name}] NVARCHAR(500) {(isNotNull ? "NOT NULL" : "NULL")}";
        }
        if (sqliteType.Contains("INT")) return $"[{name}] INT NULL";
        if (sqliteType.Contains("REAL") || sqliteType.Contains("FLOA") || sqliteType.Contains("DOUB")) return $"[{name}] DECIMAL(18,2) NULL";
        if (sqliteType.Contains("DATE") || sqliteType.Contains("TIME")) return $"[{name}] DATETIME2(3) NULL";
        return $"[{name}] NVARCHAR(MAX) NULL";
    }

    /// <summary>sqlServerLiteral : valeur SQLite écrite en littéral T-SQL.</summary>
    public static string Literal(object? value) => value switch
    {
        null or DBNull => "NULL",
        double d when double.IsNaN(d) => "NULL",
        double d => SyncValues.JsNumber(d),
        long or int => Convert.ToString(value, System.Globalization.CultureInfo.InvariantCulture)!,
        bool b => b ? "1" : "0",
        byte[] bytes => "0x" + Convert.ToHexStringLower(bytes),
        _ => "N'" + Convert.ToString(value, System.Globalization.CultureInfo.InvariantCulture)!.Replace("'", "''") + "'",
    };

    /// <summary>Tables dans l'ordre de création.</summary>
    public static readonly string[] TablesOrder =
    [
        "organization_profile", "users", "ranks", "positions", "job_posts", "equipment_categories", "consumable_categories",
        "reference_values", "settings", "app_secrets", "audit_logs", "organizational_units", "personnel", "warehouses",
        "storage_locations", "consumables", "equipment", "equipment_management_history", "equipment_components",
        "accounting_documents", "accounting_document_snapshots", "accounting_document_lines", "accounting_movements",
        "journal_c13", "personnel_assignment_history", "equipment_assignments", "consumable_receipts", "consumable_movements",
        "maintenance_interventions", "maintenance_cases", "maintenance_case_events", "acquisition_orders",
        "acquisition_order_lines", "acquisition_order_equipment", "acquisition_attachments", "security_lockouts",
        "sync_config", "sync_runs",
    ];

    /// <summary>Tables qui portent les colonnes et déclencheurs de synchronisation.</summary>
    public static readonly string[] SyncTrackedTables =
        TablesOrder.Where(t => t is not ("sync_config" or "sync_runs" or "app_secrets" or "security_lockouts")).ToArray();

    private static readonly (string Table, string Name, string[] Cols)[] UniqueConstraints =
    [
        ("organization_profile", "UQ_organization_profile_singleton", ["singleton_key"]),
        ("users", "UQ_users_username", ["username"]),
        ("ranks", "UQ_ranks_code", ["code"]),
        ("organizational_units", "UQ_org_units_code", ["code"]),
        ("warehouses", "UQ_warehouses_code", ["code"]),
        ("storage_locations", "UQ_storage_locations_code", ["code"]),
        ("equipment_categories", "UQ_equip_categories_code", ["code"]),
        ("consumable_categories", "UQ_consum_categories_code", ["code"]),
        ("positions", "UQ_positions_code", ["code"]),
        ("job_posts", "UQ_job_posts_code", ["code"]),
        ("personnel", "UQ_personnel_matricule", ["matricule"]),
        ("equipment", "UQ_equipment_inventory_number", ["inventory_number"]),
        ("consumables", "UQ_consumables_code", ["code"]),
        ("accounting_documents", "UQ_documents_number", ["number"]),
        ("reference_values", "UQ_reference_values_type_code", ["reference_type", "code"]),
    ];

    private static readonly (string Table, string Name, string[] Cols)[] Indexes =
    [
        ("equipment", "idx_equipment_inventory_number", ["inventory_number"]),
        ("equipment", "idx_equipment_category", ["category_id"]),
        ("equipment", "idx_equipment_custodian", ["custodian_unit_id"]),
        ("equipment", "idx_equipment_location", ["location_id"]),
        ("equipment", "idx_equipment_parent_lot", ["parent_lot_number"]),
        ("equipment_components", "idx_equipment_components_equipment", ["equipment_id", "is_active", "sort_order"]),
        ("equipment_components", "idx_equipment_components_serial", ["serial_number"]),
        ("equipment_components", "idx_equipment_components_inv", ["inventory_number"]),
        ("consumables", "idx_consumables_code", ["code"]),
        ("consumable_receipts", "idx_consumable_receipts_article", ["consumable_id", "receipt_date"]),
        ("consumable_movements", "idx_consumable_movements_article", ["consumable_id", "occurred_at"]),
        ("personnel", "idx_personnel_unit", ["organizational_unit_id"]),
        ("personnel", "idx_personnel_matricule", ["matricule"]),
        ("accounting_documents", "idx_documents_type", ["type"]),
        ("accounting_documents", "idx_documents_number", ["number"]),
        ("accounting_documents", "idx_documents_status", ["status"]),
        ("accounting_document_lines", "idx_doc_lines_document", ["document_id", "line_order"]),
        ("accounting_movements", "idx_movements_document", ["document_id"]),
        ("accounting_movements", "idx_movements_equipment", ["equipment_id"]),
        ("maintenance_cases", "idx_maintenance_cases_equipment", ["equipment_id", "status"]),
        ("audit_logs", "idx_audit_logs_created", ["created_at"]),
    ];

    private static readonly (string From, string Col, string To, string ToCol, string OnDel)[] ForeignKeys =
    [
        ("organizational_units", "parent_id", "organizational_units", "id", "NO ACTION"),
        ("warehouses", "organizational_unit_id", "organizational_units", "id", "CASCADE"),
        ("storage_locations", "warehouse_id", "warehouses", "id", "CASCADE"),
        ("personnel", "rank_id", "ranks", "id", "SET NULL"),
        ("personnel", "organizational_unit_id", "organizational_units", "id", "SET NULL"),
        ("personnel", "position_id", "positions", "id", "SET NULL"),
        ("personnel", "job_post_id", "job_posts", "id", "SET NULL"),
        ("consumables", "category_id", "consumable_categories", "id", "SET NULL"),
        ("consumables", "warehouse_id", "warehouses", "id", "SET NULL"),
        ("equipment", "category_id", "equipment_categories", "id", "NO ACTION"),
        ("equipment", "accounting_unit_id", "organizational_units", "id", "NO ACTION"),
        ("equipment", "custodian_unit_id", "organizational_units", "id", "NO ACTION"),
        ("equipment", "location_id", "storage_locations", "id", "NO ACTION"),
        ("equipment_management_history", "equipment_id", "equipment", "id", "CASCADE"),
        ("equipment_management_history", "old_unit_id", "organizational_units", "id", "SET NULL"),
        ("equipment_management_history", "new_unit_id", "organizational_units", "id", "SET NULL"),
        ("equipment_management_history", "warehouse_id", "warehouses", "id", "SET NULL"),
        ("equipment_components", "equipment_id", "equipment", "id", "CASCADE"),
        ("accounting_documents", "source_unit_id", "organizational_units", "id", "NO ACTION"),
        ("accounting_documents", "target_unit_id", "organizational_units", "id", "NO ACTION"),
        ("accounting_document_snapshots", "document_id", "accounting_documents", "id", "CASCADE"),
        ("accounting_document_lines", "document_id", "accounting_documents", "id", "CASCADE"),
        ("accounting_document_lines", "equipment_id", "equipment", "id", "SET NULL"),
        ("accounting_document_lines", "consumable_id", "consumables", "id", "SET NULL"),
        ("accounting_movements", "document_id", "accounting_documents", "id", "CASCADE"),
        ("accounting_movements", "equipment_id", "equipment", "id", "NO ACTION"),
        ("journal_c13", "movement_id", "accounting_movements", "id", "CASCADE"),
        ("maintenance_cases", "equipment_id", "equipment", "id", "CASCADE"),
        ("maintenance_case_events", "case_id", "maintenance_cases", "id", "CASCADE"),
        ("acquisition_order_lines", "order_id", "acquisition_orders", "id", "CASCADE"),
        ("acquisition_order_lines", "source_receipt_id", "consumable_receipts", "id", "SET NULL"),
        ("consumable_receipts", "acquisition_order_id", "acquisition_orders", "id", "SET NULL"),
        ("acquisition_order_equipment", "order_id", "acquisition_orders", "id", "CASCADE"),
        ("acquisition_order_equipment", "equipment_id", "equipment", "id", "CASCADE"),
        ("acquisition_attachments", "order_id", "acquisition_orders", "id", "CASCADE"),
    ];

    /// <summary>Secrets locaux, verrouillages et suivi de synchronisation : jamais écrits dans un fichier SQL.</summary>
    private static readonly string[] NeverExported = ["app_secrets", "security_lockouts", "sync_config", "sync_runs"];

    private static readonly string[] CleanTables =
        ["organization_profile", "users", "ranks", "equipment_categories", "consumable_categories", "settings", "organizational_units", "warehouses", "storage_locations"];

    private static List<Column> Columns(SqliteConnection db, string table)
    {
        using var command = db.CreateCommand();
        command.CommandText = $"PRAGMA table_info(\"{table}\")";
        using var reader = command.ExecuteReader();
        var columns = new List<Column>();
        while (reader.Read())
        {
            columns.Add(new Column(reader.GetString(1), reader.IsDBNull(2) ? "" : reader.GetString(2), reader.GetInt64(3) != 0,
                reader.IsDBNull(4) ? null : Convert.ToString(reader.GetValue(4), System.Globalization.CultureInfo.InvariantCulture), (int)reader.GetInt64(5)));
        }
        return columns;
    }

    public static string DatabaseScript(SqliteConnection db, bool includeData, string databaseName = "GEMI")
    {
        var lines = new List<string>
        {
            "﻿-- =============================================================================",
            "-- LOGECI / GEMI - Script de Déploiement Microsoft SQL Server",
            "-- Logiciel de Gestion des Équipements et Consommables Informatiques",
            $"-- Généré le : {SyncConfigStore.NowIso()}",
            $"-- Mode : {(includeData ? "Schéma complet + Données actuelles" : "Schéma vierge avec données initiales")}",
            $"-- Base cible : [{databaseName}]",
            "-- =============================================================================",
            "",
            "SET NOCOUNT ON;",
            "SET XACT_ABORT ON;",
            "GO",
            "",
            "-- 1. Création de la base de données",
            $"IF NOT EXISTS (SELECT 1 FROM sys.databases WHERE name = N'{databaseName}')",
            "BEGIN",
            $"    PRINT 'Création de la base de données [{databaseName}]...';",
            $"    CREATE DATABASE [{databaseName}] COLLATE French_CI_AS;",
            "END",
            "GO",
            "",
            $"USE [{databaseName}];",
            "GO",
            "",
            "-- Configuration de l'isolation pour éviter les verrous de lecture",
            $"IF (SELECT is_read_committed_snapshot_on FROM sys.databases WHERE name = N'{databaseName}') = 0",
            "BEGIN",
            $"    ALTER DATABASE [{databaseName}] SET READ_COMMITTED_SNAPSHOT ON;",
            "END",
            "GO",
            "",
            "-- 2. Création des tables",
        };

        foreach (var table in TablesOrder)
        {
            var cols = Columns(db, table);
            if (cols.Count == 0) continue;
            var pkCols = cols.Where(c => c.Pk > 0).OrderBy(c => c.Pk).Select(c => c.Name).ToList();
            var hasSyncCols = SyncTrackedTables.Contains(table);
            lines.Add($"-- Table: [{table}]");
            lines.Add($"IF OBJECT_ID(N'[dbo].[{table}]', N'U') IS NULL");
            lines.Add("BEGIN");
            lines.Add($"    CREATE TABLE [dbo].[{table}] (");
            var defs = cols.Select(c => $"        {ColumnDef(table, c)}").ToList();
            if (hasSyncCols)
            {
                defs.Add($"        [__modified_at] DATETIME2(3) NOT NULL CONSTRAINT [DF_gemi_{table}_mod] DEFAULT SYSUTCDATETIME()");
                defs.Add($"        [__deleted] BIT NOT NULL CONSTRAINT [DF_gemi_{table}_del] DEFAULT 0");
            }
            if (pkCols.Count > 0) defs.Add($"        CONSTRAINT [PK_{table}] PRIMARY KEY CLUSTERED ({string.Join(", ", pkCols.Select(c => $"[{c}]"))})");
            lines.Add(string.Join(",\n", defs));
            lines.Add("    );");
            lines.Add($"    PRINT 'Table [dbo].[{table}] créée avec succès.';");
            lines.Add("END");
            lines.Add("GO");
            lines.Add("");
        }

        lines.Add("-- 3. Contraintes d'unicité");
        foreach (var (table, name, cols) in UniqueConstraints)
        {
            lines.Add($"IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'{name}' AND object_id = OBJECT_ID(N'[dbo].[{table}]'))");
            lines.Add("BEGIN");
            lines.Add($"    ALTER TABLE [dbo].[{table}] ADD CONSTRAINT [{name}] UNIQUE ({string.Join(", ", cols.Select(c => $"[{c}]"))});");
            lines.Add("END");
            lines.Add("GO");
        }
        lines.Add("");

        lines.Add("-- 4. Déclencheurs (Triggers) de traçabilité pour la synchronisation");
        foreach (var table in SyncTrackedTables)
        {
            var pkCols = Columns(db, table).Where(c => c.Pk > 0).OrderBy(c => c.Pk).Select(c => c.Name).ToList();
            if (pkCols.Count == 0) continue;
            var join = string.Join(" AND ", pkCols.Select(c => $"t.[{c}] = i.[{c}]"));
            lines.AddRange([
                $"CREATE OR ALTER TRIGGER [dbo].[TR_gemi_{table}_touch]",
                $"ON [dbo].[{table}]",
                "AFTER UPDATE",
                "AS",
                "BEGIN",
                "    SET NOCOUNT ON;",
                "    IF TRIGGER_NESTLEVEL() > 1 RETURN;",
                "    IF NOT UPDATE([__modified_at])",
                "    BEGIN",
                "        UPDATE t",
                "        SET [__modified_at] = SYSUTCDATETIME()",
                $"        FROM [dbo].[{table}] t",
                $"        INNER JOIN inserted i ON {join};",
                "    END",
                "END",
                "GO",
                "",
            ]);
        }

        lines.Add("-- 5. Index de performance");
        foreach (var (table, name, cols) in Indexes)
        {
            lines.Add($"IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'{name}' AND object_id = OBJECT_ID(N'[dbo].[{table}]'))");
            lines.Add("BEGIN");
            lines.Add($"    CREATE NONCLUSTERED INDEX [{name}] ON [dbo].[{table}] ({string.Join(", ", cols.Select(c => $"[{c}]"))});");
            lines.Add("END");
            lines.Add("GO");
        }
        lines.Add("");

        lines.Add("-- 6. Chargement des données");
        lines.Add("PRINT 'Démarrage du chargement des données...';");
        lines.Add("EXEC sp_msforeachtable 'ALTER TABLE ? NOCHECK CONSTRAINT ALL';");
        lines.Add("GO");
        lines.Add("");

        var tablesToExport = includeData ? TablesOrder.Where(t => !NeverExported.Contains(t)).ToArray() : CleanTables;
        foreach (var table in tablesToExport)
        {
            var colNames = Columns(db, table).Select(c => c.Name).ToList();
            var rows = new List<object?[]>();
            using (var command = db.CreateCommand())
            {
                command.CommandText = $"SELECT * FROM \"{table}\"";
                using var reader = command.ExecuteReader();
                var ordinals = Enumerable.Range(0, reader.FieldCount).ToDictionary(reader.GetName, i => i);
                while (reader.Read()) rows.Add(colNames.Select(c => reader.IsDBNull(ordinals[c]) ? null : reader.GetValue(ordinals[c])).ToArray());
            }
            if (rows.Count == 0) continue;
            var hasSyncCols = SyncTrackedTables.Contains(table);
            var isIdentity = table == "sync_runs";
            lines.Add($"-- Données pour [{table}] ({rows.Count} lignes)");
            if (isIdentity) lines.Add($"SET IDENTITY_INSERT [dbo].[{table}] ON;");
            const int chunkSize = 50;
            for (var i = 0; i < rows.Count; i += chunkSize)
            {
                var chunk = rows.Skip(i).Take(chunkSize).ToList();
                var insertCols = colNames.ToList();
                if (hasSyncCols) insertCols.AddRange(["__modified_at", "__deleted"]);
                lines.Add($"INSERT INTO [dbo].[{table}] ({string.Join(", ", insertCols.Select(c => $"[{c}]"))})");
                lines.Add("VALUES");
                lines.Add(string.Join("\n", chunk.Select((row, r) =>
                {
                    var values = row.Select(Literal).ToList();
                    if (hasSyncCols) values.AddRange(["SYSUTCDATETIME()", "0"]);
                    return $"    ({string.Join(", ", values)}){(r == chunk.Count - 1 ? ";" : ",")}";
                })));
            }
            if (isIdentity) lines.Add($"SET IDENTITY_INSERT [dbo].[{table}] OFF;");
            lines.Add($"PRINT 'Données insérées pour [{table}] ({rows.Count} lignes).';");
            lines.Add("GO");
            lines.Add("");
        }

        lines.Add("-- 7. Contraintes d'intégrité référentielle (Clés Étrangères)");
        foreach (var fk in ForeignKeys)
        {
            var fkName = $"FK_{fk.From}_{fk.Col}";
            var add = $"ALTER TABLE [dbo].[{fk.From}] WITH CHECK ADD CONSTRAINT [{fkName}] FOREIGN KEY ([{fk.Col}]) REFERENCES [dbo].[{fk.To}] ([{fk.ToCol}])";
            lines.Add($"IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'{fkName}')");
            lines.Add("BEGIN");
            if (fk.OnDel == "NO ACTION")
            {
                lines.Add($"    {add};");
            }
            else
            {
                // Correctif : SQL Server refuse certaines actions ON DELETE (« cycles or multiple cascade paths »,
                // erreur 1785) ; la contrainte est alors créée sans action plutôt que d'arrêter le script.
                lines.Add("    BEGIN TRY");
                lines.Add($"        {add} ON DELETE {fk.OnDel};");
                lines.Add("    END TRY");
                lines.Add("    BEGIN CATCH");
                lines.Add("        IF ERROR_NUMBER() NOT IN (1785, 1750) THROW;");
                lines.Add($"        {add};");
                lines.Add("    END CATCH");
            }
            lines.Add("END");
            lines.Add("GO");
        }
        lines.Add("");
        lines.Add("-- Réactivation de la vérification de toutes les contraintes");
        lines.Add("EXEC sp_msforeachtable 'ALTER TABLE ? WITH CHECK CHECK CONSTRAINT ALL';");
        lines.Add("GO");
        lines.Add("");
        lines.Add("PRINT '=============================================================================';");
        lines.Add("PRINT 'Déploiement SQL Server terminé avec succès ! Base de données prête pour GEMI.';");
        lines.Add("PRINT '=============================================================================';");
        lines.Add("GO");
        return string.Join("\n", lines);
    }

    private static string Resource(string name)
    {
        using var stream = typeof(SqlServerScriptGenerator).Assembly.GetManifestResourceStream($"GEMI.SqlServerPack.{name}")
            ?? throw new InvalidOperationException($"Ressource introuvable : {name}");
        using var reader = new StreamReader(stream, Encoding.UTF8);
        return reader.ReadToEnd();
    }

    public static string PowerShellDeployScript(string databaseName = "GEMI") => Resource("deploy_to_sqlserver.ps1").Replace("{{DATABASE}}", databaseName);

    public static string BatchDeployScript() => Resource("deploy.bat");

    public static string InstructionsText(string databaseName = "GEMI") => Resource("GUIDE_DEPLOIEMENT_SQLSERVER.txt").Replace("{{DATABASE}}", databaseName);

    /// <summary>buildDeploymentZip : les deux scripts SQL, le script PowerShell, le lanceur et le guide.</summary>
    public static byte[] DeploymentZip(SqliteConnection db, string databaseName = "GEMI")
    {
        var files = new (string Name, string Content)[]
        {
            ("GEMI_SQLServer_Full_Snapshot.sql", DatabaseScript(db, includeData: true, databaseName)),
            ("GEMI_SQLServer_Clean_Schema.sql", DatabaseScript(db, includeData: false, databaseName)),
            ("deploy_to_sqlserver.ps1", PowerShellDeployScript(databaseName)),
            ("deploy.bat", BatchDeployScript()),
            ("GUIDE_DEPLOIEMENT_SQLSERVER.txt", InstructionsText(databaseName)),
        };
        using var buffer = new MemoryStream();
        using (var zip = new ZipArchive(buffer, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var (name, content) in files)
            {
                var entry = zip.CreateEntry(name, CompressionLevel.SmallestSize);
                using var stream = entry.Open();
                var bytes = new UTF8Encoding(false).GetBytes(content);
                stream.Write(bytes);
            }
        }
        return buffer.ToArray();
    }
}
