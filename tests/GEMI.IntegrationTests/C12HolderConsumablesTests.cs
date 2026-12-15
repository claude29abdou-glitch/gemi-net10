using GEMI.IntegrationTests.Infrastructure;
using GEMI.Modules.Documents.Core.Features.Workflow;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Security;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>
/// Demande utilisateur (2026-12-15) : une réintégration ou une réaffectation reprend tout le C12, matériel et
/// consommables. La réaffectation transfère la dotation sans toucher au stock ; la réintégration la rend au magasin.
/// </summary>
public sealed class C12HolderConsumablesTests
{
    [Fact]
    public async Task Reassignment_and_restitution_carry_consumables()
    {
        await using var host = await GemiTestHost.StartAsync();
        var first = await TestData.PersonAsync(host, lastName: "Premier");
        var second = await TestData.PersonAsync(host, lastName: "Second");
        var consumable = await TestData.ConsumableAsync(host, stock: 10);
        var equipment = await TestData.EquipmentInStockAsync(host, "cat-eq-pcdesk", ("MONITOR", "Écran", $"MON-{Guid.NewGuid():N}"));
        await using var admin = host.As(Roles.Admin);
        DocumentForm Form(string kind, string person, decimal quantity) => new()
        {
            Type = "C12", SourceUnitId = TestData.AccountingUnit, TargetUnitId = TestData.ServiceUnit,
            PersonnelId = person, MovementKind = kind, EquipmentIds = [equipment],
            ConsumableQuantities = new Dictionary<string, decimal> { [consumable] = quantity },
        };
        Task<double> StockAsync() => host.ScalarAsync<double>("SELECT stock_quantity FROM consumables WHERE id = @consumable", new { consumable });
        Task<double> HeldAsync(string person) => host.ScalarAsync<double>(
            "SELECT -COALESCE(SUM(quantity), 0) FROM consumable_movements WHERE consumable_id = @consumable AND personnel_id = @person",
            new { consumable, person });

        await admin.SendAsync(new CreateDocumentCommand(Form("distribution", first, 5)));
        Assert.Equal(5d, await StockAsync());

        // Réaffectation : plus que la dotation du détenteur est refusé.
        var tooMuch = Form("reassignment", second, 6);
        tooMuch.SourcePersonnelId = first;
        await Assert.ThrowsAsync<BusinessRuleException>(() => admin.SendAsync(new CreateDocumentCommand(tooMuch)));

        var reassignment = Form("reassignment", second, 3);
        reassignment.SourcePersonnelId = first;
        await admin.SendAsync(new CreateDocumentCommand(reassignment));
        Assert.Equal(5d, await StockAsync());
        Assert.Equal(2d, await HeldAsync(first));
        Assert.Equal(3d, await HeldAsync(second));
        Assert.Equal(second, await host.ScalarAsync<string>(
            "SELECT personnel_id FROM equipment_assignments WHERE equipment_id = @equipment AND effective_to IS NULL", new { equipment }));

        // Réintégration du nouveau bénéficiaire : matériel et consommables reviennent au magasin.
        await admin.SendAsync(new CreateDocumentCommand(Form("restitution", second, 3)));
        Assert.Equal(8d, await StockAsync());
        Assert.Equal(0d, await HeldAsync(second));
        Assert.Equal("InStock", await host.ScalarAsync<string>("SELECT logistic_state FROM equipment WHERE id = @equipment", new { equipment }));
    }
}
