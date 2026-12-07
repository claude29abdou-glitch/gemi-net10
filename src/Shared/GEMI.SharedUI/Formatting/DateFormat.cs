using System.Globalization;
using System.Text.RegularExpressions;

namespace GEMI.SharedUI.Formatting;

/// <summary>Toutes les dates s'affichent « jj-mm-aaaa » (ex-lib/date-format.js).</summary>
public static partial class DateFormat
{
    private readonly record struct Parts(int Day, int Month, int Year, int Hours, int Minutes, bool HasTime);

    private static Parts? ToParts(object? value)
    {
        switch (value)
        {
            case null:
                return null;
            case DateTime dt:
                return new Parts(dt.Day, dt.Month, dt.Year, dt.Hour, dt.Minute, true);
            case DateTimeOffset dto:
                var local = dto.ToLocalTime();
                return new Parts(local.Day, local.Month, local.Year, local.Hour, local.Minute, true);
        }

        var text = Convert.ToString(value, CultureInfo.InvariantCulture)?.Trim() ?? "";
        if (text.Length == 0) return null;
        if (ZonedIso().IsMatch(text) && DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.None, out var zoned))
        {
            return ToParts(zoned);
        }
        var iso = PlainIso().Match(text);
        if (iso.Success)
        {
            return new Parts(int.Parse(iso.Groups[3].Value), int.Parse(iso.Groups[2].Value), int.Parse(iso.Groups[1].Value),
                iso.Groups[4].Success ? int.Parse(iso.Groups[4].Value) : 0,
                iso.Groups[5].Success ? int.Parse(iso.Groups[5].Value) : 0,
                iso.Groups[4].Success);
        }
        var dmy = Dmy().Match(text);
        if (dmy.Success)
        {
            return new Parts(int.Parse(dmy.Groups[1].Value), int.Parse(dmy.Groups[2].Value), int.Parse(dmy.Groups[3].Value), 0, 0, false);
        }
        return DateTime.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed) ? ToParts(parsed) : null;
    }

    public static string Date(object? value, string fallback = "")
    {
        if (value is null || (value is string s && s.Length == 0)) return fallback;
        var p = ToParts(value);
        return p is { } d ? $"{d.Day:00}-{d.Month:00}-{d.Year}" : Convert.ToString(value, CultureInfo.InvariantCulture) ?? fallback;
    }

    public static string DateTimeText(object? value, string fallback = "")
    {
        if (value is null || (value is string s && s.Length == 0)) return fallback;
        var p = ToParts(value);
        if (p is not { } d) return Convert.ToString(value, CultureInfo.InvariantCulture) ?? fallback;
        var date = $"{d.Day:00}-{d.Month:00}-{d.Year}";
        return d.HasTime ? $"{date} {d.Hours:00}:{d.Minutes:00}" : date;
    }

    [GeneratedRegex(@"^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$", RegexOptions.IgnoreCase)]
    private static partial Regex ZonedIso();

    [GeneratedRegex(@"^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{2}))?")]
    private static partial Regex PlainIso();

    [GeneratedRegex(@"^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$")]
    private static partial Regex Dmy();
}
