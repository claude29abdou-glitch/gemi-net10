using GEMI.Modules.Equipements.Core.Features.Inventory;
using GEMI.Modules.Equipements.Core.Features.Registry;
using GEMI.Modules.Organisation.Contracts.Dtos;
using GEMI.SharedKernel.Catalog;
using GEMI.SharedKernel.Export;
using GEMI.SharedKernel.Security;
using GEMI.SharedUI.Formatting;
using GEMI.SharedUI.Html;
using GEMI.SharedUI.Reports;
using Microsoft.AspNetCore.Components;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.JSInterop;

namespace GEMI.Modules.Equipements.Web.Components;

/// <summary>Jeu de filtres de la situation de l'onglet actif (catégorie, lieu, état, période).</summary>
public sealed class InventoryFilters
{
    public string Category { get; set; } = "";
    public string Place { get; set; } = "";
    public string State { get; set; } = "";
    public string From { get; set; } = "";
    public string To { get; set; } = "";

    public int ActiveCount => new[] { Category, Place, State, From, To }.Count(v => v.Length > 0);
}

public partial class InventoryPage
{
    /// <summary>?category=magasin|distributed, ?type=equipment|consumables, ?family=.</summary>
    [Parameter] public string? Category { get; set; }
    [Parameter] public string? Type { get; set; }
    [Parameter] public string? Family { get; set; }

    private string activeCategory = "magasin";
    private string subType = "equipment";
    private string selectedFamily = "all";
    private string viewMode = "equipment";
    private bool showSyntheseModal;
    private string search = "";
    private bool loading = true;
    private OrganizationProfileDto? organization;
    private InventoryFilters filters = new();
    private InventoryData data = new([], [], [], []);
    private IReadOnlyList<CategoryRef> categories = [];
    private EquipmentListItem? selectedEquipment;
    private IReadOnlyDictionary<string, FamilyStat> familyStats = new Dictionary<string, FamilyStat>();

    private bool isAr => L.IsAr;
    private string lang => L.Language;
    private string Tr(string fr, string ar) => isAr ? ar : fr;
    private bool canManageEquipment => CurrentUser.CanPerform(Operation.Equipment);

    /// <summary>mEq, mCons, dEq ou dCons.</summary>
    private string ActiveKind => $"{(activeCategory == "magasin" ? "m" : "d")}{(subType == "equipment" ? "Eq" : "Cons")}";
    private string Q => search.Trim().ToLowerInvariant();
    private HardwareFamily CurrentFamily => InventoryFamilies.Find(selectedFamily);
    private FamilyStat? CurrentFamilyStat => selectedFamily != "all" && familyStats.TryGetValue(selectedFamily, out var s) ? s : null;

    protected override async Task OnInitializedAsync()
    {
        activeCategory = Category == "distributed" ? "distributed" : "magasin";
        subType = Type == "consumables" ? "consumables" : "equipment";
        selectedFamily = string.IsNullOrEmpty(Family) ? "all" : Family;
        DataChanges.Changed += OnDataChanged;
        try
        {
            var refs = await Dispatcher.QueryAsync(new GetEquipmentReferencesQuery());
            categories = refs.Categories;
            organization = await Dispatcher.RunAsync(sp => sp.GetRequiredService<GEMI.Modules.Organisation.Contracts.IOrganisationApi>().GetProfileAsync());
        }
        catch (Exception)
        {
            // Comme fetch('/api/settings').catch(() => {}) : la page reste utilisable.
        }
        await LoadDataAsync();
    }

    public void Dispose() => DataChanges.Changed -= OnDataChanged;

    private void OnDataChanged(string _) => InvokeAsync(() => LoadDataAsync(silent: true));

    private async Task LoadDataAsync(bool silent = false)
    {
        if (!silent)
        {
            loading = true;
            StateHasChanged();
        }
        try
        {
            data = await Dispatcher.QueryAsync(new GetInventoryQuery());
            familyStats = InventoryFamilies.Stats(data.MagasinEquipment, data.DistributedEquipment);
        }
        catch (Exception)
        {
            // console.error('Failed to load inventory data') : la page garde les données précédentes.
        }
        finally
        {
            loading = false;
            StateHasChanged();
        }
    }

    private void SetCategory(string category)
    {
        activeCategory = category;
        filters = new InventoryFilters();
    }

    private async Task SetSubType(string type)
    {
        subType = type;
        filters = new InventoryFilters();
        await JS.InvokeVoidAsync("gemi.replaceUrl", $"/inventory?category={activeCategory}&type={type}");
    }

    // ------------------------------------------------------------------ facettes (catégorie, lieu, état, date)

    private string CategoryEq(InventoryEquipmentRow row) =>
        First(isAr ? First(row.Item.CategoryNameAr, row.Item.CategoryName) : First(row.Item.CategoryNameFr, row.Item.CategoryName)) ?? "—";

    private string CategoryCons(string? name, string? nameAr) =>
        First(isAr ? First(nameAr, name) : First(name, nameAr)) ?? "—";

    /// <summary>getWarehouseDisplayName(équipement) : magasin puis emplacement.</summary>
    private string WarehouseOf(InventoryEquipmentRow row) => isAr
        ? First(row.WarehouseNameAr, row.LocationNameAr, row.WarehouseName, row.LocationName) ?? "—"
        : First(row.WarehouseNameFr, row.LocationNameFr, row.WarehouseName, row.LocationName) ?? "—";

    private string WarehouseOf(InventoryConsumable c) => isAr
        ? First(c.WarehouseNameAr, c.WarehouseName) ?? "—"
        : First(c.WarehouseNameFr, c.WarehouseName) ?? "—";

    private string PlaceMagasinEq(InventoryEquipmentRow row) => WarehouseOf(row);

    private string PlaceDistributedEq(InventoryEquipmentRow row) =>
        First(isAr ? row.Item.CustodianUnitName : First(row.Item.CustodianUnitNameFr, row.Item.CustodianUnitName)) ?? "—";

    private string PlaceMagasinCons(InventoryConsumable c) => EquipmentCatalog.WarehouseDisplayName(c.WarehouseName, lang);

    private string PlaceDistributedCons(InventoryConsumableMovement m) =>
        First(isAr ? m.UnitName : First(m.UnitNameFr, m.UnitName)) ?? "—";

    private static string StateMagasinEq(InventoryEquipmentRow row) => First(row.Item.TechnicalState) ?? "Functional";

    private static string StateMagasinCons(InventoryConsumable c) =>
        c.StockQuantity <= 0 ? "empty" : c.StockQuantity <= c.MinimumStock ? "low" : "ok";

    private static string Day(string? value) => (value ?? "").Length >= 10 ? value![..10] : value ?? "";

    private bool DateMatches(string day)
    {
        if (filters.From.Length == 0 && filters.To.Length == 0) return true;
        if (day.Length == 0) return false;
        if (filters.From.Length > 0 && string.CompareOrdinal(day, filters.From) < 0) return false;
        if (filters.To.Length > 0 && string.CompareOrdinal(day, filters.To) > 0) return false;
        return true;
    }

    private bool Contains(string? value) => (value ?? "").ToLowerInvariant().Contains(Q);

    private bool ComponentMatches(EquipmentListItem eq) => eq.Components.Any(c =>
        Contains(c.SerialNumber) || Contains(c.Brand) || Contains(c.Model) || Contains(c.Designation) || Contains(c.InventoryNumber));

    // ------------------------------------------------------------------ listes filtrées

    private IEnumerable<InventoryEquipmentRow> ByFamily(IEnumerable<InventoryEquipmentRow> rows) =>
        selectedFamily == "all" ? rows : rows.Where(r => InventoryFamilies.Matches(CurrentFamily, r.Item));

    private List<InventoryEquipmentRow> FilteredMagasinEquipment => ByFamily(data.MagasinEquipment.Where(r => ActiveKind != "mEq" || (
            (filters.Category.Length == 0 || CategoryEq(r) == filters.Category)
            && (filters.Place.Length == 0 || PlaceMagasinEq(r) == filters.Place)
            && (filters.State.Length == 0 || StateMagasinEq(r) == filters.State))))
        .Where(r => Q.Length == 0 || Contains(r.Item.Designation) || Contains(r.Item.InventoryNumber) || Contains(r.Item.SerialNumber)
            || Contains(r.Item.Brand) || Contains(r.Item.Model) || Contains(r.Item.CategoryName) || Contains(r.LocationName) || ComponentMatches(r.Item))
        .ToList();

    private List<InventoryConsumable> FilteredMagasinConsumables => data.MagasinConsumables.Where(c => ActiveKind != "mCons" || (
            (filters.Category.Length == 0 || CategoryCons(c.CategoryName, c.CategoryNameAr) == filters.Category)
            && (filters.Place.Length == 0 || PlaceMagasinCons(c) == filters.Place)
            && (filters.State.Length == 0 || StateMagasinCons(c) == filters.State)))
        .Where(c => Q.Length == 0 || Contains(c.Designation) || Contains(c.Code) || Contains(First(c.CategoryName, c.CategoryNameAr)))
        .ToList();

    private List<InventoryEquipmentRow> FilteredDistributedEquipment => ByFamily(data.DistributedEquipment.Where(r => ActiveKind != "dEq" || (
            (filters.Category.Length == 0 || CategoryEq(r) == filters.Category)
            && (filters.Place.Length == 0 || PlaceDistributedEq(r) == filters.Place)
            && DateMatches(Day(r.AssignedAt)))))
        .Where(r => Q.Length == 0 || Contains(r.Item.Designation) || Contains(r.Item.InventoryNumber) || Contains(r.Item.SerialNumber)
            || Contains(First(r.HolderNameAr, r.HolderNameFr)) || Contains(r.Item.CustodianUnitName) || Contains(r.C12Number) || ComponentMatches(r.Item))
        .ToList();

    private List<InventoryConsumableMovement> FilteredDistributedConsumables => data.DistributedConsumables.Where(m => ActiveKind != "dCons" || (
            (filters.Category.Length == 0 || CategoryCons(m.CategoryName, m.CategoryNameAr) == filters.Category)
            && (filters.Place.Length == 0 || PlaceDistributedCons(m) == filters.Place)
            && DateMatches(Day(First(m.DocumentDate, m.OccurredAt)))))
        .Where(m => Q.Length == 0 || Contains(m.ConsumableDesignation) || Contains(m.ConsumableCode)
            || Contains(First(m.BeneficiaryFullNameAr, m.BeneficiaryFullNameFr)) || Contains(m.UnitName) || Contains(m.C12Number))
        .ToList();

    private int ActiveCount => ActiveKind switch
    {
        "mEq" => FilteredMagasinEquipment.Count,
        "mCons" => FilteredMagasinConsumables.Count,
        "dEq" => FilteredDistributedEquipment.Count,
        _ => FilteredDistributedConsumables.Count,
    };

    /// <summary>Choix des listes de filtres, tirés de la liste non filtrée de l'onglet actif.</summary>
    private (List<string> Categories, List<string> Places, List<(string Value, string Label)> States) FilterOptions()
    {
        IEnumerable<(string Category, string Place, string State)> facets = ActiveKind switch
        {
            "mEq" => data.MagasinEquipment.Select(r => (CategoryEq(r), PlaceMagasinEq(r), StateMagasinEq(r))),
            "mCons" => data.MagasinConsumables.Select(c => (CategoryCons(c.CategoryName, c.CategoryNameAr), PlaceMagasinCons(c), StateMagasinCons(c))),
            "dEq" => data.DistributedEquipment.Select(r => (CategoryEq(r), PlaceDistributedEq(r), "")),
            _ => data.DistributedConsumables.Select(m => (CategoryCons(m.CategoryName, m.CategoryNameAr), PlaceDistributedCons(m), "")),
        };
        var list = facets.ToList();
        List<string> Unique(Func<(string Category, string Place, string State), string> pick) => list.Select(pick)
            .Where(v => v.Length > 0 && v != "—").Distinct()
            .OrderBy(v => v, StringComparer.Create(System.Globalization.CultureInfo.GetCultureInfo(isAr ? "ar" : "fr"), false)).ToList();
        var states = new List<(string Value, string Label)>();
        if (ActiveKind == "mEq") states.AddRange(Unique(f => f.State).Select(code => (code, EquipmentStates.TechnicalLabel(code, lang))));
        if (ActiveKind == "mCons")
        {
            states.Add(("ok", Tr("Stock normal", "مخزون عادي")));
            states.Add(("low", Tr("Sous le seuil d’alerte", "تحت عتبة التنبيه")));
            states.Add(("empty", Tr("Stock nul", "رصيد صفر")));
        }
        return (Unique(f => f.Category), Unique(f => f.Place), states);
    }

    private List<PieceRow> MagasinPieceRows => InventoryFamilies.Pieces(FilteredMagasinEquipment, selectedFamily, lang);

    private List<PieceRow> DistributedPieceRows => InventoryFamilies.Pieces(FilteredDistributedEquipment, selectedFamily, lang);

    // ------------------------------------------------------------------ affichage

    private string PersonOf(InventoryEquipmentRow r) =>
        PeopleAndUnits.PersonName(r.LastName, r.FirstName, r.HolderNameAr, lang, r.HolderNameFr);

    private string PersonOf(InventoryConsumableMovement m) =>
        PeopleAndUnits.PersonName(m.LastName, m.FirstName, m.BeneficiaryFullNameAr, lang, m.BeneficiaryFullNameFr);

    private string RankAndPost(string? rankAr, string? rankFr, string? postAr, string? postFr) =>
        string.Join(" · ", new[] { isAr ? rankAr : First(rankFr, rankAr), isAr ? postAr : First(postFr, postAr) }.Where(v => !string.IsNullOrEmpty(v)))
        is { Length: > 0 } text ? text : "—";

    private static string BrandModel(EquipmentListItem eq, string separator = " - ") =>
        string.Join(separator, new[] { eq.Brand, eq.Model }.Where(v => !string.IsNullOrEmpty(v)));

    /// <summary>componentsExportSummary : composants avec leur S/N, ou leur quantité pour les accessoires comptés.</summary>
    private static string ComponentsSummary(EquipmentListItem eq) => string.Join(" | ", eq.Components.Select(c =>
    {
        var name = First(c.Designation, c.ComponentType) ?? "";
        if (!string.IsNullOrEmpty(c.SerialNumber)) return $"{name}: {c.SerialNumber}";
        var quantity = c.Quantity is > 0 ? c.Quantity.Value : 1;
        return quantity > 1 ? $"{name} ×{quantity}" : name;
    }));

    private EquipmentComponentDto? MatchedComponent(EquipmentListItem eq)
    {
        if (Q.Length == 0) return null;
        var (active, detached) = InventoryFamilies.Components(eq);
        return active.Concat(detached).FirstOrDefault(c => Contains(c.SerialNumber) || Contains(c.Brand) || Contains(c.Model) || Contains(c.Designation));
    }

    private string QuantitiesByUnit<T>(IEnumerable<T> items, Func<T, string?> unitOf, Func<T, decimal> quantityOf)
    {
        var totals = new List<(string Unit, decimal Quantity)>();
        foreach (var item in items)
        {
            var unit = First(unitOf(item)) ?? Tr("Unité", "وحدة");
            var index = totals.FindIndex(t => t.Unit == unit);
            if (index < 0) totals.Add((unit, Math.Abs(quantityOf(item))));
            else totals[index] = (unit, totals[index].Quantity + Math.Abs(quantityOf(item)));
        }
        return totals.Count == 0 ? "0" : string.Join(" · ", totals.Select(t => PeopleAndUnits.QuantityWithUnit(t.Quantity, t.Unit, lang)));
    }

    private static string ShortDate(string? value) => string.IsNullOrEmpty(value) ? "—" : DateFormat.Date(value);

    // ------------------------------------------------------------------ situation (Excel et impression)

    private sealed record SituationColumnDef(string Key, string Fr, string Ar, bool Mono = false, string? Align = null);

    private sealed record Situation(string Title, string Sheet, string File, IReadOnlyList<SituationColumnDef> Columns,
        IReadOnlyList<Dictionary<string, string?>> Rows, IReadOnlyList<SituationPair> Totals);

    private Situation BuildSituation()
    {
        switch (ActiveKind)
        {
            case "mEq":
            {
                var list = FilteredMagasinEquipment;
                return new Situation(Tr("Situation des équipements en magasin", "وضعية العتاد بالمخزن"), "Equipements magasin", "situation-equipements-magasin",
                [
                    new("inv", "N° inventaire", "رقم الجرد", Mono: true), new("des", "Désignation", "التسمية"),
                    new("bm", "Marque & modèle", "العلامة والنموذج"), new("sn", "N° de série", "الرقم التسلسلي", Mono: true),
                    new("cat", "Catégorie", "الصنف"), new("place", "Emplacement", "مكان التخزين"),
                    new("state", "État technique", "الحالة التقنية"), new("comp", "Composants (lot)", "المكوّنات (حزمة)"),
                ],
                list.Select(r => new Dictionary<string, string?>
                {
                    ["inv"] = r.Item.InventoryNumber, ["des"] = r.Item.Designation,
                    ["bm"] = BrandModel(r.Item) is { Length: > 0 } bm ? bm : "—",
                    ["sn"] = First(r.Item.SerialNumber) ?? "—", ["cat"] = CategoryEq(r), ["place"] = PlaceMagasinEq(r),
                    ["state"] = EquipmentStates.TechnicalLabel(StateMagasinEq(r), lang),
                    ["comp"] = ComponentsSummary(r.Item) is { Length: > 0 } comp ? comp : "—",
                }).ToList(),
                [new(Tr("Nombre d’équipements", "عدد الأجهزة"), list.Count.ToString())]);
            }
            case "mCons":
            {
                var list = FilteredMagasinConsumables;
                var low = list.Count(c => StateMagasinCons(c) == "low");
                return new Situation(Tr("Situation des consommables en magasin", "وضعية المستهلكات بالمخزن"), "Consommables magasin", "situation-consommables-magasin",
                [
                    new("code", "Code", "الرمز", Mono: true), new("des", "Désignation", "التسمية"), new("cat", "Catégorie", "الصنف"),
                    new("place", "Magasin", "المخزن"), new("qty", "Quantité en stock", "الكمية بالمخزون", Align: "end"),
                    new("min", "Seuil d’alerte", "عتبة التنبيه", Align: "end"), new("state", "Niveau de stock", "مستوى المخزون"),
                ],
                list.Select(c => new Dictionary<string, string?>
                {
                    ["code"] = c.Code, ["des"] = c.Designation, ["cat"] = CategoryCons(c.CategoryName, c.CategoryNameAr), ["place"] = PlaceMagasinCons(c),
                    ["qty"] = PeopleAndUnits.QuantityWithUnit(c.StockQuantity, c.UnitOfMeasure, lang),
                    ["min"] = PeopleAndUnits.QuantityWithUnit(c.MinimumStock, c.UnitOfMeasure, lang),
                    ["state"] = StateMagasinCons(c) == "low" ? Tr("Sous le seuil", "تحت العتبة") : Tr("Normal", "عادي"),
                }).ToList(),
                [
                    new(Tr("Articles", "عدد المواد"), list.Count.ToString()),
                    new(Tr("Sous le seuil d’alerte", "تحت عتبة التنبيه"), low.ToString()),
                    new(Tr("Quantités", "الكميات"), QuantitiesByUnit(list, c => c.UnitOfMeasure, c => c.StockQuantity)),
                ]);
            }
            case "dEq":
            {
                var list = FilteredDistributedEquipment;
                return new Situation(Tr("Situation des équipements distribués", "وضعية العتاد الموزع"), "Equipements distribues", "situation-equipements-distribues",
                [
                    new("inv", "N° inventaire", "رقم الجرد", Mono: true), new("des", "Désignation", "التسمية"),
                    new("sn", "N° de série", "الرقم التسلسلي", Mono: true), new("comp", "Composants (lot)", "المكوّنات (حزمة)"),
                    new("who", "Bénéficiaire", "الحائز"), new("rank", "Grade & poste", "الرتبة والمهمة"), new("place", "Structure", "الهيكل"),
                    new("c12", "N° C12", "سند C12", Mono: true), new("date", "Date d’affectation", "تاريخ التسليم", Align: "center"),
                ],
                list.Select(r => new Dictionary<string, string?>
                {
                    ["inv"] = r.Item.InventoryNumber,
                    ["des"] = string.Join(" — ", new[] { r.Item.Designation, BrandModel(r.Item, " ") }.Where(v => !string.IsNullOrEmpty(v))),
                    ["sn"] = First(r.Item.SerialNumber) ?? "—",
                    ["comp"] = ComponentsSummary(r.Item) is { Length: > 0 } comp ? comp : "—",
                    ["who"] = PersonOf(r),
                    ["rank"] = RankAndPost(r.HolderRankAr, r.HolderRankFr, r.HolderPositionAr, r.HolderPositionFr),
                    ["place"] = PlaceDistributedEq(r),
                    ["c12"] = DocumentDisplay.FormatNumber(r.C12Number) is { Length: > 0 } c12 ? c12 : "—",
                    ["date"] = ShortDate(r.AssignedAt),
                }).ToList(),
                [new(Tr("Nombre d’équipements", "عدد الأجهزة"), list.Count.ToString())]);
            }
            default:
            {
                var list = FilteredDistributedConsumables;
                return new Situation(Tr("Situation des consommables distribués", "وضعية المستهلكات الموزعة"), "Consommables distribues", "situation-consommables-distribues",
                [
                    new("date", "Date", "التاريخ", Align: "center"), new("c12", "N° C12", "سند C12", Mono: true), new("code", "Code", "الرمز", Mono: true),
                    new("des", "Désignation", "التسمية"), new("cat", "Catégorie", "الصنف"), new("qty", "Quantité", "الكمية", Align: "end"),
                    new("who", "Bénéficiaire", "المستفيد"), new("rank", "Grade & poste", "الرتبة والمهمة"), new("place", "Structure", "الهيكل"),
                ],
                list.Select(m => new Dictionary<string, string?>
                {
                    ["date"] = ShortDate(First(m.DocumentDate, m.OccurredAt)),
                    ["c12"] = DocumentDisplay.FormatNumber(m.C12Number) is { Length: > 0 } c12 ? c12 : "—",
                    ["code"] = m.ConsumableCode, ["des"] = m.ConsumableDesignation, ["cat"] = CategoryCons(m.CategoryName, m.CategoryNameAr),
                    ["qty"] = PeopleAndUnits.QuantityWithUnit(Math.Abs(m.Quantity), m.UnitOfMeasure, lang),
                    ["who"] = PersonOf(m),
                    ["rank"] = RankAndPost(m.BeneficiaryRankAr, m.BeneficiaryRankFr, m.BeneficiaryPositionAr, m.BeneficiaryPositionFr),
                    ["place"] = PlaceDistributedCons(m),
                }).ToList(),
                [
                    new(Tr("Sorties", "عدد الحركات"), list.Count.ToString()),
                    new(Tr("Quantités distribuées", "الكميات الموزعة"), QuantitiesByUnit(list, m => m.UnitOfMeasure, m => m.Quantity)),
                ]);
            }
        }
    }

    /// <summary>Filtres en vigueur imprimés sous le titre.</summary>
    private List<SituationPair> FilterSummary()
    {
        var summary = new List<SituationPair>();
        if (subType == "equipment" && selectedFamily != "all") summary.Add(new(Tr("Famille", "العائلة"), CurrentFamily.Label(isAr)));
        if (filters.Category.Length > 0) summary.Add(new(Tr("Catégorie", "الصنف"), filters.Category));
        if (filters.Place.Length > 0) summary.Add(new(PlaceLabel, filters.Place));
        if (filters.State.Length > 0)
        {
            summary.Add(new(ActiveKind == "mEq" ? Tr("État technique", "الحالة التقنية") : Tr("Niveau de stock", "مستوى المخزون"),
                FilterOptions().States.Where(s => s.Value == filters.State).Select(s => s.Label).FirstOrDefault() ?? filters.State));
        }
        if (filters.From.Length > 0 || filters.To.Length > 0)
        {
            summary.Add(new(Tr("Période", "الفترة"),
                $"{(filters.From.Length > 0 ? ShortDate(filters.From) : "…")} → {(filters.To.Length > 0 ? ShortDate(filters.To) : "…")}"));
        }
        if (Q.Length > 0) summary.Add(new(Tr("Recherche", "بحث"), search.Trim()));
        return summary;
    }

    private string PlaceLabel => ActiveKind switch
    {
        "mEq" => Tr("Emplacement", "مكان التخزين"),
        "mCons" => Tr("Magasin", "المخزن"),
        _ => Tr("Structure", "الهيكل"),
    };

    private async Task ExportExcel()
    {
        var today = DateTime.Now.ToString("yyyy-MM-dd");
        if (viewMode == "pieces" && subType == "equipment")
        {
            var pieces = activeCategory == "magasin" ? MagasinPieceRows : DistributedPieceRows;
            string[] headers =
            [
                "النوع / Type", "الصنف / Catégorie", "رقم الجرد / N° Inv", "التسمية / Désignation", "الرقم التسلسلي / S/N", "الكمية / Quantité",
                "الماركة والنموذج / Marque & Modèle", "الطبيعة البنيوية / Nature", "حزمة الأصل / Lot Parent",
                "الموقع أو الحائز / Emplacement ou Bénéficiaire", "سند C12 / N° C12",
            ];
            var rows = pieces.Select(p => (IReadOnlyList<object?>)new object?[]
            {
                activeCategory == "magasin" ? "مكوّن / قطعة بالمخزن" : "مكوّن / قطعة موزعة C12",
                First(p.CategoryName) ?? "—", p.InventoryNumber, p.Designation, First(p.SerialNumber) ?? "—", p.Quantity,
                string.Join(" - ", new[] { p.Brand, p.Model }.Where(v => v.Length > 0)) is { Length: > 0 } bm ? bm : "—",
                isAr ? p.NatureLabelAr : p.NatureLabelFr, First(p.ParentLotNumber) ?? "—",
                activeCategory == "magasin"
                    ? EquipmentCatalog.WarehouseDisplayName(p.Row.LocationName, lang)
                    : string.Join(" - ", new[] { PersonOf(p.Row), isAr ? p.Row.Item.CustodianUnitName : First(p.Row.Item.CustodianUnitNameFr, p.Row.Item.CustodianUnitName) }.Where(v => !string.IsNullOrEmpty(v))),
                DocumentDisplay.FormatNumber(p.Row.C12Number) is { Length: > 0 } c12 ? c12 : "—",
            }).ToList();
            await JS.SaveAsync(ExcelTable.Build(activeCategory == "magasin" ? "Pieces magasin" : "Pieces distribuees", headers, rows),
                $"inventaire-pieces-{selectedFamily}-{activeCategory}-{today}.xlsx", ExcelTable.XlsxMime);
            return;
        }

        var situation = BuildSituation();
        var columnHeaders = situation.Columns.Select(c => $"{c.Ar} / {c.Fr}").ToList();
        var excelRows = situation.Rows.Select(row => (IReadOnlyList<object?>)situation.Columns.Select(c => (object?)(row.GetValueOrDefault(c.Key) ?? "")).ToList());
        await JS.SaveAsync(ExcelTable.Build(situation.Sheet, columnHeaders, excelRows), $"{situation.File}-{today}.xlsx", ExcelTable.XlsxMime);
    }

    private async Task PrintSituation()
    {
        var situation = BuildSituation();
        var html = SituationReport.Html(isAr, situation.Title,
            situation.Columns.Select(c => new SituationColumn(c.Key, isAr ? c.Ar : c.Fr, c.Align, c.Mono)).ToList(),
            situation.Rows.Select(r => (IReadOnlyDictionary<string, string?>)r).ToList(),
            filters: FilterSummary(), totals: situation.Totals);
        await JS.InvokeVoidAsync("gemi.printHtml", html);
    }

    private async Task ExportSyntheseExcel()
    {
        string[] headers =
        [
            "صنف العتاد / Famille", "المجموع العام بالمؤسسة / Total Parc", "عتاد مستقل كلياً / Autonome Total", "مكوّنات داخل حزم / En Lots Total",
            "بالمخزن: مستقل / Stock Autonome", "بالمخزن: داخل حزم / Stock en Lot", "إجمالي المخزن / Total Stock",
            "موزع: مستقل / Déployé Autonome", "موزع: داخل حزم / Déployé en Lot", "إجمالي الموزع في الخدمة / Total Déployé",
            "نسبة التوزيع / Taux Déploiement (%)",
        ];
        var rows = InventoryFamilies.All.Where(f => f.Id != "all" && familyStats.ContainsKey(f.Id)).Select(f =>
        {
            var s = familyStats[f.Id];
            return (IReadOnlyList<object?>)new object?[]
            {
                f.Label(isAr), s.GrandTotal, s.GrandStandalone, s.GrandInLot, s.Stock.Standalone, s.Stock.InLot, s.Stock.Total,
                s.Distributed.Standalone, s.Distributed.InLot, s.Distributed.Total, $"{s.DeploymentRate}%",
            };
        }).ToList();
        await JS.SaveAsync(ExcelTable.Build("Synthese du parc", headers, rows),
            $"synthese-parc-equipements-{DateTime.Now:yyyy-MM-dd}.xlsx", ExcelTable.XlsxMime);
    }

    private void SelectFamilyFromSynthese(string familyId)
    {
        selectedFamily = familyId;
        showSyntheseModal = false;
    }

    private static string? First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v));
}
