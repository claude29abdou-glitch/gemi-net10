using GEMI.Modules.Documents.Core.Persistence;
using GEMI.Modules.Organisation.Contracts.Extensibility;
using GEMI.SharedKernel;
using GEMI.SharedKernel.Modules;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace GEMI.Modules.Documents.Core;

/// <summary>Module Documents (schéma SQL « documents »).</summary>
public sealed class DocumentsModule : IModule
{
    public string Name => "Documents";

    public void RegisterServices(IServiceCollection services, IConfiguration configuration)
    {
        services.AddModuleDbContext<DocumentsDbContext>(DocumentsDbContext.SchemaName);
        services.AddScoped<GEMI.SharedKernel.Dashboard.IDashboardProvider, Dashboard.DocumentsDashboardProvider>();
        services.AddScoped<IOrganisationReferenceProvider, References.DocumentsOrganisationProvider>();
        services.AddScoped<IReferenceSnapshotKeeper, References.DocumentsOrganisationProvider>();
        services.AddScoped<Features.Workflow.DocumentEngine>();
        services.AddScoped<GEMI.Modules.Documents.Contracts.IDocumentsApi, Api.DocumentsApi>();
        services.AddHandlersFrom(typeof(DocumentsModule).Assembly);
    }
}
