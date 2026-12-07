using Microsoft.Data.Sqlite;

namespace GEMI.IntegrationTests.Infrastructure;

/// <summary>
/// Base SQLite jetable pour un test : un fichier gemi.db neuf dans un dossier temporaire, supprimé à la fin.
/// Jamais la base réelle : <see cref="CreateEmpty"/> part du schéma de la version Next.js sans données,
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

    /// <summary>Base vide créée avec le schéma de lib/db.js (Fixtures/schema_next.sql).</summary>
    public static TestDatabase CreateEmpty()
    {
        var database = new TestDatabase(NewDirectory());
        var schema = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "schema_next.sql"));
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
