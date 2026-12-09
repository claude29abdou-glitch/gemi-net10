using System.Text.RegularExpressions;
using Dapper;
using GEMI.Modules.Identite.Core.Security;
using GEMI.Modules.Organisation.Contracts;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace GEMI.Modules.Identite.Core.Maintenance;

/// <summary>État des sauvegardes automatiques (autoBackupStatus de lib/auto-backup.js).</summary>
public sealed record AutoBackupStatus(string? Directory, int Keep, int Count, string? LastFile, DateTime? LastAt, string? LastError);

/// <summary>Statistiques de l'onglet « Sauvegardes & Base » (stats de GET /api/settings).</summary>
public sealed record DatabaseStats(long TotalEquipment, long TotalDocuments, long TotalMovements, string BackupDirectory, AutoBackupStatus? AutoBackup);

/// <summary>Résultat d'une réinitialisation : sauvegarde de sécurité et pièces jointes archivées.</summary>
public sealed record ResetResult(string BackupPath, string? UploadsArchive, int ClearedTables);

/// <summary>
/// Sauvegarde, téléchargement, restauration et réinitialisation de la base SQLite (ex-/api/settings create_backup /
/// reset_database, /api/settings/backup/download et /restore, lib/auto-backup.js). Réservé à l'administrateur.
/// Les copies passent par l'API de sauvegarde en ligne de SQLite : la base reste utilisable pendant l'opération.
/// </summary>
public sealed partial class DatabaseAdministration(
    IConfiguration configuration, IHostEnvironment environment, IDbSession db, ICurrentUser currentUser, IAuditLog audit,
    IOrganisationApi organisation, IServiceProvider services, ILogger<DatabaseAdministration> logger, DatabaseEngine engine)
{
    public const string ResetPhrase = "REINITIALISER";
    private const int ResetMaxFailures = 3;
    private const long ResetLockMs = 15 * 60 * 1000;
    private const string ResetScope = "database_reset";
    private const string AutoPrefix = "logeci-auto-";
    private static readonly string[] RequiredTables = ["organization_profile", "users", "equipment", "consumables", "accounting_documents"];

    // Tables vidées par la réinitialisation (RESET_CLEARED_TABLES) : matériel, consommables, documents.
    private static readonly string[] ResetClearedTables =
    [
        "equipment", "equipment_components", "equipment_assignments",
        "maintenance_interventions", "maintenance_cases", "maintenance_case_events",
        "consumables", "consumable_receipts", "consumable_movements",
        "accounting_documents", "accounting_document_snapshots", "accounting_document_lines",
        "accounting_movements", "journal_c13",
        "acquisition_orders", "acquisition_order_lines", "acquisition_attachments",
    ];

    private static string? _lastAutoError;
    private static int _autoRunning;

    public static int AutoBackupKeep =>
        int.TryParse(Environment.GetEnvironmentVariable("GEMI_AUTO_BACKUP_KEEP"), out var keep) && keep > 0 ? keep : 30;

    private string ConnectionString => SqliteDatabase.ConnectionString(configuration, environment);
    private string DatabasePath => SqliteDatabase.FilePath(configuration, environment);
    private string DataDirectory => Path.GetDirectoryName(DatabasePath) ?? environment.ContentRootPath;

    private void DemandAdmin(string message)
    {
        if (!currentUser.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        if (!currentUser.IsAdmin()) throw new BusinessRuleException(message, 403);
    }

    // ------------------------------------------------------------------ dossier et statistiques

    /// <summary>resolveBackupDir : dossier du profil de l'organisation, sinon &lt;dossier des données&gt;\backups.</summary>
    public async Task<string> ResolveBackupDirectoryAsync()
    {
        var local = Path.Combine(DataDirectory, "backups");
        var profile = await organisation.GetProfileAsync();
        var configured = !string.IsNullOrWhiteSpace(profile?.BackupDirectory) ? profile!.BackupDirectory
            : !string.IsNullOrWhiteSpace(configuration["BackupDirectory"]) ? configuration["BackupDirectory"]! : local;
        try
        {
            Directory.CreateDirectory(configured);
            return configured;
        }
        catch (Exception)
        {
            Directory.CreateDirectory(local);
            return local;
        }
    }

    public async Task<DatabaseStats> GetStatsAsync()
    {
        if (!currentUser.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        var equipment = await db.ExecuteScalarAsync<long>("SELECT COUNT(*) FROM equipment");
        var documents = await db.ExecuteScalarAsync<long>("SELECT COUNT(*) FROM accounting_documents");
        var movements = await db.ExecuteScalarAsync<long>("SELECT COUNT(*) FROM accounting_movements");
        var isAdmin = currentUser.IsAdmin();
        string directory = "";
        AutoBackupStatus? status = null;
        if (isAdmin)
        {
            try { directory = await ResolveBackupDirectoryAsync(); } catch (Exception) { /* affiché vide */ }
            status = AutoStatus(directory.Length > 0 ? directory : null);
        }
        return new DatabaseStats(equipment, documents, movements, directory, status);
    }

    private static AutoBackupStatus AutoStatus(string? directory)
    {
        var files = directory is null ? [] : ListAutoBackups(directory);
        var last = files.LastOrDefault();
        DateTime? lastAt = null;
        if (last is not null)
        {
            try { lastAt = File.GetLastWriteTime(Path.Combine(directory!, last)); } catch (Exception) { /* ignoré */ }
        }
        return new AutoBackupStatus(directory, AutoBackupKeep, files.Count, last, lastAt, _lastAutoError);
    }

    private static List<string> ListAutoBackups(string directory)
    {
        try
        {
            return Directory.GetFiles(directory).Select(Path.GetFileName).Where(n => n is not null && AutoPattern().IsMatch(n)).Select(n => n!)
                .Order(StringComparer.Ordinal).ToList();
        }
        catch (Exception)
        {
            return [];
        }
    }

    // ------------------------------------------------------------------ copies

    private static string Stamp() => DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH-mm-ss-fff'Z'");

    /// <summary>db.backup(target) : copie cohérente de la base ouverte, en un seul fichier autonome (sans -wal).</summary>
    private async Task BackupToAsync(string target, bool checkIntegrity = false)
    {
        if (engine.SqlServerConnectionString is { } sqlServer)
        {
            // Base de travail SQL Server : la sauvegarde reste un fichier .db, recopié depuis SQL Server.
            await MigrationSqlServer.SqlServerToSqlite.ExportAsync(sqlServer, target);
            await using var check = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = target, Pooling = false }.ToString());
            await check.OpenAsync();
            if (checkIntegrity && await check.ExecuteScalarAsync<string>("PRAGMA integrity_check") != "ok")
            {
                throw new InvalidOperationException("contrôle d’intégrité échoué");
            }
            return;
        }
        await using (var source = new SqliteConnection(ConnectionString))
        await using (var destination = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = target, Pooling = false }.ToString()))
        {
            await source.OpenAsync();
            await destination.OpenAsync();
            source.BackupDatabase(destination);
            await destination.ExecuteAsync("PRAGMA journal_mode = DELETE");
            if (checkIntegrity && await destination.ExecuteScalarAsync<string>("PRAGMA integrity_check") != "ok")
            {
                throw new InvalidOperationException("contrôle d’intégrité échoué");
            }
        }
        if (!File.Exists(target) || new FileInfo(target).Length == 0) throw new InvalidOperationException("La sauvegarde n’a pas été écrite.");
    }

    /// <summary>Action « create_backup » : copie horodatée dans le dossier des sauvegardes.</summary>
    public async Task<string> CreateBackupAsync()
    {
        DemandAdmin("فقط المسؤول يمكنه تعديل الإعدادات");
        var directory = await ResolveBackupDirectoryAsync();
        var target = Path.Combine(directory, $"logeci-backup-{Stamp()}.db");
        await BackupToAsync(target);
        return $"تم إنشاء النسخة الاحتياطية بنجاح في: {target}";
    }

    /// <summary>GET /api/settings/backup/download : instantané de la base, renvoyé en octets.</summary>
    public async Task<byte[]> SnapshotAsync()
    {
        DemandAdmin("فقط المسؤول يمكنه تنزيل قاعدة البيانات");
        var temporary = Path.Combine(Path.GetTempPath(), $"logeci-download-{Guid.NewGuid():N}.db");
        try
        {
            await BackupToAsync(temporary);
            return await File.ReadAllBytesAsync(temporary);
        }
        finally
        {
            TryDelete(temporary);
        }
    }

    // ------------------------------------------------------------------ sauvegarde automatique quotidienne

    /// <summary>runDailyBackupIfNeeded : sauvegarde du jour si elle n'existe pas encore, puis rotation.</summary>
    public async Task<string?> RunDailyBackupIfNeededAsync()
    {
        if (Interlocked.Exchange(ref _autoRunning, 1) == 1) return null;
        try
        {
            var directory = await ResolveBackupDirectoryAsync();
            var target = Path.Combine(directory, $"{AutoPrefix}{DateTime.Now:yyyy-MM-dd}.db");
            if (File.Exists(target)) return null;
            var temporary = $"{target}.partial";
            foreach (var file in new[] { temporary, $"{temporary}-wal", $"{temporary}-shm", $"{temporary}-journal" }) TryDelete(file);
            await BackupToAsync(temporary, checkIntegrity: true);
            File.Move(temporary, target);
            foreach (var old in ListAutoBackups(directory).SkipLast(AutoBackupKeep)) TryDelete(Path.Combine(directory, old));
            _lastAutoError = null;
            return target;
        }
        catch (Exception ex)
        {
            _lastAutoError = $"{DateTime.UtcNow:O} — {ex.Message}";
            logger.LogError(ex, "Sauvegarde automatique");
            return null;
        }
        finally
        {
            Interlocked.Exchange(ref _autoRunning, 0);
        }
    }

    // ------------------------------------------------------------------ restauration

    private async Task<(string Id, string Username)> VerifyAdminPasswordAsync(string password, string deniedAction)
    {
        var user = await db.QueryFirstOrDefaultAsync<UserPassword>(
            "SELECT id, username, password_hash FROM users WHERE id = @UserId", new { currentUser.UserId });
        if (user is null || string.IsNullOrEmpty(user.PasswordHash) || !Scrypt.Verify(password, user.PasswordHash))
        {
            await audit.WriteAsync(currentUser.UserId, deniedAction, "Database", null, new { reason = "wrong_password" });
            throw new BusinessRuleException("Mot de passe incorrect. / كلمة المرور غير صحيحة.", 403);
        }
        return (user.Id, user.Username);
    }

    private sealed class UserPassword
    {
        public string Id { get; set; } = "";
        public string Username { get; set; } = "";
        public string? PasswordHash { get; set; }
    }

    /// <summary>
    /// POST /api/settings/backup/restore : contrôle du fichier, copie de sécurité de la base actuelle, puis copie en ligne
    /// du fichier choisi dans la base ouverte (les connexions voient aussitôt le contenu restauré).
    /// </summary>
    public async Task<string> RestoreAsync(Stream upload, string fileName, string password)
    {
        DemandAdmin("Seul un administrateur peut restaurer une sauvegarde. / الاسترجاع مخصص للمسؤول فقط.");
        if (engine.IsSqlServer) throw new SqlServerModeException("Restauration d’une sauvegarde .db");
        if (!string.Equals(Path.GetExtension(fileName ?? ""), ".db", StringComparison.OrdinalIgnoreCase))
        {
            throw new BusinessRuleException("Le fichier doit avoir l’extension .db. / يجب أن يكون الملف بامتداد .db", 400);
        }
        var user = await VerifyAdminPasswordAsync(password ?? "", "DATABASE_RESTORE_DENIED");

        var candidate = Path.Combine(Path.GetTempPath(), $"logeci-restore-{Guid.NewGuid():N}.db");
        try
        {
            await using (var file = File.Create(candidate))
            {
                await upload.CopyToAsync(file);
            }
            await VerifyCandidateAsync(candidate);

            // Copie de sécurité : si elle ne peut pas être écrite, rien n'est remplacé.
            var directory = await ResolveBackupDirectoryAsync();
            var safety = Path.Combine(directory, $"logeci-avant-restauration-{Stamp()}.db");
            await BackupToAsync(safety);

            await using (var source = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = candidate, Mode = SqliteOpenMode.ReadOnly, Pooling = false }.ToString()))
            await using (var live = new SqliteConnection(ConnectionString))
            {
                await source.OpenAsync();
                await live.OpenAsync();
                source.BackupDatabase(live);
                await live.ExecuteAsync("PRAGMA wal_checkpoint(TRUNCATE)");
            }
            SqliteConnection.ClearAllPools();

            // La ligne d'audit va dans la base restaurée, où l'utilisateur peut ne pas exister.
            try
            {
                await using var connection = new SqliteConnection(ConnectionString);
                var actorExists = await connection.ExecuteScalarAsync<string>("SELECT id FROM users WHERE id = @Id", new { user.Id }) is not null;
                await audit.WriteAsync(actorExists ? user.Id : null, "DATABASE_RESTORE", "Database", null,
                    new { file = fileName, safety_backup = safety, by = user.Username });
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Restore audit log failed");
            }
            return $"Sauvegarde restaurée. Copie de sécurité de l’ancienne base : {safety}. Redémarrez SIGMAT puis reconnectez-vous.";
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            TryDelete(candidate);
        }
    }

    internal static async Task VerifyCandidateAsync(string path)
    {
        var header = new byte[16];
        await using (var stream = File.OpenRead(path))
        {
            if (stream.Length < 512 || await stream.ReadAsync(header) < 16 || System.Text.Encoding.Latin1.GetString(header) != "SQLite format 3\0")
            {
                throw new BusinessRuleException("Ce fichier n’est pas une base SQLite valide. / الملف ليس قاعدة SQLite صالحة.", 400);
            }
        }
        await using var candidate = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = path, Mode = SqliteOpenMode.ReadOnly, Pooling = false }.ToString());
        await candidate.OpenAsync();
        if (await candidate.ExecuteScalarAsync<string>("PRAGMA integrity_check") != "ok")
        {
            throw new BusinessRuleException("Le fichier est endommagé (contrôle d’intégrité échoué).", 400);
        }
        var tables = (await candidate.QueryAsync<string>("SELECT name FROM sqlite_master WHERE type = 'table'")).ToHashSet();
        if (RequiredTables.Any(t => !tables.Contains(t))) throw new BusinessRuleException("Ce fichier n’est pas une base SIGMAT.", 400);
        if (await candidate.ExecuteScalarAsync<long?>("SELECT 1 FROM users WHERE role = 'ADMIN' LIMIT 1") is null)
        {
            throw new BusinessRuleException("La sauvegarde ne contient aucun compte administrateur.", 400);
        }
    }

    // ------------------------------------------------------------------ réinitialisation

    private sealed class ForeignKeyRow
    {
        public string Target { get; set; } = "";
        public string OnDelete { get; set; } = "";
    }

    private sealed class LockRow
    {
        public long Failures { get; set; }
        public long LockedUntil { get; set; }
    }

    private Task SaveResetLockAsync(long failures, long lockedUntil) => db.ExecuteAsync("""
        INSERT INTO security_lockouts (scope, user_id, failures, locked_until, updated_at)
        VALUES (@scope, @userId, @failures, @lockedUntil, CURRENT_TIMESTAMP)
        ON CONFLICT(scope, user_id) DO UPDATE SET
          failures = excluded.failures, locked_until = excluded.locked_until, updated_at = CURRENT_TIMESTAMP
        """, new { scope = ResetScope, userId = currentUser.UserId, failures, lockedUntil });

    /// <summary>
    /// Action « reset_database » : mot de passe et phrase de confirmation, verrouillage après 3 échecs (15 min),
    /// sauvegarde obligatoire, puis effacement du matériel, des consommables et des documents dans une transaction.
    /// </summary>
    public async Task<ResetResult> ResetAsync(string password, string confirmation)
    {
        DemandAdmin("فقط المسؤول يمكنه تعديل الإعدادات");
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var failure = await db.QueryFirstOrDefaultAsync<LockRow>(
            "SELECT failures, locked_until FROM security_lockouts WHERE scope = @scope AND user_id = @userId",
            new { scope = ResetScope, userId = currentUser.UserId }) ?? new LockRow();
        if (failure.LockedUntil > now)
        {
            var minutes = (int)Math.Ceiling((failure.LockedUntil - now) / 60000.0);
            throw new BusinessRuleException($"Trop de tentatives. Réessayez dans {minutes} min. / محاولات كثيرة، أعد المحاولة بعد {minutes} دقيقة.", 429);
        }
        if ((confirmation ?? "").Trim() != ResetPhrase)
        {
            throw new BusinessRuleException($"Saisissez exactement {ResetPhrase} pour confirmer. / اكتب {ResetPhrase} حرفياً للتأكيد.", 400);
        }
        var user = await db.QueryFirstOrDefaultAsync<UserPassword>(
            "SELECT id, username, password_hash FROM users WHERE id = @UserId", new { currentUser.UserId });
        if (user is null || string.IsNullOrEmpty(user.PasswordHash) || !Scrypt.Verify(password ?? "", user.PasswordHash))
        {
            var count = (failure.LockedUntil > 0 ? 0 : failure.Failures) + 1;
            if (count >= ResetMaxFailures) await SaveResetLockAsync(0, now + ResetLockMs);
            else await SaveResetLockAsync(count, 0);
            await audit.WriteAsync(currentUser.UserId, "DATABASE_RESET_DENIED", "Database", null, new { reason = "wrong_password", attempt = count });
            throw new BusinessRuleException("Mot de passe incorrect. / كلمة المرور غير صحيحة.", 403);
        }
        await SaveResetLockAsync(0, 0);

        // Sauvegarde de sécurité obligatoire : si elle échoue, rien n'est effacé.
        var directory = await ResolveBackupDirectoryAsync();
        var stamp = Stamp();
        var backupPath = Path.Combine(directory, $"logeci-avant-reinitialisation-{stamp}.db");
        try
        {
            await BackupToAsync(backupPath);
        }
        catch (Exception)
        {
            throw new BusinessRuleException("La sauvegarde de sécurité a échoué : réinitialisation annulée.", 500);
        }

        var cleared = await ClearTablesAsync();
        await services.GetRequiredService<DatabaseMigrator>().SeedAsync();

        string? uploadsArchive = null;
        try
        {
            uploadsArchive = ArchiveUploads(Path.Combine(directory, $"logeci-avant-reinitialisation-{stamp}-pieces-jointes"));
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Attachment archiving after reset failed");
        }
        await audit.WriteAsync(currentUser.UserId, "DATABASE_RESET", "Database", null, new
        {
            backup = backupPath, uploads_archive = uploadsArchive, cleared_tables = cleared, by = user.Username,
        });
        return new ResetResult(backupPath, uploadsArchive, cleared);
    }

    /// <summary>resetDatabaseToFactory : tables à vider plus toute table qui y fait référence (hors ON DELETE SET NULL).</summary>
    private async Task<int> ClearTablesAsync()
    {
        if (engine.IsSqlServer) return await ClearSqlServerTablesAsync();
        await using var connection = new SqliteConnection(ConnectionString);
        await connection.OpenAsync();
        var existing = (await connection.QueryAsync<string>(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")).ToList();
        var cleared = ResetClearedTables.Where(existing.Contains).ToHashSet();
        var references = new Dictionary<string, List<ForeignKeyRow>>();
        foreach (var table in existing)
        {
            references[table] = (await connection.QueryAsync<ForeignKeyRow>(
                $"SELECT \"table\" AS target, on_delete FROM pragma_foreign_key_list('{table.Replace("'", "''")}')")).ToList();
        }
        var added = true;
        while (added)
        {
            added = false;
            foreach (var table in existing.Where(t => !cleared.Contains(t)))
            {
                if (references[table].Any(fk => cleared.Contains(fk.Target) && fk.OnDelete != "SET NULL"))
                {
                    cleared.Add(table);
                    added = true;
                }
            }
        }

        var hasSequence = await connection.ExecuteScalarAsync<string>("SELECT name FROM sqlite_master WHERE name = 'sqlite_sequence'") is not null;
        await using (var transaction = connection.BeginTransaction())
        {
            // Contrôle des clés étrangères reporté à la fin de la transaction : l'ordre des suppressions est libre.
            await connection.ExecuteAsync("PRAGMA defer_foreign_keys = ON", transaction: transaction);
            foreach (var table in cleared)
            {
                await connection.ExecuteAsync($"DELETE FROM \"{table.Replace("\"", "\"\"")}\"", transaction: transaction);
            }
            if (hasSequence && cleared.Count > 0)
            {
                await connection.ExecuteAsync("DELETE FROM sqlite_sequence WHERE name IN @names", new { names = cleared.ToArray() }, transaction);
            }
            var violations = (await connection.QueryAsync("PRAGMA foreign_key_check", transaction: transaction)).Count();
            if (violations > 0)
            {
                transaction.Rollback();
                throw new BusinessRuleException($"Reset aborted: {violations} foreign key violation(s).", 500);
            }
            transaction.Commit();
        }
        await connection.ExecuteAsync("PRAGMA wal_checkpoint(TRUNCATE)");
        return cleared.Count;
    }

    /// <summary>
    /// Même réinitialisation sur la base SQL Server : mêmes tables (dépendances lues dans SQL Server), supprimées
    /// des tables filles vers les tables parentes dans une transaction, puis compteurs IDENTITY remis à zéro
    /// comme sqlite_sequence.
    /// </summary>
    private async Task<int> ClearSqlServerTablesAsync()
    {
        await using var connection = new Microsoft.Data.SqlClient.SqlConnection(engine.SqlServerConnectionString);
        await connection.OpenAsync();
        var existing = (await connection.QueryAsync<string>("SELECT name FROM sys.tables WHERE is_ms_shipped = 0")).ToList();
        var references = (await connection.QueryAsync<(string Child, string Parent, string Action)>("""
            SELECT OBJECT_NAME(parent_object_id), OBJECT_NAME(referenced_object_id), delete_referential_action_desc FROM sys.foreign_keys
            """)).ToList();
        // Actions ON DELETE faites par déclencheur (refusées par SQL Server) : la clé est NO_ACTION, l'action réelle est dans le déclencheur.
        var setNullByTrigger = (await connection.QueryAsync<(string Parent, string Definition)>("""
            SELECT OBJECT_NAME(t.parent_id), m.definition FROM sys.triggers t JOIN sys.sql_modules m ON m.object_id = t.object_id
            WHERE t.name LIKE 'TR[_]gemi[_]%[_]on[_]delete'
            """)).ToList();
        bool SetNull(string child, string parent, string action) => action == "SET_NULL" ||
            setNullByTrigger.Any(t => t.Parent == parent && t.Definition.Contains($"UPDATE [dbo].[{child}] SET", StringComparison.Ordinal));

        var cleared = ResetClearedTables.Where(existing.Contains).ToHashSet();
        var added = true;
        while (added)
        {
            added = false;
            foreach (var table in existing.Where(t => !cleared.Contains(t)))
            {
                if (references.Any(r => r.Child == table && cleared.Contains(r.Parent) && !SetNull(r.Child, r.Parent, r.Action)))
                {
                    cleared.Add(table);
                    added = true;
                }
            }
        }

        // Ordre : une table n'est vidée qu'une fois vidées toutes les tables vidées qui la référencent.
        var order = new List<string>();
        var remaining = cleared.OrderBy(t => t, StringComparer.Ordinal).ToList();
        while (remaining.Count > 0)
        {
            var next = remaining.FirstOrDefault(t => !references.Any(r => r.Parent == t && r.Child != t && remaining.Contains(r.Child))) ?? remaining[0];
            order.Add(next);
            remaining.Remove(next);
        }

        await using var transaction = (Microsoft.Data.SqlClient.SqlTransaction)await connection.BeginTransactionAsync();
        await connection.ExecuteAsync("EXEC sp_getapplock @Resource = N'gemi-write', @LockMode = N'Exclusive', @LockOwner = N'Transaction', @LockTimeout = 30000;",
            transaction: transaction);
        foreach (var table in order)
        {
            await connection.ExecuteAsync($"DELETE FROM [dbo].[{table.Replace("]", "]]")}]", transaction: transaction, commandTimeout: 600);
            if (await connection.ExecuteScalarAsync<int>("SELECT OBJECTPROPERTY(OBJECT_ID(@name), 'TableHasIdentity')", new { name = $"dbo.{table}" }, transaction) == 1)
            {
                await connection.ExecuteAsync($"DBCC CHECKIDENT ('[dbo].[{table.Replace("]", "]]")}]', RESEED, 0) WITH NO_INFOMSGS", transaction: transaction);
            }
        }
        await transaction.CommitAsync();
        return cleared.Count;
    }

    /// <summary>archiveUploads : les pièces jointes des acquisitions sont déplacées à côté de la sauvegarde.</summary>
    private string? ArchiveUploads(string target)
    {
        var uploads = Path.Combine(DataDirectory, "uploads", "acquisitions");
        if (!Directory.Exists(uploads) || !Directory.EnumerateFileSystemEntries(uploads).Any()) return null;
        Directory.CreateDirectory(Path.GetDirectoryName(target)!);
        Directory.Move(uploads, target);
        Directory.CreateDirectory(uploads);
        return target;
    }

    private static void TryDelete(string path)
    {
        try { if (File.Exists(path)) File.Delete(path); } catch (Exception) { /* fichier encore ouvert : ignoré */ }
    }

    [GeneratedRegex(@"^logeci-auto-\d{4}-\d{2}-\d{2}\.db$")]
    private static partial Regex AutoPattern();
}

/// <summary>startAutoBackup : première vérification une minute après le démarrage, puis toutes les heures.</summary>
internal sealed class AutoBackupService(IServiceScopeFactory scopes, ILogger<AutoBackupService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await Task.Delay(TimeSpan.FromMinutes(1), stoppingToken);
            while (!stoppingToken.IsCancellationRequested)
            {
                try
                {
                    await using var scope = scopes.CreateAsyncScope();
                    await scope.ServiceProvider.GetRequiredService<DatabaseAdministration>().RunDailyBackupIfNeededAsync();
                }
                catch (Exception ex)
                {
                    logger.LogError(ex, "Sauvegarde automatique");
                }
                await Task.Delay(TimeSpan.FromHours(1), stoppingToken);
            }
        }
        catch (OperationCanceledException)
        {
            // arrêt de l'application
        }
    }
}
