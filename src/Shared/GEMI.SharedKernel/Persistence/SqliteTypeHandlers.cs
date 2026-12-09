using System.Data;
using System.Globalization;
using Dapper;

namespace GEMI.SharedKernel.Persistence;

/// <summary>
/// SQLite ne stocke que des entiers, réels, textes et blobs : ces convertisseurs Dapper ramènent ses valeurs
/// vers les types des modèles C# (bool, int, decimal, DateTime...), y compris pour les records positionnels.
/// </summary>
internal static class SqliteTypeHandlers
{
    private static int _registered;

    private static readonly string[] DateFormats =
    [
        "yyyy-MM-dd HH:mm:ss", "yyyy-MM-dd HH:mm:ss.FFFFFFF", "yyyy-MM-ddTHH:mm:ss.FFFFFFFK", "yyyy-MM-ddTHH:mm:ssK",
        "yyyy-MM-ddTHH:mm:ss.FFFFFFF", "yyyy-MM-ddTHH:mm", "yyyy-MM-dd HH:mm", "yyyy-MM-dd", "dd-MM-yyyy", "dd/MM/yyyy",
    ];

    public static void Register()
    {
        if (Interlocked.Exchange(ref _registered, 1) == 1) return;

        // Sans cela Dapper envoie les dates par sa table de types et ne passe jamais par SetValue ci-dessous
        // (SQL Server recevrait un datetime et l'écrirait « Nov 18 2026 12:00AM » dans une colonne texte).
        foreach (var dateType in new[] { typeof(DateTime), typeof(DateTime?), typeof(DateTimeOffset), typeof(DateTimeOffset?) })
        {
            SqlMapper.RemoveTypeMap(dateType);
        }
        SqlMapper.AddTypeHandler(new Handler<bool>(ToBool));
        SqlMapper.AddTypeHandler(new Handler<byte>(v => (byte)ToLong(v)));
        SqlMapper.AddTypeHandler(new Handler<short>(v => (short)ToLong(v)));
        SqlMapper.AddTypeHandler(new Handler<int>(v => (int)ToLong(v)));
        SqlMapper.AddTypeHandler(new Handler<long>(ToLong));
        SqlMapper.AddTypeHandler(new Handler<double>(v => (double)ToDecimal(v)));
        SqlMapper.AddTypeHandler(new Handler<float>(v => (float)ToDecimal(v)));
        SqlMapper.AddTypeHandler(new Handler<decimal>(ToDecimal));
        SqlMapper.AddTypeHandler(new Handler<string>(v => v as string ?? Convert.ToString(v, CultureInfo.InvariantCulture) ?? ""));
        SqlMapper.AddTypeHandler(new Handler<DateTime>(ToDateTime));
        SqlMapper.AddTypeHandler(new Handler<DateTimeOffset>(v => v is DateTimeOffset o ? o : new DateTimeOffset(DateTime.SpecifyKind(ToDateTime(v), DateTimeKind.Utc))));
        SqlMapper.AddTypeHandler(new Handler<DateOnly>(v => DateOnly.FromDateTime(ToDateTime(v))));
        SqlMapper.AddTypeHandler(new Handler<Guid>(v => v is Guid g ? g : Guid.Parse(Convert.ToString(v, CultureInfo.InvariantCulture)!)));
    }

    private static bool ToBool(object value) => value switch
    {
        bool b => b,
        long l => l != 0,
        int i => i != 0,
        double d => d != 0,
        decimal m => m != 0,
        string s => s.Trim() is "1" or "true" or "True" or "TRUE",
        _ => Convert.ToBoolean(value, CultureInfo.InvariantCulture),
    };

    private static long ToLong(object value) => value switch
    {
        long l => l,
        int i => i,
        bool b => b ? 1 : 0,
        double d => (long)Math.Round(d),
        decimal m => (long)Math.Round(m),
        string s when string.IsNullOrWhiteSpace(s) => 0,
        string s => (long)decimal.Parse(s, NumberStyles.Any, CultureInfo.InvariantCulture),
        _ => Convert.ToInt64(value, CultureInfo.InvariantCulture),
    };

    private static decimal ToDecimal(object value) => value switch
    {
        decimal m => m,
        long l => l,
        int i => i,
        double d => (decimal)d,
        bool b => b ? 1 : 0,
        string s when string.IsNullOrWhiteSpace(s) => 0,
        string s => decimal.Parse(s, NumberStyles.Any, CultureInfo.InvariantCulture),
        _ => Convert.ToDecimal(value, CultureInfo.InvariantCulture),
    };

    private static DateTime ToDateTime(object value)
    {
        switch (value)
        {
            case DateTime dt:
                return dt;
            case long ms:
                return DateTimeOffset.FromUnixTimeMilliseconds(ms).UtcDateTime;
            case double julian:
                return DateTime.FromOADate(julian - 2415018.5);
            case string s when string.IsNullOrWhiteSpace(s):
                return default;
            case string s:
                var text = s.Trim();
                if (DateTime.TryParseExact(text, DateFormats, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var exact)) return exact;
                return DateTime.Parse(text, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind);
            default:
                return Convert.ToDateTime(value, CultureInfo.InvariantCulture);
        }
    }

    private sealed class Handler<T>(Func<object, T> parse) : SqlMapper.TypeHandler<T>
    {
        public override T Parse(object value) => parse(value);

        public override void SetValue(IDbDataParameter parameter, T? value) => parameter.Value = value switch
        {
            null => DBNull.Value,
            // Sur SQL Server, les dates sont rangées en texte comme dans SQLite : même format que Microsoft.Data.Sqlite.
            DateTime dt when parameter is Microsoft.Data.SqlClient.SqlParameter => dt.ToString(@"yyyy\-MM\-dd HH\:mm\:ss.FFFFFFF", CultureInfo.InvariantCulture),
            DateTimeOffset dto when parameter is Microsoft.Data.SqlClient.SqlParameter => dto.ToString(@"yyyy\-MM\-dd HH\:mm\:ss.FFFFFFFzzz", CultureInfo.InvariantCulture),
            DateOnly d when parameter is Microsoft.Data.SqlClient.SqlParameter => d.ToString(@"yyyy\-MM\-dd", CultureInfo.InvariantCulture),
            _ => value,
        };
    }
}
