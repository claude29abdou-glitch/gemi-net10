using System.Diagnostics;
using Dapper;
using GEMI.Modules.Identite.Core.Synchronisation;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace GEMI.Modules.Identite.Core.MigrationSqlServer;

/// <summary>
/// Synchronisation SQL Server → gemi.db quand GEMI travaille sur SQL Server : gemi.db est remplacé par une image
/// cohérente et vérifiée de la base SQL Server. Il reste ainsi une copie locale à jour, prête pour « Revenir à SQLite »
/// ou en cas de panne du serveur SQL. Seule la clé de chiffrement locale (app_secrets.sync_encryption_key) est gardée :
/// c'est elle qui déchiffre le mot de passe SQL Server de base-de-travail.json au démarrage.
/// </summary>
public sealed class SqliteLocalCopy(
    IConfiguration configuration, IHostEnvironment environment, DatabaseEngine engine, DatabaseEngineStore store, ILogger<SqliteLocalCopy> logger)
{
    public sealed record Result(long Rows, string CopiedAt, double Seconds);

    /// <summary>Intervalles proposés pour la mise à jour automatique (0 = manuelle seulement).</summary>
    public static readonly IReadOnlyList<int> AllowedMinutes = [0, 15, 30, 60, 240, 1440];

    private const string LocalKeyName = "sync_encryption_key";

    public async Task<Result> RefreshAsync()
    {
        if (!engine.IsSqlServer)
        {
            throw new BusinessRuleException("SIGMAT travaille sur SQLite : gemi.db est déjà la base de travail.", 409);
        }
        if (!await SqlServerMigrationApi.SwitchLock.WaitAsync(0))
        {
            throw new BusinessRuleException("Une bascule de base ou une mise à jour de la copie locale est déjà en cours.", 409);
        }
        try
        {
            var databasePath = Path.GetFullPath(SqliteDatabase.FilePath(configuration, environment));
            if (!SqlServerSyncRunner.TryReserve(databasePath))
            {
                throw new BusinessRuleException("Une synchronisation est en cours : réessayez quand elle sera terminée.", 409);
            }
            try
            {
                return await RefreshCoreAsync(databasePath);
            }
            finally
            {
                SqlServerSyncRunner.Release(databasePath);
            }
        }
        finally
        {
            SqlServerMigrationApi.SwitchLock.Release();
        }
    }

    private async Task<Result> RefreshCoreAsync(string databasePath)
    {
        // Retour à SQLite fait entre la vérification et le verrou : plus de copie à faire.
        var sqlServer = engine.SqlServerConnectionString
            ?? throw new BusinessRuleException("SIGMAT travaille sur SQLite : gemi.db est déjà la base de travail.", 409);
        var temporary = databasePath + ".copie-locale.tmp";
        var watch = Stopwatch.StartNew();
        try
        {
            await SqlServerToSqlite.ExportAsync(sqlServer, temporary);
            await KeepLocalKeyAsync(databasePath, temporary);
            var rows = await SqlServerToSqlite.CheckAndCountAsync(temporary);
            Replace(databasePath, temporary);
            var copiedAt = SyncConfigStore.NowIso();
            store.RecordLocalCopy(copiedAt, rows, null);
            return new Result(rows, copiedAt, Math.Round(watch.Elapsed.TotalSeconds, 1, MidpointRounding.AwayFromZero));
        }
        catch (Exception error)
        {
            var message = SqlServerSyncRunner.FriendlyError(error);
            logger.LogError(error, "Copie locale gemi.db : {Message}", message);
            try { store.RecordLocalCopy(SyncConfigStore.NowIso(), null, message); } catch (IOException) { /* noté au journal */ }
            throw new BusinessRuleException($"Copie locale non mise à jour : {message} gemi.db n’a pas été modifié.", 502);
        }
        finally
        {
            if (File.Exists(temporary)) File.Delete(temporary);
        }
    }

    /// <summary>La clé locale de gemi.db remplace celle venue de SQL Server (en pratique identique, copiée à la migration).</summary>
    private static async Task KeepLocalKeyAsync(string databasePath, string temporary)
    {
        if (!File.Exists(databasePath)) return;
        string? key;
        await using (var current = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = databasePath, Mode = SqliteOpenMode.ReadOnly, Pooling = false }.ToString()))
        {
            await current.OpenAsync();
            key = await current.ExecuteScalarAsync<string?>("SELECT value FROM app_secrets WHERE name = @name", new { name = LocalKeyName });
        }
        if (key is null) return;
        await using var copy = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = temporary, Pooling = false }.ToString());
        await copy.OpenAsync();
        await copy.ExecuteAsync("INSERT OR REPLACE INTO app_secrets (name, value) VALUES (@name, @key)", new { name = LocalKeyName, key });
    }

    /// <summary>
    /// Remplace le contenu de gemi.db par celui de la copie, par l'API de sauvegarde de SQLite (comme la restauration) :
    /// sous Windows, gemi.db peut rester ouvert par SIGMAT, et un remplacement du fichier serait refusé
    /// (« Access to the path is denied »).
    /// </summary>
    internal static void OverwriteWith(string databasePath, string sourcePath)
    {
        using (var source = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = sourcePath, Mode = SqliteOpenMode.ReadOnly, Pooling = false }.ToString()))
        using (var live = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = databasePath, Pooling = false, DefaultTimeout = 30 }.ToString()))
        {
            source.Open();
            live.Open();
            source.BackupDatabase(live);
            live.Execute("PRAGMA wal_checkpoint(TRUNCATE)");
        }
        SqliteConnection.ClearAllPools();
    }

    private static void Replace(string databasePath, string temporary) => OverwriteWith(databasePath, temporary);
}

/// <summary>Mise à jour automatique de la copie locale gemi.db, à l'intervalle choisi dans Paramètres › SQL Server.</summary>
internal sealed class AutoLocalCopyService(
    IServiceScopeFactory scopes, DatabaseEngine engine, DatabaseEngineStore store, ILogger<AutoLocalCopyService> logger) : BackgroundService
{
    private DateTimeOffset _lastAttempt = DateTimeOffset.MinValue;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await Task.Delay(TimeSpan.FromSeconds(60), stoppingToken);
            while (!stoppingToken.IsCancellationRequested)
            {
                try
                {
                    if (engine.IsSqlServer && store.ReadLocalCopy() is { Minutes: > 0 } status && IsDue(status, DateTimeOffset.UtcNow))
                    {
                        _lastAttempt = DateTimeOffset.UtcNow;
                        await using var scope = scopes.CreateAsyncScope();
                        await scope.ServiceProvider.GetRequiredService<SqliteLocalCopy>().RefreshAsync();
                    }
                }
                catch (BusinessRuleException ex) when (ex.StatusCode == 409)
                {
                    // bascule, synchronisation ou copie manuelle en cours : nouvel essai à la prochaine minute
                    _lastAttempt = DateTimeOffset.MinValue;
                }
                catch (Exception ex)
                {
                    // déjà noté dans base-de-travail.json et dans le journal
                    logger.LogWarning("Copie locale automatique : {Message}", ex.Message);
                }
                await Task.Delay(TimeSpan.FromMinutes(1), stoppingToken);
            }
        }
        catch (OperationCanceledException)
        {
            // arrêt de l'application
        }
    }

    /// <summary>Due quand l'intervalle est écoulé depuis la dernière copie réussie et depuis le dernier essai.</summary>
    internal bool IsDue(DatabaseEngineStore.LocalCopyStatus status, DateTimeOffset now)
    {
        var last = DateTimeOffset.TryParse(status.CopiedAt, out var copied) ? copied : DateTimeOffset.MinValue;
        if (_lastAttempt > last) last = _lastAttempt;
        return now - last >= TimeSpan.FromMinutes(status.Minutes);
    }
}
