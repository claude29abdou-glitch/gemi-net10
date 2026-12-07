namespace GEMI.Modules.Documents.Core.Domain;

/// <summary>Table documents.accounting_document_lines (reprise de la table SQLite « accounting_document_lines » de GEMI).</summary>
public class AccountingDocumentLine
{
    public string Id { get; set; } = "";
    public string DocumentId { get; set; } = "";
    public string? EquipmentId { get; set; }
    public int LineOrder { get; set; }
    public string? ArticleCode { get; set; }
    public string Nomenclature { get; set; } = "";
    public string? MaterialDetails { get; set; }
    public string? RegistrationNumber { get; set; }
    public decimal QuantityRequested { get; set; }
    public decimal QuantityDelivered { get; set; }
    public decimal QuantityRemaining { get; set; }
    public decimal? UnitPrice { get; set; }
    public decimal? QuantityAfter { get; set; }
    public string? AuditNote { get; set; }
    public DateTime CreatedAt { get; set; }
    public decimal? QuantityInvoiced { get; set; }
    public string? AccountCode { get; set; }
    public string? VerificationNote { get; set; }
    public string? StoragePosition { get; set; }
    public string? UnitOrService { get; set; }
    public string? ResultingTechnicalState { get; set; }
    public string? ConsumableId { get; set; }
    public string? SerialNumber { get; set; }
    public string? ComponentId { get; set; }
    public string? ParentInventoryNumber { get; set; }
}
