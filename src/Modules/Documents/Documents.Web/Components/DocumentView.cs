using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using GEMI.Modules.Documents.Core.Features.Registry;
using GEMI.SharedUI.Formatting;

namespace GEMI.Modules.Documents.Web.Components;

/// <summary>Ligne imprimée d'un C11 (printableC11Lines) ou d'un C7.</summary>
public sealed class PrintLine
{
    public string Key { get; init; } = "";
    public string? ArticleCode { get; init; }
    public string? SerialNumber { get; init; }
    public string? Designation { get; init; }
    public string? MaterialDetails { get; init; }
    public string QuantityRequested { get; init; } = "";
    public string QuantityDelivered { get; init; } = "";
    public string QuantityInvoiced { get; init; } = "";
    public decimal? UnitPrice { get; init; }
    public string? AccountCode { get; init; }
    public string? StoragePosition { get; init; }
    public decimal InvoicedValue { get; init; }

    public bool HasLine => !string.IsNullOrEmpty(Designation) || !string.IsNullOrEmpty(SerialNumber);
}

/// <summary>Affichage commun de la page Documents et des formulaires officiels (lib/c12-display.js, document-display.jsx).</summary>
public static partial class DocumentView
{
    public static readonly IReadOnlyDictionary<string, string[]> EquipmentSearchAliases = new Dictionary<string, string[]>
    {
        ["laptop"] = ["حاسوب محمول", "portable", "notebook", "pc-port", "pcl"],
        ["portable"] = ["حاسوب محمول", "laptop", "notebook", "pc-port", "pcl"],
        ["ordinateur"] = ["حاسوب", "computer", "pc"],
        ["computer"] = ["حاسوب", "ordinateur", "pc"],
        ["printer"] = ["طابعة", "imprimante"],
        ["imprimante"] = ["طابعة", "printer"],
        ["screen"] = ["شاشة", "monitor", "écran"],
        ["monitor"] = ["شاشة", "screen", "écran"],
        ["server"] = ["خادم", "serveur"],
        ["switch"] = ["موزع شبكات", "network"],
    };

    public static string FormatNumber(string? value) => DocumentDisplay.FormatNumber(value);

    public static string C12Number(string? value) => DocumentDisplay.C12DisplayNumber(value);

    /// <summary>Numéro de la colonne « N° Document » : un C12 s'affiche sans préfixe.</summary>
    public static string ListNumber(DocumentRow doc) => doc.Type == "C12" ? C12Number(doc.DisplayNumber) : doc.DisplayNumber;

    public static string Num(decimal? value) => value is null ? "" : value.Value.ToString("0.####", CultureInfo.InvariantCulture);

    public static string Pad2(string value) => value.Length >= 2 ? value : value.PadLeft(2, '0');

    public static string? First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v));

    // ---------------------------------------------------------------- liste

    public static (string Classes, string Label) StatusBadge(string status, Func<string, string> t) => status switch
    {
        "Draft" => ("bg-slate-100 text-slate-700", t("status.Draft")),
        "Submitted" => ("bg-amber-100 text-amber-800", t("status.Submitted")),
        "Verified" => ("bg-blue-100 text-blue-800", t("status.Verified")),
        "Approved" => ("bg-indigo-100 text-indigo-800", t("status.Approved")),
        "Executed" => ("bg-emerald-100 text-emerald-800", t("status.Executed")),
        "Cancelled" => ("bg-rose-100 text-rose-800", t("status.Cancelled")),
        _ => ("bg-slate-100 text-slate-700", status),
    };

    public static bool IsConsumableSeries(DocumentRow doc) =>
        Regex.IsMatch(First(doc.CancelledOriginalNumber, doc.Number) ?? "", @"^C12C(?=[\s-])", RegexOptions.IgnoreCase);

    /// <summary>Bénéficiaire affiché dans la liste (getBeneficiaryDisplay) : grade + nom, ou service demandeur d'un C7.</summary>
    public static (string? Rank, string? Name, string? RequestingUnit) Beneficiary(DocumentRow doc, bool isAr)
    {
        var s = doc.Snapshot;
        var bp = s.Node("beneficiary_personnel").Exists ? s.Node("beneficiary_personnel") : s.Node("personnel");
        var rank = isAr
            ? First(bp["rank_label_ar"], s["receiver_rank_ar"], doc.PersonnelRankLabelAr) ?? ""
            : First(bp["rank_label_fr"], bp["rank_label_ar"], doc.PersonnelRankLabelFr, doc.PersonnelRankLabelAr) ?? "";
        string name;
        if (isAr)
        {
            name = First(bp["full_name_ar"], s["receiver_name_ar"], doc.PersonnelFullNameAr,
                Join(" ", doc.PersonnelLastName, doc.PersonnelFirstName)) ?? "";
        }
        else
        {
            name = First(Join(" ", bp["last_name"], bp["first_name"]), Join(" ", doc.PersonnelLastName, doc.PersonnelFirstName),
                bp["full_name_ar"], s["receiver_name_ar"], doc.PersonnelFullNameAr) ?? "";
        }
        if (name.Length == 0 && rank.Length == 0)
        {
            if (doc.Type == "C7")
            {
                var unit = isAr ? First(doc.SourceUnitNameAr, doc.SourceUnitName) : First(doc.SourceUnitNameFr, doc.SourceUnitName, doc.SourceUnitNameAr);
                return (null, null, unit);
            }
            return (null, null, null);
        }
        return (rank, name, null);
    }

    public static string Join(string separator, params string?[] values) =>
        string.Join(separator, values.Where(v => !string.IsNullOrEmpty(v)));

    /// <summary>Marque et modèle d'un consommable lus dans ses métadonnées de catégorie (consumableBrandModel).</summary>
    public static string ConsumableBrandModel(string? metadataJson)
    {
        if (string.IsNullOrWhiteSpace(metadataJson)) return "";
        try
        {
            using var document = JsonDocument.Parse(metadataJson);
            if (document.RootElement.ValueKind != JsonValueKind.Object) return "";
            string Pick(params string[] keys)
            {
                foreach (var key in keys)
                {
                    if (!document.RootElement.TryGetProperty(key, out var value)) continue;
                    var text = value.ValueKind == JsonValueKind.String ? value.GetString() : value.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined ? "" : value.GetRawText();
                    if (!string.IsNullOrWhiteSpace(text)) return text.Trim();
                }
                return "";
            }
            return Join(" · ", Pick("brand", "manufacturer", "marque"), Pick("model", "modele", "reference", "compatible_models"));
        }
        catch (JsonException)
        {
            return "";
        }
    }

    public static bool IsDurableConsumable(string? name) =>
        Regex.IsMatch(name ?? "", "disque|stockage|hdd|ssd|flash|usb|cl[ée]|externe|lecteur", RegexOptions.IgnoreCase);

    /// <summary>Unité de mesure affichée en français (unités saisies en arabe).</summary>
    public static string UnitFr(string? unit) => unit switch
    {
        "وحدة" => "unité(s)",
        "علبة" => "boîte(s)",
        "لفة" => "rouleau(x)",
        null or "" => "unité(s)",
        _ => unit,
    };

    // ---------------------------------------------------------------- formulaires officiels (lib/c12-display.js)

    private static readonly Dictionary<string, string> KnownUnitArabic = new()
    {
        ["Centre Informatique"] = "مركز الإعلام الآلي",
        ["Division Informatique et Documentation"] = "قسم الإعلام الآلي والتوثيق",
        ["Division des Enseignements"] = "قسم التعليم",
        ["Departement Art Militaire"] = "دائرة الفن العسكري",
        ["Cours Simulation et Automatisation"] = "دروس المحاكاة والأتمتة",
        ["Professeur Informatique"] = "أستاذ الإعلام الآلي",
        ["Bureau gestion et maintenance"] = "مكتب التسيير وصيانة عتاد الإعلام الآلي",
        ["Commandement Général - École Supérieure de Guerre"] = "القيادة العامة - المدرسة العليا الحربية",
        ["DCNSI — Service Approvisionneur Externe"] = "DCNSI — المصلحة الممونة الخارجية",
        ["Direction de l'Ecole"] = "مديرية المدرسة",
        ["Direction de l'École"] = "مديرية المدرسة",
        ["Bureau Suivi et Maintenance"] = "مكتب التسيير والصيانة",
        ["Magasin Principal"] = "المخزن الرئيسي",
        ["Magasin 2"] = "المخزن 2",
    };

    [GeneratedRegex(@"[؀-ۿ]")]
    private static partial Regex ArabicLetter();

    public static bool HasArabic(string? value) => ArabicLetter().IsMatch(value ?? "");

    /// <summary>toArabicUnitName : nom arabe connu d'une structure saisie en français.</summary>
    public static string ToArabicUnitName(string? value)
    {
        var text = (value ?? "").Trim();
        if (text.Length == 0) return "";
        if (HasArabic(text)) return text;
        if (KnownUnitArabic.TryGetValue(text, out var known)) return known;
        var found = KnownUnitArabic.FirstOrDefault(x => string.Equals(x.Key, text, StringComparison.OrdinalIgnoreCase));
        return found.Value ?? text;
    }

    /// <summary>Texte arabe seulement (extractArabicString).</summary>
    public static string ArabicOnly(string? value)
    {
        var text = (value ?? "").Trim();
        return HasArabic(text) ? text : "";
    }

    /// <summary>cleanLineNomenclature : désignation d'un composant extraite de « Lot (Composant) [أصل: …] ».</summary>
    public static string CleanLineNomenclature(string? nomenclature, bool isComponent)
    {
        if (string.IsNullOrEmpty(nomenclature)) return "";
        if (isComponent)
        {
            var match = Regex.Match(nomenclature, @"^(.+?)\s*\((.+?)\)(?:\s*\[.+?\])?$");
            if (match.Success) return match.Groups[2].Value.Trim();
        }
        return Regex.Replace(nomenclature, @"\s*\[أصل:.*?\]", "").Trim();
    }

    /// <summary>stripInventoryRefs : les formulaires officiels montrent le N° de série, jamais le N° d'inventaire.</summary>
    public static string StripInventoryRefs(string? text)
    {
        if (string.IsNullOrEmpty(text)) return "";
        var value = Regex.Replace(text, @"\s*\[\s*(?:أصل|Lot)\s*:[^\]]*\]", "", RegexOptions.IgnoreCase);
        value = Regex.Replace(value, @"\s*\[\s*[A-Za-z\-]*[\d][\w\-\/]*\s*\]", "");
        value = Regex.Replace(value, @"(?:^|\s+-\s+)(?:أصل الحزمة|مقتطع من الحزمة)\s*:\s*\S+", "");
        value = Regex.Replace(value, @"^\s*-\s+", "");
        return value.Trim();
    }

    /// <summary>formatC12LineDesignation : « Micro portable - HP ProBook 450 », sans répéter ce que dit déjà la désignation.</summary>
    public static string C12LineDesignation(string? designation, string? brand, string? model)
    {
        var baseText = (designation ?? "").Trim();
        var lower = baseText.ToLowerInvariant();
        var extra = new[] { brand, model }.Select(v => (v ?? "").Trim())
            .Where(v => v.Length > 0 && !lower.Contains(v.ToLowerInvariant())).ToList();
        if (extra.Count == 0) return baseText;
        return baseText.Length > 0 ? $"{baseText} - {string.Join(' ', extra)}" : string.Join(' ', extra);
    }

    /// <summary>
    /// printableC11Lines : le C11 est quantitatif. Un C11 d'acquisition imprime les lignes de l'O.M ; un C11 de réforme
    /// détaille chaque N° de série ; les autres regroupent les articles identiques.
    /// </summary>
    public static IReadOnlyList<PrintLine> PrintableC11Lines(DocumentRow doc)
    {
        var snapshot = doc.Snapshot;
        var reform = snapshot["c11_operation"] == "reform";
        var expected = snapshot.Nodes("c11_expected_lines").Select((line, index) =>
        {
            var delivered = ParseDecimal(line["quantity_delivered"]) ?? 0;
            var deliveredText = delivered != 0 ? Num(delivered) : "";
            return new PrintLine
            {
                Key = line["line_id"] ?? $"expected-{index}",
                Designation = line["designation"],
                SerialNumber = reform ? line["serial_number"] ?? "" : "",
                QuantityRequested = Num(ParseDecimal(line["quantity"]) ?? 0),
                QuantityDelivered = deliveredText,
                QuantityInvoiced = deliveredText,
            };
        }).ToList();
        if (snapshot["acquisition_order_id"] is not null && expected.Count > 0) return expected;
        if (doc.Items.Count == 0) return expected;

        if (reform)
        {
            return doc.Items.Select(item => new PrintLine
            {
                Key = item.Id,
                ArticleCode = item.ArticleCode,
                SerialNumber = item.SerialNumber,
                Designation = item.Nomenclature,
                MaterialDetails = item.MaterialDetails,
                QuantityRequested = Num(item.QuantityRequested ?? 1),
                QuantityDelivered = Num(item.QuantityDelivered ?? 1),
                QuantityInvoiced = Num(item.QuantityInvoiced ?? item.QuantityDelivered ?? 1),
                UnitPrice = item.UnitPrice,
                AccountCode = item.AccountCode,
                StoragePosition = item.StoragePosition,
                InvoicedValue = item.UnitPrice is > 0 ? item.UnitPrice.Value * (item.QuantityInvoiced ?? item.QuantityDelivered ?? 0) : 0,
            }).ToList();
        }

        var groups = new List<(string Key, DocumentItem First, string Details, decimal Requested, decimal Delivered, decimal Invoiced, bool HasDelivered, bool HasInvoiced)>();
        foreach (var item in doc.Items)
        {
            var designation = item.Nomenclature ?? "";
            // Les lignes importées portent le même S/N dans material_details : il est retiré avant le regroupement.
            var serial = (item.SerialNumber ?? "").Trim();
            var details = string.Join(" - ", Regex.Split(item.MaterialDetails ?? "", @"\s+-\s+")
                .Where(part => serial.Length == 0 || !string.Equals(part.Trim(), serial, StringComparison.OrdinalIgnoreCase)));
            var key = string.Join("\u0001", item.ArticleCode ?? "", designation, details, Num(item.UnitPrice), item.AccountCode ?? "");
            var index = groups.FindIndex(g => g.Key == key);
            var requested = item.QuantityRequested ?? 1;
            var delivered = item.QuantityDelivered ?? 1;
            var invoiced = item.QuantityInvoiced ?? item.QuantityDelivered ?? 1;
            if (index < 0)
            {
                groups.Add((key, item, details, requested, delivered, invoiced,
                    item.QuantityDelivered is not null, item.QuantityInvoiced is not null || item.QuantityDelivered is not null));
            }
            else
            {
                var g = groups[index];
                groups[index] = (g.Key, g.First, g.Details, g.Requested + requested, g.Delivered + delivered, g.Invoiced + invoiced,
                    g.HasDelivered || item.QuantityDelivered is not null,
                    g.HasInvoiced || item.QuantityInvoiced is not null || item.QuantityDelivered is not null);
            }
        }
        return groups.Select(g => new PrintLine
        {
            Key = g.First.Id,
            ArticleCode = g.First.ArticleCode,
            SerialNumber = "",
            Designation = g.First.Nomenclature ?? "",
            MaterialDetails = g.Details,
            QuantityRequested = Num(g.Requested),
            QuantityDelivered = g.HasDelivered ? Num(g.Delivered) : "",
            QuantityInvoiced = g.HasInvoiced ? Num(g.Invoiced) : "",
            UnitPrice = g.First.UnitPrice,
            AccountCode = g.First.AccountCode,
            StoragePosition = g.First.StoragePosition,
            InvoicedValue = g.First.UnitPrice is > 0 ? g.First.UnitPrice.Value * (g.HasInvoiced ? g.Invoiced : 0) : 0,
        }).ToList();
    }

    public static decimal? ParseDecimal(string? value) =>
        decimal.TryParse(value, NumberStyles.Number, CultureInfo.InvariantCulture, out var result) ? result : null;

    /// <summary>Découpe en pages / jeux de lignes ; un document vide garde une page blanche.</summary>
    public static List<List<T>> Chunks<T>(IReadOnlyList<T> items, int size, Func<T> blank)
    {
        IReadOnlyList<T> source = items.Count > 0 ? items : new List<T> { blank() };
        var result = new List<List<T>>();
        for (var index = 0; index < source.Count; index += size) result.Add(source.Skip(index).Take(size).ToList());
        return result;
    }

    public static string Date(object? value, string fallback = "") => DateFormat.Date(value, fallback);
}
