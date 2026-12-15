namespace GEMI.SharedKernel.Catalog;

/// <summary>
/// Référence fabricant d'un consommable (ex. « CF283A »), rangée dans metadata_json sous la clé « reference »
/// (pas de nouvelle colonne : le schéma reste celui de Next.js). Affichée à la suite de la désignation.
/// </summary>
public static class ConsumableReference
{
    public const string Key = "reference";

    public static string Of(string? metadataJson) =>
        EquipmentCatalog.MetadataText(EquipmentCatalog.ParseJsonObject(metadataJson)[Key]).Trim();

    /// <summary>« Toner HP 83A — CF283A » ; la désignation seule s'il n'y a pas de référence ou si elle y figure déjà.</summary>
    public static string WithDesignation(string? designation, string? metadataJson)
    {
        var name = (designation ?? string.Empty).Trim();
        var reference = Of(metadataJson);
        if (reference.Length == 0 || name.Contains(reference, StringComparison.OrdinalIgnoreCase)) return name;
        return name.Length == 0 ? reference : $"{name} — {reference}";
    }
}
