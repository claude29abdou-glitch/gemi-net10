using System.Reflection;
using GEMI.Modules.Acquisitions.Core;
using GEMI.Modules.Acquisitions.Web;
using GEMI.Modules.Consommables.Core;
using GEMI.Modules.Consommables.Web;
using GEMI.Modules.Documents.Core;
using GEMI.Modules.Documents.Web;
using GEMI.Modules.Equipements.Core;
using GEMI.Modules.Equipements.Web;
using GEMI.Modules.Identite.Core;
using GEMI.Modules.Identite.Web;
using GEMI.Modules.Maintenance.Core;
using GEMI.Modules.Maintenance.Web;
using GEMI.Modules.Organisation.Core;
using GEMI.Modules.Organisation.Web;
using GEMI.SharedKernel;
using GEMI.SharedKernel.Modules;
using GEMI.SharedUI;

namespace GEMI.Web.Modules;

/// <summary>Un module = son point d'entrée (Core) + son assembly d'interface (Web, RCL).</summary>
public sealed record ModuleDescriptor(IModule Module, Assembly WebAssembly);

/// <summary>Liste explicite des modules assemblés par le host. Ajouter un module = ajouter une ligne ici.</summary>
public static class ModuleCatalog
{
    public static IReadOnlyList<ModuleDescriptor> All { get; } =
    [
        new(new IdentiteModule(), typeof(IdentiteWebAssembly).Assembly),
        new(new OrganisationModule(), typeof(OrganisationWebAssembly).Assembly),
        new(new EquipementsModule(), typeof(EquipementsWebAssembly).Assembly),
        new(new DocumentsModule(), typeof(DocumentsWebAssembly).Assembly),
        new(new ConsommablesModule(), typeof(ConsommablesWebAssembly).Assembly),
        new(new AcquisitionsModule(), typeof(AcquisitionsWebAssembly).Assembly),
        new(new MaintenanceModule(), typeof(MaintenanceWebAssembly).Assembly),
    ];

    public static IServiceCollection AddGemiModules(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddSharedKernel();
        services.AddSharedUI();
        foreach (var descriptor in All)
        {
            descriptor.Module.RegisterServices(services, configuration);
            services.AddSingleton(descriptor.Module);
        }
        return services;
    }

    public static IMvcBuilder AddGemiModuleParts(this IMvcBuilder mvc)
    {
        foreach (var descriptor in All)
        {
            mvc.AddApplicationPart(descriptor.WebAssembly);
        }
        return mvc;
    }
}
