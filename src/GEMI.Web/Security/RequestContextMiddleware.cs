using System.Security.Claims;
using GEMI.Modules.Organisation.Contracts;
using GEMI.SharedKernel.Application;
using GEMI.SharedUI.Localization;

namespace GEMI.Web.Security;

/// <summary>
/// Alimente, pour la requête, l'utilisateur courant (<see cref="ICurrentUser"/>) et la langue de l'interface.
/// Une session qui doit encore changer de mot de passe n'accède qu'à l'écran de changement (comme l'ancienne version).
/// </summary>
public sealed class RequestContextMiddleware(RequestDelegate next)
{
    private static readonly string[] AllowedWhilePasswordChangeRequired =
        ["/administration", "/logout", "/login", "/_blazor", "/_framework", "/css", "/js", "/fonts", "/images", "/api/auth"];

    public async Task InvokeAsync(HttpContext context, CurrentUserAccessor currentUser, LanguageState language, IOrganisationApi organisation)
    {
        var user = context.User;
        if (user.Identity?.IsAuthenticated == true)
        {
            currentUser.Set(user.FindFirstValue(GemiClaims.UserId), user.Identity.Name, user.FindFirstValue(GemiClaims.DisplayName),
                user.FindFirstValue(GemiClaims.Role), context.Connection.RemoteIpAddress?.ToString());

            var path = context.Request.Path;
            if (user.MustChange() && !AllowedWhilePasswordChangeRequired.Any(p => path.StartsWithSegments(p)) && path != "/favicon.ico")
            {
                if (path.StartsWithSegments("/api"))
                {
                    context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                    return;
                }
                context.Response.Redirect("/administration?changePassword=1");
                return;
            }
        }
        else
        {
            currentUser.Set(null, null, null, null, context.Connection.RemoteIpAddress?.ToString());
        }

        if (!context.Request.Cookies.ContainsKey(LanguageState.CookieName) && !IsStatic(context.Request.Path))
        {
            // Pas encore de choix : langue par défaut de l'établissement, mémorisée pour le circuit Blazor.
            var profile = await organisation.GetProfileAsync();
            language.InitializeFrom(context, profile?.LanguageCode);
            context.Response.Cookies.Append(LanguageState.CookieName, language.Language,
                new CookieOptions { Path = "/", MaxAge = TimeSpan.FromDays(365), SameSite = SameSiteMode.Lax });
        }
        else
        {
            language.InitializeFrom(context);
        }

        await next(context);
    }

    private static bool IsStatic(PathString path) =>
        path.StartsWithSegments("/_framework") || path.StartsWithSegments("/_blazor") || path.StartsWithSegments("/css")
        || path.StartsWithSegments("/js") || path.StartsWithSegments("/fonts") || path.StartsWithSegments("/images");
}
