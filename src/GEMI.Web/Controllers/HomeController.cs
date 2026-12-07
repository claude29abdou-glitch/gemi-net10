using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace GEMI.Web.Controllers;

public sealed class HomeController : Controller
{
    /// <summary>Tableau de bord (ex-page « / »).</summary>
    [HttpGet("/")]
    public IActionResult Index() => View();

    [AllowAnonymous]
    [Route("/Home/Error")]
    public IActionResult Error(int? code)
    {
        ViewBag.Code = code ?? 500;
        return View();
    }
}
