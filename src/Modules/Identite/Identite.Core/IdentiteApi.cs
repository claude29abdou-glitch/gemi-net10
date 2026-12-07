using GEMI.Modules.Identite.Contracts;
using GEMI.Modules.Identite.Contracts.Dtos;
using GEMI.Modules.Identite.Core.Security;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Identite.Core;

internal sealed class IdentiteApi(IDbSession db, SessionSecret secret) : IIdentiteApi
{
    private sealed record UserRow(string Id, string Username, string DisplayName, string Role, string PasswordHash, bool MustChangePassword, bool IsActive);

    public async Task<SessionUserDto?> ValidateSessionAsync(string userId, string credentialStamp)
    {
        var user = await db.QueryFirstOrDefaultAsync<UserRow>(
            "SELECT id, username, display_name, role, password_hash, must_change_password, is_active FROM users WHERE id = @userId",
            new { userId });
        if (user is null || !user.IsActive) return null;
        var current = await secret.CredentialStampAsync(user.PasswordHash);
        if (current != credentialStamp) return null;
        var mustChange = user.MustChangePassword || user.PasswordHash.Length == 0;
        return new SessionUserDto(user.Id, user.Username, user.DisplayName, user.Role, mustChange, user.PasswordHash.Length > 0, current);
    }

    public async Task<InstallationStatusDto> GetInstallationStatusAsync()
    {
        var admin = await db.QueryFirstOrDefaultAsync<(string PasswordHash, bool MustChangePassword)>(
            "SELECT password_hash, must_change_password FROM users WHERE username = 'admin' AND role = 'ADMIN' AND is_active = 1");
        var configuredUser = await db.ExecuteScalarAsync<int?>("""
            SELECT 1 FROM users
            WHERE is_active = 1 AND role IN ('MATERIAL_ACCOUNTANT', 'STOREKEEPER', 'TECHNICIAN', 'VIEWER') LIMIT 1
            """);
        var hasAdmin = admin != default;
        return new InstallationStatusDto(
            hasAdmin && string.IsNullOrEmpty(admin.PasswordHash),
            hasAdmin && !string.IsNullOrEmpty(admin.PasswordHash) && !admin.MustChangePassword && configuredUser is not null);
    }

    public async Task<IReadOnlyDictionary<string, string>> GetDisplayNamesAsync(IEnumerable<string> userIds)
    {
        var ids = userIds.Where(id => !string.IsNullOrEmpty(id)).Distinct().ToArray();
        if (ids.Length == 0) return new Dictionary<string, string>();
        var rows = await db.QueryAsync<(string Id, string DisplayName)>(
            "SELECT id, display_name FROM users WHERE id IN @ids", new { ids });
        return rows.ToDictionary(r => r.Id, r => r.DisplayName);
    }

    public async Task<bool> VerifyPasswordAsync(string userId, string password)
    {
        var hash = await db.QueryFirstOrDefaultAsync<string>(
            "SELECT password_hash FROM users WHERE id = @userId", new { userId });
        return hash is not null && Scrypt.Verify(password ?? "", hash);
    }
}
