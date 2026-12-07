using System.Security.Claims;
using GEMI.SharedKernel.Application;
using GEMI.SharedUI.Localization;
using Microsoft.AspNetCore.Components.Authorization;
using Microsoft.AspNetCore.Components.Server.Circuits;

namespace GEMI.Web.Security;

/// <summary>
/// À l'ouverture d'un circuit Blazor (composants interactifs des pages), recopie l'utilisateur connecté
/// et la langue dans la portée du circuit, qui n'a plus accès à la requête HTTP ensuite.
/// </summary>
public sealed class CircuitContextHandler(
    AuthenticationStateProvider authentication,
    CurrentUserAccessor currentUser,
    LanguageState language,
    IHttpContextAccessor httpContextAccessor) : CircuitHandler
{
    public override async Task OnCircuitOpenedAsync(Circuit circuit, CancellationToken cancellationToken)
    {
        var state = await authentication.GetAuthenticationStateAsync();
        var user = state.User;
        var http = httpContextAccessor.HttpContext;
        if (user.Identity?.IsAuthenticated == true)
        {
            currentUser.Set(user.FindFirstValue(GemiClaims.UserId), user.Identity.Name, user.FindFirstValue(GemiClaims.DisplayName),
                user.FindFirstValue(GemiClaims.Role), http?.Connection.RemoteIpAddress?.ToString());
        }
        language.InitializeFrom(http);
    }
}
