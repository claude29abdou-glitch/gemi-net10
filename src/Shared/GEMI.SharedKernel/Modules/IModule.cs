using GEMI.SharedKernel.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace GEMI.SharedKernel.Modules;

/// <summary>
/// Point d'entrée d'un module (implémenté dans son projet Core). Le host ne connaît que cette interface.
/// </summary>
public interface IModule
{
    /// <summary>Nom technique (= nom de l'Area MVC et du schéma SQL).</summary>
    string Name { get; }

    void RegisterServices(IServiceCollection services, IConfiguration configuration);
}

/// <summary>DbContext dont les migrations sont appliquées au démarrage, dans l'ordre d'enregistrement.</summary>
public sealed record MigratableContext(Type ContextType);

public static class ModuleServiceCollectionExtensions
{
    /// <summary>
    /// Enregistre le DbContext d'un module sur la connexion partagée de l'opération,
    /// avec sa propre table d'historique de migrations dans le schéma du module.
    /// </summary>
    public static IServiceCollection AddModuleDbContext<TContext>(this IServiceCollection services, string schema)
        where TContext : ModuleDbContextBase
    {
        services.AddDbContext<TContext>((sp, options) =>
        {
            var session = sp.GetRequiredService<IDbSession>();
            options.UseSqlServer(session.Connection, sql =>
            {
                sql.MigrationsHistoryTable("__migrations", schema);
                sql.CommandTimeout(120);
            });
        });
        services.AddSingleton(new MigratableContext(typeof(TContext)));
        return services;
    }
}

/// <summary>
/// Fabrique utilisée par « dotnet ef migrations add » (temps de conception uniquement).
/// </summary>
public abstract class DesignTimeContextFactory<TContext> : IDesignTimeDbContextFactory<TContext>
    where TContext : ModuleDbContextBase
{
    public TContext CreateDbContext(string[] args)
    {
        var options = new DbContextOptionsBuilder<TContext>()
            .UseSqlServer("Server=.;Database=GEMI_Design;Trusted_Connection=True;TrustServerCertificate=True",
                sql => sql.MigrationsHistoryTable("__migrations", SchemaName))
            .Options;
        return (TContext)Activator.CreateInstance(typeof(TContext), options, null)!;
    }

    protected abstract string SchemaName { get; }
}
