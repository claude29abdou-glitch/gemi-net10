namespace GEMI.Modules.Maintenance.Core.Domain;

/// <summary>Table maintenance.maintenance_case_events (reprise de la table SQLite « maintenance_case_events » de GEMI).</summary>
public class MaintenanceCaseEvent
{
    public string Id { get; set; } = "";
    public string CaseId { get; set; } = "";
    public string EquipmentId { get; set; } = "";
    public string EventType { get; set; } = "";
    public string? FromStatus { get; set; }
    public string? ToStatus { get; set; }
    public string? Details { get; set; }
    public string? DocumentId { get; set; }
    public string? ActorUserId { get; set; }
    public DateTime OccurredAt { get; set; }
}
