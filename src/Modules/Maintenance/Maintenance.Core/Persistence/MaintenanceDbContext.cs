using GEMI.SharedKernel.Modules;
using GEMI.SharedKernel.Persistence;
using Microsoft.EntityFrameworkCore;
using GEMI.Modules.Maintenance.Core.Domain;

namespace GEMI.Modules.Maintenance.Core.Persistence;

/// <summary>DbContext du module Maintenance — schéma SQL « maintenance ».</summary>
public sealed class MaintenanceDbContext(DbContextOptions<MaintenanceDbContext> options, IDbSession? session)
    : ModuleDbContextBase(options, session)
{
    public const string SchemaName = "maintenance";

    public override string Schema => SchemaName;

    public DbSet<MaintenanceCase> MaintenanceCases => Set<MaintenanceCase>();
    public DbSet<MaintenanceCaseEvent> MaintenanceCaseEvents => Set<MaintenanceCaseEvent>();
    public DbSet<MaintenanceIntervention> MaintenanceInterventions => Set<MaintenanceIntervention>();

    protected override void ApplyModuleConfigurations(ModelBuilder modelBuilder) =>
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(MaintenanceDbContext).Assembly);
}

/// <summary>Utilisée uniquement par « dotnet ef migrations add ».</summary>
internal sealed class MaintenanceDesignTimeFactory : DesignTimeContextFactory<MaintenanceDbContext>
{
    protected override string SchemaName => MaintenanceDbContext.SchemaName;
}
