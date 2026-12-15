using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using GEMI.IntegrationTests.Infrastructure;
using GEMI.Modules.Documents.Contracts;
using GEMI.Modules.Documents.Core.Features.Registry;
using GEMI.Modules.Identite.Core.Security;
using GEMI.SharedKernel.Security;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>
/// Portage de test-workflow.mjs sur une installation neuve. Le jeton de session Next.js (createSessionToken) n'a pas
/// d'équivalent : l'application .NET utilise le cookie d'authentification d'ASP.NET Core.
/// </summary>
public sealed class WorkflowTests
{
    [Fact]
    public void Passwords_are_hashed_with_scrypt()
    {
        var hash = Scrypt.Hash("GemiAdmin2026!");
        Assert.StartsWith("scrypt$", hash);
        Assert.True(Scrypt.Verify("GemiAdmin2026!", hash));
        Assert.False(Scrypt.Verify("WrongPassword", hash));
    }

    [Fact]
    public async Task C11_and_C12_numbers_follow_annual_series()
    {
        await using var host = await GemiTestHost.StartAsync();
        await using var admin = host.As(Roles.Admin);
        var year = DateTime.Now.Year;
        Task<string> NextAsync(string type, int forYear) =>
            admin.RunAsync(sp => sp.GetRequiredService<IDocumentsApi>().NextAnnualNumberAsync(type, forYear));
        async Task<string> NextC12Async(bool consumablesOnly) =>
            (await admin.QueryAsync(new PreviewC12NumberQuery("distribution", consumablesOnly, null, null))).Suggested;
        Task InsertAsync(string id, string type, string number) =>
            host.ExecuteAsync("INSERT INTO accounting_documents (id, type, number) VALUES (@id, @type, @number)", new { id, type, number });

        Assert.Equal($"C12 01/{year}", await NextAsync("C12", year));
        await InsertAsync("doc-n1", "C12", $"C12 01/{year}");
        await InsertAsync("doc-n2", "C12", $"C12 02/{year}");
        Assert.Equal($"C12 03/{year}", await NextAsync("C12", year));
        // Les C12 de consommables seuls ont leur propre série ; les C12 de matériel n'en sont pas affectés.
        Assert.Equal($"C12C 01/{year}", await NextC12Async(consumablesOnly: true));
        await InsertAsync("doc-n2c", "C12", $"C12C 01/{year}");
        Assert.Equal($"C12C 02/{year}", await NextC12Async(consumablesOnly: true));
        Assert.Equal($"C12 03/{year}", await NextC12Async(consumablesOnly: false));
        Assert.Equal($"C12 01/{year + 1}", await NextAsync("C12", year + 1));
        Assert.Equal($"C11 01/{year}", await NextAsync("C11", year));
        await InsertAsync("doc-n3", "C11", $"C11 01/{year}");
        Assert.Equal($"C11 02/{year}", await NextAsync("C11", year));
        // C11 : le numéro suit le dernier utilisé, les trous ne sont pas repris.
        await InsertAsync("doc-n4", "C11", $"C11 05/{year}");
        Assert.Equal($"C11 06/{year}", await NextAsync("C11", year));
        // Les C12 continuent de reprendre le premier numéro libre.
        await InsertAsync("doc-n5", "C12", $"C12 07/{year}");
        Assert.Equal($"C12 03/{year}", await NextAsync("C12", year));
    }

    [Fact]
    public async Task Fresh_install_reference_data_matches_the_Next_rules()
    {
        await using var host = await GemiTestHost.StartAsync();
        Assert.Equal(2, await host.ScalarAsync<long>("SELECT COUNT(*) FROM warehouses"));
        Assert.Equal(0, await host.ScalarAsync<long>("SELECT COUNT(*) FROM storage_locations WHERE name LIKE '%الرف%'"));
        foreach (var table in new[] { "equipment_categories", "consumable_categories" })
        {
            foreach (var (code, schema) in await host.QueryAsync<(string, string?)>($"SELECT code, metadata_schema FROM {table}"))
            {
                Assert.True(JsonNode.Parse(schema ?? "[]")!.AsArray().Count > 0, $"{table} {code} sans champs spécifiques");
            }
        }
        Assert.False(string.IsNullOrEmpty(await host.ScalarAsync<string>(
            "SELECT institution_acronym_fr FROM organization_profile WHERE singleton_key = 1")));
        Assert.False(string.IsNullOrEmpty(await host.ScalarAsync<string>(
            "SELECT p.name FROM organizational_units u JOIN organizational_units p ON p.id = u.parent_id " +
            "WHERE u.is_accounting_entity = 1 ORDER BY u.created_at LIMIT 1")));
        Assert.Equal("INV-", await host.ScalarAsync<string>("SELECT value FROM settings WHERE key = 'inventory_prefix'"));
    }

    [Fact]
    public void C12_signature_lines_stay_blank_for_handwritten_signing()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "GEMI.sln"))) directory = directory.Parent;
        var template = File.ReadAllText(Path.Combine(directory!.FullName,
            "src", "Modules", "Documents", "Documents.Web", "Components", "C12OfficialDocument.razor"));
        Assert.DoesNotContain("مؤشر إلكترونيا", template);
        Assert.Equal(2, Regex.Matches(template, @"<b>الإمضاء :</b> \.{24}").Count);
    }
}
