using System.Data;
using System.Diagnostics;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using GEMI.Modules.Identite.Core.Synchronisation;
using Microsoft.Data.SqlClient;
using Microsoft.Data.Sqlite;

namespace GEMI.Modules.Identite.Core.MigrationSqlServer;

public sealed record MigrationTableReport(string Table, long SqliteRows, long SqlServerRows, bool Identical);

public sealed record MigrationReport(
    string Server, string Database, bool CreatedDatabase, IReadOnlyList<MigrationTableReport> Tables,
    IReadOnlyList<string> Warnings, TimeSpan Duration)
{
    public bool Identical => Tables.All(t => t.Identical);
    public long Rows => Tables.Sum(t => t.SqlServerRows);
}

public sealed class MigrationFailedException(string message, Exception? inner = null) : Exception(message, inner);

/// <summary>
/// Copie complète de la base SQLite vers une base SQL Server neuve (ou vide), au schéma de travail
/// <see cref="SqlServerWorkingSchema"/>. SQLite n'est que lu (dans une transaction de lecture, donc une image cohérente
/// même si quelqu'un travaille pendant la copie). Côté SQL Server tout se fait dans une transaction : en cas d'erreur
/// rien ne reste. Chaque table est ensuite relue et comparée ligne à ligne (empreinte SHA-256).
/// </summary>
public static class SqlServerMigrator
{
    private const int BatchSize = 5000;
    private const int CommandTimeoutSeconds = 600;
    /// <summary>Migrations en cours, par base SQLite source : un double clic ne lance pas deux copies de la même base.</summary>
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, byte> Running = new();

    public static bool IsRunning => !Running.IsEmpty;

    public static bool IsValidDatabaseName(string? name) => name is not null && Regex.IsMatch(name, "^[A-Za-z][A-Za-z0-9_]{0,99}$");

    /// <param name="whileLocked">
    /// Appelé une fois la copie vérifiée, pendant que gemi.db est encore réservé en écriture (bascule de la base de
    /// travail) : aucune saisie ne peut se glisser entre la copie et la bascule. Une erreur annule la migration.
    /// </param>
    public static async Task<MigrationReport> RunAsync(string sqliteConnectionString, SqlServerSettings target, Func<MigrationReport, Task>? whileLocked = null)
    {
        if (!IsValidDatabaseName(target.DatabaseName))
        {
            throw new MigrationFailedException("Nom de base invalide : lettres, chiffres et « _ » seulement, en commençant par une lettre.");
        }
        if (!Running.TryAdd(sqliteConnectionString, 0)) throw new MigrationFailedException("Une migration est déjà en cours.");
        try
        {
            return await RunCoreAsync(sqliteConnectionString, target, whileLocked);
        }
        finally
        {
            Running.TryRemove(sqliteConnectionString, out _);
        }
    }

    private static async Task<MigrationReport> RunCoreAsync(string sqliteConnectionString, SqlServerSettings target, Func<MigrationReport, Task>? whileLocked)
    {
        var watch = Stopwatch.StartNew();
        var warnings = new List<string>();
        var database = target.DatabaseName;
        var createdDatabase = await EnsureEmptyDatabaseAsync(target);

        var expected = new Dictionary<string, List<string>>();
        var tables = new List<MigrationTableReport>();
        MigrationReport report;
        try
        {
            await using var sqlite = new SqliteConnection(sqliteConnectionString);
            await sqlite.OpenAsync();
            await using var snapshot = (SqliteTransaction)await sqlite.BeginTransactionAsync(IsolationLevel.Serializable);

            var schema = SqlServerWorkingSchema.Read(sqlite);

            await using (var server = new SqlConnection(target.ConnectionString()))
            {
                await server.OpenAsync();
                await using var transaction = (SqlTransaction)await server.BeginTransactionAsync();

                foreach (var table in schema.Tables) await ExecuteAsync(server, transaction, schema.CreateTableSql(table));

                foreach (var table in schema.Tables)
                {
                    expected[table.Name] = await CopyTableAsync(sqlite, snapshot, server, transaction, schema, table, warnings);
                }

                foreach (var index in schema.Indexes) await ExecuteAsync(server, transaction, SqlServerWorkingSchema.CreateIndexSql(index));

                await transaction.CommitAsync();
            }

            var refused = new List<WorkingForeignKey>();
            // Clés étrangères après la validation : une clé refusée par SQL Server (erreur 1785) annule toute la transaction
            // en cours, elles sont donc créées une à une. En cas d'échec, CleanUpAsync retire ce qui a été créé.
            await using (var server = new SqlConnection(target.ConnectionString()))
            {
                await server.OpenAsync();
                foreach (var fk in schema.ForeignKeys)
                {
                    try
                    {
                        await ExecuteAsync(server, null, SqlServerWorkingSchema.CreateForeignKeySql(fk, withAction: true));
                    }
                    catch (SqlException error) when (error.Number is 1785 or 1750 && fk.OnDelete != "NO ACTION")
                    {
                        // SQL Server refuse les chemins de cascade multiples ou cycliques (erreur 1785) : la clé est créée
                        // sans action, et l'action est faite par un déclencheur sur la table parente (ci-dessous).
                        await ExecuteAsync(server, null, SqlServerWorkingSchema.CreateForeignKeySql(fk, withAction: false));
                        refused.Add(fk);
                        warnings.Add($"{fk.Table}.{string.Join(",", fk.Columns)} → {fk.RefTable} : ON DELETE {fk.OnDelete} refusé par SQL Server (chemin de cascade multiple), reproduit par un déclencheur.");
                    }
                }

                foreach (var trigger in SqlServerWorkingSchema.DeleteActionTriggers(refused))
                {
                    await ExecuteAsync(server, null, trigger);
                }
            }

            await using (var server = new SqlConnection(target.ConnectionString()))
            {
                await server.OpenAsync();
                foreach (var table in schema.Tables)
                {
                    var actual = await ReadHashesAsync(server, table);
                    var wanted = expected[table.Name];
                    tables.Add(new MigrationTableReport(table.Name, wanted.Count, actual.Count, actual.SequenceEqual(wanted, StringComparer.Ordinal)));
                }
            }

            report = new MigrationReport(ServerLabel(target), database, createdDatabase, tables, warnings, watch.Elapsed);
            if (!report.Identical)
            {
                var different = string.Join(", ", tables.Where(t => !t.Identical).Select(t => t.Table));
                throw new MigrationFailedException($"Vérification échouée : les données relues dans SQL Server diffèrent pour {different}. La base SQL Server a été retirée.");
            }
            if (whileLocked is not null) await whileLocked(report);
        }
        catch (Exception error)
        {
            await CleanUpAsync(target, createdDatabase);
            throw error is MigrationFailedException ? error : new MigrationFailedException(Describe(error), error);
        }
        return report;
    }

    public static string ServerLabel(SqlServerSettings s) =>
        string.IsNullOrWhiteSpace(s.InstanceName) ? $"{s.Server},{(s.Port > 0 ? s.Port : 1433)}" : $"{s.Server}\\{s.InstanceName}";

    /// <summary>Crée la base si elle n'existe pas ; refuse une base qui contient déjà des tables.</summary>
    private static async Task<bool> EnsureEmptyDatabaseAsync(SqlServerSettings target)
    {
        var master = target with { DatabaseName = "master" };
        await using var connection = new SqlConnection(master.ConnectionString());
        await connection.OpenAsync();
        await using (var exists = new SqlCommand("SELECT COUNT(*) FROM sys.databases WHERE name = @name", connection))
        {
            exists.Parameters.AddWithValue("@name", target.DatabaseName);
            if ((int)(await exists.ExecuteScalarAsync())! == 0)
            {
                await using var create = new SqlCommand(
                    $"CREATE DATABASE {SqlServerWorkingSchema.Bracket(target.DatabaseName)} COLLATE {SqlServerWorkingSchema.Collation};", connection)
                { CommandTimeout = CommandTimeoutSeconds };
                await create.ExecuteNonQueryAsync();
                // Lectures sans blocage, et instantanés cohérents pour les sauvegardes (SqlServerToSqlite).
                await using var snapshot = new SqlCommand(
                    $"ALTER DATABASE {SqlServerWorkingSchema.Bracket(target.DatabaseName)} SET READ_COMMITTED_SNAPSHOT ON; " +
                    $"ALTER DATABASE {SqlServerWorkingSchema.Bracket(target.DatabaseName)} SET ALLOW_SNAPSHOT_ISOLATION ON;", connection)
                { CommandTimeout = CommandTimeoutSeconds };
                await snapshot.ExecuteNonQueryAsync();
                return true;
            }
        }

        await using var targetConnection = new SqlConnection(target.ConnectionString());
        await targetConnection.OpenAsync();
        await using var count = new SqlCommand("SELECT COUNT(*) FROM sys.tables WHERE is_ms_shipped = 0", targetConnection);
        var tableCount = (int)(await count.ExecuteScalarAsync())!;
        if (tableCount > 0)
        {
            throw new MigrationFailedException(
                $"La base SQL Server « {target.DatabaseName} » contient déjà {tableCount} table(s). Choisissez un autre nom : la migration ne remplace jamais une base existante.");
        }
        await using var allowSnapshot = new SqlCommand(
            $"ALTER DATABASE {SqlServerWorkingSchema.Bracket(target.DatabaseName)} SET ALLOW_SNAPSHOT_ISOLATION ON;", targetConnection)
        { CommandTimeout = CommandTimeoutSeconds };
        await allowSnapshot.ExecuteNonQueryAsync();
        return false;
    }

    /// <summary>
    /// Après un échec : supprime la base créée par la migration ; dans une base vide fournie par l'administrateur,
    /// supprime les tables créées (la base était vide au départ, toutes ses tables viennent donc de la migration).
    /// </summary>
    private static async Task CleanUpAsync(SqlServerSettings target, bool createdDatabase)
    {
        try
        {
            SqlConnection.ClearAllPools();
            if (!createdDatabase)
            {
                await using var own = new SqlConnection(target.ConnectionString());
                await own.OpenAsync();
                await using var dropTables = new SqlCommand("""
                    DECLARE @sql NVARCHAR(MAX) = N'';
                    SELECT @sql += N'ALTER TABLE ' + QUOTENAME(SCHEMA_NAME(t.schema_id)) + N'.' + QUOTENAME(t.name) + N' DROP CONSTRAINT ' + QUOTENAME(f.name) + N';'
                    FROM sys.foreign_keys f JOIN sys.tables t ON t.object_id = f.parent_object_id;
                    SELECT @sql += N'DROP TABLE ' + QUOTENAME(SCHEMA_NAME(schema_id)) + N'.' + QUOTENAME(name) + N';' FROM sys.tables WHERE is_ms_shipped = 0;
                    EXEC sp_executesql @sql;
                    """, own) { CommandTimeout = CommandTimeoutSeconds };
                await dropTables.ExecuteNonQueryAsync();
                return;
            }
            await using var connection = new SqlConnection((target with { DatabaseName = "master" }).ConnectionString());
            await connection.OpenAsync();
            var name = SqlServerWorkingSchema.Bracket(target.DatabaseName);
            await using var drop = new SqlCommand(
                $"IF DB_ID(@name) IS NOT NULL BEGIN ALTER DATABASE {name} SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE {name}; END", connection);
            drop.Parameters.AddWithValue("@name", target.DatabaseName);
            await drop.ExecuteNonQueryAsync();
        }
        catch
        {
            // Le message d'origine reste le plus utile ; une base vide restante n'empêche pas de recommencer avec un autre nom.
        }
    }

    private static async Task<List<string>> CopyTableAsync(
        SqliteConnection sqlite, SqliteTransaction snapshot, SqlConnection server, SqlTransaction transaction,
        SqlServerWorkingSchema schema, WorkingTable table, List<string> warnings)
    {
        var hashes = new List<string>();
        var data = new DataTable(table.Name);
        foreach (var column in table.Columns) data.Columns.Add(column.Name, ClrType(column.Type));

        using var bulk = new SqlBulkCopy(server, SqlBulkCopyOptions.KeepIdentity | SqlBulkCopyOptions.KeepNulls | SqlBulkCopyOptions.CheckConstraints, transaction)
        {
            DestinationTableName = $"[dbo].{SqlServerWorkingSchema.Bracket(table.Name)}",
            BulkCopyTimeout = CommandTimeoutSeconds,
            BatchSize = BatchSize,
        };
        foreach (var column in table.Columns) bulk.ColumnMappings.Add(column.Name, column.Name);

        var converted = new Dictionary<string, int>();
        await using var command = sqlite.CreateCommand();
        command.Transaction = snapshot;
        command.CommandText = $"SELECT {string.Join(", ", table.Columns.Select(c => "\"" + c.Name.Replace("\"", "\"\"") + "\""))} FROM \"{table.Name.Replace("\"", "\"\"")}\"";
        await using var reader = await command.ExecuteReaderAsync();
        var keyLimit = table.Columns.Select(c => schema.IsKeyText(table.Name, c)).ToArray();
        while (await reader.ReadAsync())
        {
            var values = new object?[table.Columns.Count];
            for (var i = 0; i < values.Length; i++)
            {
                var column = table.Columns[i];
                var raw = reader.IsDBNull(i) ? null : reader.GetValue(i);
                var (value, changed) = Convert(raw, column.Type, () => $"{table.Name}.{column.Name} = « {Preview(raw)} » ({RowLabel(table, reader)})");
                if (changed) converted[column.Name] = converted.GetValueOrDefault(column.Name) + 1;
                if (keyLimit[i] && value is string s && s.Length > SqlServerWorkingSchema.KeyTextLength)
                {
                    throw new MigrationFailedException(
                        $"{table.Name}.{column.Name} : valeur de {s.Length} caractères ({RowLabel(table, reader)}), au-delà des {SqlServerWorkingSchema.KeyTextLength} permis pour une colonne indexée dans SQL Server.");
                }
                values[i] = value;
            }
            hashes.Add(RowHash(values));
            data.Rows.Add(values.Select(v => v ?? DBNull.Value).ToArray());
            if (data.Rows.Count >= BatchSize)
            {
                await bulk.WriteToServerAsync(data);
                data.Clear();
            }
        }
        if (data.Rows.Count > 0) await bulk.WriteToServerAsync(data);

        foreach (var (column, count) in converted)
        {
            var type = table.Columns.First(c => c.Name == column).Type;
            warnings.Add($"{table.Name}.{column} : {count} valeur(s) d'un autre type que la colonne, converties en {TypeLabel(type)} (SQLite les acceptait telles quelles).");
        }
        hashes.Sort(StringComparer.Ordinal);
        return hashes;
    }

    private static async Task<List<string>> ReadHashesAsync(SqlConnection server, WorkingTable table)
    {
        await using var command = new SqlCommand(
            $"SELECT {string.Join(", ", table.Columns.Select(c => SqlServerWorkingSchema.Bracket(c.Name)))} FROM [dbo].{SqlServerWorkingSchema.Bracket(table.Name)}", server)
        { CommandTimeout = CommandTimeoutSeconds };
        await using var reader = await command.ExecuteReaderAsync();
        var hashes = new List<string>();
        while (await reader.ReadAsync())
        {
            var values = new object?[table.Columns.Count];
            for (var i = 0; i < values.Length; i++) values[i] = reader.IsDBNull(i) ? null : reader.GetValue(i);
            hashes.Add(RowHash(values));
        }
        hashes.Sort(StringComparer.Ordinal);
        return hashes;
    }

    private static Type ClrType(WorkingType type) => type switch
    {
        WorkingType.Integer => typeof(long),
        WorkingType.Real => typeof(double),
        WorkingType.Blob => typeof(byte[]),
        _ => typeof(string),
    };

    private static string TypeLabel(WorkingType type) => type switch
    {
        WorkingType.Integer => "entier",
        WorkingType.Real => "nombre décimal",
        WorkingType.Blob => "binaire",
        _ => "texte",
    };

    /// <summary>
    /// Valeur SQLite (typage libre) vers le type de la colonne SQL Server. Une conversion sans perte est faite et comptée ;
    /// une valeur impossible à convertir arrête la migration avec la table, la ligne et la valeur en cause.
    /// </summary>
    public static (object? Value, bool Changed) Convert(object? raw, WorkingType type, Func<string> where)
    {
        if (raw is null) return (null, false);
        switch (type)
        {
            case WorkingType.Integer:
                switch (raw)
                {
                    case long l: return (l, false);
                    case double d when d == Math.Floor(d) && d >= long.MinValue && d <= long.MaxValue: return ((long)d, true);
                    case string s when long.TryParse(s.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out var parsed) && s.Trim() == parsed.ToString(CultureInfo.InvariantCulture): return (parsed, true);
                }
                break;
            case WorkingType.Real:
                switch (raw)
                {
                    case double d: return (d, false);
                    case long l: return ((double)l, false);
                    case string s when double.TryParse(s.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out var parsed): return (parsed, true);
                }
                break;
            case WorkingType.Blob:
                switch (raw)
                {
                    case byte[] bytes: return (bytes, false);
                    case string s: return (Encoding.UTF8.GetBytes(s), true);
                }
                break;
            default:
                switch (raw)
                {
                    case string s: return (s, false);
                    case long l: return (l.ToString(CultureInfo.InvariantCulture), true);
                    case double d: return (d.ToString("R", CultureInfo.InvariantCulture), true);
                    case byte[] bytes: return (Encoding.UTF8.GetString(bytes), true);
                }
                break;
        }
        throw new MigrationFailedException($"Valeur incompatible avec le type {TypeLabel(type)} : {where()}.");
    }

    /// <summary>Empreinte d'une ligne : chaque valeur préfixée de son type, pour qu'un « 1 » texte ne vaille pas un 1 entier.</summary>
    public static string RowHash(object?[] values)
    {
        var builder = new StringBuilder();
        foreach (var value in values)
        {
            builder.Append(value switch
            {
                null or DBNull => "n",
                long l => "i" + l.ToString(CultureInfo.InvariantCulture),
                double d => "r" + d.ToString("R", CultureInfo.InvariantCulture),
                string s => "s" + s.Length.ToString(CultureInfo.InvariantCulture) + ":" + s,
                byte[] b => "b" + System.Convert.ToHexString(b),
                _ => throw new InvalidOperationException($"Type inattendu : {value.GetType()}"),
            });
            builder.Append('\u001f');
        }
        return System.Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(builder.ToString())));
    }

    private static string RowLabel(WorkingTable table, SqliteDataReader reader)
    {
        if (table.PrimaryKey.Length == 0) return "ligne sans clé";
        return string.Join(", ", table.PrimaryKey.Select(k => $"{k} = {Preview(reader.IsDBNull(reader.GetOrdinal(k)) ? null : reader.GetValue(reader.GetOrdinal(k)))}"));
    }

    private static string Preview(object? value)
    {
        var text = value switch { null => "NULL", byte[] b => $"{b.Length} octets", _ => System.Convert.ToString(value, CultureInfo.InvariantCulture) ?? "" };
        return text.Length > 60 ? text[..60] + "…" : text;
    }

    private static async Task ExecuteAsync(SqlConnection connection, SqlTransaction? transaction, string sql)
    {
        await using var command = new SqlCommand(sql, connection, transaction) { CommandTimeout = CommandTimeoutSeconds };
        await command.ExecuteNonQueryAsync();
    }

    private static string Describe(Exception error) => error switch
    {
        SqlException sql => $"{SqlServerSyncRunner.FriendlyError(sql)} (SQL Server {sql.Number})",
        _ => SqlServerSyncRunner.FriendlyError(error),
    };
}
