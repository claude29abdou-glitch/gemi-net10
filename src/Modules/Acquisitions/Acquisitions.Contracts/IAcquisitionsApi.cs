namespace GEMI.Modules.Acquisitions.Contracts;

/// <summary>Ordre d'acquisition de matériel attaché à un C11 importé (O.M, bon de sortie, unités).</summary>
public sealed record EquipmentOrderForC11(
    string C11DocumentId, string? OmNumber, string? OmDate, string? PlanYear, bool IsOutOfPlan,
    string? SupplierUnitId, string? ReceivingUnitId, string? ExitVoucherNumber, string? ExitVoucherDate, string? CreatedBy);

/// <summary>
/// API publique du module Acquisitions : seul point d'entrée autorisé pour les autres modules.
/// Les opérations sont ajoutées au fur et à mesure du portage des écrans de GEMI.
/// </summary>
public interface IAcquisitionsApi
{
    /// <summary>
    /// Ordre d'acquisition du C11 importé : réutilise l'ordre de même O.M s'il n'est pas déjà rattaché à un
    /// autre C11, sinon en crée un (toujours, même sans O.M, pour pouvoir le compléter plus tard). Renvoie son id.
    /// </summary>
    Task<string> EnsureEquipmentOrderForC11Async(EquipmentOrderForC11 order);

    Task AddReceivedOrderLineAsync(string orderId, int lineOrder, string designation);
}
