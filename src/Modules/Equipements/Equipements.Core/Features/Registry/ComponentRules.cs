using GEMI.SharedKernel.Catalog;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Equipements.Core.Features.Registry;

/// <summary>Composant nettoyé (sortie de cleanEquipmentComponents).</summary>
internal sealed record CleanComponent(string Id, string ComponentType, string? CategoryId, string Designation, string Brand,
    string Model, string SerialNumber, string InventoryNumber, string Notes, int SortOrder);

/// <summary>Règles communes aux composants d'un lot (saisie C11, modification).</summary>
internal static class ComponentRules
{
    /// <summary>cleanEquipmentComponents : au plus 50 lignes, type connu, désignation par défaut, ordre = position.</summary>
    public static List<CleanComponent> Clean(IEnumerable<ComponentForm> components) =>
        components.Take(50).Select((c, index) =>
        {
            var raw = (c.ComponentType ?? "OTHER").Trim().ToUpperInvariant();
            var type = EquipmentCatalog.ComponentTypes.Any(t => t.Value == raw) ? raw : "OTHER";
            var label = EquipmentCatalog.ComponentTypes.FirstOrDefault(t => t.Value == type)?.Label ?? "مكوّن آخر";
            var designation = string.IsNullOrWhiteSpace(c.Designation) ? label : c.Designation.Trim();
            return new CleanComponent((c.Id ?? "").Trim(), type, string.IsNullOrEmpty(c.CategoryId) ? null : c.CategoryId, designation,
                (c.Brand ?? "").Trim(), (c.Model ?? "").Trim(), (c.SerialNumber ?? "").Trim(), (c.InventoryNumber ?? "").Trim(),
                (c.Notes ?? "").Trim(), index);
        }).ToList();

    /// <summary>Catégories par défaut des composants (codes DISPLAYS, PC-DESK, STORAGE, PERIPHERALS, UPS, NETWORK, COMPONENTS).</summary>
    public static async Task<IReadOnlyDictionary<string, string>> LoadDefaultCategoriesAsync(IDbSession db) =>
        (await db.QueryAsync<(string Code, string Id)>("""
            SELECT code, MIN(id) FROM equipment_categories
            WHERE code IN ('DISPLAYS', 'PC-DESK', 'STORAGE', 'PERIPHERALS', 'UPS', 'NETWORK', 'COMPONENTS')
            GROUP BY code
            """)).ToDictionary(x => x.Code, x => x.Id);

    /// <summary>Catégorie propre d'un composant : la sienne, sinon celle de son type, sinon celle du matériel.</summary>
    public static string? CategoryFor(CleanComponent component, IReadOnlyDictionary<string, string> defaults, string equipmentCategoryId)
    {
        if (!string.IsNullOrEmpty(component.CategoryId)) return component.CategoryId;
        string? Cat(string code) => defaults.GetValueOrDefault(code);
        return component.ComponentType switch
        {
            "MONITOR" => Cat("DISPLAYS"),
            "SYSTEM_UNIT" => Cat("PC-DESK"),
            "STORAGE_DRIVE" => Cat("STORAGE") ?? Cat("PC-DESK"),
            "KEYBOARD" or "MOUSE" or "VIDEO_CABLE" or "POWER_CABLE" or "NETWORK_CABLE" => Cat("PERIPHERALS") ?? Cat("PC-DESK"),
            "POWER_ADAPTER" or "BATTERY" => Cat("UPS"),
            "NETWORK_MODULE" => Cat("NETWORK"),
            "RAM" => Cat("COMPONENTS"),
            _ => null,
        } ?? equipmentCategoryId;
    }
}
