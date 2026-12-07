using GEMI.SharedKernel.Modules;
using GEMI.SharedKernel.Persistence;
using Microsoft.EntityFrameworkCore;
using GEMI.Modules.Organisation.Core.Domain;

namespace GEMI.Modules.Organisation.Core.Persistence;

/// <summary>DbContext du module Organisation — schéma SQL « organisation ».</summary>
public sealed class OrganisationDbContext(DbContextOptions<OrganisationDbContext> options, IDbSession? session)
    : ModuleDbContextBase(options, session)
{
    public const string SchemaName = "organisation";

    public override string Schema => SchemaName;

    public DbSet<OrganizationProfile> OrganizationProfiles => Set<OrganizationProfile>();
    public DbSet<OrganizationalUnit> OrganizationalUnits => Set<OrganizationalUnit>();
    public DbSet<Warehouse> Warehouses => Set<Warehouse>();
    public DbSet<StorageLocation> StorageLocations => Set<StorageLocation>();
    public DbSet<EquipmentCategory> EquipmentCategories => Set<EquipmentCategory>();
    public DbSet<ConsumableCategory> ConsumableCategories => Set<ConsumableCategory>();
    public DbSet<Rank> Ranks => Set<Rank>();
    public DbSet<Position> Positions => Set<Position>();
    public DbSet<JobPost> JobPosts => Set<JobPost>();
    public DbSet<Person> Persons => Set<Person>();
    public DbSet<PersonnelAssignmentHistory> PersonnelAssignmentHistories => Set<PersonnelAssignmentHistory>();
    public DbSet<ReferenceValue> ReferenceValues => Set<ReferenceValue>();
    public DbSet<Setting> Settings => Set<Setting>();

    protected override void ApplyModuleConfigurations(ModelBuilder modelBuilder) =>
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(OrganisationDbContext).Assembly);
}

/// <summary>Utilisée uniquement par « dotnet ef migrations add ».</summary>
internal sealed class OrganisationDesignTimeFactory : DesignTimeContextFactory<OrganisationDbContext>
{
    protected override string SchemaName => OrganisationDbContext.SchemaName;
}
