using System.Data;
using Microsoft.Data.SqlClient;

namespace GEMI.Modules.Identite.Core.Synchronisation;

/// <summary>Réglages de connexion à SQL Server (ligne de sync_config, mot de passe déchiffré).</summary>
public sealed record SqlServerSettings(
    string Server, int Port, string InstanceName, string DatabaseName, string SchemaName,
    string Username, string Password, bool Encrypt, bool TrustServerCertificate)
{
    /// <summary>buildMssqlConfig : instance nommée (le port est alors ignoré) ou port, délais de 15 s et 120 s.</summary>
    public string ConnectionString() => new SqlConnectionStringBuilder
    {
        DataSource = string.IsNullOrWhiteSpace(InstanceName) ? $"{Server},{(Port > 0 ? Port : 1433)}" : $"{Server}\\{InstanceName}",
        InitialCatalog = DatabaseName,
        UserID = Username,
        Password = Password,
        Encrypt = Encrypt ? SqlConnectionEncryptOption.Mandatory : SqlConnectionEncryptOption.Optional,
        TrustServerCertificate = TrustServerCertificate,
        ConnectTimeout = 15,
        ApplicationName = "GEMI",
        Pooling = false,
    }.ConnectionString;
}

public sealed record SqlServerInfo(string Version, string Database, string DefaultSchema);

/// <summary>
/// Côté SQL Server de la synchronisation (ex-lib/sync/mssql-adapter.js). Chaque table SQLite a son miroir
/// [schéma].[table], toutes colonnes en NVARCHAR, plus :
///   __modified_at DATETIME2  heure du dernier changement (tenue à jour par un déclencheur pour les modifications externes)
///   __deleted     BIT        suppression logique, pour qu'une suppression porte sa propre heure
/// </summary>
public sealed class SqlServerSyncRemote(SqlServerSettings settings) : ISyncRemote
{
    private const int CommandTimeoutSeconds = 120;
    private readonly string _schema = string.IsNullOrWhiteSpace(settings.SchemaName) ? "dbo" : settings.SchemaName;
    private SqlConnection? _connection;
    private SqlTransaction? _transaction;

    private static string Bracket(string name) => "[" + name.Replace("]", "]]") + "]";
    private static string Literal(string text) => text.Replace("'", "''");
    private static string SafeName(string name) => System.Text.RegularExpressions.Regex.Replace(name, "[^A-Za-z0-9_]", "_");
    private string Full(SyncTable table) => $"{Bracket(_schema)}.{Bracket(table.Name)}";

    /// <summary>testMssqlConnection : version du serveur, base et schéma par défaut.</summary>
    public static async Task<SqlServerInfo> TestConnectionAsync(SqlServerSettings settings)
    {
        await using var connection = new SqlConnection(settings.ConnectionString());
        await connection.OpenAsync();
        await using var command = new SqlCommand("SELECT @@VERSION AS version, DB_NAME() AS db, SCHEMA_NAME() AS default_schema", connection);
        await using var reader = await command.ExecuteReaderAsync();
        await reader.ReadAsync();
        return new SqlServerInfo(reader.GetString(0).Split('\n')[0].Trim(), reader.GetString(1), reader.GetString(2));
    }

    private SqlCommand Command(string sql)
    {
        var command = new SqlCommand(sql, _connection, _transaction) { CommandTimeout = CommandTimeoutSeconds };
        return command;
    }

    private async Task ExecuteAsync(string sql)
    {
        await using var command = Command(sql);
        await command.ExecuteNonQueryAsync();
    }

    public async Task BeginAsync()
    {
        _connection = new SqlConnection(settings.ConnectionString());
        await _connection.OpenAsync();
        _transaction = (SqlTransaction)await _connection.BeginTransactionAsync(IsolationLevel.ReadCommitted);
    }

    /// <summary>Sérialise les synchronisations venant de plusieurs postes GEMI.</summary>
    public async Task LockAsync()
    {
        await using (var command = Command("""
            DECLARE @r INT;
            EXEC @r = sp_getapplock @Resource = 'gemi_sync', @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 60000;
            SELECT @r AS r;
            """))
        {
            var result = Convert.ToInt32(await command.ExecuteScalarAsync());
            if (result < 0) throw new InvalidOperationException("Une autre synchronisation est en cours sur SQL Server. Réessayez plus tard.");
        }
        await ExecuteAsync($"IF SCHEMA_ID(N'{Literal(_schema)}') IS NULL EXEC(N'CREATE SCHEMA {Literal(Bracket(_schema))}')");
    }

    public async Task EnsureTableAsync(SyncTable table)
    {
        var defs = table.PkColumns.Select(c => $"{Bracket(c)} NVARCHAR(450) NOT NULL")
            .Concat(table.Columns.Where(c => !table.PkColumns.Contains(c)).Select(c => $"{Bracket(c)} NVARCHAR(MAX) NULL"));
        var safe = SafeName(table.Name);
        await ExecuteAsync($"""
            IF OBJECT_ID(N'{Literal(Full(table))}', N'U') IS NULL
            CREATE TABLE {Full(table)} (
              {string.Join(",\n  ", defs)},
              [__modified_at] DATETIME2(3) NOT NULL CONSTRAINT {Bracket($"DF_gemi_{safe}_mod")} DEFAULT SYSUTCDATETIME(),
              [__deleted] BIT NOT NULL CONSTRAINT {Bracket($"DF_gemi_{safe}_del")} DEFAULT 0,
              CONSTRAINT {Bracket($"PK_gemi_{safe}")} PRIMARY KEY ({string.Join(", ", table.PkColumns.Select(Bracket))})
            );
            """);

        // Colonnes ajoutées dans SQLite après la première synchronisation.
        var present = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        await using (var command = Command("SELECT COLUMN_NAME AS name FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = @schema AND TABLE_NAME = @table"))
        {
            command.Parameters.Add("@schema", SqlDbType.NVarChar, 128).Value = _schema;
            command.Parameters.Add("@table", SqlDbType.NVarChar, 128).Value = table.Name;
            await using var reader = await command.ExecuteReaderAsync();
            while (await reader.ReadAsync()) present.Add(reader.GetString(0));
        }
        foreach (var column in table.Columns.Where(c => !present.Contains(c)))
        {
            await ExecuteAsync($"ALTER TABLE {Full(table)} ADD {Bracket(column)} NVARCHAR(MAX) NULL");
        }

        // Lignes modifiées directement dans SQL Server (autres outils) : nouvelle heure de modification.
        var trigger = $"{Bracket(_schema)}.{Bracket($"TR_gemi_{safe}_touch")}";
        var join = string.Join(" AND ", table.PkColumns.Select(c => $"t.{Bracket(c)} = i.{Bracket(c)}"));
        await ExecuteAsync($"""
            IF OBJECT_ID(N'{Literal(trigger)}', N'TR') IS NULL
            EXEC(N'CREATE TRIGGER {Literal(trigger)} ON {Literal(Full(table))} AFTER UPDATE AS
              BEGIN
                SET NOCOUNT ON;
                IF NOT UPDATE([__modified_at])
                  UPDATE t SET [__modified_at] = SYSUTCDATETIME()
                  FROM {Literal(Full(table))} t JOIN inserted i ON {Literal(join)};
              END')
            """);
    }

    public async Task<SyncSide> ReadTableAsync(SyncTable table)
    {
        var side = new SyncSide();
        await using var command = Command($"SELECT {string.Join(", ", table.Columns.Select(Bracket))}, [__modified_at], [__deleted] FROM {Full(table)}");
        await using var reader = await command.ExecuteReaderAsync();
        var count = table.Columns.Count;
        var pkIndexes = table.PkColumns.Select(c => table.Columns.ToList().IndexOf(c)).ToArray();
        while (await reader.ReadAsync())
        {
            var values = new string?[count];
            for (var i = 0; i < count; i++) values[i] = SyncValues.Normalize(reader.IsDBNull(i) ? null : reader.GetValue(i));
            var key = SyncValues.Key(pkIndexes.Select(i => values[i]));
            var time = SyncValues.ToMillis(reader.GetValue(count));
            if (reader.GetBoolean(count + 1)) { side.DeletedTimes[key] = time; continue; }
            side.Rows[key] = new SyncRow(values, SyncValues.Hash(values), time);
        }
        return side;
    }

    private static DateTime Utc(long millis) => DateTimeOffset.FromUnixTimeMilliseconds(millis).UtcDateTime;

    public async Task UpsertAsync(SyncTable table, string key, string?[] values, long time)
    {
        var pkValues = SyncValues.ParseKey(key);
        var where = string.Join(" AND ", table.PkColumns.Select((c, i) => $"{Bracket(c)} = @k{i}"));
        var sets = string.Join(", ", table.Columns.Select((c, i) => $"{Bracket(c)} = @c{i}"));
        await using var command = Command($"""
            UPDATE {Full(table)} SET {sets}, [__modified_at] = @modified, [__deleted] = 0 WHERE {where};
            IF @@ROWCOUNT = 0
              INSERT INTO {Full(table)} ({string.Join(", ", table.Columns.Select(Bracket))}, [__modified_at], [__deleted])
              VALUES ({string.Join(", ", table.Columns.Select((_, i) => $"@c{i}"))}, @modified, 0);
            """);
        for (var i = 0; i < table.Columns.Count; i++)
        {
            var isPk = table.PkColumns.Contains(table.Columns[i]);
            command.Parameters.Add($"@c{i}", SqlDbType.NVarChar, isPk ? 450 : -1).Value = (object?)values[i] ?? DBNull.Value;
        }
        for (var i = 0; i < pkValues.Length; i++) command.Parameters.Add($"@k{i}", SqlDbType.NVarChar, 450).Value = (object?)pkValues[i] ?? DBNull.Value;
        command.Parameters.Add("@modified", SqlDbType.DateTime2).Value = Utc(time);
        command.Parameters["@modified"].Scale = 3;
        await command.ExecuteNonQueryAsync();
    }

    public async Task MarkDeletedAsync(SyncTable table, string key, long time)
    {
        var pkValues = SyncValues.ParseKey(key);
        var where = string.Join(" AND ", table.PkColumns.Select((c, i) => $"{Bracket(c)} = @k{i}"));
        await using var command = Command($"UPDATE {Full(table)} SET [__deleted] = 1, [__modified_at] = @modified WHERE {where}");
        for (var i = 0; i < pkValues.Length; i++) command.Parameters.Add($"@k{i}", SqlDbType.NVarChar, 450).Value = (object?)pkValues[i] ?? DBNull.Value;
        command.Parameters.Add("@modified", SqlDbType.DateTime2).Value = Utc(time);
        command.Parameters["@modified"].Scale = 3;
        await command.ExecuteNonQueryAsync();
    }

    public async Task CommitAsync()
    {
        if (_transaction is not null) await _transaction.CommitAsync();
        _transaction = null;
        await DisposeAsync();
    }

    public async Task RollbackAsync()
    {
        try { if (_transaction is not null) await _transaction.RollbackAsync(); }
        finally { _transaction = null; await DisposeAsync(); }
    }

    public async ValueTask DisposeAsync()
    {
        if (_transaction is not null) { await _transaction.DisposeAsync(); _transaction = null; }
        if (_connection is not null) { await _connection.DisposeAsync(); _connection = null; }
    }
}
