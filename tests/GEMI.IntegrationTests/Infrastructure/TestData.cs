namespace GEMI.IntegrationTests.Infrastructure;

/// <summary>
/// Données de travail minimales pour les tests métier, insérées en SQL dans la base jetable
/// (les scripts Node les prenaient dans une copie de gemi.db). Identifiants des données de départ :
/// unité comptable « C.I » (unit-ci-01, rattachée à unit-sub-01), magasin principal (wh-main-01 / loc-main),
/// catégories cat-eq-* et cat-cs-*.
/// </summary>
public static class TestData
{
    public const string AccountingUnit = "unit-ci-01";
    public const string ServiceUnit = "unit-sub-01";
    public const string ExternalUnit = "unit-external-dcnsi";
    public const string MainWarehouse = "wh-main-01";
    public const string MainLocation = "loc-main";

    private static int _sequence;

    private static string Next(string prefix) => $"{prefix}-{Interlocked.Increment(ref _sequence):D4}";

    /// <summary>Personnel actif d'une structure.</summary>
    public static async Task<string> PersonAsync(GemiTestHost host, string unitId = ServiceUnit, string lastName = "Test")
    {
        var id = Next("pers");
        await host.ExecuteAsync("""
            INSERT INTO personnel (id, matricule, last_name, first_name, full_name_ar, organizational_unit_id, rank_id, status)
            VALUES (@id, @id, @lastName, 'Agent', 'عون اختبار', @unitId, 'rnk-07', 'ACTIVE')
            """, new { id, lastName, unitId });
        return id;
    }

    /// <summary>Matériel en magasin, sans détenteur, avec des composants facultatifs (type, désignation, n° de série).</summary>
    public static async Task<string> EquipmentInStockAsync(GemiTestHost host, string categoryId = "cat-eq-pcdesk",
        params (string Type, string Designation, string Serial)[] components)
    {
        var id = Next("eq");
        await host.ExecuteAsync("""
            INSERT INTO equipment (id, inventory_number, designation, category_id, brand, model, serial_number,
                accounting_unit_id, custodian_unit_id, location_id, logistic_state)
            VALUES (@id, @inventory, 'Poste de travail', @categoryId, 'HP', 'ProDesk', @serial,
                @unit, @unit, @location, 'InStock')
            """, new { id, inventory = $"INV-{id}", categoryId, serial = $"SN-{id}", unit = AccountingUnit, location = MainLocation });
        var order = 0;
        foreach (var (type, designation, serial) in components)
        {
            await host.ExecuteAsync("""
                INSERT INTO equipment_components (id, equipment_id, component_type, designation, serial_number, sort_order,
                    original_equipment_id, inventory_number)
                VALUES (@componentId, @id, @type, @designation, @serial, @order, @id, @inventory)
                """, new { componentId = Next("cmp"), id, type, designation, serial, order = order++, inventory = $"INV-{id}-{order}" });
        }
        return id;
    }

    /// <summary>Article consommable avec un stock au magasin principal.</summary>
    public static async Task<string> ConsumableAsync(GemiTestHost host, decimal stock, string categoryId = "cat-cs-toner")
    {
        var id = Next("cons");
        await host.ExecuteAsync("""
            INSERT INTO consumables (id, code, designation, category_id, warehouse_id, stock_quantity)
            VALUES (@id, @code, 'Toner de test', @categoryId, @warehouse, @stock)
            """, new { id, code = $"CONS-{id}", categoryId, warehouse = MainWarehouse, stock });
        return id;
    }
}
