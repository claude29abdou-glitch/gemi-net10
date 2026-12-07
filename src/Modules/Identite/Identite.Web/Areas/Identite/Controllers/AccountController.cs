using GEMI.Modules.Identite.Contracts;
using GEMI.Modules.Identite.Core.Features.ChangePassword;
using GEMI.Modules.Identite.Core.Features.Login;
using GEMI.Modules.Identite.Web.Areas.Identite.Models;
using GEMI.Modules.Identite.Web.Security;
using GEMI.Modules.Organisation.Contracts;
using GEMI.SharedKernel.Application;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace GEMI.Modules.Identite.Web.Areas.Identite.Controllers;

/// <summary>Connexion / déconnexion / changement de mot de passe (ex-/login et /api/auth/*).</summary>
[Area("Identite")]
public sealed class AccountController(IDispatcher dispatcher, IIdentiteApi identite, IOrganisationApi organisation) : Controller
{
    [AllowAnonymous]
    [HttpGet("/login")]
    public async Task<IActionResult> Login()
    {
        if (User.Identity?.IsAuthenticated == true) return Redirect("/");
        return View(await BuildModelAsync(new LoginViewModel()));
    }

    [AllowAnonymous]
    [HttpPost("/login")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Login(LoginViewModel model)
    {
        var ip = HttpContext.Connection.RemoteIpAddress?.ToString();
        var result = await dispatcher.SendAsync(new LoginCommand(model.Username, model.Password, ip));
        if (result.User is null)
        {
            Response.StatusCode = result.StatusCode;
            model.Error = result.Error;
            model.Password = null;
            return View(await BuildModelAsync(model));
        }

        await SessionSignIn.SignInAsync(HttpContext, result.User);
        return Redirect(result.User.MustChangePassword ? "/administration?changePassword=1" : "/");
    }

    [HttpPost("/logout")]
    [IgnoreAntiforgeryToken]
    public async Task<IActionResult> Logout()
    {
        await HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        return Redirect("/login");
    }

    /// <summary>JSON : utilisé par l'écran Administration (composant Blazor) pour renouveler le cookie après changement.</summary>
    [HttpPost("/api/auth/change-password")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> ChangePassword([FromForm] string? currentPassword, [FromForm] string? newPassword, [FromForm] string? confirmPassword,
        [FromForm] bool force = false)
    {
        try
        {
            var user = await dispatcher.SendAsync(new ChangePasswordCommand(currentPassword, newPassword, confirmPassword));
            // La session est liée au hash du mot de passe : nouveau cookie.
            await SessionSignIn.SignInAsync(HttpContext, user);
            if (force) return Redirect("/"); // mot de passe obligatoire défini : menu et droits relus avec la session débloquée
            TempData["PasswordChanged"] = true;
            return Redirect("/administration");
        }
        catch (BusinessRuleException ex)
        {
            TempData["PasswordError"] = ex.Message;
            return Redirect(force ? "/administration?changePassword=1" : "/administration");
        }
    }

    private async Task<LoginViewModel> BuildModelAsync(LoginViewModel model)
    {
        model.Organization = await organisation.GetProfileAsync();
        model.RequiresInitialSetup = (await identite.GetInstallationStatusAsync()).RequiresInitialSetup;
        return model;
    }
}
