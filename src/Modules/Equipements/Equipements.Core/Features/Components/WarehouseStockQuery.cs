using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Equipements.Core.Features.Components;

/// <summary>Élément disponible au magasin pour compléter un lot (stock_items de GET /api/equipment?warehouseStock=1).</summary>
public sealed class WarehouseStockItem
{
    public string Id { get; set; } = "";
    /// <summary>« detached_component » ou « standalone_equipment ».</summary>
    public string SourceType { get; set; } = "";
    public string? ComponentType { get; set; }
    public string Designation { get; set; } = "";
    public string? CategoryId { get; set; }
    public string? CategoryCode { get; set; }
    public string Brand { get; set; } = "";
    public string Model { get; set; } = "";
    public string SerialNumber { get; set; } = "";
    public string InventoryNumber { get; set; } = "";
    public string? Status { get; set; }
    public string ParentLotNumber { get; set; } = "";
    public string? OriginalEquipmentId { get; set; }
    public string Notes { get; set; } = "";
}

public sealed record GetWarehouseStockQuery : IQuery<IReadOnlyList<WarehouseStockItem>>;

internal sealed class GetWarehouseStockHandler(IDbSession db) : IQueryHandler<GetWarehouseStockQuery, IReadOnlyList<WarehouseStockItem>>
{
    public async Task<IReadOnlyList<WarehouseStockItem>> HandleAsync(GetWarehouseStockQuery query, CancellationToken cancellationToken = default)
    {
        // 1. Composants détachés ou convertis restés au magasin.
        var detached = await db.QueryAsync<WarehouseStockItem>("""
            SELECT ec.id, 'detached_component' AS source_type, ec.component_type, ec.designation, ec.category_id,
                   COALESCE(c.code, '') AS category_code, COALESCE(ec.brand, '') AS brand, COALESCE(ec.model, '') AS model,
                   COALESCE(ec.serial_number, '') AS serial_number, COALESCE(ec.inventory_number, '') AS inventory_number,
                   COALESCE(ec.status, 'Detached') AS status, COALESCE(ec.parent_lot_number, '') AS parent_lot_number,
                   ec.original_equipment_id, COALESCE(ec.source_notes, '') AS notes
            FROM equipment_components ec
            LEFT JOIN equipment_categories c ON ec.category_id = c.id
            WHERE ec.is_active = 0 AND ec.status IN ('Detached', 'ConvertedToAsset')
            ORDER BY ec.updated_at DESC
            """);
        // 2. Matériel autonome en stock (InStock).
        var standalone = await db.QueryAsync<WarehouseStockItem>("""
            SELECT e.id, 'standalone_equipment' AS source_type,
                   CASE
                     WHEN c.code IN ('DISPLAYS', 'MON') THEN 'MONITOR'
                     WHEN c.code = 'PRINTERS' THEN 'OTHER'
                     WHEN c.code = 'NETWORK' THEN 'NETWORK_MODULE'
                     WHEN c.code = 'UPS' THEN 'POWER_ADAPTER'
                     WHEN c.code = 'PC-DESK' THEN 'SYSTEM_UNIT'
                     WHEN c.code = 'STORAGE' THEN 'STORAGE_DRIVE'
                     ELSE 'OTHER'
                   END AS component_type,
                   e.designation, e.category_id, c.code AS category_code, COALESCE(e.brand, '') AS brand,
                   COALESCE(e.model, '') AS model, COALESCE(e.serial_number, '') AS serial_number, e.inventory_number,
                   e.logistic_state AS status, COALESCE(e.parent_lot_number, '') AS parent_lot_number,
                   NULL AS original_equipment_id, COALESCE(e.notes, '') AS notes
            FROM equipment e
            JOIN equipment_categories c ON e.category_id = c.id
            WHERE e.logistic_state = 'InStock'
            ORDER BY e.created_at DESC
            """);
        return [.. detached, .. standalone];
    }
}
