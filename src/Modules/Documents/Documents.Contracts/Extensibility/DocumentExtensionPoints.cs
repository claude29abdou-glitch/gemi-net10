namespace GEMI.Modules.Documents.Contracts.Extensibility;

// Points d'extension du module Documents. Les modules qui gardent une référence vers un document comptable
// (Equipements, Consommables, Acquisitions, Maintenance) les implémentent : Documents n'écrit jamais dans leurs tables.
// Toutes les implémentations s'exécutent dans la même portée, donc dans la même connexion et transaction (IDbSession).

/// <summary>Réaction d'un module au cycle de vie d'un document comptable.</summary>
public interface IDocumentLifecycleListener
{
    /// <summary>
    /// Le document va être supprimé définitivement : effacer ou retirer les références qui pointent vers lui
    /// (affectations, composants, mouvements de consommables, ordres d'acquisition, dossiers de maintenance).
    /// </summary>
    Task OnDocumentPurgingAsync(string documentId) => Task.CompletedTask;

    /// <summary>Les effets d'un C12 exécuté viennent d'être annulés (annulation, modification ou suppression du C12).</summary>
    Task OnC12ExecutionRevertedAsync(string documentId) => Task.CompletedTask;
}

/// <summary>Résultat d'une suppression en cascade prise en charge par le module propriétaire du dossier lié.</summary>
public sealed record LinkedDeletionResult(string Message);

/// <summary>
/// Suppression sécurisée d'un C11 issu d'un ordre de mouvement (Acquisitions) ou d'un C7 issu d'un dossier de
/// réparation (Maintenance) : le module propriétaire supprime son dossier et toutes ses pièces.
/// Renvoie null quand le document n'est rattaché à aucun dossier de ce module.
/// </summary>
public interface ILinkedWorkflowDeleter
{
    Task<LinkedDeletionResult?> TryDeleteAsync(string documentId, string documentType, string reason);
}
