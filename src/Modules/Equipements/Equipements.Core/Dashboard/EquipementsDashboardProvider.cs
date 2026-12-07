using GEMI.SharedKernel.Dashboard;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Equipements.Core.Dashboard;

/// <summary>Compteurs du parc pour le tableau de bord et la barre latérale.</summary>
internal sealed class EquipementsDashboardProvider(IDbSession db) : IDashboardProvider, INavigationCountProvider
{
    // États candidats à la réforme (REFORM_CANDIDATE_STATES).
    private const string ReformCandidates = "'OutOfService', 'NotRepairable', 'ProposedForReform'";

    public async Task ContributeAsync(DashboardData data, CancellationToken cancellationToken = default)
    {
        var summary = await db.QuerySingleAsync<(int Total, int InService, int InStock, int InRepair, int OutOfService)>($"""
            SELECT COUNT(*),
                   COALESCE(SUM(CASE WHEN logistic_state = 'InService' THEN 1 ELSE 0 END), 0),
                   COALESCE(SUM(CASE WHEN logistic_state = 'InStock' THEN 1 ELSE 0 END), 0),
                   COALESCE(SUM(CASE WHEN logistic_state IN ('InInternalRepair', 'InExternalRepair', 'AwaitingRepair') THEN 1 ELSE 0 END), 0),
                   COALESCE(SUM(CASE WHEN technical_state IN ({ReformCandidates}) THEN 1 ELSE 0 END), 0)
            FROM equipment
            """);
        data.TotalEquipment = summary.Total;
        data.InService = summary.InService;
        data.InStock = summary.InStock;
        data.InRepair = summary.InRepair;
        data.OutOfService = summary.OutOfService;

        data.TechnicalBreakdown.AddRange(await db.QueryAsync<TechnicalStateCount>(
            "SELECT technical_state, COUNT(*) AS count FROM equipment GROUP BY technical_state"));

        // Lecture seule transversale : catégories (module Organisation) × matériel.
        data.CategoryBreakdown.AddRange(await db.QueryAsync<CategoryCount>("""
            SELECT c.id AS category_id, c.code AS category_code, c.name AS category_name,
                   COALESCE(c.name_fr, c.name) AS category_name_fr, COALESCE(c.name_ar, c.name) AS category_name_ar,
                   COUNT(e.id) AS count
            FROM equipment_categories c
            LEFT JOIN equipment e ON c.id = e.category_id
            GROUP BY c.id, c.code, c.name, c.name_fr, c.name_ar
            ORDER BY count DESC
            """));
    }

    public async Task ContributeAsync(NavigationCounts counts, CancellationToken cancellationToken = default)
    {
        var row = await db.QuerySingleAsync<(int Magasin, int Distributed)>("""
            SELECT COALESCE(SUM(CASE WHEN e.logistic_state = 'InStock' THEN 1 ELSE 0 END), 0),
                   COALESCE(SUM(CASE WHEN e.logistic_state IN ('Deployed', 'InService') THEN 1 ELSE 0 END), 0)
            FROM equipment e
            JOIN equipment_categories c ON e.category_id = c.id
            """);
        counts.MagasinEquipment = row.Magasin;
        counts.DistributedEquipment = row.Distributed;
    }
}
