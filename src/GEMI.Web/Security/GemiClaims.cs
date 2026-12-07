using System.Security.Claims;
using GEMI.Modules.Identite.Contracts.Dtos;

namespace GEMI.Web.Security;

/// <summary>Contenu du cookie de session « gemi_session » (12 h, comme l'ancienne version).</summary>
public static class GemiClaims
{
    public const string UserId = "gemi:uid";
    public const string DisplayName = "gemi:display";
    public const string Role = ClaimTypes.Role;
    public const string MustChangePassword = "gemi:mustChange";
    public const string CredentialStamp = "gemi:stamp";

    public static ClaimsPrincipal ToPrincipal(SessionUserDto user, string scheme) =>
        new(new ClaimsIdentity(
        [
            new Claim(UserId, user.UserId),
            new Claim(ClaimTypes.Name, user.Username),
            new Claim(DisplayName, user.DisplayName),
            new Claim(Role, user.Role),
            new Claim(MustChangePassword, user.MustChangePassword ? "1" : "0"),
            new Claim(CredentialStamp, user.CredentialStamp),
        ], scheme, ClaimTypes.Name, Role));

    public static bool MustChange(this ClaimsPrincipal principal) => principal.FindFirstValue(MustChangePassword) == "1";
}
