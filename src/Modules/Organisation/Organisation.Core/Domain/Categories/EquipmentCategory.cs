namespace GEMI.Modules.Organisation.Core.Domain;

/// <summary>Table organisation.equipment_categories (reprise de la table SQLite « equipment_categories » de GEMI).</summary>
public class EquipmentCategory
{
    public string Id { get; set; } = "";
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public bool RequiresInventoryNumber { get; set; }
    public bool RequiresSerialNumber { get; set; }
    public bool IsActive { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public string MetadataSchema { get; set; } = "";
    public string? NameAr { get; set; }
    public string? NameFr { get; set; }
    public string? FamilyKey { get; set; }
    public string? FamilyAr { get; set; }
    public string? FamilyFr { get; set; }
    public string? FamilyIcon { get; set; }
}
