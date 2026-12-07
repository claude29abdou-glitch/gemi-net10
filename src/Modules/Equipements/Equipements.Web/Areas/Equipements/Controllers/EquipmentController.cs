using GEMI.SharedKernel.Import;
using GEMI.Modules.Equipements.Core.Features.Registry;
using GEMI.Modules.Equipements.Web.Components;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Export;
using Microsoft.AspNetCore.Mvc;

namespace GEMI.Modules.Equipements.Web.Areas.Equipements.Controllers;

/// <summary>Inventaire du matériel (ex-/equipment) et son export Excel.</summary>
[Area("Equipements")]
public sealed class EquipmentController(IDispatcher dispatcher) : Controller
{
    [HttpGet("/equipment")]
    public IActionResult Index(string? logisticState, string? state, string? technicalState, string? categoryId, string? category,
        string? reformCandidates, string? reform, [FromQuery(Name = "action")] string? initialAction)
    {
        ViewBag.Action = initialAction;
        ViewBag.LogisticState = logisticState ?? state;
        ViewBag.TechnicalState = technicalState;
        ViewBag.CategoryId = categoryId ?? category;
        ViewBag.Reform = reformCandidates == "1" || reform == "1";
        return View();
    }

    /// <summary>Registre C1 complet filtré (ex-exportToExcel côté navigateur).</summary>
    [HttpGet("/equipment/export.xlsx")]
    public async Task<IActionResult> Export(string? search, string? categoryId, string? logisticState, string? technicalState,
        string? unitId, string? location, string? reformCandidates, string? sortBy, string? sortDirection, string? lang)
    {
        var reform = reformCandidates == "1";
        var filter = new EquipmentFilter(search, categoryId, logisticState, technicalState, unitId, location, reform,
            string.IsNullOrEmpty(sortBy) ? "created_at" : sortBy, sortDirection == "asc" ? "asc" : "desc");
        var result = await dispatcher.QueryAsync(new GetEquipmentListQuery(filter));
        var isAr = lang == "ar";
        var (headers, rows) = EquipmentView.ExportRows(result.Items, isAr);
        var sheet = reform ? (isAr ? "قائمة الخروج من الخدمة" : "Reforme_Materiel") : (isAr ? "سجل الجرد C1" : "Registre_Inventaire_C1");
        var file = $"{(reform ? "LOGECI-Reforme" : "LOGECI-Inventaire")}-{DateTime.Now:yyyy-MM-dd}.xlsx";
        return File(ExcelTable.Build(sheet, headers, rows), ExcelTable.XlsxMime, file);
    }

    /// <summary>Modèles d'import du matériel (downloadTemplateExcel / downloadTemplateWord de « equipment_om »).</summary>
    [HttpGet("/equipment/import/template.xlsx")]
    public IActionResult ImportTemplateExcel(string? lang)
    {
        var (content, fileName) = ImportFiles.TemplateExcel("equipment_om", lang == "fr" ? "fr" : "ar");
        return File(content, ExcelTable.XlsxMime, fileName);
    }

    [HttpGet("/equipment/import/template.docx")]
    public IActionResult ImportTemplateWord(string? lang)
    {
        var (content, fileName) = ImportFiles.TemplateWord("equipment_om", lang == "fr" ? "fr" : "ar");
        return File(content, ImportFiles.DocxMime, fileName);
    }
}
