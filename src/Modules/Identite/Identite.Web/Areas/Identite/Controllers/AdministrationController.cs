using GEMI.Modules.Identite.Core.Features.Users;
using GEMI.Modules.Identite.Core.Maintenance;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Security;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;

namespace GEMI.Modules.Identite.Web.Areas.Identite.Controllers;

/// <summary>Utilisateurs, sécurité, audit, sauvegardes et réseau (ex-/administration) et téléchargement de la base.</summary>
[Area("Identite")]
public sealed class AdministrationController(IDispatcher dispatcher, ICurrentUser currentUser, IAntiforgery antiforgery) : Controller
{
    [HttpGet("/administration")]
    public async Task<IActionResult> Index(bool changePassword = false, string? tab = null)
    {
        ViewBag.ForcePasswordChange = changePassword;
        ViewBag.IsAdmin = currentUser.IsAdmin();
        ViewBag.Tab = tab;
        ViewBag.AntiforgeryToken = antiforgery.GetAndStoreTokens(HttpContext).RequestToken;
        ViewBag.PasswordError = TempData["PasswordError"] as string;
        ViewBag.PasswordChanged = TempData["PasswordChanged"] is true;
        var users = await dispatcher.QueryAsync(new GetUsersQuery());
        ViewBag.HasPassword = users.FirstOrDefault(u => u.Id == currentUser.UserId)?.HasPassword ?? true;
        return View();
    }

    /// <summary>GET /api/settings/backup/download : copie cohérente de la base, téléchargée en .db (administrateur).</summary>
    [HttpGet("/api/settings/backup/download")]
    public async Task<IActionResult> DownloadBackup()
    {
        try
        {
            var content = await dispatcher.RunAsync(sp => sp.GetRequiredService<DatabaseAdministration>().SnapshotAsync());
            return File(content, "application/octet-stream", $"logeci-database-{DateTime.UtcNow:yyyy-MM-dd}.db");
        }
        catch (BusinessRuleException ex)
        {
            return StatusCode(ex.StatusCode, new { error = ex.Message });
        }
    }
}
