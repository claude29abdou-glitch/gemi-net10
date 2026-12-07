using GEMI.Modules.Acquisitions.Core.Persistence;
using GEMI.Modules.Organisation.Contracts.Extensibility;
using GEMI.SharedKernel;
using GEMI.SharedKernel.Modules;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace GEMI.Modules.Acquisitions.Core;

/// <summary>Module Acquisitions (schéma SQL « acquisitions »).</summary>
public sealed class AcquisitionsModule : IModule
{
    public string Name => "Acquisitions";

    public void RegisterServices(IServiceCollection services, IConfiguration configuration)
    {
        services.AddModuleDbContext<AcquisitionsDbContext>(AcquisitionsDbContext.SchemaName);
        services.AddScoped<IReferenceSnapshotKeeper, References.AcquisitionsSnapshotKeeper>();
        services.AddScoped<GEMI.Modules.Acquisitions.Contracts.IAcquisitionsApi, Api.AcquisitionsApi>();
        services.AddScoped<GEMI.Modules.Documents.Contracts.Extensibility.IDocumentLifecycleListener, References.AcquisitionsDocumentListener>();
        services.AddScoped<References.AcquisitionsLinkedDeleter>();
        services.AddScoped<GEMI.Modules.Documents.Contracts.Extensibility.ILinkedWorkflowDeleter>(sp => sp.GetRequiredService<References.AcquisitionsLinkedDeleter>());
        services.AddScoped<Features.Attachments.AcquisitionUploads>();
        services.AddHandlersFrom(typeof(AcquisitionsModule).Assembly);
    }
}
