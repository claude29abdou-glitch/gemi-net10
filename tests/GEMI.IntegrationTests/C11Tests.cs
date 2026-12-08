using System.Text.Json.Nodes;
using GEMI.IntegrationTests.Infrastructure;
using GEMI.Modules.Documents.Core.Features.Registry;
using GEMI.Modules.Documents.Core.Features.Workflow;
using GEMI.Modules.Documents.Web.Components;
using GEMI.Modules.Equipements.Core.Features.Entry;
using GEMI.Modules.Equipements.Core.Features.Registry;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Security;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>Portage de test-c11-batch.mjs, test-c11-reform.mjs et test-c11-print-lines.mjs.</summary>
public sealed class C11Tests
{
    [Fact]
    public async Task Batch_C11_creates_traceable_equipment_and_rolls_back_on_a_duplicate_serial()
    {
        await using var host = await GemiTestHost.StartAsync();
        await using var admin = host.As(Roles.Admin);
        var shared = new C11SharedForm
        {
            DocumentDate = "2026-11-07", MovementOrderNumber = "OM-TEST-1",
            AccountingUnitId = TestData.AccountingUnit, CustodianUnitId = TestData.ServiceUnit, LocationId = TestData.MainLocation,
        };

        var created = await admin.SendAsync(new CreateC11BatchCommand(shared,
        [
            new C11ItemForm
            {
                CategoryId = "cat-eq-pcdesk", Designation = "Batch HP", Brand = "HP", Model = "Pro", SerialNumber = "HP-1",
                Components =
                [
                    new ComponentForm { ComponentType = "SYSTEM_UNIT", Designation = "الوحدة المركزية", SerialNumber = "CASE-1" },
                    new ComponentForm { ComponentType = "MONITOR", Designation = "الشاشة", Brand = "LG", Model = "24MP", SerialNumber = "MON-1" },
                    new ComponentForm { ComponentType = "STORAGE_DRIVE", Designation = "قرص SSD", Brand = "Samsung", SerialNumber = "SSD-1" },
                ],
            },
            new C11ItemForm { CategoryId = "cat-eq-pcdesk", Designation = "Batch HP", Brand = "HP", Model = "Pro", SerialNumber = "HP-2" },
            new C11ItemForm { CategoryId = "cat-eq-displays", Designation = "Batch LG", Brand = "LG", Model = "Ultra", SerialNumber = "LG-1", InventoryNumber = "INV-CUSTOM-1" },
        ]));

        Assert.Equal(3, created.EquipmentIds.Distinct().Count());
        var doc = new { id = created.DocumentId };
        Assert.Equal(3, await host.ScalarAsync<long>("SELECT COUNT(*) FROM accounting_document_lines WHERE document_id = @id", doc));
        Assert.Equal(3, await host.ScalarAsync<long>("SELECT COUNT(*) FROM accounting_movements WHERE document_id = @id", doc));
        var ids = new { ids = created.EquipmentIds };
        Assert.Equal(3, await host.ScalarAsync<long>("SELECT COUNT(*) FROM equipment WHERE id IN @ids", ids));
        Assert.Equal(2, await host.ScalarAsync<long>("SELECT COUNT(*) FROM equipment WHERE id IN @ids AND inventory_number LIKE 'INV-2026-%'", ids));
        Assert.Equal(3, await host.ScalarAsync<long>(
            "SELECT COUNT(*) FROM equipment_components WHERE equipment_id = @id AND is_active = 1", new { id = created.EquipmentIds[0] }));

        // Recherche par N° de série d'un composant.
        var search = await admin.QueryAsync(new GetEquipmentListQuery(new EquipmentFilter(Search: "SSD-1")));
        var found = Assert.Single(search.Items, i => i.Id == created.EquipmentIds[0]);
        Assert.Equal(3, JsonNode.Parse(found.ComponentsJson!)!.AsArray().Count);

        // N° de série en double (composant et matériel) : refusé (409), rien n'est enregistré.
        var documents = await host.ScalarAsync<long>("SELECT COUNT(*) FROM accounting_documents");
        var equipment = await host.ScalarAsync<long>("SELECT COUNT(*) FROM equipment");
        var error = await Assert.ThrowsAsync<BusinessRuleException>(() => admin.SendAsync(new CreateC11BatchCommand(
            new C11SharedForm { DocumentDate = "2026-11-07", AccountingUnitId = TestData.AccountingUnit, CustodianUnitId = TestData.AccountingUnit, LocationId = TestData.MainLocation },
            [
                new C11ItemForm
                {
                    CategoryId = "cat-eq-pcdesk", Designation = "Duplicate 1",
                    Components = [new ComponentForm { ComponentType = "STORAGE_DRIVE", Designation = "قرص", SerialNumber = "DUP-1" }],
                },
                new C11ItemForm { CategoryId = "cat-eq-displays", Designation = "Duplicate 2", SerialNumber = "DUP-1" },
            ])));
        Assert.Equal(409, error.StatusCode);
        Assert.Equal(documents, await host.ScalarAsync<long>("SELECT COUNT(*) FROM accounting_documents"));
        Assert.Equal(equipment, await host.ScalarAsync<long>("SELECT COUNT(*) FROM equipment"));
    }

    [Fact]
    public async Task Reform_C11_requires_quantity_one_and_a_serial_which_is_kept_for_the_official_form()
    {
        await using var host = await GemiTestHost.StartAsync();
        await using var admin = host.As(Roles.Admin);
        DocumentForm Reform(string quantity, string serial) => new()
        {
            Type = "C11", Title = "Réforme ESG → DCNSI", C11Operation = "reform", C11DocumentDate = "2026-11-15",
            SourceUnitId = TestData.AccountingUnit, TargetUnitId = TestData.ExternalUnit,
            C11ExpectedLines = [new ExpectedLine { Designation = "Serveur rackable HP", Quantity = quantity, SerialNumber = serial }],
        };

        Assert.Equal(400, (await Assert.ThrowsAsync<BusinessRuleException>(() => admin.SendAsync(new CreateDocumentCommand(Reform("2", "HP-REF-001"))))).StatusCode);
        Assert.Equal(400, (await Assert.ThrowsAsync<BusinessRuleException>(() => admin.SendAsync(new CreateDocumentCommand(Reform("1", ""))))).StatusCode);

        var created = await admin.SendAsync(new CreateDocumentCommand(Reform("1", "HP-REF-001")));
        var snapshot = JsonNode.Parse(await host.ScalarAsync<string>(
            "SELECT payload_json FROM accounting_document_snapshots WHERE document_id = @id", new { id = created.Id }))!;
        Assert.Equal("reform", (string?)snapshot["c11_operation"]);
        var line = Assert.Single(snapshot["c11_expected_lines"]!.AsArray())!;
        Assert.Equal("Serveur rackable HP", (string?)line["designation"]);
        Assert.Equal("HP-REF-001", (string?)line["serial_number"]);
        Assert.Equal("1", line["quantity"]!.ToJsonString().Trim('"'));
    }

    [Fact]
    public void Printed_C11_groups_identical_articles_except_for_reform_and_acquisition()
    {
        static DocumentItem Item(string name, string code, string details, string serial) => new()
        {
            Nomenclature = name, ArticleCode = code, MaterialDetails = details, SerialNumber = serial,
            QuantityRequested = 1, QuantityDelivered = 1, Id = serial,
        };
        DocumentItem[] items =
        [
            Item("Micro-ordinateur", "PC", "HP - ProDesk - SN-001", "SN-001"),
            Item("Micro-ordinateur", "PC", "HP - ProDesk - SN-002", "SN-002"),
            Item("Imprimante", "PR", "Canon - SN-003", "SN-003"),
        ];
        static DocumentRow Doc(string snapshot, IReadOnlyList<DocumentItem> lines) =>
            new() { Type = "C11", Snapshot = DocumentSnapshot.Parse(snapshot), Items = lines };

        var summary = DocumentView.PrintableC11Lines(Doc("""{"c11_operation":"receipt"}""", items));
        Assert.Equal(2, summary.Count);
        Assert.Equal("2", summary[0].QuantityRequested);
        Assert.Equal("2", summary[0].QuantityDelivered);
        Assert.Equal("2", summary[0].QuantityInvoiced);
        Assert.True(string.IsNullOrEmpty(summary[0].SerialNumber));
        Assert.Equal("HP - ProDesk", summary[0].MaterialDetails);
        Assert.Equal("1", summary[1].QuantityRequested);
        Assert.DoesNotContain(summary, l => (l.MaterialDetails ?? "").Contains("SN-") || (l.SerialNumber ?? "").Contains("SN-"));

        var reform = DocumentView.PrintableC11Lines(Doc("""{"c11_operation":"reform"}""", items));
        Assert.Equal(3, reform.Count);
        Assert.Equal("SN-001", reform[0].SerialNumber);
        Assert.Equal("SN-002", reform[1].SerialNumber);

        var manual = DocumentView.PrintableC11Lines(Doc(
            """{"c11_operation":"reform","c11_expected_lines":[{"designation":"Serveur","quantity":1,"serial_number":"SERVER-7"}]}""", []));
        Assert.Equal("SERVER-7", manual[0].SerialNumber);

        var acquisition = DocumentView.PrintableC11Lines(Doc(
            """{"acquisition_order_id":"order-1","c11_expected_lines":[{"designation":"Écran","quantity":5,"quantity_delivered":0}]}""", []));
        Assert.Equal("5", acquisition[0].QuantityRequested);
        Assert.Equal("", acquisition[0].QuantityDelivered);
    }
}
