using GEMI.IntegrationTests.Infrastructure;
using GEMI.Modules.Identite.Core.Security;
using GEMI.Web.Health;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>
/// Point de santé GET /api/organization-profile et partie « première mise en service » de test-fresh-install.mjs :
/// configuration initiale requise, puis poste utilisateur installable une fois l'admin et un compte prêts.
/// </summary>
public sealed class OrganizationProfileEndpointTests
{
    private static async Task<Dictionary<string, object?>> ProfileAsync(GemiTestHost host)
    {
        await using var anonymous = host.Anonymous();
        return await anonymous.RunAsync(OrganizationProfileEndpoint.BuildAsync);
    }

    [Fact]
    public async Task Fresh_install_reports_setup_then_client_readiness()
    {
        await using var host = await GemiTestHost.StartAsync();

        var profile = await ProfileAsync(host);
        Assert.Equal(true, profile["requires_initial_setup"]);
        Assert.Equal(false, profile["client_install_ready"]);
        var organization = Assert.IsType<Dictionary<string, object?>>(profile["organization"]);
        Assert.Equal(
            ["institution_name", "institution_name_fr", "institution_name_ar", "institution_acronym_fr", "unit_name", "unit_name_fr",
             "unit_name_ar", "managing_service", "managing_service_fr", "managing_service_ar", "language_code", "updated_at"],
            organization.Keys);

        // Mot de passe administrateur défini : plus de configuration initiale, mais aucun compte utilisateur encore.
        await host.ExecuteAsync("UPDATE users SET password_hash = @hash, must_change_password = 0 WHERE username = 'admin'",
            new { hash = Scrypt.Hash("FreshInstall123!") });
        profile = await ProfileAsync(host);
        Assert.Equal(false, profile["requires_initial_setup"]);
        Assert.Equal(false, profile["client_install_ready"]);

        await host.ExecuteAsync("""
            INSERT INTO users (id, username, display_name, password_hash, must_change_password, role, is_active)
            VALUES ('poste1', 'poste1', 'Utilisateur poste 1', @hash, 0, 'VIEWER', 1)
            """, new { hash = Scrypt.Hash("UserPass1234!") });
        Assert.Equal(true, (await ProfileAsync(host))["client_install_ready"]);
    }
}
