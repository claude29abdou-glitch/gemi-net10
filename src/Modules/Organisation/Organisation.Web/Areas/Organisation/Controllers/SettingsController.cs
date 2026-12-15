using GEMI.Modules.Organisation.Core.Features.Settings;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Security;
using Microsoft.AspNetCore.Mvc;

namespace GEMI.Modules.Organisation.Web.Areas.Organisation.Controllers;

/// <summary>Structures, services et paramètres (ex-/settings) et ses exports.</summary>
[Area("Organisation")]
public sealed class SettingsController(IDispatcher dispatcher, ICurrentUser currentUser) : Controller
{
    [HttpGet("/settings")]
    public IActionResult Index(string? tab)
    {
        ViewBag.Tab = tab;
        return View();
    }

    /// <summary>Liste des structures et du personnel (Excel 3 feuilles), ex-downloadStructuresAndPersonnelExcel.</summary>
    [HttpGet("/settings/export/structures.xlsx")]
    public async Task<IActionResult> StructuresExcel(string? lang)
    {
        var data = await dispatcher.QueryAsync(new GetSettingsPageQuery(currentUser.IsAdmin()));
        var language = lang == "ar" ? "ar" : "fr";
        return File(StructuresExport.StructuresAndPersonnelExcel(data.Structures, data.Personnel, language == "ar"), StructuresExport.XlsxMime,
            $"SIGMAT_Structures_Personnel_{DateTime.Now:yyyy-MM-dd}_{language}.xlsx");
    }

    [HttpGet("/settings/export/structures.docx")]
    public async Task<IActionResult> StructuresWord(string? lang)
    {
        var data = await dispatcher.QueryAsync(new GetSettingsPageQuery(currentUser.IsAdmin()));
        var language = lang == "ar" ? "ar" : "fr";
        return File(StructuresExport.StructuresWord(data.Structures, language == "ar"), StructuresExport.DocxMime,
            $"SIGMAT_Structures_Personnel_{DateTime.Now:yyyy-MM-dd}_{language}.docx");
    }

    [HttpGet("/settings/export/template")]
    public IActionResult Template(string? lang)
    {
        var language = lang == "ar" ? "ar" : "fr";
        return File(StructuresExport.TemplateExcel(language == "ar"), StructuresExport.XlsxMime,
            $"SIGMAT_Modele_Vierge_Structures_Personnel_{language}.xlsx");
    }
}
