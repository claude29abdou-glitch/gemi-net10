using GEMI.IntegrationTests.Infrastructure;
using GEMI.Modules.Acquisitions.Core.Features.Import;
using GEMI.Modules.Acquisitions.Core.Features.Orders;
using GEMI.Modules.Consommables.Core.Features.Import;
using GEMI.Modules.Consommables.Core.Features.Stock;
using GEMI.Modules.Documents.Core.Features.Registry;
using GEMI.Modules.Documents.Core.Features.Workflow;
using GEMI.Modules.Equipements.Core.Features.Import;
using GEMI.Modules.Equipements.Core.Features.Inventory;
using GEMI.Modules.Organisation.Core.Features.Settings;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Security;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>
/// Portage de test-existing-equipment-documents.mjs : import du matériel et des consommables existants (avec confirmation
/// du magasin récepteur), rattachement du stock importé à un bon de commande, import de relevés de stock et d'un B.C,
/// O.M → C11 → bon de sortie pour du matériel déjà inscrit, noms historiques figés dans les documents, transfert de la
/// gestion d'un magasin.
/// Écarts avec le script Node : le fichier réel « bon_de_commande_01-2026_pour_import.xlsx » (137 lignes) n'est pas dans le
/// dépôt, un petit B.C équivalent est donc construit ici ; la vérification du générateur SQL Server relève de l'étape 5A.
/// </summary>
public sealed class ExistingEquipmentDocumentsTests
{
    private static IReadOnlyDictionary<string, string> Row(params (string Key, string Value)[] values) =>
        values.ToDictionary(v => v.Key, v => v.Value);

    [Fact]
    public async Task Existing_stock_and_equipment_get_their_documents_and_keep_historical_names()
    {
        await using var host = await GemiTestHost.StartAsync();
        await using var admin = host.As(Roles.Admin);
        var category = await host.ScalarAsync<string>("SELECT id FROM equipment_categories WHERE is_active = 1 LIMIT 1");
        var consumableCategory = Assert.Single(await host.QueryAsync<(string Id, string Code)>(
            "SELECT id, code FROM consumable_categories WHERE is_active = 1 LIMIT 1"));
        await host.ExecuteAsync("""
            INSERT INTO organizational_units (id, code, name, name_ar, is_accounting_entity, parent_id)
            VALUES ('unit-test-new', 'TEST-NEW', 'مصلحة جديدة', 'مصلحة جديدة', 1, 'unit-sub-01')
            """);

        // Matériel existant : le magasin récepteur est confirmé avant l'import.
        var equipmentRows = new[] { 1, 2, 3 }.Select(n => new ImportEquipmentRow(
            $"TEST-{n}", "حاسوب اختبار", "", "", "", category, "", "", "", "", "", "", "")).ToList();
        ImportEquipmentCommand ImportEquipment(string? key = null) =>
            new("equipment_only", equipmentRows, null, null, null, null, null, null, null, null, key);
        var equipmentPreview = await admin.SendAsync(ImportEquipment());
        Assert.True(equipmentPreview.RequiresDestinationConfirmation);
        Assert.Equal("equipment:wh-main-01", equipmentPreview.DestinationKey);
        Assert.Equal(3, (await admin.SendAsync(ImportEquipment(equipmentPreview.DestinationKey))).ImportedCount);

        // Un fichier de consommables envoyé dans le modèle O.M (matériel) est refusé.
        await Assert.ThrowsAsync<BusinessRuleException>(() => admin.SendAsync(new ImportMovementOrderCommand(
            [Row(("consumable_code", "TEST-CONS-WRONG"), ("designation", "ورق اختبار"), ("quantity", "2"))],
            null, null, null, null, null, null)));

        // Consommables existants.
        ImportConsumablesCommand ImportConsumables(ImportConsumableRow row, string? key = null, string? warehouse = null) =>
            new([row], warehouse, null, null, ConfirmedDestinationKey: key);
        var paper = new ImportConsumableRow { Code = "TEST-CONS", Designation = "ورق اختبار", CategoryId = consumableCategory.Id, StockQuantity = 2 };
        var consumablePreview = await admin.SendAsync(ImportConsumables(paper));
        Assert.True(consumablePreview.RequiresDestinationConfirmation);
        Assert.Equal("consumables:wh-cons-02", consumablePreview.DestinationKey);
        await admin.SendAsync(ImportConsumables(paper, consumablePreview.DestinationKey));
        var zeroModal = await admin.SendAsync(ImportConsumables(
            new ImportConsumableRow { Code = "TEST-ZERO-MODAL", Designation = "Article sans stock", StockQuantity = 0 },
            "consumables:wh-cons-02", "wh-cons-02"));
        Assert.Equal(1, zeroModal.ImportedCount);

        async Task<ConsumablesPageData> ConsumablesAsync() => await admin.QueryAsync(new GetConsumablesPageQuery(new ConsumablesFilter()));
        var consumables = await ConsumablesAsync();
        Assert.Equal(0m, consumables.Items.Single(i => i.Code == "TEST-ZERO-MODAL").StockQuantity);
        Assert.DoesNotContain(consumables.Receipts, r => r.Code == "TEST-ZERO-MODAL");
        var importedReceipt = consumables.Receipts.Single(r => r.Code == "TEST-CONS");
        Assert.True(string.IsNullOrEmpty(importedReceipt.PurchaseOrderNumber));
        Assert.Contains((await admin.QueryAsync(new GetAcquisitionsQuery("consumable"))).UnlinkedConsumableReceipts, r => r.Id == importedReceipt.Id);

        // Rattacher le stock importé à un bon de commande, sans changer le stock.
        var stockOrderId = (await admin.SendAsync(new SavePurchaseOrderCommand(new PurchaseOrderForm
        {
            ExistingStockMode = true, ReferenceNumber = "BC-EXISTING-2026", ExistingReceipts = [(importedReceipt.Id, 100m)], VatRate = 19,
        }))).Id!;
        consumables = await ConsumablesAsync();
        Assert.Equal(2m, consumables.Items.Single(i => i.Code == "TEST-CONS").StockQuantity);
        Assert.Equal("BC-EXISTING-2026", consumables.Receipts.Single(r => r.Id == importedReceipt.Id).PurchaseOrderNumber);
        var acquisitions = await admin.QueryAsync(new GetAcquisitionsQuery("consumable"));
        var linkedOrder = acquisitions.Orders.Single(o => o.Id == stockOrderId);
        Assert.True(linkedOrder.LinkedExistingStock);
        Assert.Equal(importedReceipt.Id, linkedOrder.Lines[0].SourceReceiptId);
        Assert.DoesNotContain(acquisitions.UnlinkedConsumableReceipts, r => r.Id == importedReceipt.Id);

        await admin.SendAsync(new SavePurchaseOrderCommand(new PurchaseOrderForm
        {
            Id = linkedOrder.Id, ReferenceNumber = "BC-EXISTING-2026-EDIT", VatRate = 19,
            Lines =
            [
                new PurchaseLineForm
                {
                    Id = linkedOrder.Lines[0].Id, SourceReceiptId = importedReceipt.Id, ConsumableId = importedReceipt.ConsumableId,
                    Designation = linkedOrder.Lines[0].Designation, CategoryId = consumableCategory.Id, Quantity = 2, UnitPrice = 120,
                },
            ],
        }));
        consumables = await ConsumablesAsync();
        Assert.Equal(2m, consumables.Items.Single(i => i.Code == "TEST-CONS").StockQuantity);
        var editedReceipt = consumables.Receipts.Single(r => r.Id == importedReceipt.Id);
        Assert.Equal("BC-EXISTING-2026-EDIT", editedReceipt.PurchaseOrderNumber);
        Assert.Equal(120m, editedReceipt.UnitPrice);
        Assert.Equal(285.6m, editedReceipt.TotalIncludingTax);
        Assert.Equal(409, (await Assert.ThrowsAsync<BusinessRuleException>(() => admin.SendAsync(new SavePurchaseOrderCommand(new PurchaseOrderForm
        {
            ExistingStockMode = true, ReferenceNumber = "BC-DUPLICATE-2026", ExistingReceipts = [(importedReceipt.Id, 100m)],
        })))).StatusCode);

        // Relevés de stock : chaque import ajoute une entrée sans B.C ; un stock nul crée l'article sans entrée.
        IReadOnlyDictionary<string, string> StockRow(string quantity, string notes) => Row(("consumable_code", "TEST-STOCK-FILE"),
            ("designation", "Cartouche test"), ("category_code", consumableCategory.Code), ("quantity", quantity), ("notes", notes));
        foreach (var (quantity, notes) in new[] { ("3", "Relevé du magasin 2"), ("4", "Bon de commande distinct") })
        {
            var preview = await admin.SendAsync(new ImportConsumablesStockCommand([StockRow(quantity, notes)], null));
            Assert.True(preview.RequiresDestinationConfirmation);
            await admin.SendAsync(new ImportConsumablesStockCommand([StockRow(quantity, notes)], null, preview.DestinationKey));
        }
        consumables = await ConsumablesAsync();
        Assert.Equal(7m, consumables.Items.Single(i => i.Code == "TEST-STOCK-FILE").StockQuantity);
        Assert.Equal(2, consumables.Receipts.Count(r => r.Code == "TEST-STOCK-FILE"));
        Assert.Contains(consumables.Receipts, r => r.Code == "TEST-STOCK-FILE" && string.IsNullOrEmpty(r.PurchaseOrderNumber) && r.Quantity == 3);
        await admin.SendAsync(new ImportConsumablesStockCommand(
            [Row(("consumable_code", "TEST-CHOOSEN-WH"), ("designation", "Câble test"), ("quantity", "1"))], "wh-main-01", "consumables:wh-main-01"));
        Assert.Equal("wh-main-01", (await ConsumablesAsync()).Items.Single(i => i.Code == "TEST-CHOOSEN-WH").WarehouseId);
        var zeroStock = await admin.SendAsync(new ImportConsumablesStockCommand(
            [Row(("consumable_code", "TEST-ZERO-STOCK"), ("designation", "Article stock nul"), ("quantity", "0"))], "wh-cons-02", "consumables:wh-cons-02"));
        Assert.Equal(1, zeroStock.Imported);
        consumables = await ConsumablesAsync();
        Assert.Equal(0m, consumables.Items.Single(i => i.Code == "TEST-ZERO-STOCK").StockQuantity);
        Assert.DoesNotContain(consumables.Receipts, r => r.Code == "TEST-ZERO-STOCK");
        var inventory = await admin.QueryAsync(new GetInventoryQuery());
        foreach (var code in new[] { "TEST-ZERO-MODAL", "TEST-ZERO-STOCK" })
        {
            Assert.Equal(0m, Assert.Single(inventory.MagasinConsumables, c => c.Code == code).StockQuantity);
        }

        // Import d'un B.C : TVA 19 %, remise 3 %, une seconde importation du même B.C est refusée.
        IReadOnlyDictionary<string, string> OrderRow(string code, string quantity, string price) => Row(
            ("consumable_code", code), ("designation", $"Article {code}"), ("quantity", quantity), ("unit_price", price));
        ImportPurchaseOrderCommand OrderImport() => new(
            [OrderRow("IMP-CONS-TEST-001", "2", "1000"), OrderRow("IMP-CONS-TEST-002", "3", "500")],
            "01/2026", null, "EURL SAFETY DISTRIBUTION", null, "19", "3", "wh-cons-02", null, "consumables:wh-cons-02");
        await admin.SendAsync(OrderImport());
        Assert.Equal(409, (await Assert.ThrowsAsync<BusinessRuleException>(() => admin.SendAsync(OrderImport()))).StatusCode);
        var purchaseOrder = Assert.Single(await host.QueryAsync<(string Id, string? ReferenceDate, string SupplierName, double VatRate, double DiscountRate)>(
            "SELECT id, reference_date, supplier_name, vat_rate, discount_rate FROM acquisition_orders WHERE kind = 'consumable' AND reference_number = '01/2026'"));
        Assert.Null(purchaseOrder.ReferenceDate);
        Assert.Equal(("EURL SAFETY DISTRIBUTION", 19d, 3d), (purchaseOrder.SupplierName, purchaseOrder.VatRate, purchaseOrder.DiscountRate));
        Assert.Equal((2L, 5d, 3500d), Assert.Single(await host.QueryAsync<(long, double, double)>(
            "SELECT COUNT(*), SUM(quantity), SUM(quantity * unit_price) FROM acquisition_order_lines WHERE order_id = @Id", new { purchaseOrder.Id })));
        Assert.Equal(4040.05d, await host.ScalarAsync<double>(
            "SELECT ROUND(SUM(total_including_tax), 2) FROM consumable_receipts WHERE acquisition_order_id = @Id", new { purchaseOrder.Id }));
        Assert.Equal("wh-cons-02", await host.ScalarAsync<string>("SELECT warehouse_id FROM consumables WHERE code = 'IMP-CONS-TEST-001'"));

        // O.M → C11 → bon de sortie pour du matériel déjà inscrit.
        var assets = (await admin.QueryAsync(new GetAcquisitionsQuery("equipment"))).AvailableEquipment
            .Where(e => e.InventoryNumber.StartsWith("TEST-")).OrderBy(e => e.InventoryNumber).ToList();
        Assert.Equal(3, assets.Count);
        async Task<string> CreateOrderAsync(string number, List<string> ids) => (await admin.SendAsync(new SaveMovementOrderCommand(new MovementOrderForm
        {
            ReferenceNumber = number, SupplierUnitId = TestData.ExternalUnit, ReceivingUnitId = "unit-root-01",
            ExistingEquipmentMode = true, ExistingEquipmentIds = ids,
        }))).Id!;
        var firstIds = assets.Take(2).Select(a => a.Id).ToList();
        var firstId = await CreateOrderAsync("OM-TEST-1", firstIds);
        var secondId = await CreateOrderAsync("OM-TEST-2", [assets[2].Id]);
        var firstC11 = (await admin.SendAsync(new GenerateC11Command(firstId, "2026-11-15"))).DocumentId!;
        await admin.SendAsync(new GenerateC11Command(secondId, "2026-11-15"));
        await admin.SendAsync(new ReceiveExitVoucherCommand(firstId, new ExitVoucherForm
        {
            ExitVoucherNumber = "BS-TEST-1", ExitVoucherDate = "2026-11-15", ExistingEquipmentIds = firstIds,
        }));
        await admin.SendAsync(new ReceiveExitVoucherCommand(secondId, new ExitVoucherForm
        {
            ExitVoucherNumber = "BS-TEST-2", ExitVoucherDate = "2026-11-15", ExistingEquipmentIds = [assets[2].Id],
        }));

        // Le C12 garde le nom du bénéficiaire au moment de la distribution.
        PersonForm Person(string lastName, string nameAr, string? id = null) => new()
        {
            Id = id, Matricule = "TEST-PERSON", LastName = lastName, FirstName = "Agent", FullNameAr = nameAr, OrganizationalUnitId = "unit-ci-01",
        };
        await admin.SendAsync(new SavePersonnelCommand(Person("Ancien", "المستلم الأصلي")));
        var personId = await host.ScalarAsync<string>("SELECT id FROM personnel WHERE matricule = 'TEST-PERSON'");
        var distribution = (await admin.SendAsync(new CreateDocumentCommand(new DocumentForm
        {
            Type = "C12", SourceUnitId = "unit-ci-01", TargetUnitId = "unit-ci-01", PersonnelId = personId,
            MovementKind = "distribution", EquipmentIds = [assets[0].Id],
        }))).Id!;
        await admin.SendAsync(new SavePersonnelCommand(Person("Nouveau", "المستلم الجديد", personId)));
        Assert.Equal("المستلم الأصلي", (await admin.QueryAsync(new GetDocumentQuery(distribution)))!.PersonnelFullNameAr);

        // Renommer l'ESG ne change pas les C11 et O.M déjà établis.
        await admin.SendAsync(new SaveStructureCommand(new StructureForm
        {
            Id = "unit-root-01", Code = "ESG", NameAr = "اسم جديد للمدرسة", NameFr = "Nouvelle école", IsAccountingEntity = false, IsActive = true,
        }));
        Assert.Equal("المدرسة العليا الحربية", (await admin.QueryAsync(new GetDocumentQuery(firstC11)))!.TargetUnitNameAr);
        Assert.Equal("المدرسة العليا الحربية", (await admin.QueryAsync(new GetAcquisitionsQuery("equipment"))).Orders.Single(o => o.Id == firstId).ReceivingUnitNameAr);

        // Changer la structure qui gère le magasin principal : confirmation puis transfert de la gestion du matériel.
        var warehouseForm = new WarehouseForm
        {
            Id = "wh-main-01", Code = "MAG-MAIN", NameAr = "المخزن الرئيسي", NameFr = "Magasin Principal", OrganizationalUnitId = "unit-test-new",
        };
        var transferPreview = await admin.SendAsync(new SaveWarehouseCommand(warehouseForm));
        Assert.True(transferPreview.RequiresConfirmation);
        Assert.Equal(3, transferPreview.AffectedEquipmentCount);
        Assert.False((await admin.SendAsync(new SaveWarehouseCommand(warehouseForm, true,
            transferPreview.PreviousUnitId, transferPreview.AffectedEquipmentCount))).RequiresConfirmation);

        Assert.Equal(3, await host.ScalarAsync<long>("SELECT COUNT(*) FROM equipment WHERE inventory_number LIKE 'TEST-%' AND accounting_unit_id = 'unit-test-new'"));
        Assert.Equal("unit-ci-01", await host.ScalarAsync<string>("SELECT custodian_unit_id FROM equipment WHERE id = @Id", new { assets[0].Id }));
        Assert.Equal(3, await host.ScalarAsync<long>("SELECT COUNT(*) FROM equipment_management_history"));
        Assert.Equal(2, await host.ScalarAsync<long>("SELECT COUNT(*) FROM accounting_document_lines WHERE document_id = @firstC11", new { firstC11 }));
        Assert.Equal("wh-cons-02", await host.ScalarAsync<string>("SELECT warehouse_id FROM consumables WHERE code = 'TEST-CONS'"));
    }
}
