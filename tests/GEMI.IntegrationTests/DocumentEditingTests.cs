using System.Text.Json.Nodes;
using GEMI.Modules.Identite.Core.Security;
using GEMI.IntegrationTests.Infrastructure;
using GEMI.Modules.Acquisitions.Core.Features.Orders;
using GEMI.Modules.Documents.Core.Features.Registry;
using GEMI.Modules.Documents.Core.Features.Workflow;
using GEMI.Modules.Equipements.Contracts;
using GEMI.Modules.Maintenance.Core.Features.Cases;
using GEMI.Modules.Organisation.Core.Features.Settings;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Security;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>
/// Portage de test-document-editing.mjs : numéro C12 proposé, archivage d'une branche de structures, correction d'un
/// C11 autonome (y compris après envoi), cycle O.M → C11 → bon de sortie avec corrections, corrections d'un dossier de
/// maintenance (dépôt, C7, enlèvement) puis suppressions en cascade (C11, maintenance, O.M).
/// </summary>
public sealed class DocumentEditingTests
{
    private const string Password = "cascade-test-password";
    private const string Esg = "unit-root-01";
    private const string Dcnsi = TestData.ExternalUnit;

    [Fact]
    public async Task Documents_orders_and_maintenance_cases_remain_correctable_then_cascade_delete()
    {
        await using var host = await GemiTestHost.StartAsync();
        await host.ExecuteAsync("UPDATE users SET password_hash = @hash, must_change_password = 0 WHERE id = 'admin-user-id'",
            new { hash = Scrypt.Hash(Password) });
        await using var admin = host.As(Roles.Admin);
        var year = DateTime.Now.Year;

        // Numéro C12 proposé et vérification d'un numéro saisi.
        var preview = await admin.QueryAsync(new PreviewC12NumberQuery("distribution", false, null, null));
        Assert.Matches(@"^C12 \d+/\d{4}$", preview.Suggested);
        var taken = $"C12 77/{year}";
        await host.ExecuteAsync("INSERT INTO accounting_documents (id, type, number, status) VALUES ('test-number-taken', 'C12', @taken, 'Executed')", new { taken });
        Assert.False((await admin.QueryAsync(new PreviewC12NumberQuery("distribution", false, taken, null))).Available);
        Assert.True((await admin.QueryAsync(new PreviewC12NumberQuery("distribution", false, $"78/{year}", null))).Available);

        // Archiver une structure archive aussi ses sous-structures.
        await host.ExecuteAsync("""
            INSERT INTO organizational_units (id, code, name, parent_id) VALUES
              ('test-branch', 'TEST-BRANCH', 'Test branch', 'unit-root-01'),
              ('test-child', 'TEST-CHILD', 'Test child', 'test-branch')
            """);
        await admin.SendAsync(new ArchiveStructureCommand("test-branch"));
        Assert.Equal(2, await host.ScalarAsync<long>(
            "SELECT COUNT(*) FROM organizational_units WHERE id IN ('test-branch', 'test-child') AND is_active = 0"));
        var internalUnit = await host.ScalarAsync<string>(
            "SELECT id FROM organizational_units WHERE parent_id IS NOT NULL AND is_active = 1 LIMIT 1");

        // C11 autonome puis correction (edit_standalone).
        DocumentForm StandaloneC11(string title, string date, string designation, int quantity, string number = "") => new()
        {
            Type = "C11", Number = number, Title = title, C11DocumentDate = date, SourceUnitId = Dcnsi, TargetUnitId = Esg,
            C11ExpectedLines = [new ExpectedLine { Designation = designation, Quantity = quantity.ToString() }],
        };
        var standalone = (await admin.SendAsync(new CreateDocumentCommand(StandaloneC11("Essai C11", "2026-11-17", "Clavier", 1)))).Id!;
        await admin.SendAsync(new EditStandaloneDocumentCommand(standalone,
            StandaloneC11("Essai C11 corrigé", "2026-11-18", "Souris", 3, "C11 77/2026")));
        var standaloneRow = Assert.Single(await host.QueryAsync<(string Number, string Title, string IssuedAt)>(
            "SELECT number, title, issued_at FROM accounting_documents WHERE id = @standalone", new { standalone }));
        Assert.Equal("C11 77/2026", standaloneRow.Number);
        Assert.Equal("Essai C11 corrigé", standaloneRow.Title);
        Assert.StartsWith("2026-11-18", standaloneRow.IssuedAt);
        var snapshot = JsonNode.Parse(await host.ScalarAsync<string>(
            "SELECT payload_json FROM accounting_document_snapshots WHERE document_id = @standalone", new { standalone }))!;
        var expectedLine = Assert.Single(snapshot["c11_expected_lines"]!.AsArray())!;
        Assert.Equal("Souris", (string?)expectedLine["designation"]);
        Assert.Equal(3m, decimal.Parse(expectedLine["quantity"]!.ToString()));
        Assert.Equal("", (string?)expectedLine["serial_number"]);

        // O.M : la structure destinataire doit être une structure principale (pas une sous-structure).
        MovementOrderForm Order(string? id = null, string reference = "OM-EDIT-TEST", string receiving = Esg, string? lineId = null, decimal quantity = 2) => new()
        {
            Id = id, ReferenceNumber = reference, SupplierUnitId = Dcnsi, ReceivingUnitId = receiving,
            Lines = [new ExpectedLineForm { Id = lineId, Designation = "Clavier", Quantity = quantity }],
        };
        Assert.Equal(400, (await Assert.ThrowsAsync<BusinessRuleException>(
            () => admin.SendAsync(new SaveMovementOrderCommand(Order(receiving: internalUnit))))).StatusCode);
        var orderId = (await admin.SendAsync(new SaveMovementOrderCommand(Order()))).Id!;
        async Task<AcquisitionOrderRow> LoadOrderAsync() =>
            (await admin.QueryAsync(new GetAcquisitionsQuery("equipment"))).Orders.Single(o => o.Id == orderId);
        var order = await LoadOrderAsync();
        var lineId = order.Lines[0].Id;

        await admin.SendAsync(new GenerateC11Command(orderId, "2026-11-17"));
        await admin.SendAsync(new SaveMovementOrderCommand(Order(orderId, "OM-EDIT-TEST-2", lineId: lineId, quantity: 3)));
        await admin.SendAsync(new UpdateC11Command(orderId, new C11EditForm
        {
            DocumentNumber = "C11 88/2026", DocumentDate = "2026-11-18",
            Lines = [new ExpectedLineForm { Id = lineId, Designation = "Clavier", Quantity = 2 }],
        }));
        order = await LoadOrderAsync();
        Assert.Equal(2m, order.Lines[0].Quantity);
        Assert.Equal("C11 88/2026", order.C11Number);

        // Bon de sortie : deux claviers, le premier avec deux composants.
        var category = await host.ScalarAsync<string>("SELECT id FROM equipment_categories WHERE code = 'PERIPHERALS'");
        Assert.False(string.IsNullOrEmpty(category));
        await admin.SendAsync(new ReceiveExitVoucherCommand(orderId, new ExitVoucherForm
        {
            ExitVoucherNumber = "BS-EDIT-TEST", ExitVoucherDate = "2026-11-18", LocationId = TestData.MainLocation,
            Equipment = new[] { 1, 2 }.Select(n => new ExitVoucherEquipmentForm
            {
                LineId = lineId, CategoryId = category, Designation = "Clavier", InventoryNumber = $"INV-EDIT-TEST-{n}", SerialNumber = "MODEL-KB-01",
                Components = n == 1
                    ? [
                        new AcquiredComponentInput { ComponentType = "KEYBOARD", Designation = "Clavier USB", SerialNumber = "COMP-EDIT-KB-01" },
                        new AcquiredComponentInput { ComponentType = "MOUSE", Designation = "Souris USB", SerialNumber = "COMP-EDIT-MOUSE-01" },
                    ]
                    : new List<AcquiredComponentInput>(),
            }).ToList(),
        }));
        // Next.js accepte un update_c11 sans « lines » (lignes inchangées) ; la fenêtre .NET renvoie toujours les lignes affichées.
        await admin.SendAsync(new UpdateC11Command(orderId, new C11EditForm
        {
            DocumentNumber = "C11 89/2026", DocumentDate = "2026-11-18",
            Lines = [new ExpectedLineForm { Id = lineId, Designation = "Clavier", Quantity = 2 }],
        }));
        Assert.Equal(["C11 89/2026"], await host.QueryAsync<string>(
            "SELECT DISTINCT document_number FROM accounting_movements WHERE document_id = @id", new { id = order.C11DocumentId }));
        order = await LoadOrderAsync();
        Assert.Equal(2, order.ReceivedEquipment.Count);
        Assert.Equal(2, order.ReceivedEquipment[0].Components.Count);

        // Modifier le bon de sortie : inventaire, modèle, composant modifié et composant ajouté.
        static AcquiredComponentInput Component(ReceivedComponentRow c) => new()
        {
            Id = c.Id, ComponentType = c.ComponentType, CategoryId = c.CategoryId, Designation = c.Designation, Brand = c.Brand,
            Model = c.Model, SerialNumber = c.SerialNumber, InventoryNumber = c.InventoryNumber, Quantity = c.Quantity, Notes = c.Notes,
        };
        static ReceivedEquipmentEdit Edit(ReceivedEquipmentRow row) => new()
        {
            Id = row.Id, InventoryNumber = row.InventoryNumber, Designation = row.Designation ?? "", Brand = row.Brand ?? "",
            Model = row.Model ?? "", SerialNumber = row.SerialNumber ?? "", Components = row.Components.Select(Component).ToList(),
        };
        var edits = order.ReceivedEquipment.Select(Edit).ToList();
        edits[0].InventoryNumber = "INV-EDIT-TEST-A";
        edits[0].Model = "KB-A";
        edits[0].Components[0].Model = "EDITED-KB";
        edits[0].Components.Add(new AcquiredComponentInput { ComponentType = "POWER_ADAPTER", Designation = "Chargeur", SerialNumber = "COMP-EDIT-CHARGER-01" });
        await admin.SendAsync(new UpdateExitVoucherCommand(orderId, new ExitVoucherEditForm
        {
            ExitVoucherNumber = "BS-EDIT-TEST-2", ExitVoucherDate = "2026-11-19", Equipment = edits,
        }));
        Assert.Equal("KB-A", await host.ScalarAsync<string>("SELECT model FROM equipment WHERE inventory_number = 'INV-EDIT-TEST-A'"));
        Assert.Equal(3, await host.ScalarAsync<long>(
            "SELECT COUNT(*) FROM equipment_components WHERE equipment_id = (SELECT id FROM equipment WHERE inventory_number = 'INV-EDIT-TEST-A')"));
        Assert.Equal("EDITED-KB", await host.ScalarAsync<string>("SELECT model FROM equipment_components WHERE serial_number = 'COMP-EDIT-KB-01'"));

        // Retirer un matériel du bon de sortie : l'ordre redevient partiellement reçu.
        order = await LoadOrderAsync();
        await admin.SendAsync(new UpdateExitVoucherCommand(orderId, new ExitVoucherEditForm
        {
            ExitVoucherNumber = order.ExitVoucherNumber ?? "", Equipment = order.ReceivedEquipment.Skip(1).Select(Edit).ToList(),
            RemoveEquipmentIds = [order.ReceivedEquipment[0].Id],
        }));
        Assert.Equal(0, await host.ScalarAsync<long>("SELECT COUNT(*) FROM equipment WHERE inventory_number = 'INV-EDIT-TEST-A'"));
        order = await LoadOrderAsync();
        Assert.Equal("PartiallyReceived", order.Status);

        // Ajout d'un article puis d'un accessoire sur le même bon de sortie.
        await admin.SendAsync(new ReceiveExitVoucherCommand(orderId, new ExitVoucherForm
        {
            ExitVoucherNumber = "BS-EDIT-TEST-2", LocationId = TestData.MainLocation,
            Equipment = [new ExitVoucherEquipmentForm { LineId = lineId, CategoryId = category, Designation = "Clavier", InventoryNumber = "INV-EDIT-TEST-NEW", SerialNumber = "MODEL-KB-01" }],
        }));
        Assert.Equal(1, await host.ScalarAsync<long>("SELECT COUNT(*) FROM equipment WHERE inventory_number = 'INV-EDIT-TEST-NEW'"));
        await admin.SendAsync(new ReceiveExitVoucherCommand(orderId, new ExitVoucherForm
        {
            ExitVoucherNumber = "BS-EDIT-TEST-2", Consumables = [new ExitVoucherConsumableForm { Designation = "Sacoche de test", Quantity = 3 }],
        }));
        order = await LoadOrderAsync();
        var consumableLine = Assert.Single(order.ReceivedConsumables);
        await admin.SendAsync(new UpdateExitVoucherCommand(orderId, new ExitVoucherEditForm
        {
            ExitVoucherNumber = "BS-EDIT-TEST-2", Equipment = order.ReceivedEquipment.Select(Edit).ToList(),
            Consumables = [(consumableLine.Id, 2m)],
        }));
        Assert.Equal(2d, await host.ScalarAsync<double>("SELECT stock_quantity FROM consumables WHERE id = @id", new { id = consumableLine.ConsumableId }));

        // Maintenance : dépôt, correction, envoi externe (C7), correction du C7, réparation, correction de l'enlèvement.
        var maintained = await host.ScalarAsync<string>("SELECT id FROM equipment WHERE inventory_number = 'INV-EDIT-TEST-NEW'");
        var caseId = (await admin.SendAsync(new DepositEquipmentCommand(new DepositForm
        {
            EquipmentId = maintained, FaultDescription = "Panne initiale", DepositedAt = "2026-11-17",
        }))).CaseId!;
        var caseForm = new CaseForm
        {
            DepositNumber = "DEP-EDIT-01", DepositedAt = "2026-11-18", FaultDescription = "Panne corrigée",
            Designation = "Clavier corrigé", SerialNumber = "MODEL-KB-02",
        };
        await admin.SendAsync(new EditMaintenanceCaseCommand(caseId, caseForm));
        var deposit = Assert.Single(await host.QueryAsync<(string DepositNumber, string Override)>(
            "SELECT deposit_number, equipment_designation_override FROM maintenance_cases WHERE id = @caseId", new { caseId }));
        Assert.Equal(("DEP-EDIT-01", "Clavier corrigé"), deposit);

        var c7 = (await admin.SendAsync(new SendExternalCommand(caseId, new CaseForm
        {
            ExternalReason = "Diagnostic approfondi", ExternalService = "Atelier externe", ExternalSentAt = "2026-11-19",
        }))).DocumentId!;
        caseForm.DepositNumber = "DEP-EDIT-02";
        caseForm.C7Number = "C7-EDIT-01";
        caseForm.ExternalSentAt = "2026-11-20";
        caseForm.ExternalService = "Atelier corrigé";
        caseForm.ExternalReason = "Réparation corrigée";
        await admin.SendAsync(new EditMaintenanceCaseCommand(caseId, caseForm));
        Assert.Equal("C7-EDIT-01", await host.ScalarAsync<string>("SELECT number FROM accounting_documents WHERE id = @c7", new { c7 }));
        Assert.Equal("Clavier corrigé", await host.ScalarAsync<string>("SELECT nomenclature FROM accounting_document_lines WHERE document_id = @c7", new { c7 }));

        await admin.SendAsync(new ExternalRepairedCommand(caseId, new CaseForm
        {
            ExternalWork = "Pièce remplacée", Validated = true, ExternalReturnAt = "2026-11-21", PickupAt = "2026-11-21",
        }));
        caseForm.ExternalWork = "Pièce remplacée";
        caseForm.ExternalReturnAt = "2026-11-21";
        caseForm.PickupNumber = "ENL-EDIT-01";
        caseForm.PickupAt = "2026-11-22";
        caseForm.InterventionSummary = "Pièce et câble remplacés";
        await admin.SendAsync(new EditMaintenanceCaseCommand(caseId, caseForm));
        Assert.Equal("ENL-EDIT-01", await host.ScalarAsync<string>("SELECT pickup_number FROM maintenance_cases WHERE id = @caseId", new { caseId }));

        // Un document envoyé reste corrigeable par un gestionnaire de documents.
        await admin.SendAsync(new MarkDocumentSentCommand(standalone));
        await admin.SendAsync(new EditStandaloneDocumentCommand(standalone,
            StandaloneC11("Essai C11 corrigé après envoi", "2026-11-19", "Souris", 4, "C11 77/2026")));

        // Suppression sécurisée d'un C11 autonome, même envoyé.
        await admin.SendAsync(new DeleteDocumentCascadeCommand(standalone, "C11 77/2026", "Test de suppression en cascade", Password));
        Assert.Equal(0, await host.ScalarAsync<long>("SELECT COUNT(*) FROM accounting_documents WHERE id = @standalone", new { standalone }));

        // La suppression du dossier de maintenance retire dépôt, C7 et intervention, puis rétablit le matériel.
        await admin.SendAsync(new DeleteMaintenanceCaseCommand(caseId, "Test cascade maintenance"));
        Assert.Equal(0, await host.ScalarAsync<long>("SELECT COUNT(*) FROM maintenance_cases WHERE id = @caseId", new { caseId }));
        Assert.Equal(0, await host.ScalarAsync<long>("SELECT COUNT(*) FROM accounting_documents WHERE id = @c7", new { c7 }));
        Assert.Equal(("Functional", "InStock"), Assert.Single(await host.QueryAsync<(string, string)>(
            "SELECT technical_state, logistic_state FROM equipment WHERE id = @maintained", new { maintained })));

        // Supprimer l'O.M retire aussi son C11, le bon de sortie, le matériel créé et le stock reçu.
        var c11 = order.C11DocumentId;
        await admin.SendAsync(new DeleteMovementOrderCommand(orderId, "Test cascade O.M"));
        Assert.Equal(0, await host.ScalarAsync<long>("SELECT COUNT(*) FROM acquisition_orders WHERE id = @orderId", new { orderId }));
        Assert.Equal(0, await host.ScalarAsync<long>("SELECT COUNT(*) FROM accounting_documents WHERE id = @c11", new { c11 }));
        Assert.Equal(0, await host.ScalarAsync<long>(
            "SELECT COUNT(*) FROM equipment WHERE inventory_number IN ('INV-EDIT-TEST-2', 'INV-EDIT-TEST-NEW')"));
        Assert.Equal(0d, await host.ScalarAsync<double>("SELECT stock_quantity FROM consumables WHERE id = @id", new { id = consumableLine.ConsumableId }));
    }
}
