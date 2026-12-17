using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Dapper;
using GEMI.Modules.Identite.Core.Synchronisation;
using GEMI.SharedKernel.Persistence;
using Microsoft.Data.SqlClient;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace GEMI.Modules.Identite.Core.MigrationSqlServer;

/// <summary>
/// Choix de la base de travail, rangé à côté de gemi.db dans « base-de-travail.json » (hors de la base : il ne doit
/// être ni synchronisé ni copié vers un autre poste). Le mot de passe SQL Server y est chiffré (AES-GCM) avec la clé
/// de app_secrets de gemi.db, comme celui de la synchronisation. Sans ce fichier, ou en mode SQLite, GEMI travaille sur gemi.db.
/// </summary>
public sealed class DatabaseEngineStore(IConfiguration configuration, IHostEnvironment environment)
{
    public const string FileName = "base-de-travail.json";

    public string FilePath => Path.Combine(Path.GetDirectoryName(Path.GetFullPath(SqliteDatabase.FilePath(configuration, environment)))!, FileName);

    private sealed record Pointer(
        [property: JsonPropertyName("engine")] string Engine,
        [property: JsonPropertyName("server")] string Server,
        [property: JsonPropertyName("port")] int Port,
        [property: JsonPropertyName("instance")] string InstanceName,
        [property: JsonPropertyName("database")] string Database,
        [property: JsonPropertyName("username")] string Username,
        [property: JsonPropertyName("password_enc")] string PasswordEnc,
        [property: JsonPropertyName("encrypt")] bool Encrypt,
        [property: JsonPropertyName("trust_server_certificate")] bool TrustServerCertificate,
        [property: JsonPropertyName("switched_at")] string SwitchedAt,
        [property: JsonPropertyName("local_copy_minutes")] int LocalCopyMinutes = 0,
        [property: JsonPropertyName("local_copy_at")] string? LocalCopyAt = null,
        [property: JsonPropertyName("local_copy_rows")] long? LocalCopyRows = null,
        [property: JsonPropertyName("local_copy_error")] string? LocalCopyError = null);

    /// <summary>Copie locale de la base SQL Server dans gemi.db (mode SQL Server) : réglage et dernier résultat.</summary>
    public sealed record LocalCopyStatus(int Minutes, string? CopiedAt, long? Rows, string? Error);

    private static readonly object FileLock = new();

    private Pointer? ReadSqlServerPointer()
    {
        if (!File.Exists(FilePath)) return null;
        var pointer = JsonSerializer.Deserialize<Pointer>(File.ReadAllText(FilePath));
        return pointer is { Engine: "sqlserver" } ? pointer : null;
    }

    /// <summary>null : GEMI travaille sur SQLite (pas de copie locale).</summary>
    public LocalCopyStatus? ReadLocalCopy()
    {
        lock (FileLock)
        {
            return ReadSqlServerPointer() is { } p ? new LocalCopyStatus(p.LocalCopyMinutes, p.LocalCopyAt, p.LocalCopyRows, p.LocalCopyError) : null;
        }
    }

    /// <summary>Intervalle de mise à jour automatique de la copie locale, en minutes (0 = manuelle seulement).</summary>
    public void SetLocalCopyMinutes(int minutes)
    {
        lock (FileLock)
        {
            var pointer = ReadSqlServerPointer() ?? throw new InvalidOperationException("SIGMAT ne travaille pas sur SQL Server.");
            Save(JsonSerializer.Serialize(pointer with { LocalCopyMinutes = minutes }, Indented));
        }
    }

    /// <summary>Résultat d'une mise à jour de la copie locale : réussite (lignes) ou erreur (la dernière copie réussie reste notée).</summary>
    public void RecordLocalCopy(string at, long? rows, string? error)
    {
        lock (FileLock)
        {
            if (ReadSqlServerPointer() is not { } pointer) return;
            Save(JsonSerializer.Serialize(error is null
                ? pointer with { LocalCopyAt = at, LocalCopyRows = rows, LocalCopyError = null }
                : pointer with { LocalCopyError = $"{at} : {error}" }, Indented));
        }
    }

    private SqliteConnection Open()
    {
        var connection = new SqliteConnection(SqliteDatabase.ConnectionString(configuration, environment));
        connection.Open();
        return connection;
    }

    /// <summary>Réglages SQL Server en vigueur (mot de passe déchiffré), ou null : GEMI travaille sur SQLite.</summary>
    public SqlServerSettings? Read()
    {
        if (!File.Exists(FilePath)) return null;
        var pointer = JsonSerializer.Deserialize<Pointer>(File.ReadAllText(FilePath));
        if (pointer is null || pointer.Engine != "sqlserver") return null;
        using var db = Open();
        return new SqlServerSettings(pointer.Server, pointer.Port, pointer.InstanceName, pointer.Database, "dbo",
            pointer.Username, Decrypt(db, pointer.PasswordEnc), pointer.Encrypt, pointer.TrustServerCertificate);
    }

    public void UseSqlServer(SqlServerSettings settings)
    {
        lock (FileLock) UseSqlServerCore(settings);
    }

    private void UseSqlServerCore(SqlServerSettings settings)
    {
        using var db = Open();
        var pointer = new Pointer("sqlserver", settings.Server, settings.Port, settings.InstanceName, settings.DatabaseName, settings.Username,
            Encrypt(db, settings.Password), settings.Encrypt, settings.TrustServerCertificate, SyncConfigStore.NowIso());
        Save(JsonSerializer.Serialize(pointer, Indented));
    }

    public void UseSqlite()
    {
        lock (FileLock) UseSqliteCore();
    }

    private void UseSqliteCore() => Save(JsonSerializer.Serialize(new { engine = "sqlite", switched_at = SyncConfigStore.NowIso() }, Indented));

    private static readonly JsonSerializerOptions Indented = new() { WriteIndented = true };

    /// <summary>Écriture atomique : un fichier à moitié écrit ne doit jamais faire démarrer GEMI sur la mauvaise base.</summary>
    private void Save(string json)
    {
        var temporary = FilePath + ".tmp";
        File.WriteAllText(temporary, json);
        File.Move(temporary, FilePath, overwrite: true);
    }

    /// <summary>Même clé et même format que SyncConfigStore (v1:iv:tag:données).</summary>
    private static byte[] Key(SqliteConnection db)
    {
        var value = db.ExecuteScalar<string?>("SELECT value FROM app_secrets WHERE name = 'sync_encryption_key'");
        if (value is null)
        {
            db.Execute("INSERT OR IGNORE INTO app_secrets (name, value) VALUES ('sync_encryption_key', @value)",
                new { value = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)) });
            value = db.ExecuteScalar<string>("SELECT value FROM app_secrets WHERE name = 'sync_encryption_key'");
        }
        return Convert.FromBase64String(value!);
    }

    private static string Encrypt(SqliteConnection db, string text)
    {
        if (string.IsNullOrEmpty(text)) return "";
        var iv = RandomNumberGenerator.GetBytes(12);
        var plain = Encoding.UTF8.GetBytes(text);
        var data = new byte[plain.Length];
        var tag = new byte[16];
        using var aes = new AesGcm(Key(db), 16);
        aes.Encrypt(iv, plain, data, tag);
        return string.Join(':', "v1", Convert.ToBase64String(iv), Convert.ToBase64String(tag), Convert.ToBase64String(data));
    }

    private static string Decrypt(SqliteConnection db, string payload)
    {
        if (string.IsNullOrEmpty(payload)) return "";
        var parts = payload.Split(':');
        var data = Convert.FromBase64String(parts[3]);
        var plain = new byte[data.Length];
        using var aes = new AesGcm(Key(db), 16);
        aes.Decrypt(Convert.FromBase64String(parts[1]), data, Convert.FromBase64String(parts[2]), plain);
        return Encoding.UTF8.GetString(plain);
    }
}

/// <summary>Au démarrage : GEMI reprend sur la base SQL Server choisie, ou s'arrête avec un message clair si elle est injoignable.</summary>
public sealed class DatabaseEngineSource(DatabaseEngineStore store, ILogger<DatabaseEngineSource> logger) : IDatabaseEngineSource
{
    public async Task ConfigureAsync(DatabaseEngine engine, CancellationToken cancellationToken)
    {
        var settings = store.Read();
        if (settings is null)
        {
            engine.UseSqlite();
            return;
        }
        var label = $"{SqlServerMigrator.ServerLabel(settings)} / {settings.DatabaseName}";
        try
        {
            await using var connection = new SqlConnection(settings.ConnectionString());
            await connection.OpenAsync(cancellationToken);
        }
        catch (Exception error)
        {
            // Pas de repli silencieux sur gemi.db : les saisies seraient alors réparties entre deux bases.
            logger.LogCritical(error, "Base de travail SQL Server injoignable : {Label}", label);
            throw new InvalidOperationException(
                $"SIGMAT travaille sur la base SQL Server {label}, qui ne répond pas : {SqlServerSyncRunner.FriendlyError(error)}. " +
                "Vérifiez que SQL Server est démarré, puis relancez SIGMAT.", error);
        }
        engine.UseSqlServer(SqlServerConnectionString(settings), label);
    }

    /// <summary>Connexion de travail : réutilisée (pool), sans le délai court du test de connexion.</summary>
    public static string SqlServerConnectionString(SqlServerSettings settings) =>
        new SqlConnectionStringBuilder(settings.ConnectionString()) { Pooling = true, ConnectTimeout = 30 }.ConnectionString;
}
