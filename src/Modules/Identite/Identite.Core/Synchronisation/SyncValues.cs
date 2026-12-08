using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace GEMI.Modules.Identite.Core.Synchronisation;

/// <summary>
/// Valeurs échangées par la synchronisation (ex-normalizeValue, pkKey, rowHash, toMillis de lib/sync/engine.js).
/// Tout passe en texte (ou NULL), écrit exactement comme Node.js l'écrivait : les clés et empreintes déjà
/// enregistrées par la version Next.js (sync_state, sync_row_times) restent valables.
/// </summary>
public static class SyncValues
{
    /// <summary>normalizeValue : NULL, texte, nombre au format JavaScript, BLOB en « base64:… ».</summary>
    public static string? Normalize(object? value) => value switch
    {
        null or DBNull => null,
        string text => text,
        byte[] bytes => "base64:" + Convert.ToBase64String(bytes),
        bool flag => flag ? "1" : "0",
        long or int or short or byte or sbyte or ushort or uint or ulong => Convert.ToString(value, CultureInfo.InvariantCulture),
        double number => JsNumber(number),
        float number => JsNumber(number),
        decimal number => JsNumber((double)number),
        DateTime date => FormatDate(date),
        DateTimeOffset date => FormatDate(date.UtcDateTime),
        Guid guid => guid.ToString(),
        _ => Convert.ToString(value, CultureInfo.InvariantCulture),
    };

    /// <summary>Date venue d'une colonne typée de SQL Server, au format de CURRENT_TIMESTAMP de SQLite.</summary>
    private static string FormatDate(DateTime date) =>
        date.ToString(date.Millisecond == 0 ? "yyyy-MM-dd HH:mm:ss" : "yyyy-MM-dd HH:mm:ss.fff", CultureInfo.InvariantCulture);

    /// <summary>pkKey : JSON.stringify(valeurs de la clé primaire).</summary>
    public static string Key(IEnumerable<string?> values) => JsonArray(values);

    /// <summary>rowHash : SHA-1 hexadécimal de JSON.stringify(valeurs de la ligne).</summary>
    public static string Hash(IEnumerable<string?> values) =>
        Convert.ToHexStringLower(SHA1.HashData(Encoding.UTF8.GetBytes(JsonArray(values))));

    /// <summary>Lecture d'une clé (JSON.parse d'un tableau de textes ou de null).</summary>
    public static string?[] ParseKey(string key)
    {
        using var document = System.Text.Json.JsonDocument.Parse(key);
        return document.RootElement.EnumerateArray()
            .Select(e => e.ValueKind == System.Text.Json.JsonValueKind.Null ? null : e.ValueKind == System.Text.Json.JsonValueKind.String ? e.GetString() : e.GetRawText())
            .ToArray();
    }

    /// <summary>toMillis : date ISO ou « AAAA-MM-JJ HH:MM:SS » (UTC si aucun fuseau), 0 si illisible.</summary>
    public static long ToMillis(object? value)
    {
        switch (value)
        {
            case null or DBNull: return 0;
            case DateTime date: return new DateTimeOffset(DateTime.SpecifyKind(date, DateTimeKind.Utc)).ToUnixTimeMilliseconds();
            case DateTimeOffset offset: return offset.ToUnixTimeMilliseconds();
        }
        var text = Convert.ToString(value, CultureInfo.InvariantCulture)?.Trim() ?? "";
        if (text.Length == 0) return 0;
        var iso = text.Contains('T') ? text : ReplaceFirst(text, ' ', 'T');
        if (!HasZone(iso)) iso += "Z";
        return DateTimeOffset.TryParse(iso, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var parsed)
            ? parsed.ToUnixTimeMilliseconds()
            : 0;
    }

    /// <summary>new Date(ms).toISOString().</summary>
    public static string IsoString(long millis) =>
        DateTimeOffset.FromUnixTimeMilliseconds(millis).UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);

    private static bool HasZone(string iso)
    {
        if (iso.EndsWith('z') || iso.EndsWith('Z')) return true;
        // [+-]HH:MM ou [+-]HHMM en fin de texte (après l'heure).
        var tail = iso.Length >= 6 ? iso[^6..] : "";
        if (tail.Length == 6 && (tail[0] == '+' || tail[0] == '-') && char.IsDigit(tail[1]) && char.IsDigit(tail[2]) && tail[3] == ':' && char.IsDigit(tail[4]) && char.IsDigit(tail[5])) return true;
        var shortTail = iso.Length >= 5 ? iso[^5..] : "";
        return shortTail.Length == 5 && (shortTail[0] == '+' || shortTail[0] == '-') && shortTail[1..].All(char.IsDigit) && iso.Contains('T');
    }

    private static string ReplaceFirst(string text, char from, char to)
    {
        var index = text.IndexOf(from);
        return index < 0 ? text : string.Concat(text.AsSpan(0, index), to.ToString(), text.AsSpan(index + 1));
    }

    /// <summary>JSON.stringify d'un tableau de textes ou de null (échappements identiques à JavaScript).</summary>
    public static string JsonArray(IEnumerable<string?> values)
    {
        var builder = new StringBuilder("[");
        var first = true;
        foreach (var value in values)
        {
            if (!first) builder.Append(',');
            first = false;
            if (value is null) { builder.Append("null"); continue; }
            builder.Append('"');
            for (var i = 0; i < value.Length; i++)
            {
                var c = value[i];
                switch (c)
                {
                    case '"': builder.Append("\\\""); break;
                    case '\\': builder.Append("\\\\"); break;
                    case '\b': builder.Append("\\b"); break;
                    case '\f': builder.Append("\\f"); break;
                    case '\n': builder.Append("\\n"); break;
                    case '\r': builder.Append("\\r"); break;
                    case '\t': builder.Append("\\t"); break;
                    default:
                        if (c < 0x20) builder.Append("\\u").Append(((int)c).ToString("x4"));
                        else if (char.IsHighSurrogate(c) && i + 1 < value.Length && char.IsLowSurrogate(value[i + 1])) builder.Append(c).Append(value[++i]);
                        else if (char.IsSurrogate(c)) builder.Append("\\u").Append(((int)c).ToString("x4"));
                        else builder.Append(c);
                        break;
                }
            }
            builder.Append('"');
        }
        return builder.Append(']').ToString();
    }

    /// <summary>String(nombre) de JavaScript (Number.prototype.toString).</summary>
    public static string JsNumber(double value)
    {
        if (double.IsNaN(value)) return "NaN";
        if (double.IsPositiveInfinity(value)) return "Infinity";
        if (double.IsNegativeInfinity(value)) return "-Infinity";
        if (value == 0) return "0";
        var sign = value < 0 ? "-" : "";
        var s = Math.Abs(value).ToString("R", CultureInfo.InvariantCulture);
        var exponent = 0;
        var e = s.IndexOfAny(['E', 'e']);
        if (e >= 0) { exponent = int.Parse(s[(e + 1)..], CultureInfo.InvariantCulture); s = s[..e]; }
        var point = s.IndexOf('.');
        var integer = point < 0 ? s : s[..point];
        var fraction = point < 0 ? "" : s[(point + 1)..];
        var digits = integer + fraction;
        var n = integer.Length + exponent; // valeur = 0,digits × 10^n
        var lead = 0;
        while (lead < digits.Length - 1 && digits[lead] == '0') { lead++; n--; }
        digits = digits[lead..].TrimEnd('0');
        if (digits.Length == 0) return "0";
        var k = digits.Length;
        string body;
        if (k <= n && n <= 21) body = digits + new string('0', n - k);
        else if (0 < n && n <= 21) body = digits[..n] + "." + digits[n..];
        else if (-6 < n && n <= 0) body = "0." + new string('0', -n) + digits;
        else
        {
            var exp = n - 1;
            var expText = (exp >= 0 ? "+" : "-") + Math.Abs(exp).ToString(CultureInfo.InvariantCulture);
            body = k == 1 ? digits + "e" + expText : digits[0] + "." + digits[1..] + "e" + expText;
        }
        return sign + body;
    }
}
