using Microsoft.AspNetCore.Mvc;

namespace GEMI.Modules.Equipements.Web.Areas.Equipements.Controllers;

/// <summary>États de sortie (ex-/reports?type=) : PDF, impression et Excel des situations du parc et des consommables.</summary>
[Area("Equipements")]
public sealed class ReportsController : Controller
{
    [HttpGet("/reports")]
    public IActionResult Index(string? type)
    {
        ViewBag.Type = type;
        return View();
    }
}
