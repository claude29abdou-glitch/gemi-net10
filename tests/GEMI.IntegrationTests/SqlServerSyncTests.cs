using Dapper;
using GEMI.IntegrationTests.Infrastructure;
using GEMI.Modules.Identite.Contracts;
using GEMI.Modules.Identite.Core.Synchronisation;
using Microsoft.Data.SqlClient;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>
/// Test qui demande un vrai SQL Server : chaîne de connexion (compte sa ou équivalent) dans la variable
/// d'environnement GEMI_TEST_SQLSERVER, par ex. « Server=localhost,1433;User Id=sa;Password=…;TrustServerCertificate=True ».
/// Sans elle, le test est ignoré.
/// </summary>
public sealed class SqlServerFactAttribute : FactAttribute
{
    public static string? ConnectionString => Environment.GetEnvironmentVariable("GEMI_TEST_SQLSERVER");

    public SqlServerFactAttribute()
    {
        if (string.IsNullOrWhiteSpace(ConnectionString)) Skip = "GEMI_TEST_SQLSERVER non défini (aucun SQL Server de test).";
        // Synchronisation et migration partent de la base SQLite : sans objet quand toute la suite tourne déjà sur SQL Server.
        else if (Infrastructure.GemiTestHost.RunOnSqlServer) Skip = SqliteOnlyFactAttribute.Reason;
    }
}

/// <summary>Test du moteur SQLite lui-même (fichier gemi.db, schéma, PRAGMA) : ignoré quand la suite tourne sur SQL Server.</summary>
public sealed class SqliteOnlyFactAttribute : FactAttribute
{
    public const string Reason = "Propre à la base SQLite (GEMI_TEST_ENGINE=sqlserver).";

    public SqliteOnlyFactAttribute()
    {
        if (Infrastructure.GemiTestHost.RunOnSqlServer) Skip = Reason;
    }
}

/// <summary>Synchronisation avec un vrai SQL Server, réglages chiffrés, et scripts SQL Server générés (ex-test-sqlserver-build.mjs).</summary>
public sealed class SqlServerSyncTests
{
    /// <summary>Base SQL Server jetable, supprimée à la fin.</summary>
    private sealed class ScratchDatabase : IAsyncDisposable
    {
        public string Name { get; } = "gemi_test_" + Guid.NewGuid().ToString("N")[..12];
        private readonly SqlConnectionStringBuilder _builder = new(SqlServerFactAttribute.ConnectionString);

        public static async Task<ScratchDatabase> CreateAsync(bool create = true)
        {
            var scratch = new ScratchDatabase();
            if (create) await scratch.ExecuteOnMasterAsync($"CREATE DATABASE [{scratch.Name}]");
            return scratch;
        }

        public async Task ExecuteOnMasterAsync(string sql)
        {
            await using var connection = new SqlConnection(new SqlConnectionStringBuilder(_builder.ConnectionString) { InitialCatalog = "master", Pooling = false }.ConnectionString);
            await connection.OpenAsync();
            await connection.ExecuteAsync(sql, commandTimeout: 300);
        }

        public SqlConnection Open() => new(new SqlConnectionStringBuilder(_builder.ConnectionString) { InitialCatalog = Name, Pooling = false }.ConnectionString);

        public SqlServerSyncInput Input(string direction, bool enabled = true) => new(
            enabled, _builder.DataSource.Split(',')[0], _builder.DataSource.Contains(',') ? int.Parse(_builder.DataSource.Split(',')[1]) : 1433,
            "", Name, "dbo", _builder.UserID, _builder.Password, Encrypt: false, TrustServerCertificate: true, direction);

        public async ValueTask DisposeAsync()
        {
            SqlConnection.ClearAllPools();
            await ExecuteOnMasterAsync($"IF DB_ID(N'{Name}') IS NOT NULL BEGIN ALTER DATABASE [{Name}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [{Name}]; END");
        }
    }

    [SqlServerFact]
    public async Task Push_then_two_way_sync_against_a_real_SQL_Server()
    {
        await using var host = await GemiTestHost.StartAsync();
        await using var server = await ScratchDatabase.CreateAsync();
        await using var admin = host.As();

        await admin.RunAsync(sp => sp.GetRequiredService<ISqlServerSyncApi>().SaveConfigAsync(server.Input("push")));
        var info = await admin.RunAsync(sp => sp.GetRequiredService<ISqlServerSyncApi>().TestConnectionAsync(server.Input("push") with { Password = null }));
        Assert.Equal(server.Name, info.Database);
        Assert.StartsWith("Microsoft SQL Server", info.Version);

        // 1. Envoi : SQL Server devient le miroir de SQLite ; les secrets ne partent jamais.
        var push = await admin.RunAsync(sp => sp.GetRequiredService<ISqlServerSyncApi>().RunNowAsync());
        Assert.True(push.Pushed > 0);
        await using (var sql = server.Open())
        {
            Assert.Equal(await host.ScalarAsync<long>("SELECT COUNT(*) FROM users"), await sql.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM dbo.users WHERE __deleted = 0"));
            Assert.Null(await sql.ExecuteScalarAsync<int?>("SELECT OBJECT_ID(N'dbo.app_secrets', N'U')"));
            Assert.NotNull(await sql.ExecuteScalarAsync<int?>("SELECT OBJECT_ID(N'dbo.TR_gemi_users_touch', N'TR')"));
        }
        var again = await admin.RunAsync(sp => sp.GetRequiredService<ISqlServerSyncApi>().RunNowAsync());
        // Seule la ligne du journal d'audit écrite après la première synchronisation part encore (comme en Next.js).
        Assert.Equal(1, again.Pushed);
        Assert.Equal(0, again.Pulled);

        // 2. Deux sens : une modification faite dans SQL Server par un autre outil revient dans SQLite.
        await admin.RunAsync(sp => sp.GetRequiredService<ISqlServerSyncApi>().SaveConfigAsync(server.Input("both")));
        var rankId = await host.ScalarAsync<string>("SELECT id FROM ranks ORDER BY id LIMIT 1");
        await using (var sql = server.Open())
        {
            await Task.Delay(50);
            await sql.ExecuteAsync("UPDATE dbo.ranks SET label_fr = N'Modifié dans SQL Server' WHERE id = @rankId", new { rankId });
            Assert.True(await sql.ExecuteScalarAsync<DateTime>("SELECT __modified_at FROM dbo.ranks WHERE id = @rankId", new { rankId }) > DateTime.UtcNow.AddMinutes(-1),
                "le déclencheur date la modification externe");
        }
        var both = await admin.RunAsync(sp => sp.GetRequiredService<ISqlServerSyncApi>().RunNowAsync());
        Assert.Equal(1, both.Pulled);
        Assert.Equal(0, both.Conflicts);
        Assert.NotNull(both.BackupPath);
        Assert.True(File.Exists(both.BackupPath));
        Assert.Equal("Modifié dans SQL Server", await host.ScalarAsync<string>("SELECT label_fr FROM ranks WHERE id = @rankId", new { rankId }));

        // Et une modification locale part vers SQL Server.
        await host.ExecuteAsync("UPDATE organizational_units SET name_fr = 'Modifié dans GEMI' WHERE id = @id", new { id = TestData.ServiceUnit });
        var back = await admin.RunAsync(sp => sp.GetRequiredService<ISqlServerSyncApi>().RunNowAsync());
        Assert.Equal(0, back.Pulled);
        Assert.Equal(2, back.Pushed); // la structure modifiée et la ligne d'audit de la synchronisation précédente
        await using (var sql = server.Open())
        {
            Assert.Equal("Modifié dans GEMI", await sql.ExecuteScalarAsync<string>("SELECT name_fr FROM dbo.organizational_units WHERE id = @id", new { id = TestData.ServiceUnit }));
        }

        // Historique, état et journal d'audit.
        var state = await admin.RunAsync(sp => sp.GetRequiredService<ISqlServerSyncApi>().GetStateAsync());
        Assert.Equal(4, state.Runs.Count);
        Assert.All(state.Runs, r => Assert.Equal("success", r.Status));
        Assert.Equal("success", state.Config.LastStatus);
        Assert.True(state.Config.HasPassword);
        Assert.Equal(4, await host.ScalarAsync<long>("SELECT COUNT(*) FROM audit_logs WHERE action = 'SYNC_RUN'"));
        Assert.DoesNotContain(server.Input("push").Password!, await host.ScalarAsync<string>("SELECT password_enc FROM sync_config"));
    }

    [SqlServerFact]
    public async Task Unreachable_database_is_reported_and_recorded()
    {
        await using var host = await GemiTestHost.StartAsync();
        await using var server = await ScratchDatabase.CreateAsync(create: false);
        await using var admin = host.As();
        await admin.RunAsync(sp => sp.GetRequiredService<ISqlServerSyncApi>().SaveConfigAsync(server.Input("push")));
        var error = await Assert.ThrowsAsync<SyncFailedException>(() => admin.RunAsync(sp => sp.GetRequiredService<ISqlServerSyncApi>().RunNowAsync()));
        Assert.Equal("Base de données introuvable ou accès refusé sur SQL Server.", error.Message);
        Assert.Equal("error", await host.ScalarAsync<string>("SELECT status FROM sync_runs ORDER BY id DESC LIMIT 1"));
        Assert.Equal(1, await host.ScalarAsync<long>("SELECT COUNT(*) FROM audit_logs WHERE action = 'SYNC_FAILED'"));
    }

    [SqlServerFact]
    public async Task Generated_full_script_builds_the_database_with_the_current_data()
    {
        await using var host = await GemiTestHost.StartAsync();
        await using var server = await ScratchDatabase.CreateAsync(create: false);
        string script;
        await using (var db = new SqliteConnection($"Data Source={host.Database.FilePath};Pooling=False"))
        {
            await db.OpenAsync();
            script = SqlServerScriptGenerator.DatabaseScript(db, includeData: true, server.Name);
            var clean = SqlServerScriptGenerator.DatabaseScript(db, includeData: false, server.Name);
            Assert.DoesNotContain("app_secrets] (", script.Split("-- 6. Chargement")[1]);
            Assert.Contains("CREATE TABLE [dbo].[sync_runs]", clean);
            using var zip = new System.IO.Compression.ZipArchive(new MemoryStream(SqlServerScriptGenerator.DeploymentZip(db, server.Name)));
            Assert.Equal(["GEMI_SQLServer_Full_Snapshot.sql", "GEMI_SQLServer_Clean_Schema.sql", "deploy_to_sqlserver.ps1", "deploy.bat", "GUIDE_DEPLOIEMENT_SQLSERVER.txt"],
                zip.Entries.Select(e => e.FullName).ToArray());
        }

        // Exécution lot par lot (séparateur GO), comme sqlcmd ou deploy_to_sqlserver.ps1.
        var batches = System.Text.RegularExpressions.Regex.Split(script.TrimStart('﻿'), @"^\s*GO\s*$", System.Text.RegularExpressions.RegexOptions.Multiline);
        await using (var master = new SqlConnection(new SqlConnectionStringBuilder(SqlServerFactAttribute.ConnectionString) { InitialCatalog = "master", Pooling = false }.ConnectionString))
        {
            await master.OpenAsync();
            foreach (var batch in batches.Select(b => b.Trim()).Where(b => b.Length > 0))
            {
                await master.ExecuteAsync(batch, commandTimeout: 300);
            }
        }
        await using var sql = server.Open();
        Assert.Equal(await host.ScalarAsync<long>("SELECT COUNT(*) FROM organizational_units"), await sql.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM dbo.organizational_units"));
        Assert.Equal(await host.ScalarAsync<long>("SELECT COUNT(*) FROM users"), await sql.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM dbo.users"));
        Assert.True(await sql.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM sys.foreign_keys") > 20);

        // La synchronisation s'appuie ensuite sur cette base typée (INT, DECIMAL, DATETIME2) sans voir de faux changements.
        await using var admin = host.As();
        await admin.RunAsync(sp => sp.GetRequiredService<ISqlServerSyncApi>().SaveConfigAsync(server.Input("both")));
        var first = await admin.RunAsync(sp => sp.GetRequiredService<ISqlServerSyncApi>().RunNowAsync());
        var second = await admin.RunAsync(sp => sp.GetRequiredService<ISqlServerSyncApi>().RunNowAsync());
        Assert.Equal(0, second.Pulled);
        Assert.Equal(0, second.Conflicts);
        Assert.True(second.Pushed <= 1, $"premier passage : {first.Message} ; second : {second.Message}");
    }

    [SqliteOnlyFact]
    public async Task Password_encrypted_by_the_Next_js_version_is_still_readable()
    {
        await using var host = await GemiTestHost.StartAsync();
        // Clé et mot de passe chiffrés avec Node.js (crypto aes-256-gcm), format « v1:iv:tag:données ».
        await host.ExecuteAsync("INSERT OR REPLACE INTO app_secrets (name, value) VALUES ('sync_encryption_key', 'BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=')");
        await host.ExecuteAsync("""
            INSERT INTO sync_config (singleton_key, enabled, server, database_name, username, password_enc, direction)
            VALUES (1, 1, 'srv', 'GEMI', 'sa', 'v1:AwMDAwMDAwMDAwMD:LMzI0GIIPkrjUfd73z99KQ==:aJHXLj5NczIbMzA5y5RW', 'both')
            """);
        await using var admin = host.As();
        var config = await admin.RunAsync(sp => sp.GetRequiredService<SyncConfigStore>().GetWithSecretAsync());
        Assert.Equal("Mot-de-passe é", config!.Value.Settings.Password);

        // Validation reprise de config.js.
        var invalid = await Assert.ThrowsAnyAsync<Exception>(() => admin.RunAsync(sp => sp.GetRequiredService<ISqlServerSyncApi>()
            .SaveConfigAsync(new SqlServerSyncInput(true, "srv;drop", 1433, "", "GEMI", "dbo", "sa", null, true, true, "push"))));
        Assert.Equal("Nom de serveur invalide (lettres, chiffres, point, tiret).", invalid.Message);
        await using var user = host.As(GEMI.SharedKernel.Security.Roles.Technician, "u-1", "user");
        await Assert.ThrowsAnyAsync<Exception>(() => user.RunAsync(sp => sp.GetRequiredService<ISqlServerSyncApi>().GetStateAsync()));
    }
}
