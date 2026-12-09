using System.Collections.Concurrent;
using System.Text;

namespace GEMI.SharedKernel.Persistence.SqlServer;

/// <summary>
/// Traduit le SQL écrit pour SQLite (celui de tout le code Dapper de GEMI) en T-SQL, quand GEMI travaille sur la base
/// SQL Server issue de la migration (schéma <c>SqlServerWorkingSchema</c> : mêmes tables, mêmes colonnes, mêmes valeurs).
/// Chaque requête est découpée en jetons (les textes, identifiants entre guillemets et commentaires ne sont jamais
/// touchés), groupée par parenthèses, puis réécrite : LIMIT/OFFSET, ||, fonctions, INSERT OR IGNORE, ON CONFLICT,
/// littéraux Unicode, LIKE insensible à la casse comme dans SQLite… Le résultat est mis en cache par texte de requête.
/// Une construction inconnue lève <see cref="NotSupportedException"/> plutôt que de produire un SQL faux.
/// </summary>
public static class SqliteToSqlServer
{
    /// <summary>Classement des comparaisons LIKE : SQLite ignore la casse des lettres ASCII dans LIKE.</summary>
    public const string LikeCollation = "Latin1_General_100_CI_AS_SC";

    private static readonly ConcurrentDictionary<string, string> Cache = new(StringComparer.Ordinal);

    /// <summary>Mots réservés de T-SQL employés comme noms de colonnes dans le schéma GEMI.</summary>
    private static readonly HashSet<string> ReservedIdentifiers = new(StringComparer.OrdinalIgnoreCase) { "key", "file", "public", "user", "plan", "rule" };

    public static string Translate(string sql) => Cache.GetOrAdd(sql, static s => new Translator(s).Run());

    internal enum Kind { Word, Quoted, String, Number, Param, Op, Space, Comment }

    internal sealed class Token(Kind kind, string text)
    {
        public Kind Kind { get; } = kind;
        public string Text { get; set; } = text;
        public bool IsWord(string word) => Kind == Kind.Word && string.Equals(Text, word, StringComparison.OrdinalIgnoreCase);
        public bool IsOp(string op) => Kind == Kind.Op && Text == op;
        public override string ToString() => Text;
    }

    /// <summary>Un nœud est un jeton, ou un groupe entre parenthèses.</summary>
    internal abstract class Node
    {
        public abstract void Write(StringBuilder builder);
        public override string ToString()
        {
            var builder = new StringBuilder();
            Write(builder);
            return builder.ToString();
        }
    }

    internal sealed class Leaf(Token token) : Node
    {
        public Token Token { get; } = token;
        public override void Write(StringBuilder builder) => builder.Append(Token.Text);
    }

    internal sealed class Group(List<Node> children) : Node
    {
        public List<Node> Children { get; set; } = children;
        public override void Write(StringBuilder builder)
        {
            builder.Append('(');
            foreach (var child in Children) child.Write(builder);
            builder.Append(')');
        }
    }

    /// <summary>Texte brut inséré par la traduction.</summary>
    internal sealed class Raw(string text) : Node
    {
        public string Text { get; } = text;
        public override void Write(StringBuilder builder) => builder.Append(Text);
    }

    /// <summary>json_object(…) : un objet JSON, construit par FOR JSON PATH (types numériques et null conservés).</summary>
    internal sealed class JsonObject(List<(string Key, string Value)> pairs) : Node
    {
        public List<(string Key, string Value)> Pairs { get; } = pairs;
        public string Columns => string.Join(", ", Pairs.Select(p => $"{p.Value} AS [{p.Key.Replace("]", "]]")}]"));
        public override void Write(StringBuilder builder) =>
            builder.Append($"JSON_QUERY((SELECT {Columns} FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES))");
    }

    /// <summary>json_group_array(json_object(…)) : remplacé par la sous-requête entière, voir <c>JsonAggregate</c>.</summary>
    internal sealed class JsonArray(List<(string Key, string Value)> pairs) : Node
    {
        public List<(string Key, string Value)> Pairs { get; } = pairs;
        public override void Write(StringBuilder builder) =>
            throw new NotSupportedException("json_group_array n'est traduit que seul dans la liste d'un SELECT.");
    }

    /// <summary>|| de SQLite, écrit « + » (opérandes convertis en texte par <c>Concatenation</c>).</summary>
    internal sealed class Concat : Node
    {
        public override void Write(StringBuilder builder) => builder.Append('+');
    }

    /// <summary>json(texte) : valeur déjà JSON.</summary>
    internal sealed class JsonText(string value) : Node
    {
        public override void Write(StringBuilder builder) => builder.Append($"JSON_QUERY({value})");
    }

    private sealed class Translator(string sql)
    {
        public string Run()
        {
            var tokens = Tokenize(sql);
            var index = 0;
            var nodes = Parse(tokens, ref index, nested: false);
            var statements = SplitStatements(nodes);
            var output = new StringBuilder();
            foreach (var statement in statements)
            {
                if (statement.All(IsBlank))
                {
                    foreach (var node in statement) node.Write(output);
                    continue;
                }
                var translated = TranslateStatement(statement);
                foreach (var node in translated) node.Write(output);
                output.Append(';');
            }
            return output.ToString().TrimEnd(';', ' ', '\r', '\n', '\t') + ";";
        }

        // ---------------------------------------------------------------- jetons

        private static List<Token> Tokenize(string text)
        {
            var tokens = new List<Token>();
            var i = 0;
            while (i < text.Length)
            {
                var c = text[i];
                var start = i;
                if (char.IsWhiteSpace(c))
                {
                    while (i < text.Length && char.IsWhiteSpace(text[i])) i++;
                    tokens.Add(new Token(Kind.Space, text[start..i]));
                }
                else if (c == '-' && i + 1 < text.Length && text[i + 1] == '-')
                {
                    while (i < text.Length && text[i] != '\n') i++;
                    tokens.Add(new Token(Kind.Comment, text[start..i]));
                }
                else if (c == '/' && i + 1 < text.Length && text[i + 1] == '*')
                {
                    var end = text.IndexOf("*/", i + 2, StringComparison.Ordinal);
                    i = end < 0 ? text.Length : end + 2;
                    tokens.Add(new Token(Kind.Comment, text[start..i]));
                }
                else if (c == '\'')
                {
                    i = Quoted(text, i, '\'');
                    tokens.Add(new Token(Kind.String, text[start..i]));
                }
                else if (c is '"' or '`')
                {
                    i = Quoted(text, i, c);
                    var inner = text[(start + 1)..(i - 1)].Replace(new string(c, 2), c.ToString());
                    tokens.Add(new Token(Kind.Quoted, "[" + inner.Replace("]", "]]") + "]"));
                }
                else if (c == '[')
                {
                    var end = text.IndexOf(']', i + 1);
                    i = end < 0 ? text.Length : end + 1;
                    tokens.Add(new Token(Kind.Quoted, text[start..i]));
                }
                else if (c is '@' or '$' or ':' && i + 1 < text.Length && (char.IsLetter(text[i + 1]) || text[i + 1] == '_'))
                {
                    i++;
                    while (i < text.Length && (char.IsLetterOrDigit(text[i]) || text[i] == '_')) i++;
                    tokens.Add(new Token(Kind.Param, "@" + text[(start + 1)..i]));
                }
                else if (char.IsDigit(c) || (c == '.' && i + 1 < text.Length && char.IsDigit(text[i + 1])))
                {
                    while (i < text.Length && (char.IsLetterOrDigit(text[i]) || text[i] == '.')) i++;
                    tokens.Add(new Token(Kind.Number, text[start..i]));
                }
                else if (char.IsLetter(c) || c == '_')
                {
                    while (i < text.Length && (char.IsLetterOrDigit(text[i]) || text[i] == '_')) i++;
                    tokens.Add(new Token(Kind.Word, text[start..i]));
                }
                else
                {
                    var two = i + 1 < text.Length ? text.Substring(i, 2) : "";
                    if (two is "||" or "<=" or ">=" or "<>" or "!=" or "==" or "<<" or ">>")
                    {
                        i += 2;
                        tokens.Add(new Token(Kind.Op, two));
                    }
                    else
                    {
                        i++;
                        tokens.Add(new Token(Kind.Op, c.ToString()));
                    }
                }
            }
            return tokens;
        }

        private static int Quoted(string text, int i, char quote)
        {
            i++;
            while (i < text.Length)
            {
                if (text[i] == quote)
                {
                    if (i + 1 < text.Length && text[i + 1] == quote) { i += 2; continue; }
                    return i + 1;
                }
                i++;
            }
            return i;
        }

        private static List<Node> Parse(List<Token> tokens, ref int index, bool nested)
        {
            var nodes = new List<Node>();
            while (index < tokens.Count)
            {
                var token = tokens[index++];
                if (token.IsOp("(")) nodes.Add(new Group(Parse(tokens, ref index, nested: true)));
                else if (token.IsOp(")"))
                {
                    if (nested) return nodes;
                    throw new NotSupportedException("Parenthèse fermante en trop.");
                }
                else nodes.Add(new Leaf(token));
            }
            if (nested) throw new NotSupportedException("Parenthèse non fermée.");
            return nodes;
        }

        private static List<List<Node>> SplitStatements(List<Node> nodes)
        {
            var statements = new List<List<Node>> { new() };
            foreach (var node in nodes)
            {
                if (node is Leaf { Token: var t } && t.IsOp(";")) statements.Add([]);
                else statements[^1].Add(node);
            }
            return statements;
        }

        // ---------------------------------------------------------------- outils

        private static bool IsBlank(Node node) => node is Leaf { Token.Kind: Kind.Space or Kind.Comment };

        private static bool IsWord(Node node, string word) => node is Leaf leaf && leaf.Token.IsWord(word);

        private static bool IsOp(Node node, string op) => node is Leaf leaf && leaf.Token.IsOp(op);

        /// <summary>Indice du nœud significatif suivant (sans espaces ni commentaires), ou -1.</summary>
        private static int Next(List<Node> nodes, int from)
        {
            for (var i = from; i < nodes.Count; i++) if (!IsBlank(nodes[i])) return i;
            return -1;
        }

        private static int Previous(List<Node> nodes, int from)
        {
            for (var i = from; i >= 0; i--) if (!IsBlank(nodes[i])) return i;
            return -1;
        }

        private static bool StartsWithWords(List<Node> nodes, int at, params string[] words)
        {
            var i = at;
            foreach (var word in words)
            {
                i = Next(nodes, i);
                if (i < 0 || !IsWord(nodes[i], word)) return false;
                i++;
            }
            return true;
        }

        /// <summary>Arguments d'un appel de fonction, séparés par les virgules de premier niveau.</summary>
        private static List<List<Node>> Arguments(Group group)
        {
            var args = new List<List<Node>> { new() };
            foreach (var child in group.Children)
            {
                if (IsOp(child, ",")) args.Add([]);
                else args[^1].Add(child);
            }
            if (args.Count == 1 && args[0].All(IsBlank)) return [];
            return args;
        }

        private static string Text(IEnumerable<Node> nodes)
        {
            var builder = new StringBuilder();
            foreach (var node in nodes) node.Write(builder);
            return builder.ToString().Trim();
        }

        private static string Unquote(string literal) => literal[1..^1].Replace("''", "'");

        // ---------------------------------------------------------------- instructions

        private List<Node> TranslateStatement(List<Node> statement)
        {
            var first = Next(statement, 0);
            if (first >= 0 && IsWord(statement[first], "PRAGMA"))
            {
                // Réglages de connexion SQLite (foreign_keys, busy_timeout…) : sans objet sur SQL Server.
                return [new Raw("SELECT NULL WHERE 1 = 0")];
            }

            var ignoreDuplicates = false;
            if (first >= 0 && IsWord(statement[first], "INSERT"))
            {
                var or = Next(statement, first + 1);
                if (or >= 0 && IsWord(statement[or], "OR"))
                {
                    var action = Next(statement, or + 1);
                    if (IsWord(statement[action], "IGNORE")) ignoreDuplicates = true;
                    else throw new NotSupportedException($"INSERT OR {statement[action]} n'est pas traduit pour SQL Server.");
                    statement.RemoveRange(or, action - or + 1);
                }
            }

            var conflict = FindWords(statement, "ON", "CONFLICT");
            if (conflict >= 0)
            {
                return [new Raw(Upsert(statement, conflict))];
            }

            var translated = TranslateSequence(statement, topLevel: true);
            if (!ignoreDuplicates) return translated;
            // INSERT OR IGNORE : la ligne en double est ignorée, comme dans SQLite (violation de clé 2627 / index unique 2601).
            return
            [
                new Raw("BEGIN TRY "), .. translated,
                new Raw("; END TRY BEGIN CATCH IF ERROR_NUMBER() NOT IN (2601, 2627) THROW; END CATCH"),
            ];
        }

        private static int FindWords(List<Node> nodes, params string[] words)
        {
            for (var i = 0; i < nodes.Count; i++)
            {
                if (IsWord(nodes[i], words[0]) && StartsWithWords(nodes, i, words)) return i;
            }
            return -1;
        }

        /// <summary>
        /// INSERT INTO t (cols) VALUES (…) ON CONFLICT (clé) DO UPDATE SET … / DO NOTHING → MERGE.
        /// excluded.col désigne la ligne proposée, comme dans SQLite.
        /// </summary>
        private static string BracketName(string name) => name.StartsWith('[') ? name : $"[{name.Trim()}]";

        private string Upsert(List<Node> statement, int conflict)
        {
            var head = statement.Take(conflict).ToList();
            var into = FindWords(head, "INTO");
            var tableAt = Next(head, into + 1);
            var table = head[tableAt];
            var columnsAt = Next(head, tableAt + 1);
            if (columnsAt < 0 || head[columnsAt] is not Group columnsGroup) throw new NotSupportedException("ON CONFLICT sans liste de colonnes.");
            // Noms de colonnes entre crochets : key, user… sont des mots réservés de SQL Server.
            var columns = Arguments(columnsGroup).Select(Text).Select(BracketName).ToList();
            var valuesAt = Next(head, columnsAt + 1);
            if (!IsWord(head[valuesAt], "VALUES")) throw new NotSupportedException("ON CONFLICT n'est traduit qu'après VALUES (…).");
            var rowAt = Next(head, valuesAt + 1);
            if (head[rowAt] is not Group row || Next(head, rowAt + 1) >= 0) throw new NotSupportedException("ON CONFLICT n'est traduit que pour une seule ligne.");
            var values = Arguments(row).Select(v => Text(TranslateSequence(v, topLevel: false))).ToList();

            var tail = statement.Skip(conflict).ToList();
            var keyAt = Next(tail, FindWords(tail, "CONFLICT") + 1);
            if (keyAt < 0 || tail[keyAt] is not Group keyGroup) throw new NotSupportedException("ON CONFLICT sans colonnes de conflit.");
            var keys = Arguments(keyGroup).Select(Text).Select(BracketName).ToList();
            var doAt = Next(tail, keyAt + 1);
            var tableName = Text([table]);
            var bareTable = tableName.Trim('[', ']');

            var source = string.Join(", ", values.Select((v, i) => $"{v} AS {columns[i]}"));
            var on = string.Join(" AND ", keys.Select(k => $"[target].{k} = [excluded].{k}"));
            var insert = $"WHEN NOT MATCHED THEN INSERT ({string.Join(", ", columns)}) VALUES ({string.Join(", ", columns.Select(c => $"[excluded].{c}"))})";
            var merge = new StringBuilder($"MERGE INTO {tableName} WITH (HOLDLOCK) AS [target] USING (SELECT {source}) AS [excluded] ON {on} ");
            if (StartsWithWords(tail, doAt, "DO", "NOTHING"))
            {
                merge.Append(insert);
                return merge.ToString();
            }
            if (!StartsWithWords(tail, doAt, "DO", "UPDATE", "SET")) throw new NotSupportedException("ON CONFLICT : seuls DO UPDATE SET et DO NOTHING sont traduits.");
            var setAt = FindWords(tail, "SET");
            var assignments = tail.Skip(setAt + 1).ToList();
            var whereAt = FindWords(assignments, "WHERE");
            List<Node>? where = null;
            if (whereAt >= 0)
            {
                where = assignments.Skip(whereAt + 1).ToList();
                assignments = assignments.Take(whereAt).ToList();
            }
            string Retarget(List<Node> nodes)
            {
                // t.col dans la partie UPDATE désigne la ligne existante : [target].col.
                for (var i = 0; i < nodes.Count; i++)
                {
                    if (nodes[i] is Leaf leaf && (leaf.Token.Kind is Kind.Word or Kind.Quoted) &&
                        string.Equals(leaf.Token.Text.Trim('[', ']'), bareTable, StringComparison.OrdinalIgnoreCase) &&
                        i + 1 < nodes.Count && IsOp(nodes[i + 1], "."))
                    {
                        nodes[i] = new Raw("[target]");
                    }
                    else if (nodes[i] is Leaf l && l.Token.IsWord("excluded"))
                    {
                        nodes[i] = new Raw("[excluded]");
                    }
                }
                return Text(TranslateSequence(nodes, topLevel: false));
            }
            merge.Append(where is null ? "WHEN MATCHED THEN UPDATE SET " : $"WHEN MATCHED AND ({Retarget(where)}) THEN UPDATE SET ");
            merge.Append(Retarget(assignments)).Append(' ').Append(insert);
            return merge.ToString();
        }

        // ---------------------------------------------------------------- séquences

        /// <summary>Réécrit une suite de nœuds de même niveau (une requête ou le contenu d'une parenthèse).</summary>
        private List<Node> TranslateSequence(List<Node> nodes, bool topLevel)
        {
            var result = new List<Node>(nodes.Count);
            for (var i = 0; i < nodes.Count; i++)
            {
                var node = nodes[i];
                if (node is Group group)
                {
                    var previous = Previous(result, result.Count - 1);
                    if (previous >= 0 && result[previous] is Leaf { Token.Kind: Kind.Word } fn && !IsKeywordBeforeGroup(fn.Token.Text))
                    {
                        var call = Function(fn.Token.Text, group);
                        if (call is not null)
                        {
                            result.RemoveRange(previous, result.Count - previous);
                            result.Add(call);
                            continue;
                        }
                    }
                    var inner = TranslateSequence(group.Children, topLevel: false);
                    if (JsonAggregate(inner))
                    {
                        // Aucune ligne : SQLite rend « [] », FOR JSON rend NULL.
                        result.Add(new Raw("ISNULL("));
                        result.Add(new Group(inner));
                        result.Add(new Raw(", N'[]')"));
                    }
                    else
                    {
                        result.Add(new Group(inner));
                    }
                    continue;
                }

                if (node is not Leaf leafNode)
                {
                    result.Add(node);
                    continue;
                }
                var token = leafNode.Token;
                switch (token.Kind)
                {
                    case Kind.String:
                        result.Add(new Raw("N" + token.Text));
                        continue;
                    case Kind.Op when token.Text == "||":
                        result.Add(new Concat());
                        continue;
                    case Kind.Op when token.Text == "==":
                        result.Add(new Raw("="));
                        continue;
                    // Heure UTC au format texte de SQLite (T-SQL rendrait un datetime, écrit « Nov 18 2026 12:00AM » dans un texte).
                    case Kind.Word when token.IsWord("CURRENT_TIMESTAMP"):
                        result.Add(new Raw("CONVERT(NVARCHAR(19), SYSUTCDATETIME(), 120)"));
                        continue;
                    case Kind.Word when token.IsWord("CURRENT_DATE"):
                        result.Add(new Raw("CONVERT(NVARCHAR(10), SYSUTCDATETIME(), 23)"));
                        continue;
                    case Kind.Word when token.IsWord("CURRENT_TIME"):
                        result.Add(new Raw("CONVERT(NVARCHAR(8), SYSUTCDATETIME(), 108)"));
                        continue;
                    case Kind.Word when token.IsWord("TRUE"):
                        result.Add(new Raw("1"));
                        continue;
                    case Kind.Word when token.IsWord("FALSE"):
                        result.Add(new Raw("0"));
                        continue;
                    case Kind.Word when token.IsWord("RECURSIVE") && Previous(result, result.Count - 1) is var p && p >= 0 && IsWord(result[p], "WITH"):
                        continue;
                    case Kind.Word when ReservedIdentifiers.Contains(token.Text) && !IsFunctionCall(nodes, i):
                        result.Add(new Raw("[" + token.Text + "]"));
                        continue;
                    case Kind.Word when token.IsWord("CAST"):
                        result.Add(node);
                        continue;
                }
                result.Add(node);
            }

            Like(result);
            Cast(result);
            Concatenation(result);
            BarePredicates(result);
            DerivedTables(result);
            Limit(result, topLevel);
            return result;
        }

        private static bool IsFunctionCall(List<Node> nodes, int i)
        {
            var next = Next(nodes, i + 1);
            return next >= 0 && nodes[next] is Group;
        }

        private static bool IsKeywordBeforeGroup(string word) => word.ToUpperInvariant() is
            "IN" or "EXISTS" or "VALUES" or "AS" or "FROM" or "JOIN" or "ON" or "AND" or "OR" or "NOT" or "WHERE" or "SELECT" or
            "THEN" or "ELSE" or "WHEN" or "BY" or "INTO" or "SET" or "HAVING" or "USING" or "OVER" or "CASE" or "IS" or "LIKE" or
            "UNION" or "ALL" or "DISTINCT" or "RETURNING" or "CONFLICT" or "TABLE" or "BETWEEN" or "WITH" or "LIMIT" or "OFFSET" or "END";

        /// <summary>Fonctions SQLite → T-SQL. null : appel laissé tel quel (même nom, mêmes arguments).</summary>
        private Node? Function(string name, Group group)
        {
            var args = Arguments(group).Select(a => Text(TranslateSequence(a, topLevel: false))).ToList();
            string Join() => string.Join(", ", args);
            switch (name.ToLowerInvariant())
            {
                case "ifnull": return new Raw($"ISNULL({Join()})");
                case "substr":
                case "substring":
                {
                    // SQLite convertit un nombre en texte, et un début négatif compte depuis la fin.
                    var text = args[0].StartsWith("N'", StringComparison.Ordinal) || args[0].StartsWith("CAST(", StringComparison.Ordinal)
                        ? args[0] : $"CAST({args[0]} AS NVARCHAR(MAX))";
                    if (args[1].StartsWith('-') && int.TryParse(args[1], out var fromEnd))
                    {
                        return new Raw(args.Count == 2 ? $"RIGHT({text}, {-fromEnd})" : $"LEFT(RIGHT({text}, {-fromEnd}), {args[2]})");
                    }
                    return new Raw(args.Count == 2 ? $"SUBSTRING({text}, {args[1]}, 1073741823)" : $"SUBSTRING({text}, {args[1]}, {args[2]})");
                }
                case "instr": return new Raw($"CHARINDEX({args[1]}, {args[0]})");
                case "length": return new Raw($"LEN({args[0]})");
                case "random": return new Raw("CHECKSUM(NEWID())");
                case "last_insert_rowid": return new Raw("SCOPE_IDENTITY()");
                case "changes": return new Raw("@@ROWCOUNT");
                case "total": return new Raw($"COALESCE(SUM({args[0]}), 0.0)");
                case "avg": return new Raw($"AVG(CAST({args[0]} AS FLOAT))");
                case "group_concat":
                    return new Raw($"STRING_AGG(CAST({args[0]} AS NVARCHAR(MAX)), {(args.Count > 1 ? args[1] : "N','")})");
                case "trim":
                case "ltrim":
                case "rtrim":
                    if (args.Count == 1) return new Raw($"{name.ToUpperInvariant()}({args[0]})");
                    return name.ToLowerInvariant() == "trim" ? new Raw($"TRIM({args[1]} FROM {args[0]})") : new Raw($"{name.ToUpperInvariant()}({args[0]}, {args[1]})");
                case "max":
                case "min":
                    if (args.Count < 2) return null;
                    // max(a, b) de SQLite est une fonction scalaire (la plus grande des valeurs).
                    return new Raw($"(SELECT {name.ToUpperInvariant()}([v]) FROM (VALUES {string.Join(", ", args.Select(a => $"({a})"))}) AS [values]([v]))");
                case "json_extract": return new Raw($"JSON_VALUE({Join()})");
                case "json" when args.Count == 1 && args[0] == "N'true'": return new Raw("CAST(1 AS BIT)");
                case "json" when args.Count == 1 && args[0] == "N'false'": return new Raw("CAST(0 AS BIT)");
                case "json" when args.Count == 1: return new JsonText(args[0]);
                case "json_object":
                {
                    if (args.Count % 2 != 0) throw new NotSupportedException("json_object : nombre d'arguments impair.");
                    var pairs = new List<(string Key, string Value)>();
                    var raw = Arguments(group);
                    for (var i = 0; i < args.Count; i += 2)
                    {
                        if (!args[i].StartsWith("N'", StringComparison.Ordinal)) throw new NotSupportedException("json_object : clé non littérale.");
                        var value = Text(TranslateSequence(raw[i + 1], topLevel: false));
                        var translatedValue = TranslateSequence(raw[i + 1], topLevel: false);
                        // Une valeur déjà JSON (objet imbriqué, json(…)) est insérée telle quelle, pas comme un texte.
                        if (translatedValue.Count(n => !IsBlank(n)) == 1 && translatedValue.First(n => !IsBlank(n)) is JsonObject or JsonText)
                        {
                            value = $"JSON_QUERY({value})";
                        }
                        pairs.Add((Unquote(args[i][1..]), value));
                    }
                    return new JsonObject(pairs);
                }
                case "json_group_array":
                {
                    var inner = TranslateSequence(Arguments(group)[0], topLevel: false).Where(n => !IsBlank(n)).ToList();
                    if (inner is not [JsonObject obj]) throw new NotSupportedException("json_group_array n'est traduit que pour json_group_array(json_object(…)).");
                    return new JsonArray(obj.Pairs);
                }
                case "datetime" when args.Count == 1 && args[0] == "N'now'": return new Raw("CONVERT(NVARCHAR(19), SYSUTCDATETIME(), 120)");
                case "date" when args.Count == 1 && args[0] == "N'now'": return new Raw("CONVERT(NVARCHAR(10), SYSUTCDATETIME(), 23)");
                case "date" when args.Count == 2 && args[0] == "N'now'" && args[1] == "N'localtime'": return new Raw("CONVERT(NVARCHAR(10), SYSDATETIME(), 23)");
                case "datetime" when args.Count == 2 && args[0] == "N'now'" && args[1] == "N'localtime'": return new Raw("CONVERT(NVARCHAR(19), SYSDATETIME(), 120)");
                case "date" when args.Count == 1: return new Raw($"LEFT({args[0]}, 10)");
                case "date":
                case "datetime":
                case "strftime":
                case "julianday":
                case "typeof":
                case "printf":
                case "json_each":
                    throw new NotSupportedException($"Fonction SQLite non traduite pour SQL Server : {name}({Join()}).");
                default:
                    return null;
            }
        }

        /// <summary>
        /// SELECT json_group_array(json_object(k, v…)) FROM … → SELECT v AS [k]… FROM … FOR JSON PATH, INCLUDE_NULL_VALUES.
        /// </summary>
        private static bool JsonAggregate(List<Node> nodes)
        {
            var select = Next(nodes, 0);
            if (select < 0 || !IsWord(nodes[select], "SELECT")) return false;
            var item = Next(nodes, select + 1);
            if (item < 0 || nodes[item] is not JsonArray array) return false;
            var from = Next(nodes, item + 1);
            nodes[item] = new Raw(new JsonObject(array.Pairs).Columns);
            if (from >= 0 && !IsWord(nodes[from], "FROM")) throw new NotSupportedException("json_group_array doit être seul dans la liste du SELECT.");
            nodes.Add(new Raw(" FOR JSON PATH, INCLUDE_NULL_VALUES"));
            return true;
        }

        private static readonly HashSet<string> PredicateEnd = new(StringComparer.OrdinalIgnoreCase)
        {
            "AND", "OR", "THEN", "ELSE", "END", "WHEN", "ORDER", "GROUP", "LIMIT", "HAVING", "WHERE", "UNION", "EXCEPT", "INTERSECT",
            "LEFT", "INNER", "JOIN", "CROSS", "RIGHT", "FULL", "OFFSET", "AS", "FROM", "SET", "RETURNING", "ON", "WINDOW",
        };

        private static readonly HashSet<string> PredicateWords = new(StringComparer.OrdinalIgnoreCase) { "IS", "IN", "LIKE", "BETWEEN", "EXISTS", "NOT", "GLOB", "MATCH", "REGEXP" };

        /// <summary>
        /// WHERE x.is_active / AND NOT archived / CASE WHEN flag THEN … : SQLite accepte une valeur seule comme condition,
        /// T-SQL exige une comparaison. Une condition sans opérateur devient ((valeur) &lt;&gt; 0).
        /// </summary>
        private static void BarePredicates(List<Node> nodes)
        {
            var simpleCase = new Stack<bool>();
            for (var i = 0; i < nodes.Count; i++)
            {
                if (IsWord(nodes[i], "CASE"))
                {
                    var next = Next(nodes, i + 1);
                    simpleCase.Push(next >= 0 && !IsWord(nodes[next], "WHEN"));
                    continue;
                }
                if (IsWord(nodes[i], "END") && simpleCase.Count > 0)
                {
                    simpleCase.Pop();
                    continue;
                }
                var keyword = nodes[i] is Leaf { Token.Kind: Kind.Word } k ? k.Token.Text.ToUpperInvariant() : null;
                if (keyword is not ("WHERE" or "AND" or "OR" or "WHEN" or "HAVING" or "NOT")) continue;
                if (keyword == "WHEN" && simpleCase.Count > 0 && simpleCase.Peek()) continue;
                if (keyword == "AND" && IsBetweenAnd(nodes, i)) continue;
                if (keyword == "NOT")
                {
                    var before = Previous(nodes, i - 1);
                    if (before >= 0 && IsWord(nodes[before], "IS")) continue;
                }

                var start = Next(nodes, i + 1);
                if (start < 0) continue;
                if (nodes[start] is Leaf { Token.Kind: Kind.Word } w && (PredicateWords.Contains(w.Token.Text) || PredicateEnd.Contains(w.Token.Text))) continue;
                var end = start;
                var comparison = false;
                while (end < nodes.Count)
                {
                    var node = nodes[end];
                    if (node is Leaf { Token.Kind: Kind.Word } word && PredicateEnd.Contains(word.Token.Text)) break;
                    if (node is Leaf { Token.Kind: Kind.Op } op && op.Token.Text is "," or ";") break;
                    if (node is Leaf { Token.Kind: Kind.Op } cmp && cmp.Token.Text is "=" or "<" or ">" or "<=" or ">=" or "<>" or "!=") comparison = true;
                    if (node is Leaf { Token.Kind: Kind.Word } p && PredicateWords.Contains(p.Token.Text)) comparison = true;
                    if (node is Raw raw && raw.Text.Contains(" COLLATE ", StringComparison.Ordinal)) comparison = true;
                    end++;
                }
                var last = Previous(nodes, end - 1);
                if (comparison || last < start) continue;
                // Une parenthèse seule est une condition composée, traitée à son propre niveau.
                if (last == start && nodes[start] is Group g && ContainsPredicate(g)) continue;
                nodes.Insert(last + 1, new Raw(") <> 0)"));
                nodes.Insert(start, new Raw("(("));
                i = last + 2;
            }
        }

        private static bool ContainsPredicate(Group group) => group.Children.Any(n =>
            n is Leaf { Token.Kind: Kind.Op } op && op.Token.Text is "=" or "<" or ">" or "<=" or ">=" or "<>" or "!=" ||
            n is Leaf { Token.Kind: Kind.Word } w && (PredicateWords.Contains(w.Token.Text) || w.Token.Text.Equals("AND", StringComparison.OrdinalIgnoreCase) ||
                w.Token.Text.Equals("OR", StringComparison.OrdinalIgnoreCase) || w.Token.Text.Equals("SELECT", StringComparison.OrdinalIgnoreCase)) ||
            n is Raw r && r.Text.Contains("<> 0", StringComparison.Ordinal));

        private static bool IsBetweenAnd(List<Node> nodes, int andAt)
        {
            for (var i = andAt - 1; i >= 0; i--)
            {
                if (IsWord(nodes[i], "BETWEEN")) return true;
                if (IsWord(nodes[i], "AND") || IsWord(nodes[i], "OR") || IsWord(nodes[i], "WHERE") || IsWord(nodes[i], "WHEN")) return false;
            }
            return false;
        }

        private int _derived;

        /// <summary>
        /// FROM (SELECT …) sans alias : T-SQL exige un nom de table dérivée, et un nom pour chaque colonne
        /// (SELECT 'a', 1 …). Les colonnes sans nom reçoivent celui de SQLite (le nom de la colonne citée), sinon c1, c2…
        /// </summary>
        private void DerivedTables(List<Node> nodes)
        {
            for (var i = 0; i < nodes.Count; i++)
            {
                if (nodes[i] is not Group group) continue;
                var before = Previous(nodes, i - 1);
                if (before < 0 || !(IsWord(nodes[before], "FROM") || IsWord(nodes[before], "JOIN"))) continue;
                var first = Next(group.Children, 0);
                if (first < 0 || !IsWord(group.Children[first], "SELECT")) continue;
                var after = Next(nodes, i + 1);
                var hasAlias = after >= 0 && (IsWord(nodes[after], "AS") ||
                    nodes[after] is Leaf { Token.Kind: Kind.Word or Kind.Quoted } w && !PredicateEnd.Contains(w.Token.Text) &&
                        !w.Token.IsWord("UNION") && !w.Token.IsWord("NATURAL"));
                var names = SelectNames(group.Children, first);
                var columns = names.Any(n => n is null)
                    ? "(" + string.Join(", ", names.Select((n, k) => $"[{n ?? $"c{k + 1}"}]")) + ")"
                    : "";
                if (hasAlias)
                {
                    if (columns.Length == 0) continue;
                    var aliasAt = IsWord(nodes[after], "AS") ? Next(nodes, after + 1) : after;
                    nodes.Insert(aliasAt + 1, new Raw(columns));
                }
                else
                {
                    nodes.Insert(i + 1, new Raw($" AS [derived{++_derived}]{columns}"));
                }
            }
        }

        /// <summary>Noms des colonnes du premier SELECT (alias, ou nom de colonne), null si l'expression n'a pas de nom.</summary>
        private static List<string?> SelectNames(List<Node> nodes, int selectAt)
        {
            var items = new List<List<Node>> { new() };
            for (var i = selectAt + 1; i < nodes.Count; i++)
            {
                if (IsWord(nodes[i], "FROM") || IsWord(nodes[i], "UNION") || IsWord(nodes[i], "WHERE") || IsWord(nodes[i], "GROUP") || IsWord(nodes[i], "ORDER")) break;
                if (IsOp(nodes[i], ",")) items.Add([]);
                else if (!IsBlank(nodes[i])) items[^1].Add(nodes[i]);
            }
            return items.Select(item =>
            {
                if (item.Count >= 1 && (IsWord(item[0], "DISTINCT") || IsWord(item[0], "ALL"))) item = item.Skip(1).ToList();
                if (item.Count >= 2 && item[^2] is Leaf asWord && asWord.Token.IsWord("AS") && item[^1] is Leaf alias) return alias.Token.Text.Trim('[', ']');
                if (item.Count >= 2 && item[^1] is Leaf { Token.Kind: Kind.Word or Kind.Quoted } bare && item[^2] is not Leaf { Token.Kind: Kind.Op })
                {
                    return bare.Token.Text.Trim('[', ']');
                }
                if (item.Count >= 1 && item[^1] is Leaf { Token.Kind: Kind.Word or Kind.Quoted } column && !column.Token.IsWord("NULL") && !column.Token.IsWord("END"))
                {
                    return item[^1] is Leaf { Token.Text: "*" } ? null : column.Token.Text.Trim('[', ']');
                }
                return null;
            }).ToList();
        }

        /// <summary>
        /// a || b : concaténation de textes. En T-SQL « + » additionne si un opérande est un nombre ; chaque opérande
        /// non littéral est donc converti en texte (un NULL reste NULL, comme dans SQLite).
        /// </summary>
        private static void Concatenation(List<Node> nodes)
        {
            for (var i = 0; i < nodes.Count; i++)
            {
                if (nodes[i] is not Concat) continue;
                var right = PrimaryForward(nodes, i + 1);
                if (right is { } r) Wrap(nodes, r.Start, r.End);
                var left = PrimaryBackward(nodes, i - 1);
                if (left is { } l)
                {
                    var shift = Wrap(nodes, l.Start, l.End);
                    i -= shift;
                }
            }
        }

        /// <summary>Remplace [start, end] par CAST(… AS NVARCHAR(MAX)) ; rend le nombre de nœuds retirés.</summary>
        private static int Wrap(List<Node> nodes, int start, int end)
        {
            var span = nodes.Skip(start).Take(end - start + 1).ToList();
            var significant = span.Where(n => !IsBlank(n)).ToList();
            if (significant is [Raw { Text: var t }] && (t.StartsWith("N'", StringComparison.Ordinal) || t.StartsWith("CAST(", StringComparison.Ordinal))) return 0;
            nodes.RemoveRange(start, end - start + 1);
            nodes.Insert(start, new Raw($"CAST({Text(span)} AS NVARCHAR(MAX))"));
            return end - start;
        }

        private static (int Start, int End)? PrimaryBackward(List<Node> nodes, int from)
        {
            var end = Previous(nodes, from);
            if (end < 0) return null;
            var start = end;
            if (IsWord(nodes[end], "END"))
            {
                var depth = 0;
                for (var i = end; i >= 0; i--)
                {
                    if (IsWord(nodes[i], "END")) depth++;
                    else if (IsWord(nodes[i], "CASE") && --depth == 0) return (i, end);
                }
                return null;
            }
            if (nodes[end] is Group)
            {
                var fn = Previous(nodes, end - 1);
                if (fn >= 0 && nodes[fn] is Leaf { Token.Kind: Kind.Word } w && !IsKeywordBeforeGroup(w.Token.Text)) start = fn;
                return (start, end);
            }
            if (nodes[end] is Leaf { Token.Kind: Kind.Word or Kind.Quoted })
            {
                while (true)
                {
                    var dot = Previous(nodes, start - 1);
                    if (dot < 0 || !IsOp(nodes[dot], ".")) break;
                    var owner = Previous(nodes, dot - 1);
                    if (owner < 0) break;
                    start = owner;
                }
                return (start, end);
            }
            return nodes[end] is Leaf { Token.Kind: Kind.Op } ? null : (start, end);
        }

        private static (int Start, int End)? PrimaryForward(List<Node> nodes, int from)
        {
            var start = Next(nodes, from);
            if (start < 0) return null;
            var end = start;
            if (IsWord(nodes[start], "CASE"))
            {
                var depth = 0;
                for (var i = start; i < nodes.Count; i++)
                {
                    if (IsWord(nodes[i], "CASE")) depth++;
                    else if (IsWord(nodes[i], "END") && --depth == 0) return (start, i);
                }
                return null;
            }
            if (nodes[start] is Leaf { Token.Kind: Kind.Word or Kind.Quoted })
            {
                var call = Next(nodes, start + 1);
                if (call >= 0 && nodes[call] is Group) return (start, call);
                while (true)
                {
                    var dot = Next(nodes, end + 1);
                    if (dot < 0 || !IsOp(nodes[dot], ".")) break;
                    var member = Next(nodes, dot + 1);
                    if (member < 0) break;
                    end = member;
                }
                return (start, end);
            }
            return nodes[start] is Leaf { Token.Kind: Kind.Op } ? null : (start, end);
        }

        /// <summary>CAST(x AS TEXT|INTEGER|REAL) : types SQLite → T-SQL.</summary>
        private static void Cast(List<Node> nodes)
        {
            for (var i = 0; i < nodes.Count; i++)
            {
                if (!IsWord(nodes[i], "CAST")) continue;
                var at = Next(nodes, i + 1);
                if (at < 0 || nodes[at] is not Group group) continue;
                var children = group.Children;
                var asAt = -1;
                for (var j = children.Count - 1; j >= 0; j--) if (IsWord(children[j], "AS")) { asAt = j; break; }
                if (asAt < 0) continue;
                var typeAt = Next(children, asAt + 1);
                if (typeAt < 0 || children[typeAt] is not Leaf type) continue;
                var mapped = type.Token.Text.ToUpperInvariant() switch
                {
                    "TEXT" => "NVARCHAR(MAX)",
                    "INTEGER" or "INT" => "BIGINT",
                    "REAL" or "DOUBLE" or "FLOAT" => "FLOAT",
                    "NUMERIC" => "DECIMAL(38, 10)",
                    "BLOB" => "VARBINARY(MAX)",
                    _ => null,
                };
                if (mapped is not null) children[typeAt] = new Raw(mapped);
            }
        }

        /// <summary>
        /// a LIKE b → a LIKE b COLLATE …_CI_… : LIKE de SQLite ignore la casse (ASCII), alors que la base de travail
        /// compare en binaire comme SQLite pour « = ».
        /// </summary>
        private static void Like(List<Node> nodes)
        {
            for (var i = 0; i < nodes.Count; i++)
            {
                if (!IsWord(nodes[i], "LIKE")) continue;
                var end = i + 1;
                while (end < nodes.Count)
                {
                    var node = nodes[end];
                    if (node is Leaf leaf && (leaf.Token.IsOp(",") || leaf.Token.IsOp(";") || leaf.Token.IsOp("=") || leaf.Token.IsOp("<") ||
                        leaf.Token.IsOp(">") || leaf.Token.IsOp("<>") || leaf.Token.IsOp("!=") ||
                        leaf.Token.Kind == Kind.Word && leaf.Token.Text.ToUpperInvariant() is "AND" or "OR" or "ESCAPE" or "THEN" or "WHEN" or
                            "ELSE" or "END" or "ORDER" or "GROUP" or "LIMIT" or "HAVING" or "UNION" or "AS" or "WHERE" or "OFFSET" or "COLLATE"))
                    {
                        break;
                    }
                    end++;
                }
                var last = Previous(nodes, end - 1);
                nodes.Insert(last + 1, new Raw($" COLLATE {LikeCollation}"));
                i = last + 1;
            }
        }

        /// <summary>
        /// LIMIT n [OFFSET m] → OFFSET m ROWS FETCH NEXT n ROWS ONLY après un ORDER BY du même niveau, sinon TOP (n).
        /// Un ORDER BY sans LIMIT dans une sous-requête reçoit OFFSET 0 ROWS (interdit sinon par SQL Server).
        /// </summary>
        private static void Limit(List<Node> nodes, bool topLevel)
        {
            var limitAt = -1;
            for (var i = 0; i < nodes.Count; i++) if (IsWord(nodes[i], "LIMIT")) limitAt = i;
            var orderAt = -1;
            for (var i = 0; i < nodes.Count; i++) if (IsWord(nodes[i], "ORDER") && StartsWithWords(nodes, i, "ORDER", "BY")) orderAt = i;
            var selectAt = -1;
            for (var i = 0; i < nodes.Count; i++) if (IsWord(nodes[i], "SELECT")) { selectAt = i; break; }

            if (limitAt < 0)
            {
                if (!topLevel && orderAt >= 0 && selectAt >= 0 && Next(nodes, 0) == selectAt && FindWords(nodes, "OFFSET") < 0 && !HasTop(nodes, selectAt))
                {
                    nodes.Add(new Raw(" OFFSET 0 ROWS"));
                }
                return;
            }

            var limitEnd = nodes.Count;
            var offsetAt = -1;
            for (var i = limitAt + 1; i < nodes.Count; i++)
            {
                if (IsWord(nodes[i], "OFFSET")) { offsetAt = i; limitEnd = i; break; }
                if (IsOp(nodes[i], ","))
                {
                    throw new NotSupportedException("LIMIT m, n n'est pas traduit : écrire LIMIT n OFFSET m.");
                }
            }
            var count = Text(nodes.Skip(limitAt + 1).Take(limitEnd - limitAt - 1));
            var offset = offsetAt >= 0 ? Text(nodes.Skip(offsetAt + 1)) : null;
            nodes.RemoveRange(limitAt, nodes.Count - limitAt);
            var unlimited = count is "-1";

            if (orderAt >= 0 && orderAt < limitAt)
            {
                nodes.Add(new Raw($" OFFSET {offset ?? "0"} ROWS"));
                if (!unlimited) nodes.Add(new Raw($" FETCH NEXT {count} ROWS ONLY"));
                return;
            }
            if (offset is not null)
            {
                nodes.Add(new Raw($" ORDER BY (SELECT NULL) OFFSET {offset} ROWS"));
                if (!unlimited) nodes.Add(new Raw($" FETCH NEXT {count} ROWS ONLY"));
                return;
            }
            if (unlimited) return;
            if (selectAt < 0) throw new NotSupportedException("LIMIT sans SELECT.");
            var after = selectAt;
            var distinct = Next(nodes, selectAt + 1);
            if (distinct >= 0 && (IsWord(nodes[distinct], "DISTINCT") || IsWord(nodes[distinct], "ALL"))) after = distinct;
            nodes.Insert(after + 1, new Raw($" TOP ({count})"));
        }

        private static bool HasTop(List<Node> nodes, int selectAt)
        {
            var next = Next(nodes, selectAt + 1);
            return next >= 0 && nodes[next] is Raw raw && raw.Text.TrimStart().StartsWith("TOP", StringComparison.Ordinal);
        }
    }
}
