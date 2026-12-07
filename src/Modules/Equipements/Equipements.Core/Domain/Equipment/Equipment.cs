namespace GEMI.Modules.Equipements.Core.Domain;

/// <summary>Table equipements.equipment (reprise de la table SQLite « equipment » de GEMI).</summary>
public class Equipment
{
    public string Id { get; set; } = "";
    public string InventoryNumber { get; set; } = "";
    public string Designation { get; set; } = "";
    public string CategoryId { get; set; } = "";
    public string? Brand { get; set; }
    public string? Model { get; set; }
    public string? SerialNumber { get; set; }
    public string AccountingUnitId { get; set; } = "";
    public string CustodianUnitId { get; set; } = "";
    public string LocationId { get; set; } = "";
    public string TechnicalState { get; set; } = "";
    public string AccountingState { get; set; } = "";
    public string LogisticState { get; set; } = "";
    public string? AcquisitionDate { get; set; }
    public string? Notes { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public string MetadataJson { get; set; } = "";
    public string? ParentLotNumber { get; set; }
}
