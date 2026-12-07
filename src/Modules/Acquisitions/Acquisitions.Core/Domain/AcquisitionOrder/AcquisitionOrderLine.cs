namespace GEMI.Modules.Acquisitions.Core.Domain;

/// <summary>Table acquisitions.acquisition_order_lines (reprise de la table SQLite « acquisition_order_lines » de GEMI).</summary>
public class AcquisitionOrderLine
{
    public string Id { get; set; } = "";
    public string OrderId { get; set; } = "";
    public int LineOrder { get; set; }
    public string Designation { get; set; } = "";
    public decimal Quantity { get; set; }
    public decimal QuantityReceived { get; set; }
    public decimal UnitPrice { get; set; }
    public string? ConsumableId { get; set; }
    public DateTime CreatedAt { get; set; }
    public string? CategoryId { get; set; }
    public string? Brand { get; set; }
    public string MetadataJson { get; set; } = "";
    public string? SourceReceiptId { get; set; }
}
