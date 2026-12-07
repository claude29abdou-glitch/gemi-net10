namespace GEMI.Modules.Consommables.Core.Domain;

/// <summary>Table consommables.consumable_receipts (reprise de la table SQLite « consumable_receipts » de GEMI).</summary>
public class ConsumableReceipt
{
    public string Id { get; set; } = "";
    public string ConsumableId { get; set; } = "";
    public string PurchaseOrderNumber { get; set; } = "";
    public string? SupplierName { get; set; }
    public string? InvoiceNumber { get; set; }
    public string ReceiptDate { get; set; } = "";
    public decimal Quantity { get; set; }
    public decimal UnitPrice { get; set; }
    public decimal VatRate { get; set; }
    public decimal DiscountRate { get; set; }
    public decimal TotalExcludingTax { get; set; }
    public decimal TotalIncludingTax { get; set; }
    public string? Notes { get; set; }
    public string? ActorUserId { get; set; }
    public DateTime CreatedAt { get; set; }
    public string? AcquisitionOrderId { get; set; }
}
