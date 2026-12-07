using GEMI.SharedKernel.Dashboard;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Documents.Core.Dashboard;

/// <summary>Documents à transmettre et derniers mouvements comptables.</summary>
internal sealed class DocumentsDashboardProvider(IDbSession db) : IDashboardProvider
{
    public async Task ContributeAsync(DashboardData data, CancellationToken cancellationToken = default)
    {
        data.DocumentsToApprove = await db.ExecuteScalarAsync<int>(
            "SELECT COUNT(*) FROM accounting_documents WHERE status IN ('Executed', 'Approved') AND sent_at IS NULL");
        data.TotalMovements = await db.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM accounting_movements");

        data.RecentMovements.AddRange(await db.QueryAsync<RecentMovement>("""
            SELECT m.id, m.document_type, m.document_number, e.inventory_number, e.designation, m.occurred_at
            FROM accounting_movements m
            JOIN equipment e ON m.equipment_id = e.id
            ORDER BY m.occurred_at DESC LIMIT 6
            """));

        data.PendingDocuments.AddRange(await db.QueryAsync<PendingDocument>("""
            SELECT d.id, d.type, d.number, d.title, d.status
            FROM accounting_documents d
            WHERE d.status IN ('Executed', 'Approved') AND d.sent_at IS NULL
            ORDER BY d.issued_at DESC LIMIT 5
            """));
    }
}
