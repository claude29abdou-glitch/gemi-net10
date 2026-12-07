using GEMI.Modules.Identite.Contracts.Dtos;
using GEMI.Modules.Identite.Core.Audit;
using GEMI.Modules.Identite.Core.Security;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;

namespace GEMI.Modules.Identite.Core.Features.Login;

/// <summary>
/// Connexion (ex-/api/auth/login). Protection contre la force brute, GEMI étant accessible depuis tout l'intranet :
/// 5 mots de passe faux bloquent le compte 15 minutes ; 20 échecs depuis le même poste bloquent ce poste.
/// </summary>
internal sealed class LoginHandler(IDbSession db, SessionSecret secret, IAuditLog audit) : ICommandHandler<LoginCommand, LoginResult>
{
    private const int UserMaxFailures = 5;
    private const int IpMaxFailures = 20;
    private const long LockMs = 15 * 60 * 1000;
    private static readonly string TimingDummyHash = Scrypt.Hash("gemi-timing-placeholder");

    private sealed record UserRow(string Id, string Username, string DisplayName, string PasswordHash, bool MustChangePassword, string Role, bool IsActive);

    private sealed record LockRow(int Failures, long LockedUntil);

    public async Task<LoginResult> HandleAsync(LoginCommand command, CancellationToken cancellationToken = default)
    {
        var username = (command.Username ?? "").Trim().ToLowerInvariant();
        var password = command.Password ?? "";
        var ip = AuditLogWriter.NormalizeIp(command.IpAddress);
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

        if (username.Length == 0) return LoginResult.Fail("يرجى إدخال اسم المستخدم", 400);

        var ipLock = await ReadLockAsync("login_ip", ip);
        if (ipLock.LockedUntil > now) return Locked(ipLock.LockedUntil, now);
        var userLock = await ReadLockAsync("login", username);
        if (userLock.LockedUntil > now) return Locked(userLock.LockedUntil, now);

        var user = await db.QueryFirstOrDefaultAsync<UserRow>(
            "SELECT id, username, display_name, password_hash, must_change_password, role, is_active FROM users WHERE LOWER(username) = @username",
            new { username });

        // Un identifiant inconnu paie aussi le coût de scrypt : le temps de réponse ne révèle pas les comptes existants.
        var passwordOk = user is not null ? Scrypt.Verify(password, user.PasswordHash) : Scrypt.Verify(password, TimingDummyHash) && false;

        if (user is null || !passwordOk)
        {
            var userLockedUntil = await RecordFailureAsync("login", username, UserMaxFailures, now);
            var ipLockedUntil = await RecordFailureAsync("login_ip", ip, IpMaxFailures, now);
            var locked = userLockedUntil > 0 || ipLockedUntil > 0;
            await audit.WriteAsync(user?.Id, locked ? "LOGIN_LOCKED" : "LOGIN_FAILED", "User", user?.Id,
                new { username, locked_until = locked ? Math.Max(userLockedUntil, ipLockedUntil) : (long?)null }, ip);
            if (locked) return Locked(Math.Max(userLockedUntil, ipLockedUntil), now);
            return LoginResult.Fail("اسم المستخدم أو كلمة المرور غير صحيحة", 401);
        }

        if (!user.IsActive) return LoginResult.Fail("هذا الحساب معطل حالياً", 403);

        await WriteLockAsync("login", username, 0, 0);
        await WriteLockAsync("login_ip", ip, 0, 0);
        await db.ExecuteAsync("UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = @Id", new { user.Id });
        await audit.WriteAsync(user.Id, "LOGIN", "User", user.Id, new { username = user.Username }, ip);

        var mustChange = user.MustChangePassword || user.PasswordHash.Length == 0;
        return new LoginResult(new SessionUserDto(user.Id, user.Username, user.DisplayName, user.Role, mustChange,
            user.PasswordHash.Length > 0, await secret.CredentialStampAsync(user.PasswordHash)), null, 200);
    }

    private static LoginResult Locked(long lockedUntil, long now)
    {
        var minutes = Math.Max(1, (int)Math.Ceiling((lockedUntil - now) / 60000d));
        return LoginResult.Fail($"محاولات كثيرة خاطئة. أعد المحاولة بعد {minutes} دقيقة. / Trop de tentatives : réessayez dans {minutes} min.", 429);
    }

    private async Task<LockRow> ReadLockAsync(string scope, string key) =>
        await db.QueryFirstOrDefaultAsync<LockRow>(
            "SELECT failures, locked_until FROM security_lockouts WHERE scope = @scope AND user_id = @key", new { scope, key })
        ?? new LockRow(0, 0);

    private Task WriteLockAsync(string scope, string key, int failures, long lockedUntil) =>
        db.ExecuteAsync("""
            INSERT INTO security_lockouts (scope, user_id, failures, locked_until, updated_at)
            VALUES (@scope, @key, @failures, @lockedUntil, CURRENT_TIMESTAMP)
            ON CONFLICT (scope, user_id) DO UPDATE SET
                failures = excluded.failures, locked_until = excluded.locked_until, updated_at = CURRENT_TIMESTAMP;
            """, new { scope, key, failures, lockedUntil });

    /// <summary>Retourne l'heure de fin de blocage (0 si pas encore bloqué).</summary>
    private async Task<long> RecordFailureAsync(string scope, string key, int max, long now)
    {
        var current = await ReadLockAsync(scope, key);
        // Un blocage terminé repart d'un compteur neuf.
        var failures = (current.LockedUntil > 0 && current.LockedUntil <= now ? 0 : current.Failures) + 1;
        var lockedUntil = failures >= max ? now + LockMs : 0;
        await WriteLockAsync(scope, key, lockedUntil > 0 ? 0 : failures, lockedUntil);
        return lockedUntil;
    }
}
