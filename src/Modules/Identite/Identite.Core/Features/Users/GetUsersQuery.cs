using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Identite.Core.Features.Users;

public sealed record UserListItem(string Id, string Username, string DisplayName, string Role, bool IsActive,
    bool HasPassword, bool MustChangePassword, DateTime? LastLoginAt);

/// <summary>Comptes utilisateurs (onglet « Utilisateurs & Sécurité »).</summary>
public sealed record GetUsersQuery : IQuery<IReadOnlyList<UserListItem>>;

internal sealed class GetUsersHandler(IDbSession db) : IQueryHandler<GetUsersQuery, IReadOnlyList<UserListItem>>
{
    public Task<IReadOnlyList<UserListItem>> HandleAsync(GetUsersQuery query, CancellationToken cancellationToken = default) =>
        db.QueryAsync<UserListItem>("""
            SELECT id, username, display_name, role, is_active,
                   CASE WHEN password_hash <> '' THEN 1 ELSE 0 END AS has_password,
                   must_change_password, last_login_at
            FROM users ORDER BY CASE WHEN role = 'ADMIN' THEN 0 ELSE 1 END, username
            """);
}
