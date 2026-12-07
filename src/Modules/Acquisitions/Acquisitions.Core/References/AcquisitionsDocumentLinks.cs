using GEMI.Modules.Consommables.Contracts;
using GEMI.Modules.Documents.Contracts;
using GEMI.Modules.Documents.Contracts.Extensibility;
using GEMI.Modules.Equipements.Contracts;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;

namespace GEMI.Modules.Acquisitions.Core.References;

/// <summary>Ordre d'acquisition dont le C11 est supprimé définitivement : il perd son lien vers ce C11.</summary>
internal sealed class AcquisitionsDocumentListener(IDbSession db) : IDocumentLifecycleListener
{
    public Task OnDocumentPurgingAsync(string documentId) => db.ExecuteAsync(
        "UPDATE acquisition_orders SET c11_document_id = NULL WHERE c11_document_id = @documentId", new { documentId });
}

/// <summary>
/// Suppression sécurisée d'un C11 issu d'un ordre de mouvement (deleteAcquisitionOrderCascade de lib/cascade-delete.js) :
/// le stock entré par le C11 est retiré, le C11 et le matériel qu'il a créé sont supprimés, puis l'O.M lui-même.
/// </summary>
/// <summary>Résultat d'une suppression d'O.M en cascade.</summary>
internal sealed record OrderDeletion(string ReferenceNumber, string? DocumentNumber, int EquipmentCount, int ConsumableCount);

internal sealed class AcquisitionsLinkedDeleter(
    IDbSession db, ICurrentUser user, IAuditLog audit, IDocumentsApi documents, IEquipementsApi equipment, IConsommablesApi consumables)
    : ILinkedWorkflowDeleter
{
    private sealed class OrderRow
    {
        public string Id { get; set; } = "";
        public string ReferenceNumber { get; set; } = "";
        public string? C11DocumentId { get; set; }
    }

    private sealed class EquipmentRow
    {
        public string Id { get; set; } = "";
        public string InventoryNumber { get; set; } = "";
        public string LogisticState { get; set; } = "";
    }

    public async Task<LinkedDeletionResult?> TryDeleteAsync(string documentId, string documentType, string reason)
    {
        if (documentType != "C11") return null;
        var orderId = await db.ExecuteScalarAsync<string>(
            "SELECT id FROM acquisition_orders WHERE c11_document_id = @documentId AND kind = 'equipment' LIMIT 1", new { documentId });
        if (orderId is null) return null;
        var result = await DeleteOrderAsync(orderId, reason);
        return new LinkedDeletionResult($"C11 {result.DocumentNumber} et O.M lié supprimés en cascade");
    }

    /// <summary>deleteAcquisitionOrderCascade : stock entré retiré, C11 et matériel créé supprimés, puis l'O.M lui-même.</summary>
    public async Task<OrderDeletion> DeleteOrderAsync(string orderId, string? reason)
    {
        var order = await db.QueryFirstOrDefaultAsync<OrderRow>(
            "SELECT id, reference_number, c11_document_id FROM acquisition_orders WHERE id = @orderId AND kind = 'equipment'", new { orderId })
            ?? throw new BusinessRuleException("Ordre de mouvement introuvable", 404);
        var documentId = order.C11DocumentId;
        var c11 = string.IsNullOrEmpty(documentId) ? null : await documents.GetStatusAsync(documentId);

        var created = new List<EquipmentRow>();
        IReadOnlyList<ConsumableQuantity> entries = [];
        if (c11 is not null)
        {
            // Lecture seule : matériel inscrit sur le C11 et non rattaché à l'O.M (créé par cette entrée).
            var documentEquipment = await db.QueryAsync<EquipmentRow>("""
                SELECT DISTINCT e.id, e.inventory_number, e.logistic_state
                FROM accounting_document_lines l
                JOIN equipment e ON e.id = l.equipment_id
                WHERE l.document_id = @documentId
                """, new { documentId });
            var linkedIds = (await db.QueryAsync<string>(
                "SELECT equipment_id FROM acquisition_order_equipment WHERE order_id = @id", new { id = order.Id })).ToHashSet();
            created = documentEquipment.Where(e => !linkedIds.Contains(e.Id)).ToList();
            foreach (var item in created) await AssertNoLaterUseAsync(item, c11.Id);

            entries = await consumables.GetAcquisitionEntriesAsync(c11.Id);
            foreach (var entry in entries)
            {
                var article = await consumables.GetAsync(entry.ConsumableId);
                if (article is not null && article.StockQuantity < entry.Quantity)
                {
                    throw new BusinessRuleException(
                        $"Impossible de supprimer l’O.M : une partie du stock de « {First(article.Designation, article.Code)} » a déjà été utilisée.", 409);
                }
            }
        }

        await consumables.RemoveStockAsync(entries);
        if (c11 is not null) await documents.PurgeAsync(c11.Id);
        await equipment.DeleteEquipmentAsync(created.Select(e => e.Id).ToList());
        await db.ExecuteAsync("DELETE FROM acquisition_order_equipment WHERE order_id = @id", new { id = order.Id });
        await db.ExecuteAsync("DELETE FROM acquisition_order_lines WHERE order_id = @id", new { id = order.Id });
        await db.ExecuteAsync("DELETE FROM acquisition_attachments WHERE order_id = @id", new { id = order.Id });
        await db.ExecuteAsync("DELETE FROM acquisition_orders WHERE id = @id", new { id = order.Id });
        await audit.WriteAsync(user.UserId, "DELETE_MOVEMENT_ORDER_CASCADE", "AcquisitionOrder", order.Id, new
        {
            reference_number = order.ReferenceNumber,
            c11_number = c11?.Number,
            removed_equipment = created.Select(e => e.InventoryNumber).ToList(),
            restored_consumables = entries.Select(e => new { consumable_id = e.ConsumableId, quantity = e.Quantity }).ToList(),
            reason = string.IsNullOrWhiteSpace(reason) ? null : reason.Trim(),
        });
        return new OrderDeletion(order.ReferenceNumber, c11?.Number, created.Count, entries.Count);
    }

    private async Task AssertNoLaterUseAsync(EquipmentRow item, string ignoredDocumentId)
    {
        var laterDocument = await db.QueryFirstOrDefaultAsync<string>("""
            SELECT number FROM (
              SELECT d.number FROM accounting_document_lines l
              JOIN accounting_documents d ON d.id = l.document_id
              WHERE l.equipment_id = @id AND l.document_id <> @ignored AND d.status <> 'Cancelled'
              UNION ALL
              SELECT d.number FROM accounting_movements m
              JOIN accounting_documents d ON d.id = m.document_id
              WHERE m.equipment_id = @id AND m.document_id <> @ignored AND d.status <> 'Cancelled'
            ) used LIMIT 1
            """, new { id = item.Id, ignored = ignoredDocumentId });
        var deposit = await db.QueryFirstOrDefaultAsync<string>(
            "SELECT deposit_number FROM maintenance_cases WHERE equipment_id = @id LIMIT 1", new { id = item.Id });
        var assigned = await db.ExecuteScalarAsync<int?>(
            "SELECT 1 FROM equipment_assignments WHERE equipment_id = @id AND effective_to IS NULL LIMIT 1", new { id = item.Id });
        if (laterDocument is not null || deposit is not null || assigned is not null || item.LogisticState != "InStock")
        {
            var reference = laterDocument ?? (deposit is not null ? $"bon de dépôt {deposit}" : "un mouvement ultérieur");
            throw new BusinessRuleException(
                $"Impossible de supprimer l’O.M : le matériel {item.InventoryNumber} est déjà utilisé par {reference}. Supprimez d’abord le mouvement le plus récent.", 409);
        }
    }

    private static string? First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v));
}
