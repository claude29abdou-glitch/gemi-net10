using GEMI.Modules.Equipements.Core.Persistence;
using GEMI.Modules.Organisation.Contracts.Extensibility;
using GEMI.SharedKernel;
using GEMI.SharedKernel.Modules;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace GEMI.Modules.Equipements.Core;

/// <summary>Module Equipements (schéma SQL « equipements »).</summary>
public sealed class EquipementsModule : IModule
{
    public string Name => "Equipements";

    public void RegisterServices(IServiceCollection services, IConfiguration configuration)
    {
        services.AddModuleDbContext<EquipementsDbContext>(EquipementsDbContext.SchemaName);
        services.AddScoped<GEMI.SharedKernel.Dashboard.IDashboardProvider, Dashboard.EquipementsDashboardProvider>();
        services.AddScoped<GEMI.SharedKernel.Dashboard.INavigationCountProvider, Dashboard.EquipementsDashboardProvider>();
        services.AddScoped<IOrganisationReferenceProvider, References.EquipementsOrganisationProvider>();
        services.AddScoped<IEquipmentManagementTransfer, References.EquipementsOrganisationProvider>();
        services.AddScoped<GEMI.Modules.Equipements.Contracts.IEquipementsApi, Api.EquipementsApi>();
        services.AddScoped<GEMI.Modules.Documents.Contracts.Extensibility.IDocumentLifecycleListener, References.EquipementsDocumentListener>();
        services.AddHandlersFrom(typeof(EquipementsModule).Assembly);
    }
}
