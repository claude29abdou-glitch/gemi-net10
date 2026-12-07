using System.Globalization;
using System.Text.RegularExpressions;

namespace GEMI.SharedUI.Formatting;

/// <summary>
/// Noms de personnes et unités de mesure (ex-formatPersonName, getUnitDisplayName et formatQuantityWithUnit
/// de lib/metadata-fields.js).
/// </summary>
public static partial class PeopleAndUnits
{
    private static string CapitalizeWords(string raw) =>
        string.Join(' ', Spaces().Split(raw.Trim()).Where(w => w.Length > 0).Select((word, i) => i == 0
            ? word.ToUpperInvariant()
            : char.ToUpperInvariant(word[0]) + word[1..].ToLowerInvariant()));

    /// <summary>formatPersonName(chaîne).</summary>
    public static string PersonName(string? person)
    {
        var raw = (person ?? "").Trim();
        if (raw.Length == 0) return "—";
        return LatinName().IsMatch(raw) ? CapitalizeWords(raw) : raw;
    }

    /// <summary>formatPersonName(objet) : NOM Prénom en français, nom arabe en arabe, avec repli sur l'autre langue.</summary>
    public static string PersonName(string? lastName, string? firstName, string? fullNameAr, string lang, string? fullNameFr = null)
    {
        var last = (lastName ?? "").Trim();
        var first = (firstName ?? "").Trim();
        var rawFr = (!string.IsNullOrWhiteSpace(fullNameFr) ? fullNameFr! : string.Join(' ', new[] { last, first }.Where(s => s.Length > 0))).Trim();
        var rawAr = (fullNameAr ?? "").Trim();

        var formattedFr = "";
        if (rawFr.Length > 0)
        {
            formattedFr = last.Length > 0 && first.Length > 0
                ? $"{last.ToUpperInvariant()} {string.Join(' ', Spaces().Split(first).Where(w => w.Length > 0).Select(w => char.ToUpperInvariant(w[0]) + w[1..].ToLowerInvariant()))}".Trim()
                : CapitalizeWords(rawFr);
        }

        if (lang == "fr") return First(formattedFr, rawFr, rawAr) ?? "—";
        return First(rawAr, formattedFr, rawFr) ?? "—";
    }

    private static readonly Dictionary<string, string> ArToFr = new()
    {
        ["وحدة"] = "Unité", ["قطعة"] = "Pièce", ["طقم"] = "Kit", ["رزمة"] = "Rame", ["لفة"] = "Rouleau",
        ["علبة"] = "Boîte", ["عبوة"] = "Pack", ["قارورة"] = "Flacon", ["متر"] = "Mètre", ["لتر"] = "Litre",
        ["كغ"] = "Kg", ["أنبوب"] = "Tube", ["خرطوشة"] = "Cartouche", ["حزمة"] = "Paquet",
    };

    private static readonly Dictionary<string, string> FrToAr = new()
    {
        ["unité"] = "وحدة", ["unite"] = "وحدة", ["unités"] = "وحدة", ["unites"] = "وحدة", ["u"] = "وحدة",
        ["pièce"] = "قطعة", ["piece"] = "قطعة", ["pièces"] = "قطعة", ["pieces"] = "قطعة",
        ["kit"] = "طقم", ["kits"] = "طقم", ["jeu"] = "طقم", ["ensemble"] = "طقم",
        ["rame"] = "رزمة", ["rames"] = "رزمة", ["rouleau"] = "لفة", ["rouleaux"] = "لفة", ["bobine"] = "لفة",
        ["boîte"] = "علبة", ["boite"] = "علبة", ["boîtes"] = "علبة", ["boites"] = "علبة",
        ["pack"] = "عبوة", ["packs"] = "عبوة", ["flacon"] = "قارورة", ["flacons"] = "قارورة",
        ["bouteille"] = "قارورة", ["bouteilles"] = "قارورة",
        ["mètre"] = "متر", ["metre"] = "متر", ["mètres"] = "متر", ["metres"] = "متر", ["m"] = "متر",
        ["litre"] = "لتر", ["litres"] = "لتر", ["l"] = "لتر", ["kg"] = "كغ",
        ["tube"] = "أنبوب", ["tubes"] = "أنبوب", ["cartouche"] = "خرطوشة", ["cartouches"] = "خرطوشة",
        ["paquet"] = "حزمة", ["paquets"] = "حزمة",
    };

    /// <summary>getUnitDisplayName : unité de mesure traduite entre l'arabe et le français.</summary>
    public static string UnitName(string? unit, string lang)
    {
        if (string.IsNullOrEmpty(unit)) return "";
        var clean = unit.Trim();
        if (lang == "fr")
        {
            if (ArToFr.TryGetValue(clean, out var fr)) return fr;
            return LatinStart().IsMatch(clean) ? char.ToUpperInvariant(clean[0]) + clean[1..] : clean;
        }
        return FrToAr.TryGetValue(clean.ToLowerInvariant(), out var ar) ? ar : clean;
    }

    /// <summary>formatQuantityWithUnit : « 3 Unités », « 2 Rouleaux », « 5 وحدة ».</summary>
    public static string QuantityWithUnit(decimal quantity, string? unit, string lang)
    {
        var value = Math.Abs(quantity);
        var number = value.ToString("0.####", CultureInfo.InvariantCulture);
        if (string.IsNullOrEmpty(unit)) return number;
        var label = UnitName(unit, lang);
        if (label.Length == 0) return number;
        if (lang == "fr" && value > 1)
        {
            var lower = label.ToLowerInvariant();
            if (lower.EndsWith('s') || lower.EndsWith('x')) return $"{number} {label}";
            if (lower is "boîte" or "boite") return $"{number} Boîtes";
            if (lower == "rouleau") return $"{number} Rouleaux";
            return $"{number} {label}s";
        }
        return $"{number} {label}";
    }

    /// <summary>Nombre affiché comme en JavaScript (pas de zéros décimaux inutiles).</summary>
    public static string Number(decimal value) => value.ToString("0.####", CultureInfo.InvariantCulture);

    private static string? First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v));

    [GeneratedRegex(@"\s+")]
    private static partial Regex Spaces();

    [GeneratedRegex(@"^[A-Za-z\s'-]+$")]
    private static partial Regex LatinName();

    [GeneratedRegex(@"^[A-Za-zÀ-ÿ]")]
    private static partial Regex LatinStart();
}
