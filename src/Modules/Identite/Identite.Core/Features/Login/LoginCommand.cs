using GEMI.Modules.Identite.Contracts.Dtos;
using GEMI.SharedKernel.Application;

namespace GEMI.Modules.Identite.Core.Features.Login;

public sealed record LoginCommand(string? Username, string? Password, string? IpAddress) : ICommand<LoginResult>;

/// <summary>Succès : <see cref="User"/> renseigné. Échec : <see cref="Error"/> et code HTTP d'origine (400/401/403/429).</summary>
public sealed record LoginResult(SessionUserDto? User, string? Error, int StatusCode)
{
    public static LoginResult Fail(string error, int status) => new(null, error, status);
}
