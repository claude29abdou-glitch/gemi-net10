namespace GEMI.Modules.Identite.Contracts;

/// <summary>Une table copiée : lignes dans SQL Server et résultat de la comparaison avec SQLite.</summary>
public sealed record SqlServerMigrationTableDto(string Table, long Rows, bool Identical);

/// <summary>Compte rendu d'une migration réussie (toutes les tables relues et identiques).</summary>
public sealed record SqlServerMigrationResultDto(
    string Server, string Database, string MigratedAt, long Rows, IReadOnlyList<SqlServerMigrationTableDto> Tables,
    IReadOnlyList<string> Warnings, double Seconds);

/// <summary>Dernière migration (journal d'audit) et réglages de connexion prêts ou non.</summary>
public sealed record SqlServerMigrationStateDto(bool ConnectionReady, string Server, string? LastDatabase, string? LastMigratedAt, long? LastRows, bool Running);

/// <summary>
/// Migration de la base SQLite vers une base SQL Server neuve, lancée par l'administrateur (étape 5B).
/// Utilise le serveur et le compte enregistrés dans l'onglet SQL Server ; SQLite reste la base de travail.
/// </summary>
public interface ISqlServerMigrationApi
{
    Task<SqlServerMigrationStateDto> GetStateAsync();

    /// <summary>Crée la base <paramref name="databaseName"/> (elle doit être absente ou vide), copie et vérifie toutes les tables.</summary>
    Task<SqlServerMigrationResultDto> MigrateAsync(string databaseName);
}
