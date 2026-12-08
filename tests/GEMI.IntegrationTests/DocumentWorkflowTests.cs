using GEMI.IntegrationTests.Infrastructure;
using GEMI.Modules.Documents.Core.Features.Workflow;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Security;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>Portage de reference/next/scripts/test-c12-immediate.mjs.</summary>
public sealed class DocumentWorkflowTests
{
    [Fact]
    public async Task C12_is_executed_immediately_C11_is_approved_and_a_failed_C12_leaves_nothing()
    {
        await using var host = await GemiTestHost.StartAsync();
        var person = await TestData.PersonAsync(host);
        var equipment = await TestData.EquipmentInStockAsync(host);
        var consumable = await TestData.ConsumableAsync(host, stock: 10);
        await using var admin = host.As(Roles.Admin);

        // C12 de distribution : exécuté tout de suite, pas encore envoyé.
        var created = await admin.SendAsync(new CreateDocumentCommand(new DocumentForm
        {
            Type = "C12", SourceUnitId = TestData.AccountingUnit, TargetUnitId = TestData.ServiceUnit,
            PersonnelId = person, MovementKind = "distribution", EquipmentIds = [equipment],
            ConsumableQuantities = new() { [consumable] = 1 },
        }));
        var docId = created.Id!;
        var document = Assert.Single(await host.QueryAsync<(string Status, string? SentAt)>(
            "SELECT status, sent_at FROM accounting_documents WHERE id = @docId", new { docId }));
        Assert.Equal(("Executed", (string?)null), document);
        Assert.Equal(1, await host.ScalarAsync<long>("SELECT COUNT(*) FROM accounting_movements WHERE document_id = @docId", new { docId }));
        Assert.Equal(1, await host.ScalarAsync<long>("SELECT COUNT(*) FROM consumable_movements WHERE document_id = @docId", new { docId }));
        Assert.Equal(9d, await host.ScalarAsync<double>("SELECT stock_quantity FROM consumables WHERE id = @consumable", new { consumable }));
        Assert.Equal(person, await host.ScalarAsync<string>(
            "SELECT personnel_id FROM equipment_assignments WHERE equipment_id = @equipment AND effective_to IS NULL", new { equipment }));

        // Envoi.
        await admin.SendAsync(new MarkDocumentSentCommand(docId));
        Assert.NotNull(await host.ScalarAsync<string?>("SELECT sent_at FROM accounting_documents WHERE id = @docId", new { docId }));

        // C11 : approuvé tout de suite, puis envoyé.
        var c11 = await admin.SendAsync(new CreateDocumentCommand(new DocumentForm
        {
            Type = "C11", SourceUnitId = TestData.AccountingUnit, TargetUnitId = TestData.ServiceUnit,
            C11ExpectedLines = [new ExpectedLine { Designation = "Article de test", Quantity = "1" }],
        }));
        Assert.Equal("Approved", await host.ScalarAsync<string>("SELECT status FROM accounting_documents WHERE id = @id", new { id = c11.Id }));
        await admin.SendAsync(new MarkDocumentSentCommand(c11.Id!));

        // C12 impossible (stock insuffisant) : refusé (409) et rien n'est enregistré.
        var before = await host.ScalarAsync<long>("SELECT COUNT(*) FROM accounting_documents");
        var error = await Assert.ThrowsAsync<BusinessRuleException>(() => admin.SendAsync(new CreateDocumentCommand(new DocumentForm
        {
            Type = "C12", SourceUnitId = TestData.AccountingUnit, TargetUnitId = TestData.ServiceUnit,
            PersonnelId = person, MovementKind = "distribution", EquipmentIds = [],
            ConsumableQuantities = new() { [consumable] = 999999 },
        })));
        Assert.Equal(409, error.StatusCode);
        Assert.Equal(before, await host.ScalarAsync<long>("SELECT COUNT(*) FROM accounting_documents"));
    }
}
