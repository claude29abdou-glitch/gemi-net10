using GEMI.IntegrationTests.Infrastructure;
using GEMI.SharedKernel.Import;
using GEMI.SharedUI.Formatting;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>Portage de test-import-roundtrip.mjs, test-location-persistence.mjs et test-date-format.mjs.</summary>
public sealed class ImportDateLocationTests
{
    private static string ModelPath(string file)
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "GEMI.sln"))) directory = directory.Parent;
        return Path.Combine(directory!.FullName, "src", "GEMI.Web", "wwwroot", "models", file);
    }

    private static List<Dictionary<string, string>> Read(string file)
    {
        using var stream = File.OpenRead(ModelPath(file));
        return ImportFiles.ReadRows(stream, file).Select(ImportFiles.MapRowFields).ToList();
    }

    [Fact]
    public void Downloadable_OM_models_read_back_the_same_rows_from_Excel_and_Word()
    {
        var excel = Read("LOGECI_Modele_Equipement_OM_ar.xlsx");
        var word = Read("LOGECI_Modele_Equipement_OM_ar.docx");
        Assert.NotEmpty(excel);
        Assert.NotEmpty(word);
        Assert.True(excel[0].ContainsKey("designation"), string.Join(", ", excel[0].Keys));
        Assert.False(string.IsNullOrEmpty(excel[0]["designation"]));
        Assert.Equal(excel[0]["designation"], word[0]["designation"]);
    }

    [Fact]
    public async Task User_locations_survive_a_restart()
    {
        var database = TestDatabase.New();
        await using (var first = await GemiTestHost.StartAsync(database, ownsDatabase: false))
        {
            var warehouse = await first.ScalarAsync<string>("SELECT id FROM warehouses ORDER BY id LIMIT 1");
            Assert.False(string.IsNullOrEmpty(warehouse));
            await first.ExecuteAsync("""
                INSERT INTO storage_locations (id, code, name, warehouse_id) VALUES ('test-custom-location', 'TEST-LOCATION', 'Custom location', @warehouse);
                UPDATE storage_locations SET name = 'Customized main' WHERE id = 'loc-main';
                """, new { warehouse });
        }
        await using var restarted = await GemiTestHost.StartAsync(database);
        Assert.Equal("Custom location", await restarted.ScalarAsync<string>("SELECT name FROM storage_locations WHERE id = 'test-custom-location'"));
        Assert.Equal("Customized main", await restarted.ScalarAsync<string>("SELECT name FROM storage_locations WHERE id = 'loc-main'"));
    }

    [Theory]
    [InlineData("2026-11-16", "16-11-2026")]
    [InlineData("2026-1-5", "05-01-2026")]
    [InlineData("2026-11-16 08:30:00", "16-11-2026")]
    [InlineData("16/11/2026", "16-11-2026")]
    [InlineData("", "")]
    [InlineData("pas une date", "pas une date")]
    public void Dates_are_shown_as_dd_mm_yyyy(string value, string expected) => Assert.Equal(expected, DateFormat.Date(value));

    [Fact]
    public void Date_formatting_edge_cases()
    {
        Assert.Equal("16-11-2026", DateFormat.Date(new DateTime(2026, 11, 16, 12, 0, 0)));
        Assert.Equal("—", DateFormat.Date(null, "—"));
        Assert.Equal("16-11-2026 08:30", DateFormat.DateTimeText("2026-11-16 08:30:00"));
        Assert.Equal("16-11-2026", DateFormat.DateTimeText("2026-11-16"));
    }
}
