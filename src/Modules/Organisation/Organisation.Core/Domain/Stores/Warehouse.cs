namespace GEMI.Modules.Organisation.Core.Domain;

/// <summary>Table organisation.warehouses (reprise de la table SQLite « warehouses » de GEMI).</summary>
public class Warehouse
{
    public string Id { get; set; } = "";
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public string OrganizationalUnitId { get; set; } = "";
    public bool IsActive { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public string? NameAr { get; set; }
    public string? NameFr { get; set; }
}
