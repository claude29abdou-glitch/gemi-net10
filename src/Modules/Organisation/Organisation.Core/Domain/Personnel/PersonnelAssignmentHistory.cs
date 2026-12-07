namespace GEMI.Modules.Organisation.Core.Domain;

/// <summary>Table organisation.personnel_assignment_history (reprise de la table SQLite « personnel_assignment_history » de GEMI).</summary>
public class PersonnelAssignmentHistory
{
    public string Id { get; set; } = "";
    public string PersonnelId { get; set; } = "";
    public string? OrganizationalUnitId { get; set; }
    public string? PositionId { get; set; }
    public string? JobPostId { get; set; }
    public string EffectiveFrom { get; set; } = "";
    public string? EffectiveTo { get; set; }
    public string? ChangeReason { get; set; }
    public string SnapshotJson { get; set; } = "";
    public DateTime CreatedAt { get; set; }
}
