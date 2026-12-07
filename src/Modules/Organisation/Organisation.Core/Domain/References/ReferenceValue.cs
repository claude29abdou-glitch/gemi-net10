namespace GEMI.Modules.Organisation.Core.Domain;

/// <summary>Table organisation.reference_values (reprise de la table SQLite « reference_values » de GEMI).</summary>
public class ReferenceValue
{
    public string Id { get; set; } = "";
    public string ReferenceType { get; set; } = "";
    public string Code { get; set; } = "";
    public string LabelFr { get; set; } = "";
    public string? LabelAr { get; set; }
    public string? Description { get; set; }
    public string? ParentId { get; set; }
    public bool IsActive { get; set; }
    public int SortOrder { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
}
