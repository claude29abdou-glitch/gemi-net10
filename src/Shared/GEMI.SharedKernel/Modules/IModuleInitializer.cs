namespace GEMI.SharedKernel.Modules;

/// <summary>
/// Données de départ d'un module (ex-ensureInitialSeed de lib/db.js), exécutées après les migrations,
/// à chaque démarrage : elles doivent être idempotentes. <see cref="Order"/> fixe l'ordre entre modules.
/// </summary>
public interface IModuleInitializer
{
    int Order { get; }

    Task InitializeAsync(CancellationToken cancellationToken = default);
}
