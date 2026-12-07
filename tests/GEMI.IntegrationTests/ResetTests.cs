using GEMI.IntegrationTests.Infrastructure;
using GEMI.Modules.Identite.Core.Maintenance;
using GEMI.Modules.Identite.Core.Security;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Security;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>
/// Étape 1 : la réinitialisation (resetDatabaseToFactory de lib/db.js) vide le matériel, les consommables et les documents,
/// garde comptes, structure, catégories et paramètres, puis remet les données de départ.
/// </summary>
public sealed class ResetTests
{
    [Fact]
    public async Task Reset_clears_stock_and_documents_but_keeps_accounts_and_reference_data()
    {
        await using var host = await GemiTestHost.StartAsync();
        await host.ExecuteAsync("UPDATE users SET password_hash = @hash, must_change_password = 0 WHERE id = 'admin-user-id'",
            new { hash = Scrypt.Hash("Admin-2026") });
        await host.ExecuteAsync("""
            INSERT INTO users (id, username, display_name, role) VALUES ('user-magasin', 'magasin', 'Magasinier', 'STOREKEEPER');
            INSERT INTO consumables (id, code, designation, warehouse_id) VALUES ('cons-1', 'CONS-0001', 'Toner', 'wh-main-01');
            """);
        var categories = await host.ScalarAsync<long>("SELECT COUNT(*) FROM equipment_categories");
        var units = await host.ScalarAsync<long>("SELECT COUNT(*) FROM organizational_units");

        await using (var admin = host.As(Roles.Admin))
        {
            var result = await admin.RunAsync(sp => sp.GetRequiredService<DatabaseAdministration>()
                .ResetAsync("Admin-2026", DatabaseAdministration.ResetPhrase));
            Assert.True(File.Exists(result.BackupPath));
        }

        Assert.Equal(0, await host.ScalarAsync<long>("SELECT COUNT(*) FROM consumables"));
        Assert.Equal(2, await host.ScalarAsync<long>("SELECT COUNT(*) FROM users"));
        Assert.Equal(categories, await host.ScalarAsync<long>("SELECT COUNT(*) FROM equipment_categories"));
        Assert.Equal(units, await host.ScalarAsync<long>("SELECT COUNT(*) FROM organizational_units"));
    }

    [Fact]
    public async Task Reset_is_refused_with_a_wrong_password()
    {
        await using var host = await GemiTestHost.StartAsync();
        await host.ExecuteAsync("UPDATE users SET password_hash = @hash, must_change_password = 0 WHERE id = 'admin-user-id'",
            new { hash = Scrypt.Hash("Admin-2026") });
        await host.ExecuteAsync("INSERT INTO consumables (id, code, designation) VALUES ('cons-1', 'CONS-0001', 'Toner')");

        await using var admin = host.As(Roles.Admin);
        var error = await Assert.ThrowsAsync<BusinessRuleException>(() => admin.RunAsync(sp =>
            sp.GetRequiredService<DatabaseAdministration>().ResetAsync("faux", DatabaseAdministration.ResetPhrase)));

        Assert.Equal(403, error.StatusCode);
        Assert.Equal(1, await host.ScalarAsync<long>("SELECT COUNT(*) FROM consumables"));
    }
}
