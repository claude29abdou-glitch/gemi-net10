using GEMI.SharedKernel.Modules;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace GEMI.SharedKernel.Persistence;

/// <summary>
/// Ouvre la base SQLite gemi.db, ou la crée si elle n'existe pas, comme lib/db.js : journal WAL, clés étrangères,
/// schéma créé ou complété par <see cref="SqliteSchema"/>, puis données de départ complétées sans rien écraser.
/// </summary>
public sealed class DatabaseMigrator(IServiceProvider services, IConfiguration configuration, IHostEnvironment environment,
    ILogger<DatabaseMigrator> logger)
{
    public async Task MigrateAsync(bool seed = true, CancellationToken cancellationToken = default)
    {
        SqliteDatabase.EnsureEngine();
        var path = SqliteDatabase.FilePath(configuration, environment);
        var created = !File.Exists(path);
        if (created)
        {
            // Installation neuve : la base est créée ici, comme le fait lib/db.js au premier lancement.
            var directory = Path.GetDirectoryName(path);
            if (!string.IsNullOrEmpty(directory)) Directory.CreateDirectory(directory);
        }

        int version;
        await using (var connection = new SqliteConnection(SqliteDatabase.ConnectionString(configuration, environment)))
        {
            await connection.OpenAsync(cancellationToken);
            await using (var command = connection.CreateCommand())
            {
                command.CommandText = "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;";
                await command.ExecuteNonQueryAsync(cancellationToken);
            }
            version = SqliteSchema.Apply(connection);
        }
        logger.LogInformation("Base SQLite {State} : {Path} (schéma version {Version})",
            created ? "créée" : "ouverte", path, version);

        // Base de travail choisie par l'administrateur (SQLite, ou SQL Server après migration).
        await using (var scope = services.CreateAsyncScope())
        {
            var engine = services.GetRequiredService<DatabaseEngine>();
            foreach (var source in scope.ServiceProvider.GetServices<IDatabaseEngineSource>())
            {
                await source.ConfigureAsync(engine, cancellationToken);
            }
            if (engine.IsSqlServer) logger.LogInformation("Base de travail : SQL Server {Label}", engine.SqlServerLabel);
        }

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
