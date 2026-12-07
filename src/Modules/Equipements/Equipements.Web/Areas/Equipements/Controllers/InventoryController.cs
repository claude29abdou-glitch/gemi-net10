using Microsoft.AspNetCore.Mvc;

namespace GEMI.Modules.Equipements.Web.Areas.Equipements.Controllers;

/// <summary>Inventaire magasin / matériel distribué (ex-/inventory?category=&amp;type=&amp;family=).</summary>
[Area("Equipements")]
public sealed class InventoryController : Controller
{
    [HttpGet("/inventory")]
    public IActionResult Index(string? category, string? type, string? family)
    {
        ViewBag.Category = category == "distributed" ? "distributed" : "magasin";
        ViewBag.Type = type == "consumables" ? "consumables" : "equipment";
        ViewBag.Family = string.IsNullOrWhiteSpace(family) ? "all" : family;
        return View();
    }
}
