using Dapper;
using GEMI.SharedKernel.Application;
using Microsoft.Data.Sqlite;

namespace GEMI.Modules.Identite.Core.Maintenance;

/// <summary>
/// Sauvegarde et restauration en ligne de commande, GEMI arrêté ou non (ex-scripts/backup-daily.mjs et
/// scripts/restore-backup.mjs) : « GEMI.exe --backup » et « GEMI.exe --restore fichier.db ».
/// </summary>
public static class OfflineDatabaseTool
{
    private static string Stamp() => DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH-mm-ss-fff'Z'");

    private static string ReadOnly(string path) =>
        new SqliteConnectionStringBuilder { DataSource = path, Mode = SqliteOpenMode.ReadOnly, Pooling = false }.ToString();

    private static string ReadWrite(string path) =>
        new SqliteConnectionStringBuilder { DataSource = path, Mode = SqliteOpenMode.ReadWrite, Pooling = false, DefaultTimeout = 30 }.ToString();

    /// <summary>
    /// Dossier des sauvegardes : variable LOGECI_BACKUP_DIR, sinon celui du profil de l'organisation, sinon celui de la
    /// configuration, sinon &lt;dossier de la base&gt;\backups (comme backup-daily.mjs).
    /// </summary>
    public static async Task<string> ResolveBackupDirectoryAsync(string databasePath, string? configuredDirectory)
    {
        var local = Path.Combine(Path.GetDirectoryName(databasePath) ?? ".", "backups");
        var forced = Environment.GetEnvironmentVariable("LOGECI_BACKUP_DIR");
        string? profile = null;
        try
        {
            await using var connection = new SqliteConnection(ReadOnly(databasePath));
            await connection.OpenAsync();
            profile = await connection.ExecuteScalarAsync<string?>("SELECT backup_directory FROM organization_profile WHERE singleton_key = 1");
        }
        catch (SqliteException)
        {
            // Base sans profil (installation neuve jamais lancée) : dossier par défaut.
        }
        var directory = !string.IsNullOrWhiteSpace(forced) ? forced!
            : !string.IsNullOrWhiteSpace(profile) ? profile!
            : !string.IsNullOrWhiteSpace(configuredDirectory) ? configuredDirectory! : local;
        try
        {
            Directory.CreateDirectory(directory);
            return directory;
        }
        catch (Exception) when (string.IsNullOrWhiteSpace(forced))
        {
            Directory.CreateDirectory(local);
            return local;
        }
    }

    /// <summary>Copie cohérente de la base (API de sauvegarde SQLite, y compris le journal WAL), puis contrôle d'intégrité.</summary>
    public static async Task<string> BackupAsync(string databasePath, string backupDirectory, string prefix = "logeci-daily-")
    {
        if (!File.Exists(databasePath)) throw new BusinessRuleException($"Base introuvable : {databasePath}", 404);
        Directory.CreateDirectory(backupDirectory);
        var target = Path.Combine(backupDirectory, $"{prefix}{Stamp()}.db");
        await CopyAsync(databasePath, target);
        return target;
    }

    /// <summary>
    /// Même sauvegarde quand GEMI travaille sur SQL Server : la base de travail est exportée dans un fichier .db
    /// (format de gemi.db), contrôlé, qu'une restauration ou un retour à SQLite peut reprendre.
    /// </summary>
    public static async Task<string> BackupFromSqlServerAsync(string sqlServerConnectionString, string backupDirectory, string prefix = "logeci-daily-")
    {
        Directory.CreateDirectory(backupDirectory);
        var target = Path.Combine(backupDirectory, $"{prefix}{Stamp()}.db");
        await MigrationSqlServer.SqlServerToSqlite.ExportAsync(sqlServerConnectionString, target);
        await using (var check = new SqliteConnection(ReadOnly(target)))
        {
            await check.OpenAsync();
            if (await check.ExecuteScalarAsync<string>("PRAGMA integrity_check") != "ok")
            {
                throw new BusinessRuleException("Contrôle d’intégrité de la sauvegarde échoué.", 500);
            }
        }
        SqliteConnection.ClearAllPools();
        return target;
    }

    internal static async Task CopyAsync(string source, string target)
    {
        await using (var from = new SqliteConnection(ReadWrite(source)))
        await using (var to = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = target, Pooling = false }.ToString()))
        {
            await from.OpenAsync();
            await to.OpenAsync();
            from.BackupDatabase(to);
            await to.ExecuteAsync("PRAGMA journal_mode = DELETE");
            if (await to.ExecuteScalarAsync<string>("PRAGMA integrity_check") != "ok")
            {
                throw new BusinessRuleException("Contrôle d’intégrité de la sauvegarde échoué.", 500);
            }
        }
        SqliteConnection.ClearAllPools();
    }

    /// <summary>
    /// Restauration hors ligne (GEMI doit être arrêté) : contrôle du fichier, copie de sécurité de la base actuelle,
    /// fichier de retour arrière « gemi.db.before-restore-… », puis remplacement. En cas d'échec, la base d'origine est remise.
    /// </summary>
    public static async Task<RestoreReport> RestoreAsync(string databasePath, string sourcePath, string backupDirectory)
    {
        var source = Path.GetFullPath(sourcePath);
        var database = Path.GetFullPath(databasePath);
        if (!string.Equals(Path.GetExtension(source), ".db", StringComparison.OrdinalIgnoreCase))
        {
            throw new BusinessRuleException("Choisissez un fichier de sauvegarde .db.", 400);
        }
        if (!File.Exists(source)) throw new BusinessRuleException($"Fichier de sauvegarde introuvable : {source}", 404);
        if (string.Equals(source, database, StringComparison.OrdinalIgnoreCase))
        {
            throw new BusinessRuleException("Le fichier de sauvegarde doit être différent de la base active.", 400);
        }
        await DatabaseAdministration.VerifyCandidateAsync(source);

        var stamp = Stamp();
        string? safety = null;
        if (File.Exists(database))
        {
            safety = await BackupAsync(database, backupDirectory, "logeci-before-restore-");
            await using var live = new SqliteConnection(ReadWrite(database));
            await live.OpenAsync();
            var busy = await live.QueryFirstAsync<(long Busy, long Log, long Checkpointed)>("PRAGMA wal_checkpoint(TRUNCATE)");
            if (busy.Busy != 0) throw new BusinessRuleException("La base est encore utilisée : arrêtez tous les processus GEMI.", 409);
        }
        SqliteConnection.ClearAllPools();

        var rollback = $"{database}.before-restore-{stamp}";
        var candidate = $"{database}.restore-candidate-{stamp}";
        File.Copy(source, candidate, overwrite: false);
        await DatabaseAdministration.VerifyCandidateAsync(candidate);
        SqliteConnection.ClearAllPools();

        var movedMain = false;
        var movedSidecars = new List<string>();
        try
        {
            if (File.Exists(database))
            {
                File.Move(database, rollback);
                movedMain = true;
            }
            foreach (var suffix in new[] { "-wal", "-shm" })
            {
                if (File.Exists(database + suffix))
                {
                    File.Move(database + suffix, rollback + suffix);
                    movedSidecars.Add(suffix);
                }
            }
            File.Move(candidate, database);
        }
        catch
        {
            if (movedMain && !File.Exists(database)) File.Move(rollback, database);
            foreach (var suffix in movedSidecars)
            {
                if (!File.Exists(database + suffix)) File.Move(rollback + suffix, database + suffix);
            }
            if (File.Exists(candidate)) File.Delete(candidate);
            throw;
        }
        return new RestoreReport(database, safety, movedMain ? rollback : null);
    }
}

/// <summary>Base restaurée, copie de sécurité de l'ancienne base et fichier de retour arrière.</summary>
public sealed record RestoreReport(string DatabasePath, string? SafetyBackup, string? RollbackFile);
