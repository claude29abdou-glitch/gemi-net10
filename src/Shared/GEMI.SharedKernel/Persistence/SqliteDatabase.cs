using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;

namespace GEMI.SharedKernel.Persistence;

/// <summary>
/// Base de travail : le fichier SQLite gemi.db de la version Next.js (ConnectionStrings:Sqlite).
/// Un chemin relatif est résolu depuis le dossier de l'application (ContentRootPath).
/// </summary>
public static class SqliteDatabase
{
    private static int _initialized;

    /// <summary>Charge le moteur SQLite embarqué (SQLitePCLRaw.bundle_e_sqlite3), une seule fois.</summary>
    public static void EnsureEngine()
    {
        if (Interlocked.Exchange(ref _initialized, 1) == 0)
        {
            SQLitePCL.Batteries_V2.Init();
        }
    }

    public static string ConnectionString(IConfiguration configuration, IHostEnvironment environment)
    {
        var configured = configuration.GetConnectionString("Sqlite")
            ?? throw new InvalidOperationException("Chaîne de connexion 'Sqlite' introuvable dans appsettings.json.");
        var builder = new SqliteConnectionStringBuilder(configured);
        if (!string.IsNullOrEmpty(builder.DataSource) && builder.DataSource != ":memory:" && !Path.IsPathRooted(builder.DataSource))
        {
            builder.DataSource = Path.GetFullPath(Path.Combine(environment.ContentRootPath, builder.DataSource));
        }
        // Mêmes réglages que lib/db.js : clés étrangères actives, attente si la base est occupée.
        builder.ForeignKeys = true;
        builder.DefaultTimeout = 30;
        return builder.ToString();
    }

    public static string FilePath(IConfiguration configuration, IHostEnvironment environment) =>
        new SqliteConnectionStringBuilder(ConnectionString(configuration, environment)).DataSource;
}
