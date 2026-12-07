using GEMI.Modules.Organisation.Contracts.Extensibility;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Organisation.Core.Features.Settings;

/// <summary>
/// Fige dans les documents et commandes déjà émis les désignations actuelles des structures et des personnes,
/// avant leur modification (ex-freezeDocumentReferences). À appeler dans la transaction de la modification.
/// </summary>
internal sealed class ReferenceFreezer(IDbSession db, IEnumerable<IReferenceSnapshotKeeper> keepers)
{
    public async Task FreezeAsync()
    {
        var units = await db.QueryAsync<dynamic>("""
            SELECT u.*, p.name AS parent_name, p.name_ar AS parent_name_ar, p.name_fr AS parent_name_fr
            FROM organizational_units u LEFT JOIN organizational_units p ON p.id = u.parent_id
            """);
        var people = await db.QueryAsync<dynamic>("""
            SELECT pe.*, r.label_ar AS rank_label_ar, r.label_fr AS rank_label_fr
            FROM personnel pe LEFT JOIN ranks r ON r.id = pe.rank_id
            """);
        var source = new ReferenceSnapshotSource(ToMap(units), ToMap(people));
        foreach (var keeper in keepers)
        {
            await keeper.FreezeAsync(source);
        }
    }

    private static IReadOnlyDictionary<string, IReadOnlyDictionary<string, object?>> ToMap(IEnumerable<dynamic> rows)
    {
        var map = new Dictionary<string, IReadOnlyDictionary<string, object?>>();
        foreach (IDictionary<string, object?> row in rows)
        {
            // Mêmes valeurs que SQLite dans le JSON des instantanés : booléens 0/1, dates texte.
            var values = row.ToDictionary(kv => kv.Key, kv => kv.Value switch
            {
                bool b => (object?)(b ? 1 : 0),
                DateTime d => d.ToString("yyyy-MM-dd HH:mm:ss"),
                DBNull => null,
                var v => v,
            });
            map[(string)row["id"]!] = values;
        }
        return map;
    }
}
