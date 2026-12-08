using GEMI.IntegrationTests.Infrastructure;
using GEMI.Modules.Documents.Core.Features.Workflow;
using GEMI.Modules.Documents.Web.Components;
using GEMI.Modules.Equipements.Core.Features.Components;
using GEMI.Modules.Equipements.Core.Features.Registry;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Catalog;
using GEMI.SharedKernel.Security;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>
/// Portage de test-composite-c12-lot.mjs, test-component-actions.mjs, test-stock-component-search.mjs,
/// test-reintegration.mjs et test-full-reintegration-cycle.mjs. Les scripts Node simulaient chaque action par des
/// requêtes SQL ; ici on passe par les vraies commandes (détacher, transférer, convertir, réintégrer, C12).
/// </summary>
public sealed class ComponentLifecycleTests
{
    private static readonly (string, string, string)[] DesktopSet =
    [
        ("SYSTEM_UNIT", "الوحدة المركزية", "UC-HP-8899"),
        ("MONITOR", "الشاشة", "MON-DELL-5544"),
        ("KEYBOARD", "لوحة المفاتيح", "KB-1010"),
        ("MOUSE", "الفأرة", ""),
        ("STORAGE_DRIVE", "قرص التخزين SSD 512GB", "SSD-7788"),
        ("VIDEO_CABLE", "كابل الشاشة HDMI", ""),
        ("POWER_CABLE", "كوابل التغذية", ""),
    ];

    private static Task<string> ComponentIdAsync(GemiTestHost host, string serial) =>
        host.ScalarAsync<string>("SELECT id FROM equipment_components WHERE serial_number = @serial", new { serial });

    private static Task<string> InventoryAsync(GemiTestHost host, string id) =>
        host.ScalarAsync<string>("SELECT inventory_number FROM equipment WHERE id = @id", new { id });

    private static Task<long> ActiveComponentsAsync(GemiTestHost host, string lot) =>
        host.ScalarAsync<long>("SELECT COUNT(*) FROM equipment_components WHERE equipment_id = @lot AND is_active = 1", new { lot });

    [Fact]
    public void Desktop_category_gets_the_seven_component_template()
    {
        var category = new CategoryRef("cat-pc", "PC-DESK", "أجهزة كمبيوتر مكتبية", null, null);
        var profile = EquipmentCatalog.DefaultCompositionProfile(category);
        Assert.Equal("DESKTOP_SET", profile);
        var designations = EquipmentCatalog.ComponentTemplatesForProfile(profile, "HP", "EliteDesk 800 G4", "ar", [category])
            .Select(t => t.Designation).ToList();
        Assert.Equal(["الوحدة المركزية", "الشاشة", "لوحة المفاتيح", "الفأرة", "قرص التخزين", "كابل الشاشة", "كوابل التغذية"], designations);
    }

    [Fact]
    public async Task A_lot_C12_lists_every_component_and_converted_or_transferred_parts_keep_their_origin()
    {
        await using var host = await GemiTestHost.StartAsync();
        var person = await TestData.PersonAsync(host);
        await using var admin = host.As(Roles.Admin);

        // C12 d'un lot bureautique : une ligne par composant, « Lot (composant) ».
        var lot = await TestData.EquipmentInStockAsync(host, "cat-eq-pcdesk", DesktopSet);
        var lotInventory = await InventoryAsync(host, lot);
        var c12 = (await admin.SendAsync(new CreateDocumentCommand(new DocumentForm
        {
            Type = "C12", SourceUnitId = TestData.AccountingUnit, TargetUnitId = TestData.ServiceUnit, PersonnelId = person,
            MovementKind = "distribution", EquipmentIds = [lot],
        }))).Id!;
        var lines = (await host.QueryAsync<(string Nomenclature, string? Serial, string? ParentInventory)>("""
            SELECT nomenclature, serial_number, parent_inventory_number FROM accounting_document_lines
            WHERE document_id = @c12 AND component_id IS NOT NULL ORDER BY line_order
            """, new { c12 })).ToList();
        Assert.Equal(7, lines.Count);
        Assert.Equal("Poste de travail (الوحدة المركزية)", lines[0].Nomenclature);
        Assert.Equal("UC-HP-8899", lines[0].Serial);
        Assert.Equal("Poste de travail (الشاشة)", lines[1].Nomenclature);
        Assert.Equal("MON-DELL-5544", lines[1].Serial);
        Assert.All(lines, line => Assert.Equal(lotInventory, line.ParentInventory));
        Assert.Equal("الوحدة المركزية", DocumentView.CleanLineNomenclature(lines[0].Nomenclature, true));
        Assert.Equal("الشاشة", DocumentView.CleanLineNomenclature(lines[1].Nomenclature, true));

        // Un écran converti en matériel autonome garde la trace de son lot d'origine.
        var lot2 = await TestData.EquipmentInStockAsync(host, "cat-eq-pcdesk",
            ("MONITOR", "شاشة Dell 24 بوصة", "MON-778899"), ("KEYBOARD", "لوحة مفاتيح Dell", "KB-DELL-99"));
        var lot2Inventory = await InventoryAsync(host, lot2);
        var screen = await ComponentIdAsync(host, "MON-778899");
        await admin.SendAsync(new ConvertComponentCommand(lot2, screen, null, $"{lot2Inventory}-ECR", TestData.MainLocation, null));
        var asset = Assert.Single(await host.QueryAsync<(string Id, string Serial, string State, string? ParentLot)>(
            "SELECT id, serial_number, logistic_state, parent_lot_number FROM equipment WHERE inventory_number = @inv",
            new { inv = $"{lot2Inventory}-ECR" }));
        Assert.Equal(("MON-778899", "InStock", lot2Inventory), (asset.Serial, asset.State, asset.ParentLot));
        var converted = Assert.Single(await host.QueryAsync<(long IsActive, string Status, string ParentLot)>(
            "SELECT is_active, status, parent_lot_number FROM equipment_components WHERE id = @screen", new { screen }));
        Assert.Equal((0L, "ConvertedToAsset", lot2Inventory), converted);

        // Un clavier transféré vers un autre lot garde son lot d'origine dans l'historique.
        var lot3 = await TestData.EquipmentInStockAsync(host, "cat-eq-pcdesk");
        var keyboard = await ComponentIdAsync(host, "KB-DELL-99");
        await admin.SendAsync(new TransferComponentCommand(lot2, lot3, keyboard, null));
        var transferred = Assert.Single(await host.QueryAsync<(string EquipmentId, string ParentLot)>(
            "SELECT equipment_id, parent_lot_number FROM equipment_components WHERE id = @keyboard", new { keyboard }));
        Assert.Equal((lot3, lot2Inventory), transferred);

        // Le C12 de l'écran autonome porte son N° d'inventaire et rappelle le lot d'origine.
        var c12Screen = (await admin.SendAsync(new CreateDocumentCommand(new DocumentForm
        {
            Type = "C12", SourceUnitId = TestData.AccountingUnit, TargetUnitId = TestData.ServiceUnit, PersonnelId = person,
            MovementKind = "distribution", EquipmentIds = [asset.Id],
        }))).Id!;
        var screenLine = Assert.Single(await host.QueryAsync<(string Registration, string Serial, string ParentInventory)>(
            "SELECT registration_number, serial_number, parent_inventory_number FROM accounting_document_lines WHERE document_id = @c12Screen",
            new { c12Screen }));
        Assert.Equal(($"{lot2Inventory}-ECR", "MON-778899", lot2Inventory), screenLine);
    }

    [Fact]
    public async Task Detached_parts_appear_in_warehouse_stock_and_lots_are_found_by_component_serial()
    {
        await using var host = await GemiTestHost.StartAsync();
        await using var admin = host.As(Roles.Admin);
        var lot = await TestData.EquipmentInStockAsync(host, "cat-eq-pcdesk",
            ("KEYBOARD", "لوحة المفاتيح", "KB-STOCK-01"), ("MOUSE", "الفأرة", "MS-STOCK-01"));
        var lotInventory = await InventoryAsync(host, lot);
        var keyboard = await ComponentIdAsync(host, "KB-STOCK-01");

        await admin.SendAsync(new DetachComponentCommand(lot, keyboard, "فصل تجريبي"));
        var detached = Assert.Single(await host.QueryAsync<(string Status, long IsActive, string ParentLot)>(
            "SELECT status, is_active, parent_lot_number FROM equipment_components WHERE id = @keyboard", new { keyboard }));
        Assert.Equal(("Detached", 0L, lotInventory), detached);

        var stock = await admin.QueryAsync(new GetWarehouseStockQuery());
        var part = Assert.Single(stock, i => i.Id == keyboard);
        Assert.Equal("detached_component", part.SourceType);
        Assert.Equal(lotInventory, part.ParentLotNumber);
        Assert.Contains(stock, i => i.Id == lot && i.SourceType == "standalone_equipment");

        var search = await admin.QueryAsync(new GetEquipmentListQuery(new EquipmentFilter(Search: "MS-STOCK-01")));
        Assert.Contains(search.Items, i => i.Id == lot);
    }

    [Fact]
    public async Task Detached_and_converted_components_are_reintegrated_into_their_lot()
    {
        await using var host = await GemiTestHost.StartAsync();
        await using var admin = host.As(Roles.Admin);
        var lot = await TestData.EquipmentInStockAsync(host, "cat-eq-pcdesk",
            ("CENTRAL_UNIT", "Unité Centrale", "SN-CU-1"), ("MONITOR", "Écran 24 pouces", "SN-MON-1"));
        var lotInventory = await InventoryAsync(host, lot);
        var monitor = await ComponentIdAsync(host, "SN-MON-1");

        await admin.SendAsync(new DetachComponentCommand(lot, monitor, "Pièce de rechange"));
        Assert.Equal(1, await ActiveComponentsAsync(host, lot));
        await admin.SendAsync(new ReintegrateComponentCommand(monitor, null, null));
        Assert.Equal(2, await ActiveComponentsAsync(host, lot));

        await admin.SendAsync(new ConvertComponentCommand(lot, monitor, null, $"{lotInventory}-ECR", TestData.MainLocation, null));
        Assert.Equal(1, await ActiveComponentsAsync(host, lot));
        var standalone = await host.ScalarAsync<string>("SELECT id FROM equipment WHERE inventory_number = @inv", new { inv = $"{lotInventory}-ECR" });

        await admin.SendAsync(new ReintegrateComponentCommand(null, standalone, null));
        Assert.Equal(2, await ActiveComponentsAsync(host, lot));
        Assert.Equal(("Reintegrated", "Archived"), Assert.Single(await host.QueryAsync<(string, string)>(
            "SELECT logistic_state, accounting_state FROM equipment WHERE id = @standalone", new { standalone })));
    }

    [Fact]
    public async Task A_distributed_standalone_part_must_come_back_by_C12_before_reintegration()
    {
        await using var host = await GemiTestHost.StartAsync();
        var person = await TestData.PersonAsync(host);
        await using var admin = host.As(Roles.Admin);
        var lot = await TestData.EquipmentInStockAsync(host, "cat-eq-pcdesk",
            ("MONITOR", "شاشة ديل 24", "SN-SCR-99"), ("KEYBOARD", "لوحة مفاتيح", "SN-KBD-99"));
        var lotInventory = await InventoryAsync(host, lot);
        var screen = await ComponentIdAsync(host, "SN-SCR-99");
        await admin.SendAsync(new ConvertComponentCommand(lot, screen, null, $"{lotInventory}-SCR-01", TestData.MainLocation, null));
        var standalone = await host.ScalarAsync<string>("SELECT id FROM equipment WHERE inventory_number = @inv", new { inv = $"{lotInventory}-SCR-01" });

        DocumentForm C12(string kind, string source, string target) => new()
        {
            Type = "C12", SourceUnitId = source, TargetUnitId = target, PersonnelId = person, MovementKind = kind, EquipmentIds = [standalone],
        };
        await admin.SendAsync(new CreateDocumentCommand(C12("distribution", TestData.AccountingUnit, TestData.ServiceUnit)));
        Assert.Equal("InService", await host.ScalarAsync<string>("SELECT logistic_state FROM equipment WHERE id = @standalone", new { standalone }));

        Assert.Equal(400, (await Assert.ThrowsAsync<BusinessRuleException>(
            () => admin.SendAsync(new ReintegrateComponentCommand(screen, null, null)))).StatusCode);

        await admin.SendAsync(new CreateDocumentCommand(C12("restitution", TestData.AccountingUnit, TestData.ServiceUnit)));
        Assert.Equal("InStock", await host.ScalarAsync<string>("SELECT logistic_state FROM equipment WHERE id = @standalone", new { standalone }));

        await admin.SendAsync(new ReintegrateComponentCommand(screen, null, null));
        Assert.Equal(("Reintegrated", "Archived"), Assert.Single(await host.QueryAsync<(string, string)>(
            "SELECT logistic_state, accounting_state FROM equipment WHERE id = @standalone", new { standalone })));
        Assert.Equal((1L, "InLot", lot), Assert.Single(await host.QueryAsync<(long, string, string)>(
            "SELECT is_active, status, equipment_id FROM equipment_components WHERE id = @screen", new { screen })));
        Assert.Equal(2, await ActiveComponentsAsync(host, lot));
    }
}
