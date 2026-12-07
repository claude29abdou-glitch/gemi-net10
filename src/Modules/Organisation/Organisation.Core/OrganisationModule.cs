using GEMI.Modules.Organisation.Contracts;
using GEMI.Modules.Organisation.Core.Persistence;
using GEMI.SharedKernel;
using GEMI.SharedKernel.Modules;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace GEMI.Modules.Organisation.Core;

/// <summary>Module Organisation : établissement, structure, magasins, catégories, personnel, paramètres.</summary>
public sealed class OrganisationModule : IModule
{
    public string Name => "Organisation";

    public void RegisterServices(IServiceCollection services, IConfiguration configuration)
    {
        services.AddModuleDbContext<OrganisationDbContext>(OrganisationDbContext.SchemaName);
        services.AddScoped<IOrganisationApi, OrganisationApi>();
        services.AddScoped<IModuleInitializer, OrganisationInitializer>();
        services.AddScoped<Features.Settings.ReferenceFreezer>();
        services.AddHandlersFrom(typeof(OrganisationModule).Assembly);
    }
}
