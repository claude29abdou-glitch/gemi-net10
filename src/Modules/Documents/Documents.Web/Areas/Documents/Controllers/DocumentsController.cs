using Microsoft.AspNetCore.Mvc;

namespace GEMI.Modules.Documents.Web.Areas.Documents.Controllers;

/// <summary>Documents comptables C12 / C11 / C7 et journal C13 (ex-/documents).</summary>
[Area("Documents")]
public sealed class DocumentsController : Controller
{
    [HttpGet("/documents")]
    public IActionResult Index(string? type, string? docId, [FromQuery(Name = "action")] string? requestedAction,
        string? scope, string? categoryId, string? categoryLabel, string? kind)
    {
        ViewBag.Type = type;
        ViewBag.DocId = docId;
        ViewBag.Action = requestedAction;
        ViewBag.Scope = scope;
        ViewBag.CategoryId = categoryId;
        ViewBag.CategoryLabel = categoryLabel;
        ViewBag.Kind = kind;
        return View();
    }
}
