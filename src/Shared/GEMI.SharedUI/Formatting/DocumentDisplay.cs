using System.Text.RegularExpressions;

namespace GEMI.SharedUI.Formatting;

/// <summary>Affichage des numéros et bénéficiaires de documents (ex-lib/c12-display.js).</summary>
public static partial class DocumentDisplay
{
    /// <summary>« C12R-… » / « C12C-… » s'affichent « C12-… ».</summary>
    public static string FormatNumber(string? value) => C12Variant().Replace((value ?? "").Trim(), "C12");

    /// <summary>Numéro C12 sans préfixe (« C12R 01/2026 » → « 01/2026 »), ex-formatC12DisplayNumber.</summary>
    public static string C12DisplayNumber(string? value)
    {
        var number = (value ?? "").Trim();
        return number.Length == 0 ? "" : C12Prefix().Replace(number, "").Trim();
    }

    [GeneratedRegex(@"^C\s*12[RC]?(?![A-Z0-9])[\s\-–—/:]*", RegexOptions.IgnoreCase)]
    private static partial Regex C12Prefix();

    public static string DefineArabicRank(string? value)
    {
        var rank = (value ?? "").Trim();
        if (rank.Length == 0) return "";
        return rank.StartsWith("ال") ? rank : $"ال{rank}";
    }

    public static string C12BeneficiaryIdentity(string? rank, string? fullName) =>
        string.Join(' ', new[] { DefineArabicRank(rank), (fullName ?? "").Trim() }.Where(s => s.Length > 0));

    [GeneratedRegex(@"^C12[RC](?=[\s-])", RegexOptions.IgnoreCase)]
    private static partial Regex C12Variant();
}
