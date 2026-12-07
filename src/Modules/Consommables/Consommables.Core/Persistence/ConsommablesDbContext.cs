using GEMI.SharedKernel.Modules;
using GEMI.SharedKernel.Persistence;
using Microsoft.EntityFrameworkCore;
using GEMI.Modules.Consommables.Core.Domain;

namespace GEMI.Modules.Consommables.Core.Persistence;

/// <summary>DbContext du module Consommables — schéma SQL « consommables ».</summary>
public sealed class ConsommablesDbContext(DbContextOptions<ConsommablesDbContext> options, IDbSession? session)
    : ModuleDbContextBase(options, session)
{
    public const string SchemaName = "consommables";

    public override string Schema => SchemaName;

    public DbSet<Consumable> Consumables => Set<Consumable>();
    public DbSet<ConsumableReceipt> ConsumableReceipts => Set<ConsumableReceipt>();
    public DbSet<ConsumableMovement> ConsumableMovements => Set<ConsumableMovement>();

    protected override void ApplyModuleConfigurations(ModelBuilder modelBuilder) =>
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(ConsommablesDbContext).Assembly);
}

/// <summary>Utilisée uniquement par « dotnet ef migrations add ».</summary>
internal sealed class ConsommablesDesignTimeFactory : DesignTimeContextFactory<ConsommablesDbContext>
{
    protected override string SchemaName => ConsommablesDbContext.SchemaName;
}
