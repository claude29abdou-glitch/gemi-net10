using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Security;

namespace GEMI.Modules.Organisation.Core.Features.Settings;

/// <summary>Résultat d'une action des Paramètres (message affiché tel quel, comme data.message côté React).</summary>
public sealed record SettingsResult(string Message, bool Archived = false);

internal static class SettingsAccess
{
    /// <summary>Contrôle de POST /api/settings.</summary>
    public static void DemandSettingsAdmin(this ICurrentUser user)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        if (!user.IsAdmin()) throw new BusinessRuleException("فقط المسؤول يمكنه تعديل الإعدادات", 403);
    }

    /// <summary>Contrôle de POST /api/administration.</summary>
    public static void DemandAdministrationAdmin(this ICurrentUser user)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("Authentification requise", 401);
        if (!user.IsAdmin()) throw new BusinessRuleException("Accès réservé aux administrateurs", 403);
    }

    /// <summary>Équivalent de nullable() des routes : chaîne vide ou blanche → null, sinon texte nettoyé.</summary>
    public static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    public static string Today() => DateTime.UtcNow.ToString("yyyy-MM-dd");
}
