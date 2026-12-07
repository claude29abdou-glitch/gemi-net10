using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;

namespace GEMI.Modules.Identite.Core.Features.Audit;

public sealed class AuditLogEntry
{
    public string Id { get; set; } = "";
    public string? UserId { get; set; }
    public string? Action { get; set; }
    public string? EntityType { get; set; }
    public string? EntityId { get; set; }
    public string? Details { get; set; }
    public string? IpAddress { get; set; }
    public string? CreatedAt { get; set; }
    public string? Username { get; set; }
    public string? DisplayName { get; set; }
    public string? Role { get; set; }
}

/// <summary>GET /api/audit-logs : journal d'audit, recherche dans les détails, l'action, le nom ou l'entité.</summary>
public sealed record GetAuditLogsQuery(string? Search = null, string? Action = null, int Limit = 100) : IQuery<IReadOnlyList<AuditLogEntry>>;

internal sealed class GetAuditLogsHandler(IDbSession db, ICurrentUser currentUser) : IQueryHandler<GetAuditLogsQuery, IReadOnlyList<AuditLogEntry>>
{
    public Task<IReadOnlyList<AuditLogEntry>> HandleAsync(GetAuditLogsQuery query, CancellationToken cancellationToken = default)
    {
        if (!currentUser.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        if (!currentUser.CanPerform(Operation.Audit)) throw new BusinessRuleException("ليس لديك صلاحية الاطلاع على سجل التدقيق", 403);
        var search = (query.Search ?? "").Trim();
        var pattern = $"%{search}%";
        var limit = Math.Min(query.Limit > 0 ? query.Limit : 100, 500);
        return db.QueryAsync<AuditLogEntry>("""
            SELECT a.id, a.user_id, a.action, a.entity_type, a.entity_id, a.details, a.ip_address, a.created_at,
                   u.username, u.display_name, u.role
            FROM audit_logs a
            LEFT JOIN users u ON a.user_id = u.id
            WHERE (@search = '' OR a.details LIKE @pattern OR a.action LIKE @pattern OR u.display_name LIKE @pattern OR a.entity_id LIKE @pattern)
              AND (@action = '' OR a.action = @action)
            ORDER BY a.created_at DESC
            LIMIT @limit
            """, new { search, pattern, action = query.Action ?? "", limit });
    }
}
