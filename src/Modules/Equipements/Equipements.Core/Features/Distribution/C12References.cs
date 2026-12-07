using GEMI.Modules.Consommables.Contracts;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Equipements.Core.Features.Distribution;

/// <summary>Personnel proposé comme détenteur (personnel de GET /api/administration).</summary>
public sealed record C12Person(string Id, string LastName, string FirstName, string? FullNameAr, string Status,
    string? OrganizationalUnitId, string? RankLabelAr, string? RankLabelFr);

/// <summary>Personnel et consommables de la fenêtre C12 (loadReferences de app/equipment/page.jsx).</summary>
public sealed record C12References(IReadOnlyList<C12Person> Personnel, IReadOnlyList<ConsumableStockDto> Consumables);

public sealed record GetC12ReferencesQuery : IQuery<C12References>;

internal sealed class GetC12ReferencesHandler(IDbSession db, IConsommablesApi consumables) : IQueryHandler<GetC12ReferencesQuery, C12References>
{
    public async Task<C12References> HandleAsync(GetC12ReferencesQuery query, CancellationToken cancellationToken = default)
    {
        // Lecture seule d'une liste d'un autre module pour un écran (même règle que le tableau de bord).
        var personnel = await db.QueryAsync<C12Person>("""
            SELECT pe.id, pe.last_name, pe.first_name, pe.full_name_ar, pe.status, pe.organizational_unit_id,
                   r.label_ar AS rank_label_ar, r.label_fr AS rank_label_fr
            FROM personnel pe
            LEFT JOIN ranks r ON r.id = pe.rank_id
            ORDER BY CASE pe.status WHEN 'ACTIVE' THEN 0 WHEN 'INACTIVE' THEN 1 ELSE 2 END, pe.last_name, pe.first_name
            """);
        return new C12References(personnel, await consumables.GetActiveAsync());
    }
}
