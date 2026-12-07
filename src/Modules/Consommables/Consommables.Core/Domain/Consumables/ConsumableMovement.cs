namespace GEMI.Modules.Consommables.Core.Domain;

/// <summary>Table consommables.consumable_movements (reprise de la table SQLite « consumable_movements » de GEMI).</summary>
public class ConsumableMovement
{
    public string Id { get; set; } = "";
    public string ConsumableId { get; set; } = "";
    public string? DocumentId { get; set; }
    public string MovementType { get; set; } = "";
    public decimal Quantity { get; set; }
    public string? PersonnelId { get; set; }
    public string? OrganizationalUnitId { get; set; }
    public string? ReferenceNumber { get; set; }
    public string OccurredAt { get; set; } = "";
    public string? Notes { get; set; }
    public string? ActorUserId { get; set; }
    public DateTime CreatedAt { get; set; }
}
