namespace GEMI.Modules.Documents.Core.Domain;

/// <summary>Table documents.accounting_documents (reprise de la table SQLite « accounting_documents » de GEMI).</summary>
public class AccountingDocument
{
    public string Id { get; set; } = "";
    public string Type { get; set; } = "";
    public string Number { get; set; } = "";
    public string? Title { get; set; }
    public DateTime IssuedAt { get; set; }
    public string Status { get; set; } = "";
    public string? SourceUnitId { get; set; }
    public string? TargetUnitId { get; set; }
    public string? RemittingAccountantId { get; set; }
    public DateTime? RemittingValidatedAt { get; set; }
    public string? ReceivingAccountantId { get; set; }
    public DateTime? ReceivingValidatedAt { get; set; }
    public DateTime? ExecutedAt { get; set; }
    public string? RuleVersion { get; set; }
    public string? Notes { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public string? PersonnelId { get; set; }
    public string? PositionId { get; set; }
    public string? MovementOrderNumber { get; set; }
    public string? MovementOrderDate { get; set; }
    public string? EquipmentPlanYear { get; set; }
    public string? ExitVoucherNumber { get; set; }
    public string? ExitVoucherDate { get; set; }
    public bool IsOutOfPlan { get; set; }
    public DateTime? SentAt { get; set; }
    public string? SentByUserId { get; set; }
    public string? CancelledOriginalNumber { get; set; }
}
