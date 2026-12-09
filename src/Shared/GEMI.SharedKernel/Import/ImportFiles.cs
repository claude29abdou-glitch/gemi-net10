using System.IO.Compression;
using System.Security;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using ClosedXML.Excel;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Export;

namespace GEMI.SharedKernel.Import;

/// <summary>Élément de référence reconnu par les imports (structure, catégorie, emplacement).</summary>
public interface IImportMatchable
{
    string Id { get; }
    string? Code { get; }
    string? Name { get; }
    string? NameFr { get; }
    string? NameAr { get; }
}

/// <summary>Colonne d'un modèle d'import : clé canonique, libellés, caractère obligatoire et exemple.</summary>
public sealed record ImportTemplateField(
    [property: JsonPropertyName("key")] string Key,
    [property: JsonPropertyName("fr")] string Fr,
    [property: JsonPropertyName("ar")] string Ar,
    [property: JsonPropertyName("required")] bool Required,
    [property: JsonPropertyName("exampleFr")] string ExampleFr,
    [property: JsonPropertyName("exampleAr")] string ExampleAr);

/// <summary>Modèle du centre d'importation (IMPORT_TEMPLATES de lib/import-templates.js).</summary>
public sealed record ImportTemplate(
    string Id, string TitleFr, string TitleAr, string DescriptionFr, string DescriptionAr, string Badge,
    IReadOnlyList<ImportTemplateField> Fields);

/// <summary>
/// Modèles d'import et lecture des fichiers (portage de lib/import-templates.js et de readFileRows de lib/excel-client.js).
/// Les modèles et alias de colonnes sont repris tels quels dans Resources/import-templates.json.
/// </summary>
public static partial class ImportFiles
{
    public const string DocxMime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    private const int MaxRows = 5000;
    private const long MaxBytes = 10 * 1024 * 1024;

    private sealed record TemplateData(
        [property: JsonPropertyName("id")] string Id,
        [property: JsonPropertyName("title_fr")] string TitleFr,
        [property: JsonPropertyName("title_ar")] string TitleAr,
        [property: JsonPropertyName("description_fr")] string? DescriptionFr,
        [property: JsonPropertyName("description_ar")] string? DescriptionAr,
        [property: JsonPropertyName("badge")] string? Badge,
        [property: JsonPropertyName("fields")] ImportTemplateField[]? Fields,
        [property: JsonPropertyName("fileBaseName")] string FileBaseName,
        [property: JsonPropertyName("sampleRowsFr")] string[][][] SampleRowsFr,
        [property: JsonPropertyName("sampleRowsAr")] string[][][] SampleRowsAr);

    private sealed record Data(
        [property: JsonPropertyName("templates")] Dictionary<string, TemplateData> Templates,
        [property: JsonPropertyName("aliases")] Dictionary<string, string[]> Aliases);

    private static readonly Data Resource = Load();

    /// <summary>IMPORT_TEMPLATES : modèles du centre d'importation, dans l'ordre d'origine (titre, description, badge, colonnes).</summary>
    public static readonly IReadOnlyList<ImportTemplate> Templates = Resource.Templates.Values
        .Select(t => new ImportTemplate(t.Id, t.TitleFr, t.TitleAr, t.DescriptionFr ?? "", t.DescriptionAr ?? "", t.Badge ?? "", t.Fields ?? []))
        .ToList();

    // Alias normalisés → clé canonique, dans l'ordre de COLUMN_ALIASES (le premier gagne).
    private static readonly List<(string Key, HashSet<string> Aliases)> Aliases =
        Resource.Aliases.Select(a => (a.Key, a.Value.Select(NormalizeKey).ToHashSet())).ToList();

    private static Data Load()
    {
        using var stream = typeof(ImportFiles).Assembly.GetManifestResourceStream("GEMI.import-templates.json")!;
        return JsonSerializer.Deserialize<Data>(stream)!;
    }

    /// <summary>normalizeKey : minuscules, séparateurs → espace, lettres arabes et accents simplifiés.</summary>
    public static string NormalizeKey(string? text)
    {
        var s = (text ?? "").Trim().ToLowerInvariant();
        s = Separators().Replace(s, " ");
        var b = new StringBuilder(s.Length);
        foreach (var ch in s)
        {
            b.Append(ch switch
            {
                'أ' or 'إ' or 'آ' => 'ا',
                'ة' => 'ه',
                'ى' => 'ي',
                'é' or 'è' or 'ê' or 'ë' => 'e',
                'à' or 'â' or 'ä' => 'a',
                'î' or 'ï' => 'i',
                'ô' or 'ö' => 'o',
                'ù' or 'û' or 'ü' => 'u',
                'ç' => 'c',
                _ => ch,
            });
        }
        return b.ToString();
    }

    /// <summary>mapRowFields : colonnes du fichier → clés canoniques (les colonnes inconnues gardent leur nom).</summary>
    public static Dictionary<string, string> MapRowFields(IReadOnlyDictionary<string, string> raw)
    {
        var result = new Dictionary<string, string>();
        foreach (var (column, value) in raw)
        {
            var normalized = NormalizeKey(column);
            var key = Aliases.FirstOrDefault(a => a.Aliases.Contains(normalized)).Key ?? column;
            result[key] = (value ?? "").Trim();
        }
        return result;
    }

    // ------------------------------------------------------------------ Correspondances

    private static bool Eq(string? a, string b) => a is not null && a.Trim().ToLowerInvariant() == b;

    /// <summary>matchUnit / matchCategory : id, code, nom exact ou normalisé, puis nom contenant le terme.</summary>
    public static T? Match<T>(string? term, IEnumerable<T> items, bool allowSubstring = true) where T : class, IImportMatchable
    {
        if (string.IsNullOrEmpty(term)) return null;
        var list = items as IReadOnlyList<T> ?? items.ToList();
        if (list.Count == 0) return null;
        var clean = term.Trim().ToLowerInvariant();
        var norm = NormalizeKey(clean);
        return list.FirstOrDefault(i => i.Id == term)
            ?? list.FirstOrDefault(i => (i.Code ?? "").Trim().ToLowerInvariant() == clean)
            ?? list.FirstOrDefault(i => Eq(i.Name, clean) || Eq(i.NameFr, clean) || (i.NameAr is not null && i.NameAr.Trim() == term.Trim())
                || (i.Name is not null && NormalizeKey(i.Name) == norm) || (i.NameFr is not null && NormalizeKey(i.NameFr) == norm)
                || (i.NameAr is not null && NormalizeKey(i.NameAr) == norm))
            ?? (allowSubstring
                ? list.FirstOrDefault(i => (i.Name ?? "").ToLowerInvariant().Contains(clean) || (i.NameFr ?? "").ToLowerInvariant().Contains(clean)
                    || (i.NameAr ?? "").Contains(term.Trim()))
                : null);
    }

    /// <summary>resolveUnit / resolveCategory / resolveLocation de lib/equipment-import.js (correspondance exacte seulement).</summary>
    public static T? Resolve<T>(string? value, IEnumerable<T> items) where T : class, IImportMatchable
    {
        if (string.IsNullOrEmpty(value)) return null;
        var s = value.Trim().ToLowerInvariant();
        var clean = value.Trim();
        return items.FirstOrDefault(i => i.Id == value || (i.Code is { } c && c.ToLowerInvariant() == s)
            || (i.Name is { } n && n.ToLowerInvariant() == s) || (i.NameFr is { } f && f.ToLowerInvariant() == s) || (i.NameAr is { } a && a == clean));
    }

    // ------------------------------------------------------------------ Lecture des fichiers

    /// <summary>readFileRows : première feuille Excel ou premier tableau Word, la première ligne donnant les en-têtes.</summary>
    public static List<Dictionary<string, string>> ReadRows(Stream stream, string fileName)
    {
        var name = (fileName ?? "").ToLowerInvariant();
        if (stream.CanSeek && stream.Length > MaxBytes)
        {
            throw new BusinessRuleException(name.EndsWith(".docx") || name.EndsWith(".doc") ? "حجم ملف Word يجب ألا يتجاوز 10 ميغابايت" : "حجم ملف Excel يجب ألا يتجاوز 10 ميغابايت");
        }
        return name.EndsWith(".docx") || name.EndsWith(".doc") ? ReadDocx(stream) : ReadExcel(stream);
    }

    private static List<Dictionary<string, string>> ReadExcel(Stream stream)
    {
        using var workbook = new XLWorkbook(stream);
        var sheet = workbook.Worksheets.FirstOrDefault();
        var result = new List<Dictionary<string, string>>();
        if (sheet is null) return result;
        var lastColumn = sheet.LastColumnUsed()?.ColumnNumber() ?? 0;
        var headers = Enumerable.Range(1, lastColumn).Select(c => sheet.Cell(1, c).GetFormattedString().Trim()).ToList();
        foreach (var row in sheet.RowsUsed().Where(r => r.RowNumber() > 1))
        {
            if (result.Count >= MaxRows) throw new BusinessRuleException("الملف يتجاوز الحد الأقصى البالغ 5000 صف");
            var record = new Dictionary<string, string>();
            for (var c = 0; c < headers.Count; c++)
            {
                if (headers[c].Length == 0) continue;
                var cell = row.Cell(c + 1);
                record[headers[c]] = cell.DataType == XLDataType.DateTime
                    ? cell.GetDateTime().ToString("yyyy-MM-dd")
                    : cell.GetFormattedString();
            }
            if (record.Values.Any(v => v.Length > 0)) result.Add(record);
        }
        return result;
    }

    private static List<Dictionary<string, string>> ReadDocx(Stream stream)
    {
        string xml;
        try
        {
            using var zip = new ZipArchive(stream, ZipArchiveMode.Read, leaveOpen: true);
            var entry = zip.GetEntry("word/document.xml") ?? throw new BusinessRuleException("ملف Word غير صالح أو لا يحتوي على جدول بيانات");
            using var reader = new StreamReader(entry.Open());
            xml = reader.ReadToEnd();
        }
        catch (InvalidDataException)
        {
            throw new BusinessRuleException("ملف Word غير صالح أو لا يحتوي على جدول بيانات");
        }
        var rows = new List<List<string>>();
        foreach (Match tr in TableRow().Matches(xml))
        {
            var cells = TableCell().Matches(tr.Value)
                .Select(tc => System.Net.WebUtility.HtmlDecode(string.Concat(TextRun().Matches(tc.Value).Select(m => m.Groups[1].Value))).Trim())
                .ToList();
            if (cells.Any(c => c.Length > 0)) rows.Add(cells);
        }
        if (rows.Count < 2) throw new BusinessRuleException("لم يتم العثور على جدول يحتوي على صفوف بيانات في ملف Word");
        var headers = rows[0];
        var result = new List<Dictionary<string, string>>();
        foreach (var r in rows.Skip(1))
        {
            var record = new Dictionary<string, string>();
            for (var i = 0; i < headers.Count; i++)
            {
                if (headers[i].Length > 0) record[headers[i]] = i < r.Count ? r[i] : "";
            }
            if (record.Values.Any(v => v.Length > 0)) result.Add(record);
        }
        return result;
    }

    // ------------------------------------------------------------------ Modèles à télécharger

    private static TemplateData Template(string key) =>
        Resource.Templates.TryGetValue(key, out var t) ? t : throw new BusinessRuleException($"Modèle introuvable : {key}");

    public static (byte[] Content, string FileName) TemplateExcel(string key, string language)
    {
        var t = Template(key);
        var isAr = language == "ar";
        var rows = isAr ? t.SampleRowsAr : t.SampleRowsFr;
        var headers = rows.SelectMany(r => r.Select(p => p[0])).Distinct().ToList();
        var data = rows.Select(r => (IReadOnlyList<object?>)headers.Select(h => (object?)r.FirstOrDefault(p => p[0] == h)?[1]).ToList());
        return (ExcelTable.Build(isAr ? "نموذج_الاستيراد" : "Modele_Import", headers, data), $"{t.FileBaseName}_{language}.xlsx");
    }

    public static (byte[] Content, string FileName) TemplateWord(string key, string language)
    {
        var t = Template(key);
        var isAr = language == "ar";
        var rows = isAr ? t.SampleRowsAr : t.SampleRowsFr;
        var headers = rows.FirstOrDefault()?.Select(p => p[0]).ToList() ?? [];
        var data = rows.Select(r => headers.Select(h => r.FirstOrDefault(p => p[0] == h)?[1] ?? "").ToList()).ToList();
        return (WordTable(headers, data, isAr ? t.TitleAr : t.TitleFr), $"{t.FileBaseName}_{language}.docx");
    }

    /// <summary>downloadWord : document Word minimal avec un titre et un tableau à en-tête teal.</summary>
    public static byte[] WordTable(IReadOnlyList<string> headers, IEnumerable<IReadOnlyList<string>> rows, string title)
    {
        static string X(string? s) => SecurityElement.Escape(s ?? "") ?? "";
        var table = new StringBuilder("<w:tbl><w:tblPr><w:tblW w:w=\"5000\" w:type=\"pct\"/><w:tblBorders><w:top w:val=\"single\" w:sz=\"6\" w:space=\"0\" w:color=\"0F766E\"/><w:left w:val=\"single\" w:sz=\"6\" w:space=\"0\" w:color=\"0F766E\"/><w:bottom w:val=\"single\" w:sz=\"6\" w:space=\"0\" w:color=\"0F766E\"/><w:right w:val=\"single\" w:sz=\"6\" w:space=\"0\" w:color=\"0F766E\"/><w:insideH w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"CBD5E1\"/><w:insideV w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"CBD5E1\"/></w:tblBorders></w:tblPr>");
        table.Append("<w:tr><w:trPr><w:tblHeader/></w:trPr>");
        foreach (var h in headers)
        {
            table.Append($"<w:tc><w:tcPr><w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"0F766E\"/></w:tcPr><w:p><w:pPr><w:jc w:val=\"center\"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val=\"FFFFFF\"/><w:sz w:val=\"22\"/></w:rPr><w:t>{X(h)}</w:t></w:r></w:p></w:tc>");
        }
        table.Append("</w:tr>");
        foreach (var row in rows)
        {
            table.Append("<w:tr>");
            for (var i = 0; i < headers.Count; i++)
            {
                table.Append($"<w:tc><w:tcPr><w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"F8FAFC\"/></w:tcPr><w:p><w:r><w:rPr><w:sz w:val=\"20\"/></w:rPr><w:t>{X(i < row.Count ? row[i] : "")}</w:t></w:r></w:p></w:tc>");
            }
            table.Append("</w:tr>");
        }
        table.Append("</w:tbl>");

        var document = $"""
            <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
            <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
              <w:body>
                <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="30"/><w:color w:val="0F172A"/></w:rPr><w:t>{X(title)}</w:t></w:r></w:p>
                <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:sz w:val="18"/><w:color w:val="64748B"/></w:rPr><w:t>SIGMAT - Modèle officiel d'importation | نموذج رسمي للاستيراد</w:t></w:r></w:p>
                <w:p><w:r><w:t> </w:t></w:r></w:p>
                {table}
              </w:body>
            </w:document>
            """;
        using var output = new MemoryStream();
        using (var zip = new ZipArchive(output, ZipArchiveMode.Create, leaveOpen: true))
        {
            void Add(string path, string content)
            {
                using var writer = new StreamWriter(zip.CreateEntry(path).Open(), new UTF8Encoding(false));
                writer.Write(content);
            }
            Add("[Content_Types].xml", """
                <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
                <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
                  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
                  <Default Extension="xml" ContentType="application/xml"/>
                  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
                </Types>
                """);
            Add("_rels/.rels", """
                <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
                <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
                  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
                </Relationships>
                """);
            Add("word/document.xml", document);
        }
        return output.ToArray();
    }

    [GeneratedRegex(@"[_\s\-/]+")]
    private static partial Regex Separators();

    [GeneratedRegex(@"<w:tr[\s>][\s\S]*?</w:tr>")]
    private static partial Regex TableRow();

    [GeneratedRegex(@"<w:tc[\s>][\s\S]*?</w:tc>")]
    private static partial Regex TableCell();

    [GeneratedRegex(@"<w:t[^>]*>([^<]*)</w:t>")]
    private static partial Regex TextRun();
}
