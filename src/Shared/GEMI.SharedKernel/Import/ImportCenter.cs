using System.Globalization;

namespace GEMI.SharedKernel.Import;

/// <summary>
/// Réponse d'une action du centre d'importation (POST /api/import) : message, document ou ordre créés, compteurs,
/// lignes ignorées et, si le magasin récepteur doit être confirmé, la clé à renvoyer avec l'import.
/// </summary>
public sealed record ImportCenterResult(
    string Message,
    string? DocumentId = null,
    string? DocumentNumber = null,
    string? OrderId = null,
    int ImportedCount = 0,
    int Imported = 0,
    int Updated = 0,
    IReadOnlyList<string>? Errors = null,
    bool RequiresDestinationConfirmation = false,
    string? DestinationKey = null,
    IReadOnlyList<string>? DestinationNames = null,
    int AffectedCount = 0);

/// <summary>Valeurs d'une ligne importée (clés canoniques de mapRowFields) : clean, numberValue, today de lib/equipment-import.js.</summary>
public static class ImportValues
{
    public static string Field(IReadOnlyDictionary<string, string> row, params string[] keys)
    {
        foreach (var key in keys)
        {
            if (row.TryGetValue(key, out var value) && !string.IsNullOrWhiteSpace(value)) return value.Trim();
        }
        return "";
    }

    public static string Clean(string? value) => (value ?? "").Trim();

    /// <summary>numberValue : Number(value) s'il est fini, sinon 0 (une cellule vide vaut 0).</summary>
    public static decimal Number(string? value)
    {
        var text = Clean(value);
        if (text.Length == 0) return 0;
        return decimal.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var number) ? number : 0;
    }

    /// <summary>Vrai si la cellule « Hors plan » vaut oui (Oui, Yes, 1, نعم…), faux pour Non / لا / vide.</summary>
    public static bool Flag(string? value) =>
        Clean(value).ToLowerInvariant() is "1" or "true" or "oui" or "yes" or "o" or "y" or "x" or "نعم";

    public static string Today() => DateTime.UtcNow.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    public static string NewId(string prefix) => $"{prefix}-{Guid.NewGuid()}";
}
