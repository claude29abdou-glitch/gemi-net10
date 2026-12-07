using GEMI.Modules.Organisation.Contracts;
using GEMI.Modules.Organisation.Contracts.Dtos;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Equipements.Core.Features.Print;

/// <summary>Profil de l'établissement pour les en-têtes imprimés (étiquettes, fiche U1).</summary>
public sealed record GetOrganizationProfileQuery : IQuery<OrganizationProfileDto?>;

internal sealed class GetOrganizationProfileHandler(IOrganisationApi organisation) : IQueryHandler<GetOrganizationProfileQuery, OrganizationProfileDto?>
{
    public Task<OrganizationProfileDto?> HandleAsync(GetOrganizationProfileQuery query, CancellationToken cancellationToken = default) =>
        organisation.GetProfileAsync();
}

public sealed record FicheU1Unit(string Id, string Code, string Name, bool IsAccountingEntity, int EquipmentCount);

public sealed record FicheU1UnitDetails(string Id, string Code, string Name);

public sealed record FicheU1Equipment(
    string Id, string InventoryNumber, string Designation, string? Brand, string? Model, string? SerialNumber,
    string? CategoryName, string? CategoryNameFr, string? CategoryNameAr, string? WarehouseNameAr, string? WarehouseNameFr);

public sealed record FicheU1Data(OrganizationProfileDto? Org, FicheU1UnitDetails Unit, IReadOnlyList<FicheU1Equipment> Equipment);

/// <summary>GET /api/equipment/fiche-u1 sans unitId : unités et nombre de matériels détenus (hors « OutOfService »).</summary>
public sealed record GetFicheU1UnitsQuery : IQuery<IReadOnlyList<FicheU1Unit>>;

/// <summary>GET /api/equipment/fiche-u1?unitId= : matériel détenu par l'unité.</summary>
public sealed record GetFicheU1Query(string UnitId) : IQuery<FicheU1Data>;

internal sealed class FicheU1Handlers(IDbSession db, IOrganisationApi organisation)
    : IQueryHandler<GetFicheU1UnitsQuery, IReadOnlyList<FicheU1Unit>>, IQueryHandler<GetFicheU1Query, FicheU1Data>
{
    public async Task<IReadOnlyList<FicheU1Unit>> HandleAsync(GetFicheU1UnitsQuery query, CancellationToken cancellationToken = default) =>
        await db.QueryAsync<FicheU1Unit>("""
            SELECT u.id, u.code, u.name, u.is_accounting_entity, COUNT(e.id) AS equipment_count
            FROM organizational_units u
            LEFT JOIN equipment e ON e.custodian_unit_id = u.id AND e.logistic_state <> 'OutOfService'
            GROUP BY u.id, u.code, u.name, u.is_accounting_entity
            ORDER BY equipment_count DESC, u.name ASC
            """);

    public async Task<FicheU1Data> HandleAsync(GetFicheU1Query query, CancellationToken cancellationToken = default)
    {
        var unit = await db.QueryFirstOrDefaultAsync<FicheU1UnitDetails>(
            "SELECT id, code, name FROM organizational_units WHERE id = @id", new { id = query.UnitId })
            ?? throw new BusinessRuleException("الوحدة المطلوبة غير موجودة", 404);
        // Emplacement affiché : getWarehouseDisplayName(eq) → nom du magasin (arabe / français avec repli).
        var equipment = await db.QueryAsync<FicheU1Equipment>("""
            SELECT e.id, e.inventory_number, e.designation, e.brand, e.model, e.serial_number,
                   c.name AS category_name, COALESCE(c.name_fr, c.name) AS category_name_fr, COALESCE(c.name_ar, c.name) AS category_name_ar,
                   COALESCE(w.name_ar, w.name) AS warehouse_name_ar,
                   COALESCE(w.name_fr, CASE WHEN w.id = 'wh-cons-02' OR w.name = 'المخزن 2' THEN 'Magasin 2' ELSE 'Magasin Principal' END) AS warehouse_name_fr
            FROM equipment e
            JOIN equipment_categories c ON e.category_id = c.id
            JOIN storage_locations l ON e.location_id = l.id
            JOIN warehouses w ON l.warehouse_id = w.id
            WHERE e.custodian_unit_id = @id AND e.logistic_state <> 'OutOfService'
            ORDER BY c.name ASC, e.inventory_number ASC
            """, new { id = unit.Id });
        return new FicheU1Data(await organisation.GetProfileAsync(), unit, equipment);
    }
}
