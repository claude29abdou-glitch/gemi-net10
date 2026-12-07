using GEMI.SharedKernel.Modules;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace GEMI.SharedKernel.Persistence;

/// <summary>
/// Ouvre la base SQLite gemi.db (schéma créé et tenu à jour par la version Next.js, lib/db.js),
/// passe en journal WAL comme lib/db.js, puis complète les données de départ sans rien écraser.
/// </summary>
public sealed class DatabaseMigrator(IServiceProvider services, IConfiguration configuration, IHostEnvironment environment,
    ILogger<DatabaseMigrator> logger)
{
    public async Task MigrateAsync(bool seed = true, CancellationToken cancellationToken = default)
    {
        SqliteDatabase.EnsureEngine();
        var path = SqliteDatabase.FilePath(configuration, environment);
        if (!File.Exists(path))
        {
            throw new InvalidOperationException(
                $"Base SQLite introuvable : {path}. Copiez à cet endroit la base gemi.db de la version Next.js " +
                "ou corrigez ConnectionStrings:Sqlite dans appsettings.json.");
        }

        await using (var connection = new SqliteConnection(SqliteDatabase.ConnectionString(configuration, environment)))
        {
            await connection.OpenAsync(cancellationToken);
            await using var command = connection.CreateCommand();
            command.CommandText = "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;";
            await command.ExecuteNonQueryAsync(cancellationToken);
        }
        logger.LogInformation("Base SQLite : {Path}", path);

        if (seed)
        {
            await SeedAsync(cancellationToken);
        }
    }

    public async Task SeedAsync(CancellationToken cancellationToken = default)
    {
        await using var scope = services.CreateAsyncScope();
        foreach (var initializer in scope.ServiceProvider.GetServices<IModuleInitializer>().OrderBy(i => i.Order))
        {
            await initializer.InitializeAsync(cancellationToken);
        }
    }
}
