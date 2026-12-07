using GEMI.Modules.Identite.Contracts;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;

namespace GEMI.Web.Security;

/// <summary>
/// À chaque requête, la session est revalidée en base (compte actif, mot de passe inchangé),
/// comme getCurrentSession() dans lib/auth.js. Les requêtes d'API reçoivent 401 au lieu d'une redirection.
/// </summary>
public sealed class SessionCookieEvents : CookieAuthenticationEvents
{
    public override async Task ValidatePrincipal(CookieValidatePrincipalContext context)
    {
        var userId = context.Principal?.FindFirst(GemiClaims.UserId)?.Value;
        var stamp = context.Principal?.FindFirst(GemiClaims.CredentialStamp)?.Value;
        if (userId is null || stamp is null)
        {
            await Reject(context);
            return;
        }

        var api = context.HttpContext.RequestServices.GetRequiredService<IIdentiteApi>();
        var user = await api.ValidateSessionAsync(userId, stamp);
        if (user is null)
        {
            await Reject(context);
            return;
        }

        if (user.MustChangePassword != context.Principal!.MustChange() || user.Role != context.Principal!.FindFirst(GemiClaims.Role)?.Value)
        {
            context.ReplacePrincipal(GemiClaims.ToPrincipal(user, context.Scheme.Name));
            context.ShouldRenew = true;
        }
    }

    private static async Task Reject(CookieValidatePrincipalContext context)
    {
        context.RejectPrincipal();
        await context.HttpContext.SignOutAsync(context.Scheme.Name);
    }

    public override Task RedirectToLogin(RedirectContext<CookieAuthenticationOptions> context)
    {
        if (context.Request.Path.StartsWithSegments("/api"))
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return Task.CompletedTask;
        }
        return base.RedirectToLogin(context);
    }
}
