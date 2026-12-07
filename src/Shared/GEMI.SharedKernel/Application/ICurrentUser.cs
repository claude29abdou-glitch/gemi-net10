namespace GEMI.SharedKernel.Application;

/// <summary>Utilisateur connecté (session cookie). Vide hors requête authentifiée.</summary>
public interface ICurrentUser
{
    string? UserId { get; }
    string? Username { get; }
    string? DisplayName { get; }
    string? Role { get; }
    string? IpAddress { get; }
    bool IsAuthenticated => !string.IsNullOrEmpty(UserId);
}

/// <summary>
/// Implémentation portée : alimentée par le HttpContext (MVC) ou par l'état d'authentification
/// du circuit Blazor, puis recopiée par le <see cref="Dispatcher"/> dans chaque portée d'opération.
/// </summary>
public sealed class CurrentUserAccessor : ICurrentUser
{
    public string? UserId { get; private set; }
    public string? Username { get; private set; }
    public string? DisplayName { get; private set; }
    public string? Role { get; private set; }
    public string? IpAddress { get; private set; }

    public void Set(string? userId, string? username, string? displayName, string? role, string? ipAddress)
    {
        UserId = userId;
        Username = username;
        DisplayName = displayName;
        Role = role;
        IpAddress = ipAddress;
    }

    public void CopyFrom(ICurrentUser other) =>
        Set(other.UserId, other.Username, other.DisplayName, other.Role, other.IpAddress);
}
