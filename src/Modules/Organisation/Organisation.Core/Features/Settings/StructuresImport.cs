using System.Text.RegularExpressions;
using ClosedXML.Excel;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using GEMI.SharedKernel.Text;

namespace GEMI.Modules.Organisation.Core.Features.Settings;

/// <summary>Ligne lue dans le modèle Excel des structures (ex-mapStructureRows de lib/structures-import.js).</summary>
public sealed class StructureImportRow
{
    public int Line { get; set; }
    public string? Code { get; set; }
    public string? NameAr { get; set; }
    public string? NameFr { get; set; }
    public string? ParentCode { get; set; }
    public string? IsAccountingEntity { get; set; }
    public string? Observations { get; set; }
}

public static partial class StructuresImportReader
{
    private static readonly Dictionary<string, string[]> Aliases = new()
    {
        ["code"] = ["رمز المصلحة", "رمز الهيكل", "رمز الهيكل / المصلحة", "الرمز", "code structure", "code"],
        ["name_ar"] = ["التسمية بالعربية", "الاسم بالعربية", "nom arabe", "désignation (arabe)", "designation arabe"],
        ["name_fr"] = ["التسمية بالفرنسية", "الاسم بالفرنسية", "nom francais", "désignation (français)", "designation francais"],
        ["parent_code"] = ["رمز المصلحة الأعلى", "رمز الهيكل الأعلى", "رمز المصلحة الام", "code structure parente", "code parent"],
        ["is_accounting_entity"] = ["جهة محاسبية نعم لا", "جهة محاسبية", "entite comptable oui non", "entité comptable"],
        ["observations"] = ["ملاحظات ووصف", "ملاحظات", "observations"],
    };

    private static readonly Dictionary<string, string> Lookup = Aliases
        .SelectMany(kv => kv.Value.Select(alias => (Key: CleanHeader(alias), Field: kv.Key)))
        .GroupBy(x => x.Key).ToDictionary(g => g.Key, g => g.First().Field);

    /// <summary>normalizeKey de lib/import-templates.js.</summary>
    public static string NormalizeKey(string? text)
    {
        var s = (text ?? "").Trim().ToLowerInvariant();
        s = Separators().Replace(s, " ");
        s = Regex.Replace(s, "[أإآ]", "ا").Replace('ة', 'ه').Replace('ى', 'ي');
        s = Regex.Replace(s, "[éèêë]", "e");
        s = Regex.Replace(s, "[àâä]", "a");
        s = Regex.Replace(s, "[îï]", "i");
        s = Regex.Replace(s, "[ôö]", "o");
        s = Regex.Replace(s, "[ùûü]", "u");
        return s.Replace('ç', 'c').Trim();
    }

    private static string CleanHeader(string header) => NormalizeKey(header.Replace("*", "")).Trim();

    [GeneratedRegex(@"[_\s\-/]+")]
    private static partial Regex Separators();

    /// <summary>Lit la première feuille : la ligne 1 porte les en-têtes (arabe ou français).</summary>
    public static IReadOnlyList<StructureImportRow> Read(Stream stream)
    {
        using var workbook = new XLWorkbook(stream);
        var sheet = workbook.Worksheets.First();
        var used = sheet.RangeUsed();
        if (used is null) return [];
        var firstRow = used.FirstRow().RowNumber();
        var lastRow = used.LastRow().RowNumber();
        var lastColumn = used.LastColumn().ColumnNumber();

        var columns = new Dictionary<int, string>();
        for (var c = 1; c <= lastColumn; c++)
        {
            if (Lookup.TryGetValue(CleanHeader(sheet.Cell(firstRow, c).GetFormattedString()), out var field)) columns[c] = field;
        }
        if (lastRow > firstRow && !columns.ContainsValue("code"))
        {
            throw new BusinessRuleException("عمود «رمز_المصلحة» غير موجود في الورقة الأولى من الملف — Colonne « Code_Structure » introuvable");
        }

        var rows = new List<StructureImportRow>();
        for (var r = firstRow + 1; r <= lastRow; r++)
        {
            var row = new StructureImportRow { Line = r - firstRow + 1 };
            foreach (var (c, field) in columns)
            {
                var value = sheet.Cell(r, c).GetFormattedString().Trim();
                switch (field)
                {
                    case "code": row.Code = value; break;
                    case "name_ar": row.NameAr = value; break;
                    case "name_fr": row.NameFr = value; break;
                    case "parent_code": row.ParentCode = value; break;
                    case "is_accounting_entity": row.IsAccountingEntity = value; break;
                    case "observations": row.Observations = value; break;
                }
            }
            if (!string.IsNullOrEmpty(row.Code) || !string.IsNullOrEmpty(row.NameAr) || !string.IsNullOrEmpty(row.NameFr)) rows.Add(row);
        }
        return rows;
    }
}

public sealed record StructuresImportSummary(int Total, int Create, int Update, int Skip, int Errors);

public sealed record StructuresImportReportRow(int Line, string Code, string? NameAr, string? NameFr, string? ParentCode, string Status, IReadOnlyList<string> Errors);

public sealed record StructuresImportReport(
    bool Success, bool DryRun, string Mode, StructuresImportSummary Summary, IReadOnlyList<StructuresImportReportRow> Rows,
    string? Error = null, string? Message = null);

/// <param name="Mode">skip : ignorer les codes existants ; update : les mettre à jour.</param>
public sealed record ImportStructuresCommand(IReadOnlyList<StructureImportRow> Rows, string Mode, bool DryRun) : ICommand<StructuresImportReport>;

/// <summary>Création / mise à jour en bloc, tout ou rien (ex-importStructures de lib/structures-import-server.js).</summary>
internal sealed class ImportStructuresHandler(IDbSession db, ICurrentUser user, IAuditLog audit, ReferenceFreezer freezer)
    : ICommandHandler<ImportStructuresCommand, StructuresImportReport>
{
    private static readonly HashSet<string> Yes = ["نعم", "oui", "yes", "o", "y", "1", "true", "x"];
    private static readonly HashSet<string> No = ["لا", "non", "no", "n", "0", "false"];

    private sealed record Existing(string Id, string Code, string? ParentId, bool IsAccountingEntity);

    private sealed class Row
    {
        public int Line;
        public string Code = "";
        public string? NameAr, NameFr, ParentCode, Observations;
        public bool? Accounting;
        public bool AccountingInvalid;
        public Existing? Existing;
        public string Status = "create";
        public List<string> Errors = [];
    }

    public async Task<StructuresImportReport> HandleAsync(ImportStructuresCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandAdministrationAdmin();
        var mode = command.Mode == "update" ? "update" : "skip";
        var input = command.Rows;
        if (input.Count == 0) throw new BusinessRuleException("Le fichier ne contient aucune structure");
        if (input.Count > 2000) throw new BusinessRuleException("Maximum 2000 structures par importation");

        var existing = await db.QueryAsync<Existing>("SELECT id, code, parent_id, is_accounting_entity FROM organizational_units");
        var byCode = existing.GroupBy(u => u.Code.Trim().ToUpperInvariant()).ToDictionary(g => g.Key, g => g.First());
        var byId = existing.ToDictionary(u => u.Id);

        var rows = input.Select((raw, index) =>
        {
            var accountingText = (raw.IsAccountingEntity ?? "").Trim().ToLowerInvariant();
            var row = new Row
            {
                Line = raw.Line > 0 ? raw.Line : index + 2,
                Code = SettingsAccess.Clean(raw.Code)?.ToUpperInvariant() ?? "",
                NameAr = SettingsAccess.Clean(raw.NameAr),
                NameFr = SettingsAccess.Clean(raw.NameFr),
                ParentCode = SettingsAccess.Clean(raw.ParentCode)?.ToUpperInvariant(),
                Observations = SettingsAccess.Clean(raw.Observations),
                Accounting = accountingText == "" ? null : Yes.Contains(accountingText) ? true : No.Contains(accountingText) ? false : null,
                AccountingInvalid = accountingText != "" && !Yes.Contains(accountingText) && !No.Contains(accountingText),
            };
            row.Existing = row.Code != "" ? byCode.GetValueOrDefault(row.Code) : null;
            row.Status = row.Existing is not null ? (mode == "update" ? "update" : "skip") : "create";
            return row;
        }).ToList();

        var fileCodes = new Dictionary<string, int>();
        foreach (var row in rows)
        {
            if (row.Code == "") row.Errors.Add("الرمز إلزامي — Code obligatoire");
            if (row.NameAr is null && row.NameFr is null) row.Errors.Add("التسمية إلزامية — Désignation obligatoire");
            if (row.AccountingInvalid) row.Errors.Add("قيمة «جهة محاسبية» يجب أن تكون نعم أو لا — Oui/Non attendu");
            if (row.Code != "" && fileCodes.TryGetValue(row.Code, out var firstLine)) row.Errors.Add($"رمز مكرر في الملف (السطر {firstLine}) — Code en double");
            else if (row.Code != "") fileCodes[row.Code] = row.Line;
        }

        // Parent final de chaque code après import (les lignes écrites l'emportent sur la base).
        var written = rows.Where(r => r.Status != "skip" && r.Code != "").ToList();
        var finalParent = existing.GroupBy(u => u.Code.Trim().ToUpperInvariant()).ToDictionary(g => g.Key,
            g => g.First().ParentId is { } p && byId.TryGetValue(p, out var parent) ? parent.Code.ToUpperInvariant() : null);
        foreach (var row in written) finalParent[row.Code] = row.ParentCode;

        foreach (var row in written)
        {
            if (row.ParentCode is not null)
            {
                if (row.ParentCode == row.Code) row.Errors.Add("لا يمكن أن تكون المصلحة أماً لنفسها — Parent = elle-même");
                else if (!fileCodes.ContainsKey(row.ParentCode) && !byCode.ContainsKey(row.ParentCode))
                {
                    row.Errors.Add($"المصلحة الأم {row.ParentCode} غير موجودة — Parent introuvable");
                }
            }
            var seen = new HashSet<string> { row.Code };
            var cursor = finalParent.GetValueOrDefault(row.Code);
            while (cursor is not null)
            {
                if (!seen.Add(cursor)) { row.Errors.Add("حلقة في التسلسل الهرمي — Boucle hiérarchique"); break; }
                cursor = finalParent.GetValueOrDefault(cursor);
            }
            if (row.Status == "update" && row.Accounting == false && row.Existing!.IsAccountingEntity
                && await db.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM warehouses WHERE organizational_unit_id = @Id", new { row.Existing.Id }) > 0)
            {
                row.Errors.Add("هذه المصلحة تسير مخازن ولا يمكن إلغاء صفتها المحاسبية — Gère des magasins");
            }
        }

        var summary = new StructuresImportSummary(rows.Count, rows.Count(r => r.Status == "create"), rows.Count(r => r.Status == "update"),
            rows.Count(r => r.Status == "skip"), rows.Count(r => r.Errors.Count > 0));
        var report = new StructuresImportReport(summary.Errors == 0, command.DryRun, mode, summary,
            rows.Select(r => new StructuresImportReportRow(r.Line, r.Code, r.NameAr, r.NameFr, r.ParentCode, r.Status, r.Errors)).ToList());
        if (summary.Errors > 0) return report with { Error = $"{summary.Errors} سطر يحتوي على أخطاء — aucune donnée enregistrée" };
        if (command.DryRun || written.Count == 0) return report;

        if (summary.Update > 0) await freezer.FreezeAsync();
        var ids = existing.GroupBy(u => u.Code.Trim().ToUpperInvariant()).ToDictionary(g => g.Key, g => g.First().Id);
        // Passe 1 : les structures elles-mêmes ; passe 2 : les rattachements, une fois tous les id connus.
        foreach (var row in written)
        {
            if (row.Status == "create")
            {
                var id = Ids.New("unit");
                ids[row.Code] = id;
                await db.ExecuteAsync("""
                    INSERT INTO organizational_units (id, code, name, name_fr, name_ar, observations, is_accounting_entity, is_active)
                    VALUES (@id, @Code, @name, @NameFr, @NameAr, @Observations, @accounting, 1)
                    """, new { id, row.Code, name = row.NameFr ?? row.NameAr, row.NameFr, row.NameAr, row.Observations, accounting = row.Accounting ?? false });
            }
            else
            {
                await db.ExecuteAsync("""
                    UPDATE organizational_units SET name = @name, name_fr = COALESCE(@NameFr, name_fr), name_ar = COALESCE(@NameAr, name_ar),
                      observations = COALESCE(@Observations, observations), is_accounting_entity = COALESCE(@Accounting, is_accounting_entity),
                      is_active = 1, archived_at = NULL, updated_at = CURRENT_TIMESTAMP
                    WHERE id = @id
                    """, new { name = row.NameFr ?? row.NameAr, row.NameFr, row.NameAr, row.Observations, row.Accounting, id = row.Existing!.Id });
            }
        }
        foreach (var row in written)
        {
            await db.ExecuteAsync("UPDATE organizational_units SET parent_id = @parentId WHERE id = @id",
                new { parentId = row.ParentCode is null ? null : ids.GetValueOrDefault(row.ParentCode), id = ids[row.Code] });
        }
        await audit.WriteAsync(user.UserId, "IMPORT_STRUCTURES", "OrganizationalUnit", null,
            new { mode, total = summary.Total, create = summary.Create, update = summary.Update, skip = summary.Skip, errors = summary.Errors });
        return report with { Message = $"تم إنشاء {summary.Create} وتحديث {summary.Update} مصلحة" };
    }
}
