using System.Security.Claims;
using GEMI.Modules.Identite.Contracts.Dtos;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Http;

namespace GEMI.Modules.Identite.Web.Security;

/// <summary>Émission du cookie de session (mêmes revendications que celles lues par le host).</summary>
public static class SessionSignIn
{
    public static Task SignInAsync(HttpContext http, SessionUserDto user)
    {
        var principal = new ClaimsPrincipal(new ClaimsIdentity(
        [
            new Claim("gemi:uid", user.UserId),
            new Claim(ClaimTypes.Name, user.Username),
            new Claim("gemi:display", user.DisplayName),
            new Claim(ClaimTypes.Role, user.Role),
            new Claim("gemi:mustChange", user.MustChangePassword ? "1" : "0"),
            new Claim("gemi:stamp", user.CredentialStamp),
        ], CookieAuthenticationDefaults.AuthenticationScheme, ClaimTypes.Name, ClaimTypes.Role));
        return http.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, principal);
    }
}
