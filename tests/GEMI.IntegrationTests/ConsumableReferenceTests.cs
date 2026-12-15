using GEMI.IntegrationTests.Infrastructure;
using GEMI.Modules.Documents.Core.Features.Workflow;
using GEMI.SharedKernel.Catalog;
using GEMI.SharedKernel.Security;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>Retours utilisateur : la référence fabricant d'un consommable suit sa désignation sur le C12.</summary>
public sealed class ConsumableReferenceTests
{
    [Fact]
    public void Reference_is_appended_once_to_the_designation()
    {
        Assert.Equal("Toner HP 83A — CF283A", ConsumableReference.WithDesignation("Toner HP 83A", """{"reference":"CF283A"}"""));
        Assert.Equal("Toner CF283A", ConsumableReference.WithDesignation("Toner CF283A", """{"reference":"cf283a"}"""));
        Assert.Equal("Toner HP 83A", ConsumableReference.WithDesignation("Toner HP 83A", """{"manufacturer":"HP"}"""));
        Assert.Equal("Toner HP 83A", ConsumableReference.WithDesignation("Toner HP 83A", null));
    }

    [Fact]
    public async Task C12_consumable_line_shows_designation_with_manufacturer_reference()
    {
        await using var host = await GemiTestHost.StartAsync();
        var person = await TestData.PersonAsync(host);
        var consumable = await TestData.ConsumableAsync(host, stock: 5);
        await host.ExecuteAsync("""UPDATE consumables SET designation = 'Toner HP 83A', metadata_json = '{"reference":"CF283A"}' WHERE id = @consumable""", new { consumable });
        await using var admin = host.As(Roles.Admin);
        var form = new DocumentForm
        {
            Type = "C12", SourceUnitId = TestData.AccountingUnit, TargetUnitId = TestData.ServiceUnit,
            PersonnelId = person, MovementKind = "distribution",
        };
        form.ConsumableQuantities[consumable] = 2;
        var id = (await admin.SendAsync(new CreateDocumentCommand(form))).Id!;
        Assert.Equal("Toner HP 83A — CF283A", await host.ScalarAsync<string>(
            "SELECT nomenclature FROM accounting_document_lines WHERE document_id = @id AND consumable_id = @consumable", new { id, consumable }));
    }
}
