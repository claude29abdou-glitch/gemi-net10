using GEMI.Modules.Maintenance.Core.Persistence;
using GEMI.SharedKernel;
using GEMI.SharedKernel.Modules;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace GEMI.Modules.Maintenance.Core;

/// <summary>Module Maintenance (schéma SQL « maintenance »).</summary>
public sealed class MaintenanceModule : IModule
{
    public string Name => "Maintenance";

    public void RegisterServices(IServiceCollection services, IConfiguration configuration)
    {
        services.AddModuleDbContext<MaintenanceDbContext>(MaintenanceDbContext.SchemaName);
        services.AddScoped<GEMI.Modules.Documents.Contracts.Extensibility.IDocumentLifecycleListener, References.MaintenanceDocumentListener>();
        services.AddScoped<GEMI.Modules.Documents.Contracts.Extensibility.ILinkedWorkflowDeleter, References.MaintenanceLinkedDeleter>();
        services.AddScoped<References.MaintenanceCaseCascade>();
        services.AddHandlersFrom(typeof(MaintenanceModule).Assembly);
    }
}
