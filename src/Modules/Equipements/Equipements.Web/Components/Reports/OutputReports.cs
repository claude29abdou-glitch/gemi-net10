using System.Globalization;
using GEMI.Modules.Equipements.Core.Features.Reports;
using GEMI.SharedKernel.Catalog;
using GEMI.SharedUI.Formatting;

namespace GEMI.Modules.Equipements.Web.Components.Reports;

/// <summary>Type d'état : identifiant, libellés, titre par défaut, filtres proposés et libellé de la période.</summary>
public sealed record ReportType(string Id, string Fr, string Ar, string TitleFr, string TitleAr, string[] Filters,
    string? PeriodFr = null, string? PeriodAr = null)
{
    public string Label(bool isAr) => isAr ? Ar : Fr;
    public string Title(bool isAr) => isAr ? TitleAr : TitleFr;
    public string Period(bool isAr) => (isAr ? PeriodAr : PeriodFr) ?? "";
    public bool Has(string filter) => Filters.Contains(filter);
}

/// <summary>Colonne d'un état : clé, libellés, alignement, chasse fixe, affichée par défaut.</summary>
public sealed record ReportColumn(string Key, string Fr, string Ar, string? Align = null, bool Mono = false, bool Default = false)
{
    public string Label(bool isAr) => isAr ? Ar : Fr;
    public string AlignClass => Align == "end" ? "text-end" : Align == "center" ? "text-center" : "text-start";
}

/// <summary>
/// Ligne d'un état : valeurs affichées (une par clé de colonne), valeurs de tri quand l'affichage ne trie pas
/// correctement (dates, quantités) et facettes de filtrage (ex-champs « _… » de lib/output-reports.js).
/// </summary>
public sealed class ReportRow
{
    public Dictionary<string, string> Values { get; } = new();
    public Dictionary<string, object> SortValues { get; } = new();
    public string Date { get; set; } = "";
    public string Person { get; set; } = "";
    public string Service { get; set; } = "";
    public string Place { get; set; } = "";
    public string Category { get; set; } = "";
    public string State { get; set; } = "";
    public string Situation { get; set; } = "";
    public string Unit { get; set; } = "";
    public decimal Qty { get; set; }

    public string this[string key] => Values.GetValueOrDefault(key, "");
    public object SortValue(string key) => SortValues.TryGetValue(key, out var v) ? v : Values.GetValueOrDefault(key, "");
}

public sealed class ReportFilters
{
    public string From { get; set; } = "";
    public string To { get; set; } = "";
    public string Person { get; set; } = "";
    public string Service { get; set; } = "";
    public string Place { get; set; } = "";
    public string Category { get; set; } = "";
    public string State { get; set; } = "";
    public string Situation { get; set; } = "";
    public string Search { get; set; } = "";
}

public sealed record ReportFilterOptions(List<string> Services, List<string> Places, List<string> Categories,
    List<(string Value, string Label)> States, List<string> Persons);

public sealed record ReportTotal(string Label, string Value);

/// <summary>« États de sortie » : types d'état, colonnes, lignes, filtres, tri et totaux (portage de lib/output-reports.js).</summary>
public static class OutputReports
{
    public static readonly IReadOnlyList<ReportType> Types =
    [
        new("aEq", "Entrées d’équipements", "دخول العتاد", "État des acquisitions d’équipements", "كشف اقتناءات العتاد",
            ["period", "place", "category", "state"], "Date d’entrée au magasin", "تاريخ الدخول إلى المخزن"),
        new("aCons", "Entrées de consommables", "دخول المستهلكات", "État des acquisitions de consommables", "كشف اقتناءات المستهلكات",
            ["period", "place", "category"], "Date d’entrée au magasin", "تاريخ الدخول إلى المخزن"),
        new("rEq", "Matériel réformé", "العتاد المصروف من الخدمة", "État du matériel réformé ou déclaré irréparable", "كشف العتاد المصروف من الخدمة أو المصرح بعدم قابليته للإصلاح",
            ["period", "category", "state"], "Date de réforme", "تاريخ الصرف"),
        new("dEq", "Équipements distribués", "العتاد الموزع", "État des équipements distribués", "حالة العتاد الموزع",
            ["period", "person", "service", "category", "state"], "Date d’affectation", "تاريخ التسليم"),
        new("iEq", "Maintenance interne", "الصيانة الداخلية", "État des équipements en maintenance interne", "كشف العتاد في الصيانة الداخلية",
            ["period", "person", "service", "category", "state"], "Date de dépôt", "تاريخ الإيداع"),
        new("xEq", "Réparation externe", "التصليح الخارجي", "État des équipements en réparation externe", "كشف العتاد في التصليح الخارجي",
            ["period", "person", "service", "category", "state"], "Date de dépôt", "تاريخ الإيداع"),
        new("dCons", "Consommables distribués (sorties)", "المستهلكات الموزعة (الخروج)", "État des sorties de consommables", "حالة خروج المستهلكات",
            ["period", "person", "service", "place", "category"], "Date de sortie", "تاريخ الخروج"),
        new("mEq", "Équipements en magasin", "العتاد بالمخزن", "État des équipements en magasin", "حالة العتاد بالمخزن",
            ["period", "place", "category", "state"], "Date d’acquisition", "تاريخ الاقتناء"),
        new("mCons", "Consommables en magasin", "المستهلكات بالمخزن", "État des consommables en magasin", "حالة المستهلكات بالمخزن",
            ["place", "category", "state"]),
        new("allEq", "Tout le parc", "كل العتاد", "État général du parc d’équipements", "الحالة العامة لحظيرة العتاد",
            ["situation", "period", "person", "service", "place", "category", "state"],
            "Date (affectation, dépôt ou acquisition)", "التاريخ (التسليم أو الإيداع أو الاقتناء)"),
    ];

    public static ReportType Find(string? id) => Types.FirstOrDefault(t => t.Id == id) ?? Types.First(t => t.Id == "dEq");

    private static readonly Dictionary<string, (string Fr, string Ar, string? Align, bool Mono)> EqColumns = new()
    {
        ["year"] = ("Année", "السنة", "center", false),
        ["inv"] = ("N° inventaire", "رقم الجرد", null, true),
        ["des"] = ("Désignation", "التسمية", null, false),
        ["cat"] = ("Catégorie", "الصنف", null, false),
        ["brand"] = ("Marque", "العلامة", null, false),
        ["model"] = ("Modèle", "النموذج", null, false),
        ["bm"] = ("Marque & modèle", "العلامة والنموذج", null, false),
        ["sn"] = ("N° de série", "الرقم التسلسلي", null, true),
        ["comp"] = ("Composants (lot)", "المكوّنات (حزمة)", null, false),
        ["state"] = ("État technique", "الحالة التقنية", null, false),
        ["situation"] = ("Situation", "الوضعية", null, false),
        ["place"] = ("Magasin / emplacement", "المخزن / مكان التخزين", null, false),
        ["acq"] = ("Date d’acquisition", "تاريخ الاقتناء", "center", false),
        ["entry"] = ("Date d’entrée", "تاريخ الدخول", "center", false),
        ["reform"] = ("Date de réforme", "تاريخ الصرف", "center", false),
        ["ref"] = ("Référence", "المرجع", null, true),
        ["source"] = ("Origine / décision", "المصدر / القرار", null, false),
        ["who"] = ("Bénéficiaire", "الحائز", null, false),
        ["rank"] = ("Grade & poste", "الرتبة والمهمة", null, false),
        ["service"] = ("Service / structure", "المصلحة / الهيكل", null, false),
        ["repairService"] = ("Structure de réparation", "هيكل التصليح", null, false),
        ["fault"] = ("Panne signalée", "العطل المبلغ عنه", null, false),
        ["c12"] = ("N° C12", "سند C12", null, true),
        ["c12Date"] = ("Date C12", "تاريخ سند C12", "center", false),
        ["date"] = ("Date d’affectation", "تاريخ التسليم", "center", false),
        ["maintenanceAt"] = ("Date de dépôt", "تاريخ الإيداع", "center", false),
        ["c11"] = ("N° C11 (entrée)", "سند C11 (الدخول)", null, true),
        ["c11Date"] = ("Date C11", "تاريخ سند C11", "center", false),
        ["notes"] = ("Observations", "ملاحظات", null, false),
    };

    private static readonly Dictionary<string, (string Fr, string Ar, string? Align, bool Mono)> ConsColumns = new()
    {
        ["year"] = ("Année", "السنة", "center", false),
        ["date"] = ("Date", "التاريخ", "center", false),
        ["c12"] = ("N° C12", "سند C12", null, true),
        ["code"] = ("Code", "الرمز", null, true),
        ["des"] = ("Désignation", "التسمية", null, false),
        ["cat"] = ("Catégorie", "الصنف", null, false),
        ["qty"] = ("Quantité", "الكمية", "end", false),
        ["min"] = ("Seuil d’alerte", "عتبة التنبيه", "end", false),
        ["level"] = ("Niveau de stock", "مستوى المخزون", null, false),
        ["who"] = ("Bénéficiaire", "المستفيد", null, false),
        ["rank"] = ("Grade & poste", "الرتبة والمهمة", null, false),
        ["service"] = ("Service / structure", "المصلحة / الهيكل", null, false),
        ["place"] = ("Magasin", "المخزن", null, false),
        ["ref"] = ("Référence", "المرجع", null, true),
        ["notes"] = ("Observations", "ملاحظات", null, false),
    };

    private static List<ReportColumn> Pick(Dictionary<string, (string Fr, string Ar, string? Align, bool Mono)> catalog, string[] keys, string[] defaults) =>
        keys.Select(k => new ReportColumn(k, catalog[k].Fr, catalog[k].Ar, catalog[k].Align, catalog[k].Mono, defaults.Contains(k))).ToList();

    public static readonly IReadOnlyDictionary<string, List<ReportColumn>> Columns = new Dictionary<string, List<ReportColumn>>
    {
        ["aEq"] = Pick(EqColumns,
            ["year", "entry", "ref", "c11", "c11Date", "inv", "des", "cat", "brand", "model", "bm", "sn", "state", "place", "notes"],
            ["year", "entry", "ref", "inv", "des", "bm", "sn", "cat", "place"]),
        ["aCons"] = Pick(ConsColumns,
            ["year", "date", "ref", "code", "des", "cat", "qty", "place", "notes"],
            ["year", "date", "ref", "code", "des", "cat", "qty", "place"]),
        ["rEq"] = Pick(EqColumns,
            ["year", "reform", "ref", "inv", "des", "cat", "brand", "model", "bm", "sn", "state", "source", "notes"],
            ["year", "reform", "ref", "inv", "des", "bm", "sn", "cat", "source"]),
        ["dEq"] = Pick(EqColumns,
            ["inv", "des", "cat", "brand", "model", "bm", "sn", "comp", "state", "who", "rank", "service", "c12", "c12Date", "date", "c11", "c11Date", "acq", "notes"],
            ["inv", "des", "sn", "who", "rank", "service", "c12", "date"]),
        ["iEq"] = Pick(EqColumns,
            ["inv", "des", "cat", "brand", "model", "sn", "state", "who", "service", "repairService", "fault", "maintenanceAt", "notes"],
            ["inv", "des", "sn", "state", "who", "service", "fault", "maintenanceAt"]),
        ["xEq"] = Pick(EqColumns,
            ["inv", "des", "cat", "brand", "model", "sn", "state", "who", "service", "repairService", "fault", "maintenanceAt", "notes"],
            ["inv", "des", "sn", "state", "who", "repairService", "fault", "maintenanceAt"]),
        ["dCons"] = Pick(ConsColumns,
            ["date", "c12", "code", "des", "cat", "qty", "who", "rank", "service", "place", "ref", "notes"],
            ["date", "c12", "code", "des", "qty", "who", "service"]),
        ["mEq"] = Pick(EqColumns,
            ["inv", "des", "cat", "brand", "model", "bm", "sn", "comp", "state", "place", "c11", "c11Date", "acq", "notes"],
            ["inv", "des", "bm", "sn", "cat", "place", "state"]),
        ["mCons"] = Pick(ConsColumns,
            ["code", "des", "cat", "place", "qty", "min", "level", "notes"],
            ["code", "des", "cat", "place", "qty", "min", "level"]),
        ["allEq"] = Pick(EqColumns,
            ["inv", "des", "cat", "brand", "model", "bm", "sn", "comp", "state", "situation", "place", "c11", "c11Date", "acq", "who", "rank", "service", "repairService", "fault", "c12", "c12Date", "date", "maintenanceAt", "notes"],
            ["inv", "des", "sn", "situation", "place", "who", "service", "state"]),
    };

    public static List<string> DefaultColumnKeys(string typeId) => Columns[typeId].Where(c => c.Default).Select(c => c.Key).ToList();

    // ------------------------------------------------------------------ valeurs

    private static string Day(string? value) => (value ?? "").Length >= 10 ? value![..10] : value ?? "";
    private static string ShortDate(string? value) => string.IsNullOrEmpty(value) ? "—" : DateFormat.Date(value, value);
    private static string Dash(string? value) => string.IsNullOrWhiteSpace(value) ? "—" : value;
    private static string? First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v));
    private static string Join(string separator, params string?[] values) => string.Join(separator, values.Where(v => !string.IsNullOrEmpty(v)));

    private static string RankAndPost(bool isAr, string? rankAr, string? rankFr, string? postAr, string? postFr)
    {
        var text = Join(" · ", isAr ? rankAr : First(rankFr, rankAr), isAr ? postAr : First(postFr, postAr));
        return text.Length > 0 ? text : "—";
    }

    private static string Warehouse(string? name, string? nameFr, string? nameAr, string? locationFr, string? locationAr, string lang) =>
        EquipmentCatalog.WarehouseDisplayName(null, null, name, First(nameFr, locationFr), First(nameAr, locationAr), lang);

    private static string EqCategory(bool isAr, string? name, string? fr, string? ar) =>
        (isAr ? First(ar, name) : First(fr, name)) ?? "—";

    private static string ConsCategory(bool isAr, string? name, string? ar) =>
        (isAr ? First(ar, name) : First(name, ar)) ?? "—";

    private static void SetYear(ReportRow row, string date)
    {
        row.Values["year"] = date.Length >= 4 ? date[..4] : "—";
        row.SortValues["year"] = date.Length >= 4 && int.TryParse(date[..4], out var y) ? (double)y : 0d;
    }

    private static ReportRow EquipmentRow(ReportEquipment eq, string situation, string lang)
    {
        var isAr = lang == "ar";
        var distributed = situation != "stock";
        var inMaintenance = situation is "internal" or "external";
        var person = distributed ? PeopleAndUnits.PersonName(eq.LastName, eq.FirstName, eq.HolderNameAr, lang, eq.HolderNameFr) : "";
        var service = distributed ? (isAr ? eq.CustodianUnitName : First(eq.CustodianUnitNameFr, eq.CustodianUnitName)) : "";
        var repairService = situation == "external" ? eq.ExternalService : (isAr ? eq.MaintenanceUnitName : First(eq.MaintenanceUnitNameFr, eq.MaintenanceUnitName));
        var place = distributed ? "" : Warehouse(eq.WarehouseName, eq.WarehouseNameFr, eq.WarehouseNameAr, eq.LocationNameFr, eq.LocationNameAr, lang);
        var category = EqCategory(isAr, eq.CategoryName, eq.CategoryNameFr, eq.CategoryNameAr);
        var stateCode = First(eq.TechnicalState) ?? "Functional";
        var dateIso = inMaintenance ? Day(eq.MaintenanceAt) : distributed ? Day(eq.AssignedAt) : Day(eq.AcquisitionDate);

        var row = new ReportRow
        {
            Date = dateIso,
            Person = Join(" ", eq.HolderNameAr, eq.HolderNameFr, person).ToLowerInvariant(),
            Service = Join(" ", service, inMaintenance ? repairService : ""),
            Place = place is { Length: > 0 } and not "—" ? place : "",
            Category = category,
            State = stateCode,
            Situation = situation,
        };
        var v = row.Values;
        v["inv"] = Dash(eq.InventoryNumber);
        v["des"] = Dash(eq.Designation);
        v["cat"] = category;
        v["brand"] = Dash(eq.Brand);
        v["model"] = Dash(eq.Model);
        v["bm"] = Join(" - ", eq.Brand, eq.Model) is { Length: > 0 } bm ? bm : "—";
        v["sn"] = Dash(eq.SerialNumber);
        v["comp"] = eq.ComponentsSummary.Length > 0 ? eq.ComponentsSummary : "—";
        v["state"] = EquipmentStates.TechnicalLabel(stateCode, isAr ? "ar" : "fr");
        v["situation"] = situation switch
        {
            "internal" => isAr ? "صيانة داخلية" : "Maintenance interne",
            "external" => isAr ? "تصليح خارجي" : "Réparation externe",
            _ => distributed ? (isAr ? "موزع" : "Distribué") : (isAr ? "بالمخزن" : "En magasin"),
        };
        v["place"] = Dash(place);
        v["acq"] = ShortDate(eq.AcquisitionDate);
        row.SortValues["acq"] = Day(eq.AcquisitionDate);
        v["who"] = Dash(person);
        v["rank"] = distributed ? RankAndPost(isAr, eq.HolderRankAr, eq.HolderRankFr, eq.HolderPositionAr, eq.HolderPositionFr) : "—";
        v["service"] = Dash(service);
        v["repairService"] = Dash(repairService);
        v["fault"] = Dash(eq.MaintenanceFault);
        v["c12"] = distributed && DocumentDisplay.FormatNumber(eq.C12Number) is { Length: > 0 } c12 ? c12 : "—";
        v["c12Date"] = distributed ? ShortDate(Day(eq.C12Date)) : "—";
        row.SortValues["c12Date"] = distributed ? Day(eq.C12Date) : "";
        v["c11"] = Dash(eq.C11Number);
        v["c11Date"] = ShortDate(Day(eq.C11Date));
        row.SortValues["c11Date"] = Day(eq.C11Date);
        v["date"] = distributed ? ShortDate(eq.AssignedAt) : "—";
        row.SortValues["date"] = distributed ? Day(eq.AssignedAt) : "";
        v["maintenanceAt"] = inMaintenance ? ShortDate(eq.MaintenanceAt) : "—";
        row.SortValues["maintenanceAt"] = inMaintenance ? Day(eq.MaintenanceAt) : "";
        v["notes"] = Dash(eq.Notes);
        return row;
    }

    private static ReportRow AcquiredEquipmentRow(ReportEquipment eq, string lang)
    {
        var row = EquipmentRow(eq, "stock", lang);
        var entryDate = Day(First(eq.EntryDate, eq.AcquisitionDate));
        SetYear(row, entryDate);
        row.Values["entry"] = ShortDate(entryDate);
        row.SortValues["entry"] = entryDate;
        row.Values["ref"] = Dash(eq.EntryReference);
        row.Date = entryDate;
        return row;
    }

    private static ReportRow ReformRow(ReportReform eq, string lang)
    {
        var isAr = lang == "ar";
        var reformDate = Day(eq.ReformDate);
        var category = EqCategory(isAr, eq.CategoryName, eq.CategoryNameFr, eq.CategoryNameAr);
        var stateCode = First(eq.TechnicalState) ?? "Reformed";
        var source = eq.ReformSource switch
        {
            "C11" => isAr ? "سند C11 للصرف" : "C11 de réforme",
            "IRREPARABLE" => isAr ? "مصرح بعدم قابليته للإصلاح" : "Déclaré irréparable",
            "STATE" => isAr ? "حالة العتاد" : "État de l’équipement",
            _ => Dash(eq.ReformSource),
        };
        var row = new ReportRow { Date = reformDate, Category = category, State = stateCode, Situation = "reformed" };
        SetYear(row, reformDate);
        var v = row.Values;
        v["reform"] = ShortDate(reformDate);
        row.SortValues["reform"] = reformDate;
        v["ref"] = Dash(eq.ReformReference);
        v["inv"] = Dash(eq.InventoryNumber);
        v["des"] = Dash(eq.Designation);
        v["cat"] = category;
        v["brand"] = Dash(eq.Brand);
        v["model"] = Dash(eq.Model);
        v["bm"] = Join(" - ", eq.Brand, eq.Model) is { Length: > 0 } bm ? bm : "—";
        v["sn"] = Dash(eq.SerialNumber);
        v["state"] = EquipmentStates.TechnicalLabel(stateCode, isAr ? "ar" : "fr");
        v["source"] = source;
        v["notes"] = Dash(eq.Notes);
        return row;
    }

    private static ReportRow MagasinConsumableRow(ReportConsumable c, string lang)
    {
        var isAr = lang == "ar";
        var place = EquipmentCatalog.WarehouseDisplayName(c.WarehouseName, lang);
        var stock = c.StockQuantity;
        var level = stock <= 0 ? "empty" : stock <= c.MinimumStock ? "low" : "ok";
        var category = ConsCategory(isAr, c.CategoryName, c.CategoryNameAr);
        var row = new ReportRow
        {
            Place = place is { Length: > 0 } and not "—" ? place : "",
            Category = category,
            State = level,
            Unit = c.UnitOfMeasure ?? "",
            Qty = stock,
        };
        var v = row.Values;
        v["code"] = Dash(c.Code);
        v["des"] = Dash(c.Designation);
        v["cat"] = category;
        v["place"] = Dash(place);
        v["qty"] = PeopleAndUnits.QuantityWithUnit(c.StockQuantity, c.UnitOfMeasure, lang);
        row.SortValues["qty"] = (double)stock;
        v["min"] = PeopleAndUnits.QuantityWithUnit(c.MinimumStock, c.UnitOfMeasure, lang);
        row.SortValues["min"] = (double)c.MinimumStock;
        v["level"] = level switch
        {
            "ok" => isAr ? "عادي" : "Normal",
            "low" => isAr ? "تحت العتبة" : "Sous le seuil",
            _ => isAr ? "رصيد صفر" : "Stock nul",
        };
        v["notes"] = Dash(c.Notes);
        return row;
    }

    private static ReportRow DistributedConsumableRow(ReportConsumableMovement m, string lang)
    {
        var isAr = lang == "ar";
        var person = PeopleAndUnits.PersonName(m.LastName, m.FirstName, m.BeneficiaryFullNameAr, lang, m.BeneficiaryFullNameFr);
        var service = isAr ? m.UnitName : First(m.UnitNameFr, m.UnitName);
        var place = Warehouse(m.WarehouseName, m.WarehouseNameFr, m.WarehouseNameAr, null, null, lang);
        var category = ConsCategory(isAr, m.CategoryName, m.CategoryNameAr);
        var quantity = Math.Abs(m.Quantity);
        var date = First(m.DocumentDate, m.OccurredAt);
        var row = new ReportRow
        {
            Date = Day(date),
            Person = Join(" ", m.BeneficiaryFullNameAr, m.BeneficiaryFullNameFr, person).ToLowerInvariant(),
            Service = service ?? "",
            Place = place is { Length: > 0 } and not "—" ? place : "",
            Category = category,
            Unit = m.UnitOfMeasure ?? "",
            Qty = quantity,
        };
        var v = row.Values;
        v["date"] = ShortDate(date);
        row.SortValues["date"] = date ?? "";
        v["c12"] = DocumentDisplay.FormatNumber(m.C12Number) is { Length: > 0 } c12 ? c12 : "—";
        v["code"] = Dash(m.Code);
        v["des"] = Dash(m.Designation);
        v["cat"] = category;
        v["qty"] = PeopleAndUnits.QuantityWithUnit(quantity, m.UnitOfMeasure, lang);
        row.SortValues["qty"] = (double)quantity;
        v["who"] = Dash(person);
        v["rank"] = RankAndPost(isAr, m.BeneficiaryRankAr, m.BeneficiaryRankFr, m.BeneficiaryPositionAr, m.BeneficiaryPositionFr);
        v["service"] = Dash(service);
        v["place"] = Dash(place);
        v["ref"] = Dash(m.ReferenceNumber);
        v["notes"] = Dash(m.Notes);
        return row;
    }

    private static ReportRow AcquiredConsumableRow(ReportConsumableMovement m, string lang)
    {
        var isAr = lang == "ar";
        var entryDate = Day(m.EntryDate);
        var place = Warehouse(m.WarehouseName, m.WarehouseNameFr, m.WarehouseNameAr, null, null, lang);
        var category = ConsCategory(isAr, m.CategoryName, m.CategoryNameAr);
        var row = new ReportRow
        {
            Date = entryDate,
            Place = place is { Length: > 0 } and not "—" ? place : "",
            Category = category,
            Unit = m.UnitOfMeasure ?? "",
            Qty = m.Quantity,
        };
        SetYear(row, entryDate);
        var v = row.Values;
        v["date"] = ShortDate(entryDate);
        row.SortValues["date"] = entryDate;
        v["ref"] = Dash(m.EntryReference);
        v["code"] = Dash(m.Code);
        v["des"] = Dash(m.Designation);
        v["cat"] = category;
        v["qty"] = PeopleAndUnits.QuantityWithUnit(m.Quantity, m.UnitOfMeasure, lang);
        row.SortValues["qty"] = (double)m.Quantity;
        v["place"] = Dash(place);
        v["notes"] = Dash(m.Notes);
        return row;
    }

    public static Dictionary<string, int> Counts(OutputReportData data)
    {
        var mEq = data.MagasinEquipment.Count;
        var dEq = data.DistributedEquipment.Count;
        var iEq = data.InternalMaintenance.Count;
        var xEq = data.ExternalMaintenance.Count;
        return new()
        {
            ["dEq"] = dEq, ["iEq"] = iEq, ["xEq"] = xEq, ["mEq"] = mEq, ["allEq"] = mEq + dEq + iEq + xEq,
            ["dCons"] = data.DistributedConsumables.Count,
            ["mCons"] = data.MagasinConsumables.Count,
            ["aEq"] = data.AcquiredEquipment.Count,
            ["aCons"] = data.AcquiredConsumables.Count,
            ["rEq"] = data.Reforms.Count,
        };
    }

    public static List<ReportRow> BuildRows(string typeId, OutputReportData data, string lang) => typeId switch
    {
        "aEq" => data.AcquiredEquipment.Select(e => AcquiredEquipmentRow(e, lang)).ToList(),
        "aCons" => data.AcquiredConsumables.Select(m => AcquiredConsumableRow(m, lang)).ToList(),
        "rEq" => data.Reforms.Select(r => ReformRow(r, lang)).ToList(),
        "dEq" => data.DistributedEquipment.Select(e => EquipmentRow(e, "distributed", lang)).ToList(),
        "iEq" => data.InternalMaintenance.Select(e => EquipmentRow(e, "internal", lang)).ToList(),
        "xEq" => data.ExternalMaintenance.Select(e => EquipmentRow(e, "external", lang)).ToList(),
        "mEq" => data.MagasinEquipment.Select(e => EquipmentRow(e, "stock", lang)).ToList(),
        "allEq" => data.MagasinEquipment.Select(e => EquipmentRow(e, "stock", lang))
            .Concat(data.DistributedEquipment.Select(e => EquipmentRow(e, "distributed", lang)))
            .Concat(data.InternalMaintenance.Select(e => EquipmentRow(e, "internal", lang)))
            .Concat(data.ExternalMaintenance.Select(e => EquipmentRow(e, "external", lang)))
            .ToList(),
        "mCons" => data.MagasinConsumables.Select(c => MagasinConsumableRow(c, lang)).ToList(),
        "dCons" => data.DistributedConsumables.Select(m => DistributedConsumableRow(m, lang)).ToList(),
        _ => [],
    };

    // ------------------------------------------------------------------ filtres, tri, options, totaux

    public static List<ReportRow> Filter(IEnumerable<ReportRow> rows, ReportFilters filters, IReadOnlyList<string> columnKeys)
    {
        var person = filters.Person.Trim().ToLowerInvariant();
        var search = filters.Search.Trim().ToLowerInvariant();
        return rows.Where(row =>
        {
            if (filters.From.Length > 0 || filters.To.Length > 0)
            {
                if (row.Date.Length == 0) return false;
                if (filters.From.Length > 0 && string.CompareOrdinal(row.Date, filters.From) < 0) return false;
                if (filters.To.Length > 0 && string.CompareOrdinal(row.Date, filters.To) > 0) return false;
            }
            if (person.Length > 0 && !row.Person.Contains(person)) return false;
            if (filters.Service.Length > 0 && row.Service != filters.Service) return false;
            if (filters.Place.Length > 0 && row.Place != filters.Place) return false;
            if (filters.Category.Length > 0 && row.Category != filters.Category) return false;
            if (filters.State.Length > 0 && row.State != filters.State) return false;
            if (filters.Situation.Length > 0 && row.Situation != filters.Situation) return false;
            if (search.Length > 0)
            {
                var haystack = string.Join(' ', columnKeys.Select(k => row[k])).ToLowerInvariant();
                if (!haystack.Contains(search) && !row.Person.Contains(search)) return false;
            }
            return true;
        }).ToList();
    }

    private static CultureInfo Culture(string lang) => CultureInfo.GetCultureInfo(lang == "ar" ? "ar" : "fr");

    public static List<ReportRow> Sort(List<ReportRow> rows, string sortKey, string direction, string lang)
    {
        if (string.IsNullOrEmpty(sortKey)) return rows;
        var factor = direction == "desc" ? -1 : 1;
        var text = StringComparer.Create(Culture(lang), CompareOptions.NumericOrdering);
        var comparer = Comparer<ReportRow>.Create((a, b) =>
        {
            var va = a.SortValue(sortKey);
            var vb = b.SortValue(sortKey);
            if (va is double da && vb is double db) return da.CompareTo(db) * factor;
            return text.Compare(Convert.ToString(va, CultureInfo.InvariantCulture) ?? "", Convert.ToString(vb, CultureInfo.InvariantCulture) ?? "") * factor;
        });
        return rows.Order(comparer).ToList();
    }

    public static ReportFilterOptions Options(string typeId, IReadOnlyList<ReportRow> rows, string lang, IEnumerable<string> technicalStates)
    {
        var isAr = lang == "ar";
        var text = StringComparer.Create(Culture(lang), false);
        List<string> Unique(Func<ReportRow, string> field) =>
            rows.Select(field).Where(v => !string.IsNullOrEmpty(v)).Distinct().OrderBy(v => v, text).ToList();
        var states = typeId == "mCons"
            ? new List<(string, string)>
            {
                ("ok", isAr ? "مخزون عادي" : "Stock normal"),
                ("low", isAr ? "تحت عتبة التنبيه" : "Sous le seuil d’alerte"),
                ("empty", isAr ? "رصيد صفر" : "Stock nul"),
            }
            : technicalStates.Concat(rows.Select(r => r.State)).Where(s => !string.IsNullOrEmpty(s)).Distinct()
                .Select(code => (code, EquipmentStates.TechnicalLabel(code, isAr ? "ar" : "fr")))
                .OrderBy(s => s.Item2, text).ToList();
        var persons = rows.Select(r => r["who"]).Where(v => v.Length > 0 && v != "—").Distinct().OrderBy(v => v, text).ToList();
        return new ReportFilterOptions(Unique(r => r.Service), Unique(r => r.Place), Unique(r => r.Category), states, persons);
    }

    public static List<ReportTotal> Totals(string typeId, IReadOnlyList<ReportRow> rows, string lang)
    {
        var isAr = lang == "ar";
        var totals = new List<ReportTotal>
        {
            new(typeId switch
            {
                "aCons" => isAr ? "عدد عمليات الدخول" : "Nombre d’entrées",
                "dCons" => isAr ? "عدد الحركات" : "Nombre de sorties",
                "mCons" => isAr ? "عدد المواد" : "Nombre d’articles",
                _ => isAr ? "عدد الأجهزة" : "Nombre d’équipements",
            }, rows.Count.ToString(CultureInfo.InvariantCulture)),
        };
        if (typeId == "allEq")
        {
            totals.Add(new(isAr ? "بالمخزن" : "En magasin", rows.Count(r => r.Situation == "stock").ToString(CultureInfo.InvariantCulture)));
            totals.Add(new(isAr ? "موزع" : "Distribués", rows.Count(r => r.Situation == "distributed").ToString(CultureInfo.InvariantCulture)));
            totals.Add(new(isAr ? "صيانة داخلية" : "Maintenance interne", rows.Count(r => r.Situation == "internal").ToString(CultureInfo.InvariantCulture)));
            totals.Add(new(isAr ? "تصليح خارجي" : "Réparation externe", rows.Count(r => r.Situation == "external").ToString(CultureInfo.InvariantCulture)));
        }
        if (typeId is "mCons" or "dCons" or "aCons")
        {
            var byUnit = new List<(string Unit, decimal Qty)>();
            foreach (var row in rows)
            {
                var unit = row.Unit.Length > 0 ? row.Unit : (isAr ? "وحدة" : "Unité");
                var index = byUnit.FindIndex(u => u.Unit == unit);
                if (index < 0) byUnit.Add((unit, row.Qty));
                else byUnit[index] = (unit, byUnit[index].Qty + row.Qty);
            }
            var value = string.Join(" · ", byUnit.Select(u => PeopleAndUnits.QuantityWithUnit(u.Qty, u.Unit, lang)));
            totals.Add(new(typeId switch
            {
                "dCons" => isAr ? "الكميات الموزعة" : "Quantités distribuées",
                "aCons" => isAr ? "الكميات الداخلة" : "Quantités entrées",
                _ => isAr ? "الكميات" : "Quantités",
            }, value.Length > 0 ? value : "0"));
        }
        return totals;
    }
}
