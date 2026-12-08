using System.Text.Json.Serialization;
using Microsoft.Data.Sqlite;

namespace GEMI.Modules.Identite.Core.Synchronisation;

/// <summary>Table synchronisée : colonnes, clé primaire (dans l'ordre) et colonnes BLOB.</summary>
public sealed record SyncTable(string Name, IReadOnlyList<string> Columns, IReadOnlyList<string> PkColumns, IReadOnlySet<string> BlobColumns);

/// <summary>Ligne lue d'un côté : valeurs en texte, empreinte, heure du dernier changement (ms).</summary>
public sealed record SyncRow(string?[] Values, string Hash, long Time);

/// <summary>Contenu d'une table d'un côté : lignes présentes et heures des suppressions connues.</summary>
public sealed class SyncSide
{
    public Dictionary<string, SyncRow> Rows { get; } = [];
    public Dictionary<string, long> DeletedTimes { get; } = [];
}

/// <summary>Base distante (SQL Server en production, imitation en mémoire dans les tests) : ex-adapter de engine.js.</summary>
public interface ISyncRemote : IAsyncDisposable
{
    Task BeginAsync();
    /// <summary>Une seule synchronisation à la fois, quel que soit le PC qui la lance.</summary>
    Task LockAsync();
    Task EnsureTableAsync(SyncTable table);
    Task<SyncSide> ReadTableAsync(SyncTable table);
    Task UpsertAsync(SyncTable table, string key, string?[] values, long time);
    Task MarkDeletedAsync(SyncTable table, string key, long time);
    Task CommitAsync();
    Task RollbackAsync();
}

public sealed record SyncWrite(string Key, string?[]? Values, long Time, string? FromHash);

public sealed record SyncConflict(
    [property: JsonPropertyName("table")] string Table,
    [property: JsonPropertyName("key")] string Key,
    [property: JsonPropertyName("winner")] string Winner,
    [property: JsonPropertyName("localTime")] long LocalTime,
    [property: JsonPropertyName("remoteTime")] long RemoteTime);

/// <summary>Écritures à faire de chaque côté pour une table, et nouvel état synchronisé (null = oublier la ligne).</summary>
public sealed class SyncPlan
{
    public List<SyncWrite> ToRemote { get; } = [];
    public List<SyncWrite> ToLocal { get; } = [];
    public List<KeyValuePair<string, string?>> NextState { get; } = [];
    public List<SyncConflict> Conflicts { get; } = [];
}

/// <summary>Bilan d'une synchronisation, enregistré tel quel dans sync_runs.summary_json (mêmes clés qu'en Next.js).</summary>
public sealed class SyncSummary
{
    [JsonPropertyName("direction")] public string Direction { get; init; } = "push";
    [JsonPropertyName("tables")] public int Tables { get; init; }
    [JsonPropertyName("skippedTables")] public List<string> SkippedTables { get; init; } = [];
    [JsonPropertyName("pushed")] public int Pushed { get; set; }
    [JsonPropertyName("pulled")] public int Pulled { get; set; }
    [JsonPropertyName("conflicts")] public List<SyncConflict> Conflicts { get; } = [];
    [JsonPropertyName("deferred")] public List<string> Deferred { get; set; } = [];
    [JsonPropertyName("syncedAt")] public string? SyncedAt { get; set; }
    [JsonPropertyName("backupPath")] public string? BackupPath { get; set; }
}

/// <summary>
/// Moteur de synchronisation entre la base SQLite locale (base de travail) et une base distante
/// (ex-lib/sync/engine.js, même algorithme).
///   push : SQLite → distant ; le distant devient le miroir exact de la base locale.
///   pull : distant → SQLite ; la base locale devient la copie exacte du distant.
///   both : fusion à trois voies depuis le dernier état synchronisé ; si une même ligne a changé des deux
///          côtés, le changement le plus récent gagne (égalité : le local gagne) et un conflit est noté.
/// </summary>
public static class SyncEngine
{
    /// <summary>Secrets locaux et tables propres à la synchronisation : jamais synchronisés.</summary>
    public static readonly IReadOnlySet<string> ExcludedTables = new HashSet<string>(StringComparer.Ordinal)
    {
        "app_secrets", "security_lockouts", "sync_config", "sync_state", "sync_row_times", "sync_runs",
    };

    public static readonly string[] Directions = ["push", "pull", "both"];

    private const string TriggerVersion = "v2";

    private static string Quote(string name) => "\"" + name.Replace("\"", "\"\"") + "\"";

    // -------------------------------------------------------------------------------------------
    // Côté local (SQLite)
    // -------------------------------------------------------------------------------------------

    public static void EnsureLocalSyncTables(SqliteConnection db) => Execute(db, """
        CREATE TABLE IF NOT EXISTS sync_state (
          table_name TEXT NOT NULL,
          pk TEXT NOT NULL,
          row_hash TEXT NOT NULL,
          synced_at TEXT NOT NULL,
          PRIMARY KEY (table_name, pk)
        );
        CREATE TABLE IF NOT EXISTS sync_row_times (
          table_name TEXT NOT NULL,
          pk TEXT NOT NULL,
          changed_at TEXT NOT NULL,
          PRIMARY KEY (table_name, pk)
        );
        """);

    public static (List<SyncTable> Tables, List<string> Skipped) GetLocalTables(SqliteConnection db)
    {
        var tables = new List<SyncTable>();
        var skipped = new List<string>();
        var names = Query(db, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
            .Select(r => (string)r[0]!).Where(n => !ExcludedTables.Contains(n)).ToList();
        foreach (var name in names)
        {
            // PRAGMA table_info : cid, name, type, notnull, dflt_value, pk
            var info = Query(db, $"PRAGMA table_info({Quote(name)})");
            var pk = info.Where(c => Convert.ToInt64(c[5]) > 0).OrderBy(c => Convert.ToInt64(c[5])).Select(c => (string)c[1]!).ToList();
            if (pk.Count == 0) { skipped.Add(name); continue; }
            tables.Add(new SyncTable(
                name,
                info.Select(c => (string)c[1]!).ToList(),
                pk,
                info.Where(c => (c[2] as string ?? "").Contains("BLOB", StringComparison.OrdinalIgnoreCase)).Select(c => (string)c[1]!).ToHashSet()));
        }
        return (tables, skipped);
    }

    /// <summary>
    /// Note l'heure de chaque changement local pour départager les conflits. Corps DELETE + INSERT simple à dessein :
    /// dans un déclencheur, SQLite remplace « OR REPLACE » par la politique de l'instruction appelante, et un UPSERT
    /// de l'application (INSERT … ON CONFLICT DO UPDATE) échouerait au second changement d'une ligne.
    /// </summary>
    public static void InstallLocalChangeTriggers(SqliteConnection db, IEnumerable<SyncTable> tables)
    {
        var existing = Query(db, "SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE '__gemi_sync_%'")
            .Select(r => (string)r[0]!).ToHashSet();
        foreach (var table in tables)
        {
            var t = Quote(table.Name);
            var literal = table.Name.Replace("'", "''");
            string Key(string alias) => $"json_array({string.Join(", ", table.PkColumns.Select(c => $"CAST({alias}.{Quote(c)} AS TEXT)"))})";
            const string now = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
            string Body(string alias) => $"""

                  DELETE FROM sync_row_times WHERE table_name = '{literal}' AND pk = {Key(alias)};
                  INSERT INTO sync_row_times (table_name, pk, changed_at) VALUES ('{literal}', {Key(alias)}, {now});
                """;
            var safe = System.Text.RegularExpressions.Regex.Replace(table.Name, "[^A-Za-z0-9_]", "_");
            foreach (var (kind, @event, alias) in new[] { ("ai", "INSERT", "NEW"), ("au", "UPDATE", "NEW"), ("ad", "DELETE", "OLD") })
            {
                var name = $"__gemi_sync_{TriggerVersion}_{kind}_{safe}";
                if (existing.Contains(name)) continue;
                foreach (var old in existing.Where(o => o.EndsWith($"_{kind}_{safe}", StringComparison.Ordinal) && o != name).ToList())
                {
                    Execute(db, $"DROP TRIGGER IF EXISTS \"{old}\"");
                }
                Execute(db, $"CREATE TRIGGER \"{name}\" AFTER {@event} ON {t} BEGIN {Body(alias)} END;");
            }
        }
    }

    private static string?[] RowValues(SqliteDataReader reader, SyncTable table, Dictionary<string, int> ordinals) =>
        table.Columns.Select(c => SyncValues.Normalize(reader.GetValue(ordinals[c]))).ToArray();

    private static Dictionary<string, int> Ordinals(SqliteDataReader reader) =>
        Enumerable.Range(0, reader.FieldCount).ToDictionary(reader.GetName, i => i, StringComparer.Ordinal);

    public static SyncSide ReadLocalTable(SqliteConnection db, SyncTable table)
    {
        var times = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var row in Query(db, "SELECT pk, changed_at FROM sync_row_times WHERE table_name = @p0", table.Name))
        {
            times[(string)row[0]!] = (string)row[1]!;
        }
        var side = new SyncSide();
        using (var command = db.CreateCommand())
        {
            command.CommandText = $"SELECT * FROM {Quote(table.Name)}";
            using var reader = command.ExecuteReader();
            var ordinals = Ordinals(reader);
            while (reader.Read())
            {
                var values = RowValues(reader, table, ordinals);
                var key = SyncValues.Key(table.PkColumns.Select(c => SyncValues.Normalize(reader.GetValue(ordinals[c]))));
                object? time = times.TryGetValue(key, out var changed) ? changed : null;
                if (time is null && ordinals.TryGetValue("updated_at", out var u) && !reader.IsDBNull(u)) time = reader.GetValue(u);
                if (IsEmpty(time) && ordinals.TryGetValue("created_at", out var c) && !reader.IsDBNull(c)) time = reader.GetValue(c);
                side.Rows[key] = new SyncRow(values, SyncValues.Hash(values), SyncValues.ToMillis(time));
            }
        }
        // Les lignes supprimées ne laissent que leur heure de changement.
        foreach (var (key, time) in times)
        {
            if (!side.Rows.ContainsKey(key)) side.DeletedTimes[key] = SyncValues.ToMillis(time);
        }
        return side;
    }

    private static bool IsEmpty(object? value) => value is null || value is DBNull || (value is string s && s.Length == 0);

    public static Dictionary<string, string> ReadSyncState(SqliteConnection db, string tableName) =>
        Query(db, "SELECT pk, row_hash FROM sync_state WHERE table_name = @p0", tableName)
            .ToDictionary(r => (string)r[0]!, r => (string)r[1]!, StringComparer.Ordinal);

    // -------------------------------------------------------------------------------------------
    // Planification (sans effet de bord)
    // -------------------------------------------------------------------------------------------

    public static SyncPlan PlanTable(string direction, SyncSide local, SyncSide remote, IReadOnlyDictionary<string, string> state, Func<long> now)
    {
        var plan = new SyncPlan();
        var keys = new List<string>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var key in local.Rows.Keys.Concat(remote.Rows.Keys).Concat(state.Keys))
        {
            if (seen.Add(key)) keys.Add(key);
        }

        void SendToRemote(string key, SyncRow? l, long time)
        {
            plan.ToRemote.Add(new SyncWrite(key, l?.Values, time, null));
            plan.NextState.Add(new(key, l?.Hash));
        }
        void SendToLocal(string key, SyncRow? r, long time)
        {
            plan.ToLocal.Add(new SyncWrite(key, r?.Values, time, local.Rows.TryGetValue(key, out var current) ? current.Hash : null));
            plan.NextState.Add(new(key, r?.Hash));
        }
        long OrNow(long time) => time != 0 ? time : now();

        foreach (var key in keys)
        {
            var l = local.Rows.GetValueOrDefault(key);
            var r = remote.Rows.GetValueOrDefault(key);
            var hasState = state.TryGetValue(key, out var s);

            if ((l is not null && r is not null && l.Hash == r.Hash) || (l is null && r is null))
            {
                plan.NextState.Add(new(key, l?.Hash));
                continue;
            }
            var localTime = l?.Time ?? local.DeletedTimes.GetValueOrDefault(key);
            var remoteTime = r?.Time ?? remote.DeletedTimes.GetValueOrDefault(key);

            if (direction == "push") { SendToRemote(key, l, OrNow(localTime)); continue; }
            if (direction == "pull") { SendToLocal(key, r, OrNow(remoteTime)); continue; }

            var localChanged = l is not null ? !hasState || l.Hash != s : hasState;
            var remoteChanged = r is not null ? !hasState || r.Hash != s : hasState;
            if (localChanged && !remoteChanged) SendToRemote(key, l, OrNow(localTime));
            else if (remoteChanged && !localChanged) SendToLocal(key, r, OrNow(remoteTime));
            else
            {
                var localWins = localTime >= remoteTime;
                plan.Conflicts.Add(new SyncConflict("", key, localWins ? "local" : "remote", localTime, remoteTime));
                if (localWins) SendToRemote(key, l, OrNow(localTime));
                else SendToLocal(key, r, OrNow(remoteTime));
            }
        }
        return plan;
    }

    // -------------------------------------------------------------------------------------------
    // Écriture locale
    // -------------------------------------------------------------------------------------------

    private static object Denormalize(SyncTable table, string column, string? value)
    {
        if (value is null) return DBNull.Value;
        if (table.BlobColumns.Contains(column) && value.StartsWith("base64:", StringComparison.Ordinal)) return Convert.FromBase64String(value[7..]);
        return value;
    }

    private static List<string> ApplyLocal(SqliteConnection db, List<(SyncTable Table, SyncPlan Plan)> plans, string syncedAt)
    {
        var deferred = new List<string>();
        Execute(db, "PRAGMA foreign_keys = OFF");
        try
        {
            using var transaction = db.BeginTransaction();
            foreach (var (table, plan) in plans)
            {
                var t = Quote(table.Name);
                var cols = table.Columns.Select(Quote).ToList();
                var pkWhere = string.Join(" AND ", table.PkColumns.Select((c, i) => $"{Quote(c)} = @k{i}"));
                var nonPk = table.Columns.Where(c => !table.PkColumns.Contains(c)).ToList();
                var upsertSql = $"""
                    INSERT INTO {t} ({string.Join(", ", cols)}) VALUES ({string.Join(", ", cols.Select((_, i) => $"@c{i}"))})
                    ON CONFLICT({string.Join(", ", table.PkColumns.Select(Quote))})
                    {(nonPk.Count > 0 ? "DO UPDATE SET " + string.Join(", ", nonPk.Select(c => $"{Quote(c)} = excluded.{Quote(c)}")) : "DO NOTHING")}
                    """;
                var skipped = new HashSet<string>(StringComparer.Ordinal);

                foreach (var write in plan.ToLocal)
                {
                    var pkValues = SyncValues.ParseKey(write.Key);
                    // Contrôle optimiste : un utilisateur a pu modifier cette ligne pendant la lecture du distant.
                    string? nowHash = null;
                    using (var current = db.CreateCommand())
                    {
                        current.Transaction = transaction;
                        current.CommandText = $"SELECT * FROM {t} WHERE {pkWhere}";
                        for (var i = 0; i < pkValues.Length; i++) current.Parameters.AddWithValue($"@k{i}", (object?)pkValues[i] ?? DBNull.Value);
                        using var reader = current.ExecuteReader();
                        if (reader.Read()) nowHash = SyncValues.Hash(RowValues(reader, table, Ordinals(reader)));
                    }
                    if (nowHash != write.FromHash)
                    {
                        skipped.Add(write.Key);
                        deferred.Add($"{table.Name}:{write.Key}");
                        continue;
                    }

                    using (var command = db.CreateCommand())
                    {
                        command.Transaction = transaction;
                        if (write.Values is not null)
                        {
                            command.CommandText = upsertSql;
                            for (var i = 0; i < table.Columns.Count; i++) command.Parameters.AddWithValue($"@c{i}", Denormalize(table, table.Columns[i], write.Values[i]));
                        }
                        else
                        {
                            command.CommandText = $"DELETE FROM {t} WHERE {pkWhere}";
                            for (var i = 0; i < pkValues.Length; i++) command.Parameters.AddWithValue($"@k{i}", (object?)pkValues[i] ?? DBNull.Value);
                        }
                        command.ExecuteNonQuery();
                    }
                    Execute(db, """
                        INSERT INTO sync_row_times (table_name, pk, changed_at) VALUES (@p0, @p1, @p2)
                        ON CONFLICT(table_name, pk) DO UPDATE SET changed_at = excluded.changed_at
                        """, transaction, table.Name, write.Key, SyncValues.IsoString(write.Time));
                }

                foreach (var (key, hash) in plan.NextState)
                {
                    if (skipped.Contains(key)) continue;
                    if (hash is null) Execute(db, "DELETE FROM sync_state WHERE table_name = @p0 AND pk = @p1", transaction, table.Name, key);
                    else Execute(db, "INSERT OR REPLACE INTO sync_state (table_name, pk, row_hash, synced_at) VALUES (@p0, @p1, @p2, @p3)", transaction, table.Name, key, hash, syncedAt);
                }
            }

            // PRAGMA foreign_key_check : table, rowid, parent, fkid
            var violations = Query(db, "PRAGMA foreign_key_check", transaction);
            if (violations.Count > 0)
            {
                var sample = string.Join(", ", violations.Take(3).Select(v => $"{v[0]}→{v[2]}"));
                throw new InvalidOperationException($"Synchronisation annulée : {violations.Count} référence(s) cassée(s) dans SQLite ({sample}).");
            }
            transaction.Commit();
        }
        finally
        {
            Execute(db, "PRAGMA foreign_keys = ON");
        }
        return deferred;
    }

    // -------------------------------------------------------------------------------------------
    // Orchestration
    // -------------------------------------------------------------------------------------------

    /// <summary>runSync : une synchronisation complète. <paramref name="beforeLocalWrite"/> reçoit le nombre d'écritures locales (sauvegarde avant).</summary>
    public static async Task<SyncSummary> RunAsync(SqliteConnection db, ISyncRemote remote, string direction,
        Func<int, Task>? beforeLocalWrite = null, Func<long>? now = null)
    {
        if (!Directions.Contains(direction)) throw new ArgumentException($"Direction inconnue : {direction}");
        now ??= () => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        EnsureLocalSyncTables(db);
        var (tables, skipped) = GetLocalTables(db);
        InstallLocalChangeTriggers(db, tables);

        var syncedAt = SyncValues.IsoString(now());
        var summary = new SyncSummary { Direction = direction, Tables = tables.Count, SkippedTables = skipped };
        var plans = new List<(SyncTable, SyncPlan)>();

        await remote.BeginAsync();
        try
        {
            await remote.LockAsync();
            foreach (var table in tables)
            {
                await remote.EnsureTableAsync(table);
                var remoteSide = await remote.ReadTableAsync(table);
                var localSide = ReadLocalTable(db, table);
                var plan = PlanTable(direction, localSide, remoteSide, ReadSyncState(db, table.Name), now);
                plans.Add((table, plan));
                summary.Conflicts.AddRange(plan.Conflicts.Select(c => c with { Table = table.Name }));
            }

            var localWrites = plans.Sum(p => p.Item2.ToLocal.Count);
            if (localWrites > 0 && beforeLocalWrite is not null) await beforeLocalWrite(localWrites);

            foreach (var (table, plan) in plans)
            {
                foreach (var write in plan.ToRemote)
                {
                    if (write.Values is not null) await remote.UpsertAsync(table, write.Key, write.Values, write.Time);
                    else await remote.MarkDeletedAsync(table, write.Key, write.Time);
                }
                summary.Pushed += plan.ToRemote.Count;
            }
            await remote.CommitAsync();
        }
        catch
        {
            try { await remote.RollbackAsync(); } catch (Exception) { /* erreur d'origine conservée */ }
            throw;
        }

        summary.Deferred = ApplyLocal(db, plans, syncedAt);
        summary.Pulled = plans.Sum(p => p.Item2.ToLocal.Count) - summary.Deferred.Count;
        summary.SyncedAt = syncedAt;
        return summary;
    }

    // -------------------------------------------------------------------------------------------

    private static void Execute(SqliteConnection db, string sql, SqliteTransaction? transaction = null, params object?[] args)
    {
        using var command = db.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = sql;
        for (var i = 0; i < args.Length; i++) command.Parameters.AddWithValue($"@p{i}", args[i] ?? DBNull.Value);
        command.ExecuteNonQuery();
    }

    private static List<object?[]> Query(SqliteConnection db, string sql, params object?[] args) => Query(db, sql, null, args);

    private static List<object?[]> Query(SqliteConnection db, string sql, SqliteTransaction? transaction, params object?[] args)
    {
        using var command = db.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = sql;
        for (var i = 0; i < args.Length; i++) command.Parameters.AddWithValue($"@p{i}", args[i] ?? DBNull.Value);
        using var reader = command.ExecuteReader();
        var rows = new List<object?[]>();
        while (reader.Read())
        {
            var row = new object?[reader.FieldCount];
            for (var i = 0; i < row.Length; i++) row[i] = reader.IsDBNull(i) ? null : reader.GetValue(i);
            rows.Add(row);
        }
        return rows;
    }
}
