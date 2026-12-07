using GEMI.Modules.Documents.Contracts;
using GEMI.Modules.Documents.Contracts.Extensibility;
using GEMI.Modules.Equipements.Contracts;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;

namespace GEMI.Modules.Maintenance.Core.References;

/// <summary>Dossiers de maintenance qui pointent vers un C7 ou un C12 de réintégration.</summary>
internal sealed class MaintenanceDocumentListener(IDbSession db) : IDocumentLifecycleListener
{
    public async Task OnDocumentPurgingAsync(string documentId)
    {
        await db.ExecuteAsync(
            "UPDATE maintenance_interventions SET document_id = NULL WHERE document_id = @documentId", new { documentId });
        await db.ExecuteAsync(
            "UPDATE maintenance_cases SET c7_document_id = NULL WHERE c7_document_id = @documentId", new { documentId });
        await db.ExecuteAsync(
            "UPDATE maintenance_cases SET reintegration_document_id = NULL WHERE reintegration_document_id = @documentId", new { documentId });
    }

    /// <summary>
    /// Une réintégration générée par le dossier de maintenance (matériel irréparable) est annulée :
    /// le dossier revient en « réparation externe ».
    /// </summary>
    public Task OnC12ExecutionRevertedAsync(string documentId) => db.ExecuteAsync("""
        UPDATE maintenance_cases
        SET status = 'External', reintegration_document_id = NULL, closed_at = NULL, updated_at = CURRENT_TIMESTAMP
        WHERE reintegration_document_id = @documentId
        """, new { documentId });
}

/// <summary>Pièces supprimées avec un dossier de maintenance.</summary>
public sealed record MaintenanceCaseDeletion(string DepositNumber, string? C7Number, string? ReintegrationNumber, string InventoryNumber);

/// <summary>
/// Suppression d'un dossier de maintenance et de toutes ses pièces (deleteMaintenanceCaseCascade de lib/cascade-delete.js) :
/// réintégration annulée, C7 et réintégration supprimés, matériel remis dans son état d'avant le dépôt.
/// </summary>
internal sealed class MaintenanceCaseCascade(
    IDbSession db, ICurrentUser user, IAuditLog audit, IDocumentsApi documents, IEquipementsApi equipment)
{
    private sealed class CaseRow
    {
        public string Id { get; set; } = "";
        public string EquipmentId { get; set; } = "";
        public string DepositNumber { get; set; } = "";
        public string DepositedAt { get; set; } = "";
        public string? HolderUnitId { get; set; }
        public string? PreviousLogisticState { get; set; }
        public string? PreviousTechnicalState { get; set; }
        public string? PreviousLocationId { get; set; }
        public string? C7DocumentId { get; set; }
        public string? ReintegrationDocumentId { get; set; }
        public DateTime CreatedAt { get; set; }
    }

    private const string Select = """
        SELECT id, equipment_id, deposit_number, deposited_at, holder_unit_id, previous_logistic_state,
               previous_technical_state, previous_location_id, c7_document_id, reintegration_document_id, created_at
        FROM maintenance_cases
        """;

    public Task<string?> FindCaseByC7Async(string documentId) =>
        db.QueryFirstOrDefaultAsync<string>("SELECT id FROM maintenance_cases WHERE c7_document_id = @documentId LIMIT 1", new { documentId });

    public async Task<MaintenanceCaseDeletion> DeleteAsync(string caseId, string? reason)
    {
        var caseRow = await db.QueryFirstOrDefaultAsync<CaseRow>($"{Select} WHERE id = @caseId", new { caseId = (caseId ?? "").Trim() })
            ?? throw new NotFoundException("Dossier de maintenance introuvable");
        var inventoryNumber = await equipment.GetInventoryNumberAsync(caseRow.EquipmentId)
            ?? throw new NotFoundException("Équipement du dossier introuvable");

        var newerCase = await db.QueryFirstOrDefaultAsync<string>("""
            SELECT deposit_number FROM maintenance_cases
            WHERE equipment_id = @equipmentId AND created_at > @createdAt ORDER BY created_at LIMIT 1
            """, new { equipmentId = caseRow.EquipmentId, createdAt = caseRow.CreatedAt });
        if (newerCase is not null)
        {
            throw new BusinessRuleException($"Supprimez d’abord le dossier de maintenance plus récent (bon de dépôt {newerCase}).", 409);
        }

        var ignored = new[] { caseRow.C7DocumentId, caseRow.ReintegrationDocumentId }.Where(id => !string.IsNullOrEmpty(id)).ToArray();
        var laterMovement = await db.QueryFirstOrDefaultAsync<string>($"""
            SELECT d.number FROM accounting_movements m
            JOIN accounting_documents d ON d.id = m.document_id
            WHERE m.equipment_id = @equipmentId {(ignored.Length > 0 ? "AND m.document_id NOT IN @ignored" : "")}
              AND m.occurred_at > @createdAt AND d.status <> 'Cancelled'
            ORDER BY m.occurred_at LIMIT 1
            """, new { equipmentId = caseRow.EquipmentId, ignored, createdAt = caseRow.CreatedAt });
        if (laterMovement is not null)
        {
            throw new BusinessRuleException($"Supprimez d’abord le mouvement ultérieur {laterMovement}.", 409);
        }

        var c7 = caseRow.C7DocumentId is null ? null : await documents.GetStatusAsync(caseRow.C7DocumentId);
        var reintegration = caseRow.ReintegrationDocumentId is null ? null : await documents.GetStatusAsync(caseRow.ReintegrationDocumentId);

        if (reintegration?.Status == "Executed") await documents.RevertC12EquipmentAsync(reintegration.Id);
        if (reintegration is not null) await documents.PurgeAsync(reintegration.Id);
        if (c7 is not null) await documents.PurgeAsync(c7.Id);

        await db.ExecuteAsync("""
            DELETE FROM maintenance_interventions
            WHERE equipment_id = @equipmentId AND started_at = @depositedAt
              AND (document_id IS NULL OR document_id = @c7Id)
            """, new { equipmentId = caseRow.EquipmentId, depositedAt = caseRow.DepositedAt, c7Id = caseRow.C7DocumentId ?? "" });
        await equipment.RestoreAfterMaintenanceAsync(new MaintenanceRestore(
            caseRow.EquipmentId,
            First(caseRow.PreviousTechnicalState) ?? "Functional",
            First(caseRow.PreviousLogisticState) ?? "InStock",
            First(caseRow.PreviousLocationId),
            First(caseRow.HolderUnitId)));
        await db.ExecuteAsync("DELETE FROM maintenance_cases WHERE id = @id", new { id = caseRow.Id });
        await audit.WriteAsync(user.UserId, "DELETE_MAINTENANCE_CASE_CASCADE", "MaintenanceCase", caseRow.Id, new
        {
            deposit_number = caseRow.DepositNumber,
            c7_number = c7?.Number,
            reintegration_number = reintegration?.Number,
            equipment = inventoryNumber,
            restored_state = new
            {
                technical = caseRow.PreviousTechnicalState,
                logistic = caseRow.PreviousLogisticState,
                location_id = caseRow.PreviousLocationId,
            },
            reason = string.IsNullOrWhiteSpace(reason) ? null : reason.Trim(),
        });
        return new MaintenanceCaseDeletion(caseRow.DepositNumber, c7?.Number, reintegration?.Number, inventoryNumber);
    }

    private static string? First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v));
}

/// <summary>Suppression sécurisée d'un C7 issu d'un dossier de réparation : tout le dossier est supprimé en cascade.</summary>
internal sealed class MaintenanceLinkedDeleter(MaintenanceCaseCascade cascade) : ILinkedWorkflowDeleter
{
    public async Task<LinkedDeletionResult?> TryDeleteAsync(string documentId, string documentType, string reason)
    {
        if (documentType != "C7") return null;
        var caseId = await cascade.FindCaseByC7Async(documentId);
        if (caseId is null) return null;
        var result = await cascade.DeleteAsync(caseId, reason);
        return new LinkedDeletionResult($"C7 {result.C7Number} et dossier de réparation lié supprimés en cascade");
    }
}
