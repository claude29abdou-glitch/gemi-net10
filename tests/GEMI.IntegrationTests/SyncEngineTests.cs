using GEMI.Modules.Identite.Core.Synchronisation;
using GEMI.SharedKernel.Persistence;
using Microsoft.Data.Sqlite;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>
/// Moteur de synchronisation SQLite ↔ distant (ex-scripts/test-sync-engine.mjs), contre une imitation en mémoire
/// de SQL Server qui a la même sémantique que l'adaptateur (valeurs texte, suppressions logiques, heure de
/// modification, transactions).
/// </summary>
public sealed class SyncEngineTests : IDisposable
{
    private readonly string _dir = Directory.CreateTempSubdirectory("gemi-sync-test-").FullName;
    private long _clock = DateTimeOffset.Parse("2026-01-01T00:00:00Z").ToUnixTimeMilliseconds();
    private long Tick(long ms = 1000) => _clock += ms;

    public SyncEngineTests() => SqliteDatabase.EnsureEngine();

    public void Dispose()
    {
        SqliteConnection.ClearAllPools();
        try { Directory.Delete(_dir, true); } catch (IOException) { /* base encore ouverte après un échec */ }
    }

    private SqliteConnection MakeLocal(string name)
    {
        var db = new SqliteConnection($"Data Source={Path.Combine(_dir, name + ".db")};Foreign Keys=True;Pooling=False");
        db.Open();
        Exec(db, """
            CREATE TABLE units (id TEXT PRIMARY KEY, name TEXT NOT NULL, updated_at DATETIME);
            CREATE TABLE equipment (
              id TEXT PRIMARY KEY, label TEXT, qty INTEGER, price REAL,
              unit_id TEXT REFERENCES units(id), updated_at DATETIME
            );
            CREATE TABLE settings (key TEXT, scope TEXT, value TEXT, PRIMARY KEY (key, scope));
            CREATE TABLE app_secrets (name TEXT PRIMARY KEY, value TEXT);
            """);
        return db;
    }

    private static void Exec(SqliteConnection db, string sql, params object?[] args)
    {
        using var command = db.CreateCommand();
        command.CommandText = sql;
        for (var i = 0; i < args.Length; i++) command.Parameters.AddWithValue($"@p{i}", args[i] ?? DBNull.Value);
        command.ExecuteNonQuery();
    }

    private static object? Scalar(SqliteConnection db, string sql, params object?[] args)
    {
        using var command = db.CreateCommand();
        command.CommandText = sql;
        for (var i = 0; i < args.Length; i++) command.Parameters.AddWithValue($"@p{i}", args[i] ?? DBNull.Value);
        return command.ExecuteScalar();
    }

    /// <summary>Imitation de SQL Server : table → clé → ligne, transactions par copie au début.</summary>
    private sealed class FakeRemote(SyncEngineTests test) : ISyncRemote
    {
        public sealed class Row { public required string?[] Values; public long Time; public bool Deleted; }

        private Dictionary<string, Dictionary<string, Row>> _committed = [];
        private Dictionary<string, Dictionary<string, Row>>? _working;
        public Action<SyncTable>? OnRead;

        private static Dictionary<string, Dictionary<string, Row>> Clone(Dictionary<string, Dictionary<string, Row>> store) =>
            store.ToDictionary(t => t.Key, t => t.Value.ToDictionary(r => r.Key, r => new Row { Values = [.. r.Value.Values], Time = r.Value.Time, Deleted = r.Value.Deleted }));

        private Dictionary<string, Row> TableOf(string name)
        {
            if (!_working!.TryGetValue(name, out var rows)) _working[name] = rows = [];
            return rows;
        }

        public Dictionary<string, Row> Dump(string table) => _committed.GetValueOrDefault(table) ?? [];
        public void ExternalEdit(string table, string key, string?[] values) => _committed[table][key] = new Row { Values = values, Time = test.Tick() };
        public void ExternalDelete(string table, string key) { var row = _committed[table][key]; row.Deleted = true; row.Time = test.Tick(); }

        public Task BeginAsync() { _working = Clone(_committed); return Task.CompletedTask; }
        public Task LockAsync() => Task.CompletedTask;
        public Task EnsureTableAsync(SyncTable table) { TableOf(table.Name); return Task.CompletedTask; }
        public Task<SyncSide> ReadTableAsync(SyncTable table)
        {
            OnRead?.Invoke(table);
            var side = new SyncSide();
            foreach (var (key, row) in TableOf(table.Name))
            {
                if (row.Deleted) side.DeletedTimes[key] = row.Time;
                else side.Rows[key] = new SyncRow(row.Values, SyncValues.Hash(row.Values), row.Time);
            }
            return Task.FromResult(side);
        }
        public Task UpsertAsync(SyncTable table, string key, string?[] values, long time)
        {
            TableOf(table.Name)[key] = new Row { Values = [.. values], Time = time };
            return Task.CompletedTask;
        }
        public Task MarkDeletedAsync(SyncTable table, string key, long time)
        {
            if (TableOf(table.Name).TryGetValue(key, out var row)) { row.Deleted = true; row.Time = time; }
            return Task.CompletedTask;
        }
        public Task CommitAsync() { _committed = _working!; _working = null; return Task.CompletedTask; }
        public Task RollbackAsync() { _working = null; return Task.CompletedTask; }
        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
    }

    private Task<SyncSummary> Sync(SqliteConnection db, FakeRemote remote, string direction) =>
        SyncEngine.RunAsync(db, remote, direction, now: () => _clock);

    private static string K(params string[] values) => SyncValues.Key(values);

    private static FakeRemote.Row? RemoteRow(FakeRemote remote, string table, string id) => remote.Dump(table).GetValueOrDefault(K(id));

    // strftime('now') de SQLite ignore l'horloge simulée : heures de changement fixées à la main.
    private void Touch(SqliteConnection db, string table, string key) =>
        Exec(db, "INSERT OR REPLACE INTO sync_row_times VALUES (@p0, @p1, @p2)", table, key, SyncValues.IsoString(Tick()));

    [Fact]
    public async Task All_scenarios_of_the_Next_js_sync_engine_test()
    {
        // 1. PUSH : le distant devient le miroir de SQLite ; un second envoi ne change rien.
        using var a = MakeLocal("a");
        Exec(a, """
            INSERT INTO units VALUES ('u1', 'Magasin', NULL);
            INSERT INTO equipment VALUES ('e1', 'PC « Dell » l''unité', 2, 12.5, 'u1', NULL), ('e2', NULL, 1, NULL, 'u1', NULL);
            INSERT INTO settings VALUES ('lang', 'global', 'fr');
            INSERT INTO app_secrets VALUES ('k', 'secret');
            """);
        var remote = new FakeRemote(this);
        var s = await Sync(a, remote, "push");
        Assert.Equal(4, s.Pushed);
        Assert.Equal(K("e1", "PC « Dell » l'unité", "2", "12.5", "u1", null!), SyncValues.Key(RemoteRow(remote, "equipment", "e1")!.Values));
        Assert.True(remote.Dump("settings").ContainsKey(K("lang", "global")), "clé primaire composée");
        Assert.Empty(remote.Dump("app_secrets"));
        s = await Sync(a, remote, "push");
        Assert.Equal(0, s.Pushed + s.Pulled);

        // 2. PULL dans un poste vide : types rétablis par l'affinité de SQLite.
        using var b = MakeLocal("b");
        s = await Sync(b, remote, "pull");
        Assert.Equal(4, s.Pulled);
        Assert.Equal(2L, Scalar(b, "SELECT qty FROM equipment WHERE id = 'e1'"));
        Assert.Equal(12.5, Scalar(b, "SELECT price FROM equipment WHERE id = 'e1'"));
        Assert.Equal(DBNull.Value, Scalar(b, "SELECT label FROM equipment WHERE id = 'e2'"));
        s = await Sync(b, remote, "pull");
        Assert.Equal(0, s.Pulled);

        // 3. BOTH : les changements indépendants des deux côtés passent tous (ajout, modification, suppression).
        await Sync(a, remote, "both");
        Exec(a, "UPDATE equipment SET qty = 5 WHERE id = 'e1'"); Touch(a, "equipment", K("e1"));
        Exec(a, "INSERT INTO equipment VALUES ('e3', 'Local new', 1, NULL, 'u1', NULL)"); Touch(a, "equipment", K("e3"));
        remote.ExternalEdit("equipment", K("e2"), ["e2", "Edited on server", "9", null, "u1", null]);
        remote.ExternalEdit("units", K("u2"), ["u2", "Remote unit", null]);
        remote.ExternalDelete("settings", K("lang", "global"));
        s = await Sync(a, remote, "both");
        Assert.Equal("5", RemoteRow(remote, "equipment", "e1")!.Values[2]);
        Assert.NotNull(RemoteRow(remote, "equipment", "e3"));
        Assert.Equal("Edited on server", Scalar(a, "SELECT label FROM equipment WHERE id = 'e2'"));
        Assert.NotNull(Scalar(a, "SELECT 1 FROM units WHERE id = 'u2'"));
        Assert.Equal(0L, Scalar(a, "SELECT COUNT(*) FROM settings"));
        Assert.Empty(s.Conflicts);
        Exec(a, "DELETE FROM equipment WHERE id = 'e3'"); Touch(a, "equipment", K("e3"));
        await Sync(a, remote, "both");
        Assert.True(RemoteRow(remote, "equipment", "e3")!.Deleted, "suppression locale envoyée en suppression logique");
        s = await Sync(a, remote, "both");
        Assert.Equal(0, s.Pushed + s.Pulled + s.Conflicts.Count);

        // 4. CONFLIT : même ligne des deux côtés, la plus récente gagne.
        Exec(a, "UPDATE equipment SET label = 'local edit' WHERE id = 'e1'"); Touch(a, "equipment", K("e1"));
        remote.ExternalEdit("equipment", K("e1"), ["e1", "server edit (newer)", "5", "12.5", "u1", null]);
        s = await Sync(a, remote, "both");
        Assert.Single(s.Conflicts);
        Assert.Equal("remote", s.Conflicts[0].Winner);
        Assert.Equal("equipment", s.Conflicts[0].Table);
        Assert.Equal("server edit (newer)", Scalar(a, "SELECT label FROM equipment WHERE id = 'e1'"));
        remote.ExternalEdit("equipment", K("e1"), ["e1", "server edit (older)", "5", "12.5", "u1", null]);
        Exec(a, "UPDATE equipment SET label = 'local edit (newer)' WHERE id = 'e1'"); Touch(a, "equipment", K("e1"));
        s = await Sync(a, remote, "both");
        Assert.Equal("local", s.Conflicts[0].Winner);
        Assert.Equal("local edit (newer)", RemoteRow(remote, "equipment", "e1")!.Values[1]);

        // 5. Référence cassée à la réception : la transaction locale est entièrement annulée.
        remote.ExternalEdit("equipment", K("e9"), ["e9", "orphan", "1", null, "missing-unit", null]);
        remote.ExternalEdit("units", K("u3"), ["u3", "ok unit", null]);
        var error = await Assert.ThrowsAsync<InvalidOperationException>(() => Sync(a, remote, "both"));
        Assert.Contains("référence(s) cassée(s)", error.Message);
        Assert.Equal(0L, Scalar(a, "SELECT COUNT(*) FROM units WHERE id = 'u3'"));
        remote.ExternalDelete("equipment", K("e9"));
        await Sync(a, remote, "both");
        Assert.NotNull(Scalar(a, "SELECT 1 FROM units WHERE id = 'u3'"));

        // 6. Un utilisateur modifie une ligne pendant la lecture du serveur : elle est reportée, pas écrasée.
        remote.ExternalEdit("equipment", K("e2"), ["e2", "server value", "9", null, "u1", null]);
        // 'units' est lue après 'equipment' (ordre alphabétique) : equipment est déjà lue localement.
        remote.OnRead = table =>
        {
            if (table.Name != "units") return;
            Exec(a, "UPDATE equipment SET label = 'typed by user meanwhile' WHERE id = 'e2'");
            remote.OnRead = null;
        };
        s = await Sync(a, remote, "both");
        Assert.Single(s.Deferred);
        Assert.Equal("typed by user meanwhile", Scalar(a, "SELECT label FROM equipment WHERE id = 'e2'"));
        Touch(a, "equipment", K("e2"));
        await Sync(a, remote, "both");
        Assert.Equal("typed by user meanwhile", RemoteRow(remote, "equipment", "e2")!.Values[1]);

        // 7. Les déclencheurs notent les changements locaux avec le même format de clé que le moteur.
        Exec(a, "INSERT INTO settings VALUES ('x', 'y', '1')");
        Assert.NotNull(Scalar(a, "SELECT 1 FROM sync_row_times WHERE table_name = 'settings' AND pk = @p0", K("x", "y")));

        // 8. Non-régression : les UPSERT et INSERT OR IGNORE de l'application marchent avec les déclencheurs.
        for (var v = 1; v <= 3; v++)
        {
            Exec(a, "INSERT INTO settings (key, scope, value) VALUES ('lock', 'u1', @p0) ON CONFLICT(key, scope) DO UPDATE SET value = excluded.value", v.ToString());
        }
        Exec(a, "INSERT OR IGNORE INTO settings VALUES ('lock', 'u1', 'ignored')");
        Exec(a, "INSERT OR REPLACE INTO settings VALUES ('lock', 'u1', '4')");
        Assert.Equal("4", Scalar(a, "SELECT value FROM settings WHERE key = 'lock'"));
    }

    [Fact]
    public void Keys_hashes_and_numbers_are_written_exactly_like_Node_js()
    {
        // Valeurs de référence calculées avec Node.js (JSON.stringify, sha1, String(nombre)).
        string?[] values = ["e1", "PC « Dell » l'unité", "2", "12.5", null, "a\u0001\n\"\\/😀"];
        Assert.Equal("[\"e1\",\"PC « Dell » l'unité\",\"2\",\"12.5\",null,\"a\\u0001\\n\\\"\\\\/😀\"]", SyncValues.Key(values));
        Assert.Equal("997cb655e4b9c8935a04f6e881dd8e0eda0aefb4", SyncValues.Hash(values));
        Assert.Equal("0.1|3|1e+21|1e-7|123.456|-0.000001|9007199254740994|1.5e+300",
            string.Join("|", new[] { 0.1, 3, 1e21, 1e-7, 123.456, -0.000001, 9007199254740994d, 1.5e300 }.Select(SyncValues.JsNumber)));
        Assert.Equal(DateTimeOffset.Parse("2026-01-01T10:00:00Z").ToUnixTimeMilliseconds(), SyncValues.ToMillis("2026-01-01 10:00:00"));
        Assert.Equal(DateTimeOffset.Parse("2026-01-01T10:00:00.123Z").ToUnixTimeMilliseconds(), SyncValues.ToMillis("2026-01-01T10:00:00.123Z"));
        Assert.Equal(0, SyncValues.ToMillis("pas une date"));
    }
}
