using GEMI.Modules.Equipements.Core.Features.Registry;
using GEMI.SharedKernel.Catalog;
using GEMI.SharedUI.Formatting;

namespace GEMI.Modules.Equipements.Web.Components;

/// <summary>État de composition d'un lot (getLotStatusInfo de lib/equipment-components.js).</summary>
public sealed record LotStatus(bool IsLot, bool IsIncomplete, int TotalCount, int ActiveCount, int DetachedCount,
    string DetachedSummary, string TooltipText);

/// <summary>Règles d'affichage du registre partagées par les vues cartes, tableau, fiche C1 et export Excel.</summary>
public static class EquipmentView
{
    public static bool IsDeployed(EquipmentListItem eq) => eq.LogisticState is "InService" or "Deployed";

    /// <summary>getLocationDisplay de app/equipment/page.jsx.</summary>
    public static string Location(EquipmentListItem eq, bool isAr)
    {
        if (IsDeployed(eq)) return isAr ? "موزع" : "Déployé";
        if (!isAr)
        {
            return First(eq.StorageLocationNameFr, eq.WarehouseNameFr, eq.LocationNameFr)
                ?? EquipmentCatalog.WarehouseDisplayName(First(eq.StorageLocationName, eq.LocationName, eq.WarehouseName), "fr");
        }
        return First(eq.StorageLocationNameAr, eq.WarehouseNameAr, eq.LocationNameAr, eq.StorageLocationName, eq.LocationName) ?? "المخزن الرئيسي";
    }

    /// <summary>Badge vert (magasin) ou bleu (déployé) de la colonne Emplacement.</summary>
    public static string LocationBadgeClass(string location) => location is "موزع" or "Déployé"
        ? "bg-blue-100 text-blue-800 border border-blue-200"
        : "bg-emerald-100 text-emerald-800 border border-emerald-200";

    /// <summary>Catégorie dans le tableau et les cartes.</summary>
    public static string Category(EquipmentListItem eq, bool isAr) => isAr
        ? First(eq.CategoryNameAr, eq.CategoryName) ?? ""
        : First(eq.CategoryNameFr) ?? EquipmentCatalog.CategoryDisplayName(First(eq.CategoryCode, eq.CategoryName), "fr");

    public static string Custodian(EquipmentListItem eq, bool isAr) =>
        (isAr ? First(eq.CustodianUnitName) : First(eq.CustodianUnitNameFr, eq.CustodianUnitName)) ?? "—";

    public static string BrandModel(EquipmentListItem eq) =>
        string.Join(' ', new[] { eq.Brand, eq.Model }.Where(v => !string.IsNullOrEmpty(v)));

    public static LotStatus Lot(EquipmentListItem eq, bool isAr)
    {
        var all = eq.AllComponents;
        var active = eq.Components;
        var detached = all.Where(c => c.IsDetached).ToList();
        var activeCount = all.Count > 0 ? all.Count(c => c.IsInLot) : active.Count;
        var totalCount = all.Count > 0 ? all.Count : active.Count + detached.Count;
        var isLot = totalCount > 0;
        var summary = string.Join(isAr ? "، " : ", ",
            detached.Select(c => First(c.Designation, c.ComponentType)).Where(v => v is not null));
        var tooltip = isAr
            ? $"حزمة منقوصة: تم اقتطاع {detached.Count} مكوّن ({summary}). المتبقي: {activeCount} من أصل {totalCount}."
            : $"Lot incomplet : {detached.Count} composant(s) détaché(s) ({summary}). Reste : {activeCount}/{totalCount}.";
        return new LotStatus(isLot, isLot && detached.Count > 0, totalCount, activeCount, detached.Count, summary, tooltip);
    }

    /// <summary>componentsSerialSummary : « Désignation: S/N | ... ».</summary>
    public static string SerialSummary(EquipmentListItem eq) => string.Join(" | ",
        eq.Components.Where(c => !string.IsNullOrEmpty(c.SerialNumber)).Select(c => $"{c.Designation}: {c.SerialNumber}"));

    private static readonly Dictionary<string, string> ExportCategoryFr = new()
    {
        ["PC-DESK"] = "Ordinateurs de Bureau (Desktops)",
        ["PC-PORT"] = "Ordinateurs Portables (Laptops)",
        ["SERVERS"] = "Serveurs et Stockage",
        ["PRINTERS"] = "Imprimantes et Scanners",
        ["NETWORK"] = "Équipements Réseau",
        ["UPS"] = "Onduleurs et Alimentation",
        ["DISPLAYS"] = "Écrans et Affichage",
    };

    /// <summary>Colonnes et lignes de exportToExcel (registre C1 ou liste de réforme).</summary>
    public static (string[] Headers, List<object?[]> Rows) ExportRows(IReadOnlyList<EquipmentListItem> items, bool isAr)
    {
        string[] headers = isAr
            ? ["رقم", "رقم الجرد", "التسمية", "الصنف", "العلامة", "النموذج", "الرقم التسلسلي", "المكوّنات المتتبعة", "الحالة التقنية", "الوضعية اللوجستية", "الوحدة الحائزة", "مكان التواجد"]
            : ["N°", "N° Inventaire", "Désignation", "Catégorie", "Marque", "Modèle", "N° Série (S/N)", "Composants du lot", "État technique", "Situation logistique", "Structure détentrice", "Emplacement"];
        var lang = isAr ? "ar" : "fr";
        var rows = items.Select((eq, i) => new object?[]
        {
            i + 1,
            eq.InventoryNumber,
            eq.Designation,
            isAr ? eq.CategoryName : ExportCategoryFr.GetValueOrDefault(eq.CategoryCode ?? "", eq.CategoryName ?? ""),
            First(eq.Brand) ?? "—",
            First(eq.Model) ?? "—",
            First(eq.SerialNumber) ?? "—",
            First(SerialSummary(eq)) ?? "—",
            EquipmentStates.TechnicalLabel(eq.TechnicalState, lang),
            EquipmentStates.LogisticLabel(eq.LogisticState, lang),
            isAr ? eq.CustodianUnitName : First(eq.CustodianUnitNameFr, eq.CustodianUnitName),
            Location(eq, isAr),
        }).ToList();
        return (headers, rows);
    }

    public static string? First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v));
}
