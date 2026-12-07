using System.Data;
using System.Globalization;
using System.Text;
using Microsoft.Data.SqlClient;
using Microsoft.Data.Sqlite;

namespace GEMI.Web.DataMigration;

/// <summary>
/// Reprise des données de l'ancienne version (base SQLite gemi.db) dans SQL Server.
/// Chaque table SQLite est copiée telle quelle dans le schéma de son module (mêmes noms de colonnes),
/// identifiants compris : les liens entre enregistrements sont conservés, ainsi que les mots de passe (scrypt).
/// Usage : GEMI.exe --import-sqlite "C:\chemin\gemi.db" [--replace]
/// </summary>
public sealed class SqliteImporter(IConfiguration configuration, ILogger<SqliteImporter> logger)
{
    /// <summary>Table SQLite → schéma du module propriétaire. L'ordre respecte les clés étrangères internes.</summary>
    private static readonly (string Table, string Schema)[] Tables =
    [
        ("users", "identite"), ("app_secrets", "identite"), ("security_lockouts", "identite"), ("audit_logs", "identite"),
        ("organization_profile", "organisation"), ("organizational_units", "organisation"), ("warehouses", "organisation"),
        ("storage_locations", "organisation"), ("equipment_categories", "organisation"), ("consumable_categories", "organisation"),
        ("ranks", "organisation"), ("positions", "organisation"), ("job_posts", "organisation"), ("personnel", "organisation"),
        ("personnel_assignment_history", "organisation"), ("reference_values", "organisation"), ("settings", "organisation"),
        ("equipment", "equipements"), ("equipment_components", "equipements"), ("equipment_management_history", "equipements"),
        ("equipment_assignments", "equipements"),
        ("accounting_documents", "documents"), ("accounting_document_snapshots", "documents"), ("accounting_document_lines", "documents"),
        ("accounting_movements", "documents"), ("journal_c13", "documents"),
        ("consumables", "consommables"), ("consumable_receipts", "consommables"), ("consumable_movements", "consommables"),
        ("acquisition_orders", "acquisitions"), ("acquisition_order_lines", "acquisitions"), ("acquisition_order_equipment", "acquisitions"),
        ("acquisition_attachments", "acquisitions"),
        ("maintenance_cases", "maintenance"), ("maintenance_case_events", "maintenance"), ("maintenance_interventions", "maintenance"),
    ];

    private sealed record TargetColumn(string Name, string DataType, bool IsNullable);

    public async Task<string> ImportAsync(string sqlitePath, bool replace)
    {
        if (!File.Exists(sqlitePath)) throw new FileNotFoundException("Base SQLite introuvable.", sqlitePath);
        SQLitePCL.Batteries_V2.Init();

        var report = new StringBuilder();
        report.AppendLine($"Import de {sqlitePath}");

        await using var source = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = sqlitePath, Mode = SqliteOpenMode.ReadOnly }.ToString());
        await source.OpenAsync();
        await using var target = new SqlConnection(configuration.GetConnectionString("SqlServer"));
        await target.OpenAsync();

        var existing = 0;
        foreach (var (table, schema) in Tables)
        {
            existing += await ScalarAsync<int>(target, $"SELECT COUNT(*) FROM [{schema}].[{table}]");
        }
        if (existing > 0 && !replace)
        {
            throw new InvalidOperationException(
                $"La base SQL Server contient déjà {existing} ligne(s). Relancez avec --replace pour la vider avant l'import.");
        }

        await using var transaction = (SqlTransaction)await target.BeginTransactionAsync();
        try
        {
            foreach (var (table, schema) in Tables)
            {
                await ExecAsync(target, transaction, $"ALTER TABLE [{schema}].[{table}] NOCHECK CONSTRAINT ALL");
            }
            if (replace)
            {
                foreach (var (table, schema) in Tables.Reverse())
                {
                    await ExecAsync(target, transaction, $"DELETE FROM [{schema}].[{table}]");
                }
            }

            foreach (var (table, schema) in Tables)
            {
                if (!await SqliteTableExistsAsync(source, table))
                {
                    report.AppendLine($"  {schema}.{table,-32} absente de l'ancienne base");
                    continue;
                }
                var count = await CopyTableAsync(source, target, transaction, table, schema);
                report.AppendLine($"  {schema}.{table,-32} {count,8} ligne(s)");
            }

            var violations = new List<string>();
            foreach (var (table, schema) in Tables)
            {
                try
                {
                    await ExecAsync(target, transaction, $"ALTER TABLE [{schema}].[{table}] WITH CHECK CHECK CONSTRAINT ALL");
                }
                catch (SqlException ex)
                {
                    // Lien orphelin hérité de l'ancienne base : la contrainte reste désactivée pour cette table.
                    violations.Add($"{schema}.{table} : {ex.Message}");
                    await ExecAsync(target, transaction, $"ALTER TABLE [{schema}].[{table}] CHECK CONSTRAINT ALL");
                }
            }

            await transaction.CommitAsync();
            if (violations.Count > 0)
            {
                report.AppendLine("Avertissements (références orphelines dans l'ancienne base) :");
                violations.ForEach(v => report.AppendLine("  " + v));
            }
            report.AppendLine("Import terminé.");
            return report.ToString();
        }
        catch
        {
            await transaction.RollbackAsync();
            throw;
        }
    }

    private async Task<int> CopyTableAsync(SqliteConnection source, SqlConnection target, SqlTransaction transaction, string table, string schema)
    {
        var columns = (await TargetColumnsAsync(target, transaction, schema, table)).ToDictionary(c => c.Name, StringComparer.OrdinalIgnoreCase);
        await using var command = source.CreateCommand();
        command.CommandText = $"SELECT * FROM \"{table}\"";
        await using var reader = await command.ExecuteReaderAsync();

        var mapped = Enumerable.Range(0, reader.FieldCount)
            .Select(i => (Index: i, Name: reader.GetName(i)))
            .Where(c => columns.ContainsKey(c.Name))
            .ToList();
        foreach (var unknown in Enumerable.Range(0, reader.FieldCount).Select(reader.GetName).Where(n => !columns.ContainsKey(n)))
        {
            logger.LogWarning("Colonne {Table}.{Column} ignorée (absente du schéma SQL Server).", table, unknown);
        }

        var data = new DataTable();
        foreach (var (_, name) in mapped)
        {
            data.Columns.Add(name, ClrType(columns[name].DataType));
        }

        while (await reader.ReadAsync())
        {
            var row = data.NewRow();
            foreach (var (index, name) in mapped)
            {
                row[name] = Convert(reader.IsDBNull(index) ? null : reader.GetValue(index), columns[name]);
            }
            data.Rows.Add(row);
        }

        using var bulk = new SqlBulkCopy(target, SqlBulkCopyOptions.KeepIdentity, transaction)
        {
            DestinationTableName = $"[{schema}].[{table}]",
            BulkCopyTimeout = 600,
        };
        foreach (DataColumn column in data.Columns)
        {
            bulk.ColumnMappings.Add(column.ColumnName, column.ColumnName);
        }
        await bulk.WriteToServerAsync(data);
        return data.Rows.Count;
    }

    private static Type ClrType(string sqlType) => sqlType switch
    {
        "bit" => typeof(bool),
        "int" => typeof(int),
        "bigint" => typeof(long),
        "decimal" or "numeric" => typeof(decimal),
        "float" => typeof(double),
        "datetime2" or "datetime" => typeof(DateTime),
        _ => typeof(string),
    };

    private static object Convert(object? value, TargetColumn column)
    {
        if (value is null) return DBNull.Value;
        switch (column.DataType)
        {
            case "bit":
                return value switch { long l => l != 0, string s => s is "1" or "true", _ => System.Convert.ToBoolean(value, CultureInfo.InvariantCulture) };
            case "int":
                return System.Convert.ToInt32(value, CultureInfo.InvariantCulture);
            case "bigint":
                return System.Convert.ToInt64(value, CultureInfo.InvariantCulture);
            case "decimal" or "numeric":
                return System.Convert.ToDecimal(value, CultureInfo.InvariantCulture);
            case "datetime2" or "datetime":
                return ParseDate(value) is { } date ? date : column.IsNullable ? DBNull.Value : DateTime.UtcNow;
            default:
                return value is byte[] bytes ? System.Convert.ToBase64String(bytes) : System.Convert.ToString(value, CultureInfo.InvariantCulture)!;
        }
    }

    /// <summary>SQLite stocke « 2026-11-16 08:30:00 » (UTC, CURRENT_TIMESTAMP), parfois l'ISO « …T…Z » ou un horodatage en ms.</summary>
    private static DateTime? ParseDate(object value)
    {
        if (value is long ms) return DateTimeOffset.FromUnixTimeMilliseconds(ms).UtcDateTime;
        var text = System.Convert.ToString(value, CultureInfo.InvariantCulture)?.Trim();
        if (string.IsNullOrEmpty(text)) return null;
        if (DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var parsed))
        {
            return parsed.UtcDateTime;
        }
        return null;
    }

    private static async Task<IReadOnlyList<TargetColumn>> TargetColumnsAsync(SqlConnection target, SqlTransaction transaction, string schema, string table)
    {
        await using var command = new SqlCommand("""
            SELECT COLUMN_NAME, DATA_TYPE, CASE WHEN IS_NULLABLE = 'YES' THEN 1 ELSE 0 END
            FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = @schema AND TABLE_NAME = @table
            """, target, transaction);
        command.Parameters.AddWithValue("@schema", schema);
        command.Parameters.AddWithValue("@table", table);
        var result = new List<TargetColumn>();
        await using var reader = await command.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            result.Add(new TargetColumn(reader.GetString(0), reader.GetString(1), reader.GetInt32(2) == 1));
        }
        return result;
    }

    private static async Task<bool> SqliteTableExistsAsync(SqliteConnection source, string table)
    {
        await using var command = source.CreateCommand();
        command.CommandText = "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = $name";
        command.Parameters.AddWithValue("$name", table);
        return System.Convert.ToInt64(await command.ExecuteScalarAsync(), CultureInfo.InvariantCulture) > 0;
    }

    private static async Task<T> ScalarAsync<T>(SqlConnection connection, string sql)
    {
        await using var command = new SqlCommand(sql, connection);
        return (T)System.Convert.ChangeType((await command.ExecuteScalarAsync())!, typeof(T), CultureInfo.InvariantCulture);
    }

    private static async Task ExecAsync(SqlConnection connection, SqlTransaction transaction, string sql)
    {
        await using var command = new SqlCommand(sql, connection, transaction) { CommandTimeout = 600 };
        await command.ExecuteNonQueryAsync();
    }
}
