namespace GEMI.Modules.Organisation.Core.Domain;

/// <summary>Table organisation.positions (reprise de la table SQLite « positions » de GEMI).</summary>
public class Position
{
    public string Id { get; set; } = "";
    public string Code { get; set; } = "";
    public string LabelFr { get; set; } = "";
    public string? LabelAr { get; set; }
    public string? Description { get; set; }
    public bool IsActive { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
}
