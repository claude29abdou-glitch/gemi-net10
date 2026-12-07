namespace GEMI.Modules.Acquisitions.Core.Domain;

/// <summary>Table acquisitions.acquisition_orders (reprise de la table SQLite « acquisition_orders » de GEMI).</summary>
public class AcquisitionOrder
{
    public string Id { get; set; } = "";
    public string Kind { get; set; } = "";
    public string ReferenceNumber { get; set; } = "";
    public string? ReferenceDate { get; set; }
    public string? PlanYear { get; set; }
    public bool IsOutOfPlan { get; set; }
    public string? SupplierUnitId { get; set; }
    public string? ReceivingUnitId { get; set; }
    public string? SupplierName { get; set; }
    public string? InvoiceNumber { get; set; }
    public decimal VatRate { get; set; }
    public decimal DiscountRate { get; set; }
    public string Status { get; set; } = "";
    public string? C11DocumentId { get; set; }
    public string? ExitVoucherNumber { get; set; }
    public string? ExitVoucherDate { get; set; }
    public string? ReceivedAt { get; set; }
    public string? Notes { get; set; }
    public string? CreatedBy { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public string UnitSnapshotJson { get; set; } = "";
    public bool LinkedExistingStock { get; set; }
}
