using System.Text;
using GEMI.Modules.Identite.Contracts;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;

namespace GEMI.Modules.Identite.Core.Synchronisation;

/// <summary>ex-/api/sync (GET, save_config, test_connection, run_sync) et /api/sqlserver/download : administrateur seulement.</summary>
internal sealed class SqlServerSyncApi(
    SyncConfigStore store, SqlServerSyncRunner runner, ICurrentUser currentUser, IAuditLog audit,
    IConfiguration configuration, IHostEnvironment environment, DatabaseEngine engine) : ISqlServerSyncApi
{
    private void DemandAdmin()
    {
        if (!currentUser.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        if (!currentUser.IsAdmin()) throw new BusinessRuleException("Réservé à l’administrateur. / خاص بالمسؤول.", 403);
    }

    public async Task<SqlServerSyncStateDto> GetStateAsync()
    {
        DemandAdmin();
        return new SqlServerSyncStateDto(await store.GetPublicAsync(), await store.ListRunsAsync(10), SqlServerSyncRunner.IsRunning);
    }

    public async Task<SqlServerSyncConfigDto> SaveConfigAsync(SqlServerSyncInput input)
    {
        DemandAdmin();
        var config = await store.SaveAsync(input);
        await audit.WriteAsync(currentUser.UserId, "SYNC_CONFIG_SAVED", "Sync", null, new
        {
            server = config.Server, database = config.DatabaseName, direction = config.Direction, enabled = config.Enabled,
        });
        return config;
    }

    public async Task<SqlServerConnectionInfoDto> TestConnectionAsync(SqlServerSyncInput input)
    {
        DemandAdmin();
        try
        {
            var info = await SqlServerSyncRemote.TestConnectionAsync(await store.ForTestAsync(input));
            return new SqlServerConnectionInfoDto(info.Version, info.Database, info.DefaultSchema);
        }
        catch (Exception error) when (error is not BusinessRuleException)
        {
            throw new BusinessRuleException(SqlServerSyncRunner.FriendlyError(error));
        }
    }

    public async Task<SqlServerSyncResultDto> RunNowAsync()
    {
        DemandAdmin();
        var (summary, message) = await runner.RunAsync(currentUser.UserId);
        return new SqlServerSyncResultDto(message, summary.Pushed, summary.Pulled, summary.Conflicts.Count, summary.Deferred.Count, summary.BackupPath);
    }

    public async Task<SqlServerDownloadDto> DownloadAsync(string type, string? databaseName)
    {
        DemandAdmin();
        // Les scripts sont générés depuis gemi.db, qui n'est plus à jour quand GEMI travaille sur SQL Server.
        if (engine.IsSqlServer) throw new SqlServerModeException("Génération des scripts SQL Server depuis gemi.db");
        var name = string.IsNullOrWhiteSpace(databaseName) ? "GEMI" : databaseName;
        await using var db = new SqliteConnection(SqliteDatabase.ConnectionString(configuration, environment));
        await db.OpenAsync();
        static byte[] Utf8(string text) => new UTF8Encoding(false).GetBytes(text);
        const string sql = "application/sql; charset=utf-8", text = "text/plain; charset=utf-8";
        return (type ?? "bundle") switch
        {
            "bundle" or "zip" => new SqlServerDownloadDto("GEMI_SQLServer_Deployment_Pack.zip", "application/zip", SqlServerScriptGenerator.DeploymentZip(db, name)),
            "full" => new SqlServerDownloadDto("GEMI_SQLServer_Full_Snapshot.sql", sql, Utf8(SqlServerScriptGenerator.DatabaseScript(db, true, name))),
            "clean" => new SqlServerDownloadDto("GEMI_SQLServer_Clean_Schema.sql", sql, Utf8(SqlServerScriptGenerator.DatabaseScript(db, false, name))),
            "ps1" => new SqlServerDownloadDto("deploy_to_sqlserver.ps1", text, Utf8(SqlServerScriptGenerator.PowerShellDeployScript(name))),
            "bat" => new SqlServerDownloadDto("deploy.bat", text, Utf8(SqlServerScriptGenerator.BatchDeployScript())),
            "guide" => new SqlServerDownloadDto("GUIDE_DEPLOIEMENT_SQLSERVER.txt", text, Utf8(SqlServerScriptGenerator.InstructionsText(name))),
            _ => throw new BusinessRuleException("Type de fichier non reconnu"),
        };
    }
}
