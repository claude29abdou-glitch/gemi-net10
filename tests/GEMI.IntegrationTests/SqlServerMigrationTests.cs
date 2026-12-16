using Dapper;
using GEMI.IntegrationTests.Infrastructure;
using GEMI.Modules.Identite.Contracts;
using GEMI.Modules.Identite.Core.MigrationSqlServer;
using GEMI.Modules.Identite.Core.Synchronisation;
using Microsoft.Data.SqlClient;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.DependencyInjection;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>Migration de la base SQLite vers une base SQL Server de travail (étape 5B).</summary>
public sealed class SqlServerMigrationTests
{
    private static SqlServerSettings Target(string database)
    {
        var builder = new SqlConnectionStringBuilder(SqlServerFactAttribute.ConnectionString);
        var parts = builder.DataSource.Split(',');
        return new SqlServerSettings(parts[0], parts.Length > 1 ? int.Parse(parts[1]) : 1433, "", database, "dbo",
            builder.UserID, builder.Password, Encrypt: false, TrustServerCertificate: true);
    }

    private static async Task<int> MasterScalarAsync(string sql, object? param = null)
    {
        await using var connection = new SqlConnection((Target("master")).ConnectionString());
        await connection.OpenAsync();
        return await connection.ExecuteScalarAsync<int>(sql, param);
    }

    private static async Task DropAsync(string database)
    {
        SqlConnection.ClearAllPools();
        await using var connection = new SqlConnection(Target("master").ConnectionString());
        await connection.OpenAsync();
        await connection.ExecuteAsync($"IF DB_ID(N'{database}') IS NOT NULL BEGIN ALTER DATABASE [{database}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [{database}]; END");
    }

    private static string NewName() => "gemi_migr_" + Guid.NewGuid().ToString("N")[..10];

    [SqlServerFact]
    public async Task Copies_every_table_identically_and_keeps_the_schema_rules()
    {
        await using var host = await GemiTestHost.StartAsync();
        var person = await TestData.PersonAsync(host, lastName: "بن علي 😀");
        var equipment = await TestData.EquipmentInStockAsync(host, components: [("RAM", "Barrette 8 Go", "SN-RAM-1"), ("DISK", "SSD 512 Go", "SN-SSD-1")]);
        await TestData.ConsumableAsync(host, 12.5m);
        await host.ExecuteAsync("INSERT INTO sync_runs (started_at, direction, status) VALUES ('2026-12-08T10:00:00.000Z', 'push', 'success')");
        await host.ExecuteAsync("INSERT INTO sync_runs (started_at, direction, status) VALUES ('2026-12-08T11:00:00.000Z', 'pull', 'failed')");
        // Typage libre de SQLite : une valeur binaire rangée dans une colonne texte est convertie, et signalée.
        await host.ExecuteAsync("UPDATE personnel SET first_name = CAST('42' AS BLOB) WHERE id = @person", new { person });

        var database = NewName();
        try
        {
            var report = await SqlServerMigrator.RunAsync($"Data Source={host.Database.FilePath}", Target(database));

            Assert.True(report.Identical);
            Assert.True(report.CreatedDatabase);
            Assert.Contains(report.Warnings, w => w.StartsWith("personnel.first_name : 1 valeur(s)"));
            await using var sqlite = new SqliteConnection($"Data Source={host.Database.FilePath}");
            var tables = (await sqlite.QueryAsync<string>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")).ToHashSet();
            Assert.Equal(tables, report.Tables.Select(t => t.Table).ToHashSet());
            foreach (var table in report.Tables)
            {
                Assert.Equal(await sqlite.ExecuteScalarAsync<long>($"SELECT COUNT(*) FROM \"{table.Table}\""), table.SqlServerRows);
            }

            await using var sql = new SqlConnection(Target(database).ConnectionString());
            await sql.OpenAsync();
            Assert.Equal("بن علي 😀", await sql.ExecuteScalarAsync<string>("SELECT last_name FROM personnel WHERE id = @person", new { person }));
            Assert.Equal("42", await sql.ExecuteScalarAsync<string>("SELECT first_name FROM personnel WHERE id = @person", new { person }));
            Assert.Equal(12.5, await sql.ExecuteScalarAsync<double>("SELECT stock_quantity FROM consumables WHERE stock_quantity = 12.5"));
            Assert.Equal(SqlServerWorkingSchema.Collation, await sql.ExecuteScalarAsync<string>("SELECT CONVERT(NVARCHAR(128), DATABASEPROPERTYEX(DB_NAME(), 'Collation'))"));

            // Les règles du schéma suivent : unicité, CHECK, IDENTITY qui continue après la plus grande valeur copiée,
            // valeur par défaut CURRENT_TIMESTAMP au format texte de SQLite, et cascade ON DELETE.
            await Assert.ThrowsAsync<SqlException>(() => sql.ExecuteAsync("INSERT INTO users (id, username, password_hash) VALUES ('x', 'admin', 'h')"));
            await Assert.ThrowsAsync<SqlException>(() => sql.ExecuteAsync("INSERT INTO sync_config (singleton_key) VALUES (2)"));
            var maxRun = await sqlite.ExecuteScalarAsync<long>("SELECT MAX(id) FROM sync_runs");
            var newRun = await sql.ExecuteScalarAsync<long>("INSERT INTO sync_runs (started_at, direction, status) OUTPUT inserted.id VALUES ('x', 'push', 'running')");
            Assert.Equal(maxRun + 1, newRun);
            var createdAt = await sql.ExecuteScalarAsync<string>("INSERT INTO settings ([key], value) OUTPUT inserted.updated_at VALUES ('test.migration', 'ok')");
            Assert.Matches(@"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$", createdAt);
            Assert.Equal(2, await sql.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM equipment_components WHERE equipment_id = @equipment", new { equipment }));
            // Toutes les clés étrangères sont là ; celles dont SQL Server refuse l'action ON DELETE sont signalées.
            var sqliteFks = (await sqlite.QueryAsync<(string Table, long Id, string OnDelete)>(
                "SELECT m.name, f.id, f.on_delete FROM sqlite_master m, pragma_foreign_key_list(m.name) f WHERE m.type = 'table' GROUP BY m.name, f.id")).ToList();
            Assert.Equal(sqliteFks.Count, await sql.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM sys.foreign_keys"));
            var refused = report.Warnings.Count(w => w.Contains("refusé par SQL Server"));
            Assert.Equal(sqliteFks.Count(f => f.OnDelete != "NO ACTION") - refused,
                await sql.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM sys.foreign_keys WHERE delete_referential_action <> 0"));
        }
        finally
        {
            await DropAsync(database);
        }
    }

    [SqlServerFact]
    public async Task Never_writes_into_a_database_that_already_has_tables()
    {
        await using var host = await GemiTestHost.StartAsync();
        var database = NewName();
        try
        {
            await MasterScalarAsync($"CREATE DATABASE [{database}]; SELECT 0;");
            await using (var sql = new SqlConnection(Target(database).ConnectionString()))
            {
                await sql.ExecuteAsync("CREATE TABLE dbo.existante (id INT); INSERT INTO dbo.existante VALUES (7);");
            }

            var error = await Assert.ThrowsAsync<MigrationFailedException>(() => SqlServerMigrator.RunAsync($"Data Source={host.Database.FilePath}", Target(database)));
            Assert.Contains("contient déjà 1 table(s)", error.Message);
            await using var check = new SqlConnection(Target(database).ConnectionString());
            Assert.Equal(7, await check.ExecuteScalarAsync<int>("SELECT id FROM dbo.existante"));
        }
        finally
        {
            await DropAsync(database);
        }
    }

    [SqlServerFact]
    public async Task A_value_SQL_Server_cannot_hold_stops_the_migration_and_removes_the_new_database()
    {
        await using var host = await GemiTestHost.StartAsync();
        await host.ExecuteAsync("UPDATE equipment_categories SET requires_serial_number = 'premier' WHERE id = (SELECT id FROM equipment_categories ORDER BY id LIMIT 1)");
        var database = NewName();
        try
        {
            var error = await Assert.ThrowsAsync<MigrationFailedException>(() => SqlServerMigrator.RunAsync($"Data Source={host.Database.FilePath}", Target(database)));
            Assert.Contains("equipment_categories.requires_serial_number = « premier »", error.Message);
            Assert.Equal(0, await MasterScalarAsync("SELECT COUNT(*) FROM sys.databases WHERE name = @database", new { database }));
        }
        finally
        {
            await DropAsync(database);
        }
    }

    [SqlServerFact]
    public async Task Admin_migrates_from_the_settings_tab_with_the_saved_connection_and_it_is_audited()
    {
        await using var host = await GemiTestHost.StartAsync();
        await using var admin = host.As();
        static ISqlServerMigrationApi Api(IServiceProvider sp) => sp.GetRequiredService<ISqlServerMigrationApi>();

        // Sans réglages enregistrés : message clair, rien n'est tenté.
        Assert.False((await admin.RunAsync(sp => Api(sp).GetStateAsync())).ConnectionReady);
        var missing = await Assert.ThrowsAsync<BusinessRuleException>(() => admin.RunAsync(sp => Api(sp).MigrateAsync("GEMI_Base")));
        Assert.Contains("Enregistrez d’abord", missing.Message);

        var settings = Target("GEMI_Synchro");
        await admin.RunAsync(sp => sp.GetRequiredService<ISqlServerSyncApi>().SaveConfigAsync(new SqlServerSyncInput(
            false, settings.Server, settings.Port, "", settings.DatabaseName, "dbo", settings.Username, settings.Password, false, true, "push")));
        Assert.True((await admin.RunAsync(sp => Api(sp).GetStateAsync())).ConnectionReady);

        var sameAsSync = await Assert.ThrowsAsync<BusinessRuleException>(() => admin.RunAsync(sp => Api(sp).MigrateAsync("gemi_synchro")));
        Assert.Contains("base de synchronisation", sameAsSync.Message);
        await Assert.ThrowsAsync<BusinessRuleException>(() => admin.RunAsync(sp => Api(sp).MigrateAsync("x]; DROP DATABASE master; --")));

        await using (var viewer = host.As(Roles.Viewer, "viewer-id", "viewer"))
        {
            var refused = await Assert.ThrowsAsync<BusinessRuleException>(() => viewer.RunAsync(sp => Api(sp).MigrateAsync("GEMI_Base")));
            Assert.Equal(403, refused.StatusCode);
        }

        var database = NewName();
        try
        {
            var result = await admin.RunAsync(sp => Api(sp).MigrateAsync(database));
            Assert.Equal(database, result.Database);
            Assert.All(result.Tables, t => Assert.True(t.Identical));
            Assert.Equal(result.Tables.Sum(t => t.Rows), result.Rows);

            var state = await admin.RunAsync(sp => Api(sp).GetStateAsync());
            Assert.Equal(database, state.LastDatabase);
            Assert.Equal(result.Rows, state.LastRows);
            Assert.Equal(1, await host.ScalarAsync<long>("SELECT COUNT(*) FROM audit_logs WHERE action = 'SQLSERVER_MIGRATION' AND user_id = 'admin-user-id'"));

            // Deuxième essai sur la même base : refusé, et l'échec est journalisé.
            var again = await Assert.ThrowsAsync<BusinessRuleException>(() => admin.RunAsync(sp => Api(sp).MigrateAsync(database)));
            Assert.Contains("contient déjà", again.Message);
            Assert.Equal(1, await host.ScalarAsync<long>("SELECT COUNT(*) FROM audit_logs WHERE action = 'SQLSERVER_MIGRATION_FAILED'"));
        }
        finally
        {
            await DropAsync(database);
        }
    }

    [SqlServerFact]
    public async Task Admin_switches_GEMI_to_the_migrated_database_then_back_to_SQLite_without_losing_entries()
    {
        await using var host = await GemiTestHost.StartAsync();
        await using var admin = host.As();
        static ISqlServerMigrationApi Api(IServiceProvider sp) => sp.GetRequiredService<ISqlServerMigrationApi>();
        static Task<T> Get<T>(IServiceProvider sp) where T : notnull => Task.FromResult(sp.GetRequiredService<T>());
        var engine = await admin.RunAsync(Get<DatabaseEngine>);
        var pointer = (await admin.RunAsync(Get<DatabaseEngineStore>)).FilePath;

        var settings = Target("GEMI_Synchro");
        await admin.RunAsync(sp => sp.GetRequiredService<ISqlServerSyncApi>().SaveConfigAsync(new SqlServerSyncInput(
            true, settings.Server, settings.Port, "", settings.DatabaseName, "dbo", settings.Username, settings.Password, false, true, "push")));
        var before = await TestData.PersonAsync(host, lastName: "Avant bascule");
        var people = await host.ScalarAsync<long>("SELECT COUNT(*) FROM personnel");

        // Une opération commencée avant la bascule ne doit pas écrire ensuite dans l'ancienne base.
        await using var stale = host.As();
        var staleSession = await stale.RunAsync(Get<IDbSession>);

        var database = NewName();
        try
        {
            var result = await admin.RunAsync(sp => Api(sp).MigrateAsync(database, switchToSqlServer: true));
            Assert.True(result.Switched);
            Assert.True(engine.IsSqlServer);
            var state = await admin.RunAsync(sp => Api(sp).GetStateAsync());
            Assert.True(state.WorkingOnSqlServer);
            Assert.EndsWith($"/ {database}", state.WorkingDatabase);
            var saved = await File.ReadAllTextAsync(pointer);
            Assert.Contains("\"sqlserver\"", saved);
            Assert.DoesNotContain(settings.Password, saved);

            // GEMI lit et écrit maintenant dans SQL Server ; gemi.db ne bouge plus.
            Assert.Equal(people, await host.ScalarAsync<long>("SELECT COUNT(*) FROM personnel"));
            Assert.Equal(1, await host.ScalarAsync<long>("SELECT COUNT(*) FROM audit_logs WHERE action = 'SQLSERVER_MIGRATION'"));
            var after = await TestData.PersonAsync(host, lastName: "Après bascule");
            await using (var server = new SqlConnection(Target(database).ConnectionString()))
            {
                Assert.Equal(1, await server.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM personnel WHERE id = @after", new { after }));
            }
            await using (var file = new SqliteConnection($"Data Source={host.Database.FilePath};Pooling=False"))
            {
                Assert.Equal(0L, await file.ExecuteScalarAsync<long>("SELECT COUNT(*) FROM personnel WHERE id = @after", new { after }));
            }

            var changed = await Assert.ThrowsAsync<BusinessRuleException>(() => staleSession.InTransactionAsync(() =>
                staleSession.ExecuteAsync("UPDATE personnel SET last_name = 'perdu' WHERE id = @before", new { before })));
            Assert.Equal(409, changed.StatusCode);
            Assert.Contains("vient de changer", changed.Message);

            // Sur SQL Server : plus de synchronisation (gemi.db est périmé), plus de nouvelle migration.
            var sync = await Assert.ThrowsAsync<SqlServerModeException>(() => admin.RunAsync(sp => sp.GetRequiredService<ISqlServerSyncApi>().RunNowAsync()));
            Assert.Equal(409, sync.StatusCode);
            var twice = await Assert.ThrowsAsync<BusinessRuleException>(() => admin.RunAsync(sp => Api(sp).MigrateAsync(NewName(), true)));
            Assert.Equal(409, twice.StatusCode);

            await using (var viewer = host.As(Roles.Viewer, "viewer-id", "viewer"))
            {
                Assert.Equal(403, (await Assert.ThrowsAsync<BusinessRuleException>(() => viewer.RunAsync(sp => Api(sp).SwitchBackToSqliteAsync()))).StatusCode);
            }

            // Retour : gemi.db est reconstruit depuis SQL Server, l'ancien est gardé dans les sauvegardes.
            var back = await admin.RunAsync(sp => Api(sp).SwitchBackToSqliteAsync());
            Assert.False(engine.IsSqlServer);
            Assert.Equal(database, back.SqlServerDatabase);
            Assert.True(File.Exists(back.PreviousDatabaseBackup));
            Assert.Contains("\"sqlite\"", await File.ReadAllTextAsync(pointer));
            Assert.Equal(1, await host.ScalarAsync<long>("SELECT COUNT(*) FROM personnel WHERE id = @after", new { after }));
            Assert.Equal("Avant bascule", await host.ScalarAsync<string>("SELECT last_name FROM personnel WHERE id = @before", new { before }));
            Assert.Equal(1, await host.ScalarAsync<long>("SELECT COUNT(*) FROM audit_logs WHERE action = 'SQLSERVER_SWITCH_BACK_TO_SQLITE'"));
            await using (var previous = new SqliteConnection($"Data Source={back.PreviousDatabaseBackup};Mode=ReadOnly;Pooling=False"))
            {
                Assert.Equal(0L, await previous.ExecuteScalarAsync<long>("SELECT COUNT(*) FROM personnel WHERE id = @after", new { after }));
            }
            Assert.False((await admin.RunAsync(sp => Api(sp).GetStateAsync())).WorkingOnSqlServer);
            Assert.Equal(409, (await Assert.ThrowsAsync<BusinessRuleException>(() => admin.RunAsync(sp => Api(sp).SwitchBackToSqliteAsync()))).StatusCode);
            // La base SQL Server reste en place (rien n'est supprimé chez l'utilisateur).
            Assert.Equal(1, await MasterScalarAsync("SELECT COUNT(*) FROM sys.databases WHERE name = @database", new { database }));
        }
        finally
        {
            await DropAsync(database);
        }
    }

    [SqlServerFact]
    public async Task On_SQL_Server_the_admin_refreshes_gemi_db_as_a_verified_local_copy()
    {
        await using var host = await GemiTestHost.StartAsync();
        await using var admin = host.As();
        static ISqlServerMigrationApi Api(IServiceProvider sp) => sp.GetRequiredService<ISqlServerMigrationApi>();
        static Task<T> Get<T>(IServiceProvider sp) where T : notnull => Task.FromResult(sp.GetRequiredService<T>());
        var engine = await admin.RunAsync(Get<DatabaseEngine>);
        var store = await admin.RunAsync(Get<DatabaseEngineStore>);

        // Sur SQLite, gemi.db est la base de travail : pas de copie locale.
        Assert.Equal(409, (await Assert.ThrowsAsync<BusinessRuleException>(() => admin.RunAsync(sp => Api(sp).RefreshLocalCopyAsync()))).StatusCode);
        Assert.Equal(409, (await Assert.ThrowsAsync<BusinessRuleException>(() => admin.RunAsync(async sp => { await Api(sp).SetLocalCopyIntervalAsync(30); return true; }))).StatusCode);

        var settings = Target("GEMI_Synchro");
        await admin.RunAsync(sp => sp.GetRequiredService<ISqlServerSyncApi>().SaveConfigAsync(new SqlServerSyncInput(
            true, settings.Server, settings.Port, "", settings.DatabaseName, "dbo", settings.Username, settings.Password, false, true, "push")));
        var database = NewName();
        try
        {
            await admin.RunAsync(sp => Api(sp).MigrateAsync(database, switchToSqlServer: true));
            Assert.True(engine.IsSqlServer);
            var state = await admin.RunAsync(sp => Api(sp).GetStateAsync());
            Assert.Null(state.LocalCopyAt);
            Assert.Equal(0, state.LocalCopyMinutes);

            var after = await TestData.PersonAsync(host, lastName: "Saisie sur SQL Server");
            await using (var file = new SqliteConnection($"Data Source={host.Database.FilePath};Pooling=False"))
            {
                Assert.Equal(0L, await file.ExecuteScalarAsync<long>("SELECT COUNT(*) FROM personnel WHERE id = @after", new { after }));
            }
            string localKey;
            await using (var file = new SqliteConnection($"Data Source={host.Database.FilePath};Pooling=False"))
            {
                localKey = await file.ExecuteScalarAsync<string>("SELECT value FROM app_secrets WHERE name = 'sync_encryption_key'") ?? "";
            }
            // Clé différente côté SQL Server : la copie doit garder la clé locale, sinon base-de-travail.json devient illisible.
            await using (var server = new SqlConnection(Target(database).ConnectionString()))
            {
                await server.ExecuteAsync("UPDATE app_secrets SET value = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' WHERE name = 'sync_encryption_key'");
            }

            await using (var viewer = host.As(Roles.Viewer, "viewer-id", "viewer"))
            {
                Assert.Equal(403, (await Assert.ThrowsAsync<BusinessRuleException>(() => viewer.RunAsync(sp => Api(sp).RefreshLocalCopyAsync()))).StatusCode);
            }

            var copy = await admin.RunAsync(sp => Api(sp).RefreshLocalCopyAsync());
            Assert.True(copy.Rows > 0);
            Assert.True(engine.IsSqlServer);
            await using (var file = new SqliteConnection($"Data Source={host.Database.FilePath};Mode=ReadOnly;Pooling=False"))
            {
                Assert.Equal(1L, await file.ExecuteScalarAsync<long>("SELECT COUNT(*) FROM personnel WHERE id = @after", new { after }));
                Assert.Equal(localKey, await file.ExecuteScalarAsync<string>("SELECT value FROM app_secrets WHERE name = 'sync_encryption_key'"));
                Assert.Equal("ok", await file.ExecuteScalarAsync<string>("PRAGMA integrity_check"));
            }
            Assert.Equal(settings.Password, store.Read()!.Password);
            Assert.False(File.Exists(host.Database.FilePath + ".copie-locale.tmp"));
            state = await admin.RunAsync(sp => Api(sp).GetStateAsync());
            Assert.Equal(copy.CopiedAt, state.LocalCopyAt);
            Assert.Equal(copy.Rows, state.LocalCopyRows);
            Assert.Null(state.LocalCopyError);
            Assert.Equal(1, await host.ScalarAsync<long>("SELECT COUNT(*) FROM audit_logs WHERE action = 'SQLITE_LOCAL_COPY'"));

            // Réglage de la synchronisation automatique, gardé à côté de gemi.db.
            await admin.RunAsync(async sp => { await Api(sp).SetLocalCopyIntervalAsync(30); return true; });
            Assert.Equal(30, (await admin.RunAsync(sp => Api(sp).GetStateAsync())).LocalCopyMinutes);
            Assert.Contains("\"local_copy_minutes\": 30", await File.ReadAllTextAsync(store.FilePath));
            await Assert.ThrowsAsync<BusinessRuleException>(() => admin.RunAsync(async sp => { await Api(sp).SetLocalCopyIntervalAsync(7); return true; }));

            // Retour à SQLite : toujours possible après une copie locale.
            await admin.RunAsync(sp => Api(sp).SwitchBackToSqliteAsync());
            Assert.False(engine.IsSqlServer);
            Assert.Equal(1, await host.ScalarAsync<long>("SELECT COUNT(*) FROM personnel WHERE id = @after", new { after }));
        }
        finally
        {
            await DropAsync(database);
        }
    }

    [Fact]
    public void Automatic_local_copy_waits_for_the_chosen_interval()
    {
        var service = new AutoLocalCopyService(null!, new DatabaseEngine(), null!, Microsoft.Extensions.Logging.Abstractions.NullLogger<AutoLocalCopyService>.Instance);
        var now = DateTimeOffset.Parse("2026-12-16T12:00:00Z");
        Assert.True(service.IsDue(new DatabaseEngineStore.LocalCopyStatus(30, null, null, null), now));
        Assert.False(service.IsDue(new DatabaseEngineStore.LocalCopyStatus(30, "2026-12-16T11:45:00.000Z", 10, null), now));
        Assert.True(service.IsDue(new DatabaseEngineStore.LocalCopyStatus(30, "2026-12-16T11:30:00.000Z", 10, null), now));
    }

    [Fact]
    public void Converts_SQLite_values_without_loss_or_refuses_them()
    {
        static string Where() => "test";
        Assert.Equal((5L, true), SqlServerMigrator.Convert("5", WorkingType.Integer, Where));
        Assert.Equal((3L, true), SqlServerMigrator.Convert(3.0, WorkingType.Integer, Where));
        Assert.Throws<MigrationFailedException>(() => SqlServerMigrator.Convert(3.5, WorkingType.Integer, Where));
        Assert.Throws<MigrationFailedException>(() => SqlServerMigrator.Convert("05", WorkingType.Integer, Where));
        Assert.Equal((2.0, false), SqlServerMigrator.Convert(2L, WorkingType.Real, Where));
        Assert.Equal(("12", true), SqlServerMigrator.Convert(12L, WorkingType.Text, Where));
        Assert.Equal((null, false), SqlServerMigrator.Convert(null, WorkingType.Text, Where));
        Assert.NotEqual(SqlServerMigrator.RowHash(["1"]), SqlServerMigrator.RowHash([1L]));
        Assert.NotEqual(SqlServerMigrator.RowHash(["a", "b"]), SqlServerMigrator.RowHash(["a\u001fb"]));

        Assert.Equal("CONVERT(NVARCHAR(19), SYSUTCDATETIME(), 120)", SqlServerWorkingSchema.DefaultExpression("CURRENT_TIMESTAMP"));
        Assert.Equal("N'{}'", SqlServerWorkingSchema.DefaultExpression("'{}'"));
        Assert.Equal("1433", SqlServerWorkingSchema.DefaultExpression("1433"));
        Assert.False(SqlServerMigrator.IsValidDatabaseName("GEMI; DROP DATABASE x"));
        Assert.True(SqlServerMigrator.IsValidDatabaseName("GEMI_Travail"));
    }
}
