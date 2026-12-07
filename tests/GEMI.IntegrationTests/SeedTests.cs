using System.Text.Json;
using System.Text.Json.Nodes;
using Dapper;
using GEMI.IntegrationTests.Infrastructure;
using Microsoft.Data.Sqlite;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>
/// Étape 1 : une installation neuve .NET contient les mêmes données de départ qu'une installation neuve Next.js
/// (Fixtures/seed_next_fresh.json, produit par lib/db.js ; dates et dossier de sauvegarde exclus).
/// </summary>
public sealed class SeedTests
{
    public static TheoryData<string> SeedTables =>
    [
        "organization_profile", "users", "organizational_units", "warehouses", "storage_locations",
        "ranks", "settings", "equipment_categories", "consumable_categories",
    ];

    [Theory]
    [MemberData(nameof(SeedTables))]
    public async Task A_new_installation_has_the_nextjs_starting_data(string table)
    {
        var expected = JsonNode.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "seed_next_fresh.json")))![table]!
            .AsArray().Select(row => Normalize(row!.AsObject())).Order().ToList();

        await using var host = await GemiTestHost.StartAsync();
        await using var connection = new SqliteConnection($"Data Source={host.Database.FilePath};Pooling=False");
        var columns = JsonNode.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "seed_next_fresh.json")))![table]!
            .AsArray()[0]!.AsObject().Select(p => p.Key).ToList();
        var rows = (await connection.QueryAsync($"SELECT {string.Join(", ", columns.Select(c => $"[{c}]"))} FROM {table}"))
            .Cast<IDictionary<string, object?>>()
            .Select(row => Normalize(row))
            .Order()
            .ToList();

        Assert.Equal(expected, rows);
    }

    private static string Normalize(JsonObject row) =>
        string.Join(" | ", row.OrderBy(p => p.Key).Select(p => $"{p.Key}={Value(p.Value)}"));

    private static string Normalize(IDictionary<string, object?> row) =>
        string.Join(" | ", row.OrderBy(p => p.Key).Select(p => $"{p.Key}={Value(p.Value)}"));

    private static string Value(JsonNode? node) => node is null ? "NULL" : node.GetValueKind() switch
    {
        JsonValueKind.String => CanonicalJson(node.GetValue<string>()),
        _ => node.ToJsonString(),
    };

    private static string Value(object? value) => value switch
    {
        null => "NULL",
        string text => CanonicalJson(text),
        _ => Convert.ToString(value, System.Globalization.CultureInfo.InvariantCulture)!,
    };

    /// <summary>Les textes JSON (metadata_schema) sont comparés sur leur contenu, pas sur leur mise en forme.</summary>
    private static string CanonicalJson(string text)
    {
        if (text.Length > 0 && (text[0] == '[' || text[0] == '{'))
        {
            try { return JsonNode.Parse(text)!.ToJsonString(); } catch (JsonException) { }
        }
        return text;
    }
}
