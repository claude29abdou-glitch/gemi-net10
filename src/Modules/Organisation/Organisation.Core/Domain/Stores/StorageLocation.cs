namespace GEMI.Modules.Organisation.Core.Domain;

/// <summary>Table organisation.storage_locations (reprise de la table SQLite « storage_locations » de GEMI).</summary>
public class StorageLocation
{
    public string Id { get; set; } = "";
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public string WarehouseId { get; set; } = "";
    public bool IsActive { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public string? NameAr { get; set; }
    public string? NameFr { get; set; }
}
