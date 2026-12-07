using GEMI.Modules.Identite.Contracts.Dtos;

namespace GEMI.Modules.Identite.Contracts;

/// <summary>API publique du module Identite pour les autres modules et le host.</summary>
public interface IIdentiteApi
{
    /// <summary>Relit l'utilisateur et vérifie que la session est toujours valable (compte actif, mot de passe inchangé).</summary>
    Task<SessionUserDto?> ValidateSessionAsync(string userId, string credentialStamp);

    Task<InstallationStatusDto> GetInstallationStatusAsync();

    /// <summary>Noms affichés des utilisateurs (pour les colonnes « acteur » des historiques).</summary>
    Task<IReadOnlyDictionary<string, string>> GetDisplayNamesAsync(IEnumerable<string> userIds);

    /// <summary>Nouvelle saisie du mot de passe avant une opération sensible (suppression sécurisée d'un document).</summary>
    Task<bool> VerifyPasswordAsync(string userId, string password);
}
