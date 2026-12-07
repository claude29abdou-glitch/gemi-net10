using System.Globalization;

namespace GEMI.SharedUI.Formatting;

/// <summary>Tri des tableaux (ex-lib/sort-rows.js) : vides en dernier, nombres numériquement, texte naturel.</summary>
public static class SortRows
{
    private static readonly CompareInfo Arabic = CultureInfo.GetCultureInfo("ar").CompareInfo;

    public static int Compare(object? left, object? right)
    {
        var l = Convert.ToString(left, CultureInfo.InvariantCulture);
        var r = Convert.ToString(right, CultureInfo.InvariantCulture);
        if (l == r) return 0;
        if (string.IsNullOrEmpty(l)) return 1;
        if (string.IsNullOrEmpty(r)) return -1;
        if (double.TryParse(l, NumberStyles.Float, CultureInfo.InvariantCulture, out var ln)
            && double.TryParse(r, NumberStyles.Float, CultureInfo.InvariantCulture, out var rn))
        {
            return ln.CompareTo(rn);
        }
        return Arabic.Compare(l, r, CompareOptions.IgnoreCase | CompareOptions.IgnoreNonSpace | CompareOptions.NumericOrdering);
    }

    public static IEnumerable<T> Sort<T>(IEnumerable<T> rows, string? sortBy, string direction, IReadOnlyDictionary<string, Func<T, object?>> getters)
    {
        if (sortBy is null || !getters.TryGetValue(sortBy, out var getter)) return rows;
        var multiplier = direction == "desc" ? -1 : 1;
        var list = rows.ToList();
        list.Sort((a, b) => multiplier * Compare(getter(a), getter(b)));
        return list;
    }
}
