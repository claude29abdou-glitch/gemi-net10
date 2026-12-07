namespace GEMI.Modules.Organisation.Core.Domain;

/// <summary>Table organisation.organizational_units (reprise de la table SQLite « organizational_units » de GEMI).</summary>
public class OrganizationalUnit
{
    public string Id { get; set; } = "";
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public bool IsAccountingEntity { get; set; }
    public string? ParentId { get; set; }
    public bool IsActive { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public string? NameFr { get; set; }
    public string? NameAr { get; set; }
    public string? ResponsiblePersonId { get; set; }
    public string? Observations { get; set; }
    public DateTime? ArchivedAt { get; set; }
}
