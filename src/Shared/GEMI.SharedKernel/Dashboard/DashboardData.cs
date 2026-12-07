namespace GEMI.SharedKernel.Dashboard;

/// <summary>Données du tableau de bord (ex-/api/dashboard), alimentées par les modules.</summary>
public sealed class DashboardData
{
    public int TotalEquipment { get; set; }
    public int InService { get; set; }
    public int InStock { get; set; }
    public int InRepair { get; set; }
    public int OutOfService { get; set; }
    public int DocumentsToApprove { get; set; }
    public int TotalMovements { get; set; }

    public List<TechnicalStateCount> TechnicalBreakdown { get; } = [];
    public List<CategoryCount> CategoryBreakdown { get; } = [];
    public List<RecentMovement> RecentMovements { get; } = [];
    public List<PendingDocument> PendingDocuments { get; } = [];
}

public sealed record TechnicalStateCount(string? TechnicalState, int Count);

public sealed record CategoryCount(string CategoryId, string CategoryCode, string CategoryName, string CategoryNameFr, string CategoryNameAr, int Count);

public sealed record RecentMovement(string Id, string DocumentType, string DocumentNumber, string? InventoryNumber, string? Designation, DateTime OccurredAt);

public sealed record PendingDocument(string Id, string Type, string Number, string? Title, string Status);

/// <summary>Contribution d'un module au tableau de bord (Dashboard/[Module]DashboardProvider.cs).</summary>
public interface IDashboardProvider
{
    Task ContributeAsync(DashboardData data, CancellationToken cancellationToken = default);
}

/// <summary>Compteurs des badges de la barre latérale (ex-appel /api/inventory de Navbar.jsx).</summary>
public sealed class NavigationCounts
{
    public int MagasinEquipment { get; set; }
    public int MagasinConsumables { get; set; }
    public int DistributedEquipment { get; set; }
    public int DistributedConsumables { get; set; }
}

public interface INavigationCountProvider
{
    Task ContributeAsync(NavigationCounts counts, CancellationToken cancellationToken = default);
}
