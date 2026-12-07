using System.Text.RegularExpressions;
using GEMI.Modules.Equipements.Core.Features.Inventory;
using GEMI.Modules.Equipements.Core.Features.Registry;
using GEMI.SharedKernel.Catalog;

namespace GEMI.Modules.Equipements.Web.Components;

/// <summary>Famille de matériel de la page Inventaire (INVENTORY_HARDWARE_FAMILIES de lib/equipment-components.js).</summary>
public sealed record HardwareFamily(
    string Id, string LabelAr, string LabelFr, string ShortAr, string ShortFr, string Icon, string Color,
    Func<EquipmentListItem, bool> MatchStandalone, Func<EquipmentComponentDto, bool> MatchComponent)
{
    public string Label(bool isAr) => isAr ? LabelAr : LabelFr;
}

public sealed record FamilyCounts(int Standalone, int InLot, int Total);

/// <summary>computeHardwareFamilyStats : unités autonomes et composants de lots, au magasin et en service.</summary>
public sealed record FamilyStat(HardwareFamily Family, FamilyCounts Stock, FamilyCounts Distributed)
{
    public int GrandTotal => Stock.Total + Distributed.Total;
    public int GrandStandalone => Stock.Standalone + Distributed.Standalone;
    public int GrandInLot => Stock.InLot + Distributed.InLot;
    public int DeploymentRate => GrandTotal > 0 ? (int)Math.Round(Distributed.Total * 100.0 / GrandTotal, MidpointRounding.AwayFromZero) : 0;
}

/// <summary>Ligne de la vue « Détail des pièces » (flattenEquipmentToComponentRows).</summary>
public sealed class PieceRow
{
    public string Id { get; init; } = "";
    public bool IsInLot { get; init; }
    public string? ParentLotNumber { get; init; }
    public string InventoryNumber { get; init; } = "";
    public string Designation { get; init; } = "";
    public string Brand { get; init; } = "";
    public string Model { get; init; } = "";
    public string SerialNumber { get; init; } = "";
    public string CategoryName { get; init; } = "";
    public string NatureLabelAr { get; init; } = "";
    public string NatureLabelFr { get; init; } = "";
    public int Quantity { get; init; } = 1;
    public InventoryEquipmentRow Row { get; init; } = default!;
}

public static partial class InventoryFamilies
{
    private static string Code(string? value) => (value ?? "").ToUpperInvariant();

    private static bool HasComponents(EquipmentListItem eq) => eq.Components.Count > 0;

    public static readonly IReadOnlyList<HardwareFamily> All =
    [
        new("all", "كافة الأصناف", "Toutes les familles", "الكل", "Tous", "Layers", "teal", _ => true, _ => true),
        new("monitors", "الشاشات وأجهزة العرض", "Écrans & Moniteurs", "الشاشات", "Écrans", "Monitor", "blue",
            eq => !HasComponents(eq) && (Code(eq.CategoryCode) == "DISPLAYS" || Screen().IsMatch(eq.Designation ?? "")),
            c => Code(c.CategoryCode) == "DISPLAYS" || Code(c.ComponentType) == "MONITOR" || Screen().IsMatch(c.Designation ?? "")),
        new("system_units", "الوحدات المركزية", "Unités Centrales & Boîtiers", "الوحدات المركزية", "Unités Centrales", "Cpu", "emerald",
            eq => !HasComponents(eq) && (Code(eq.CategoryCode) == "PC-DESK" || SystemUnit().IsMatch(eq.Designation ?? "")),
            c => Code(c.ComponentType) is "SYSTEM_UNIT" or "CENTRAL_UNIT" || (Code(c.CategoryCode) == "PC-DESK" && SystemUnit().IsMatch(c.Designation ?? ""))),
        new("laptops", "الحواسيب المحمولة", "Ordinateurs Portables", "المحمولة", "Portables", "Laptop", "indigo",
            eq => Code(eq.CategoryCode) == "PC-PORT" || Laptop().IsMatch(eq.Designation ?? ""),
            _ => false),
        new("printers", "الطابعات والماسحات الضوئية", "Imprimantes & Scanners", "الطابعات", "Imprimantes", "Printer", "purple",
            eq => Code(eq.CategoryCode) == "PRINTERS" || Printer().IsMatch(eq.Designation ?? ""),
            _ => false),
        new("storage", "أقراص التخزين HDD / SSD", "Disques & Stockage", "أقراص التخزين", "Stockage HDD/SSD", "HardDrive", "amber",
            eq => !HasComponents(eq) && Storage().IsMatch(eq.Designation ?? ""),
            c => Code(c.CategoryCode) == "STORAGE" || Code(c.ComponentType) == "STORAGE_DRIVE" || Storage().IsMatch(c.Designation ?? "")),
        new("ups_power", "المغذيات ومعدات الطاقة (UPS)", "Onduleurs & Alimentation", "المغذيات UPS", "Onduleurs", "Zap", "rose",
            eq => !HasComponents(eq) && (Code(eq.CategoryCode) == "UPS" || UpsEquipment().IsMatch(eq.Designation ?? "")),
            c => Code(c.ComponentType) is "POWER_ADAPTER" or "BATTERY" || UpsComponent().IsMatch(c.Designation ?? "")),
        new("network", "عتاد الشبكات والموزعات", "Équipements Réseau", "الشبكات", "Réseau", "Network", "cyan",
            eq => Code(eq.CategoryCode) == "NETWORK" || NetworkEquipment().IsMatch(eq.Designation ?? ""),
            c => Code(c.ComponentType) is "NETWORK_MODULE" or "NETWORK_CABLE" || NetworkComponent().IsMatch(c.Designation ?? "")),
    ];

    public static HardwareFamily Find(string? id) => All.FirstOrDefault(f => f.Id == id) ?? All[0];

    /// <summary>Composants encore dans le lot et composants détachés (getLotStatusInfo).</summary>
    public static (IReadOnlyList<EquipmentComponentDto> Active, IReadOnlyList<EquipmentComponentDto> Detached) Components(EquipmentListItem eq)
    {
        var all = eq.AllComponents;
        var detached = all.Where(c => c.IsDetached).ToList();
        var active = all.Count > 0 ? all.Where(c => c.IsInLot).ToList() : eq.Components.ToList();
        return (active, detached);
    }

    /// <summary>Filtre « famille » : matériel autonome de la famille, ou lot contenant un composant de la famille.</summary>
    public static bool Matches(HardwareFamily family, EquipmentListItem eq)
    {
        if (family.Id == "all") return true;
        var lot = EquipmentView.Lot(eq, false);
        return !lot.IsLot ? family.MatchStandalone(eq) : Components(eq).Active.Any(family.MatchComponent);
    }

    public static IReadOnlyDictionary<string, FamilyStat> Stats(IEnumerable<InventoryEquipmentRow> magasin, IEnumerable<InventoryEquipmentRow> distributed)
    {
        var magasinList = magasin.ToList();
        var distributedList = distributed.ToList();
        FamilyCounts Count(HardwareFamily family, List<InventoryEquipmentRow> rows)
        {
            var standalone = 0;
            var inLot = 0;
            foreach (var row in rows)
            {
                if (family.MatchStandalone(row.Item)) standalone++;
                if (EquipmentView.Lot(row.Item, false).IsLot) inLot += Components(row.Item).Active.Count(family.MatchComponent);
            }
            return new FamilyCounts(standalone, inLot, standalone + inLot);
        }
        return All.Where(f => f.Id != "all")
            .ToDictionary(f => f.Id, f => new FamilyStat(f, Count(f, magasinList), Count(f, distributedList)));
    }

    /// <summary>flattenEquipmentToComponentRows : matériel autonome et composants actifs des lots, filtrés par famille.</summary>
    public static List<PieceRow> Pieces(IEnumerable<InventoryEquipmentRow> rows, string familyId, string lang)
    {
        var family = All.FirstOrDefault(f => f.Id == familyId);
        var isFr = lang == "fr";
        var result = new List<PieceRow>();
        foreach (var row in rows)
        {
            var eq = row.Item;
            var lot = EquipmentView.Lot(eq, !isFr);
            if (!lot.IsLot && (family is null || family.Id == "all" || family.MatchStandalone(eq)))
            {
                var category = isFr
                    ? First(eq.CategoryNameFr, EquipmentCatalog.CategoryDisplayName(First(eq.CategoryCode, eq.CategoryName), "fr"), eq.CategoryName)
                    : First(eq.CategoryNameAr, eq.CategoryName, EquipmentCatalog.CategoryDisplayName(First(eq.CategoryCode, eq.CategoryName), "ar"));
                result.Add(new PieceRow
                {
                    Id = $"standalone-{eq.Id}",
                    IsInLot = false,
                    InventoryNumber = eq.InventoryNumber,
                    Designation = eq.Designation,
                    Brand = eq.Brand ?? "",
                    Model = eq.Model ?? "",
                    SerialNumber = eq.SerialNumber ?? "",
                    CategoryName = First(category, eq.CategoryName) ?? "",
                    NatureLabelAr = "جهاز مستقل",
                    NatureLabelFr = "Équipement Autonome",
                    Row = row,
                });
            }
            if (!lot.IsLot) continue;
            foreach (var c in Components(eq).Active)
            {
                if (family is not null && family.Id != "all" && !family.MatchComponent(c)) continue;
                var category = isFr
                    ? First(c.CategoryNameFr, EquipmentCatalog.CategoryDisplayName(First(c.CategoryCode, c.CategoryName), "fr"), c.CategoryName)
                    : First(c.CategoryNameAr, c.CategoryName, EquipmentCatalog.CategoryDisplayName(First(c.CategoryCode, c.CategoryName), "ar"));
                result.Add(new PieceRow
                {
                    Id = $"comp-{(string.IsNullOrEmpty(c.Id) ? Guid.NewGuid().ToString() : c.Id)}",
                    IsInLot = true,
                    ParentLotNumber = eq.InventoryNumber,
                    InventoryNumber = First(c.InventoryNumber) ?? $"{eq.InventoryNumber} (مكوّن)",
                    Designation = First(c.Designation) ?? EquipmentCatalog.ComponentTypeLabel(c.ComponentType, lang),
                    Brand = First(c.Brand, eq.Brand) ?? "",
                    Model = First(c.Model, eq.Model) ?? "",
                    SerialNumber = c.SerialNumber ?? "",
                    CategoryName = First(category, eq.CategoryName) ?? "",
                    NatureLabelAr = $"مكوّن ضمن Lot ({eq.InventoryNumber})",
                    NatureLabelFr = $"Composant Lot ({eq.InventoryNumber})",
                    Quantity = c.Quantity is > 0 ? c.Quantity.Value : 1,
                    Row = row,
                });
            }
        }
        return result;
    }

    private static string? First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v) && v != "—");

    [GeneratedRegex("écran|ecran|شاش|moniteur", RegexOptions.IgnoreCase)]
    private static partial Regex Screen();

    [GeneratedRegex("unité centrale|unite centrale|وحدة مركزية|boîtier|boitier", RegexOptions.IgnoreCase)]
    private static partial Regex SystemUnit();

    [GeneratedRegex("laptop|محمول|portatif", RegexOptions.IgnoreCase)]
    private static partial Regex Laptop();

    [GeneratedRegex("طابعة|imprimante|scanner|ماسح", RegexOptions.IgnoreCase)]
    private static partial Regex Printer();

    [GeneratedRegex("disque|stockage|hdd|ssd|قرص", RegexOptions.IgnoreCase)]
    private static partial Regex Storage();

    [GeneratedRegex("onduleur|ups|alimentation|تغذية|طاقة احتياطية", RegexOptions.IgnoreCase)]
    private static partial Regex UpsEquipment();

    [GeneratedRegex("onduleur|ups|alimentation|شاحن|تغذية", RegexOptions.IgnoreCase)]
    private static partial Regex UpsComponent();

    [GeneratedRegex("switch|router|شبكة|موزع|راوتر", RegexOptions.IgnoreCase)]
    private static partial Regex NetworkEquipment();

    [GeneratedRegex("réseau|reseau|شبكة", RegexOptions.IgnoreCase)]
    private static partial Regex NetworkComponent();
}
