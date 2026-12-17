namespace GEMI.SharedKernel.Persistence;

/// <summary>
/// Base de travail de GEMI : SQLite (gemi.db, par défaut) ou la base SQL Server issue de la migration.
/// Choisie au démarrage par <see cref="IDatabaseEngineSource"/> ; chaque nouvelle opération (DbSession) suit le choix en cours.
/// </summary>
public sealed class DatabaseEngine
{
    private volatile Target _current = new(null, null, 0);

    private sealed record Target(string? ConnectionString, string? Label, int Generation);

    /// <summary>Augmente à chaque bascule : une opération commencée avant n'écrit plus (voir DbSession).</summary>
    public int Generation => _current.Generation;

    public bool IsSqlServer => _current.ConnectionString is not null;

    /// <summary>Chaîne de connexion SQL Server, null sur SQLite.</summary>
    public string? SqlServerConnectionString => _current.ConnectionString;

    /// <summary>« serveur / base » pour l'affichage.</summary>
    public string? SqlServerLabel => _current.Label;

    public void UseSqlServer(string connectionString, string label) => _current = new Target(connectionString, label, _current.Generation + 1);

    public void UseSqlite() => _current = new Target(null, null, _current.Generation + 1);
}

/// <summary>Lit le choix de base enregistré (module Identite) au démarrage, avant les données de départ.</summary>
public interface IDatabaseEngineSource
{
    Task ConfigureAsync(DatabaseEngine engine, CancellationToken cancellationToken);
}

/// <summary>Fonction propre à SQLite (fichier, PRAGMA, sauvegarde par copie) demandée alors que GEMI travaille sur SQL Server.</summary>
public sealed class SqlServerModeException(string action) : Application.BusinessRuleException(
    $"{action} : indisponible quand SIGMAT travaille sur SQL Server. Utilisez les outils de SQL Server, ou revenez d’abord à SQLite (Paramètres › SQL Server).", 409);
