using System.Text.Json;
using GEMI.Modules.Identite.Contracts;
using GEMI.Modules.Identite.Core.Synchronisation;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;

namespace GEMI.Modules.Identite.Core.MigrationSqlServer;

/// <summary>Migration vers SQL Server depuis Paramètres › SQL Server : administrateur seulement, tracée dans le journal d'audit.</summary>
internal sealed class SqlServerMigrationApi(
    SyncConfigStore store, IDbSession db, ICurrentUser currentUser, IAuditLog audit,
    IConfiguration configuration, IHostEnvironment environment) : ISqlServerMigrationApi
{
    public const string AuditAction = "SQLSERVER_MIGRATION";
    public const string AuditFailedAction = "SQLSERVER_MIGRATION_FAILED";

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
            "SELECT details, created_at AS CreatedAt FROM audit_logs WHERE action = @action ORDER BY created_at DESC, rowid DESC LIMIT 1",
            new { action = AuditAction });
        string? lastDatabase = null;
        long? lastRows = null;
        if (last?.Details is { } details)
        {
            using var json = JsonDocument.Parse(details);
            lastDatabase = json.RootElement.TryGetProperty("database", out var d) ? d.GetString() : null;
            lastRows = json.RootElement.TryGetProperty("rows", out var r) ? r.GetInt64() : null;
        }
        return new SqlServerMigrationStateDto(ready, ready ? server : "", lastDatabase, last?.CreatedAt, lastRows, SqlServerMigrator.IsRunning);
    }

    public async Task<SqlServerMigrationResultDto> MigrateAsync(string databaseName)
    {
        DemandAdmin();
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
        MigrationReport report;
        try
        {
            report = await SqlServerMigrator.RunAsync(SqliteDatabase.ConnectionString(configuration, environment), target);
        }
        catch (MigrationFailedException error)
        {
            await audit.WriteAsync(currentUser.UserId, AuditFailedAction, "Sync", null, new { server = SqlServerMigrator.ServerLabel(target), database = name, error = error.Message });
            throw new BusinessRuleException(error.Message, 502);
        }

        var migratedAt = SyncConfigStore.NowIso();
        await audit.WriteAsync(currentUser.UserId, AuditAction, "Sync", null, new
        {
            server = report.Server, database = report.Database, rows = report.Rows, tables = report.Tables.Count,
            seconds = Math.Round(report.Duration.TotalSeconds, 1), warnings = report.Warnings,
        });
        return new SqlServerMigrationResultDto(report.Server, report.Database, migratedAt, report.Rows,
            report.Tables.Select(t => new SqlServerMigrationTableDto(t.Table, t.SqlServerRows, t.Identical)).ToList(),
            report.Warnings, Math.Round(report.Duration.TotalSeconds, 1, MidpointRounding.AwayFromZero));
    }
}
