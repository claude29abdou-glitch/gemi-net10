namespace GEMI.Modules.Documents.Core.Domain;

/// <summary>Table documents.journal_c13 (reprise de la table SQLite « journal_c13 » de GEMI).</summary>
public class JournalC13Entry
{
    public string Id { get; set; } = "";
    public string? MovementId { get; set; }
    public string DocumentNumber { get; set; } = "";
    public DateTime RecordedAt { get; set; }
    public string Direction { get; set; } = "";
    public string? EquipmentId { get; set; }
    public string? Details { get; set; }
}
