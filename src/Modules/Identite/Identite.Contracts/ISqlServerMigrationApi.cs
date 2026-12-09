namespace GEMI.Modules.Identite.Contracts;

/// <summary>Une table copiée : lignes dans SQL Server et résultat de la comparaison avec SQLite.</summary>
public sealed record SqlServerMigrationTableDto(string Table, long Rows, bool Identical);

/// <summary>Compte rendu d'une migration réussie (toutes les tables relues et identiques).</summary>
public sealed record SqlServerMigrationResultDto(
    string Server, string Database, string MigratedAt, long Rows, IReadOnlyList<SqlServerMigrationTableDto> Tables,
    IReadOnlyList<string> Warnings, double Seconds, bool Switched = false);

/// <summary>
/// Dernière migration (journal d'audit), réglages de connexion prêts ou non, et base de travail en cours :
/// <paramref name="WorkingOnSqlServer"/> vrai quand GEMI a basculé sur SQL Server (<paramref name="WorkingDatabase"/> = « serveur / base »).
/// </summary>
public sealed record SqlServerMigrationStateDto(
    bool ConnectionReady, string Server, string? LastDatabase, string? LastMigratedAt, long? LastRows, bool Running,
    bool WorkingOnSqlServer = false, string? WorkingDatabase = null);

/// <summary>Retour à SQLite : gemi.db reconstruit depuis SQL Server, ancien gemi.db mis de côté dans <paramref name="PreviousDatabaseBackup"/>.</summary>
public sealed record SqliteSwitchBackDto(string SqlServerDatabase, long Rows, string? PreviousDatabaseBackup);

/// <summary>
/// Migration de la base SQLite vers une base SQL Server neuve, lancée par l'administrateur (étape 5B).
/// Utilise le serveur et le compte enregistrés dans l'onglet SQL Server. Sans bascule, SQLite reste la base de travail ;
/// avec bascule, GEMI travaille ensuite sur la base SQL Server, jusqu'à un retour à SQLite.
/// </summary>
public interface ISqlServerMigrationApi
{
    Task<SqlServerMigrationStateDto> GetStateAsync();

    /// <summary>
    /// Crée la base <paramref name="databaseName"/> (elle doit être absente ou vide), copie et vérifie toutes les tables.
    /// <paramref name="switchToSqlServer"/> : GEMI travaille ensuite sur cette base (gemi.db reste réservé pendant la copie).
    /// </summary>
    Task<SqlServerMigrationResultDto> MigrateAsync(string databaseName, bool switchToSqlServer = false);

    /// <summary>Quitte SQL Server : gemi.db est reconstruit avec les données de la base SQL Server, qui reste en place.</summary>
    Task<SqliteSwitchBackDto> SwitchBackToSqliteAsync();
}
