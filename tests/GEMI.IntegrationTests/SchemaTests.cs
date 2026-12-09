using Dapper;
using GEMI.IntegrationTests.Infrastructure;
using GEMI.SharedKernel.Persistence;
using Microsoft.Data.Sqlite;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>
/// Étape 1 : la version .NET crée et met à jour gemi.db sans la version Next.js,
/// avec exactement le schéma de lib/db.js, et ouvre une base Next.js existante sans rien perdre.
/// </summary>
public sealed class SchemaTests
{
    [SqliteOnlyFact]
    public async Task A_new_installation_creates_the_database_file()
    {
        await using var host = await GemiTestHost.StartAsync(TestDatabase.New());

        Assert.True(File.Exists(host.Database.FilePath));
        Assert.Equal(SqliteSchema.CurrentVersion, await host.ScalarAsync<long>("PRAGMA user_version"));
        Assert.Equal("wal", await host.ScalarAsync<string>("PRAGMA journal_mode"));
    }

    [SqliteOnlyFact]
    public async Task A_new_database_has_exactly_the_schema_of_a_new_nextjs_installation()
    {
        using var reference = TestDatabase.CreateEmpty("schema_next_fresh.sql");
        await using var host = await GemiTestHost.StartAsync(TestDatabase.New());

        var expected = Describe(reference.FilePath);
        var actual = Describe(host.Database.FilePath);

        Assert.Equal(expected.Tables, actual.Tables);
        Assert.Equal(expected.Indexes, actual.Indexes);
        foreach (var table in expected.Tables)
        {
            Assert.Equal(expected.Columns[table], actual.Columns[table]);
        }
    }

    [SqliteOnlyFact]
    public async Task An_existing_nextjs_database_opens_unchanged_and_keeps_its_data()
    {
        var database = TestDatabase.CreateEmpty();
        var before = Describe(database.FilePath);
        await using (var connection = Open(database.FilePath))
        {
            await connection.ExecuteAsync("""
                INSERT INTO organization_profile (id, institution_name, unit_name, managing_service, backup_directory)
                VALUES ('org-existante', 'Établissement existant', 'Unité', 'Service', 'D:\sauvegardes');
                """);
        }

        await using var host = await GemiTestHost.StartAsync(database);

        var after = Describe(database.FilePath);
        Assert.Equal(before.Tables, after.Tables);
        Assert.Equal(before.Indexes, after.Indexes);
        foreach (var table in before.Tables)
        {
            Assert.Equal(before.Columns[table], after.Columns[table]);
        }
        var profile = Assert.Single(await host.QueryAsync<(string Id, string InstitutionName, string BackupDirectory)>(
            "SELECT id, institution_name, backup_directory FROM organization_profile"));
        Assert.Equal(("org-existante", "Établissement existant", @"D:\sauvegardes"), profile);
    }

    [SqliteOnlyFact]
    public async Task An_older_database_receives_the_missing_columns()
    {
        var database = TestDatabase.CreateEmpty("schema_next_fresh.sql");
        await using (var connection = Open(database.FilePath))
        {
            // Colonnes ajoutées par ensureColumn dans les versions récentes de lib/db.js.
            await connection.ExecuteAsync("""
                DROP INDEX IF EXISTS idx_equipment_components_inv;
                ALTER TABLE maintenance_cases DROP COLUMN equipment_serial_override;
                ALTER TABLE equipment_components DROP COLUMN inventory_number;
                """);
        }

        await using var host = await GemiTestHost.StartAsync(database);

        var columns = Describe(database.FilePath).Columns;
        Assert.Contains(columns["maintenance_cases"], c => c.StartsWith("equipment_serial_override "));
        Assert.Contains(columns["equipment_components"], c => c.StartsWith("inventory_number "));
        Assert.Contains("idx_equipment_components_inv(inventory_number)", Describe(database.FilePath).Indexes);
    }

    [SqliteOnlyFact]
    public async Task Applying_the_schema_twice_changes_nothing()
    {
        using var database = TestDatabase.New();
        await using var connection = Open(database.FilePath);

        var first = SqliteSchema.Apply(connection);
        var once = Describe(database.FilePath);
        var second = SqliteSchema.Apply(connection);

        Assert.Equal(first, second);
        var twice = Describe(database.FilePath);
        Assert.Equal(once.Tables, twice.Tables);
        Assert.Equal(once.Indexes, twice.Indexes);
    }

    private static SqliteConnection Open(string path)
    {
        var connection = new SqliteConnection($"Data Source={path};Pooling=False");
        connection.Open();
        return connection;
    }

    private sealed record SchemaDescription(
        IReadOnlyList<string> Tables, IReadOnlyList<string> Indexes, IReadOnlyDictionary<string, IReadOnlyList<string>> Columns);

    /// <summary>Tables, index (avec leurs colonnes) et colonnes (type, NOT NULL, défaut, clé), indépendamment de l'ordre.</summary>
    private static SchemaDescription Describe(string path)
    {
        using var connection = Open(path);
        var tables = connection.Query<string>(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").AsList();
        var indexes = connection.Query<string>(
            "SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%' ORDER BY name").AsList();
        var indexDetails = indexes.Select(name =>
            $"{name}({string.Join(",", connection.Query<string>($"SELECT name FROM pragma_index_info('{name}') ORDER BY seqno"))})").ToList();
        var columns = tables.ToDictionary(table => table, table => (IReadOnlyList<string>)connection
            .Query<(string Name, string Type, long NotNull, string? Default, long Pk)>(
                $"SELECT name, type, \"notnull\", dflt_value, pk FROM pragma_table_info('{table}')")
            .Select(c => $"{c.Name} {c.Type} notnull={c.NotNull} default={c.Default} pk={c.Pk}")
            .Order()
            .ToList());
        var foreignKeys = tables.ToDictionary(table => table, table => connection
            .Query<string>($"SELECT \"from\" || '->' || \"table\" || '.' || \"to\" || ' ' || on_delete FROM pragma_foreign_key_list('{table}')")
            .Order()
            .ToList());
        foreach (var table in tables)
        {
            columns = columns.ToDictionary(kv => kv.Key,
                kv => kv.Key == table ? (IReadOnlyList<string>)kv.Value.Concat(foreignKeys[table].Select(fk => $"FK {fk}")).ToList() : kv.Value);
        }
        return new SchemaDescription(tables, indexDetails, columns);
    }
}
