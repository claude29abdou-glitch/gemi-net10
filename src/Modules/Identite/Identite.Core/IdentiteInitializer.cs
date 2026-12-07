using GEMI.SharedKernel.Modules;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Identite.Core;

/// <summary>
/// Compte initial « admin » avec mot de passe VIDE : la première connexion ne sert qu'à définir un mot de passe
/// personnel (must_change_password = 1) ; toute autre page refuse cette session.
/// </summary>
internal sealed class IdentiteInitializer(IDbSession db) : IModuleInitializer
{
    public int Order => 10;

    public Task InitializeAsync(CancellationToken cancellationToken = default) => db.ExecuteAsync("""
        INSERT INTO users (id, username, display_name, password_hash, must_change_password, role, is_active)
        SELECT 'admin-user-id', 'admin', 'مسؤول المنظومة', '', 1, 'ADMIN', 1
        WHERE NOT EXISTS (SELECT 1 FROM users WHERE username = 'admin');
        UPDATE users SET must_change_password = 1
        WHERE username = 'admin' AND password_hash = '' AND must_change_password = 0;
        """);
}
