using Microsoft.AspNetCore.Mvc;

namespace GEMI.Modules.Maintenance.Web.Areas.Maintenance.Controllers;

/// <summary>Dossiers de maintenance : dépôt, réparation interne, C7 externe, irréparable (ex-/maintenance).</summary>
[Area("Maintenance")]
public sealed class MaintenanceController : Controller
{
    [HttpGet("/maintenance")]
    public IActionResult Index(string? equipmentId)
    {
        ViewBag.EquipmentId = equipmentId;
        return View();
    }
}
