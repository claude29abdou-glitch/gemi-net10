using System.Data;
using Dapper;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using Microsoft.Data.SqlClient;
using Microsoft.Data.Sqlite;

namespace GEMI.Modules.Identite.Core.MigrationSqlServer;

/// <summary>
/// Sauvegarde quand GEMI travaille sur SQL Server : la base est recopiée dans un fichier SQLite au schéma de gemi.db.
/// Les sauvegardes restent ainsi des fichiers .db comme avant (même dossier, même rotation, même téléchargement),
/// lisibles par GEMI en mode SQLite et par les outils de restauration existants.
/// </summary>
public static class SqlServerToSqlite
{
    private const int CommandTimeoutSeconds = 600;

    public static async Task ExportAsync(string sqlServerConnectionString, string targetPath)
    {
        SqliteDatabase.EnsureEngine();
        var directory = Path.GetDirectoryName(Path.GetFullPath(targetPath));
        if (!string.IsNullOrEmpty(directory)) Directory.CreateDirectory(directory);
        if (File.Exists(targetPath)) File.Delete(targetPath);

        await using var server = new SqlConnection(sqlServerConnectionString);
        await server.OpenAsync();
        // Image cohérente : toutes les tables sont lues dans une même transaction en instantané.
        await using var snapshot = (SqlTransaction)await server.BeginTransactionAsync(IsolationLevel.Snapshot);
        var serverColumns = (await server.QueryAsync<(string Table, string Column)>(
                "SELECT t.name, c.name FROM sys.tables t JOIN sys.columns c ON c.object_id = t.object_id WHERE t.is_ms_shipped = 0",
                transaction: snapshot))
            .GroupBy(r => r.Table, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.Select(r => r.Column).ToHashSet(StringComparer.OrdinalIgnoreCase), StringComparer.OrdinalIgnoreCase);

        await using var sqlite = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = targetPath, Pooling = false }.ToString());
        await sqlite.OpenAsync();
        await sqlite.ExecuteAsync("PRAGMA journal_mode = DELETE; PRAGMA foreign_keys = OFF;");
        SqliteSchema.Apply(sqlite);

        var tables = (await sqlite.QueryAsync<string>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")).ToList();
        await using (var transaction = sqlite.BeginTransaction())
        {
            foreach (var table in tables)
            {
                await sqlite.ExecuteAsync($"DELETE FROM \"{table}\"", transaction: transaction);
                if (!serverColumns.TryGetValue(table, out var available)) continue;
                var columns = (await sqlite.QueryAsync<string>($"SELECT name FROM pragma_table_info('{table.Replace("'", "''")}')", transaction: transaction))
                    .Where(available.Contains).ToList();
                if (columns.Count == 0) continue;

                await using var insert = sqlite.CreateCommand();
                insert.Transaction = transaction;
                insert.CommandText = $"INSERT INTO \"{table}\" ({string.Join(", ", columns.Select(c => $"\"{c}\""))}) VALUES ({string.Join(", ", columns.Select((_, i) => $"$p{i}"))})";
                var parameters = columns.Select((_, i) => insert.Parameters.Add(new SqliteParameter($"$p{i}", null))).ToArray();
                insert.Prepare();

                await using var read = new SqlCommand(
                    $"SELECT {string.Join(", ", columns.Select(SqlServerWorkingSchema.Bracket))} FROM [dbo].{SqlServerWorkingSchema.Bracket(table)}" +
                    (available.Contains("rowid") ? " ORDER BY [rowid]" : ""),
                    server, snapshot) { CommandTimeout = CommandTimeoutSeconds };
                await using var reader = await read.ExecuteReaderAsync();
                while (await reader.ReadAsync())
                {
                    for (var i = 0; i < parameters.Length; i++) parameters[i].Value = reader.IsDBNull(i) ? DBNull.Value : reader.GetValue(i);
                    await insert.ExecuteNonQueryAsync();
                }
            }
            var violations = (await sqlite.QueryAsync("PRAGMA foreign_key_check", transaction: transaction)).Count();
            if (violations > 0) throw new InvalidOperationException($"Sauvegarde annulée : {violations} référence(s) cassée(s) dans la copie.");
            transaction.Commit();
        }
        await snapshot.CommitAsync();
    }

    /// <summary>Contrôle d'intégrité de la base exportée, et nombre total de lignes.</summary>
    internal static async Task<long> CheckAndCountAsync(string path)
    {
        await using var check = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = path, Mode = SqliteOpenMode.ReadOnly, Pooling = false }.ToString());
        await check.OpenAsync();
        if (await check.ExecuteScalarAsync<string>("PRAGMA integrity_check") != "ok")
        {
            throw new BusinessRuleException("Contrôle d’intégrité de la base reconstruite échoué : SIGMAT reste sur SQL Server.", 500);
        }
        long rows = 0;
        foreach (var table in await check.QueryAsync<string>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"))
        {
            rows += await check.ExecuteScalarAsync<long>($"SELECT COUNT(*) FROM \"{table}\"");
        }
        return rows;
    }
}
