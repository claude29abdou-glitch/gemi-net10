using System.Text.Json.Nodes;
using GEMI.Modules.Equipements.Contracts;
using GEMI.Modules.Equipements.Core.Features.Registry;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Json;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Equipements.Core.Api;

/// <summary>
/// Opérations du module Equipements appelées par les autres modules : exécution et annulation des C12 émis
/// depuis la page Documents (lib/c12-execution.js), suppressions en cascade (lib/cascade-delete.js).
/// </summary>
internal sealed partial class EquipementsApi(IDbSession db) : IEquipementsApi
{
    // États que peut avoir un matériel réintégré au magasin (RETURN_TECHNICAL_STATES).
    private static readonly string[] ReturnTechnicalStates = ["Functional", "OutOfService", "NotRepairable", "ProposedForReform"];

    private sealed class AssignmentRow
    {
        public string Id { get; set; } = "";
        public string? PersonnelId { get; set; }
    }

    public async Task<IReadOnlyList<C12CandidateEquipment>> GetC12CandidatesAsync()
    {
        var result = await new GetEquipmentListHandler(db).HandleAsync(new GetEquipmentListQuery(new EquipmentFilter()));
        return result.Items.Select(Map).ToList();
    }

    public async Task<C12CandidateEquipment?> GetC12CandidateAsync(string equipmentId)
    {
        if (string.IsNullOrWhiteSpace(equipmentId)) return null;
        var result = await new GetEquipmentListHandler(db).HandleAsync(new GetEquipmentListQuery(new EquipmentFilter(Id: equipmentId)));
        var item = result.Items.FirstOrDefault(i => i.Id == equipmentId);
        return item is null ? null : Map(item);
    }

    private static C12CandidateEquipment Map(EquipmentListItem eq)
    {
        var all = eq.AllComponents;
        var active = eq.Components;
        var detached = all.Where(c => c.IsDetached).ToList();
        return new C12CandidateEquipment
        {
            Id = eq.Id,
            InventoryNumber = eq.InventoryNumber,
            Designation = eq.Designation,
            CategoryId = eq.CategoryId,
            CategoryName = eq.CategoryName,
            CategoryNameFr = eq.CategoryNameFr,
            CategoryNameAr = eq.CategoryNameAr,
            CategoryCode = eq.CategoryCode,
            Brand = eq.Brand,
            Model = eq.Model,
            SerialNumber = eq.SerialNumber,
            AccountingUnitId = eq.AccountingUnitId,
            CustodianUnitId = eq.CustodianUnitId,
            LocationId = eq.LocationId,
            LogisticState = eq.LogisticState,
            TechnicalState = eq.TechnicalState,
            ParentLotNumber = eq.ParentLotNumber,
            CurrentAssignmentPersonnelId = eq.CurrentAssignmentPersonnelId,
            AccountingUnitName = eq.AccountingUnitName,
            AccountingUnitNameFr = eq.AccountingUnitNameFr,
            CustodianUnitName = eq.CustodianUnitName,
            CustodianUnitNameFr = eq.CustodianUnitNameFr,
            LocationName = eq.LocationName,
            LocationNameFr = eq.LocationNameFr,
            Components = active.Select(c => new C12CandidateComponent
            {
                Id = c.Id,
                ComponentType = c.ComponentType,
                Designation = c.Designation ?? "",
                Brand = c.Brand,
                Model = c.Model,
                SerialNumber = c.SerialNumber,
                InventoryNumber = c.InventoryNumber,
                Notes = c.Notes,
                SortOrder = c.SortOrder ?? 0,
                ParentLotNumber = c.ParentLotNumber,
                Quantity = c.Quantity ?? 1,
            }).ToList(),
            LotTotalCount = all.Count > 0 ? all.Count : active.Count + detached.Count,
            LotActiveCount = all.Count > 0 ? all.Count(c => c.IsInLot) : active.Count,
            DetachedDesignations = detached.Select(c => First(c.Designation, c.ComponentType)).OfType<string>().ToList(),
        };
    }

    public Task<string?> GetInventoryNumberAsync(string equipmentId) =>
        db.QueryFirstOrDefaultAsync<string>("SELECT inventory_number FROM equipment WHERE id = @equipmentId", new { equipmentId });

    public async Task DetachComponentsForC12Async(string equipmentId, IReadOnlyCollection<string> componentIds, string lotNumber, string documentReference)
    {
        foreach (var id in componentIds)
        {
            await db.ExecuteAsync("""
                UPDATE equipment_components
                SET is_active = 0, status = 'Detached', detached_at = CURRENT_TIMESTAMP,
                    parent_lot_number = COALESCE(parent_lot_number, @lotNumber),
                    original_equipment_id = COALESCE(original_equipment_id, @equipmentId),
                    source_notes = CONCAT(COALESCE(notes, ''), ' | مقتطع من الحزمة عند التوزيع بسند C12 رقم ', @documentReference),
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = @id
                """, new { id, lotNumber, equipmentId, documentReference });
        }
    }

    public Task UpdateComponentForC12Async(C12ComponentUpdate u) => db.ExecuteAsync("""
        UPDATE equipment_components
        SET designation = @Designation, serial_number = @SerialNumber, brand = @Brand, model = @Model,
            inventory_number = @InventoryNumber, updated_at = CURRENT_TIMESTAMP
        WHERE id = @ComponentId
        """, u);

    private Task<AssignmentRow?> ActiveAssignmentAsync(string equipmentId) => db.QueryFirstOrDefaultAsync<AssignmentRow>("""
        SELECT id, personnel_id FROM equipment_assignments
        WHERE equipment_id = @equipmentId AND effective_to IS NULL
        ORDER BY created_at DESC LIMIT 1
        """, new { equipmentId });

    private static IEnumerable<C12ExecutionItem> UniqueEquipment(C12ExecutionRequest r) =>
        r.Equipment.GroupBy(e => e.EquipmentId).Select(g => g.First());

    public async Task ValidateC12Async(C12ExecutionRequest r)
    {
        foreach (var item in UniqueEquipment(r))
        {
            var exists = await db.ExecuteScalarAsync<int?>("SELECT 1 FROM equipment WHERE id = @id", new { id = item.EquipmentId });
            if (exists is null) continue; // ligne d'un matériel supprimé : ignorée comme par la jointure de l'ancienne version
            var active = await ActiveAssignmentAsync(item.EquipmentId);
            if (r.MovementKind == "distribution" && active is not null)
            {
                throw new BusinessRuleException($"L'équipement {item.RegistrationNumber} est déjà affecté", 409);
            }
            if (r.MovementKind == "restitution" && (active is null || active.PersonnelId != r.PersonnelId))
            {
                throw new BusinessRuleException($"L'équipement {item.RegistrationNumber} n'est plus détenu par la personne sélectionnée", 409);
            }
            if (r.MovementKind == "reassignment" && (active is null || active.PersonnelId != r.SourcePersonnelId))
            {
                throw new BusinessRuleException($"L'équipement {item.RegistrationNumber} n'est plus détenu par le détenteur source", 409);
            }
        }
    }

    public async Task<IReadOnlyList<C12EquipmentMovement>> ExecuteC12Async(C12ExecutionRequest r)
    {
        await ValidateC12Async(r);
        var movements = new List<C12EquipmentMovement>();
        foreach (var item in UniqueEquipment(r))
        {
            var before = await RowAsync("SELECT * FROM equipment WHERE id = @id", item.EquipmentId);
            if (before is null) continue;
            var current = await RowAsync("""
                SELECT * FROM equipment_assignments
                WHERE equipment_id = @id AND effective_to IS NULL ORDER BY created_at DESC LIMIT 1
                """, item.EquipmentId);
            if (current is not null)
            {
                await db.ExecuteAsync("""
                    UPDATE equipment_assignments SET effective_to = @executedAt
                    WHERE equipment_id = @id AND effective_to IS NULL
                    """, new { id = item.EquipmentId, executedAt = r.ExecutedAt });
            }

            var snapshot = new JsonObject
            {
                ["document_number"] = r.DocumentNumber,
                ["movement_kind"] = r.MovementKind,
                ["equipment"] = new JsonObject
                {
                    ["id"] = item.EquipmentId,
                    ["inventory_number"] = item.RegistrationNumber ?? "",
                    ["designation"] = item.Nomenclature ?? "",
                },
                ["personnel"] = ParseOrNull(r.PersonnelSnapshotJson),
                ["target_unit"] = ParseOrNull(r.TargetUnitSnapshotJson),
            };

            if (r.MovementKind is "distribution" or "reassignment")
            {
                await InsertAssignmentAsync(item.EquipmentId, r, r.MovementKind == "reassignment" ? "REASSIGNMENT" : "ASSIGNMENT", null, snapshot);
                await db.ExecuteAsync("""
                    UPDATE equipment SET custodian_unit_id = @unitId, logistic_state = 'InService', updated_at = CURRENT_TIMESTAMP
                    WHERE id = @id
                    """, new { id = item.EquipmentId, unitId = r.TargetUnitId });
            }
            else
            {
                await InsertAssignmentAsync(item.EquipmentId, r, "RESTITUTION", r.ExecutedAt, snapshot);
                var resulting = ReturnTechnicalStates.Contains(item.ResultingTechnicalState) ? item.ResultingTechnicalState : "Functional";
                await db.ExecuteAsync("""
                    UPDATE equipment
                    SET custodian_unit_id = @unitId, logistic_state = 'InStock', technical_state = @state, updated_at = CURRENT_TIMESTAMP
                    WHERE id = @id
                    """, new { id = item.EquipmentId, unitId = r.TargetUnitId, state = resulting });
            }

            var after = await RowAsync("SELECT * FROM equipment WHERE id = @id", item.EquipmentId);
            var beforeState = new JsonObject { ["equipment"] = before, ["assignment"] = current };
            var afterState = new JsonObject
            {
                ["equipment"] = after,
                ["personnel_id"] = r.MovementKind == "restitution" ? null : r.PersonnelId,
                ["source_personnel_id"] = r.MovementKind == "reassignment" ? r.SourcePersonnelId : null,
            };
            movements.Add(new C12EquipmentMovement(item.EquipmentId, JsonText.Write(beforeState), JsonText.Write(afterState)));
        }

        foreach (var componentId in r.ComponentIds.Distinct())
        {
            await db.ExecuteAsync("""
                UPDATE equipment_components
                SET status = 'Distributed', c12_document_id = @documentId, updated_at = CURRENT_TIMESTAMP
                WHERE id = @componentId
                """, new { componentId, documentId = r.DocumentId });
        }
        return movements;
    }

    private Task InsertAssignmentAsync(string equipmentId, C12ExecutionRequest r, string type, string? effectiveTo, JsonObject snapshot) =>
        db.ExecuteAsync("""
            INSERT INTO equipment_assignments (
              id, equipment_id, personnel_id, organizational_unit_id, document_id, assignment_type, effective_from, effective_to, snapshot_json)
            VALUES (@id, @equipmentId, @personnelId, @unitId, @documentId, @type, @executedAt, @effectiveTo, @snapshot)
            """, new
        {
            id = $"assign-{Guid.NewGuid()}",
            equipmentId,
            personnelId = r.PersonnelId,
            unitId = r.TargetUnitId,
            documentId = r.DocumentId,
            type,
            executedAt = r.ExecutedAt,
            effectiveTo,
            snapshot = JsonText.Write(snapshot),
        });

    public async Task ReverseC12Async(C12ReversalRequest r)
    {
        foreach (var item in r.Equipment)
        {
            await db.ExecuteAsync(
                "DELETE FROM equipment_assignments WHERE equipment_id = @id AND document_id = @documentId",
                new { id = item.EquipmentId, documentId = r.DocumentId });

            var before = ParseOrNull(item.BeforeStateJson) as JsonObject;
            if (before?["equipment"] is JsonObject previous)
            {
                var closedId = (before["assignment"] as JsonObject)?["id"]?.ToString();
                if (!string.IsNullOrEmpty(closedId) && await ActiveAssignmentAsync(item.EquipmentId) is null)
                {
                    await db.ExecuteAsync("UPDATE equipment_assignments SET effective_to = NULL WHERE id = @closedId", new { closedId });
                }
                await db.ExecuteAsync("""
                    UPDATE equipment
                    SET custodian_unit_id = COALESCE(@custodian, custodian_unit_id), logistic_state = COALESCE(@logistic, logistic_state),
                        technical_state = COALESCE(@technical, technical_state), location_id = COALESCE(@location, location_id),
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = @id
                    """, new
                {
                    id = item.EquipmentId,
                    custodian = Text(previous, "custodian_unit_id"),
                    logistic = Text(previous, "logistic_state"),
                    technical = Text(previous, "technical_state"),
                    location = Text(previous, "location_id"),
                });
                continue;
            }

            // Aucun état enregistré (documents exécutés par d'anciennes versions) : restauration au mieux.
            if (r.MovementKind == "distribution")
            {
                await db.ExecuteAsync("""
                    UPDATE equipment SET logistic_state = 'InStock', custodian_unit_id = COALESCE(@source, custodian_unit_id),
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = @id
                    """, new { id = item.EquipmentId, source = r.SourceUnitId });
            }
            else if (await ActiveAssignmentAsync(item.EquipmentId) is null)
            {
                var previousAssignment = await db.QueryFirstOrDefaultAsync<(string Id, string? OrganizationalUnitId)>("""
                    SELECT id, organizational_unit_id FROM equipment_assignments
                    WHERE equipment_id = @id AND assignment_type <> 'RESTITUTION' AND effective_to IS NOT NULL
                    ORDER BY effective_from DESC LIMIT 1
                    """, new { id = item.EquipmentId });
                if (!string.IsNullOrEmpty(previousAssignment.Id))
                {
                    await db.ExecuteAsync("UPDATE equipment_assignments SET effective_to = NULL WHERE id = @aid", new { aid = previousAssignment.Id });
                    await db.ExecuteAsync("""
                        UPDATE equipment SET logistic_state = 'InService',
                            custodian_unit_id = COALESCE(@unitId, custodian_unit_id), updated_at = CURRENT_TIMESTAMP
                        WHERE id = @id
                        """, new { id = item.EquipmentId, unitId = previousAssignment.OrganizationalUnitId });
                }
            }
        }
    }

    public async Task RevertC12ComponentsAsync(string documentId, string documentNumber)
    {
        await db.ExecuteAsync("""
            UPDATE equipment_components SET status = 'InStock', c12_document_id = NULL, updated_at = CURRENT_TIMESTAMP
            WHERE c12_document_id = @documentId
            """, new { documentId });
        await db.ExecuteAsync("""
            UPDATE equipment_components
            SET is_active = 1, status = 'InStock', detached_at = NULL, updated_at = CURRENT_TIMESTAMP
            WHERE source_notes LIKE CONCAT('%بسند C12 رقم ', @documentNumber)
            """, new { documentNumber });
    }

    public async Task RevertDocumentEquipmentAsync(string documentId, IReadOnlyCollection<string> equipmentIds, string logisticState, string? sourceUnitId)
    {
        foreach (var id in equipmentIds.Distinct())
        {
            await db.ExecuteAsync("""
                UPDATE equipment_assignments SET effective_to = CURRENT_TIMESTAMP
                WHERE equipment_id = @id AND document_id = @documentId
                """, new { id, documentId });
            await db.ExecuteAsync("""
                UPDATE equipment
                SET logistic_state = @logisticState, custodian_unit_id = COALESCE(@sourceUnitId, custodian_unit_id), updated_at = CURRENT_TIMESTAMP
                WHERE id = @id
                """, new { id, logisticState, sourceUnitId });
        }
    }

    public async Task DeleteEquipmentAsync(IReadOnlyCollection<string> equipmentIds)
    {
        var ids = equipmentIds.Distinct().ToArray();
        if (ids.Length == 0) return;
        // Un composant transféré depuis ce matériel garde sa place dans son lot actuel.
        await db.ExecuteAsync("""
            UPDATE equipment_components SET original_equipment_id = NULL
            WHERE original_equipment_id IN @ids AND equipment_id NOT IN @ids
            """, new { ids });
        await db.ExecuteAsync("DELETE FROM equipment WHERE id IN @ids", new { ids });
    }

    public Task RestoreAfterMaintenanceAsync(MaintenanceRestore r) => db.ExecuteAsync("""
        UPDATE equipment
        SET technical_state = COALESCE(@TechnicalState, technical_state),
            logistic_state = COALESCE(@LogisticState, logistic_state),
            location_id = COALESCE(@LocationId, location_id),
            custodian_unit_id = CASE WHEN @LogisticState = 'InService' THEN COALESCE(@HolderUnitId, custodian_unit_id) ELSE custodian_unit_id END,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = @EquipmentId
        """, r);

    public Task<MaintenanceEquipmentDto?> GetMaintenanceEquipmentAsync(string idOrInventoryNumber) =>
        db.QueryFirstOrDefaultAsync<MaintenanceEquipmentDto>("""
            SELECT e.id, e.inventory_number, e.designation, e.serial_number, e.brand, e.model, e.technical_state, e.logistic_state,
                   e.location_id, e.custodian_unit_id, e.accounting_unit_id, e.category_id, c.code AS category_code
            FROM equipment e
            LEFT JOIN equipment_categories c ON c.id = e.category_id
            WHERE e.id = @id OR e.inventory_number = @id
            """, new { id = (idOrInventoryNumber ?? "").Trim() });

    public Task<MaintenanceEquipmentDto?> FindByInventoryNumberAsync(string inventoryNumber) =>
        db.QueryFirstOrDefaultAsync<MaintenanceEquipmentDto>("""
            SELECT e.id, e.inventory_number, e.designation, e.serial_number, e.brand, e.model, e.technical_state, e.logistic_state,
                   e.location_id, e.custodian_unit_id, e.accounting_unit_id, e.category_id, c.code AS category_code
            FROM equipment e
            LEFT JOIN equipment_categories c ON c.id = e.category_id
            WHERE UPPER(TRIM(e.inventory_number)) = @inventory
            """, new { inventory = (inventoryNumber ?? "").Trim().ToUpperInvariant() });

    public Task<EquipmentHolderDto?> GetActiveHolderAsync(string equipmentId) =>
        db.QueryFirstOrDefaultAsync<EquipmentHolderDto>("""
            SELECT ea.id, ea.personnel_id, ea.organizational_unit_id, ea.document_id,
              p.full_name_ar, p.last_name, p.first_name, p.matricule,
              r.label_ar AS rank_label_ar, r.label_fr AS rank_label_fr,
              po.label_fr AS position_label_fr, po.label_ar AS position_label_ar,
              jp.label_fr AS job_post_label_fr, jp.label_ar AS job_post_label_ar,
              u.name AS unit_name, u.name_fr AS unit_name_fr, u.name_ar AS unit_name_ar
            FROM equipment_assignments ea
            LEFT JOIN personnel p ON p.id = ea.personnel_id
            LEFT JOIN ranks r ON r.id = p.rank_id
            LEFT JOIN positions po ON po.id = p.position_id
            LEFT JOIN job_posts jp ON jp.id = p.job_post_id
            LEFT JOIN organizational_units u ON u.id = ea.organizational_unit_id
            WHERE ea.equipment_id = @equipmentId AND ea.effective_to IS NULL
            ORDER BY ea.created_at DESC LIMIT 1
            """, new { equipmentId });

    public Task SetMaintenanceStateAsync(MaintenanceStateChange c) => db.ExecuteAsync("""
        UPDATE equipment
        SET technical_state = @TechnicalState, logistic_state = @LogisticState, location_id = COALESCE(@LocationId, location_id),
            updated_at = CURRENT_TIMESTAMP
        WHERE id = @EquipmentId
        """, c);

    /// <summary>Ligne complète en JSON (JSON.stringify(row) de l'ancienne version).</summary>
    private async Task<JsonNode?> RowAsync(string sql, string id)
    {
        var row = await db.QueryFirstOrDefaultAsync<dynamic>(sql, new { id });
        if (row is null) return null;
        var dictionary = new Dictionary<string, object?>((IDictionary<string, object?>)row);
        return JsonNode.Parse(JsonText.Serialize(dictionary));
    }

    private static JsonNode? ParseOrNull(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return null;
        try
        {
            return JsonNode.Parse(json);
        }
        catch (System.Text.Json.JsonException)
        {
            return null;
        }
    }

    private static string? Text(JsonObject node, string key) =>
        node[key] is JsonValue value && value.TryGetValue<string>(out var text) && text.Length > 0 ? text : null;

    private static string? First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v));
}
