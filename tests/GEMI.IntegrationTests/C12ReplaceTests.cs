using GEMI.IntegrationTests.Infrastructure;
using GEMI.Modules.Documents.Core.Features.Workflow;
using GEMI.SharedKernel.Security;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>
/// Demande utilisateur (2026-12-14) : modifier un C12 = émettre un nouveau C12 avec un nouveau numéro (articles
/// ajoutés ou retirés librement) en gardant l'ancien dans l'archive ; son numéro n'est plus réattribué.
/// </summary>
public sealed class C12ReplaceTests
{
    [Fact]
    public async Task Replacing_a_C12_issues_a_new_number_and_archives_the_old_one()
    {
        await using var host = await GemiTestHost.StartAsync();
        var person = await TestData.PersonAsync(host);
        var consumable = await TestData.ConsumableAsync(host, stock: 10);
        await using var admin = host.As(Roles.Admin);
        var year = DateTime.Now.Year;
        Task<string> EquipmentAsync() =>
            TestData.EquipmentInStockAsync(host, "cat-eq-pcdesk", ("MONITOR", "Écran", $"MON-{Guid.NewGuid():N}"));
        DocumentForm Form(params string[] equipment) => new()
        {
            Type = "C12", SourceUnitId = TestData.AccountingUnit, TargetUnitId = TestData.ServiceUnit,
            PersonnelId = person, MovementKind = "distribution", EquipmentIds = [.. equipment],
        };

        var kept = await EquipmentAsync();
        var removed = await EquipmentAsync();
        var added = await EquipmentAsync();
        var original = Form(kept, removed);
        original.ConsumableQuantities[consumable] = 3;
        var oldId = (await admin.SendAsync(new CreateDocumentCommand(original))).Id!;
        Assert.Equal(7d, await host.ScalarAsync<double>("SELECT stock_quantity FROM consumables WHERE id = @consumable", new { consumable }));

        var replacement = Form(kept, added);
        replacement.ConsumableQuantities[consumable] = 1;
        var result = await admin.SendAsync(new ReplaceC12Command(oldId, replacement));

        Assert.NotEqual(oldId, result.Id);
        Assert.Equal($"C12 02/{year}", result.Number);
        var old = Assert.Single(await host.QueryAsync<(string Status, string CancelledOriginalNumber, string Notes)>(
            "SELECT status, cancelled_original_number, notes FROM accounting_documents WHERE id = @oldId", new { oldId }));
        Assert.Equal("Cancelled", old.Status);
        Assert.Equal($"C12 01/{year}", old.CancelledOriginalNumber);
        Assert.Contains($"Remplacé par le C12 02/{year}", old.Notes);

        Task<string> StateAsync(string id) => host.ScalarAsync<string>("SELECT logistic_state FROM equipment WHERE id = @id", new { id });
        Assert.Equal("InStock", await StateAsync(removed));
        Assert.Equal("InService", await StateAsync(kept));
        Assert.Equal("InService", await StateAsync(added));
        Assert.Equal(2, await host.ScalarAsync<long>(
            "SELECT COUNT(*) FROM equipment_assignments WHERE document_id = @id AND effective_to IS NULL", new { id = result.Id }));
        Assert.Equal(9d, await host.ScalarAsync<double>("SELECT stock_quantity FROM consumables WHERE id = @consumable", new { consumable }));

        // L'archive ne peut pas être supprimée.
        await Assert.ThrowsAsync<GEMI.SharedKernel.Application.BusinessRuleException>(() => admin.SendAsync(new DeleteCancelledDocumentCommand(oldId)));

        // Le numéro de l'ancien C12 reste à l'archive : le C12 suivant prend 03, pas 01.
        var next = await admin.SendAsync(new CreateDocumentCommand(Form(await EquipmentAsync())));
        Assert.Equal($"C12 03/{year}", await host.ScalarAsync<string>("SELECT number FROM accounting_documents WHERE id = @id", new { id = next.Id }));
    }
}
