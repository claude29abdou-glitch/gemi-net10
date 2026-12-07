namespace GEMI.Modules.Equipements.Core.Domain;

/// <summary>Table equipements.equipment_management_history (reprise de la table SQLite « equipment_management_history » de GEMI).</summary>
public class EquipmentManagementHistory
{
    public string Id { get; set; } = "";
    public string EquipmentId { get; set; } = "";
    public string? OldUnitId { get; set; }
    public string? NewUnitId { get; set; }
    public string OldUnitName { get; set; } = "";
    public string NewUnitName { get; set; } = "";
    public string? WarehouseId { get; set; }
    public string? ActorUserId { get; set; }
    public DateTime ChangedAt { get; set; }
}
