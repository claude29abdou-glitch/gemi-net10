using GEMI.Modules.Identite.Contracts;
using GEMI.Modules.Identite.Core.Audit;
using GEMI.Modules.Identite.Core.Persistence;
using GEMI.Modules.Identite.Core.Security;
using GEMI.SharedKernel;
using GEMI.SharedKernel.Modules;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace GEMI.Modules.Identite.Core;

/// <summary>Module Identite : comptes, connexion, verrouillage, journal d'audit.</summary>
public sealed class IdentiteModule : IModule
{
    public string Name => "Identite";

    public void RegisterServices(IServiceCollection services, IConfiguration configuration)
    {
        services.AddModuleDbContext<IdentiteDbContext>(IdentiteDbContext.SchemaName);
        services.AddScoped<SessionSecret>();
        services.AddScoped<IAuditLog, AuditLogWriter>();
        services.AddScoped<IIdentiteApi, IdentiteApi>();
        services.AddScoped<IModuleInitializer, IdentiteInitializer>();
        services.AddScoped<Maintenance.DatabaseAdministration>();
        services.AddHostedService<Maintenance.AutoBackupService>();
        services.AddScoped<Synchronisation.SyncConfigStore>();
        services.AddScoped<Synchronisation.SqlServerSyncRunner>();
        services.AddScoped<ISqlServerSyncApi, Synchronisation.SqlServerSyncApi>();
        services.AddHostedService<Synchronisation.AutoSyncService>();
        services.AddScoped<ISqlServerMigrationApi, MigrationSqlServer.SqlServerMigrationApi>();
        services.AddSingleton<MigrationSqlServer.DatabaseEngineStore>();
        services.AddScoped<MigrationSqlServer.SqliteLocalCopy>();
        services.AddHostedService<MigrationSqlServer.AutoLocalCopyService>();
        services.AddScoped<IDatabaseEngineSource, MigrationSqlServer.DatabaseEngineSource>();
        services.AddHandlersFrom(typeof(IdentiteModule).Assembly);
    }
}
