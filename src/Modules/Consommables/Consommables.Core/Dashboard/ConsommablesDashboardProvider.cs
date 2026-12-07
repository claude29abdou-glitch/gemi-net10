using GEMI.SharedKernel.Dashboard;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Consommables.Core.Dashboard;

/// <summary>Compteurs des consommables pour la barre latérale.</summary>
internal sealed class ConsommablesDashboardProvider(IDbSession db) : INavigationCountProvider
{
    public async Task ContributeAsync(NavigationCounts counts, CancellationToken cancellationToken = default)
    {
        counts.MagasinConsumables = await db.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM consumables WHERE is_active = 1");
        counts.DistributedConsumables = await db.ExecuteScalarAsync<int>(
            "SELECT COUNT(*) FROM consumable_movements WHERE movement_type = 'DISTRIBUTION'");
    }
}
