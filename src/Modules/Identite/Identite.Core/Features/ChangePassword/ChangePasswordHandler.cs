using GEMI.Modules.Identite.Contracts.Dtos;
using GEMI.Modules.Identite.Core.Security;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;

namespace GEMI.Modules.Identite.Core.Features.ChangePassword;

internal sealed class ChangePasswordHandler(IDbSession db, ICurrentUser currentUser, SessionSecret secret, IAuditLog audit)
    : ICommandHandler<ChangePasswordCommand, SessionUserDto>
{
    private const int MinPasswordLength = 8;

    private sealed record UserRow(string Id, string Username, string DisplayName, string PasswordHash, string Role);

    public async Task<SessionUserDto> HandleAsync(ChangePasswordCommand command, CancellationToken cancellationToken = default)
    {
        if (!currentUser.IsAuthenticated)
            throw new BusinessRuleException("يرجى تسجيل الدخول أولاً / Veuillez vous reconnecter", 401);

        var user = await db.QueryFirstOrDefaultAsync<UserRow>(
            "SELECT id, username, display_name, password_hash, role FROM users WHERE id = @UserId", new { currentUser.UserId })
            ?? throw new NotFoundException("المستخدم غير موجود");

        var newPassword = command.NewPassword ?? "";
        // Un compte sans mot de passe (première connexion) n'a rien à confirmer.
        var hasPassword = user.PasswordHash.Length > 0;
        if (hasPassword && !Scrypt.Verify(command.CurrentPassword ?? "", user.PasswordHash))
        {
            await audit.WriteAsync(user.Id, "PASSWORD_CHANGE_DENIED", "User", user.Id, new { reason = "wrong_current_password" });
            throw new BusinessRuleException("كلمة المرور الحالية غير صحيحة / Mot de passe actuel incorrect");
        }
        if (newPassword.Trim().Length < MinPasswordLength)
            throw new BusinessRuleException("كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل / 8 caractères minimum");
        if (newPassword != (command.ConfirmPassword ?? ""))
            throw new BusinessRuleException("تأكيد كلمة المرور غير مطابق / La confirmation ne correspond pas");
        if (hasPassword && Scrypt.Verify(newPassword, user.PasswordHash))
            throw new BusinessRuleException("كلمة المرور الجديدة يجب أن تختلف عن الحالية / Le nouveau mot de passe doit être différent");

        var newHash = Scrypt.Hash(newPassword);
        await db.ExecuteAsync("""
            UPDATE users SET password_hash = @newHash, must_change_password = 0, updated_at = CURRENT_TIMESTAMP WHERE id = @Id;
            DELETE FROM security_lockouts WHERE scope = 'login' AND user_id = @login;
            """, new { newHash, user.Id, login = user.Username.ToLowerInvariant() });
        await audit.WriteAsync(user.Id, "PASSWORD_CHANGE", "User", user.Id, new { username = user.Username, first_password = !hasPassword });

        // La session est liée au hash : un nouveau cookie est émis pour le nouveau mot de passe.
        return new SessionUserDto(user.Id, user.Username, user.DisplayName, user.Role, false, true, await secret.CredentialStampAsync(newHash));
    }
}
