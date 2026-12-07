using GEMI.Modules.Equipements.Core.Features.Registry;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Equipements.Core.Features.Inventory;

/// <summary>
/// Matériel du magasin ou distribué (GET /api/inventory) : la ligne du registre (fiche C1, composants du lot)
/// complétée par le magasin, le détenteur, son grade et son poste, et le dernier C12.
/// </summary>
public sealed class InventoryEquipmentRow
{
    public string Id { get; set; } = "";
    public EquipmentListItem Item { get; set; } = new();
    public string? WarehouseName { get; set; }
    public string? WarehouseNameAr { get; set; }
    public string? WarehouseNameFr { get; set; }
    public string? LocationName { get; set; }
    public string? LocationNameAr { get; set; }
    public string? LocationNameFr { get; set; }
    public string? LastName { get; set; }
    public string? FirstName { get; set; }
    public string? HolderNameAr { get; set; }
    public string? HolderNameFr { get; set; }
    public string? HolderRankAr { get; set; }
    public string? HolderRankFr { get; set; }
    public string? HolderPositionAr { get; set; }
    public string? HolderPositionFr { get; set; }
    public string? AssignedAt { get; set; }
    public string? C12Number { get; set; }
    public string? C12Date { get; set; }
}

/// <summary>Article consommable du magasin, y compris à stock nul.</summary>
public sealed class InventoryConsumable
{
    public string Id { get; set; } = "";
    public string? Code { get; set; }
    public string? Designation { get; set; }
    public string? UnitOfMeasure { get; set; }
    public decimal StockQuantity { get; set; }
    public decimal MinimumStock { get; set; }
    public string? CategoryName { get; set; }
    public string? CategoryNameAr { get; set; }
    public string? WarehouseName { get; set; }
    public string? WarehouseNameAr { get; set; }
    public string? WarehouseNameFr { get; set; }
}

/// <summary>Sortie de consommable (mouvement DISTRIBUTION) avec son C12 et son bénéficiaire.</summary>
public sealed class InventoryConsumableMovement
{
    public string Id { get; set; } = "";
    public decimal Quantity { get; set; }
    public string? OccurredAt { get; set; }
    public string? ConsumableCode { get; set; }
    public string? ConsumableDesignation { get; set; }
    public string? UnitOfMeasure { get; set; }
    public string? CategoryName { get; set; }
    public string? CategoryNameAr { get; set; }
    public string? C12Number { get; set; }
    public string? DocumentDate { get; set; }
    public string? LastName { get; set; }
    public string? FirstName { get; set; }
    public string? BeneficiaryFullNameAr { get; set; }
    public string? BeneficiaryFullNameFr { get; set; }
    public string? BeneficiaryRankAr { get; set; }
    public string? BeneficiaryRankFr { get; set; }
    public string? BeneficiaryPositionAr { get; set; }
    public string? BeneficiaryPositionFr { get; set; }
    public string? UnitName { get; set; }
    public string? UnitNameFr { get; set; }
    public string? WarehouseName { get; set; }
    public string? WarehouseNameAr { get; set; }
    public string? WarehouseNameFr { get; set; }
}

public sealed record InventoryData(
    IReadOnlyList<InventoryEquipmentRow> MagasinEquipment,
    IReadOnlyList<InventoryConsumable> MagasinConsumables,
    IReadOnlyList<InventoryEquipmentRow> DistributedEquipment,
    IReadOnlyList<InventoryConsumableMovement> DistributedConsumables)
{
    public decimal TotalConsumablesStock => MagasinConsumables.Sum(c => c.StockQuantity);
}

/// <summary>GET /api/inventory : magasin (matériel en stock, consommables) et distribué (matériel en service, sorties C12).</summary>
public sealed record GetInventoryQuery : IQuery<InventoryData>;

internal sealed class GetInventoryHandler(IDbSession db, ICurrentUser user) : IQueryHandler<GetInventoryQuery, InventoryData>
{
    private const string WarehouseColumns = """
        w.name AS warehouse_name,
        COALESCE(w.name_ar, w.name) AS warehouse_name_ar,
        COALESCE(w.name_fr, CASE WHEN w.id = 'wh-cons-02' OR w.name = 'المخزن 2' THEN 'Magasin 2' ELSE 'Magasin Principal' END) AS warehouse_name_fr
        """;

    public async Task<InventoryData> HandleAsync(GetInventoryQuery query, CancellationToken cancellationToken = default)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);

        // Lignes du registre (composants, catégories, structures) : la fiche C1 s'ouvre sur ces objets.
        var registry = (await new GetEquipmentListHandler(db).HandleAsync(new GetEquipmentListQuery(new EquipmentFilter())))
            .Items.ToDictionary(i => i.Id);

        var magasin = await db.QueryAsync<InventoryEquipmentRow>($"""
            SELECT e.id,
              l.name AS location_name,
              COALESCE(l.name_ar, l.name, w.name_ar, w.name) AS location_name_ar,
              COALESCE(l.name_fr, w.name_fr) AS location_name_fr,
              {WarehouseColumns}
            FROM equipment e
            JOIN equipment_categories c ON e.category_id = c.id
            LEFT JOIN storage_locations l ON e.location_id = l.id
            LEFT JOIN warehouses w ON l.warehouse_id = w.id
            WHERE e.logistic_state = 'InStock'
            ORDER BY e.created_at DESC
            """);

        var distributed = await db.QueryAsync<InventoryEquipmentRow>("""
            SELECT e.id,
              p.last_name,
              p.first_name,
              p.full_name_ar AS holder_name_ar,
              TRIM(CONCAT(COALESCE(p.last_name, ''), ' ', COALESCE(p.first_name, ''))) AS holder_name_fr,
              pr.label_ar AS holder_rank_ar,
              pr.label_fr AS holder_rank_fr,
              ppos.label_ar AS holder_position_ar,
              ppos.label_fr AS holder_position_fr,
              ea.effective_from AS assigned_at,
              (SELECT d.number FROM accounting_documents d
                JOIN accounting_document_lines dl ON dl.document_id = d.id
                WHERE dl.equipment_id = e.id AND d.type = 'C12'
                ORDER BY d.created_at DESC LIMIT 1) AS c12_number,
              (SELECT d.issued_at FROM accounting_documents d
                JOIN accounting_document_lines dl ON dl.document_id = d.id
                WHERE dl.equipment_id = e.id AND d.type = 'C12'
                ORDER BY d.created_at DESC LIMIT 1) AS c12_date
            FROM equipment e
            JOIN equipment_categories c ON e.category_id = c.id
            LEFT JOIN equipment_assignments ea ON ea.equipment_id = e.id AND ea.effective_to IS NULL
            LEFT JOIN personnel p ON ea.personnel_id = p.id
            LEFT JOIN ranks pr ON p.rank_id = pr.id
            LEFT JOIN positions ppos ON p.position_id = ppos.id
            WHERE e.logistic_state IN ('Deployed', 'InService')
            ORDER BY ea.effective_from DESC, e.updated_at DESC
            """);

        List<InventoryEquipmentRow> Attach(IEnumerable<InventoryEquipmentRow> rows)
        {
            var list = new List<InventoryEquipmentRow>();
            foreach (var row in rows)
            {
                if (!registry.TryGetValue(row.Id, out var item)) continue;
                row.Item = item;
                list.Add(row);
            }
            return list;
        }

        // Articles enregistrés, y compris à stock nul, pour que l'inventaire reste complet.
        var consumables = await db.QueryAsync<InventoryConsumable>($"""
            SELECT c.id, c.code, c.designation, c.unit_of_measure, c.stock_quantity, c.minimum_stock,
              COALESCE(cat.name_fr, cat.name_ar) AS category_name,
              cat.name_ar AS category_name_ar,
              {WarehouseColumns}
            FROM consumables c
            LEFT JOIN consumable_categories cat ON c.category_id = cat.id
            LEFT JOIN warehouses w ON c.warehouse_id = w.id
            WHERE c.is_active = 1
            ORDER BY c.designation ASC
            """);

        // Toutes les sorties (pas de limite : la situation des consommables distribués doit être complète).
        var movements = await db.QueryAsync<InventoryConsumableMovement>($"""
            SELECT m.id, m.quantity, m.occurred_at,
              c.code AS consumable_code,
              c.designation AS consumable_designation,
              c.unit_of_measure,
              COALESCE(cat.name_fr, cat.name_ar) AS category_name,
              cat.name_ar AS category_name_ar,
              d.number AS c12_number,
              d.issued_at AS document_date,
              p.last_name,
              p.first_name,
              p.full_name_ar AS beneficiary_full_name_ar,
              TRIM(CONCAT(COALESCE(p.last_name, ''), ' ', COALESCE(p.first_name, ''))) AS beneficiary_full_name_fr,
              pr.label_ar AS beneficiary_rank_ar,
              pr.label_fr AS beneficiary_rank_fr,
              ppos.label_ar AS beneficiary_position_ar,
              ppos.label_fr AS beneficiary_position_fr,
              u.name AS unit_name,
              u.name_fr AS unit_name_fr,
              {WarehouseColumns}
            FROM consumable_movements m
            JOIN consumables c ON m.consumable_id = c.id
            LEFT JOIN warehouses w ON c.warehouse_id = w.id
            LEFT JOIN consumable_categories cat ON c.category_id = cat.id
            LEFT JOIN accounting_documents d ON m.document_id = d.id
            LEFT JOIN personnel p ON p.id = COALESCE(m.personnel_id, d.personnel_id)
            LEFT JOIN ranks pr ON p.rank_id = pr.id
            LEFT JOIN positions ppos ON p.position_id = ppos.id
            LEFT JOIN organizational_units u ON u.id = COALESCE(m.organizational_unit_id, d.target_unit_id)
            WHERE m.movement_type = 'DISTRIBUTION'
            ORDER BY m.occurred_at DESC
            """);

        return new InventoryData(Attach(magasin), consumables, Attach(distributed), movements);
    }
}
