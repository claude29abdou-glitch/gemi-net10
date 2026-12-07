using GEMI.Modules.Documents.Contracts.Extensibility;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Equipements.Core.References;

/// <summary>Affectations et composants qui pointent vers un document supprimé (purgeAccountingDocument).</summary>
internal sealed class EquipementsDocumentListener(IDbSession db) : IDocumentLifecycleListener
{
    public async Task OnDocumentPurgingAsync(string documentId)
    {
        await db.ExecuteAsync(
            "UPDATE equipment_assignments SET document_id = NULL WHERE document_id = @documentId", new { documentId });
        await db.ExecuteAsync(
            "UPDATE equipment_components SET c12_document_id = NULL WHERE c12_document_id = @documentId", new { documentId });
    }
}
