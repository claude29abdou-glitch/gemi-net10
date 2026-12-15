using GEMI.IntegrationTests.Infrastructure;
using GEMI.Modules.Acquisitions.Core.Features.Orders;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>Retours utilisateur : listes « Marque » / « Modèle » du bon de sortie, avec ajout direct par « + ».</summary>
public sealed class BrandModelCatalogTests
{
    [Fact]
    public async Task Brands_and_models_come_from_existing_equipment_and_new_ones_can_be_added_once()
    {
        await using var host = await GemiTestHost.StartAsync();
        await using var admin = host.As();
        // Matériel existant : « HP / ProDesk » (TestData), plus une variante de casse et d'espaces.
        await TestData.EquipmentInStockAsync(host);
        var second = await TestData.EquipmentInStockAsync(host);
        await host.ExecuteAsync("UPDATE equipment SET brand = ' hp ', model = NULL WHERE id = @second", new { second });

        var catalog = await admin.QueryAsync(new GetBrandModelCatalogQuery());
        Assert.Contains("HP", catalog.Brands);
        Assert.Single(catalog.Brands, b => string.Equals(b, "HP", StringComparison.OrdinalIgnoreCase));
        Assert.Equal(["ProDesk"], catalog.ModelsOf("hp"));

        Assert.Equal("Lenovo", await admin.SendAsync(new AddBrandModelCommand("Lenovo", null)));
        Assert.Equal("ThinkCentre M70q", await admin.SendAsync(new AddBrandModelCommand("Lenovo", "ThinkCentre M70q")));
        // Un second ajout identique ne crée pas de doublon.
        await admin.SendAsync(new AddBrandModelCommand("LENOVO", "ThinkCentre M70q"));
        Assert.Equal(2, await host.ScalarAsync<long>("SELECT COUNT(*) FROM reference_values WHERE reference_type LIKE 'equipment_%'"));

        catalog = await admin.QueryAsync(new GetBrandModelCatalogQuery());
        Assert.Contains("Lenovo", catalog.Brands);
        Assert.Equal(["ThinkCentre M70q"], catalog.ModelsOf("Lenovo"));
        Assert.Equal(catalog.Brands, (await admin.QueryAsync(new GetAcquisitionReferencesQuery())).BrandModels!.Brands);
    }
}
