using GEMI.Modules.Acquisitions.Core.Features.Attachments;
using GEMI.SharedKernel.Application;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Net.Http.Headers;

namespace GEMI.Modules.Acquisitions.Web.Areas.Acquisitions.Controllers;

/// <summary>Acquisitions : ordres de mouvement, C11, bons de sortie et bons de commande (ex-/acquisitions).</summary>
[Area("Acquisitions")]
public sealed class AcquisitionsController(IDispatcher dispatcher) : Controller
{
    [HttpGet("/acquisitions")]
    public IActionResult Index(string? tab)
    {
        ViewBag.Tab = tab;
        return View();
    }

    /// <summary>
    /// GET /uploads/acquisitions/{name} : document scanné enregistré, affiché (ou téléchargé avec ?download), en gardant
    /// les adresses historiques. Seuls les fichiers déclarés comme pièces jointes sont servis.
    /// </summary>
    [HttpGet("/uploads/acquisitions/{name}")]
    public async Task<IActionResult> Attachment(string name)
    {
        try
        {
            var file = await dispatcher.QueryAsync(new GetAttachmentFileQuery(name));
            if (file is null) return NotFound(new { error = "الملف المرفق غير موجود" });
            var download = Request.Query.ContainsKey("download");
            var disposition = new ContentDispositionHeaderValue(download ? "attachment" : "inline");
            disposition.SetHttpFileName(file.FileName);
            Response.Headers[HeaderNames.ContentDisposition] = disposition.ToString();
            Response.Headers[HeaderNames.CacheControl] = "private, no-store";
            Response.Headers["X-Content-Type-Options"] = "nosniff";
            return PhysicalFile(file.Path, file.ContentType);
        }
        catch (BusinessRuleException ex)
        {
            return StatusCode(ex.StatusCode, new { error = ex.Message });
        }
    }
}
