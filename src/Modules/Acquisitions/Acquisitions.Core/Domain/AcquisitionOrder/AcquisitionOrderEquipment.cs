namespace GEMI.Modules.Acquisitions.Core.Domain;

/// <summary>Table acquisitions.acquisition_order_equipment (reprise de la table SQLite « acquisition_order_equipment » de GEMI).</summary>
public class AcquisitionOrderEquipment
{
    public string OrderId { get; set; } = "";
    public string EquipmentId { get; set; } = "";
    public DateTime LinkedAt { get; set; }
    public DateTime? ReceivedAt { get; set; }
}
