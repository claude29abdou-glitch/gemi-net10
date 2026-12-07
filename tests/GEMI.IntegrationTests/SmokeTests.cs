using GEMI.IntegrationTests.Infrastructure;
using GEMI.Modules.Equipements.Core.Features.Registry;
using GEMI.Modules.Identite.Core.Features.Login;
using GEMI.Modules.Organisation.Core.Features.Settings;
using GEMI.SharedKernel.Security;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>Vérifie que l'hôte de test démarre comme l'application : données de départ, connexion, lectures.</summary>
public sealed class SmokeTests
{
    [Fact]
    public async Task Fresh_database_gets_an_admin_account_that_must_change_its_password()
    {
        await using var host = await GemiTestHost.StartAsync();

        var admins = await host.QueryAsync<(string Username, string PasswordHash, long MustChangePassword, string Role)>(
            "SELECT username, password_hash, must_change_password, role FROM users");

        var admin = Assert.Single(admins);
        Assert.Equal("admin", admin.Username);
        Assert.Equal("", admin.PasswordHash);
        Assert.Equal(1, admin.MustChangePassword);
        Assert.Equal(Roles.Admin, admin.Role);
    }

    [Fact]
    public async Task Admin_can_log_in_with_the_empty_first_password()
    {
        await using var host = await GemiTestHost.StartAsync();
        await using var anonymous = host.Anonymous();

        var result = await anonymous.SendAsync(new LoginCommand("admin", "", "127.0.0.1"));

        Assert.Null(result.Error);
        Assert.NotNull(result.User);
        Assert.True(result.User!.MustChangePassword);
    }

    [Fact]
    public async Task Seeding_twice_changes_nothing()
    {
        await using var host = await GemiTestHost.StartAsync();
        var before = await host.ScalarAsync<long>("SELECT COUNT(*) FROM equipment_categories") +
                     await host.ScalarAsync<long>("SELECT COUNT(*) FROM organizational_units");

        await using var second = await GemiTestHost.StartAsync(TestDatabase.CopyOf(host.Database.FilePath));
        var after = await second.ScalarAsync<long>("SELECT COUNT(*) FROM equipment_categories") +
                    await second.ScalarAsync<long>("SELECT COUNT(*) FROM organizational_units");

        Assert.Equal(before, after);
    }

    [Fact]
    public async Task Settings_and_equipment_registry_can_be_read_on_a_fresh_database()
    {
        await using var host = await GemiTestHost.StartAsync();
        await using var admin = host.As(Roles.Admin);

        var settings = await admin.QueryAsync(new GetSettingsPageQuery(IsAdmin: true));
        var registry = await admin.QueryAsync(new GetEquipmentListQuery(new EquipmentFilter()));

        Assert.NotEmpty(settings.Structures);
        Assert.NotEmpty(settings.Warehouses);
        Assert.NotEmpty(settings.Categories);
        Assert.Equal(0, registry.Total);
    }
}
