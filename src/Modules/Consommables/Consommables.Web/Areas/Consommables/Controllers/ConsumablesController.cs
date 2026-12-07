using GEMI.Modules.Consommables.Core.Features.Stock;
using GEMI.Modules.Consommables.Web.Components;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Export;
using GEMI.SharedKernel.Import;
using Microsoft.AspNetCore.Mvc;

namespace GEMI.Modules.Consommables.Web.Areas.Consommables.Controllers;

/// <summary>Stock des consommables (ex-/consumables), rapport de consommation et modèles d'import.</summary>
[Area("Consommables")]
public sealed class ConsumablesController(IDispatcher dispatcher) : Controller
{
    [HttpGet("/consumables")]
    public IActionResult Index() => View();

    /// <summary>Rapport « Mouvements et rapports » filtré (ex-exportReport côté navigateur).</summary>
    [HttpGet("/consumables/report.xlsx")]
    public async Task<IActionResult> Report(string? search, string? categoryId, string? location, string? year, string? personnelId,
        string? positionId, string? jobPostId, string? documentNumber, string? articleId, string? lang)
    {
        var filter = new ConsumablesFilter(search, categoryId, location, year, personnelId, positionId, jobPostId, documentNumber, articleId);
        var data = await dispatcher.QueryAsync(new GetConsumablesPageQuery(filter));
        var language = lang == "ar" ? "ar" : "fr";
        var (headers, rows) = ConsumablesView.ReportRows(data.Movements, language);
        var file = $"LOGECI-Consommables-{DateTime.UtcNow:yyyy-MM-dd}.xlsx";
        return File(ExcelTable.Build(language == "ar" ? "الاستهلاك" : "Consommation", headers, rows), ExcelTable.XlsxMime, file);
    }

    /// <summary>Modèle Excel du modal d'import (mêmes trois lignes d'exemple que l'ancienne version).</summary>
    [HttpGet("/consumables/import/template.xlsx")]
    public IActionResult ImportTemplateExcel()
    {
        var (headers, rows) = ConsumablesView.ImportTemplate();
        return File(ExcelTable.Build("نموذج_استيراد_المستهلكات", headers, rows.Select(r => (IReadOnlyList<object?>)r.Cast<object?>().ToList())),
            ExcelTable.XlsxMime, "LOGECI_Modele_Import_Consommables.xlsx");
    }

    [HttpGet("/consumables/import/template.docx")]
    public IActionResult ImportTemplateWord(string? lang)
    {
        var (headers, rows) = ConsumablesView.ImportTemplate();
        var title = lang == "ar" ? "نموذج استيراد المواد المستهلكة (LOGECI)" : "Modèle d'importation des consommables (LOGECI)";
        var text = rows.Select(r => (IReadOnlyList<string>)r.Select(v => Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture) ?? "").ToList());
        return File(ImportFiles.WordTable(headers, text, title), ImportFiles.DocxMime, "LOGECI_Modele_Import_Consommables.docx");
    }
}
