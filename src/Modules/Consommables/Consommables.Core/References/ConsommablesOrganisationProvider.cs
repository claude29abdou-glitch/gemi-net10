using GEMI.Modules.Organisation.Contracts.Extensibility;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Consommables.Core.References;

/// <summary>Articles consommables rattachés aux catégories d'Organisation.</summary>
internal sealed class ConsommablesOrganisationProvider(IDbSession db) : IOrganisationReferenceProvider
{
    private sealed record Article(string? CategoryId, string? Category);

    public async Task<IReadOnlyDictionary<string, int>> CountConsumablesByCategoryAsync(IReadOnlyList<ConsumableCategoryKey> categories, bool activeOnly)
    {
        // L'ancienne version reconnaissait la catégorie par son id, son code ou son libellé arabe (données importées).
        var articles = await db.QueryAsync<Article>(
            $"SELECT category_id, category FROM consumables {(activeOnly ? "WHERE is_active = 1" : "")}");
        return categories.ToDictionary(
            c => c.Id,
            c => articles.Count(a => a.CategoryId == c.Id || a.Category == c.Code || a.Category == c.NameAr));
    }
}
