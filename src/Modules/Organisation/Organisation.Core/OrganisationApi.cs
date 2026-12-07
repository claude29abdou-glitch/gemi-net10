using GEMI.Modules.Organisation.Contracts;
using GEMI.Modules.Organisation.Contracts.Dtos;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Organisation.Core;

internal sealed class OrganisationApi(IDbSession db) : IOrganisationApi
{
    public Task<OrganizationProfileDto?> GetProfileAsync() =>
        db.QueryFirstOrDefaultAsync<OrganizationProfileDto>("SELECT * FROM organization_profile WHERE singleton_key = 1");

    public Task<IReadOnlyList<UnitDto>> GetUnitsAsync(bool activeOnly = true, bool creationOrder = false) =>
        db.QueryAsync<UnitDto>($"""
            SELECT id, code, name, name_fr, name_ar, is_accounting_entity, parent_id, is_active
            FROM organizational_units {(activeOnly ? "WHERE is_active = 1" : "")} ORDER BY {(creationOrder ? "created_at" : "name")}
            """);

    public Task<IReadOnlyList<WarehouseDto>> GetWarehousesAsync(bool activeOnly = true) =>
        db.QueryAsync<WarehouseDto>($"""
            SELECT id, code, name, name_ar, name_fr, organizational_unit_id, is_active
            FROM warehouses {(activeOnly ? "WHERE is_active = 1" : "")} ORDER BY code
            """);

    public Task<IReadOnlyList<StorageLocationDto>> GetStorageLocationsAsync(bool activeOnly = true, bool creationOrder = false) =>
        db.QueryAsync<StorageLocationDto>($"""
            SELECT id, code, name, name_ar, name_fr, warehouse_id, is_active
            FROM storage_locations {(activeOnly ? "WHERE is_active = 1" : "")} ORDER BY {(creationOrder ? "created_at" : "code")}
            """);

    public Task<IReadOnlyList<EquipmentCategoryDto>> GetEquipmentCategoriesAsync(bool activeOnly = true, bool creationOrder = false) =>
        db.QueryAsync<EquipmentCategoryDto>($"""
            SELECT id, code, name, name_ar, name_fr, family_key, family_ar, family_fr, family_icon,
                   requires_inventory_number, requires_serial_number, metadata_schema, is_active
            FROM equipment_categories {(activeOnly ? "WHERE is_active = 1" : "")} ORDER BY {(creationOrder ? "created_at" : "family_key, code")}
            """);

    private async Task<bool> IsInternalAccountingUnitAsync(string? unitId) =>
        !string.IsNullOrEmpty(unitId) && await db.ExecuteScalarAsync<int>("""
            SELECT COUNT(*) FROM organizational_units
            WHERE id = @unitId AND is_active = 1 AND is_accounting_entity = 1 AND parent_id IS NOT NULL
            """, new { unitId }) > 0;

    public async Task<string?> ResolveHolderUnitIdAsync(string? locationId, string? recipientUnitId)
    {
        var storeUnitId = string.IsNullOrEmpty(locationId) ? null : await db.ExecuteScalarAsync<string>("""
            SELECT w.organizational_unit_id FROM storage_locations l
            JOIN warehouses w ON w.id = l.warehouse_id WHERE l.id = @locationId
            """, new { locationId });
        if (await IsInternalAccountingUnitAsync(storeUnitId)) return storeUnitId;
        if (await IsInternalAccountingUnitAsync(recipientUnitId)) return recipientUnitId;
        var fallback = await db.ExecuteScalarAsync<string>("""
            SELECT id FROM organizational_units
            WHERE is_active = 1 AND is_accounting_entity = 1 AND parent_id IS NOT NULL ORDER BY created_at LIMIT 1
            """);
        return fallback ?? (string.IsNullOrEmpty(recipientUnitId) ? null : recipientUnitId);
    }

    public Task<string?> DefaultStorageLocationIdAsync(string? preferredUnitId) =>
        db.ExecuteScalarAsync<string>("""
            SELECT l.id FROM storage_locations l
            JOIN warehouses w ON w.id = l.warehouse_id
            ORDER BY CASE WHEN w.organizational_unit_id = @preferredUnitId THEN 0 ELSE 1 END, l.created_at LIMIT 1
            """, new { preferredUnitId });

    private const string LocationWarehouseSelect = """
        SELECT l.id AS location_id, l.name AS location_name, l.name_ar AS location_name_ar, l.name_fr AS location_name_fr,
               w.id AS warehouse_id, w.name AS warehouse_name, w.name_ar AS warehouse_name_ar, w.name_fr AS warehouse_name_fr,
               w.organizational_unit_id
        FROM storage_locations l JOIN warehouses w ON w.id = l.warehouse_id
        """;

    public Task<LocationWarehouseDto?> DefaultEquipmentLocationAsync() =>
        db.QueryFirstOrDefaultAsync<LocationWarehouseDto>($"""
            {LocationWarehouseSelect}
            WHERE w.id = 'wh-main-01' AND w.is_active = 1 AND l.is_active = 1
            ORDER BY CASE WHEN l.id = 'loc-main' THEN 0 ELSE 1 END, l.code
            """);

    public Task<LocationWarehouseDto?> GetLocationWarehouseAsync(string locationId) =>
        db.QueryFirstOrDefaultAsync<LocationWarehouseDto>($"{LocationWarehouseSelect} WHERE l.id = @locationId", new { locationId });

    public Task<string?> GetSettingAsync(string key) =>
        db.ExecuteScalarAsync<string>("SELECT value FROM settings WHERE [key] = @key", new { key });
}
