namespace GEMI.Modules.Organisation.Core.Domain;

/// <summary>Table organisation.ranks (reprise de la table SQLite « ranks » de GEMI).</summary>
public class Rank
{
    public string Id { get; set; } = "";
    public string Code { get; set; } = "";
    public string LabelAr { get; set; } = "";
    public string? LabelFr { get; set; }
    public string? Category { get; set; }
    public int SortOrder { get; set; }
    public bool IsActive { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
}
