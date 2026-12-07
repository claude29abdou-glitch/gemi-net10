using GEMI.Modules.Identite.Contracts.Dtos;
using GEMI.SharedKernel.Application;

namespace GEMI.Modules.Identite.Core.Features.ChangePassword;

/// <summary>Changement du mot de passe de l'utilisateur connecté (ex-/api/auth/change-password).</summary>
public sealed record ChangePasswordCommand(string? CurrentPassword, string? NewPassword, string? ConfirmPassword)
    : ICommand<SessionUserDto>;
