namespace GEMI.Modules.Acquisitions.Core.Domain;

/// <summary>Table acquisitions.acquisition_attachments (reprise de la table SQLite « acquisition_attachments » de GEMI).</summary>
public class AcquisitionAttachment
{
    public string Id { get; set; } = "";
    public string OrderId { get; set; } = "";
    public string Step { get; set; } = "";
    public string FileName { get; set; } = "";
    public string FilePath { get; set; } = "";
    public long FileSize { get; set; }
    public string? FileType { get; set; }
    public string? Notes { get; set; }
    public DateTime CreatedAt { get; set; }
}
