using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace GEMI.Modules.Consommables.Core.Features.Stock;

/// <summary>Codes des articles consommables « PREFIXE-0001 » (ex-lib/consumable-code.js).</summary>
public static partial class ConsumableCode
{
    private const string DefaultPrefix = "CONS";

    /// <summary>normalizePrefix : code de catégorie sans accents, en majuscules, séparateurs → « - ».</summary>
    public static string NormalizePrefix(string? categoryCode)
    {
        var decomposed = (categoryCode ?? "").Normalize(NormalizationForm.FormKD);
        var withoutMarks = new string(decomposed.Where(ch => CharUnicodeInfo.GetUnicodeCategory(ch) != UnicodeCategory.NonSpacingMark).ToArray());
        var normalized = NonAlphanumeric().Replace(withoutMarks.ToUpperInvariant(), "-").Trim('-');
        return normalized.Length > 0 ? normalized : DefaultPrefix;
    }

    /// <summary>suggestNextConsumableCode : numéro suivant du préfixe, jamais un code déjà utilisé.</summary>
    public static string SuggestNext(string? categoryCode, IEnumerable<string?> existingCodes)
    {
        var prefix = NormalizePrefix(categoryCode);
        var codes = existingCodes.Select(c => c ?? "").ToList();
        var used = codes.Select(c => c.ToUpperInvariant()).ToHashSet();
        var expression = new Regex($"^{Regex.Escape(prefix)}-(\\d+)$", RegexOptions.IgnoreCase);
        var sequence = 0;
        foreach (var code in codes)
        {
            var match = expression.Match(code);
            if (match.Success && int.TryParse(match.Groups[1].Value, out var n)) sequence = Math.Max(sequence, n);
        }
        string candidate;
        do
        {
            sequence += 1;
            candidate = $"{prefix}-{sequence.ToString().PadLeft(4, '0')}";
        } while (used.Contains(candidate));
        return candidate;
    }

    [GeneratedRegex("[^A-Z0-9]+")]
    private static partial Regex NonAlphanumeric();
}
