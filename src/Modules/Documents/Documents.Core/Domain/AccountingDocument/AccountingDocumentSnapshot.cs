namespace GEMI.Modules.Documents.Core.Domain;

/// <summary>Table documents.accounting_document_snapshots (reprise de la table SQLite « accounting_document_snapshots » de GEMI).</summary>
public class AccountingDocumentSnapshot
{
    public string DocumentId { get; set; } = "";
    public string PayloadJson { get; set; } = "";
    public DateTime CreatedAt { get; set; }
}
