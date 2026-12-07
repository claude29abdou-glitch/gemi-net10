using System.Globalization;
using System.Text.RegularExpressions;

namespace GEMI.Modules.Acquisitions.Web.Components;

/// <summary>Constantes et petits formats de la page Acquisitions (début de app/acquisitions/acquisition-parts.jsx).</summary>
public static partial class AcqUi
{
    public const string FieldClass = "w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100";
    public const string LabelClass = "mb-1 block text-xs font-black text-slate-700";

    private static readonly CultureInfo MoneyCulture = LoadMoneyCulture();

    public static string Today() => DateTime.Today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    /// <summary>money : deux décimales au format fr-DZ.</summary>
    public static string Money(decimal value) => value.ToString("N2", MoneyCulture);

    /// <summary>Quantité sans zéros inutiles (« 2 », « 2.5 »).</summary>
    public static string Qty(decimal value) => value.ToString("0.##", CultureInfo.InvariantCulture);

    public static string Pad2(int value) => value.ToString("00", CultureInfo.InvariantCulture);

    /// <summary>« C11 07/2026 » → « 07/2026 » là où le libellé C11 est déjà affiché.</summary>
    public static string ShortC11(string? value) => C11Prefix().Replace(value ?? "", "");

    /// <summary>Valeur d'une date « AAAA-MM-JJ » pour un champ date (les dates enregistrées peuvent porter l'heure).</summary>
    public static string DateInput(string? value) => string.IsNullOrEmpty(value) ? "" : value.Length >= 10 ? value[..10] : value;

    /// <summary>StatusChip : classes et libellés des statuts d'un ordre.</summary>
    public static (string Class, string Fr, string Ar) Status(string? status) => status switch
    {
        "C11Issued" => ("bg-blue-50 text-blue-800 border-blue-300", "C11 établi", "تم تحرير C11"),
        "PartiallyReceived" => ("bg-amber-50 text-amber-800 border-amber-300", "Réception partielle", "استلام جزئي"),
        "Received" => ("bg-emerald-50 text-emerald-800 border-emerald-300", "Réceptionné", "تم الاستلام"),
        _ => ("bg-slate-100 text-slate-700 border-slate-300", "O.M reçu", "أمر التحرك مستلم"),
    };

    /// <summary>STEP_LABELS : étape d'une pièce jointe.</summary>
    public static (string Fr, string Ar, string Color) Step(string? step) => step switch
    {
        "om" => ("Ordre de mouvement", "أمر التحرك", "bg-teal-100 text-teal-800 border-teal-200"),
        "c11" => ("سند C11", "سند C11", "bg-blue-100 text-blue-800 border-blue-200"),
        "bs" => ("Bon de sortie", "وثيقة الخروج", "bg-emerald-100 text-emerald-800 border-emerald-200"),
        "bc" => ("Bon de commande", "سند الطلب", "bg-cyan-100 text-cyan-800 border-cyan-200"),
        "invoice" => ("Facture", "الفاتورة", "bg-amber-100 text-amber-800 border-amber-200"),
        "delivery" => ("Bon de livraison", "وصل التسليم", "bg-indigo-100 text-indigo-800 border-indigo-200"),
        "pv" => ("P.V de réception", "محضر استلام", "bg-violet-100 text-violet-800 border-violet-200"),
        _ => ("Autre document", "وثيقة أخرى", "bg-slate-100 text-slate-800 border-slate-200"),
    };

    /// <summary>formatFileSize.</summary>
    public static string FileSize(long bytes)
    {
        if (bytes <= 0) return "0 B";
        string[] sizes = ["B", "KB", "MB", "GB"];
        var i = Math.Min(sizes.Length - 1, (int)Math.Floor(Math.Log(bytes) / Math.Log(1024)));
        var value = Math.Round(bytes / Math.Pow(1024, i), 1);
        return $"{value.ToString("0.#", CultureInfo.InvariantCulture)} {sizes[i]}";
    }

    public static string NewKey() => Guid.NewGuid().ToString("N");

    private static CultureInfo LoadMoneyCulture()
    {
        try { return CultureInfo.GetCultureInfo("fr-DZ"); }
        catch (CultureNotFoundException) { return CultureInfo.GetCultureInfo("fr-FR"); }
    }

    [GeneratedRegex(@"^C11\s+", RegexOptions.IgnoreCase)]
    private static partial Regex C11Prefix();
}
