using System.Text.Json;
using Dapper;
using GEMI.Modules.Identite.Contracts;
using GEMI.Modules.Identite.Core.Maintenance;
using GEMI.Modules.Identite.Core.Synchronisation;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using Microsoft.Data.SqlClient;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

namespace GEMI.Modules.Identite.Core.MigrationSqlServer;

/// <summary>
/// Migration vers SQL Server depuis Paramètres › SQL Server, avec ou sans bascule de la base de travail, et retour à
/// SQLite : administrateur seulement, tracés dans le journal d'audit (de la base de travail en vigueur après l'opération).
/// </summary>
internal sealed class SqlServerMigrationApi(
    SyncConfigStore store, IDbSession db, ICurrentUser currentUser, IAuditLog audit,
    IConfiguration configuration, IHostEnvironment environment,
    DatabaseEngine engine, DatabaseEngineStore engineStore, DatabaseAdministration administration, IServiceScopeFactory scopes) : ISqlServerMigrationApi
{
    public const string AuditAction = "SQLSERVER_MIGRATION";
    public const string AuditFailedAction = "SQLSERVER_MIGRATION_FAILED";
    public const string AuditSwitchBackAction = "SQLSERVER_SWITCH_BACK_TO_SQLITE";

    /// <summary>Une seule bascule à la fois (dans un sens ou dans l'autre).</summary>
    internal static readonly SemaphoreSlim SwitchLock = new(1, 1);

    private void DemandAdmin()
    {
        if (!currentUser.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        if (!currentUser.IsAdmin()) throw new BusinessRuleException("Réservé à l’administrateur. / خاص بالمسؤول.", 403);
    }

    private sealed record LastRun(string? Details, string CreatedAt);

    public async Task<SqlServerMigrationStateDto> GetStateAsync()
    {
        DemandAdmin();
        var config = await store.GetPublicAsync();
        var ready = !string.IsNullOrWhiteSpace(config.Server) && !string.IsNullOrWhiteSpace(config.Username) && config.HasPassword;
        var server = string.IsNullOrWhiteSpace(config.InstanceName) ? $"{config.Server},{config.Port}" : $"{config.Server}\\{config.InstanceName}";
        var last = await db.QueryFirstOrDefaultAsync<LastRun>(
            "SELECT details, created_at AS CreatedAt FROM audit_logs WHERE action = @action ORDER BY created_at DESC, id DESC LIMIT 1",
            new { action = AuditAction });
        string? lastDatabase = null;
        long? lastRows = null;
        if (last?.Details is { } details)
        {
            using var json = JsonDocument.Parse(details);
            lastDatabase = json.RootElement.TryGetProperty("database", out var d) ? d.GetString() : null;
            lastRows = json.RootElement.TryGetProperty("rows", out var r) ? r.GetInt64() : null;
        }
        var copy = engine.IsSqlServer ? engineStore.ReadLocalCopy() : null;
        return new SqlServerMigrationStateDto(ready, ready ? server : "", lastDatabase, last?.CreatedAt, lastRows,
            SqlServerMigrator.IsRunning || SwitchLock.CurrentCount == 0, engine.IsSqlServer, engine.SqlServerLabel,
            copy?.Minutes ?? 0, copy?.CopiedAt, copy?.Rows, copy?.Error);
    }

    public async Task<SqlServerMigrationResultDto> MigrateAsync(string databaseName, bool switchToSqlServer = false)
    {
        DemandAdmin();
        if (engine.IsSqlServer)
        {
            throw new BusinessRuleException($"GEMI travaille déjà sur la base SQL Server {engine.SqlServerLabel}. Revenez d’abord à SQLite pour migrer à nouveau.", 409);
        }
        var name = (databaseName ?? "").Trim();
        if (!SqlServerMigrator.IsValidDatabaseName(name))
        {
            throw new BusinessRuleException("Nom de base invalide : lettres, chiffres et « _ » seulement, en commençant par une lettre (100 caractères au plus).");
        }
        var saved = await store.GetWithSecretAsync();
        if (saved is null || string.IsNullOrWhiteSpace(saved.Value.Settings.Server) || string.IsNullOrEmpty(saved.Value.Settings.Password))
        {
            throw new BusinessRuleException("Enregistrez d’abord le serveur, le compte et le mot de passe SQL Server dans la section « Connexion » ci-dessus.");
        }
        if (string.Equals(name, saved.Value.Settings.DatabaseName, StringComparison.OrdinalIgnoreCase))
        {
            throw new BusinessRuleException($"« {name} » est la base de synchronisation. Choisissez un autre nom pour la base de travail migrée.");
        }

        var target = saved.Value.Settings with { DatabaseName = name };
        if (!switchToSqlServer) return await MigrateCoreAsync(target, switchToSqlServer: false);

        if (!await SwitchLock.WaitAsync(0)) throw new BusinessRuleException("Une bascule de base est déjà en cours.", 409);
        try
        {
            // Une synchronisation en cours écrirait dans gemi.db après la copie : elle est attendue, puis interdite.
            var databasePath = SqliteDatabase.FilePath(configuration, environment);
            if (!SqlServerSyncRunner.TryReserve(databasePath))
            {
                throw new BusinessRuleException("Une synchronisation SQL Server est en cours : réessayez quand elle sera terminée.", 409);
            }
            try
            {
                return await MigrateCoreAsync(target, switchToSqlServer: true);
            }
            finally
            {
                SqlServerSyncRunner.Release(databasePath);
            }
        }
        finally
        {
            SwitchLock.Release();
        }
    }

    private async Task<SqlServerMigrationResultDto> MigrateCoreAsync(SqlServerSettings target, bool switchToSqlServer)
    {
        var label = $"{SqlServerMigrator.ServerLabel(target)} / {target.DatabaseName}";
        MigrationReport report;
        try
        {
            report = await SqlServerMigrator.RunAsync(SqliteDatabase.ConnectionString(configuration, environment), target,
                !switchToSqlServer ? null : _ =>
                {
                    // gemi.db est encore réservé : le choix est enregistré (pour les prochains démarrages), puis appliqué.
                    engineStore.UseSqlServer(target);
                    engine.UseSqlServer(DatabaseEngineSource.SqlServerConnectionString(target), label);
                    return Task.CompletedTask;
                });
        }
        catch (MigrationFailedException error)
        {
            await audit.WriteAsync(currentUser.UserId, AuditFailedAction, "Sync", null,
                new { server = SqlServerMigrator.ServerLabel(target), database = target.DatabaseName, switchToSqlServer, error = error.Message });
            throw new BusinessRuleException(error.Message, 502);
        }

        var migratedAt = SyncConfigStore.NowIso();
        var details = new
        {
            server = report.Server, database = report.Database, rows = report.Rows, tables = report.Tables.Count,
            seconds = Math.Round(report.Duration.TotalSeconds, 1), warnings = report.Warnings, switched = switchToSqlServer,
        };
        if (switchToSqlServer)
        {
            // Après la bascule, l'opération en cours ne peut plus écrire : le journal va dans la nouvelle base de travail.
            await WriteAuditInNewOperationAsync(AuditAction, details);
        }
        else
        {
            await audit.WriteAsync(currentUser.UserId, AuditAction, "Sync", null, details);
        }
        return new SqlServerMigrationResultDto(report.Server, report.Database, migratedAt, report.Rows,
            report.Tables.Select(t => new SqlServerMigrationTableDto(t.Table, t.SqlServerRows, t.Identical)).ToList(),
            report.Warnings, Math.Round(report.Duration.TotalSeconds, 1, MidpointRounding.AwayFromZero), switchToSqlServer);
    }

    private async Task WriteAuditInNewOperationAsync(string action, object details)
    {
        await using var scope = scopes.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<IAuditLog>().WriteAsync(currentUser.UserId, action, "Sync", null, details);
    }

    public const string AuditLocalCopyAction = "SQLITE_LOCAL_COPY";
    public const string AuditLocalCopySettingsAction = "SQLITE_LOCAL_COPY_SETTINGS";

    public async Task<SqliteLocalCopyDto> RefreshLocalCopyAsync()
    {
        DemandAdmin();
        SqliteLocalCopy.Result result;
        await using (var scope = scopes.CreateAsyncScope())
        {
            result = await scope.ServiceProvider.GetRequiredService<SqliteLocalCopy>().RefreshAsync();
        }
        await audit.WriteAsync(currentUser.UserId, AuditLocalCopyAction, "Sync", null, new { database = engine.SqlServerLabel, rows = result.Rows, seconds = result.Seconds });
        return new SqliteLocalCopyDto(result.Rows, result.CopiedAt, result.Seconds);
    }

    public async Task SetLocalCopyIntervalAsync(int minutes)
    {
        DemandAdmin();
        if (!engine.IsSqlServer) throw new BusinessRuleException("La copie locale ne sert que lorsque SIGMAT travaille sur SQL Server.", 409);
        if (!SqliteLocalCopy.AllowedMinutes.Contains(minutes)) throw new BusinessRuleException("Intervalle non proposé.");
        engineStore.SetLocalCopyMinutes(minutes);
        await audit.WriteAsync(currentUser.UserId, AuditLocalCopySettingsAction, "Sync", null, new { minutes });
    }

    public async Task<SqliteSwitchBackDto> SwitchBackToSqliteAsync()
    {
        DemandAdmin();
        if (!engine.IsSqlServer) throw new BusinessRuleException("GEMI travaille déjà sur SQLite (gemi.db).", 409);
        if (!await SwitchLock.WaitAsync(0)) throw new BusinessRuleException("Une bascule de base est déjà en cours.", 409);
        try
        {
            var sqlServer = engine.SqlServerConnectionString!;
            var label = engine.SqlServerLabel ?? "";
            var databaseName = new SqlConnectionStringBuilder(sqlServer).InitialCatalog;
            var databasePath = Path.GetFullPath(SqliteDatabase.FilePath(configuration, environment));
            var backupDirectory = await administration.ResolveBackupDirectoryAsync();
            var stamp = DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH-mm-ss-fff'Z'");
            var exported = databasePath + ".retour-sqlite.tmp";
            string? previous = null;
            long rows;

            // Verrou d'écriture de GEMI sur SQL Server (le même que les transactions) tenu jusqu'à la bascule :
            // aucune saisie ne peut se glisser entre l'export et le retour à gemi.db.
            await using (var hold = new SqlConnection(sqlServer))
            {
                await hold.OpenAsync();
                var locked = await hold.ExecuteScalarAsync<int>(
                    "DECLARE @r INT; EXEC @r = sp_getapplock @Resource = N'gemi-write', @LockMode = N'Exclusive', @LockOwner = N'Session', @LockTimeout = 30000; SELECT @r;");
                if (locked < 0) throw new BusinessRuleException("Base occupée : une opération d’écriture dure depuis plus de 30 s. Réessayez.", 409);
                try
                {
                    await SqlServerToSqlite.ExportAsync(sqlServer, exported);
                    rows = await SqlServerToSqlite.CheckAndCountAsync(exported);

                    // L'ancien gemi.db (données d'avant la bascule) est mis de côté dans le dossier des sauvegardes.
                    SqliteConnection.ClearAllPools();
                    if (File.Exists(databasePath))
                    {
                        await using (var old = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = databasePath, Pooling = false }.ToString()))
                        {
                            await old.OpenAsync();
                            await old.ExecuteAsync("PRAGMA wal_checkpoint(TRUNCATE)");
                        }
                        Directory.CreateDirectory(backupDirectory);
                        previous = Path.Combine(backupDirectory, $"logeci-avant-retour-sqlite-{stamp}.db");
                        File.Move(databasePath, previous);
                        foreach (var suffix in new[] { "-wal", "-shm" })
                        {
                            if (File.Exists(databasePath + suffix)) File.Delete(databasePath + suffix);
                        }
                    }
                    try
                    {
                        File.Move(exported, databasePath);
                    }
                    catch
                    {
                        if (previous is not null && !File.Exists(databasePath)) File.Move(previous, databasePath);
                        throw;
                    }
                    engineStore.UseSqlite();
                    engine.UseSqlite();
                }
                finally
                {
                    if (File.Exists(exported)) File.Delete(exported);
                    if (hold.State == System.Data.ConnectionState.Open)
                    {
                        await hold.ExecuteAsync("EXEC sp_releaseapplock @Resource = N'gemi-write', @LockOwner = N'Session';");
                    }
                }
            }

            await WriteAuditInNewOperationAsync(AuditSwitchBackAction, new { server = label, database = databaseName, rows, previousDatabase = previous });
            return new SqliteSwitchBackDto(databaseName, rows, previous);
        }
        finally
        {
            SwitchLock.Release();
        }
    }
}
