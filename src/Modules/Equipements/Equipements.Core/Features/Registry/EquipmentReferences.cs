using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Catalog;
using GEMI.SharedKernel.Import;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Equipements.Core.Features.Registry;

public sealed record UnitOption(string Id, string Code, string Name, string? NameFr, string? NameAr, bool IsAccountingEntity, string? ParentId, bool IsActive) : IImportMatchable;

public sealed record LocationOption(string Id, string? Code, string Name, string? NameFr, string? NameAr, string? WarehouseId,
    string? WarehouseName, string? WarehouseNameAr, string? WarehouseNameFr) : IImportMatchable;

/// <summary>Référentiels du registre (catégories, structures, emplacements), ex-GET /api/settings utilisé par la page.</summary>
public sealed record EquipmentReferences(
    IReadOnlyList<CategoryRef> Categories,
    IReadOnlyList<UnitOption> Units,
    IReadOnlyList<LocationOption> Locations);

public sealed record GetEquipmentReferencesQuery : IQuery<EquipmentReferences>;

internal sealed class GetEquipmentReferencesHandler(IDbSession db) : IQueryHandler<GetEquipmentReferencesQuery, EquipmentReferences>
{
    public async Task<EquipmentReferences> HandleAsync(GetEquipmentReferencesQuery query, CancellationToken cancellationToken = default)
    {
        var categories = await db.QueryAsync<CategoryRef>("""
            SELECT id, code, name, name_fr, name_ar, metadata_schema, family_key, family_fr, family_ar, family_icon
            FROM equipment_categories ORDER BY created_at ASC
            """);
        var units = await db.QueryAsync<UnitOption>("""
            SELECT id, code, name, name_fr, name_ar, is_accounting_entity, parent_id, is_active
            FROM organizational_units ORDER BY created_at ASC
            """);
        var locations = await db.QueryAsync<LocationOption>("""
            SELECT l.id, l.code, l.name, l.name_fr, l.name_ar, l.warehouse_id,
                   w.name AS warehouse_name, w.name_ar AS warehouse_name_ar, w.name_fr AS warehouse_name_fr
            FROM storage_locations l
            LEFT JOIN warehouses w ON l.warehouse_id = w.id
            ORDER BY l.created_at ASC
            """);
        return new EquipmentReferences(categories, units, locations);
    }
}

public sealed record EquipmentMovement(string Id, string? DocumentType, string? DocumentNumber, string? MovementType,
    string? Impacts, DateTime? OccurredAt, string? ActorName);

public sealed record EquipmentIntervention(string Id, string? FaultDescription, string? WorkPerformed, string? PartsReplaced,
    string? TechnicianName, string? ResultStatus, DateTime? CompletedAt, DateTime? CreatedAt);

/// <summary>Historique de la fiche C1 : mouvements comptables (GET /api/equipment/[id]/history) et interventions.</summary>
public sealed record EquipmentHistory(IReadOnlyList<EquipmentMovement> Movements, IReadOnlyList<EquipmentIntervention> Interventions);

public sealed record GetEquipmentHistoryQuery(string EquipmentId) : IQuery<EquipmentHistory>;

internal sealed class GetEquipmentHistoryHandler(IDbSession db) : IQueryHandler<GetEquipmentHistoryQuery, EquipmentHistory>
{
    public async Task<EquipmentHistory> HandleAsync(GetEquipmentHistoryQuery query, CancellationToken cancellationToken = default)
    {
        var movements = await db.QueryAsync<EquipmentMovement>("""
            SELECT m.id, m.document_type, m.document_number, m.movement_type, m.impacts, m.occurred_at, u.display_name AS actor_name
            FROM accounting_movements m
            LEFT JOIN users u ON m.actor_user_id = u.id
            WHERE m.equipment_id = @id
            ORDER BY m.occurred_at DESC
            """, new { id = query.EquipmentId });
        var interventions = await db.QueryAsync<EquipmentIntervention>("""
            SELECT m.id, m.fault_description, m.work_performed, m.parts_replaced, m.technician_name,
                   m.result_status, m.completed_at, m.created_at
            FROM maintenance_interventions m
            WHERE m.equipment_id = @id
            ORDER BY m.created_at DESC LIMIT 100
            """, new { id = query.EquipmentId });
        return new EquipmentHistory(movements, interventions);
    }
}
