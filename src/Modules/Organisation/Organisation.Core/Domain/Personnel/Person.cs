namespace GEMI.Modules.Organisation.Core.Domain;

/// <summary>Table organisation.personnel (reprise de la table SQLite « personnel » de GEMI).</summary>
public class Person
{
    public string Id { get; set; } = "";
    public string Matricule { get; set; } = "";
    public string LastName { get; set; } = "";
    public string FirstName { get; set; } = "";
    public string? FullNameAr { get; set; }
    public string? RankTitle { get; set; }
    public string? OrganizationalUnitId { get; set; }
    public string? PositionId { get; set; }
    public string? JobPostId { get; set; }
    public string Status { get; set; } = "";
    public string? AssignmentDate { get; set; }
    public string? Observations { get; set; }
    public DateTime? ArchivedAt { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public string? RankId { get; set; }
    public bool IsUnitHead { get; set; }
}
