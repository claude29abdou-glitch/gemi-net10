using GEMI.Modules.Organisation.Contracts.Extensibility;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Equipements.Core.References;

/// <summary>Ce que le module Equipements sait des structures, catégories, emplacements et personnes d'Organisation.</summary>
internal sealed class EquipementsOrganisationProvider(IDbSession db) : IOrganisationReferenceProvider, IEquipmentManagementTransfer
{
    private async Task<IReadOnlyDictionary<string, int>> CountByAsync(string sql)
    {
        var rows = await db.QueryAsync<(string Key, int Count)>(sql);
        return rows.Where(r => r.Key is not null).ToDictionary(r => r.Key, r => r.Count);
    }

    public Task<IReadOnlyDictionary<string, int>> CountEquipmentByCustodianUnitAsync() =>
        CountByAsync("SELECT custodian_unit_id, COUNT(*) FROM equipment WHERE custodian_unit_id IS NOT NULL GROUP BY custodian_unit_id");

    public Task<IReadOnlyDictionary<string, int>> CountEquipmentByCategoryAsync() =>
        CountByAsync("SELECT category_id, COUNT(*) FROM equipment WHERE category_id IS NOT NULL GROUP BY category_id");

    public Task<IReadOnlyDictionary<string, int>> CountActiveAssignmentsByPersonAsync() =>
        CountByAsync("""
            SELECT personnel_id, COUNT(*) FROM equipment_assignments
            WHERE personnel_id IS NOT NULL AND effective_to IS NULL GROUP BY personnel_id
            """);

    public Task<int> CountUnitReferencesAsync(string unitId) =>
        db.QuerySingleAsync<int>("SELECT COUNT(*) FROM equipment WHERE custodian_unit_id = @unitId OR accounting_unit_id = @unitId", new { unitId });

    public Task<int> CountEquipmentInLocationsAsync(IReadOnlyCollection<string> locationIds) =>
        locationIds.Count == 0
            ? Task.FromResult(0)
            : db.QuerySingleAsync<int>("SELECT COUNT(*) FROM equipment WHERE location_id IN @locationIds", new { locationIds });

    public Task<IReadOnlyList<PersonEquipmentDto>> GetAssignedEquipmentAsync(string personId) =>
        db.QueryAsync<PersonEquipmentDto>("""
            SELECT e.id, e.inventory_number, e.designation, e.brand, e.model, e.serial_number, e.logistic_state,
                   ea.effective_from, ea.document_id, NULL AS document_number
            FROM equipment_assignments ea
            JOIN equipment e ON e.id = ea.equipment_id
            WHERE ea.personnel_id = @personId AND ea.effective_to IS NULL
            ORDER BY ea.effective_from DESC, e.inventory_number
            """, new { personId });

    public Task<IReadOnlyList<PersonEquipmentHistoryDto>> GetEquipmentHistoryAsync(string personId) =>
        db.QueryAsync<PersonEquipmentHistoryDto>("""
            SELECT ea.id, e.inventory_number, e.designation, ea.assignment_type, ea.effective_from, ea.effective_to,
                   ea.document_id, NULL AS document_number
            FROM equipment_assignments ea
            JOIN equipment e ON e.id = ea.equipment_id
            WHERE ea.personnel_id = @personId
            ORDER BY ea.effective_from DESC, ea.created_at DESC
            """, new { personId });

    public Task ClosePersonAssignmentsAsync(string personId) =>
        db.ExecuteAsync("""
            UPDATE equipment_assignments SET effective_to = COALESCE(effective_to, @today)
            WHERE personnel_id = @personId AND effective_to IS NULL
            """, new { personId, today = DateTime.UtcNow.ToString("yyyy-MM-dd") });

    // ---- Transfert de la responsabilité (ex-lib/management-transfer.js) ----

    private sealed record Managed(string Id, string AccountingUnitId, string? CustodianUnitId, bool HasActiveAssignment);

    private async Task<IReadOnlyList<Managed>> ManagedAsync(IReadOnlyCollection<string> locationIds) =>
        locationIds.Count == 0
            ? []
            : await db.QueryAsync<Managed>("""
                SELECT e.id, e.accounting_unit_id, e.custodian_unit_id,
                  CASE WHEN EXISTS (SELECT 1 FROM equipment_assignments a WHERE a.equipment_id = e.id AND a.effective_to IS NULL)
                       THEN 1 ELSE 0 END AS has_active_assignment
                FROM equipment e
                WHERE e.location_id IN @locationIds AND e.accounting_unit_id IS NOT NULL
                """, new { locationIds });

    public async Task<int> CountManagedEquipmentAsync(IReadOnlyCollection<string> locationIds) => (await ManagedAsync(locationIds)).Count;

    public async Task TransferAsync(ManagementTransfer transfer)
    {
        foreach (var item in await ManagedAsync(transfer.LocationIds))
        {
            if (item.AccountingUnitId == transfer.NewUnitId && (item.CustodianUnitId != transfer.OldUnitId || item.HasActiveAssignment)) continue;
            await db.ExecuteAsync("""
                INSERT INTO equipment_management_history
                  (id, equipment_id, old_unit_id, new_unit_id, old_unit_name, new_unit_name, warehouse_id, actor_user_id)
                VALUES (@historyId, @Id, @AccountingUnitId, @NewUnitId, @oldName, @NewUnitName, @WarehouseId, @ActorUserId)
                """, new
            {
                historyId = $"management-{Guid.NewGuid():D}", item.Id, item.AccountingUnitId, transfer.NewUnitId,
                oldName = transfer.UnitNames.GetValueOrDefault(item.AccountingUnitId, ""), transfer.NewUnitName,
                transfer.WarehouseId, transfer.ActorUserId,
            });
            await db.ExecuteAsync("""
                UPDATE equipment
                SET accounting_unit_id = @NewUnitId,
                  custodian_unit_id = CASE WHEN custodian_unit_id = @OldUnitId AND @HasActiveAssignment = 0 THEN @NewUnitId ELSE custodian_unit_id END,
                  updated_at = CURRENT_TIMESTAMP
                WHERE id = @Id
                """, new { transfer.NewUnitId, transfer.OldUnitId, item.HasActiveAssignment, item.Id });
        }
    }
}
