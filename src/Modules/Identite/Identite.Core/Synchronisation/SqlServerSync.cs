using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Dapper;
using GEMI.Modules.Identite.Contracts;
using GEMI.Modules.Identite.Core.Maintenance;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Hosting;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using Microsoft.Data.SqlClient;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace GEMI.Modules.Identite.Core.Synchronisation;

/// <summary>
/// Réglages SQL Server enregistrés (ex-lib/sync/config.js). Le mot de passe SQL Server est chiffré en AES-256-GCM
/// avec une clé aléatoire gardée dans app_secrets (jamais synchronisée, jamais envoyée au navigateur) :
/// même format « v1:iv:tag:données » que la version Next.js, qui reste donc lisible.
/// </summary>
public sealed partial class SyncConfigStore(IDbSession db)
{
    private sealed record ConfigRow(
        long Enabled, string Server, long Port, string InstanceName, string DatabaseName, string SchemaName, string Username,
        string PasswordEnc, long Encrypt, long TrustServerCertificate, string Direction, string? LastSyncAt, string? LastStatus, string? LastMessage);

    private Task<ConfigRow?> StoredRowAsync() => db.QueryFirstOrDefaultAsync<ConfigRow>("""
        SELECT enabled, server, port, instance_name, database_name, schema_name, username, password_enc,
               encrypt, trust_server_certificate, direction, last_sync_at, last_status, last_message
        FROM sync_config WHERE singleton_key = 1
        """);

    private async Task<byte[]> EncryptionKeyAsync()
    {
        var value = await db.ExecuteScalarAsync<string>("SELECT value FROM app_secrets WHERE name = 'sync_encryption_key'");
        if (value is null)
        {
            await db.ExecuteAsync("INSERT OR IGNORE INTO app_secrets (name, value) VALUES ('sync_encryption_key', @value)",
                new { value = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)) });
            value = await db.ExecuteScalarAsync<string>("SELECT value FROM app_secrets WHERE name = 'sync_encryption_key'");
        }
        return Convert.FromBase64String(value!);
    }

    private async Task<string> EncryptAsync(string text)
    {
        if (string.IsNullOrEmpty(text)) return "";
        var iv = RandomNumberGenerator.GetBytes(12);
        var plain = Encoding.UTF8.GetBytes(text);
        var data = new byte[plain.Length];
        var tag = new byte[16];
        using var aes = new AesGcm(await EncryptionKeyAsync(), 16);
        aes.Encrypt(iv, plain, data, tag);
        return string.Join(':', "v1", Convert.ToBase64String(iv), Convert.ToBase64String(tag), Convert.ToBase64String(data));
    }

    private async Task<string> DecryptAsync(string payload)
    {
        if (string.IsNullOrEmpty(payload)) return "";
        var parts = payload.Split(':');
        if (parts.Length != 4 || parts[0] != "v1") throw new BusinessRuleException("Mot de passe SQL Server illisible : ressaisissez-le.");
        var data = Convert.FromBase64String(parts[3]);
        var plain = new byte[data.Length];
        using var aes = new AesGcm(await EncryptionKeyAsync(), 16);
        aes.Decrypt(Convert.FromBase64String(parts[1]), data, Convert.FromBase64String(parts[2]), plain);
        return Encoding.UTF8.GetString(plain);
    }

    /// <summary>getSyncConfigPublic : vue sans secret, pour la page de l'administrateur.</summary>
    public async Task<SqlServerSyncConfigDto> GetPublicAsync()
    {
        var row = await StoredRowAsync();
        if (row is null) return new SqlServerSyncConfigDto(false, "", 1433, "", "", "dbo", "", true, true, "push", null, null, null, false);
        return new SqlServerSyncConfigDto(row.Enabled != 0, row.Server, (int)row.Port, row.InstanceName, row.DatabaseName, row.SchemaName,
            row.Username, row.Encrypt != 0, row.TrustServerCertificate != 0, row.Direction, row.LastSyncAt, row.LastStatus, row.LastMessage,
            !string.IsNullOrEmpty(row.PasswordEnc));
    }

    /// <summary>getSyncConfigWithSecret : réglages complets avec le mot de passe déchiffré (côté serveur seulement).</summary>
    public async Task<(SqlServerSettings Settings, bool Enabled, string Direction)?> GetWithSecretAsync()
    {
        var row = await StoredRowAsync();
        if (row is null) return null;
        return (new SqlServerSettings(row.Server, (int)row.Port, row.InstanceName, row.DatabaseName, row.SchemaName, row.Username,
            await DecryptAsync(row.PasswordEnc), row.Encrypt != 0, row.TrustServerCertificate != 0), row.Enabled != 0, row.Direction);
    }

    [GeneratedRegex(@"^[A-Za-z0-9_\-.$ ]{1,128}$")]
    private static partial Regex Ident();

    [GeneratedRegex(@"^[A-Za-z0-9_.\-]+$")]
    private static partial Regex ServerName();

    /// <summary>validateSyncInput : mêmes contrôles et mêmes messages que la version Next.js.</summary>
    public static SqlServerSyncInput Validate(SqlServerSyncInput input, bool requirePassword)
    {
        var cleaned = new SqlServerSyncInput(
            input.Enabled,
            (input.Server ?? "").Trim(),
            input.Port == 0 ? 1433 : input.Port,
            (input.InstanceName ?? "").Trim(),
            (input.DatabaseName ?? "").Trim(),
            string.IsNullOrWhiteSpace(input.SchemaName) ? "dbo" : input.SchemaName.Trim(),
            (input.Username ?? "").Trim(),
            input.Password,
            input.Encrypt,
            input.TrustServerCertificate,
            string.IsNullOrWhiteSpace(input.Direction) ? "push" : input.Direction);
        if (cleaned.Server!.Length == 0) throw new BusinessRuleException("Indiquez le serveur SQL Server.");
        if (!ServerName().IsMatch(cleaned.Server)) throw new BusinessRuleException("Nom de serveur invalide (lettres, chiffres, point, tiret).");
        if (cleaned.Port is < 1 or > 65535) throw new BusinessRuleException("Port invalide.");
        if (cleaned.InstanceName!.Length > 0 && !Ident().IsMatch(cleaned.InstanceName)) throw new BusinessRuleException("Nom d’instance invalide.");
        if (cleaned.DatabaseName!.Length == 0 || !Ident().IsMatch(cleaned.DatabaseName)) throw new BusinessRuleException("Nom de base de données invalide.");
        if (!Ident().IsMatch(cleaned.SchemaName!)) throw new BusinessRuleException("Nom de schéma invalide.");
        if (cleaned.Username!.Length == 0) throw new BusinessRuleException("Indiquez l’identifiant SQL Server.");
        if (!SyncEngine.Directions.Contains(cleaned.Direction)) throw new BusinessRuleException("Direction de synchronisation invalide.");
        if (requirePassword && string.IsNullOrEmpty(input.Password)) throw new BusinessRuleException("Indiquez le mot de passe SQL Server.");
        return cleaned;
    }

    public async Task<SqlServerSyncConfigDto> SaveAsync(SqlServerSyncInput input)
    {
        var existing = await StoredRowAsync();
        var cleaned = Validate(input, requirePassword: string.IsNullOrEmpty(existing?.PasswordEnc));
        var passwordEnc = !string.IsNullOrEmpty(input.Password) ? await EncryptAsync(input.Password) : existing?.PasswordEnc ?? "";
        await db.ExecuteAsync("""
            INSERT INTO sync_config (
              singleton_key, enabled, server, port, instance_name, database_name, schema_name, username,
              password_enc, encrypt, trust_server_certificate, direction, updated_at
            ) VALUES (1, @enabled, @server, @port, @instance_name, @database_name, @schema_name, @username,
              @password_enc, @encrypt, @trust_server_certificate, @direction, CURRENT_TIMESTAMP)
            ON CONFLICT(singleton_key) DO UPDATE SET
              enabled = excluded.enabled, server = excluded.server, port = excluded.port,
              instance_name = excluded.instance_name, database_name = excluded.database_name,
              schema_name = excluded.schema_name, username = excluded.username,
              password_enc = excluded.password_enc, encrypt = excluded.encrypt,
              trust_server_certificate = excluded.trust_server_certificate,
              direction = excluded.direction, updated_at = CURRENT_TIMESTAMP
            """, new
        {
            enabled = cleaned.Enabled ? 1 : 0, server = cleaned.Server, port = cleaned.Port, instance_name = cleaned.InstanceName,
            database_name = cleaned.DatabaseName, schema_name = cleaned.SchemaName, username = cleaned.Username,
            password_enc = passwordEnc, encrypt = cleaned.Encrypt ? 1 : 0, trust_server_certificate = cleaned.TrustServerCertificate ? 1 : 0,
            direction = cleaned.Direction,
        });
        return await GetPublicAsync();
    }

    /// <summary>configForTest : formulaire (éventuellement sans mot de passe) complété par le secret enregistré.</summary>
    public async Task<SqlServerSettings> ForTestAsync(SqlServerSyncInput input)
    {
        var stored = await StoredRowAsync();
        var cleaned = Validate(input, requirePassword: string.IsNullOrEmpty(stored?.PasswordEnc));
        var password = !string.IsNullOrEmpty(input.Password) ? input.Password : await DecryptAsync(stored?.PasswordEnc ?? "");
        return new SqlServerSettings(cleaned.Server!, cleaned.Port, cleaned.InstanceName!, cleaned.DatabaseName!, cleaned.SchemaName!,
            cleaned.Username!, password, cleaned.Encrypt, cleaned.TrustServerCertificate);
    }

    public Task RecordResultAsync(string status, string message) =>
        db.ExecuteAsync("UPDATE sync_config SET last_sync_at = @at, last_status = @status, last_message = @message WHERE singleton_key = 1",
            new { at = NowIso(), status, message });

    private sealed record RunRow(long Id, string StartedAt, string? FinishedAt, string Direction, string Status, string? SummaryJson, string? Error);

    public async Task<IReadOnlyList<SqlServerSyncRunDto>> ListRunsAsync(int limit = 10)
    {
        var rows = await db.QueryAsync<RunRow>(
            "SELECT id, started_at, finished_at, direction, status, summary_json, error FROM sync_runs ORDER BY id DESC LIMIT @limit", new { limit });
        return rows.Select(r =>
        {
            int? Count(JsonElement root, string name) => root.TryGetProperty(name, out var p)
                ? p.ValueKind == JsonValueKind.Array ? p.GetArrayLength() : p.ValueKind == JsonValueKind.Number ? p.GetInt32() : null
                : null;
            int? pushed = null, pulled = null, conflicts = null, deferred = null;
            if (!string.IsNullOrEmpty(r.SummaryJson))
            {
                try
                {
                    using var json = JsonDocument.Parse(r.SummaryJson);
                    pushed = Count(json.RootElement, "pushed"); pulled = Count(json.RootElement, "pulled");
                    conflicts = Count(json.RootElement, "conflicts") ?? 0; deferred = Count(json.RootElement, "deferred") ?? 0;
                }
                catch (JsonException) { /* bilan illisible : affiché sans détail */ }
            }
            return new SqlServerSyncRunDto(r.Id, r.StartedAt, r.FinishedAt, r.Direction, r.Status, pushed, pulled, conflicts, deferred, r.Error);
        }).ToList();
    }

    public Task<long> StartRunAsync(string direction, string? userId) => db.ExecuteScalarAsync<long>(
        "INSERT INTO sync_runs (started_at, direction, status, user_id) VALUES (@at, @direction, 'running', @userId); SELECT last_insert_rowid();",
        new { at = NowIso(), direction, userId });

    public Task FinishRunAsync(long id, string status, SyncSummary? summary, string? error) => db.ExecuteAsync(
        "UPDATE sync_runs SET finished_at = @at, status = @status, summary_json = @summary, error = @error WHERE id = @id",
        new { at = NowIso(), status, summary = summary is null ? null : JsonSerializer.Serialize(summary), error, id });

    public static string NowIso() => SyncValues.IsoString(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());

    /// <summary>backupBeforeSync : copie de sécurité de SQLite avant que la synchronisation n'y écrive ; garde les 5 plus récentes.</summary>
    public static async Task<string> BackupBeforeSyncAsync(string databasePath, string backupDirectory)
    {
        var target = await OfflineDatabaseTool.BackupAsync(databasePath, backupDirectory, "logeci-avant-synchro-");
        foreach (var old in Directory.GetFiles(backupDirectory, "logeci-avant-synchro-*.db").Select(Path.GetFileName).OrderDescending(StringComparer.Ordinal).Skip(5))
        {
            try { File.Delete(Path.Combine(backupDirectory, old!)); } catch (IOException) { /* fichier encore ouvert : gardé */ }
        }
        return target;
    }
}

/// <summary>
/// Une synchronisation SQL Server (ex-lib/sync/run.js), commune au bouton « Synchroniser maintenant »
/// et à la synchronisation automatique du mode « sqlserver ».
/// </summary>
public sealed class SqlServerSyncRunner(
    SyncConfigStore store, DatabaseAdministration administration, IAuditLog audit,
    IConfiguration configuration, IHostEnvironment environment, DatabaseEngine engine)
{
    /// <summary>Synchronisations (ou bascules) en cours, par fichier gemi.db.</summary>
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, byte> Running = new(StringComparer.OrdinalIgnoreCase);

    private string DatabaseKey => Path.GetFullPath(SqliteDatabase.FilePath(configuration, environment));

    /// <summary>
    /// Réserve gemi.db pour une bascule de base de travail : aucune synchronisation ne peut démarrer ni être en cours.
    /// false : une synchronisation est en cours.
    /// </summary>
    internal static bool TryReserve(string databasePath) => Running.TryAdd(Path.GetFullPath(databasePath), 0);

    internal static void Release(string databasePath) => Running.TryRemove(Path.GetFullPath(databasePath), out _);

    /// <summary>Permet aux tests de remplacer SQL Server par une imitation.</summary>
    public Func<SqlServerSettings, ISyncRemote> RemoteFactory { get; set; } = settings => new SqlServerSyncRemote(settings);

    public static bool IsRunning => !Running.IsEmpty;

    /// <summary>friendlySyncError : message compréhensible pour les erreurs de connexion courantes.</summary>
    public static string FriendlyError(Exception error)
    {
        var message = error.Message;
        if (error is SqlException sql)
        {
            if (sql.Number == 18456) return "Identifiant ou mot de passe SQL Server refusé.";
            if (sql.Number == 4060) return "Base de données introuvable ou accès refusé sur SQL Server.";
        }
        if (Regex.IsMatch(message, "ESOCKET|ECONNREFUSED|getaddrinfo|ETIMEOUT|Failed to connect|network-related|server was not found|was not accessible|timeout period elapsed|actively refused|No such host", RegexOptions.IgnoreCase))
        {
            return $"Serveur SQL Server injoignable ({message}). Vérifiez le nom, le port ou l’instance, et le pare-feu.";
        }
        if (message.Contains("Login failed", StringComparison.OrdinalIgnoreCase)) return "Identifiant ou mot de passe SQL Server refusé.";
        if (message.Contains("Cannot open database", StringComparison.OrdinalIgnoreCase)) return "Base de données introuvable ou accès refusé sur SQL Server.";
        return message;
    }

    /// <summary>runConfiguredSync. <paramref name="origin"/> : manual ou auto.</summary>
    public async Task<(SyncSummary Summary, string Message)> RunAsync(string? userId = null, string? forcedDirection = null, string origin = "manual")
    {
        // Sur SQL Server, gemi.db n'est plus la base de travail : la synchroniser enverrait des données périmées.
        if (engine.IsSqlServer) throw new SqlServerModeException("Synchronisation SQLite ↔ SQL Server");
        var config = await store.GetWithSecretAsync() ?? throw new BusinessRuleException("Configurez d’abord la connexion SQL Server.");
        if (!config.Enabled) throw new BusinessRuleException("La synchronisation est désactivée dans les paramètres.");
        var key = DatabaseKey;
        if (!Running.TryAdd(key, 0)) throw new BusinessRuleException("Une synchronisation est déjà en cours.", 409);

        var direction = forcedDirection ?? config.Direction;
        string? backupPath = null;
        try
        {
            var runId = await store.StartRunAsync(direction, userId);
            try
            {
                var databasePath = SqliteDatabase.FilePath(configuration, environment);
                SyncSummary summary;
                await using (var local = new SqliteConnection(SqliteDatabase.ConnectionString(configuration, environment)))
                await using (var remote = RemoteFactory(config.Settings))
                {
                    await local.OpenAsync();
                    summary = await SyncEngine.RunAsync(local, remote, direction, async _ =>
                    {
                        backupPath = await SyncConfigStore.BackupBeforeSyncAsync(databasePath, await administration.ResolveBackupDirectoryAsync());
                    });
                }
                summary.BackupPath = backupPath;
                await store.FinishRunAsync(runId, "success", summary, null);
                var message = $"{summary.Pushed} envoi(s), {summary.Pulled} réception(s), {summary.Conflicts.Count} conflit(s)";
                await store.RecordResultAsync("success", message);
                // Les synchronisations automatiques sans changement ne vont pas au journal (une toutes les quelques minutes).
                if (origin == "manual" || summary.Pushed > 0 || summary.Pulled > 0 || summary.Conflicts.Count > 0)
                {
                    await audit.WriteAsync(userId, origin == "auto" ? "SYNC_AUTO_RUN" : "SYNC_RUN", "Sync", runId.ToString(), new Dictionary<string, object?>
                    {
                        ["direction"] = direction, ["tables"] = summary.Tables, ["skippedTables"] = summary.SkippedTables,
                        ["pushed"] = summary.Pushed, ["pulled"] = summary.Pulled, ["conflicts"] = summary.Conflicts.Count,
                        ["deferred"] = summary.Deferred, ["syncedAt"] = summary.SyncedAt, ["backupPath"] = summary.BackupPath,
                    });
                }
                return (summary, message);
            }
            catch (Exception error) when (error is not BusinessRuleException { StatusCode: 409 })
            {
                var message = FriendlyError(error);
                await store.FinishRunAsync(runId, "error", null, message);
                await store.RecordResultAsync("error", message);
                await audit.WriteAsync(userId, origin == "auto" ? "SYNC_AUTO_FAILED" : "SYNC_FAILED", "Sync", runId.ToString(), new { direction, error = message });
                throw new SyncFailedException(message, backupPath, error);
            }
        }
        finally
        {
            Running.TryRemove(key, out _);
        }
    }
}

/// <summary>Échec d'une synchronisation (statut 502), avec la sauvegarde faite avant, s'il y en a une.</summary>
public sealed class SyncFailedException(string message, string? backupPath, Exception inner) : BusinessRuleException(message, 502)
{
    public string? BackupPath { get; } = backupPath;
    public Exception Cause { get; } = inner;
}

/// <summary>
/// Synchronisation automatique (ex-lib/sync/auto-sync.js) : seul le PC administrateur synchronise sa base
/// de travail avec SQL Server, dans les deux sens, 20 s après le démarrage puis toutes les N minutes (connection.json).
/// </summary>
internal sealed class AutoSyncService(
    IServiceScopeFactory scopes, IConfiguration configuration, IHostEnvironment environment, DatabaseEngine engine, ILogger<AutoSyncService> logger)
    : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await Task.Delay(TimeSpan.FromSeconds(20), stoppingToken);
            while (!stoppingToken.IsCancellationRequested)
            {
                // Relu à chaque fois : le mode ou les réglages SQL Server peuvent changer pendant que GEMI tourne.
                var connection = ConnectionSettings.Load(configuration, environment);
                try
                {
                    // Base de travail sur SQL Server : plus rien à synchroniser.
                    if (connection?.Mode is "server" or "sqlserver" && !engine.IsSqlServer)
                    {
                        await using var scope = scopes.CreateAsyncScope();
                        var store = scope.ServiceProvider.GetRequiredService<SyncConfigStore>();
                        if ((await store.GetPublicAsync()).Enabled)
                        {
                            await scope.ServiceProvider.GetRequiredService<SqlServerSyncRunner>().RunAsync(forcedDirection: "both", origin: "auto");
                        }
                    }
                }
                catch (BusinessRuleException ex) when (ex.StatusCode == 409)
                {
                    // une synchronisation manuelle est en cours
                }
                catch (Exception ex)
                {
                    // Les erreurs de synchronisation sont déjà enregistrées dans sync_runs.
                    logger.LogError("Synchronisation automatique : {Message}", ex.Message);
                }
                var minutes = connection?.SyncIntervalMinutes is > 0 ? connection.SyncIntervalMinutes : 5;
                await Task.Delay(TimeSpan.FromMinutes(minutes), stoppingToken);
            }
        }
        catch (OperationCanceledException)
        {
            // arrêt de l'application
        }
    }
}
