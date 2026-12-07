using GEMI.SharedKernel.Modules;
using GEMI.SharedKernel.Persistence;
using Microsoft.EntityFrameworkCore;
using GEMI.Modules.Acquisitions.Core.Domain;

namespace GEMI.Modules.Acquisitions.Core.Persistence;

/// <summary>DbContext du module Acquisitions — schéma SQL « acquisitions ».</summary>
public sealed class AcquisitionsDbContext(DbContextOptions<AcquisitionsDbContext> options, IDbSession? session)
    : ModuleDbContextBase(options, session)
{
    public const string SchemaName = "acquisitions";

    public override string Schema => SchemaName;

    public DbSet<AcquisitionOrder> AcquisitionOrders => Set<AcquisitionOrder>();
    public DbSet<AcquisitionOrderLine> AcquisitionOrderLines => Set<AcquisitionOrderLine>();
    public DbSet<AcquisitionOrderEquipment> AcquisitionOrderEquipments => Set<AcquisitionOrderEquipment>();
    public DbSet<AcquisitionAttachment> AcquisitionAttachments => Set<AcquisitionAttachment>();

    protected override void ApplyModuleConfigurations(ModelBuilder modelBuilder) =>
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(AcquisitionsDbContext).Assembly);
}

/// <summary>Utilisée uniquement par « dotnet ef migrations add ».</summary>
internal sealed class AcquisitionsDesignTimeFactory : DesignTimeContextFactory<AcquisitionsDbContext>
{
    protected override string SchemaName => AcquisitionsDbContext.SchemaName;
}
