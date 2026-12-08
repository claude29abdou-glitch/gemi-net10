using GEMI.Modules.Identite.Contracts;
using GEMI.SharedKernel.Application;
using Microsoft.AspNetCore.Mvc;

namespace GEMI.Web.Controllers;

/// <summary>Scripts SQL Server à télécharger (ex-/api/sqlserver/download), réservés à l'administrateur.</summary>
public sealed class SqlServerController(ISqlServerSyncApi sync) : Controller
{
    /// <summary>type : bundle (zip), full, clean, ps1, bat, guide ; dbname : nom de la base cible (GEMI par défaut).</summary>
    [HttpGet("/api/sqlserver/download")]
    public async Task<IActionResult> Download(string? type, string? dbname)
    {
        try
        {
            var file = await sync.DownloadAsync(type ?? "bundle", dbname);
            Response.Headers.CacheControl = "no-store";
            return File(file.Content, file.ContentType, file.FileName);
        }
        catch (BusinessRuleException ex)
        {
            return StatusCode(ex.StatusCode, new { error = ex.Message });
        }
    }
}
