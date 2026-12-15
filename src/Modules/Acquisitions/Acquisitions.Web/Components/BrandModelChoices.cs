using GEMI.Modules.Acquisitions.Core.Features.Orders;
using GEMI.SharedKernel.Application;
using GEMI.SharedUI.Components;

namespace GEMI.Modules.Acquisitions.Web.Components;

/// <summary>
/// Listes « Marque » et « Modèle » des fenêtres de saisie : choix connus (matériel, composants, référentiel) et ajout
/// direct d'une nouvelle marque ou d'un nouveau modèle par le bouton « + » de la liste.
/// </summary>
public sealed class BrandModelChoices(IDispatcher dispatcher, Action<string> onError)
{
    private BrandModelCatalog catalog = BrandModelCatalog.Empty;

    public void Load(BrandModelCatalog? source) => catalog = source ?? BrandModelCatalog.Empty;

    public IReadOnlyList<ChoiceOption> Brands => catalog.Brands.Select(b => new ChoiceOption(b, b)).ToList();

    public IReadOnlyList<ChoiceOption> ModelsOf(string? brand) => catalog.ModelsOf(brand).Select(m => new ChoiceOption(m, m)).ToList();

    public Task<string?> AddBrandAsync(string brand) => AddAsync(brand, null);

    public Func<string, Task<string?>> AddModelFor(string? brand) => model => AddAsync(brand ?? string.Empty, model);

    private async Task<string?> AddAsync(string brand, string? model)
    {
        try
        {
            var created = await dispatcher.SendAsync(new AddBrandModelCommand(brand, model));
            var brands = catalog.Brands.ToList();
            var models = catalog.Models.ToList();
            if (brand.Trim().Length > 0 && !brands.Contains(brand.Trim(), StringComparer.OrdinalIgnoreCase)) brands.Add(brand.Trim());
            if (!string.IsNullOrWhiteSpace(model)) models.Add(new BrandModel(brand.Trim(), created));
            catalog = new BrandModelCatalog(
                brands.OrderBy(b => b, StringComparer.OrdinalIgnoreCase).ToList(),
                models.OrderBy(m => m.Brand, StringComparer.OrdinalIgnoreCase).ThenBy(m => m.Model, StringComparer.OrdinalIgnoreCase).ToList());
            return created;
        }
        catch (BusinessRuleException ex)
        {
            onError(ex.Message);
            return null;
        }
    }
}
