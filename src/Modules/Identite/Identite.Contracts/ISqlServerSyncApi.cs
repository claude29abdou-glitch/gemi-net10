namespace GEMI.Modules.Identite.Contracts;

/// <summary>Réglages SQL Server affichés (ex-getSyncConfigPublic) : jamais le mot de passe.</summary>
public sealed record SqlServerSyncConfigDto(
    bool Enabled, string Server, int Port, string InstanceName, string DatabaseName, string SchemaName,
    string Username, bool Encrypt, bool TrustServerCertificate, string Direction,
    string? LastSyncAt, string? LastStatus, string? LastMessage, bool HasPassword);

/// <summary>Formulaire de l'onglet SQL Server (mot de passe vide = conserver celui enregistré).</summary>
public sealed record SqlServerSyncInput(
    bool Enabled, string? Server, int Port, string? InstanceName, string? DatabaseName, string? SchemaName,
    string? Username, string? Password, bool Encrypt, bool TrustServerCertificate, string? Direction);

/// <summary>Une synchronisation de l'historique (sync_runs).</summary>
public sealed record SqlServerSyncRunDto(
    long Id, string StartedAt, string? FinishedAt, string Direction, string Status,
    int? Pushed, int? Pulled, int? Conflicts, int? Deferred, string? Error);

public sealed record SqlServerSyncStateDto(SqlServerSyncConfigDto Config, IReadOnlyList<SqlServerSyncRunDto> Runs, bool Running);

public sealed record SqlServerConnectionInfoDto(string Version, string Database, string DefaultSchema);

public sealed record SqlServerSyncResultDto(string Message, int Pushed, int Pulled, int Conflicts, int Deferred, string? BackupPath);

/// <summary>Fichier à télécharger (scripts SQL Server).</summary>
public sealed record SqlServerDownloadDto(string FileName, string ContentType, byte[] Content);

/// <summary>
/// Synchronisation SQLite ↔ SQL Server (ex-/api/sync et /api/sqlserver/download) : réservée à l'administrateur.
/// Les erreurs sont levées avec un message prêt à afficher.
/// </summary>
public interface ISqlServerSyncApi
{
    Task<SqlServerSyncStateDto> GetStateAsync();
    Task<SqlServerSyncConfigDto> SaveConfigAsync(SqlServerSyncInput input);
    Task<SqlServerConnectionInfoDto> TestConnectionAsync(SqlServerSyncInput input);
    Task<SqlServerSyncResultDto> RunNowAsync();

    /// <summary>type : bundle (zip), full, clean, ps1, bat, guide.</summary>
    Task<SqlServerDownloadDto> DownloadAsync(string type, string? databaseName);
}
