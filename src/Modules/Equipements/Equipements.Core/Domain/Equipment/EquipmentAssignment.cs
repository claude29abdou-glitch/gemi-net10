namespace GEMI.Modules.Equipements.Core.Domain;

/// <summary>Table equipements.equipment_assignments (reprise de la table SQLite « equipment_assignments » de GEMI).</summary>
public class EquipmentAssignment
{
    public string Id { get; set; } = "";
    public string EquipmentId { get; set; } = "";
    public string? PersonnelId { get; set; }
    public string? OrganizationalUnitId { get; set; }
    public string? DocumentId { get; set; }
    public string AssignmentType { get; set; } = "";
    public string EffectiveFrom { get; set; } = "";
    public string? EffectiveTo { get; set; }
    public string SnapshotJson { get; set; } = "";
    public DateTime CreatedAt { get; set; }
}
