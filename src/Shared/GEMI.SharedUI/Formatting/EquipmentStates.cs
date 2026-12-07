namespace GEMI.SharedUI.Formatting;

/// <summary>Source unique des libellés et couleurs d'états (ex-lib/equipment-states.js).</summary>
public static class EquipmentStates
{
    public sealed record StateInfo(string Fr, string Ar, string Tone);

    public static readonly IReadOnlyDictionary<string, StateInfo> Technical = new Dictionary<string, StateInfo>
    {
        ["Functional"] = new("Fonctionnel", "صالح للعمل", "good"),
        ["FunctionalWithReservation"] = new("Fonctionnel avec réserve", "صالح للعمل مع تحفظ", "warn"),
        ["BrokenDown"] = new("En panne", "عاطل", "danger"),
        ["UnderDiagnosis"] = new("En diagnostic", "قيد التشخيص", "warn"),
        ["UnderRepair"] = new("En réparation", "في التصليح", "warn"),
        ["Repaired"] = new("Réparé", "تم إصلاحه", "info"),
        ["OutOfService"] = new("Hors service", "خارج الخدمة", "danger"),
        ["NotRepairable"] = new("Non réparable", "غير قابل للتصليح", "danger"),
        ["ProposedForReform"] = new("Proposé à la réforme", "مقترح للصرف", "warn"),
        ["Reformed"] = new("Réformé", "تم صرفه", "neutral"),
    };

    public static readonly IReadOnlyDictionary<string, StateInfo> Logistic = new Dictionary<string, StateInfo>
    {
        ["InStock"] = new("En stock (magasin)", "بالمخزن", "good"),
        ["InService"] = new("En service (déployé)", "في الخدمة (موزع)", "info"),
        ["Deployed"] = new("En service (déployé)", "في الخدمة (موزع)", "info"),
        ["AwaitingRepair"] = new("En attente de réparation", "في انتظار التصليح", "warn"),
        ["InInternalRepair"] = new("En réparation interne", "في التصليح الداخلي", "warn"),
        ["InExternalRepair"] = new("En réparation externe", "في التصليح الخارجي", "warn"),
        ["Reformed"] = new("Réformé", "تم صرفه", "neutral"),
    };

    public static readonly string[] EditableTechnical =
    [
        "Functional", "FunctionalWithReservation", "BrokenDown", "UnderDiagnosis", "UnderRepair",
        "Repaired", "NotRepairable", "OutOfService", "ProposedForReform",
    ];

    public static readonly string[] ReturnTechnical = ["Functional", "OutOfService", "NotRepairable", "ProposedForReform"];

    public static readonly string[] ReformCandidates = ["OutOfService", "NotRepairable", "ProposedForReform"];

    public static string SqlList(IEnumerable<string> states) => string.Join(", ", states.Select(s => $"'{s.Replace("'", "''")}'"));

    private static string Pick(IReadOnlyDictionary<string, StateInfo> table, string? code, string lang) =>
        string.IsNullOrEmpty(code) ? "—" : table.TryGetValue(code, out var e) ? (lang == "ar" ? e.Ar : e.Fr) : code;

    public static string TechnicalLabel(string? code, string lang = "fr") => Pick(Technical, code, lang);

    public static string LogisticLabel(string? code, string lang = "fr") =>
        code is not null && Logistic.ContainsKey(code) ? Pick(Logistic, code, lang) : Pick(Technical, code, lang);

    public static string TechnicalTone(string? code) => code is not null && Technical.TryGetValue(code, out var e) ? e.Tone : "neutral";

    public static string LogisticTone(string? code) =>
        code is null ? "neutral" : Logistic.TryGetValue(code, out var l) ? l.Tone : Technical.TryGetValue(code, out var t) ? t.Tone : "neutral";

    public static readonly IReadOnlyDictionary<string, string> ToneClasses = new Dictionary<string, string>
    {
        ["good"] = "bg-emerald-50 text-emerald-800 border-emerald-300",
        ["info"] = "bg-blue-50 text-blue-800 border-blue-300",
        ["warn"] = "bg-amber-50 text-amber-900 border-amber-300",
        ["danger"] = "bg-rose-50 text-rose-800 border-rose-300",
        ["neutral"] = "bg-slate-100 text-slate-700 border-slate-300",
    };
}
