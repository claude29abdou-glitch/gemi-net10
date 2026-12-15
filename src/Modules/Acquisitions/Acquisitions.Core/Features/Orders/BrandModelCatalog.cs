using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using GEMI.SharedKernel.Text;
using static GEMI.Modules.Acquisitions.Core.Features.Orders.AcquisitionSupport;

namespace GEMI.Modules.Acquisitions.Core.Features.Orders;

/// <summary>Marques et modèles connus (matériel, composants, lignes d'ordre et référentiel), pour les listes de saisie.</summary>
public sealed record BrandModelCatalog(IReadOnlyList<string> Brands, IReadOnlyList<BrandModel> Models)
{
    public static readonly BrandModelCatalog Empty = new([], []);

    /// <summary>Modèles de la marque (tous les modèles si la marque est vide ou inconnue).</summary>
    public IReadOnlyList<string> ModelsOf(string? brand)
    {
        var key = BrandModelStore.Key(brand);
        var matching = key.Length == 0 ? Models : Models.Where(m => BrandModelStore.Key(m.Brand) == key).ToList();
        if (matching.Count == 0) matching = Models;
        return matching.Select(m => m.Model).Distinct(StringComparer.OrdinalIgnoreCase).OrderBy(m => m, StringComparer.OrdinalIgnoreCase).ToList();
    }
}

public sealed record BrandModel(string Brand, string Model);

/// <summary>GET : catalogue des marques et modèles.</summary>
public sealed record GetBrandModelCatalogQuery : IQuery<BrandModelCatalog>;

/// <summary>Ajout d'une marque (Model vide) ou d'un modèle de cette marque au référentiel (reference_values).</summary>
public sealed record AddBrandModelCommand(string Brand, string? Model) : ICommand<string>;

internal static class BrandModelStore
{
    public const string BrandType = "equipment_brand";
    public const string ModelType = "equipment_model";

    public static string Key(string? text) => (text ?? string.Empty).Trim().ToUpperInvariant();

    public static async Task<BrandModelCatalog> LoadAsync(IDbSession db)
    {
        var rows = await db.QueryAsync<(string? Brand, string? Model)>("""
            SELECT brand, model FROM equipment
            UNION ALL SELECT brand, model FROM equipment_components
            UNION ALL SELECT brand, NULL FROM acquisition_order_lines
            UNION ALL SELECT b.label_fr, NULL FROM reference_values b WHERE b.reference_type = 'equipment_brand' AND b.is_active = 1
            UNION ALL SELECT COALESCE(b.label_fr, ''), m.label_fr FROM reference_values m
              LEFT JOIN reference_values b ON b.id = m.parent_id
              WHERE m.reference_type = 'equipment_model' AND m.is_active = 1
            """);
        // Même marque écrite de plusieurs façons (« HP », « hp ») : on garde l'écriture la plus fréquente.
        var brandSpellings = new Dictionary<string, Dictionary<string, int>>();
        var models = new Dictionary<string, BrandModel>();
        foreach (var (brand, model) in rows)
        {
            var cleanBrand = (brand ?? string.Empty).Trim();
            var cleanModel = (model ?? string.Empty).Trim();
            if (cleanBrand.Length > 0)
            {
                var spellings = brandSpellings.TryGetValue(Key(cleanBrand), out var found) ? found : brandSpellings[Key(cleanBrand)] = new();
                spellings[cleanBrand] = spellings.GetValueOrDefault(cleanBrand) + 1;
            }
            if (cleanModel.Length > 0) models.TryAdd($"{Key(cleanBrand)}|{Key(cleanModel)}", new BrandModel(cleanBrand, cleanModel));
        }
        var brands = brandSpellings.ToDictionary(e => e.Key,
            e => e.Value.OrderByDescending(v => v.Value).ThenBy(v => v.Key, StringComparer.Ordinal).First().Key);
        return new BrandModelCatalog(
            brands.Values.OrderBy(b => b, StringComparer.OrdinalIgnoreCase).ToList(),
            models.Values.OrderBy(m => m.Brand, StringComparer.OrdinalIgnoreCase).ThenBy(m => m.Model, StringComparer.OrdinalIgnoreCase).ToList());
    }
}

internal sealed class BrandModelHandlers(IDbSession db, ICurrentUser user, IAuditLog audit)
    : IQueryHandler<GetBrandModelCatalogQuery, BrandModelCatalog>,
      ICommandHandler<AddBrandModelCommand, string>
{
    public Task<BrandModelCatalog> HandleAsync(GetBrandModelCatalogQuery query, CancellationToken cancellationToken = default)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        return BrandModelStore.LoadAsync(db);
    }

    public async Task<string> HandleAsync(AddBrandModelCommand command, CancellationToken cancellationToken = default)
    {
        Demand(user, Operation.Equipment);
        var brand = (command.Brand ?? string.Empty).Trim();
        var model = (command.Model ?? string.Empty).Trim();
        if (brand.Length == 0 && model.Length == 0) throw new BusinessRuleException("Saisissez une marque ou un modèle");
        if (brand.Length > 120 || model.Length > 120) throw new BusinessRuleException("Libellé trop long (120 caractères au plus)");

        string? brandId = null;
        if (brand.Length > 0)
        {
            brandId = await EnsureAsync(BrandModelStore.BrandType, brand, parentId: null);
        }
        if (model.Length == 0) return brand;
        await EnsureAsync(BrandModelStore.ModelType, model, brandId);
        return model;
    }

    /// <summary>Valeur existante (même code, même marque) ou nouvelle ligne du référentiel.</summary>
    private async Task<string> EnsureAsync(string type, string label, string? parentId)
    {
        var code = parentId is null ? BrandModelStore.Key(label) : $"{parentId}:{BrandModelStore.Key(label)}";
        var existing = await db.ExecuteScalarAsync<string>(
            "SELECT id FROM reference_values WHERE reference_type = @type AND code = @code", new { type, code });
        if (existing is not null)
        {
            await db.ExecuteAsync("UPDATE reference_values SET is_active = 1, updated_at = CURRENT_TIMESTAMP WHERE id = @existing AND is_active = 0", new { existing });
            return existing;
        }
        var id = Ids.New("ref");
        await db.ExecuteAsync("""
            INSERT INTO reference_values (id, reference_type, code, label_fr, label_ar, parent_id, is_active, sort_order)
            VALUES (@id, @type, @code, @label, @label, @parentId, 1, 0)
            """, new { id, type, code, label, parentId });
        await audit.WriteAsync(user.UserId, "CREATE_REFERENCE", "ReferenceValue", id, new { referenceType = type, code });
        return id;
    }
}
