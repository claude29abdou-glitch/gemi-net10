namespace GEMI.Modules.Consommables.Core.Domain;

/// <summary>Table consommables.consumables (reprise de la table SQLite « consumables » de GEMI).</summary>
public class Consumable
{
    public string Id { get; set; } = "";
    public string Code { get; set; } = "";
    public string Designation { get; set; } = "";
    public string? Category { get; set; }
    public string UnitOfMeasure { get; set; } = "";
    public decimal StockQuantity { get; set; }
    public decimal MinimumStock { get; set; }
    public bool IsActive { get; set; }
    public string? Notes { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public string? CategoryId { get; set; }
    public string MetadataJson { get; set; } = "";
    public string? WarehouseId { get; set; }
}
