using GEMI.IntegrationTests.Infrastructure;
using GEMI.Modules.Documents.Core.Features.Workflow;
using GEMI.SharedKernel.Security;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>
/// Portage de test-c12-cancel-reuse.mjs. Le script Node simulait l'annulation en SQL ; ici on passe par les vraies
/// commandes : annulation d'un C12, retour du matériel et du stock, réutilisation du numéro, suppression définitive.
/// </summary>
public sealed class C12CancelTests
{
    [Fact]
    public async Task Cancelling_a_C12_restores_stock_and_frees_its_number_for_reuse()
    {
        await using var host = await GemiTestHost.StartAsync();
        var person = await TestData.PersonAsync(host);
        var consumable = await TestData.ConsumableAsync(host, stock: 11);
        await using var admin = host.As(Roles.Admin);
        var year = DateTime.Now.Year;

        async Task<(string Id, string Equipment)> DistributeAsync(decimal consumableQuantity = 0)
        {
            var equipment = await TestData.EquipmentInStockAsync(host, "cat-eq-pcdesk", ("MONITOR", "Écran", $"MON-{Guid.NewGuid():N}"));
            var form = new DocumentForm
            {
                Type = "C12", SourceUnitId = TestData.AccountingUnit, TargetUnitId = TestData.ServiceUnit,
                PersonnelId = person, MovementKind = "distribution", EquipmentIds = [equipment],
            };
            if (consumableQuantity > 0) form.ConsumableQuantities[consumable] = consumableQuantity;
            return ((await admin.SendAsync(new CreateDocumentCommand(form))).Id!, equipment);
        }
        Task<string> NumberAsync(string id) => host.ScalarAsync<string>("SELECT number FROM accounting_documents WHERE id = @id", new { id });

        var first = await DistributeAsync();
        var second = await DistributeAsync(consumableQuantity: 2);
        var third = await DistributeAsync();
        Assert.Equal($"C12 01/{year}", await NumberAsync(first.Id));
        Assert.Equal($"C12 02/{year}", await NumberAsync(second.Id));
        Assert.Equal($"C12 03/{year}", await NumberAsync(third.Id));
        Assert.Equal(9d, await host.ScalarAsync<double>("SELECT stock_quantity FROM consumables WHERE id = @consumable", new { consumable }));

        await admin.SendAsync(new CancelDocumentCommand(second.Id));

        var cancelled = Assert.Single(await host.QueryAsync<(string Status, string Number, string CancelledOriginalNumber)>(
            "SELECT status, number, cancelled_original_number FROM accounting_documents WHERE id = @id", new { id = second.Id }));
        Assert.Equal("Cancelled", cancelled.Status);
        Assert.Equal($"C12 02/{year}", cancelled.CancelledOriginalNumber);
        Assert.Contains("_ANNULE_", cancelled.Number);
        Assert.Equal("InStock", await host.ScalarAsync<string>("SELECT logistic_state FROM equipment WHERE id = @id", new { id = second.Equipment }));
        Assert.Equal(0, await host.ScalarAsync<long>(
            "SELECT COUNT(*) FROM equipment_assignments WHERE document_id = @id AND effective_to IS NULL", new { id = second.Id }));
        Assert.Equal(0, await host.ScalarAsync<long>(
            "SELECT COUNT(*) FROM equipment_components WHERE c12_document_id = @id", new { id = second.Id }));
        Assert.Equal(11d, await host.ScalarAsync<double>("SELECT stock_quantity FROM consumables WHERE id = @consumable", new { consumable }));
        Assert.Equal(0, await host.ScalarAsync<long>("SELECT COUNT(*) FROM consumable_movements WHERE document_id = @id", new { id = second.Id }));

        // Le numéro libéré est réutilisé, puis la séquence reprend à 04.
        var reused = await DistributeAsync();
        Assert.Equal($"C12 02/{year}", await NumberAsync(reused.Id));
        var fourth = await DistributeAsync();
        Assert.Equal($"C12 04/{year}", await NumberAsync(fourth.Id));

        // Suppression définitive du document annulé.
        await admin.SendAsync(new DeleteCancelledDocumentCommand(second.Id));
        Assert.Equal(0, await host.ScalarAsync<long>("SELECT COUNT(*) FROM accounting_documents WHERE id = @id", new { id = second.Id }));
    }
}
