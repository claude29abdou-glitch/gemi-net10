using System.Text.RegularExpressions;
using Microsoft.Data.Sqlite;

namespace GEMI.Modules.Identite.Core.MigrationSqlServer;

/// <summary>Colonne d'une table SQLite et son équivalent SQL Server.</summary>
public sealed record WorkingColumn(string Name, string SqliteType, WorkingType Type, bool NotNull, string? SqliteDefault, int Pk, bool Identity);

/// <summary>Famille de type côté SQL Server : le contenu reste celui de SQLite (dates en texte, booléens en entiers).</summary>
public enum WorkingType { Text, Integer, Real, Blob }

public sealed record WorkingForeignKey(string Name, string Table, string[] Columns, string RefTable, string[] RefColumns, string OnDelete);

public sealed record WorkingIndex(string Name, string Table, string[] Columns, bool Unique);

public sealed record WorkingTable(string Name, IReadOnlyList<WorkingColumn> Columns, string[] PrimaryKey, IReadOnlyList<string> Checks)
{
    public bool HasIdentity => Columns.Any(c => c.Identity);
}

/// <summary>
/// Schéma SQL Server « de travail » : la copie fidèle de la base SQLite en cours (lue par PRAGMA, donc toujours à jour),
/// pour que GEMI puisse ensuite tourner sur SQL Server sans changer ses données. Contrairement au script téléchargeable
/// (SqlServerScriptGenerator, pensé pour un serveur de consultation), les types suivent l'affinité SQLite :
/// TEXT → NVARCHAR, INTEGER → BIGINT, REAL → FLOAT, DATETIME → NVARCHAR (les dates restent les textes écrits par GEMI).
/// Pas de colonnes de synchronisation.
/// </summary>
public sealed class SqlServerWorkingSchema
{
    /// <summary>Taille des textes indexés : 450 caractères est la limite d'une clé d'index SQL Server (900 octets).</summary>
    public const int KeyTextLength = 450;

    /// <summary>Classement de la base (noms de tables et de colonnes insensibles à la casse, comme dans SQLite).</summary>
    public const string Collation = "Latin1_General_100_CI_AS_SC";

    /// <summary>
    /// Classement des colonnes de texte : binaire, comme SQLite (« = » sensible à la casse, tri par code de caractère,
    /// donc « 2026-01-01 10:00 » &lt; « 2026-01-01T09:00 » exactement comme dans gemi.db).
    /// </summary>
    public const string TextCollation = "Latin1_General_100_BIN2";

    /// <summary>
    /// Tables dont le code trie par rowid (ordre d'insertion, ex. événements d'un dossier de maintenance à la même heure) :
    /// SQL Server n'a pas de rowid, la colonne est donc créée (IDENTITY) et reçoit les valeurs de SQLite.
    /// </summary>
    public static readonly IReadOnlySet<string> RowidTables = new HashSet<string>(StringComparer.Ordinal) { "maintenance_case_events" };

    public IReadOnlyList<WorkingTable> Tables { get; }
    public IReadOnlyList<WorkingIndex> Indexes { get; }
    public IReadOnlyList<WorkingForeignKey> ForeignKeys { get; }

    private SqlServerWorkingSchema(IReadOnlyList<WorkingTable> tables, IReadOnlyList<WorkingIndex> indexes, IReadOnlyList<WorkingForeignKey> foreignKeys)
    {
        Tables = tables;
        Indexes = indexes;
        ForeignKeys = foreignKeys;
    }

    public static string Bracket(string name) => "[" + name.Replace("]", "]]") + "]";

    /// <summary>Lit le schéma de la base SQLite ouverte.</summary>
    public static SqlServerWorkingSchema Read(SqliteConnection db)
    {
        var tableSql = Rows(db, "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
            .ToDictionary(r => (string)r[0]!, r => (string?)r[1] ?? "");

        var indexes = new List<WorkingIndex>();
        var foreignKeys = new List<WorkingForeignKey>();
        var rawTables = new List<(string Name, List<(string Name, string Type, bool NotNull, string? Default, int Pk)> Cols, List<string> Checks, bool Autoincrement)>();

        foreach (var (table, sql) in tableSql)
        {
            var cols = Rows(db, $"PRAGMA table_info({Quote(table)})")
                .Select(r => ((string)r[1]!, (string?)r[2] ?? "", Convert.ToInt64(r[3]) == 1, (string?)r[4], (int)Convert.ToInt64(r[5])))
                .ToList();
            var checks = Regex.Matches(sql, @"CHECK\s*\(((?:[^()]|\((?<d>)|\)(?<-d>))*)\)", RegexOptions.IgnoreCase)
                .Select(m => m.Groups[1].Value.Trim()).ToList();
            rawTables.Add((table, cols, checks, Regex.IsMatch(sql, @"\bAUTOINCREMENT\b", RegexOptions.IgnoreCase)));

            foreach (var index in Rows(db, $"PRAGMA index_list({Quote(table)})"))
            {
                var name = (string)index[1]!;
                var unique = Convert.ToInt64(index[2]) == 1;
                var origin = (string)index[3]!;
                var partial = Convert.ToInt64(index[4]) == 1;
                if (origin == "pk") continue;
                if (partial) throw new NotSupportedException($"Index partiel non pris en charge : {name}");
                var columns = Rows(db, $"PRAGMA index_info({Quote(name)})").OrderBy(r => Convert.ToInt64(r[0])).Select(r => (string)r[2]!).ToArray();
                // Les contraintes UNIQUE implicites (sqlite_autoindex_…) reçoivent un nom stable.
                var sqlServerName = origin == "c" ? name : $"UQ_{table}_{string.Join("_", columns)}";
                indexes.Add(new WorkingIndex(sqlServerName, table, columns, unique));
            }

            foreach (var group in Rows(db, $"PRAGMA foreign_key_list({Quote(table)})").GroupBy(r => Convert.ToInt64(r[0])))
            {
                var parts = group.OrderBy(r => Convert.ToInt64(r[1])).ToList();
                var from = parts.Select(r => (string)r[3]!).ToArray();
                var refTable = (string)parts[0][2]!;
                var to = parts.Select(r => (string?)r[4]).ToArray();
                foreignKeys.Add(new WorkingForeignKey($"FK_{table}_{string.Join("_", from)}", table, from, refTable,
                    to.Any(t => t is null) ? [] : to!, ((string)parts[0][6]!).ToUpperInvariant()));
            }
        }

        // Clé étrangère sans colonne cible : SQLite vise alors la clé primaire de la table référencée.
        var primaryKeys = rawTables.ToDictionary(t => t.Name, t => t.Cols.Where(c => c.Pk > 0).OrderBy(c => c.Pk).Select(c => c.Name).ToArray());
        foreignKeys = foreignKeys.Select(f => f.RefColumns.Length > 0 ? f : f with { RefColumns = primaryKeys[f.RefTable] }).ToList();

        var keyed = new HashSet<(string, string)>();
        foreach (var t in rawTables) foreach (var c in t.Cols.Where(c => c.Pk > 0)) keyed.Add((t.Name, c.Name));
        foreach (var i in indexes) foreach (var c in i.Columns) keyed.Add((i.Table, c));
        foreach (var f in foreignKeys)
        {
            foreach (var c in f.Columns) keyed.Add((f.Table, c));
            foreach (var c in f.RefColumns) keyed.Add((f.RefTable, c));
        }

        var tables = rawTables.Select(t =>
        {
            var pk = primaryKeys[t.Name];
            var columns = t.Cols.Select(c =>
            {
                var type = Affinity(c.Type);
                // INTEGER PRIMARY KEY AUTOINCREMENT : numéro attribué par la base, comme IDENTITY.
                var identity = t.Autoincrement && pk.Length == 1 && pk[0] == c.Name && type == WorkingType.Integer;
                return new WorkingColumn(c.Name, c.Type, type, c.NotNull || c.Pk > 0, c.Default, c.Pk, identity);
            }).ToList();
            if (RowidTables.Contains(t.Name) && !columns.Any(c => c.Identity))
            {
                columns.Add(new WorkingColumn("rowid", "INTEGER", WorkingType.Integer, true, null, 0, Identity: true));
            }
            return new WorkingTable(t.Name, columns, pk, t.Checks);
        }).ToList();

        return new SqlServerWorkingSchema(OrderByDependencies(tables, foreignKeys), indexes, foreignKeys) { _keyed = keyed };
    }

    private HashSet<(string, string)> _keyed = [];

    /// <summary>Affinité de type SQLite (règles de la documentation SQLite, § 3.1).</summary>
    public static WorkingType Affinity(string declared)
    {
        var type = declared.ToUpperInvariant();
        if (type.Contains("INT")) return WorkingType.Integer;
        if (type.Contains("CHAR") || type.Contains("CLOB") || type.Contains("TEXT")) return WorkingType.Text;
        if (type.Length == 0 || type.Contains("BLOB")) return type.Length == 0 ? WorkingType.Text : WorkingType.Blob;
        if (type.Contains("REAL") || type.Contains("FLOA") || type.Contains("DOUB")) return WorkingType.Real;
        // NUMERIC, DATETIME, BOOLEAN… : GEMI y range des textes (dates) ou des entiers ; le texte les garde tels quels.
        return WorkingType.Text;
    }

    /// <summary>Texte limité à <see cref="KeyTextLength"/> caractères (clé primaire, index ou clé étrangère).</summary>
    public bool IsKeyText(string table, WorkingColumn column) => column.Type == WorkingType.Text && _keyed.Contains((table, column.Name));

    public string SqlType(string table, WorkingColumn column) => column.Type switch
    {
        WorkingType.Integer => "BIGINT",
        WorkingType.Real => "FLOAT",
        WorkingType.Blob => "VARBINARY(MAX)",
        _ => IsKeyText(table, column) ? $"NVARCHAR({KeyTextLength})" : "NVARCHAR(MAX)",
    };

    /// <summary>Valeur par défaut SQLite traduite en T-SQL (CURRENT_TIMESTAMP garde le format texte de SQLite, en UTC).</summary>
    public static string? DefaultExpression(string? sqliteDefault)
    {
        if (sqliteDefault is null) return null;
        var value = sqliteDefault.Trim();
        while (value.StartsWith('(') && value.EndsWith(')')) value = value[1..^1].Trim();
        return value.ToUpperInvariant() switch
        {
            "CURRENT_TIMESTAMP" => "CONVERT(NVARCHAR(19), SYSUTCDATETIME(), 120)",
            "CURRENT_DATE" => "CONVERT(NVARCHAR(10), SYSUTCDATETIME(), 23)",
            "CURRENT_TIME" => "CONVERT(NVARCHAR(8), SYSUTCDATETIME(), 108)",
            "NULL" => "NULL",
            _ when value.StartsWith('\'') => "N" + value,
            _ when Regex.IsMatch(value, @"^[+-]?\d+(\.\d+)?$") => value,
            _ => throw new NotSupportedException($"Valeur par défaut non prise en charge : {sqliteDefault}"),
        };
    }

    /// <summary>CREATE TABLE sans clés étrangères (ajoutées après la copie des données).</summary>
    public string CreateTableSql(WorkingTable table)
    {
        var defs = table.Columns.Select(c =>
        {
            var parts = new List<string> { Bracket(c.Name), SqlType(table.Name, c) };
            if (c.Type == WorkingType.Text) parts.Add($"COLLATE {TextCollation}");
            if (c.Identity) parts.Add("IDENTITY(1,1)");
            parts.Add(c.NotNull ? "NOT NULL" : "NULL");
            var def = DefaultExpression(c.SqliteDefault);
            if (def is not null && !c.Identity) parts.Add($"CONSTRAINT {Bracket($"DF_{table.Name}_{c.Name}")} DEFAULT {def}");
            return "    " + string.Join(" ", parts);
        }).ToList();
        if (table.PrimaryKey.Length > 0)
        {
            defs.Add($"    CONSTRAINT {Bracket($"PK_{table.Name}")} PRIMARY KEY ({string.Join(", ", table.PrimaryKey.Select(Bracket))})");
        }
        for (var i = 0; i < table.Checks.Count; i++)
        {
            defs.Add($"    CONSTRAINT {Bracket($"CK_{table.Name}_{i + 1}")} CHECK ({table.Checks[i]})");
        }
        return $"CREATE TABLE [dbo].{Bracket(table.Name)} (\n{string.Join(",\n", defs)}\n);";
    }

    public static string CreateIndexSql(WorkingIndex index) =>
        $"CREATE {(index.Unique ? "UNIQUE " : "")}NONCLUSTERED INDEX {Bracket(index.Name)} ON [dbo].{Bracket(index.Table)} ({string.Join(", ", index.Columns.Select(Bracket))});";

    public static string CreateForeignKeySql(WorkingForeignKey fk, bool withAction)
    {
        var sql = $"ALTER TABLE [dbo].{Bracket(fk.Table)} WITH CHECK ADD CONSTRAINT {Bracket(fk.Name)} FOREIGN KEY ({string.Join(", ", fk.Columns.Select(Bracket))}) " +
                  $"REFERENCES [dbo].{Bracket(fk.RefTable)} ({string.Join(", ", fk.RefColumns.Select(Bracket))})";
        return withAction && fk.OnDelete is "CASCADE" or "SET NULL" or "SET DEFAULT" ? $"{sql} ON DELETE {fk.OnDelete};" : sql + ";";
    }

    /// <summary>
    /// Actions ON DELETE refusées par SQL Server, reproduites par un déclencheur INSTEAD OF DELETE sur la table parente :
    /// les lignes filles sont d'abord mises à NULL ou supprimées, puis la ligne parente est supprimée, comme dans SQLite.
    /// </summary>
    public static IEnumerable<string> DeleteActionTriggers(IEnumerable<WorkingForeignKey> refused)
    {
        foreach (var parent in refused.GroupBy(f => f.RefTable))
        {
            var key = parent.First().RefColumns;
            if (key.Length != 1 || parent.Any(f => f.Columns.Length != 1 || !f.RefColumns.SequenceEqual(key)))
            {
                throw new NotSupportedException($"Action ON DELETE sur une clé composée non prise en charge : {parent.Key}");
            }
            var pk = Bracket(key[0]);
            var body = new List<string>();
            // Les mises à NULL d'abord (une ligne fille d'une table auto-référencée peut aussi être supprimée ensuite).
            foreach (var fk in parent.OrderBy(f => f.OnDelete == "CASCADE" ? 1 : 0).ThenBy(f => f.Table, StringComparer.Ordinal))
            {
                var column = Bracket(fk.Columns[0]);
                body.Add(fk.OnDelete switch
                {
                    "CASCADE" => $"    DELETE FROM [dbo].{Bracket(fk.Table)} WHERE {column} IN (SELECT {pk} FROM deleted);",
                    "SET NULL" => $"    UPDATE [dbo].{Bracket(fk.Table)} SET {column} = NULL WHERE {column} IN (SELECT {pk} FROM deleted);",
                    _ => throw new NotSupportedException($"ON DELETE {fk.OnDelete} non pris en charge ({fk.Table})."),
                });
            }
            yield return $"""
                CREATE TRIGGER [dbo].{Bracket($"TR_gemi_{parent.Key}_on_delete")} ON [dbo].{Bracket(parent.Key)} INSTEAD OF DELETE AS
                BEGIN
                    SET NOCOUNT ON;
                {string.Join(Environment.NewLine, body)}
                    DELETE FROM [dbo].{Bracket(parent.Key)} WHERE {pk} IN (SELECT {pk} FROM deleted);
                END
                """;
        }
    }

    /// <summary>Tables parentes d'abord (ordre de copie), puis ordre alphabétique.</summary>
    private static List<WorkingTable> OrderByDependencies(List<WorkingTable> tables, List<WorkingForeignKey> foreignKeys)
    {
        var remaining = tables.OrderBy(t => t.Name, StringComparer.Ordinal).ToList();
        var done = new HashSet<string>();
        var ordered = new List<WorkingTable>();
        while (remaining.Count > 0)
        {
            var next = remaining.FirstOrDefault(t => foreignKeys
                .Where(f => f.Table == t.Name && f.RefTable != t.Name)
                .All(f => done.Contains(f.RefTable))) ?? remaining[0];
            ordered.Add(next);
            done.Add(next.Name);
            remaining.Remove(next);
        }
        return ordered;
    }

    private static string Quote(string name) => "\"" + name.Replace("\"", "\"\"") + "\"";

    private static List<object?[]> Rows(SqliteConnection db, string sql)
    {
        using var command = db.CreateCommand();
        command.CommandText = sql;
        using var reader = command.ExecuteReader();
        var rows = new List<object?[]>();
        while (reader.Read())
        {
            var row = new object?[reader.FieldCount];
            for (var i = 0; i < row.Length; i++) row[i] = reader.IsDBNull(i) ? null : reader.GetValue(i);
            rows.Add(row);
        }
        return rows;
    }
}
