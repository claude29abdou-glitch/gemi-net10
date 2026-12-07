using GEMI.SharedKernel.Modules;
using GEMI.SharedKernel.Persistence;
using Microsoft.EntityFrameworkCore;
using GEMI.Modules.Identite.Core.Domain;

namespace GEMI.Modules.Identite.Core.Persistence;

/// <summary>DbContext du module Identite — schéma SQL « identite ».</summary>
public sealed class IdentiteDbContext(DbContextOptions<IdentiteDbContext> options, IDbSession? session)
    : ModuleDbContextBase(options, session)
{
    public const string SchemaName = "identite";

    public override string Schema => SchemaName;

    public DbSet<User> Users => Set<User>();
    public DbSet<AppSecret> AppSecrets => Set<AppSecret>();
    public DbSet<SecurityLockout> SecurityLockouts => Set<SecurityLockout>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();

    protected override void ApplyModuleConfigurations(ModelBuilder modelBuilder) =>
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(IdentiteDbContext).Assembly);
}

/// <summary>Utilisée uniquement par « dotnet ef migrations add ».</summary>
internal sealed class IdentiteDesignTimeFactory : DesignTimeContextFactory<IdentiteDbContext>
{
    protected override string SchemaName => IdentiteDbContext.SchemaName;
}
