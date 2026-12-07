namespace GEMI.Modules.Maintenance.Core.Domain;

/// <summary>Table maintenance.maintenance_interventions (reprise de la table SQLite « maintenance_interventions » de GEMI).</summary>
public class MaintenanceIntervention
{
    public string Id { get; set; } = "";
    public string EquipmentId { get; set; } = "";
    public string? DocumentId { get; set; }
    public string InterventionType { get; set; } = "";
    public string FaultDescription { get; set; } = "";
    public string? Diagnostic { get; set; }
    public string? WorkPerformed { get; set; }
    public string? PartsReplaced { get; set; }
    public string? TechnicianName { get; set; }
    public decimal? Cost { get; set; }
    public DateTime StartedAt { get; set; }
    public DateTime? CompletedAt { get; set; }
    public string ResultStatus { get; set; } = "";
    public DateTime CreatedAt { get; set; }
}
