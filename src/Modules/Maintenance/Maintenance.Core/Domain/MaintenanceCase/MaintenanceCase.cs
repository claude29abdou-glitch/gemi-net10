namespace GEMI.Modules.Maintenance.Core.Domain;

/// <summary>Table maintenance.maintenance_cases (reprise de la table SQLite « maintenance_cases » de GEMI).</summary>
public class MaintenanceCase
{
    public string Id { get; set; } = "";
    public string EquipmentId { get; set; } = "";
    public string Status { get; set; } = "";
    public string DepositNumber { get; set; } = "";
    public string DepositedAt { get; set; } = "";
    public string? DepositorName { get; set; }
    public string? HolderPersonnelId { get; set; }
    public string? HolderUnitId { get; set; }
    public string? HolderPosition { get; set; }
    public string? MaintenanceUnitId { get; set; }
    public string FaultDescription { get; set; } = "";
    public string? Accessories { get; set; }
    public string? PreviousLogisticState { get; set; }
    public string? PreviousTechnicalState { get; set; }
    public string? PreviousLocationId { get; set; }
    public string? InternalDiagnosis { get; set; }
    public string? InternalWork { get; set; }
    public string? InternalTechnician { get; set; }
    public string? ExternalReason { get; set; }
    public string? ExternalService { get; set; }
    public string? ExternalSentAt { get; set; }
    public string? C7DocumentId { get; set; }
    public string? ExternalReturnAt { get; set; }
    public string? ExternalWork { get; set; }
    public decimal? ExternalCost { get; set; }
    public string? IrreparableReport { get; set; }
    public string? ReintegrationDocumentId { get; set; }
    public string? PickupNumber { get; set; }
    public string? PickupAt { get; set; }
    public string? InterventionSummary { get; set; }
    public string? ClosedAt { get; set; }
    public string? CreatedBy { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public string? EquipmentDesignationOverride { get; set; }
    public string? EquipmentSerialOverride { get; set; }
}
