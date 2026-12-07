namespace GEMI.Modules.Equipements.Core.Domain;

/// <summary>Table equipements.equipment_components (reprise de la table SQLite « equipment_components » de GEMI).</summary>
public class EquipmentComponent
{
    public string Id { get; set; } = "";
    public string EquipmentId { get; set; } = "";
    public string ComponentType { get; set; } = "";
    public string Designation { get; set; } = "";
    public string? Brand { get; set; }
    public string? Model { get; set; }
    public string? SerialNumber { get; set; }
    public string? Notes { get; set; }
    public int SortOrder { get; set; }
    public bool IsActive { get; set; }
    public DateTime InstalledAt { get; set; }
    public DateTime? RemovedAt { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public string? OriginalEquipmentId { get; set; }
    public string? ParentLotNumber { get; set; }
    public string Status { get; set; } = "";
    public string? SourceNotes { get; set; }
    public DateTime? DetachedAt { get; set; }
    public string? C12DocumentId { get; set; }
    public string? InventoryNumber { get; set; }
    public string? CategoryId { get; set; }
    public int Quantity { get; set; }
}
