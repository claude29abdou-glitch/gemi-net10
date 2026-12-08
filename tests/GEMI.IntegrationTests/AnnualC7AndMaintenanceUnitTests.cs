using GEMI.IntegrationTests.Infrastructure;
using GEMI.Modules.Documents.Contracts;
using GEMI.Modules.Maintenance.Core.Features.Cases;
using GEMI.SharedKernel.Security;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>Portage de test-annual-c7-and-maintenance-unit.mjs.</summary>
public sealed class AnnualC7AndMaintenanceUnitTests
{
    [Fact]
    public async Task C7_numbers_restart_each_year_and_ignore_legacy_numbers()
    {
        await using var host = await GemiTestHost.StartAsync();
        await host.ExecuteAsync("""
            INSERT INTO accounting_documents (id, type, number, status) VALUES
              ('one', 'C7', 'C7 01/2026', 'Approved'),
              ('old', 'C7', '070123', 'Approved')
            """);
        await using var admin = host.As(Roles.Admin);
        Task<string> NextAsync(int year) => admin.RunAsync(sp => sp.GetRequiredService<IDocumentsApi>().NextAnnualNumberAsync("C7", year));
        Assert.Equal("C7 02/2026", await NextAsync(2026));
        Assert.Equal("C7 01/2027", await NextAsync(2027));
    }

    [Fact]
    public void The_internal_IT_division_is_the_default_maintenance_unit()
    {
        var units = new[]
        {
            new MaintenanceUnitOption { Id = "maintenance", Code = "BGM", NameFr = "Bureau gestion et maintenance" },
            new MaintenanceUnitOption
            {
                Id = "division", Code = "DIV.INFO", NameFr = "Division informatique et documentation",
                IsAccountingEntity = true, ParentId = "direction",
            },
        };
        Assert.Equal("division", MaintenanceUnits.PreferredInternal(units)?.Id);
    }
}
