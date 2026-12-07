using GEMI.SharedKernel.Export;
using GEMI.SharedKernel.Import;
using Microsoft.AspNetCore.Mvc;

namespace GEMI.Web.Controllers;

/// <summary>Centre d'importation (ex-/import) et ses modèles Excel / Word à télécharger.</summary>
public sealed class ImportController : Controller
{
    [HttpGet("/import")]
    public IActionResult Index() => View();

    /// <summary>downloadTemplateExcel(templateKey, language).</summary>
    [HttpGet("/import/template.xlsx")]
    public IActionResult TemplateExcel(string? key, string? lang)
    {
        var (content, fileName) = ImportFiles.TemplateExcel(key ?? "equipment_om", lang == "ar" ? "ar" : "fr");
        return File(content, ExcelTable.XlsxMime, fileName);
    }

    /// <summary>downloadTemplateWord(templateKey, language).</summary>
    [HttpGet("/import/template.docx")]
    public IActionResult TemplateWord(string? key, string? lang)
    {
        var (content, fileName) = ImportFiles.TemplateWord(key ?? "equipment_om", lang == "ar" ? "ar" : "fr");
        return File(content, ImportFiles.DocxMime, fileName);
    }
}
