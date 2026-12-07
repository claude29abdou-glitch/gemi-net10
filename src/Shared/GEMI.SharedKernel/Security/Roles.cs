using GEMI.SharedKernel.Application;

namespace GEMI.SharedKernel.Security;

/// <summary>Rôles GEMI (colonne users.role) et opérations d'écriture autorisées (ex-WRITE_ROLES de lib/auth.js).</summary>
public static class Roles
{
    public const string Admin = "ADMIN";
    public const string MaterialAccountant = "MATERIAL_ACCOUNTANT";
    public const string Storekeeper = "STOREKEEPER";
    public const string Technician = "TECHNICIAN";
    public const string Viewer = "VIEWER";

    public static readonly IReadOnlyList<string> All = [Admin, MaterialAccountant, Storekeeper, Technician, Viewer];
}

public enum Operation
{
    Equipment,
    Consumables,
    Documents,
    Repair,
    Audit,
}

public static class Permissions
{
    private static readonly Dictionary<Operation, string[]> WriteRoles = new()
    {
        [Operation.Equipment] = [Roles.Admin, Roles.MaterialAccountant, Roles.Storekeeper],
        [Operation.Consumables] = [Roles.Admin, Roles.MaterialAccountant, Roles.Storekeeper],
        [Operation.Documents] = [Roles.Admin, Roles.MaterialAccountant, Roles.Storekeeper],
        [Operation.Repair] = [Roles.Admin, Roles.Technician],
        [Operation.Audit] = [Roles.Admin, Roles.MaterialAccountant],
    };

    public static bool CanPerform(string? role, Operation operation) =>
        role is not null && WriteRoles[operation].Contains(role);

    public static bool CanPerform(this ICurrentUser user, Operation operation) => CanPerform(user.Role, operation);

    public static bool IsAdmin(this ICurrentUser user) => user.Role == Roles.Admin;

    /// <summary>Lève une erreur 403 si l'utilisateur n'a pas le droit d'écriture demandé.</summary>
    public static void Demand(this ICurrentUser user, Operation operation)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        if (!user.CanPerform(operation)) throw new ForbiddenException();
    }

    public static void DemandAdmin(this ICurrentUser user)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        if (!user.IsAdmin()) throw new ForbiddenException("هذه العملية مخصصة للمسؤول / Réservé à l'administrateur");
    }
}
