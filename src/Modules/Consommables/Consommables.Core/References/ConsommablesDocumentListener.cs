using GEMI.Modules.Documents.Contracts.Extensibility;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Consommables.Core.References;

/// <summary>Mouvements de consommables d'un document supprimé (purgeAccountingDocument).</summary>
internal sealed class ConsommablesDocumentListener(IDbSession db) : IDocumentLifecycleListener
{
    public Task OnDocumentPurgingAsync(string documentId) =>
        db.ExecuteAsync("DELETE FROM consumable_movements WHERE document_id = @documentId", new { documentId });
}
