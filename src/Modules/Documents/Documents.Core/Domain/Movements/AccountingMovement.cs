namespace GEMI.Modules.Documents.Core.Domain;

/// <summary>Table documents.accounting_movements (reprise de la table SQLite « accounting_movements » de GEMI).</summary>
public class AccountingMovement
{
    public string Id { get; set; } = "";
    public string DocumentId { get; set; } = "";
    public string DocumentNumber { get; set; } = "";
    public string DocumentType { get; set; } = "";
    public string EquipmentId { get; set; } = "";
    public string MovementType { get; set; } = "";
    public string Scope { get; set; } = "";
    public string Impacts { get; set; } = "";
    public DateTime OccurredAt { get; set; }
    public string? ActorUserId { get; set; }
    public string? IdempotencyKey { get; set; }
    public string? RuleVersion { get; set; }
    public string? BeforeState { get; set; }
    public string? AfterState { get; set; }
    public DateTime CreatedAt { get; set; }
}
