namespace GEMI.Modules.Identite.Core.Domain;

/// <summary>Table identite.audit_logs (reprise de la table SQLite « audit_logs » de GEMI).</summary>
public class AuditLog
{
    public string Id { get; set; } = "";
    public string? UserId { get; set; }
    public string Action { get; set; } = "";
    public string EntityType { get; set; } = "";
    public string? EntityId { get; set; }
    public string? Details { get; set; }
    public string? IpAddress { get; set; }
    public DateTime CreatedAt { get; set; }
}
