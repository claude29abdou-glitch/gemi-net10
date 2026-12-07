namespace GEMI.Modules.Identite.Contracts.Dtos;

/// <summary>Utilisateur de la session (ex-réponse de /api/auth/me).</summary>
public sealed record SessionUserDto(
    string UserId,
    string Username,
    string DisplayName,
    string Role,
    bool MustChangePassword,
    bool HasPassword,
    string CredentialStamp);

/// <summary>État de première installation, affiché sur la page de connexion.</summary>
public sealed record InstallationStatusDto(bool RequiresInitialSetup, bool ClientInstallReady);
