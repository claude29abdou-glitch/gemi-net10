using Microsoft.Data.Sqlite;

namespace GEMI.SharedKernel.Persistence;

/// <summary>
/// Création et mise à jour du schéma SQLite de gemi.db, reprise de lib/db.js (et lib/sync/config.js) de la version Next.js :
/// mêmes CREATE TABLE / CREATE INDEX IF NOT EXISTS, mêmes ajouts de colonnes (ensureColumn), dans le même ordre.
/// <para>
/// Le socle est idempotent et rejoué à chaque démarrage, comme lib/db.js : une base neuve est créée entièrement,
/// une base de la version Next.js est reconnue telle quelle (rien n'est recréé ni effacé), une base plus ancienne
/// reçoit les colonnes qui lui manquent.
/// </para>
/// <para>
/// Les évolutions propres à la version .NET s'ajoutent dans <see cref="Migrations"/> avec un numéro croissant ;
/// la version atteinte est gardée dans PRAGMA user_version (la version Next.js ne l'utilise pas).
/// </para>
/// </summary>
public static class SqliteSchema
{
    /// <summary>Version du socle repris de lib/db.js.</summary>
    public const int BaselineVersion = 1;

    /// <summary>Migrations .NET appliquées une seule fois, après le socle (aucune pour l'instant).</summary>
    public static readonly IReadOnlyList<SchemaMigration> Migrations = [];

    public static int CurrentVersion => Migrations.Count == 0 ? BaselineVersion : Migrations.Max(m => m.Version);

    /// <summary>Crée ou complète le schéma, puis applique les migrations .NET en attente. Retourne la version atteinte.</summary>
    public static int Apply(SqliteConnection connection)
    {
        // Ordre de lib/db.js : chaque groupe de colonnes suit le bloc qui crée ses tables.
        ExecuteScript(connection, "01-core.sql");
        EnsureColumns(connection, ColumnsAfter1);
        ExecuteScript(connection, "02-acquisitions.sql");
        EnsureColumns(connection, ColumnsAfter2);
        ExecuteScript(connection, "03-maintenance.sql");
        EnsureColumns(connection, ColumnsAfter3);
        ExecuteScript(connection, "04-lot-indexes.sql");
        ExecuteScript(connection, "05-security-lockouts.sql");
        ExecuteScript(connection, "06-sync.sql");

        var version = Math.Max(ReadVersion(connection), BaselineVersion);
        foreach (var migration in Migrations.Where(m => m.Version > version).OrderBy(m => m.Version))
        {
            using var transaction = connection.BeginTransaction();
            Execute(connection, migration.Sql, transaction);
            Execute(connection, $"PRAGMA user_version = {migration.Version}", transaction);
            transaction.Commit();
            version = migration.Version;
        }
        Execute(connection, $"PRAGMA user_version = {version}");
        return version;
    }

    public static int ReadVersion(SqliteConnection connection)
    {
        using var command = connection.CreateCommand();
        command.CommandText = "PRAGMA user_version";
        return Convert.ToInt32(command.ExecuteScalar());
    }

    /// <summary>ensureColumn : ajoute la colonne si elle manque (un autre processus a pu l'ajouter entre-temps).</summary>
    private static void EnsureColumns(SqliteConnection connection, IEnumerable<ColumnDefinition> columns)
    {
        foreach (var group in columns.GroupBy(c => c.Table))
        {
            var existing = ExistingColumns(connection, group.Key);
            foreach (var column in group.Where(c => !existing.Contains(c.Column)))
            {
                try
                {
                    Execute(connection, $"ALTER TABLE {column.Table} ADD COLUMN {column.Column} {column.Definition}");
                }
                catch (SqliteException) when (ExistingColumns(connection, column.Table).Contains(column.Column))
                {
                    // Ajoutée par un autre processus (version Next.js lancée sur la même base).
                }
            }
        }
    }

    private static HashSet<string> ExistingColumns(SqliteConnection connection, string table)
    {
        using var command = connection.CreateCommand();
        command.CommandText = $"PRAGMA table_info({table})";
        using var reader = command.ExecuteReader();
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        while (reader.Read())
        {
            names.Add(reader.GetString(1));
        }
        return names;
    }

    private static void ExecuteScript(SqliteConnection connection, string name)
    {
        using var stream = typeof(SqliteSchema).Assembly.GetManifestResourceStream($"GEMI.Schema.{name}")
            ?? throw new InvalidOperationException($"Script de schéma introuvable : {name}");
        using var reader = new StreamReader(stream);
        Execute(connection, reader.ReadToEnd());
    }

    private static void Execute(SqliteConnection connection, string sql, SqliteTransaction? transaction = null)
    {
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = sql;
        command.ExecuteNonQuery();
    }

    private sealed record ColumnDefinition(string Table, string Column, string Definition);

    // Après 01-core.sql (lib/db.js, lignes 520-585)
    private static readonly ColumnDefinition[] ColumnsAfter1 =
    [
        new("organizational_units", "name_fr", "TEXT"),
        new("organizational_units", "name_ar", "TEXT"),
        new("organizational_units", "responsible_person_id", "TEXT"),
        new("organizational_units", "observations", "TEXT"),
        new("organizational_units", "archived_at", "DATETIME"),
        new("organization_profile", "institution_name_fr", "TEXT"),
        new("organization_profile", "institution_name_ar", "TEXT"),
        new("organization_profile", "institution_acronym_fr", "TEXT NOT NULL DEFAULT 'E.S.G'"),
        new("organization_profile", "unit_name_fr", "TEXT"),
        new("organization_profile", "unit_name_ar", "TEXT"),
        new("organization_profile", "managing_service_fr", "TEXT"),
        new("organization_profile", "managing_service_ar", "TEXT"),
        new("accounting_documents", "personnel_id", "TEXT"),
        new("accounting_documents", "position_id", "TEXT"),
        new("accounting_documents", "movement_order_number", "TEXT"),
        new("accounting_documents", "movement_order_date", "TEXT"),
        new("accounting_documents", "equipment_plan_year", "TEXT"),
        new("accounting_documents", "exit_voucher_number", "TEXT"),
        new("accounting_documents", "exit_voucher_date", "TEXT"),
        new("accounting_documents", "is_out_of_plan", "INTEGER NOT NULL DEFAULT 0"),
        new("accounting_documents", "sent_at", "DATETIME"),
        new("accounting_documents", "sent_by_user_id", "TEXT"),
        new("accounting_documents", "cancelled_original_number", "TEXT"),
        new("accounting_document_lines", "quantity_invoiced", "REAL"),
        new("accounting_document_lines", "account_code", "TEXT"),
        new("accounting_document_lines", "verification_note", "TEXT"),
        new("accounting_document_lines", "storage_position", "TEXT"),
        new("accounting_document_lines", "unit_or_service", "TEXT"),
        new("accounting_document_lines", "resulting_technical_state", "TEXT"),
        new("accounting_document_lines", "consumable_id", "TEXT"),
        new("accounting_document_lines", "serial_number", "TEXT"),
        new("personnel", "rank_id", "TEXT REFERENCES ranks(id) ON DELETE SET NULL"),
        new("personnel", "is_unit_head", "INTEGER NOT NULL DEFAULT 0"),
        new("equipment_categories", "metadata_schema", "TEXT NOT NULL DEFAULT '[]'"),
        new("equipment_categories", "name_ar", "TEXT"),
        new("equipment_categories", "name_fr", "TEXT"),
        new("equipment_categories", "family_key", "TEXT"),
        new("equipment_categories", "family_ar", "TEXT"),
        new("equipment_categories", "family_fr", "TEXT"),
        new("equipment_categories", "family_icon", "TEXT"),
        new("equipment", "metadata_json", "TEXT NOT NULL DEFAULT '{}'"),
        new("equipment", "parent_lot_number", "TEXT"),
        new("consumable_categories", "metadata_schema", "TEXT NOT NULL DEFAULT '[]'"),
        new("consumable_categories", "name_ar", "TEXT"),
        new("consumable_categories", "name_fr", "TEXT"),
        new("consumable_categories", "family_key", "TEXT"),
        new("consumable_categories", "family_ar", "TEXT"),
        new("consumable_categories", "family_fr", "TEXT"),
        new("consumable_categories", "family_icon", "TEXT"),
        new("consumables", "metadata_json", "TEXT NOT NULL DEFAULT '{}'"),
        new("equipment_components", "category_id", "TEXT REFERENCES equipment_categories(id) ON DELETE SET NULL"),
        new("equipment_components", "original_equipment_id", "TEXT REFERENCES equipment(id) ON DELETE SET NULL"),
        new("equipment_components", "parent_lot_number", "TEXT"),
        new("equipment_components", "status", "TEXT NOT NULL DEFAULT 'InLot'"),
        new("equipment_components", "source_notes", "TEXT"),
        new("equipment_components", "detached_at", "DATETIME"),
        new("equipment_components", "c12_document_id", "TEXT REFERENCES accounting_documents(id) ON DELETE SET NULL"),
        new("equipment_components", "inventory_number", "TEXT"),
        new("equipment_components", "quantity", "INTEGER NOT NULL DEFAULT 1"),
        new("accounting_document_lines", "component_id", "TEXT REFERENCES equipment_components(id) ON DELETE SET NULL"),
        new("accounting_document_lines", "parent_inventory_number", "TEXT"),
        new("warehouses", "name_ar", "TEXT"),
        new("warehouses", "name_fr", "TEXT"),
        new("storage_locations", "name_ar", "TEXT"),
        new("storage_locations", "name_fr", "TEXT"),
    ];

    // Après 02-acquisitions.sql (lib/db.js, lignes 655-658)
    private static readonly ColumnDefinition[] ColumnsAfter2 =
    [
        new("acquisition_orders", "unit_snapshot_json", "TEXT NOT NULL DEFAULT '{}'"),
        new("acquisition_orders", "linked_existing_stock", "INTEGER NOT NULL DEFAULT 0"),
        new("acquisition_order_lines", "source_receipt_id", "TEXT"),
        new("consumable_receipts", "acquisition_order_id", "TEXT"),
    ];

    // Après 03-maintenance.sql (lib/db.js, lignes 718-773)
    private static readonly ColumnDefinition[] ColumnsAfter3 =
    [
        new("maintenance_cases", "equipment_designation_override", "TEXT"),
        new("maintenance_cases", "equipment_serial_override", "TEXT"),
        new("acquisition_order_lines", "category_id", "TEXT REFERENCES consumable_categories(id) ON DELETE SET NULL"),
        new("acquisition_order_lines", "brand", "TEXT"),
        new("acquisition_order_lines", "metadata_json", "TEXT NOT NULL DEFAULT '{}'"),
    ];
}

/// <summary>Évolution du schéma propre à la version .NET, appliquée une fois (PRAGMA user_version).</summary>
public sealed record SchemaMigration(int Version, string Description, string Sql);
