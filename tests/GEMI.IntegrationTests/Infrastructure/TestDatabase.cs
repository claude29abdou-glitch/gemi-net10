using Dapper;
using Microsoft.Data.SqlClient;
using Microsoft.Data.Sqlite;

namespace GEMI.IntegrationTests.Infrastructure;

/// <summary>
/// Base SQLite jetable pour un test : un fichier gemi.db neuf dans un dossier temporaire, supprimé à la fin.
/// Jamais la base réelle : <see cref="New"/> laisse l'application créer la base (installation neuve),
/// <see cref="CreateEmpty"/> part du schéma de la version Next.js sans données,
/// <see cref="CopyOf"/> travaille sur une copie d'une base existante.
/// </summary>
public sealed class TestDatabase : IDisposable
{
    private TestDatabase(string directory)
    {
        Directory = directory;
        FilePath = Path.Combine(directory, "gemi.db");
    }

    /// <summary>Dossier temporaire du test (base, sauvegardes, pièces jointes).</summary>
    public string Directory { get; }

    public string FilePath { get; }

    /// <summary>Base SQL Server jetable de l'essai, quand la suite tourne sur SQL Server (GEMI_TEST_ENGINE=sqlserver).</summary>
    public string? SqlServerDatabase { get; set; }

    /// <summary>Aucun fichier : l'application crée gemi.db elle-même, comme sur une installation neuve.</summary>
    public static TestDatabase New() => new(NewDirectory());

    /// <summary>
    /// Base vide au schéma de la version Next.js, sans données.
    /// <c>schema_next.sql</c> : schéma de la base réelle du poste (historique, complétée par ensureColumn) ;
    /// <c>schema_next_fresh.sql</c> : schéma d'une installation neuve de la version Next.js.
    /// </summary>
    public static TestDatabase CreateEmpty(string fixture = "schema_next.sql")
    {
        var database = new TestDatabase(NewDirectory());
        var schema = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", fixture));
        using var connection = new SqliteConnection($"Data Source={database.FilePath};Pooling=False");
        connection.Open();
        using var command = connection.CreateCommand();
        command.CommandText = schema;
        command.ExecuteNonQuery();
        return database;
    }

    /// <summary>Copie d'une base existante (par exemple une copie de gemi.db de production), jamais l'original.</summary>
    public static TestDatabase CopyOf(string sourcePath)
    {
        var database = new TestDatabase(NewDirectory());
        File.Copy(sourcePath, database.FilePath);
        return database;
    }

    public void Dispose()
    {
        if (SqlServerDatabase is { } name)
        {
            SqlConnection.ClearAllPools();
            using var master = new SqlConnection(GemiTestHost.SqlServerTarget("master").ConnectionString());
            master.Open();
            master.Execute($"IF DB_ID(N'{name}') IS NOT NULL BEGIN ALTER DATABASE [{name}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [{name}]; END");
        }
        SqliteConnection.ClearAllPools();
        try
        {
            System.IO.Directory.Delete(Directory, recursive: true);
        }
        catch (IOException)
        {
            // Fichier encore verrouillé (Windows) : le dossier temporaire sera nettoyé par le système.
        }
    }

    private static string NewDirectory()
    {
        var path = Path.Combine(Path.GetTempPath(), "gemi-tests", Guid.NewGuid().ToString("N"));
        System.IO.Directory.CreateDirectory(path);
        return path;
    }
}
