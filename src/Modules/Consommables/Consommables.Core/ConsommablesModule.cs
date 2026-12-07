using GEMI.Modules.Consommables.Core.Persistence;
using GEMI.Modules.Organisation.Contracts.Extensibility;
using GEMI.SharedKernel;
using GEMI.SharedKernel.Modules;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace GEMI.Modules.Consommables.Core;

/// <summary>Module Consommables (schéma SQL « consommables »).</summary>
public sealed class ConsommablesModule : IModule
{
    public string Name => "Consommables";

    public void RegisterServices(IServiceCollection services, IConfiguration configuration)
    {
        services.AddModuleDbContext<ConsommablesDbContext>(ConsommablesDbContext.SchemaName);
        services.AddScoped<GEMI.SharedKernel.Dashboard.INavigationCountProvider, Dashboard.ConsommablesDashboardProvider>();
        services.AddScoped<IOrganisationReferenceProvider, References.ConsommablesOrganisationProvider>();
        services.AddScoped<GEMI.Modules.Consommables.Contracts.IConsommablesApi, Api.ConsommablesApi>();
        services.AddScoped<GEMI.Modules.Documents.Contracts.Extensibility.IDocumentLifecycleListener, References.ConsommablesDocumentListener>();
        services.AddHandlersFrom(typeof(ConsommablesModule).Assembly);
    }
}
