using GEMI.Modules.Identite.Core.Security;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;

namespace GEMI.Modules.Identite.Core.Features.Users;

/// <summary>Résultat d'une opération sur un compte ; SessionEnded : l'utilisateur a changé son propre mot de passe.</summary>
public sealed record UserActionResult(string Message, bool SessionEnded = false);

/// <summary>POST /api/settings, action « save_user » : création ou modification d'un compte (administrateur).</summary>
public sealed record SaveUserCommand(
    string? Id, string? Username, string? DisplayName, string? Role, string? Password, bool MustChangePassword, bool IsActive)
    : ICommand<UserActionResult>;

/// <summary>POST /api/settings, action « delete_user ».</summary>
public sealed record DeleteUserCommand(string Id) : ICommand<UserActionResult>;

internal sealed class UserCommandHandlers(IDbSession db, ICurrentUser currentUser, IAuditLog audit)
    : ICommandHandler<SaveUserCommand, UserActionResult>, ICommandHandler<DeleteUserCommand, UserActionResult>
{
    private static readonly string[] UserRoles = ["ADMIN", "MATERIAL_ACCOUNTANT", "STOREKEEPER", "TECHNICIAN", "VIEWER"];

    private sealed class UserRow
    {
        public string Id { get; set; } = "";
        public string Username { get; set; } = "";
        public string Role { get; set; } = "";
        public string PasswordHash { get; set; } = "";
        public bool IsActive { get; set; }
    }

    private void DemandAdmin()
    {
        if (!currentUser.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        if (!currentUser.IsAdmin()) throw new BusinessRuleException("فقط المسؤول يمكنه تعديل الإعدادات", 403);
    }

    public async Task<UserActionResult> HandleAsync(SaveUserCommand body, CancellationToken cancellationToken = default)
    {
        DemandAdmin();
        if (string.IsNullOrWhiteSpace(body.Username) || string.IsNullOrWhiteSpace(body.DisplayName))
        {
            throw new BusinessRuleException("اسم المستخدم والاسم الكامل إجباريان", 400);
        }
        var cleanUser = body.Username.Trim().ToLowerInvariant();
        var cleanDisplay = body.DisplayName.Trim();
        var cleanRole = UserRoles.Contains(body.Role) ? body.Role! : "VIEWER";
        var newPassword = string.IsNullOrWhiteSpace(body.Password) ? "" : body.Password!;
        if (newPassword.Length > 0 && newPassword.Trim().Length < 8)
        {
            throw new BusinessRuleException("كلمة المرور يجب أن تكون 8 أحرف على الأقل / 8 caractères minimum", 400);
        }
        var duplicate = await db.ExecuteScalarAsync<string>(
            "SELECT id FROM users WHERE LOWER(username) = @cleanUser AND id <> @id", new { cleanUser, id = body.Id ?? "" });
        if (duplicate is not null) throw new BusinessRuleException("اسم المستخدم مسجل مسبقاً", 400);

        if (!string.IsNullOrEmpty(body.Id))
        {
            var existing = await db.QueryFirstOrDefaultAsync<UserRow>(
                "SELECT id, username, role, password_hash, is_active FROM users WHERE id = @Id", new { body.Id })
                ?? throw new BusinessRuleException("المستخدم غير موجود", 404);
            var isSelf = body.Id == currentUser.UserId;
            var active = isSelf || body.IsActive;
            // Jamais d'installation sans administrateur actif.
            if (existing.Role == "ADMIN" && existing.IsActive && (cleanRole != "ADMIN" || !active))
            {
                var otherAdmins = await db.ExecuteScalarAsync<long>(
                    "SELECT COUNT(*) FROM users WHERE role = 'ADMIN' AND is_active = 1 AND id <> @Id", new { body.Id });
                if (otherAdmins == 0)
                {
                    throw new BusinessRuleException("لا يمكن نزع صلاحية أو تعطيل المسؤول الوحيد / Impossible : c’est le seul administrateur actif", 400);
                }
            }
            if (isSelf && cleanRole != existing.Role)
            {
                throw new BusinessRuleException("لا يمكنك تغيير دورك بنفسك / Vous ne pouvez pas changer votre propre rôle", 400);
            }
            // Sa propre session serait coupée : forcer le changement ne vaut que pour les autres.
            var mustChange = !isSelf && body.MustChangePassword;
            var passHash = newPassword.Length > 0 ? Scrypt.Hash(newPassword) : existing.PasswordHash;
            await db.ExecuteAsync("""
                UPDATE users
                SET username = @cleanUser, display_name = @cleanDisplay, role = @cleanRole, password_hash = @passHash,
                    must_change_password = @mustChange, is_active = @active, updated_at = CURRENT_TIMESTAMP
                WHERE id = @Id
                """, new { cleanUser, cleanDisplay, cleanRole, passHash, mustChange, active, body.Id });
            if (newPassword.Length > 0)
            {
                await db.ExecuteAsync("DELETE FROM security_lockouts WHERE scope = 'login' AND user_id IN (@cleanUser, @previous)",
                    new { cleanUser, previous = existing.Username.ToLowerInvariant() });
                await audit.WriteAsync(currentUser.UserId, "PASSWORD_RESET", "User", body.Id,
                    new { username = cleanUser, must_change_password = mustChange });
            }
            return new UserActionResult("تم تعديل بيانات المستخدم", SessionEnded: isSelf && newPassword.Length > 0);
        }

        var newId = $"user-{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}";
        var hash = newPassword.Length > 0 ? Scrypt.Hash(newPassword) : "";
        var mustChangeNew = newPassword.Length == 0 || body.MustChangePassword;
        await db.ExecuteAsync("""
            INSERT INTO users (id, username, display_name, password_hash, must_change_password, role, is_active)
            VALUES (@newId, @cleanUser, @cleanDisplay, @hash, @mustChangeNew, @cleanRole, @isActive)
            """, new { newId, cleanUser, cleanDisplay, hash, mustChangeNew, cleanRole, isActive = body.IsActive });
        return new UserActionResult("تم إنشاء المستخدم بنجاح");
    }

    public async Task<UserActionResult> HandleAsync(DeleteUserCommand command, CancellationToken cancellationToken = default)
    {
        DemandAdmin();
        if (command.Id == currentUser.UserId) throw new BusinessRuleException("لا يمكنك حذف حسابك الحالي", 400);
        var adminCount = await db.ExecuteScalarAsync<long>("SELECT COUNT(*) FROM users WHERE role = 'ADMIN'");
        var targetRole = await db.ExecuteScalarAsync<string>("SELECT role FROM users WHERE id = @Id", new { command.Id });
        if (targetRole == "ADMIN" && adminCount <= 1) throw new BusinessRuleException("لا يمكن حذف المسؤول الوحيد في النظام", 400);
        await db.ExecuteAsync("DELETE FROM users WHERE id = @Id", new { command.Id });
        return new UserActionResult("تم حذف المستخدم");
    }
}
