using GEMI.SharedKernel.Modules;
using GEMI.SharedKernel.Persistence;
using Microsoft.EntityFrameworkCore;
using GEMI.Modules.Equipements.Core.Domain;

namespace GEMI.Modules.Equipements.Core.Persistence;

/// <summary>DbContext du module Equipements — schéma SQL « equipements ».</summary>
public sealed class EquipementsDbContext(DbContextOptions<EquipementsDbContext> options, IDbSession? session)
    : ModuleDbContextBase(options, session)
{
    public const string SchemaName = "equipements";

    public override string Schema => SchemaName;

    public DbSet<Equipment> Equipments => Set<Equipment>();
    public DbSet<EquipmentComponent> EquipmentComponents => Set<EquipmentComponent>();
    public DbSet<EquipmentManagementHistory> EquipmentManagementHistories => Set<EquipmentManagementHistory>();
    public DbSet<EquipmentAssignment> EquipmentAssignments => Set<EquipmentAssignment>();

    protected override void ApplyModuleConfigurations(ModelBuilder modelBuilder) =>
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(EquipementsDbContext).Assembly);
}

/// <summary>Utilisée uniquement par « dotnet ef migrations add ».</summary>
internal sealed class EquipementsDesignTimeFactory : DesignTimeContextFactory<EquipementsDbContext>
{
    protected override string SchemaName => EquipementsDbContext.SchemaName;
}
