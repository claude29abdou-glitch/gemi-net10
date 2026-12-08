using GEMI.Modules.Identite.Contracts;
using GEMI.Modules.Organisation.Contracts;
using GEMI.SharedKernel.Application;

namespace GEMI.Web.Health;

/// <summary>
/// GET /api/organization-profile (ex-app/api/organization-profile/route.js) : identité publique de l'installation et
/// état de la première mise en service. Sans authentification : l'écran de connexion, l'installateur et les postes
/// utilisateurs s'en servent pour vérifier que le PC administrateur répond. Aucune donnée opérationnelle n'est exposée.
/// </summary>
public static class OrganizationProfileEndpoint
{
    public static void MapOrganizationProfile(this IEndpointRouteBuilder app) =>
        app.MapGet("/api/organization-profile", async (IDispatcher dispatcher, ILoggerFactory loggers) =>
        {
            try
            {
                return Results.Json(await dispatcher.RunAsync(BuildAsync));
            }
            catch (Exception error)
            {
                loggers.CreateLogger(typeof(OrganizationProfileEndpoint)).LogError(error, "Organization profile GET error");
                return Results.Json(new Dictionary<string, object?> { ["organization"] = null }, statusCode: 500);
            }
        }).AllowAnonymous();

    /// <summary>Même JSON que Next.js : organization, requires_initial_setup, client_install_ready.</summary>
    public static async Task<Dictionary<string, object?>> BuildAsync(IServiceProvider services)
    {
        var profile = await services.GetRequiredService<IOrganisationApi>().GetProfileAsync();
        var status = await services.GetRequiredService<IIdentiteApi>().GetInstallationStatusAsync();
        return new Dictionary<string, object?>
        {
            ["organization"] = profile is null ? null : new Dictionary<string, object?>
            {
                ["institution_name"] = profile.InstitutionName,
                ["institution_name_fr"] = profile.InstitutionNameFr,
                ["institution_name_ar"] = profile.InstitutionNameAr,
                ["institution_acronym_fr"] = profile.InstitutionAcronymFr,
                ["unit_name"] = profile.UnitName,
                ["unit_name_fr"] = profile.UnitNameFr,
                ["unit_name_ar"] = profile.UnitNameAr,
                ["managing_service"] = profile.ManagingService,
                ["managing_service_fr"] = profile.ManagingServiceFr,
                ["managing_service_ar"] = profile.ManagingServiceAr,
                ["language_code"] = profile.LanguageCode,
                ["updated_at"] = profile.UpdatedAt.ToString("yyyy-MM-dd HH:mm:ss"),
            },
            ["requires_initial_setup"] = status.RequiresInitialSetup,
            ["client_install_ready"] = status.ClientInstallReady,
        };
    }
}
